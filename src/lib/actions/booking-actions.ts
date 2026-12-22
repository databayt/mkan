"use server";

// SHORT-TERM STAY flow (Airbnb-style Booking/BookingPayment). Not the
// long-term Application→Lease→Payment flow — see docs/booking-vs-application.md.

import { z } from "zod";
import { auth, canOverride } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidatePath, updateTag } from "next/cache";
import { BookingPaymentStatus, BookingStatus } from "@prisma/client";
import { logger } from "@/lib/logger";
import { assertRateLimit } from "@/lib/rate-limit";
import { notifyHomeBookingConfirmed } from "@/lib/notifications/booking";
import { computeRefundAmount } from "@/lib/refund";
import { getStripe } from "@/lib/stripe";
import { localizeListings } from "@/components/translation/localize";
import { getDisplayLang } from "@/components/translation/locale";

// ============================================
// SCHEMAS
// ============================================

const bookingIdSchema = z.number().int().positive();
const listingIdSchema = z.number().int().positive();

const createBookingSchema = z
  .object({
    listingId: z.number().int().positive(),
    checkIn: z.coerce.date(),
    checkOut: z.coerce.date(),
    guestCount: z.number().int().min(1),
    specialRequests: z.string().max(2000).optional(),
  })
  .refine((data) => data.checkOut > data.checkIn, {
    message: "Check-out must be after check-in",
  });

const bookingFiltersSchema = z.object({
  status: z.enum(BookingStatus).optional(),
  take: z.number().int().min(1).max(100).default(50),
  skip: z.number().int().min(0).default(0),
});

const addBlockedDatesSchema = z.object({
  listingId: z.number().int().positive(),
  dates: z.array(
    z.object({
      startDate: z.coerce.date(),
      endDate: z.coerce.date(),
      reason: z.string().max(500).optional(),
    })
  ).min(1),
});

const removeBlockedDatesSchema = z.object({
  listingId: z.number().int().positive(),
  dateIds: z.array(z.number().int().positive()).min(1),
});

const checkAvailabilitySchema = z
  .object({
    listingId: z.number().int().positive(),
    checkIn: z.coerce.date(),
    checkOut: z.coerce.date(),
  })
  .refine((data) => data.checkOut > data.checkIn, {
    message: "Check-out must be after check-in",
  });

// ============================================
// TYPES
// ============================================

export interface CreateBookingData {
  listingId: number;
  checkIn: Date;
  checkOut: Date;
  guestCount: number;
  specialRequests?: string;
}

export interface BookingFilters {
  status?: BookingStatus;
  take?: number;
  skip?: number;
}

export interface AddBlockedDatesData {
  listingId: number;
  dates: Array<{
    startDate: Date;
    endDate: Date;
    reason?: string;
  }>;
}

export interface RemoveBlockedDatesData {
  listingId: number;
  dateIds: number[];
}

// ============================================
// HELPERS
// ============================================

