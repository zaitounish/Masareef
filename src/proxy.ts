import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

// Routes that don't require authentication
const PUBLIC_PATHS = [
  "/auth", // sign-in, verify-request, error pages
  "/api/auth", // NextAuth API routes
  "/_next", // Next.js internals
  "/favicon.ico",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
  "/icon-", // PWA icons (192x192, 512x512, maskable)
  "/sw.js", // service worker
  "/robots.txt",
  "/offline",
  "/offline.html",
  "/offline-draft.js",
  "/masareef-logo.png",
  "/masareef-logo.svg",
  "/icon.svg",
  "/apple-icon.png",
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => {
    // Prefix entries like "/icon-" intentionally match any icon file
    if (p.endsWith("-")) return pathname.startsWith(p);
    return pathname === p || pathname.startsWith(p + "/");
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // This exact endpoint authenticates its own intake-only device token.
  if (pathname === "/api/bank-alerts" && request.method === "POST") return NextResponse.next();
  // Cron reminders endpoint verifies CRON_SECRET via Bearer token itself.
  if (
    pathname === "/api/cron/reminders" &&
    (request.method === "GET" || request.method === "POST")
  ) {
    return NextResponse.next();
  }

  // Allow public paths without checking auth
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // Verify JWT session token
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
  });

  if (!token) {
    // API routes must get JSON 401, not HTML redirect (fetch res.json() would throw)
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const signInUrl = new URL("/auth/signin", request.url);
    // Preserve the intended destination so user returns after sign-in
    signInUrl.searchParams.set(
      "callbackUrl",
      pathname + request.nextUrl.search,
    );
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
     * - favicon, manifest, apple-touch-icon, PWA icons,
     *   service worker, robots.txt (static assets)
     */
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|apple-touch-icon\\.png|icon-.*\\.png|sw\\.js|robots\\.txt).*)",
  ],
};
