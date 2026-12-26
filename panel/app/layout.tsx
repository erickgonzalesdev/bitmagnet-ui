import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "bitmagnet",
  description: "Terminal-style frontend for bitmagnet",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
