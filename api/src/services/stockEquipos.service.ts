import { analizarSeries, normalizarSerie, prefijoDeSerie, TIPOS_EQUIPO_STOCK } from '@wara/shared';
import { EquipoStockModel } from '../models/EquipoStock.js';
import { EquipoStockMovimientoModel } from '../models/EquipoStockMovimiento.js';

// Stock de equipos con N° de serie, cargado a mano. El tipo (Full / ECO / GS12 / pantallas) sale de los primeros 4 dígitos de la serie (ver
// equipoSerie.ts en @wara/shared). Cada alta y cada baja queda en un libro que no se borra (EquipoStockMovimiento).

const TIPO_OTRO = { codigo: 'otro', nombre: 'Sin reconocer' };
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const limitar = (n: number | undefined, def: number, max: number) => Math.min(max, Math.max(1, n ?? def));

type Usuario = { id: unknown; nombre: string };

interface UbicacionDoc {
  tipo: string;
  tecnicoOdooId?: number | null;
  tecnicoNombre?: string | null;
  nombre?: string | null;
}

export function lugarTexto(u: UbicacionDoc): string {
  switch (u.tipo) {
    case 'deposito':
      return 'En el depósito';
    case 'tecnico':
      return u.tecnicoNombre ? `Con ${u.tecnicoNombre}` : 'Con un técnico';
    case 'laboratorio':
      return u.nombre ? `En el laboratorio (${u.nombre})` : 'En el laboratorio';
    case 'cliente':
      return u.nombre ? `Con el cliente ${u.nombre}` : 'Con un cliente';
    case 'instalado':
      return 'Instalado';
    case 'baja':
      return 'Dado de baja';
    default:
      return u.tipo;
  }
}

export interface ResultadoCargaEquipos {
  cargados: { serie: string; tipo: string }[];
  // Estaba dado de baja y volvió al depósito.
  reingresados: string[];
  // Ya figuraban (y dónde): no se tocan.
  yaExistian: { serie: string; donde: string }[];
  // Repetidas dentro de la misma lista y lo que no parece un N° de serie.
  repetidas: string[];
  invalidas: string[];
  // Cargadas igual, pero el prefijo no está en la tabla de tipos.
  sinReconocer: string[];
}

export async function cargarEquipos(series: string[], p: { referencia: string }, usuario: Usuario): Promise<ResultadoCargaEquipos> {
  const { validas, repetidas, invalidas } = analizarSeries(series);
  const res: ResultadoCargaEquipos = { cargados: [], reingresados: [], yaExistian: [], repetidas, invalidas, sinReconocer: [] };
  if (validas.length === 0) return res;

  const existentes = await EquipoStockModel.find({ serie: { $in: validas.map((v) => v.serie) } });
  const porSerie = new Map(existentes.map((e) => [e.serie, e]));
  const ahora = new Date();
  const por = usuario.id as never;

  for (const v of validas) {
    const tipo = v.tipo ?? TIPO_OTRO;
    const ex = porSerie.get(v.serie);
    if (ex) {
      if (ex.ubicacion.tipo !== 'baja') {
        res.yaExistian.push({ serie: v.serie, donde: lugarTexto(ex.ubicacion) });
        continue;
      }
      // Estaba dado de baja: vuelve al depósito.
      const mov = await EquipoStockMovimientoModel.create({
        tipo: 'ingreso',
        equipoId: ex._id,
        serie: ex.serie,
        tipoEquipo: ex.tipo,
        tipoEquipoNombre: ex.tipoNombre,
        origen: { tipo: 'baja' },
        destino: { tipo: 'deposito' },
        motivo: 'Reingreso (estaba dado de baja)',
        referencia: p.referencia,
        por,
        porNombre: usuario.nombre,
      });
      await EquipoStockModel.updateOne({ _id: ex._id }, { $set: { ubicacion: { tipo: 'deposito' }, desde: ahora, ultimoMovimiento: mov._id } });
      res.reingresados.push(v.serie);
      continue;
    }
    try {
      const eq = await EquipoStockModel.create({
        serie: v.serie,
        tipo: tipo.codigo,
        tipoNombre: tipo.nombre,
        prefijo: prefijoDeSerie(v.serie),
        ubicacion: { tipo: 'deposito' },
        desde: ahora,
      });
      const mov = await EquipoStockMovimientoModel.create({
        tipo: 'ingreso',
        equipoId: eq._id,
        serie: eq.serie,
        tipoEquipo: eq.tipo,
        tipoEquipoNombre: eq.tipoNombre,
        origen: { tipo: 'externo' },
        destino: { tipo: 'deposito' },
        referencia: p.referencia,
        por,
        porNombre: usuario.nombre,
      });
      await EquipoStockModel.updateOne({ _id: eq._id }, { $set: { ultimoMovimiento: mov._id } });
      res.cargados.push({ serie: v.serie, tipo: tipo.nombre });
      if (!v.tipo) res.sinReconocer.push(v.serie);
    } catch (err) {
      // Dos personas cargando la misma serie a la vez: la que llegó segunda queda como "ya existía".
      if ((err as { code?: number }).code === 11000) res.yaExistian.push({ serie: v.serie, donde: 'En el depósito' });
      else throw err;
    }
  }
  return res;
}

