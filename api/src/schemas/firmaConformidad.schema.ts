import { z } from 'zod';
import { dniValido, nombreYApellidoValido } from '@wara/shared';

const PNG_PREFIX = 'data:image/png;base64,';

// Pedido del técnico: a qué hoja corresponde (clientId de la PWA y día), a qué fase y el resumen que va a leer el cliente.
export const crearFirmaConformidadSchema = z.object({
  clientId: z.string().trim().min(1).max(80),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)'),
  fase: z.enum(['pre', 'post']),
  cliente: z.string().trim().max(200).optional().default(''),
  matricula: z.string().trim().max(60).optional().default(''),
  tecnico: z.string().trim().max(120).optional().default(''),
  // ResumenDatos de la PWA (sin miniaturas): una estructura con textos, acotada para no guardar basura.
  resumen: z
    .record(z.string(), z.unknown())
    .refine((r) => JSON.stringify(r).length <= 1_200_000, 'El resumen es demasiado grande'),
});
export type CrearFirmaConformidadInput = z.infer<typeof crearFirmaConformidadSchema>;

// Lo que manda el cliente desde su celular: quién es, si quedó conforme y la firma (PNG dibujado, de tamaño acotado).
export const firmarConformidadSchema = z
  .object({
    // Nombre y apellido, y DNI de 8 dígitos (no todos iguales): los técnicos ponían "Pedro" o "0000" (ver @wara/shared firmante.ts).
    nombreFirmante: z.string().trim().min(2).max(120).refine(nombreYApellidoValido, 'Escribí nombre y apellido completos'),
    dniFirmante: z.string().trim().refine(dniValido, 'El DNI son 8 números, sin puntos'),
    cargoFirmante: z.string().trim().min(2).max(80),
    // Por link siempre firma: si no está conforme firma igual y deja el motivo. Solo el POST lo pregunta (el PRE es el estado de la unidad: no lleva conformidad).
    satisfaccion: z.enum(['satisfecho', 'insatisfecho']).optional(),
    motivo: z.string().trim().max(500).optional(),
    firma: z
      .string()
      .max(400_000)
      .refine((v) => v.startsWith(PNG_PREFIX) && /^[A-Za-z0-9+/]+=*$/.test(v.slice(PNG_PREFIX.length)), 'firma must be a PNG data URL')
      .refine((v) => v.slice(PNG_PREFIX.length).startsWith('iVBORw0KGgo'), 'firma must be a PNG image'),
  })
  .refine((d) => d.satisfaccion !== 'insatisfecho' || !!d.motivo?.trim(), { message: 'Contá por qué no quedás conforme', path: ['motivo'] });
export type FirmarConformidadInput = z.infer<typeof firmarConformidadSchema>;
