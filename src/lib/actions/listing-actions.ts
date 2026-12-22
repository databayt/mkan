"use server";

import { z } from "zod";
import { auth, canOverride } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidatePath, updateTag } from "next/cache";
import { localizeListing } from "@/components/translation/localize";
import { getDisplayLang } from "@/components/translation/locale";
import {
  Amenity,
  Highlight,
  PropertyType,
  CancellationPolicy,
  CheckInMethod,
  Prisma,
} from "@prisma/client";
import { sanitizeInput, sanitizeHtml } from "@/lib/sanitization";
import { SEARCH_LISTING_SELECT } from "@/lib/listing-select";
import { logger } from "@/lib/logger";
import { zoneKeyFor } from "@/lib/geo/zone";
import { assertRateLimit } from "@/lib/rate-limit";
import { ensureListingCode } from "@/lib/listing-code-server";
import { COUNTRIES } from "@/lib/country";
import { requestCountry } from "@/lib/country-server";
import { cardPrice } from "@/lib/listing-price";

const listingIdSchema = z.number().int().positive();

const listingFormDataSchema = z.object({
  title: z.string().max(200).optional(),
  description: z.string().max(10000).optional(),
  pricePerNight: z.number().min(0).optional(),
  // How the price is quoted: a MONTHLY home carries its rent in priceMonth.
  rentPeriod: z.enum(["NIGHTLY", "MONTHLY"]).optional(),
  priceMonth: z.number().min(0).max(1_000_000_000).optional(),
  securityDeposit: z.number().min(0).optional(),
  applicationFee: z.number().min(0).optional(),
  bedrooms: z.number().int().min(0).optional(),
  bathrooms: z.number().min(0).optional(),
  squareFeet: z.number().int().min(0).optional(),
  guestCount: z.number().int().min(1).optional(),
  propertyType: z.enum(PropertyType).optional(),
  isPetsAllowed: z.boolean().optional(),
  isParkingIncluded: z.boolean().optional(),
  instantBook: z.boolean().optional(),
  amenities: z.array(z.enum(Amenity)).optional(),
  highlights: z.array(z.enum(Highlight)).optional(),
  photoUrls: z.array(z.string().url()).optional(),
  address: z.string().max(500).optional(),
  city: z.string().max(200).optional(),
  state: z.string().max(200).optional(),
  country: z.string().max(200).optional(),
  postalCode: z.string().max(20).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  // Pricing extras (Homes vertical)
  cleaningFee: z.number().min(0).optional(),
  weeklyDiscount: z.number().min(0).max(100).optional(),
  monthlyDiscount: z.number().min(0).max(100).optional(),
  // Stay / availability windows
  minStay: z.number().int().min(1).optional(),
  maxStay: z.number().int().min(1).optional(),
  advanceNotice: z.number().int().min(0).optional(),
  preparationTime: z.number().int().min(0).optional(),
  availabilityWindow: z.number().int().min(0).optional(),
  // Arrival guide
  cancellationPolicy: z.enum(CancellationPolicy).optional(),
  checkInTime: z.string().max(20).optional(),
  checkOutTime: z.string().max(20).optional(),
  checkInMethod: z.enum(CheckInMethod).optional(),
  houseRules: z
    .object({
      petsAllowed: z.boolean().optional(),
      eventsAllowed: z.boolean().optional(),
      smokingAllowed: z.boolean().optional(),
      commercialPhotographyAllowed: z.boolean().optional(),
      quietHoursEnabled: z.boolean().optional(),
      quietHoursStart: z.string().max(20).optional(),
      quietHoursEnd: z.string().max(20).optional(),
      additionalRules: z.string().max(5000).optional(),
    })
    .optional(),
  // Free-text arrival-guide bag (directions, wifi, house manual, guidebooks, …)
  guideInfo: z.record(z.string(), z.unknown()).optional(),
  draft: z.boolean().optional(),
  isPublished: z.boolean().optional(),
}).partial();

// ============================================
// TYPES
// ============================================

