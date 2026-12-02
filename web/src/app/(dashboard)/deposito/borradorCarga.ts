import type { CargaPreparacion } from '@/lib/types';

// Borrador del remito mientras no se guarda: si Ale se va a otra pestaña del panel (o recarga) lo que venía cargando no se pierde.
// Vive en memoria (al cambiar de pestaña) y en sessionStorage (si recarga la página); se borra al guardar. Solo se usa si el remito
// guardado en el servidor no cambió desde que se empezó el borrador (`baseAt`): si otra persona guardó algo, el borrador ya no vale.
interface Borrador {
  carga: CargaPreparacion;
  baseAt: string;
}

const PREFIJO = 'wara-prep-borrador:';
const memoria = new Map<string, Borrador>();

function esBorrador(x: unknown): x is Borrador {
  const b = x as Borrador | null;
  return !!b && typeof b.baseAt === 'string' && !!b.carga && Array.isArray(b.carga.items) && Array.isArray(b.carga.materiales);
}

export function leerBorrador(clave: string, baseAt: string): CargaPreparacion | null {
  let b: Borrador | null | undefined = memoria.get(clave);
  if (!b) {
    try {
      const crudo = sessionStorage.getItem(PREFIJO + clave);
      const parsed: unknown = crudo ? JSON.parse(crudo) : null;
      if (esBorrador(parsed)) b = parsed;
    } catch {
      // sin sessionStorage (ventana privada, datos bloqueados): se sigue solo con la memoria
    }
  }
  if (!b) return null;
  if (b.baseAt !== baseAt) {
    borrarBorrador(clave);
    return null;
  }
  return b.carga;
}

export function guardarBorrador(clave: string, carga: CargaPreparacion, baseAt: string): void {
  const b: Borrador = { carga, baseAt };
  memoria.set(clave, b);
  try {
    sessionStorage.setItem(PREFIJO + clave, JSON.stringify(b));
  } catch {
    // ídem
  }
}

export function borrarBorrador(clave: string): void {
  memoria.delete(clave);
  try {
    sessionStorage.removeItem(PREFIJO + clave);
  } catch {
    // ídem
  }
}
