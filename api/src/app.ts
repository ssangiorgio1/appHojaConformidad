import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.routes.js';
import { uploadsRouter } from './routes/uploads.routes.js';
import { conformidadesRouter } from './routes/conformidades.routes.js';
import { odooRouter } from './routes/odoo.routes.js';
import { calendarTaskRouter } from './routes/calendarTask.routes.js';
import { visitasRouter } from './routes/visitas.routes.js';
import { visitasAbiertasRouter } from './routes/visitasAbiertas.routes.js';
import { telegramRouter } from './routes/telegram.routes.js';
import { telegramTecnicosRouter } from './routes/telegramTecnicos.routes.js';
import { reportesRouter } from './routes/reportes.routes.js';
import { subtareaIncidenciaRouter } from './routes/subtareaIncidencia.routes.js';
import { incidenciaDestinatarioRouter } from './routes/incidenciaDestinatario.routes.js';
import { retiroEquipoRouter } from './routes/retiroEquipo.routes.js';
import { auditoriaRouter } from './routes/auditoria.routes.js';
import { flotaRouter } from './routes/flota.routes.js';
import { equipoRouter } from './routes/equipo.routes.js';
import { ubicacionRouter } from './routes/ubicacion.routes.js';
import { firmaTransferenciaPublicaRouter, firmaTransferenciaRouter } from './routes/firmaTransferencia.routes.js';
import { internalRouter } from './routes/internal.routes.js';
import { integracionesRouter } from './routes/integraciones.routes.js';
import { ruteoRouter } from './routes/ruteo.routes.js';
import { planificacionRouter } from './routes/planificacion.routes.js';
import { liquidacionRouter } from './routes/liquidacion.routes.js';
import { depositoRouter } from './routes/deposito.routes.js';
import { firmaConformidadPublicaRouter, firmaConformidadRouter } from './routes/firmaConformidad.routes.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { apiLimiter } from './middleware/rateLimit.middleware.js';
import { enmascararUrlParaLog } from './utils/enmascararUrl.js';

export const app = express();

// Render pone un único proxy/load balancer delante — sin esto, Express toma
// `req.ip` como la IP de ESE proxy (la misma para todo el mundo) en vez de la
// del cliente real que viene en X-Forwarded-For, y el rate limiter de abajo
// termina agrupando a todos los usuarios en un solo balde compartido.
app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    // Fail-closed en producción: si CORS_ORIGINS no está seteado, se rechaza
    // todo origin cross-origin en vez de reflejar cualquiera (era el
    // comportamiento anterior — permisivo por default, silencioso). En
    // desarrollo sigue siendo permisivo para no tener que setear el env var
    // localmente. Mobile no manda Origin, así que no lo afecta esto.
    origin: env.CORS_ORIGINS_LIST.length > 0 ? env.CORS_ORIGINS_LIST : env.NODE_ENV !== 'production',
  }),
);
app.use(express.json({ limit: '2mb' }));
// El token del link de firma es un secreto (quien lo tiene puede firmar): no se escribe en los logs de acceso.
morgan.token('url', (req) => enmascararUrlParaLog(String((req as { originalUrl?: string; url?: string }).originalUrl ?? (req as { url?: string }).url ?? '')));
app.use(morgan(env.NODE_ENV === 'development' ? 'dev' : 'combined'));
app.use('/api', apiLimiter);

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/auth', authRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/conformidades', conformidadesRouter);
app.use('/api/odoo', odooRouter);
app.use('/api/calendar', calendarTaskRouter);
app.use('/api/visitas-abiertas', visitasAbiertasRouter);
app.use('/api/visitas', visitasRouter);
app.use('/api/telegram', telegramRouter);
app.use('/api/telegram-tecnicos', telegramTecnicosRouter);
app.use('/api/reportes', reportesRouter);
app.use('/api/subtareas/incidencias', subtareaIncidenciaRouter);
app.use('/api/incidencia-destinatarios', incidenciaDestinatarioRouter);
app.use('/api/retiros-equipo', retiroEquipoRouter);
app.use('/api/auditorias', auditoriaRouter);
app.use('/api/flota', flotaRouter);
app.use('/api/equipos', equipoRouter);
app.use('/api/ubicacion', ubicacionRouter);
app.use('/api/firmas-transferencia', firmaTransferenciaRouter);
app.use('/api/publico/firma-transferencia', firmaTransferenciaPublicaRouter);
app.use('/api/firma-conformidad', firmaConformidadRouter);
app.use('/api/publico/firma-conformidad', firmaConformidadPublicaRouter);
app.use('/api/ruteo', ruteoRouter);
app.use('/api/planificacion', planificacionRouter);
app.use('/api/liquidacion', liquidacionRouter);
app.use('/api/deposito', depositoRouter);
app.use('/api/internal', internalRouter);
app.use('/api/integraciones', integracionesRouter);

app.use(errorMiddleware);
