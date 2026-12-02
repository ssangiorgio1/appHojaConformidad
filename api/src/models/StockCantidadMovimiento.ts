import { Schema, model, type InferSchemaType } from 'mongoose';

// Libro de movimientos del stock POR CANTIDAD del depósito (sensores, módulos y materiales): lo que BO3 no tiene y se carga a mano. SOLO SE
// AGREGA: nunca se edita ni se borra; un error se corrige con otro movimiento (un ajuste con motivo). El saldo de cada ítem es la suma de sus
// movimientos. Los equipos con N° de serie van aparte (StockSerie / StockMovimiento, copiados de BO3). No vence nunca.
const StockCantidadMovimientoSchema = new Schema(
  {
    categoria: { type: String, enum: ['sensor_modulo', 'material'], required: true },
    // Clave del catálogo del panel (ej. 'sm:modBPanico', 'mat:cinta'): libre para la API.
    codigo: { type: String, required: true },
    nombre: { type: String, required: true },
    // 'ingreso' = entra al depósito (compra, devolución de afuera). 'baja' = se descarta o se pierde. 'ajuste' = corrección tras contar (con motivo). 'entrega' = sale con un remito firmado (referencia = N° de remito).
    tipo: { type: String, enum: ['ingreso', 'baja', 'ajuste', 'entrega', 'devolucion'], required: true },
    // Con signo: + entra, − sale. Nunca 0.
    cantidad: { type: Number, required: true },
    // Saldo del ítem DESPUÉS de este movimiento (para leer el historial sin recalcular).
    saldoDespues: { type: Number, required: true },
    motivo: { type: String, default: '' },
    // Comprobante que lo originó (remito del proveedor, factura...).
    referencia: { type: String, default: '' },
    por: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true },
    porNombre: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

StockCantidadMovimientoSchema.index({ codigo: 1, createdAt: -1 });
StockCantidadMovimientoSchema.index({ createdAt: -1 });

export type StockCantidadMovimiento = InferSchemaType<typeof StockCantidadMovimientoSchema>;
export const StockCantidadMovimientoModel = model('StockCantidadMovimiento', StockCantidadMovimientoSchema);
