import { describe, expect, it } from 'vitest';
import type { EsperadoUnidad } from '../config/productoMapeo.js';
import { armarPreparacion, cargaIgual, diaArgentino, editableHasta, firmaDe, itemsDeUnidad, cargaCompleta, puedeEditarDia, resumenCarga, type CargaDia, type TareaEntrada, type UnidadEntrada } from './preparacion.js';

const esperado = (parcial: Partial<EsperadoUnidad> & { instalar?: Partial<EsperadoUnidad['instalar']>; retirar?: Partial<EsperadoUnidad['retirar']> } = {}): EsperadoUnidad => ({
  instalar: { equipo: false, casillas: {}, ...parcial.instalar },
  retirar: { equipo: false, casillas: {}, ...parcial.retirar },
  sinCasilla: parcial.sinCasilla ?? [],
  sinMapear: parcial.sinMapear ?? [],
  recepcionEquipo: parcial.recepcionEquipo ?? false,
  hayHardware: parcial.hayHardware ?? true,
});

const linea = (label: string, productId: number | null = 1, cantidad: number | null = 1) => ({ id: 1, label, productId, cantidad });

const unidad = (id: number, name: string, tecnicoIds: number[], extra: Partial<UnidadEntrada> = {}): UnidadEntrada => ({
  id,
  name,
  technicianIds: tecnicoIds,
  technicianName: null,
  isClosed: false,
  ubicacion: null,
  productos: [linea('Instalación GPS')],
  esperado: esperado({ instalar: { equipo: true, casillas: {} } }),
  ...extra,
});

const tarea = (id: number, start: string, subtasks: UnidadEntrada[], extra: Partial<TareaEntrada> = {}): TareaEntrada => ({
  id,
  title: `Tarea ${id}`,
  start,
  end: null,
  technicianId: null,
  technicianName: null,
  partnerName: 'Cliente SA',
  stage: 'Nuevo',
  odooUrl: `https://odoo/${id}`,
  ticketOdoo: { id: 900 + id, label: `Ticket ${id}` },
  subtasks,
  productos: [],
  esperado: null,
  ubicacion: null,
  ...extra,
});

const ctx = {
  nombres: new Map([
    [10, 'Pablo'],
    [20, 'Ana'],
  ]),
  asignadoDeTicket: new Map([[901, 'Mesa Uno']]),
};

describe('diaArgentino', () => {
  it('pasa el UTC de Odoo al día de Argentina (UTC-3)', () => {
    expect(diaArgentino('2026-11-25 02:30:00')).toBe('2026-11-24');
    expect(diaArgentino('2026-11-25 12:00:00')).toBe('2026-11-25');
  });
});

describe('itemsDeUnidad', () => {
  it('lista equipo y casillas con su etiqueta, y lo que se retira', () => {
    const r = itemsDeUnidad([linea('x')], esperado({ instalar: { equipo: true, casillas: { sensorTemperatura: 2, camarasAdas: 3 } }, retirar: { equipo: true, casillas: {} } }));
    expect(r.instalar.map((i) => [i.clave, i.cantidad])).toEqual([
      ['equipo', 1],
      ['sensorTemperatura', 2],
      ['camarasAdas', 3],
    ]);
    expect(r.instalar.find((i) => i.clave === 'camarasAdas')?.label).toBe('Cámaras ADAS');
    expect(r.retirar).toEqual([{ clave: 'equipo', label: 'Equipo GPS', cantidad: 1 }]);
  });

  it('marca hardware sin casilla (con su cantidad) y productos sin mapear', () => {
    const r = itemsDeUnidad(
      [linea('Cámara X', 77, 4), linea('Cosa rara', 999, 1)],
      esperado({ sinCasilla: [{ odooId: 77, codigo: 'C', nombre: 'Cámara X', tipo: 'sin_casilla' }], sinMapear: [999] }),
    );
    expect(r.instalar).toEqual([expect.objectContaining({ clave: 'odoo-77', cantidad: 4 })]);
    expect(r.avisos).toEqual(['Producto sin mapear: Cosa rara']);
  });

  it('distingue unidad sin producto cargado de Odoo que no respondió', () => {
    expect(itemsDeUnidad([], esperado({ hayHardware: false }))).toMatchObject({ sinProducto: true, sinDatos: false });
    expect(itemsDeUnidad([linea('x')], null)).toMatchObject({ sinProducto: false, sinDatos: true });
  });

  it('un retiro/entrega de equipo suma lo que el técnico trae', () => {
    expect(itemsDeUnidad([linea('x')], esperado({ recepcionEquipo: true })).retirar).toEqual([expect.objectContaining({ clave: 'equipo-cliente' })]);
  });
});

