import { executeKw } from '../config/odoo.js';
import { PreparacionCargaModel } from '../models/PreparacionCarga.js';
import { PreparacionHistorialModel } from '../models/PreparacionHistorial.js';
import { PreparacionTecnicoModel } from '../models/PreparacionTecnico.js';
import { RemitoFirmadoModel } from '../models/RemitoFirmado.js';
import { arDateToOdooUtc, listCalendarTasks, nombresDeUsuarios } from './calendarTask.service.js';
import { withTimeout } from './odooErrors.js';
import { armarPreparacion, cargaIgual, editableHasta, motivoSeriesRepetidas, puedeEditarDia, resumenCarga, seriesRepetidas, type CargaDia, type TecnicoDia } from './preparacion.js';
import { formatoNumeroRemito } from './remitoPdf.js';
import { motivoProblemasDeStock } from './stockRemito.js';
import { revisarStockDeRemito } from './stockRemito.service.js';

// Preparación del depósito (ver preparacion.ts). Lee la agenda de coordinación de TODOS los técnicos en un rango de días y la
// cachea poco tiempo: cada pedido a Odoo recorre tareas, subtareas, productos y tickets, y Odoo tiene límite de pedidos.
const TTL_MS = 2 * 60_000;
// Pasado el TTL y hasta este límite, se responde enseguida con lo guardado y Odoo se vuelve a leer por atrás (stale-while-revalidate):
// quien entra a Preparación no espera a Odoo salvo la primera vez o si pasó mucho tiempo.
const VIGENCIA_MAX_MS = 30 * 60_000;
// "Actualizar" no puede saltear el caché más seguido que esto (evita ráfagas contra Odoo).
const MIN_REFRESCO_MS = 20_000;

const cache = new Map<string, { at: number; dias: TecnicoDia[] }>();
// Lecturas a Odoo en curso por rango: pedidos simultáneos comparten la misma en vez de repetirla.
const enCurso = new Map<string, Promise<{ at: number; dias: TecnicoDia[] }>>();

export interface TecnicoDiaConMarca extends TecnicoDia {
  preparado: { por: string; at: string } | null;
  // Se marcó preparado, pero después coordinación cambió lo que hay que llevar.
  cambioDesdePreparado: boolean;
  // Lo que el depósito cargó a mano para este técnico y día (null = todavía nada).
  carga: (CargaDia & { por: string; at: string }) | null;
  // Hasta cuándo se puede editar el remito de este día (ver editableHasta) y si todavía se puede. Pasado ese momento queda como historial.
  // También queda en false cuando el remito está firmado (cerrado).
  editable: boolean;
  editableHasta: string;
  // Remito firmado y cerrado por quien lo recibió; null = borrador (o sin remito).
  firmado: DatosFirma | null;
  // Cada vez que se guardó el remito o se marcó / quitó "preparado" (lo más nuevo primero).
  historial: EventoHistorial[];
}

// Quién entregó (guardó y cerró), quién recibió y firmó, y cuándo. La imagen de la firma se pide aparte.
export interface DatosFirma {
  // 'R-000001'; null en remitos firmados antes de que existiera la numeración.
  numero: string | null;
  entrega: string;
  recibe: string;
  vinculo: 'tecnico' | 'cliente' | 'laboratorio' | 'otro';
  at: string;
  // true = el stock ya se movió con este remito; false = quedó algo sin mover (revisar); null = remito anterior al control de stock.
  stockActualizado: boolean | null;
}

export const motivoFirmado = 'Este remito ya está firmado y cerrado: no se puede modificar.';

