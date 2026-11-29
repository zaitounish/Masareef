import type { NextAuthOptions } from "next-auth";
import { cookies, headers } from "next/headers";
import { PrismaAdapter } from "@auth/prisma-adapter";
import EmailProvider from "next-auth/providers/email";
import CredentialsProvider from "next-auth/providers/credentials";
import { sendVerificationRequest } from "@/lib/email";
import {
  clearEmailCode,
  normalizeEmailCode,
  verifyEmailCode,
} from "@/lib/email-code";
import { prisma } from "@/lib/prisma";
import { CATEGORY_COLORS, DEFAULT_CATEGORIES } from "@/lib/types";
import { accountAppearance, avatarUrl } from "@/lib/account-profile";
import { rateLimit } from "@/lib/rate-limit";

export function devSignInEnabled() {
  return (
    process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    process.env.ALLOW_DEV_SIGNIN === "1"
  );
}

async function clientIp() {
  const hdrs = await headers();
  return process.env.VERCEL
    ? hdrs.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    : process.env.TRUST_PROXY_IP === "1"
      ? hdrs.get("x-forwarded-for")?.split(",")[0]?.trim()
      : undefined;
}

async function accountDefaults() {
  const jar = await cookies();
  return {
    ...accountAppearance({
      language: jar.get("masareef-language")?.value ?? "ar-eg",
      theme: jar.get("masareef-theme")?.value ?? "light",
    }),
    categories: {
      create: DEFAULT_CATEGORIES.map((name, order) => ({
        name,
        order,
        isDefault: true,
        color: CATEGORY_COLORS[name],
      })),
    },
  };
}

const profileFields = {
  id: true,
  name: true,
  email: true,
  emailVerified: true,
  image: true,
} as const;
type NewAccount = {
  email: string;
  emailVerified: Date | null;
  name?: string | null;
};

async function createAccount(user: NewAccount) {
  try {
    return await prisma.user.create({
      data: {
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerified,
        ...(await accountDefaults()),
      },
      select: profileFields,
    });
  } catch (err) {
    if (
      typeof err === "object" &&
      err &&
      "code" in err &&
      err.code === "P2002"
    ) {
      return prisma.user.findUniqueOrThrow({
        where: { email: user.email },
        select: profileFields,
      });
    }
    throw err;
  }
}

export function getAuthOptions(): NextAuthOptions {
  const adapter = PrismaAdapter(prisma);
  return {
    adapter: {
      ...adapter,
      createUser: createAccount,
      getUser: (id) =>
        prisma.user.findUnique({ where: { id }, select: profileFields }),
      getUserByEmail: (email) =>
        prisma.user.findUnique({ where: { email }, select: profileFields }),
    },
    providers: [
      ...(devSignInEnabled()
        ? [
            CredentialsProvider({
              id: "dev-sign-in",
              name: "Local test account",
              credentials: { email: { type: "email" } },
              async authorize(credentials) {
                const email = credentials?.email?.trim().toLowerCase();
                if (
                  !email ||
                  email.length > 254 ||
                  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
                )
                  return null;
                const existing = await prisma.user.findUnique({
                  where: { email },
                  select: profileFields,
                });
                return (
                  existing ??
                  createAccount({
                    email,
                    name: email.split("@")[0].slice(0, 100),
                    emailVerified: null,
                  })
                );
              },
            }),
          ]
        : []),
      EmailProvider({
        server: {
          host: process.env.EMAIL_SERVER_HOST,
          port: Number(process.env.EMAIL_SERVER_PORT || 587),
          auth: {
            user: process.env.EMAIL_SERVER_USER,
            pass: process.env.EMAIL_SERVER_PASSWORD,
          },
        },
        from: process.env.EMAIL_FROM,
        maxAge: 30 * 60,
        sendVerificationRequest,
      }),
      CredentialsProvider({
        id: "email-code",
        name: "Email code",
        credentials: {
          email: { type: "email" },
          code: { type: "text" },
        },
        async authorize(credentials) {
          const email = credentials?.email?.trim().toLowerCase();
          const code = normalizeEmailCode(credentials?.code ?? "");
          if (
            !email ||
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            !code
          )
            return null;
          const addr = await rateLimit("email-otp", email, 5);
          const ip = await clientIp();
          const network = ip ? await rateLimit("email-otp-ip", ip, 25) : null;
          if (!addr.allowed || (network && !network.allowed)) {
            await clearEmailCode(email).catch(() => {});
            throw new Error(
              `RateLimit.${addr.allowed ? network?.retryAfter : addr.retryAfter}`,
            );
          }
          const ok = await verifyEmailCode(email, code);
          if (!ok) return null;
          const existing = await prisma.user.findUnique({
            where: { email },
            select: profileFields,
          });
          if (existing) {
            if (!existing.emailVerified) {
              return prisma.user.update({
                where: { id: existing.id },
                data: { emailVerified: new Date() },
                select: profileFields,
              });
            }
            return existing;
          }
          return createAccount({
            email,
            name: null,
            emailVerified: new Date(),
          });
        },
      }),
    ],
    session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
    pages: {
      signIn: "/auth/signin",
      verifyRequest: "/auth/verify-request",
      error: "/auth/error",
    },
    callbacks: {
      async signIn({ user, account, email }) {
        if (
          account?.provider === "email" &&
          !email?.verificationRequest &&
          user.email
        ) {
          await clearEmailCode(user.email).catch(() => {});
        }
        if (!email?.verificationRequest || !user.email) return true;
        const addr = await rateLimit(
          "email",
          user.email.trim().toLowerCase(),
          5,
        );
        const ip = await clientIp();
        const network = ip ? await rateLimit("email-ip", ip, 25) : null;
        if (addr.allowed && (!network || network.allowed)) return true;
        const base =
          process.env.NEXTAUTH_URL ||
          (process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : "http://localhost:3000");
        const location = new URL("/auth/error", base);
        location.searchParams.set(
          "error",
          `RateLimit.${addr.allowed ? network?.retryAfter : addr.retryAfter}`,
        );
        return location.href;
      },
      async jwt({ token, user, trigger }) {
        const id = user?.id || token.sub || token.id;
        if (id) token.sub = id;
        // Older sessions kept a complete data URL twice in the cookie.
        delete token.id;
        delete token.image;
        token.picture = avatarUrl(token.picture);
        if (id && (user || trigger === "update")) {
          const profile = await prisma.user.findUnique({
            where: { id },
            select: { name: true, image: true, currency: true },
          });
          token.name = profile?.name;
          token.picture = avatarUrl(profile?.image);
          token.currency = profile?.currency ?? "EGP";
        }
        return token;
      },
      async session({ session, token }) {
        if (session.user) {
          session.user.id = token.sub || "";
          session.user.currency = token.currency || "EGP";
          session.user.image = avatarUrl(token.picture);
        }
        return session;
      },
    },
    secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
  };
}
