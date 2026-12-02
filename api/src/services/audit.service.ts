import type { Request } from 'express';
import { AuditLogModel } from '../models/AuditLog.js';

// Acción hecha SIN sesión (ej. firmar un remito desde el link). No hay usuario: figura el que pidió la firma como responsable del
// pedido y el detalle dice quién firmó y desde dónde. Mismas garantías que audit(): nunca tira.
export async function auditPublico(a: { accion: string; pedidoPor: unknown; objetivo?: string; detalle?: Record<string, unknown>; ip?: string }) {
  try {
    await AuditLogModel.create({ accion: a.accion, actorId: a.pedidoPor as never, actorEmail: 'publico:link', objetivo: a.objetivo, detalle: a.detalle, ip: a.ip });
  } catch (err) {
    console.error('AUDIT_LOG_FAILED', a.accion, err);
  }
}

// Nunca tira: una falla del log no debe tumbar la acción que se está auditando,
// pero queda en consola para que se note.
export async function audit(req: Request, accion: string, objetivo?: string, detalle?: Record<string, unknown>) {
  try {
    await AuditLogModel.create({
      accion,
      actorId: req.user!.usuarioId,
      actorEmail: req.user!.email,
      objetivo,
      detalle,
      ip: req.ip,
    });
  } catch (err) {
    console.error('AUDIT_LOG_FAILED', accion, err);
  }
}
