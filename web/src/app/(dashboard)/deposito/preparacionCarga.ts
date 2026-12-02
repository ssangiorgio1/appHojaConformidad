import { EQUIP_ITEM_PHOTO_LABEL, normalizarSerie, pareceSerie, TIPO_SERVICIO_LABELS, tipoDeSerie } from '@wara/shared';
import type { CargaPreparacion, CategoriaItemCarga, ItemCarga, MaterialCarga, TecnicoDiaPreparacion } from '@/lib/types';

// Lógica de la carga manual del depósito (sin React, para poder probarla): catálogo de lo que se puede cargar, cómo se suma y
// cuándo un técnico-día está completo. Las claves (`codigo`) son libres para la API; el catálogo vive acá.

export const CATEGORIAS: { id: CategoriaItemCarga; titulo: string; conSerie: boolean }[] = [
  { id: 'equipo', titulo: 'Equipo', conSerie: true },
  { id: 'pantalla', titulo: 'Pantalla', conSerie: true },
  { id: 'sensor_modulo', titulo: 'Sensor / módulo', conSerie: false },
];

export const OTRO = 'otro';

const EQUIPOS: [string, string][] = [
  ['equipo:full', 'Equipo Full'],
  ['equipo:eco', 'Equipo ECO'],
  ['equipo:gs12', 'Equipo GS12'],
];
// La pantalla de 7" es un módulo (por cantidad), no un equipo con serie: va con los sensores y módulos.
const PANTALLAS: [string, string][] = [['pantalla:10', 'Pantalla 10"']];
// Los sensores y módulos son los mismos que el técnico tilda en la hoja (lista compartida con la PWA).
// Las pantallas son su propia categoría (10" y 7"), así que no se repiten acá.
const SENSORES_MODULOS: [string, string][] = Object.entries(EQUIP_ITEM_PHOTO_LABEL)
  .filter(([, label]) => !/^Pantalla/i.test(label))
  .map(([k, label]): [string, string] => [`sm:${k}`, label])
  .concat([['sm:pantalla7', 'Pantalla 7"']])
  .sort((a, b) => a[1].localeCompare(b[1], 'es'));

export const CATALOGO: Record<CategoriaItemCarga, [string, string][]> = {
  equipo: EQUIPOS,
  pantalla: PANTALLAS,
  sensor_modulo: SENSORES_MODULOS,
};

// Materiales comunes que lleva el técnico. Se amplía cuando el depósito diga cuáles más.
export const MATERIALES: [string, string][] = [
  ['mat:cinta', 'Cinta'],
  ['mat:precintos', 'Precintos'],
  ['mat:ramales', 'Ramales'],
];

export const cargaVacia = (): CargaPreparacion => ({ sinCarga: false, items: [], materiales: [] });

// El remito está completo si tiene algo para llevar o se dijo que el técnico no lleva nada (igual que la regla de la API).
export function cargaCompleta(c: CargaPreparacion): boolean {
  return c.sinCarga || c.items.length > 0 || c.materiales.length > 0;
}

// Lo que ya guardó el servidor, o vacío.
export function cargaInicial(d: TecnicoDiaPreparacion): CargaPreparacion {
  if (!d.carga) return cargaVacia();
  return { sinCarga: d.carga.sinCarga, items: d.carga.items, materiales: d.carga.materiales };
}

// Total para llevar: los ítems sumados por tipo + los materiales.
export interface LineaTotal {
  clave: string;
  nombre: string;
  cantidad: number;
}

