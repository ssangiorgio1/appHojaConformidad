'use client';

import { useState } from 'react';
import { Remitos } from './Remitos';
import { VistaPreparacion } from './VistaPreparacion';
import { VistaStock } from './VistaStock';

// Depósito: lo coordinado para preparar a cada técnico (Preparación) y el stock real (Stock: equipos copiados de BO3 y sensores, módulos y
// materiales cargados a mano). Ver docs-chimichanga.md temas 59 y 62.
type Vista = 'preparacion' | 'remitos' | 'stock';

const VISTAS: [Vista, string][] = [
  ['preparacion', 'Preparación'],
  ['remitos', 'Remitos'],
  ['stock', 'Stock'],
];

export default function DepositoPage() {
  const [vista, setVista] = useState<Vista>('preparacion');

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="text-xl font-extrabold lg:text-2xl">Depósito</div>
        <div className="mt-0.5 text-sm font-semibold text-muted">
          Lo coordinado para preparar a cada técnico y el stock del depósito. Los equipos se llevan por número de serie; sensores, módulos y materiales por cantidad.
        </div>
      </div>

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

      {vista === 'preparacion' && <VistaPreparacion />}
      {vista === 'remitos' && <Remitos />}
      {vista === 'stock' && <VistaStock />}
    </div>
  );
}