describe('armarPreparacion', () => {
  it('agrupa por día y técnico, suma lo de varias unidades y muestra ticket y asignados', () => {
    const t1 = tarea(1, '2026-11-25 12:00:00', [
      unidad(11, 'AA 111 AA', [10], { esperado: esperado({ instalar: { equipo: true, casillas: { modBPanico: 1 } } }) }),
      unidad(12, 'BB 222 BB', [10]),
      unidad(13, 'CC 333 CC', [20]),
    ]);
    const dias = armarPreparacion([t1], ctx);
    expect(dias.map((d) => d.tecnico)).toEqual(['Ana', 'Pablo']);
    const pablo = dias.find((d) => d.tecnico === 'Pablo')!;
    expect(pablo.unidades).toBe(2);
    expect(pablo.totalInstalar.find((i) => i.clave === 'equipo')?.cantidad).toBe(2);
    expect(pablo.totalInstalar.find((i) => i.clave === 'modBPanico')?.cantidad).toBe(1);
    expect(pablo.tareas).toHaveLength(1);
    expect(pablo.tareas[0].ticket).toEqual({ id: 901, label: 'Ticket 1', asignado: 'Mesa Uno' });
    expect(pablo.tareas[0].unidades.map((u) => u.nombre)).toEqual(['AA 111 AA', 'BB 222 BB']);
  });

  it('una unidad compartida cuenta una sola vez, para el primer técnico', () => {
    const dias = armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'AA 111 AA', [10, 20])])], ctx);
    expect(dias).toHaveLength(1);
    expect(dias[0].tecnico).toBe('Pablo');
    expect(dias[0].tareas[0].unidades[0].tecnicos).toEqual(['Pablo', 'Ana']);
  });

  it('una tarea suelta cuenta para el técnico de la tarea y sin nadie va a "Sin técnico"', () => {
    const suelta = tarea(2, '2026-11-25 12:00:00', [], { technicianId: 10, technicianName: 'Pablo', productos: [linea('x')], esperado: esperado({ instalar: { equipo: true, casillas: {} } }) });
    const huerfana = tarea(3, '2026-11-25 13:00:00', [unidad(31, 'ZZ 999 ZZ', [])]);
    const dias = armarPreparacion([suelta, huerfana], ctx);
    expect(dias.map((d) => d.tecnico)).toEqual(['Pablo', 'Sin técnico asignado']);
    expect(dias[1].tecnicoId).toBeNull();
  });

  it('separa por día argentino y deja afuera unidades cerradas y tareas terminadas', () => {
    const t = tarea(1, '2026-11-26 01:00:00', [unidad(11, 'A', [10]), unidad(12, 'B', [10], { isClosed: true })]);
    const hecha = tarea(2, '2026-11-25 12:00:00', [], { technicianId: 10, stage: 'Hecho' });
    const dias = armarPreparacion([t, hecha], ctx);
    expect(dias).toHaveLength(1);
    expect(dias[0].fecha).toBe('2026-11-25');
    expect(dias[0].unidades).toBe(1);
  });

  it('cuenta las unidades sin producto cargado', () => {
    const dias = armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10], { productos: [], esperado: esperado({ hayHardware: false }) })])], ctx);
    expect(dias[0].sinProducto).toBe(1);
  });

  it('la firma cambia solo si cambia lo que hay que llevar', () => {
    const base = armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10])])], ctx)[0];
    const otraPatente = armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'OTRA', [10])])], ctx)[0];
    const masMaterial = armarPreparacion(
      [tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10], { esperado: esperado({ instalar: { equipo: true, casillas: { modRFID: 1 } } }) })])],
      ctx,
    )[0];
    expect(otraPatente.firma).toBe(base.firma);
    expect(masMaterial.firma).not.toBe(base.firma);
    expect(firmaDe(base)).toBe(base.firma);
  });
});

describe('carga manual del depósito', () => {
  const dia = () => armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10]), unidad(12, 'B', [10])])], ctx)[0];

  it('la firma cambia si coordinación suma o saca una visita, aunque no haya productos', () => {
    const dos = dia();
    const una = armarPreparacion([tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10])])], ctx)[0];
    expect(una.firma).not.toBe(dos.firma);
  });

  it('el remito está completo si tiene algo para llevar o se dijo que no lleva nada', () => {
    const vacio = { sinCarga: false, items: [], materiales: [] };
    expect(cargaCompleta(null)).toBe(false);
    expect(cargaCompleta(undefined)).toBe(false);
    expect(cargaCompleta(vacio)).toBe(false);
    expect(cargaCompleta({ ...vacio, sinCarga: true })).toBe(true);
    expect(cargaCompleta({ ...vacio, items: [{ categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1 }] })).toBe(true);
    expect(cargaCompleta({ ...vacio, materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 2 }] })).toBe(true);
  });

  it('expone el tipo de servicio de la tarea', () => {
    const t = { ...tarea(1, '2026-11-25 12:00:00', [unidad(11, 'A', [10])]), tipoServicioSugerido: { tipo: 'desinstalacion' } };
    expect(armarPreparacion([t], ctx)[0].tareas[0].tipoServicio).toBe('desinstalacion');
    expect(dia().tareas[0].tipoServicio).toBeNull();
  });
});

