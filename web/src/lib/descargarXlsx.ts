import writeXlsxFile from 'write-excel-file/browser';
import type { HojaExport } from './types';

// Arma un .xlsx en el navegador y lo descarga: una pestaña por hoja, con el encabezado en negrita y fijo al desplazarse y las columnas con
// el ancho de su contenido. Los textos van como texto (IMEI, tickets y códigos largos no se pasan a número ni a notación científica) y los
// números como número (para sumar, promediar y armar tablas dinámicas).

const ANCHO_MIN = 10;
const ANCHO_MAX = 48;

export function anchosDeColumnas(encabezados: readonly string[], filas: ReadonlyArray<ReadonlyArray<string | number>>): Array<{ width: number }> {
  return encabezados.map((encabezado, i) => {
    const mayor = filas.reduce((m, fila) => Math.max(m, String(fila[i] ?? '').length), encabezado.length);
    return { width: Math.min(ANCHO_MAX, Math.max(ANCHO_MIN, mayor + 2)) };
  });
}

export async function descargarXlsx(hojas: readonly HojaExport[], nombreArchivo: string): Promise<void> {
  const sheets = hojas.map((h) => {
    const secciones = h.secciones ?? [];
    // Los anchos salen de la tabla principal y de las secciones con columnas (las de una sola celda, como las notas, son texto corrido que
    // se desborda hacia la derecha y no deben ensanchar la columna A).
    const tablas = [{ encabezados: h.encabezados, filas: h.filas }, ...secciones.filter((s) => s.encabezados.length > 1)];
    const columnas = Math.max(...tablas.map((t) => t.encabezados.length));
    const anchos = Array.from({ length: columnas }, (_, i) => ({
      width: Math.min(
        ANCHO_MAX,
        Math.max(ANCHO_MIN, tablas.reduce((m, t) => t.filas.reduce((mm, fila) => Math.max(mm, String(fila[i] ?? '').length), Math.max(m, (t.encabezados[i] ?? '').length)), 0) + 2),
      ),
    }));
    return {
      sheet: h.nombre,
      columns: anchos,
      stickyRowsCount: 1,
      data: [
        h.encabezados.map((value) => ({ value, fontWeight: 'bold' as const })),
        // Una celda vacía va vacía (null), no como texto en blanco.
        ...h.filas.map((fila) => fila.map((value) => (value === '' ? null : value))),
        // Cada sección: una fila vacía, su título en negrita, su encabezado en negrita y sus filas.
        ...secciones.flatMap((sec) => [
          [null],
          [{ value: sec.titulo, fontWeight: 'bold' as const }],
          sec.encabezados.map((value) => ({ value, fontWeight: 'bold' as const })),
          ...sec.filas.map((fila) => fila.map((value) => (value === '' ? null : value))),
        ]),
      ],
    };
  });
  await writeXlsxFile(sheets).toFile(nombreArchivo);
}
