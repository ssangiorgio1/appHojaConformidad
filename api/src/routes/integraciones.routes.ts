import { Router } from 'express';
import { z } from 'zod';
import { requireIntegracionToken } from '../middleware/integracionToken.middleware.js';
import { altaMesaResumen } from '../services/altaMesa.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// Integraciones de SOLO LECTURA para sistemas propios (hoy: tablero de Mesa de Ayuda). Auth por token, no por usuario de Firebase.
// Solo GET: no hay ninguna ruta que escriba acá, y nunca debe haberla (marcar el alta es POST /conformidades/:id/alta, con usuario).
export const integracionesRouter = Router();

integracionesRouter.use(requireIntegracionToken);

const querySchema = z.object({ dias: z.coerce.number().int().min(1).max(30).default(7) });

integracionesRouter.get(
  '/conformidades/alta-mesa',
  asyncHandler(async (req, res) => {
    const { dias } = querySchema.parse(req.query);
    res.set('Cache-Control', 'no-store');
    res.json(await altaMesaResumen(dias));
  }),
);
