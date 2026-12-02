import { Schema, model, type InferSchemaType } from 'mongoose';

// Pedido de firma de una hoja de ruta del depósito: el panel genera un link/QR, el técnico firma desde su celular y
// la firma vuelve al panel. Guarda una copia de lo que se firma (la transferencia todavía vive en el panel).
const LineaSchema = new Schema(
  {
    nombre: { type: String, required: true, trim: true },
    cantidad: { type: Number, required: true },
    series: { type: [String], default: [] },
  },
  { _id: false },
);

const FirmaTransferenciaSchema = new Schema(
  {
    // Secreto del link: quien lo tiene puede firmar una vez, nada más. No se reutiliza entre transferencias.
    token: { type: String, required: true, unique: true },
    transferenciaId: { type: String, required: true, index: true },
    tecnicoNombre: { type: String, required: true, trim: true },
    sentido: { type: String, enum: ['a_tecnico', 'a_deposito'], required: true },
    lineas: { type: [LineaSchema], default: [] },
    // Solo si el pedido es de un remito del depósito: qué remito (día y técnico) y una copia de lo que se firma. Al firmar se
    // compara con el remito actual: si cambió, la firma se rechaza.
    remito: { type: new Schema({ fecha: String, tecnicoId: Number, carga: Schema.Types.Mixed }, { _id: false }), default: undefined },
    // Solo si el pedido es de un remito libre o un recibo (models/Traspaso.ts): id del documento y su tipo.
    traspaso: { type: new Schema({ id: String, tipo: String }, { _id: false }), default: undefined },
    // Nombre de quien guardó y cerró el remito (pidió la firma).
    entregaNombre: { type: String, default: '' },
    creadaPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    // PNG en data URL. Mientras es null el link sigue pendiente.
    firma: { type: String, default: null },
    firmedAt: { type: Date, default: null },
    // Mongo borra el pedido solo al vencer (TTL).
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

export type FirmaTransferencia = InferSchemaType<typeof FirmaTransferenciaSchema>;
export const FirmaTransferenciaModel = model('FirmaTransferencia', FirmaTransferenciaSchema);
