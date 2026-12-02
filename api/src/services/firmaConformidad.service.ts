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
  await FirmaConformidadModel.deleteMany({ creadaPor: usuarioId as never, clientId: input.clientId, fase: input.fase, firmedAt: { $exists: false } });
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
  const venceAt = pedido.venceAt.toISOString();
  return pedido.venceAt.getTime() > Date.now() ? { estado: 'pendiente', venceAt } : { estado: 'vencida', venceAt };
}

async function pedidoVigente(token: string) {
  const pedido = await FirmaConformidadModel.findOne({ token });
  if (!pedido) throw new HttpError(404, 'El link no existe o ya venció.');
  if (pedido.firmedAt) throw new HttpError(409, 'Esta hoja ya fue firmada.');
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
  // Se reclama el link de forma atómica: dos envíos a la vez no pisan la firma.
  const ahora = new Date();
  const pedido = await FirmaConformidadModel.findOneAndUpdate(
    { _id: previo._id, firmedAt: { $exists: false }, venceAt: { $gt: ahora } },
    { $set: { firmedAt: ahora, firmaIp: ip, firmaUserAgent: userAgent.slice(0, 300) } },
    { returnDocument: 'after' },
  );
  if (!pedido) throw new HttpError(409, 'Esta hoja ya fue firmada o el link venció.');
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
    await FirmaConformidadModel.updateOne(
      { _id: pedido._id },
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
  } catch (err) {
    // No se pudo guardar: el link vuelve a quedar libre para reintentar.
    await FirmaConformidadModel.updateOne({ _id: pedido._id }, { $unset: { firmedAt: '', firmaIp: '', firmaUserAgent: '', firma: '' } });
    console.error('FIRMA_CONFORMIDAD_FALLO', pedido.clientId, err);
    throw new HttpError(502, 'No se pudo guardar la firma. Probá de nuevo en un momento.');
  }
  return { fase: pedido.fase, clientId: pedido.clientId, pedidoPor: pedido.creadaPor };
}
