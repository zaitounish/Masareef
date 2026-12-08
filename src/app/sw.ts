import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  type PrecacheEntry,
} from "serwist";

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[];
};

function publicAsset(path: string) {
  return (
    path.startsWith("/_next/static/") ||
    /^\/(offline\.html|offline-draft\.js|icon-[\w-]+\.png|apple-touch-icon\.png)$/.test(
      path,
    )
  );
}

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST.filter((entry) =>
    publicAsset(
      new URL(
        typeof entry === "string" ? entry : entry.url,
        self.location.origin,
      ).pathname,
    ),
  ),
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    {
      matcher: ({ sameOrigin, url }) => sameOrigin && publicAsset(url.pathname),
      handler: new CacheFirst({
        cacheName: "masareef-public-v3",
        plugins: [
          new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 7 * 86400 }),
        ],
      }),
    },
    {
      matcher: ({ sameOrigin, request, url }) =>
        sameOrigin &&
        request.mode === "navigate" &&
        !url.pathname.startsWith("/api/") &&
        !url.pathname.startsWith("/auth/") &&
        url.pathname !== "/offline" &&
        !url.pathname.startsWith("/offline/"),
      handler: new NetworkFirst({
        cacheName: "masareef-pages-v1",
        networkTimeoutSeconds: 3,
        plugins: [
          new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 7 * 86400 }),
        ],
      }),
    },
    { matcher: () => true, handler: new NetworkOnly() },
  ],
});

serwist.setCatchHandler(async ({ request }) => {
  if (request.mode === "navigate") {
    const fallback = await serwist.matchPrecache("/offline.html");
    if (fallback) return fallback;
  }
  return Response.error();
});

const retiredCaches = new Set([
  "masareef-public-v2",
  "apis",
  "pages",
  "pages-rsc",
  "pages-rsc-prefetch",
  "others",
  "next-data",
  "static-data-assets",
  "cross-origin",
  "offline-fallback",
  "next-image",
]);
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => retiredCaches.has(name))
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

function safeSameOriginPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/";
  }
  try {
    const parsed = new URL(raw, self.location.origin);
    return parsed.origin === self.location.origin ? raw : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  let payload: {
    title?: string;
    body?: string;
    url?: string;
    tag?: string;
  } = {};
  if (event.data) {
    try {
      payload = event.data.json() as typeof payload;
    } catch {
      const text = event.data.text();
      if (text) payload = { body: text };
    }
  }
  const title = payload.title || "Masareef | مصاريف";
  const targetUrl = safeSameOriginPath(payload.url);
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "",
      icon: "/icon-192x192.png?v=daftar2",
      badge: "/icon-192x192.png?v=daftar2",
      tag: payload.tag || "masareef-reminder",
      data: { url: targetUrl },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: unknown } | undefined;
  const targetUrl = new URL(
    safeSameOriginPath(data?.url),
    self.location.origin,
  ).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url === targetUrl && "focus" in client) {
            return client.focus();
          }
        }
        for (const client of clientList) {
          if (
            client.url.startsWith(self.location.origin) &&
            "navigate" in client &&
            "focus" in client
          ) {
            return client
              .navigate(targetUrl)
              .then((navigated) =>
                navigated ? navigated.focus() : undefined,
              );
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});

serwist.addEventListeners();
