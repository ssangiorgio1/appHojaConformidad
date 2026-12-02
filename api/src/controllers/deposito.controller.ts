import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { OdooError } from '../services/odooErrors.js';
import { audit } from '../services/audit.service.js';
import { UsuarioModel } from '../models/Usuario.js';
import { cambiarEstadoLab, fijarMinimo, labADeposito, listarMinimos } from '../services/stockLaboratorio.service.js';
import { actualizarTraspaso, crearTraspaso, datosTraspasoParaPdf, descartarTraspaso, firmaDeTraspaso, listarTraspasos, pedirFirmaTraspaso } from '../services/traspaso.service.js';
import { datosRemitoParaPdf, firmaDeRemito, pedirFirmaRemito } from '../services/remitoFirma.service.js';
import { buildRemitoPdfBuffer } from '../services/pdf.service.js';
import { guardarCarga, listarHistorial, listarRemitos, marcarPreparado, obtenerPreparacion } from '../services/preparacion.service.js';
import { cargarEquipos, darDeBajaEquipo, fichaEquipo, listarEquipos, movimientosEquipos, resumenEquipos } from '../services/stockEquipos.service.js';
import { movimientosCantidad, registrarMovimientoCantidad, saldosCantidad } from '../services/stockCantidad.service.js';
import type { CrearTraspasoBody, TraspasoBody, TraspasosQuery, RemitosQuery, BajaEquipoBody, CantidadBody, CargaBody, CargarEquiposBody, HistorialQuery, PreparacionQuery, StockMovimientosQuery, StockSeriesQuery } from '../schemas/deposito.schema.js';

function toHttpError(err: unknown): HttpError {
  if (err instanceof OdooError) return new HttpError(err.code === 'AUTH_FAILED' ? 400 : 502, err.message);
  return new HttpError(502, 'Error inesperado hablando con Odoo.');
}

export const getPreparacion = asyncHandler(async (req: Request, res: Response) => {
  const { desde, hasta, forzar } = req.query as unknown as PreparacionQuery;
  try {
    res.json(await obtenerPreparacion(desde, hasta, forzar === '1'));
  } catch (err) {
    throw toHttpError(err);
  }
});

// Historial de remitos y marcas (lo que se fue preparando y entregando), también de días que ya pasaron.
export const getHistorialPreparacion = asyncHandler(async (req: Request, res: Response) => {
  const { desde, hasta, tecnicoId } = req.query as unknown as HistorialQuery;
  res.json(await listarHistorial({ desde, hasta, tecnicoId }));
});

export const putCarga = asyncHandler(async (req: Request, res: Response) => {
  const { fecha, tecnicoId } = req.params as unknown as { fecha: string; tecnicoId: number };
  const carga = req.body as CargaBody;
  let r;
  try {
    r = await guardarCarga({ fecha, tecnicoId, carga, usuarioId: req.user!.usuarioId, usuarioNombre: req.user!.nombre || req.user!.email });
  } catch (err) {
    throw toHttpError(err);
  }
  if (!r.ok) throw new HttpError(409, r.motivo);
  await audit(req, 'DEPOSITO_CARGA', `${fecha}:${tecnicoId}`);
  res.json({ marcaQuitada: r.marcaQuitada });
});

export const putPreparado = asyncHandler(async (req: Request, res: Response) => {
  const { fecha, tecnicoId } = req.params as unknown as { fecha: string; tecnicoId: number };
  const { preparado } = req.body as { preparado: boolean };
  let r;
  try {
    r = await marcarPreparado({ fecha, tecnicoId, preparado, usuarioId: req.user!.usuarioId, usuarioNombre: req.user!.nombre || req.user!.email });
  } catch (err) {
    throw toHttpError(err);
  }
  if (!r.ok) throw new HttpError(409, r.motivo);
  await audit(req, preparado ? 'DEPOSITO_PREPARADO' : 'DEPOSITO_PREPARADO_QUITADO', `${fecha}:${tecnicoId}`);
  res.status(204).end();
});

// ---- Stock de equipos ----
export const getStockResumen = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await resumenEquipos());
});

export const getStockSeries = asyncHandler(async (req: Request, res: Response) => {
  res.json(await listarEquipos(req.query as unknown as StockSeriesQuery));
});

