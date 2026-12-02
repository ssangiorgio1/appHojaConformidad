'use client';

import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ApiError, bajaStockEquipo, getStockSeries, postLabADeposito, putLabEstado } from '@/lib/api';
import { ESTADO_LAB_LABEL, type EquipoStockItem, type EstadoLab } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';

// Laboratorio: equipos que llegaron con un recibo para revisarse. Pasan por en revisión → en reparación → listo (probado), y recién "listo" puede
// volver al depósito (queda en el libro de movimientos). También se puede dar de baja lo que no tiene arreglo.
const TONO: Record<EstadoLab, 'warn' | 'primary' | 'ok'> = { en_revision: 'warn', en_reparacion: 'primary', listo: 'ok' };
const desdeCorta = (iso: string) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' }).format(new Date(iso));

function Fila({ e, puedeEditar, onCambio, onError }: { e: EquipoStockItem; puedeEditar: boolean; onCambio: () => void; onError: (m: string) => void }) {
  const { getIdToken } = useAuth();
  const [nota, setNota] = useState(e.notaLab ?? '');
  const [ocupado, setOcupado] = useState(false);
  const estado = e.estadoLab ?? 'en_revision';

  async function correr(fn: (t: string) => Promise<void>) {
    setOcupado(true);
    onError('');
    try {
      await fn(await getIdToken());
      onCambio();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'No se pudo completar la acción.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="grid grid-cols-1 items-center gap-2 border-t border-neutral-200 px-4 py-3 first:border-t-0 md:grid-cols-[9rem_minmax(0,1fr)_10rem_minmax(0,1.2fr)_auto]">
      <div>
        <div className="font-mono text-[13px] font-extrabold">{e.serie}</div>
        <div className="text-[11.5px] font-semibold text-muted">{e.tipoNombre} · desde {desdeCorta(e.desde)}</div>
      </div>
      <div className="text-[12.5px] font-semibold text-muted">{e.ubicacionTexto}</div>
      {puedeEditar ? (
        <select
          value={estado}
          disabled={ocupado}
          onChange={(ev) => void correr((t) => putLabEstado(t, e.serie, ev.target.value as EstadoLab, nota))}
          className="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-[13px] font-bold outline-none"
          aria-label={`Estado de ${e.serie}`}
        >
          {(Object.keys(ESTADO_LAB_LABEL) as EstadoLab[]).map((s) => (
            <option key={s} value={s}>
              {ESTADO_LAB_LABEL[s]}
            </option>
          ))}
        </select>
      ) : (
        <Badge tone={TONO[estado]}>{ESTADO_LAB_LABEL[estado]}</Badge>
      )}
      {puedeEditar ? (
        <input
          value={nota}
          onChange={(ev) => setNota(ev.target.value)}
          onBlur={() => nota !== (e.notaLab ?? '') && void correr((t) => putLabEstado(t, e.serie, estado, nota))}
          maxLength={300}
          placeholder="Qué tiene / qué se le hizo"
          className="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-[13px] font-semibold outline-none focus:border-primary-400"
          aria-label={`Nota de ${e.serie}`}
        />
      ) : (
        <div className="text-[12.5px] font-semibold text-muted">{e.notaLab || '—'}</div>
      )}
      {puedeEditar && (
        <div className="flex items-center gap-2">
          <Button className="px-3 py-1.5 text-xs" disabled={ocupado || estado !== 'listo'} onClick={() => void correr((t) => postLabADeposito(t, e.serie))}>
            Al depósito
          </Button>
          <button
            type="button"
            className="text-xs font-bold text-muted hover:text-bad"
            disabled={ocupado}
            onClick={() => {
              const motivo = window.prompt(`¿Por qué se da de baja el ${e.serie}? (sin arreglo, rotura…)`);
              if (motivo?.trim()) void correr((t) => bajaStockEquipo(t, e.serie, motivo.trim()));
            }}
          >
            Dar de baja
          </button>
        </div>
      )}
    </div>
  );
}

export function StockLaboratorio() {
  const { usuario } = useAuth();
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';
  const { data, loading, error, refetch } = useApiData((t) => getStockSeries(t, { ubicacion: 'laboratorio', limite: 200 }), [], true);
  const [errorAccion, setErrorAccion] = useState('');
  const items = data?.items ?? [];
  const porEstado = (s: EstadoLab) => items.filter((i) => (i.estadoLab ?? 'en_revision') === s).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-3xl text-sm font-semibold text-muted">
        Equipos que llegaron para revisar (con un recibo a &quot;Laboratorio&quot;). Cuando están probados, marcalos &quot;Listo&quot; y pasalos al depósito.
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ESTADO_LAB_LABEL) as EstadoLab[]).map((s) => (
          <Badge key={s} tone={TONO[s]}>
            {ESTADO_LAB_LABEL[s]}: {porEstado(s)}
          </Badge>
        ))}
      </div>
      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {errorAccion && <Card className="p-4 text-sm font-semibold text-bad">{errorAccion}</Card>}
      <Card className="overflow-hidden p-0">
        {loading && !data && <div className="p-4 text-sm font-semibold text-muted">Cargando…</div>}
        {data && items.length === 0 && <div className="p-6 text-center text-sm font-semibold text-muted">No hay equipos en el laboratorio.</div>}
        {items.map((e) => (
          <Fila key={`${e.id}|${e.estadoLab}|${e.notaLab}`} e={e} puedeEditar={puedeEditar} onCambio={() => void refetch()} onError={setErrorAccion} />
        ))}
      </Card>
    </div>
  );
}
