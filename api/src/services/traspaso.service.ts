import { nanoid } from 'nanoid';
import { siguienteNumero } from '../models/Contador.js';
import { FirmaTransferenciaModel } from '../models/FirmaTransferencia.js';
import { TraspasoModel } from '../models/Traspaso.js';
import { motivoSeriesRepetidas, seriesRepetidas, type CargaDia } from './preparacion.js';
import { DESTINO_EQUIPOS_TEXTO, equiposSinSerie, motivoProblemasDeStock, ubicacionDeContraparte, type ContraparteTraspaso } from './stockRemito.js';
import { moverStockPorRemito, recibirStockPorRecibo, revisarStockDeRecibo, revisarStockDeRemito } from './stockRemito.service.js';
import { formatoNumeroRecibo, formatoNumeroRemito, VINCULO, type RemitoPdfData } from './remitoPdf.js';

// Remitos libres y recibos del depósito (ver models/Traspaso.ts). Borrador → "pedir firma" (link/QR) → firmado: recién ahí se mueve el stock.
// Este archivo no depende de Odoo.
const VIGENCIA_MS = 12 * 3_600_000;
const TIPO_CONTRAPARTE = { tecnico: 'Técnico', cliente: 'Cliente', laboratorio: 'Laboratorio' } as const;

export type TipoTraspaso = 'remito' | 'recibo';
type Vinculo = 'tecnico' | 'cliente' | 'laboratorio' | 'otro';
type Usuario = { id: unknown; nombre: string };

export interface TraspasoEntrada {
  contraparte: ContraparteTraspaso;
  destinoEquipos: 'deposito' | 'laboratorio';
  carga: CargaDia;
  notas: string;
}

const cargaDe = (doc: unknown): CargaDia => {
  const d = (doc ?? {}) as { sinCarga?: boolean; items?: CargaDia['items']; materiales?: CargaDia['materiales'] };
  return { sinCarga: !!d.sinCarga, items: d.items ?? [], materiales: d.materiales ?? [] };
};

const formatoNumero = (tipo: string, n: number) => (tipo === 'recibo' ? formatoNumeroRecibo(n) : formatoNumeroRemito(n));
const fechaAr = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(d);

// Lo que hay que corregir para guardar el borrador (null = está bien).
async function problemaDelBorrador(tipo: TipoTraspaso, e: TraspasoEntrada, id?: string): Promise<string | null> {
  if (e.contraparte.tipo === 'tecnico' && !e.contraparte.tecnicoOdooId) return 'Elegí el técnico de la lista.';
  if (e.carga.items.length === 0 && e.carga.materiales.length === 0) return tipo === 'remito' ? 'Cargá lo que se entrega.' : 'Cargá lo que se recibe.';
  const repetidas = seriesRepetidas(e.carga);
  if (repetidas.length > 0) return motivoSeriesRepetidas(repetidas);
  const problemas = tipo === 'remito' ? await revisarStockDeRemito(e.carga, { traspasoId: id }) : await revisarStockDeRecibo(e.carga);
  return problemas.length > 0 ? motivoProblemasDeStock(problemas) : null;
}

export async function crearTraspaso(tipo: TipoTraspaso, e: TraspasoEntrada, u: Usuario): Promise<{ ok: true; id: string } | { ok: false; motivo: string }> {
  const problema = await problemaDelBorrador(tipo, e);
  if (problema) return { ok: false, motivo: problema };
  const t = await TraspasoModel.create({ tipo, contraparte: e.contraparte, destinoEquipos: tipo === 'recibo' ? e.destinoEquipos : 'deposito', carga: e.carga, notas: e.notas, creadoPor: u.id as never, creadoPorNombre: u.nombre });
  return { ok: true, id: String(t._id) };
}

// Cambia un borrador. Los links de firma que ya se habían pedido se anulan (lo que se firma tiene que ser lo que se ve).
export async function actualizarTraspaso(id: string, e: TraspasoEntrada): Promise<{ ok: true } | { ok: false; motivo: string; status: number }> {
  const t = await TraspasoModel.findById(id);
  if (!t) return { ok: false, motivo: 'No se encontró el documento.', status: 404 };
  if (t.estado === 'firmado') return { ok: false, motivo: 'Ya está firmado y cerrado: no se puede modificar.', status: 409 };
  const problema = await problemaDelBorrador(t.tipo, e, id);
  if (problema) return { ok: false, motivo: problema, status: 409 };
  t.contraparte = e.contraparte as never;
  if (t.tipo === 'recibo') t.destinoEquipos = e.destinoEquipos;
  t.carga = e.carga;
  t.notas = e.notas;
  t.markModified('carga');
  await t.save();
  await FirmaTransferenciaModel.deleteMany({ 'traspaso.id': id, firma: null });
  return { ok: true };
}

// Un borrador sin firmar se puede descartar; lo firmado queda para siempre.
export async function descartarTraspaso(id: string): Promise<{ ok: true } | { ok: false; motivo: string; status: number }> {
  const r = await TraspasoModel.deleteOne({ _id: id, estado: 'borrador' });
  if (r.deletedCount === 0) return { ok: false, motivo: 'Solo se puede descartar un borrador sin firmar.', status: 409 };
  await FirmaTransferenciaModel.deleteMany({ 'traspaso.id': id, firma: null });
  return { ok: true };
}

