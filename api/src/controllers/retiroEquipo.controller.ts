import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { odooUserIdsDeResponsables } from '../config/responsablesTicket.js';
import { RetiroEquipoModel } from '../models/RetiroEquipo.js';
import { ticketIdsDeResponsables } from '../services/ticketResponsable.service.js';
import { UsuarioModel } from '../models/Usuario.js';
import { pushReprogramacionToTicket } from '../services/odoo.service.js';
import { buildRetiroEquipoPdfBuffer } from '../services/pdf.service.js';
import { formatoFechaHora } from '../services/reprogramacionPdf.js';
import { cerrarVisitaLoteSiTodoResuelto } from '../services/loteVisita.service.js';
import { condicionesDeBusqueda } from '../services/retiroEquipoBusqueda.js';
import { tecnicoIdsDeQuery } from '../services/conformidadesExport.service.js';
import { destinosDeActas } from '../services/cambioUnidadVinculo.service.js';
import { notificarEstadoVisita } from '../services/telegram.service.js';
import { avisarActaBo4 } from '../services/bo4Puente.js';
import { markParentStageHechoIfAllChildrenResolved, markTaskStageHecho, markTaskStateHecho } from '../services/calendarTask.service.js';
import type { AltaRetiroEquipoInput, CreateRetiroEquipoInput, ListRetirosEquipoQuery } from '../schemas/retiroEquipo.schema.js';

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// El técnico registra desde la PWA que recibió el equipo (o que el cliente lo dejó para retirar). No se interviene la
// unidad: no hay hoja de conformidad. Se genera el acta, se adjunta al ticket de Odoo y la tarea queda en "Hecho".
// El acta en Mongo es la fuente de verdad; el PDF y el cierre en Odoo son best-effort (si Odoo falla, el acta se
// guarda igual y el error queda anotado).
export const createRetiroEquipo = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateRetiroEquipoInput;
  const tecnicoId = req.user!.usuarioId;

  // Idempotencia: un reintento tras un timeout (o el envío encolado sin señal) no repite el acta ni el cierre.
  if (body.clientId) {
    const existente = await RetiroEquipoModel.findOne({ clientId: body.clientId, tecnicoId });
    if (existente) {
      res.status(200).json(existente.toObject());
      return;
    }
  }

  // Momento real del toque (offline): se acepta si no es futuro y tiene menos de 72 h; si no, hora del servidor.
  const ocurrio = body.ocurrioAt ? new Date(body.ocurrioAt) : null;
  const ahora = Date.now();
  const createdAt = ocurrio && ocurrio.getTime() <= ahora && ahora - ocurrio.getTime() < 72 * 3_600_000 ? ocurrio : undefined;

  const acta = await RetiroEquipoModel.create({
    clientId: body.clientId,
    ...(createdAt ? { createdAt } : {}),
    tareaOdooId: body.tareaOdooId,
    subtareaOdooId: body.subtareaOdooId ?? null,
    mergedTaskIds: body.mergedTaskIds,
    subtareaNombre: body.subtareaNombre ?? '',
    ticketOdooId: body.ticketOdooId ?? null,
    clienteNombre: body.clienteNombre ?? '',
    tecnicoId,
    fecha: body.fecha,
    modalidad: body.modalidad,
    equipo: body.equipo ?? {},
    equiposExtra: body.equiposExtra ?? [],
    adicionales: body.adicionales ?? [],
    entrega: body.entrega ?? {},
    observaciones: body.observaciones ?? '',
    reinstalaEnOtraUnidad: body.modalidad === 'entrega' && body.reinstalaEnOtraUnidad === true && body.equipoExtraviado !== true,
    equipoExtraviado: body.modalidad === 'entrega' && body.equipoExtraviado === true,
    firma: body.firma ?? null,
    fotos: body.fotos ?? [],
  });

  const tecnico = await UsuarioModel.findById(tecnicoId);

  // PDF al ticket. Con la cuenta de Odoo del técnico si la vinculó; si no, con la de servicio.
  if (acta.ticketOdooId) {
    try {
      const fechaHora = (acta as unknown as { createdAt: Date }).createdAt;
      const pdfBuffer = await buildRetiroEquipoPdfBuffer({
        subtareaNombre: acta.subtareaNombre,
        clienteNombre: acta.clienteNombre,
        ticketNumero: acta.ticketOdooId,
        tecnicoNombre: tecnico?.nombre || tecnico?.email || '',
        modalidad: acta.modalidad,
        equipoExtraviado: acta.equipoExtraviado === true,
        fechaHora,
        equipo: acta.equipo ?? {},
        equiposExtra: acta.equiposExtra,
        adicionales: acta.adicionales,
        entrega: acta.entrega ?? {},
        observaciones: acta.observaciones,
        firma: acta.firma,
        fotos: acta.fotos,
      });
      const nombre = (acta.subtareaNombre || acta.tareaOdooId).toString().replace(/[^\w.-]+/g, '_');
      await pushReprogramacionToTicket({
        ticketId: acta.ticketOdooId,
        pdfBuffer,
        fileName: `${acta.modalidad === 'entrega' ? 'retiro' : 'entrega'}_equipo_${nombre}.pdf`,
        resumenHtml: `<p><b>${acta.equipoExtraviado ? 'Retiro de equipo: el cliente no lo encuentra o lo extravió' : acta.modalidad === 'entrega' ? 'Retiro de equipo (lo entregó el cliente)' : 'Entrega de equipo (lo dejó el técnico)'}</b> — ${esc(acta.subtareaNombre)} (${esc(acta.clienteNombre)}).</p><p>${esc(formatoFechaHora(fechaHora))}. Se adjunta el acta.</p>`,
      });
      acta.pdfAt = new Date();
      acta.pdfError = '';
    } catch (err) {
      console.error('RETIRO_EQUIPO_PDF_FAILED', acta.id, err);
      acta.pdfError = err instanceof Error ? err.message.slice(0, 300) : 'Error al enviar el PDF';
    }
    await acta.save();
  }

  // Cierre en Odoo: igual que una hoja de conformidad completa (subtarea o tarea a "Hecho"; el lote, si era la última
  // unidad). Cada llamada es best-effort: el acta ya quedó guardada.
  // Excepción: una tarea suelta (sin subtareas) cuyo equipo se reinstala en otra unidad sigue abierta, porque la instalación recién
  // viene; la cierra la hoja de la unidad nueva al terminar su POST. Con subtareas, la de esta unidad sí se cierra.
  const sigueAbierta = acta.reinstalaEnOtraUnidad && !acta.subtareaOdooId;
  if (!sigueAbierta) {
    try {
      const taskId = acta.subtareaOdooId ?? acta.tareaOdooId;
      await markTaskStageHecho(taskId);
      await markTaskStateHecho(taskId);
      for (const mergedId of acta.mergedTaskIds ?? []) {
        await markTaskStageHecho(mergedId);
        await markTaskStateHecho(mergedId);
      }
      if (acta.subtareaOdooId) {
        await markParentStageHechoIfAllChildrenResolved(acta.tareaOdooId);
        await cerrarVisitaLoteSiTodoResuelto(acta.tareaOdooId, tecnicoId, acta.fecha, body.ocurrioAt);
      } else {
        await notificarEstadoVisita(acta.tareaOdooId, 'completo', tecnicoId, acta.fecha, body.ocurrioAt);
      }
    } catch (err) {
      console.error('RETIRO_EQUIPO_CIERRE_ODOO_FAILED', acta.id, err);
    }
  }

  // Puente a bo4 (solo en el entorno de pruebas; en producción no actúa): el acta ya terminada, con el técnico resuelto.
  avisarActaBo4({ ...acta.toObject(), tecnicoId: { nombre: tecnico?.nombre ?? '', email: tecnico?.email ?? '' } });

  res.status(201).json(acta.toObject());
});

