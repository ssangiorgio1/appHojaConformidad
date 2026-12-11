import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { AuditoriaModel } from '../models/Auditoria.js';
import { ConformidadModel } from '../models/Conformidad.js';
import { UsuarioModel } from '../models/Usuario.js';
import { armarPasos, coincideSerie, PASO_CLAVES, PASOS_PLANTILLA, pasosSinResolver, puntajeSugerido, resultadoDe, type PasoAuditoria } from '../services/auditoria.logic.js';
import type { AsignarAuditoriaInput, AuditablesQuery, CerrarAuditoriaInput, GuardarAuditoriaInput, ListAuditoriasQuery, PropiaAuditoriaInput } from '../schemas/auditoria.schema.js';

const GESTION = ['coordinacion', 'admin', 'superadmin'];
const ACTIVAS: Array<'pendiente' | 'en_curso' | 'hecha'> = ['pendiente', 'en_curso', 'hecha'];

// Solo los técnicos con el permiso de auditor (Usuario.esAuditor) entran a las rutas del auditor.
export const requireAuditor = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const u = await UsuarioModel.findById(req.user!.usuarioId).select('esAuditor activo').lean();
  if (!u?.activo || !u.esAuditor) {
    res.status(403).json({ error: 'Insufficient permissions' });
    return;
  }
  next();
});

const esGestion = (req: Request) => GESTION.includes(req.user!.role);
const idDe = (v: unknown) => String(v);

async function auditoriaVisible(req: Request) {
  const a = await AuditoriaModel.findById(req.params.id);
  if (!a) throw new HttpError(404, 'Auditoría no encontrada');
  if (!esGestion(req) && idDe(a.auditorId) !== idDe(req.user!.usuarioId)) throw new HttpError(404, 'Auditoría no encontrada');
  return a;
}

async function conformidadAuditable(conformidadId: string, auditorId: string) {
  const conf = await ConformidadModel.findById(conformidadId).lean();
  if (!conf) throw new HttpError(404, 'Conformidad no encontrada');
  if (conf.status !== 'completo') throw new HttpError(400, 'Solo se auditan servicios ya completos');
  if (!conf.tecnicoId) throw new HttpError(400, 'La hoja no tiene técnico asignado');
  if (idDe(conf.tecnicoId) === auditorId || idDe(conf.tecnicoIdPost) === auditorId) {
    throw new HttpError(400, 'Un auditor no puede auditar sus propios servicios');
  }
  if (await AuditoriaModel.exists({ conformidadId: conf._id, estado: { $in: ACTIVAS } })) {
    throw new HttpError(409, 'Este servicio ya tiene una auditoría');
  }
  const tecnico = conf.tecnicoId ? await UsuarioModel.findById(conf.tecnicoId).select('nombre').lean() : null;
  return { conf, tecnicoId: conf.tecnicoId, tecnicoNombre: tecnico?.nombre || conf.instalador || '' };
}

function datosDeServicio(conf: Record<string, unknown>) {
  return {
    codigoActa: String(conf.codigoActa ?? ''),
    cliente: String(conf.cliente ?? ''),
    matricula: String(conf.matricula ?? ''),
    fecha: String(conf.fecha ?? ''),
    tipoServicio: (conf.tipoServicio as string | null) ?? null,
  };
}

// --- Coordinación ---------------------------------------------------------------------------------------------------

// Coordinación deja una auditoría asignada a un auditor.
export const asignarAuditoria = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as AsignarAuditoriaInput;
  const auditor = await UsuarioModel.findById(body.auditorId).select('nombre esAuditor activo').lean();
  if (!auditor?.activo || !auditor.esAuditor) throw new HttpError(400, 'Ese usuario no es auditor');
  const { conf, tecnicoId, tecnicoNombre } = await conformidadAuditable(body.conformidadId, body.auditorId);

  const a = await AuditoriaModel.create({
    conformidadId: conf._id,
    servicio: datosDeServicio(conf as unknown as Record<string, unknown>),
    tecnicoId,
    tecnicoNombre,
    auditorId: auditor._id,
    auditorNombre: auditor.nombre,
    origen: 'asignada',
    asignadaPor: req.user!.usuarioId,
    nota: body.nota ?? '',
    venceAt: body.venceAt ?? null,
    estado: 'pendiente',
    pasos: armarPasos(conf as unknown as Record<string, unknown>),
  });
  res.status(201).json(a.toObject());
});

export const listAuditorias = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as unknown as ListAuditoriasQuery;
  const filtro: Record<string, unknown> = {};
  if (q.estado) filtro.estado = q.estado;
  if (q.tecnicoId) filtro.tecnicoId = new Types.ObjectId(q.tecnicoId);
  if (q.auditorId) filtro.auditorId = new Types.ObjectId(q.auditorId);
  const items = await AuditoriaModel.find(filtro).sort({ updatedAt: -1 }).limit(q.limit).lean();
  res.json({ items });
});

