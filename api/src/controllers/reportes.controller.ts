import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../middleware/error.middleware.js';
import { getReporteVisitas, getReporteTecnicos } from '../services/reportes.service.js';
import { OdooError } from '../services/odooErrors.js';
import type { ExportTrabajosTecnicoQuery, ReporteVisitasQuery } from '../schemas/reporte.schema.js';
import { ConformidadModel } from '../models/Conformidad.js';
import { RetiroEquipoModel } from '../models/RetiroEquipo.js';
import { SubtareaIncidenciaModel } from '../models/SubtareaIncidencia.js';
import { UsuarioModel } from '../models/Usuario.js';
import {
  armarTrabajosTecnico,
  claveHojaDelDia,
  type ConformidadParaTrabajos,
  type IncidenciaParaTrabajos,
  type RetiroParaTrabajos,
} from '../services/trabajosTecnicoExport.service.js';

export const listReporteVisitas = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ReporteVisitasQuery;
  const result = await getReporteVisitas(query);
  res.json(result);
});

export const listReporteTecnicos = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ReporteVisitasQuery;
  try {
    const data = await getReporteTecnicos(query);
    res.json({ data });
  } catch (err) {
    if (err instanceof OdooError) throw new HttpError(err.code === 'AUTH_FAILED' ? 400 : 502, err.message);
    throw err;
  }
});

const escapeRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sumarDias = (iso: string, dias: number) => new Date(Date.parse(iso) + dias * 864e5).toISOString().slice(0, 10);

// Excel de trabajos de un técnico en un período: conformidades (trabajos hechos), visitas fallidas / reprogramaciones y retiros de equipo,
// en una sola hoja con tres tablas. Solo lectura. Devuelve la hoja ya armada; el panel arma el .xlsx en el navegador.
export const exportTrabajosTecnico = asyncHandler(async (req: Request, res: Response) => {
  const { tecnicoId, fechaDesde, fechaHasta } = req.query as unknown as ExportTrabajosTecnicoQuery;
  const tecnico = await UsuarioModel.findById(tecnicoId).select('nombre email role');
  if (!tecnico) throw new HttpError(404, 'Técnico no encontrado');
  const nombre = tecnico.nombre || tecnico.email || '';

  // 2 días de margen en cada borde: la madrugada del primer/último día cae en el día anterior (el filtro fino es diaDeTurno).
  const conformidades = (await ConformidadModel.find({
    deletedAt: null,
    status: { $ne: 'borrador_pre' },
    fecha: { $gte: sumarDias(fechaDesde, -2), $lte: sumarDias(fechaHasta, 2) },
    $or: [{ tecnicoId }, { tecnicoIdPost: tecnicoId }, ...(nombre ? [{ instalador: { $regex: `^${escapeRegex(nombre)}$`, $options: 'i' } }] : [])],
  })
    .select(
      'codigoActa fecha hora status cliente matricula tipoUnidad tipoServicio motivoIntervencion cambioEquipoRazon motivoIntervencionDetalle actualizacionSobre actualizacionNumero ' +
        'equipo elementosIntervenidos elementosIntervenidosDetalle cambioUnidad.rol cambioUnidad.parejaId pre.observaciones post.observaciones ubicacionEquipo ' +
        'unidadNoRevisable extravioEquipo tecnicoId tecnicoIdPost instalador ticketOdoo.numero subtareaOdoo.id subtareaOdoo.mergedTaskIds',
    )
    .sort({ fecha: 1, hora: 1 })
    .lean()) as unknown as ConformidadParaTrabajos[];

  const incidencias = (await SubtareaIncidenciaModel.find({ tecnicoId, fecha: { $gte: fechaDesde, $lte: fechaHasta } })
    .sort({ fecha: 1 })
    .lean()) as unknown as IncidenciaParaTrabajos[];
  const retiros = (await RetiroEquipoModel.find({ tecnicoId, fecha: { $gte: fechaDesde, $lte: fechaHasta } })
    .sort({ fecha: 1 })
    .lean()) as unknown as RetiroParaTrabajos[];

  // Hojas (de cualquier técnico) de las unidades con incidencia ese mismo día: si existen, la visita no fue fallida.
  const subtareaIds = [...new Set(incidencias.map((i) => i.subtareaOdooId).filter((x): x is number => typeof x === 'number'))];
  const hojasDeEsasUnidades = subtareaIds.length
    ? await ConformidadModel.find({
        deletedAt: null,
        status: { $ne: 'borrador_pre' },
        'subtareaOdoo.id': { $in: subtareaIds },
        fecha: { $gte: fechaDesde, $lte: fechaHasta },
      })
        .select('fecha subtareaOdoo.id')
        .lean()
    : [];
  const hojasDelDia = new Set(hojasDeEsasUnidades.map((h) => claveHojaDelDia(h.subtareaOdoo?.id, h.fecha)));

  // Parejas de cambio de unidad (pueden estar fuera del período) y nombres de quien hizo PRE/POST.
  const parejaIds = [...new Set(conformidades.map((c) => c.cambioUnidad?.parejaId).filter(Boolean).map(String))];
  const parejasDocs = parejaIds.length ? await ConformidadModel.find({ _id: { $in: parejaIds } }).select('codigoActa fecha').lean() : [];
  const parejas = new Map(parejasDocs.map((p) => [String(p._id), { codigoActa: p.codigoActa, fecha: p.fecha }]));
  const otrosIds = [...new Set(conformidades.flatMap((c) => [c.tecnicoId, c.tecnicoIdPost]).filter(Boolean).map(String))];
  const usuarios = await UsuarioModel.find({ _id: { $in: otrosIds } }).select('nombre email');
  const nombres = new Map(usuarios.map((u) => [String(u._id), u.nombre || u.email || '']));

  const { hoja, resumen } = armarTrabajosTecnico({
    tecnicoNombre: nombre,
    tecnicoId,
    desde: fechaDesde,
    hasta: fechaHasta,
    conformidades,
    incidencias,
    retiros,
    parejas,
    hojasDelDia,
    nombreDe: (id) => (id ? (nombres.get(String(id)) ?? '') : ''),
  });
  res.json({ tecnico: nombre, hojas: [hoja], resumen });
});