export interface FiltroTraspasos {
  tipo?: TipoTraspaso;
  estado?: 'borrador' | 'firmado';
  q?: string;
  limite?: number;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function listarTraspasos(f: FiltroTraspasos) {
  const filtro: Record<string, unknown> = {};
  if (f.tipo) filtro.tipo = f.tipo;
  if (f.estado) filtro.estado = f.estado;
  const filas = await TraspasoModel.find(filtro, { firma: 0 })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(f.limite ?? 100, 1), 300))
    .lean();
  const q = sinAcentos((f.q ?? '').trim());
  const items = filas
    .map((t) => {
      const carga = cargaDe(t.carga);
      return {
        id: String(t._id),
        tipo: t.tipo as TipoTraspaso,
        estado: t.estado as 'borrador' | 'firmado',
        numero: t.numero != null ? formatoNumero(t.tipo, t.numero) : null,
        contraparte: { tipo: t.contraparte.tipo, tecnicoOdooId: t.contraparte.tecnicoOdooId ?? null, nombre: t.contraparte.nombre },
        destinoEquipos: t.destinoEquipos,
        carga,
        notas: t.notas ?? '',
        creadoPorNombre: t.creadoPorNombre ?? '',
        creadoAt: (t.createdAt as Date).toISOString(),
        firmado: t.estado === 'firmado' ? { nombre: t.firmanteNombre ?? '', vinculo: (t.firmanteVinculo ?? 'otro') as Vinculo, at: (t.firmedAt as Date).toISOString() } : null,
        stockActualizado: t.stockErrores?.length ? false : t.stockMovidoAt ? true : null,
        stockErrores: t.stockErrores ?? [],
      };
    })
    .filter((t) => {
      if (!q) return true;
      const texto = [t.numero ?? '', t.contraparte.nombre, t.notas, ...t.carga.items.flatMap((i) => [i.nombre, i.serie ?? '']), ...t.carga.materiales.map((m) => m.nombre)].join(' ');
      return sinAcentos(texto).includes(q);
    });
  return { traspasos: items };
}

// Pide la firma de la contraparte (link/QR): el remito lo firma quien recibe; el recibo, quien entrega.
export async function pedirFirmaTraspaso(id: string, u: Usuario): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; motivo: string; status: number }> {
  const t = await TraspasoModel.findById(id);
  if (!t) return { ok: false, motivo: 'No se encontró el documento.', status: 404 };
  if (t.estado === 'firmado') return { ok: false, motivo: 'Ya está firmado y cerrado.', status: 409 };
  const carga = cargaDe(t.carga);
  const entrada: TraspasoEntrada = { contraparte: t.contraparte as never, destinoEquipos: t.destinoEquipos, carga, notas: t.notas ?? '' };
  const problema = await problemaDelBorrador(t.tipo, entrada, id);
  if (problema) return { ok: false, motivo: problema, status: 409 };
  const sinSerie = equiposSinSerie(carga);
  if (sinSerie.length > 0) return { ok: false, motivo: `Falta el N° de serie de ${sinSerie.length} ${sinSerie.length === 1 ? 'equipo' : 'equipos'} (${[...new Set(sinSerie)].join(', ')}): cargalos antes de pedir la firma.`, status: 409 };
  const por = new Map<string, { nombre: string; cantidad: number; series: string[] }>();
  for (const i of carga.items) {
    const l = por.get(i.nombre) ?? { nombre: i.nombre, cantidad: 0, series: [] };
    l.cantidad += i.cantidad;
    if (i.serie?.trim()) l.series.push(i.serie.trim());
    por.set(i.nombre, l);
  }
  for (const m of carga.materiales) {
    const l = por.get(m.nombre) ?? { nombre: m.nombre, cantidad: 0, series: [] };
    l.cantidad += m.cantidad;
    por.set(m.nombre, l);
  }
  // Un solo link vivo por documento.
  await FirmaTransferenciaModel.deleteMany({ 'traspaso.id': id, firma: null });
  const pedido = await FirmaTransferenciaModel.create({
    token: nanoid(32),
    transferenciaId: `${t.tipo}:${id}`,
    tecnicoNombre: t.contraparte.nombre,
    sentido: t.tipo === 'remito' ? 'a_tecnico' : 'a_deposito',
    lineas: [...por.values()],
    traspaso: { id, tipo: t.tipo },
    entregaNombre: u.nombre,
    creadaPor: u.id as never,
    expiresAt: new Date(Date.now() + VIGENCIA_MS),
  });
  return { ok: true, token: pedido.token, expiresAt: pedido.expiresAt };
}

