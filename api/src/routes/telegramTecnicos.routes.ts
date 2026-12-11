import { Router } from 'express';
import { env } from '../config/env.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { procesarUpdateTecnicos } from '../services/agendaAvisos.service.js';

export const telegramTecnicosRouter = Router();

// Sin requireAuth: Telegram llama directo. Se protege con el secret token que se registra en setWebhook (mismo criterio que el bot de clientes).
telegramTecnicosRouter.post(
  '/webhook',
  asyncHandler(async (req, res) => {
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    if (!env.TELEGRAM_TECNICOS_WEBHOOK_SECRET || secret !== env.TELEGRAM_TECNICOS_WEBHOOK_SECRET) {
      res.status(401).end();
      return;
    }
    // Siempre 200 de acá en adelante: un error haría que Telegram reintente el mismo mensaje sin parar.
    res.status(200).end();
    await procesarUpdateTecnicos(req.body).catch((err) => console.error('TELEGRAM_TECNICOS_UPDATE_FALLO', err));
  }),
);
