import { odooUserIdsDeResponsables } from '../config/responsablesTicket.js';
import { ticketIdsDeResponsables } from '../services/ticketResponsable.service.js';
import { buscarHojaPrevia } from '../services/duplicidadUnidad.service.js';
import { audit } from '../services/audit.service.js';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { ConformidadModel } from '../models/Conformidad.js';
import { UsuarioModel } from '../models/Usuario.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { deriveCodigoActa } from '../services/codigoActa.service.js';
import { escapeRegExp } from '../utils/regex.js';
import {
  LIMITE_FILAS_EXPORT,
  armarHojasExport,
  idsDeUsuariosDe,
  tecnicoIdsDeQuery,
  type ConformidadParaExport,
} from '../services/conformidadesExport.service.js';
import { pushConformidadToTicket, verifyTicketExists, OdooError } from '../services/odoo.service.js';
import { notificarEstadoVisita } from '../services/telegram.service.js';
import { avisarConformidadBo4 } from '../services/bo4Puente.js';
import { cerrarVisitaLoteSiTodoResuelto } from '../services/loteVisita.service.js';
import { procesarDerivacion } from '../services/derivacion.service.js';
import { buildConformidadPdfBuffer as renderConformidadPdf, buildCambioCompletoPdfBuffer } from '../services/pdf.service.js';
import { EQUIP_ITEM_PHOTO_LABEL, type PrintableConformidad } from '@wara/shared';
import { vinculoDeHojaDestino } from '../services/cambioUnidadVinculo.service.js';
import {
  isSubtaskAssignedToTechnician,
  isTaskAssignedToTechnician,
  markTaskStageHecho,
  markTaskStateHecho,
  markParentStageHechoIfAllChildrenResolved,
} from '../services/calendarTask.service.js';
import type {
  CreateConformidadInput,
  PatchConformidadInput,
  ListConformidadesQuery,
  ExportConformidadesQuery,
  AltaConformidadInput,
  CambioEquipoParejaInput,
  RetirosPendientesQuery,
  CambioUnidadPendientesQuery,
  EquipoActualQuery,
  CambioEquipoPorSubtareaQuery,
} from '../schemas/conformidad.schema.js';

interface OwnableRecord {
  tecnicoId?: unknown;
  tipoServicio?: string | null;
  status?: string;
  tareaOdoo?: { id: number } | null;
  subtareaOdoo?: { id: number } | null;
}

// Handoff de una hoja cambio_equipo pendiente de POST: el técnico que hizo el
// PRE puede dejarla en pendiente_post y que la termine otro técnico distinto,
// si Odoo le asignó la subtarea (o la tarea, si no hay lote) a él — ver plan
// "Flujo cambio de equipo". Deliberadamente acotado a cambio_equipo +
// pendiente_post: no es un cambio general al modelo de ownership del resto de
// los tipos de servicio. Se prioriza subtareaOdoo sobre tareaOdoo porque dos
// unidades de un mismo lote pueden estar asignadas a técnicos distintos —
// compartir la tarea padre no alcanza para destrabar el acceso.
async function isAssignedToPendingSwap(req: Request, record: OwnableRecord): Promise<boolean> {
  if (record.tipoServicio !== 'cambio_equipo' || record.status !== 'pendiente_post') return false;

  const usuario = await UsuarioModel.findById(req.user!.usuarioId).select('odooUserId');
  if (!usuario?.odooUserId) return false;

  if (record.subtareaOdoo?.id) return isSubtaskAssignedToTechnician(record.subtareaOdoo.id, usuario.odooUserId);
  if (record.tareaOdoo?.id) return isTaskAssignedToTechnician(record.tareaOdoo.id, usuario.odooUserId);
  return false;
}

export async function assertOwnedByRequester(req: Request, record: OwnableRecord) {
  if (req.user!.role !== 'tecnico') return;
  if (String(record.tecnicoId) === String(req.user!.usuarioId)) return;
  if (await isAssignedToPendingSwap(req, record)) return;
  throw new HttpError(403, 'You can only access your own records');
}

// Vincula las 2 hojas de un cambio_equipo (retiro + instalación) escribiendo
// cambioEquipo.parejaId cruzado en ambos documentos — no hay backref
// automático de Mongoose para esto, así que hay que mantener los 2 lados a
// mano. Reusado por createConformidad (emparejado en el momento, si el
// técnico de instalación encontró el retiro) y por el endpoint de
// vinculación manual (cuando no se pudo emparejar en el momento y alguien lo
// hace después desde el panel web).
async function linkCambioEquipoPareja(id: string, parejaId: string) {
  if (id === parejaId) throw new HttpError(400, 'Una hoja no puede vincularse consigo misma.');

  const [a, b] = await Promise.all([
    ConformidadModel.findOne({ _id: id, deletedAt: null }),
    ConformidadModel.findOne({ _id: parejaId, deletedAt: null }),
  ]);
  if (!a || !b) throw new HttpError(404, 'Alguna de las 2 hojas no existe.');
  if (a.tipoServicio !== 'cambio_equipo' || b.tipoServicio !== 'cambio_equipo') {
    throw new HttpError(400, 'Las 2 hojas tienen que ser de tipo cambio_equipo.');
  }
  if (!a.cambioEquipo?.rol || !b.cambioEquipo?.rol || a.cambioEquipo.rol === b.cambioEquipo.rol) {
    throw new HttpError(400, 'Las 2 hojas tienen que tener roles opuestos (retiro + instalación).');
  }
  if (a.cambioEquipo.parejaId || b.cambioEquipo.parejaId) {
    throw new HttpError(409, 'Alguna de las 2 hojas ya está vinculada a otra.');
  }

  await Promise.all([
    ConformidadModel.updateOne({ _id: a._id }, { $set: { 'cambioEquipo.parejaId': b._id } }),
    ConformidadModel.updateOne({ _id: b._id }, { $set: { 'cambioEquipo.parejaId': a._id } }),
  ]);
}

// Mismo criterio que linkCambioEquipoPareja pero para las 2 patas de un cambio_unidad (origen + destino): las
// matrículas son distintas (cada pata es una unidad), así que no se empareja por patente sino por la tarea padre de
// Odoo (autoEmparejarCambioUnidad) o, de respaldo, a mano. Cada pata la puede hacer un técnico o día distinto.
async function linkCambioUnidadPareja(id: string, parejaId: string) {
  if (id === parejaId) throw new HttpError(400, 'Una hoja no puede vincularse consigo misma.');

  const [a, b] = await Promise.all([
    ConformidadModel.findOne({ _id: id, deletedAt: null }),
    ConformidadModel.findOne({ _id: parejaId, deletedAt: null }),
  ]);
  if (!a || !b) throw new HttpError(404, 'Alguna de las 2 hojas no existe.');
  if (a.tipoServicio !== 'cambio_unidad' || b.tipoServicio !== 'cambio_unidad') {
    throw new HttpError(400, 'Las 2 hojas tienen que ser de tipo cambio_unidad.');
  }
  if (!a.cambioUnidad?.rol || !b.cambioUnidad?.rol || a.cambioUnidad.rol === b.cambioUnidad.rol) {
    throw new HttpError(400, 'Las 2 hojas tienen que tener roles opuestos (origen + destino).');
  }
  if (a.cambioUnidad.parejaId || b.cambioUnidad.parejaId) {
    throw new HttpError(409, 'Alguna de las 2 hojas ya está vinculada a otra.');
  }

  await Promise.all([
    ConformidadModel.updateOne({ _id: a._id }, { $set: { 'cambioUnidad.parejaId': b._id } }),
    ConformidadModel.updateOne({ _id: b._id }, { $set: { 'cambioUnidad.parejaId': a._id } }),
  ]);
}

