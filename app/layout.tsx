import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { Measure } from "@/components/measure";
import "./globals.css";

const themeScript = `try{var t=localStorage.getItem("theme")}catch(e){}
document.documentElement.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"`;

export const metadata: Metadata = {
  title: "CRM Data Rescue",
  description: "Spots bad CRM data changes overnight and lets business users restore them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${GeistMono.variable} h-full antialiased`}
    >
      <head>
        {/* Runs before the first paint, so the page never flashes the wrong theme. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}<Measure /></body>
    </html>
  );
}