export const listRetirosEquipo = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListRetirosEquipoQuery;
  const filter: Record<string, unknown> = {};
  if (query.fecha) filter.fecha = query.fecha;
  // Las fechas son 'YYYY-MM-DD': comparadas como texto ordenan igual que como fechas.
  if (query.fechaDesde || query.fechaHasta) {
    filter.fecha = { ...(query.fechaDesde ? { $gte: query.fechaDesde } : {}), ...(query.fechaHasta ? { $lte: query.fechaHasta } : {}) };
  }
  if (query.modalidad) filter.modalidad = query.modalidad;
  // Un técnico solo ve lo suyo; coordinación, mesa de ayuda y admin ven todo (y pueden filtrar por uno o varios técnicos).
  if (req.user!.role === 'tecnico') {
    filter.tecnicoId = req.user!.usuarioId;
  } else {
    const tecnicoIds = tecnicoIdsDeQuery(query.tecnicoId);
    if (tecnicoIds) filter.tecnicoId = { $in: tecnicoIds };
  }
  if (query.search) filter.$or = condicionesDeBusqueda(query.search);
  // 'pendiente' incluye las actas viejas que no tienen el campo.
  if (query.altaMesaAyuda) filter['altaEquipo.mesaAyuda.checked'] = query.altaMesaAyuda === 'hecho' ? true : { $ne: true };
  if (query.altaCoordinacion) filter['altaEquipo.coordinacion.checked'] = query.altaCoordinacion === 'hecho' ? true : { $ne: true };
  // Tickets cuyo responsable actual en Odoo es la persona elegida (se consulta a Odoo, con caché corto).
  const responsablesOdoo = odooUserIdsDeResponsables(query.ticketResponsable);
  if (responsablesOdoo.length > 0) filter.ticketOdooId = { $in: await ticketIdsDeResponsables(responsablesOdoo, 'retiros') };

  const skip = (query.page - 1) * query.pageSize;
  const [data, total] = await Promise.all([
    RetiroEquipoModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.pageSize).populate('tecnicoId', 'nombre email'),
    RetiroEquipoModel.countDocuments(filter),
  ]);
  // Cambio de unidad: cada acta cuyo equipo se reinstala en otra unidad trae la hoja de esa unidad (y su último reporte), para seguir el hilo en el panel.
  const destinos = await destinosDeActas(data.filter((a) => a.reinstalaEnOtraUnidad && a.clientId).map((a) => String(a.clientId)));
  const conDestino = data.map((a) => ({ ...a.toJSON(), ...(a.reinstalaEnOtraUnidad && a.clientId ? { destino: destinos.get(String(a.clientId)) ?? null } : {}) }));
  res.json({ data: conDestino, page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) });
});

