import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { audit, auditPublico } from '../services/audit.service.js';
import { estadoFirma, firmarPublico, pedirFirma, verPublico } from '../services/firmaConformidad.service.js';
import type { CrearFirmaConformidadInput, FirmarConformidadInput } from '../schemas/firmaConformidad.schema.js';

// El técnico pide el link con el resumen de la hoja (la hoja no tiene por qué estar sincronizada: sirve también para el PRE).
export const crearLinkFirma = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body as CrearFirmaConformidadInput;
  const { token, venceAt } = await pedirFirma(b, req.user!.usuarioId);
  await audit(req, 'CONFORMIDAD_FIRMA_LINK_PEDIDA', b.clientId, { fase: b.fase });
  // La dirección completa del link depende de dónde esté publicado el panel (donde vive la página de firma).
  const base = process.env.PANEL_PUBLIC_URL?.replace(/\/$/, '');
  res.status(201).json({ token, venceAt: venceAt.toISOString(), url: base ? `${base}/firmar-conformidad/${token}` : null });
});

export const estadoLinkFirma = asyncHandler(async (req: Request, res: Response) => {
  res.json(await estadoFirma(String(req.params.token), req.user!.usuarioId));
});

// ---- Públicas (sin login): el cliente con el link ----
export const verLinkFirma = asyncHandler(async (req: Request, res: Response) => {
  res.json(await verPublico(String(req.params.token)));
});

export const firmarLink = asyncHandler(async (req: Request, res: Response) => {
  const ip = req.ip ?? '';
  const userAgent = req.get('user-agent') ?? '';
  const b = req.body as FirmarConformidadInput;
  const r = await firmarPublico(String(req.params.token), b, ip, userAgent);
  await auditPublico({ accion: 'CONFORMIDAD_FIRMADA_POR_LINK', pedidoPor: r.pedidoPor, objetivo: r.clientId, detalle: { fase: r.fase, nombreFirmante: b.nombreFirmante, userAgent: userAgent.slice(0, 300) }, ip });
  res.json({ ok: true });
});
