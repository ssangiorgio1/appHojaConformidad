// Tipo de equipo según el N° de serie. En BO3 los equipos no vienen separados en Full / ECO / GS12: lo que los distingue son los PRIMEROS 4 DÍGITOS
// de la serie (el lote de fábrica). Esta tabla es la única que decide el tipo: la usan la API (al cargar stock) y el panel (para mostrarlo
// mientras se escanea). La pantalla de 7" NO es un equipo: es un módulo y se carga por cantidad. Un prefijo que no figura acá se carga igual como "sin reconocer" (ej. los 3G viejos) y se agrega a la tabla.

export interface TipoEquipoStock {
  // Misma clave que el catálogo del remito de Preparación (equipo:full, pantalla:10...).
  codigo: string;
  nombre: string;
  categoria: 'equipo' | 'pantalla';
}

export const TIPO_EQUIPO_FULL: TipoEquipoStock = { codigo: 'equipo:full', nombre: 'Equipo Full', categoria: 'equipo' };
export const TIPO_EQUIPO_ECO: TipoEquipoStock = { codigo: 'equipo:eco', nombre: 'Equipo ECO', categoria: 'equipo' };
export const TIPO_EQUIPO_GS12: TipoEquipoStock = { codigo: 'equipo:gs12', nombre: 'Equipo GS12', categoria: 'equipo' };
export const TIPO_PANTALLA_10: TipoEquipoStock = { codigo: 'pantalla:10', nombre: 'Pantalla 10"', categoria: 'pantalla' };

// Para ordenar y mostrar los tipos siempre igual.
export const TIPOS_EQUIPO_STOCK: TipoEquipoStock[] = [TIPO_EQUIPO_FULL, TIPO_EQUIPO_ECO, TIPO_EQUIPO_GS12, TIPO_PANTALLA_10];

// Primeros 4 dígitos de la serie → tipo.
export const PREFIJOS_EQUIPO: Record<string, TipoEquipoStock> = {
  '2603': TIPO_EQUIPO_FULL,
  '2505': TIPO_EQUIPO_FULL,
  '2112': TIPO_EQUIPO_FULL,
  '2102': TIPO_EQUIPO_FULL,
  '2006': TIPO_EQUIPO_FULL,
  '2404': TIPO_EQUIPO_ECO,
  '2303': TIPO_EQUIPO_ECO,
  '2210': TIPO_EQUIPO_ECO,
  '2104': TIPO_EQUIPO_ECO,
  '2407': TIPO_EQUIPO_GS12,
  '2408': TIPO_EQUIPO_GS12,
  '2502': TIPO_EQUIPO_GS12,
  '2506': TIPO_EQUIPO_GS12,
  '2601': TIPO_EQUIPO_GS12,
  '2504': TIPO_PANTALLA_10,
  '2605': TIPO_PANTALLA_10,
};

export function normalizarSerie(texto: string): string {
  return texto.trim().toUpperCase().replace(/\s+/g, '');
}

// Una serie parece un N° de serie (y no una palabra cualquiera): letras, números y guiones pegados, con al menos 6 dígitos.
export function pareceSerie(texto: string): boolean {
  const t = normalizarSerie(texto);
  return /^[A-Z0-9-]{6,20}$/.test(t) && (t.match(/\d/g) ?? []).length >= 6;
}

// Los 4 primeros caracteres de la serie (el lote).
export const prefijoDeSerie = (serie: string): string => normalizarSerie(serie).slice(0, 4);

// Tipo según el comienzo de la serie (4 dígitos más al menos 3 dígitos), o null si no se reconoce.
export function tipoDeSerie(serie: string): TipoEquipoStock | null {
  const s = normalizarSerie(serie);
  const m = /^(\d{4})\d{3}/.exec(s);
  return m ? (PREFIJOS_EQUIPO[m[1]] ?? null) : null;
}

export interface SerieAnalizada {
  serie: string;
  tipo: TipoEquipoStock | null;
}

// Una lista de series pegada o escaneada (una por línea, o separadas por espacios, comas o punto y coma): las válidas con su tipo, las repetidas
// dentro de la misma lista y lo que no parece un N° de serie.
export function analizarSeries(entrada: string | string[]): { validas: SerieAnalizada[]; repetidas: string[]; invalidas: string[] } {
  const trozos = Array.isArray(entrada) ? entrada : entrada.split(/[\s,;]+/);
  const vistas = new Set<string>();
  const validas: SerieAnalizada[] = [];
  const repetidas: string[] = [];
  const invalidas: string[] = [];
  for (const t of trozos) {
    const s = normalizarSerie(t);
    if (!s) continue;
    if (!pareceSerie(s)) {
      invalidas.push(s);
      continue;
    }
    if (vistas.has(s)) {
      if (!repetidas.includes(s)) repetidas.push(s);
      continue;
    }
    vistas.add(s);
    validas.push({ serie: s, tipo: tipoDeSerie(s) });
  }
  return { validas, repetidas, invalidas };
}


// Series de un CSV: separado por coma, punto y coma o tabulador. Si la primera fila tiene una columna llamada "serie" (o "N° de serie", "equipo"...)
// se usa esa; si no, la primera columna. Se saltea la fila de títulos. Devuelve el texto de cada serie (sin normalizar).
export function seriesDeCsv(texto: string): string[] {
  const filas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (filas.length === 0) return [];
  const celdas = (l: string) => l.split(/[;,\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
  const cab = celdas(filas[0]);
  const hayTitulos = !cab.some((c) => pareceSerie(c));
  const idx = cab.findIndex((c) => /serie|equipo|n[°ºo]/i.test(c) && !pareceSerie(c));
  const col = hayTitulos && idx >= 0 ? idx : 0;
  return filas
    .slice(hayTitulos ? 1 : 0)
    .map((l) => celdas(l)[col] ?? '')
    .filter(Boolean);
}
