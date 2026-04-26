import type { Metadata } from "next";
import { Geist, Geist_Mono, Space_Mono, VT323 } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Dial / scale / PTT copy — technical monospace */
const tunerMono = Space_Mono({
  variable: "--font-tuner",
  subsets: ["latin"],
  weight: ["400", "700"],
});

const cozy = VT323({
  variable: "--font-cozy",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "CozyCast",
  description: "A synchronized two-player radio for two",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${tunerMono.variable} ${cozy.variable} h-full antialiased`}
    >
      <body className="min-h-dvh min-h-full flex flex-col bg-zinc-100 text-neutral-900">
        {children}
      </body>
    </html>
  );
}
