import { nanoid } from 'nanoid';
import { FirmaTransferenciaModel } from '../models/FirmaTransferencia.js';
import { PreparacionCargaModel } from '../models/PreparacionCarga.js';
import { PreparacionHistorialModel } from '../models/PreparacionHistorial.js';
import { RemitoFirmadoModel } from '../models/RemitoFirmado.js';
import { siguienteNumero } from '../models/Contador.js';
import { cargaIgual, motivoSeriesRepetidas, resumenCarga, seriesRepetidas, type CargaDia } from './preparacion.js';
import { formatoNumeroRemito, VINCULO, type RemitoPdfData } from './remitoPdf.js';
import { equiposSinSerie, motivoProblemasDeStock, receptorDeVinculo } from './stockRemito.js';
import { moverStockPorRemito, revisarStockDeRemito } from './stockRemito.service.js';
import { motivoFirmado } from './preparacion.service.js';

// Firma de un remito del depósito por quien lo recibe, desde su celular (link o QR). El pedido reutiliza FirmaTransferencia (la
// página pública /firmar/:token); al firmar, el remito queda cerrado en RemitoFirmado. Este archivo no depende de Odoo.
const VIGENCIA_MS = 12 * 3_600_000;

export type VinculoRecibe = 'tecnico' | 'cliente' | 'laboratorio' | 'otro';

// Lo que se le muestra a quien firma: cada equipo con sus series y lo demás por cantidad.
function lineasDe(c: CargaDia): { nombre: string; cantidad: number; series: string[] }[] {
  const por = new Map<string, { nombre: string; cantidad: number; series: string[] }>();
  for (const i of c.items) {
    const l = por.get(i.nombre) ?? { nombre: i.nombre, cantidad: 0, series: [] };
    l.cantidad += i.cantidad;
    if (i.serie?.trim()) l.series.push(i.serie.trim());
    por.set(i.nombre, l);
  }
  for (const m of c.materiales) {
    const l = por.get(m.nombre) ?? { nombre: m.nombre, cantidad: 0, series: [] };
    l.cantidad += m.cantidad;
    por.set(m.nombre, l);
  }
  return [...por.values()];
}

const cargaDe = (doc: unknown): CargaDia => {
  const d = doc as { sinCarga?: boolean; items?: CargaDia['items']; materiales?: CargaDia['materiales'] };
  return { sinCarga: !!d.sinCarga, items: d.items ?? [], materiales: d.materiales ?? [] };
};

// Guarda y cierra el remito: se pide la firma de quien lo recibe. Solo un remito guardado (borrador) con algo para firmar.
export async function pedirFirmaRemito(p: {
  fecha: string;
  tecnicoId: number;
  usuarioId: unknown;
  usuarioNombre: string;
}): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; motivo: string }> {
  if (await RemitoFirmadoModel.exists({ fecha: p.fecha, tecnicoOdooId: p.tecnicoId })) return { ok: false, motivo: motivoFirmado };
  const guardado = await PreparacionCargaModel.findOne({ fecha: p.fecha, tecnicoOdooId: p.tecnicoId }).lean();
  if (!guardado) return { ok: false, motivo: 'Guardá el remito antes de pedir la firma.' };
  const carga = cargaDe(guardado);
  const repetidas = seriesRepetidas(carga);
  if (repetidas.length > 0) return { ok: false, motivo: motivoSeriesRepetidas(repetidas) };
  // Para firmar, cada equipo tiene que tener su N° de serie (es lo que sale del depósito) y todo tiene que estar en el stock.
  const sinSerie = equiposSinSerie(carga);
  if (sinSerie.length > 0) return { ok: false, motivo: `Falta el N° de serie de ${sinSerie.length} ${sinSerie.length === 1 ? 'equipo' : 'equipos'} (${[...new Set(sinSerie)].join(', ')}): cargalos antes de cerrar el remito.` };
  const problemasStock = await revisarStockDeRemito(carga, { fecha: p.fecha, tecnicoId: p.tecnicoId });
  if (problemasStock.length > 0) return { ok: false, motivo: motivoProblemasDeStock(problemasStock) };
  const lineas = lineasDe(carga);
  if (lineas.length === 0) return { ok: false, motivo: 'El remito no lleva nada: no hay qué firmar.' };
  // Un solo link vivo por remito: los pedidos anteriores sin firmar se anulan (si no, un link viejo reenviado seguiría sirviendo).
  await FirmaTransferenciaModel.deleteMany({ 'remito.fecha': p.fecha, 'remito.tecnicoId': p.tecnicoId, firma: null });
  const ultimo = await PreparacionHistorialModel.findOne({ fecha: p.fecha, tecnicoOdooId: p.tecnicoId }).sort({ createdAt: -1 }).lean();
  const pedido = await FirmaTransferenciaModel.create({
    token: nanoid(32),
    transferenciaId: `remito:${p.fecha}:${p.tecnicoId}`,
    tecnicoNombre: ultimo?.tecnicoNombre || `Técnico #${p.tecnicoId}`,
    sentido: 'a_tecnico',
    lineas,
    remito: { fecha: p.fecha, tecnicoId: p.tecnicoId, carga },
    entregaNombre: p.usuarioNombre,
    creadaPor: p.usuarioId as never,
    expiresAt: new Date(Date.now() + VIGENCIA_MS),
  });
  return { ok: true, token: pedido.token, expiresAt: pedido.expiresAt };
}

