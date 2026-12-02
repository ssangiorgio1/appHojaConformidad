import { Schema, model } from 'mongoose';

// Contadores correlativos (ej. el N° de remito del depósito). Un documento por contador; se incrementa de forma atómica.
const ContadorSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } });

export const ContadorModel = model('Contador', ContadorSchema);

// Devuelve el siguiente número (empieza en 1). Atómico: dos pedidos simultáneos nunca reciben el mismo.
export async function siguienteNumero(nombre: string): Promise<number> {
  const c = await ContadorModel.findOneAndUpdate({ _id: nombre }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }).lean();
  return c!.seq;
}
