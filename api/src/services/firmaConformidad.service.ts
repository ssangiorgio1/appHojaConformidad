import { nanoid } from 'nanoid';
import { FirmaConformidadModel } from '../models/FirmaConformidad.js';
import { HttpError } from '../middleware/error.middleware.js';
import type { CrearFirmaConformidadInput, FirmarConformidadInput } from '../schemas/firmaConformidad.schema.js';
import { firmaTieneTrazo } from '../utils/firmaPng.js';
import { deriveCodigoActa } from './codigoActa.service.js';
import { buildObjectKey, uploadBuffer } from './r2.service.js';

// Firma de una hoja de conformidad por link (ver models/FirmaConformidad.ts). El técnico pide el link desde la PWA con el resumen de la hoja; el
// cliente lo abre en su celular, lo lee y firma. La firma queda en el pedido y la PWA la recoge (estadoFirma) para guardarla en la hoja.
export const VIGENCIA_FIRMA_MS = 2 * 3_600_000;
const DIA_MS = 86_400_000;

// RECLAMO DEL LINK. Al firmar, `firmarPublico` primero "reclama" el pedido seteando `firmedAt` (atómico: dos envíos a la vez no pisan la firma),
// después sube el PNG a R2 y recién entonces guarda `firma`. Subir y guardar tarda segundos, pero si el proceso se cae en el medio (despliegue,
// OOM, corte) el pedido queda con `firmedAt` SIN `firma`: un reclamo huérfano. Para que eso no queme el link para siempre, el reclamo VENCE:
//   - firmedAt Y firma                          -> firmado de verdad (nunca se reclama de nuevo, nunca se borra).
//   - firmedAt sin firma, hace menos de 3 min   -> reclamo EN CURSO (alguien está firmando ahora): se responde "se está procesando".
//   - firmedAt sin firma, hace más de 3 min     -> reclamo ABANDONADO: se trata como si el pedido no estuviera firmado (se puede reclamar de nuevo
//                                                  mientras no venza `venceAt`, y la PWA lo ve como pendiente/vencida).
export const RECLAMO_VENCE_MS = 3 * 60_000;

interface PedidoReclamable {
  firmedAt?: Date | null;
  firma?: unknown;
}

// Hay un reclamo (firmedAt) que todavía no terminó de guardar la firma.
function reclamoSinFirma(p: PedidoReclamable): p is { firmedAt: Date; firma?: unknown } {
  return !!p.firmedAt && !p.firma;
}

export function reclamoEnCurso(p: PedidoReclamable, ahora: Date): boolean {
  return reclamoSinFirma(p) && ahora.getTime() - p.firmedAt.getTime() <= RECLAMO_VENCE_MS;
}

export function reclamoAbandonado(p: PedidoReclamable, ahora: Date): boolean {
  return reclamoSinFirma(p) && ahora.getTime() - p.firmedAt.getTime() > RECLAMO_VENCE_MS;
}

// Filtro de "sin firmar" (para anular pedidos viejos): nunca firmado, o con un reclamo abandonado. Un pedido firmado de verdad NO entra, y uno
// con reclamo en curso tampoco (no se le borra el pedido a alguien que está firmando en este momento).
export function filtroSinFirmar(ahora: Date) {
  return {
    $or: [{ firmedAt: { $exists: false } }, { firmedAt: { $lt: new Date(ahora.getTime() - RECLAMO_VENCE_MS) }, firma: { $exists: false } }],
  };
}

// Filtro del reclamo atómico: pedido vigente (venceAt) que nunca se reclamó o cuyo reclamo quedó abandonado.
export function filtroReclamo(id: unknown, ahora: Date) {
  return { _id: id, venceAt: { $gt: ahora }, ...filtroSinFirmar(ahora) };
}

export type FaseFirma = 'pre' | 'post';

// Lo que la PWA necesita de una firma ya hecha (sin IP ni navegador).
export interface FirmaRemotaPublica {
  url: string;
  key: string;
  firmedAt: string;
  satisfaccion?: 'satisfecho' | 'insatisfecho';
  motivo?: string;
  nombreFirmante: string;
  dniFirmante: string;
  cargoFirmante: string;
  remota: { via: 'link' };
}

