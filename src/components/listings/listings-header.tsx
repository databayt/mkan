"use client";
import { cdn } from "@/lib/cdn";
import { PHASE1 } from "@/config/phase-flags";

import React, { useEffect, useCallback, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Search } from "lucide-react";
import { useSession, signOut } from "next-auth/react";
import { useLocale } from "@/components/internationalization/use-locale";
import { useDictionary } from "@/components/internationalization/use-dictionary";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { animate, motion, AnimatePresence, useMotionValue, type MotionStyle } from "framer-motion";
import { MkanLogo } from "@/components/atom/mkan-logo";
import BigSearch from "@/components/template/search/big-search";
import SmallSearch from "@/components/template/search/small-search";
import SearchTabs from "@/components/template/search/search-tabs";
import LocaleCurrencyDialog from "@/components/template/search/locale-currency-dialog";
import { SdOnly } from "@/components/country-only";
import useSearchHeaderStore, { type SearchSegment } from "@/hooks/useSearchHeaderStore";

const dropdownTranslations = {
  en: {
    languages: "Languages & currency",
    becomeHost: "Become a host",
    switchToHosting: "Switch to hosting",
    helpCenter: "Help Center",
    becomeHostDesc: "It's easy to start hosting and earn extra income.",
    referHost: "Refer a Host",
    findCoHost: "Find a co-host",
    giftCards: "Gift cards",
    loginOrSignup: "Log in or sign up",
    logout: "Log out",
    messages: "Messages",
    trips: "Trips",
    wishlists: "Wishlists",
    favorites: "Favorites",
    profile: "Profile",
    manageListings: "Manage listings",
    account: "Account",
    travel: "Travel",
  },
  ar: {
    languages: "اللغات والعملة",
    becomeHost: "كن مضيفاً",
    switchToHosting: "التبديل إلى الاستضافة",
    helpCenter: "مركز المساعدة",
    becomeHostDesc: "من السهل البدء في الاستضافة وكسب دخل إضافي.",
    referHost: "إحالة مضيف",
    findCoHost: "البحث عن مضيف مشارك",
    giftCards: "بطاقات الهدايا",
    loginOrSignup: "تسجيل الدخول أو إنشاء حساب",
    logout: "تسجيل الخروج",
    messages: "الرسائل",
    trips: "الرحلات",
    wishlists: "قوائم الرغبات",
    favorites: "المفضلة",
    profile: "الملف الشخصي",
    manageListings: "إدارة العقارات",
    account: "الحساب",
    travel: "السفر",
  },
  rw: {
    languages: "Indimi n'ifaranga",
    becomeHost: "Aba umucumbikiye",
    switchToHosting: "Hindukira ku gucumbikira",
    helpCenter: "Ikigo cy'ubufasha",
    becomeHostDesc: "Biroroshye gutangira gucumbikira no kubona amafaranga y'inyongera.",
    referHost: "Tumira umucumbikira",
    findCoHost: "Shaka umufatanyabikorwa mu gucumbikira",
    giftCards: "Amakarita y'impano",
    loginOrSignup: "Injira cyangwa wiyandikishe",
    logout: "Sohoka",
    messages: "Ubutumwa",
    trips: "Ingendo",
    wishlists: "Urutonde rw'ibyifuzo",
    favorites: "Ibyo ukunda",
    profile: "Umwirondoro",
    manageListings: "Gucunga ibyashyizweho",
    account: "Konti",
    travel: "Gutembera",
  },
  fr: {
    languages: "Langues et devise",
    becomeHost: "Devenir hôte",
    switchToHosting: "Passer en mode hôte",
    helpCenter: "Centre d'aide",
    becomeHostDesc: "Il est facile de se lancer dans l'hébergement et de gagner un revenu complémentaire.",
    referHost: "Parrainer un hôte",
    findCoHost: "Trouver un co-hôte",
    giftCards: "Cartes cadeaux",
    loginOrSignup: "Connexion ou inscription",
    logout: "Déconnexion",
    messages: "Messages",
    trips: "Voyages",
    wishlists: "Favoris",
    favorites: "Coups de cœur",
    profile: "Profil",
    manageListings: "Gérer les annonces",
    account: "Compte",
    travel: "Voyager",
  },
} as const;

// The bar's morph, fitted to Airbnb's frames (2026-12-17): three critically damped
// springs. Going down the width runs ahead and the bottom edge trails; going up they
// move together. 0 = big bar, 1 = pill; styles/home.css draws everything from them.
const spring = (w: number, delay = 0) => ({ type: "spring" as const, stiffness: w * w, damping: 2 * w, mass: 1, restDelta: 0.001, restSpeed: 0.01, delay });
const COLLAPSE = { w: spring(26), y: spring(17), h: spring(17, 0.05) };
const EXPAND = { w: spring(17), y: spring(17), h: spring(17) };

