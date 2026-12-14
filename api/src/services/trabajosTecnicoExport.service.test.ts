import { describe, expect, it } from 'vitest';
import {
  armarTrabajosTecnico,
  claveHojaDelDia,
  diaDeTurno,
  esMadrugada,
  filaDeFallida,
  filaDeRetiro,
  filaDeTrabajo,
  splitUnidad,
  type ArmarTrabajosTecnicoInput,
  type ConformidadParaTrabajos,
} from './trabajosTecnicoExport.service.js';

const ID = 'a'.repeat(24);
const OTRO = 'b'.repeat(24);
const nombreDe = (id: unknown) => (String(id) === ID ? 'Alejandro Picón' : String(id) === OTRO ? 'Pablo Vega' : '');

const instalacion: ConformidadParaTrabajos = {
  codigoActa: 'CONF-1',
  fecha: '2026-11-18',
  hora: '08:29',
  status: 'completo',
  cliente: 'DRPJ',
  matricula: 'AH 766 JC',
  tipoServicio: 'instalacion',
  equipo: { modelo: '2603189', imei: '860693087210333', controlOdometro: '15923' },
  tecnicoId: ID,
  ticketOdoo: { numero: '39413' },
};

function base(extra: Partial<ArmarTrabajosTecnicoInput> = {}): ArmarTrabajosTecnicoInput {
  return {
    tecnicoNombre: 'Alejandro Picón',
    tecnicoId: ID,
    desde: '2026-11-01',
    hasta: '2026-11-30',
    conformidades: [instalacion],
    incidencias: [],
    retiros: [],
    parejas: new Map(),
    hojasDelDia: new Set(),
    nombreDe,
    ...extra,
  };
}

describe('día de turno / madrugada', () => {
  it('la madrugada cuenta como del día anterior', () => {
    expect(diaDeTurno('2026-12-01', '02:00')).toBe('2026-11-30');
    expect(diaDeTurno('2026-11-01', '02:00')).toBe('2026-10-31');
    expect(diaDeTurno('2026-11-30', '23:30')).toBe('2026-11-30');
    expect(esMadrugada('05:59')).toBe(true);
    expect(esMadrugada('06:00')).toBe(false);
  });
});

describe('splitUnidad', () => {
  it('separa la patente del resto', () => {
    expect(splitUnidad('AI 205 VT  N° INTERNO 02')).toEqual({ patente: 'AI 205 VT', unidad: 'N° INTERNO 02' });
    expect(splitUnidad('JMJ183')).toEqual({ patente: 'JMJ 183', unidad: null });
    expect(splitUnidad('TRACTOR')).toEqual({ patente: null, unidad: 'TRACTOR' });
  });
});

describe('filaDeTrabajo', () => {
  it('instalación: equipo, IMEI, odómetro con miles, acta y ticket', () => {
    const { fila } = filaDeTrabajo(instalacion, undefined, nombreDe);
    expect(fila.slice(0, 11)).toEqual(['18/11/2026', 'DRPJ', 'AH 766 JC', '', 'Instalación', '2603189', '860693087210333', '', '15.923 km', 'CONF-1', '39413']);
  });
  it('instalación sin POST se marca SIN TERMINAR y a confirmar', () => {
    const r = filaDeTrabajo({ ...instalacion, status: 'pendiente_post' }, undefined, nombreDe);
    expect(r.fila[4]).toBe('Instalación – SIN TERMINAR');
    expect(r.aConfirmar).toBe(true);
  });
  it('de madrugada lo aclara en observaciones', () => {
    const r = filaDeTrabajo({ ...instalacion, fecha: '2026-12-01', hora: '02:10' }, undefined, nombreDe);
    expect(r.madrugada).toBe(true);
    expect(String(r.fila[11])).toContain('Madrugada: hecho el 01/12/2026 a las 02:10');
  });
  it('horas en vez de km para otro equipo', () => {
    const r = filaDeTrabajo({ ...instalacion, tipoUnidad: 'otro_equipo', equipo: { controlHorometro: '9524.7' } }, undefined, nombreDe);
    expect(r.fila[8]).toBe('9.524,7 hs');
  });
});

