import type { Metadata } from "next";
import { EB_Garamond, Montserrat, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import SiteNav from "@/components/SiteNav";
import "./globals.css";

// Display serif for headlines — the "human" voice of the brand.
const garamond = EB_Garamond({
  variable: "--font-garamond",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
});

// Clean geometric sans for UI/body.
const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FlowPilot — Website Audits on Autopilot",
  description: "Add your website, get scheduled audits, AI-powered improvement suggestions.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${garamond.variable} ${montserrat.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <SiteNav />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