// Promedio de puntaje por técnico (solo auditorías hechas) y cuántas lo respaldan.
export const resumenTecnicos = asyncHandler(async (_req: Request, res: Response) => {
  const items = await AuditoriaModel.aggregate([
    { $match: { estado: 'hecha' } },
    {
      $group: {
        _id: '$tecnicoId',
        tecnicoNombre: { $last: '$tecnicoNombre' },
        auditorias: { $sum: 1 },
        promedio: { $avg: '$puntaje' },
        conObservaciones: { $sum: { $cond: [{ $eq: ['$resultado', 'con_observaciones'] }, 1, 0] } },
        ultima: { $max: '$cerradaAt' },
      },
    },
    { $project: { _id: 0, tecnicoId: '$_id', tecnicoNombre: 1, auditorias: 1, conObservaciones: 1, ultima: 1, promedio: { $round: ['$promedio', 2] } } },
    { $sort: { promedio: -1, auditorias: -1 } },
  ]);
  res.json({ items });
});

export const cancelarAuditoria = asyncHandler(async (req: Request, res: Response) => {
  const a = await AuditoriaModel.findById(req.params.id);
  if (!a) throw new HttpError(404, 'Auditoría no encontrada');
  if (a.estado === 'hecha' || a.estado === 'cancelada') throw new HttpError(409, 'Esta auditoría ya está cerrada');
  a.estado = 'cancelada';
  await a.save();
  res.json(a.toObject());
});

// --- Auditor --------------------------------------------------------------------------------------------------------

export const plantillaAuditoria = (_req: Request, res: Response) => {
  res.json({ pasos: PASOS_PLANTILLA.map(({ clave, titulo, pregunta, pideDato, lista, peso }) => ({ clave, titulo, pregunta, pideDato, lista, peso })) });
};

// Servicios completos de otros técnicos, para abrir una auditoría por iniciativa propia (buscar por patente, cliente o N° de acta).
export const listAuditables = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as unknown as AuditablesQuery;
  const yo = req.user!.usuarioId;
  // Las desinstalaciones no se buscan para auditar (el equipo ya no está en la unidad); coordinación igual puede asignarlas.
  const filtro: Record<string, unknown> = { status: 'completo', tipoServicio: { $ne: 'desinstalacion' }, tecnicoId: { $ne: yo }, tecnicoIdPost: { $ne: yo } };
  if (q.q) {
    const rx = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filtro.$or = [{ matricula: rx }, { cliente: rx }, { codigoActa: rx }];
  }
  const convs = await ConformidadModel.find(filtro)
    .select('codigoActa cliente matricula fecha tipoServicio tecnicoId instalador')
    .sort({ fechaHora: -1 })
    .limit(q.limit)
    .lean();
  const auditados = new Set(
    (await AuditoriaModel.find({ conformidadId: { $in: convs.map((c) => c._id) }, estado: { $in: ACTIVAS } }).select('conformidadId').lean()).map((a) => idDe(a.conformidadId)),
  );
  const nombres = new Map(
    (await UsuarioModel.find({ _id: { $in: convs.map((c) => c.tecnicoId).filter(Boolean) } }).select('nombre').lean()).map((u) => [idDe(u._id), u.nombre]),
  );
  res.json({
    items: convs.map((c) => ({
      conformidadId: c._id,
      ...datosDeServicio(c as unknown as Record<string, unknown>),
      tecnicoNombre: nombres.get(idDe(c.tecnicoId)) || c.instalador || '',
      yaAuditada: auditados.has(idDe(c._id)),
    })),
  });
});

export const listMias = asyncHandler(async (req: Request, res: Response) => {
  const items = await AuditoriaModel.find({ auditorId: req.user!.usuarioId, estado: { $ne: 'cancelada' } })
    .sort({ estado: 1, venceAt: 1, updatedAt: -1 })
    .limit(200)
    .lean();
  res.json({ items });
});

// El auditor abre por su cuenta una auditoría de una unidad que no tenía asignada. Queda marcada origen 'propia'.
export const crearPropia = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as PropiaAuditoriaInput;
  const yo = await UsuarioModel.findById(req.user!.usuarioId).select('nombre').lean();
  const { conf, tecnicoId, tecnicoNombre } = await conformidadAuditable(body.conformidadId, idDe(req.user!.usuarioId));
  const a = await AuditoriaModel.create({
    conformidadId: conf._id,
    servicio: datosDeServicio(conf as unknown as Record<string, unknown>),
    tecnicoId,
    tecnicoNombre,
    auditorId: req.user!.usuarioId,
    auditorNombre: yo?.nombre ?? '',
    origen: 'propia',
    estado: 'en_curso',
    iniciadaAt: new Date(),
    pasos: armarPasos(conf as unknown as Record<string, unknown>),
  });
  res.status(201).json(a.toObject());
});

