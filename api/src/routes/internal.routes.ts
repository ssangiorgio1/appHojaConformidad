import { Router } from 'express';
import { requireQstashSignature } from '../middleware/qstash.middleware.js';
import { VisionbloError, visionbloKeepalive } from '../config/visionblo.js';
import { ejecutarAvisosAgenda, enviarResumenManana } from '../services/agendaAvisos.service.js';

export const internalRouter = Router();

// Endpoints para crons de QStash (sin usuario): se protegen por firma, no por requireAuth.
internalRouter.use(requireQstashSignature);

// Mantiene viva la cookie de VisionBLO. Responde 503 si venció/no está configurada, así el
// historial de QStash muestra el fallo apenas pasa en vez de enterarnos cuando un técnico diagnostica.
internalRouter.post('/visionblo/keepalive', async (_req, res) => {
  try {
    await visionbloKeepalive();
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof VisionbloError) {
      console.error('VISIONBLO_KEEPALIVE_FAILED', err.code, err.message);
      res.status(503).json({ ok: false, code: err.code, error: err.message });
      return;
    }
    console.error('VISIONBLO_KEEPALIVE_FAILED', err);
    res.status(502).json({ ok: false });
  }
});

// Avisos de agenda por Telegram a los técnicos. QStash: la pasada cada ~10 min y el resumen de mañana a las 18:00 (hora de
// Argentina). Un error devuelve 500 así QStash reintenta y el historial lo muestra.
internalRouter.post('/agenda-avisos/ejecutar', async (_req, res) => {
  try {
    res.json({ ok: true, ...(await ejecutarAvisosAgenda()) });
  } catch (err) {
    console.error('AGENDA_AVISOS_FALLO', err);
    res.status(500).json({ ok: false });
  }
});

internalRouter.post('/agenda-avisos/resumen', async (_req, res) => {
  try {
    res.json({ ok: true, ...(await enviarResumenManana()) });
  } catch (err) {
    console.error('AGENDA_RESUMEN_FALLO', err);
    res.status(500).json({ ok: false });
  }
});
