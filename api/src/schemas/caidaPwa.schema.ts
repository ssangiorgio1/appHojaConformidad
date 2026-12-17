import { z } from 'zod';

const texto = (max: number) => z.string().trim().max(max);
const numero = z.number().finite().nonnegative().max(10_000_000);

// Lo manda la PWA al reabrirse después de una caída. Todo acotado: es un endpoint que cualquier sesión puede llamar.
export const registrarCaidaPwaSchema = z.object({
  sesionId: z.string().trim().min(8).max(64),
  ocurrioAt: z.coerce.date(),
  inicioSesionAt: z.coerce.date().nullish(),
  ruta: texto(200).default(''),
  hoja: z
    .object({
      id: texto(64).default(''),
      tipo: z.enum(['pre', 'post', 'otra']).default('otra'),
      kb: numero.default(0),
      fotos: numero.default(0),
      fotosSinMiniatura: numero.default(0),
      firmaKb: numero.default(0),
    })
    .nullish(),
  migas: z.array(texto(80)).max(12).default([]),
  jsHeapMb: numero.nullish(),
  jsHeapLimiteMb: numero.nullish(),
  deviceMemoryGb: numero.nullish(),
  almacenamientoUsadoMb: numero.nullish(),
  dpr: numero.nullish(),
  pantalla: texto(30).default(''),
  userAgent: texto(300).default(''),
  appVersion: texto(40).default(''),
  enLinea: z.boolean().nullish(),
});

export type RegistrarCaidaPwaInput = z.infer<typeof registrarCaidaPwaSchema>;

export const listCaidasPwaQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  tecnicoId: z.string().trim().max(40).optional(),
});

export type ListCaidasPwaQuery = z.infer<typeof listCaidasPwaQuerySchema>;
