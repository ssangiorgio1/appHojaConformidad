import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { UsuarioModel } from '../models/Usuario.js';
import { AgendaAvisoModel } from '../models/AgendaAviso.js';
import { arDateToOdooUtc, listCalendarTasks } from './calendarTask.service.js';
import {
  colapsar,
  diferencias,
  esHoraSilenciosa,
  hoyAr,
  itemsDeTareas,
  redactarAvisos,
  redactarResumen,
  sumarDias,
  type Aviso,
  type ItemAgenda,
} from './agendaAvisos.logic.js';

// Avisos de agenda por Telegram a los técnicos (bot aparte del de clientes). Dos cosas:
//  - ejecutarAvisosAgenda (cada ~10 min): compara la agenda de hoy/mañana con la última foto y avisa lo nuevo, agrupado.
//  - enviarResumenManana (18:00): "Mañana tenés N tareas".
// Los dispara QStash (routes/internal.routes.ts); también se pueden correr a mano (scripts/probarAvisosAgenda.ts).

// Cuánto se mira hacia adelante: más allá de mañana no se avisa, pero ver el rango permite distinguir "se movió" de "desapareció".
const DIAS_RANGO = 7;
// Si los cambios siguen llegando sin pausa, igual se manda lo acumulado pasado este tiempo.
const MAX_ESPERA_MS = 30 * 60_000;

export type ResultadoEnvio = 'ok' | 'bloqueado' | 'error';

const INTENTOS_ENVIO = 3;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function enviarATecnico(chatId: string, texto: string, silencioso: boolean): Promise<{ resultado: ResultadoEnvio; detalle?: string }> {
  if (!env.TELEGRAM_TECNICOS_BOT_TOKEN) return { resultado: 'error', detalle: 'TELEGRAM_TECNICOS_BOT_TOKEN no configurado' };
  let detalle = '';
  // Hasta 3 intentos: la conexión a Telegram a veces tarda en abrirse y el primer intento falla sin que el mensaje se haya enviado.
  for (let intento = 1; intento <= INTENTOS_ENVIO; intento++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TECNICOS_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: texto, disable_notification: silencioso, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return { resultado: 'ok' };
      // 403: el técnico bloqueó el bot o borró el chat. No tiene sentido reintentar.
      if (res.status === 403) return { resultado: 'bloqueado', detalle: 'el técnico bloqueó el bot' };
      detalle = `Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`;
      // Un 4xx (salvo 429) es un pedido mal hecho: repetirlo da lo mismo.
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      detalle = err instanceof Error ? `${err.message}${err.cause instanceof Error ? ` (${err.cause.message || (err.cause as { code?: string }).code})` : ''}` : String(err);
    }
    if (intento < INTENTOS_ENVIO) await dormir(1000 * intento);
  }
  return { resultado: 'error', detalle };
}

async function tecnicosVinculados() {
  // Los usuarios existentes no tienen el campo (no es '' sino ausente): `$ne: ''` los dejaba pasar. Va `$type: 'string'`.
  // Sin filtro de rol a propósito: quien vinculó su Telegram quiere los avisos (en la práctica, los técnicos).
  return UsuarioModel.find({
    activo: true,
    telegramChatId: { $type: 'string', $ne: '' },
    telegramBloqueado: { $ne: true },
    odooUserId: { $ne: null },
  })
    .select('email nombre odooUserId telegramChatId')
    .lean();
}

async function agendaDe(odooUserId: number, desde: string, hasta: string): Promise<ItemAgenda[]> {
  const tareas = await listCalendarTasks({ from: arDateToOdooUtc(desde), to: arDateToOdooUtc(hasta, true), technicianIds: [odooUserId] });
  return itemsDeTareas(tareas);
}

async function marcarBloqueado(usuarioId: unknown) {
  await UsuarioModel.updateOne({ _id: usuarioId }, { $set: { telegramBloqueado: true } });
}

export interface ResumenEjecucion {
  tecnicos: number;
  sembradas: number;
  enviados: number;
  esperando: number;
  fallas: number;
}

export async function ejecutarAvisosAgenda(ahora: Date = new Date()): Promise<ResumenEjecucion> {
  const stats: ResumenEjecucion = { tecnicos: 0, sembradas: 0, enviados: 0, esperando: 0, fallas: 0 };
  const hoy = hoyAr(ahora);
  const ventana = [hoy, sumarDias(hoy, 1)];

  for (const t of await tecnicosVinculados()) {
    stats.tecnicos++;
    let actual: ItemAgenda[];
    try {
      actual = await agendaDe(t.odooUserId as number, hoy, sumarDias(hoy, DIAS_RANGO));
    } catch (err) {
      // Odoo no respondió: no se toca nada. Tomarlo como "agenda vacía" avisaría que se canceló todo.
      console.error('AGENDA_AVISOS_ODOO_FALLO', t.email, err instanceof Error ? err.message : err);
      stats.fallas++;
      continue;
    }

    const doc = await AgendaAvisoModel.findOne({ tecnicoId: t._id });
    if (!doc || !doc.inicializada) {
      await AgendaAvisoModel.updateOne({ tecnicoId: t._id }, { $set: { items: actual, inicializada: true, pendientes: [], pendienteDesde: null } }, { upsert: true });
      stats.sembradas++;
      continue;
    }

    const nuevos = diferencias(doc.items as ItemAgenda[], actual, ventana);
    let pendientes = colapsar(doc.pendientes as Aviso[], nuevos);
    let desde: Date | null = pendientes.length ? (doc.pendienteDesde ?? ahora) : null;

    // Agrupado: se manda cuando una pasada ya no trae cambios (coordinación terminó de cargar) o si esperó demasiado.
    const toca = pendientes.length > 0 && (nuevos.length === 0 || (desde !== null && ahora.getTime() - desde.getTime() >= MAX_ESPERA_MS));
    if (toca) {
      const r = await enviarATecnico(t.telegramChatId as string, redactarAvisos(pendientes, hoy, env.PWA_PUBLIC_URL), esHoraSilenciosa(ahora));
      if (r.resultado === 'ok') {
        stats.enviados++;
        pendientes = [];
        desde = null;
      } else if (r.resultado === 'bloqueado') {
        await marcarBloqueado(t._id);
        pendientes = [];
        desde = null;
      } else {
        // Falla transitoria: se conservan para reintentar en la próxima pasada.
        console.error('AGENDA_AVISOS_ENVIO_FALLO', t.email, r.detalle);
        stats.fallas++;
      }
    } else if (pendientes.length) {
      stats.esperando++;
    }

    await AgendaAvisoModel.updateOne({ tecnicoId: t._id }, { $set: { items: actual, pendientes, pendienteDesde: desde } });
  }
  return stats;
}

