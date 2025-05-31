import type { Metadata, Viewport } from 'next';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lucia · cours de langues à l’oral',
  description:
    'Néerlandais, italien, anglais : un cours oral avec Lucia, qui t’écoute en direct et t’arrête sur le mot qui accroche.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#fbf8f3',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
