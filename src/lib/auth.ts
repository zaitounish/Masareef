import NextAuth, { type SessionStrategy, type User, type Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { PrismaAdapter } from "@auth/prisma-adapter";
import EmailProvider from "next-auth/providers/email";
import CredentialsProvider from "next-auth/providers/credentials";
import { sendVerificationRequest } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { DEFAULT_CATEGORIES } from "@/lib/types";

type ExtendedUser = User & { currency?: string };

// Wrap in a getter so EMAIL_SERVER_* env vars are read at request time,
// not at module-parse (build) time. This prevents undefined values from
// being baked into the Vercel bundle.
export function getAuthOptions() {
  const isDev = process.env.NODE_ENV === "development";
  const allowDevSignIn = isDev && process.env.ALLOW_DEV_SIGNIN === "1";

  return {
    adapter: PrismaAdapter(prisma),
    providers: [
      // Dev-only: sign in with any email (no password, no email send)
      // Extra ALLOW_DEV_SIGNIN gate so a mis-set NODE_ENV in prod can't create arbitrary accounts.
      ...(allowDevSignIn
        ? [
            CredentialsProvider({
              id: "dev-sign-in",
              name: "Dev Sign In",
              credentials: {
                email: { label: "Email", type: "email", placeholder: "dev@local" },
              },
async authorize(credentials) {
                    if (!credentials?.email) return null;
                    const email = String(credentials.email).trim().toLowerCase();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
                    let user = await prisma.user.findUnique({ where: { email } });
                    if (!user) {
                      const base = email.split("@")[0] || "dev";
                      try {
                        user = await prisma.user.create({
                          data: {
                            email,
                            name: base.slice(0, 100),
                            categories: {
                              create: DEFAULT_CATEGORIES.map((name, index) => ({
                                name,
                                isDefault: true,
                                order: index,
                              })),
                            },
                          },
                        });
                      } catch (err: unknown) {
                        // Parallel dev logins race on unique email — re-read instead of 500
                        if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "P2002") {
                          user = await prisma.user.findUnique({ where: { email } });
                          if (!user) return null;
                        } else throw err;
                      }
                    }
                    return { id: user.id, email: user.email, name: user.name, image: user.image, currency: user.currency };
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
      async jwt({ token, user }: { token: JWT; user?: ExtendedUser }): Promise<JWT> {
        if (user) {
          token.id = user.id;
          token.currency = user.currency ?? "EGP";
          token.image = user.image ?? null;
        }
        return token;
      },
      async session({ session, token }: { session: Session; token: JWT }): Promise<Session> {
        if (session.user && token) {
          session.user.id = token.id as string;
          session.user.currency = token.currency as string;
          session.user.image = token.image ?? null;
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