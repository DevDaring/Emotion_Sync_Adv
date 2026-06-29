import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ResonAd — emotionally-congruent, brand-safe ad decisioning",
  description:
    "An emotional digital twin of every title in Aurora pgvector. Place ads where they are emotionally congruent and land on a natural break — never mid-climax.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
