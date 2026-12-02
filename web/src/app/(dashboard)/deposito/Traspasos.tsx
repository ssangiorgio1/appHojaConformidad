'use client';

import { useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ApiError, descartarTraspaso, getFirmaTraspaso, getTraspasoPdf, getTraspasos, pedirFirmaTraspaso } from '@/lib/api';
import { TIPO_CONTRAPARTE_LABEL, VINCULO_RECIBE_LABEL, type TipoTraspaso, type Traspaso } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import { FirmaRemitoModal } from './FirmaRemitoModal';
import { totales } from './preparacionCarga';
import { TraspasoEditor } from './TraspasoEditor';

// Remitos libres y recibos del depósito (los remitos que salen de la agenda de un técnico están en la pestaña Remitos). Borrador hasta que firma la
// contraparte; firmado = cerrado y con el stock ya movido.
const AR = 'America/Argentina/Buenos_Aires';
const cuando = (iso: string) => new Intl.DateTimeFormat('es-AR', { timeZone: AR, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

function Tarjeta({ t, puedeEditar, onCambio, onEditar }: { t: Traspaso; puedeEditar: boolean; onCambio: () => void; onEditar: (t: Traspaso) => void }) {
  const { getIdToken } = useAuth();
  const [firma, setFirma] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [error, setError] = useState('');
  const tot = useMemo(() => totales(t.carga), [t.carga]);
  const esRemito = t.tipo === 'remito';

  const correr = async (fn: () => Promise<void>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo completar la acción.');
    }
  };

  return (
    <Card className={`flex flex-col gap-3 p-4 ${t.estado === 'firmado' ? 'border-l-4 border-success-600' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-base font-extrabold">
            {esRemito ? 'Remito libre' : 'Recibo'} {t.numero ? `${t.numero} · ` : ''}
            {esRemito ? 'a' : 'de'} {t.contraparte.nombre}
          </div>
          <div className="text-[12px] font-semibold text-muted">
            {TIPO_CONTRAPARTE_LABEL[t.contraparte.tipo]} · armado por {t.creadoPorNombre || '—'} el {cuando(t.creadoAt)}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {t.estado === 'firmado' ? <Badge tone="ok">Firmado · cerrado</Badge> : <Badge tone="warn">Borrador · sin firmar</Badge>}
          {t.stockActualizado === true && <Badge tone="ok">Stock actualizado</Badge>}
          {t.stockActualizado === false && <Badge tone="bad">Stock sin actualizar: revisar</Badge>}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tot.items.map((i) => (
          <span key={i.clave + i.nombre} className="rounded-full bg-primary-50 px-3 py-1 text-[12.5px] font-bold text-primary-700">
            {i.cantidad}× {i.nombre}
          </span>
        ))}
        {tot.materiales.map((m) => (
          <span key={m.clave + m.nombre} className="rounded-full bg-neutral-100 px-3 py-1 text-[12.5px] font-bold text-neutral-700">
            {m.cantidad}× {m.nombre}
          </span>
        ))}
      </div>
      {t.carga.items.some((i) => i.serie?.trim()) && (
        <div className="text-[12px] font-semibold text-muted">
          N° de serie: <span className="font-mono font-bold text-text">{t.carga.items.filter((i) => i.serie?.trim()).map((i) => i.serie).join(', ')}</span>
        </div>
      )}
      {!esRemito && t.carga.items.some((i) => i.serie?.trim()) && (
        <div className="text-[12px] font-semibold text-muted">Equipos a: {t.destinoEquipos === 'laboratorio' ? 'Laboratorio (a revisar)' : 'Depósito'}</div>
      )}
      {t.notas && <div className="text-[12.5px] font-semibold text-muted">Notas: {t.notas}</div>}
      {t.firmado && (
        <div className="text-[12.5px] font-semibold text-muted">
          Firmó {t.firmado.nombre} ({VINCULO_RECIBE_LABEL[t.firmado.vinculo]}) el {cuando(t.firmado.at)}.
        </div>
      )}
      {t.stockErrores.length > 0 && <div className="rounded-md bg-danger-50 p-2 text-[12px] font-semibold text-danger-700">No se pudo mover: {t.stockErrores.join('; ')}</div>}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="text-xs font-bold text-primary-600" onClick={() => void correr(async () => {
            window.open(URL.createObjectURL(await getTraspasoPdf(await getIdToken(), t.id)), '_blank', 'noopener');
          })}>
          Ver PDF
        </button>
        {t.estado === 'firmado' && !firma && (
          <button type="button" className="text-xs font-bold text-primary-600" onClick={() => void correr(async () => setFirma((await getFirmaTraspaso(await getIdToken(), t.id)).firma))}>
            Ver la firma
          </button>
        )}
        {t.estado === 'borrador' && puedeEditar && (
          <>
            <Button className="px-3 py-1.5 text-xs" onClick={() => setPidiendo(true)}>
              Pedir firma
            </Button>
            <Button variant="ghost" className="border border-neutral-300 px-3 py-1.5 text-xs" onClick={() => onEditar(t)}>
              Editar
            </Button>
            <button
              type="button"
              className="text-xs font-bold text-muted hover:text-bad"
              onClick={() => {
                if (window.confirm('¿Descartar este borrador? No se puede deshacer.')) void correr(async () => { await descartarTraspaso(await getIdToken(), t.id); onCambio(); });
              }}
            >
              Descartar
            </button>
          </>
        )}
      </div>
      {error && <div className="text-[12px] font-semibold text-danger-700">{error}</div>}
      {firma && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={firma} alt={`Firma de ${t.firmado?.nombre ?? ''}`} className="h-24 w-auto self-start rounded-md border border-neutral-200 bg-white object-contain p-1" />
      )}
      {pidiendo && (
        <FirmaRemitoModal
          titulo={esRemito ? 'Firma de quien recibe' : 'Firma de quien entrega'}
          pedir={async () => pedirFirmaTraspaso(await getIdToken(), t.id)}
          mensaje={(link) => (esRemito ? `Hola, firmá la recepción de lo que se te entrega en el depósito: ${link}` : `Hola, firmá lo que entregás al depósito: ${link}`)}
          onClose={() => setPidiendo(false)}
          onFirmado={onCambio}
        />
      )}
    </Card>
  );
}

export function Traspasos({ puedeEditar }: { puedeEditar: boolean }) {
  const [tipo, setTipo] = useState<TipoTraspaso | ''>('');
  const [estado, setEstado] = useState<'borrador' | 'firmado' | ''>('');
  const [q, setQ] = useState('');
  const [editor, setEditor] = useState<{ tipo: TipoTraspaso; inicial: Traspaso | null } | null>(null);
  const { data, loading, error, refetch } = useApiData((t) => getTraspasos(t, { tipo: tipo || undefined, estado: estado || undefined, q: q.trim() || undefined }), [tipo, estado, q], true);
  const lista = data?.traspasos ?? [];
  const chip = (activo: boolean) => `rounded-full px-3 py-1.5 text-[13px] font-bold transition ${activo ? 'bg-primary-600 text-white' : 'bg-surface text-muted shadow-soft-sm hover:text-text'}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={chip(tipo === '')} onClick={() => setTipo('')}>Todos</button>
        <button type="button" className={chip(tipo === 'remito')} onClick={() => setTipo('remito')}>Remitos libres</button>
        <button type="button" className={chip(tipo === 'recibo')} onClick={() => setTipo('recibo')}>Recibos</button>
        <span className="mx-1 h-5 w-px bg-neutral-300" />
        <button type="button" className={chip(estado === '')} onClick={() => setEstado('')}>Cualquier estado</button>
        <button type="button" className={chip(estado === 'borrador')} onClick={() => setEstado('borrador')}>Borradores</button>
        <button type="button" className={chip(estado === 'firmado')} onClick={() => setEstado('firmado')}>Firmados</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, N° de serie o ítem…" className="rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold outline-none focus:border-primary-400" aria-label="Buscar" />
        {puedeEditar && (
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" className="border border-neutral-300 text-xs" onClick={() => setEditor({ tipo: 'recibo', inicial: null })}>
              Recibir devolución
            </Button>
            <Button className="text-xs" onClick={() => setEditor({ tipo: 'remito', inicial: null })}>
              Transferir
            </Button>
          </div>
        )}
      </div>
      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {loading && !data && <div className="text-sm font-semibold text-muted">Cargando…</div>}
      {data && lista.length === 0 && <Card className="p-6 text-center text-sm font-semibold text-muted">No hay remitos libres ni recibos con ese filtro.</Card>}
      {lista.map((t) => (
        <Tarjeta key={t.id} t={t} puedeEditar={puedeEditar} onCambio={() => void refetch()} onEditar={(x) => setEditor({ tipo: x.tipo, inicial: x })} />
      ))}
      {editor && <TraspasoEditor tipo={editor.tipo} inicial={editor.inicial} onClose={() => setEditor(null)} onCambio={() => void refetch()} />}
    </div>
  );
}
