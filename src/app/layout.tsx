import {THEME_BOOTSTRAP} from '@/lib/reader-theme';
import ThemeProvider from "@/components/layout/theme-provider";
import "./globals.css";
import { cn } from "@/lib/utils";



export const viewport = {width:"device-width",initialScale:1,viewportFit:"cover"} as const;

export const metadata = {
  title: "DeepReader - AI Assisted Reading",
  description: "A paragraph-level reading enhancement system.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html: THEME_BOOTSTRAP}} /></head>
      <body className={cn("min-h-screen bg-background text-foreground antialiased")}>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
