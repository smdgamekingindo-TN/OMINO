import { NativePushRegistration } from "@/components/NativePushRegistration";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const viewport = { themeColor: "#040c2e" };

export const metadata: Metadata = {
  title: "OMINO Merchant",
  applicationName: "OMINO Merchant",
  manifest: "/merchant.webmanifest",
  icons: {
    icon: [{ url: "/merchant-48.png", sizes: "48x48", type: "image/png" }],
    apple: "/merchant-180.png",
  },
  description: "Manage merchant orders and store account on OMINO",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col"><NativePushRegistration />{children}</body>
    </html>
  );
}
