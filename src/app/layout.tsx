import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FrontDesk — Voice Receptionist & Booking Operations",
  description:
    "Real-time Gemini 3.8 Live Voice Receptionist with PostgreSQL double-booking protection and n8n automation webhooks.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[#F7F7F5] font-sans text-[#141413] antialiased selection:bg-[#141413] selection:text-white">
        {children}
      </body>
    </html>
  );
}
