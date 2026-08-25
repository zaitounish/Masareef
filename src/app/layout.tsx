import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Navigation } from "@/components/Navigation";
import { MilestoneConfetti } from "@/components/MilestoneConfetti";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { StoreProvider } from "@/lib/store";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/Toast";
import Providers from "@/components/Providers";
import "./globals.css";
import "@/components/toast.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Masareef | Budget Voice",
  description: "Frictionless daily expense recording via voice memos.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Masareef",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b1326",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <head>
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap" rel="stylesheet" crossOrigin="anonymous" />
      </head>
      <body className="font-body-sm text-body-sm bg-background text-on-background antialiased selection:bg-primary-container selection:text-on-primary-container">
        <div className="w-full min-h-screen md:min-h-[100dvh] max-w-full md:max-w-[90vw] lg:max-w-[80vw] xl:max-w-[75vw] 2xl:max-w-7xl mx-auto relative flex flex-col bg-surface shadow-2xl overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-96 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none z-0"></div>
          <Providers>
            <ThemeProvider>
              <StoreProvider>
                <ToastProvider>
                  <ErrorBoundary>
                    <Navigation />
                    {children}
                    <MilestoneConfetti />
                  </ErrorBoundary>
                </ToastProvider>
              </StoreProvider>
            </ThemeProvider>
          </Providers>
        </div>
      </body>
    </html>
  );
}