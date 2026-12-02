import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)');

// Tope de días por pedido: cada día pide a Odoo la agenda de todos los técnicos.
export const MAX_DIAS_PREPARACION = 14;

export const preparacionQuerySchema = z
  .object({
    desde: fecha,
    hasta: fecha,
    // Saltea el caché corto (botón "Actualizar"); el servicio igual lo limita para cuidar a Odoo.
    forzar: z.enum(['0', '1']).optional(),
  })
  .refine((d) => d.hasta >= d.desde, { message: 'hasta debe ser igual o posterior a desde', path: ['hasta'] })
  .refine((d) => (Date.parse(d.hasta) - Date.parse(d.desde)) / 86_400_000 < MAX_DIAS_PREPARACION, {
    message: `El rango no puede pasar de ${MAX_DIAS_PREPARACION} días`,
    path: ['hasta'],
  });

export type PreparacionQuery = z.infer<typeof preparacionQuerySchema>;

export const marcarPreparadoParamsSchema = z.object({
  fecha,
  tecnicoId: z.coerce.number().int().positive(),
});

export const marcarPreparadoBodySchema = z.object({ preparado: z.boolean() });

// Historial de remitos y marcas: no pasa por Odoo (lee solo lo guardado), así que admite períodos más largos que la pantalla de Preparación.
export const MAX_DIAS_HISTORIAL = 92;
export const historialQuerySchema = z
  .object({
    desde: fecha,
    hasta: fecha,
    tecnicoId: z.coerce.number().int().positive().optional(),
  })
  .refine((d) => d.hasta >= d.desde, { message: 'hasta debe ser igual o posterior a desde', path: ['hasta'] })
  .refine((d) => (Date.parse(d.hasta) - Date.parse(d.desde)) / 86_400_000 < MAX_DIAS_HISTORIAL, {
    message: `El período no puede pasar de ${MAX_DIAS_HISTORIAL} días`,
    path: ['hasta'],
  });
export type HistorialQuery = z.infer<typeof historialQuerySchema>;

// Carga manual del depósito para un técnico y día (reemplaza lo anterior). Topes para no guardar basura: un día tiene pocas unidades.
const texto = (max: number) => z.string().trim().min(1).max(max);
const itemCargaSchema = z.object({
  categoria: z.enum(['equipo', 'pantalla', 'sensor_modulo']),
  codigo: texto(80),
  nombre: texto(80),
  cantidad: z.number().int().min(1).max(99),
  serie: z.string().trim().max(40).optional().default(''),
});
export const cargaBodySchema = z.object({
  // "Este técnico no lleva nada ese día".
  sinCarga: z.boolean(),
  items: z.array(itemCargaSchema).max(120),
  materiales: z
    .array(z.object({ codigo: texto(80), nombre: texto(80), cantidad: z.number().int().min(1).max(999) }))
    .max(40),
});
export type CargaBody = z.infer<typeof cargaBodySchema>;

// ---- Stock de equipos con N° de serie, cargado a mano (ver services/stockEquipos.service.ts) ----
const entero = z.coerce.number().int().positive();
const paginado = { pagina: entero.optional(), limite: entero.max(200).optional() };

export const stockSeriesQuerySchema = z.object({
  ubicacion: z.enum(['deposito', 'tecnico', 'laboratorio', 'instalado', 'baja']).optional(),
  tipo: z.string().trim().max(40).optional(),
  q: z.string().trim().max(60).optional(),
  ...paginado,
});
export type StockSeriesQuery = z.infer<typeof stockSeriesQuerySchema>;

export const stockFichaQuerySchema = z.object({ serie: z.string().trim().min(1).max(60) });

export const stockMovimientosQuerySchema = z.object({
  desde: fecha.optional(),
  hasta: fecha.optional(),
  tipo: z.enum(['ingreso', 'baja', 'entrega', 'devolucion', 'laboratorio', 'instalacion']).optional(),
  q: z.string().trim().max(60).optional(),
  ...paginado,
});
export type StockMovimientosQuery = z.infer<typeof stockMovimientosQuerySchema>;

