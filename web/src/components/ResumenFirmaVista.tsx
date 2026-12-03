'use client';

import { useState } from 'react';

// Lo que lee el cliente antes de firmar por link: el resumen que armó la PWA del técnico (mismo contenido que la conformidad en PDF, sin las
// fotos: solo se cuenta cuántas hay). Es solo la vista; los datos vienen tal cual en el pedido de firma (api/src/models/FirmaConformidad.ts).
type SiNo = 'SI' | 'NO' | null | undefined;
interface Fila {
  etiqueta: string;
  valor: string;
}
interface ItemChecklist {
  etiqueta: string;
  grupo?: string;
  pre: SiNo;
  post: SiNo;
  detallePre?: string;
  detallePost?: string;
  conNovedad: boolean;
}
export interface ResumenFirma {
  fase: 'pre' | 'post';
  etiquetas?: string[];
  unidad?: Fila[];
  checklist?: {
    noRealizado: { titulo: string; texto: string; detalle?: string } | null;
    items: ItemChecklist[];
    conteo: { total: number; sinNovedad: number; conNovedad: number };
  };
  equipo?: { titulo: string; filas: Fila[] }[];
  observaciones?: { titulo: string; texto: string }[];
  fotos?: { titulo: string; total: number; miniaturas?: string[]; sinFoto: string[] }[];
}

// Solo se muestran fotos chicas en data URL (JPEG/PNG) o con link https: nada más entra a un <img>.
const esFotoValida = (m: string) => m.startsWith('data:image/jpeg;base64,') || m.startsWith('data:image/png;base64,') || m.startsWith('https://');