export async function enviarResumenManana(ahora: Date = new Date()): Promise<{ tecnicos: number; enviados: number; fallas: number }> {
  const hoy = hoyAr(ahora);
  const manana = sumarDias(hoy, 1);
  const stats = { tecnicos: 0, enviados: 0, fallas: 0 };

  for (const t of await tecnicosVinculados()) {
    stats.tecnicos++;
    const prev = await AgendaAvisoModel.findOne({ tecnicoId: t._id }).select('ultimoResumenFecha').lean();
    if (prev?.ultimoResumenFecha === manana) continue;
    let items: ItemAgenda[];
    try {
      items = (await agendaDe(t.odooUserId as number, manana, manana)).filter((i) => i.fecha === manana);
    } catch (err) {
      console.error('AGENDA_RESUMEN_ODOO_FALLO', t.email, err instanceof Error ? err.message : err);
      stats.fallas++;
      continue;
    }
    // Sin tareas no se manda nada (un "mañana no tenés tareas" cada fin de semana es ruido).
    if (items.filter((i) => !i.cancelada).length > 0) {
      const r = await enviarATecnico(t.telegramChatId as string, redactarResumen(items, manana, hoy, env.PWA_PUBLIC_URL), false);
      if (r.resultado === 'bloqueado') {
        await marcarBloqueado(t._id);
        continue;
      }
      if (r.resultado === 'error') {
        console.error('AGENDA_RESUMEN_ENVIO_FALLO', t.email, r.detalle);
        stats.fallas++;
        continue;
      }
      stats.enviados++;
    }
    await AgendaAvisoModel.updateOne({ tecnicoId: t._id }, { $set: { ultimoResumenFecha: manana } }, { upsert: true });
  }
  return stats;
}

// --- Vincular el chat del técnico con su usuario ---

const VIGENCIA_CODIGO_MS = 15 * 60_000;

export async function generarCodigoVinculo(usuarioId: unknown): Promise<string> {
  const codigo = randomBytes(6).toString('base64url');
  await UsuarioModel.updateOne({ _id: usuarioId }, { $set: { telegramCodigo: { codigo, expiraAt: new Date(Date.now() + VIGENCIA_CODIGO_MS) } } });
  return codigo;
}

export function linkDeVinculo(codigo: string): string | null {
  return env.TELEGRAM_TECNICOS_BOT_USERNAME ? `https://t.me/${env.TELEGRAM_TECNICOS_BOT_USERNAME}?start=${codigo}` : null;
}

// Devuelve el usuario vinculado, o null si el código no existe o venció. El código es de un solo uso.
export async function vincularChat(chatId: string, codigo: string) {
  return UsuarioModel.findOneAndUpdate(
    { 'telegramCodigo.codigo': codigo, 'telegramCodigo.expiraAt': { $gt: new Date() } },
    { $set: { telegramChatId: chatId, telegramBloqueado: false, telegramVinculadoAt: new Date() }, $unset: { telegramCodigo: '' } },
    { returnDocument: 'after' },
  );
}

// Un update del bot de técnicos (webhook o getUpdates): solo entiende "/start <codigo>".
export async function procesarUpdateTecnicos(update: { message?: { chat?: { id?: number | string }; text?: string } }): Promise<string | null> {
  const chatId = update.message?.chat?.id;
  const text = update.message?.text?.trim() ?? '';
  if (chatId == null || !text.startsWith('/start')) return null;
  const codigo = text.match(/^\/start(?:@\w+)?\s+([\w-]+)$/)?.[1];
  const usuario = codigo ? await vincularChat(String(chatId), codigo) : null;
  const respuesta = usuario
    ? `✅ Listo${usuario.nombre ? `, ${usuario.nombre.split(' ')[0]}` : ''}: te voy a avisar por acá cuando tengas trabajos nuevos o cambios en tu agenda, y todos los días a las 18:00 cuánto tenés para mañana.`
    : 'Este link ya no sirve. Volvé a la app de WARA, entrá a tu perfil y tocá "Activar avisos por Telegram".';
  await enviarATecnico(String(chatId), respuesta, false);
  return usuario ? String(usuario.email) : null;
}
