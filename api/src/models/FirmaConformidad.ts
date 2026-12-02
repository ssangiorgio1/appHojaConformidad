import { Schema, model, type InferSchemaType } from 'mongoose';

// Pedido de firma de una hoja de conformidad por link: el técnico no encuentra al cliente (o no está con él) y le manda un link para que firme
// desde su propio celular, el PRE o el POST. El pedido es AUTÓNOMO: guarda el resumen que arma la PWA (lo mismo que va en el PDF) y recibe la
// firma, sin depender de que la hoja ya esté en el servidor (el PRE todavía no se sincronizó). La PWA del técnico recoge la firma de acá y la
// guarda en la hoja (pre.firma / post.firma, marcada `remota`); desde ahí sigue el flujo normal de sincronización. El link dura 2 horas y se usa
// una sola vez.
const FirmaRemotaSchema = new Schema(
  {
    url: { type: String, required: true },
    key: { type: String, required: true },
    satisfaccion: { type: String, enum: ['satisfecho', 'insatisfecho'] },
    motivo: { type: String },
    nombreFirmante: { type: String, required: true },
    dniFirmante: { type: String, required: true },
    cargoFirmante: { type: String, required: true },
  },
  { _id: false },
);

const FirmaConformidadSchema = new Schema(
  {
    // Secreto del link: quien lo tiene puede firmar una vez, nada más.
    token: { type: String, required: true, unique: true },
    creadaPor: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    // Identifican la hoja en la PWA (clientId) y el día: con eso se arma el nombre del archivo de la firma, igual que el resto de la hoja.
    clientId: { type: String, required: true },
    fecha: { type: String, required: true },
    fase: { type: String, enum: ['pre', 'post'], required: true },
    cliente: { type: String, default: '' },
    matricula: { type: String, default: '' },
    tecnico: { type: String, default: '' },
    // Lo que va a leer el cliente antes de firmar (armado en la PWA, sin fotos).
    resumen: { type: Schema.Types.Mixed, required: true },
    // Hasta cuándo se puede firmar (2 horas desde que se pidió).
    venceAt: { type: Date, required: true },
    // Cuándo firmó el cliente, desde dónde (rastro por si después se discute) y la firma ya guardada.
    firmedAt: { type: Date },
    firmaIp: { type: String, default: '' },
    firmaUserAgent: { type: String, default: '' },
    firma: { type: FirmaRemotaSchema },
    // Mongo borra el pedido solo un día después de vencer (para poder decir "venció" un rato más y dar tiempo a la PWA de recoger la firma).
    borrarAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

FirmaConformidadSchema.index({ creadaPor: 1, clientId: 1, fase: 1, createdAt: -1 });

export type FirmaConformidad = InferSchemaType<typeof FirmaConformidadSchema>;
export const FirmaConformidadModel = model('FirmaConformidad', FirmaConformidadSchema);
