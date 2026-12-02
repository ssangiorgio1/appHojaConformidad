import { Schema, model, type InferSchemaType } from 'mongoose';

// Remito del depósito firmado por quien lo recibió (el técnico, un cliente o el laboratorio) desde su celular. Firmado = cerrado: el
// remito de ese día y técnico ya no se puede modificar. Guarda una copia de lo que se firmó y NO vence (es el comprobante de entrega).
// Sin firma, el remito sigue siendo un borrador en PreparacionCarga. Una sola firma por día y técnico (índice único).
const RemitoFirmadoSchema = new Schema(
  {
    // 'YYYY-MM-DD' (hora de Argentina): el día del remito.
    fecha: { type: String, required: true },
    tecnicoOdooId: { type: Number, required: true },
    tecnicoNombre: { type: String, default: '' },
    // Lo que decía el remito al firmar ({ sinCarga, items, materiales }).
    carga: { type: Schema.Types.Mixed, required: true },
    resumen: { type: String, default: '' },
    // N° correlativo del remito (R-000001...), asignado al firmar. Ausente en remitos firmados antes de que existiera.
    numero: { type: Number, index: { unique: true, sparse: true } },
    // Quién guardó y cerró el remito (pidió la firma).
    entregaPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    entregaNombre: { type: String, default: '' },
    // Quién recibió y firmó (no siempre es el técnico: a veces es un cliente o el laboratorio).
    recibeNombre: { type: String, required: true, trim: true },
    recibeVinculo: { type: String, enum: ['tecnico', 'cliente', 'laboratorio', 'otro'], required: true },
    // PNG en data URL.
    firma: { type: String, required: true },
    firmedAt: { type: Date, required: true },
    // Desde dónde se firmó (IP y navegador del celular): rastro por si después se discute la firma.
    // Cuándo se movió el stock por este remito, y lo que no se pudo mover (para revisarlo).
    stockMovidoAt: { type: Date },
    stockErrores: { type: [String], default: [] },
    firmaIp: { type: String, default: '' },
    firmaUserAgent: { type: String, default: '' },
  },
  { timestamps: true },
);

RemitoFirmadoSchema.index({ fecha: 1, tecnicoOdooId: 1 }, { unique: true });

export type RemitoFirmado = InferSchemaType<typeof RemitoFirmadoSchema>;
export const RemitoFirmadoModel = model('RemitoFirmado', RemitoFirmadoSchema);