type FirmadoFila = { stockMovidoAt?: Date | null; stockErrores?: string[] | null; numero?: number | null; fecha: string; tecnicoOdooId: number; entregaNombre?: string | null; recibeNombre: string; recibeVinculo: string; firmedAt: Date };
const datosFirma = (f: FirmadoFila): DatosFirma => ({ numero: f.numero != null ? formatoNumeroRemito(f.numero) : null, entrega: f.entregaNombre ?? '', recibe: f.recibeNombre, vinculo: f.recibeVinculo as DatosFirma['vinculo'], at: f.firmedAt.toISOString(), stockActualizado: f.stockErrores?.length ? false : f.stockMovidoAt ? true : null });

export interface EventoHistorial {
  tipo: 'remito' | 'preparado' | 'marca_quitada' | 'firmado';
  por: string;
  at: string;
  motivo: string;
  resumen: string;
  // El remito tal como quedó (solo en 'remito' y 'preparado').
  carga: CargaDia | null;
}

// Último día en que todavía se puede editar el remito de `fecha`, como 'DD/MM' (para decirlo en un mensaje).
function ultimoDiaEditable(fecha: string): string {
  const [, m, d] = new Date(editableHasta(fecha).getTime() - 3 * 3_600_000 - 1).toISOString().slice(0, 10).split('-');
  return `${d}/${m}`;
}

const motivoCerrado = (fecha: string) =>
  `Ya pasó el plazo para editar el remito de este día (se podía hasta el ${ultimoDiaEditable(fecha)}). Queda como historial.`;

// Cuántos asientos de historial se devuelven por técnico y día en la pantalla (el resto se ve en el historial completo).
const HISTORIAL_POR_DIA = 30;

function eventoDe(h: { tipo: string; porNombre?: string | null; createdAt?: Date; motivo?: string | null; resumen?: string | null; carga?: unknown }): EventoHistorial {
  return {
    tipo: h.tipo as EventoHistorial['tipo'],
    por: h.porNombre ?? '',
    at: (h.createdAt ?? new Date()).toISOString(),
    motivo: h.motivo ?? '',
    resumen: h.resumen ?? '',
    carga: (h.carga as CargaDia | null | undefined) ?? null,
  };
}

async function anotar(a: {
  fecha: string;
  tecnicoId: number;
  tecnicoNombre: string;
  tipo: EventoHistorial['tipo'];
  motivo?: string;
  usuarioId: unknown;
  usuarioNombre: string;
  carga?: CargaDia | null;
}): Promise<void> {
  await PreparacionHistorialModel.create({
    fecha: a.fecha,
    tecnicoOdooId: a.tecnicoId,
    tecnicoNombre: a.tecnicoNombre,
    tipo: a.tipo,
    motivo: a.motivo ?? '',
    por: a.usuarioId as never,
    porNombre: a.usuarioNombre,
    carga: a.carga ?? null,
    resumen: a.carga ? resumenCarga(a.carga) : '',
  });
}

export interface RespuestaPreparacion {
  dias: TecnicoDiaConMarca[];
  generado: string;
  // Cuándo se leyó Odoo por última vez (puede ser anterior a `generado` si se respondió desde el caché).
  odooAt: string;
}

// Responsable de cada ticket (helpdesk.ticket.user_id). Best-effort: sin esto la pantalla sigue, solo sin ese dato.
async function asignadosDeTickets(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const rows = (await withTimeout(
        executeKw('helpdesk.ticket', 'read', [ids.slice(i, i + 200)], { fields: ['user_id'] }),
        'preparacion:tickets',
      )) as Array<{ id: number; user_id: [number, string] | false }>;
      for (const r of rows) if (r.user_id) out.set(r.id, r.user_id[1]);
    }
  } catch (err) {
    console.error('PREPARACION_TICKETS_FAILED', err);
  }
  return out;
}

