import { z } from 'zod';
import { env } from '../config/env.js';
import { PASO_CLAVES } from '../services/auditoria.logic.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'id inválido');

// Las fotos del auditor solo pueden apuntar al bucket público de R2 (mismo criterio que las hojas).
const R2_PUBLIC_BASE = env.R2_PUBLIC_BASE_URL.replace(/\/+$/, '');
const fotoSchema = z.object({
  url: z.string().min(1).refine((u) => u.startsWith(`${R2_PUBLIC_BASE}/`), 'url must point to the R2 public bucket'),
  key: z.string().min(1),
  texto: z.string().trim().max(300).optional(),
});

export const asignarAuditoriaSchema = z.object({
  conformidadId: objectId,
  auditorId: objectId,
  nota: z.string().trim().max(500).optional(),
  venceAt: z.coerce.date().optional(),
});
export type AsignarAuditoriaInput = z.infer<typeof asignarAuditoriaSchema>;

export const propiaAuditoriaSchema = z.object({ conformidadId: objectId });
export type PropiaAuditoriaInput = z.infer<typeof propiaAuditoriaSchema>;

export const guardarAuditoriaSchema = z.object({
  pasos: z
    .array(
      z.object({
        clave: z.enum(PASO_CLAVES),
        estado: z.enum(['pendiente', 'ok', 'observacion', 'na']),
        encontrado: z.string().trim().max(200).optional(),
        comentario: z.string().trim().max(1000).optional(),
        discrepancias: z.array(z.string().trim().min(1).max(300)).max(80).optional(),
        motivos: z.array(z.object({ item: z.string().trim().min(1).max(300), motivo: z.string().trim().max(500) })).max(80).optional(),
        fotos: z.array(fotoSchema).max(6).optional(),
      }),
    )
    .min(1)
    .max(PASO_CLAVES.length),
});
export type GuardarAuditoriaInput = z.infer<typeof guardarAuditoriaSchema>;

export const cerrarAuditoriaSchema = z.object({
  puntaje: z.number().int().min(1).max(5),
  comentarioGeneral: z.string().trim().max(2000).optional(),
});
export type CerrarAuditoriaInput = z.infer<typeof cerrarAuditoriaSchema>;

export const listAuditoriasQuerySchema = z.object({
  estado: z.enum(['pendiente', 'en_curso', 'hecha', 'cancelada']).optional(),
  tecnicoId: objectId.optional(),
  auditorId: objectId.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ListAuditoriasQuery = z.infer<typeof listAuditoriasQuerySchema>;

export const auditablesQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
export type AuditablesQuery = z.infer<typeof auditablesQuerySchema>;
