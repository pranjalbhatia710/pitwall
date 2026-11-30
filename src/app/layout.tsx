import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Fredoka, Nunito_Sans } from "next/font/google";
import "./globals.css";
import { TabBar, TopNav } from "@/components/Nav";

const display = Fredoka({ variable: "--font-display", subsets: ["latin"], weight: ["500", "600"] });
const body = Nunito_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "pitwall",
  description: "What did I spend, and is that normal for me?",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "pitwall", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#fff8ec" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} antialiased`}>
        <Suspense fallback={<div className="h-[52px]" />}>
          <TopNav />
        </Suspense>
        <main className="main-pad mx-auto max-w-4xl px-4 pt-4 sm:pt-6">{children}</main>
        <Suspense fallback={null}>
          <TabBar />
        </Suspense>
      </body>
    </html>
  );
}
