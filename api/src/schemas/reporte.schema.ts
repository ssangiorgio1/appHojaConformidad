import { z } from 'zod';

export const reporteVisitasQuerySchema = z.object({
  tecnicoId: z.string().optional(),
  fechaDesde: z.string().optional(),
  fechaHasta: z.string().optional(),
  // Solo lo usa /reportes/visitas (una fila por viaje, puede haber cientos) —
  // /reportes/tecnicos ignora estos dos, es un resumen acotado a la cantidad
  // de técnicos, no necesita paginar.
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type ReporteVisitasQuery = z.infer<typeof reporteVisitasQuerySchema>;

const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

// Excel de trabajos de UN técnico en un período (ver trabajosTecnicoExport.service.ts). Tope de un año para no armar archivos desmesurados.
export const exportTrabajosTecnicoQuerySchema = z
  .object({
    tecnicoId: z.string().regex(/^[a-f0-9]{24}$/i, 'tecnicoId inválido'),
    fechaDesde: fechaIso,
    fechaHasta: fechaIso,
  })
  .refine((q) => q.fechaDesde <= q.fechaHasta, { message: 'La fecha "desde" no puede ser posterior a "hasta"', path: ['fechaDesde'] })
  .refine((q) => (Date.parse(q.fechaHasta) - Date.parse(q.fechaDesde)) / 864e5 <= 366, { message: 'El período no puede superar un año', path: ['fechaHasta'] });

export type ExportTrabajosTecnicoQuery = z.infer<typeof exportTrabajosTecnicoQuerySchema>;
