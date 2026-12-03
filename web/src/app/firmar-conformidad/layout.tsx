import type { Metadata, Viewport } from 'next';

// Página pública que abre el CLIENTE en su propio celular: no tiene que salir en buscadores y el texto es chico, así que se puede ampliar.
export const metadata: Metadata = {
  title: 'Firma de conformidad',
  robots: { index: false, follow: false },
};

// El layout raíz bloquea el zoom (el panel se comporta como app instalada). Los valores del segmento pisan a los de la raíz: hay que
// poner los dos explícitos (omitirlos no los quita). Sintaxis: node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-viewport.md
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: 'cover',
};

export default function FirmarConformidadLayout({ children }: { children: React.ReactNode }) {
  // .permitir-zoom: ver globals.css (el CSS global bloquea el pellizco en Android).
  return <div className="permitir-zoom">{children}</div>;
}
