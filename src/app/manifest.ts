import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Masareef | Budget Voice",
    short_name: "Masareef",
    description: "Frictionless daily expense recording via voice memos.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b1326",
    theme_color: "#0b1326",
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}