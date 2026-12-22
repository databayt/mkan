"use client";

import { useCallback, useEffect, useState } from "react";
import { BeatLoader } from "react-spinners";
import { useParams } from "next/navigation";
import Link from "next/link";
import { FormSuccess } from "../form-success";
import { FormError } from "../error/form-error";
import { newVerification } from "./action";
import { useDictionary } from "@/components/internationalization/dictionary-context";

interface NewVerificationFormProps extends React.ComponentPropsWithoutRef<"div"> {
  token?: string;
}

export const NewVerificationForm = ({
  className,
  token,
  ...props
}: NewVerificationFormProps) => {
  const params = useParams();
  const lang = (params?.lang as string) ?? "ar";
  const dict = useDictionary();
  const t = dict?.auth?.verification;
  const missingToken = t?.missingToken ?? "Missing token!";
  const somethingWentWrong = dict?.auth?.somethingWentWrong ?? "Something went wrong!";
  const [error, setError] = useState<string | undefined>();
  const [success, setSuccess] = useState<string | undefined>();

  const onSubmit = useCallback(() => {
    if (success || error) return;

    if (!token) {
      setError(missingToken);
      return;
    }

    newVerification(token)
      .then((data) => {
        setSuccess(data.success);
        setError(data.error);
      })
      .catch(() => {
        setError(somethingWentWrong);
      });
  }, [token, success, error, missingToken, somethingWentWrong]);

  useEffect(() => {
    if (token) {
      onSubmit();
    }
  }, [token, onSubmit]);

  return (
    <div className={className} {...props}>
      <h1 className="auth-title">{t?.heading ?? "Confirming your verification"}</h1>
      <div className="auth-form">
        <div className="flex w-full items-center justify-center">
          {!success && !error && <BeatLoader />}
          <FormSuccess message={success} />
          {!success && <FormError message={error} />}
        </div>

        <Link href={`/${lang}/login`} className="auth-link">
          {dict?.auth?.backToLogin ?? "Back to login"}
        </Link>
      </div>
    </div>
  );
};
