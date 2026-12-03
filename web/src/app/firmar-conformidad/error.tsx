'use client';

// Si algo de la pantalla de firma falla al dibujarse (por ejemplo un resumen con forma inesperada), el cliente ve este mensaje en vez de
// una pantalla en blanco.
export default function FirmarConformidadError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-lg font-extrabold">No pudimos mostrar la pantalla de firma</div>
      <div className="text-sm font-semibold text-muted">Probá de nuevo. Si sigue igual, pedile al técnico que te mande el link otra vez.</div>
      <button type="button" onClick={reset} className="rounded-md bg-primary-600 px-5 py-3 text-sm font-bold text-white">
        Reintentar
      </button>
    </div>
  );
}