async function construir(desde: string, hasta: string): Promise<TecnicoDia[]> {
  const tareas = await listCalendarTasks({ from: arDateToOdooUtc(desde), to: arDateToOdooUtc(hasta, true) });
  const idsUsuarios = new Set<number>();
  for (const t of tareas) {
    if (t.technicianId) idsUsuarios.add(t.technicianId);
    for (const s of t.subtasks) for (const id of s.technicianIds) idsUsuarios.add(id);
  }
  const ticketIds = [...new Set(tareas.map((t) => t.ticketOdoo?.id).filter((x): x is number => typeof x === 'number'))];
  const [nombres, asignadoDeTicket] = await Promise.all([nombresDeUsuarios([...idsUsuarios]), asignadosDeTickets(ticketIds)]);
  return armarPreparacion(tareas, { nombres, asignadoDeTicket });
}

function leerOdoo(key: string, desde: string, hasta: string): Promise<{ at: number; dias: TecnicoDia[] }> {
  const previa = enCurso.get(key);
  if (previa) return previa;
  const p = construir(desde, hasta)
    .then((nuevos) => {
      const entrada = { at: Date.now(), dias: nuevos };
      cache.set(key, entrada);
      return entrada;
    })
    .finally(() => enCurso.delete(key));
  enCurso.set(key, p);
  return p;
}

async function diasConHora(desde: string, hasta: string, forzar: boolean): Promise<{ at: number; dias: TecnicoDia[] }> {
  const key = `${desde}|${hasta}`;
  const c = cache.get(key);
  const edad = c ? Date.now() - c.at : Infinity;
  if (c && edad < (forzar ? MIN_REFRESCO_MS : TTL_MS)) return c;
  // Vencido pero no tanto: se responde con lo guardado y se renueva por atrás (si Odoo falla, se sigue con lo guardado).
  if (c && !forzar && edad < VIGENCIA_MAX_MS) {
    leerOdoo(key, desde, hasta).catch((err) => console.error('PREPARACION_REFRESCO_FALLO', err));
    return c;
  }
  return leerOdoo(key, desde, hasta);
}

async function dias(desde: string, hasta: string, forzar: boolean): Promise<TecnicoDia[]> {
  return (await diasConHora(desde, hasta, forzar)).dias;
}

export async function obtenerPreparacion(desde: string, hasta: string, forzar = false): Promise<RespuestaPreparacion> {
  const { dias: base, at: odooAt } = await diasConHora(desde, hasta, forzar);
  const filtro = { fecha: { $gte: desde, $lte: hasta } };
  const [marcas, cargas, firmados, asientos] = await Promise.all([
    PreparacionTecnicoModel.find(filtro),
    PreparacionCargaModel.find(filtro),
    RemitoFirmadoModel.find(filtro).select('-firma -carga').lean(),
    PreparacionHistorialModel.find(filtro).sort({ createdAt: -1 }).limit(2000).lean(),
  ]);
  const porClave = new Map(marcas.map((m) => [`${m.fecha}|${m.tecnicoOdooId}`, m]));
  const cargaPorClave = new Map(cargas.map((c) => [`${c.fecha}|${c.tecnicoOdooId}`, c]));
  const firmadoPorClave = new Map(firmados.map((f) => [`${f.fecha}|${f.tecnicoOdooId}`, datosFirma(f as unknown as FirmadoFila)]));
  const historialPorClave = new Map<string, EventoHistorial[]>();
  for (const h of asientos) {
    const k = `${h.fecha}|${h.tecnicoOdooId}`;
    const lista = historialPorClave.get(k) ?? [];
    if (lista.length < HISTORIAL_POR_DIA) lista.push(eventoDe(h));
    historialPorClave.set(k, lista);
  }
  const ahoraMs = new Date();
  return {
    generado: new Date().toISOString(),
    odooAt: new Date(odooAt).toISOString(),
    dias: base.map((d) => {
      const clave = `${d.fecha}|${d.tecnicoId}`;
      const m = d.tecnicoId === null ? undefined : porClave.get(clave);
      const c = d.tecnicoId === null ? undefined : cargaPorClave.get(clave);
      return {
        ...d,
        preparado: m ? { por: m.preparadoPorNombre, at: m.preparadoAt.toISOString() } : null,
        cambioDesdePreparado: !!m && m.firma !== d.firma,
        carga: c
          ? {
              por: c.actualizadoPorNombre,
              at: (c as unknown as { updatedAt: Date }).updatedAt.toISOString(),
              sinCarga: c.sinCarga,
              items: c.items.map((i) => ({ categoria: i.categoria, codigo: i.codigo, nombre: i.nombre, cantidad: i.cantidad, serie: i.serie || undefined })),
              materiales: c.materiales.map((x) => ({ codigo: x.codigo, nombre: x.nombre, cantidad: x.cantidad })),
            }
          : null,
        firmado: firmadoPorClave.get(clave) ?? null,
        editable: puedeEditarDia(d.fecha, ahoraMs) && !firmadoPorClave.has(clave),
        editableHasta: editableHasta(d.fecha).toISOString(),
        historial: historialPorClave.get(clave) ?? [],
      };
    }),
  };
}

