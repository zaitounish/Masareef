import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Masareef | مصاريف",
    short_name: "Masareef",
    description: "Record expenses and plan your household budget.",
    start_url: "/",
    scope: "/",
    categories: ["finance"],
    display: "standalone",
    background_color: "#f7f4eb",
    theme_color: "#f7f4eb",
    icons: [
      {
        src: "/icon-192x192.png?v=daftar2",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512x512.png?v=daftar2",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-512x512.png?v=daftar2",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
