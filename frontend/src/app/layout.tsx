import type { Metadata, Viewport } from "next";
import { Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import { CueWorkspaceProvider } from "@/store/CueWorkspaceContext";

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Cue — Voice-First Business Operating System",
  description:
    "Run your kirana or retail business by speaking naturally in Hindi, Hinglish, or English.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Cue",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F5F7" },
    { media: "(prefers-color-scheme: dark)", color: "#161618" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-ui-theme="console"
      className={notoDevanagari.variable}
    >
      <body className="font-sans bg-paper text-ink antialiased selection:bg-vermilion-soft selection:text-ink">
        <CueWorkspaceProvider>{children}</CueWorkspaceProvider>
      </body>
    </html>
  );
}