export async function pedirFirma(input: CrearFirmaConformidadInput, usuarioId: unknown): Promise<{ token: string; venceAt: Date }> {
  // Un solo link vivo por hoja y fase: los anteriores sin firmar se anulan (un link viejo reenviado ya no sirve).
  // "Sin firmar" incluye un reclamo abandonado (firmedAt viejo sin firma); un pedido firmado de verdad (firmedAt Y firma) no se borra.
  await FirmaConformidadModel.deleteMany({
    creadaPor: usuarioId as never,
    clientId: input.clientId,
    fase: input.fase,
    ...filtroSinFirmar(new Date()),
  });
  const venceAt = new Date(Date.now() + VIGENCIA_FIRMA_MS);
  const pedido = await FirmaConformidadModel.create({
    token: nanoid(32),
    creadaPor: usuarioId as never,
    clientId: input.clientId,
    fecha: input.fecha,
    fase: input.fase,
    cliente: input.cliente,
    matricula: input.matricula,
    tecnico: input.tecnico,
    resumen: input.resumen,
    venceAt,
    borrarAt: new Date(venceAt.getTime() + DIA_MS),
  });
  return { token: pedido.token, venceAt };
}

export type EstadoFirma =
  | { estado: 'pendiente'; venceAt: string }
  | { estado: 'vencida'; venceAt: string }
  | { estado: 'firmada'; firma: FirmaRemotaPublica };

// Para la PWA del técnico: qué pasó con su link. Solo lo ve quien lo pidió.
export async function estadoFirma(token: string, usuarioId: unknown): Promise<EstadoFirma> {
  const pedido = await FirmaConformidadModel.findOne({ token, creadaPor: usuarioId as never }).lean();
  if (!pedido) throw new HttpError(404, 'No se encontró el pedido de firma (puede haber vencido hace más de un día).');
  if (pedido.firmedAt && pedido.firma) {
    return {
      estado: 'firmada',
      firma: {
        url: pedido.firma.url,
        key: pedido.firma.key,
        firmedAt: pedido.firmedAt.toISOString(),
        satisfaccion: pedido.firma.satisfaccion ?? undefined,
        motivo: pedido.firma.motivo || undefined,
        nombreFirmante: pedido.firma.nombreFirmante,
        dniFirmante: pedido.firma.dniFirmante,
        cargoFirmante: pedido.firma.cargoFirmante,
        remota: { via: 'link' },
      },
    };
  }
  // Reclamo en curso o abandonado (firmedAt sin firma) se informa igual que un pedido sin firmar: pendiente, o vencida si pasó venceAt.
  const venceAt = pedido.venceAt.toISOString();
  return pedido.venceAt.getTime() > Date.now() ? { estado: 'pendiente', venceAt } : { estado: 'vencida', venceAt };
}

async function pedidoVigente(token: string) {
  const pedido = await FirmaConformidadModel.findOne({ token });
  if (!pedido) throw new HttpError(404, 'El link no existe o ya venció.');
  // El texto exacto 'Esta hoja ya fue firmada.' lo toma la web del panel como éxito: solo para lo realmente firmado (firmedAt Y firma).
  if (pedido.firmedAt && pedido.firma) throw new HttpError(409, 'Esta hoja ya fue firmada.');
  // Reclamo en curso: otro envío está subiendo la firma ahora mismo. Un reclamo abandonado sigue de largo (se trata como no firmado).
  if (reclamoEnCurso(pedido, new Date())) throw new HttpError(409, 'Se está procesando tu firma. Esperá unos segundos y volvé a intentar.');
  if (pedido.venceAt.getTime() <= Date.now()) throw new HttpError(410, 'El link venció. Pedile al técnico que te mande uno nuevo.');
  return pedido;
}

// Página pública: lo que va a firmar el cliente y de qué se trata.
export async function verPublico(token: string) {
  const p = await pedidoVigente(token);
  return { fase: p.fase, venceAt: p.venceAt.toISOString(), cliente: p.cliente, matricula: p.matricula, tecnico: p.tecnico, resumen: p.resumen };
}

