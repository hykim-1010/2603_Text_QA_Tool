import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Text QA Sync",
  description: "Figma와 웹페이지 텍스트를 비교하여 검수합니다.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
