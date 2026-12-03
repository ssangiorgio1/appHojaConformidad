'use client';

import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/Icons';
import { getEstadoPedidoFirma } from '@/lib/api';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';

// Cierra el remito: quien lo recibe (técnico, cliente o laboratorio) firma desde su celular con el link o el QR. Mientras no firme, el
// remito sigue como borrador y se puede cambiar; si cambia después de pedir la firma, el link deja de servir (hay que pedir otro).
export function FirmaRemitoModal({
  pedir,
  mensaje: armarMensaje,
  titulo = 'Cerrar el remito',
  onClose,
  onFirmado,
}: {
  // Crea el pedido de firma (remito de Preparación, remito libre o recibo) y devuelve el token del link.
  pedir: () => Promise<{ token: string }>;
  // Texto para mandar por WhatsApp con el link.
  mensaje: (link: string) => string;
  titulo?: string;
  onClose: () => void;
  onFirmado: () => void;
}) {
  useBodyScrollLock(true);
  const { getIdToken } = useAuth();
  const [estado, setEstado] = useState<'generando' | 'esperando' | 'firmada' | 'error'>('generando');
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  const [copiado, setCopiado] = useState(false);
  // El link apunta a localhost: solo se abre en esta PC, el celular no puede.
  const [soloEstaPc, setSoloEstaPc] = useState(false);
  // En desarrollo React monta el componente dos veces (modo estricto): el pedido se crea una sola vez, pero el "sigue abierto" tiene que
  // reponerse en el segundo montaje; si no, el primer pedido termina sin poder mostrar nada y queda en "Generando…".
  const iniciado = useRef(false);
  const vivoRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  async function generar() {
    try {
      const { token } = await pedir();
      // NEXT_PUBLIC_FIRMA_BASE_URL: dirección del panel que el celular SÍ puede abrir (ej. http://192.168.0.152:3000 en pruebas locales).
      const base = (process.env.NEXT_PUBLIC_FIRMA_BASE_URL || window.location.origin).replace(/\/$/, '');
      const url = `${base}/firmar/${token}`;
      setSoloEstaPc(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
      const img = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: '#22293F', light: '#ffffff' } });
      if (!vivoRef.current) return;
      setLink(url);
      setQr(img);
      setEstado('esperando');
      timerRef.current = setInterval(async () => {
        try {
          const r = await getEstadoPedidoFirma(await getIdToken(), token);
          if (!vivoRef.current || !r.firmada) return;
          clearInterval(timerRef.current);
          setEstado('firmada');
          onFirmado();
        } catch {
          // Un corte de red no cancela el pedido: se reintenta en el próximo ciclo.
        }
      }, 3000);
    } catch (e) {
      if (!vivoRef.current) return;
      setError(e instanceof Error ? e.message : 'No se pudo generar el link.');
      setEstado('error');
    }
  }

  useEffect(() => {
    vivoRef.current = true;
    if (!iniciado.current) {
      iniciado.current = true;
      void generar();
    }
    return () => {
      vivoRef.current = false;
      clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mensaje = armarMensaje(link);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex w-full max-w-sm flex-col gap-3 rounded-2xl bg-white p-5 shadow-soft-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-base font-extrabold">{titulo}</div>
            <div className="text-[12.5px] font-semibold text-muted">Lo firma quien lo recibe, desde su celular. Firmado queda cerrado; sin firma sigue como borrador.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 text-muted hover:bg-neutral-100">
            <IconX size={18} />
          </button>
        </div>

        {estado === 'generando' && <div className="py-6 text-center text-[13px] font-semibold text-muted">Generando el link…</div>}
        {estado === 'error' && <div className="rounded-md bg-danger-50 p-3 text-[13px] font-semibold text-danger-700">{error}</div>}
        {estado === 'esperando' && (
          <div className="flex flex-col items-center gap-2 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR para firmar el remito desde el celular" className="h-44 w-44" />
            {soloEstaPc && (
              <div className="rounded-md border border-warning-300 bg-warning-50 p-2 text-left text-[12px] font-semibold text-warning-700">
                Este link apunta a «localhost»: solo se abre en esta PC, el celular no lo va a encontrar. Abrí el panel por la IP de la PC en la red (ej. http://192.168.0.152:3000) y pedí la firma de nuevo.
              </div>
            )}
            <div className="text-[13px] font-semibold">Quien recibe escanea el QR (o le mandás el link) y firma.</div>
            <div className="max-w-full break-all font-mono text-[10.5px] text-muted">{link}</div>
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-muted">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary-500" />
              Esperando la firma…
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" className="text-xs font-bold text-primary-600" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopiado(true))}>
                {copiado ? 'Link copiado' : 'Copiar link'}
              </button>
              <a className="text-xs font-bold text-primary-600" href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">
                Enviar por WhatsApp
              </a>
            </div>
          </div>
        )}
        {estado === 'firmada' && (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success-600 text-2xl text-white">✓</div>
            <div className="text-base font-extrabold">Remito firmado y cerrado</div>
          </div>
        )}

        <Button variant="ghost" className="w-full justify-center border border-neutral-300" onClick={onClose}>
          {estado === 'firmada' ? 'Listo' : 'Cerrar (el link sigue activo 12 h)'}
        </Button>
      </div>
    </div>
  );
}
