import { Schema, model, type InferSchemaType } from 'mongoose';

// Por técnico: cómo se veía su agenda (hoy y los próximos días) la última vez que se miró, para detectar qué cambió y avisarle por
// Telegram. Ver services/agendaAvisos.service.ts.
const AgendaAvisoSchema = new Schema(
  {
    tecnicoId: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, unique: true },
    // false hasta la primera pasada: esa solo guarda la foto, no avisa de todo lo que el técnico ya tenía.
    inicializada: { type: Boolean, default: false },
    items: { type: [Schema.Types.Mixed], default: [] },
    // Cambios detectados que todavía no se mandaron: se juntan hasta que una pasada no trae nada nuevo (o pasan 30 min).
    pendientes: { type: [Schema.Types.Mixed], default: [] },
    pendienteDesde: { type: Date, default: null },
    // Fecha (YYYY-MM-DD) del último resumen de "mañana" ya enviado: un reintento de QStash no lo duplica.
    ultimoResumenFecha: { type: String, default: '' },
  },
  { timestamps: true },
);

export type AgendaAviso = InferSchemaType<typeof AgendaAvisoSchema>;
export const AgendaAvisoModel = model('AgendaAviso', AgendaAvisoSchema);
