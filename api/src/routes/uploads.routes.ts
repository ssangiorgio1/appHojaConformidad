import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { presignedUrlSchema } from '../schemas/upload.schema.js';
import { createPresignedUrl } from '../controllers/uploads.controller.js';
import { env } from '../config/env.js';

export const uploadsRouter = Router();

uploadsRouter.post('/presigned-url', requireAuth, validate(presignedUrlSchema), createPresignedUrl);

// Solo con R2 deshabilitado (entorno de pruebas de bo4): ni sube ni guarda nada.
if (env.R2_DESHABILITADO) {
  const NO_DISPONIBLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="#e5e7eb"/>' +
    '<text x="320" y="230" font-family="sans-serif" font-size="32" text-anchor="middle" fill="#4b5563">Foto no disponible</text>' +
    '<text x="320" y="275" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#6b7280">entorno de pruebas sin almacenamiento</text></svg>';
  // El PUT de la subida: se lee el cuerpo entero y se tira.
  uploadsRouter.put('/descartar', (req, res) => {
    req.on('data', () => undefined);
    req.on('end', () => res.status(200).end());
    req.on('error', () => res.status(200).end());
  });
  // Lo que muestra cualquier foto, firma o PDF guardados en este entorno.
  uploadsRouter.get('/no-disponible/*splat', (_req, res) => {
    res.type('image/svg+xml').set('Cache-Control', 'no-store').send(NO_DISPONIBLE_SVG);
  });
}