// Da de baja un equipo que está en el depósito (se rompió, se perdió...). El motivo es obligatorio.
export async function darDeBajaEquipo(serieTexto: string, motivo: string, usuario: Usuario): Promise<{ ok: true } | { ok: false; error: string }> {
  const serie = normalizarSerie(serieTexto);
  if (!motivo.trim()) return { ok: false, error: 'Contá por qué se da de baja (rotura, pérdida...).' };
  const eq = await EquipoStockModel.findOne({ serie });
  if (!eq) return { ok: false, error: `El N° ${serie} no figura en el stock.` };
  if (eq.ubicacion.tipo !== 'deposito' && eq.ubicacion.tipo !== 'laboratorio') return { ok: false, error: `Solo se da de baja lo que está en el depósito o en el laboratorio (${serie}: ${lugarTexto(eq.ubicacion).toLowerCase()}).` };
  const mov = await EquipoStockMovimientoModel.create({
    tipo: 'baja',
    equipoId: eq._id,
    serie: eq.serie,
    tipoEquipo: eq.tipo,
    tipoEquipoNombre: eq.tipoNombre,
    origen: { tipo: eq.ubicacion.tipo },
    destino: { tipo: 'baja' },
    motivo: motivo.trim(),
    por: usuario.id as never,
    porNombre: usuario.nombre,
  });
  await EquipoStockModel.updateOne({ _id: eq._id }, { $set: { ubicacion: { tipo: 'baja' }, desde: new Date(), ultimoMovimiento: mov._id }, $unset: { estadoLab: '', notaLab: '' } });
  return { ok: true };
}

export async function resumenEquipos() {
  const filas = await EquipoStockModel.aggregate<{ _id: { ub: string; tipo: string; nombre: string }; n: number }>([
    { $group: { _id: { ub: '$ubicacion.tipo', tipo: '$tipo', nombre: '$tipoNombre' }, n: { $sum: 1 } } },
  ]);
  const en = (ub: string) => filas.filter((f) => f._id.ub === ub);
  const total = (ub: string) => en(ub).reduce((n, f) => n + f.n, 0);
  // Los tipos conocidos siempre figuran (aunque tengan 0: son lo que "falta cargar"); los desconocidos solo si hay.
  const porTipo = TIPOS_EQUIPO_STOCK.map((t) => ({ tipo: t.codigo, nombre: t.nombre, cantidad: en('deposito').find((f) => f._id.tipo === t.codigo)?.n ?? 0 }));
  const otros = en('deposito').find((f) => f._id.tipo === TIPO_OTRO.codigo)?.n ?? 0;
  if (otros > 0) porTipo.push({ tipo: TIPO_OTRO.codigo, nombre: TIPO_OTRO.nombre, cantidad: otros });
  const ultimo = await EquipoStockMovimientoModel.findOne({}, { createdAt: 1 }).sort({ createdAt: -1 }).lean();
  return {
    deposito: total('deposito'),
    laboratorio: total('laboratorio'),
    enTecnicos: total('tecnico'),
    instalados: total('instalado'),
    bajas: total('baja'),
    depositoPorTipo: porTipo,
    ultimoMovimientoAt: (ultimo?.createdAt as Date | undefined)?.toISOString() ?? null,
  };
}

export interface FiltroEquipos {
  ubicacion?: string;
  tipo?: string;
  q?: string;
  pagina?: number;
  limite?: number;
}

