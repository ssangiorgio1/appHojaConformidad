import { EQUIP_GROUPS } from '@wara/shared';

// Pasos de una auditoría presencial. Siguen el mismo recorrido que el técnico en la hoja (unidad, PRE, equipo, POST) más lo que solo
// se ve parado frente a la unidad. `peso` = cuántos puntos resta al puntaje sugerido si el paso queda con observación.
// `pideDato`: el auditor escribe lo que ve (N° de equipo). `lista`: el paso se arma con los controles / datos / fotos de la hoja y el
// auditor marca en cuáles NO coincide con la unidad (queda en `discrepancias`).
export const PASOS_PLANTILLA = [
  { clave: 'unidad', titulo: 'La unidad', pregunta: 'Es la unidad de la hoja: la matrícula y los datos coinciden con lo que ves.', pideDato: false, lista: 'datos', peso: 1 },
  { clave: 'pre_checklist', titulo: 'Controles del PRE', pregunta: 'Marcá los controles que el técnico tildó distinto de como está la unidad.', pideDato: false, lista: 'checklist', peso: 1 },
  { clave: 'pre_fotos', titulo: 'Fotos del PRE', pregunta: 'Las fotos son de esta unidad y muestran lo que dicen. Marcá las que no corresponden.', pideDato: false, lista: 'fotos', peso: 0.5 },
  { clave: 'equipo', titulo: 'Equipo instalado', pregunta: 'El N° del equipo que ves en la unidad es el de la hoja. Marcá los datos y elementos que no coinciden.', pideDato: true, lista: 'equipo', peso: 2 },
  { clave: 'post_checklist', titulo: 'Controles del POST', pregunta: 'Marcá los controles finales que el técnico tildó distinto de como quedó la unidad.', pideDato: false, lista: 'checklist', peso: 1 },
  { clave: 'post_fotos', titulo: 'Fotos del POST', pregunta: 'Las fotos muestran la instalación tal como está. Marcá las que no corresponden.', pideDato: false, lista: 'fotos', peso: 0.5 },
  { clave: 'instalacion', titulo: 'Instalación a la vista', pregunta: 'Ubicación y sujeción del equipo, cableado prolijo y alimentación bien conectada.', pideDato: false, lista: null, peso: 1.5 },
  { clave: 'funcionamiento', titulo: 'Funcionamiento', pregunta: 'El equipo reporta bien en la plataforma (posición, ignición y sensores).', pideDato: false, lista: null, peso: 1.5 },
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
  // Controles, datos o fotos de la hoja en los que el auditor marcó que NO coincide con la unidad (por su etiqueta).
  discrepancias: string[];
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

type Rec = Record<string, unknown>;
const contar = (fase: unknown) => {
  const checklist = ((fase as Rec | undefined)?.checklist ?? {}) as Record<string, unknown>;
  const valores = Object.values(checklist);
  return { si: valores.filter((v) => v === 'SI').length, no: valores.filter((v) => v === 'NO').length };
};
const nFotos = (fase: unknown) => {
  const fotos = (fase as Rec | undefined)?.fotos;
  return Array.isArray(fotos) ? fotos.filter((f) => !(f as Rec).motivo).length : 0;
};
const textoControles = (fase: unknown) => {
  const { si, no } = contar(fase);
  return si + no === 0 ? 'Sin controles cargados' : `${si} en Sí, ${no} en No`;
};

// Congela en cada paso lo que declaró el técnico en la hoja.
export function armarPasos(conf: Rec): PasoAuditoria[] {
  const equipo = (conf.equipo ?? {}) as Rec;
  const instalado = String(equipo.modeloInstalado ?? '').trim() || String(equipo.modelo ?? '').trim();
  const verif = (conf.verificacionEquipo ?? null) as Rec | null;
  const elementos = elementosDeclarados(equipo);

  const declarados: Record<PasoClave, string> = {
    unidad: [String(conf.matricula ?? '').trim(), String(conf.cliente ?? '').trim()].filter(Boolean).join(' · ') || 'Sin datos de la unidad',
    pre_checklist: textoControles(conf.pre),
    pre_fotos: `${nFotos(conf.pre)} fotos`,
    equipo: [instalado ? `N° ${instalado}` : 'No se cargó N° de equipo', elementos.length ? `Elementos: ${elementos.join(', ')}` : ''].filter(Boolean).join(' · '),
    post_checklist: textoControles(conf.post),
    post_fotos: `${nFotos(conf.post)} fotos`,
    instalacion: String(conf.ubicacionEquipo ?? '').trim() || 'No se indicó dónde quedó el equipo',
    funcionamiento: verif?.estado === 'verificado' ? 'La hoja quedó verificada' : verif?.estado === 'con_problemas' ? 'La verificación de la hoja tuvo problemas' : 'Sin verificación en la hoja',
  };

  return PASOS_PLANTILLA.map((p) => ({
    clave: p.clave,
    declarado: declarados[p.clave],
    estado: 'pendiente' as PasoEstado,
    encontrado: '',
    coincide: null,
    comentario: '',
    discrepancias: [],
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