// Historial de remitos y marcas de un período, sin pasar por Odoo (sirve también para días que ya pasaron). Lo más nuevo primero.
export async function listarHistorial(p: { desde: string; hasta: string; tecnicoId?: number; limite?: number }): Promise<{ eventos: Array<EventoHistorial & { fecha: string; tecnicoId: number; tecnico: string }> }> {
  const filtro: Record<string, unknown> = { fecha: { $gte: p.desde, $lte: p.hasta } };
  if (p.tecnicoId) filtro.tecnicoOdooId = p.tecnicoId;
  const filas = await PreparacionHistorialModel.find(filtro)
    .sort({ createdAt: -1 })
    .limit(Math.min(p.limite ?? 500, 1000))
    .lean();
  return { eventos: filas.map((h) => ({ ...eventoDe(h), fecha: h.fecha, tecnicoId: h.tecnicoOdooId, tecnico: h.tecnicoNombre ?? '' })) };
}

// Guarda el remito del técnico (reemplaza el anterior). Solo se acepta si el técnico tiene algo para preparar ese día. Si el día estaba
// marcado "preparado", editar la carga quita la marca (hay que volver a marcarlo).
export async function guardarCarga(params: {
  fecha: string;
  tecnicoId: number;
  carga: CargaDia;
  usuarioId: unknown;
  usuarioNombre: string;
}): Promise<{ ok: true; marcaQuitada: boolean } | { ok: false; motivo: string }> {
  if (!puedeEditarDia(params.fecha)) return { ok: false, motivo: motivoCerrado(params.fecha) };
  if (await RemitoFirmadoModel.exists({ fecha: params.fecha, tecnicoOdooId: params.tecnicoId })) return { ok: false, motivo: motivoFirmado };
  const repetidas = seriesRepetidas(params.carga);
  if (repetidas.length > 0) return { ok: false, motivo: motivoSeriesRepetidas(repetidas) };
  const actuales = await dias(params.fecha, params.fecha, false);
  const dia = actuales.find((d) => d.fecha === params.fecha && d.tecnicoId === params.tecnicoId);
  if (!dia) return { ok: false, motivo: 'Ese técnico no tiene nada para preparar ese día.' };

  // Sin cambios no se guarda una versión nueva ni se quita la marca de preparado.
  const previa = await PreparacionCargaModel.findOne({ fecha: params.fecha, tecnicoOdooId: params.tecnicoId }).lean();
  if (previa && cargaIgual(previa as unknown as CargaDia, params.carga)) return { ok: true, marcaQuitada: false };

  // Cada serie tiene que estar en el depósito y libre (no figurar en el remito de otro técnico sin firmar): si no, no se guarda.
  const problemasStock = await revisarStockDeRemito(params.carga, { fecha: params.fecha, tecnicoId: params.tecnicoId });
  if (problemasStock.length > 0) return { ok: false, motivo: motivoProblemasDeStock(problemasStock) };

  const ahora = new Date();
  await PreparacionCargaModel.updateOne(
    { fecha: params.fecha, tecnicoOdooId: params.tecnicoId },
    {
      $set: {
        sinCarga: params.carga.sinCarga && params.carga.items.length === 0 && params.carga.materiales.length === 0,
        items: params.carga.items.map((i) => ({ ...i, serie: i.serie ?? '' })),
        materiales: params.carga.materiales,
        actualizadoPor: params.usuarioId,
        actualizadoPorNombre: params.usuarioNombre,
        expiresAt: new Date(ahora.getTime() + 60 * 86_400_000),
      },
    },
    { upsert: true },
  );
  // "Preparado" es una marca física (se armó lo que lleva el técnico), independiente del remito: guardar o editar el remito no la toca.
  const base = { fecha: params.fecha, tecnicoId: params.tecnicoId, tecnicoNombre: dia.tecnico, usuarioId: params.usuarioId, usuarioNombre: params.usuarioNombre };
  await anotar({ ...base, tipo: 'remito', carga: params.carga });
  return { ok: true, marcaQuitada: false };
}

