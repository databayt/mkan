"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";

import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import type { HelpTab } from "./tabs";

/** Under the tabs: the login band, or a real shortcut once signed in. */
export default function Band({ tab }: { tab: HelpTab }) {
  const dict = useDictionary();
  const { locale } = useLocale();
  const { status } = useSession();

  const copy =
    status !== "authenticated"
      ? {
          title: dict.help?.band?.title ?? "We're here for you",
          body: dict.help?.band?.body ?? "Log in to get help with your trips, listings and account.",
          button: dict.help?.band?.button ?? "Log in or sign up",
          href: `/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/help`)}`,
        }
      : tab === "guest"
        ? {
            title: dict.help?.signedIn?.tripsTitle ?? "Your trips",
            body: dict.help?.signedIn?.tripsBody ?? "Your trips are listed on your Trips page.",
            button: dict.help?.signedIn?.goToTrips ?? "Go to Trips",
            href: `/${locale}/tenants/trips`,
          }
        : {
            title: dict.help?.signedIn?.listingsTitle ?? "Your listings",
            body: dict.help?.signedIn?.listingsBody ?? "Edit photos, price and availability from hosting.",
            button: dict.help?.signedIn?.goToListings ?? "Go to listings",
            href: `/${locale}/hosting/listings`,
          };

  return (
    <div className="help-band">
      <div className="help-band-text">
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
      </div>
      <Link href={copy.href} prefetch={false}>
        {copy.button}
      </Link>
    </div>
  );
}