// Busca la pata opuesta bajo la misma tarea padre de Odoo y las vincula. Solo si hay UNA candidata sin pareja: con
// 2 o más (varios cambios de unidad en la misma tarea) no se adivina, queda para vincular a mano. Best effort, igual
// que el emparejado de cambio_equipo: nunca debe impedir que la hoja se guarde.
async function autoEmparejarCambioUnidad(record: {
  _id: unknown;
  tareaOdoo?: { id: number } | null;
  cambioUnidad?: { rol?: string | null; parejaId?: unknown } | null;
}): Promise<string | null> {
  const rol = record.cambioUnidad?.rol;
  if (!rol || !record.tareaOdoo?.id) return null;

  const candidatas = await ConformidadModel.find(
    {
      _id: { $ne: record._id },
      deletedAt: null,
      tipoServicio: 'cambio_unidad',
      'tareaOdoo.id': record.tareaOdoo.id,
      'cambioUnidad.rol': rol === 'origen' ? 'destino' : 'origen',
      'cambioUnidad.parejaId': null,
    },
    { _id: 1 },
  ).limit(2);
  if (candidatas.length !== 1) return null;

  const parejaId = String(candidatas[0]._id);
  await linkCambioUnidadPareja(String(record._id), parejaId);
  return parejaId;
}

export const createConformidad = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateConformidadInput;

  const existing = await ConformidadModel.findOne({ clientId: body.clientId, deletedAt: null });
  if (existing) {
    res.status(200).json(existing);
    return;
  }

  const codigoActa = deriveCodigoActa(body.clientId, body.fecha);

  const record = await ConformidadModel.create({
    clientId: body.clientId,
    codigoActa,
    tipoServicio: body.tipoServicio ?? null,
    motivoIntervencion: body.motivoIntervencion ?? null,
    motivoIntervencionDetalle: body.motivoIntervencionDetalle ?? '',
    actualizacionSobre: body.actualizacionSobre ?? null,
    actualizacionNumero: body.actualizacionNumero ?? '',
    elementosIntervenidos: body.elementosIntervenidos,
    elementosIntervenidosDetalle: body.elementosIntervenidosDetalle,
    dispositivosAccion: body.dispositivosAccion,
    unidadNoRevisable: body.unidadNoRevisable ?? null,
    extravioEquipo: body.extravioEquipo ?? null,
    preFinalizadoAt: body.preFinalizadoAt ? new Date(body.preFinalizadoAt) : null,
    ubicacionEquipo: body.ubicacionEquipo ?? '',
    cambioEquipoRazon: body.cambioEquipoRazon ?? null,
    cambioEquipoRazonDetalle: body.cambioEquipoRazonDetalle ?? '',
    instalaSensorModulo: body.instalaSensorModulo ?? false,
    numero: body.numero,
    cliente: body.cliente,
    fecha: body.fecha,
    hora: body.hora,
    matricula: body.matricula,
    tipoUnidad: body.tipoUnidad ?? 'vehiculo',
    instalador: body.instalador,
    responsableEmpresa: body.responsableEmpresa,
    status: 'pendiente_post',
    tecnicoId: req.user!.usuarioId,
    pre: body.pre,
    ticketOdoo: body.ticketOdoo,
    tareaOdoo: body.tareaOdoo,
    subtareaOdoo: body.subtareaOdoo,
    cambioEquipo: body.cambioEquipo ? { rol: body.cambioEquipo.rol } : undefined,
    cambioUnidad: body.cambioUnidad
      ? {
          rol: body.cambioUnidad.rol,
          completo: body.cambioUnidad.completo ?? false,
          desdeRetiro: body.cambioUnidad.desdeRetiro
            ? { clientId: body.cambioUnidad.desdeRetiro.clientId, unidad: body.cambioUnidad.desdeRetiro.unidad ?? '' }
            : null,
        }
      : undefined,
  });

  // El emparejamiento en el momento de creación es "best effort": si la
  // pareja ya no está disponible (alguien más la vinculó, o el id vino mal),
  // la hoja igual se crea — el técnico puede seguir y vincularla después
  // desde el panel web, no tiene sentido perder el trabajo de campo por esto.
  if (body.cambioEquipo?.parejaId) {
    try {
      await linkCambioEquipoPareja(String(record._id), body.cambioEquipo.parejaId);
      record.cambioEquipo!.parejaId = new Types.ObjectId(body.cambioEquipo.parejaId);
    } catch (err) {
      console.error('CAMBIO_EQUIPO_LINK_AT_CREATE_FAILED', record._id, body.cambioEquipo.parejaId, err);
    }
  }

  // Un destino que viene de un acta de entrega no tiene hoja de origen con quien emparejarse: no se adivina una por la tarea
  // (podría quedar atado al origen de OTRO cambio de la misma tarea).
  if (body.tipoServicio === 'cambio_unidad' && body.cambioUnidad && !body.cambioUnidad.desdeRetiro) {
    try {
      const parejaId = body.cambioUnidad.parejaId
        ? (await linkCambioUnidadPareja(String(record._id), body.cambioUnidad.parejaId), body.cambioUnidad.parejaId)
        : await autoEmparejarCambioUnidad(record);
      if (parejaId) record.cambioUnidad!.parejaId = new Types.ObjectId(parejaId);
    } catch (err) {
      console.error('CAMBIO_UNIDAD_LINK_AT_CREATE_FAILED', record._id, err);
    }
  }

  // Otra hoja de la misma unidad y día (otro técnico, sin señal, o un doble toque): se guarda igual pero queda frenada
  // para Odoo hasta que coordinación la revise. Best-effort: un fallo acá nunca debe perder la hoja.
  try {
    const previa = await buscarHojaPrevia(record);
    if (previa) {
      record.duplicado = { de: new Types.ObjectId(previa), estado: 'pendiente', detectadoAt: new Date(), revisadoPor: null, revisadoAt: null };
      await record.save();
      console.warn('CONFORMIDAD_POSIBLE_DUPLICADO', { id: String(record._id), de: previa });
    }
  } catch (err) {
    console.error('CONFORMIDAD_DUPLICADO_CHECK_FAILED', record._id, err);
  }

  res.status(201).json(record);
});

// Coordinación/admin revisan un posible duplicado: 'liberar' = no lo es (sigue su curso, se envía a Odoo).
export const resolverDuplicadoConformidad = asyncHandler(async (req: Request, res: Response) => {
  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');
  if (!record.duplicado) throw new HttpError(400, 'Esta hoja no está marcada como posible duplicado');
  record.duplicado.estado = 'liberada';
  record.duplicado.revisadoPor = new Types.ObjectId(String(req.user!.usuarioId));
  record.duplicado.revisadoAt = new Date();
  await record.save();
  res.json(record);
});

