import { ConformidadModel } from '../models/Conformidad.js';
import { RetiroEquipoModel } from '../models/RetiroEquipo.js';
import { SubtareaIncidenciaModel } from '../models/SubtareaIncidencia.js';

// Cambio de unidad en el que el cliente desinstaló el equipo y lo entregó (acta de retiro/entrega) y el técnico lo instala en otra unidad:
// la unidad vieja queda con un ACTA y la nueva con una HOJA (`cambioUnidad.desdeRetiro.clientId` = `clientId` del acta). Para que en el
// panel se siga el hilo completo sin ir y volver entre Actas y Conformidades, estas funciones arman el resumen de cada lado para mostrarlo en
// el otro, junto con el estado del último reporte de la unidad nueva (no se pudo instalar, se reprogramó, etc.).

export interface IncidenciaResumen {
  tipo: string;
  estado: string;
  motivo: string;
  fecha: string;
  propuestaInicio: string | null;
  propuestaFin: string | null;
  motivoRechazo: string;
  motivoCancelacion: string;
}

export interface DestinoResumen {
  _id: string;
  numero: string;
  codigoActa: string;
  matricula: string;
  status: string;
  fecha: string;
  subtareaOdooId: number | null;
  // Último reporte de la unidad nueva (si el técnico reportó que no estaba, que reprograma, etc.); null si no hay.
  incidencia: IncidenciaResumen | null;
}

export interface ActaOrigenResumen {
  _id: string;
  fecha: string;
  subtareaNombre: string;
  clienteNombre: string;
  equipo: { numero: string; imei: string; estado: string };
  entregoNombre: string;
  observaciones: string;
  firmaUrl: string | null;
  pdfAt: string | null;
  tareaOdooId: number | null;
}

const iso = (d: unknown): string | null => (d instanceof Date ? d.toISOString() : d ? String(d) : null);

// Lógica pura (testeable): de varias incidencias de una unidad se queda con la más reciente.
export function ultimaIncidencia<T extends { createdAt?: Date | string | null }>(lista: T[]): T | null {
  if (lista.length === 0) return null;
  return [...lista].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())[0];
}

type IncidenciaDoc = {
  subtareaOdooId: number;
  tipo?: string;
  estado?: string;
  motivo?: string;
  fecha?: string;
  propuestaInicio?: Date | null;
  propuestaFin?: Date | null;
  motivoRechazo?: string;
  motivoCancelacion?: string;
  createdAt?: Date;
};

export function resumirIncidencia(i: IncidenciaDoc | null): IncidenciaResumen | null {
  if (!i) return null;
  return {
    tipo: i.tipo ?? 'no_encontrada',
    estado: i.estado ?? 'pendiente_reprogramar',
    motivo: i.motivo ?? '',
    fecha: i.fecha ?? '',
    propuestaInicio: iso(i.propuestaInicio),
    propuestaFin: iso(i.propuestaFin),
    motivoRechazo: i.motivoRechazo ?? '',
    motivoCancelacion: i.motivoCancelacion ?? '',
  };
}

async function incidenciasPorSubtarea(subtareaIds: number[]): Promise<Map<number, IncidenciaDoc>> {
  const ids = [...new Set(subtareaIds)];
  if (ids.length === 0) return new Map();
  const docs = (await SubtareaIncidenciaModel.find({ subtareaOdooId: { $in: ids } }).lean()) as unknown as IncidenciaDoc[];
  const porId = new Map<number, IncidenciaDoc[]>();
  for (const d of docs) porId.set(d.subtareaOdooId, [...(porId.get(d.subtareaOdooId) ?? []), d]);
  const ultimas = new Map<number, IncidenciaDoc>();
  for (const [id, lista] of porId) {
    const u = ultimaIncidencia(lista);
    if (u) ultimas.set(id, u);
  }
  return ultimas;
}

// Para el listado de actas: la hoja de la unidad nueva de cada acta (por `clientId` del acta).
export async function destinosDeActas(clientIds: string[]): Promise<Map<string, DestinoResumen>> {
  const ids = clientIds.filter(Boolean);
  const salida = new Map<string, DestinoResumen>();
  if (ids.length === 0) return salida;
  const hojas = (await ConformidadModel.find(
    { 'cambioUnidad.desdeRetiro.clientId': { $in: ids }, deletedAt: null },
    { numero: 1, codigoActa: 1, matricula: 1, status: 1, fecha: 1, subtareaOdoo: 1, cambioUnidad: 1 },
  ).lean()) as unknown as Array<{
    _id: unknown;
    numero?: string;
    codigoActa?: string;
    matricula?: string;
    status?: string;
    fecha?: string;
    subtareaOdoo?: { id?: number } | null;
    cambioUnidad?: { desdeRetiro?: { clientId?: string } | null } | null;
  }>;
  const incidencias = await incidenciasPorSubtarea(hojas.map((h) => h.subtareaOdoo?.id).filter((x): x is number => typeof x === 'number'));
  for (const h of hojas) {
    const clientId = h.cambioUnidad?.desdeRetiro?.clientId;
    if (!clientId) continue;
    const subtareaId = h.subtareaOdoo?.id ?? null;
    salida.set(clientId, {
      _id: String(h._id),
      numero: h.numero ?? '',
      codigoActa: h.codigoActa ?? '',
      matricula: h.matricula ?? '',
      status: h.status ?? '',
      fecha: h.fecha ?? '',
      subtareaOdooId: subtareaId,
      incidencia: subtareaId != null ? resumirIncidencia(incidencias.get(subtareaId) ?? null) : null,
    });
  }
  return salida;
}

// Para el detalle de una hoja destino: el acta de la unidad vieja de la que salió el equipo y el último reporte de esta unidad.
export async function vinculoDeHojaDestino(
  hoja: { cambioUnidad?: { desdeRetiro?: { clientId?: string | null } | null } | null; subtareaOdoo?: { id?: number } | null },
): Promise<{ actaOrigen: ActaOrigenResumen | null; incidencia: IncidenciaResumen | null } | null> {
  const clientId = hoja.cambioUnidad?.desdeRetiro?.clientId;
  if (!clientId) return null;
  const acta = (await RetiroEquipoModel.findOne({ clientId }).lean()) as unknown as {
    _id: unknown;
    fecha?: string;
    subtareaNombre?: string;
    clienteNombre?: string;
    equipo?: { numero?: string; imei?: string; estado?: string };
    entrega?: { nombre?: string };
    observaciones?: string;
    firma?: { url?: string } | null;
    pdfAt?: Date | null;
    tareaOdooId?: number | null;
  } | null;
  const subtareaId = hoja.subtareaOdoo?.id;
  const incidencia = typeof subtareaId === 'number' ? resumirIncidencia((await incidenciasPorSubtarea([subtareaId])).get(subtareaId) ?? null) : null;
  return {
    actaOrigen: acta
      ? {
          _id: String(acta._id),
          fecha: acta.fecha ?? '',
          subtareaNombre: acta.subtareaNombre ?? '',
          clienteNombre: acta.clienteNombre ?? '',
          equipo: { numero: acta.equipo?.numero ?? '', imei: acta.equipo?.imei ?? '', estado: acta.equipo?.estado ?? '' },
          entregoNombre: acta.entrega?.nombre ?? '',
          observaciones: acta.observaciones ?? '',
          firmaUrl: acta.firma?.url ?? null,
          pdfAt: iso(acta.pdfAt),
          tareaOdooId: acta.tareaOdooId ?? null,
        }
      : null,
    incidencia,
  };
}
