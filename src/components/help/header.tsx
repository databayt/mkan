"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";

import { MkanLogo } from "@/components/atom/mkan-logo";
import { GlobeGlyph, GuestGlyph, MenuGlyph } from "@/components/template/header/menu-glyphs";
import LocaleCurrencyDialog from "@/components/template/search/locale-currency-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";

export default function HelpHeader() {
  const dict = useDictionary();
  const t = dict?.help?.header;
  const { locale } = useLocale();
  const { data: session } = useSession();
  const user = session?.user;

  const links = user
    ? [
        { href: `/${locale}/tenants/trips`, label: dict.help?.signedIn?.goToTrips ?? "Go to Trips" },
        { href: `/${locale}/profile/about`, label: dict.home?.nav?.profile ?? "Profile" },
        { href: `/${locale}/hosting`, label: dict.help?.tabs?.homeHost ?? "Home host" },
      ]
    : [
        { href: `/${locale}/login`, label: dict.help?.band?.button ?? "Log in or sign up" },
        { href: `/${locale}/host`, label: dict.siteFooter?.becomeHost ?? "Become a host" },
      ];

  return (
    <header className="help-bar">
      <Link href={`/${locale}`} className="help-brand">
        <span>
          <MkanLogo nameClassName="hidden" />
        </span>
        <span>{t?.title ?? "Help Center"}</span>
      </Link>
      <div className="help-controls">
        <LocaleCurrencyDialog>
          <button type="button" aria-label={t?.languages ?? "Languages & currency"} className="cursor-pointer">
            <GlobeGlyph size={16} />
          </button>
        </LocaleCurrencyDialog>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t?.menu ?? "Menu"} className="help-menu">
              <MenuGlyph size={16} />
              {user ? (
                <Avatar style={{ width: 30, height: 30 }}>
                  <AvatarImage src={user.image ?? ""} alt="" />
                  <AvatarFallback className="bg-gray-900 text-xs text-white">
                    {(user.name || user.email || "M")[0]?.toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              ) : (
                <GuestGlyph />
              )}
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
