'use client';

import Image from 'next/image';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FirmaPad } from '@/app/(dashboard)/deposito/FirmaPad';
import { ResumenFirmaVista, type ResumenFirma } from '@/components/ResumenFirmaVista';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { errorDni, errorNombreYApellido } from '@wara/shared';
import { ApiError, firmarConformidadPublica, getFirmaConformidadPublica, type FirmaConformidadPublica } from '@/lib/api';

// Página pública (sin login) para el celular del CLIENTE: el técnico le manda este link para que lea el resumen del servicio y firme la
// conformidad (PRE o POST). El link dura 2 horas y se usa una sola vez. Ver api/src/services/firmaConformidad.service.ts.
const input = 'w-full rounded-md border border-neutral-300 bg-white px-3 py-2.5 text-[15px] font-semibold text-text outline-none focus:border-primary-400';
const hora = (iso: string) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

export default function FirmarConformidadPage() {
  const { token } = useParams<{ token: string }>();
  const [pedido, setPedido] = useState<FirmaConformidadPublica | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  // La API contestó "ya fue firmada" a un reintento: la firma quedó registrada antes (se perdió la respuesta).
  const [yaFirmada, setYaFirmada] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState('');
  const [nombre, setNombre] = useState('');
  const [dni, setDni] = useState('');
  const [cargo, setCargo] = useState('');
  const [conforme, setConforme] = useState<boolean | null>(null);
  const [motivo, setMotivo] = useState('');
  const [firma, setFirma] = useState<string | null>(null);

  useEffect(() => {
    getFirmaConformidadPublica(token)
      .then(setPedido)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No se pudo abrir el link. Revisá tu conexión e intentá de nuevo.'));
  }, [token]);

  // La API exige al menos 2 caracteres en el cargo: se pide con 2 letras como mínimo.
  const cargoValido = (cargo.match(/\p{L}/gu) ?? []).length >= 2;
  const faltaCargo = cargoValido ? null : 'Escribí tu cargo (ej. Encargado, Titular).';
  const faltaConforme = pedido?.fase === 'post' && conforme === null ? 'Elegí si quedás conforme.' : null;
  const faltaMotivo = conforme === false && !motivo.trim() ? 'Contá por qué no quedás conforme.' : null;
  const faltaFirma = !firma ? 'Firmá en el recuadro.' : null;
  const falta = errorNombreYApellido(nombre) ?? errorDni(dni) ?? faltaCargo ?? faltaConforme ?? faltaMotivo ?? faltaFirma ?? '';

  async function enviar() {
    if (falta || !firma) return;
    setEnviando(true);
    setErrorEnvio('');
    try {
      const r = await firmarConformidadPublica(token, {
        nombreFirmante: nombre.trim(),
        dniFirmante: dni,
        cargoFirmante: cargo.trim(),
        ...(pedido?.fase === 'post' ? { satisfaccion: conforme ? ('satisfecho' as const) : ('insatisfecho' as const) } : {}),
        ...(pedido?.fase === 'post' && !conforme ? { motivo: motivo.trim() } : {}),
        firma,
      });
      setYaFirmada(!!r.yaFirmada);
      setListo(true);
    } catch (e) {
      setErrorEnvio(e instanceof ApiError ? e.message : 'No se pudo enviar. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-bg px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))]">
      <Image src="/logo-wara.png" alt="WARA" width={120} height={34} priority className="h-8 w-auto self-start" />

      {error && <Card className="border border-danger-300 p-4 text-sm font-semibold text-danger-700">{error}</Card>}
      {!pedido && !error && <div className="text-sm font-semibold text-muted">Cargando…</div>}

      {listo && (
        <Card className="flex flex-col items-center gap-2 border border-neutral-200 p-8 text-center shadow-none">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success-600 text-2xl text-white">✓</div>
          <div className="text-lg font-extrabold">{yaFirmada ? 'Tu firma ya quedó registrada' : 'Firma enviada'}</div>
          <div className="text-sm font-semibold text-muted">Gracias. Ya le llegó al técnico y vas a recibir la conformidad. Podés cerrar esta pantalla.</div>
        </Card>
      )}

      {pedido && !listo && (
        <>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary-500">Conformidad del servicio</div>
            <div className="text-xl font-extrabold">{pedido.fase === 'pre' ? 'Firmá el estado de la unidad' : 'Firmá la conformidad final'}</div>
            <div className="text-[13px] font-semibold text-muted">
              {[pedido.cliente, pedido.matricula].filter(Boolean).join(' · ')}
              {pedido.tecnico ? ` · Técnico: ${pedido.tecnico}` : ''}
            </div>
            <div className="mt-1 text-[12px] font-semibold text-warning-700">Este link vence a las {hora(pedido.venceAt)}.</div>
          </div>

          <Card className="border border-neutral-200 p-4 shadow-none">
            <ResumenFirmaVista resumen={pedido.resumen as unknown as ResumenFirma} />
          </Card>

          <Card className="flex flex-col gap-3 border border-neutral-200 p-4 shadow-none">
            <div className="text-[13px] font-extrabold">Tus datos</div>
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              Nombre y apellido
              <input className={input} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} autoComplete="name" />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              DNI (sin puntos)
              <input className={input} value={dni} onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              Cargo que ocupás
              <input className={input} value={cargo} onChange={(e) => setCargo(e.target.value)} maxLength={80} placeholder="Ej. Encargado, Titular" />
            </label>
            {pedido?.fase === 'post' && (<>
            <div className="text-[12px] font-bold text-muted">¿Quedás conforme con lo que figura arriba?</div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConforme(true)} className={`flex-1 rounded-md px-3 py-3 text-[14px] font-bold ${conforme === true ? 'bg-success-600 text-white' : 'bg-neutral-100 text-muted'}`}>
                Sí, conforme
              </button>
              <button type="button" onClick={() => setConforme(false)} className={`flex-1 rounded-md px-3 py-3 text-[14px] font-bold ${conforme === false ? 'bg-danger-600 text-white' : 'bg-neutral-100 text-muted'}`}>
                No conforme
              </button>
            </div>
            {conforme === false && (
              <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
                Contá por qué
                <textarea className={`${input} min-h-[80px]`} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
              </label>
            )}
            </>)}
          </Card>

          <FirmaPad titulo="Tu firma" nombre={nombre || 'Quien firma'} onChange={setFirma} />

          {(falta || errorEnvio) && <div className="rounded-md bg-neutral-100 px-3 py-2 text-[12.5px] font-semibold text-muted">{errorEnvio || falta}</div>}
          <Button className="w-full" disabled={!!falta || enviando} onClick={enviar}>
            {enviando ? 'Enviando…' : 'Confirmar y firmar'}
          </Button>
        </>
      )}
    </div>
  );
}
