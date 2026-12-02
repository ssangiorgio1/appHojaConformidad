import { Schema, model, type InferSchemaType } from 'mongoose';

// Lo que el depósito (Alejandro) carga a mano para cada técnico y día: el remito de lo que lleva (equipos y pantallas con su N° de
// serie, sensores y módulos) y los materiales comunes (cinta, precintos, ramales...). Es una sola lista por técnico y día, como el
// remito de BO3: no se reparte entre las unidades. Mientras los productos no vengan de Odoo, esto es lo que dice qué se prepara y de
// acá sale después el PDF del remito. Va aparte de PreparacionTecnico (la marca de "preparado") para que desmarcar no borre lo
// cargado. Vence solo a los 60 días.
const ItemSchema = new Schema(
  {
    categoria: { type: String, enum: ['equipo', 'pantalla', 'sensor_modulo'], required: true },
    // Clave del catálogo (ej. 'equipo:full', 'pantalla:10', 'sm:<casilla>') o 'otro' con nombre libre.
    codigo: { type: String, required: true },
    nombre: { type: String, required: true },
    cantidad: { type: Number, required: true, min: 1, max: 99 },
    // N° de serie del equipo o la pantalla (opcional al cargar, hace falta para el remito).
    serie: { type: String, default: '' },
  },
  { _id: false },
);

const MaterialSchema = new Schema(
  {
    codigo: { type: String, required: true },
    nombre: { type: String, required: true },
    cantidad: { type: Number, required: true, min: 1, max: 999 },
  },
  { _id: false },
);

const PreparacionCargaSchema = new Schema(
  {
    // 'YYYY-MM-DD' (hora de Argentina).
    fecha: { type: String, required: true },
    // Id de usuario de Odoo del técnico.
    tecnicoOdooId: { type: Number, required: true },
    // "Este técnico no lleva nada ese día": cuenta como cargado.
    sinCarga: { type: Boolean, default: false },
    items: { type: [ItemSchema], default: [] },
    materiales: { type: [MaterialSchema], default: [] },
    actualizadoPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    actualizadoPorNombre: { type: String, default: '' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

PreparacionCargaSchema.index({ fecha: 1, tecnicoOdooId: 1 }, { unique: true });
PreparacionCargaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type PreparacionCarga = InferSchemaType<typeof PreparacionCargaSchema>;
export const PreparacionCargaModel = model('PreparacionCarga', PreparacionCargaSchema);
