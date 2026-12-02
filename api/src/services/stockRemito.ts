// Reglas puras (sin Mongo, para poder probarlas) de cómo un remito del depósito se relaciona con el stock: qué series hay que revisar, qué
// problemas bloquean el remito y adónde va lo entregado. stockRemito.service.ts las aplica sobre el stock y el libro de movimientos.
import { normalizarSerie } from '@wara/shared';
import type { CargaDia } from './preparacion.js';

export type VinculoRecibe = 'tecnico' | 'cliente' | 'laboratorio' | 'otro';

export interface UbicacionStock {
  tipo: 'tecnico' | 'laboratorio' | 'cliente';
  tecnicoOdooId?: number;
  tecnicoNombre?: string;
  // Cliente o persona del laboratorio que firmó.
  nombre?: string;
}

// Adónde queda lo entregado según quién recibe: el técnico del remito, el laboratorio o un cliente (u otra persona ajena: figura como cliente).
export function receptorDeVinculo(vinculo: VinculoRecibe, d: { tecnicoId: number; tecnicoNombre: string; recibeNombre: string }): UbicacionStock {
  if (vinculo === 'tecnico') return { tipo: 'tecnico', tecnicoOdooId: d.tecnicoId, tecnicoNombre: d.tecnicoNombre };
  if (vinculo === 'laboratorio') return { tipo: 'laboratorio', nombre: d.recibeNombre };
  return { tipo: 'cliente', nombre: d.recibeNombre };
}

export interface SerieDeRemito {
  serie: string;
  nombre: string;
  categoria: 'equipo' | 'pantalla';
}

// Equipos y pantallas del remito que traen N° de serie: son los que se mueven uno por uno en el stock.
export function seriesDeCarga(c: CargaDia): SerieDeRemito[] {
  const out: SerieDeRemito[] = [];
  for (const i of c.items) {
    if ((i.categoria !== 'equipo' && i.categoria !== 'pantalla') || !i.serie?.trim()) continue;
    out.push({ serie: normalizarSerie(i.serie), nombre: i.nombre, categoria: i.categoria });
  }
  return out;
}

// Equipos sin N° de serie: no se puede saber cuál sale del depósito, así que no se puede cerrar el remito. Las pantallas sin serie no se
// cuentan acá: en el remito de BO3 van por cantidad.
export function equiposSinSerie(c: CargaDia): string[] {
  return c.items.filter((i) => i.categoria === 'equipo' && !i.serie?.trim()).map((i) => i.nombre);
}

// Sensores y módulos del remito, por cantidad (se descuentan del saldo del depósito). Los materiales NO se cuentan: son informativos.
export function cantidadesDeCarga(c: CargaDia): { codigo: string; nombre: string; cantidad: number }[] {
  const por = new Map<string, { codigo: string; nombre: string; cantidad: number }>();
  for (const i of c.items) {
    if (i.categoria !== 'sensor_modulo') continue;
    const x = por.get(i.codigo) ?? { codigo: i.codigo, nombre: i.nombre, cantidad: 0 };
    x.cantidad += i.cantidad;
    por.set(i.codigo, x);
  }
  return [...por.values()];
}

export interface FichaStock {
  // 'deposito', 'tecnico', 'laboratorio', 'cliente', 'instalado', 'baja'.
  tipo: string;
  // "Con Fulano", "Dado de baja"...
  texto: string;
}

// Qué hay que corregir antes de dejar guardar o cerrar el remito: series que no figuran en el stock, que no están en el depósito o que ya
// están en el remito de otro técnico o día (todavía sin firmar).
export function problemasDeStock(series: SerieDeRemito[], fichas: Map<string, FichaStock>, enOtroRemito: Map<string, string>): string[] {
  const problemas: string[] = [];
  for (const s of series) {
    const f = fichas.get(s.serie);
    if (!f) problemas.push(`El N° ${s.serie} (${s.nombre}) no figura en el stock: cargalo primero en Stock.`);
    else if (f.tipo !== 'deposito') problemas.push(`El N° ${s.serie} (${s.nombre}) no está en el depósito (${f.texto}).`);
    else {
      const otro = enOtroRemito.get(s.serie);
      if (otro) problemas.push(`El N° ${s.serie} (${s.nombre}) ya está en otro remito sin firmar: ${otro}.`);
    }
  }
  return problemas;
}

// Mensaje único para el error 409: los primeros problemas y cuántos más hay.
export function motivoProblemasDeStock(problemas: string[], max = 4): string {
  const vistos = problemas.slice(0, max).join(' ');
  return problemas.length > max ? `${vistos} (y ${problemas.length - max} más)` : vistos;
}

export interface ContraparteTraspaso {
  tipo: 'tecnico' | 'cliente' | 'laboratorio';
  tecnicoOdooId?: number | null;
  nombre: string;
}

// Dónde queda el stock según la contraparte de un remito libre.
export function ubicacionDeContraparte(c: ContraparteTraspaso): UbicacionStock {
  if (c.tipo === 'tecnico') return { tipo: 'tecnico', tecnicoOdooId: c.tecnicoOdooId ?? undefined, tecnicoNombre: c.nombre };
  return { tipo: c.tipo, nombre: c.nombre };
}

// Recibo: lo que llega puede ser un equipo que el stock no conoce (se da de alta) o uno que estaba afuera (técnico, cliente, laboratorio,
// instalado o de baja). Lo único que no puede ser es algo que YA figura en el depósito.
export function problemasDeRecibo(series: SerieDeRemito[], fichas: Map<string, FichaStock>): string[] {
  const problemas: string[] = [];
  for (const s of series) {
    const f = fichas.get(s.serie);
    if (f?.tipo === 'deposito') problemas.push(`El N° ${s.serie} (${s.nombre}) ya figura en el depósito: no puede recibirse de nuevo.`);
  }
  return problemas;
}

export const DESTINO_EQUIPOS_TEXTO = { deposito: 'Depósito', laboratorio: 'Laboratorio (a revisar)' } as const;
