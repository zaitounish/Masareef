import type { Metadata, Viewport } from "next";
import { Outfit, Cairo } from "next/font/google";
import { Navigation } from "@/components/Navigation";
import { MilestoneConfetti } from "@/components/MilestoneConfetti";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { StoreProvider } from "@/lib/store";
import { ThemeProvider } from "@/lib/theme";
import { I18nProvider } from "@/lib/i18n/context";
import { ToastProvider } from "@/components/Toast";
import Providers from "@/components/Providers";
import "./globals.css";
import "@/components/toast.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Masareef | Obsidian Kinetic Voice Budget",
  description: "Precise, AI-driven voice expense tracking and liquidity pacing.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/masareef-logo.svg",
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "Masareef",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#10141a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${cairo.variable} dark h-full antialiased`}
    >
      <head>
        {/* Google Material Symbols Outlined */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
          crossOrigin="anonymous"
        />
      </head>
      <body className="bg-surface text-on-surface font-body-md text-body-md antialiased selection:bg-primary-container selection:text-on-primary-container min-h-screen flex flex-col">
        <Providers>
          <I18nProvider>
            <ThemeProvider>
              <StoreProvider>
                <ToastProvider>
                  <ErrorBoundary>
                    <div className="w-full min-h-screen max-w-lg md:max-w-xl lg:max-w-2xl mx-auto relative flex flex-col bg-surface shadow-2xl overflow-x-hidden">
                      <Navigation />
                      <div className="flex-1 flex flex-col w-full">
                        {children}
                      </div>
                      <MilestoneConfetti />
                    </div>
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