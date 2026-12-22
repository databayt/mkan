"use client";

import * as z from "zod";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { RegisterSchema } from "../validation";
import { register } from "./action";
import { FormError } from "../error/form-error";
import { FormSuccess } from "../form-success";
import { Social } from "../social";
import { useDictionary } from "@/components/internationalization/dictionary-context";

interface RegisterFormProps extends React.ComponentPropsWithoutRef<"div"> {
  callbackUrl?: string;
}

export const RegisterForm = ({
  className,
  callbackUrl,
  ...props
}: RegisterFormProps) => {
  const dict = useDictionary();
  const auth = dict.auth ?? ({} as Record<string, any>);
  const t = {
    welcome: auth.welcome ?? "Welcome to Mkan",
    name: auth.name ?? "Name",
    namePlaceholder: auth.namePlaceholder ?? "Full name",
    email: auth.email ?? "Email",
    password: auth.password ?? "Password",
    continue: auth.continueButton ?? "Continue",
    or: auth.or ?? "or",
    alreadyHaveAccount: auth.alreadyHaveAccount ?? "Already have an account?",
  };
  const [error, setError] = useState<string | undefined>("");
  const [success, setSuccess] = useState<string | undefined>("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<z.infer<typeof RegisterSchema>>({
    resolver: zodResolver(RegisterSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
    },
  });

  const onSubmit = (values: z.infer<typeof RegisterSchema>) => {
    setError("");
    setSuccess("");

    startTransition(() => {
      register(values)
        .then((data) => {
          setError(data.error);
          setSuccess(data.success);
        });
    });
  };

  return (
    <div>
      <h1 className="auth-title">{t.welcome}</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="auth-form">
        <div className="auth-fields">
            <input
              {...form.register("name")}
              type="text"
              autoComplete="name"
              disabled={isPending}
              aria-label={t.name}
              className="auth-field"
              placeholder={t.namePlaceholder}
            />
            <input
              {...form.register("email")}
              type="email"
              autoComplete="email"
              disabled={isPending}
              aria-label={t.email}
              className="auth-field"
              placeholder={t.email}
            />
            <input
              {...form.register("password")}
              type="password"
              autoComplete="new-password"
              disabled={isPending}
              aria-label={t.password}
              className="auth-field"
              placeholder={t.password}
            />
        </div>

        {/* Show validation errors so silent "Invalid fields!" no longer happens */}
        {form.formState.errors.name && (
          <p className="text-sm text-red-600">{form.formState.errors.name.message}</p>
        )}
        {form.formState.errors.email && (
          <p className="text-sm text-red-600">{form.formState.errors.email.message}</p>
        )}
        {form.formState.errors.password && (
          <p className="text-sm text-red-600">{form.formState.errors.password.message}</p>
        )}

        <FormError message={error} />
        <FormSuccess message={success} />

        <button type="submit" disabled={isPending} className="auth-cta">
          {t.continue}
        </button>

        <div className="auth-or">{t.or}</div>

        <Social callbackUrl={callbackUrl} />

        <Link href="/login" className="auth-link">
          {t.alreadyHaveAccount}
        </Link>
      </form>
    </div>
  );
};