// Marca o desmarca "preparado" para un técnico y día. La firma se calcula acá con lo que dice Odoo ahora (nunca la manda el
// panel), salteando el caché para que no quede guardada una firma vieja.
export async function marcarPreparado(params: {
  fecha: string;
  tecnicoId: number;
  preparado: boolean;
  usuarioId: unknown;
  usuarioNombre: string;
}): Promise<{ ok: true } | { ok: false; motivo: string }> {
  if (!puedeEditarDia(params.fecha)) return { ok: false, motivo: motivoCerrado(params.fecha) };
  if (!params.preparado) {
    const quitada = await PreparacionTecnicoModel.deleteOne({ fecha: params.fecha, tecnicoOdooId: params.tecnicoId });
    if (quitada.deletedCount > 0) {
      const nombre = (await nombresDeUsuarios([params.tecnicoId])).get(params.tecnicoId) ?? '';
      await anotar({ fecha: params.fecha, tecnicoId: params.tecnicoId, tecnicoNombre: nombre, tipo: 'marca_quitada', motivo: 'Se quitó la marca', usuarioId: params.usuarioId, usuarioNombre: params.usuarioNombre });
    }
    return { ok: true };
  }
  const actuales = await construir(params.fecha, params.fecha);
  cache.set(`${params.fecha}|${params.fecha}`, { at: Date.now(), dias: actuales });
  const dia = actuales.find((d) => d.fecha === params.fecha && d.tecnicoId === params.tecnicoId);
  if (!dia) return { ok: false, motivo: 'Ese técnico no tiene nada para preparar ese día.' };
  // "Preparado" no depende del remito: solo dice que lo que lleva el técnico ya se armó físicamente. Si hay remito cargado, el asiento
  // del historial guarda cómo estaba en ese momento.
  const c = await PreparacionCargaModel.findOne({ fecha: params.fecha, tecnicoOdooId: params.tecnicoId }).lean();
  const ahora = new Date();
  await PreparacionTecnicoModel.updateOne(
    { fecha: params.fecha, tecnicoOdooId: params.tecnicoId },
    {
      $set: {
        firma: dia.firma,
        preparadoPor: params.usuarioId,
        preparadoPorNombre: params.usuarioNombre,
        preparadoAt: ahora,
        expiresAt: new Date(ahora.getTime() + 60 * 86_400_000),
      },
    },
    { upsert: true },
  );
  await anotar({
    fecha: params.fecha,
    tecnicoId: params.tecnicoId,
    tecnicoNombre: dia.tecnico,
    tipo: 'preparado',
    usuarioId: params.usuarioId,
    usuarioNombre: params.usuarioNombre,
    carga: c ? { sinCarga: !!(c as { sinCarga?: boolean }).sinCarga, items: (c as unknown as CargaDia).items ?? [], materiales: (c as unknown as CargaDia).materiales ?? [] } : null,
  });
  return { ok: true };
}