export const getStockFicha = asyncHandler(async (req: Request, res: Response) => {
  res.json(await fichaEquipo((req.query as { serie: string }).serie));
});

export const getStockMovimientos = asyncHandler(async (req: Request, res: Response) => {
  res.json(await movimientosEquipos(req.query as unknown as StockMovimientosQuery));
});

// Carga de equipos al depósito: la lista de series escaneadas o pegadas. El tipo sale del comienzo de cada serie.
export const postStockSeries = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body as CargarEquiposBody;
  const r = await cargarEquipos(b.series, { referencia: b.referencia }, { id: req.user!.usuarioId, nombre: req.user!.nombre || req.user!.email });
  if (r.cargados.length > 0 || r.reingresados.length > 0) {
    await audit(req, 'DEPOSITO_STOCK_EQUIPOS_INGRESO', b.referencia || undefined, { cargados: r.cargados.length, reingresados: r.reingresados.length });
  }
  res.status(201).json(r);
});

export const postStockBaja = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body as BajaEquipoBody;
  const r = await darDeBajaEquipo(b.serie, b.motivo, { id: req.user!.usuarioId, nombre: req.user!.nombre || req.user!.email });
  if (!r.ok) throw new HttpError(409, r.error);
  await audit(req, 'DEPOSITO_STOCK_EQUIPO_BAJA', b.serie, { motivo: b.motivo });
  res.status(204).end();
});

// ---- Stock por cantidad (sensores, módulos y materiales cargados a mano) ----
export const getStockCantidad = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ saldos: await saldosCantidad() });
});

export const getStockCantidadMovimientos = asyncHandler(async (req: Request, res: Response) => {
  const { codigo, limite } = req.query as unknown as { codigo?: string; limite?: number };
  res.json({ movimientos: await movimientosCantidad({ codigo, limite }) });
});

export const postStockCantidad = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body as CantidadBody;
  const r = await registrarMovimientoCantidad(b, { id: req.user!.usuarioId, nombre: req.user!.nombre || req.user!.email });
  if (!r.ok) throw new HttpError(409, r.error);
  await audit(req, `DEPOSITO_STOCK_${b.tipo.toUpperCase()}`, b.codigo, { delta: r.delta, saldo: r.saldo });
  res.status(201).json({ saldo: r.saldo, delta: r.delta, advertencia: r.advertencia });
});

// Cierra el remito guardado pidiendo la firma de quien lo recibe: devuelve el token del link (el panel arma el QR). Firmar lo cierra.
export const postFirmaRemito = asyncHandler(async (req: Request, res: Response) => {
  const { fecha, tecnicoId } = req.params as unknown as { fecha: string; tecnicoId: number };
  const r = await pedirFirmaRemito({ fecha, tecnicoId, usuarioId: req.user!.usuarioId, usuarioNombre: req.user!.nombre || req.user!.email });
  if (!r.ok) throw new HttpError(409, r.motivo);
  await audit(req, 'DEPOSITO_REMITO_PEDIR_FIRMA', `${fecha}:${tecnicoId}`);
  res.status(201).json({ token: r.token, expiresAt: r.expiresAt });
});

