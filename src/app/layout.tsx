import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";

const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", weight: ["400", "500", "600", "700", "800"] });

// Night Tide colour theme (see globals.css).
const THEME = "tide";

export const metadata: Metadata = {
  title: "PsyHuddle",
  description: "A trusted community for psychologists, researchers and students.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PsyHuddle", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#0c1a2b", colorScheme: "dark", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={THEME}>
      <body className={`${figtree.variable} font-sans antialiased`}>
        {children}
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js')}` }} />
      </body>
    </html>
  );
}
