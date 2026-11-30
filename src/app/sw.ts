import {
  CacheFirst,
  ExpirationPlugin,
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
serwist.addEventListeners();
