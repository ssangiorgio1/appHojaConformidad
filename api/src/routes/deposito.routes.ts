import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  getHistorialPreparacion,
  deleteTraspaso,
  getFirmaRemito,
  getFirmaTraspaso,
  getMinimos,
  getRemitoPdf,
  getTecnicosDeposito,
  getTraspasoPdf,
  getTraspasos,
  postFirmaTraspaso,
  postLabADeposito,
  postTraspaso,
  putLabEstado,
  putMinimo,
  putTraspaso,
  getPreparacion,
  getRemitos,
  postFirmaRemito,
  getStockCantidad,
  getStockCantidadMovimientos,
  getStockFicha,
  getStockMovimientos,
  getStockResumen,
  getStockSeries,
  postStockCantidad,
  postStockBaja,
  postStockSeries,
  putCarga,
  putPreparado,
} from '../controllers/deposito.controller.js';
import {
  codigoParamsSchema,
  crearTraspasoBodySchema,
  labEstadoBodySchema,
  minimoBodySchema,
  serieParamsSchema,
  traspasoBodySchema,
  traspasoParamsSchema,
  traspasosQuerySchema,
  bajaEquipoBodySchema,
  cantidadBodySchema,
  cantidadMovimientosQuerySchema,
  cargaBodySchema,
  remitosQuerySchema,
  cargarEquiposBodySchema,
  historialQuerySchema,
  marcarPreparadoBodySchema,
  marcarPreparadoParamsSchema,
  preparacionQuerySchema,
  stockFichaQuerySchema,
  stockMovimientosQuerySchema,
  stockSeriesQuerySchema,
} from '../schemas/deposito.schema.js';

export const depositoRouter = Router();

depositoRouter.use(requireAuth);

// Ver lo coordinado para preparar: inventario (Alejandro) y quienes ya miran el depósito. Marcar "preparado" es del depósito.
depositoRouter.get('/preparacion', requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']), validate(preparacionQuerySchema, 'query'), getPreparacion);
// Historial de remitos y marcas (se puede ver también de días pasados, que ya no se pueden editar).
depositoRouter.get('/preparacion/historial', requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']), validate(historialQuerySchema, 'query'), getHistorialPreparacion);
// Lo que lleva cada unidad y los materiales del técnico para ese día (carga manual del depósito).
depositoRouter.put(
  '/preparacion/:fecha/:tecnicoId/carga',
  requireRole(['inventario', 'admin', 'superadmin']),
  validate(marcarPreparadoParamsSchema, 'params'),
  validate(cargaBodySchema, 'body'),
  putCarga,
);
depositoRouter.put(
  '/preparacion/:fecha/:tecnicoId',
  requireRole(['inventario', 'admin', 'superadmin']),
  validate(marcarPreparadoParamsSchema, 'params'),
  validate(marcarPreparadoBodySchema, 'body'),
  putPreparado,
);

// Stock de equipos con N° de serie, cargado a mano: lo mira quien mira el depósito; cargar y dar de baja es de inventario.
const verStock = requireRole(['inventario', 'coordinacion', 'mesa_ayuda', 'admin', 'superadmin']);
const editaStock = requireRole(['inventario', 'admin', 'superadmin']);
depositoRouter.get('/stock/resumen', verStock, getStockResumen);
depositoRouter.get('/stock/series', verStock, validate(stockSeriesQuerySchema, 'query'), getStockSeries);
depositoRouter.get('/stock/ficha', verStock, validate(stockFichaQuerySchema, 'query'), getStockFicha);
depositoRouter.get('/stock/movimientos', verStock, validate(stockMovimientosQuerySchema, 'query'), getStockMovimientos);
depositoRouter.post('/stock/series', editaStock, validate(cargarEquiposBodySchema, 'body'), postStockSeries);
depositoRouter.post('/stock/series/baja', editaStock, validate(bajaEquipoBodySchema, 'body'), postStockBaja);

// Sensores, módulos y materiales (stock por cantidad, cargado a mano): lo mira quien mira el stock; cargar, dar de baja y ajustar es de inventario.
depositoRouter.get('/stock/cantidad', verStock, getStockCantidad);
depositoRouter.get('/stock/cantidad/movimientos', verStock, validate(cantidadMovimientosQuerySchema, 'query'), getStockCantidadMovimientos);
depositoRouter.post('/stock/cantidad', editaStock, validate(cantidadBodySchema, 'body'), postStockCantidad);

// Cerrar el remito: se pide la firma de quien lo recibe (link/QR al celular). Verla es de quien mira los remitos.
depositoRouter.post('/preparacion/:fecha/:tecnicoId/firma', requireRole(['inventario', 'admin', 'superadmin']), validate(marcarPreparadoParamsSchema, 'params'), postFirmaRemito);
depositoRouter.get('/remitos/:fecha/:tecnicoId/firma', requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']), validate(marcarPreparadoParamsSchema, 'params'), getFirmaRemito);

depositoRouter.get('/remitos/:fecha/:tecnicoId/pdf', requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']), validate(marcarPreparadoParamsSchema, 'params'), getRemitoPdf);

// Buscador de remitos (lo que llevó cada técnico, de cualquier día).
depositoRouter.get('/remitos', requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']), validate(remitosQuerySchema, 'query'), getRemitos);


// Remitos libres y recibos: lo ve quien mira el depósito; armar, firmar y descartar es de inventario.
const verTraspasos = requireRole(['inventario', 'coordinacion', 'admin', 'superadmin']);
const editaTraspasos = requireRole(['inventario', 'admin', 'superadmin']);
depositoRouter.get('/tecnicos', verTraspasos, getTecnicosDeposito);
depositoRouter.get('/traspasos', verTraspasos, validate(traspasosQuerySchema, 'query'), getTraspasos);
depositoRouter.post('/traspasos', editaTraspasos, validate(crearTraspasoBodySchema, 'body'), postTraspaso);
depositoRouter.put('/traspasos/:id', editaTraspasos, validate(traspasoParamsSchema, 'params'), validate(traspasoBodySchema, 'body'), putTraspaso);
depositoRouter.delete('/traspasos/:id', editaTraspasos, validate(traspasoParamsSchema, 'params'), deleteTraspaso);
depositoRouter.post('/traspasos/:id/firma', editaTraspasos, validate(traspasoParamsSchema, 'params'), postFirmaTraspaso);
depositoRouter.get('/traspasos/:id/firma', verTraspasos, validate(traspasoParamsSchema, 'params'), getFirmaTraspaso);
depositoRouter.get('/traspasos/:id/pdf', verTraspasos, validate(traspasoParamsSchema, 'params'), getTraspasoPdf);

// Laboratorio (estado de cada equipo y vuelta al depósito) y mínimos de stock por producto.
depositoRouter.put('/stock/laboratorio/:serie/estado', editaStock, validate(serieParamsSchema, 'params'), validate(labEstadoBodySchema, 'body'), putLabEstado);
depositoRouter.post('/stock/laboratorio/:serie/a-deposito', editaStock, validate(serieParamsSchema, 'params'), postLabADeposito);
depositoRouter.get('/stock/minimos', verStock, getMinimos);
depositoRouter.put('/stock/minimos/:codigo', editaStock, validate(codigoParamsSchema, 'params'), validate(minimoBodySchema, 'body'), putMinimo);