export class RemitoFirmaError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Cierra el remito con la firma. Falla si el remito cambió después de pedir la firma (lo firmado tiene que ser lo mismo que se ve)
// o si ya estaba firmado.
export async function cerrarRemitoConFirma(pedido: {
  remito?: { fecha?: string | null; tecnicoId?: number | null; carga?: unknown } | null;
  tecnicoNombre: string;
  entregaNombre?: string | null;
  creadaPor: unknown;
}, f: { firma: string; recibeNombre?: string; recibeVinculo?: VinculoRecibe; ip?: string; userAgent?: string }): Promise<void> {
  const r = pedido.remito;
  if (!r?.fecha || r.tecnicoId == null) return;
  if (!f.recibeNombre?.trim() || !f.recibeVinculo) throw new RemitoFirmaError(400, 'Indicá quién recibe (nombre y si es técnico, cliente o laboratorio).');
  const actual = await PreparacionCargaModel.findOne({ fecha: r.fecha, tecnicoOdooId: r.tecnicoId }).lean();
  if (!actual || !cargaIgual(cargaDe(actual), cargaDe(r.carga))) {
    throw new RemitoFirmaError(409, 'El remito cambió después de pedir la firma. Pedí una firma nueva desde el panel.');
  }
  const carga = cargaDe(actual);
  // El stock puede haber cambiado desde que se pidió la firma (una baja, otro remito): se vuelve a revisar antes de cerrar.
  const problemasStock = await revisarStockDeRemito(cargaDe(actual), { fecha: r.fecha, tecnicoId: r.tecnicoId });
  if (problemasStock.length > 0) throw new RemitoFirmaError(409, motivoProblemasDeStock(problemasStock));
  // Lo firmado no puede tener series repetidas (por si el remito se guardó antes de que se controlara).
  const repetidas = seriesRepetidas(carga);
  if (repetidas.length > 0) throw new RemitoFirmaError(409, motivoSeriesRepetidas(repetidas));
  let creado;
  try {
    creado = await RemitoFirmadoModel.create({
      numero: await siguienteNumero('remito'),
      fecha: r.fecha,
      tecnicoOdooId: r.tecnicoId,
      tecnicoNombre: pedido.tecnicoNombre,
      carga,
      resumen: resumenCarga(carga),
      entregaPor: pedido.creadaPor as never,
      entregaNombre: pedido.entregaNombre ?? '',
      recibeNombre: f.recibeNombre.trim(),
      recibeVinculo: f.recibeVinculo,
      firma: f.firma,
      firmedAt: new Date(),
      firmaIp: f.ip ?? '',
      firmaUserAgent: (f.userAgent ?? '').slice(0, 300),
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new RemitoFirmaError(409, motivoFirmado);
    throw err;
  }
  // El remito firmado es el que mueve el stock: equipos por serie (depósito → quien recibe) y sensores y módulos por cantidad. Si algo no se
  // pudo mover queda anotado en el remito (stockErrores) para revisarlo; el remito igual queda cerrado.
  try {
    const { errores } = await moverStockPorRemito({
      carga,
      receptor: receptorDeVinculo(f.recibeVinculo, { tecnicoId: r.tecnicoId, tecnicoNombre: pedido.tecnicoNombre, recibeNombre: f.recibeNombre.trim() }),
      referencia: formatoNumeroRemito(creado.numero ?? 0),
      usuarioId: pedido.creadaPor,
      usuarioNombre: pedido.entregaNombre ?? '',
    });
    await RemitoFirmadoModel.updateOne({ _id: creado._id }, { $set: errores.length ? { stockErrores: errores } : { stockMovidoAt: new Date() } });
  } catch (err) {
    console.error('REMITO_STOCK_FALLO', r.fecha, r.tecnicoId, err);
    await RemitoFirmadoModel.updateOne({ _id: creado._id }, { $set: { stockErrores: ['No se pudo actualizar el stock: revisar a mano'] } });
  }
  await PreparacionHistorialModel.create({
    fecha: r.fecha,
    tecnicoOdooId: r.tecnicoId,
    tecnicoNombre: pedido.tecnicoNombre,
    tipo: 'firmado',
    motivo: `Firmó ${f.recibeNombre.trim()} (${f.recibeVinculo})`,
    por: pedido.creadaPor as never,
    porNombre: pedido.entregaNombre ?? '',
    carga,
    resumen: resumenCarga(carga),
  });
}

// La imagen de la firma de un remito firmado (se pide aparte para no cargarla en cada listado).
export async function firmaDeRemito(fecha: string, tecnicoId: number): Promise<string | null> {
  const f = await RemitoFirmadoModel.findOne({ fecha, tecnicoOdooId: tecnicoId }).select('firma').lean();
  return f?.firma ?? null;
}

// Datos para el PDF del remito: el firmado (con su firma y N°) o, si todavía es borrador, lo último que se guardó.
export async function datosRemitoParaPdf(fecha: string, tecnicoId: number): Promise<RemitoPdfData | null> {
  const f = await RemitoFirmadoModel.findOne({ fecha, tecnicoOdooId: tecnicoId }).lean();
  if (f) {
    return {
      numero: f.numero != null ? formatoNumeroRemito(f.numero) : null,
      fechaRemito: f.fecha,
      entrega: f.entregaNombre ?? '',
      recibe: `${f.recibeNombre} (${VINCULO[f.recibeVinculo] ?? f.recibeVinculo})`,
      firmante: f.recibeNombre,
      vinculo: f.recibeVinculo,
      firmadoAt: f.firmedAt,
      firmaDataUrl: f.firma,
      carga: cargaDe(f.carga),
    };
  }
  const ultimo = await PreparacionHistorialModel.findOne({ fecha, tecnicoOdooId: tecnicoId, tipo: 'remito' }).sort({ createdAt: -1 }).lean();
  if (!ultimo?.carga) return null;
  return {
    numero: null,
    fechaRemito: fecha,
    entrega: ultimo.porNombre ?? '',
    recibe: 'Pendiente de firma',
    carga: cargaDe(ultimo.carga),
  };
}
