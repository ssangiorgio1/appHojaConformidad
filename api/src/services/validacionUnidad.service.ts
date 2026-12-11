import { FlotaUnidadModel } from '../models/FlotaUnidad.js';
import { matriculaRegex } from './historialUnidad.service.js';

// Auditoría de equipo: ¿el equipo que el técnico cargó en la hoja es el que bo3 tiene en esa unidad? Se compara contra la
// flota sincronizada (FlotaUnidad, que viene de bo3), sin pedidos extra a VisionBLO. Es un aviso, no un bloqueo.
//
//  - 'mismo_equipo' (intervención, retiro de un sensor): el equipo de la hoja TIENE que ser el de la unidad. Avisa si bo3
//    lo tiene en otra unidad o si la unidad tiene otro equipo.
//  - 'equipo_nuevo' (instalación, cambio de equipo): el equipo que entra no debería figurar ya en otra unidad activa. Que la
//    unidad tenga todavía el equipo anterior es normal (se está reemplazando), así que eso no avisa.

export type ModoValidacionUnidad = 'mismo_equipo' | 'equipo_nuevo';
export type EstadoValidacionUnidad = 'coincide' | 'no_coincide' | 'sin_unidad';

export interface ValidacionUnidad {
  estado: EstadoValidacionUnidad;
  // Frase lista para mostrar al técnico / en el panel. Vacía si coincide.
  detalle: string;
}

export interface UnidadFlota {
  nombre?: string | null;
  matricula?: string | null;
  clienteNombre?: string | null;
  equipoId?: number | null;
}

function compacta(s: string | null | undefined): string {
  return (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// La matrícula de la hoja a veces es compuesta: "700-022 (OBS928)" = interno + patente. Se prueba el texto entero y cada
// parte por separado, para no marcar como "otra unidad" a la que es la misma.
// También se saca la patente suelta cuando interno y patente vienen separados solo por un espacio ("800-037 AC 326 QU"):
// formato Mercosur (AB 123 CD) o el viejo (ABC 123).
const PATENTE_SUELTA = /(?<![A-Z0-9])(?:[A-Z]{2}\s?\d{3}\s?[A-Z]{2}|[A-Z]{3}\s?\d{3})(?![A-Z0-9])/gi;

export function partesMatricula(matricula: string): string[] {
  const sueltas = matricula.match(PATENTE_SUELTA) ?? [];
  const partes = [matricula, ...matricula.split(/[()/,]/), ...sueltas].map((p) => p.trim()).filter((p) => compacta(p).length >= 4);
  return [...new Set(partes)];
}

// La unidad es la de la patente si su matrícula coincide, o si el nombre (texto libre del cliente) la contiene.
function esLaUnidad(u: UnidadFlota, patentes: string[]): boolean {
  return patentes.some((p) => compacta(u.matricula) === p || (p.length >= 5 && compacta(u.nombre).includes(p)));
}

function describir(u: UnidadFlota, incluirCliente: boolean): string {
  const unidad = [u.nombre, u.matricula && u.matricula !== u.nombre ? `patente ${u.matricula}` : null].filter(Boolean).join(' · ');
  return [incluirCliente ? u.clienteNombre : null, unidad].filter(Boolean).join(' - ') || 'otra unidad';
}

// Lógica pura (testeable): `delEquipo` son las unidades activas donde bo3 tiene el equipo cargado; `deLaUnidad` las que bo3
// tiene con la patente de la hoja (cada una con su equipoId).
export function evaluarEquipoUnidad(args: {
  equipoId: number;
  matricula: string;
  modo: ModoValidacionUnidad;
  delEquipo: UnidadFlota[];
  deLaUnidad: UnidadFlota[];
  incluirCliente: boolean;
}): ValidacionUnidad {
  const { equipoId, modo, delEquipo, deLaUnidad, incluirCliente } = args;
  const patente = compacta(args.matricula);
  if (!patente) return { estado: 'sin_unidad', detalle: '' };
  const patentes = partesMatricula(args.matricula).map(compacta);

  const enOtra = delEquipo.filter((u) => !esLaUnidad(u, patentes));
  if (delEquipo.length > 0 && enOtra.length === delEquipo.length) {
    return {
      estado: 'no_coincide',
      detalle: `En bo3 este equipo figura en otra unidad (${describir(enOtra[0], incluirCliente)}), no en ${args.matricula}. Revisá el N° de equipo.`,
    };
  }

  if (modo === 'mismo_equipo') {
    const otros = deLaUnidad.filter((u) => u.equipoId != null && u.equipoId !== equipoId);
    if (deLaUnidad.length > 0 && otros.length === deLaUnidad.filter((u) => u.equipoId != null).length && otros.length > 0) {
      return {
        estado: 'no_coincide',
        detalle: `En bo3 la unidad ${args.matricula} tiene asignado otro equipo, no el que cargaste. Revisá el N° de equipo.`,
      };
    }
  }

  return delEquipo.length > 0 ? { estado: 'coincide', detalle: '' } : { estado: 'sin_unidad', detalle: '' };
}

export async function validarEquipoUnidad(args: {
  equipoId: number;
  matricula: string;
  modo: ModoValidacionUnidad;
  incluirCliente: boolean;
}): Promise<ValidacionUnidad> {
  const patente = compacta(args.matricula);
  if (!patente) return { estado: 'sin_unidad', detalle: '' };
  const campos = { equipoId: 1, nombre: 1, matricula: 1, clienteNombre: 1 };
  const [delEquipo, porMatricula] = await Promise.all([
    FlotaUnidadModel.find({ equipoId: args.equipoId, movilBaja: false, clienteBaja: { $ne: true } }, campos).lean(),
    FlotaUnidadModel.find({ matricula: { $in: partesMatricula(args.matricula).map(matriculaRegex) }, equipoId: { $ne: null }, movilBaja: false, clienteBaja: { $ne: true } }, campos).lean(),
  ]);
  return evaluarEquipoUnidad({ ...args, delEquipo, deLaUnidad: porMatricula });
}