export async function firmarPublico(
  token: string,
  d: FirmarConformidadInput,
  ip: string,
  userAgent: string,
  subir: typeof uploadBuffer = uploadBuffer,
): Promise<{ fase: FaseFirma; clientId: string; pedidoPor: unknown }> {
  const previo = await pedidoVigente(token);
  if (previo.fase === 'post' && !d.satisfaccion) throw new HttpError(400, 'Indicá si quedás conforme.');
  if (!(await firmaTieneTrazo(d.firma))) throw new HttpError(400, 'La firma está vacía: dibujá tu firma y volvé a enviar.');
  // Se reclama el link de forma atómica (un solo findOneAndUpdate con el filtro completo): dos envíos a la vez no pisan la firma; si dos procesos
  // coinciden, Mongo deja pasar a uno solo y el otro no matchea (409). También se puede reclamar un reclamo ABANDONADO (ver RECLAMO_VENCE_MS).
  // `ahora` tiene precisión de milisegundos, igual que el Date de Mongo: ese valor EXACTO es la "marca de dueño" de este reclamo.
  const ahora = new Date();
  const pedido = await FirmaConformidadModel.findOneAndUpdate(
    filtroReclamo(previo._id, ahora),
    { $set: { firmedAt: ahora, firmaIp: ip, firmaUserAgent: userAgent.slice(0, 300) } },
    { returnDocument: 'after' },
  );
  if (!pedido) throw new HttpError(409, 'Esta hoja ya fue firmada o el link venció.');
  // Filtro del dueño del reclamo: solo se escribe (o se revierte) si el pedido sigue con NUESTRO firmedAt y sin firma. Si otro proceso reclamó de
  // nuevo un reclamo que este dejó vencer por lento, el lento no pisa la firma del otro ni le borra el reclamo.
  const esMio = { _id: pedido._id, firmedAt: ahora, firma: { $exists: false } };
  let guardada = false;
  try {
    const key = buildObjectKey({
      codigoActa: deriveCodigoActa(pedido.clientId, pedido.fecha),
      localId: pedido.clientId,
      fecha: pedido.fecha,
      fase: pedido.fase,
      tipo: 'firma',
      contentType: 'image/png',
    });
    const { publicUrl } = await subir(key, Buffer.from(d.firma.slice('data:image/png;base64,'.length), 'base64'), 'image/png');
    const res = await FirmaConformidadModel.updateOne(
      esMio,
      {
        $set: {
          firma: {
            url: publicUrl,
            key,
            satisfaccion: pedido.fase === 'pre' ? undefined : d.satisfaccion,
            motivo: pedido.fase !== 'pre' && d.satisfaccion === 'insatisfecho' ? d.motivo?.trim() : undefined,
            nombreFirmante: d.nombreFirmante,
            dniFirmante: d.dniFirmante,
            cargoFirmante: d.cargoFirmante,
          },
        },
      },
    );
    guardada = res.matchedCount > 0;
  } catch (err) {
    console.error('FIRMA_CONFORMIDAD_FALLO', pedido.clientId, err);
    // No se pudo guardar: el link vuelve a quedar libre para reintentar. La reversión va en su propio try/catch para NO enmascarar el error
    // original; si también falla, no pasa nada grave: el reclamo vence solo a los 3 minutos y el link se puede reclamar de nuevo.
    try {
      await FirmaConformidadModel.updateOne(esMio, { $unset: { firmedAt: '', firmaIp: '', firmaUserAgent: '' } });
    } catch (errReversion) {
      console.error('FIRMA_CONFORMIDAD_REVERSION_FALLO', pedido.clientId, errReversion);
    }
    throw new HttpError(502, 'No se pudo guardar la firma. Probá de nuevo en un momento.');
  }
  // El guardado no matcheó: otro proceso se quedó con el pedido mientras este iba lento (el reclamo venció y lo reclamaron de nuevo). El PNG que
  // subimos queda en R2 sin borrar: borrarlo podría llevarse el objeto del ganador, porque la key de la firma es determinística (sin timestamp,
  // ver buildObjectKey) y ambos procesos escriben en la misma. Caso rarísimo (reclamo de >3 min + reintento) y es la misma firma del mismo link.
  if (!guardada) throw new HttpError(409, 'Esta hoja ya fue firmada o el link venció.');
  return { fase: pedido.fase, clientId: pedido.clientId, pedidoPor: pedido.creadaPor };
}
