"use client";

import * as z from "zod";
import { useForm } from "react-hook-form";
import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useParams } from "next/navigation";
import Link from "next/link";

import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { NewPasswordSchema } from "../validation";
import { newPassword } from "./action";
import { FormError } from "../error/form-error";
import { FormSuccess } from "../form-success";
import { useDictionary } from "@/components/internationalization/dictionary-context";

interface NewPasswordFormProps extends React.ComponentPropsWithoutRef<"div"> {
  token?: string;
}

export const NewPasswordForm = ({
  className,
  token,
  ...props
}: NewPasswordFormProps) => {
  const params = useParams();
  const lang = (params?.lang as string) ?? "ar";
  const dict = useDictionary();
  const t = dict?.auth?.passwordReset;
  const [error, setError] = useState<string | undefined>("");
  const [success, setSuccess] = useState<string | undefined>("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<z.infer<typeof NewPasswordSchema>>({
    resolver: zodResolver(NewPasswordSchema),
    defaultValues: {
      password: "",
    },
  });

  const onSubmit = (values: z.infer<typeof NewPasswordSchema>) => {
    setError("");
    setSuccess("");

    startTransition(() => {
      newPassword(values, token)
        .then((data) => {
          setError(data?.error);
          setSuccess(data?.success);
        });
    });
  };

  return (
    <div className={className} {...props}>
      <h1 className="auth-title">{t?.heading ?? "Enter a new password"}</h1>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="auth-form">
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="auth-fields">
                  <FormControl>
                    <Input
                      {...field}
                      disabled={isPending}
                      autoComplete="new-password"
                      aria-label={t?.newPassword ?? "New Password"}
                      placeholder={t?.newPassword ?? "New Password"}
                      type="password"
                      className="auth-field"
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormError message={error} />
          <FormSuccess message={success} />

          <button type="submit" disabled={isPending} className="auth-cta">
            {dict?.auth?.resetPassword ?? "Reset password"}
          </button>

          <Link href={`/${lang}/login`} className="auth-link">
            {dict?.auth?.backToLogin ?? "Back to login"}
          </Link>
        </form>
      </Form>
    </div>
  );
};
