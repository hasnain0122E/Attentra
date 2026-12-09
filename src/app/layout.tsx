import './globals.css';
import type { Metadata } from 'next';
import localFont from 'next/font/local';

const display = localFont({
  src: [
    { path: './fonts/space-grotesk-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/space-grotesk-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/space-grotesk-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-display',
  display: 'swap',
});

const body = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-body',
  display: 'swap',
});

const mono = localFont({
  src: [
    { path: './fonts/jetbrains-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/jetbrains-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-mono',
  display: 'swap',
});

const TITLE = "Attentra — Top-model answers. Up to 44% lower cost.";
const DESCRIPTION =
  "One API, many models, smarter routing. Attentra weighs each request's task, difficulty, predicted answer quality and cost, picks the cheapest model from OpenAI, Anthropic or Google likely to answer well, and retries or reroutes failed and blank answers. 44% cheaper than always using Claude Sonnet 5 on our benchmark.";

export const metadata: Metadata = {
  metadataBase: new URL("https://attentra-nine.vercel.app"),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "Attentra",
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <head>
        <link rel="preload" href="/fonts/Reservation%20Wide%20Regular.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
        {/* Marks low-end and data-saving devices before first paint so CSS can drop heavy effects. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var n=navigator;if((n.hardwareConcurrency||8)<=4||(n.deviceMemory&&n.deviceMemory<=4)||(n.connection&&n.connection.saveData))document.documentElement.setAttribute('data-lite','')}catch(e){}",
          }}
        />
      </head>
      <body className="font-body">
        {children}
      </body>
    </html>
  );
}