// Vinculación manual (o de respaldo, si no se pudo en el momento de crear la
// hoja) entre las 2 hojas de un cambio_equipo — ver linkCambioEquipoPareja.
export const linkCambioEquipoParejaHandler = asyncHandler(async (req: Request, res: Response) => {
  const { parejaId } = req.body as CambioEquipoParejaInput;
  const hoja = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null }, { tipoServicio: 1 });
  if (hoja?.tipoServicio === 'cambio_unidad') await linkCambioUnidadPareja(String(req.params.id), parejaId);
  else await linkCambioEquipoPareja(String(req.params.id), parejaId);
  const record = await ConformidadModel.findById(req.params.id);
  res.json(record);
});

// Endpoint acotado y deliberadamente sin el filtro por tecnicoId que aplica
// listConformidades para el rol 'tecnico' (conformidades.controller.ts más
// abajo) — el punto de esta feature es justo que un técnico DISTINTO al que
// hizo el retiro pueda encontrar esa hoja para vincularla (ver plan: "otro
// técnico, otro día"). Solo expone lo mínimo necesario para elegir la hoja
// correcta, no el registro completo.
export const getRetirosPendientes = asyncHandler(async (req: Request, res: Response) => {
  const { matricula, rol } = req.query as unknown as RetirosPendientesQuery;

  const data = await ConformidadModel.find(
    {
      deletedAt: null,
      tipoServicio: 'cambio_equipo',
      'cambioEquipo.rol': rol,
      'cambioEquipo.parejaId': null,
      matricula: new RegExp(escapeRegExp(matricula), 'i'),
    },
    { numero: 1, codigoActa: 1, cliente: 1, matricula: 1, fecha: 1 },
  )
    .sort({ fechaHora: -1 })
    .limit(20);

  res.json({ data });
});

// Fallback del emparejado automático de cambio_unidad (ver autoEmparejarCambioUnidad): lista las patas del rol
// OPUESTO sin pareja, de ese cliente, para elegir a cuál vincular. Mismo criterio que getRetirosPendientes: sin el
// filtro por tecnicoId (la otra pata la suele hacer otro técnico) y solo con lo mínimo para elegir la hoja correcta.
export const getCambioUnidadPendientes = asyncHandler(async (req: Request, res: Response) => {
  const { cliente, rol } = req.query as unknown as CambioUnidadPendientesQuery;

  const data = await ConformidadModel.find(
    {
      deletedAt: null,
      tipoServicio: 'cambio_unidad',
      'cambioUnidad.rol': rol === 'origen' ? 'destino' : 'origen',
      'cambioUnidad.parejaId': null,
      cliente: new RegExp(escapeRegExp(cliente), 'i'),
    },
    { numero: 1, codigoActa: 1, cliente: 1, matricula: 1, fecha: 1, 'cambioUnidad.rol': 1 },
  )
    .sort({ fechaHora: -1 })
    .limit(20);

  res.json({ data });
});

// Prellenado de equipo para reparación — busca de forma automática, no por
// búsqueda manual como retiros-pendientes: matrícula EXACTA (no regex
// parcial) y un solo resultado, la última hoja 'completo' de esa unidad, que
// es la que describe qué equipo hay instalado hoy. excludeId cubre el caso
// (no debería darse en el flujo normal) de que la propia hoja en edición ya
// esté en 'completo' al momento de buscar.
export const getEquipoActual = asyncHandler(async (req: Request, res: Response) => {
  const { matricula, excludeId } = req.query as unknown as EquipoActualQuery;

  const filter: Record<string, unknown> = {
    deletedAt: null,
    status: 'completo',
    matricula: new RegExp(`^${escapeRegExp(matricula)}$`, 'i'),
  };
  if (excludeId) filter._id = { $ne: excludeId };

  const record = await ConformidadModel.findOne(filter, { numero: 1, codigoActa: 1, cliente: 1, fecha: 1, equipo: 1 }).sort({
    fechaHora: -1,
  });

  res.json({ data: record });
});