export function totales(c: CargaPreparacion): { items: LineaTotal[]; materiales: LineaTotal[] } {
  const items = new Map<string, LineaTotal>();
  for (const i of c.items) {
    const clave = i.codigo === OTRO ? `${i.categoria}:${i.nombre}` : i.codigo;
    const prev = items.get(clave);
    if (prev) prev.cantidad += i.cantidad;
    else items.set(clave, { clave: i.codigo, nombre: i.nombre, cantidad: i.cantidad });
  }
  const ordenados = [...items.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { items: ordenados, materiales: c.materiales.map((m) => ({ clave: m.codigo, nombre: m.nombre, cantidad: m.cantidad })) };
}

export function etiquetaItem(i: ItemCarga): string {
  return `${i.cantidad > 1 ? `${i.cantidad}× ` : ''}${i.nombre}${i.serie ? ` · N° ${i.serie}` : ''}`;
}

export function ajustarMaterial(materiales: MaterialCarga[], codigo: string, nombre: string, delta: number): MaterialCarga[] {
  const actual = materiales.find((m) => m.codigo === codigo && m.nombre === nombre);
  const cantidad = Math.min(999, Math.max(0, (actual?.cantidad ?? 0) + delta));
  const resto = materiales.filter((m) => m !== actual);
  return cantidad === 0 ? resto : [...resto, { codigo, nombre, cantidad }].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// Equipos sin N° de serie: el remito los necesita, se avisa pero no se bloquea. Las pantallas no: en el remito de BO3 van por cantidad.
export function sinSerie(c: CargaPreparacion): number {
  return c.items.filter((i) => i.categoria === 'equipo' && !i.serie?.trim()).reduce((n, i) => n + i.cantidad, 0);
}

// Un N° de serie es de UNA unidad. Si la fila tenía varias sin serie (ej. 4 × Equipo GS12), la unidad con serie se separa y las otras
// quedan en la fila de abajo para ponerles la suya; si se borra la serie, la unidad vuelve a juntarse con las que no tienen.
export function conSerie(c: CargaPreparacion, k: number, valor: string): CargaPreparacion {
  const item = c.items[k];
  if (!item) return c;
  const cambiar = (parche: Partial<ItemCarga>): CargaPreparacion => ({ ...c, items: c.items.map((i, n) => (n === k ? { ...i, ...parche } : i)) });
  if (valor.trim() !== '') {
    if (!item.serie?.trim() && item.cantidad > 1) {
      const items = [...c.items];
      items.splice(k, 1, { ...item, serie: valor, cantidad: 1 }, { ...item, serie: '', cantidad: item.cantidad - 1 });
      return { ...c, items };
    }
    return cambiar({ serie: valor, cantidad: 1 });
  }
  const otra = c.items.findIndex((i, n) => n !== k && i.codigo === item.codigo && i.nombre === item.nombre && !i.serie?.trim());
  if (otra < 0) return cambiar({ serie: valor });
  // La fila que se está editando absorbe a la otra (así no se pierde el foco al borrar).
  const suma = Math.min(99, item.cantidad + c.items[otra].cantidad);
  return { ...c, items: c.items.filter((_, n) => n !== otra).map((i) => (i === item ? { ...i, serie: valor, cantidad: suma } : i)) };
}

export function etiquetaServicio(tipo: string | null): string | null {
  if (!tipo) return null;
  return (TIPO_SERVICIO_LABELS as Record<string, string>)[tipo] ?? null;
}

// ---- Buscar, escanear y pegar series (ver VistaPreparacion.tsx) ----

// El tipo de equipo o pantalla sale de los primeros 4 dígitos de la serie: la tabla vive en @wara/shared (equipoSerie.ts) y es la misma que usa
// el stock del depósito. Acá es una sugerencia: en la fila del remito se puede cambiar el tipo.
export { normalizarSerie, pareceSerie };

export interface TipoDeSerie {
  categoria: 'equipo' | 'pantalla';
  codigo: string;
  nombre: string;
}

export function tipoPorSerie(serie: string): TipoDeSerie | null {
  const t = tipoDeSerie(serie);
  if (!t) return null;
  return { categoria: t.categoria, codigo: t.codigo, nombre: CATALOGO[t.categoria].find((o) => o[0] === t.codigo)?.[1] ?? t.nombre };
}

// Varias series pegadas juntas (una por línea, o separadas por espacios o comas), sin repetidas.
export function parsearSeries(texto: string): string[] {
  const vistas = new Set<string>();
  for (const t of texto.split(/[\s,;]+/)) {
    const s = normalizarSerie(t);
    if (s) vistas.add(s);
  }
  return [...vistas];
}

// N° de serie que están más de una vez en el mismo remito (normalizados). Una serie es de UNA unidad: repetida es un error y no se puede guardar.
export function seriesRepetidas(c: CargaPreparacion): string[] {
  const vistas = new Set<string>();
  const repetidas = new Set<string>();
  for (const i of c.items) {
    const s = i.serie?.trim() ? normalizarSerie(i.serie) : '';
    if (!s) continue;
    if (vistas.has(s)) repetidas.add(s);
    vistas.add(s);
  }
  return [...repetidas];
}

export function seriesEnCarga(c: CargaPreparacion): Set<string> {
  const out = new Set<string>();
  for (const i of c.items) if (i.serie?.trim()) out.add(normalizarSerie(i.serie));
  return out;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export type OpcionCatalogo =
  | { tipo: 'item'; categoria: CategoriaItemCarga; codigo: string; nombre: string }
  | { tipo: 'material'; codigo: string; nombre: string };

// Todo lo que se puede agregar, para el buscador.
export function todoElCatalogo(): OpcionCatalogo[] {
  return [
    ...CATALOGO.equipo.map(([codigo, nombre]): OpcionCatalogo => ({ tipo: 'item', categoria: 'equipo', codigo, nombre })),
    ...CATALOGO.pantalla.map(([codigo, nombre]): OpcionCatalogo => ({ tipo: 'item', categoria: 'pantalla', codigo, nombre })),
    ...CATALOGO.sensor_modulo.map(([codigo, nombre]): OpcionCatalogo => ({ tipo: 'item', categoria: 'sensor_modulo', codigo, nombre })),
    ...MATERIALES.map(([codigo, nombre]): OpcionCatalogo => ({ tipo: 'material', codigo, nombre })),
  ];
}

// Coincidencias del catálogo para lo escrito: cada palabra tiene que estar en el nombre (sin importar mayúsculas ni acentos).
export function buscarCatalogo(texto: string, max = 8): OpcionCatalogo[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  // Primero los que empiezan con lo escrito ("cin" → Cinta antes que Precintos).
  const empieza = (o: OpcionCatalogo) => (sinAcentos(o.nombre).split(/\s+/).some((w) => w.startsWith(palabras[0])) ? 0 : 1);
  return todoElCatalogo()
    .filter((o) => {
      const n = sinAcentos(o.nombre);
      return palabras.every((p) => n.includes(p));
    })
    .sort((a, b) => empieza(a) - empieza(b))
    .slice(0, max);
}

// "3 cinta" → cantidad 3 y texto "cinta" (como el "cantidad + descripción" del remito de BO3). Sin número, cantidad 1.
export function parsearLinea(texto: string): { cantidad: number; texto: string } {
  const m = /^\s*(\d{1,3})\s*(?:x|×)?\s+(.+)$/i.exec(texto);
  if (!m) return { cantidad: 1, texto: texto.trim() };
  return { cantidad: Math.min(999, Math.max(1, Number(m[1]))), texto: m[2].trim() };
}
