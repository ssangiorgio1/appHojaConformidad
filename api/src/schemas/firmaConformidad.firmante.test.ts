import { describe, expect, it } from 'vitest';
import { firmarConformidadSchema } from './firmaConformidad.schema.js';

// PNG mínimo válido (1x1) para pasar la validación de la imagen.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const base = { nombreFirmante: 'Fernando Correa', dniFirmante: '30123456', cargoFirmante: 'Encargado', satisfaccion: 'satisfecho' as const, firma: PNG };

describe('quien firma por el link: nombre y apellido, y DNI de 8 dígitos', () => {
  it('acepta nombre y apellido con un DNI de 8 dígitos', () => {
    expect(firmarConformidadSchema.safeParse(base).success).toBe(true);
  });

  it('rechaza un DNI que no tiene 8 dígitos o está inventado', () => {
    for (const dni of ['0000', '555', '1234567', '123456789', '00000000', '30.123.456']) {
      expect(firmarConformidadSchema.safeParse({ ...base, dniFirmante: dni }).success).toBe(false);
    }
  });

  it('guarda el DNI sin espacios alrededor', () => {
    const r = firmarConformidadSchema.safeParse({ ...base, dniFirmante: ' 30123456 ' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.dniFirmante).toBe('30123456');
  });

  it('rechaza un DNI de 7 números', () => {
    expect(firmarConformidadSchema.safeParse({ ...base, dniFirmante: ' 1234567 ' }).success).toBe(false);
  });

  it('rechaza solo el nombre o un apodo', () => {
    for (const nombre of ['Pedro', 'pepe', 'Juan P', 'Juan 2']) {
      expect(firmarConformidadSchema.safeParse({ ...base, nombreFirmante: nombre }).success).toBe(false);
    }
  });
});