const itemEquipo = (e: InstanceType<typeof EquipoStockModel> | (Record<string, unknown> & { _id: unknown })) => {
  const d = e as unknown as { _id: unknown; serie: string; tipo: string; tipoNombre: string; prefijo?: string; ubicacion: UbicacionDoc; desde: Date; estadoLab?: string; notaLab?: string };
  return { id: String(d._id), serie: d.serie, tipo: d.tipo, tipoNombre: d.tipoNombre, prefijo: d.prefijo ?? '', ubicacion: d.ubicacion, ubicacionTexto: lugarTexto(d.ubicacion), desde: d.desde.toISOString(), estadoLab: d.estadoLab ?? null, notaLab: d.notaLab ?? '' };
};

export async function listarEquipos(f: FiltroEquipos) {
  const filtro: Record<string, unknown> = {};
  if (f.ubicacion) filtro['ubicacion.tipo'] = f.ubicacion;
  if (f.tipo) filtro.tipo = f.tipo;
  if (f.q?.trim()) filtro.serie = new RegExp(escapar(normalizarSerie(f.q)));
  const limite = limitar(f.limite, 50, 200);
  const pagina = limitar(f.pagina, 1, 100_000);
  const [total, filas] = await Promise.all([
    EquipoStockModel.countDocuments(filtro),
    EquipoStockModel.find(filtro)
      .sort({ desde: -1, serie: 1 })
      .skip((pagina - 1) * limite)
      .limit(limite)
      .lean(),
  ]);
  return { total, pagina, limite, items: filas.map((e) => itemEquipo(e as never)) };
}

export interface FiltroMovimientosEquipos {
  desde?: string;
  hasta?: string;
  tipo?: string;
  q?: string;
  pagina?: number;
  limite?: number;
}

const itemMovimiento = (m: Record<string, unknown>) => {
  const d = m as unknown as {
    _id: unknown;
    tipo: string;
    serie: string;
    tipoEquipoNombre?: string;
    origen: UbicacionDoc;
    destino: UbicacionDoc;
    motivo?: string;
    referencia?: string;
    porNombre?: string;
    createdAt: Date;
  };
  return {
    id: String(d._id),
    tipo: d.tipo,
    serie: d.serie,
    tipoEquipo: d.tipoEquipoNombre ?? '',
    origen: d.origen,
    destino: d.destino,
    motivo: d.motivo ?? '',
    referencia: d.referencia ?? '',
    por: d.porNombre ?? '',
    at: d.createdAt.toISOString(),
  };
};

export async function movimientosEquipos(f: FiltroMovimientosEquipos) {
  const filtro: Record<string, unknown> = {};
  if (f.tipo) filtro.tipo = f.tipo;
  if (f.q?.trim()) filtro.serie = new RegExp(escapar(normalizarSerie(f.q)));
  if (f.desde || f.hasta) {
    // Días argentinos (UTC-3).
    const rango: Record<string, Date> = {};
    if (f.desde) rango.$gte = new Date(`${f.desde}T00:00:00-03:00`);
    if (f.hasta) rango.$lt = new Date(new Date(`${f.hasta}T00:00:00-03:00`).getTime() + 86_400_000);
    filtro.createdAt = rango;
  }
  const limite = limitar(f.limite, 50, 200);
  const pagina = limitar(f.pagina, 1, 100_000);
  const [total, filas] = await Promise.all([
    EquipoStockMovimientoModel.countDocuments(filtro),
    EquipoStockMovimientoModel.find(filtro)
      .sort({ createdAt: -1 })
      .skip((pagina - 1) * limite)
      .limit(limite)
      .lean(),
  ]);
  return { total, pagina, limite, items: filas.map((m) => itemMovimiento(m as never)) };
}

// Dónde está un equipo y todo su recorrido. Acepta la serie completa o un pedazo (hasta 10 resultados).
export async function fichaEquipo(texto: string) {
  const q = normalizarSerie(texto);
  if (!q) return [];
  const eqs = await EquipoStockModel.find({ serie: new RegExp(escapar(q)) })
    .limit(10)
    .lean();
  const fichas = [];
  for (const e of eqs) {
    const movs = await EquipoStockMovimientoModel.find({ equipoId: e._id }).sort({ createdAt: -1 }).lean();
    fichas.push({ ...itemEquipo(e as never), movimientos: movs.map((m) => itemMovimiento(m as never)) });
  }
  return fichas;
}