// El remito en PDF (formato BO3): firmado, con su N° y su firma, o como borrador.
export const getRemitoPdf = asyncHandler(async (req: Request, res: Response) => {
  const { fecha, tecnicoId } = req.params as unknown as { fecha: string; tecnicoId: number };
  const datos = await datosRemitoParaPdf(fecha, tecnicoId);
  if (!datos) throw new HttpError(404, 'No hay un remito guardado para ese técnico y día.');
  const pdf = await buildRemitoPdfBuffer(datos);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="remito_${datos.numero ?? `${fecha}_${tecnicoId}`}.pdf"`);
  res.send(pdf);
});

// La imagen de la firma de un remito firmado.
export const getFirmaRemito = asyncHandler(async (req: Request, res: Response) => {
  const { fecha, tecnicoId } = req.params as unknown as { fecha: string; tecnicoId: number };
  const firma = await firmaDeRemito(fecha, tecnicoId);
  if (!firma) throw new HttpError(404, 'Ese remito no está firmado.');
  res.json({ firma });
});

// Remitos que se hicieron (con lo que llevó cada técnico), para buscarlos.
export const getRemitos = asyncHandler(async (req: Request, res: Response) => {
  res.json(await listarRemitos(req.query as unknown as RemitosQuery));
});


// ---- Remitos libres y recibos ----
const quien = (req: Request) => ({ id: req.user!.usuarioId, nombre: req.user!.nombre || req.user!.email });

export const getTraspasos = asyncHandler(async (req: Request, res: Response) => {
  res.json(await listarTraspasos(req.query as unknown as TraspasosQuery));
});

export const postTraspaso = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body as CrearTraspasoBody;
  const r = await crearTraspaso(b.tipo, { contraparte: b.contraparte, destinoEquipos: b.destinoEquipos, carga: b.carga, notas: b.notas }, quien(req));
  if (!r.ok) throw new HttpError(409, r.motivo);
  await audit(req, `DEPOSITO_${b.tipo.toUpperCase()}_CREADO`, r.id);
  res.status(201).json({ id: r.id });
});

export const putTraspaso = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as unknown as { id: string };
  const b = req.body as TraspasoBody;
  const r = await actualizarTraspaso(id, { contraparte: b.contraparte, destinoEquipos: b.destinoEquipos, carga: b.carga, notas: b.notas });
  if (!r.ok) throw new HttpError(r.status, r.motivo);
  res.status(204).end();
});

export const deleteTraspaso = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as unknown as { id: string };
  const r = await descartarTraspaso(id);
  if (!r.ok) throw new HttpError(r.status, r.motivo);
  await audit(req, 'DEPOSITO_TRASPASO_DESCARTADO', id);
  res.status(204).end();
});

export const postFirmaTraspaso = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as unknown as { id: string };
  const r = await pedirFirmaTraspaso(id, quien(req));
  if (!r.ok) throw new HttpError(r.status, r.motivo);
  await audit(req, 'DEPOSITO_TRASPASO_PEDIR_FIRMA', id);
  res.status(201).json({ token: r.token, expiresAt: r.expiresAt });
});

export const getFirmaTraspaso = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as unknown as { id: string };
  const firma = await firmaDeTraspaso(id);
  if (!firma) throw new HttpError(404, 'Ese documento no está firmado.');
  res.json({ firma });
});

export const getTraspasoPdf = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as unknown as { id: string };
  const datos = await datosTraspasoParaPdf(id);
  if (!datos) throw new HttpError(404, 'No se encontró el documento.');
  const pdf = await buildRemitoPdfBuffer(datos);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${datos.numero ?? 'borrador'}.pdf"`);
  res.send(pdf);
});

// Técnicos con usuario de Odoo vinculado (para elegir a quién se entrega o de quién se recibe).
export const getTecnicosDeposito = asyncHandler(async (_req: Request, res: Response) => {
  const filas = await UsuarioModel.find({ role: 'tecnico', activo: true, odooUserId: { $ne: null } }, { nombre: 1, email: 1, odooUserId: 1 }).sort({ nombre: 1 }).lean();
  res.json({ tecnicos: filas.map((u) => ({ odooId: u.odooUserId as number, nombre: u.nombre || u.email })) });
});

// ---- Laboratorio y mínimos ----
export const putLabEstado = asyncHandler(async (req: Request, res: Response) => {
  const { serie } = req.params as unknown as { serie: string };
  const b = req.body as { estado: 'en_revision' | 'en_reparacion' | 'listo'; nota: string };
  const r = await cambiarEstadoLab(serie, b.estado, b.nota, quien(req));
  if (!r.ok) throw new HttpError(r.status, r.error);
  res.status(204).end();
});

export const postLabADeposito = asyncHandler(async (req: Request, res: Response) => {
  const { serie } = req.params as unknown as { serie: string };
  const r = await labADeposito(serie, quien(req));
  if (!r.ok) throw new HttpError(r.status, r.error);
  await audit(req, 'DEPOSITO_LAB_A_DEPOSITO', serie);
  res.status(204).end();
});

export const getMinimos = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ minimos: await listarMinimos() });
});

export const putMinimo = asyncHandler(async (req: Request, res: Response) => {
  const { codigo } = req.params as unknown as { codigo: string };
  await fijarMinimo(codigo, (req.body as { minimo: number | null }).minimo, quien(req));
  res.status(204).end();
});