// La auditoría junto con la hoja que se audita (controles, fotos y equipo tal como los cargó el técnico), para que el auditor la
// compare con la unidad. El auditor no es dueño de la hoja, así que no puede pedirla por /conformidades: llega por acá. Sin firmas
// ni datos de envío a Odoo.
export const getAuditoria = asyncHandler(async (req: Request, res: Response) => {
  const a = await auditoriaVisible(req);
  const conf = await ConformidadModel.findById(a.conformidadId).lean();
  const sin = (o: unknown, claves: string[]) => Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([k]) => !claves.includes(k)));
  let hoja: Record<string, unknown> | null = null;
  if (conf) {
    const resto = sin(conf, ['odooSync', 'preOdooSync', 'pdfReporte', 'duplicado', 'altaEquipo']);
    hoja = { ...resto, pre: sin(resto.pre, ['firma']), post: sin(resto.post, ['firma']) };
  }
  const doc = a.toObject();
  res.json({ ...doc, pasos: doc.pasos.filter((p) => (PASO_CLAVES as string[]).includes(p.clave)), hoja });
});

// Guarda el avance del paso a paso. Se puede llamar las veces que haga falta mientras no esté cerrada.
export const guardarAuditoria = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as GuardarAuditoriaInput;
  const a = await auditoriaVisible(req);
  if (idDe(a.auditorId) !== idDe(req.user!.usuarioId)) throw new HttpError(403, 'Solo el auditor asignado puede completarla');
  if (a.estado === 'hecha' || a.estado === 'cancelada') throw new HttpError(409, 'Esta auditoría ya está cerrada');

  // Pasos de una versión anterior de la plantilla (ya no existen) se descartan.
  a.pasos.splice(0, a.pasos.length, ...a.pasos.filter((p) => (PASO_CLAVES as string[]).includes(p.clave)));

  for (const entrada of body.pasos) {
    const paso = a.pasos.find((p) => p.clave === entrada.clave);
    if (!paso) continue;
    paso.estado = entrada.estado;
    if (entrada.encontrado !== undefined) {
      paso.encontrado = entrada.encontrado;
      if (entrada.clave === 'equipo') paso.coincide = coincideSerie(paso.declarado.replace(/^N°\s*/, ''), entrada.encontrado);
    }
    if (entrada.comentario !== undefined) paso.comentario = entrada.comentario;
    if (entrada.discrepancias !== undefined) paso.discrepancias.splice(0, paso.discrepancias.length, ...new Set(entrada.discrepancias));
    if (entrada.motivos !== undefined) paso.motivos.splice(0, paso.motivos.length, ...entrada.motivos);
    // Solo se conserva el motivo de lo que sigue marcado.
    if (paso.motivos.some((m) => !paso.discrepancias.includes(m.item))) {
      paso.motivos.splice(0, paso.motivos.length, ...paso.motivos.filter((m) => paso.discrepancias.includes(m.item)));
    }
    // Marcar algo que no coincide es una observación, aunque se haya tocado "Conforme".
    if (paso.discrepancias.length > 0 && paso.estado === 'ok') paso.estado = 'observacion';
    if (entrada.fotos !== undefined) paso.fotos.splice(0, paso.fotos.length, ...entrada.fotos);
  }
  if (a.estado === 'pendiente') {
    a.estado = 'en_curso';
    a.iniciadaAt = new Date();
  }
  a.puntajeSugerido = puntajeSugerido(a.pasos as unknown as PasoAuditoria[]);
  await a.save();
  res.json(a.toObject());
});

export const cerrarAuditoria = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CerrarAuditoriaInput;
  const a = await auditoriaVisible(req);
  if (idDe(a.auditorId) !== idDe(req.user!.usuarioId)) throw new HttpError(403, 'Solo el auditor asignado puede cerrarla');
  if (a.estado === 'hecha' || a.estado === 'cancelada') throw new HttpError(409, 'Esta auditoría ya está cerrada');

  const sinResolver = pasosSinResolver(a.pasos as unknown as PasoAuditoria[]);
  if (sinResolver.length) throw new HttpError(400, `Faltan pasos por resolver: ${sinResolver.join(', ')}`);
  const equipo = a.pasos.find((p) => p.clave === 'equipo');
  // En una desinstalación el equipo ya se retiró: el N° no es obligatorio.
  if (equipo && equipo.estado !== 'na' && a.servicio?.tipoServicio !== 'desinstalacion' && !equipo.encontrado.trim()) throw new HttpError(400, 'Falta el N° del equipo que ves en la unidad');
  if (body.puntaje <= 3 && !body.comentarioGeneral?.trim()) throw new HttpError(400, 'Con puntaje de 3 o menos hace falta un comentario general');

  a.puntajeSugerido = puntajeSugerido(a.pasos as unknown as PasoAuditoria[]);
  a.puntaje = body.puntaje;
  a.resultado = resultadoDe(a.pasos as unknown as PasoAuditoria[]);
  a.comentarioGeneral = body.comentarioGeneral ?? '';
  a.estado = 'hecha';
  a.cerradaAt = new Date();
  if (!a.iniciadaAt) a.iniciadaAt = a.cerradaAt;
  await a.save();
  res.json(a.toObject());
});
