import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { CaidaPwaModel } from '../models/CaidaPwa.js';
import type { ListCaidasPwaQuery, RegistrarCaidaPwaInput } from '../schemas/caidaPwa.schema.js';

// La PWA avisa que en su sesión anterior la pestaña se cayó. Idempotente por sesionId: si el celular reintenta el envío (cortó la
// señal a mitad), no queda duplicada. El técnico sale del token, nunca del cuerpo.
export const registrarCaidaPwa = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as RegistrarCaidaPwaInput;
  await CaidaPwaModel.updateOne(
    { sesionId: body.sesionId },
    {
      $setOnInsert: {
        ...body,
        tecnicoId: req.user!.usuarioId,
        tecnicoNombre: req.user!.nombre || req.user!.email,
        detectadaAt: new Date(),
      },
    },
    { upsert: true },
  );
  res.status(204).send();
});

// Para coordinación y administración: las caídas más recientes, con el rastro que dejó cada una.
export const listarCaidasPwa = asyncHandler(async (req: Request, res: Response) => {
  const { limit, tecnicoId } = req.query as unknown as ListCaidasPwaQuery;
  const filtro = tecnicoId ? { tecnicoId } : {};
  const data = await CaidaPwaModel.find(filtro).sort({ ocurrioAt: -1 }).limit(limit).lean();
  res.json({ data });
});