describe('armarTrabajosTecnico', () => {
  it('solo cuenta hojas del técnico dentro del período, con la madrugada en el día anterior', () => {
    const adentro = { ...instalacion, codigoActa: 'IN', fecha: '2026-12-01', hora: '02:00' }; // del 30/11
    const afuera = { ...instalacion, codigoActa: 'OUT', fecha: '2026-11-01', hora: '03:00' }; // del 31/10
    const ajena = { ...instalacion, codigoActa: 'AJENA', tecnicoId: OTRO };
    const borrador = { ...instalacion, codigoActa: 'BORR', status: 'borrador_pre' };
    const r = armarTrabajosTecnico(base({ conformidades: [instalacion, adentro, afuera, ajena, borrador] }));
    expect(r.hoja.filas.map((f) => f[9])).toEqual(['CONF-1', 'IN']);
    expect(r.resumen).toMatchObject({ trabajos: 2, madrugada: 1 });
  });
  it('entra si fue el POST o figura como instalador', () => {
    const post = { ...instalacion, codigoActa: 'POST', tecnicoId: OTRO, tecnicoIdPost: ID };
    const inst = { ...instalacion, codigoActa: 'INST', tecnicoId: OTRO, instalador: 'alejandro picon' };
    const r = armarTrabajosTecnico(base({ conformidades: [post, inst] }));
    expect(r.hoja.filas.map((f) => f[9]).sort()).toEqual(['INST', 'POST']);
  });
  it('visitas fallidas y retiros van como tablas debajo, y se descarta la fallida de una unidad con hoja ese día', () => {
    const fallida = { fecha: '2026-11-30', clienteNombre: 'DRPJ', subtareaNombre: '2', subtareaOdooId: 25932, ticketOdooId: 42172, tipo: 'no_encontrada', estado: 'pendiente_reprogramar', motivo: 'No estaban' };
    const conHoja = { ...fallida, fecha: '2026-11-18', subtareaOdooId: 25065, tipo: 'pre_cancelado' };
    const fuera = { ...fallida, fecha: '2026-12-02' };
    const retiro = { fecha: '2026-11-20', clienteNombre: 'ISCA', subtareaNombre: '3 equipos', ticketOdooId: 42485, modalidad: 'entrega', equipo: { imei: '1', estado: 'completo' }, equiposExtra: [{ imei: '2' }] };
    const r = armarTrabajosTecnico(base({ incidencias: [fallida, conHoja, fuera], retiros: [retiro], hojasDelDia: new Set([claveHojaDelDia(25065, '2026-11-18')]) }));
    const titulos = r.hoja.secciones.map((s) => s.titulo);
    expect(titulos[0]).toBe('Visitas fallidas y reprogramaciones (1)');
    expect(titulos[1]).toBe('Retiros / entregas de equipo (1)');
    expect(r.hoja.secciones[0]!.filas[0]).toEqual(['30/11/2026', 'DRPJ', '', '2', 'Visita fallida – unidad no encontrada', 'Pendiente de reprogramar', '', 42172, 'No estaban']);
    expect(r.resumen).toMatchObject({ fallidas: 1, retiros: 1 });
  });
  it('sin fallidas ni retiros no agrega esas tablas', () => {
    const r = armarTrabajosTecnico(base());
    expect(r.hoja.secciones.map((s) => s.titulo)).toEqual(['Notas']);
  });
});

describe('filas auxiliares', () => {
  it('fallida con unidad sin patente deja el nombre y la fecha reprogramada', () => {
    const f = filaDeFallida({ fecha: '2026-11-21', subtareaNombre: 'AUXILIO - IHO 599', tipo: 'reprogramado_cliente', estado: 'reprogramada', reprogramadaPara: '2026-12-05T12:00:00Z', ticketOdooId: 41295 });
    expect(f[2]).toBe('IHO 599');
    expect(f[5]).toBe('Reprogramada');
    expect(f[6]).toBe('05/12/2026');
  });
  it('retiro: modalidad, equipos y adicionales', () => {
    const f = filaDeRetiro({ fecha: '2026-11-20', modalidad: 'deja_para_retirar', equipo: { numero: '2006670', imei: '868', estado: 'danado' }, adicionales: [{ nombre: 'RFID', recibido: false }], entrega: { nombre: 'Juan', lugar: 'Portería' } });
    expect(f[4]).toBe('Lo deja para retirar');
    expect(f[5]).toBe('2006670 / IMEI 868');
    expect(f[6]).toBe('Dañado');
    expect(f[7]).toBe('RFID (falta)');
    expect(f[8]).toBe('Juan · Portería');
  });
});