function calculateNights(checkIn: Date, checkOut: Date): number {
  const diffMs = checkOut.getTime() - checkIn.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

// ============================================
// CREATE BOOKING
// ============================================

export async function createBooking(data: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to create a booking");
  }

  await assertRateLimit("mutation", `booking:${session.user.id}`);

  const parsed = createBookingSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid booking data");
  }

  const { listingId, checkIn, checkOut, guestCount, specialRequests } = parsed.data;

  try {
    // Verify listing exists and is published
    const listing = await db.listing.findUnique({
      where: { id: listingId },
      select: {
        id: true,
        isPublished: true,
        draft: true,
        pricePerNight: true,
        rentPeriod: true,
        cleaningFee: true,
        weeklyDiscount: true,
        monthlyDiscount: true,
        guestCount: true,
        hostId: true,
      },
    });

    if (!listing) {
      throw new Error("Listing not found");
    }

    if (!listing.isPublished || listing.draft) {
      throw new Error("Listing is not available for booking");
    }

    // Let by the month: it has no nightly price, so a night would be booked for nothing.
    if (listing.rentPeriod === "MONTHLY") {
      throw new Error("This home is let by the month");
    }

    if (guestCount > listing.guestCount) {
      throw new Error("Guest count exceeds listing capacity");
    }

    // Overlapping-booking and blocked-date guards are independent — run
    // them in one round trip instead of two stacked latencies.
    const [overlapping, blocked] = await Promise.all([
      db.booking.findFirst({
        where: {
          listingId,
          status: { in: [BookingStatus.Confirmed, BookingStatus.Pending] },
          AND: [
            { checkIn: { lt: checkOut } },
            { checkOut: { gt: checkIn } },
          ],
        },
      }),
      db.blockedDate.findFirst({
        where: {
          listingId,
          AND: [
            { startDate: { lt: checkOut } },
            { endDate: { gt: checkIn } },
          ],
        },
      }),
    ]);

    if (overlapping) {
      throw new Error("Dates are not available — overlapping booking exists");
    }

    if (blocked) {
      throw new Error("Some dates in the range are blocked by the host");
    }

    // Calculate pricing
    const nights = calculateNights(checkIn, checkOut);
    const nightlyRate = listing.pricePerNight ?? 0;
    const subtotal = nights * nightlyRate;
    const cleaningFee = listing.cleaningFee ?? 0;
    const serviceFee = Math.round(subtotal * 0.12 * 100) / 100; // 12% service fee

    let weeklyDiscount = 0;
    let monthlyDiscount = 0;
    if (nights >= 28 && listing.monthlyDiscount) {
      monthlyDiscount = Math.round(subtotal * (listing.monthlyDiscount / 100) * 100) / 100;
    } else if (nights >= 7 && listing.weeklyDiscount) {
      weeklyDiscount = Math.round(subtotal * (listing.weeklyDiscount / 100) * 100) / 100;
    }

    const totalPrice = subtotal + cleaningFee + serviceFee - weeklyDiscount - monthlyDiscount;

    const booking = await db.booking.create({
      data: {
        listingId,
        guestId: session.user.id,
        checkIn,
        checkOut,
        guestCount,
        nightlyRate,
        nightsCount: nights,
        subtotal,
        cleaningFee,
        serviceFee,
        weeklyDiscount,
        monthlyDiscount,
        totalPrice,
        status: BookingStatus.Pending,
        specialRequests: specialRequests ?? null,
      },
      include: {
        listing: {
          select: { id: true, title: true },
        },
      },
    });

    revalidatePath("/bookings");
    revalidatePath(`/listings/${listingId}`);
    // Bust the searchListings cache — a new booking changes the availability
    // subquery result for date-filtered searches covering this listing.
    updateTag("listings");

    return { success: true, booking };
  } catch (error) {
    logger.error("Error creating booking:", error);
    throw new Error(
      `Failed to create booking: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// GET BOOKING
// ============================================

export async function getBooking(id: unknown) {
  const parsedId = bookingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid booking ID");
  }

  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  try {
    const booking = await db.booking.findUnique({
      where: { id: parsedId.data },
      include: {
        listing: {
          include: {
            location: true,
          },
        },
        guest: {
          select: {
            id: true,
            email: true,
            username: true,
            image: true,
          },
        },
      },
    });

    if (!booking) {
      throw new Error("Booking not found");
    }

    // Only the guest who booked, the host of the listing, or an admin may read.
    const isGuest = booking.guestId === session.user.id;
    const isHostOrAdmin = canOverride(session, booking.listing.hostId);
    if (!isGuest && !isHostOrAdmin) {
      throw new Error("Not authorized to view this booking");
    }

    return booking;
  } catch (error) {
    logger.error("Error fetching booking:", error);
    throw new Error(
      `Failed to fetch booking: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// GET GUEST BOOKINGS
// ============================================

export async function getGuestBookings(filters?: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to view your bookings");
  }

  const parsed = bookingFiltersSchema.safeParse(filters ?? {});
  if (!parsed.success) {
    throw new Error("Invalid filter parameters");
  }

  const { status, take, skip } = parsed.data;

  try {
    const where = {
      guestId: session.user.id,
      ...(status && { status }),
    };

    const [bookings, total] = await Promise.all([
      db.booking.findMany({
        where,
        include: {
          listing: {
            select: {
              id: true,
              title: true,
              photoUrls: true,
              pricePerNight: true,
              currency: true,
              location: { select: { city: true, country: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" as const },
        take,
        skip,
      }),
      db.booking.count({ where }),
    ]);

    // Localize each booking's listing free-text (title + location city/country)
    // for the viewer's locale (cookie-derived — this action is called from
    // client pages that can't pass a lang param).
    const listings = bookings.map((b) => b.listing);
    const localized = await localizeListings(
      listings as unknown as Array<Record<string, unknown>>,
      await getDisplayLang(),
    );
    const localizedBookings = bookings.map((b, i) => ({
      ...b,
      listing: (localized[i] ?? b.listing) as (typeof bookings)[number]["listing"],
    }));

    return { bookings: localizedBookings, total };
  } catch (error) {
    logger.error("Error fetching guest bookings:", error);
    throw new Error(
      `Failed to fetch bookings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// GET HOST BOOKINGS
// ============================================

export async function getHostBookings(filters?: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to view host bookings");
  }

  const parsed = bookingFiltersSchema.safeParse(filters ?? {});
  if (!parsed.success) {
    throw new Error("Invalid filter parameters");
  }

  const { status, take, skip } = parsed.data;

  try {
    const where = {
      listing: { hostId: session.user.id },
      ...(status && { status }),
    };

    const [bookings, total] = await Promise.all([
      db.booking.findMany({
        where,
        include: {
          listing: {
            select: {
              id: true,
              title: true,
              photoUrls: true,
            },
          },
          guest: {
            select: {
              id: true,
              email: true,
              username: true,
              image: true,
            },
          },
        },
        orderBy: { createdAt: "desc" as const },
        take,
        skip,
      }),
      db.booking.count({ where }),
    ]);

    return { bookings, total };
  } catch (error) {
    logger.error("Error fetching host bookings:", error);
    throw new Error(
      `Failed to fetch host bookings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// CONFIRM BOOKING
// ============================================

export async function confirmBooking(id: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to confirm a booking");
  }

  const parsedId = bookingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid booking ID");
  }

  try {
    const booking = await db.booking.findUnique({
      where: { id: parsedId.data },
      include: {
        listing: {
          select: { hostId: true },
        },
      },
    });

    if (!booking) {
      throw new Error("Booking not found");
    }

    if (!canOverride(session, booking.listing.hostId)) {
      throw new Error("Only the host can confirm this booking");
    }

    if (booking.status !== BookingStatus.Pending) {
      throw new Error("Only pending bookings can be confirmed");
    }

    const updated = await db.booking.update({
      where: { id: parsedId.data },
      data: {
        status: BookingStatus.Confirmed,
        confirmedAt: new Date(),
      },
    });

    // Host manually confirmed → email the guest (best-effort, never throws).
    await notifyHomeBookingConfirmed(updated.id);

    revalidatePath("/bookings");
    revalidatePath("/hosting/bookings");

    return { success: true, booking: updated };
  } catch (error) {
    logger.error("Error confirming booking:", error);
    throw new Error(
      `Failed to confirm booking: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// CANCEL BOOKING
// ============================================

export async function cancelBooking(id: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to cancel a booking");
  }

  const parsedId = bookingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid booking ID");
  }

  try {
    const booking = await db.booking.findUnique({
      where: { id: parsedId.data },
      include: {
        listing: {
          select: { hostId: true, cancellationPolicy: true },
        },
        payments: {
          where: { status: BookingPaymentStatus.Paid },
        },
      },
    });

    if (!booking) {
      throw new Error("Booking not found");
    }

    // Allow either the guest or the host (or a super admin) to cancel
    if (booking.guestId !== session.user.id && !canOverride(session, booking.listing.hostId)) {
      throw new Error("You don't have permission to cancel this booking");
    }

    if (booking.status === BookingStatus.Cancelled) {
      throw new Error("Booking is already cancelled");
    }

    if (booking.status === BookingStatus.Completed) {
      throw new Error("Completed bookings cannot be cancelled");
    }

    // What is the guest owed back? Policy semantics live in the pure
    // calculator; totalPaid is what actually cleared, not the quoted price.
    const totalPaid = booking.payments.reduce((sum, p) => sum + p.amount, 0);
    const hoursBeforeCheckIn = Math.floor(
      (booking.checkIn.getTime() - Date.now()) / (1000 * 60 * 60),
    );
    const refundQuote = computeRefundAmount({
      policy: booking.listing.cancellationPolicy,
      totalPaid,
      cleaningFee: booking.cleaningFee,
      hoursBeforeCheckIn,
    });

    // Cancel first, refund second: a cancelled booking with a pending manual
    // refund is recoverable (admin payments page), a refunded-but-active
    // booking is not.
    const updated = await db.booking.update({
      where: { id: parsedId.data },
      data: {
        status: BookingStatus.Cancelled,
        cancelledAt: new Date(),
      },
    });

    // Fire the Stripe refund for the card payment, best-effort. The
    // charge.refunded webhook flips BookingPayment to Refunded with the
    // actual amount, so we don't mutate the row here. Non-card payments
    // (cash, bank reference) have no intent — those stay refundIssued:false
    // and are settled manually by the operator/admin.
    let refundIssued = false;
    if (refundQuote.refundAmount > 0) {
      const cardPayment = booking.payments.find((p) => p.intentId);
      if (cardPayment?.intentId) {
        try {
          const cardShare = Math.min(refundQuote.refundAmount, cardPayment.amount);
          await getStripe().refunds.create({
            payment_intent: cardPayment.intentId,
            amount: Math.round(cardShare * 100),
            reason: "requested_by_customer",
          });
          refundIssued = true;
        } catch (err) {
          logger.error("booking_cancel_refund_failed", {
            bookingId: parsedId.data,
            intentId: cardPayment.intentId,
            error: String(err),
          });
        }
      }
    }

    logger.info("booking_cancelled", {
      bookingId: parsedId.data,
      hoursBeforeCheckIn,
      totalPaid,
      refundAmount: refundQuote.refundAmount,
      refundIssued,
      policy: booking.listing.cancellationPolicy ?? "Flexible",
    });

    revalidatePath("/bookings");
    revalidatePath("/hosting/bookings");

    return { success: true, booking: updated, refund: { ...refundQuote, refundIssued } };
  } catch (error) {
    logger.error("Error cancelling booking:", error);
    throw new Error(
      `Failed to cancel booking: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// CHECK AVAILABILITY
// ============================================

export async function checkAvailability(data: unknown) {
  const parsed = checkAvailabilitySchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid availability check data");
  }

  const { listingId, checkIn, checkOut } = parsed.data;

  try {
    // Both guards are independent — one round trip, hit every time a guest
    // opens the reserve widget.
    const [overlapping, blocked] = await Promise.all([
      db.booking.findFirst({
        where: {
          listingId,
          status: { in: [BookingStatus.Confirmed, BookingStatus.Pending] },
          AND: [
            { checkIn: { lt: checkOut } },
            { checkOut: { gt: checkIn } },
          ],
        },
      }),
      db.blockedDate.findFirst({
        where: {
          listingId,
          AND: [
            { startDate: { lt: checkOut } },
            { endDate: { gt: checkIn } },
          ],
        },
      }),
    ]);

    if (overlapping) {
      return { available: false, reason: "Dates overlap with an existing booking" };
    }

    if (blocked) {
      return { available: false, reason: "Some dates are blocked by the host" };
    }

    return { available: true };
  } catch (error) {
    logger.error("Error checking availability:", error);
    throw new Error(
      `Failed to check availability: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// ADD BLOCKED DATES
// ============================================

export async function addBlockedDates(data: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to manage blocked dates");
  }

  const parsed = addBlockedDatesSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid blocked dates data");
  }

  const { listingId, dates } = parsed.data;

  try {
    // Verify host owns the listing
    const listing = await db.listing.findUnique({
      where: { id: listingId },
      select: { hostId: true },
    });

    if (!listing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, listing.hostId)) {
      throw new Error("Only the host can manage blocked dates");
    }

    const created = await db.blockedDate.createMany({
      data: dates.map((d) => ({
        listingId,
        startDate: d.startDate,
        endDate: d.endDate,
        reason: d.reason ?? null,
      })),
    });

    revalidatePath(`/listings/${listingId}`);
    revalidatePath("/hosting/calendar");

    return { success: true, count: created.count };
  } catch (error) {
    logger.error("Error adding blocked dates:", error);
    throw new Error(
      `Failed to add blocked dates: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// REMOVE BLOCKED DATES
// ============================================

export async function removeBlockedDates(data: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to manage blocked dates");
  }

  const parsed = removeBlockedDatesSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid blocked dates data");
  }

  const { listingId, dateIds } = parsed.data;

  try {
    // Verify host owns the listing
    const listing = await db.listing.findUnique({
      where: { id: listingId },
      select: { hostId: true },
    });

    if (!listing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, listing.hostId)) {
      throw new Error("Only the host can manage blocked dates");
    }

    const deleted = await db.blockedDate.deleteMany({
      where: {
        id: { in: dateIds },
        listingId,
      },
    });

    revalidatePath(`/listings/${listingId}`);
    revalidatePath("/hosting/calendar");

    return { success: true, count: deleted.count };
  } catch (error) {
    logger.error("Error removing blocked dates:", error);
    throw new Error(
      `Failed to remove blocked dates: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// Read blocked date ranges for a listing. Public (no auth) so guest users
// see "unavailable" shading on the reserve widget without being logged in.
export async function getBlockedDates(listingId: unknown) {
  const parsedId = listingIdSchema.safeParse(listingId);
  if (!parsedId.success) {
    throw new Error("Invalid listing ID");
  }

  try {
    return await db.blockedDate.findMany({
      where: {
        listingId: parsedId.data,
        endDate: { gte: new Date() },
      },
      select: { startDate: true, endDate: true },
      orderBy: { startDate: "asc" },
    });
  } catch (error) {
    logger.error("Error fetching blocked dates:", error);
    return [];
  }
}

// ---------- completion ----------
//
// `BookingStatus.Completed` existed from the beginning and nothing ever wrote
// it. Every reference in the homes vertical was a read-side guard — "completed
// bookings cannot be cancelled", "you can only review a completed stay" — so
// the terminal state was unreachable, the marketplace funnel could never close,
// and `createReview` was permanently gated off. (Only the travel vertical
// transitioned to Completed, via QR check-in.)
//
// A stay is complete when the guest was confirmed and the checkout date has
// passed. That is knowable without anyone doing anything, so it runs on a
// schedule rather than waiting on a host to remember.

/**
 * Flips Confirmed bookings whose checkout has passed to Completed.
 *
 * Idempotent by construction: the `status: Confirmed` filter means a second run
 * over the same rows matches nothing. Safe to re-run, safe to run twice
 * concurrently.
 *
 * Deliberately does NOT touch Pending bookings — those were never confirmed by
 * a host, so they expired rather than completed, and counting them as completed
 * rentals would overstate the one number the business cares most about.
 */
export async function completeElapsedBookings(
  now: Date = new Date(),
): Promise<{ success: true; completedCount: number }> {
  try {
    const result = await db.booking.updateMany({
      where: {
        status: BookingStatus.Confirmed,
        checkOut: { lt: now },
      },
      data: {
        status: BookingStatus.Completed,
        checkedOutAt: now,
      },
    });

    if (result.count > 0) {
      logger.info("completeElapsedBookings", { completed: result.count });
      revalidatePath("/hosting");
      revalidatePath("/bookings");
    }

    return { success: true, completedCount: result.count };
  } catch (error) {
    logger.error("completeElapsedBookings failed", { error: String(error) });
    throw new Error(
      `Failed to complete elapsed bookings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}
