import type { ReactNode } from "react";
import "./globals.css";
import "./legacy.css";

export const metadata = {
  title: "Spice Route Kitchen",
  description: "An ordering assistant that remembers you",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
