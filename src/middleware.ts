import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

// Routes that don't require authentication
const PUBLIC_PATHS = [
  "/auth",        // sign-in, verify-request, error pages
  "/api/auth",    // NextAuth API routes
  "/_next",       // Next.js internals
  "/favicon.ico",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public paths without checking auth
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // Verify JWT session token
  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  });

  if (!token) {
    const signInUrl = new URL("/auth/signin", request.url);
    // Preserve the intended destination so user returns after sign-in
    signInUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon, manifest, apple-touch-icon (static assets)
     * - public folder files
     */
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|apple-touch-icon\\.png|public).*)",
  ],
};