export interface RemitoListado {
  fecha: string;
  tecnicoId: number;
  tecnico: string;
  // El remito tal como quedó la última vez que se guardó.
  carga: CargaDia;
  resumen: string;
  // Si hoy figura "preparado" (y quién y cuándo); null si se quitó la marca o nunca se marcó.
  preparado: { por: string; at: string } | null;
  // 'firmado' = cerrado por la firma de quien lo recibió; 'borrador' = guardado pero sin firmar (todavía se puede cambiar).
  estado: 'borrador' | 'firmado';
  firmado: DatosFirma | null;
  // Quién lo guardó por última vez (en un borrador) y quién lo entregó (en uno firmado: el que lo guardó y cerró).
  guardadoPor: string;
  ultimoCambio: { por: string; at: string };
  // Todas las versiones y marcas de ese día y técnico (lo más nuevo primero).
  versiones: EventoHistorial[];
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Remitos que se hicieron (uno por día y técnico, con lo que llevó), sin pasar por Odoo y sin vencimiento: sale del historial. `q` busca por N° de
// serie, nombre de lo que llevó o nombre del técnico.
export async function listarRemitos(p: { desde: string; hasta: string; tecnicoId?: number; q?: string }): Promise<{ remitos: RemitoListado[] }> {
  const filtro: Record<string, unknown> = { fecha: { $gte: p.desde, $lte: p.hasta } };
  if (p.tecnicoId) filtro.tecnicoOdooId = p.tecnicoId;
  const filas = await PreparacionHistorialModel.find(filtro).sort({ createdAt: 1 }).limit(5000).lean();
  const grupos = new Map<string, RemitoListado & { _tieneCarga: boolean }>();
  for (const h of filas) {
    const k = `${h.fecha}|${h.tecnicoOdooId}`;
    const g = grupos.get(k) ?? {
      fecha: h.fecha,
      tecnicoId: h.tecnicoOdooId,
      tecnico: h.tecnicoNombre ?? '',
      carga: { sinCarga: false, items: [], materiales: [] },
      resumen: '',
      preparado: null,
      estado: 'borrador' as const,
      firmado: null,
      guardadoPor: '',
      ultimoCambio: { por: '', at: '' },
      versiones: [],
      _tieneCarga: false,
    };
    const e = eventoDe(h);
    g.versiones.unshift(e);
    g.ultimoCambio = { por: e.por, at: e.at };
    if (h.tecnicoNombre) g.tecnico = h.tecnicoNombre;
    if (h.tipo === 'remito' && h.carga) {
      g.guardadoPor = e.por;
      g.carga = h.carga as CargaDia;
      g.resumen = h.resumen ?? '';
      g._tieneCarga = true;
    } else if (h.tipo === 'preparado') g.preparado = { por: e.por, at: e.at };
    else if (h.tipo === 'marca_quitada') g.preparado = null;
    grupos.set(k, g);
  }
  const firmados = await RemitoFirmadoModel.find(filtro).select('-firma -carga').lean();
  for (const f of firmados) {
    const g = grupos.get(`${f.fecha}|${f.tecnicoOdooId}`);
    if (g) {
      g.estado = 'firmado';
      g.firmado = datosFirma(f as unknown as FirmadoFila);
    }
  }
  const q = sinAcentos((p.q ?? '').trim());
  const remitos = [...grupos.values()]
    .filter((g) => g._tieneCarga)
    .filter((g) => {
      if (!q) return true;
      const texto = [g.tecnico, ...g.carga.items.flatMap((i) => [i.nombre, i.serie ?? '']), ...g.carga.materiales.map((m) => m.nombre)].join(' ');
      return sinAcentos(texto).includes(q);
    })
    .map(({ _tieneCarga: _t, ...r }) => r)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.tecnico.localeCompare(b.tecnico, 'es'));
  return { remitos };
}

