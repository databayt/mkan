import { AuthFrame } from "@/components/auth/auth-frame";
import { NOINDEX_METADATA } from "@/lib/metadata";

export const metadata = NOINDEX_METADATA;

const AuthLayout = ({
  children
}: {
  children: React.ReactNode
}) => {
  return <AuthFrame>{children}</AuthFrame>;
}

export default AuthLayout;
