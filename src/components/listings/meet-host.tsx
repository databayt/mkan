"use client"

import { Shield } from "lucide-react"
import { SuperhostSimple } from "@/components/atom/icons"
import { useDictionary } from "@/components/internationalization/dictionary-context"
import { PHASE1 } from "@/config/phase-flags"
import ContactHostDialog from "./contact-host-dialog"
import HostAvatar from "./host-avatar"

interface MeetHostUser {
  username: string | null;
  email?: string | null;
  image?: string | null;
}

interface MeetHostProps {
  /** Needed to open an inquiry thread against this listing. */
  listingId: number;
  hostUser?: MeetHostUser | null;
  reviewsCount?: number;
  averageRating?: number;
  hostingMonths?: number;
  superhost?: boolean;
}

export default function MeetHost({
  listingId,
  hostUser,
  reviewsCount,
  averageRating,
  hostingMonths,
  superhost = false,
}: MeetHostProps) {
  const dict = useDictionary()
  const host = dict.rental?.host as Record<string, any> | undefined
  const displayName =
    hostUser?.username ?? hostUser?.email?.split("@")[0] ?? host?.hostFallback ?? "Host";
  return (
    <section className="border-b border-[#DDDDDD] py-12">
      <h2 className="room-h2 mb-8">{host?.meetYourHost}</h2>

      <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
        {/* Left side - Host profile: only what we know (name, photo, superhost, real counts) */}
        <div className="w-full max-w-[380px] rounded-[32px] border px-10 py-6 shadow-lg">
          <div className="flex items-center gap-10">
            <div className="flex flex-col items-center">
              <div className="mb-4 size-20 overflow-hidden rounded-full bg-gray-200">
                <HostAvatar name={displayName} image={hostUser?.image} size={80} />
              </div>
              <h3 className="text-3xl font-semibold text-gray-900">{displayName}</h3>
              {superhost && (
                <div className="flex items-center gap-1 text-gray-600">
                  <SuperhostSimple className=" " />
                  <span className="text-xs">{host?.superhost}</span>
                </div>
              )}
            </div>

            {/* Statistics with dividers */}
            <div className="flex flex-1 flex-col gap-2">
              {typeof reviewsCount === "number" && (
                <>
                  <div>
                    <strong className="text-xl font-bold">{reviewsCount}</strong>
                    <p className="-mt-1 text-xs">{host?.reviews}</p>
                  </div>
                  <div className="h-px w-24 bg-gray-300" />
                </>
              )}

              {typeof averageRating === "number" && averageRating > 0 && (
                <>
                  <div className="leading-none">
                    <strong className="text-xl font-bold">{averageRating.toFixed(1)}</strong>
                    <p className="-mt-1 text-xs">{host?.rating}</p>
                  </div>
                  <div className="h-px w-24 bg-gray-300" />
                </>
              )}

              {typeof hostingMonths === "number" && (
                <div className="leading-none">
                  <strong className="text-xl font-bold">{hostingMonths}</strong>
                  <p className="-mt-1 text-xs">{host?.monthsHosting}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right side */}
        <div className="space-y-4">
          {superhost && (
            <div>
              <h3 className="mb-2 text-base font-semibold">{host?.isSuperhost?.replace("{name}", displayName)}</h3>
              <p className="text-sm leading-relaxed">{host?.superhostDescription}</p>
            </div>
          )}

          {/* Message host — wired to createConversation (message-actions.ts).
              Until that action existed a guest could not open a thread at all. */}
          {PHASE1.showMessageHost && (
            <div>
              <ContactHostDialog listingId={listingId} />
            </div>
          )}

          {/* Payment-protection notice — hidden in contact-only phase 1 (no online payment). See phase-flags. */}
          {PHASE1.enableOnlineBooking && (
            <div className="border-t border-gray-200 pt-8">
              <div className="flex items-start gap-3">
                <Shield className="size-8 text-[#e31c5f]" />
                <p className="text-sm leading-relaxed text-gray-700">{host?.paymentProtection}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
