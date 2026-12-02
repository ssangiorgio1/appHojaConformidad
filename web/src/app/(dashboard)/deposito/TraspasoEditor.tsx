'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/Icons';
import { actualizarTraspaso, ApiError, crearTraspaso, getTecnicosDeposito, pedirFirmaTraspaso } from '@/lib/api';
import { TIPO_CONTRAPARTE_LABEL, type CargaPreparacion, type ContraparteTraspaso, type TecnicoDeposito, type TipoTraspaso, type Traspaso } from '@/lib/types';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { FirmaRemitoModal } from './FirmaRemitoModal';
import { cargaVacia, seriesRepetidas } from './preparacionCarga';
import { RemitoLista } from './VistaPreparacion';

// Remito libre (el depósito entrega a un técnico, un cliente que retira o el laboratorio) o recibo (el depósito recibe devuelto). Se arma como un
// borrador, con el mismo buscador y escáner del remito de Preparación; "Guardar y pedir firma" genera el link/QR para que la contraparte firme.
// Firmado queda cerrado y recién ahí se mueve el stock.
const input = 'rounded-md border border-neutral-300 bg-white px-3 py-2 text-[13px] font-semibold text-text outline-none focus:border-primary-400';
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const SIN_SERIES_DE_OTROS = new Map<string, { clave: string; etiqueta: string }>();

