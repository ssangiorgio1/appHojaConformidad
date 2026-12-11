import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { AgendaAvisoModel } from '../src/models/AgendaAviso.js';
import { UsuarioModel } from '../src/models/Usuario.js';
import { ejecutarAvisosAgenda, enviarResumenManana } from '../src/services/agendaAvisos.service.js';
import { hoyAr, sumarDias, type ItemAgenda } from '../src/services/agendaAvisos.logic.js';

// Corre a mano lo que hace el cron. Uso: pnpm avisos:probar <ejecutar|resumen|olvidar|reiniciar> [email]
//  ejecutar  → una pasada de avisos (la primera vez solo guarda la foto de la agenda).
//  resumen   → el resumen de "mañana" (ignora si ya se mandó hoy).
//  olvidar   → borra de la foto guardada la primera tarea de hoy/mañana del técnico: la próxima pasada la ve como NUEVA.
//  reiniciar → borra la foto del técnico (la próxima pasada vuelve a ser la primera).
async function main() {
  const [accion, email] = process.argv.slice(2);
  await connectDB();
  if (accion === 'ejecutar') {
    console.log(await ejecutarAvisosAgenda());
  } else if (accion === 'resumen') {
    if (email) await AgendaAvisoModel.updateOne({ tecnicoId: (await UsuarioModel.findOne({ email: email.toLowerCase() }))?._id }, { $set: { ultimoResumenFecha: '' } });
    console.log(await enviarResumenManana());
  } else if (accion === 'olvidar' || accion === 'reiniciar') {
    const u = email ? await UsuarioModel.findOne({ email: email.toLowerCase() }) : null;
    if (!u) throw new Error('Pasá el email del técnico.');
    if (accion === 'reiniciar') {
      await AgendaAvisoModel.deleteOne({ tecnicoId: u._id });
      console.log('Foto borrada.');
    } else {
      const doc = await AgendaAvisoModel.findOne({ tecnicoId: u._id });
      if (!doc) throw new Error('Todavía no hay foto: corré "ejecutar" primero.');
      const hoy = hoyAr(new Date());
      const items = doc.items as ItemAgenda[];
      const i = items.findIndex((x) => x.fecha === hoy || x.fecha === sumarDias(hoy, 1));
      if (i < 0) throw new Error('No hay tareas de hoy ni de mañana en la foto.');
      console.log(`Olvidada: ${items[i].titulo} (${items[i].fecha} ${items[i].hora})`);
      items.splice(i, 1);
      doc.set('items', items);
      doc.markModified('items');
      await doc.save();
    }
  } else {
    throw new Error('Uso: pnpm avisos:probar <ejecutar|resumen|olvidar|reiniciar> [email]');
  }
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
