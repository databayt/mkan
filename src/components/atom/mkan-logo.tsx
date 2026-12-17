/** Mkan's mark and name in the brand red, 32px tall; the name can hide on narrow bars. */
export function MkanLogo({ nameClassName = "" }: { nameClassName?: string }) {
  return (
    <span className="flex items-center gap-2" style={{ color: "#FF385C" }}>
      <svg viewBox="0 0 197 179" aria-hidden="true" style={{ width: 31, height: 28, fill: "currentColor" }}>
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M68.3674 17.1638C81.5791 -5.72128 114.603 -5.72128 127.815 17.1638L191.532 127.507C204.746 150.392 188.227 179 161.801 179H144.681H34.3818C7.9559 179 -8.56365 150.392 4.65052 127.507L68.3674 17.1638ZM98.0913 93.1778L51.5021 179H144.681L98.0913 93.1778Z"
        />
      </svg>
      {/* i18n-exempt — brand wordmark, in Inter on Arabic pages too. */}
      <span
        dir="ltr"
        className={nameClassName}
        style={{ fontFamily: "var(--font-inter), sans-serif", fontSize: 25, lineHeight: "32px", fontWeight: 700, letterSpacing: "-0.04em" }}
      >
        Mkan
      </span>
    </span>
  );
}