export const patchConformidad = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as PatchConformidadInput;

  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');

  await assertOwnedByRequester(req, record);

  // Handoff cross-técnico (ver isAssignedToPendingSwap): si quien está
  // completando el POST no es el técnico que dejó la hoja en pendiente_post,
  // se registra en tecnicoIdPost — no pisa tecnicoId, es solo auditoría.
  if (body.post && String(record.tecnicoId) !== String(req.user!.usuarioId)) {
    record.tecnicoIdPost = req.user!.usuarioId as unknown as typeof record.tecnicoIdPost;
  }

  // Capturado antes de tocar el record — así el aviso de "trabajo finalizado"
  // solo sale la primera vez que se cruza a 'completo', no en cada PATCH
  // posterior (ej. el técnico reintenta subir una foto después de firmado).
  const wasCompleto = record.status === 'completo';

  if (body.post && record.status === 'borrador_pre') {
    throw new HttpError(400, 'PRE must be finished before submitting POST data');
  }

  const topLevel = ['numero', 'cliente', 'fecha', 'hora', 'matricula', 'tipoUnidad', 'instalador', 'responsableEmpresa', 'tipoServicio', 'motivoIntervencion', 'motivoIntervencionDetalle', 'actualizacionSobre', 'actualizacionNumero', 'elementosIntervenidos', 'elementosIntervenidosDetalle', 'dispositivosAccion', 'unidadNoRevisable', 'extravioEquipo', 'ubicacionEquipo', 'cambioEquipoRazon', 'cambioEquipoRazonDetalle', 'instalaSensorModulo'] as const;
  for (const key of topLevel) {
    if (body[key] !== undefined) (record as unknown as Record<string, unknown>)[key] = body[key];
  }

  if (body.ticketOdoo !== undefined) record.ticketOdoo = body.ticketOdoo as typeof record.ticketOdoo;

  // Horas reales del dispositivo: se guardan una sola vez (un reintento no las corre).
  if (body.preFinalizadoAt && !record.preFinalizadoAt) record.preFinalizadoAt = new Date(body.preFinalizadoAt);
  if (body.completadoAt && !record.completadoAt) record.completadoAt = new Date(body.completadoAt);

  if (body.pre) {
    if (body.pre.checklist) Object.assign(record.pre.checklist, body.pre.checklist);
    if (body.pre.observaciones !== undefined) record.pre.observaciones = body.pre.observaciones;
    if (body.pre.observacionesInternas !== undefined) record.pre.observacionesInternas = body.pre.observacionesInternas;
    if (body.pre.fotos !== undefined) record.pre.fotos = body.pre.fotos as typeof record.pre.fotos;
    if (body.pre.firma !== undefined) record.pre.firma = body.pre.firma as typeof record.pre.firma;
  }

  if (body.post) {
    if (body.post.checklist) Object.assign(record.post.checklist, body.post.checklist);
    if (body.post.observaciones !== undefined) record.post.observaciones = body.post.observaciones;
    if (body.post.fotos !== undefined) record.post.fotos = body.post.fotos as typeof record.post.fotos;
    if (body.post.firma !== undefined) record.post.firma = body.post.firma as typeof record.post.firma;

    // A client who refused to sign has no firma.url, but the job is still
    // finished — without the satisfaccion check, that case would leave the
    // record stuck at 'pendiente_post' forever server-side (even though the
    // técnico's own device already moved on).
    // Firma pedida por link y todavía sin llegar (o con el link vencido): la hoja se cierra igual; el envío a Odoo lo retiene la PWA.
    if (record.post.firma?.url || record.post.firma?.satisfaccion || record.post.firma?.clienteAusente || record.post.firma?.linkEnEspera || record.post.firma?.linkVencido) {
      record.status = 'completo';
    }
  }

  // Acta de equipo no encontrado: no hay POST ni firma que la cierren, la hoja queda completa apenas el técnico la termina
  // (la PWA manda completadoAt). Sin esto quedaría 'pendiente_post' para siempre.
  if (record.extravioEquipo && body.completadoAt && record.status === 'pendiente_post') record.status = 'completo';

  // Cuándo el servidor se enteró de que la hoja quedó completa (comparado con completadoAt = cuándo se firmó de verdad).
  if (!wasCompleto && record.status === 'completo' && !record.completoRecibidoAt) record.completoRecibidoAt = new Date();

  if (body.equipo) Object.assign(record.equipo, body.equipo);
  if (body.noInstalados !== undefined) {
    record.noInstalados = body.noInstalados;
    record.markModified('noInstalados');
  }
  if (body.derivacion !== undefined) {
    // Lo ya procesado (subtarea creada, aviso enviado) no se pisa: solo se actualiza lo que carga el técnico.
    const previa = record.derivacion ? { ...(record.derivacion as unknown as Record<string, unknown>) } : {};
    record.derivacion = body.derivacion
      ? ({ ...previa, requerida: body.derivacion.requerida, motivo: body.derivacion.motivo } as unknown as typeof record.derivacion)
      : null;
    record.markModified('derivacion');
  }
  if (body.verificacionEquipo) {
    record.verificacionEquipo = { ...body.verificacionEquipo, at: new Date(body.verificacionEquipo.at) } as typeof record.verificacionEquipo;
  }
  if (body.validacionUnidad !== undefined) {
    record.validacionUnidad = body.validacionUnidad
      ? ({ ...body.validacionUnidad, at: new Date(body.validacionUnidad.at) } as typeof record.validacionUnidad)
      : null;
  }

  await record.save();

  // Puente a bo4 (solo en el entorno de pruebas; en producción no actúa): la hoja como quedó, con el técnico resuelto.
  void (async () => {
    try {
      const tecnico = record.tecnicoId ? await UsuarioModel.findById(record.tecnicoId).select('nombre email').lean() : null;
      avisarConformidadBo4({ ...record.toObject(), tecnicoId: { nombre: tecnico?.nombre ?? '', email: tecnico?.email ?? '' } });
    } catch (err) {
      console.error('BO4_PUENTE_CONFORMIDAD', err instanceof Error ? err.message : err);
    }
  })();

  // Decoupled del guardado a propósito, mismo criterio que syncConformidadToOdoo
  // más abajo: si Telegram está caído o el cliente nunca hizo opt-in, eso
  // nunca debe impedir que el PATCH del técnico se guarde — notificarEstadoVisita
  // ya loguea y no tira.
  //
  // subtareaOdoo separa dos casos: sin lote, terminar ESTA hoja es terminar
  // la visita, directo. Con lote (subtareaOdoo seteado), esta unidad puede no
  // ser la última — cerrarVisitaLoteSiTodoResuelto revisa contra Odoo si ya
  // no le queda ninguna unidad PROPIA del técnico sin resolver (completa o
  // "no encontrada") y recién ahí cierra. Antes esto no se chequeaba nunca acá
  // y dependía 100% de que el técnico volviera a tocar "Finalizar visita" a
  // mano — si la tarea se reasignaba en el medio, esa ficha podía volverse
  // inalcanzable y el banner quedaba pegado para siempre.
  if (!wasCompleto && record.status === 'completo' && record.tareaOdoo?.id) {
    // Mueve la subtarea (o la tarea, si no hay lote) a la columna "Hecho" del
    // Kanban de Odoo Y pone su `state` (el circulito) en "Hecha" — ver
    // markTaskStageHecho/markTaskStateHecho. A diferencia de `stage_id` del
    // PADRE (ver markParentStageHechoIfAllChildrenResolved abajo), acá no hay
    // paso de aprobación pendiente: coordinación revisa después y mueve la
    // tarjeta a "Hecho con Producto" a mano, pero eso es una etapa de Kanban
    // más allá de "Hecho", no algo que dependa de reabrir `state`. Excepción:
    // la mitad "retiro" de un cambio_equipo partido en 2 hojas (ver
    // CambioEquipoSchema) comparte la MISMA subtarea que su pareja
    // "instalacion" — si se marcara acá, quedaría "Hecho"/"Hecha" con el
    // equipo nuevo todavía sin instalar. La mitad "instalacion" (o una hoja
    // sin cambioEquipo.rol, que es el caso normal) sí dispara el marcado.
    // Intervención que requiere otro técnico: la subtarea nueva se crea ANTES de marcar esta como Hecha, así la tarea padre
    // (lote) ve una unidad sin resolver y no pasa a Hecho. Nunca tira (ver procesarDerivacion).
    await procesarDerivacion(record);

    // La visita se cierra ANTES de tocar Odoo y sin esperarlo: marcar las tareas "Hecho" son varias llamadas seguidas
    // que, con Odoo lento o caído, tardaban más que la paciencia de la PWA (10 s). El PATCH se cortaba, la hoja no
    // figuraba como sincronizada y la visita quedaba abierta hasta el reintento. Un fallo acá se registra y no corta el
    // resto: lo de Odoo sigue igual después de responder.
    try {
      if (!record.subtareaOdoo) {
        if (record.tecnicoId) await notificarEstadoVisita(record.tareaOdoo.id, 'completo', record.tecnicoId, record.fecha, body.completadoAt);
      } else {
        // req.user!.usuarioId, no record.tecnicoId: en un handoff cross-técnico
        // (ver isAssignedToPendingSwap) quien está cerrando esta unidad ahora
        // es quien tiene la visita abierta y las subtareas propias en curso —
        // no el técnico original que dejó la hoja en pendiente_post.
        await cerrarVisitaLoteSiTodoResuelto(record.tareaOdoo.id, req.user!.usuarioId, record.fecha, body.completadoAt);
      }
    } catch (err) {
      console.error('VISITA_CIERRE_FAILED', record.tareaOdoo.id, err);
    }

    // Se responde ya: la PWA tiene confirmada la hoja y la visita cerrada, y lo de Odoo sigue sin que nadie espere.
    res.json(record);
    if (record.cambioEquipo?.rol !== 'retiro') {
      await marcarHechoEnOdoo(record.tareaOdoo.id, record.subtareaOdoo ?? null);
    }
    return;
  }

  res.json(record);
});

