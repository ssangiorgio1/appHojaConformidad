import { Schema, model, type InferSchemaType } from 'mongoose';

// Una caída de la PWA en el celular de un técnico ("La pestaña se ha bloqueado" de Chrome, casi siempre por falta de memoria).
// Esa caída no la puede atrapar ningún código de la app: la PWA va dejando un rastro en el teléfono (qué pantalla, cuánto pesa la
// hoja, cuánta memoria quedaba, los últimos toques) y, al volver a abrir, si el rastro anterior quedó "visible" sin cerrarse, lo
// manda acá. Sirve para ver patrones (mismo modelo de celular, misma pantalla, hojas muy pesadas). Vence a los 90 días.
const HojaSchema = new Schema(
  {
    id: { type: String, default: '' },
    tipo: { type: String, enum: ['pre', 'post', 'otra'], default: 'otra' },
    // Peso aproximado de la hoja guardada en el celular, en KB (las fotos y la firma van como texto, y son casi todo).
    kb: { type: Number, default: 0 },
    fotos: { type: Number, default: 0 },
    // Fotos guardadas sin miniatura (anteriores a la miniatura): al mostrarlas el navegador decodifica la imagen entera.
    fotosSinMiniatura: { type: Number, default: 0 },
    firmaKb: { type: Number, default: 0 },
  },
  { _id: false },
);

const CaidaPwaSchema = new Schema(
  {
    // Una sesión de la app = una caída como mucho (el celular puede reintentar el envío: no se duplica).
    sesionId: { type: String, required: true, unique: true },
    tecnicoId: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    tecnicoNombre: { type: String, default: '' },
    // Último latido que se alcanzó a guardar antes de caerse.
    ocurrioAt: { type: Date, required: true },
    inicioSesionAt: { type: Date, default: null },
    detectadaAt: { type: Date, required: true },
    ruta: { type: String, default: '' },
    hoja: { type: HojaSchema, default: null },
    migas: { type: [String], default: [] },
    jsHeapMb: { type: Number, default: null },
    jsHeapLimiteMb: { type: Number, default: null },
    deviceMemoryGb: { type: Number, default: null },
    almacenamientoUsadoMb: { type: Number, default: null },
    dpr: { type: Number, default: null },
    pantalla: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    appVersion: { type: String, default: '' },
    enLinea: { type: Boolean, default: null },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
  },
  { versionKey: false },
);

CaidaPwaSchema.index({ ocurrioAt: -1 });

export type CaidaPwa = InferSchemaType<typeof CaidaPwaSchema>;
export const CaidaPwaModel = model('CaidaPwa', CaidaPwaSchema);