// Cargar equipos al depósito: la lista de series escaneadas o pegadas (el tipo lo decide el servidor por el comienzo de la serie).
export const cargarEquiposBodySchema = z.object({
  series: z.array(z.string().trim().min(1).max(40)).min(1).max(500),
  referencia: z.string().trim().max(80).default(''),
});
export type CargarEquiposBody = z.infer<typeof cargarEquiposBodySchema>;

export const bajaEquipoBodySchema = z.object({
  serie: z.string().trim().min(1).max(40),
  motivo: z.string().trim().min(1, 'Contá por qué se da de baja.').max(200),
});
export type BajaEquipoBody = z.infer<typeof bajaEquipoBodySchema>;

// Stock por cantidad del depósito (sensores, módulos y materiales): ingreso, baja y ajuste por conteo. El saldo nunca lo manda el panel: se calcula en el servidor.
export const cantidadBodySchema = z
  .object({
    tipo: z.enum(['ingreso', 'baja', 'ajuste']),
    categoria: z.enum(['sensor_modulo', 'material']),
    codigo: z.string().trim().min(1).max(80),
    nombre: z.string().trim().min(1).max(80),
    cantidad: z.number().int().min(1).max(100_000).optional(),
    nuevoSaldo: z.number().int().min(0).max(1_000_000).optional(),
    motivo: z.string().trim().max(200).default(''),
    referencia: z.string().trim().max(80).default(''),
  })
  .refine((d) => (d.tipo === 'ajuste' ? d.nuevoSaldo !== undefined : d.cantidad !== undefined), {
    message: 'Falta la cantidad (o, en un ajuste, cuántos hay realmente).',
    path: ['cantidad'],
  });
export type CantidadBody = z.infer<typeof cantidadBodySchema>;

export const cantidadMovimientosQuerySchema = z.object({
  codigo: z.string().trim().max(80).optional(),
  limite: z.coerce.number().int().min(1).max(500).optional(),
});

export const remitosQuerySchema = z
  .object({
    desde: fecha,
    hasta: fecha,
    tecnicoId: z.coerce.number().int().positive().optional(),
    q: z.string().trim().max(60).optional(),
  })
  .refine((d) => d.hasta >= d.desde, { message: 'hasta debe ser igual o posterior a desde', path: ['hasta'] })
  .refine((d) => (Date.parse(d.hasta) - Date.parse(d.desde)) / 86_400_000 < 366, { message: 'El período no puede pasar de un año', path: ['hasta'] });
export type RemitosQuery = z.infer<typeof remitosQuerySchema>;


// ---- Remitos libres y recibos (models/Traspaso.ts) ----
const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Id inválido');
export const traspasoParamsSchema = z.object({ id: objectId });
export const traspasoBodySchema = z.object({
  contraparte: z.object({
    tipo: z.enum(['tecnico', 'cliente', 'laboratorio']),
    tecnicoOdooId: z.number().int().positive().optional(),
    nombre: texto(120),
  }),
  destinoEquipos: z.enum(['deposito', 'laboratorio']).optional().default('deposito'),
  carga: cargaBodySchema,
  notas: z.string().trim().max(500).optional().default(''),
});
export const crearTraspasoBodySchema = traspasoBodySchema.extend({ tipo: z.enum(['remito', 'recibo']) });
export const traspasosQuerySchema = z.object({
  tipo: z.enum(['remito', 'recibo']).optional(),
  estado: z.enum(['borrador', 'firmado']).optional(),
  q: z.string().trim().max(60).optional(),
  limite: z.coerce.number().int().min(1).max(300).optional(),
});
export type TraspasoBody = z.infer<typeof traspasoBodySchema>;
export type CrearTraspasoBody = z.infer<typeof crearTraspasoBodySchema>;
export type TraspasosQuery = z.infer<typeof traspasosQuerySchema>;

// ---- Laboratorio y mínimos de stock ----
export const serieParamsSchema = z.object({ serie: z.string().trim().min(1).max(40) });
export const labEstadoBodySchema = z.object({ estado: z.enum(['en_revision', 'en_reparacion', 'listo']), nota: z.string().trim().max(300).optional().default('') });
export const codigoParamsSchema = z.object({ codigo: z.string().trim().min(1).max(80) });
export const minimoBodySchema = z.object({ minimo: z.number().int().min(0).max(100000).nullable() });
