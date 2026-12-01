import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";

import { generalSans } from "@/app/fonts";
import { Providers } from "@/app/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "tiny-url",
  description:
    "Short links that record when they were opened, never who opened them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${generalSans.variable} ${GeistMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
