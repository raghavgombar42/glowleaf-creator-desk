import type { Metadata } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Shell } from "@/components/shell";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--font-serif", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-face", display: "swap" });

export const metadata: Metadata = {
  title: "Glowleaf — Creator Desk",
  description: "Upload a campaign roster; every creator is confirmed or accounted for within two hours, never above the approved fee.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${serif.variable} ${mono.variable}`}>
      <body className="min-h-dvh font-sans text-[14px] leading-[1.5]">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
