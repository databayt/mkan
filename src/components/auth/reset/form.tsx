"use client";

import * as z from "zod";
import { useForm } from "react-hook-form";
import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { ResetSchema } from "../validation";
import { reset } from "./action";
import { FormError } from "../error/form-error";
import { FormSuccess } from "../form-success";
import { useDictionary } from "@/components/internationalization/dictionary-context";

export const ResetForm = ({
  className,
  ...props
}: React.ComponentPropsWithoutRef<"div">) => {
  const dict = useDictionary();
  const auth = dict.auth ?? ({} as Record<string, any>);
  const t = {
    heading: auth.reset?.heading ?? "Reset your password",
    email: auth.email ?? "Email",
    resetPassword: auth.resetPassword ?? "Reset password",
    backToLogin: auth.backToLogin ?? "Back to login",
  };
  const [error, setError] = useState<string | undefined>("");
  const [success, setSuccess] = useState<string | undefined>("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<z.infer<typeof ResetSchema>>({
    resolver: zodResolver(ResetSchema),
    defaultValues: {
      email: "",
    },
  });

  const onSubmit = (values: z.infer<typeof ResetSchema>) => {
    setError("");
    setSuccess("");

    startTransition(() => {
      reset(values)
        .then((data) => {
          setError(data?.error);
          setSuccess(data?.success);
        });
    });
  };

  return (
    <div>
      <h1 className="auth-title">{t.heading}</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="auth-form">
        <div className="auth-fields">
          <input
            {...form.register("email")}
            type="email"
            autoComplete="email"
            disabled={isPending}
            aria-label={t.email}
            className="auth-field"
            placeholder={t.email}
          />
        </div>

        <FormError message={error} />
        <FormSuccess message={success} />

        <button type="submit" disabled={isPending} className="auth-cta">
          {t.resetPassword}
        </button>

        <Link href="/login" className="auth-link">
          {t.backToLogin}
        </Link>
      </form>
    </div>
  );
};
