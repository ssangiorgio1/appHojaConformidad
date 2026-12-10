import { Schema, model, type InferSchemaType } from 'mongoose';

// Acta de retiro o entrega de equipo (5º tipo de servicio): el cliente desinstaló el equipo por su cuenta y se lo
// entrega al técnico o lo deja para retirar. No se interviene la unidad, así que no hay PRE, paso intermedio ni POST
// y por eso no vive en Conformidad. Ver docs-retiro-entrega-equipo.md.
const FirmaRetiroSchema = new Schema(
  {
    // Sin url cuando no hubo quien firmara (entonces va `motivo`).
    url: { type: String },
    key: { type: String },
    firmedAt: { type: Date },
    nombreFirmante: { type: String, default: '' },
    motivo: { type: String, default: '' },
  },
  { _id: false },
);

const AdicionalSchema = new Schema(
  {
    nombre: { type: String, required: true, trim: true },
    recibido: { type: Boolean, required: true },
  },
  { _id: false },
);

// Fotos del equipo / sensor que se retira (ya subidas al bucket público de R2).
const FotoRetiroSchema = new Schema(
  {
    url: { type: String, required: true },
    key: { type: String },
  },
  { _id: false },
);

// Alta del equipo en el sistema correspondiente: mismo check manual por área que en Conformidad (quién y cuándo).
const AltaCheckSchema = new Schema(
  {
    checked: { type: Boolean, default: false },
    usuarioId: { type: Schema.Types.ObjectId, ref: 'Usuario', default: null },
    fecha: { type: Date, default: null },
  },
  { _id: false },
);

const AltaEquipoSchema = new Schema(
  {
    mesaAyuda: { type: AltaCheckSchema, default: () => ({}) },
    coordinacion: { type: AltaCheckSchema, default: () => ({}) },
  },
  { _id: false },
);

const RetiroEquipoSchema = new Schema(
  {
    // uuid generado en el dispositivo: el envío sin señal es idempotente (mismo criterio que SubtareaIncidencia).
    clientId: { type: String, index: { unique: true, sparse: true } },
    tareaOdooId: { type: Number, required: true, index: true },
    // Unidad (subtarea) cuando la tarea es un lote; null en una tarea suelta.
    subtareaOdooId: { type: Number, default: null, index: true },
    mergedTaskIds: { type: [Number], default: undefined },
    subtareaNombre: { type: String, default: '' },
    ticketOdooId: { type: Number, default: null },
    clienteNombre: { type: String, default: '' },
    tecnicoId: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    // Día de la visita (YYYY-MM-DD).
    fecha: { type: String, required: true, index: true },
    // 'entrega': el cliente se lo da en mano al técnico. 'deja_para_retirar': queda en un lugar o con una persona.
    modalidad: { type: String, enum: ['entrega', 'deja_para_retirar'], required: true },
    equipo: {
      numero: { type: String, default: '' },
      imei: { type: String, default: '' },
      estado: { type: String, enum: ['', 'completo', 'danado', 'incompleto'], default: '' },
    },
    // Otros equipos entregados en la misma acta (el primero va en `equipo`, con el estado de todos).
    equiposExtra: { type: [{ _id: false, numero: { type: String, default: '' }, imei: { type: String, default: '' } }], default: [] },
    adicionales: { type: [AdicionalSchema], default: [] },
    // Quién entrega el equipo o con quién/dónde queda.
    entrega: {
      nombre: { type: String, default: '' },
      telefono: { type: String, default: '' },
      lugar: { type: String, default: '' },
    },
    observaciones: { type: String, default: '' },
    // Cambio de unidad: el equipo que entregó el cliente no vuelve al laboratorio, el técnico lo instala en otra unidad.
    reinstalaEnOtraUnidad: { type: Boolean, default: false },
    // El cliente avisó que ya había desinstalado el equipo pero no lo encuentra o lo extravió (solo modalidad 'entrega'): no hay equipo que recibir.
    equipoExtraviado: { type: Boolean, default: false },
    altaEquipo: { type: AltaEquipoSchema, default: () => ({}) },
    firma: { type: FirmaRetiroSchema, default: null },
    fotos: { type: [FotoRetiroSchema], default: [] },
    // Resultado del envío del PDF al ticket (best-effort: no bloquea el guardado).
    pdfAt: { type: Date, default: null },
    pdfError: { type: String, default: '' },
  },
  { timestamps: true },
);

export type RetiroEquipo = InferSchemaType<typeof RetiroEquipoSchema>;
export const RetiroEquipoModel = model('RetiroEquipo', RetiroEquipoSchema);
