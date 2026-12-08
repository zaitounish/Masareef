import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Navigation } from "@/components/Navigation";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ToastProvider } from "@/components/ui/Toast";
import { StoreProvider } from "@/lib/store";
import { ThemeProvider } from "@/lib/theme";
import { I18nProvider } from "@/lib/i18n/context";
import { readAppearance } from "@/lib/appearance";
import Providers from "@/components/Providers";
import "./globals.css";

const latin = localFont({
  src: "./fonts/instrument-sans-latin.woff2",
  variable: "--font-instrument",
  weight: "400 700",
  display: "swap",
});
const arabic = localFont({
  src: "./fonts/cairo-arabic.woff2",
  variable: "--font-cairo",
  weight: "200 1000",
  display: "swap",
});

const appOrigin =
  process.env.NEXTAUTH_URL ||
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(appOrigin),
  title: { default: "Masareef | مصاريف", template: "%s | Masareef" },
  description:
    "Your household ledger. Record expenses, plan your budget and see where your money goes.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg?v=daftar2", type: "image/svg+xml" },
      { url: "/icon-192x192.png?v=daftar2", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      {
        url: "/apple-touch-icon.png?v=daftar2",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    title: "Masareef | مصاريف",
    description:
      "Your household ledger. Record expenses, plan your budget and see where your money goes.",
    siteName: "Masareef",
  },
  appleWebApp: { capable: true, title: "Masareef", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F4EB" },
    { media: "(prefers-color-scheme: dark)", color: "#1B2327" },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { language, theme } = await readAppearance();
  return (
    <html
      lang={language === "ar-eg" ? "ar-EG" : "en"}
      dir={language === "ar-eg" ? "rtl" : "ltr"}
      data-theme={theme}
      className={latin.variable + " " + arabic.variable}
    >
      <body>
        <Providers>
          <I18nProvider initialLanguage={language}>
            <ThemeProvider initialTheme={theme}>
              <StoreProvider>
                <ToastProvider>
                  <ErrorBoundary>
                    <Navigation>{children}</Navigation>
                  </ErrorBoundary>
                </ToastProvider>
              </StoreProvider>
            </ThemeProvider>
          </I18nProvider>
        </Providers>
      </body>
    </html>
  );
}
