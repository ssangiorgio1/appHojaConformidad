'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { IconFilter, IconSearch, IconX } from '@/components/ui/Icons';
import { getFirmaRemito, getRemitoPdf, getRemitos } from '@/lib/api';
import { VINCULO_RECIBE_LABEL, type RemitoListado } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import { ListaEventos } from './HistorialPreparacion';
import { totales } from './preparacionCarga';

// Remitos que se hicieron: lo que llevó cada técnico cada día, para buscarlos (por técnico, fechas, N° de serie o lo que llevó). Sale del
// historial, así que están también los de días que ya no se pueden editar.
const AR = 'America/Argentina/Buenos_Aires';
const DIA_MS = 86_400_000;
const hoyAr = () => new Intl.DateTimeFormat('en-CA', { timeZone: AR }).format(new Date());
const sumarDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const fechaCorta = (f: string) => f.split('-').reverse().join('/');
const inputBase = 'rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-text outline-none focus:border-primary-400';

function useDebounced<T>(v: T, ms = 350): T {
  const [x, setX] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setX(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return x;
}

const cuando = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { timeZone: AR, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

// Filas del remito como en BO3: cada equipo con su N° de serie en su fila; lo que no tiene serie, junto por nombre.
function filasDe(carga: RemitoListado['carga']): { cantidad: number; nombre: string; serie?: string }[] {
  const filas: { cantidad: number; nombre: string; serie?: string }[] = [];
  const sinSerie = new Map<string, number>();
  for (const i of carga.items) {
    if (i.serie?.trim()) filas.push({ cantidad: i.cantidad, nombre: i.nombre, serie: i.serie.trim() });
    else sinSerie.set(i.nombre, (sinSerie.get(i.nombre) ?? 0) + i.cantidad);
  }
  for (const [nombre, cantidad] of sinSerie) filas.push({ cantidad, nombre });
  for (const m of carga.materiales) filas.push({ cantidad: m.cantidad, nombre: m.nombre });
  return filas;
}

function TarjetaRemito({ r }: { r: RemitoListado }) {
  const { getIdToken } = useAuth();
  const [versiones, setVersiones] = useState(false);
  const [firma, setFirma] = useState<string | null>(null);
  const [errorFirma, setErrorFirma] = useState('');
  const tot = useMemo(() => totales(r.carga), [r.carga]);
  const filas = useMemo(() => filasDe(r.carga), [r.carga]);
  const firmado = r.firmado ?? null;
  const vacio = tot.items.length === 0 && tot.materiales.length === 0;

  // Abre el PDF del remito (con su N° y su firma, o como borrador) en otra pestaña.
  async function verPdf() {
    setErrorFirma('');
    try {
      const blob = await getRemitoPdf(await getIdToken(), r.fecha, r.tecnicoId);
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
    } catch (e) {
      setErrorFirma(e instanceof Error ? e.message : 'No se pudo abrir el PDF.');
    }
  }

  async function verFirma() {
    setErrorFirma('');
    try {
      setFirma((await getFirmaRemito(await getIdToken(), r.fecha, r.tecnicoId)).firma);
    } catch (e) {
      setErrorFirma(e instanceof Error ? e.message : 'No se pudo cargar la firma.');
    }
  }

  return (
    <Card className={`flex flex-col gap-3 p-4 ${firmado ? 'border-l-4 border-success-600' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-base font-extrabold">
            Remito {firmado?.numero ? `${firmado.numero} · ` : ''}del {fechaCorta(r.fecha)}
          </div>
          <div className="text-[12px] font-semibold text-muted">Técnico del día: {r.tecnico || `Técnico #${r.tecnicoId}`}</div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {firmado ? <Badge tone="ok">Firmado · cerrado</Badge> : <Badge tone="warn">Borrador · sin firmar</Badge>}
          {firmado?.stockActualizado === true && <Badge tone="ok">Stock actualizado</Badge>}
          {firmado?.stockActualizado === false && <Badge tone="bad">Stock sin actualizar: revisar</Badge>}
          {r.preparado && <Badge tone="ok">Preparado · {r.preparado.por}</Badge>}
        </div>
      </div>

      <div className="grid gap-2 rounded-md bg-neutral-50 p-3 text-[13px] sm:grid-cols-2">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Entrega</div>
          <div className="font-bold">{firmado ? firmado.entrega || '—' : r.guardadoPor || r.ultimoCambio.por || '—'}</div>
          {!firmado && <div className="text-[11.5px] font-semibold text-muted">Lo guardó; figura como quien entrega cuando lo cierre.</div>}
        </div>
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Recibe</div>
          {firmado ? (
            <>
              <div className="font-bold">
                {firmado.recibe} <span className="font-semibold text-muted">({VINCULO_RECIBE_LABEL[firmado.vinculo]})</span>
              </div>
              <div className="text-[11.5px] font-semibold text-muted">Firmó el {cuando(firmado.at)}</div>
            </>
          ) : (
            <div className="font-bold text-warning-700">Pendiente de firma</div>
          )}
        </div>
      </div>

      {r.carga.sinCarga && vacio ? (
        <div className="text-[13px] font-semibold text-muted">No llevó nada.</div>
      ) : vacio ? (
        <div className="text-[13px] font-semibold text-muted">Remito vacío.</div>
      ) : (
        <div className="overflow-hidden rounded-md border border-neutral-200">
          <div className="grid grid-cols-[4.5rem_minmax(0,1.4fr)_minmax(0,1fr)] gap-2 bg-neutral-50 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">
            <span>Cant.</span>
            <span>Descripción</span>
            <span>N° de serie</span>
          </div>
          {filas.map((f, i) => (
            <div key={i} className="grid grid-cols-[4.5rem_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-2 border-t border-neutral-200 px-3 py-1.5 text-[13px]">
              <span className="font-extrabold tabular-nums">{f.cantidad}</span>
              <span className="font-semibold">{f.nombre}</span>
              <span className="font-mono text-[12.5px] font-bold">{f.serie ?? <span className="text-muted">—</span>}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={verPdf} className="text-xs font-bold text-primary-600">
          Ver PDF
        </button>
        {firmado && !firma && (
          <button type="button" onClick={verFirma} className="text-xs font-bold text-primary-600">
            Ver la firma
          </button>
        )}
        <button type="button" onClick={() => setVersiones((v) => !v)} className="text-xs font-bold text-primary-600">
          {versiones ? 'Ocultar movimientos' : `Movimientos (${r.versiones.length})`}
        </button>
      </div>
      {errorFirma && <div className="text-[12px] font-semibold text-danger-700">{errorFirma}</div>}
      {firma && (
        <div className="flex flex-col gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={firma} alt={`Firma de ${firmado?.recibe ?? ''}`} className="h-24 w-auto self-start rounded-md border border-neutral-200 bg-white object-contain p-1" />
        </div>
      )}
      {versiones && <ListaEventos eventos={r.versiones} />}
    </Card>
  );
}

// ---- Filtros (barra con pills, como la de Preparación) ----
type Periodo = 'hoy' | 'manana' | 'ayer' | '7d' | '30d' | 'rango';
const PERIODOS: [Periodo, string][] = [
  ['hoy', 'Hoy'],
  ['manana', 'Mañana'],
  ['ayer', 'Ayer'],
  ['7d', 'Últimos 7 días'],
  ['30d', 'Últimos 30 días'],
  ['rango', 'Rango…'],
];
const PERIODO_POR_DEFECTO: Periodo = '30d';

interface GrupoFiltro {
  id: string;
  titulo: string;
  opciones: [string, string][];
}
const GRUPOS: GrupoFiltro[] = [
  {
    id: 'estado',
    titulo: 'Estado',
    opciones: [
      ['firmado', 'Firmado · cerrado'],
      ['borrador', 'Borrador · sin firmar'],
    ],
  },
  { id: 'vinculo', titulo: 'Recibe', opciones: Object.entries(VINCULO_RECIBE_LABEL) },
  {
    id: 'prep',
    titulo: 'Preparado',
    opciones: [
      ['si', 'Preparado'],
      ['no', 'Sin preparar'],
    ],
  },
  {
    id: 'cont',
    titulo: 'Contenido',
    opciones: [
      ['equipo', 'Equipos'],
      ['pantalla', 'Pantallas'],
      ['sensor_modulo', 'Sensores y módulos'],
      ['material', 'Materiales'],
    ],
  },
];

function rangoDe(p: Periodo, desde: string, hasta: string, hoy: string): { desde: string; hasta: string } {
  switch (p) {
    case 'hoy':
      return { desde: hoy, hasta: hoy };
    case 'manana':
      return { desde: sumarDias(hoy, 1), hasta: sumarDias(hoy, 1) };
    case 'ayer':
      return { desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) };
    case '7d':
      return { desde: sumarDias(hoy, -7), hasta: sumarDias(hoy, 1) };
    case 'rango':
      return { desde, hasta };
    default:
      return { desde: sumarDias(hoy, -30), hasta: sumarDias(hoy, 1) };
  }
}

// ¿El remito cumple los filtros elegidos? Dentro de un mismo grupo alcanza con una opción (o); entre grupos tienen que cumplirse todos (y).
function cumple(r: RemitoListado, sel: Set<string>, tecnico: string): boolean {
  if (tecnico && String(r.tecnicoId) !== tecnico) return false;
  const de = (g: string) => [...sel].filter((k) => k.startsWith(`${g}:`)).map((k) => k.slice(g.length + 1));
  const estado = de('estado');
  if (estado.length && !estado.includes(r.firmado ? 'firmado' : 'borrador')) return false;
  const vinculo = de('vinculo');
  if (vinculo.length && !(r.firmado && vinculo.includes(r.firmado.vinculo))) return false;
  const prep = de('prep');
  if (prep.length && !prep.includes(r.preparado ? 'si' : 'no')) return false;
  const cont = de('cont');
  if (cont.length) {
    const tiene = (c: string) => (c === 'material' ? r.carga.materiales.length > 0 : r.carga.items.some((i) => i.categoria === c));
    if (!cont.some(tiene)) return false;
  }
  return true;
}

export function Remitos() {
  const hoy = hoyAr();
  const [periodo, setPeriodo] = useState<Periodo>(PERIODO_POR_DEFECTO);
  const [desde, setDesde] = useState(() => sumarDias(hoy, -30));
  const [hasta, setHasta] = useState(() => sumarDias(hoy, 1));
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [tecnico, setTecnico] = useState('');
  // Lo que se escribe en el buscador de técnicos del panel (se elige de la lista de coincidencias).
  const [busqTec, setBusqTec] = useState('');
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const cajaRef = useRef<HTMLDivElement>(null);
  const qd = useDebounced(q);
  const rango = rangoDe(periodo, desde, hasta, hoy);
  const valido = rango.desde <= rango.hasta && (Date.parse(rango.hasta) - Date.parse(rango.desde)) / DIA_MS < 366;
  const { data, loading, error } = useApiData((t) => getRemitos(t, { desde: rango.desde, hasta: rango.hasta, q: qd || undefined }), [rango.desde, rango.hasta, qd], valido);
  const todos = useMemo(() => data?.remitos ?? [], [data]);
  const remitos = useMemo(() => todos.filter((r) => cumple(r, sel, tecnico)), [todos, sel, tecnico]);
  const tecnicos = useMemo(() => {
    const por = new Map<string, string>();
    for (const r of todos) por.set(String(r.tecnicoId), r.tecnico || `Técnico #${r.tecnicoId}`);
    return [...por.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [todos]);

  // Técnicos que coinciden con lo escrito (sin distinguir mayúsculas ni acentos).
  const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const coincidencias = useMemo(() => {
    const b = sinAcentos(busqTec.trim());
    return b ? tecnicos.filter(([, nombre]) => sinAcentos(nombre).includes(b)).slice(0, 8) : [];
  }, [busqTec, tecnicos]);
  const elegirTecnico = (id: string) => {
    setTecnico(id);
    setBusqTec('');
  };

  // El panel se cierra al tocar afuera.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto]);

  const alternar = (grupo: string, valor: string) =>
    setSel((prev) => {
      const n = new Set(prev);
      const k = `${grupo}:${valor}`;
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // Pills activas: cada filtro elegido, en el orden de los grupos; el período solo si no es el de por defecto.
  const pills: { clave: string; texto: string; quitar: () => void }[] = [];
  if (periodo !== PERIODO_POR_DEFECTO) {
    pills.push({
      clave: 'periodo',
      texto: periodo === 'rango' ? `${fechaCorta(desde)} – ${fechaCorta(hasta)}` : (PERIODOS.find(([id]) => id === periodo)?.[1] ?? ''),
      quitar: () => setPeriodo(PERIODO_POR_DEFECTO),
    });
  }
  if (tecnico) pills.push({ clave: 'tecnico', texto: `Técnico: ${tecnicos.find(([id]) => id === tecnico)?.[1] ?? tecnico}`, quitar: () => setTecnico('') });
  for (const g of GRUPOS) {
    for (const [valor, label] of g.opciones) {
      if (sel.has(`${g.id}:${valor}`)) pills.push({ clave: `${g.id}:${valor}`, texto: `${g.titulo === 'Recibe' ? 'Recibe: ' : ''}${label}`, quitar: () => alternar(g.id, valor) });
    }
  }
  const hayFiltros = pills.length > 0;
  const limpiar = () => {
    setSel(new Set());
    setTecnico('');
    setPeriodo(PERIODO_POR_DEFECTO);
  };
  const chip = (activo: boolean) =>
    `rounded-full px-3 py-1.5 text-[12.5px] font-bold transition ${activo ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-muted hover:text-text'}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-3xl text-sm font-semibold text-muted">
        Los remitos que se hicieron: qué llevó cada técnico cada día. Escribí para buscar (técnico, N° de serie o lo que llevó, ej. &quot;botón de pánico&quot;, &quot;2603123&quot;) y usá el filtro
        para acotar por período, estado, quién recibe o contenido.
      </div>

      <div ref={cajaRef} className="relative">
        <div
          className={`flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 ${abierto ? 'border-primary-400 ring-1 ring-primary-200' : 'border-neutral-300'}`}
          onClick={() => setAbierto(true)}
        >
          <IconSearch size={18} className="shrink-0 text-muted" />
          {pills.map((pl) => (
            <span key={pl.clave} className="inline-flex items-center gap-1 rounded-full bg-primary-50 py-0.5 pl-2.5 pr-1.5 text-[12px] font-bold text-primary-700">
              {pl.texto}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  pl.quitar();
                }}
                aria-label={`Quitar el filtro ${pl.texto}`}
                className="rounded-full p-0.5 hover:bg-primary-100"
              >
                <IconX size={12} />
              </button>
            </span>
          ))}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setAbierto(true)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !q && pills.length > 0) pills[pills.length - 1].quitar();
              else if (e.key === 'Escape') setAbierto(false);
            }}
            placeholder={pills.length ? 'Buscar…' : 'Buscar técnico, N° de serie o ítem… (ej. botón de pánico)'}
            aria-label="Buscar remitos"
            autoComplete="off"
            className="min-w-[12rem] flex-1 bg-transparent px-1 py-1 text-[14px] font-semibold text-text outline-none placeholder:font-medium placeholder:text-muted"
          />
          {data && (
            <span className="text-[12px] font-semibold text-muted">
              {remitos.length} {remitos.length === 1 ? 'remito' : 'remitos'}
            </span>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setAbierto((a) => !a);
            }}
            className={`ml-1 rounded-md p-2 transition ${abierto ? 'bg-primary-600 text-white' : 'bg-primary-50 text-primary-700 hover:bg-primary-100'}`}
            aria-label="Mostrar u ocultar los filtros"
            aria-expanded={abierto}
          >
            <IconFilter size={16} />
          </button>
        </div>

        {abierto && (
          <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-neutral-300 bg-white p-4 shadow-soft-sm">
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Período</div>
                <div className="flex flex-wrap gap-1.5">
                  {PERIODOS.map(([id, label]) => (
                    <button key={id} type="button" className={chip(periodo === id)} onClick={() => setPeriodo(id)}>
                      {label}
                    </button>
                  ))}
                </div>
                {periodo === 'rango' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} className={inputBase} aria-label="Desde" />
                    <span className="text-muted">–</span>
                    <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} className={inputBase} aria-label="Hasta" />
                  </div>
                )}
                <div className="mt-1 text-[11px] font-extrabold uppercase tracking-wide text-muted">Técnico</div>
                <input
                  value={busqTec}
                  onChange={(e) => setBusqTec(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && coincidencias.length > 0) {
                      e.preventDefault();
                      elegirTecnico(coincidencias[0][0]);
                    }
                  }}
                  placeholder={tecnico ? (tecnicos.find(([id]) => id === tecnico)?.[1] ?? 'Técnico') : 'Escribí el nombre del técnico…'}
                  autoComplete="off"
                  className={inputBase}
                  aria-label="Buscar técnico"
                />
                {busqTec.trim() !== '' && (
                  <div className="flex max-h-44 flex-col overflow-y-auto rounded-md border border-neutral-200 bg-white">
                    {coincidencias.length === 0 && <div className="px-3 py-2 text-[12.5px] font-semibold text-muted">Ningún técnico coincide.</div>}
                    {coincidencias.map(([id, nombre]) => (
                      <button key={id} type="button" onClick={() => elegirTecnico(id)} className="px-3 py-2 text-left text-[13px] font-semibold hover:bg-primary-50">
                        {nombre}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {GRUPOS.map((g) => (
                <div key={g.id} className="flex flex-col gap-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{g.titulo}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {g.opciones.map(([valor, label]) => (
                      <button key={valor} type="button" className={chip(sel.has(`${g.id}:${valor}`))} onClick={() => alternar(g.id, valor)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-neutral-200 pt-3">
              <button type="button" className="text-xs font-bold text-muted hover:text-text disabled:opacity-40" disabled={!hayFiltros} onClick={limpiar}>
                Limpiar filtros
              </button>
              <button type="button" className="text-xs font-bold text-primary-600" onClick={() => setAbierto(false)}>
                Listo
              </button>
            </div>
          </div>
        )}
      </div>

      {!valido && <Card className="p-4 text-sm font-semibold text-warning-700">Elegí un período válido (hasta un año).</Card>}
      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {loading && !data && <div className="text-sm font-semibold text-muted">Cargando…</div>}
      {data && remitos.length === 0 && (
        <Card className="p-6 text-center text-sm font-semibold text-muted">
          No hay remitos con ese filtro{qd || hayFiltros ? '' : ' en ese período'}.
          {hayFiltros && (
            <div className="mt-2">
              <button type="button" className="text-xs font-bold text-primary-600" onClick={limpiar}>
                Limpiar filtros
              </button>
            </div>
          )}
        </Card>
      )}
      {remitos.map((r) => (
        <TarjetaRemito key={`${r.fecha}|${r.tecnicoId}`} r={r} />
      ))}
    </div>
  );
}