// Check de alta por área (mesa de ayuda / coordinación): mismo criterio de roles que setAltaConformidad.
export const setAltaRetiroEquipo = asyncHandler(async (req: Request, res: Response) => {
  const { area, checked } = req.body as AltaRetiroEquipoInput;

  const role = req.user!.role;
  const allowedArea = role === 'mesa_ayuda' ? 'mesaAyuda' : role === 'coordinacion' ? 'coordinacion' : null;
  if (allowedArea && area !== allowedArea) {
    throw new HttpError(403, `Tu rol solo puede marcar el check de ${allowedArea === 'mesaAyuda' ? 'mesa de ayuda' : 'coordinación'}`);
  }

  const acta = await RetiroEquipoModel.findById(req.params.id);
  if (!acta) throw new HttpError(404, 'Acta not found');

  acta.altaEquipo![area] = checked
    ? { checked: true, usuarioId: req.user!.usuarioId as never, fecha: new Date() }
    : { checked: false, usuarioId: null, fecha: null };

  await acta.save();
  res.json(acta);
});

// PDF del acta para verla o descargarla desde el panel.
export const getRetiroEquipoPdf = asyncHandler(async (req: Request, res: Response) => {
  const acta = await RetiroEquipoModel.findById(req.params.id);
  if (!acta) throw new HttpError(404, 'Acta not found');
  if (req.user!.role === 'tecnico' && String(acta.tecnicoId) !== String(req.user!.usuarioId)) {
    throw new HttpError(403, 'You can only access your own records');
  }
  const tecnico = await UsuarioModel.findById(acta.tecnicoId);
  const pdf = await buildRetiroEquipoPdfBuffer({
    subtareaNombre: acta.subtareaNombre,
    clienteNombre: acta.clienteNombre,
    ticketNumero: acta.ticketOdooId ?? null,
    tecnicoNombre: tecnico?.nombre || tecnico?.email || '',
    modalidad: acta.modalidad,
    fechaHora: (acta as unknown as { createdAt: Date }).createdAt,
    equipo: acta.equipo ?? {},
    equiposExtra: acta.equiposExtra,
    adicionales: acta.adicionales,
    entrega: acta.entrega ?? {},
    observaciones: acta.observaciones,
    firma: acta.firma,
    fotos: acta.fotos,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${acta.modalidad === 'entrega' ? 'retiro' : 'entrega'}_equipo_${acta.id}.pdf"`);
  res.send(pdf);
});