// Hysteresis band prevents flicker when the user hovers near the threshold.
// Collapse once we pass COLLAPSE_AT, re-expand only after we come back under EXPAND_AT.
const COLLAPSE_AT = 80;
const EXPAND_AT = 20;

// Airbnb account-menu row, measured from the live site (2026-06-27): full-width
// hover, 24px text inset (px-6), 14px / weight-400 / #222 text, #f7f7f7 hover.
// Separators are full-bleed #dddddd (not a Tailwind token → set via inline style).
const MENU_ROW =
  "flex items-center gap-3 px-6 py-2 text-sm font-normal text-[#222222] hover:bg-[#f7f7f7] focus:bg-[#f7f7f7] transition-colors cursor-pointer outline-none";
const MENU_SEP_STYLE = { backgroundColor: "#dddddd", margin: 0 } as const;
// width/radius are set inline because brand-new arbitrary utilities
// (w-[265px], rounded-xl-override) silently fail to generate under Turbopack.
const MENU_CARD_STYLE = {
  width: "265px",
  borderRadius: "12px",
  boxShadow: "0 2px 16px rgba(0,0,0,0.12)",
} as const;

// Account-menu icons live in the shared menu-glyphs module (Airbnb's literal
// header glyphs — the hamburger, close and globe are their path data and
// stroke widths; the rest is the same 32-grid DLS style, plus the authentic
// Help "?"). Also used by the mobile menu sheet.
import {
  GlobeGlyph,
  GuestGlyph,
  MenuGlyph,
  WishlistGlyph,
  TripsGlyph,
  ProfileGlyph,
  AccountGlyph,
  LogoutGlyph,
  HelpGlyph,
  BusGlyph,
} from "@/components/template/header/menu-glyphs";

interface ListingsHeaderProps {
  /**
   * When true (listing-detail / secondary pages) the header renders the compact
   * search pill at ALL times and only unfolds into the big search when the user
   * actively clicks it — there is no scroll-driven expand/collapse. On /listings
   * this stays false so the big search shows at the top of the page and morphs
   * down to the pill as the user scrolls.
   */
  disableScrollExpand?: boolean;
  /**
   * The results page: the compact pill on the wide grid, filled with the search on
   * screen, and a row (the filters) under the bar that folds away while the big search is open.
   */
  search?: { values: { location?: string; dates?: string; guests?: string }; row: React.ReactNode };
}

