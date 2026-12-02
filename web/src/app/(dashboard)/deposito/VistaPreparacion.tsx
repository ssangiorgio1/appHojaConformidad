'use client';

import { useMemo, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { QrScanButton, type QrEquipoResult } from '@/components/equipo/QrEquipoScanner';
import { FirmaRemitoModal } from './FirmaRemitoModal';
import { IconCheck, IconFilter, IconSearch, IconX } from '@/components/ui/Icons';
import { ApiError, getPreparacion, guardarCargaPreparacion, pedirFirmaRemito, setPreparado } from '@/lib/api';
import { formatArFullDate, formatArTime, parseOdooUtcString } from '@/lib/calendarDates';
import { VINCULO_RECIBE_LABEL, type CargaPreparacion, type CategoriaItemCarga, type DatosFirmaRemito, type ItemCarga, TareaPreparar, TecnicoDiaPreparacion } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import {
  ajustarMaterial,
  buscarCatalogo,
  CATALOGO,
  CATEGORIAS,
  cargaInicial,
  etiquetaServicio,
  conSerie,
  normalizarSerie,
  OTRO,
  parsearLinea,
  pareceSerie,
  seriesEnCarga,
  seriesRepetidas,
  tipoPorSerie,
  todoElCatalogo,
  type OpcionCatalogo,
  type TipoDeSerie,
  sinSerie,
  totales,
} from './preparacionCarga';
import { borrarBorrador, guardarBorrador, leerBorrador } from './borradorCarga';

// Lo coordinado en Odoo (ticket → tarea → unidades), por día y técnico, y lo que el depósito carga a mano: por unidad, equipos con su
// N° de serie, pantallas, sensores y módulos; por técnico y día, los materiales. Cuando todas las unidades están cargadas se marca
// "preparado". Los productos de las órdenes de venta de Odoo no se usan todavía (casi nunca están cargados): solo se muestran como
// referencia.

type Rango = 'hoy_manana' | 'hoy' | 'manana' | 'semana';

const RANGOS: [Rango, string][] = [
  ['hoy_manana', 'Hoy y mañana'],
  ['hoy', 'Hoy'],
  ['manana', 'Mañana'],
  ['semana', 'Semana'],
];

const DIA_MS = 86_400_000;
const hoyAr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const sumarDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);

function rangoDe(r: Rango): { desde: string; hasta: string } {
  const hoy = hoyAr();
  if (r === 'hoy') return { desde: hoy, hasta: hoy };
  if (r === 'manana') return { desde: sumarDias(hoy, 1), hasta: sumarDias(hoy, 1) };
  if (r === 'hoy_manana') return { desde: hoy, hasta: sumarDias(hoy, 1) };
  return { desde: hoy, hasta: sumarDias(hoy, 6) };
}

function tituloDia(fecha: string): string {
  const hoy = hoyAr();
  const larga = formatArFullDate(new Date(`${fecha}T15:00:00Z`));
  if (fecha === hoy) return `Hoy · ${larga}`;
  if (fecha === sumarDias(hoy, 1)) return `Mañana · ${larga}`;
  return larga;
}

const botonPaso = 'flex h-7 w-7 items-center justify-center rounded-md border border-neutral-300 bg-white text-sm font-bold text-primary-700 hover:bg-primary-50 disabled:opacity-35';