describe('una tarea padre con unidades a distinta hora', () => {
  it('no junta las ocurrencias: cada una conserva su propia hora', () => {
    const a = { ...tarea(24449, '2026-11-25 10:00:00', [unidad(1, 'AXO 464', [10])]), occurrenceKey: '24449:2026-11-25 10:00:00:2026-11-25 11:00:00' };
    const b = { ...tarea(24449, '2026-11-25 11:00:00', [unidad(2, 'CJT 655', [10])]), occurrenceKey: '24449:2026-11-25 11:00:00:2026-11-25 12:00:00' };
    const dia = armarPreparacion([a, b], ctx)[0];
    expect(dia.tareas.map((t) => t.inicio)).toEqual(['2026-11-25 10:00:00', '2026-11-25 11:00:00']);
    expect(dia.tareas.map((t) => t.unidades.map((u) => u.nombre))).toEqual([['AXO 464'], ['CJT 655']]);
    expect(dia.unidades).toBe(2);
  });

  it('sin occurrenceKey (datos de antes) se agrupa por id, como siempre', () => {
    const a = tarea(5, '2026-11-25 10:00:00', [unidad(1, 'A', [10])]);
    const b = tarea(5, '2026-11-25 10:00:00', [unidad(2, 'B', [10])]);
    expect(armarPreparacion([a, b], ctx)[0].tareas).toHaveLength(1);
  });
});

describe('edición del remito: plazo', () => {
  it('se puede editar hasta el final del día siguiente al del remito (hora Argentina)', () => {
    // El remito del 26/11 se edita hasta el 27/11 23:59 (= 28/11 02:59 UTC).
    expect(editableHasta('2026-11-26').toISOString()).toBe('2026-11-28T03:00:00.000Z');
    expect(puedeEditarDia('2026-11-26', new Date('2026-11-25T12:00:00Z'))).toBe(true); // se prepara el día anterior
    expect(puedeEditarDia('2026-11-26', new Date('2026-11-26T15:00:00Z'))).toBe(true); // el mismo día
    expect(puedeEditarDia('2026-11-26', new Date('2026-11-28T02:59:00Z'))).toBe(true); // 27/11 23:59 en Argentina
    expect(puedeEditarDia('2026-11-26', new Date('2026-11-28T03:00:00Z'))).toBe(false); // 28/11 00:00 en Argentina
    expect(puedeEditarDia('2026-11-26', new Date('2026-12-05T12:00:00Z'))).toBe(false);
  });
});

describe('cargaIgual', () => {
  const c = (over: Partial<CargaDia> = {}): CargaDia => ({
    sinCarga: false,
    items: [
      { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '240455' },
      { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '240456' },
    ],
    materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 3 }],
    ...over,
  });
  it('no importa el orden ni los espacios de la serie', () => {
    const otra = c({ items: [...c().items].reverse().map((i) => ({ ...i, serie: ` ${i.serie} ` })) });
    expect(cargaIgual(c(), otra)).toBe(true);
  });
  it('detecta un cambio de serie, de cantidad o de materiales', () => {
    expect(cargaIgual(c(), c({ items: [{ ...c().items[0], serie: '999' }, c().items[1]] }))).toBe(false);
    expect(cargaIgual(c(), c({ materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 4 }] }))).toBe(false);
    expect(cargaIgual(c(), c({ items: [c().items[0]] }))).toBe(false);
  });
  it('sin remito previo, cualquier remito con algo es distinto; uno vacío y otro "no lleva nada" se igualan solo si ambos dicen lo mismo', () => {
    expect(cargaIgual(null, c())).toBe(false);
    expect(cargaIgual({ sinCarga: true, items: [], materiales: [] }, { sinCarga: true, items: [], materiales: [] })).toBe(true);
    expect(cargaIgual({ sinCarga: true, items: [], materiales: [] }, { sinCarga: false, items: [], materiales: [] })).toBe(false);
  });
});

describe('resumenCarga', () => {
  it('agrupa por nombre, lista las series y suma los materiales', () => {
    const r = resumenCarga({
      sinCarga: false,
      items: [
        { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '240455' },
        { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '240456' },
        { categoria: 'sensor_modulo', codigo: 'sm:modBPanico', nombre: 'Botón de pánico', cantidad: 4 },
      ],
      materiales: [{ codigo: 'mat:precintos', nombre: 'Precintos', cantidad: 4 }],
    });
    expect(r).toBe('2× Equipo Full (240455, 240456); 4× Botón de pánico; 4× Precintos');
  });
  it('dice cuando no lleva nada o el remito está vacío', () => {
    expect(resumenCarga({ sinCarga: true, items: [], materiales: [] })).toBe('No lleva nada');
    expect(resumenCarga({ sinCarga: false, items: [], materiales: [] })).toBe('Remito vacío');
  });
});
