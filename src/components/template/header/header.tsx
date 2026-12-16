"use client";

import { NAVBAR_HEIGHT } from "@/lib/constants";
import Image from "next/image";
import Link from "next/link";
import React from "react";
import { Button } from "../../ui/button";
import { useSession, signOut } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { SidebarTrigger } from "../../ui/sidebar";
import { ALL_NAVIGATION_ITEMS } from "./constant";
import { useCurrentUser } from "../../auth/use-current-user";
import MobileNav from "./mobile-nav";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useCountry } from "@/hooks/use-country";
import { useDictionary } from "@/components/internationalization/dictionary-context";

const SiteHeader = () => {
  const { data: session, status } = useSession();
  const currentUser = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();

  const isDashboardPage =
    pathname.includes("/managers") || pathname.includes("/tenants") || pathname.includes("/offices");
  // The transport landing overlays this header on its dark hero exactly like
  // the homes landing does, so it gets the same transparent white-text look.
  const isTransportLanding = /^\/(en|ar)\/travel\/?$/.test(pathname ?? "");
  // "/country-rw": the Rwanda host's home renders from that internal page (proxy rewrite); tolerate it in
  // case the server-side pathname is the rewritten one.
  const isLandingPage = pathname === "/" || /^\/(en|ar)(\/country-rw)?$/.test(pathname ?? "") || isTransportLanding;
  const currentLocale = pathname.startsWith('/ar') ? 'ar' : 'en';
  const dict = useDictionary();
  const country = useCountry();

  const handleSignOut = async () => {
    await signOut({
      callbackUrl: "/",
      redirect: true
    });
  };

  const isAuthenticated = status === "authenticated" && currentUser;

  // Filter out login/join and host items - they'll be shown separately based on auth state
  const filteredNavItems = ALL_NAVIGATION_ITEMS.filter(item => {
    return item.href !== "/login" && item.href !== "/join" && item.href !== "/host" && !(country === "RW" && item.href === "/travel");
  });

  return (
    <div
      className={`top-0 start-0 w-full z-50 ${
        isLandingPage ? "bg-transparent" : "bg-white"
      }`}
      style={{ height: `${NAVBAR_HEIGHT}px` }}
    >
      <div className="layout-container flex justify-between items-center w-full py-3">
        <div className="flex items-center gap-4 md:gap-6">
          {isDashboardPage && (
            <div className="md:hidden">
              <SidebarTrigger />
            </div>
          )}
          <Link
            href="/"
            className="cursor-pointer hover:!text-primary-300"
            scroll={false}
          >
            <div className="flex items-center gap-2">
              <Image
                src="/logo.svg"
                alt={dict.navigation?.logoAlt ?? "Mkan Logo"}
                width={20}
                height={20}
                className={`w-4.5 h-4.5 ${isLandingPage ? "invert" : ""}`}
              />
              <div className={`text-xl font-bold ${
                isLandingPage ? "text-white" : "text-primary-700"
              }`}>
                {/* i18n-exempt — brand wordmark */}
                {currentLocale === 'ar' ? (dict.navigation?.brandName ?? "مكان") : (<>Mk<span className={`font-light hover:!text-primary-300 ${isLandingPage ? "text-white" : "text-secondary-500"}`}>an</span></>)}
              </div>
            </div>
          </Link>
          {isDashboardPage && session?.user && (
            <Button
              variant="secondary"
              className="md:ms-4 bg-primary-50 text-primary-700 hover:bg-secondary-500 hover:text-primary-50"
              onClick={() =>
                router.push(
                  session.user.role?.toLowerCase() === "manager"
                    ? "/managers/newproperty"
                    : "/search"
                )
              }
            >
              {session.user.role?.toLowerCase() === "manager" ? (
                <>
                  <Plus className="h-4 w-4" />
                  <span className="hidden md:block ms-2">
                    {dict.navigation?.addNewProperty ?? "Add New Property"}
                  </span>
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  <span className="hidden md:block ms-2">
                    {dict.navigation?.searchProperties ?? "Search Properties"}
                  </span>
                </>
              )}
            </Button>
          )}
        </div>

        {/* Desktop Navigation Links - Hidden on mobile */}
        <nav className="hidden md:flex items-center gap-6">
          {/* Become a Host - direct link */}
          <Link
            href={`/${currentLocale}/host`}
            className={`text-sm font-light ${isLandingPage ? "text-white" : "text-gray-700"} hover:opacity-80`}
          >
            {dict.navigation?.becomeHost ?? "Become a host"}
          </Link>

          {filteredNavItems.map((item, index) => {
            const commonClasses = `text-sm font-light ${isLandingPage ? "text-white" : "text-gray-700"} hover:opacity-80`;
            const currentLocale = pathname?.startsWith("/ar") ? "ar" : "en";
            // Dictionary first, constant pair as the fallback — so a nav label
            // is translated the same way every other string on the page is.
            const label =
              (item.dictKey
                ? (dict.navigation as Record<string, string> | undefined)?.[item.dictKey]
                : undefined) ??
              (currentLocale === "ar" ? item.labelAr || item.label : item.label);

            // If item has href, render as Link
            if (item.href) {
              const localizedHref = `/${currentLocale}${item.href}`;
              return (
                <Link key={item.href || index} href={localizedHref} className={commonClasses} {...(item.href === "/travel" ? { "data-sd-only": "" } : {})}>
                  {label}
                </Link>
              );
            }

            // If no href, render as display text (skip "English" - handled by LanguageSwitcher)
            if (item.label === "English") return null;

            return (
              <span key={index} className={commonClasses}>
                {label}
              </span>
            );
          })}

          {/* Language Switcher */}
          <LanguageSwitcher
            variant="text"
            className={`text-sm font-light ${isLandingPage ? "text-white" : "text-gray-700"}`}
          />

          {/* Auth section - show Login OR Logout based on session */}
          {status === "loading" ? null : isAuthenticated ? (
            <button
              onClick={handleSignOut}
              className={`text-sm font-light ${isLandingPage ? "text-white" : "text-gray-700"} hover:opacity-80`}
            >
              {dict.navigation?.logout ?? "Logout"}
            </button>
          ) : (
            <Link
              href={`/${currentLocale}/login`}
              className={`text-sm font-light ${isLandingPage ? "text-white" : "text-gray-700"} hover:opacity-80`}
            >
              {dict.navigation?.signIn ?? "Login"}
            </Link>
          )}
        </nav>

        {/* Mobile Navigation - Shows only on mobile */}
        <MobileNav isLandingPage={isLandingPage} />
      </div>
    </div>
  );
};

export default SiteHeader;
