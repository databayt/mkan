"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { WishlistGlyph, ProfileGlyph } from "@/components/template/header/menu-glyphs";

/** Phone only: the fixed bar under the home page — explore, wishlists, account. */
export function HomeBottomNav() {
  const { locale } = useLocale();
  const { data: session } = useSession();
  const t = useDictionary().home?.nav;
  const items = [
    {
      href: `/${locale}`,
      label: t?.explore ?? "Explore",
      on: true,
      icon: (
        <svg viewBox="0 0 32 32" aria-hidden="true" style={{ width: 24, height: 24, fill: "none", stroke: "currentColor", strokeWidth: 4 }}>
          <circle cx="13" cy="13" r="11" />
          <path d="m21 21 9 9" />
        </svg>
      ),
    },
    { href: `/${locale}/tenants/favorites`, label: t?.wishlists ?? "Wishlists", on: false, icon: <WishlistGlyph size={24} /> },
    session?.user
      ? { href: `/${locale}/profile/about`, label: t?.profile ?? "Profile", on: false, icon: <ProfileGlyph size={24} /> }
      : { href: `/${locale}/login`, label: t?.login ?? "Log in", on: false, icon: <ProfileGlyph size={24} /> },
  ];

  return (
    <nav
      data-home-nav
      aria-label={t?.label ?? "Main"}
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center gap-0.5 border-t border-[#ebebeb] bg-white md:hidden"
      style={{ paddingTop: 10, paddingBottom: "calc(10px + env(safe-area-inset-bottom))" }}
    >
      {items.map((x) => (
        <Link
          key={x.href}
          href={x.href}
          prefetch={false}
          aria-current={x.on ? "page" : undefined}
          className="flex flex-col items-center gap-[5px]"
          style={{ width: 76.4, height: 44, paddingTop: 3, color: x.on ? "#da1249" : "#6c6c6c" }}
        >
          {x.icon}
          <span className="max-w-full truncate" style={{ fontSize: 10, lineHeight: "12px", fontWeight: x.on ? 500 : 400 }}>
            {x.label}
          </span>
        </Link>
      ))}
    </nav>
  );
}
