import { Plus_Jakarta_Sans } from 'next/font/google';
import './theme.css';
import './globals.css';
import './redesign.css';
import Toaster from '@/components/Toast';

// Self-hosted at build time: no render-blocking request to Google and no font swap flash.
const sans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-sans',
});

export const metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://investmenttracker.app'),
  title: {
    default: 'InvestmentTracker | Plan long-term goals with confidence',
    template: '%s | InvestmentTracker',
  },
  description: 'A privacy-first investment tracker for families. Plan goals, track installments, and stay in control.',
  applicationName: 'InvestmentTracker',
  keywords: ['investment tracker', 'goal planning', 'personal finance app', 'portfolio tracking'],
  openGraph: {
    title: 'InvestmentTracker',
    description: 'Track investments and long-term goals in one secure dashboard.',
    type: 'website',
    siteName: 'InvestmentTracker',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'InvestmentTracker',
    description: 'Track investments and long-term goals in one secure dashboard.',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF8F2' },
    { media: '(prefers-color-scheme: dark)', color: '#0E1311' },
  ],
};

// Applies the saved theme before first paint so pages never flash the wrong colours.
const THEME_BOOT = `try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark')t='system';document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="system" className={sans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
