import { describe, expect, it } from 'vitest';
import { armarPasos, coincideSerie, elementosDeclarados, pasosSinResolver, puntajeSugerido, resultadoDe, PASOS_PLANTILLA } from './auditoria.logic.js';

describe('coincideSerie', () => {
  it('ignora guiones, espacios y mayúsculas', () => {
    expect(coincideSerie('N° 2601438', '26-01438')).toBe(false); // el "N°" no es parte del número: se compara solo el dato
    expect(coincideSerie('2601438', '26 01438')).toBe(true);
    expect(coincideSerie('ab123', 'AB-123')).toBe(true);
  });
  it('distinto o vacío', () => {
    expect(coincideSerie('2601438', '2601439')).toBe(false);
    expect(coincideSerie('', '2601439')).toBeNull();
    expect(coincideSerie('2601438', '')).toBeNull();
  });
});

describe('armarPasos', () => {
  it('congela lo declarado y deja todo pendiente', () => {
    const pasos = armarPasos({
      equipo: { modelo: '2601438', sensorTemperatura: 'SI', sensorTemperaturaCantidad: '2', modCMotor: 'SI', canbus: 'NO' },
      ubicacionEquipo: 'Debajo del tablero',
      pre: { fotos: [1, 2] },
      post: { fotos: [1] },
      verificacionEquipo: { estado: 'verificado' },
    });
    expect(pasos.map((p) => p.clave)).toEqual(PASOS_PLANTILLA.map((p) => p.clave));
    expect(pasos.every((p) => p.estado === 'pendiente')).toBe(true);
    expect(pasos.find((p) => p.clave === 'equipo')!.declarado).toBe('N° 2601438');
    expect(pasos.find((p) => p.clave === 'ubicacion')!.declarado).toBe('Debajo del tablero');
    expect(pasos.find((p) => p.clave === 'sensores_modulos')!.declarado).toContain('Temperatura ×2');
    expect(pasos.find((p) => p.clave === 'sensores_modulos')!.declarado).toContain('Corte de motor');
    expect(pasos.find((p) => p.clave === 'sensores_modulos')!.declarado).not.toContain('CANBUS');
    expect(pasos.find((p) => p.clave === 'fotos')!.declarado).toBe('2 fotos del PRE, 1 del POST');
    expect(pasos.find((p) => p.clave === 'funcionamiento')!.declarado).toBe('La hoja quedó verificada');
  });
  it('en un cambio de equipo audita el equipo instalado', () => {
    const pasos = armarPasos({ equipo: { modelo: '111', modeloInstalado: '222' } });
    expect(pasos[0]!.declarado).toBe('N° 222');
  });
  it('hoja vacía no rompe', () => {
    const pasos = armarPasos({});
    expect(pasos[0]!.declarado).toBe('No se cargó N° de equipo');
    expect(elementosDeclarados(undefined)).toEqual([]);
  });
});

describe('puntaje y resultado', () => {
  const ok = PASOS_PLANTILLA.map((p) => ({ clave: p.clave, estado: 'ok' as const }));
  it('todo ok: 5 y aprobada', () => {
    expect(puntajeSugerido(ok)).toBe(5);
    expect(resultadoDe(ok)).toBe('aprobada');
  });
  it('cada observación resta su peso', () => {
    const una = ok.map((p) => (p.clave === 'cableado' ? { ...p, estado: 'observacion' as const } : p));
    expect(puntajeSugerido(una)).toBe(4);
    expect(resultadoDe(una)).toBe('con_observaciones');
    const dos = ok.map((p) => (p.clave === 'equipo' || p.clave === 'funcionamiento' ? { ...p, estado: 'observacion' as const } : p));
    expect(puntajeSugerido(dos)).toBe(2); // 5 - 2 - 1.5 = 1.5 -> 2
  });
  it('nunca baja de 1', () => {
    expect(puntajeSugerido(ok.map((p) => ({ ...p, estado: 'observacion' as const })))).toBe(1);
  });
  it('"no aplica" no resta', () => {
    expect(puntajeSugerido(ok.map((p) => ({ ...p, estado: 'na' as const })))).toBe(5);
  });
  it('lista los pasos sin resolver', () => {
    expect(pasosSinResolver([{ clave: 'a', estado: 'pendiente' }, { clave: 'b', estado: 'ok' }])).toEqual(['a']);
  });
});