// Mueve a "Hecho" en Odoo la subtarea (o la tarea, si no hay lote) y, si era la última del lote, también la tarea padre.
// Nunca tira: corre después de haber respondido al técnico, así que un error solo se registra.
async function marcarHechoEnOdoo(tareaOdooId: number, subtarea: { id: number; mergedTaskIds?: number[] | null } | null): Promise<void> {
  try {
    const taskId = subtarea?.id ?? tareaOdooId;
    await markTaskStageHecho(taskId);
    await markTaskStateHecho(taskId);
    // Unidad colapsada de 2+ project.task reales (§15.9b) — cada una
    // necesita su propio `stage_id`/`state`, Odoo no sabe que son "la
    // misma unidad".
    for (const mergedId of subtarea?.mergedTaskIds ?? []) {
      await markTaskStageHecho(mergedId);
      await markTaskStateHecho(mergedId);
    }
    // Si esta era la última subtarea del lote sin resolver, la tarea padre
    // (el lote en sí) también pasa a Hecho — ver
    // markParentStageHechoIfAllChildrenResolved. No aplica a una hoja
    // suelta (sin subtareaOdoo): ahí taskId ya ES la tarea, no tiene hijos.
    if (subtarea) await markParentStageHechoIfAllChildrenResolved(tareaOdooId);
  } catch (err) {
    console.error('ODOO_MARCAR_HECHO_FAILED', tareaOdooId, err);
  }
}

// Separate from patchConformidad on purpose — this writes audit fields
// (quién y cuándo) as a side effect and is gated by area-vs-role, not by
// ownership like the técnico-facing PATCH.
export const setAltaConformidad = asyncHandler(async (req: Request, res: Response) => {
  const { area, checked } = req.body as AltaConformidadInput;

  const role = req.user!.role;
  const allowedArea = role === 'mesa_ayuda' ? 'mesaAyuda' : role === 'coordinacion' ? 'coordinacion' : null;
  if (allowedArea && area !== allowedArea) {
    throw new HttpError(403, `Tu rol solo puede marcar el check de ${allowedArea === 'mesaAyuda' ? 'mesa de ayuda' : 'coordinación'}`);
  }

  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');

  record.altaEquipo[area] = checked
    ? { checked: true, usuarioId: req.user!.usuarioId, fecha: new Date() }
    : { checked: false, usuarioId: null, fecha: null };

  await record.save();
  res.json(record);
});

// Filtro y orden del listado del panel. Lo comparten el listado y la exportación a Excel: lo que se exporta es exactamente lo que
// el listado muestra con los mismos filtros.
async function armarFiltroListado(req: Request, query: Omit<ListConformidadesQuery, 'page' | 'pageSize'>) {
  const filter: Record<string, unknown> = { deletedAt: null };

  if (req.user!.role === 'tecnico') {
    filter.tecnicoId = req.user!.usuarioId;
  } else {
    // Uno o varios técnicos ("a,b,c"); un id que no es válido simplemente no coincide con nada.
    const tecnicoIds = tecnicoIdsDeQuery(query.tecnicoId);
    if (tecnicoIds) filter.tecnicoId = { $in: tecnicoIds };
  }

  if (query.status) filter.status = query.status;
  // Las hojas viejas no tienen tipoServicio (null) y el panel las muestra como "Instalación": el filtro las incluye.
  if (query.tipoServicio) filter.tipoServicio = query.tipoServicio === 'instalacion' ? { $in: ['instalacion', null] } : query.tipoServicio;
  if (query.cambioEquipoPendiente) {
    filter.tipoServicio = 'cambio_equipo';
    filter['cambioEquipo.rol'] = { $ne: null };
    filter['cambioEquipo.parejaId'] = null;
  }
  if (query.verificacionEquipo === 'bajo_responsabilidad') filter['verificacionEquipo.avanzoBajoResponsabilidad'] = true;
  else if (query.verificacionEquipo) filter['verificacionEquipo.estado'] = query.verificacionEquipo;
  if (query.validacionUnidad) filter['validacionUnidad.estado'] = query.validacionUnidad;
  if (query.altaMesaAyuda) filter['altaEquipo.mesaAyuda.checked'] = query.altaMesaAyuda === 'hecho';
  if (query.altaCoordinacion) filter['altaEquipo.coordinacion.checked'] = query.altaCoordinacion === 'hecho';
  // Tickets cuyo responsable actual en Odoo es la persona elegida (coordinación o mesa de ayuda). Se consulta a Odoo (con caché corto).
  const responsablesOdoo = odooUserIdsDeResponsables(query.ticketResponsable);
  if (responsablesOdoo.length > 0) filter['ticketOdoo.odooId'] = { $in: await ticketIdsDeResponsables(responsablesOdoo) };
  if (query.matricula) filter.matricula = new RegExp(escapeRegExp(query.matricula), 'i');
  if (query.imei) filter['equipo.imei'] = new RegExp(escapeRegExp(query.imei), 'i');
  if (query.numero) filter.numero = new RegExp(escapeRegExp(query.numero), 'i');

  if (query.fechaDesde || query.fechaHasta) {
    const range: Record<string, Date> = {};
    if (query.fechaDesde) range.$gte = new Date(query.fechaDesde);
    if (query.fechaHasta) range.$lte = new Date(query.fechaHasta);
    filter.fechaHora = range;
  }

  if (query.search) {
    const re = new RegExp(escapeRegExp(query.search), 'i');
    // El ticket de Odoo se busca también escrito como "#41390". El código de acta (CONF-...) es el que muestra la tabla.
    const reTicket = new RegExp(escapeRegExp(query.search.trim().replace(/^#/, '')), 'i');
    filter.$or = [
      { cliente: re },
      { matricula: re },
      { instalador: re },
      { numero: re },
      { codigoActa: re },
      { 'ticketOdoo.numero': reTicket },
      { 'equipo.imei': re },
    ];
  }

  // Cuando se pide "altaMesaAyuda=hecho"/"altaCoordinacion=hecho" el caso de
  // uso es ver las últimas altas dadas — eso quiere decir ordenar por cuándo
  // se marcó el check, no por la fecha del servicio (fechaHora, el default).
  const sort: Record<string, 1 | -1> =
    query.altaMesaAyuda === 'hecho'
      ? { 'altaEquipo.mesaAyuda.fecha': -1 }
      : query.altaCoordinacion === 'hecho'
        ? { 'altaEquipo.coordinacion.fecha': -1 }
        : { fechaHora: -1 };

  return { filter, sort };
}

export const listConformidades = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListConformidadesQuery;
  const { filter, sort } = await armarFiltroListado(req, query);

  const skip = (query.page - 1) * query.pageSize;
  const [data, total] = await Promise.all([
    ConformidadModel.find(filter).sort(sort).skip(skip).limit(query.pageSize),
    ConformidadModel.countDocuments(filter),
  ]);

  res.json({
    data,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.ceil(total / query.pageSize),
  });
});

// Datos para exportar a Excel TODO lo que muestra el listado con los filtros del momento (no solo la página): las hojas del Excel ya
// armadas (conformidades, y lo instalado elemento por elemento), con una consulta liviana (sin fotos ni checklist). Hasta
// LIMITE_FILAS_EXPORT conformidades; `recortado` avisa si había más.
export const exportConformidades = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ExportConformidadesQuery;
  const { filter, sort } = await armarFiltroListado(req, query);

  const [docs, total] = await Promise.all([
    ConformidadModel.find(filter)
      .select(
        'codigoActa numero cliente responsableEmpresa tecnicoId tecnicoIdPost matricula tipoUnidad ticketOdoo.numero tareaOdoo.id subtareaOdoo.nombre ' +
          'tipoServicio motivoIntervencion motivoIntervencionDetalle actualizacionSobre actualizacionNumero dispositivosAccion unidadNoRevisable extravioEquipo ubicacionEquipo elementosIntervenidos elementosIntervenidosDetalle cambioEquipoRazon cambioEquipoRazonDetalle cambioEquipoTemporal instalaSensorModulo ' +
          'cambioEquipo.rol cambioUnidad.rol cambioUnidad.desdeRetiro.unidad fecha hora status altaEquipo equipo pre.observaciones ' +
          'post.observaciones post.fallaDetalle post.firma.satisfaccion post.firma.firmedAt post.firma.nombreFirmante post.firma.clienteAusente ' +
          'verificacionEquipo.avanzoBajoResponsabilidad validacionUnidad odooSync.status duplicado.estado',
      )
      .sort(sort)
      .limit(LIMITE_FILAS_EXPORT)
      .lean(),
    ConformidadModel.countDocuments(filter),
  ]);

  const usuarios = await UsuarioModel.find({ _id: { $in: idsDeUsuariosDe(docs as ConformidadParaExport[]) } }).select('nombre email');
  const nombres = new Map(usuarios.map((u) => [String(u._id), u.nombre || u.email || '']));
  const nombreDe = (id: unknown) => (id ? (nombres.get(String(id)) ?? '') : '');

  res.json({
    hojas: armarHojasExport(docs as ConformidadParaExport[], nombreDe),
    total,
    recortado: total > docs.length,
  });
});