export type ListingFormData = {
  title?: string;
  description?: string;
  pricePerNight?: number;
  rentPeriod?: "NIGHTLY" | "MONTHLY";
  priceMonth?: number;
  securityDeposit?: number;
  applicationFee?: number;
  cleaningFee?: number;
  weeklyDiscount?: number;
  monthlyDiscount?: number;
  bedrooms?: number;
  bathrooms?: number;
  squareFeet?: number;
  guestCount?: number;
  propertyType?: PropertyType;
  isPetsAllowed?: boolean;
  isParkingIncluded?: boolean;
  instantBook?: boolean;
  amenities?: Amenity[];
  highlights?: Highlight[];
  photoUrls?: string[];
  // Location data
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  // Draft/publish flags
  draft?: boolean;
  isPublished?: boolean;
};

export interface ListingFilters {
  location?: string;
  priceMin?: number;
  priceMax?: number;
  bedrooms?: number;
  bathrooms?: number;
  guestCount?: number;
  propertyType?: PropertyType;
  squareFeetMin?: number;
  squareFeetMax?: number;
  amenities?: Amenity[];
  instantBook?: boolean;
  coordinates?: [number, number]; // [longitude, latitude]
  favoriteIds?: number[];
  publishedOnly?: boolean;
  hostId?: string;
  take?: number;
  skip?: number;
}

// ============================================
// CREATE
// ============================================

