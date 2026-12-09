import type { Metadata } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';

export const metadata: Metadata = {
  title: 'Eco Nutrición | Gestor de Facturas & Asesoría Fiscal',
  description: 'Control y automatización de facturas emitidas y recibidas para Eco Nutrición con cierre trimestral para asesoría.',
  icons: {
    icon: '/icon.png',
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'Gestor de Facturas & Asesoría Fiscal',
    description: 'Control documental, OCR con IA, fiscalidad Verifactu y cierre trimestral para asesoría.',
    type: 'website',
    locale: 'es_ES',
    images: [{ url: '/logo.png', alt: 'Gestor de Facturas' }],
  },
  twitter: {
    card: 'summary',
    title: 'Gestor de Facturas & Asesoría Fiscal',
    description: 'Control documental, OCR con IA, fiscalidad Verifactu y cierre trimestral para asesoría.',
    images: ['/logo.png'],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className="bg-slate-50 text-slate-900 min-h-screen font-sans antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
