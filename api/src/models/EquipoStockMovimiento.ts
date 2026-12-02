import { Schema, model, type InferSchemaType } from 'mongoose';

// Libro de movimientos del stock de equipos: SOLO SE AGREGA. Nunca se edita ni se borra; un error se corrige con otro movimiento. La ficha de
// cada equipo (EquipoStock) sale de acá. No vence nunca: es el registro.
const LugarSchema = new Schema(
  {
    tipo: { type: String, enum: ['externo', 'deposito', 'tecnico', 'laboratorio', 'cliente', 'instalado', 'baja'], required: true },
    tecnicoOdooId: { type: Number },
    tecnicoNombre: { type: String },
    nombre: { type: String },
  },
  { _id: false },
);

const EquipoStockMovimientoSchema = new Schema(
  {
    // 'ingreso' = entra al depósito (compra, fabricación, reingreso). 'baja' = se descarta. El resto queda para las siguientes fases:
    // 'entrega' (depósito → técnico), 'devolucion' (técnico → depósito), 'laboratorio', 'instalacion'.
    tipo: { type: String, enum: ['ingreso', 'baja', 'entrega', 'devolucion', 'laboratorio', 'instalacion'], required: true },
    equipoId: { type: Schema.Types.ObjectId, ref: 'EquipoStock', required: true },
    serie: { type: String, required: true },
    tipoEquipo: { type: String, default: '' },
    tipoEquipoNombre: { type: String, default: '' },
    origen: { type: LugarSchema, required: true },
    destino: { type: LugarSchema, required: true },
    motivo: { type: String, default: '' },
    // Comprobante que lo originó (remito, factura, lote...).
    referencia: { type: String, default: '' },
    por: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    porNombre: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

EquipoStockMovimientoSchema.index({ createdAt: -1 });
EquipoStockMovimientoSchema.index({ equipoId: 1, createdAt: 1 });
EquipoStockMovimientoSchema.index({ serie: 1 });

export type EquipoStockMovimiento = InferSchemaType<typeof EquipoStockMovimientoSchema>;
export const EquipoStockMovimientoModel = model('EquipoStockMovimiento', EquipoStockMovimientoSchema);