export async function createListing(data: unknown = {}) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to create a listing");
  }

  await assertRateLimit("mutation", `listing:${session.user.id}`);

  const parsed = listingFormDataSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid listing data");
  }

  const validData = { ...parsed.data };

  // Sanitize string inputs
  if (validData.title) validData.title = sanitizeInput(validData.title);
  if (validData.description) validData.description = sanitizeHtml(validData.description);
  if (validData.address) validData.address = sanitizeInput(validData.address);
  if (validData.city) validData.city = sanitizeInput(validData.city);
  if (validData.state) validData.state = sanitizeInput(validData.state);
  if (validData.country) validData.country = sanitizeInput(validData.country);
  if (validData.postalCode) validData.postalCode = sanitizeInput(validData.postalCode);

  try {
    // Create location if provided
    let locationId = null;
    if (validData.address && validData.city && validData.state && validData.country) {
      const location = await db.location.create({
        data: {
          address: validData.address,
          city: validData.city,
          state: validData.state,
          country: validData.country,
          postalCode: validData.postalCode || "",
          latitude: validData.latitude || 0,
          longitude: validData.longitude || 0,
          zoneKey: zoneKeyFor(validData.latitude, validData.longitude),
        },
      });
      locationId = location.id;
    }

    // The site the owner is on decides the money and how homes are usually let there: by the month in
    // Rwanda, by the night in Sudan. The owner can change the period; the currency is never theirs to set.
    const country = await requestCountry();

    // Create listing
    const listingData: Prisma.ListingCreateInput = {
      currency: COUNTRIES[country].currency,
      rentPeriod: validData.rentPeriod ?? (country === "RW" ? "MONTHLY" : "NIGHTLY"),
      priceMonth: validData.priceMonth,
      title: validData.title,
      description: validData.description,
      pricePerNight: validData.pricePerNight,
      securityDeposit: validData.securityDeposit,
      applicationFee: validData.applicationFee,
      bedrooms: validData.bedrooms,
      bathrooms: validData.bathrooms,
      squareFeet: validData.squareFeet,
      guestCount: validData.guestCount || 2,
      propertyType: validData.propertyType,
      isPetsAllowed: validData.isPetsAllowed || false,
      isParkingIncluded: validData.isParkingIncluded || false,
      instantBook: validData.instantBook || false,
      amenities: validData.amenities || [],
      highlights: validData.highlights || [],
      photoUrls: validData.photoUrls || [],
      draft: validData.draft ?? true,
      isPublished: validData.isPublished ?? false,
      host: { connect: { id: session.user.id } },
      ...(locationId && { location: { connect: { id: locationId } } }),
    };

    const listing = await db.listing.create({
      data: listingData,
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
      },
    });

    // A listing that arrives already published needs its code now — it has to
    // exist by the time the row is publicly reachable.
    if (listing.isPublished) {
      const mintedCode = await ensureListingCode(listing.id);
      if (mintedCode) listing.code = mintedCode;
    }

    revalidatePath("/hosting/listings");
    // Bust the searchListings cache so new/updated listings appear on the
    // public /listings and /search pages without waiting for the revalidate
    // window. Both routes read through searchListings, so the shared
    // "listings" tag invalidates both.
    updateTag("listings");

    return { success: true, listing };
  } catch (error) {
    logger.error("Error creating listing:", error);
    throw new Error(
      `Failed to create listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// READ
// ============================================

export async function getListing(id: unknown) {
  if (!id) {
    throw new Error("Invalid listing ID");
  }

  const idStr = String(id).trim();
  const numericId = parseInt(idStr, 10);
  const isSafeDbId = !isNaN(numericId) && numericId < 1_000_000 && /^\d+$/.test(idStr);

  const whereClause: Prisma.ListingWhereInput = {
    OR: [
      // Same precedence as the detail page: code first, then the external id
      // (which carried the code until 2026-08-24), then the row id.
      { code: idStr },
      { sourceListingId: idStr },
      ...(isSafeDbId ? [{ id: numericId }] : []),
    ],
  };

  try {
    const listing = await db.listing.findFirst({
      where: whereClause,
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
      },
    });

    if (!listing) {
      throw new Error("Listing not found");
    }

    // Localize stored free-text (title/description + location) for the viewer's
    // locale (cookie-derived — reliable on client re-queries via RTK).
    return (await localizeListing(
      listing as unknown as Record<string, unknown>,
      await getDisplayLang(),
    )) as unknown as typeof listing;
  } catch (error) {
    logger.error("Error fetching listing:", error);
    throw new Error(
      `Failed to fetch listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

export async function getListings(filters?: ListingFilters) {
  try {
    const where: Prisma.ListingWhereInput = {};

    if (filters) {
      // Published filter
      if (filters.publishedOnly) {
        where.isPublished = true;
        where.draft = false;
      }

      // Host filter
      if (filters.hostId) {
        where.hostId = filters.hostId;
      }

      // Location filtering
      if (filters.location) {
        where.location = {
          is: {
            OR: [
              { city: { contains: filters.location, mode: "insensitive" } },
              { state: { contains: filters.location, mode: "insensitive" } },
              { country: { contains: filters.location, mode: "insensitive" } },
              { address: { contains: filters.location, mode: "insensitive" } },
            ],
          },
        };
      }

      // Price range
      if (filters.priceMin !== undefined || filters.priceMax !== undefined) {
        where.pricePerNight = {
          ...(filters.priceMin !== undefined && { gte: filters.priceMin }),
          ...(filters.priceMax !== undefined && { lte: filters.priceMax }),
        };
      }

      // Bedrooms, bathrooms, guest count
      if (filters.bedrooms) where.bedrooms = { gte: filters.bedrooms };
      if (filters.bathrooms) where.bathrooms = { gte: filters.bathrooms };
      if (filters.guestCount) where.guestCount = { gte: filters.guestCount };

      // Property type
      if (filters.propertyType) where.propertyType = filters.propertyType;

      // Square feet
      if (filters.squareFeetMin !== undefined || filters.squareFeetMax !== undefined) {
        where.squareFeet = {
          ...(filters.squareFeetMin !== undefined && { gte: filters.squareFeetMin }),
          ...(filters.squareFeetMax !== undefined && { lte: filters.squareFeetMax }),
        };
      }

      // Amenities
      if (filters.amenities && filters.amenities.length > 0) {
        where.amenities = {
          hasEvery: filters.amenities,
        };
      }

      // Instant book
      if (filters.instantBook !== undefined) {
        where.instantBook = filters.instantBook;
      }

      // Coordinate-based filtering (within radius)
      if (filters.coordinates) {
        const [longitude, latitude] = filters.coordinates;
        const radius = 0.1; // ~11km radius
        where.location = {
          latitude: {
            gte: latitude - radius,
            lte: latitude + radius,
          },
          longitude: {
            gte: longitude - radius,
            lte: longitude + radius,
          },
        };
      }

      // Filter by favorites
      if (filters.favoriteIds && filters.favoriteIds.length > 0) {
        where.id = { in: filters.favoriteIds };
      }
    }

    const take = filters?.take ?? 50;
    const skip = filters?.skip ?? 0;

    // Card-level select shared with search — a full Listing row also drags
    // houseRules/guideInfo JSON and policy fields no list surface renders.
    const listings = await db.listing.findMany({
      where,
      select: SEARCH_LISTING_SELECT,
      orderBy: {
        createdAt: "desc",
      },
      take,
      skip,
    });

    return listings;
  } catch (error) {
    logger.error("Error fetching listings:", error);
    throw new Error(
      `Failed to fetch listings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

export async function getHostListings(hostId?: string) {
  const session = await auth();

  const userId = hostId || session?.user?.id;

  if (!userId) {
    throw new Error("User ID is required");
  }

  try {
    const listings = await db.listing.findMany({
      where: {
        hostId: userId,
      },
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
        _count: {
          select: {
            applications: true,
            leases: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return listings;
  } catch (error) {
    logger.error("Error fetching host listings:", error);
    throw new Error(
      `Failed to fetch host listings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// UPDATE
// ============================================

export async function updateListing(id: unknown, data: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to update a listing");
  }

  const parsedId = listingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid listing ID");
  }

  const parsed = listingFormDataSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid listing data");
  }

  try {
    // Check if the listing belongs to the authenticated user
    const existingListing = await db.listing.findUnique({
      where: { id: parsedId.data },
      select: { hostId: true, locationId: true },
    });

    if (!existingListing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, existingListing.hostId)) {
      throw new Error("You can only update your own listings");
    }

    const d = parsed.data;

    // Sanitize string inputs
    if (d.title) d.title = sanitizeInput(d.title);
    if (d.description) d.description = sanitizeHtml(d.description);
    if (d.address) d.address = sanitizeInput(d.address);
    if (d.city) d.city = sanitizeInput(d.city);
    if (d.state) d.state = sanitizeInput(d.state);
    if (d.country) d.country = sanitizeInput(d.country);
    if (d.postalCode) d.postalCode = sanitizeInput(d.postalCode);

    // Handle location update if provided
    let locationUpdate = {};
    if (d.address || d.city || d.state || d.country) {
      if (existingListing.locationId) {
        // Update existing location
        await db.location.update({
          where: { id: existingListing.locationId },
          data: {
            ...(d.address && { address: d.address }),
            ...(d.city && { city: d.city }),
            ...(d.state && { state: d.state }),
            ...(d.country && { country: d.country }),
            ...(d.postalCode && { postalCode: d.postalCode }),
            ...(d.latitude !== undefined && { latitude: d.latitude }),
            ...(d.longitude !== undefined && { longitude: d.longitude }),
            // Moving a pin can move the listing to another zone, so the derived
            // key is recomputed alongside the coordinates rather than going stale.
            ...(d.latitude !== undefined && d.longitude !== undefined
              ? { zoneKey: zoneKeyFor(d.latitude, d.longitude) }
              : {}),
          },
        });
      } else if (d.address && d.city && d.state && d.country) {
        // Create new location
        const location = await db.location.create({
          data: {
            address: d.address,
            city: d.city,
            state: d.state,
            country: d.country,
            postalCode: d.postalCode || "",
            latitude: d.latitude || 0,
            longitude: d.longitude || 0,
            zoneKey: zoneKeyFor(d.latitude, d.longitude),
          },
        });
        locationUpdate = { location: { connect: { id: location.id } } };
      }
    }

    // Prepare listing update data
    const updateData: Prisma.ListingUpdateInput = {
      ...(d.title !== undefined && { title: d.title }),
      ...(d.description !== undefined && { description: d.description }),
      ...(d.pricePerNight !== undefined && { pricePerNight: d.pricePerNight }),
      ...(d.rentPeriod !== undefined && { rentPeriod: d.rentPeriod }),
      ...(d.priceMonth !== undefined && { priceMonth: d.priceMonth }),
      ...(d.securityDeposit !== undefined && { securityDeposit: d.securityDeposit }),
      ...(d.applicationFee !== undefined && { applicationFee: d.applicationFee }),
      ...(d.bedrooms !== undefined && { bedrooms: d.bedrooms }),
      ...(d.bathrooms !== undefined && { bathrooms: d.bathrooms }),
      ...(d.squareFeet !== undefined && { squareFeet: d.squareFeet }),
      ...(d.guestCount !== undefined && { guestCount: d.guestCount }),
      ...(d.propertyType !== undefined && { propertyType: d.propertyType }),
      ...(d.isPetsAllowed !== undefined && { isPetsAllowed: d.isPetsAllowed }),
      ...(d.isParkingIncluded !== undefined && { isParkingIncluded: d.isParkingIncluded }),
      ...(d.instantBook !== undefined && { instantBook: d.instantBook }),
      ...(d.amenities !== undefined && { amenities: d.amenities }),
      ...(d.highlights !== undefined && { highlights: d.highlights }),
      ...(d.photoUrls !== undefined && { photoUrls: d.photoUrls }),
      ...(d.cleaningFee !== undefined && { cleaningFee: d.cleaningFee }),
      ...(d.weeklyDiscount !== undefined && { weeklyDiscount: d.weeklyDiscount }),
      ...(d.monthlyDiscount !== undefined && { monthlyDiscount: d.monthlyDiscount }),
      ...(d.minStay !== undefined && { minStay: d.minStay }),
      ...(d.maxStay !== undefined && { maxStay: d.maxStay }),
      ...(d.advanceNotice !== undefined && { advanceNotice: d.advanceNotice }),
      ...(d.preparationTime !== undefined && { preparationTime: d.preparationTime }),
      ...(d.availabilityWindow !== undefined && { availabilityWindow: d.availabilityWindow }),
      ...(d.cancellationPolicy !== undefined && { cancellationPolicy: d.cancellationPolicy }),
      ...(d.checkInTime !== undefined && { checkInTime: d.checkInTime }),
      ...(d.checkOutTime !== undefined && { checkOutTime: d.checkOutTime }),
      ...(d.checkInMethod !== undefined && { checkInMethod: d.checkInMethod }),
      ...(d.houseRules !== undefined && {
        houseRules: d.houseRules as Prisma.InputJsonValue,
      }),
      ...(d.guideInfo !== undefined && {
        guideInfo: d.guideInfo as Prisma.InputJsonValue,
      }),
      ...(d.draft !== undefined && { draft: d.draft }),
      ...(d.isPublished !== undefined && {
        isPublished: d.isPublished,
        ...(d.isPublished && { postedDate: new Date() }),
      }),
      ...locationUpdate,
    };

    const listing = await db.listing.update({
      where: { id: parsedId.data },
      data: updateData,
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
      },
    });

    if (listing.isPublished) {
      const mintedCode = await ensureListingCode(listing.id);
      if (mintedCode) listing.code = mintedCode;
    }

    revalidatePath("/hosting/listings");
    revalidatePath(`/hosting/listings/editor/${parsedId.data}`);
    revalidatePath(`/listing/${parsedId.data}`);
    // Bust the searchListings cache so edits surface on the public /listings
    // page without waiting for the 60s revalidate window.
    updateTag("listings");

    return { success: true, listing };
  } catch (error) {
    logger.error("Error updating listing:", error);
    throw new Error(
      `Failed to update listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// DELETE
// ============================================

export async function deleteListing(id: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to delete a listing");
  }

  const parsedId = listingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid listing ID");
  }

  try {
    // Check if the listing belongs to the authenticated user
    const existingListing = await db.listing.findUnique({
      where: { id: parsedId.data },
      select: { hostId: true, locationId: true },
    });

    if (!existingListing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, existingListing.hostId)) {
      throw new Error("You can only delete your own listings");
    }

    // Delete the listing (cascades will handle related records)
    await db.listing.delete({
      where: { id: parsedId.data },
    });

    // Optionally delete orphaned location
    if (existingListing.locationId) {
      const locationUsed = await db.listing.count({
        where: { locationId: existingListing.locationId },
      });
      if (locationUsed === 0) {
        await db.location.delete({
          where: { id: existingListing.locationId },
        });
      }
    }

    revalidatePath("/hosting/listings");
    // Bust the searchListings cache so deleted listings disappear from the
    // public /listings page without waiting for the 60s revalidate window.
    updateTag("listings");

    return { success: true };
  } catch (error) {
    logger.error("Error deleting listing:", error);
    throw new Error(
      `Failed to delete listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// ============================================
// PUBLISH / UNPUBLISH
// ============================================

export async function publishListing(id: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to publish a listing");
  }

  const parsedId = listingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid listing ID");
  }

  try {
    // Check ownership
    const existingListing = await db.listing.findUnique({
      where: { id: parsedId.data },
      include: { location: true },
    });

    if (!existingListing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, existingListing.hostId)) {
      throw new Error("You can only publish your own listings");
    }

    // Validate listing completeness
    const requiredFields = ["title", "description", "propertyType", "bedrooms", "bathrooms"];
    const missingFields = requiredFields.filter(
      (field) => !existingListing[field as keyof typeof existingListing]
    );
    if (!cardPrice(existingListing)) missingFields.push("price");

    if (missingFields.length > 0) {
      throw new Error(`Cannot publish listing. Missing required fields: ${missingFields.join(", ")}`);
    }

    if (!existingListing.location) {
      throw new Error("Cannot publish listing. Location is required");
    }

    // NOTE: photos are deliberately NOT required to publish (phase 1) — many
    // Port Sudan owners list without photos; cards render the branded
    // placeholder instead. Without this, a photo-less home marked Busy could
    // never be toggled back to Available.

    // Publish the listing
    const publishedListing = await db.listing.update({
      where: { id: parsedId.data },
      data: {
        draft: false,
        isPublished: true,
        postedDate: new Date(),
        lastAvailabilityConfirmedAt: new Date(),
      },
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
      },
    });

    // The moment the row is publicly reachable it needs the code that the CRM
    // and the outreach messages address it by.
    // The row was read before the code was written, so merge it back in: the
    // caller redirects onto this value, and a stale null would send a host to
    // the row id their own listing no longer canonically uses.
    const mintedCode = await ensureListingCode(publishedListing.id);
    if (mintedCode) publishedListing.code = mintedCode;

    revalidatePath("/hosting/listings");
    revalidatePath(`/listing/${parsedId.data}`);
    // Bust the searchListings cache so newly-published listings surface on
    // the public /listings page without waiting for the 60s revalidate window.
    updateTag("listings");

    return { success: true, listing: publishedListing };
  } catch (error) {
    logger.error("Error publishing listing:", error);
    throw new Error(
      `Failed to publish listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

export async function unpublishListing(id: unknown) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("You must be logged in to unpublish a listing");
  }

  const parsedId = listingIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new Error("Invalid listing ID");
  }

  try {
    // Check ownership
    const existingListing = await db.listing.findUnique({
      where: { id: parsedId.data },
      select: { hostId: true },
    });

    if (!existingListing) {
      throw new Error("Listing not found");
    }

    if (!canOverride(session, existingListing.hostId)) {
      throw new Error("You can only unpublish your own listings");
    }

    // Unpublish the listing
    const unpublishedListing = await db.listing.update({
      where: { id: parsedId.data },
      data: {
        isPublished: false,
        lastAvailabilityConfirmedAt: new Date(),
      },
      include: {
        location: true,
        host: {
          select: {
            id: true,
            email: true,
            phoneNumber: true,
            username: true,
            image: true,
          },
        },
      },
    });

    revalidatePath("/hosting/listings");
    revalidatePath(`/listing/${parsedId.data}`);
    // Bust the searchListings cache so unpublished listings disappear from
    // the public /listings page without waiting for the 60s revalidate window.
    updateTag("listings");

    return { success: true, listing: unpublishedListing };
  } catch (error) {
    logger.error("Error unpublishing listing:", error);
    throw new Error(
      `Failed to unpublish listing: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

/**
 * Lightweight "still available" confirmation for the availability nudge — stamps
 * lastAvailabilityConfirmedAt without changing publish state (the owner is
 * telling us the home is still bookable).
 */
export async function confirmAvailability(
  id: unknown
): Promise<{ success: boolean; error?: string }> {
  const parsedId = z.coerce.number().int().positive().safeParse(id);
  if (!parsedId.success) return { success: false, error: "Invalid id" };
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: "Unauthorized" };
  const owned = await db.listing.findFirst({
    where: { id: parsedId.data, hostId: session.user.id },
    select: { id: true },
  });
  if (!owned) return { success: false, error: "Not found" };
  await db.listing.update({
    where: { id: parsedId.data },
    data: { lastAvailabilityConfirmedAt: new Date() },
  });
  revalidatePath("/hosting/listings");
  updateTag("listings");
  return { success: true };
}

/**
 * Host's published homes whose availability hasn't been reconfirmed in `days`
 * days (or never) — drives the Availability Check reminder dialog. Scoped to the
 * signed-in host.
 */
export async function getStaleAvailabilityListings(
  days: number
): Promise<{ id: number; title: string; photoUrl: string | null; city: string | null }[]> {
  const session = await auth();
  if (!session?.user?.id) return [];
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await db.listing.findMany({
    where: {
      hostId: session.user.id,
      isPublished: true,
      draft: false,
      OR: [
        { lastAvailabilityConfirmedAt: null },
        { lastAvailabilityConfirmedAt: { lt: cutoff } },
      ],
    },
    select: {
      id: true,
      title: true,
      photoUrls: true,
      location: { select: { city: true } },
    },
    orderBy: { lastAvailabilityConfirmedAt: { sort: "asc", nulls: "first" } },
    take: 20,
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title ?? `#${r.id}`,
    photoUrl: r.photoUrls?.[0] ?? null,
    city: r.location?.city ?? null,
  }));
}