export const getConformidadById = asyncHandler(async (req: Request, res: Response) => {
  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');
  await assertOwnedByRequester(req, record);
  // Destino de un cambio de unidad con el equipo entregado por el cliente: se suma el acta de la unidad vieja y el último reporte de esta unidad.
  const vinculo = await vinculoDeHojaDestino(record.toObject());
  res.json(vinculo ? { ...record.toJSON(), ...vinculo } : record);
});

// Handoff de cambio_equipo: el técnico al que Odoo le acaba de asignar una
// subtarea (o tarea, si no hay lote) puede traer a su agenda la hoja que otro
// técnico dejó en pendiente_post para esa misma unidad — reemplaza la
// búsqueda manual por patente para este caso. Devuelve la hoja completa (a
// diferencia de getRetirosPendientes, acá el objetivo es seguir trabajándola,
// no solo elegirla para vincular).
export const getCambioEquipoPorSubtarea = asyncHandler(async (req: Request, res: Response) => {
  const { subtareaOdooId, tareaOdooId } = req.query as unknown as CambioEquipoPorSubtareaQuery;

  const filter: Record<string, unknown> = {
    deletedAt: null,
    tipoServicio: 'cambio_equipo',
    status: 'pendiente_post',
  };
  if (subtareaOdooId) filter['subtareaOdoo.id'] = subtareaOdooId;
  else filter['tareaOdoo.id'] = tareaOdooId;

  const record = await ConformidadModel.findOne(filter).sort({ fechaHora: -1 });
  if (!record) {
    res.json({ data: null });
    return;
  }

  await assertOwnedByRequester(req, record);
  res.json({ data: record });
});

// Cambio de unidad completo: la otra hoja del par (vinculada por parejaId), o null si esta no es de un cambio completo o
// todavía no está vinculada.
async function parejaCambioCompleto(record: { cambioUnidad?: { completo?: boolean | null; parejaId?: unknown } | null }) {
  if (!record.cambioUnidad?.completo || !record.cambioUnidad.parejaId) return null;
  return ConformidadModel.findOne({ _id: record.cambioUnidad.parejaId, deletedAt: null });
}

// El documento del cambio completo va siempre en el mismo orden: primero la unidad vieja (origen), después la nueva (destino).
function ordenarOrigenDestino<T extends { cambioUnidad?: { rol?: string | null } | null }>(a: T, b: T): [T, T] {
  return a.cambioUnidad?.rol === 'destino' ? [b, a] : [a, b];
}

