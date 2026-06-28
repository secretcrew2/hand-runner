import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HandTrack Runner",
  description: "A lane runner game controlled primarily by MediaPipe hand tracking.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-[#0b0f19] text-gray-100 antialiased selection:bg-[#7C3AED] selection:text-white">
        {children}
      </body>
    </html>
  );
}