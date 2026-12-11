import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  asignarAuditoriaSchema,
  auditablesQuerySchema,
  cerrarAuditoriaSchema,
  guardarAuditoriaSchema,
  listAuditoriasQuerySchema,
  propiaAuditoriaSchema,
} from '../schemas/auditoria.schema.js';
import {
  asignarAuditoria,
  cancelarAuditoria,
  cerrarAuditoria,
  crearPropia,
  getAuditoria,
  guardarAuditoria,
  listAuditables,
  listAuditorias,
  listMias,
  plantillaAuditoria,
  requireAuditor,
  resumenTecnicos,
} from '../controllers/auditoria.controller.js';

export const auditoriaRouter = Router();

auditoriaRouter.use(requireAuth);

// Uso interno: ninguna de estas rutas la ve el técnico auditado, el cliente ni Odoo.
const GESTION = ['coordinacion', 'admin', 'superadmin'] as const;

// Coordinación (panel): asigna, lista, cancela y ve el puntaje por técnico.
auditoriaRouter.get('/', requireRole([...GESTION]), validate(listAuditoriasQuerySchema, 'query'), listAuditorias);
auditoriaRouter.post('/', requireRole([...GESTION]), validate(asignarAuditoriaSchema, 'body'), asignarAuditoria);
auditoriaRouter.get('/resumen-tecnicos', requireRole([...GESTION]), resumenTecnicos);

// Auditor (PWA): sus auditorías, buscar servicios para abrir una por su cuenta y el paso a paso.
auditoriaRouter.get('/plantilla', requireRole(['tecnico', ...GESTION]), plantillaAuditoria);
auditoriaRouter.get('/mias', requireAuditor, listMias);
auditoriaRouter.get('/auditables', requireAuditor, validate(auditablesQuerySchema, 'query'), listAuditables);
auditoriaRouter.post('/propia', requireAuditor, validate(propiaAuditoriaSchema, 'body'), crearPropia);

// El auditor dueño, o coordinación para consultarla.
auditoriaRouter.get('/:id', getAuditoria);
auditoriaRouter.put('/:id', requireAuditor, validate(guardarAuditoriaSchema, 'body'), guardarAuditoria);
auditoriaRouter.post('/:id/cerrar', requireAuditor, validate(cerrarAuditoriaSchema, 'body'), cerrarAuditoria);
auditoriaRouter.post('/:id/cancelar', requireRole([...GESTION]), cancelarAuditoria);