// Genera el PDF de la conformidad en memoria con Puppeteer y lo devuelve como
// stream binario (application/pdf). No se guarda en R2 ni en MongoDB — el PDF
// se produce bajo demanda cada vez. Esto elimina el almacenamiento en R2 y
// garantiza que el PDF siempre refleja el estado actual del registro.
export const generateConformidadPdf = asyncHandler(async (req: Request, res: Response) => {
  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');
  await assertOwnedByRequester(req, record);

  // Cambio de unidad completo: el PDF es el de las 2 hojas juntas (vieja y nueva), se pida por la que se pida.
  const pareja = await parejaCambioCompleto(record);
  let pareDelUsuario = false;
  if (pareja) {
    try {
      await assertOwnedByRequester(req, pareja);
      pareDelUsuario = true;
    } catch {
      // La otra hoja es de otro técnico y este usuario no la puede ver: se imprime solo la suya.
    }
  }
  const hojas = pareja && pareDelUsuario ? ordenarOrigenDestino(record, pareja) : null;
  const pdfBuffer = hojas
    ? await buildCambioCompletoPdfBuffer(hojas.map((h) => h.toObject() as unknown as PrintableConformidad))
    : await renderConformidadPdf(record.toObject() as unknown as Parameters<typeof renderConformidadPdf>[0]);

  const filename = hojas ? `Conformidad-cambio-completo-${hojas[0].numero || hojas[0].id}.pdf` : `Conformidad-${record.numero || record.id}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Content-Length', pdfBuffer.length);
  res.send(pdfBuffer);
});

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// record.fecha llega como 'YYYY-MM-DD' (ver src/shared/types.ts de la PWA) —
// se parsea a mano en vez de con `new Date()` para no arrastrar corrimiento
// de timezone, y se muestra como DD/MM/YYYY (formato ar) en vez del ISO tal
// cual, que en el mensaje del ticket se leía al revés.
function formatFechaArg(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : fecha;
}

const SATISFACCION_LABELS: Record<string, string> = {
  satisfecho: 'Firma conforme',
  insatisfecho: 'Firma disconforme',
  no_firma_insatisfecho: 'No firma por disconformidad',
};

// Decoupled from patchConformidad on purpose — Odoo being slow or down must
// never block the técnico's normal save. Mobile calls this right after a
// successful patch (and retries it independently if it fails).
//
// Envíos en curso por registro+fase. El cliente corta a los 90s (o pierde la señal) y reintenta mientras ESTA
// request sigue renderizando el PDF / subiendo a Odoo: el guard de SYNCED de abajo todavía no ve el éxito y el
// reintento adjuntaba el PDF por segunda vez al ticket. Una request que llega con otra en vuelo para lo mismo
// espera a que termine y devuelve su resultado, sin reenviar.
const odooSyncInFlight = new Map<string, Promise<unknown>>();

export const syncConformidadToOdoo = asyncHandler(async (req: Request, res: Response) => {
  const fase: 'pre' | 'completo' = req.query.fase === 'pre' ? 'pre' : 'completo';
  const syncKey = fase === 'pre' ? 'preOdooSync' : 'odooSync';
  const lockKey = `${req.params.id}:${fase}`;

  const inFlight = odooSyncInFlight.get(lockKey);
  if (inFlight) {
    await inFlight.catch(() => undefined);
    const settled = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
    if (!settled) throw new HttpError(404, 'Conformidad not found');
    await assertOwnedByRequester(req, settled);
    res.json({ [syncKey]: settled[syncKey] });
    return;
  }

  const run = runSyncConformidadToOdoo(req, res, fase, syncKey);
  odooSyncInFlight.set(lockKey, run);
  try {
    await run;
  } finally {
    if (odooSyncInFlight.get(lockKey) === run) odooSyncInFlight.delete(lockKey);
  }
});

async function runSyncConformidadToOdoo(req: Request, res: Response, fase: 'pre' | 'completo', syncKey: 'preOdooSync' | 'odooSync'): Promise<void> {
  const record = await ConformidadModel.findOne({ _id: req.params.id, deletedAt: null });
  if (!record) throw new HttpError(404, 'Conformidad not found');
  await assertOwnedByRequester(req, record);

  // ?fase=pre: adjunta al ticket el PDF solo-PRE (estado en que se encontró la
  // unidad) apenas termina el PRE, con su propio estado (preOdooSync) — el
  // odooSync de siempre sigue siendo el del PDF completo al cerrar el POST.
  if (fase === 'pre' && record.status === 'borrador_pre') throw new HttpError(400, 'El PRE todavía no se finalizó');

  // Cambio de unidad completo: las 2 hojas (vieja y nueva) viajan juntas en UN solo PDF, así que el ticket no se llena de
  // adjuntos. No se manda el PDF solo-PRE de cada hoja (el PRE ya va dentro del documento), y el envío de la hoja que cierra
  // primero espera a que cierre la otra: el que llega último manda el documento de las 2. `?solo=1` es la salida si la otra
  // hoja no se va a hacer: manda esta sola, como una hoja suelta.
  const esCambioCompleto = Boolean(record.cambioUnidad?.completo) && req.query.solo !== '1';
  if (esCambioCompleto && fase === 'pre') {
    record.preOdooSync = { status: 'SYNCED', attempts: record.preOdooSync?.attempts ?? 0, syncedAt: new Date(), lastError: '', lastAttemptAt: new Date() };
    await record.save();
    res.json({ preOdooSync: record.preOdooSync });
    return;
  }
  let pareja: Awaited<ReturnType<typeof parejaCambioCompleto>> = null;
  if (esCambioCompleto && fase === 'completo' && record.odooSync?.status !== 'SYNCED') {
    pareja = await parejaCambioCompleto(record);
    if (!pareja || pareja.status !== 'completo') {
      record.odooSync = {
        status: 'PENDING',
        attempts: record.odooSync?.attempts ?? 0,
        lastError: 'Cambio completo: se envía a Odoo, una sola vez, cuando también se cierre la hoja de la otra unidad.',
        lastAttemptAt: new Date(),
      };
      await record.save();
      res.json({ odooSync: record.odooSync });
      return;
    }
  }

  // Con las 2 hojas el ticket es el de la que lo tenga (la nueva lo hereda de la vieja, pero puede faltar en una).
  const ticketOdoo = record.ticketOdoo?.numero ? record.ticketOdoo : pareja?.ticketOdoo;
  if (!ticketOdoo?.numero) throw new HttpError(400, 'This record has no ticket de Odoo linked');

  // El PDF se publica en el ticket con la cuenta de servicio de la API, no con la cuenta de Odoo de cada técnico: así no hay
  // permisos ni contraseñas por técnico, y no hace falta que vinculen su cuenta para enviar. Quién hizo el servicio figura en
  // el resumen del mensaje ("Técnico: ...") y en el PDF.

  // Posible duplicado sin revisar: no se envía nada a Odoo hasta que coordinación lo libere (ver duplicidadUnidad.service.ts).
  // Se responde 200 con FAILED y el motivo (en vez de un 4xx) para que la PWA lo muestre sin descartar nada.
  if (record.duplicado?.estado === 'pendiente') {
    record[syncKey] = {
      status: 'FAILED',
      attempts: record[syncKey]?.attempts ?? 0,
      lastError: 'Posible duplicado: otra hoja de esta unidad ya existe. Coordinación debe revisarla antes de enviarse a Odoo.',
      lastAttemptAt: new Date(),
    };
    await record.save();
    res.json({ [syncKey]: record[syncKey] });
    return;
  }

  // Envío único: un registro ya SYNCED nunca se reenvía (no hay force). El correo al cliente sale con cada post.
  if (record[syncKey]?.status === 'SYNCED') {
    res.json({ [syncKey]: record[syncKey] });
    return;
  }

  const ticketId = ticketOdoo.odooId ?? Number(ticketOdoo.numero);
  if (!Number.isFinite(ticketId)) {
    record[syncKey] = {
      status: 'FAILED',
      attempts: (record[syncKey]?.attempts ?? 0) + 1,
      lastError: 'Ticket sin id numérico válido',
      lastAttemptAt: new Date(),
    };
    await record.save();
    res.json({ [syncKey]: record[syncKey] });
    return;
  }

  // ticketOdoo llega del PATCH general (el técnico lo tipea/elige al vincular
  // el ticket) y nunca se re-valida contra Odoo después de eso — sin este
  // chequeo, un id manipulado o simplemente viejo/borrado terminaba
  // intentando adjuntar el PDF a un ticket que ya no existe, o a uno
  // cualquiera con solo ese número.
  const ticket = await verifyTicketExists(ticketId);
  if (!ticket) {
    record[syncKey] = {
      status: 'FAILED',
      attempts: (record[syncKey]?.attempts ?? 0) + 1,
      lastError: 'El ticket de Odoo vinculado ya no existe',
      lastAttemptAt: new Date(),
    };
    await record.save();
    res.json({ [syncKey]: record[syncKey] });
    return;
  }

  const satisfaccion = record.post.firma?.satisfaccion;
  const motivo = record.post.firma?.motivo;
  const preFalla = record.pre?.fallaDetalle ? `<p><b>Falla notificada (PRE):</b> ${esc(record.pre.fallaDetalle)}</p>` : '';
  const postFalla = record.post?.fallaDetalle ? `<p><b>Falla notificada (POST):</b> ${esc(record.post.fallaDetalle)}</p>` : '';
  const preAirbag = record.pre?.item6AirbagDetalle ? `<p><b>Luz de airbag (PRE):</b> ${esc(record.pre.item6AirbagDetalle)}</p>` : '';
  const postAirbag = record.post?.item6AirbagDetalle ? `<p><b>Luz de airbag (POST):</b> ${esc(record.post.item6AirbagDetalle)}</p>` : '';
  const preGuine = record.pre?.item6GuineDetalle ? `<p><b>Luces de guiñe (PRE):</b> ${esc(record.pre.item6GuineDetalle)}</p>` : '';
  const postGuine = record.post?.item6GuineDetalle ? `<p><b>Luces de guiñe (POST):</b> ${esc(record.post.item6GuineDetalle)}</p>` : '';
  const preAlternador = record.pre?.item6AlternadorDetalle ? `<p><b>Luz de alternador (PRE):</b> ${esc(record.pre.item6AlternadorDetalle)}</p>` : '';
  const postAlternador = record.post?.item6AlternadorDetalle ? `<p><b>Luz de alternador (POST):</b> ${esc(record.post.item6AlternadorDetalle)}</p>` : '';
  const prePresion = record.pre?.item6PresionDetalle ? `<p><b>Luz de presión de aceite (PRE):</b> ${esc(record.pre.item6PresionDetalle)}</p>` : '';
  const postPresion = record.post?.item6PresionDetalle ? `<p><b>Luz de presión de aceite (POST):</b> ${esc(record.post.item6PresionDetalle)}</p>` : '';
  const preTemp = record.pre?.item6TempDetalle ? `<p><b>Luz de temperatura (PRE):</b> ${esc(record.pre.item6TempDetalle)}</p>` : '';
  const postTemp = record.post?.item6TempDetalle ? `<p><b>Luz de temperatura (POST):</b> ${esc(record.post.item6TempDetalle)}</p>` : '';
  const preItem7 = record.pre?.item7Detalle ? `<p><b>Tornillos de panel/tablero (PRE):</b> ${esc(record.pre.item7Detalle)}</p>` : '';
  const postItem7 = record.post?.item7Detalle ? `<p><b>Tornillos de panel/tablero (POST):</b> ${esc(record.post.item7Detalle)}</p>` : '';
  const preItem8 = record.pre?.item8Detalle ? `<p><b>Tapizados (PRE):</b> ${esc(record.pre.item8Detalle)}</p>` : '';
  const postItem8 = record.post?.item8Detalle ? `<p><b>Tapizados (POST):</b> ${esc(record.post.item8Detalle)}</p>` : '';
  // Productos de la orden que no se instalaron/retiraron en el lugar y por qué: es lo que coordinación y comercial necesitan
  // para dar de baja el producto de la orden (o ajustar la factura). Solo en la hoja completa.
  const noInstalados = Object.entries((record.noInstalados ?? {}) as Record<string, string>);
  const noInstaladosHtml =
    fase !== 'pre' && noInstalados.length
      ? `<p><b>No se instaló / no se retiró (dar de baja de la orden):</b></p><ul>${noInstalados
          .map(([k, motivo]) => `<li>${esc(EQUIP_ITEM_PHOTO_LABEL[k] ?? k)} — ${esc(motivo)}</li>`)
          .join('')}</ul>`
      : '';
  const hojasCambioCompleto = pareja ? ordenarOrigenDestino(record, pareja) : null;
  const titulo = hojasCambioCompleto
    ? 'Cambio de unidad completo: hojas de conformidad completadas'
    : fase === 'pre'
      ? 'Revisión inicial (PRE) de la unidad'
      : 'Hoja de conformidad completada';
  const unidadesHtml = hojasCambioCompleto
    ? `<p>Unidad vieja (se retira el equipo): ${esc(hojasCambioCompleto[0].matricula)}<br>Unidad nueva (se instala el equipo nuevo): ${esc(hojasCambioCompleto[1].matricula)}</p>`
    : '';
  const resumenHtml = `<p><b>${titulo}</b> — ${esc(record.cliente)}${hojasCambioCompleto ? '' : ` (${esc(record.matricula)})`}</p>
    ${unidadesHtml}
    <p>Fecha: ${esc(formatFechaArg(record.fecha))} ${esc(record.hora)}<br>Técnico: ${esc(record.instalador)}</p>
    ${fase === 'pre' ? '' : satisfaccion ? `<p>Estado de firma: ${esc(SATISFACCION_LABELS[satisfaccion] ?? satisfaccion)}</p>` : ''}
    ${fase === 'pre' ? '' : motivo ? `<p>Motivo: ${esc(motivo)}</p>` : ''}
    ${fase === 'pre' ? (record.pre.firma?.clienteAusente ? '<p>Cliente ausente</p>' : '') : record.post.firma?.clienteAusente ? '<p>Cliente ausente</p>' : ''}
    ${preFalla}
    ${fase === 'pre' ? '' : postFalla}
    ${preAirbag}
    ${fase === 'pre' ? '' : postAirbag}
    ${preGuine}
    ${fase === 'pre' ? '' : postGuine}
    ${preAlternador}
    ${fase === 'pre' ? '' : postAlternador}
    ${prePresion}
    ${fase === 'pre' ? '' : postPresion}
    ${preTemp}
    ${fase === 'pre' ? '' : postTemp}
    ${preItem7}
    ${fase === 'pre' ? '' : postItem7}
    ${preItem8}
    ${fase === 'pre' ? '' : postItem8}
    ${noInstaladosHtml}
    `;

  try {
    // Generar el PDF en memoria para adjuntarlo a Odoo — no se guarda en R2.
    const pdfBuffer = hojasCambioCompleto
      ? await buildCambioCompletoPdfBuffer(hojasCambioCompleto.map((h) => h.toObject() as unknown as PrintableConformidad))
      : await renderConformidadPdf(record.toObject() as unknown as Parameters<typeof renderConformidadPdf>[0], { soloPre: fase === 'pre' });
    await pushConformidadToTicket({
      ticketId,
      pdfBuffer,
      fileName: hojasCambioCompleto
        ? `hoja_conformidad_cambio_completo_${hojasCambioCompleto[0].codigoActa}_${hojasCambioCompleto[1].codigoActa}.pdf`
        : fase === 'pre'
          ? `pre_conformidad_${record.codigoActa}.pdf`
          : `hoja_conformidad_${record.codigoActa}.pdf`,
      resumenHtml,
    });
    record[syncKey] = {
      status: 'SYNCED',
      attempts: (record[syncKey]?.attempts ?? 0) + 1,
      syncedAt: new Date(),
      lastError: '',
      lastAttemptAt: new Date(),
    };
    // El documento ya incluye la otra hoja: queda enviada también, así no se vuelve a mandar cuando reintente.
    if (pareja) {
      await ConformidadModel.updateOne(
        { _id: pareja._id },
        { $set: { odooSync: { status: 'SYNCED', attempts: (pareja.odooSync?.attempts ?? 0) + 1, syncedAt: new Date(), lastError: '', lastAttemptAt: new Date() } } },
      );
    }
  } catch (err) {
    const message = err instanceof OdooError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err);
    console.error('ODOO_SYNC_FAILURE', record.id, message);
    record[syncKey] = {
      status: 'FAILED',
      attempts: (record[syncKey]?.attempts ?? 0) + 1,
      lastError: message,
      lastAttemptAt: new Date(),
    };
  }

  await record.save();
  res.json({ [syncKey]: record[syncKey] });
}

export const deleteConformidad = asyncHandler(async (req: Request, res: Response) => {
  const record = await ConformidadModel.findOneAndUpdate(
    { _id: req.params.id, deletedAt: null },
    { $set: { deletedAt: new Date() } },
    { new: true },
  );
  if (!record) throw new HttpError(404, 'Conformidad not found');
  await audit(req, 'conformidad.delete', String(record._id), { numero: record.numero });
  res.status(204).send();
});
