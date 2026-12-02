'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/auth/AuthContext';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { firebaseUser, usuario, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && (!firebaseUser || !usuario)) {
      router.replace('/login');
    }
  }, [loading, firebaseUser, usuario, router]);

  // Inventario (el depósito) solo usa su pantalla: cualquier otra ruta lo lleva a Depósito.
  const soloDeposito = usuario?.role === 'inventario' && !pathname.startsWith('/deposito');
  useEffect(() => {
    if (soloDeposito) router.replace('/deposito');
  }, [soloDeposito, router]);

  if (loading || !firebaseUser || !usuario || soloDeposito) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <div className="text-sm font-semibold text-muted">Cargando...</div>
      </div>
    );
  }

  return <>{children}</>;
}
