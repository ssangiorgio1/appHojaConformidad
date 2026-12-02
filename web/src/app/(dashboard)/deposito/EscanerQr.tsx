'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { getNumeroEquipoPorImei } from '@/lib/api';

// Escáner de QR de equipos con la cámara, como el de la PWA pero CONTINUO: queda abierto y va sumando cada equipo que lee (no se cierra en el
// primero), para cargar varios seguidos. El QR de la etiqueta trae "N° de equipo;IMEI" (el N° de equipo es la serie); si trae solo el IMEI
// (15 dígitos) se le pregunta a la API cuál es el N° de equipo.
const QR_FORMAT = /^(\d+)[;:](\d+)$/;
const QR_SOLO_IMEI = /^\d{15}$/;
// Mismo QR en el cuadro: no se vuelve a tomar hasta pasado este tiempo.
const REPETIDO_MS = 3000;

function pitido() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    o.frequency.value = 880;
    o.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.08);
    setTimeout(() => void ctx.close(), 200);
  } catch {
    // sin audio: no pasa nada
  }
  navigator.vibrate?.(60);
}

export function EscanerQr({ onSerie, onCerrar }: { onSerie: (serie: string) => void; onCerrar: () => void }) {
  const { getIdToken } = useAuth();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [listo, setListo] = useState(false);
  const [errorCamara, setErrorCamara] = useState<string | null>(null);
  const [leidas, setLeidas] = useState<string[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  // Referencias para que el ciclo de lectura no dependa de re-renders.
  const onSerieRef = useRef(onSerie);
  const ultimo = useRef<{ texto: string; at: number }>({ texto: '', at: 0 });
  const resolviendo = useRef(false);
  useEffect(() => {
    onSerieRef.current = onSerie;
  });

  useEffect(() => {
    let cancelado = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setErrorCamara('Este navegador no permite usar la cámara.');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (cancelado) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const n = (err as { name?: string })?.name;
        setErrorCamara(n === 'NotAllowedError' ? 'Permiso de cámara denegado. Habilitalo en el navegador.' : 'No se pudo abrir la cámara.');
      }
    })();
    return () => {
      cancelado = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!listo) return;
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    let raf = 0;
    let activo = true;

    function agregar(serie: string) {
      setLeidas((l) => (l.includes(serie) ? l : [serie, ...l]));
      onSerieRef.current(serie);
      pitido();
    }

    function tick() {
      if (!activo) return;
      if (video && video.readyState === video.HAVE_ENOUGH_DATA && !resolviendo.current) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx!.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx!.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height);
        const texto = code?.data.trim();
        const ahora = Date.now();
        if (texto && !(texto === ultimo.current.texto && ahora - ultimo.current.at < REPETIDO_MS)) {
          ultimo.current = { texto, at: ahora };
          const m = QR_FORMAT.exec(texto);
          if (m) {
            setAviso(null);
            agregar(m[1]);
          } else if (QR_SOLO_IMEI.test(texto)) {
            resolviendo.current = true;
            setAviso('Buscando el N° de equipo…');
            void (async () => {
              try {
                const n = await getNumeroEquipoPorImei(await getIdToken(), texto);
                if (n) {
                  setAviso(null);
                  agregar(n);
                } else setAviso(`El IMEI ${texto} no tiene N° de equipo: cargalo a mano.`);
              } catch {
                setAviso('No se pudo buscar el N° de equipo de ese IMEI.');
              } finally {
                resolviendo.current = false;
              }
            })();
          } else {
            setAviso('Ese QR no es de un equipo (N° de equipo;IMEI).');
          }
        }
      }
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => {
      activo = false;
      cancelAnimationFrame(raf);
    };
  }, [listo, getIdToken]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90">
      <div className="px-4 py-3 text-center text-sm font-semibold text-white/90">Apuntá al QR de cada equipo: se van sumando solos. Cuando termines, tocá Listo.</div>
      {errorCamara ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-white">
          <p className="max-w-sm text-sm">{errorCamara}</p>
          <Button onClick={onCerrar}>Cerrar</Button>
        </div>
      ) : (
        <>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setListo(true)} className="h-full w-full object-contain" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-56 w-56 rounded-lg border-4 border-white/70" />
            </div>
            {aviso && <div className="absolute bottom-4 left-0 right-0 px-6 text-center text-xs font-semibold text-white">{aviso}</div>}
          </div>
          <div className="flex max-h-40 flex-col gap-2 overflow-y-auto bg-black px-4 py-3">
            <div className="text-[12px] font-bold text-white/80">Leídos en esta sesión: {leidas.length}</div>
            <div className="flex flex-wrap gap-1.5">
              {leidas.map((s) => (
                <span key={s} className="rounded-full bg-white/15 px-2.5 py-0.5 font-mono text-[12px] font-bold text-white">
                  {s}
                </span>
              ))}
            </div>
          </div>
          <div className="flex justify-center bg-black px-4 pb-4">
            <Button onClick={onCerrar} className="px-8">
              Listo
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
