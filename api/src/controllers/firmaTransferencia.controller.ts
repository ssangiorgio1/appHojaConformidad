import type { Request, Response } from 'express';
import { nanoid } from 'nanoid';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { FirmaTransferenciaModel } from '../models/FirmaTransferencia.js';
import { cerrarRemitoConFirma, RemitoFirmaError } from '../services/remitoFirma.service.js';
import { auditPublico } from '../services/audit.service.js';
import { cerrarTraspasoConFirma, TraspasoFirmaError } from '../services/traspaso.service.js';
import { firmaTieneTrazo } from '../utils/firmaPng.js';
import type { CreateFirmaTransferenciaInput, FirmarTransferenciaInput } from '../schemas/firmaTransferencia.schema.js';

const VIGENCIA_MS = 12 * 3_600_000;

// El panel pide el link para que el técnico firme desde su celular.
export const crearPedidoFirma = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateFirmaTransferenciaInput;
  const pedido = await FirmaTransferenciaModel.create({
    ...body,
    token: nanoid(32),
    creadaPor: req.user!.usuarioId,
    expiresAt: new Date(Date.now() + VIGENCIA_MS),
  });
  res.status(201).json({ token: pedido.token, expiresAt: pedido.expiresAt });
});

// El panel consulta si ya firmaron; devuelve la firma recién cuando existe.
export const estadoPedidoFirma = asyncHandler(async (req: Request, res: Response) => {
  const pedido = await FirmaTransferenciaModel.findOne({ token: String(req.params.token), creadaPor: req.user!.usuarioId });
  if (!pedido) throw new HttpError(404, 'Pedido de firma no encontrado o vencido');
  res.json({ firmada: !!pedido.firma, firma: pedido.firma, firmedAt: pedido.firmedAt });
});

// Público (sin login): el celular del técnico abre el link y ve qué va a firmar. Nunca devuelve la firma.
export const verPedidoFirma = asyncHandler(async (req: Request, res: Response) => {
  const pedido = await FirmaTransferenciaModel.findOne({ token: String(req.params.token) });
  if (!pedido) throw new HttpError(404, 'El link venció o no existe');
  res.json({
    transferenciaId: pedido.transferenciaId,
    tecnicoNombre: pedido.tecnicoNombre,
    sentido: pedido.sentido,
    lineas: pedido.lineas,
    firmada: !!pedido.firma,
    // Solo remitos del depósito: fecha, quién entrega y a quién se le preguntó por defecto quién recibe.
    remito: pedido.remito?.fecha ? { fecha: pedido.remito.fecha, entrega: pedido.entregaNombre ?? '' } : null,
    // Solo remitos libres y recibos: qué documento es, quién lo armó y quién tiene que firmar.
    traspaso: pedido.traspaso?.id ? { tipo: pedido.traspaso.tipo ?? 'remito', entrega: pedido.entregaNombre ?? '', contraparte: pedido.tecnicoNombre } : null,
  });
});

// Público: se firma una sola vez; el update condicional evita que dos envíos simultáneos pisen la firma.
export const firmarPedido = asyncHandler(async (req: Request, res: Response) => {
  const { firma, recibeNombre, recibeVinculo } = req.body as FirmarTransferenciaInput;
  const token = String(req.params.token);
  const previo = await FirmaTransferenciaModel.findOne({ token });
  if (!previo) throw new HttpError(404, 'El link venció o no existe');
  if (previo.firma) throw new HttpError(409, 'Esta hoja ya fue firmada');
  // Una firma sin ningún trazo (imagen vacía o de 1 píxel) no es una firma.
  if (!(await firmaTieneTrazo(firma))) throw new HttpError(400, 'La firma está vacía: dibujá tu firma y volvé a enviar.');
  const ip = req.ip ?? '';
  const userAgent = req.get('user-agent') ?? '';
  // Remito libre o recibo: firmar lo cierra y mueve el stock.
  if (previo.traspaso?.id) {
    try {
      await cerrarTraspasoConFirma(previo, { firma, recibeNombre, recibeVinculo, ip, userAgent });
    } catch (err) {
      if (err instanceof TraspasoFirmaError) throw new HttpError(err.status, err.message);
      throw err;
    }
  }
  // Remito del depósito: firmar lo cierra (queda guardado aparte, sin vencimiento). Si el remito cambió, no se acepta.
  if (previo.remito?.fecha) {
    try {
      await cerrarRemitoConFirma(previo, { firma, recibeNombre, recibeVinculo, ip, userAgent });
    } catch (err) {
      if (err instanceof RemitoFirmaError) throw new HttpError(err.status, err.message);
      throw err;
    }
  }
  const pedido = await FirmaTransferenciaModel.findOneAndUpdate({ token, firma: null }, { $set: { firma, firmedAt: new Date() } }, { new: true });
  if (!pedido) {
    const existe = await FirmaTransferenciaModel.exists({ token });
    throw new HttpError(existe ? 409 : 404, existe ? 'Esta hoja ya fue firmada' : 'El link venció o no existe');
  }
  await auditPublico({
    accion: pedido.traspaso?.id ? `DEPOSITO_${String(pedido.traspaso.tipo).toUpperCase()}_FIRMADO` : pedido.remito?.fecha ? 'DEPOSITO_REMITO_FIRMADO' : 'FIRMA_TRANSFERENCIA_FIRMADA',
    pedidoPor: pedido.creadaPor,
    objetivo: pedido.traspaso?.id ? pedido.transferenciaId : pedido.remito?.fecha ? `${pedido.remito.fecha}:${pedido.remito.tecnicoId}` : pedido.transferenciaId,
    detalle: { recibeNombre, recibeVinculo, userAgent: userAgent.slice(0, 300) },
    ip,
  });
  res.json({ ok: true });
});
