# Ubicación al salir y al llegar (plan, 2026-11-19, sin código)

Pedido del usuario: guardar las coordenadas al tocar "Salir hacia destino" y "Llegué" (y evaluar "Finalizar visita"), y
mostrarlas como dirección para saber de dónde salió y a dónde llegó exactamente el técnico. **Decidido dejarlo planeado, no
implementarlo todavía.**

## Decisiones tomadas
- **El botón sigue igual:** si no hay permiso de ubicación o no hay GPS, la acción sale igual, marcada "sin ubicación". Nunca se
  bloquea ni se exige activar la ubicación.
- **Dónde se ve:** solo en el panel, en el reporte de técnicos (`web/src/app/(dashboard)/reportes/tecnicos/page.tsx`) y en
  visitas abiertas (`web/src/app/(dashboard)/visitas-abiertas/page.tsx`). No en la hoja de conformidad.

## Lo que ya existe
- **PWA:** las acciones de viaje pasan por `queueViajeAction` / `flushViajeQueue` (`src/sync/viajeQueue.ts`, cola en IndexedDB,
  `ViajeQueueAction` en `src/db/database.ts`) y se mandan con `ocurrioAt` (hora del toque) aunque no haya señal.
- **API:** `VisitaNotificacion` guarda `enCaminoAt` y `enSitioAt` (solo hora). `PATCH /api/visitas/:tareaOdooId/estado` y
  `/finalizar`.
- **Coordenadas → dirección:** `geocodificarInverso(lat, lng)` en `api/src/services/ubicacion.service.ts` (Nominatim de
  OpenStreetMap, gratis, cola de 1 pedido por segundo, ya identificado con user-agent). Devuelve calle, barrio, ciudad y provincia.

## Plan
1. **PWA:** al tocar el botón, `navigator.geolocation.getCurrentPosition` con alta precisión, espera máxima ~8 s y
   `maximumAge` ~60 s. Un solo punto por toque (no es seguimiento). Lat, lng y precisión viajan en la acción de la cola, junto
   con `ocurrioAt`. Sin permiso o sin respuesta: `{ sinUbicacion: 'permiso' | 'sin_gps' }`.
2. **API:** campos nuevos en `VisitaNotificacion`: `enCaminoUbicacion`, `enSitioUbicacion` (y `finalizadaUbicacion` si se
   decide) con `{ lat, lng, precision, direccion, sinUbicacion }`. La dirección se resuelve después de guardar (no demora la
   respuesta al técnico). Opcional en el schema: la PWA vieja sigue funcionando.
3. **Panel:** "Salió 09:12 · Av. San Martín 1234, Godoy Cruz (ver mapa)", "Llegó 10:05 · … (ver mapa)", con la precisión si
   es mala (> 100 m) y "sin ubicación" cuando no hubo.
4. **Deploy:** API primero, después panel y PWA.

## Evaluación pendiente 1: distancia al destino ("Llegué" lejos del cliente)
- **Contra qué comparar:**
  - **Posición del vehículo** (lo más preciso cuando el equipo reporta): en desinstalación e intervención el equipo de la
    unidad tiene GPS; su última posición ya se lee de VisionBLO (`ultimaPosicion` en `api/src/services/equipoEstado.service.ts`).
    Ojo: el vehículo puede haberse movido o el equipo no reportar (justamente por eso se lo va a ver).
  - **Ubicación de la tarea de Odoo:** cuando es un link de Maps ya se resuelve a coordenadas (`resolverUbicacion`). Cuando es
    solo una dirección escrita habría que geocodificarla al revés (dirección → coordenadas), menos preciso.
  - **Instalación:** no hay equipo todavía; solo la ubicación de la tarea.
- **Umbral sugerido:** 500 m, solo como marca en el panel (nunca bloquea). Tener en cuenta la precisión del GPS (bajo techo
  puede ser 100 m o más) y los lotes (varias unidades en el mismo lugar: una sola llegada).
- **Decidir:** contra qué se compara en cada tipo de servicio, el umbral y si se muestra solo la distancia o también una alerta.

## Evaluación pendiente 2: ubicación al "Finalizar visita"
- **A favor:** mismo mecanismo, casi sin costo extra. Muestra si el técnico cerró la visita en el lugar o ya yéndose / desde otro
  lado (útil para los tiempos de la liquidación).
- **En contra:** muchas veces se toca "Finalizar" ya manejando hacia la próxima, así que una distancia grande no siempre es un
  problema. Mostrarla sin alarma.
- **Recomendación:** guardarla (sin alerta) y decidir más adelante si se usa.
