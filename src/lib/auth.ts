import NextAuth, { type SessionStrategy } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import EmailProvider from "next-auth/providers/email";
import CredentialsProvider from "next-auth/providers/credentials";
import { sendVerificationRequest } from "@/lib/email";
import { prisma } from "@/lib/prisma";

// Wrap in a getter so EMAIL_SERVER_* env vars are read at request time,
// not at module-parse (build) time. This prevents undefined values from
// being baked into the Vercel bundle.
export function getAuthOptions() {
  const isDev = process.env.NODE_ENV === "development";

  return {
    adapter: PrismaAdapter(prisma),
    providers: [
      // Dev-only: sign in with any email (no password, no email send)
      ...(isDev
        ? [
            CredentialsProvider({
              id: "dev-sign-in",
              name: "Dev Sign In",
              credentials: {
                email: { label: "Email", type: "email", placeholder: "dev@local" },
              },
              async authorize(credentials) {
                if (!credentials?.email) return null;
                const email = credentials.email as string;
                let user = await (prisma as any).user.findUnique({ where: { email } });
                if (!user) {
                  user = await (prisma as any).user.create({
                    data: { email, name: email.split("@")[0] },
                  });
                }
                return { id: user.id, email: user.email, name: user.name, currency: user.currency };
              },
            }),
          ]
        : []),
      // Production: Email magic link — evaluated at request time so env vars
      // are available even when not set during the build step on Vercel.
      EmailProvider({
        server: {
          host: process.env.EMAIL_SERVER_HOST,
          port: Number(process.env.EMAIL_SERVER_PORT),
          auth: {
            user: process.env.EMAIL_SERVER_USER,
            pass: process.env.EMAIL_SERVER_PASSWORD,
          },
        },
        from: process.env.EMAIL_FROM,
        sendVerificationRequest,
      }),
    ],
    session: {
      strategy: "jwt" as SessionStrategy,
      maxAge: 30 * 24 * 60 * 60, // 30 days
    },
    pages: {
      signIn: "/auth/signin",
      verifyRequest: "/auth/verify-request",
      error: "/auth/error",
    },
    callbacks: {
      async jwt({ token, user }: { token: any; user?: any }) {
        if (user) {
          token.id = user.id;
          token.currency = (user as any).currency;
        }
        return token;
      },
      async session({ session, token }: { session: any; token: any }) {
        if (session.user && token) {
          session.user.id = token.id;
          session.user.currency = token.currency;
        }
        return session;
      },
    },
    secret: process.env.NEXTAUTH_SECRET,
    url: process.env.NEXTAUTH_URL,
    debug: isDev,
  };
}

export const { GET, POST } = NextAuth(getAuthOptions());