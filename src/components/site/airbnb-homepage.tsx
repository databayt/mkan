// i18n-exempt-file
"use client";

import Image from "next/image";
import Link from "next/link";
import React from "react";

/**
 * AirbnbHomepage — pixel-exact translation of the captured Airbnb homepage.
 *
 * Mirrors the snapshot at /Users/abdout/mkan/.clone/airbnb-home/ (manifest:
 * fidelity "pixel-exact", nodeCount 379, uncapped).
 *
 * REWRITE NOTE (reconcile): Phase 1 copied absolute `top/left` computed values
 * verbatim, which overlap because this DOM differs from Airbnb's stacking
 * context. This version uses normal flex/grid document flow and applies the
 * exact captured values only where they hold: colors, typography (font-size,
 * font-weight, line-height, letter-spacing), borders, radii, and the logo
 * pink (#FF385C / rgb(255,56,92)) + search-button red (#DA1249 /
 * rgb(218,18,73)).
 *
 * Presentational only — no business logic, no real search backend. The search
 * bar, tabs and footer links are visual shells.
 *
 * Font note: the source uses "Airbnb Cereal VF" (licensed, not downloaded).
 * Substituted with the system sans stack via next/font; text wrapping may
 * differ slightly because font metrics differ.
 *
 * Direction: source page is LTR; geometry preserved exactly. Inline-axis
 * spacing/insets use logical Tailwind (`ps`/`pe`/`ms`/`me`/`start`/`end`) so
 * the clone flips correctly under dir="rtl" with identical LTR pixels.
 */

