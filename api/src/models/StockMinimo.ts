import { Schema, model } from 'mongoose';

// Mínimo de stock por producto del depósito (para avisar "stock bajo"). Sin valor cargado = sin alerta. Lo edita inventario.
const StockMinimoSchema = new Schema(
  {
    // Clave del producto: 'equipo:full', 'equipo:eco', 'pantalla:10', 'sm:modBPanico'...
    codigo: { type: String, required: true, unique: true },
    minimo: { type: Number, required: true, min: 0 },
    actualizadoPorNombre: { type: String, default: '' },
  },
  { timestamps: true },
);

export const StockMinimoModel = model('StockMinimo', StockMinimoSchema);
