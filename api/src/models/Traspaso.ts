import { Schema, model, type InferSchemaType } from 'mongoose';

// Traspaso del depósito que NO sale de la agenda de un técnico (esos son los remitos de Preparación):
// - 'remito' (libre): el depósito entrega a un técnico (con o sin tareas ese día), a un cliente que retira o al laboratorio.
// - 'recibo': el depósito recibe devuelto de un técnico, un cliente o el laboratorio (los equipos pueden ir al laboratorio a revisarse).
// Es un BORRADOR hasta que lo firma la contraparte desde su celular (link/QR); firmado = cerrado: no se modifica más y recién ahí mueve el
// stock. No vence nunca. El N° es correlativo y se asigna al firmar ('remito' comparte la numeración con los remitos de Preparación).
const ContraparteSchema = new Schema(
  {
    tipo: { type: String, enum: ['tecnico', 'cliente', 'laboratorio'], required: true },
    // Solo si es un técnico: su id de usuario de Odoo (así el stock queda "con ese técnico").
    tecnicoOdooId: { type: Number },
    nombre: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const TraspasoSchema = new Schema(
  {
    tipo: { type: String, enum: ['remito', 'recibo'], required: true },
    estado: { type: String, enum: ['borrador', 'firmado'], default: 'borrador', required: true },
    numero: { type: Number },
    // Remito: a quién se entrega. Recibo: de quién se recibe.
    contraparte: { type: ContraparteSchema, required: true },
    // Solo recibo: adónde van los equipos recibidos ('laboratorio' = a revisar; sensores y módulos siempre al depósito).
    destinoEquipos: { type: String, enum: ['deposito', 'laboratorio'], default: 'deposito' },
    // { sinCarga, items, materiales } (misma forma que el remito de Preparación).
    carga: { type: Schema.Types.Mixed, required: true },
    notas: { type: String, default: '', trim: true, maxlength: 500 },
    creadoPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    creadoPorNombre: { type: String, default: '' },
    // Quién firmó (el que recibe en un remito; el que entrega en un recibo) y desde dónde.
    firmanteNombre: { type: String },
    firmanteVinculo: { type: String, enum: ['tecnico', 'cliente', 'laboratorio', 'otro'] },
    firma: { type: String },
    firmedAt: { type: Date },
    firmaIp: { type: String, default: '' },
    firmaUserAgent: { type: String, default: '' },
    // Cuándo se movió el stock y lo que no se pudo mover (para revisarlo).
    stockMovidoAt: { type: Date },
    stockErrores: { type: [String], default: [] },
  },
  { timestamps: true },
);

TraspasoSchema.index({ createdAt: -1 });
// Parcial (no sparse): un índice compuesto sparse igual indexa los borradores sin número y chocarían entre sí.
TraspasoSchema.index({ tipo: 1, numero: 1 }, { unique: true, partialFilterExpression: { numero: { $type: 'number' } } });
TraspasoSchema.index({ estado: 1, tipo: 1 });

export type Traspaso = InferSchemaType<typeof TraspasoSchema>;
export const TraspasoModel = model('Traspaso', TraspasoSchema);
