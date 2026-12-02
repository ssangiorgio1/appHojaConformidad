'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';

// Small data-fetching helper shared by the dashboard pages: runs `fn` with a
// fresh ID token whenever the (JSON-serialized) `deps` change, and exposes a
// `refetch` for actions (e.g. the Usuarios page re-listing after a PATCH).
//
// `fn`/`getIdToken` are read through refs rather than listed as dependencies
// so the effect's array can stay a genuine literal — eslint-plugin-react-hooks
// (React Compiler-era) requires that statically, and this hook's whole point
// is to accept a caller-supplied deps array, which it can't otherwise satisfy.
// `enabled: false` pospone la primera carga (p. ej. hasta restaurar los filtros guardados) para no pedir dos veces.
//
// `cacheKey` (opcional): guarda en memoria el último resultado de esta pantalla (por usuario y por deps). Al volver a la pantalla, o al
// volver a un filtro ya visto, se muestra enseguida lo último que se cargó y se actualiza por atrás (loading sigue en true mientras tanto).
// Vive solo mientras la pestaña esté abierta; sin `cacheKey` el hook se comporta como siempre.
const cacheMemoria = new Map<string, unknown>();

export function useApiData<T>(fn: (idToken: string) => Promise<T>, deps: unknown[], enabled = true, cacheKey?: string) {
  const { getIdToken, usuario } = useAuth();
  const claveBase = cacheKey && usuario ? `${usuario._id}|${cacheKey}` : null;
  const claveRef = useRef<string | null>(null);
  const fnRef = useRef(fn);
  const getIdTokenRef = useRef(getIdToken);
  useEffect(() => {
    fnRef.current = fn;
    getIdTokenRef.current = getIdToken;
  });

  const depsKey = JSON.stringify([enabled, deps]);
  const claveActual = claveBase ? `${claveBase}|${depsKey}` : null;
  useEffect(() => {
    claveRef.current = claveActual;
  });

  const [data, setData] = useState<T | null>(() => (claveActual ? ((cacheMemoria.get(claveActual) as T | undefined) ?? null) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Guards against out-of-order responses: if the user changes filters again
  // before an earlier request resolves, only the latest request is allowed
  // to write its result into state.
  const requestId = useRef(0);

  const run = useCallback(async () => {
    const id = ++requestId.current;
    const clave = claveRef.current;
    setLoading(true);
    setError(null);
    try {
      const token = await getIdTokenRef.current();
      const result = await fnRef.current(token);
      if (clave) cacheMemoria.set(clave, result);
      if (id === requestId.current) setData(result);
    } catch (err) {
      if (id === requestId.current) setError((err as Error).message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    // Cambió el filtro: si ya se vio, se muestra lo guardado mientras llega lo nuevo.
    const guardado = claveRef.current ? cacheMemoria.get(claveRef.current) : undefined;
    if (guardado !== undefined) setData(guardado as T);
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `depsKey` stands in for the caller's own deps array
  }, [depsKey]);

  return { data, error, loading, refetch: run, setData };
}
