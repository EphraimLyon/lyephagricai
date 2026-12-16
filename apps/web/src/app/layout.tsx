import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
// @ts-expect-error CSS imports are handled by Next.js.
import './globals.css';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'LyephAgricAI',
  description: 'AI-powered agricultural ecosystem',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${inter.className} antialiased`}>{children}</body>
    </html>
  );
}