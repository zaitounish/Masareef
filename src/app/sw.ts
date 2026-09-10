import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig, RuntimeCaching } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const runtimeCaching: RuntimeCaching[] = [
  ...defaultCache,
  {
    matcher: ({ request }) => request.mode === "navigate",
    handler: "NetworkFirst",
    options: {
      networkTimeoutSeconds: 3,
      cacheName: "offline-fallback",
      plugins: [
        {
          cacheWillUpdate: async ({ response }: { response: Response }) => {
            if (!response.ok && response.type !== "opaque") {
              return null;
            }
            return response;
          },
        },
      ],
    },
  },
  {
    matcher: ({ url }) => url.pathname.startsWith("/api/transactions"),
    handler: "NetworkOnly",
    options: {
      plugins: [
        {
          fetchDidFail: async ({ request }: { request: Request }) => {
            const client = await self.clients.matchAll({ includeUncontrolled: true });
            client.forEach((c) => c.postMessage({ type: "SYNC_FAILED", url: request.url }));
          },
        },
      ],
    },
  },
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
});

self.addEventListener("message", (event: ExtendableMessageEvent) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

serwist.addEventListeners();