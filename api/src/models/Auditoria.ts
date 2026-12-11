import { Schema, model, type InferSchemaType } from 'mongoose';

// `texto`: lo que el auditor escribió sobre lo que se observa en la foto.
const FotoAuditoriaSchema = new Schema({ url: { type: String, required: true }, key: { type: String, required: true }, texto: { type: String, default: '' } }, { _id: false });

// Un paso de la lista de chequeo (plantilla fija en services/auditoria.logic.ts). `declarado` es lo que cargó el técnico en
// su hoja (se congela al crear la auditoría); lo demás lo completa el auditor frente a la unidad.
const PasoSchema = new Schema(
  {
    clave: { type: String, required: true },
    declarado: { type: String, default: '' },
    estado: { type: String, enum: ['pendiente', 'ok', 'observacion', 'na'], default: 'pendiente' },
    encontrado: { type: String, default: '' },
    // Solo el paso del equipo: el N° que escribió el auditor coincide con el cargado en la hoja.
    coincide: { type: Boolean, default: null },
    comentario: { type: String, default: '' },
    // Controles, datos o fotos de la hoja que el auditor marcó como NO coincidentes con la unidad.
    discrepancias: { type: [String], default: [] },
    // Por qué no coincide cada una (lo que escribió el auditor), por el nombre del ítem marcado.
    motivos: { type: [new Schema({ item: { type: String, required: true }, motivo: { type: String, default: '' } }, { _id: false })], default: [] },
    fotos: { type: [FotoAuditoriaSchema], default: [] },
  },
  { _id: false },
);

// Auditoría presencial de un servicio ya hecho (conformidad). Es de uso interno: no se manda al cliente ni a Odoo, y el
// técnico auditado nunca la ve (ni el puntaje).
const AuditoriaSchema = new Schema(
  {
    conformidadId: { type: Schema.Types.ObjectId, ref: 'Conformidad', required: true, index: true },
    // Datos de la hoja congelados al crear la auditoría, para listar sin consultar la conformidad.
    servicio: {
      type: new Schema(
        {
          codigoActa: { type: String, default: '' },
          cliente: { type: String, default: '' },
          matricula: { type: String, default: '' },
          fecha: { type: String, default: '' },
          tipoServicio: { type: String, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    tecnicoId: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    tecnicoNombre: { type: String, default: '' },
    auditorId: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    auditorNombre: { type: String, default: '' },
    // 'asignada' = la dejó coordinación; 'propia' = el auditor la abrió por su cuenta frente a una unidad no asignada.
    origen: { type: String, enum: ['asignada', 'propia'], required: true },
    asignadaPor: { type: Schema.Types.ObjectId, ref: 'Usuario', default: null },
    nota: { type: String, default: '' },
    venceAt: { type: Date, default: null },
    estado: { type: String, enum: ['pendiente', 'en_curso', 'hecha', 'cancelada'], default: 'pendiente', index: true },
    pasos: { type: [PasoSchema], default: [] },
    // 1 a 5. Solo se completa al cerrar.
    puntaje: { type: Number, min: 1, max: 5, default: null },
    puntajeSugerido: { type: Number, min: 1, max: 5, default: null },
    resultado: { type: String, enum: ['aprobada', 'con_observaciones'], default: null },
    comentarioGeneral: { type: String, default: '' },
    iniciadaAt: { type: Date, default: null },
    cerradaAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type Auditoria = InferSchemaType<typeof AuditoriaSchema>;
export const AuditoriaModel = model('Auditoria', AuditoriaSchema);
