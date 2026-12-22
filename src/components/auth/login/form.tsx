"use client";

import * as z from "zod";
import { useForm } from "react-hook-form";
import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { LoginSchema } from "../validation";
import { login } from "./action";
import { FormError } from "../error/form-error";
import { FormSuccess } from "../form-success";
import { Social } from "../social";
import { useDictionary } from "@/components/internationalization/dictionary-context";

interface LoginFormProps extends React.ComponentPropsWithoutRef<"div"> {
  callbackUrl?: string;
  error?: string;
}

export const LoginForm = ({
  className,
  callbackUrl,
  error: urlError,
  ...props
}: LoginFormProps) => {
  const dict = useDictionary();
  const auth = dict.auth ?? ({} as Record<string, any>);
  // Compact accessor that falls back to a visible English string if the key
  // is missing mid-rollout. Avoids blank labels on a dictionary miss.
  const t = {
    welcome: auth.welcome ?? "Welcome to Mkan",
    email: auth.email ?? "Email",
    emailOrUsername: auth.emailOrUsername ?? "Email or username",
    password: auth.password ?? "Password",
    twoFactorCode: auth.twoFactorCode ?? "Two Factor Code",
    forgotPassword: auth.forgotPassword ?? "Forgot password?",
    noAccount: auth.dontHaveAccount ?? "Create an account",
    continue: auth.continueButton ?? "Continue",
    confirm: auth.confirm ?? "Confirm",
    or: auth.or ?? "or",
    somethingWentWrong: auth.somethingWentWrong ?? "Something went wrong",
  };
  const [showTwoFactor, setShowTwoFactor] = useState(false);
  const [error, setError] = useState<string | undefined>("");
  const [success, setSuccess] = useState<string | undefined>("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<z.infer<typeof LoginSchema>>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      identifier: "",
      password: "",
    },
  });

  const onSubmit = (values: z.infer<typeof LoginSchema>) => {
    setError("");
    setSuccess("");

    startTransition(() => {
      login(values, callbackUrl)
        .then((data) => {
          if (data?.error) {
            form.reset();
            setError(data.error);
          }
          if (data?.success) {
            form.reset();
            setSuccess(data.success);
          }
          if (data?.twoFactor) {
            setShowTwoFactor(true);
          }
        })
        .catch(() => setError(t.somethingWentWrong));
    });
  };

  return (
    <div>
      <h1 className="auth-title">{t.welcome}</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="auth-form">
        {showTwoFactor ? (
          <div className="auth-fields">
            <input
              {...form.register("code")}
              type="text"
              disabled={isPending}
              aria-label={t.twoFactorCode}
              placeholder={t.twoFactorCode}
              className="auth-field"
            />
          </div>
        ) : (
          <div className="auth-fields">
            {/* Identifier (email or username) */}
            <input
              {...form.register("identifier")}
              type="text"
              autoComplete="username"
              disabled={isPending}
              aria-label={t.emailOrUsername}
              className="auth-field"
              placeholder={t.emailOrUsername}
            />
            <input
              {...form.register("password")}
              type="password"
              autoComplete="current-password"
              disabled={isPending}
              aria-label={t.password}
              className="auth-field"
              placeholder={t.password}
            />
          </div>
        )}

        <div className="auth-links">
          <Link href="/reset">{t.forgotPassword}</Link>
          <Link href="/join">{t.noAccount}</Link>
        </div>

        <FormError message={error || urlError} />
        <FormSuccess message={success} />

        <button type="submit" disabled={isPending} className="auth-cta">
          {showTwoFactor ? t.confirm : t.continue}
        </button>

        <div className="auth-or">{t.or}</div>

        <Social callbackUrl={callbackUrl} />
      </form>
    </div>
  );
};
