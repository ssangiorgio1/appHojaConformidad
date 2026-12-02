'use client';

import { useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { getHistorialPreparacion } from '@/lib/api';
import type { EventoHistorialPreparacion, EventoPreparacion } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';

// Historial del remito del depósito: cada vez que se guardó el remito de un técnico, se marcó "preparado" o se quitó la marca. Es un
// registro de lo que se fue preparando y entregando: se puede ver también de días que ya pasaron (que ya no se pueden editar).

const AR = 'America/Argentina/Buenos_Aires';
const DIA_MS = 86_400_000;
const hoyAr = () => new Intl.DateTimeFormat('en-CA', { timeZone: AR }).format(new Date());
const sumarDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const fechaCorta = (f: string) => f.split('-').reverse().join('/');
const cuando = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { timeZone: AR, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

const TITULO: Record<EventoPreparacion['tipo'], string> = {
  remito: 'Guardó el remito',
  preparado: 'Marcó preparado',
  marca_quitada: 'Quitó la marca de preparado',
  firmado: 'Cerró el remito (firmado)',
};

// Lo que llevaba el remito en ese momento: cada equipo con su N° de serie (uno por línea), lo demás por cantidad.
function Contenido({ carga }: { carga: NonNullable<EventoPreparacion['carga']> }) {
  const conSerie = carga.items.filter((i) => i.serie?.trim());
  const sinSerie = new Map<string, number>();
  for (const i of carga.items) if (!i.serie?.trim()) sinSerie.set(i.nombre, (sinSerie.get(i.nombre) ?? 0) + i.cantidad);
  const hay = conSerie.length > 0 || sinSerie.size > 0 || carga.materiales.length > 0;
  if (!hay) return <div className="mt-0.5 font-medium text-muted">{carga.sinCarga ? 'No lleva nada' : 'Remito vacío'}</div>;
  return (
    <ul className="mt-1 flex flex-col gap-0.5 font-medium text-text">
      {conSerie.map((i, k) => (
        <li key={`s${k}`}>
          1× {i.nombre} · N° <span className="font-mono font-bold">{i.serie}</span>
        </li>
      ))}
      {[...sinSerie].map(([nombre, n]) => (
        <li key={`n${nombre}`}>
          {n}× {nombre}
        </li>
      ))}
      {carga.materiales.map((m) => (
        <li key={`m${m.codigo}${m.nombre}`}>
          {m.cantidad}× {m.nombre}
        </li>
      ))}
    </ul>
  );
}

// Lista de asientos (lo más nuevo primero). Se usa en cada tarjeta del día y en la vista de historial.
export function ListaEventos({ eventos }: { eventos: EventoPreparacion[] }) {
  if (eventos.length === 0) return <div className="text-[12px] font-semibold text-muted">Todavía no hay movimientos.</div>;
  return (
    <ul className="flex flex-col gap-1.5">
      {eventos.map((e, i) => (
        <li key={`${e.at}-${i}`} className="rounded-md bg-neutral-50 px-3 py-2 text-[12.5px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-extrabold">
              {TITULO[e.tipo]}
              {e.motivo ? <span className="font-semibold text-muted"> · {e.motivo}</span> : null}
            </span>
            <span className="text-[11.5px] font-semibold text-muted">
              {cuando(e.at)} · {e.por || '—'}
            </span>
          </div>
          {e.carga ? <Contenido carga={e.carga} /> : e.resumen ? <div className="mt-0.5 break-words font-medium text-text">{e.resumen}</div> : null}
        </li>
      ))}
    </ul>
  );
}

export function HistorialPreparacion() {
  const hoy = hoyAr();
  const [desde, setDesde] = useState(() => sumarDias(hoy, -6));
  const [hasta, setHasta] = useState(() => sumarDias(hoy, 1));
  const [tecnico, setTecnico] = useState('');
  const rangoValido = desde <= hasta && (Date.parse(hasta) - Date.parse(desde)) / DIA_MS < 92;
  const { data, loading, error } = useApiData((token) => getHistorialPreparacion(token, desde, hasta), [desde, hasta], rangoValido);

  const eventos = useMemo(() => data?.eventos ?? [], [data]);
  const tecnicos = useMemo(() => {
    const por = new Map<number, string>();
    for (const e of eventos) por.set(e.tecnicoId, e.tecnico || `#${e.tecnicoId}`);
    return [...por.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [eventos]);

  // Por día del remito (el más reciente arriba) y, dentro, por técnico.
  const grupos = useMemo(() => {
    const dias = new Map<string, Map<number, { nombre: string; eventos: EventoHistorialPreparacion[] }>>();
    for (const e of eventos) {
      if (tecnico && String(e.tecnicoId) !== tecnico) continue;
      const porTecnico = dias.get(e.fecha) ?? new Map();
      const g = porTecnico.get(e.tecnicoId) ?? { nombre: e.tecnico || `#${e.tecnicoId}`, eventos: [] };
      g.eventos.push(e);
      porTecnico.set(e.tecnicoId, g);
      dias.set(e.fecha, porTecnico);
    }
    return [...dias.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [eventos, tecnico]);

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm font-semibold text-muted">
        Registro de lo que se fue preparando y entregando: cada vez que se guardó el remito de un técnico o se marcó &quot;preparado&quot;. Los días pasados ya no se pueden
        editar, pero se siguen viendo acá.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted">
          Desde
          <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} className="rounded-md bg-surface px-3 py-2 text-sm font-bold shadow-inset outline-none" />
        </label>
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted">
          Hasta
          <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} className="rounded-md bg-surface px-3 py-2 text-sm font-bold shadow-inset outline-none" />
        </label>
        <select
          value={tecnico}
          onChange={(e) => setTecnico(e.target.value)}
          className="rounded-md bg-surface px-3 py-2 text-sm font-bold shadow-inset outline-none"
          aria-label="Filtrar por técnico"
        >
          <option value="">Todos los técnicos</option>
          {tecnicos.map(([id, nombre]) => (
            <option key={id} value={id}>
              {nombre}
            </option>
          ))}
        </select>
      </div>
      {!rangoValido && <Card className="p-4 text-sm font-semibold text-warning-700">Elegí un período válido (hasta 92 días).</Card>}
      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {loading && <div className="text-sm font-semibold text-muted">Cargando…</div>}
      {!loading && !error && rangoValido && grupos.length === 0 && (
        <Card className="p-6 text-center text-sm font-semibold text-muted">No hay movimientos en este período.</Card>
      )}
      {grupos.map(([fecha, porTecnico]) => (
        <div key={fecha} className="flex flex-col gap-2.5">
          <div className="text-sm font-extrabold">Remitos del {fechaCorta(fecha)}</div>
          {[...porTecnico.entries()].map(([id, g]) => (
            <Card key={id} className="flex flex-col gap-2 p-4">
              <div className="text-base font-extrabold">{g.nombre}</div>
              <ListaEventos eventos={g.eventos} />
            </Card>
          ))}
        </div>
      ))}
    </div>
  );
}
