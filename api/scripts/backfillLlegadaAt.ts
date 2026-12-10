// Una sola vez: completa `llegadaAt` en las hojas anteriores a ese campo (completoRecibidoAt si ya llegó completa, si no createdAt).
// Dry-run por defecto; con --apply escribe. Uso: pnpm --filter @wara/api exec tsx scripts/backfillLlegadaAt.ts [--apply]
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { ConformidadModel } from '../src/models/Conformidad.js';

async function main() {
  const apply = process.argv.includes('--apply');
  await connectDB();
  const filtro = { $or: [{ llegadaAt: null }, { llegadaAt: { $exists: false } }] };
  const faltan = await ConformidadModel.collection.countDocuments(filtro);
  console.log(`Hojas sin llegadaAt: ${faltan}${apply ? '' : ' (dry-run, usar --apply)'}`);
  if (apply && faltan) {
    const r = await ConformidadModel.collection.updateMany(filtro, [{ $set: { llegadaAt: { $ifNull: ['$completoRecibidoAt', '$createdAt'] } } }]);
    console.log('Actualizadas:', r.modifiedCount);
  }
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