const Chip = ({ tono, children }: { tono: 'ok' | 'mal' | 'neutro'; children: React.ReactNode }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11.5px] font-bold ${tono === 'ok' ? 'bg-success-50 text-success-700' : tono === 'mal' ? 'bg-danger-50 text-danger-700' : 'bg-neutral-100 text-muted'}`}>
    {children}
  </span>
);

const Valor = ({ v, etiqueta }: { v: SiNo; etiqueta?: string }) => (
  <span className="inline-flex items-center gap-1">
    {etiqueta && <span className="text-[9.5px] font-bold uppercase tracking-wide text-muted">{etiqueta}</span>}
    <span className={`min-w-[30px] rounded-full px-2 py-0.5 text-center text-[11px] font-bold ${v === 'SI' ? 'bg-success-50 text-success-700' : v === 'NO' ? 'bg-danger-50 text-danger-700' : 'bg-neutral-100 text-muted'}`}>
      {v === 'SI' ? 'Sí' : v === 'NO' ? 'No' : '—'}
    </span>
  </span>
);

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-4 w-1 flex-none rounded-full bg-primary-600" aria-hidden />
        <h3 className="text-[13.5px] font-extrabold">{titulo}</h3>
      </div>
      {children}
    </section>
  );
}

function Items({ items, esPost, soloNovedades }: { items: ItemChecklist[]; esPost: boolean; soloNovedades: boolean }) {
  const lista = soloNovedades ? (items ?? []).filter((i) => i.conNovedad) : (items ?? []);
  // Grupo vigente antes de este ítem: el del último ítem anterior que tenga grupo (sin variables que cambien durante el render).
  const grupoPrevio = (k: number): string => {
    for (let j = k - 1; j >= 0; j--) if (lista[j].grupo) return lista[j].grupo as string;
    return '';
  };
  return (
    <div className="overflow-hidden rounded-md border border-neutral-200">
      {lista.map((i, k) => {
        const grupo = !soloNovedades && i.grupo && i.grupo !== grupoPrevio(k) ? i.grupo : '';
        return (
          <div key={k}>
            {grupo && <div className="bg-neutral-100 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-muted">{grupo}</div>}
            <div className="flex items-start gap-3 border-t border-neutral-200 px-3 py-2 text-[12.5px] first:border-t-0">
              <div className="min-w-0 flex-1">
                <div className={i.conNovedad ? 'font-bold' : ''}>{i.etiqueta}</div>
                {i.detallePre && <div className="mt-0.5 text-[11.5px] text-muted">PRE: {i.detallePre}</div>}
                {esPost && i.detallePost && <div className="mt-0.5 text-[11.5px] text-muted">POST: {i.detallePost}</div>}
              </div>
              <div className="flex flex-none flex-col items-end gap-1">
                <Valor v={i.pre} etiqueta={esPost ? 'PRE' : undefined} />
                {esPost && <Valor v={i.post} etiqueta="POST" />}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ResumenFirmaVista({ resumen }: { resumen: ResumenFirma }) {
  const [completa, setCompleta] = useState(false);
  const esPost = resumen.fase === 'post';
  const c = resumen.checklist;
  const conteo = c?.conteo ?? { total: 0, sinNovedad: 0, conNovedad: 0 };
  return (
    <div>
      {resumen.etiquetas && resumen.etiquetas.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {resumen.etiquetas.map((e) => (
            <Chip key={e} tono="neutro">
              {e}
            </Chip>
          ))}
        </div>
      )}

      {resumen.unidad && resumen.unidad.length > 0 && (
        <Seccion titulo="La unidad">
          <div className="overflow-hidden rounded-md border border-neutral-200">
            {resumen.unidad.map((f) => (
              <div key={f.etiqueta} className="flex gap-3 border-t border-neutral-200 px-3 py-2 text-[12.5px] first:border-t-0">
                <div className="min-w-0 flex-1 text-muted">{f.etiqueta}</div>
                <div className="max-w-[60%] break-words text-right font-bold">{f.valor}</div>
              </div>
            ))}
          </div>
        </Seccion>
      )}

      {c && (
        <Seccion titulo={esPost ? 'Revisión de la unidad (antes y después)' : 'Cómo se encontró la unidad'}>
          {c.noRealizado ? (
            <div className="rounded-md border-l-4 border-warning-600 bg-warning-50 px-3 py-2.5 text-[12.5px]">
              <div className="font-extrabold text-warning-700">{c.noRealizado.titulo}</div>
              <div className="mt-0.5">{c.noRealizado.texto}</div>
              {c.noRealizado.detalle && <div className="mt-1 font-semibold">{c.noRealizado.detalle}</div>}
            </div>
          ) : conteo.total === 0 ? (
            <div className="text-[12px] text-muted">No hay controles para mostrar.</div>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <Chip tono="ok">{conteo.sinNovedad} sin novedad</Chip>
                {conteo.conNovedad > 0 && <Chip tono="mal">{conteo.conNovedad} con novedad</Chip>}
              </div>
              {conteo.conNovedad > 0 && !completa && <Items items={c.items ?? []} esPost={esPost} soloNovedades />}
              {completa && <Items items={c.items ?? []} esPost={esPost} soloNovedades={false} />}
              <button type="button" onClick={() => setCompleta((x) => !x)} className="mt-2.5 w-full rounded-md border border-neutral-300 py-2 text-[12px] font-bold text-primary-600">
                {completa ? 'Ocultar los controles' : `Ver los ${conteo.total} controles`}
              </button>
            </>
          )}
        </Seccion>
      )}

      {esPost &&
        (resumen.equipo ?? []).map((t) => (
          <Seccion key={t.titulo} titulo={t.titulo}>
            <div className="overflow-hidden rounded-md border border-neutral-200">
              {(t.filas ?? []).map((f) => (
                <div key={f.etiqueta} className="flex gap-3 border-t border-neutral-200 px-3 py-2 text-[12.5px] first:border-t-0">
                  <div className="min-w-0 flex-1 text-muted">{f.etiqueta}</div>
                  <div className="max-w-[60%] break-words text-right font-bold">{f.valor}</div>
                </div>
              ))}
            </div>
          </Seccion>
        ))}

      {(resumen.observaciones ?? []).map((o) => (
        <Seccion key={o.titulo} titulo={o.titulo}>
          <div className="whitespace-pre-wrap rounded-md border-l-4 border-primary-300 bg-neutral-100 px-3 py-2.5 text-[12.5px] leading-snug">{o.texto}</div>
        </Seccion>
      ))}

      {(resumen.fotos ?? []).filter((f) => f.total > 0 || (f.sinFoto ?? []).length > 0).length > 0 && (
        <Seccion titulo="Fotos">
          {(resumen.fotos ?? []).map((f) => (
            <div key={f.titulo} className="mb-1.5 text-[12.5px]">
              <strong>{f.titulo}:</strong> {f.total} {f.total === 1 ? 'foto' : 'fotos'}
              {(f.miniaturas ?? []).filter((m) => esFotoValida(m)).length > 0 && (
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {(f.miniaturas ?? [])
                    .filter((m) => esFotoValida(m))
                    .map((m, i) => (
                      <a key={i} href={m} target="_blank" rel="noreferrer" className="aspect-square overflow-hidden rounded-md border border-line bg-neutral-100">
                        {/* eslint-disable-next-line @next/next/no-img-element -- miniaturas chicas que vienen en el pedido de firma */}
                        <img src={m} alt="" className="h-full w-full object-cover" />
                      </a>
                    ))}
                </div>
              )}
              {(f.sinFoto ?? []).map((m, i) => (
                <div key={i} className="mt-1 rounded-md bg-neutral-100 px-3 py-1.5 text-[11.5px] text-muted">
                  Sin foto: {m}
                </div>
              ))}
            </div>
          ))}
          <div className="text-[11.5px] text-muted">Son miniaturas: las fotos completas quedan en la conformidad que vas a recibir.</div>
        </Seccion>
      )}
    </div>
  );
}
