import NextAuth from "next-auth"
import { UserRole } from "@prisma/client"
import { PrismaAdapter } from "@auth/prisma-adapter"
import type { DefaultSession, NextAuthConfig } from "next-auth"
import { db } from "./src/lib/db"
import { getUserById } from "./src/components/auth/user"
import { getTwoFactorConfirmationByUserId } from "./src/components/auth/verification/2f-confirmation"
import { getAccountByUserId } from "./src/components/auth/account"
import authConfig from "./auth.config"
import { validateEnv } from "./src/lib/env-check"
import { visitorOrigin } from "./src/lib/country-server"

// Validate environment variables
validateEnv();

const isDevelopment = process.env.NODE_ENV === "development";
const isProduction = process.env.NODE_ENV === "production";

// Extend the built-in session types
declare module "next-auth" {
  interface Session extends DefaultSession {
    user: {
      id: string
      role: UserRole
      isTwoFactorEnabled: boolean
      isOAuth: boolean
    } & DefaultSession["user"]
  }
}

// Exported so the auth route can run it on a host other than NEXTAUTH_URL's (see
// src/app/api/auth/[...nextauth]/route.ts). NextAuth() fills in its env defaults on this same object.
export const authOptions: NextAuthConfig = {
  pages: {
    signIn: "/login",
    error: "/error",
  },
  cookies: {
    sessionToken: {
      name: isProduction ? `__Secure-next-auth.session-token` : `next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: isProduction ? "strict" : "lax",
        path: "/",
        secure: isProduction,
        maxAge: 365 * 24 * 60 * 60, // 1 year — owners "log in once, stay logged in" (phase 1)
      },
    },
    callbackUrl: {
      name: isProduction ? `__Secure-next-auth.callback-url` : `next-auth.callback-url`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: isProduction,
      },
    },
    csrfToken: {
      name: isProduction ? `__Host-next-auth.csrf-token` : `next-auth.csrf-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: isProduction,
      },
    },
  },
  // Ensure proper URL handling for production
  trustHost: true,
  events: {
    async linkAccount({ user }) {
      if (isDevelopment) {
        console.log("OAuth account linked:", user.email);
      }
      if (user.id) {
        await db.user.update({
          where: { id: user.id },
          data: { emailVerified: new Date() }
        })
      }
    },
    async signIn({ user, account, isNewUser }) {
      if (isDevelopment) {
        console.log("Sign-in event:", {
          userId: user.id,
          provider: account?.provider,
          isNewUser
        });
      }
      // Track sign-in for security auditing
      if (user.id) {
        await db.user.update({
          where: { id: user.id },
          data: { lastLogin: new Date() }
        }).catch(() => {});
      }
    },
  },
  callbacks: {
    // Auth.js builds the origin from NEXTAUTH_URL (www.mkan.sd), so on the Rwanda site it would send a
    // login or logout back to .sd with no session. Keep the visitor on the host they are on, limited to
    // our known hosts. On www.mkan.sd this is Auth.js's own default rule, unchanged.
    async redirect({ url, baseUrl }) {
      const base = (await visitorOrigin()) ?? baseUrl;
      if (url.startsWith("/")) return `${base}${url}`;
      try {
        const target = new URL(url);
        if (target.origin === base) return url;
        if (target.origin === baseUrl) return `${base}${target.pathname}${target.search}${target.hash}`;
      } catch {
        // not a URL: fall through to the base
      }
      return base;
    },
    async signIn({ user, account }) {
      if (isDevelopment) {
        console.log("Sign-in attempt:", {
          userId: user.id,
          provider: account?.provider
        });
      }
      
      if (!user.id) return false

      // Block suspended accounts on EVERY sign-in path (OAuth + credentials).
      // getUserById returns null for a brand-new OAuth user (created after this
      // callback resolves), which is correct: a not-yet-existing user can't be
      // suspended.
      const existingUser = await getUserById(user.id)
      if (existingUser?.isSuspended) return false

      if (account?.provider !== "credentials") return true

      if (!existingUser?.emailVerified) return false

      if (existingUser.isTwoFactorEnabled) {
        const twoFactorConfirmation = await getTwoFactorConfirmationByUserId(existingUser.id)

        if (!twoFactorConfirmation) return false

        await db.twoFactorConfirmation.delete({
          where: { id: twoFactorConfirmation.id }
        })
      }

      return true
    },
    async session({ token, session }) {
      if (token.sub && session.user) {
        session.user.id = token.sub
      }

      if (token.role && session.user) {
        session.user.role = token.role as UserRole
      }

      if (session.user) {
        session.user.isTwoFactorEnabled = !!token.isTwoFactorEnabled
        session.user.name = token.name as string
        session.user.email = token.email as string
        session.user.isOAuth = !!token.isOAuth
      }

      return session
    },
    async jwt({ token, trigger }) {
      if (!token.sub) return token

      // Only fetch from DB on sign-in, explicit update, or when role is missing
      if (trigger === "signIn" || trigger === "update" || !token.role) {
        const existingUser = await getUserById(token.sub)

        if (!existingUser) return token

        // Invalidate the session of a user suspended after their token was
        // issued: strip the token so the session callback yields no id/role.
        // requireAuth/requireRole then reject. (Hard live-revocation on every
        // request is a Phase-1 refinement.)
        if (existingUser.isSuspended) return {}

        const existingAccount = await getAccountByUserId(existingUser.id)

        token.isOAuth = !!existingAccount
        token.name = existingUser.username
        token.email = existingUser.email
        token.role = existingUser.role
        token.isTwoFactorEnabled = existingUser.isTwoFactorEnabled
      }

      return token
    }
  },
  adapter: PrismaAdapter(db),
  session: {
    strategy: "jwt",
    maxAge: 365 * 24 * 60 * 60, // 1 year — owners "log in once, stay logged in" (phase 1)
    updateAge: 24 * 60 * 60, // 24 hours (sliding refresh)
  },
  // JWT lifetime pinned to the session so the token never expires before it.
  jwt: {
    maxAge: 365 * 24 * 60 * 60, // 1 year
  },
  // Enable debug mode only in development
  debug: isDevelopment,
  // Production security settings
  useSecureCookies: isProduction,
  ...authConfig,
}

export const {
  handlers: { GET, POST },
  auth,
  signIn,
  signOut,
} = NextAuth(authOptions)