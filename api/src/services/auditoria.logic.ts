import { EQUIP_GROUPS } from '@wara/shared';

// Lista de chequeo fija de una auditoría presencial. Cada paso compara lo que declaró el técnico con lo que el auditor
// ve en la unidad. `peso` = cuántos puntos resta al puntaje sugerido si el paso queda con observación.
export const PASOS_PLANTILLA = [
  { clave: 'equipo', titulo: 'Equipo', pregunta: 'El N° del equipo que ves en la unidad es el que se cargó en la hoja.', pideDato: true, peso: 2 },
  { clave: 'ubicacion', titulo: 'Ubicación y sujeción', pregunta: 'El equipo está donde se indicó, bien sujeto y protegido.', pideDato: false, peso: 1 },
  { clave: 'cableado', titulo: 'Cableado', pregunta: 'Cableado prolijo: sin empalmes sueltos, cables colgando ni pasos que se puedan dañar.', pideDato: false, peso: 1 },
  { clave: 'alimentacion', titulo: 'Alimentación', pregunta: 'Alimentación y masa bien conectadas, con fusible.', pideDato: false, peso: 1 },
  { clave: 'sensores_modulos', titulo: 'Sensores y módulos', pregunta: 'Cada sensor y módulo declarado está instalado y funciona.', pideDato: false, peso: 1 },
  { clave: 'fotos', titulo: 'Fotos de la hoja', pregunta: 'Las fotos de la hoja son de esta unidad y muestran el trabajo.', pideDato: false, peso: 0.5 },
  { clave: 'funcionamiento', titulo: 'Funcionamiento', pregunta: 'El equipo reporta bien en la plataforma (posición, ignición y sensores).', pideDato: false, peso: 1.5 },
] as const;

export type PasoClave = (typeof PASOS_PLANTILLA)[number]['clave'];
export const PASO_CLAVES = PASOS_PLANTILLA.map((p) => p.clave) as [PasoClave, ...PasoClave[]];
export type PasoEstado = 'pendiente' | 'ok' | 'observacion' | 'na';

export interface PasoAuditoria {
  clave: string;
  declarado: string;
  estado: PasoEstado;
  encontrado: string;
  coincide: boolean | null;
  comentario: string;
  fotos: Array<{ url: string; key: string }>;
}

// Sin espacios, guiones ni diferencias de mayúsculas: "26-01438" == "2601438".
export function normalizarSerie(s: unknown): string {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function coincideSerie(declarado: string, encontrado: string): boolean | null {
  const e = normalizarSerie(encontrado);
  const d = normalizarSerie(declarado);
  if (!e || !d) return null;
  return e === d;
}

type Obj = Record<string, unknown>;

// Sensores y módulos con casilla tildada en la hoja ("Temperatura ×2, Corte de motor").
export function elementosDeclarados(equipo: Obj | null | undefined): string[] {
  if (!equipo) return [];
  const out: string[] = [];
  for (const g of EQUIP_GROUPS) {
    if (g.title !== 'Sensores' && g.title !== 'Módulos') continue;
    for (const f of g.fields as ReadonlyArray<{ key: string; label: string; checkbox?: boolean }>) {
      if (!f.checkbox || equipo[f.key] !== 'SI') continue;
      const cant = String(equipo[`${f.key}Cantidad`] ?? '').trim();
      out.push(cant ? `${f.label} ×${cant}` : f.label);
    }
  }
  return out;
}

// Congela en cada paso lo que declaró el técnico en la hoja.
export function armarPasos(conf: Obj): PasoAuditoria[] {
  const equipo = (conf.equipo ?? {}) as Obj;
  const instalado = String(equipo.modeloInstalado ?? '').trim() || String(equipo.modelo ?? '').trim();
  const nFotos = (fase: unknown) => (Array.isArray((fase as Obj | undefined)?.fotos) ? ((fase as Obj).fotos as unknown[]).length : 0);
  const verif = (conf.verificacionEquipo ?? null) as Obj | null;
  const elementos = elementosDeclarados(equipo);

  const declarados: Record<PasoClave, string> = {
    equipo: instalado ? `N° ${instalado}` : 'No se cargó N° de equipo',
    ubicacion: String(conf.ubicacionEquipo ?? '').trim() || 'No se indicó dónde quedó',
    cableado: '',
    alimentacion: '',
    sensores_modulos: elementos.length ? elementos.join(', ') : 'Ninguno declarado',
    fotos: `${nFotos(conf.pre)} fotos del PRE, ${nFotos(conf.post)} del POST`,
    funcionamiento: verif?.estado === 'verificado' ? 'La hoja quedó verificada' : verif?.estado === 'con_problemas' ? 'La verificación de la hoja tuvo problemas' : 'Sin verificación en la hoja',
  };

  return PASOS_PLANTILLA.map((p) => ({
    clave: p.clave,
    declarado: declarados[p.clave],
    estado: 'pendiente' as PasoEstado,
    encontrado: '',
    coincide: null,
    comentario: '',
    fotos: [],
  }));
}

// 5 menos el peso de cada paso con observación, entre 1 y 5.
export function puntajeSugerido(pasos: ReadonlyArray<Pick<PasoAuditoria, 'clave' | 'estado'>>): number {
  const peso = new Map<string, number>(PASOS_PLANTILLA.map((p) => [p.clave, p.peso]));
  const resta = pasos.reduce((acc, p) => acc + (p.estado === 'observacion' ? (peso.get(p.clave) ?? 1) : 0), 0);
  return Math.min(5, Math.max(1, Math.round(5 - resta)));
}

export function resultadoDe(pasos: ReadonlyArray<Pick<PasoAuditoria, 'estado'>>): 'aprobada' | 'con_observaciones' {
  return pasos.some((p) => p.estado === 'observacion') ? 'con_observaciones' : 'aprobada';
}

export function pasosSinResolver(pasos: ReadonlyArray<Pick<PasoAuditoria, 'clave' | 'estado'>>): string[] {
  return pasos.filter((p) => p.estado === 'pendiente').map((p) => p.clave);
}
