import type { Metadata, Viewport } from 'next';

// Página pública que se abre desde el QR/link de un remito en celulares ajenos al panel: sin indexar y con zoom habilitado.
export const metadata: Metadata = {
  title: 'Firma de remito',
  robots: { index: false, follow: false },
};

// Pisa el viewport de la raíz (que bloquea el zoom): ver src/app/firmar-conformidad/layout.tsx.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: 'cover',
};

export default function FirmarLayout({ children }: { children: React.ReactNode }) {
  return <div className="permitir-zoom">{children}</div>;
}
