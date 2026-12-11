import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { UsuarioModel } from '../src/models/Usuario.js';
import { generarCodigoVinculo, procesarUpdateTecnicos } from '../src/services/agendaAvisos.service.js';

// Vincula el Telegram de un técnico (o de quien pruebe) con su usuario SIN webhook: genera el link, espera el "Iniciar" con getUpdates y
// guarda el chat. Para pruebas locales; en producción el mismo vínculo lo hace el webhook (/api/telegram-tecnicos/webhook).
// Uso: pnpm telegram:vincular <email>
async function api(metodo: string, cuerpo: Record<string, unknown> = {}) {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TECNICOS_BOT_TOKEN}/${metodo}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  return (await res.json()) as { ok: boolean; result?: any; description?: string };
}

async function main() {
  const email = process.argv[2]?.toLowerCase().trim();
  if (!email) throw new Error('Uso: pnpm telegram:vincular <email>');
  if (!env.TELEGRAM_TECNICOS_BOT_TOKEN) throw new Error('Falta TELEGRAM_TECNICOS_BOT_TOKEN en .env.pruebas');

  const yo = await api('getMe');
  if (!yo.ok) throw new Error(`El token no es válido (Telegram: ${yo.description}).`);
  const username = yo.result.username as string;

  await connectDB();
  const usuario = await UsuarioModel.findOne({ email });
  if (!usuario) throw new Error(`No hay un usuario ${email} en la base.`);

  const codigo = await generarCodigoVinculo(usuario._id);
  console.log(`\nAbrí este link en Telegram y tocá "Iniciar":\n\n  https://t.me/${username}?start=${codigo}\n\n(esperando hasta 5 minutos...)`);

  const limite = Date.now() + 5 * 60_000;
  let offset = 0;
  while (Date.now() < limite) {
    const r = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
    if (!r.ok) throw new Error(`getUpdates falló: ${r.description} (si el bot tiene un webhook registrado hay que quitarlo para probar así)`);
    for (const u of r.result as Array<{ update_id: number; message?: any }>) {
      offset = u.update_id + 1;
      const vinculado = await procesarUpdateTecnicos(u);
      if (vinculado) {
        console.log(`✅ Vinculado: ${vinculado}`);
        await mongoose.disconnect();
        return;
      }
    }
  }
  console.log('Se agotó el tiempo sin recibir el "Iniciar".');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
