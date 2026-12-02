import { Schema, model, type InferSchemaType } from 'mongoose';

const usuarioSchema = new Schema(
  {
    firebaseUid: { type: String, unique: true, sparse: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    nombre: { type: String, default: '' },
    role: {
      type: String,
      enum: ['tecnico', 'admin', 'superadmin', 'coordinacion', 'mesa_ayuda', 'inventario'],
      default: 'tecnico',
    },
    legajo: { type: String, default: '' },
    activo: { type: Boolean, default: true },
    // Id de res.users en Odoo que representa a este técnico en Field
    // Service (calendarTask.service.ts). Es administrativo — lo setea
    // admin/superadmin desde /usuarios — distinto del `odoo` de abajo, que
    // es el login/password personal que el propio técnico vincula para
    // postear conformidades como sí mismo.
    odooUserId: { type: Number, default: null },
    // Técnico's personal Odoo account, linked from the profile screen so the
    // hoja de conformidad PDF can be posted to a ticket as them instead of
    // the shared service account. passwordEnc is AES-256-GCM (see
    // utils/secretBox.ts) — never sent to the client.
    odoo: {
      type: {
        login: { type: String, required: true },
        passwordEnc: { type: String, required: true },
        displayName: { type: String, required: true },
        linkedAt: { type: Date, required: true },
      },
      default: undefined,
    },
  },
  { timestamps: true },
);

export type Usuario = InferSchemaType<typeof usuarioSchema>;
export const UsuarioModel = model('Usuario', usuarioSchema);
