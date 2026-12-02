import { EQUIP_ITEM_PHOTO_LABEL, normalizarSerie } from '@wara/shared';
import type { EsperadoUnidad } from '../config/productoMapeo.js';

// "Preparación" del depósito: lo coordinado en Odoo (ticket → tarea → subtareas) convertido en qué equipo, módulos y
// sensores hay que dejar listo para cada técnico y cada día. Es lógica pura (sin Odoo ni Mongo) para poder probarla;
// preparacion.service.ts la alimenta con la agenda de coordinación. Ver docs-chimichanga.md (tema de Preparación).

const AR_OFFSET_MS = 3 * 60 * 60 * 1000;

// Casillas que el mapeo usa pero la PWA no lista como casilla tildable con foto (EQUIP_ITEM_PHOTO_LABEL no las trae).
const ETIQUETA_EXTRA: Record<string, string> = {
  camarasAdas: 'Cámaras ADAS',
  moduloWifi: 'Módulo WiFi',
  antenaStarlink: 'Antena Starlink',
};

export const etiquetaDeCasilla = (key: string): string => EQUIP_ITEM_PHOTO_LABEL[key] ?? ETIQUETA_EXTRA[key] ?? key;

// 'YYYY-MM-DD HH:MM:SS' (UTC de Odoo) → día en hora Argentina, que es el que importa para armar el pedido de cada día.
export function diaArgentino(odooUtc: string): string {
  const ms = new Date(`${odooUtc.replace(' ', 'T')}Z`).getTime() - AR_OFFSET_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

export interface ItemPreparar {
  clave: string;
  label: string;
  cantidad: number;
  // Algo que el depósito tiene que saber (ej. hardware que la PWA todavía no tiene como casilla).
  nota?: string;
}

export interface ProductoLinea {
  label: string;
  cantidad: number | null;
  productId: number | null;
}

export interface UnidadPreparar {
  id: number;
  nombre: string;
  // Todos los asignados a la unidad (el material se cuenta una sola vez, para el primero).
  tecnicos: string[];
  ubicacion: string | null;
  // Lo que escribió coordinación en la subtarea de Odoo (qué pidieron para esta unidad). null = vacío.
  descripcion: string | null;
  productos: Array<{ label: string; cantidad: number | null }>;
  instalar: ItemPreparar[];
  retirar: ItemPreparar[];
  avisos: string[];
  // La unidad no tiene ninguna línea de producto cargada en Odoo: no hay qué preparar y coordinación tiene que completarla.
  sinProducto: boolean;
  // Odoo no respondió al leer los productos: no se sabe qué lleva.
  sinDatos: boolean;
}

export interface TareaPreparar {
  id: number;
  titulo: string;
  // Tipo de servicio que dice Odoo o sugiere el producto ('instalacion', 'desinstalacion', 'reparacion', 'cambio_unidad'...).
  tipoServicio: string | null;
  cliente: string | null;
  // Descripción de la tarea general en Odoo (lo que pidió el cliente / la falla), sin formato. null = vacía.
  descripcion: string | null;
  inicio: string;
  fin: string | null;
  etapa: string | null;
  odooUrl: string;
  // A quién está asignada la tarea general (el ticket y cada unidad pueden tener otros).
  asignadoTarea: string | null;
  ticket: { id: number; label: string; asignado: string | null } | null;
  unidades: UnidadPreparar[];
}

export interface TecnicoDia {
  fecha: string;
  tecnicoId: number | null;
  tecnico: string;
  unidades: number;
  sinProducto: number;
  totalInstalar: ItemPreparar[];
  totalRetirar: ItemPreparar[];
  tareas: TareaPreparar[];
  // Resumen de lo que hay que preparar: si cambia después de marcarlo como preparado, se avisa.
  firma: string;
}

// Lo mínimo de una unidad / tarea de la agenda de coordinación que se usa acá (es un subconjunto de CalendarTask).
export interface UnidadEntrada {
  id: number;
  name: string;
  technicianIds: number[];
  technicianName: string | null;
  isClosed: boolean;
  ubicacion: string | null;
  description?: string | null;
  productos: Array<{ id: number; label: string; productId: number | null; cantidad: number | null }>;
  esperado: EsperadoUnidad | null;
}

export interface TareaEntrada {
  id: number;
  // Una misma tarea padre aparece una vez por franja horaria (cada unidad con otra hora es otra ocurrencia): no se juntan por `id`.
  occurrenceKey?: string;
  title: string;
  tipoServicioSugerido?: { tipo: string } | null;
  start: string;
  end: string | null;
  technicianId: number | null;
  technicianName: string | null;
  partnerName: string | null;
  stage: string | null;
  description?: string | null;
  odooUrl: string;
  ticketOdoo: { id: number; label: string } | null;
  subtasks: UnidadEntrada[];
  productos: UnidadEntrada['productos'];
  esperado: EsperadoUnidad | null;
  ubicacion: string | null;
}

export interface ContextoPreparacion {
  // Nombre de cada usuario de Odoo (técnicos de las unidades).
  nombres: Map<number, string>;
  // Responsable de cada ticket de Odoo (helpdesk.ticket.user_id).
  asignadoDeTicket: Map<number, string>;
}

const ETAPA_TERMINADA = /hecho|cancel/i;

function sumar(items: ItemPreparar[]): ItemPreparar[] {
  const por = new Map<string, ItemPreparar>();
  for (const it of items) {
    const prev = por.get(it.clave);
    if (prev) prev.cantidad += it.cantidad;
    else por.set(it.clave, { ...it });
  }
  return [...por.values()].sort((a, b) => (a.clave === 'equipo' ? -1 : b.clave === 'equipo' ? 1 : a.label.localeCompare(b.label, 'es')));
}

// Qué lleva una unidad según lo esperado de sus productos (config/productoMapeo.ts).
export function itemsDeUnidad(
  productos: UnidadEntrada['productos'],
  esperado: EsperadoUnidad | null,
): Pick<UnidadPreparar, 'instalar' | 'retirar' | 'avisos' | 'sinProducto' | 'sinDatos'> {
  const sinProducto = productos.length === 0;
  if (!esperado) return { instalar: [], retirar: [], avisos: [], sinProducto, sinDatos: !sinProducto };

  const instalar: ItemPreparar[] = [];
  const retirar: ItemPreparar[] = [];
  const avisos: string[] = [];

  if (esperado.instalar.equipo) instalar.push({ clave: 'equipo', label: 'Equipo GPS', cantidad: 1 });
  for (const [key, cantidad] of Object.entries(esperado.instalar.casillas)) {
    if (cantidad) instalar.push({ clave: key, label: etiquetaDeCasilla(key), cantidad });
  }
  if (esperado.retirar.equipo) retirar.push({ clave: 'equipo', label: 'Equipo GPS', cantidad: 1 });
  for (const [key, cantidad] of Object.entries(esperado.retirar.casillas)) {
    if (cantidad) retirar.push({ clave: key, label: etiquetaDeCasilla(key), cantidad });
  }
  if (esperado.recepcionEquipo) retirar.push({ clave: 'equipo-cliente', label: 'Equipo que entrega el cliente', cantidad: 1 });

  // Hardware vendido que la PWA no tiene como casilla: igual hay que prepararlo.
  for (const p of esperado.sinCasilla) {
    const linea = productos.find((x) => x.productId === p.odooId);
    instalar.push({ clave: `odoo-${p.odooId}`, label: p.nombre, cantidad: linea?.cantidad ?? 1, nota: 'Sin casilla en la app: confirmar con coordinación' });
  }
  for (const id of esperado.sinMapear) {
    const linea = productos.find((x) => x.productId === id);
    avisos.push(`Producto sin mapear: ${linea?.label ?? `#${id}`}`);
  }
  return { instalar, retirar, avisos, sinProducto, sinDatos: false };
}

function unidadDe(u: UnidadEntrada, ctx: ContextoPreparacion): UnidadPreparar {
  const tecnicos = u.technicianIds.map((id) => ctx.nombres.get(id)).filter((n): n is string => !!n);
  return {
    id: u.id,
    nombre: u.name,
    tecnicos: tecnicos.length ? tecnicos : u.technicianName ? [u.technicianName] : [],
    ubicacion: u.ubicacion,
    descripcion: u.description?.trim() || null,
    productos: u.productos.map((p) => ({ label: p.label, cantidad: p.cantidad })),
    ...itemsDeUnidad(u.productos, u.esperado),
  };
}

// La firma incluye qué unidades tiene el técnico ese día: si coordinación suma o saca una visita, lo preparado "cambió" aunque Odoo
// no traiga productos (el remito se arma por técnico, pero depende de las visitas que tiene).
export function firmaDe(t: Pick<TecnicoDia, 'totalInstalar' | 'totalRetirar'> & Partial<Pick<TecnicoDia, 'tareas'>>): string {
  const f = (xs: ItemPreparar[]) => xs.map((x) => `${x.clave}:${x.cantidad}`).sort().join(',');
  const ids = (t.tareas ?? []).flatMap((ta) => ta.unidades.map((u) => u.id)).sort((a, b) => a - b).join(',');
  return `i[${f(t.totalInstalar)}]r[${f(t.totalRetirar)}]u[${ids}]`;
}

// ---- Carga manual del depósito (ver models/PreparacionCarga.ts) ----
// Una sola lista por técnico y día (el remito), no repartida entre las unidades.

export interface ItemCarga {
  categoria: 'equipo' | 'pantalla' | 'sensor_modulo';
  codigo: string;
  nombre: string;
  cantidad: number;
  serie?: string;
}

export interface MaterialCarga {
  codigo: string;
  nombre: string;
  cantidad: number;
}

export interface CargaDia {
  // "Este técnico no lleva nada ese día": cuenta como cargado.
  sinCarga: boolean;
  items: ItemCarga[];
  materiales: MaterialCarga[];
}

// Se puede marcar "preparado" cuando el remito tiene algo (equipos, sensores, módulos o materiales) o se dijo que no lleva nada.
export function cargaCompleta(c: CargaDia | null | undefined): boolean {
  return !!c && (c.sinCarga || c.items.length > 0 || c.materiales.length > 0);
}

// Agrupa la agenda por día y técnico. Una unidad cuenta para su primer técnico asignado (si la hacen dos, el material es el
// mismo y no se duplica); una tarea suelta cuenta para el técnico de la tarea. Sin nadie asignado va a "Sin técnico".
export function armarPreparacion(tareas: TareaEntrada[], ctx: ContextoPreparacion): TecnicoDia[] {
  const grupos = new Map<string, { dia: TecnicoDia; porTarea: Map<string, TareaPreparar> }>();

  function grupo(fecha: string, tecnicoId: number | null, nombre: string) {
    const clave = `${fecha}|${tecnicoId ?? 'sin'}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        dia: { fecha, tecnicoId, tecnico: nombre, unidades: 0, sinProducto: 0, totalInstalar: [], totalRetirar: [], tareas: [], firma: '' },
        porTarea: new Map(),
      };
      grupos.set(clave, g);
    }
    return g;
  }

  for (const t of tareas) {
    const fecha = diaArgentino(t.start);
    const claveOcurrencia = t.occurrenceKey ?? String(t.id);
    const unidades: Array<{ tecnicoId: number | null; nombre: string; unidad: UnidadPreparar }> = [];

    if (t.subtasks.length > 0) {
      for (const s of t.subtasks) {
        if (s.isClosed) continue;
        const tecnicoId = s.technicianIds[0] ?? null;
        const unidad = unidadDe(s, ctx);
        unidades.push({ tecnicoId, nombre: unidad.tecnicos[0] ?? 'Sin técnico asignado', unidad });
      }
    } else if (!(t.stage && ETAPA_TERMINADA.test(t.stage))) {
      const unidad = unidadDe(
        { id: t.id, name: t.title, technicianIds: t.technicianId ? [t.technicianId] : [], technicianName: t.technicianName, isClosed: false, ubicacion: t.ubicacion, description: t.description, productos: t.productos, esperado: t.esperado },
        ctx,
      );
      unidades.push({ tecnicoId: t.technicianId, nombre: unidad.tecnicos[0] ?? t.technicianName ?? 'Sin técnico asignado', unidad });
    }

    for (const { tecnicoId, nombre, unidad } of unidades) {
      const g = grupo(fecha, tecnicoId, tecnicoId === null ? 'Sin técnico asignado' : nombre);
      let tarea = g.porTarea.get(claveOcurrencia);
      if (!tarea) {
        tarea = {
          id: t.id,
          titulo: t.title,
          tipoServicio: t.tipoServicioSugerido?.tipo ?? null,
          cliente: t.partnerName,
          descripcion: t.description?.trim() || null,
          inicio: t.start,
          fin: t.end,
          etapa: t.stage,
          odooUrl: t.odooUrl,
          asignadoTarea: t.technicianName,
          ticket: t.ticketOdoo ? { id: t.ticketOdoo.id, label: t.ticketOdoo.label, asignado: ctx.asignadoDeTicket.get(t.ticketOdoo.id) ?? null } : null,
          unidades: [],
        };
        g.porTarea.set(claveOcurrencia, tarea);
        g.dia.tareas.push(tarea);
      }
      tarea.unidades.push(unidad);
      g.dia.unidades += 1;
      if (unidad.sinProducto) g.dia.sinProducto += 1;
      g.dia.totalInstalar.push(...unidad.instalar);
      g.dia.totalRetirar.push(...unidad.retirar);
    }
  }

  const dias = [...grupos.values()].map(({ dia }) => {
    dia.totalInstalar = sumar(dia.totalInstalar);
    dia.totalRetirar = sumar(dia.totalRetirar);
    dia.tareas.sort((a, b) => a.inicio.localeCompare(b.inicio));
    dia.firma = firmaDe(dia);
    return dia;
  });
  // Por día y, dentro del día, los técnicos por nombre con "Sin técnico" al final.
  return dias.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tecnicoId === null ? 1 : b.tecnicoId === null ? -1 : a.tecnico.localeCompare(b.tecnico, 'es')));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Edición del remito: se puede cargar y corregir mientras el día no haya pasado, con un día de gracia. Después queda como historial.

// Días después del día del remito en los que todavía se puede editar (1 = hasta el final del día siguiente).
export const DIAS_EDITABLE_DESPUES = 1;

// Hasta cuándo se puede editar el remito de `fecha` ('YYYY-MM-DD', día argentino): el final del día `fecha` + DIAS_EDITABLE_DESPUES.
export function editableHasta(fecha: string): Date {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + AR_OFFSET_MS + (1 + DIAS_EDITABLE_DESPUES) * 86_400_000);
}

export function puedeEditarDia(fecha: string, ahora: Date = new Date()): boolean {
  return ahora.getTime() < editableHasta(fecha).getTime();
}

// Dos remitos con lo mismo (sin importar el orden): evita guardar una versión nueva en el historial cuando no se cambió nada.
export function cargaIgual(a: CargaDia | null | undefined, b: CargaDia | null | undefined): boolean {
  const norm = (c: CargaDia | null | undefined) =>
    JSON.stringify({
      s: !!c && c.sinCarga && c.items.length === 0 && c.materiales.length === 0,
      i: (c?.items ?? []).map((x) => [x.categoria, x.codigo, x.nombre, x.cantidad, (x.serie ?? '').trim()].join('|')).sort(),
      m: (c?.materiales ?? []).map((x) => [x.codigo, x.nombre, x.cantidad].join('|')).sort(),
    });
  return norm(a) === norm(b);
}

// N° de serie que aparecen más de una vez en el mismo remito (comparados ya normalizados). Una serie es de UNA unidad: repetida es un error.
export function seriesRepetidas(c: CargaDia | null | undefined): string[] {
  const vistas = new Set<string>();
  const repetidas = new Set<string>();
  for (const i of c?.items ?? []) {
    const s = normalizarSerie(i.serie ?? '');
    if (!s) continue;
    if (vistas.has(s)) repetidas.add(s);
    vistas.add(s);
  }
  return [...repetidas];
}

export const motivoSeriesRepetidas = (repetidas: string[]) =>
  `${repetidas.length === 1 ? 'El N° de serie' : 'Los N° de serie'} ${repetidas.join(', ')} ${repetidas.length === 1 ? 'está repetido' : 'están repetidos'} en el remito: cada serie es de una sola unidad.`;

// "4× Equipo Full (240455, 240456…); 2× Precintos": una línea que cuenta qué lleva el remito, para el historial.
export function resumenCarga(c: CargaDia | null | undefined): string {
  if (!c) return '';
  const partes: string[] = [];
  const porNombre = new Map<string, { cantidad: number; series: string[] }>();
  for (const i of c.items) {
    const e = porNombre.get(i.nombre) ?? { cantidad: 0, series: [] };
    e.cantidad += i.cantidad;
    if (i.serie?.trim()) e.series.push(i.serie.trim());
    porNombre.set(i.nombre, e);
  }
  for (const [nombre, e] of porNombre) partes.push(`${e.cantidad}× ${nombre}${e.series.length ? ` (${e.series.join(', ')})` : ''}`);
  for (const m of c.materiales) partes.push(`${m.cantidad}× ${m.nombre}`);
  return partes.length ? partes.join('; ') : c.sinCarga ? 'No lleva nada' : 'Remito vacío';
}
