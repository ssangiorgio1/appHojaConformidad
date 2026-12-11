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
      pre: { checklist: { item1: 'SI', item2: 'NO', item3: null }, fotos: [{ id: 'a' }, { id: 'b', motivo: 'no se pudo' }] },
      post: { checklist: { item1: 'SI' }, fotos: [{ id: 'c' }] },
      verificacionEquipo: { estado: 'verificado' },
    });
    expect(pasos.map((p) => p.clave)).toEqual(PASOS_PLANTILLA.map((p) => p.clave));
    expect(pasos.every((p) => p.estado === 'pendiente' && p.discrepancias.length === 0)).toBe(true);
    const de = (k: string) => pasos.find((p) => p.clave === k)!.declarado;
    expect(de('pre_checklist')).toBe('1 en Sí, 1 en No');
    expect(de('pre_fotos')).toBe('1 fotos'); // la foto con motivo no cuenta
    expect(de('post_checklist')).toBe('1 en Sí, 0 en No');
    expect(de('equipo')).toContain('N° 2601438');
    expect(de('equipo')).toContain('Temperatura ×2');
    expect(de('equipo')).toContain('Corte de motor');
    expect(de('equipo')).not.toContain('CANBUS');
    expect(de('instalacion')).toBe('Debajo del tablero');
    expect(de('funcionamiento')).toBe('La hoja quedó verificada');
  });
  it('en un cambio de equipo audita el equipo instalado', () => {
    const pasos = armarPasos({ equipo: { modelo: '111', modeloInstalado: '222' } });
    expect(pasos.find((p) => p.clave === 'equipo')!.declarado).toContain('N° 222');
  });
  it('hoja vacía no rompe', () => {
    const pasos = armarPasos({});
    expect(pasos.find((p) => p.clave === 'equipo')!.declarado).toContain('No se cargó N° de equipo');
    expect(pasos.find((p) => p.clave === 'pre_checklist')!.declarado).toBe('Sin controles cargados');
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
    const una = ok.map((p) => (p.clave === 'instalacion' ? { ...p, estado: 'observacion' as const } : p));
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
    expect(pasosSinResolver([{ clave: 'equipo', estado: 'pendiente' }, { clave: 'pre_fotos', estado: 'ok' }])).toEqual(['equipo']);
  });
  it('un paso de una plantilla anterior no bloquea el cierre', () => {
    expect(pasosSinResolver([{ clave: 'unidad', estado: 'pendiente' }])).toEqual([]);
  });
});
