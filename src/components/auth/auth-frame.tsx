"use client";

import "./auth.css";

import Link from "next/link";
import { useSession } from "next-auth/react";

import { MkanLogo } from "@/components/atom/mkan-logo";
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav";
import Footer from "@/components/site/footer";
import { GuestGlyph, MenuGlyph } from "@/components/template/header/menu-glyphs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";

const CIRCLE = "grid size-10 place-items-center rounded-full bg-[#f2f2f2] text-[#222222] outline-none hover:bg-[#ebebeb] cursor-pointer";

/** Header without the search pill, which ListingsHeader cannot drop. */
function AuthHeader() {
  const dict = useDictionary();
  const { locale } = useLocale();
  const { data: session } = useSession();
  const becomeHost = dict.siteFooter?.becomeHost ?? "Become a host";
  const login = dict.home?.nav?.login ?? "Log in";

  const links = [
    { href: `/${locale}/help`, label: dict.siteFooter?.helpCenter ?? "Help Center" },
    { href: `/${locale}/host`, label: becomeHost },
    ...(session?.user
      ? [{ href: `/${locale}/profile/about`, label: dict.home?.nav?.profile ?? "Profile" }]
      : [
          { href: `/${locale}/login`, label: login },
          { href: `/${locale}/join`, label: dict.auth?.dontHaveAccount ?? "Create an account" },
        ]),
  ];

  return (
    <header className="auth-bar home-gutter">
      <Link href={`/${locale}`} aria-label={dict.navigation?.logoAlt ?? "Mkan Logo"}>
        <MkanLogo />
      </Link>
      <div className="flex items-center gap-3">
        <Link
          href={`/${locale}/host`}
          className="rounded-full px-3 py-[11px] hover:bg-[#f7f7f7] text-[#222222]"
          style={{ fontSize: 14, lineHeight: "18px", fontWeight: 500 }}
        >
          {becomeHost}
        </Link>
        <Link
          href={session?.user ? `/${locale}/profile/about` : `/${locale}/login`}
          aria-label={session?.user ? dict.home?.nav?.profile ?? "Profile" : login}
          className={CIRCLE}
        >
          <GuestGlyph />
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={dict.navigation?.mainMenu ?? "Main navigation menu"} className={CIRCLE}>
              <MenuGlyph size={16} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="bg-white py-2" style={{ width: 240, borderRadius: 12 }}>
            {links.map((l) => (
              <DropdownMenuItem key={l.href} asChild>
                <Link href={l.href} className="cursor-pointer px-4 py-2.5 text-sm">
                  {l.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

/** Every (auth) page sits in this: header and card on desktop, a bare column on phones. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell bg-white">
      <AuthHeader />
      <main id="main-content" className="auth-area">
        <div className="auth-card">
          <div className="auth-mark">
            <MkanLogo nameClassName="hidden" />
          </div>
          {children}
        </div>
      </main>
      {/* Also carries "Report an issue". */}
      <Footer />
      <HomeBottomNav />
    </div>
  );
}
