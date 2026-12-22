"use client";

import { Header } from "@/components/auth/header";
import { Social } from "@/components/auth/social";
import { BackButton } from "@/components/auth/back-button";
import { useDictionary } from "@/components/internationalization/dictionary-context";

interface CardWrapperProps {
  children: React.ReactNode;
  headerLabel: string;
  backButtonLabel: string;
  backButtonHref: string;
  showSocial?: boolean;
};

export const CardWrapper = ({
  children,
  headerLabel,
  backButtonLabel,
  backButtonHref,
  showSocial
}: CardWrapperProps) => {
  const dict = useDictionary();
  const t = dict?.auth?.cardWrapper;

  return (
    <div>
      <Header label={headerLabel} />
      <div className="auth-form">
        {showSocial && (
          <>
            <Social />
            <div className="auth-or">{t?.or ?? "Or"}</div>
          </>
        )}
        {children}
        <BackButton
          label={backButtonLabel}
          href={backButtonHref}
        />
      </div>
    </div>
  );
};
