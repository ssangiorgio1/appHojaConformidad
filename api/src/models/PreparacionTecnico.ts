import { Schema, model, type InferSchemaType } from 'mongoose';

// Marca del depósito: "el equipo, los módulos y los sensores de este técnico para este día ya están preparados". Se guarda la
// `firma` de lo que había que preparar en ese momento: si coordinación suma o cambia algo después, la firma de hoy ya no
// coincide y el panel avisa que cambió desde que se preparó. Vence solo a los 60 días.
const PreparacionTecnicoSchema = new Schema(
  {
    // 'YYYY-MM-DD' (hora de Argentina).
    fecha: { type: String, required: true },
    // Id de usuario de Odoo del técnico (la agenda de Odoo no conoce el Usuario de Mongo).
    tecnicoOdooId: { type: Number, required: true },
    firma: { type: String, required: true },
    preparadoPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    preparadoPorNombre: { type: String, default: '' },
    preparadoAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

PreparacionTecnicoSchema.index({ fecha: 1, tecnicoOdooId: 1 }, { unique: true });
PreparacionTecnicoSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type PreparacionTecnico = InferSchemaType<typeof PreparacionTecnicoSchema>;
export const PreparacionTecnicoModel = model('PreparacionTecnico', PreparacionTecnicoSchema);