export class TraspasoFirmaError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Cierra el traspaso con la firma y mueve el stock. Si algo del stock no se pudo mover, queda anotado en el documento (el documento igual queda
// cerrado). Falla si ya estaba firmado o si el stock ya no permite el movimiento (otra baja, otro remito).
export async function cerrarTraspasoConFirma(
  pedido: { traspaso?: { id?: string | null } | null; creadaPor: unknown; entregaNombre?: string | null },
  f: { firma: string; recibeNombre?: string; recibeVinculo?: Vinculo; ip?: string; userAgent?: string },
): Promise<void> {
  const id = pedido.traspaso?.id;
  if (!id) return;
  if (!f.recibeNombre?.trim() || !f.recibeVinculo) throw new TraspasoFirmaError(400, 'Indicá quién firma (nombre y si es técnico, cliente o laboratorio).');
  const t = await TraspasoModel.findById(id);
  if (!t) throw new TraspasoFirmaError(404, 'El documento ya no existe.');
  if (t.estado === 'firmado') throw new TraspasoFirmaError(409, 'Este documento ya fue firmado.');
  const carga = cargaDe(t.carga);
  const problema = await problemaDelBorrador(t.tipo, { contraparte: t.contraparte as never, destinoEquipos: t.destinoEquipos, carga, notas: t.notas ?? '' }, id);
  if (problema) throw new TraspasoFirmaError(409, problema);
  const numero = await siguienteNumero(t.tipo);
  const cerrado = await TraspasoModel.findOneAndUpdate(
    { _id: id, estado: 'borrador' },
    { $set: { estado: 'firmado', numero, firmanteNombre: f.recibeNombre.trim(), firmanteVinculo: f.recibeVinculo, firma: f.firma, firmedAt: new Date(), firmaIp: f.ip ?? '', firmaUserAgent: (f.userAgent ?? '').slice(0, 300) } },
    { returnDocument: 'after' },
  );
  if (!cerrado) throw new TraspasoFirmaError(409, 'Este documento ya fue firmado.');

  const referencia = formatoNumero(t.tipo, numero);
  const ubicacion = ubicacionDeContraparte(t.contraparte as never);
  const usuario = { usuarioId: pedido.creadaPor, usuarioNombre: pedido.entregaNombre ?? t.creadoPorNombre ?? '' };
  try {
    const { errores } =
      t.tipo === 'remito'
        ? await moverStockPorRemito({ carga, receptor: ubicacion, referencia, ...usuario })
        : await recibirStockPorRecibo({ carga, origen: ubicacion, destino: t.destinoEquipos, referencia, ...usuario });
    await TraspasoModel.updateOne({ _id: id }, { $set: errores.length ? { stockErrores: errores } : { stockMovidoAt: new Date() } });
  } catch (err) {
    console.error('TRASPASO_STOCK_FALLO', id, err);
    await TraspasoModel.updateOne({ _id: id }, { $set: { stockErrores: ['No se pudo actualizar el stock: revisar a mano'] } });
  }
}

// La imagen de la firma (se pide aparte para no cargarla en cada listado).
export async function firmaDeTraspaso(id: string): Promise<string | null> {
  const t = await TraspasoModel.findById(id, { firma: 1 }).lean();
  return t?.firma ?? null;
}

// Datos para el PDF: el remito libre lo firma quien recibe; el recibo, quien entrega.
export async function datosTraspasoParaPdf(id: string): Promise<RemitoPdfData | null> {
  const t = await TraspasoModel.findById(id).lean();
  if (!t) return null;
  const firmado = t.estado === 'firmado' && !!t.firma;
  const vinculo = t.firmanteVinculo ?? '';
  const quienFirmo = firmado ? `${t.firmanteNombre} (${VINCULO[vinculo] ?? vinculo})` : '';
  const contraparte = `${t.contraparte.nombre} (${TIPO_CONTRAPARTE[t.contraparte.tipo]})`;
  const carga = cargaDe(t.carga);
  const hayEquipos = carga.items.some((i) => (i.categoria === 'equipo' || i.categoria === 'pantalla') && i.serie?.trim());
  const extra: { k: string; v: string }[] = [];
  if (t.tipo === 'recibo' && hayEquipos) extra.push({ k: 'Equipos a', v: DESTINO_EQUIPOS_TEXTO[t.destinoEquipos] });
  if (t.notas) extra.push({ k: 'Notas', v: t.notas });
  const esRemito = t.tipo === 'remito';
  return {
    numero: t.numero != null ? formatoNumero(t.tipo, t.numero) : null,
    fechaRemito: fechaAr((t.firmedAt as Date | undefined) ?? (t.createdAt as Date)),
    titulo: esRemito ? 'Remito de entrega' : 'Recibo de devolución',
    entrega: esRemito ? (t.creadoPorNombre ?? '') : firmado ? quienFirmo : `${contraparte} — pendiente de firma`,
    recibe: esRemito ? (firmado ? quienFirmo : `${contraparte} — pendiente de firma`) : (t.creadoPorNombre ?? ''),
    firmaDe: esRemito ? 'recibe' : 'entrega',
    firmante: firmado ? (t.firmanteNombre ?? null) : null,
    vinculo: firmado ? vinculo : null,
    firmadoAt: (t.firmedAt as Date | undefined) ?? null,
    firmaDataUrl: firmado ? (t.firma ?? null) : null,
    extra,
    carga,
  };
}

