'use client';

import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { StockAfuera } from './StockAfuera';
import { StockCantidad } from './StockCantidad';
import { StockDeposito } from './StockDeposito';
import { StockEquipos } from './StockEquipos';
import { StockLaboratorio } from './StockLaboratorio';
import { Traspasos } from './Traspasos';

// Stock del depósito (todo local; después se integra con BO4):
// - Depósito: lo que hay, por producto, con árbol, mínimos y los botones Transferir (remito) y Recibir devolución (recibo).
// - Laboratorio: equipos a revisar y su estado. Con técnicos y clientes: lo que salió con un remito.
// - Remitos y recibos libres: borradores y firmados. Cargar equipos / Sensores y módulos: ingreso manual, bajas y movimientos.
// Los materiales NO se cuentan. Ver docs-chimichanga.md tema 65.
type Vista = 'deposito' | 'laboratorio' | 'afuera' | 'traspasos' | 'equipos' | 'cantidad';

const VISTAS: [Vista, string][] = [
  ['deposito', 'Depósito'],
  ['laboratorio', 'Laboratorio'],
  ['afuera', 'Con técnicos y clientes'],
  ['traspasos', 'Remitos libres y recibos'],
  ['equipos', 'Cargar equipos'],
  ['cantidad', 'Sensores y módulos (carga)'],
];

export function VistaStock() {
  const { usuario } = useAuth();
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';
  const [vista, setVista] = useState<Vista>('deposito');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {VISTAS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setVista(id)}
            className={`rounded-full px-4 py-2 text-sm font-bold transition ${vista === id ? 'bg-primary-600 text-white' : 'bg-surface text-muted shadow-soft-sm hover:text-text'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {vista === 'deposito' && <StockDeposito />}
      {vista === 'laboratorio' && <StockLaboratorio />}
      {vista === 'afuera' && <StockAfuera />}
      {vista === 'traspasos' && <Traspasos puedeEditar={puedeEditar} />}
      {vista === 'equipos' && <StockEquipos />}
      {vista === 'cantidad' && <StockCantidad />}
    </div>
  );
}
