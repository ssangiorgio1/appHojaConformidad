'use client';

import { useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { getStockSeries } from '@/lib/api';
import type { EquipoStockItem } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';

// Equipos que salieron del depósito con un remito: con técnicos o con clientes (los que retiraron). Agrupados por quién los tiene.
type Quien = 'tecnico' | 'cliente';

function Lista({ ubicacion }: { ubicacion: Quien }) {
  const { data, loading, error } = useApiData((t) => getStockSeries(t, { ubicacion, limite: 200 }), [ubicacion], true);
  const grupos = useMemo(() => {
    const m = new Map<string, EquipoStockItem[]>();
    for (const e of data?.items ?? []) m.set(e.ubicacionTexto, [...(m.get(e.ubicacionTexto) ?? []), e]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [data]);

  if (error) return <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>;
  if (loading && !data) return <div className="text-sm font-semibold text-muted">Cargando…</div>;
  if (grupos.length === 0) return <Card className="p-6 text-center text-sm font-semibold text-muted">{ubicacion === 'tecnico' ? 'Ningún técnico tiene equipos del depósito.' : 'Ningún cliente tiene equipos del depósito.'}</Card>;
  return (
    <div className="flex flex-col gap-3">
      {grupos.map(([quien, items]) => (
        <Card key={quien} className="flex flex-col gap-2 p-4">
          <div className="text-[15px] font-extrabold">
            {quien} <span className="text-[13px] font-bold text-muted">· {items.length} {items.length === 1 ? 'equipo' : 'equipos'}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {items.map((e) => (
              <span key={e.id} className="rounded-md bg-neutral-100 px-2 py-1 text-[12px] font-bold" title={e.tipoNombre}>
                <span className="font-mono">{e.serie}</span> <span className="font-semibold text-muted">{e.tipoNombre}</span>
              </span>
            ))}
          </div>
        </Card>
      ))}
      {data && data.total > (data.items.length ?? 0) && <div className="text-[12px] font-semibold text-muted">Se muestran los primeros {data.items.length} de {data.total}.</div>}
    </div>
  );
}

export function StockAfuera() {
  const [quien, setQuien] = useState<Quien>('tecnico');
  const chip = (a: boolean) => `rounded-full px-4 py-2 text-sm font-bold transition ${a ? 'bg-primary-600 text-white' : 'bg-surface text-muted shadow-soft-sm hover:text-text'}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-3xl text-sm font-semibold text-muted">Lo que salió del depósito con un remito firmado y todavía no volvió.</div>
      <div className="flex gap-2">
        <button type="button" className={chip(quien === 'tecnico')} onClick={() => setQuien('tecnico')}>Con técnicos</button>
        <button type="button" className={chip(quien === 'cliente')} onClick={() => setQuien('cliente')}>Con clientes</button>
      </div>
      <Lista ubicacion={quien} />
    </div>
  );
}
