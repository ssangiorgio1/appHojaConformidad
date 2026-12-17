import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { listCaidasPwaQuerySchema, registrarCaidaPwaSchema } from '../schemas/caidaPwa.schema.js';
import { listarCaidasPwa, registrarCaidaPwa } from '../controllers/caidaPwa.controller.js';

export const caidaPwaRouter = Router();

caidaPwaRouter.use(requireAuth);
// Cualquier usuario de la PWA avisa de su propia caída; solo coordinación y administración las ven.
caidaPwaRouter.post('/', validate(registrarCaidaPwaSchema), registrarCaidaPwa);
caidaPwaRouter.get('/', requireRole(['coordinacion', 'admin', 'superadmin']), validate(listCaidasPwaQuerySchema, 'query'), listarCaidasPwa);
