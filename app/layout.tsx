import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "🐋 CRYPTO RISK DESK — Funding Rate + Geopolitical Intelligence",
  description: "Live cryptocurrency funding rate monitoring with geopolitical risk assessment",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
