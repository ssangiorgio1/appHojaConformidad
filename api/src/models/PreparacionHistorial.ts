import { Schema, model, type InferSchemaType } from 'mongoose';

// Historial del remito del depósito: un asiento por cada vez que se guardó el remito de un técnico y día, se marcó "preparado" o se
// quitó la marca. Solo se agrega (nunca se edita ni se borra) y NO vence: es el registro de lo que se fue entregando. El remito vigente
// vive en PreparacionCarga y la marca en PreparacionTecnico; esto guarda cada versión.
const PreparacionHistorialSchema = new Schema(
  {
    // 'YYYY-MM-DD' (hora de Argentina): el día del remito, no el de cuando se guardó.
    fecha: { type: String, required: true },
    tecnicoOdooId: { type: Number, required: true },
    tecnicoNombre: { type: String, default: '' },
    tipo: { type: String, enum: ['remito', 'preparado', 'marca_quitada', 'firmado'], required: true },
    // Por qué se quitó la marca (ej. "Se editó el remito").
    motivo: { type: String, default: '' },
    por: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    porNombre: { type: String, default: '' },
    // Solo en 'remito' y 'preparado': lo que decía el remito en ese momento ({ sinCarga, items, materiales }), ya validado al guardarlo.
    carga: { type: Schema.Types.Mixed, default: null },
    resumen: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

PreparacionHistorialSchema.index({ fecha: 1, tecnicoOdooId: 1, createdAt: -1 });
PreparacionHistorialSchema.index({ createdAt: -1 });

export type PreparacionHistorial = InferSchemaType<typeof PreparacionHistorialSchema>;
export const PreparacionHistorialModel = model('PreparacionHistorial', PreparacionHistorialSchema);
