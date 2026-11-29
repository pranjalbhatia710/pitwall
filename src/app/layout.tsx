import type { Metadata } from "next";
import { Fredoka, Nunito_Sans } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/Nav";

const display = Fredoka({ variable: "--font-display", subsets: ["latin"], weight: ["500", "600"] });
const body = Nunito_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "pitwall",
  description: "Open-source, self-hosted spending tracker. Your own Rocket Money.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} antialiased`}>
        <Nav />
        <main className="mx-auto max-w-4xl px-4 pb-20 pt-6">{children}</main>
      </body>
    </html>
  );
}
