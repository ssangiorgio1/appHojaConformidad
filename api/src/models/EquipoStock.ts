import { Schema, model, type InferSchemaType } from 'mongoose';

// Stock de equipos con N° de serie, cargado A MANO por el depósito: UNA ficha por serie con dónde está AHORA (la historia está en
// EquipoStockMovimiento, que es la fuente de verdad). El tipo (Full / ECO / GS12 / pantalla) sale de los primeros 4 dígitos de la serie
// (ver equipoSerie.ts en @wara/shared): BO3 no los distingue, por eso el stock ya no se copia de ahí. No vence nunca.
const UbicacionSchema = new Schema(
  {
    // Hoy solo se usan 'deposito' y 'baja'; el resto queda para cuando se entregue a técnicos y se instale (el stock se mueve con las hojas).
    tipo: { type: String, enum: ['deposito', 'tecnico', 'laboratorio', 'cliente', 'instalado', 'baja'], required: true },
    tecnicoOdooId: { type: Number },
    tecnicoNombre: { type: String },
    // Persona del laboratorio o cliente que recibió (cuando la ubicación no es un técnico).
    nombre: { type: String },
  },
  { _id: false },
);

const EquipoStockSchema = new Schema(
  {
    // En mayúsculas y sin espacios: es la identidad.
    serie: { type: String, required: true, trim: true },
    // Clave y nombre del tipo según el prefijo ('equipo:full'...). 'otro' = prefijo que todavía no está en la tabla.
    tipo: { type: String, required: true },
    tipoNombre: { type: String, required: true },
    // Los 4 primeros caracteres de la serie (el lote).
    prefijo: { type: String, default: '' },
    ubicacion: { type: UbicacionSchema, required: true },
    // Desde cuándo está en esta ubicación.
    desde: { type: Date, required: true },
    ultimoMovimiento: { type: Schema.Types.ObjectId, ref: 'EquipoStockMovimiento' },
    // Solo en el laboratorio: en qué paso de la revisión está y una nota (qué tiene, qué se le hizo).
    estadoLab: { type: String, enum: ['en_revision', 'en_reparacion', 'listo'] },
    notaLab: { type: String, default: '' },
  },
  { timestamps: true },
);

EquipoStockSchema.index({ serie: 1 }, { unique: true });
EquipoStockSchema.index({ 'ubicacion.tipo': 1, tipo: 1 });
EquipoStockSchema.index({ desde: -1 });

export type EquipoStock = InferSchemaType<typeof EquipoStockSchema>;
export const EquipoStockModel = model('EquipoStock', EquipoStockSchema);
