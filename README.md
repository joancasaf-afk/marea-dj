# MAREA · cabina DJ en el navegador

Aplicación web para mezclar música en directo desde un ordenador: dos decks, mezclador central con EQ, filtros y efectos, biblioteca local con listas, sincronización, loops, hot cues, atajos de teclado y MIDI. Las canciones **nunca salen de tu ordenador**: se guardan en el almacenamiento del navegador (IndexedDB).

No tiene dependencias externas. No hace falta `npm install`.

## Instalar e iniciar

Requisitos: un navegador de escritorio reciente (Chrome o Edge recomendados; Firefox y Safari también) y **Node.js 16+** *o* **Python 3**.

```bash
cd marea-dj
node server.js          # → http://localhost:5173
# alternativa sin Node:
python3 -m http.server 5173
```

Abre **http://localhost:5173** en el navegador. No funciona abriendo `index.html` con doble clic: los navegadores bloquean el motor de audio (AudioWorklet) si la página se abre desde `file://`.

## Uso rápido

1. **Añade música**: «+ Añadir archivos» o arrastra canciones a la biblioteca. Se analizan BPM, tono y forma de onda en segundo plano. ¿No tienes música a mano? Pulsa **✦ Pistas demo**: genera dos pistas originales (122 y 126 BPM) en tu navegador.
2. **Carga** una pista: botón **A**/**B** de la fila, doble clic, o arrástrala hasta un deck.
3. **Reproduce** con ▶. **CUE**: en pausa marca el punto de inicio (y lo preescucha mientras lo mantienes pulsado); reproduciendo, vuelve a él y pausa.
4. **Mezcla**: con A sonando y B cargada, pulsa **SYNC** en B y luego ▶: entrará a tiempo. Baja los graves de B, mueve el crossfader hacia B e intercambia los graves.
5. La primera vez aparece una guía. El botón **🎓 Práctica** abre un ejercicio paso a paso que detecta tus acciones.

Pasa el ratón sobre cualquier control para ver qué hace y su atajo. Doble clic en un knob o fader lo devuelve a su posición inicial; **Mayús** al arrastrar da ajuste fino.

### Atajos de teclado (configurables en ⚙ Ajustes → Teclado)

| Acción | Deck A | Deck B |
|---|---|---|
| Reproducir / pausa | X | M |
| CUE | Z | N |
| SYNC | S | K |
| Hot cues 1–4 | 1 2 3 4 | 7 8 9 0 |
| Loop 4 beats / salir | Q / W | O / P |
| Beat jump ◀ ▶ | A / D | J / L |
| Cargar pista seleccionada | [ | ] |
| Crossfader | ← → (↓ = centro) | |
| Deshacer / rehacer ajuste de pista | Ctrl/⌘+Z · Ctrl/⌘+Mayús+Z | |

## 📖 Manual dentro de la app
Botón **📖 Manual** (arriba), tecla **?** o los botones **?** de cada zona: explica para qué sirve cada control, técnicas de mezcla paso a paso, glosario de DJ, atajos y solución de problemas, con buscador.

## Funciones profesionales
- **⏺ Grabar** la sesión (todo lo que sale por el master); la grabación entra en la biblioteca y se descarga.
- **Loop roll con slip** (botón ROLL en los pads): repite 1/16–8 beats mientras mantienes y, al soltar, la canción sigue donde estaría.
- **FRENO** de vinilo.
- Columna **Encaje** (★) en la biblioteca: qué canciones encajan mejor con la que suena.
- **📁 Añadir carpeta** de golpe.
- **🕘 Historial** de pinchadas (canciones que sonaron 30 s o más al público), copiable y guardable como lista.
- Aviso antes de cerrar la página si hay música sonando o grabando.

## Novedades: Auto DJ y Estudio

### 🎧 Sesiones DJ (tu playlist de DJ con transiciones)
1. En **Colección**, marca con ☐ las canciones que quieras (o la casilla de la cabecera para marcar todas).
2. Pulsa **🎧 Crear sesión DJ**.
3. La app **ordena** las canciones para que cada una encaje con la siguiente (tempo cercano y tonos compatibles; la primera que marcaste abre la sesión) y **planifica cada transición** de antemano: dónde sale una y entra la otra (en inicio de frase), técnica (cambio de graves, filtro, eco o fundido), compases y ajuste de tempo.
4. Cada transición lleva una **nota de 1 a 5 ★** con el motivo, y puedes cambiar su estilo o duración. También puedes reordenar, quitar canciones o elegir cuánto suena cada una.
5. **▶ Pinchar sesión** la pincha en directo con el Auto DJ, tal como está planificada. **⇪ Exportar mezcla continua** crea un único archivo WAV con toda la sesión mezclada (se añade a la biblioteca y se puede descargar).

Las sesiones se guardan y aparecen en **🎧 Sesiones DJ**.

### 🎛 Auto DJ (te hace la faena de DJ)
En la biblioteca, pulsa **🎛 Auto DJ**. Suelta tus canciones en la zona de la cola (o usa «＋ → Cola Auto DJ» en la colección) y pulsa **▶ Iniciar Auto DJ**.

- Elige el **punto de mezcla** al inicio de una frase de 8 compases, lo más tarde posible antes del final, y el **punto de entrada** en el primer compás con sonido de la siguiente.
- **Iguala el tempo** (también a medio o doble tempo) y arranca la pista entrante con precisión de muestra en el hilo de audio; el bloqueo de fase la mantiene alineada.
- Estilo automático: **mezcla larga con cambio de graves** si encajan; **filtros** y mezcla corta si los tonos chocan; **salida con eco** si los tempos están a más de un 8 %; **fundido** si no hay BPM fiable.
- Mueve los mismos controles que un DJ (crossfader, EQ, filtro, eco): puedes verlo en pantalla. Si tocas un control durante una mezcla, el Auto DJ se aparta y te deja el mando.
- **Cada canción**: elige cuánto suena cada tema antes de mezclar (45 s, 1 min, 1:30, 2 min, 3 min o entera). Por defecto 1:30, como en un set de reguetón.
- Si inicias mientras las canciones aún se analizan, espera al análisis (BPM, compases y tono) antes de planificar la mezcla.
- Opción **📯 Bocina en cada mezcla**.
- Tras cada mezcla, la canción nueva vuelve poco a poco a su tempo original (opcional). Orden inteligente por tempo y tono, «Mezclar ya» y «Saltar siguiente».
- **Lista de transiciones**: cada mezcla se anota (hora, canciones, estilo, compases, BPM, % de tempo, tonos y compatibilidad, puntos de salida/entrada). Puedes copiarla, descargarla en CSV o guardarla como lista de reproducción.

### 🎹 Estudio (crear canciones desde cero)
Pestaña **Estudio** arriba. Funciona como un Ableton sencillo:

- **Bases listas** de Reguetón (dembow), Perreo, Reguetón romántico, Dembow dominicano, House, Techno, Hip hop, Trap, Pop, Disco/Funk, Drum & Bass y Lo-fi: tempo, batería, bajo, acordes, melodía, escenas y arreglo. Opción **Solo ritmo**, o «Poner solo su ritmo» en la canción actual.
- **Sesión**: 5 pistas (Batería, Bajo, Acordes, Melodía, Efectos) × 8 escenas. Lanza escenas o clips sueltos; entran a tiempo en el siguiente compás. Mute, solo, volumen y parar por pista.
- **Editor**: secuenciador de 16 pasos por compás para la batería (6 sonidos, 3 intensidades) y **piano roll** para el resto, con las notas de la escala resaltadas y modo «Poner acordes».
- **Sonidos** sintetizados (sin muestras): 4 kits de batería con 18 sonidos (bombo, caja, palmas, charles, charles abierto, percusión, aro, timbal agudo y grave, güiro, shaker/maracas, clave, cencerro, bongó, conga, tom, chasquido y platillo); 19 instrumentos (sierra, cuadrada, senoidal, bajo 808, bajo reese, pluck, pad, supersaw, piano, piano eléctrico, guitarra, metales, órgano, cuerdas, marimba, flauta, campana, ácido y voz cortada) con brillo, resonancia, envolventes y glide; y 12 efectos de DJ (bocina, sirena, «¡Ey!», subida, impacto, bajada, platillo al revés, caída de sub, láser, rebobinado, scratch y barrido).
- Tempo, swing, tonalidad (traspone todas las notas), deshacer/rehacer (Ctrl+Z) y guardado automático.
- **Arreglo** y **exportación**: encadena escenas y pulsa «Exportar a la biblioteca». La canción se convierte en WAV, entra en tu biblioteca con su BPM exacto y puedes pincharla o pasarla al Auto DJ. «⇩ WAV» la descarga.

### 🔊 Botonera (Cabina)
Debajo del mezclador: los 12 efectos de DJ para dispararlos en directo por el master, con volumen propio. Atajos por defecto: **H** bocina, **G** sirena, **E** «¡Ey!» (configurables y asignables a MIDI).

## Funciones

**Decks**: carga de archivos locales; reproducir, pausar, detener, volver al inicio; tempo con rangos ±8/16/50 %, ajuste fino ±0,02 % y pitch bend; **key lock** (mantener tono); forma de onda general (clic/arrastre para saltar) y ampliada con cuadrícula de beats (arrastrar = buscar en pausa / empujar el tempo reproduciendo; rueda = zoom); BPM, tiempo transcurrido y restante, compás, tono (con su código de rueda armónica, y el tono resultante si cambias el tempo sin key lock); corrección manual de BPM (escribir, ×2, ÷2, TAP), mover la cuadrícula y «Beat 1 aquí», con deshacer/rehacer; SYNC con bloqueo de fase; 8 hot cues (Mayús+clic o clic derecho para borrar); loops de 1, 2, 4, 8 y 16 beats, IN/OUT manual, reloop/exit, ½ y ×2; beat jump de 1 beat a 8 compases (también desplaza el loop activo); cuantización; indicadores de pista cargada, reproducción, SYNC/maestro, aviso de final de pista y CLIP.

**Mezclador**: ganancia, EQ de 3 bandas con corte total, filtro paso bajo/alto por canal, faders de canal, crossfader con curvas Suave/Lineal/Corte, medidores estéreo por canal y master con CLIP, volumen master y limitador de seguridad, ganancia automática por sonoridad. Botones **Neutro** por canal y global (EQ, filtros y efectos).

**Efectos** (aplicables al Deck A, Deck B o al Master): Eco, Delay ping-pong y Filtro automático sincronizados al BPM, y Reverb. Cada uno con activación, cantidad y parámetro. Eco, delay y reverb dejan sonar la cola al apagarlos.

**Biblioteca**: búsqueda; orden por título, artista, BPM, tono, duración y fecha; listas de reproducción (crear, renombrar con doble clic, borrar con confirmación, arrastrar pistas a la lista); resaltado de pistas compatibles en BPM y tono con el deck que suena; avisos claros si un archivo no es audio o el navegador no puede decodificarlo.

**Guardado automático**: biblioteca, análisis, hot cues, punto CUE, cuadrícula, listas, preferencias, atajos, asignaciones MIDI y estado de la sesión (pistas cargadas, posición, tempo y mezclador) se restauran al volver a abrir la app.

**MIDI**: ⚙ Ajustes → MIDI → «Activar MIDI» → «Aprender asignación» → clic en un control de la pantalla → mueve/pulsa el control de tu controlador. Funciona con notas y CC (botones, knobs y faders).

## Arquitectura

```
index.html, css/app.css
server.js                     servidor estático local (sin dependencias)
js/main.js                    arranque, composición y bucle de dibujo
js/core/                      utilidades, eventos, registro de controles, historial de deshacer
js/audio/
  deck-processor.js           AudioWorklet: reproducción, loops, key lock (WSOLA)
  deck-player.js              puente hilo principal ↔ worklet
  mixer-channel.js            canal: ganancia, EQ, filtro, medidor, envío CUE, fader
  fx.js                       eco, delay, reverb, filtro automático
  output.js                   enrutado master / auriculares y dispositivos
  engine.js                   AudioContext y bus master
js/analysis/                  Web Worker: BPM, cuadrícula, tono, forma de onda, sonoridad
js/library/                   IndexedDB, metadatos (ID3/Vorbis/FLAC), biblioteca, pistas demo
js/deck/                      lógica de deck (cues, loops, tempo) y sincronización
js/input/keyboard.js, js/midi/midi.js
js/ui/                        widgets, decks, mezclador, biblioteca, ajustes, guía y práctica
```

- **Audio en tiempo real**: Web Audio API. Cada deck es un `AudioWorkletProcessor` que lee el audio decodificado en el hilo de audio con interpolación Hermite, hace loops exactos a la muestra, aplica micro-fundidos de 4 ms en reproducir/pausar/saltar y ofrece key lock mediante WSOLA. EQ, filtros y efectos son nodos nativos del navegador.
- **Separación lógica/interfaz**: los controladores (`js/deck`, `js/audio`) no tocan el DOM. Todo control asignable se declara en un **registro de controles** (`js/app/define-controls.js`) que comparten la interfaz, el teclado y el MIDI, así que ningún botón es decorativo.
- **Análisis** en un Web Worker: envolvente de ataques + autocorrelación con refinamiento a largo plazo para el BPM, búsqueda de fase para la cuadrícula, cromagrama + perfiles de Krumhansl para el tono, y energía en 3 bandas para la forma de onda en color.

## Limitaciones del navegador

- **Auriculares / preescucha**: un navegador normalmente entrega una sola salida estéreo y no expone las salidas 3/4 de una interfaz. MAREA **no simula** la preescucha; ofrece dos modos reales (⚙ Ajustes → Audio):
  - **Dividir**: master por el canal izquierdo y auriculares por el derecho, ambos en mono. Funciona en todos los navegadores; necesitas un cable divisor estéreo → 2 × mono o una interfaz.
  - **Otro dispositivo**: auriculares por una segunda tarjeta de sonido mediante `setSinkId` (Chrome, Edge y Firefox recientes). Puede añadir algo de latencia a los auriculares.
- **Elegir la salida master** solo es posible en Chrome/Edge 110+ (`AudioContext.setSinkId`). En otros navegadores se usa la salida predeterminada del sistema.
- **Nombres de dispositivos**: el navegador los oculta hasta que concedes un permiso de audio (micrófono). No se graba nada.
- **Latencia**: depende del sistema (normalmente 10–40 ms). No hay acceso a ASIO ni a drivers de baja latencia.
- **Key lock**: buena calidad en ±8 %; con cambios grandes pueden oírse artefactos.
- **Formatos**: los que decodifique el navegador (MP3, WAV, OGG/Vorbis/Opus, FLAC y AAC/M4A en la mayoría; AIFF sobre todo en Safari). Archivos con DRM no.
- **MIDI**: Web MIDI está en Chrome, Edge y Opera; Firefox pide permiso al sitio; Safari no lo soporta.
- **Almacenamiento**: las canciones se copian en IndexedDB del navegador. Si borras los datos del sitio, se pierden (tus archivos originales no se tocan). En ⚙ Ajustes → Datos puedes pedir almacenamiento persistente.
- **Análisis automático**: BPM y tono son estimaciones; corrígelos en «Cuadrícula y BPM» si hace falta. La relativa mayor/menor (p. ej. Sol mayor / Mi menor) puede confundirse, aunque comparten número en la rueda armónica.

## Pendiente / ideas siguientes

- Jog wheels MIDI con codificación relativa, mensajes de 14 bits y retorno de LEDs al controlador; plantillas para controladores populares.
- Grabación de la sesión a archivo (MediaRecorder sobre el master).
- Estudio: grabar notas tocando con el teclado o un controlador MIDI, más pistas, muestras propias y automatizaciones.
- Auto DJ: detección de estribillos y drops para elegir aún mejor los puntos de mezcla.
- Más efectos (flanger, bitcrusher, roll) y dos unidades FX simultáneas.
- Cuadrícula con cambios de tempo y detección de downbeat (inicio de compás) automática.
- Importar carpetas enteras con la File System Access API (sin copiar los archivos a IndexedDB).
- Exportar/importar la biblioteca y los ajustes.

## Pistas de demostración

Las pistas «MAREA Demo» se sintetizan dentro de tu navegador con código de esta aplicación; no contienen muestras ni música de terceros y puedes usarlas libremente (dominio público / CC0).
