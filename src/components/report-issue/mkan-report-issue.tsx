"use client";

/**
 * mkan's mount of the report-issue block. The block is session-agnostic on the
 * client (it takes `signedIn`), so this wrapper reads it with `useSession()`:
 * importing the server `auth()` here would pull `@/lib/db` and `pg` into the
 * client bundle. Language comes from the block itself (the `[lang]` route param).
 */

import { useSession } from "next-auth/react";

import { ReportIssue as ReportIssueBlock, type ReportIssueProps } from "./report-issue";

export function ReportIssue(props: Omit<ReportIssueProps, "signedIn">) {
  const { data: session } = useSession();
  return <ReportIssueBlock signedIn={Boolean(session?.user)} signInHref="/login" {...props} />;
}
