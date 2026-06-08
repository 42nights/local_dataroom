import "../lib/local-mode";
import type { Metadata } from "next";
import { Inter, Crimson_Pro } from "next/font/google";
import { Toaster } from "sonner";
import { tenant } from "../lib/tenant";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const crimson = Crimson_Pro({
  subsets: ["latin"],
  variable: "--font-crimson",
});

const DR_DESC = `An investor-ready data room — ask questions and get answers sourced to the documents. Powered by ${tenant.displayName}.`;

// Single canonical product name used in the tab title, OG card, and Twitter
// card. A custom tenant gets "<Name> Data Room"; the default tenant ("Dataroom")
// falls back to the clean brand so the tab never reads "Dataroom Data Room".
const PRODUCT_NAME =
  tenant.displayName && tenant.displayName !== "Dataroom"
    ? `${tenant.displayName} Data Room`
    : "42nights Data Room";

export const metadata: Metadata = {
  metadataBase: new URL("https://dataroom-rho.vercel.app"),
  title: PRODUCT_NAME,
  description: DR_DESC,
  openGraph: {
    title: PRODUCT_NAME,
    description: DR_DESC,
    url: "https://dataroom-rho.vercel.app",
    siteName: "42nights",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: PRODUCT_NAME,
    description: DR_DESC,
  },
  ...(tenant.logoUrl ? { icons: { icon: tenant.logoUrl } } : {}),
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${crimson.variable}`}>
      <head>
        {/* Inject tenant primary color before Tailwind paint when set */}
        {tenant.primaryColor && (
          <style>{`:root{--tenant-primary:${tenant.primaryColor};--brand-accent:${tenant.primaryColor};}`}</style>
        )}
        {tenant.logoUrl && <link rel="icon" href={tenant.logoUrl} />}
      </head>
      <body className="min-h-screen font-sans antialiased">
        {children}
        <Toaster position="top-right" />
      </body>
    </html>
  );
}
