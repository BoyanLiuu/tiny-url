import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "tiny-url",
  description:
    "Short links that record when they were opened, never who opened them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