export function TraspasoEditor({ tipo, inicial, onClose, onCambio }: { tipo: TipoTraspaso; inicial?: Traspaso | null; onClose: () => void; onCambio: () => void }) {
  useBodyScrollLock(true);
  const { getIdToken, usuario } = useAuth();
  const esRemito = tipo === 'remito';
  const [tecnicos, setTecnicos] = useState<TecnicoDeposito[]>([]);
  const [tipoContra, setTipoContra] = useState<ContraparteTraspaso['tipo']>(inicial?.contraparte.tipo ?? 'tecnico');
  const [tecnicoId, setTecnicoId] = useState<string>(inicial?.contraparte.tecnicoOdooId ? String(inicial.contraparte.tecnicoOdooId) : '');
  const [nombre, setNombre] = useState(inicial && inicial.contraparte.tipo !== 'tecnico' ? inicial.contraparte.nombre : '');
  const [destino, setDestino] = useState<'deposito' | 'laboratorio'>(inicial?.destinoEquipos ?? 'deposito');
  const [carga, setCarga] = useState<CargaPreparacion>(inicial?.carga ?? cargaVacia());
  const [notas, setNotas] = useState(inicial?.notas ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  // Id del borrador (el que ya tenía, o el que se creó al guardar): sirve para pedir la firma.
  const [id, setId] = useState<string | null>(inicial?.id ?? null);
  const [firmando, setFirmando] = useState<string | null>(null);

  useEffect(() => {
    getIdToken()
      .then((t) => getTecnicosDeposito(t))
      .then((r) => setTecnicos(r.tecnicos))
      .catch(() => setTecnicos([]));
  }, [getIdToken]);

  const repetidas = useMemo(() => seriesRepetidas(carga), [carga]);
  const nombreContraparte = tipoContra === 'tecnico' ? (tecnicos.find((t) => String(t.odooId) === tecnicoId)?.nombre ?? inicial?.contraparte.nombre ?? '') : nombre.trim();
  const hayAlgo = carga.items.length > 0 || carga.materiales.length > 0;
  const puede = !!nombreContraparte && hayAlgo && repetidas.length === 0 && !guardando;

  async function guardar(): Promise<string | null> {
    setError('');
    setGuardando(true);
    try {
      const body = {
        contraparte: { tipo: tipoContra, ...(tipoContra === 'tecnico' ? { tecnicoOdooId: Number(tecnicoId) } : {}), nombre: nombreContraparte },
        destinoEquipos: esRemito ? ('deposito' as const) : destino,
        carga: { ...carga, sinCarga: false },
        notas: notas.trim(),
      };
      const token = await getIdToken();
      let idFinal = id;
      if (idFinal) await actualizarTraspaso(token, idFinal, body);
      else idFinal = (await crearTraspaso(token, tipo, body)).id;
      setId(idFinal);
      onCambio();
      return idFinal;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar.');
      return null;
    } finally {
      setGuardando(false);
    }
  }

  async function guardarYPedirFirma() {
    const idGuardado = await guardar();
    if (idGuardado) setFirmando(idGuardado);
  }

  const titulo = esRemito ? 'Transferir (remito)' : 'Recibir devolución (recibo)';

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 p-4" onClick={onClose}>
      <div className="my-6 flex w-full max-w-4xl flex-col gap-4 rounded-2xl bg-bg p-5 shadow-soft-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-extrabold">{titulo}{inicial ? ' · borrador' : ''}</div>
            <div className="text-[12.5px] font-semibold text-muted">
              {esRemito
                ? 'Lo que sale del depósito. Lo firma quien recibe desde su celular y recién ahí se descuenta del stock.'
                : 'Lo que vuelve al depósito. Lo firma quien lo entrega desde su celular y recién ahí se suma al stock.'}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 text-muted hover:bg-neutral-100">
            <IconX size={18} />
          </button>
        </div>

        <div className="grid gap-3 rounded-lg bg-white p-4 shadow-soft-sm sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
            {esRemito ? 'Se entrega a' : 'Se recibe de'}
            <select className={input} value={tipoContra} onChange={(e) => setTipoContra(e.target.value as ContraparteTraspaso['tipo'])}>
              {(Object.keys(TIPO_CONTRAPARTE_LABEL) as ContraparteTraspaso['tipo'][]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_CONTRAPARTE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          {tipoContra === 'tecnico' ? (
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              Técnico
              <select className={input} value={tecnicoId} onChange={(e) => setTecnicoId(e.target.value)}>
                <option value="">Elegí el técnico…</option>
                {tecnicos.map((t) => (
                  <option key={t.odooId} value={t.odooId}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              {tipoContra === 'cliente' ? 'Cliente (nombre o empresa)' : 'Persona del laboratorio'}
              <input className={input} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder={tipoContra === 'cliente' ? 'Ej. Transportes SA' : 'Ej. Laboratorio'} />
            </label>
          )}
          {!esRemito && (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="text-[12px] font-bold text-muted">Los equipos con N° de serie van a</div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['deposito', 'Depósito'],
                    ['laboratorio', 'Laboratorio (a revisar)'],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" onClick={() => setDestino(v)} className={`rounded-md px-3 py-2 text-[13px] font-bold ${destino === v ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-muted'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="text-[11.5px] font-semibold text-muted">Los sensores y módulos suman siempre al depósito. Los materiales no se cuentan.</div>
            </div>
          )}
        </div>

        <div className="rounded-lg bg-white p-4 shadow-soft-sm">
          <RemitoLista
            d={{ fecha: hoy(), tecnicoId: null, tecnico: nombreContraparte || '—' }}
            carga={carga}
            editable
            entrega={usuario?.nombre || usuario?.email || ''}
            encabezado={false}
            seriesDeOtros={SIN_SERIES_DE_OTROS}
            onCambiar={setCarga}
          />
          {repetidas.length > 0 && <div className="mt-2 text-[12px] font-bold text-danger-700">Hay N° de serie repetidos: corregilos para poder guardar.</div>}
        </div>

        <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
          Notas (opcional)
          <textarea className={`${input} min-h-[60px]`} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} placeholder={esRemito ? 'Ej. retira en mostrador' : 'Ej. falla de encendido, viene de la unidad AB 123 CD'} />
        </label>

        {error && <div className="rounded-md bg-danger-50 p-3 text-[13px] font-semibold text-danger-700">{error}</div>}

        <div className="sticky bottom-2 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 shadow-soft-sm">
          <Button variant="ghost" className="border border-neutral-300 px-4 py-1.5 text-xs" onClick={onClose} disabled={guardando}>
            Cerrar
          </Button>
          <Button variant="ghost" className="border border-neutral-300 px-4 py-1.5 text-xs" disabled={!puede} onClick={() => void guardar().then((r) => r && onClose())}>
            {guardando ? 'Guardando…' : 'Guardar borrador'}
          </Button>
          <Button className="px-4 py-1.5 text-xs" disabled={!puede} onClick={guardarYPedirFirma}>
            Guardar y pedir firma
          </Button>
        </div>
      </div>

      {firmando && (
        <FirmaRemitoModal
          titulo={esRemito ? 'Firma de quien recibe' : 'Firma de quien entrega'}
          pedir={async () => pedirFirmaTraspaso(await getIdToken(), firmando)}
          mensaje={(link) => (esRemito ? `Hola, firmá la recepción de lo que se te entrega en el depósito: ${link}` : `Hola, firmá lo que entregás al depósito: ${link}`)}
          onClose={() => {
            setFirmando(null);
            onClose();
          }}
          onFirmado={onCambio}
        />
      )}
    </div>
  );
}