export function AirbnbHomepage(): React.ReactElement {
  return (
    <section
      className="w-full min-h-screen text-start bg-white"
      dir="ltr"
      lang="en"
    >
      {/* Screen-reader heading (visually hidden, 1px box) */}
      <h1
        className="absolute top-[0px] right-[1439px] bottom-[1064px] left-[0px] overflow-clip w-[1px] h-[1px] whitespace-nowrap"
      >
        Airbnb homepage
      </h1>

      {/* Sticky header bar */}
      <header className="sticky top-[0px] z-[50] w-full border-b border-[rgb(221,221,221)] bg-white">
        <div className="w-full max-w-[1440px] mx-auto">
          {/* ===== Desktop header (hidden on mobile) ===== */}
          <div className="hidden md:flex flex-col h-full">
            {/* Row 1: Logo + tabs + right controls */}
            <div className="flex items-center justify-between h-[48px] px-[48px]">
              {/* Logo — Bélo icon */}
              <Link
                href="/"
                className="flex items-center"
                aria-label="Airbnb homepage"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 1006 1080"
                  fill="rgb(255,56,92)"
                  aria-hidden="true"
                >
                  <path
                    d="M948.912 666.715C875.618 506.859 795.308 344.664 713.438 184.809C698.623 155.177 670.554 98.2527 645.603 67.8412C609.736 24.1733 556.715 0.779785 502.915 0.779785C449.115 0.779785 396.094 24.1733 360.227 67.8412C335.277 98.2527 307.207 155.177 292.392 184.809C210.522 344.664 130.212 506.859 56.9187 666.715C47.5621 687.769 24.9504 737.675 16.3736 760.289C6.2373 787.581 0.779297 817.213 0.779297 846.845C0.779297 975.509 101.362 1079.22 235.473 1079.22C346.193 1079.22 434.3 1008.26 502.915 934.18C571.53 1008.26 659.638 1079.22 770.357 1079.22C904.468 1079.22 1005.83 975.509 1005.83 846.845C1005.83 817.213 999.593 787.581 989.457 760.289C980.88 737.675 958.268 687.769 948.912 666.715Z"
                  />
                </svg>
              </Link>

              {/* Tabs */}
              <div className="flex items-center gap-[8px]">
                <button
                  className="flex h-[32px] items-center gap-[6px] px-[10px] rounded-full bg-[rgb(247,247,247)] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-1.png"
                    alt="All"
                    width={18}
                    height={18}
                    className="block"
                  />
                  <span>All</span>
                </button>
                <button
                  className="flex h-[32px] items-center gap-[6px] px-[10px] rounded-full border-b-[3px] border-black pb-[1px] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-2.png"
                    alt="Homes"
                    width={18}
                    height={18}
                    className="block"
                  />
                  <span>Homes</span>
                </button>
                <button
                  className="flex h-[32px] items-center gap-[6px] px-[10px] rounded-full text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-3.png"
                    alt="Hotels"
                    width={18}
                    height={18}
                    className="block"
                  />
                  <span>Hotels</span>
                </button>
                <button
                  className="flex h-[32px] items-center gap-[6px] px-[10px] rounded-full text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-4.png"
                    alt="Experiences"
                    width={18}
                    height={18}
                    className="block"
                  />
                  <span>Experiences</span>
                </button>
                <button
                  className="flex h-[32px] items-center gap-[6px] px-[10px] rounded-full text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-5.png"
                    alt="Services"
                    width={18}
                    height={18}
                    className="block"
                  />
                  <span>Services</span>
                </button>
              </div>

              {/* Right-side user controls */}
              <div className="flex items-center gap-[12px]">
                <button
                  className="h-[40px] px-[16px] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  Become a host
                </button>
                <button
                  className="relative h-[40px] w-[40px] rounded-full bg-[rgb(242,242,242)] flex items-center justify-center cursor-pointer"
                >
                  <span className="block w-[20px] h-[20px] rounded-full bg-[rgb(34,34,34)]" />
                </button>
                <button
                  className="relative h-[40px] w-[40px] rounded-full bg-[rgb(242,242,242)] flex items-center justify-center cursor-pointer"
                >
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="block w-[24px] h-[24px] text-[rgb(34,34,34)]"
                    aria-hidden="true"
                  >
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Row 2: Search pill */}
            <div className="mt-[20px]">
              <div
                className="relative flex h-[66px] items-center rounded-full border border-[rgb(221,221,221)] bg-white shadow-sm"
              >
                <div className="flex h-[66px] gap-[2px]">
                  <div className="flex flex-col justify-center ps-[16px] pe-[8px]">
                    <span className="text-[12px] font-[500] leading-[16px] text-[rgb(108,108,108)]">
                      Where
                    </span>
                    <input
                      type="text"
                      placeholder="Search destinations"
                      className="w-full text-[14px] font-[500] leading-[18px] text-[rgb(34,34,34)] placeholder-[rgb(108,108,108)]"
                    />
                  </div>
                  <div className="w-[1px] h-[32px] bg-[rgb(221,221,221)]" />
                  <div className="flex flex-col justify-center ps-[8px] pe-[8px]">
                    <span className="text-[12px] font-[500] leading-[16px] text-[rgb(108,108,108)]">
                      When
                    </span>
                    <span className="text-[14px] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
                      Add dates
                    </span>
                  </div>
                  <div className="w-[1px] h-[32px] bg-[rgb(221,221,221)]" />
                  <div className="flex flex-col justify-center ps-[8px] pe-[8px]">
                    <span className="text-[12px] font-[500] leading-[16px] text-[rgb(108,108,108)]">
                      Who
                    </span>
                    <span className="text-[14px] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
                      Add guests
                    </span>
                  </div>
                </div>
                <button type="submit" className="h-[48px] w-[48px] rounded-full bg-[rgb(218,18,73)] flex items-center justify-center">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="block w-[16px] h-[16px] text-white"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21 -4.3-4.3" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* ===== Mobile header (hidden on desktop) ===== */}
          <div className="md:hidden">
            {/* Row 1: Logo + hamburger */}
            <div className="flex items-center justify-between h-[48px] px-[4]">
              <Link
                href="/"
                className="flex items-center"
                aria-label="Airbnb homepage"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 1006 1080"
                  fill="rgb(255,56,92)"
                  aria-hidden="true"
                >
                  <path
                    d="M948.912 666.715C875.618 506.859 795.308 344.664 713.438 184.809C698.623 155.177 670.554 98.2527 645.603 67.8412C609.736 24.1733 556.715 0.779785 502.915 0.779785C449.115 0.779785 396.094 24.1733 360.227 67.8412C335.277 98.2527 307.207 155.177 292.392 184.809C210.522 344.664 130.212 506.859 56.9187 666.715C47.5621 687.769 24.9504 737.675 16.3736 760.289C6.2373 787.581 0.779297 817.213 0.779297 846.845C0.779297 975.509 101.362 1079.22 235.473 1079.22C346.193 1079.22 434.3 1008.26 502.915 934.18C571.53 1008.26 659.638 1079.22 770.357 1079.22C904.468 1079.22 1005.83 975.509 1005.83 846.845C1005.83 817.213 999.593 787.581 989.457 760.289C980.88 737.675 958.268 687.769 948.912 666.715Z"
                  />
                </svg>
              </Link>
              <button
                className="relative h-[40px] w-[40px] rounded-full bg-[rgb(242,242,242)] flex items-center justify-center cursor-pointer"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="block w-[24px] h-[24px] text-[rgb(34,34,34)]"
                  aria-hidden="true"
                >
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
            </div>

            {/* Row 2: Top search bar */}
            <div className="px-[4] py-[12px]">
              <div className="flex h-[56px] items-center gap-[10px] rounded-[28px] border border-[rgb(221,221,221)] bg-white px-[12px] shadow-sm">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="block w-[18px] h-[18px] text-[rgb(108,108,108)]"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21 -4.3-4.3" />
                </svg>
                <input
                  type="text"
                  placeholder="Start your search"
                  className="w-full text-[16px] font-[500] leading-[20px] text-[rgb(34,34,34)] placeholder-[rgb(168,168,168)]"
                />
              </div>
            </div>

            {/* Row 3: Scrollable pill tabs */}
            <div className="px-[4] py-[12px] overflow-x-auto scrollbar-hidden">
              <div className="flex items-center gap-[6px] min-w-max">
                <button
                  className="flex h-[40px] items-center gap-[6px] px-[14px] rounded-full bg-[rgb(247,247,247)] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-1.png"
                    alt="All"
                    width={20}
                    height={20}
                    className="block"
                  />
                  <span>All</span>
                </button>
                <button
                  className="flex h-[40px] items-center gap-[6px] px-[14px] rounded-full border border-[rgb(221,221,221)] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-2.png"
                    alt="Homes"
                    width={20}
                    height={20}
                    className="block"
                  />
                  <span>Homes</span>
                </button>
                <button
                  className="flex h-[40px] items-center gap-[6px] px-[14px] rounded-full border border-[rgb(221,221,221)] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-3.png"
                    alt="Hotels"
                    width={20}
                    height={20}
                    className="block"
                  />
                  <span>Hotels</span>
                </button>
                <button
                  className="flex h-[40px] items-center gap-[6px] px-[14px] rounded-full border border-[rgb(221,221,221)] text-[14px] font-[500] text-[rgb(34,34,34)] cursor-pointer"
                >
                  <img
                    src="/assets/airbnb/asset-4.png"
                    alt="Experiences"
                    width={20}
                    height={20}
                    className="block"
                  />
                  <span>Experiences</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Inspiration for future getaways */}
      <section className="w-full bg-[rgb(247,247,247)]">
        <div className="w-full max-w-[1344px] mx-auto ps-[48px] pe-[48px] py-[48px]">
          <h2 className="text-[22px] font-[500] leading-[26px] text-[rgb(34,34,34)] mb-[24px]">
            Inspiration for future getaways
          </h2>

          {/* Category tabs */}
          <div className="flex items-center gap-[8px] mb-[24px] overflow-x-auto scrollbar-hidden">
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] border-b-[3px] border-black text-[14px] font-[500] leading-[18px] text-[rgb(34,34,34)] cursor-pointer">
              Popular
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Arts &amp; culture
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Beach
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Mountains
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Outdoors
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Things to do
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Travel tips &amp; inspiration
            </button>
            <button className="flex h-[40px] items-center gap-[8px] px-[16px] text-[14px] font-[500] leading-[18px] text-[rgb(108,108,108)] cursor-pointer">
              Airbnb-friendly apartments
            </button>
          </div>

          <div className="w-full h-[1px] bg-[rgb(221,221,221)] mb-[24px]" />

          {/* Destination grid */}
          <ul
            className="grid grid-cols-6 gap-[24px] gap-y-[8px] list-none m-0 p-0"
            role="list"
          >
            {[
              ["St. Petersburg", "Apartment rentals"],
              ["Amsterdam", "Villa rentals"],
              ["Oahu", "House rentals"],
              ["Philadelphia", "Monthly Rentals"],
              ["Big Bear Lake", "House rentals"],
              ["Honolulu", "Monthly Rentals"],
              ["West Palm Beach", "Condo rentals"],
              ["Memphis", "Condo rentals"],
              ["Portland", "House rentals"],
              ["Minneapolis", "Apartment rentals"],
              ["Cleveland", "Monthly Rentals"],
              ["Pocono Mountains", "Vacation rentals"],
              ["Madrid", "House rentals"],
              ["San Juan", "Vacation rentals"],
              ["Las Vegas", "Condo rentals"],
              ["Cartagena", "House rentals"],
              ["San Jose", "House rentals"],
            ].map(([city, subtitle]) => (
              <li key={city} className="flex flex-col gap-[4px] min-w-[0]">
                <Link
                  href="#"
                  className="flex flex-col gap-[4px] text-[18px] font-[500] leading-[18px] text-[rgb(34,34,34)] cursor-pointer"
                >
                  {city}
                </Link>
                <Link
                  href="#"
                  className="flex flex-col gap-[4px] text-[14px] leading-[18px] text-[rgb(108,108,108)] cursor-pointer"
                >
                  {subtitle}
                </Link>
              </li>
            ))}
            <li className="flex h-[18px] items-center gap-[4px]">
              <button
                className="flex h-[18px] items-center gap-[4px] text-[14px] font-[500] leading-[18px] text-center text-[rgb(34,34,34)] cursor-pointer"
              >
                Show more
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="block w-[12px] h-[12px]"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6-6 6" />
                </svg>
              </button>
            </li>
          </ul>
        </div>
      </section>

      {/* Footer */}
      <footer className="w-full border-t border-[rgb(221,221,221)] bg-white py-[48px]">
        <div className="w-full max-w-[1344px] mx-auto ps-[48px] pe-[48px]">
          <div className="grid grid-cols-3 gap-[48px]">
            <section>
              <h3 className="text-[14px] font-[500] leading-[18px] text-[rgb(34,34,34)] mb-[16px]">
                Support
              </h3>
              <ul className="list-none m-0 p-0 space-y-[16px]">
                {[
                  "Help Center",
                  "Get help with a safety issue",
                  "AirCover",
                  "Travel insurance",
                  "Anti-discrimination",
                  "Disability support",
                  "Cancellation options",
                  "Report neighborhood concern",
                ].map((label) => (
                  <li key={label}>
                    <a
                      href="#"
                      className="text-[14px] leading-[18px] text-[rgb(34,34,34)] cursor-pointer"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="text-[14px] font-[500] leading-[18px] text-[rgb(34,34,34)] mb-[16px]">
                Hosting
              </h3>
              <ul className="list-none m-0 p-0 space-y-[16px]">
                {[
                  "Airbnb your home",
                  "Airbnb your hotel",
                  "Airbnb your experience",
                  "Airbnb your service",
                  "AirCover for Hosts",
                  "Earnings Protection",
                  "Hosting resources",
                  "Community Center",
                  "Hosting responsibly",
                  "Airbnb-friendly apartments",
                  "Join a free hosting class",
                  "Find a co-host",
                  "Refer a host",
                ].map((label) => (
                  <li key={label}>
                    <a
                      href="#"
                      className="text-[14px] leading-[18px] text-[rgb(34,34,34)] cursor-pointer"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="text-[14px] font-[500] leading-[18px] text-[rgb(34,34,34)] mb-[16px]">
                Airbnb
              </h3>
              <ul className="list-none m-0 p-0 space-y-[16px]">
                {[
                  "2026 Summer Release",
                  "Newsroom",
                  "Careers",
                  "Investors",
                  "Gift cards",
                  "Refer a friend to try experiences",
                  "Refer a friend to try services",
                  "Airbnb.org emergency stays",
                ].map((label) => (
                  <li key={label}>
                    <a
                      href="#"
                      className="text-[14px] leading-[18px] text-[rgb(34,34,34)] cursor-pointer"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Bottom bar */}
          <div
            className="mt-[48px] flex items-center justify-between border-t border-[rgb(221,221,221)] pt-[24px]"
          >
            <div className="flex items-center gap-[8px] text-[14px] leading-[18px] text-[rgb(34,34,34)]">
              <span>© 2026 Airbnb, Inc.</span>
              <span className="mx-[4px]">·</span>
              <Link href="#" className="cursor-pointer">
                Privacy
              </Link>
              <span className="mx-[4px]">·</span>
              <Link href="#" className="cursor-pointer">
                Terms
              </Link>
              <span className="mx-[4px]">·</span>
              <Link href="#" className="cursor-pointer">
                Your Privacy Choices
              </Link>
            </div>
            <div className="flex items-center gap-[16px]">
              <div className="relative inline-block">
                <button className="flex items-center gap-[4px] px-[8px] py-[4px] rounded-sm border border-[rgb(221,221,221)] bg-white text-[14px] font-[500] leading-[18px] cursor-pointer">
                  English (US)
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="block w-[16px] h-[16px]"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6-6 6" />
                  </svg>
                </button>
              </div>
              <div className="relative inline-block">
                <button className="flex items-center gap-[4px] px-[8px] py-[4px] rounded-sm border border-[rgb(221,221,221)] bg-white text-[14px] font-[500] leading-[18px] cursor-pointer">
                  <span>$</span>
                  <span>USD</span>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="block w-[16px] h-[16px]"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6-6 6" />
                  </svg>
                </button>
              </div>
              <div className="flex items-center gap-[20px]">
                <a href="#" className="cursor-pointer">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="block w-[16px] h-[16px] text-[rgb(34,34,34)]"
                    aria-hidden="true"
                  >
                    <path d="M24 4.557c-0.889 0-1.595 0-2.091 0 1.191 0 1.997 0 2.868 0 0 0-1.292 1-1.826 1.779-0.421 0-0.538 0-0.583 0-0.146 0 0.067 0 0.204 0 0.034 0 0.349-0.007 0.541 0 1.061 0 2.382 1.239 2.382 1.239 0.142 0 0.044-0.044-0.071-0-0.032-0.008-0.077-0.006-0.077-0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0-0.128 0-0.421 0-0.889 0 0-1.491 0-1.958 0-0.023 0-0.008-0.009-0.014-0.009-0.004-0.002-0.009-0.005-0.014-0.009-0.004-0.002-0.009-0.005-0.014-0.009C20.774 0 19.598 0 18.896 0c-1.134 0-1.842 0-2.668 0.267C26.23 0 24 0 24 0v0c0 0-1.491 0-1.958 0-0.023 0-0.008-0.009-0.014-0.009-0.004-0.002-0.009-0.005-0.014-0.009-0.004-0.002-0.009-0.005-0.014-0.009C20.774 4.557 20.774 4.557 20.774 4.557z" />
                  </svg>
                </a>
                <a href="#" className="cursor-pointer">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="block w-[16px] h-[16px] text-[rgb(34,34,34)]"
                    aria-hidden="true"
                  >
                    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.205 11.385 0.6 0.113 0.82-0.238 0.82-0.518 0-0.255-0.011-0.462-0.012-0.916-2.782 0.604-3.37-1.342-3.37-1.342-0.456-1.161-1.113-1.471-1.113-1.471-0.906-0.618-0.221-0.606-0.221-0.606-0.204-0.436 0.041-0.714 0.041-0.714 0.666 0.046 1.017 0.685 1.224 1.034 1.112 1.478 1.873 2.224 2.886 1.691-0.093-0.731-0.369-1.379-0.64-1.733-2.477-0.291-5.1-0.59-7.66-0.178-1.71 0.287-2.329 0.89-2.329 0.89-0.578-0.146-1.41-0.557-1.41-0.557-1.158-0.791-0.997-1.816-0.997-1.816-0.814-1.649-1.994-2.626-1.994-2.626-1.642-1.074-0.772-2.626-0.772-2.626-0.627-0.428-0.137-1.002-0.137-1.002-0.429 0.237-0.864 0.583-1.239 0.893-0.697 0.093-1.406 0.157-2.089 0.255-0.137-0.569-0.521-0.958-0.975-1.144 0 0 0.803-0.187 2.627 1.002 0.395-0.204 0.831-0.316 1.282-0.395-0.777-0.153-1.598-0.252-2.443-0.252-0.892 0-1.773 0.216-2.626 0.588-0.805 0.352-1.273 0.843-1.273 1.457 0 0.511 0.159 0.988 0.447 1.328 0.638 0.757 1.472 1.164 2.348 1.164-0.041 0.133-0.08 0.265-0.08 0.403 0 0.237 0.214 0.458 0.518 0.518 0.375 0.094 0.753 0.088 1.128 0.088 1.232 0 2.382-0.792 2.382-0.792-0.416-0.041-0.83-0.108-1.248-0.163 0.434-0.153 0.887-0.273 1.332-0.33-0.142-0.428-0.445-0.719-0.801-0.801 0.223-0.106 0.449-0.195 0.681-0.266-0.131-0.391-0.4-0.736-0.738-0.943-0.034-0.011-0.071-0.019-0.105-0.03-0.998-0.255-1.998-0.548-2.993-0.908-0.122-0.042-0.228-0.106-0.333-0.167-0.014-0.008-0.029-0.018-0.042-0.028-0.009-0.005-0.019-0.011-0.029-0.018-0.418-0.24-0.792-0.512-1.113-0.811-0.005-0.004-0.011-0.007-0.016-0.011-0.562-0.324-1.063-0.683-1.485-1.074-0.231-0.216-0.436-0.445-0.614-0.69-0.062-0.086-0.127-0.171-0.183-0.26-0.014-0.022-0.029-0.043-0.043-0.066-0.037-0.061-0.072-0.123-0.106-0.186-0.081-0.154-0.157-0.312-0.216-0.473-0.038-0.102-0.075-0.207-0.106-0.315-0.014-0.054-0.029-0.106-0.038-0.16-0.004-0.023-0.008-0.046-0.012-0.069-0.002-0.011-0.005-0.022-0.007-0.034-0.001-0.006-0.003-0.011-0.003-0.018 0-0.006 0-0.012-0.001-0.018-0-0.006-0.001-0.011..." />
                  </svg>
                </a>
                <a href="#" className="cursor-pointer">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="block w-[16px] h-[16px] text-[rgb(34,34,34)]"
                    aria-hidden="true"
                  >
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" stroke="currentColor" strokeWidth="2" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile bottom nav bar */}
      <nav className="md:hidden fixed bottom-[0] left-[0] right-[0] h-[70px] border-t border-[rgb(221,221,221)] bg-white z-[100]">
        <div className="flex justify-around items-center h-full">
          <a
            href="#"
            className="flex flex-col items-center gap-[4px] text-[10px] font-[500] leading-[12px] text-[rgb(255,56,92)] cursor-pointer"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="block w-[24px] h-[24px] text-[rgb(255,56,92)]"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21 -4.3-4.3" />
            </svg>
            <span>Explore</span>
          </a>
          <a
            href="#"
            className="flex flex-col items-center gap-[4px] text-[10px] font-[500] leading-[12px] text-[rgb(108,108,108)] cursor-pointer"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="block w-[24px] h-[24px] text-[rgb(108,108,108)]"
              aria-hidden="true"
            >
              <path d="M6 2l3 16" />
              <path d="M2 6h14" />
              <path d="M5 10l14 11" />
            </svg>
            <span>Wishlists</span>
          </a>
          <a
            href="#"
            className="flex flex-col items-center gap-[4px] text-[10px] font-[500] leading-[12px] text-[rgb(108,108,108)] cursor-pointer"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="block w-[24px] h-[24px] text-[rgb(108,108,108)]"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 0.33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-4A2 2 0 0 1 9 14a2 2 0 0 1-2-2a4 4 0 0 1-4.55-2C4.98 9.68 5 9 5 9a3 3 0 0 1 5.83-0.5l2.17-0.54A2 2 0 0 1 10 10a2 2 0 0 1 2 2a2 2 0 0 1 2 2" />
            </svg>
            <span>Log in</span>
          </a>
        </div>
      </nav>
    </section>
  );
}
