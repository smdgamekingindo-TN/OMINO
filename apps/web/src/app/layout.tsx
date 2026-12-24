import { NativePushRegistration } from "@/components/NativePushRegistration";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { OminoProvider } from "@/components/OminoProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport = { themeColor: "#052f20" };

export const metadata: Metadata = {
  title: "OMINO",
  description: "OMINO",
  applicationName: "OMINO Customer",
  manifest: "/customer.webmanifest",
  icons: { icon: "/customer-48.png", shortcut: "/customer-48.png", apple: "/customer-180.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <OminoProvider><NativePushRegistration />{children}</OminoProvider>
      </body>
    </html>
  );
}
