import { ConformidadModel } from '../models/Conformidad.js';
import { UsuarioModel } from '../models/Usuario.js';

// Vista de SOLO LECTURA de las conformidades según el check de alta de Mesa de ayuda, para el tablero de Mesa de Ayuda. Mismo criterio
// que el panel (page.tsx del dashboard): pendientes = hoja 'completo' con el check sin tildar; dadas = check tildado. Devuelve solo
// lo mínimo para medir tiempos y armar links: nada de fotos, firmas ni datos del cliente final.

export const MAX_PENDIENTES = 500;
export const MAX_DADAS = 300;

export interface FilaAltaMesa {
  id: string;
  codigoActa: string;
  cliente: string;
  matricula: string;
  tipoServicio: string;
  tecnico: string;
  ticketNumero: string | null;
  ticketOdooId: number | null;
  equipoModelo: string;
  // Cuándo terminó el técnico (hora del celular) y cuándo llegó completa al servidor. `recibidoAt` es null en hojas anteriores a ese campo.
  completadoAt: string | null;
  recibidoAt: string | null;
  // Fallback para hojas sin recibidoAt: cuándo se creó el registro.
  creadoAt: string | null;
  altaAt: string | null;
  altaPor: string | null;
  firmaEnEspera: boolean;
}

export interface RespuestaAltaMesa {
  generadoAt: string;
  pendientes: FilaAltaMesa[];
  dadas: FilaAltaMesa[];
  // true si había más hojas que el tope y se devolvieron solo las más viejas (pendientes) o recientes (dadas).
  truncado: { pendientes: boolean; dadas: boolean };
}

type Fecha = Date | string | null | undefined;
const iso = (d: Fecha) => (d ? new Date(d).toISOString() : null);

interface DocAlta {
  _id: unknown;
  codigoActa?: string;
  cliente?: string;
  matricula?: string;
  tipoServicio?: string | null;
  tecnicoId?: unknown;
  ticketOdoo?: { numero?: string; odooId?: number | null } | null;
  equipo?: { modelo?: string } | null;
  completadoAt?: Fecha;
  completoRecibidoAt?: Fecha;
  createdAt?: Fecha;
  altaEquipo?: { mesaAyuda?: { fecha?: Fecha; usuarioId?: unknown } | null } | null;
  post?: { firma?: { linkEnEspera?: boolean } | null } | null;
}

// Pura (sin Mongo) para poder testearla. `nombres` mapea id de usuario -> nombre.
export function armarFila(doc: DocAlta, nombres: Map<string, string>): FilaAltaMesa {
  const mesa = doc.altaEquipo?.mesaAyuda;
  return {
    id: String(doc._id),
    codigoActa: doc.codigoActa ?? '',
    cliente: doc.cliente ?? '',
    matricula: doc.matricula ?? '',
    // Las hojas viejas no tienen tipoServicio y el panel las muestra como instalación.
    tipoServicio: doc.tipoServicio ?? 'instalacion',
    tecnico: nombres.get(String(doc.tecnicoId)) ?? '',
    ticketNumero: doc.ticketOdoo?.numero || null,
    ticketOdooId: doc.ticketOdoo?.odooId ?? null,
    equipoModelo: doc.equipo?.modelo ?? '',
    completadoAt: iso(doc.completadoAt),
    recibidoAt: iso(doc.completoRecibidoAt),
    creadoAt: iso(doc.createdAt),
    altaAt: iso(mesa?.fecha),
    altaPor: mesa?.usuarioId ? (nombres.get(String(mesa.usuarioId)) ?? null) : null,
    firmaEnEspera: Boolean(doc.post?.firma?.linkEnEspera),
  };
}

const CAMPOS =
  'codigoActa cliente matricula tipoServicio tecnicoId ticketOdoo equipo.modelo completadoAt completoRecibidoAt createdAt altaEquipo.mesaAyuda post.firma.linkEnEspera';

export async function altaMesaResumen(diasDadas: number): Promise<RespuestaAltaMesa> {
  const desde = new Date(Date.now() - diasDadas * 24 * 3600 * 1000);

  const [pendientes, dadas] = await Promise.all([
    ConformidadModel.find({ deletedAt: null, status: 'completo', 'altaEquipo.mesaAyuda.checked': false })
      .select(CAMPOS)
      .sort({ completoRecibidoAt: 1, createdAt: 1 })
      .limit(MAX_PENDIENTES + 1)
      .lean(),
    ConformidadModel.find({ deletedAt: null, 'altaEquipo.mesaAyuda.checked': true, 'altaEquipo.mesaAyuda.fecha': { $gte: desde } })
      .select(CAMPOS)
      .sort({ 'altaEquipo.mesaAyuda.fecha': -1 })
      .limit(MAX_DADAS + 1)
      .lean(),
  ]);

  const truncado = { pendientes: pendientes.length > MAX_PENDIENTES, dadas: dadas.length > MAX_DADAS };
  const p = pendientes.slice(0, MAX_PENDIENTES);
  const d = dadas.slice(0, MAX_DADAS);

  const ids = new Set<string>();
  for (const doc of [...p, ...d]) {
    if (doc.tecnicoId) ids.add(String(doc.tecnicoId));
    const u = doc.altaEquipo?.mesaAyuda?.usuarioId;
    if (u) ids.add(String(u));
  }
  const usuarios = ids.size ? await UsuarioModel.find({ _id: { $in: [...ids] } }).select('nombre email').lean() : [];
  const nombres = new Map(usuarios.map((u) => [String(u._id), u.nombre || u.email]));

  return {
    generadoAt: new Date().toISOString(),
    pendientes: p.map((x) => armarFila(x as DocAlta, nombres)),
    dadas: d.map((x) => armarFila(x as DocAlta, nombres)),
    truncado,
  };
}
