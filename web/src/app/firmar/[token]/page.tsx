'use client';

import Image from 'next/image';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FirmaPad } from '@/app/(dashboard)/deposito/FirmaPad';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ApiError, firmarPedidoPublico, getPedidoFirmaPublico, type PedidoFirmaPublico } from '@/lib/api';
import { VINCULO_RECIBE_LABEL, type VinculoRecibe } from '@/lib/types';

// Página pública pensada para el celular del técnico: se abre desde el QR/link de la hoja de ruta, sin iniciar sesión.
export default function FirmarPage() {
  const { token } = useParams<{ token: string }>();
  const [pedido, setPedido] = useState<PedidoFirmaPublico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firma, setFirma] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  // Remitos del depósito: no siempre firma el técnico (a veces es un cliente o el laboratorio), así que se pregunta quién recibe.
  const [recibeNombre, setRecibeNombre] = useState('');
  const [recibeVinculo, setRecibeVinculo] = useState<VinculoRecibe>('tecnico');
  const esRemito = !!pedido?.remito || !!pedido?.traspaso;

  useEffect(() => {
    getPedidoFirmaPublico(token)
      .then((p) => {
        setPedido(p);
        if (p.remito || p.traspaso) setRecibeNombre(p.tecnicoNombre);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No se pudo abrir la hoja. Revisá tu conexión.'));
  }, [token]);

  async function enviar() {
    if (!firma) return;
    if (esRemito && !recibeNombre.trim()) {
      setError('Escribí el nombre de quien recibe.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await firmarPedidoPublico(token, firma, esRemito ? { recibeNombre: recibeNombre.trim(), recibeVinculo } : undefined);
      setListo(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo enviar la firma. Probá de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  const aTecnico = pedido?.sentido === 'a_tecnico';

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-bg px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))]">
      <Image src="/logo-wara.png" alt="WARA" width={120} height={34} priority className="h-8 w-auto self-start" />

      {error && !listo && <Card className="border border-danger-300 p-4 text-sm font-semibold text-danger-700">{error}</Card>}

      {!pedido && !error && <div className="text-sm font-semibold text-muted">Cargando…</div>}

      {listo && (
        <Card className="flex flex-col items-center gap-2 border border-neutral-200 p-8 text-center shadow-none">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success-600 text-2xl text-white">✓</div>
          <div className="text-lg font-extrabold">Firma enviada</div>
          <div className="text-sm font-semibold text-muted">{pedido?.traspaso?.tipo === 'recibo' ? 'El recibo quedó firmado y cerrado.' : esRemito ? 'El remito quedó firmado y cerrado.' : 'Ya aparece en la hoja de ruta.'} Podés cerrar esta pantalla.</div>
        </Card>
      )}

      {pedido && pedido.firmada && !listo && (
        <Card className="border border-neutral-200 p-5 text-center text-sm font-semibold text-muted shadow-none">Esta hoja de ruta ya fue firmada.</Card>
      )}

      {pedido && !pedido.firmada && !listo && (
        <>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary-500">
              {pedido.traspaso ? (pedido.traspaso.tipo === 'recibo' ? 'Recibo de devolución' : 'Remito de entrega') : pedido.remito ? `Remito del ${pedido.remito.fecha.split('-').reverse().join('/')}` : `Hoja de ruta ${pedido.transferenciaId}`}
            </div>
            <div className="text-xl font-extrabold">{aTecnico ? 'Firmá la recepción' : 'Firmá la devolución'}</div>
            <div className="text-[13px] font-semibold text-muted">
              {pedido.traspaso
                ? pedido.traspaso.tipo === 'recibo'
                  ? `Recibe: ${pedido.traspaso.entrega || 'depósito'}`
                  : `Entrega: ${pedido.traspaso.entrega || 'depósito'}`
                : pedido.remito
                ? `Entrega: ${pedido.remito.entrega || 'depósito'}`
                : `${pedido.tecnicoNombre} · ${aTecnico ? 'recibís del depósito' : 'entregás al depósito'}`}
            </div>
          </div>

          <Card className="flex flex-col border border-neutral-200 p-0 shadow-none">
            {pedido.lineas.map((l, i) => (
              <div key={i} className="border-t border-neutral-200 px-4 py-2.5 first:border-t-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-bold">{l.nombre}</span>
                  <span className="text-lg font-extrabold">{l.cantidad}</span>
                </div>
                {l.series.length > 0 && <div className="font-mono text-[11px] font-semibold text-muted">{l.series.join(', ')}</div>}
              </div>
            ))}
          </Card>

          {esRemito && (
            <Card className="flex flex-col gap-2 border border-neutral-200 p-4 shadow-none">
              <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
                {pedido.traspaso?.tipo === 'recibo' ? 'Nombre de quien entrega' : 'Nombre de quien recibe'}
                <input
                  value={recibeNombre}
                  onChange={(e) => setRecibeNombre(e.target.value)}
                  maxLength={120}
                  className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-[14px] font-semibold text-text outline-none focus:border-primary-400"
                />
              </label>
              <div className="text-[12px] font-bold text-muted">Quién es</div>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(VINCULO_RECIBE_LABEL) as VinculoRecibe[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setRecibeVinculo(v)}
                    className={`rounded-md px-3 py-2 text-[13px] font-bold ${recibeVinculo === v ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-muted'}`}
                  >
                    {VINCULO_RECIBE_LABEL[v]}
                  </button>
                ))}
              </div>
            </Card>
          )}

          <FirmaPad titulo="Tu firma" nombre={esRemito ? recibeNombre || 'Quien firma' : pedido.tecnicoNombre} onChange={setFirma} />

          <Button className="w-full" disabled={!firma || enviando} onClick={enviar}>
            {enviando ? 'Enviando…' : 'Confirmar y firmar'}
          </Button>
        </>
      )}
    </div>
  );
}