const ListingsHeader = ({ disableScrollExpand: compactOnly = false, search }: ListingsHeaderProps) => {
  const disableScrollExpand = compactOnly || !!search;
  // Home, /listings and /search share the wide bar; detail pages keep the contained one.
  const wide = !disableScrollExpand || !!search;
  const { data: session, status } = useSession();
  const { locale } = useLocale();
  const dict = useDictionary();
  const labels = dropdownTranslations[locale] || dropdownTranslations.en;

  // Signed-in identity drives the right-side cluster: the "Become a host" link
  // flips to "Switch to hosting", and the globe (language/currency) is replaced
  // by the account avatar. `initial` is the avatar fallback when there's no
  // profile photo (mirrors the host header's avatar).
  const isAuthed = !!session?.user;
  const initial = (
    session?.user?.name?.[0] ??
    session?.user?.email?.[0] ??
    "A"
  ).toUpperCase();

  const handleSignOut = async () => {
    await signOut({
      callbackUrl: "/",
      redirect: true
    });
  };

  const {
    isExpanded: isExpandedRaw,
    isOverlayActive,
    initialSegment,
    setScrollExpanded,
    expandFromSmallSearch,
    collapse,
  } = useSearchHeaderStore();

  // On detail/secondary pages (disableScrollExpand) the big search must never
  // appear from scroll or the shared store's default — only when the user opens
  // it (overlay active). Deriving "expanded" from the overlay alone keeps the
  // compact pill on first paint (no flash) and feeds every animation below. On
  // /listings it tracks the store exactly as before.
  const isExpanded = disableScrollExpand ? isOverlayActive : isExpandedRaw;

  const tw = useMotionValue(isExpanded ? 0 : 1);
  const ty = useMotionValue(isExpanded ? 0 : 1);
  const th = useMotionValue(isExpanded ? 0 : 1);
  // While moving, one shell stands in for both bars (see .hdr-shell).
  const [moving, setMoving] = useState(false);
  // Set in the same render as the change: a frame later, neither bar would be on screen.
  const [shown, setShown] = useState(isExpanded);
  if (shown !== isExpanded) {
    setShown(isExpanded);
    setMoving(true);
  }
  const settled = useRef(isExpanded);
  useEffect(() => {
    if (settled.current === isExpanded) return;
    settled.current = isExpanded;
    const to = isExpanded ? 0 : 1;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      [tw, ty, th].forEach((v) => v.set(to));
      const done = requestAnimationFrame(() => setMoving(false));
      return () => cancelAnimationFrame(done);
    }
    const k = isExpanded ? EXPAND : COLLAPSE;
    const runs = [animate(tw, to, k.w), animate(ty, to, k.y), animate(th, to, k.h)];
    let live = true;
    void Promise.all(runs).then(() => live && setMoving(false));
    return () => {
      live = false;
      runs.forEach((r) => r.stop());
    };
  }, [isExpanded, tw, ty, th]);

  // The shell lands on the pill's real width, which follows the language and the search.
  const [localeOpen, setLocaleOpen] = useState(false);
  const smallRef = useRef<HTMLDivElement>(null);
  const [smallWidth, setSmallWidth] = useState(376);
  useEffect(() => {
    const el = smallRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSmallWidth(el.offsetWidth || 376));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    // Detail header: no scroll-driven expand/collapse — the pill stays put and
    // only the user's click opens the big search.
    if (disableScrollExpand) return;

    let ticking = false;
    let wasExpanded = window.scrollY < COLLAPSE_AT;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        if (wasExpanded && y > COLLAPSE_AT) {
          wasExpanded = false;
          setScrollExpanded(false);
        } else if (!wasExpanded && y < EXPAND_AT) {
          wasExpanded = true;
          setScrollExpanded(true);
        }
      });
    };

    // Sync initial state with current scroll position in case the user
    // landed deep-linked with scroll already past the threshold.
    if (window.scrollY > COLLAPSE_AT) {
      wasExpanded = false;
      setScrollExpanded(false);
    } else {
      setScrollExpanded(true);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [setScrollExpanded, disableScrollExpand]);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOverlayActive) {
        collapse();
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOverlayActive, collapse]);

  // Reserve the scrollbar gutter while locking scroll. Without this, the
  // vertical scrollbar disappears and the max-w-7xl container re-centers,
  // shifting the header ~15px horizontally.
  useEffect(() => {
    if (isOverlayActive) {
      const scrollbarWidth =
        window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = "hidden";
      if (scrollbarWidth > 0) {
        document.body.style.paddingInlineEnd = `${scrollbarWidth}px`;
      }
    } else {
      document.body.style.overflow = "";
      document.body.style.paddingInlineEnd = "";
    }
    return () => {
      document.body.style.overflow = "";
      document.body.style.paddingInlineEnd = "";
    };
  }, [isOverlayActive]);

  // The search store is a module-level singleton shared by every header
  // instance, so an overlay left open while the user navigates (e.g. clicks the
  // logo or a result with the big search expanded) would otherwise carry its
  // active scrim onto the next page. Collapse on unmount to hand the next route
  // a clean, pill-only state.
  useEffect(() => {
    return () => collapse();
  }, [collapse]);

  const handleSmallSearchClick = useCallback(
    (segment?: SearchSegment) => {
      expandFromSmallSearch(segment);
    },
    [expandFromSmallSearch]
  );

  const handleOverlayClick = useCallback(() => {
    collapse();
  }, [collapse]);

  return (
    <>
      <AnimatePresence>
        {isOverlayActive && (
          <motion.div
            className="fixed inset-0 bg-black/40 z-40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            onClick={handleOverlayClick}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* The box keeps the bar's full height, so the page never jumps while the bar shrinks. */}
      <div className={search ? "hdr-box hdr-box-search" : wide ? "hdr-box" : "hdr-box hdr-box-compact"}>
      <motion.header
        className={`hdr bg-white ${isOverlayActive ? "shadow-xl" : ""}`}
        data-moving={moving || undefined}
        data-open={isOverlayActive || undefined}
        data-rest={moving ? undefined : isExpanded ? "big" : "small"}
        style={{ "--tw": tw, "--ty": ty, "--th": th, "--sw": `${smallWidth}px` } as unknown as MotionStyle}
      >
        <div className={wide ? "home-gutter" : "max-w-screen-xl mx-auto px-6 md:px-12"}>
          <div className="relative flex items-center hdr-bar">
            {/* Left side - Logo - Fixed Position */}
            <div className="flex items-center w-1/3">
              <Link
                href="/"
                className="cursor-pointer"
                aria-label={dict?.navigation?.logoAlt ?? "Mkan Logo"}
                scroll={false}
              >
                <MkanLogo nameClassName={wide ? "hidden lg:block" : ""} />
              </Link>
            </div>

            {/* Centre slot: the tabs slide up and fade as the bar shrinks. */}
            <div className="flex-1 flex justify-center items-center relative h-12">
              <div className="hdr-tabs absolute" inert={!isExpanded}>
                <SearchTabs />
              </div>
            </div>

            {/* Right side - User Controls - Fixed Position */}
            <div className="flex items-center justify-end gap-3 w-1/3">
              {/* Right-side text link — "Become a host" for guests, flips to
                  "Switch to hosting" once signed in (→ the host dashboard). */}
              <Link
                href={isAuthed ? `/${locale}/hosting` : `/${locale}/host`}
                data-agent-panel-hide
                className={`rounded-full text-sm transition-colors whitespace-nowrap ${
                  wide
                    ? "hidden px-3 py-[11px] font-medium leading-[18px] text-[#222222] hover:bg-[#f7f7f7] lg:inline-block"
                    : "hidden px-4 py-2.5 font-semibold text-gray-800 hover:bg-gray-100/50 sm:inline-block"
                }`}
              >
                {isAuthed ? labels.switchToHosting : labels.becomeHost}
              </Link>

              {/* Guest → log in or sign up; language & currency is a row of the menu.
                  Signed in → account avatar linking to the profile/account page
                  (40px circle to match the globe + hamburger footprint). */}
              {isAuthed ? (
                <Link
                  href={`/${locale}/profile/about`}
                  aria-label={labels.account}
                  className="rounded-full outline-none transition-opacity hover:opacity-90"
                >
                  <Avatar className="size-10">
                    <AvatarImage src={session?.user?.image || ""} alt={labels.account} />
                    <AvatarFallback className="bg-gray-900 text-white text-sm font-medium">
                      {initial}
                    </AvatarFallback>
                  </Avatar>
                </Link>
              ) : (
                <Link
                  href={`/${locale}/login`}
                  aria-label={labels.loginOrSignup}
                  className="grid size-10 place-items-center rounded-full bg-[#f2f2f2] text-[#222222] outline-none transition-colors hover:bg-[#ebebeb]"
                >
                  <GuestGlyph />
                </Link>
              )}

              {/* User Dropdown Trigger — 40px circle, #f2f2f2≈gray-100, 16px
                  hamburger (Airbnb's logged-out account button). */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    aria-label={dict?.navigation?.mainMenu ?? "Main navigation menu"}
                    className="w-10 h-10 bg-[#f2f2f2] hover:bg-[#ebebeb] rounded-full flex items-center justify-center transition-colors cursor-pointer outline-none"
                  >
                    <MenuGlyph size={16} />
                  </button>
                </DropdownMenuTrigger>
                {/* Card mirrors the live popover: 265px wide, 12px radius,
                    12px vertical padding, no border, soft single-layer shadow. */}
                <DropdownMenuContent
                  align="end"
                  sideOffset={8}
                  className="bg-white p-0 py-3 border-0 overflow-hidden z-[100]"
                  style={MENU_CARD_STYLE}
                >
                  <DropdownMenuItem onSelect={() => setLocaleOpen(true)} className={MENU_ROW}>
                    <GlobeGlyph />
                    <span>{labels.languages}</span>
                  </DropdownMenuItem>

                  {/* Top section mirrors the live menu: when SIGNED IN, Airbnb
                      surfaces the traveler's personal links here (Wishlists,
                      Trips, Profile, Account); when SIGNED OUT it leads with the
                      Help Center promo. The shared host/discovery rows below are
                      identical in both states — only this top block swaps. */}
                  {isAuthed ? (
                    <>
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/tenants/favorites`} className={MENU_ROW}>
                          <WishlistGlyph />
                          <span>{labels.wishlists}</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/tenants/trips`} className={MENU_ROW}>
                          <TripsGlyph />
                          <span>{labels.trips}</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/profile/about`} className={MENU_ROW}>
                          <ProfileGlyph />
                          <span>{labels.profile}</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/tenants/settings`} className={MENU_ROW}>
                          <AccountGlyph />
                          <span>{labels.account}</span>
                        </Link>
                      </DropdownMenuItem>
                    </>
                  ) : (
                    /* Help Center — authentic Airbnb "?" glyph leading, then
                       label (icon-left, regular weight, #222) as on the live menu. */
                    <DropdownMenuItem asChild>
                      <Link href={`/${locale}/help`} className={MENU_ROW}>
                        <HelpGlyph />
                        <span>{labels.helpCenter}</span>
                      </Link>
                    </DropdownMenuItem>
                  )}

                  {/* Travel — the intercity bus vertical. A peer product to
                      homes rather than a discovery link, so it sits in the top
                      block instead of down with refer / co-host / gift cards.
                      Mirrors the row in the mobile menu sheet. */}
                  <SdOnly>
                    <DropdownMenuItem asChild>
                      <Link href={`/${locale}/travel`} className={MENU_ROW}>
                        <BusGlyph />
                        <span>{labels.travel}</span>
                      </Link>
                    </DropdownMenuItem>
                  </SdOnly>

                  <DropdownMenuSeparator className="h-px" style={MENU_SEP_STYLE} />

                  {/* Become a host — plain row (no tint): 14/500 title, 12/400
                      #6a6a6a subtitle, 48px waving-host image trailing. */}
                  <DropdownMenuItem asChild>
                    <Link
                      href={`/${locale}/host`}
                      className="flex items-center gap-2 px-6 py-1 hover:bg-[#f7f7f7] focus:bg-[#f7f7f7] transition-colors cursor-pointer outline-none"
                    >
                      <div className="flex-1">
                        <div
                          className="text-sm"
                          style={{ fontWeight: 500, color: "#222222", lineHeight: "18px" }}
                        >
                          {labels.becomeHost}
                        </div>
                        <div
                          className="text-xs mt-0.5"
                          style={{ fontWeight: 400, color: "#6a6a6a", lineHeight: "16px" }}
                        >
                          {labels.becomeHostDesc}
                        </div>
                      </div>
                      <div className="relative w-12 h-12 flex-shrink-0">
                        <Image
                          src={cdn.product("images/host_waving.png")}
                          alt={dict?.navigation?.wavingHostAlt ?? "Waving host"}
                          fill
                          sizes="48px"
                          className="object-contain"
                        />
                      </div>
                    </Link>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator className="h-px" style={MENU_SEP_STYLE} />

                  {PHASE1.showUnbuiltPrograms && (
                    <>
                      {/* Refer a Host */}
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/refer`} className={MENU_ROW}>
                          <span>{labels.referHost}</span>
                        </Link>
                      </DropdownMenuItem>

                      {/* Find a co-host */}
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/co-hosts`} className={MENU_ROW}>
                          <span>{labels.findCoHost}</span>
                        </Link>
                      </DropdownMenuItem>

                      {/* Gift cards */}
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/giftcards`} className={MENU_ROW}>
                          <span>{labels.giftCards}</span>
                        </Link>
                      </DropdownMenuItem>

                      <DropdownMenuSeparator className="h-px" style={MENU_SEP_STYLE} />
                    </>
                  )}

                  {/* Help Center — for signed-in users it lives down here (the
                      personal links took the top slot); guests already saw it at
                      the top, so it's only rendered in the authed branch. */}
                  {isAuthed && (
                    <>
                      <DropdownMenuItem asChild>
                        <Link href={`/${locale}/help`} className={MENU_ROW}>
                          <HelpGlyph />
                          <span>{labels.helpCenter}</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="h-px" style={MENU_SEP_STYLE} />
                    </>
                  )}

                  {/* Auth section — sign-out (logged in) or log in / sign up
                      (logged out). The signed-in personal links now live at the
                      top of the menu, mirroring Airbnb. */}
                  {status === "loading" ? null : session?.user ? (
                    <DropdownMenuItem
                      onClick={handleSignOut}
                      className={MENU_ROW}
                    >
                      <LogoutGlyph />
                      <span>{labels.logout}</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem asChild>
                      <Link href={`/${locale}/login`} className={MENU_ROW}>
                        <span>{labels.loginOrSignup}</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <LocaleCurrencyDialog open={localeOpen} onOpenChange={setLocaleOpen} />
            </div>
          </div>
        </div>

        <div className="hdr-spacer" />
        {search && <div className="hdr-row" inert={isExpanded}>{search.row}</div>}
        <div aria-hidden className="hdr-shell">
          <span className="hdr-shell-cta">
            <Search className="size-4" strokeWidth={2.5} />
          </span>
        </div>
        <div className="hdr-big" inert={!isExpanded}>
          <div className="hdr-big-inner">
            <BigSearch onClose={handleOverlayClick} isActive={isExpanded} openTo={initialSegment} />
          </div>
        </div>
        <div ref={smallRef} className="hdr-small" inert={isExpanded}>
          <SmallSearch onExpand={handleSmallSearchClick} withIcon={wide} searchValues={search?.values} dated={!!search} />
        </div>
      </motion.header>
      </div>
    </>
  );
};

export default ListingsHeader;
