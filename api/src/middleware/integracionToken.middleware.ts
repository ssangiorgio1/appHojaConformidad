import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

// Auth de máquina a máquina para integraciones de SOLO LECTURA (hoy: el tablero de Mesa de Ayuda). No hay usuario de Firebase detrás:
// el que llama manda `Authorization: Bearer <DASHBOARD_API_TOKEN>`. Se compara el hash de ambos con timingSafeEqual (largo fijo, sin
// filtrar cuántos caracteres coinciden). Sin el token configurado, la ruta queda cerrada (503), igual que /api/internal sin QStash.
const sha256 = (s: string) => createHash('sha256').update(s).digest();

export function tokenValido(recibido: string | undefined, esperado: string | undefined): boolean {
  if (!recibido || !esperado) return false;
  return timingSafeEqual(sha256(recibido), sha256(esperado));
}

export function requireIntegracionToken(req: Request, res: Response, next: NextFunction): void {
  if (!env.DASHBOARD_API_TOKEN) {
    res.status(503).json({ error: 'Integración no configurada en la API.' });
    return;
  }
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !tokenValido(token, env.DASHBOARD_API_TOKEN)) {
    res.status(401).json({ error: 'Token inválido.' });
    return;
  }
  next();
}
