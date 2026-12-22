"use client";

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale } from '@/components/internationalization/use-locale';
import { intlLocale } from '@/lib/i18n/formatters';
import HostDashboard from '@/components/host/host-dashboard';
import { getHostListings } from '@/components/host/actions';
import { getSession, useSession } from 'next-auth/react';
import type { Session } from 'next-auth';
import { HostLanding } from '@/components/host/landing/host-landing';
import type { AreaRents } from '@/lib/pricing/area-rents-pure';

type HostListing = Awaited<ReturnType<typeof getHostListings>>[number];

/** The public page for a visitor, the host's unfinished listings for someone signed in. */
export default function BecomeAHostContent({ rents }: { rents: AreaRents }) {
  const { data, status } = useSession();
  // Right after a sign-in the provider still says "signed out" (see useAuthRedirect), so ask once more.
  const [fresh, setFresh] = useState<Session | null>(null);
  React.useEffect(() => {
    if (status !== 'unauthenticated') return;
    let live = true;
    void getSession().then((s) => live && setFresh(s));
    return () => {
      live = false;
    };
  }, [status]);
  const session = data ?? fresh;
  return session ? <HostHome session={session} /> : <HostLanding rents={rents} />;
}

function HostHome({ session }: { session: Session }) {
  const router = useRouter();
  const { locale: currentLocale } = useLocale();
  const [backendListings, setBackendListings] = useState<HostListing[]>([]);
  const [isCreating, setIsCreating] = useState(false);

  // Load the host's real listings once the session is confirmed. getHostListings
  // resolves the host from auth() server-side, so it needs the session cookie.
  const userId = session?.user?.id;
  React.useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    async function loadListings() {
      try {
        const hostListings = await getHostListings();
        if (!cancelled) setBackendListings(hostListings);
      } catch (error) {
        console.error('Error loading listings:', error);
      }
    }
    loadListings();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Only in-progress (unpublished) listings belong in "Finish your listing" —
  // published ones are managed under /hosting/listings. Mapped to the shape the
  // dashboard card renders (title + start date), newest first (query order).
  const dashboardListings = useMemo(() => {
    const dateLocale = intlLocale(currentLocale);
    return backendListings
      .filter((listing) => !listing.isPublished)
      .map((listing) => {
        const title =
          listing.title ||
          (listing.location
            ? `${listing.location.city}, ${listing.location.state}`
            : '');
        const startDate = new Date(listing.createdAt).toLocaleDateString(
          dateLocale,
          { year: 'numeric', month: 'long', day: 'numeric' }
        );
        const houseTypes = ['Villa', 'Townhouse', 'Cottage', 'Tinyhouse'];
        const type: 'house' | 'listing' =
          listing.propertyType && houseTypes.includes(listing.propertyType)
            ? 'house'
            : 'listing';
        return { id: String(listing.id), title, startDate, type };
      });
  }, [backendListings, currentLocale]);

  const handleListingClick = (id: string) => {
    const backendListing = backendListings.find(
      (listing) => listing.id.toString() === id
    );
    if (backendListing) {
      router.push(`/${currentLocale}/host/${id}/about-place`);
    }
  };

  const handleCreateNew = async () => {
    if (isCreating) return;

    setIsCreating(true);
    // Always navigate to overview page
    router.push(`/${currentLocale}/host/overview`);
    setIsCreating(false);
  };

  const handleCreateFromExisting = () => {
    // TODO: implement create from existing listing
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <HostDashboard
        hostName={session.user?.name || "Host"}
        listings={dashboardListings}
        onListingClick={handleListingClick}
        onCreateNew={handleCreateNew}
        onCreateFromExisting={handleCreateFromExisting}
      />
    </div>
  );
}