function Chip({ children, tono = 'llevar' }: { children: React.ReactNode; tono?: 'llevar' | 'material' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-bold ${tono === 'llevar' ? 'bg-primary-50 text-primary-700' : 'bg-neutral-100 text-neutral-700'}`}>
      {children}
    </span>
  );
}

function Tecla({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-md border border-neutral-300 bg-white px-1.5 py-0.5 font-sans text-[11.5px] font-semibold text-text shadow-[0_1px_0_rgb(0_0_0/0.08)]">{children}</kbd>;
}

function IconPlusCirculo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="text-primary-700" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

// Remito del técnico: Ale arma UNA lista de lo que lleva ese día, como el remito de BO3 (Cantidad · Descripción · N° de serie). Se agrega
// buscando o escaneando en un solo campo: una serie (se reconoce el tipo por su comienzo), el nombre de un equipo, pantalla, sensor o
// material, o "3 cinta" (cantidad + descripción). No se reparte entre las unidades: las unidades del día se ven al costado, solo para
// saber qué falla tiene cada una y decidir qué llevar.
const inputBase = 'rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-text outline-none focus:border-primary-400';
const FILA_REMITO = 'md:grid-cols-[6rem_minmax(0,1.3fr)_minmax(0,1.3fr)_auto]';

const fechaCorta = (f: string) => f.split('-').reverse().join('/');

// Enter en un N° de serie pasa al siguiente (con un escáner, que escribe el número y manda Enter, se cargan seguidos).
function enterSiguiente(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const inputs = Array.from(e.currentTarget.closest('[data-tarjeta]')?.querySelectorAll<HTMLInputElement>('input[data-serie]') ?? []);
  const i = inputs.indexOf(e.currentTarget);
  (inputs[i + 1] ?? e.currentTarget).focus();
}

const conItem = (c: CargaPreparacion, item: ItemCarga): CargaPreparacion => ({ ...c, sinCarga: false, items: [...c.items, item] });

type GrupoCat = 'equipo' | 'pantalla' | 'sensor_modulo' | 'material';
const GRUPOS: [GrupoCat, string][] = [
  ['equipo', 'Equipos'],
  ['pantalla', 'Pantallas'],
  ['sensor_modulo', 'Sensores y módulos'],
  ['material', 'Materiales'],
];
const grupoDe = (o: OpcionCatalogo): GrupoCat => (o.tipo === 'material' ? 'material' : o.categoria);

// Suma (o resta) cantidad de algo del catálogo. Lo que no tiene N° de serie del mismo tipo se junta en una sola fila (ej. 15 pantallas).
function conCantidad(c: CargaPreparacion, o: OpcionCatalogo, delta: number): CargaPreparacion {
  if (o.tipo === 'material') return { ...c, sinCarga: false, materiales: ajustarMaterial(c.materiales, o.codigo, o.nombre, delta) };
  const idx = c.items.findIndex((i) => i.codigo === o.codigo && !i.serie?.trim());
  if (idx >= 0) {
    const cantidad = c.items[idx].cantidad + delta;
    return { ...c, items: cantidad <= 0 ? c.items.filter((_, k) => k !== idx) : c.items.map((i, k) => (k === idx ? { ...i, cantidad: Math.min(99, cantidad) } : i)) };
  }
  if (delta <= 0) return c;
  return { ...c, sinCarga: false, items: [...c.items, { categoria: o.categoria, codigo: o.codigo, nombre: o.nombre, cantidad: Math.min(99, delta) }] };
}
const cantidadDe = (c: CargaPreparacion, o: OpcionCatalogo): number =>
  o.tipo === 'material' ? (c.materiales.find((m) => m.codigo === o.codigo)?.cantidad ?? 0) : c.items.filter((i) => i.codigo === o.codigo).reduce((n, i) => n + i.cantidad, 0);

interface OpcionBuscador {
  clave: string;
  etiqueta: string;
  detalle?: string;
  // Del listado del catálogo: cuántos hay ya en el remito y cómo restar uno (se puede ir tocando varios y se van cargando).
  grupo?: GrupoCat;
  cantidad?: number;
  restar?: () => void;
  // Las series (escaneadas o escritas) agregan una sola vez y cierran el panel.
  cierra?: boolean;
  correr: () => void;
}

// Día y hora propios de la unidad (cada una puede tener otra hora en Odoo): "25/11 07:00".
const diaYHora = (inicio: string) => {
  const dt = parseOdooUtcString(inicio);
  const dia = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(dt);
  return `${dia} ${formatArTime(dt)}`;
};

const diaLargo = (f: string) => {
  const t = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
};

// También la usan los remitos libres y los recibos (TraspasoEditor): ahí `d` solo aporta un nombre y se oculta el encabezado.
export function RemitoLista({
  d,
  carga,
  editable,
  entrega,
  firmado,
  encabezado = true,
  seriesDeOtros,
  onCambiar,
}: {
  d: Pick<TecnicoDiaPreparacion, 'fecha' | 'tecnicoId' | 'tecnico'>;
  encabezado?: boolean;
  carga: CargaPreparacion;
  editable: boolean;
  entrega: string;
  firmado?: DatosFirmaRemito | null;
  seriesDeOtros: Map<string, { clave: string; etiqueta: string }>;
  onCambiar: (c: CargaPreparacion) => void;
}) {
  const [texto, setTexto] = useState('');
  const [activo, setActivo] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const [filtros, setFiltros] = useState<Set<GrupoCat>>(new Set());
  const campoRef = useRef<HTMLInputElement>(null);
  const tablaRef = useRef<HTMLDivElement>(null);
  const [mensaje, setMensaje] = useState<{ tono: 'ok' | 'aviso'; texto: string } | null>(null);
  const claveDia = `${d.fecha}|${d.tecnicoId}`;
  // Series repetidas dentro de este mismo remito: se marcan en rojo y no se puede guardar así.
  const repetidas = useMemo(() => new Set(seriesRepetidas(carga)), [carga]);

  const avisoDeOtro = (serie: string) => {
    const o = seriesDeOtros.get(normalizarSerie(serie));
    return o && o.clave !== claveDia ? o.etiqueta : null;
  };

  // ---- agregar ----
  function agregarItem(item: ItemCarga) {
    onCambiar(conItem(carga, item));
  }
  function agregarMaterial(codigo: string, nombre: string, cantidad: number) {
    onCambiar({ ...carga, sinCarga: false, materiales: ajustarMaterial(carga.materiales, codigo, nombre, cantidad) });
  }
  function agregarSerie(serie: string, tipo: TipoDeSerie) {
    const s = normalizarSerie(serie);
    if (seriesEnCarga(carga).has(s)) {
      setMensaje({ tono: 'aviso', texto: `El N° ${s} ya está en la lista.` });
      return;
    }
    agregarItem({ categoria: tipo.categoria, codigo: tipo.codigo, nombre: tipo.nombre, cantidad: 1, serie: s });
    const otro = avisoDeOtro(s);
    setMensaje(otro ? { tono: 'aviso', texto: `Ojo: el N° ${s} ya figura cargado a ${otro}.` } : { tono: 'ok', texto: `Agregado: ${tipo.nombre} · N° ${s}` });
  }

  // ---- buscador (estilo Odoo: pills de tipo, y se pueden ir tocando varios) ----
  const t = texto.trim();
  const opciones: OpcionBuscador[] = [];
  if (editable) {
    if (t && pareceSerie(t)) {
      const s = normalizarSerie(t);
      const tipo = tipoPorSerie(s);
      if (tipo) {
        opciones.push({ clave: 'serie', etiqueta: `Agregar N° ${s} como ${tipo.nombre}`, detalle: 'tipo según el comienzo de la serie', cierra: true, correr: () => agregarSerie(s, tipo) });
      } else {
        for (const [categoria, codigo, nombre] of [
          ['equipo', 'equipo:full', 'Equipo Full'],
          ['equipo', 'equipo:eco', 'Equipo ECO'],
          ['equipo', 'equipo:gs12', 'Equipo GS12'],
          ['pantalla', 'pantalla:10', 'Pantalla 10"'],
          ['pantalla', 'pantalla:7', 'Pantalla 7"'],
        ] as const) {
          opciones.push({ clave: `serie-${codigo}`, etiqueta: `N° ${s} → ${nombre}`, detalle: 'no reconozco el tipo de esta serie', cierra: true, correr: () => agregarSerie(s, { categoria, codigo, nombre }) });
        }
      }
    } else {
      const { cantidad, texto: q } = t ? parsearLinea(t) : { cantidad: 1, texto: '' };
      const base = q ? buscarCatalogo(q, 60) : todoElCatalogo();
      for (const o of base) {
        const g = grupoDe(o);
        if (filtros.size > 0 && !filtros.has(g)) continue;
        opciones.push({
          clave: o.codigo,
          etiqueta: `${cantidad > 1 ? `${cantidad}× ` : ''}${o.nombre}`,
          grupo: g,
          cantidad: cantidadDe(carga, o),
          restar: () => onCambiar(conCantidad(carga, o, -1)),
          correr: () => onCambiar(conCantidad(carga, o, cantidad)),
        });
      }
      if (q && opciones.length === 0) {
        opciones.push({ clave: 'libre', etiqueta: `Agregar «${q}»${cantidad > 1 ? ` × ${cantidad}` : ''}`, detalle: 'otro material', correr: () => agregarMaterial(OTRO, q, cantidad) });
      }
    }
  }

  // Enter agrega y limpia lo escrito; el clic agrega y deja el filtro, para seguir tocando. Las series cierran el panel.
  function correr(i: number, limpiar: boolean) {
    const o = opciones[i];
    if (!o) return;
    o.correr();
    if (o.cierra) setAbierto(false);
    if (limpiar || o.cierra) {
      setTexto('');
      setActivo(0);
    }
  }
  const alternarFiltro = (g: GrupoCat) =>
    setFiltros((f) => {
      const n = new Set(f);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });
  const elegidos = totales(carga);
  const cargadosDe = (g: GrupoCat) =>
    g === 'material' ? carga.materiales.reduce((n, m) => n + m.cantidad, 0) : carga.items.filter((i) => i.categoria === g).reduce((n, i) => n + i.cantidad, 0);

  // ---- filas de la tabla ----
  const cambiarItem = (k: number, parche: Partial<ItemCarga>) => onCambiar({ ...carga, items: carga.items.map((i, n) => (n === k ? { ...i, ...parche } : i)) });
  const quitarItem = (k: number) => onCambiar({ ...carga, items: carga.items.filter((_, n) => n !== k) });
  const cambiarSerie = (k: number, valor: string) => onCambiar(conSerie(carga, k, valor));
  // QR del equipo ("numequipo;imei"): el N° de serie es el número de equipo. Si el QR trajo solo el IMEI y no se pudo resolver, se avisa.
  function escanearEnFila(k: number, r: QrEquipoResult) {
    if (!r.numEquipo) {
      setMensaje({ tono: 'aviso', texto: 'El QR trajo solo el IMEI y no se pudo obtener el N° de equipo: escribilo a mano.' });
      return;
    }
    cambiarSerie(k, r.numEquipo);
    // Como con Enter: el cursor pasa al N° de serie siguiente (con varios equipos se van escaneando seguidos).
    setTimeout(() => {
      const inputs = Array.from(tablaRef.current?.querySelectorAll<HTMLInputElement>('input[data-serie]') ?? []);
      const i = inputs.findIndex((inp) => inp.dataset.k === String(k));
      inputs[i + 1]?.focus();
    }, 0);
  }
  // QR desde la barra de arriba: igual que escribir o pasar la pistola con esa serie (se agrega sola si se reconoce el tipo).
  function escanearEnBarra(r: QrEquipoResult) {
    if (!r.numEquipo) {
      setMensaje({ tono: 'aviso', texto: 'El QR trajo solo el IMEI y no se pudo obtener el N° de equipo: escribilo a mano.' });
      return;
    }
    const s = normalizarSerie(r.numEquipo);
    const tipo = tipoPorSerie(s);
    if (tipo) {
      agregarSerie(s, tipo);
      return;
    }
    // Tipo no reconocido: queda escrita en la barra para elegir a qué equipo corresponde.
    setTexto(s);
    setActivo(0);
    setAbierto(true);
    campoRef.current?.focus();
  }
  // "+ Agregar otro equipo": una fila nueva (del mismo tipo que el último equipo cargado, o Equipo Full) con el cursor en su N° de serie.
  function agregarOtroEquipo() {
    const ultimo = [...carga.items].reverse().find((i) => i.categoria === 'equipo');
    const nuevo = carga.items.length;
    onCambiar(conItem(carga, { categoria: 'equipo', codigo: ultimo?.codigo ?? 'equipo:full', nombre: ultimo?.nombre ?? 'Equipo Full', cantidad: 1, serie: '' }));
    setTimeout(() => tablaRef.current?.querySelector<HTMLInputElement>(`input[data-k="${nuevo}"]`)?.focus(), 0);
  }

  // Por categoría (equipos, pantallas, sensores y módulos) y, dentro de cada una, en el orden en que se cargaron.
  const filas = carga.items
    .map((item, k) => ({ item, k }))
    .sort((a, b) => CATEGORIAS.findIndex((c) => c.id === a.item.categoria) - CATEGORIAS.findIndex((c) => c.id === b.item.categoria) || a.k - b.k);
  const total = (cat: CategoriaItemCarga) => carga.items.filter((i) => i.categoria === cat).reduce((n, i) => n + i.cantidad, 0);
  const hayFilas = filas.length > 0 || carga.materiales.length > 0;

  const paso = (cantidad: number, menos: () => void, mas: () => void) => (
    <div className="flex items-center gap-1.5">
      <button type="button" className={botonPaso} disabled={cantidad <= 1} onClick={menos} aria-label="Menos">
        −
      </button>
      <span className="w-7 text-center text-[13px] font-extrabold tabular-nums">{cantidad}</span>
      <button type="button" className={botonPaso} onClick={mas} aria-label="Más">
        +
      </button>
    </div>
  );
  const botonQuitar = (onClick: () => void, nombre: string) => (
    <button type="button" onClick={onClick} className="justify-self-end rounded-md px-2 py-1 text-[12px] font-bold text-muted hover:bg-neutral-100 hover:text-bad" aria-label={`Quitar ${nombre}`}>
      Quitar
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className={`text-[12.5px] font-semibold text-muted ${encabezado ? '' : 'hidden'}`}>
        {firmado ? (
          <>
            Entrega: <span className="text-text">{firmado.entrega || '—'}</span> · Recibe: <span className="text-text">{firmado.recibe}</span> ({VINCULO_RECIBE_LABEL[firmado.vinculo]}) · {fechaCorta(d.fecha)}
          </>
        ) : (
          <>
            Entrega: <span className="text-text">{entrega}</span> · Recibe: <span className="text-text">quien firme</span> (técnico del día: {d.tecnico}) · {fechaCorta(d.fecha)}
          </>
        )}
      </div>

      {editable && (
        <div className="flex flex-col gap-2">
          <div className="relative">
            {/* Barra de búsqueda: los tipos elegidos quedan como pills adentro, como en el buscador de Odoo. */}
            <div
              className={`flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 ${abierto ? 'border-primary-400 ring-1 ring-primary-200' : 'border-neutral-300'}`}
              onClick={() => campoRef.current?.focus()}
            >
              <IconSearch size={18} className="shrink-0 text-muted" />
              {GRUPOS.filter(([g]) => filtros.has(g)).map(([g, label]) => (
                <span key={g} className="inline-flex items-center gap-1 rounded-full bg-primary-50 py-0.5 pl-2.5 pr-1.5 text-[12px] font-bold text-primary-700">
                  {label}
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => alternarFiltro(g)} aria-label={`Quitar el filtro ${label}`} className="rounded-full p-0.5 hover:bg-primary-100">
                    <IconX size={12} />
                  </button>
                </span>
              ))}
              <input
                ref={campoRef}
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value);
                  setActivo(0);
                  setAbierto(true);
                  setMensaje(null);
                }}
                onFocus={() => setAbierto(true)}
                onClick={() => setAbierto(true)}
                onBlur={() => setTimeout(() => setAbierto(false), 120)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setAbierto(true);
                    setActivo((a) => Math.min(opciones.length - 1, a + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActivo((a) => Math.max(0, a - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    correr(activo, true);
                  } else if (e.key === 'Backspace' && !texto && filtros.size > 0) {
                    const ultimo = GRUPOS.filter(([g]) => filtros.has(g)).pop();
                    if (ultimo) alternarFiltro(ultimo[0]);
                  } else if (e.key === 'Escape') {
                    if (texto) setTexto('');
                    else setAbierto(false);
                  }
                }}
                placeholder={filtros.size ? 'Buscar…' : 'Escaneá o escribí: N° de serie, equipo, pantalla, sensor, material… (ej. 3 cinta)'}
                aria-label="Buscar o escanear lo que lleva el técnico"
                autoComplete="off"
                className="min-w-[12rem] flex-1 bg-transparent px-1 py-1 text-[14px] font-semibold text-text outline-none placeholder:font-medium placeholder:text-muted"
              />
              <span className="ml-auto" onClick={(e) => e.stopPropagation()}>
                <QrScanButton compact label="Escanear el QR del equipo" onScan={escanearEnBarra} />
              </span>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setAbierto((a) => !a);
                }}
                className={`rounded-md p-2 transition ${abierto ? 'bg-primary-600 text-white' : 'bg-primary-50 text-primary-700 hover:bg-primary-100'}`}
                aria-label="Mostrar u ocultar las opciones"
                aria-expanded={abierto}
              >
                <IconFilter size={16} />
              </button>
            </div>

            {abierto && (
              // Panel de tres columnas (Filtros · Elegir · En el remito). No se cierra al elegir: se van tocando varios y se cargan solos.
              <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-neutral-300 bg-white shadow-soft-sm" onMouseDown={(e) => e.preventDefault()}>
                {/* En pantallas anchas cada columna tiene su propio scroll (la lista de Elegir es larga); en angostas scrollea todo junto. */}
                <div className="grid max-h-[27rem] grid-cols-1 overflow-y-auto md:h-[26rem] md:max-h-none md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)_minmax(0,1fr)] md:divide-x md:divide-neutral-200 md:overflow-hidden">
                  {/* Columna 1: Filtros */}
                  <div className="flex flex-col gap-1 px-4 py-3 md:min-h-0 md:overflow-y-auto">
                    <div className="mb-1 flex items-center gap-2 text-[15px] font-extrabold text-text">
                      <IconFilter size={18} className="text-primary-700" />
                      Filtros
                    </div>
                    <div className="px-1 pb-1 pt-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Tipo</div>
                    {GRUPOS.map(([g, label]) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          alternarFiltro(g);
                          setActivo(0);
                        }}
                        aria-pressed={filtros.has(g)}
                        className={`flex items-center gap-2 rounded-md px-3 py-2 text-left text-[14px] transition ${filtros.has(g) ? 'bg-primary-50 font-extrabold text-primary-700' : 'font-semibold text-text hover:bg-neutral-50'}`}
                      >
                        <span className="flex w-4 shrink-0 justify-center">{filtros.has(g) && <IconCheck size={15} />}</span>
                        <span className="flex-1">{label}</span>
                        {cargadosDe(g) > 0 && <span className="rounded-full bg-neutral-100 px-2 text-[11.5px] font-bold text-muted">{cargadosDe(g)}</span>}
                      </button>
                    ))}
                    <p className="mt-2 px-1 text-[12px] font-medium leading-snug text-muted">Sin elegir, se muestra todo. Podés elegir varios tipos a la vez.</p>
                  </div>

                  {/* Columna 2: Elegir */}
                  <div className="flex min-w-0 flex-col px-4 pb-3 md:min-h-0 md:overflow-y-auto">
                    <div className="sticky top-0 z-10 -mx-4 mb-1 flex items-center gap-2 bg-white px-4 pb-1 pt-3 text-[15px] font-extrabold text-text">
                      <IconPlusCirculo />
                      Elegir
                    </div>
                    <div role="listbox" aria-multiselectable className="flex flex-col">
                      {opciones.length === 0 ? (
                        <div className="py-6 text-center text-[13px] font-semibold text-muted">No hay nada que coincida.</div>
                      ) : (
                        opciones.map((o, i) => (
                          <div key={o.clave}>
                            {o.grupo && o.grupo !== opciones[i - 1]?.grupo && (
                              <div className="px-1 pb-1 pt-2.5 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">{GRUPOS.find(([g]) => g === o.grupo)?.[1]}</div>
                            )}
                            <div
                              role="option"
                              aria-selected={i === activo}
                              // Con las flechas el ítem activo puede quedar fuera de la vista de la columna: se acerca solo si hace falta.
                              ref={(el) => {
                                if (el && i === activo) el.scrollIntoView({ block: 'nearest' });
                              }}
                              onMouseEnter={() => setActivo(i)}
                              onClick={() => correr(i, false)}
                              className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-[14px] font-semibold ${i === activo ? 'bg-primary-50 text-primary-700' : 'text-text'}`}
                            >
                              <span className="min-w-0">
                                {o.etiqueta}
                                {o.detalle && <span className="ml-2 text-[11.5px] font-medium text-muted">{o.detalle}</span>}
                              </span>
                              {o.cantidad !== undefined && (
                                // Con cantidad > 0 se frena el clic para que − / + no vuelvan a sumar por la fila; sin cantidad, "+ Agregar" deja pasar el clic a la fila.
                                <span className="flex shrink-0 items-center gap-1.5" onClick={o.cantidad > 0 ? (e) => e.stopPropagation() : undefined}>
                                  {o.cantidad > 0 ? (
                                    <>
                                      <button type="button" className={botonPaso} onClick={o.restar} aria-label={`Menos ${o.etiqueta}`}>
                                        −
                                      </button>
                                      <span className="w-6 text-center text-[13px] font-extrabold tabular-nums text-primary-700">{o.cantidad}</span>
                                      <button type="button" className={botonPaso} onClick={o.correr} aria-label={`Más ${o.etiqueta}`}>
                                        +
                                      </button>
                                    </>
                                  ) : (
                                    <span className="text-[12px] font-bold text-primary-600">+ Agregar</span>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Columna 3: lo que ya está en el remito */}
                  <div className="flex flex-col gap-2 px-4 py-3 md:min-h-0 md:overflow-y-auto">
                    <div className="mb-1 flex items-center gap-2 text-[15px] font-extrabold text-text">
                      <IconCheck size={18} className="text-primary-700" />
                      En el remito
                    </div>
                    {elegidos.items.length === 0 && elegidos.materiales.length === 0 ? (
                      <p className="text-[13px] font-medium leading-snug text-muted">Todavía no cargaste nada. Lo que vayas tocando aparece acá y en la tabla de abajo.</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {[...elegidos.items, ...elegidos.materiales].map((x) => (
                          <div key={x.clave + x.nombre} className="flex items-baseline justify-between gap-2 rounded-md bg-neutral-50 px-3 py-1.5 text-[13px]">
                            <span className="font-semibold">{x.nombre}</span>
                            <span className="font-extrabold tabular-nums text-primary-700">× {x.cantidad}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[12px] font-medium leading-snug text-muted">Los N° de serie y las cantidades se ajustan en la tabla.</p>
                    <Button className="mt-auto self-start px-4 py-1.5 text-xs" onClick={() => setAbierto(false)}>
                      Listo
                    </Button>
                  </div>
                </div>

                {/* Ayuda de teclado, como en el buscador de Odoo */}
                <div className="flex flex-col gap-1.5 border-t border-neutral-200 px-4 py-2.5 text-[12px] font-medium text-muted">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="flex items-center gap-1.5">
                      <Tecla>↑</Tecla>
                      <Tecla>↓</Tecla> moverse
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Tecla>Enter</Tecla> agregar
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Tecla>⌫</Tecla> quitar píldora
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Tecla>Esc</Tecla> cerrar
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    Atajos al escribir:
                    <code className="rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11.5px] text-text">2603123</code>
                    <span>serie</span>
                    <code className="rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11.5px] text-text">3 cinta</code>
                    <span>cantidad</span>
                  </div>
                </div>
              </div>
            )}
          </div>
          {mensaje && <div className={`text-[12px] font-semibold ${mensaje.tono === 'ok' ? 'text-success-700' : 'text-warning-700'}`}>{mensaje.texto}</div>}
        </div>
      )}

      {carga.sinCarga && !hayFilas ? (
        <div className="flex items-center gap-3 rounded-md border border-neutral-200 bg-neutral-50 px-4 py-4 text-[13.5px] font-bold text-muted">
          Este técnico no lleva nada.
          {editable && (
            <button type="button" className="text-[12.5px] font-bold text-primary-600 underline-offset-2 hover:underline" onClick={() => onCambiar({ ...carga, sinCarga: false })}>
              Deshacer
            </button>
          )}
        </div>
      ) : !hayFilas ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-neutral-300 px-4 py-4 text-[13px] font-semibold text-muted">
          <span>{editable ? 'Todavía no cargaste nada.' : 'Todavía no se cargó nada.'}</span>
          {editable && (
            <button type="button" className="text-[12.5px] font-bold text-primary-600 underline-offset-2 hover:underline" onClick={() => onCambiar({ ...carga, sinCarga: true })}>
              Este técnico no lleva nada
            </button>
          )}
        </div>
      ) : (
        <div ref={tablaRef} className="flex flex-col gap-1.5">
          <div className={`hidden gap-x-3 border-b border-neutral-300 px-3 pb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted md:grid ${FILA_REMITO}`}>
            <span>Cantidad</span>
            <span>Descripción</span>
            <span>N° de serie</span>
            <span className="text-right">Acciones</span>
          </div>

          {filas.map(({ item, k }) => {
            const conSerie = item.categoria === 'equipo' || item.categoria === 'pantalla';
            const otro = item.serie ? avisoDeOtro(item.serie) : null;
            const repetida = !!item.serie?.trim() && repetidas.has(normalizarSerie(item.serie));
            return (
              <div key={k} className={`grid grid-cols-1 items-center gap-x-3 gap-y-1.5 rounded-md border border-neutral-200 bg-white px-3 py-2 ${FILA_REMITO}`}>
                {!editable || (conSerie && item.serie?.trim()) ? (
                  <span className="text-[13px] font-extrabold tabular-nums">{item.cantidad}</span>
                ) : (
                  paso(item.cantidad, () => cambiarItem(k, { cantidad: item.cantidad - 1 }), () => cambiarItem(k, { cantidad: Math.min(99, item.cantidad + 1) }))
                )}
                {conSerie && editable ? (
                  <select
                    value={item.codigo}
                    onChange={(e) => {
                      const par = CATALOGO[item.categoria].find((o) => o[0] === e.target.value);
                      if (par) cambiarItem(k, { codigo: par[0], nombre: par[1] });
                    }}
                    aria-label="Tipo"
                    className={inputBase}
                  >
                    {CATALOGO[item.categoria].map(([codigo, nombre]) => (
                      <option key={codigo} value={codigo}>
                        {nombre}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[13px] font-bold">{item.nombre}</span>
                )}
                {conSerie ? (
                  editable ? (
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <input
                          data-serie
                          data-k={k}
                          value={item.serie ?? ''}
                          onChange={(e) => cambiarSerie(k, e.target.value)}
                          onKeyDown={enterSiguiente}
                          maxLength={40}
                          placeholder="N° de serie"
                          aria-label={`N° de serie de ${item.nombre}`}
                          className={`${inputBase} min-w-0 flex-1 ${repetida ? 'border-bad bg-danger-50' : item.serie ? '' : 'border-dashed'}`}
                        />
                        <QrScanButton compact label={`Escanear el QR de ${item.nombre}`} onScan={(r) => escanearEnFila(k, r)} />
                      </div>
                      {repetida && <div className="mt-0.5 text-[11px] font-bold text-danger-700">Repetido en este remito: cada serie es de una sola unidad</div>}
                      {otro && <div className="mt-0.5 text-[11px] font-bold text-warning-700">Ya cargado a {otro}</div>}
                    </div>
                  ) : (
                    <span className="text-[13px] font-semibold">{item.serie ? `N° ${item.serie}` : <span className="text-muted">sin N° de serie</span>}</span>
                  )
                ) : (
                  <span className="text-[13px] text-muted">—</span>
                )}
                {editable ? botonQuitar(() => quitarItem(k), item.nombre) : <span />}
              </div>
            );
          })}

          {carga.materiales.map((m) => (
            <div key={`${m.codigo}-${m.nombre}`} className={`grid grid-cols-1 items-center gap-x-3 gap-y-1.5 rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 ${FILA_REMITO}`}>
              {editable ? (
                <div className="flex items-center gap-1.5">
                  <button type="button" className={botonPaso} onClick={() => agregarMaterial(m.codigo, m.nombre, -1)} aria-label="Menos">
                    −
                  </button>
                  <span className="w-8 text-center text-[13px] font-extrabold tabular-nums">{m.cantidad}</span>
                  <button type="button" className={botonPaso} onClick={() => agregarMaterial(m.codigo, m.nombre, 1)} aria-label="Más">
                    +
                  </button>
                </div>
              ) : (
                <span className="text-[13px] font-extrabold tabular-nums">{m.cantidad}</span>
              )}
              <span className="text-[13px] font-bold">{m.nombre}</span>
              <span className="text-[13px] text-muted">—</span>
              {editable ? botonQuitar(() => agregarMaterial(m.codigo, m.nombre, -m.cantidad), m.nombre) : <span />}
            </div>
          ))}

          {editable && (
            <button
              type="button"
              onClick={agregarOtroEquipo}
              className="self-start rounded-md border border-dashed border-primary-300 px-3 py-1.5 text-[12.5px] font-bold text-primary-700 transition hover:bg-primary-50"
            >
              + Agregar otro equipo
            </button>
          )}

          <div className="px-3 pt-1 text-[12px] font-semibold text-muted">
            Total: {total('equipo')} {total('equipo') === 1 ? 'equipo' : 'equipos'} · {total('pantalla')} {total('pantalla') === 1 ? 'pantalla' : 'pantallas'} · {total('sensor_modulo')} sensores y módulos ·{' '}
            {carga.materiales.reduce((n, m) => n + m.cantidad, 0)} materiales
          </div>
        </div>
      )}
    </div>
  );
}

// Las unidades del técnico ese día, solo para consulta: qué falla dice cada ticket, para decidir qué llevar. Las unidades del mismo ticket
// van juntas (anidadas). No se calcula nada: el número que a veces trae el título ("5 solicitudes de instalación") es el total del ticket, y
// acá solo figuran las unidades que quedan por hacer.
// Texto de Odoo (descripción de la tarea o de la unidad): se ve completo pero acotado; con "Ver todo" se despliega.
function TextoOdoo({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [todo, setTodo] = useState(false);
  const largo = texto.length > 160 || texto.split('\n').length > 3;
  return (
    <div className="mt-1.5 rounded-md bg-neutral-50 px-2.5 py-1.5">
      <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">{etiqueta}</div>
      <p className={`whitespace-pre-line break-words text-[12.5px] font-medium leading-snug text-text ${todo ? '' : 'line-clamp-3'}`}>{texto}</p>
      {largo && (
        <button type="button" className="mt-0.5 text-[11.5px] font-bold text-primary-600 hover:underline" onClick={() => setTodo((v) => !v)}>
          {todo ? 'Ver menos' : 'Ver todo'}
        </button>
      )}
    </div>
  );
}

function UnidadesDelDia({ d }: { d: TecnicoDiaPreparacion }) {
  const grupos = new Map<string, { t: TareaPreparar; servicios: Set<string>; descripciones: Set<string>; visitas: { id: number; nombre: string; inicio: string; descripcion: string | null }[] }>();
  for (const t of d.tareas) {
    const clave = t.ticket ? `ticket-${t.ticket.id}` : `tarea-${t.id}`;
    const g = grupos.get(clave) ?? { t, servicios: new Set<string>(), descripciones: new Set<string>(), visitas: [] };
    const servicio = etiquetaServicio(t.tipoServicio);
    if (servicio) g.servicios.add(servicio);
    if (t.descripcion) g.descripciones.add(t.descripcion);
    for (const u of t.unidades) g.visitas.push({ id: u.id, nombre: u.nombre, inicio: t.inicio, descripcion: u.descripcion });
    grupos.set(clave, g);
  }
  return (
    <div className="flex flex-col gap-1.5">
      {[...grupos.entries()].map(([clave, g]) => {
        const titulo = g.t.ticket?.label ?? g.t.titulo;
        const varias = g.visitas.length > 1;
        return (
          <div key={clave} className="rounded-md border border-neutral-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {[...g.servicios].map((sv) => (
                <span key={sv} className="rounded-full bg-primary-50 px-2 py-0.5 text-[10.5px] font-bold text-primary-700">
                  {sv}
                </span>
              ))}
              <a className="text-[12.5px] font-semibold text-primary underline-offset-2 hover:underline" href={g.t.odooUrl} target="_blank" rel="noreferrer" title="Abrir la tarea en Odoo">
                {titulo}
              </a>
            </div>
            {g.t.cliente && (
              <div className="mt-0.5 truncate text-[11.5px] font-semibold text-muted" title={g.t.cliente}>
                {g.t.cliente}
              </div>
            )}
            {[...g.descripciones].map((txt) => (
              <TextoOdoo key={txt} texto={txt} etiqueta="Descripción de la Tarea" />
            ))}
            {varias && (
              <div className="mt-1.5 inline-block rounded-md bg-warning-50 px-2 py-1 text-[12px] font-extrabold text-warning-700">
                {g.visitas.length} unidades por hacer
              </div>
            )}
            <div className="mt-1.5 flex flex-col divide-y divide-neutral-100 border-t border-neutral-100">
              {g.visitas.map((v) => (
                <div key={v.id} className="py-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-extrabold" title={v.nombre}>
                      {v.nombre}
                    </span>
                    <span className="text-[12px] font-semibold tabular-nums text-muted">{diaYHora(v.inicio)}</span>
                  </div>
                  {v.descripcion && !g.descripciones.has(v.descripcion) && <TextoOdoo texto={v.descripcion} etiqueta="Descripcion de la unidad" />}
                </div>
              ))}
            </div>
            {g.t.unidades.some((u) => u.productos.length > 0) && (
              <div className="mt-1 text-[11.5px] font-semibold text-muted">
                Orden de venta: {g.t.unidades.flatMap((u) => u.productos).map((p) => `${p.cantidad ? `${p.cantidad}× ` : ''}${p.label}`).join(' · ')}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TarjetaTecnico({
  d,
  puedeEditar,
  ocupado,
  entrega,
  claveBorrador,
  seriesDeOtros,
  onMarcar,
  onGuardar,
  onFirmado,
}: {
  d: TecnicoDiaPreparacion;
  puedeEditar: boolean;
  ocupado: boolean;
  entrega: string;
  claveBorrador: string;
  seriesDeOtros: Map<string, { clave: string; etiqueta: string }>;
  onMarcar: (d: TecnicoDiaPreparacion, preparado: boolean) => void;
  onGuardar: (d: TecnicoDiaPreparacion, carga: CargaPreparacion) => Promise<boolean>;
  onFirmado: () => void;
}) {
  const [pidiendoFirma, setPidiendoFirma] = useState(false);
  const { getIdToken } = useAuth();
  // Si había un remito a medio cargar (se fue a otra pestaña del panel y volvió), se retoma donde estaba.
  const baseAt = d.carga?.at ?? '';
  const [guardado] = useState(() => leerBorrador(claveBorrador, baseAt));
  const [abierta, setAbierta] = useState(!d.preparado || guardado !== null);
  const [borrador, setBorrador] = useState<CargaPreparacion>(() => guardado ?? cargaInicial(d));
  const [sucio, setSucio] = useState(guardado !== null);
  const sinTecnico = d.tecnicoId === null;
  // El remito guardado queda bloqueado: para tocarlo hay que apretar "Editar". Mientras no se guardó nada (primera vez) se carga directo.
  const guardada = d.carga !== null;
  const [editando, setEditando] = useState(guardada && guardado !== null);
  // Pasado el plazo (ver editableHasta en la API) el remito queda solo como historial.
  const dentroDePlazo = d.editable !== false;
  // Firmado = cerrado: no se edita más (la API ya manda editable en false).
  const firmado = d.firmado ?? null;
  const puedeTocar = puedeEditar && !sinTecnico && dentroDePlazo && !firmado;
  const editable = puedeTocar && (!guardada || editando);
  const ultimoDia = d.editableHasta ? fechaCorta(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(Date.parse(d.editableHasta) - 1))) : '';
  const faltaSerie = sinSerie(borrador);
  const tot = useMemo(() => totales(borrador), [borrador]);
  const hayAlgo = tot.items.length > 0 || tot.materiales.length > 0;
  const hayRepetidas = seriesRepetidas(borrador).length > 0;
  // Hay algo para firmar: el remito guardado lleva equipos o materiales (uno que dice "no lleva nada" no se firma).
  const hayAlgoGuardado = !!d.carga && (d.carga.items.length > 0 || d.carga.materiales.length > 0);

  const cambiar = (c: CargaPreparacion) => {
    setBorrador(c);
    setSucio(true);
    guardarBorrador(claveBorrador, c, baseAt);
  };

  const guardar = () =>
    onGuardar(d, borrador).then((ok) => {
      if (ok) {
        borrarBorrador(claveBorrador);
        setSucio(false);
        setEditando(false);
      }
      return ok;
    });

  // Descarta lo que se cambió y vuelve a mostrar el remito guardado, bloqueado.
  const cancelar = () => {
    borrarBorrador(claveBorrador);
    setBorrador(cargaInicial(d));
    setSucio(false);
    setEditando(false);
  };

  return (
    <Card className={`flex flex-col gap-3 p-4 ${sinTecnico || d.cambioDesdePreparado ? 'border-l-4 border-warning-600' : d.preparado ? 'border-l-4 border-success-600' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-extrabold">{d.tecnico}</div>
          <div className="mt-0.5 text-[12.5px] font-semibold text-muted">
            {d.unidades} {d.unidades === 1 ? 'unidad' : 'unidades'} · {diaLargo(d.fecha)}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {d.cambioDesdePreparado ? (
              <Badge tone="warn">Cambió desde que se preparó</Badge>
            ) : d.preparado ? (
              <Badge tone="ok">Preparado · {d.preparado.por}</Badge>
            ) : sinTecnico ? (
              <Badge tone="warn">Sin técnico asignado</Badge>
            ) : (
              <Badge tone="neutral">Sin preparar</Badge>
            )}
            {firmado ? (
              <Badge tone="ok">Firmado · cerrado</Badge>
            ) : !dentroDePlazo && guardada ? (
              <Badge tone="neutral">Cerrado · solo historial</Badge>
            ) : guardada ? (
              <Badge tone="neutral">Borrador · sin firmar</Badge>
            ) : null}
            {puedeTocar && guardada && !editando && !sucio && hayAlgoGuardado && (
              <Button className="px-3 py-1.5 text-xs" disabled={ocupado} onClick={() => setPidiendoFirma(true)}>
                Cerrar y pedir firma
              </Button>
            )}
            {puedeTocar && guardada && !editando && !sucio && (
              <Button variant="ghost" className="border border-neutral-300 px-3 py-1.5 text-xs" disabled={ocupado} onClick={() => { setEditando(true); setAbierta(true); }}>
                Editar
              </Button>
            )}
            {/* "Preparado" es solo la marca física (ya se armó lo que lleva el técnico): no depende del remito ni de su firma. */}
            {puedeEditar && !sinTecnico && (dentroDePlazo || !!firmado) && (!d.preparado || d.cambioDesdePreparado) && (
              <Button className="px-3 py-1.5 text-xs" disabled={ocupado} onClick={() => onMarcar(d, true)}>
                {d.cambioDesdePreparado ? 'Volver a marcar preparado' : 'Marcar preparado'}
              </Button>
            )}
            {puedeEditar && !sinTecnico && (dentroDePlazo || !!firmado) && d.preparado && !d.cambioDesdePreparado && (
              <Button variant="ghost" className="border border-neutral-300 px-3 py-1.5 text-xs" disabled={ocupado} onClick={() => onMarcar(d, false)}>
                Quitar marca
              </Button>
            )}
          </div>
          {firmado && (
            <span className="text-[11.5px] font-semibold text-muted">
              {firmado.numero ? `Remito ${firmado.numero}. ` : ''}Firmó {firmado.recibe} ({VINCULO_RECIBE_LABEL[firmado.vinculo]}) el {new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(firmado.at))}. Ya no se puede modificar.{firmado.stockActualizado === true ? ' El stock ya se actualizó.' : firmado.stockActualizado === false ? ' ATENCIÓN: el stock quedó sin actualizar, revisalo en Stock.' : ''}
            </span>
          )}
          {puedeTocar && guardada && !editando && !sucio && hayAlgoGuardado && (
            <span className="text-[11.5px] font-semibold text-muted">Firmado queda cerrado; sin firma sigue como borrador.</span>
          )}
          {puedeTocar && guardada && !editando && ultimoDia && <span className="text-[11.5px] font-semibold text-muted">Se puede editar hasta el {ultimoDia}.</span>}
        </div>
      </div>

      {!abierta && hayAlgo && (
        <div className="flex flex-wrap gap-1.5">
          {tot.items.map((i) => (
            <Chip key={i.clave + i.nombre}>
              {i.cantidad}× {i.nombre}
            </Chip>
          ))}
          {tot.materiales.map((m) => (
            <Chip key={m.clave + m.nombre} tono="material">
              {m.cantidad}× {m.nombre}
            </Chip>
          ))}
        </div>
      )}

      <button type="button" onClick={() => setAbierta((a) => !a)} className="self-start text-xs font-bold text-primary-600">
        {abierta ? 'Ocultar detalle' : editable ? 'Ver el remito y las unidades' : 'Ver detalle'}
      </button>

      {abierta && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" data-tarjeta>
          <section className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-[12px] font-extrabold uppercase tracking-wide text-muted">Remito</div>
              {faltaSerie > 0 && editable && (
                <div className="text-[11.5px] font-semibold text-warning-700">
                  {faltaSerie} {faltaSerie === 1 ? 'equipo sin' : 'equipos sin'} N° de serie
                </div>
              )}
            </div>
            <RemitoLista d={d} carga={borrador} editable={editable} entrega={entrega} firmado={firmado} seriesDeOtros={seriesDeOtros} onCambiar={cambiar} />
          </section>

          <section className="flex min-w-0 flex-col gap-2">
            <div className="text-[12px] font-extrabold uppercase tracking-wide text-muted">
              Unidades del día · <span className="normal-case tracking-normal">{diaLargo(d.fecha)}</span>
            </div>
            {/* Con muchas unidades (hay técnicos con 17) la lista tiene su propio scroll. */}
            <div className="max-h-[70vh] overflow-y-auto pr-1">
              <UnidadesDelDia d={d} />
            </div>
          </section>
        </div>
      )}

      {pidiendoFirma && d.tecnicoId !== null && (
        <FirmaRemitoModal
          pedir={async () => pedirFirmaRemito(await getIdToken(), d.fecha, d.tecnicoId!)}
          mensaje={(link) => `Hola, firmá la recepción del remito del ${d.fecha.split('-').reverse().join('/')} (${d.tecnico}): ${link}`}
          onClose={() => setPidiendoFirma(false)}
          onFirmado={onFirmado}
        />
      )}

      {editable && (sucio || editando) && (
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-300 bg-white px-3 py-2 shadow-soft-sm">
          <span className="text-[12.5px] font-bold text-warning-700">
            {hayRepetidas ? 'Hay N° de serie repetidos: corregilos para poder guardar.' : sucio ? 'Hay cambios sin guardar.' : 'Editando el remito.'}
          </span>
          <div className="flex items-center gap-2">
            {guardada && (
              <Button variant="ghost" className="border border-neutral-300 px-4 py-1.5 text-xs" disabled={ocupado} onClick={cancelar}>
                Cancelar
              </Button>
            )}
            <Button className="px-4 py-1.5 text-xs" disabled={ocupado || !sucio || hayRepetidas} onClick={guardar}>
              {ocupado ? 'Guardando…' : 'Guardar remito'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function VistaPreparacion() {
  const { usuario, getIdToken } = useAuth();
  const [rango, setRango] = useState<Rango>('hoy_manana');
  const [tecnico, setTecnico] = useState('');
  // Por defecto solo se ven los pendientes (sin preparar, o que cambiaron después de prepararse): lo ya preparado sale de la lista.
  const [soloPendientes, setSoloPendientes] = useState(true);
  const [ocupadoClave, setOcupadoClave] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const { desde, hasta } = rangoDe(rango);
  const { data, loading, error, refetch } = useApiData((token) => getPreparacion(token, desde, hasta), [desde, hasta], true, 'deposito-preparacion');
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';

  const dias = useMemo(() => data?.dias ?? [], [data]);
  const tecnicos = useMemo(() => {
    const por = new Map<string, string>();
    for (const d of dias) if (d.tecnicoId !== null) por.set(String(d.tecnicoId), d.tecnico);
    return [...por.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [dias]);

  // Series ya cargadas (y guardadas) a algún técnico, para avisar si Ale carga la misma a dos.
  const seriesDeOtros = useMemo(() => {
    const m = new Map<string, { clave: string; etiqueta: string }>();
    for (const d of dias) {
      for (const i of d.carga?.items ?? []) {
        if (i.serie?.trim()) m.set(normalizarSerie(i.serie), { clave: `${d.fecha}|${d.tecnicoId}`, etiqueta: `${d.tecnico} (${d.fecha.split('-').reverse().slice(0, 2).join('/')})` });
      }
    }
    return m;
  }, [dias]);

  const visibles = dias.filter((d) => (!tecnico || String(d.tecnicoId) === tecnico) && (!soloPendientes || !d.preparado || d.cambioDesdePreparado));
  // Cuántos preparados se están ocultando (con el filtro de técnico aplicado), para avisarlo y poder verlos.
  const ocultos = soloPendientes ? dias.filter((d) => (!tecnico || String(d.tecnicoId) === tecnico) && d.preparado && !d.cambioDesdePreparado).length : 0;
  const porFecha = useMemo(() => {
    const m = new Map<string, TecnicoDiaPreparacion[]>();
    for (const d of visibles) m.set(d.fecha, [...(m.get(d.fecha) ?? []), d]);
    return [...m.entries()];
  }, [visibles]);

  // Corre una acción sobre un técnico y día; devuelve si salió bien (el error queda a la vista).
  async function accion(clave: string, fn: () => Promise<void>, falla: string): Promise<boolean> {
    setOcupadoClave(clave);
    setErrorAccion(null);
    setAviso(null);
    try {
      await fn();
      await refetch();
      return true;
    } catch (err) {
      setErrorAccion(err instanceof ApiError ? err.message : falla);
      return false;
    } finally {
      setOcupadoClave(null);
    }
  }

  async function marcar(d: TecnicoDiaPreparacion, preparado: boolean) {
    if (d.tecnicoId === null) return;
    await accion(`${d.fecha}|${d.tecnicoId}`, async () => setPreparado(await getIdToken(), d.fecha, d.tecnicoId!, preparado), 'No se pudo guardar la marca.');
  }

  async function guardar(d: TecnicoDiaPreparacion, carga: CargaPreparacion): Promise<boolean> {
    if (d.tecnicoId === null) return false;
    let marcaQuitada = false;
    const ok = await accion(
      `${d.fecha}|${d.tecnicoId}`,
      async () => {
        marcaQuitada = (await guardarCargaPreparacion(await getIdToken(), d.fecha, d.tecnicoId!, carga)).marcaQuitada;
      },
      'No se pudo guardar la carga.',
    );
    // accion() limpia el aviso al empezar: se pone recién cuando terminó bien.
    if (ok && marcaQuitada) setAviso(`Se guardó la carga de ${d.tecnico} y se quitó la marca de preparado: volvé a marcarlo cuando esté listo.`);
    return ok;
  }

  async function actualizar() {
    setErrorAccion(null);
    try {
      await getPreparacion(await getIdToken(), desde, hasta, true);
      await refetch();
    } catch (err) {
      setErrorAccion(err instanceof ApiError ? err.message : 'No se pudo actualizar.');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm font-semibold text-muted">
        Lo coordinado en Odoo para cada técnico. Armá el remito: escaneá los equipos (o buscá pantallas, sensores y materiales) y, cuando esté listo, marcá &quot;preparado&quot;.
        Si coordinación suma o saca una unidad después, se avisa.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {RANGOS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setRango(id)}
            className={`rounded-full px-4 py-2 text-sm font-bold transition ${rango === id ? 'bg-primary-600 text-white' : 'bg-surface text-muted shadow-soft-sm hover:text-text'}`}
          >
            {label}
          </button>
        ))}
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
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted">
          <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} />
          Ocultar preparados
        </label>
        {ocultos > 0 && (
          <span className="text-[12px] font-semibold text-muted">
            {ocultos} {ocultos === 1 ? 'preparado oculto' : 'preparados ocultos'}
          </span>
        )}
        <Button variant="ghost" className="ml-auto border border-neutral-300 text-xs" onClick={actualizar} disabled={loading}>
          {loading ? 'Actualizando...' : 'Actualizar'}
        </Button>
      </div>
      {data && <div className="-mt-2 text-[11.5px] font-semibold text-muted">Datos de Odoo de las {formatArTime(new Date(data.odooAt ?? data.generado))}. &quot;Actualizar&quot; los vuelve a leer.</div>}

      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {errorAccion && <Card className="p-4 text-sm font-semibold text-bad">{errorAccion}</Card>}
      {aviso && <Card className="p-4 text-sm font-semibold text-warning-700">{aviso}</Card>}

      {!loading && !error && porFecha.length === 0 && (
        <Card className="p-6 text-center text-sm font-semibold text-muted">
          {dias.length === 0 ? (
            'No hay nada coordinado para preparar en este período.'
          ) : ocultos > 0 ? (
            <>
              Todo está preparado: no quedan pendientes.
              <div className="mt-3">
                <Button variant="ghost" className="border border-neutral-300 text-xs" onClick={() => setSoloPendientes(false)}>
                  Ver los {ocultos} preparados
                </Button>
              </div>
            </>
          ) : (
            'No hay nada que coincida con el filtro.'
          )}
        </Card>
      )}

      {porFecha.map(([fecha, lista]) => (
        <div key={fecha} className="flex flex-col gap-2.5">
          <div className="text-sm font-extrabold capitalize">{tituloDia(fecha)}</div>
          {lista.map((d) => (
            <TarjetaTecnico
              key={`${d.fecha}|${d.tecnicoId}|${d.carga?.at ?? ''}|${d.preparado?.at ?? ''}`}
              d={d}
              puedeEditar={puedeEditar}
              ocupado={ocupadoClave === `${d.fecha}|${d.tecnicoId}`}
              entrega={usuario?.nombre || usuario?.email || ''}
              claveBorrador={`${usuario?._id ?? ''}|${d.fecha}|${d.tecnicoId}`}
              seriesDeOtros={seriesDeOtros}
              onMarcar={marcar}
              onGuardar={guardar}
              onFirmado={() => void refetch()}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
