import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TonyNoah ResumeATS × Mercor — Parse, Score & Optimize Your Resume",
  description: "TonyNoah ResumeATS × Mercor: upload your PDF resume, get a reliable parse with diagnostics, an ATS score out of 100, ranked matches against live Mercor roles, and a one-click ATS-optimized rewrite.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-100 text-slate-900 antialiased">
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
