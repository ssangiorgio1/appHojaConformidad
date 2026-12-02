import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { firmaPublicaFirmaLimiter, firmaPublicaLecturaLimiter } from '../middleware/rateLimit.middleware.js';
import { crearLinkFirma, estadoLinkFirma, firmarLink, verLinkFirma } from '../controllers/firmaConformidad.controller.js';
import { crearFirmaConformidadSchema, firmarConformidadSchema } from '../schemas/firmaConformidad.schema.js';

// Técnico (con login): pide el link de firma de su hoja y consulta si el cliente ya firmó.
export const firmaConformidadRouter = Router();
firmaConformidadRouter.use(requireAuth, requireRole(['tecnico', 'admin', 'superadmin']));
firmaConformidadRouter.post('/', validate(crearFirmaConformidadSchema, 'body'), crearLinkFirma);
firmaConformidadRouter.get('/:token', estadoLinkFirma);

// Cliente (sin login): el acceso es el token del link (32 caracteres al azar, un solo uso, vence a las 2 h).
export const firmaConformidadPublicaRouter = Router();
firmaConformidadPublicaRouter.get('/:token', firmaPublicaLecturaLimiter, verLinkFirma);
firmaConformidadPublicaRouter.post('/:token', firmaPublicaFirmaLimiter, validate(firmarConformidadSchema, 'body'), firmarLink);