// ============================================
// SEARCH
// ============================================

export async function searchListings(params: {
  query?: string;
  location?: string;
  checkIn?: Date;
  checkOut?: Date;
  guests?: number;
  priceMin?: number;
  priceMax?: number;
  propertyType?: PropertyType;
  amenities?: Amenity[];
  instantBook?: boolean;
  page?: number;
  limit?: number;
}) {
  const {
    query,
    location,
    guests,
    priceMin,
    priceMax,
    propertyType,
    amenities,
    instantBook,
    page = 1,
    limit = 20,
  } = params;

  try {
    const where: Prisma.ListingWhereInput = {
      isPublished: true,
      draft: false,
    };

    // Text search
    if (query) {
      const sanitizedQuery = sanitizeInput(query);
      where.OR = [
        { title: { contains: sanitizedQuery, mode: "insensitive" } },
        { description: { contains: sanitizedQuery, mode: "insensitive" } },
      ];
    }

    // Location search
    if (location) {
      const sanitizedLocation = sanitizeInput(location);
      where.location = {
        is: {
          OR: [
            { city: { contains: sanitizedLocation, mode: "insensitive" } },
            { state: { contains: sanitizedLocation, mode: "insensitive" } },
            { country: { contains: sanitizedLocation, mode: "insensitive" } },
          ],
        },
      };
    }

    // Guest count
    if (guests) {
      where.guestCount = { gte: guests };
    }

    // Price range
    if (priceMin !== undefined || priceMax !== undefined) {
      where.pricePerNight = {
        ...(priceMin !== undefined && { gte: priceMin }),
        ...(priceMax !== undefined && { lte: priceMax }),
      };
    }

    // Property type
    if (propertyType) {
      where.propertyType = propertyType;
    }

    // Amenities
    if (amenities && amenities.length > 0) {
      where.amenities = { hasEvery: amenities };
    }

    // Instant book
    if (instantBook !== undefined) {
      where.instantBook = instantBook;
    }

    const [listings, total] = await Promise.all([
      db.listing.findMany({
        where,
        include: {
          location: true,
          host: {
            select: {
              id: true,
              email: true,
              phoneNumber: true,
              username: true,
              image: true,
            },
          },
        },
        orderBy: [
          { averageRating: "desc" },
          { numberOfReviews: "desc" },
          { createdAt: "desc" },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.listing.count({ where }),
    ]);

    return {
      listings,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  } catch (error) {
    logger.error("Error searching listings:", error);
    throw new Error(
      `Failed to search listings: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}
