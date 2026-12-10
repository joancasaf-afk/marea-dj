/*
 * Manual de MAREA dentro de la web: qué es y para qué sirve cada cosa.
 * Se abre con «📖 Manual», con los botones «?» de cada zona o con la tecla ?.
 */
import { el } from '../core/utils.js';
import { KEY_ACTIONS, prettyKey } from '../input/keyboard.js';

const go = (id, text) => `<a href="#" data-go="${id}">${text}</a>`;
const k = (t) => `<kbd>${t}</kbd>`;

const SECTIONS = [
  {
    id: 'inicio', title: 'Primeros pasos', icon: '🚀', html: `
<p><b>MAREA</b> es una cabina de DJ en el navegador: dos platos (decks), una mesa de mezclas, efectos, tu biblioteca de canciones, un Auto DJ que mezcla solo y un estudio para crear tus propias bases.</p>
<h4>Tu primera mezcla en 5 pasos</h4>
<ol>
<li><b>Añade música</b>: en la biblioteca (abajo), pulsa «+ Añadir archivos» o «📁 Añadir carpeta». Sin música a mano, pulsa «✦ Pistas demo». ${go('biblioteca', 'Más sobre la biblioteca')}</li>
<li><b>Carga una canción en cada deck</b>: botones <b>A</b> y <b>B</b> de cada fila, o arrástrala hasta un deck.</li>
<li><b>Pon a sonar el Deck A</b> con ▶ y lleva el crossfader a la izquierda.</li>
<li><b>Pulsa SYNC en el Deck B</b> y luego ▶: entra con el mismo tempo y los beats alineados.</li>
<li><b>Mezcla</b>: baja los GRAVES de B, mueve el crossfader al centro, intercambia los graves (sube B, baja A) y termina el crossfader a la derecha. ${go('tecnicas', 'Técnicas de mezcla explicadas')}</li>
</ol>
<div class="man-tip">¿Prefieres que lo haga la app? Marca varias canciones y pulsa «🎧 Crear sesión DJ» (${go('sesiones', 'Sesiones DJ')}) o usa el ${go('autodj', 'Auto DJ')}.</div>
<h4>Ayuda siempre a mano</h4>
<ul><li>Pasa el ratón por encima de cualquier control: aparece una explicación corta y su atajo de teclado.</li>
<li>Los botones <b>?</b> de cada zona abren este manual en la parte correspondiente.</li>
<li>Tecla ${k('?')}: chuleta de atajos de teclado.</li>
<li>«🎓 Práctica»: ejercicio guiado que detecta lo que haces.</li></ul>`,
  },
  {
    id: 'cabina', title: 'La cabina de un vistazo', icon: '🎚', html: `
<p>La pestaña <b>Cabina</b> es la pantalla para pinchar en directo. De arriba abajo:</p>
<ul>
<li><b>Formas de onda ampliadas</b> de A (azul) y B (naranja), una encima de otra, para ver si los golpes coinciden. ${go('ondas', 'Formas de onda')}</li>
<li><b>Deck A</b> (izquierda) y <b>Deck B</b> (derecha): cada uno reproduce una canción. ${go('decks', 'Decks')}</li>
<li><b>Mezclador</b> (centro): volumen, ecualizador y filtro por canal, master, auriculares y crossfader. ${go('mezclador', 'Mezclador')}</li>
<li><b>Barra de efectos</b> bajo la consola: eco, delay, reverb y filtro. A la derecha, <b>🔊 Botonera ▾</b> abre los efectos de DJ (bocina, sirena…). ${go('botonera', 'Botonera')}</li>
<li><b>Biblioteca</b>: tus canciones, listas, sesiones DJ, Auto DJ e historial. ${go('biblioteca', 'Biblioteca')}</li>
</ul>
<p>En un ordenador, todo cabe en una pantalla: la biblioteca ocupa el espacio que queda y se desplaza por dentro. Con <b>⤢ Ampliar biblioteca</b> (o la tecla ${k('B')}) la biblioteca ocupa casi toda la pantalla para buscar canciones o ver el Auto DJ; los decks siguen sonando y las formas de onda quedan a la vista. Vuelve con <b>⤡ Mostrar cabina</b> o ${k('B')}.</p>
<p>En la barra superior: el <b>indicador de fase</b> (si el punto está verde y centrado, los beats de A y B coinciden), <b>⏺ Grabar</b> la sesión, estado del audio y del MIDI, práctica, manual y ajustes.</p>`,
  },
  {
    id: 'decks', title: 'Decks: reproducir y CUE', icon: '💿', html: `
<h4>Lecturas (fila superior del deck)</h4>
<ul>
<li><b>BPM</b>: tempo efectivo (con tu ajuste de velocidad). Debajo, el BPM original de la canción.</li>
<li><b>Tempo</b>: cuánto has acelerado o frenado la canción, en %.</li>
<li><b>Tono</b>: tonalidad (p. ej. «Am») y su código en la rueda armónica (p. ej. «8A»). Sirve para elegir canciones que suenen bien juntas. ${go('glosario', 'Ver «rueda armónica»')}</li>
<li><b>Tiempo</b>: transcurrido y restante. En rojo cuando quedan menos de 30 s.</li>
<li><b>Compás</b>: compás y tiempo actuales (p. ej. 17.3 = compás 17, tiempo 3). Los 4 puntos marcan el tiempo del compás.</li>
</ul>
<h4>Transporte</h4>
<ul>
<li><b>▶︎ ❚❚</b>: reproducir / pausar. ${k('X')} en A, ${k('M')} en B.</li>
<li><b>CUE</b>: el «punto de partida» de la canción.
<ul><li>En pausa y fuera del punto CUE: lo marca donde estás.</li>
<li>En pausa sobre el punto CUE: mientras lo mantienes, la canción suena; al soltar, vuelve al punto (para preescuchar el arranque).</li>
<li>Reproduciendo: vuelve al punto CUE y se para.</li></ul></li>
<li><b>⏮</b>: vuelve al principio sin parar. <b>⏹</b>: para y vuelve al principio.</li>
<li><b>FRENO</b>: frena la canción como un vinilo hasta pararla en un segundo. Muy usado para cortar en seco.</li>
<li><b>⏏</b> (arriba a la derecha): expulsa la canción del deck.</li>
<li>Por seguridad, no se puede cargar otra canción en un deck que está sonando (mantén ${k('Mayús')} para forzarlo).</li>
</ul>
<p>Más: ${go('tempo', 'Tempo y SYNC')} · ${go('pads', 'Hot cues y loop roll')} · ${go('loops', 'Loops y beat jump')} · ${go('grid', 'Cuadrícula y BPM')}</p>`,
  },
  {
    id: 'tempo', title: 'Tempo, SYNC y key lock', icon: '⏱', html: `
<ul>
<li><b>Fader de tempo</b> (columna vertical del deck): cambia la velocidad. Como en los platos de verdad, <b>arriba = más lento</b> (−) y <b>abajo = más rápido</b> (+). Doble clic: vuelve a 0 %. Con ${k('Mayús')} se mueve más fino.</li>
<li><b>±8 % / ±16 % / ±50 %</b>: rango del fader. ±8 % es el habitual: más precisión.</li>
<li><b>− / +</b>: ajuste fino de 0,02 %.</li>
<li><b>‹ ›</b> (pitch bend): mientras los mantienes, frenan o empujan un poco la canción. Sirve para corregir un pequeño desfase a mano, como tocar el borde del plato.</li>
<li><b>0 %</b>: velocidad original.</li>
<li><b>SYNC</b>: iguala el tempo con el otro deck y, al darle a ▶, entra con los beats alineados. Mientras está activo, corrige solo cualquier pequeño desfase. Si mueves el tempo de un deck sincronizado, su SYNC se apaga. La etiqueta <b>SIGUE</b> indica qué deck se adapta y <b>MAESTRO</b> cuál manda.</li>
<li><b>KEY LOCK</b>: mantiene el tono original aunque cambies la velocidad (si no, al acelerar la canción suena más aguda). Recomendado si cambias el tempo más de un 3 %.</li>
<li><b>Q</b> (cuantización): hace que CUE, hot cues y loops caigan exactos en el beat más cercano. Déjalo encendido salvo que quieras marcar puntos libres.</li>
</ul>`,
  },
  {
    id: 'pads', title: 'Hot cues y loop roll', icon: '🟥', html: `
<h4>Hot cues (modo normal)</h4>
<p>8 marcadores por canción para saltar al instante a momentos clave (la entrada, el estribillo, el drop…).</p>
<ul><li>Pad vacío: guarda la posición actual.</li><li>Pad con color: salta a ese punto. Si estás reproduciendo y Q está activo, el salto conserva el ritmo.</li>
<li>Borrar: ${k('Mayús')} + clic o clic derecho.</li><li>Atajos: ${k('1')}–${k('4')} en A, ${k('7')}–${k('0')} en B.</li>
<li>Se guardan con la canción: la próxima vez que la cargues seguirán ahí.</li></ul>
<h4>Loop roll (botón ROLL)</h4>
<p>Con <b>ROLL</b> encendido, los pads repiten un trozo muy corto mientras los mantienes: 1/16, 1/8, 1/4, 1/2, 1, 2, 4 u 8 beats. Al soltar, la canción continúa <b>donde habría estado</b> si no hubieras tocado nada (modo «slip»), así nunca pierdes el compás. Ideal para redobles y subidas antes de un drop.</p>`,
  },
  {
    id: 'loops', title: 'Loops y beat jump', icon: '🔁', html: `
<ul>
<li><b>1 · 2 · 4 · 8 · 16</b>: loop automático de esos beats (4 beats = 1 compás). Pulsa otra vez para salir. Úsalo para alargar una intro o un final mientras preparas la mezcla.</li>
<li><b>½ · ×2</b>: divide o duplica el loop activo.</li>
<li><b>IN · OUT</b>: loop manual: IN marca el inicio, OUT el final y lo activa.</li>
<li><b>RELOOP / EXIT</b>: sale del loop o vuelve a entrar en el último.</li>
<li><b>◀◀ ▶▶ (beat jump)</b>: salta hacia atrás o adelante la cantidad elegida (1 beat, 1, 2, 4 u 8 compases) sin perder el ritmo. Si hay un loop activo, lo desplaza.</li>
</ul>`,
  },
  {
    id: 'grid', title: 'Cuadrícula y BPM', icon: '📐', html: `
<p>Al añadir una canción, MAREA calcula su <b>BPM</b>, dónde cae cada beat (la <b>cuadrícula</b>) y su <b>tono</b>. SYNC, loops, hot cues y Auto DJ dependen de que la cuadrícula esté bien.</p>
<p>Si notas que el SYNC no cuadra, abre «Cuadrícula y BPM» en el deck:</p>
<ul>
<li>Escribe el <b>BPM</b> correcto, o usa <b>÷2 / ×2</b> si salió a la mitad o al doble (típico en drum &amp; bass o trap).</li>
<li><b>TAP</b>: pulsa al ritmo 4 veces o más para medirlo.</li>
<li><b>◀ 10ms / 10ms ▶</b>: mueve toda la cuadrícula hasta que las líneas caigan sobre los golpes del bombo.</li>
<li><b>Beat 1 aquí</b>: marca el inicio de compás en la posición actual.</li>
<li><b>↶ ↷</b> (o ${k('Ctrl+Z')}): deshacer y rehacer cambios de cuadrícula, BPM y cues.</li>
</ul>`,
  },
  {
    id: 'ondas', title: 'Formas de onda', icon: '〰', html: `
<p>Los colores muestran las frecuencias: <b>oscuro = graves</b> (bombo, bajo), <b>medio = medios</b> (voces, melodía), <b>claro = agudos</b> (platillos).</p>
<ul>
<li><b>Vista ampliada</b> (arriba): la línea blanca central es lo que suena ahora. Las líneas verticales son los beats y las más marcadas, el inicio de cada compás (con su número). En pausa, arrastra para moverte; reproduciendo, arrastra para empujar o frenar (como un jog). Rueda del ratón o botones + / −: zoom.</li>
<li><b>Vista general</b> (en cada deck): la canción entera. Haz clic o arrastra para saltar. Marcas: triángulo naranja = CUE, colores = hot cues, zona verde = loop, rayitas = frases de 16 compases, morado = puntos del Auto DJ. El borde parpadea en rojo cuando faltan menos de 30 s.</li>
</ul>`,
  },
  {
    id: 'mezclador', title: 'Mezclador', icon: '🎛', html: `
<p>Cada canal (A y B, de arriba abajo):</p>
<ul>
<li><b>GAIN</b>: volumen de entrada. Ajústalo para que el medidor no llegue a <b>CLIP</b> (rojo = saturación).</li>
<li><b>AGUDOS · MEDIOS · GRAVES</b> (ecualizador): suben o bajan cada zona del sonido. Todo a la izquierda = <b>corte</b> (desaparece esa zona). La regla de oro al mezclar: <b>nunca dos graves a la vez</b>.</li>
<li><b>FILTRO</b>: a la izquierda quita agudos (sonido «bajo el agua»), a la derecha quita graves (sonido «fino»). En el centro no hace nada.</li>
<li><b>CUE 🎧</b>: manda el canal a los auriculares. ${go('auriculares', 'Preescucha')}</li>
<li><b>Fader</b> y medidor: volumen del canal.</li>
<li><b>Neutro</b>: devuelve EQ y filtro a su posición neutra.</li>
</ul>
<p>En el centro:</p>
<ul>
<li><b>MASTER</b>: volumen general, con su medidor y su aviso CLIP. <b>LIMIT</b>: limitador de seguridad que evita distorsión.</li>
<li><b>Auriculares</b>: CUE ↔ MST (qué oyes: preescucha o master) y su volumen.</li>
<li><b>Crossfader</b> (abajo): A a la izquierda, B a la derecha. Curvas: <b>Suave</b> (mezclas largas), <b>Lineal</b>, <b>Corte</b> (scratch, cambios secos).</li>
</ul>
<div class="man-tip">Doble clic en cualquier knob o fader: vuelve a su posición inicial. Rueda del ratón: ajustar. ${k('Mayús')}: ajuste fino.</div>`,
  },
  {
    id: 'auriculares', title: 'Preescucha con auriculares', icon: '🎧', html: `
<p>Un DJ escucha la siguiente canción por los auriculares antes de que la oiga el público. Un navegador normalmente solo tiene <b>una salida</b>, así que hay que elegir un modo en ⚙ Ajustes → Audio:</p>
<ul>
<li><b>Dividir</b>: el público (master) sale por el lado izquierdo y los auriculares por el derecho, en mono. Necesitas un cable divisor (de mini-jack estéreo a dos mono) o una interfaz de audio.</li>
<li><b>Otro dispositivo</b>: los auriculares por una segunda tarjeta de sonido o unos auriculares USB/Bluetooth (Chrome y Edge).</li>
</ul>
<p>Después, pulsa <b>CUE 🎧</b> en el canal que quieres preescuchar y usa CUE ↔ MST para mezclar lo que oyes.</p>`,
  },
  {
    id: 'efectos', title: 'Efectos', icon: '✨', html: `
<p>Elige dónde se aplican: <b>A</b>, <b>B</b> o <b>MASTER</b> (todo). Cada efecto tiene botón de encendido, <b>CANT.</b> (cantidad) y un parámetro con ‹ ›.</p>
<ul>
<li><b>Eco</b>: repeticiones que se van oscureciendo, sincronizadas al BPM (1/4 a 2 beats). Al apagarlo, la cola sigue sonando: perfecto para terminar una canción.</li>
<li><b>Delay</b>: repeticiones limpias que rebotan de izquierda a derecha.</li>
<li><b>Reverb</b>: sensación de sala (S, M, L, XL). Úsala poco: emborrona.</li>
<li><b>Filtro</b>: barrido automático de filtro al ritmo de la música (1/2 a 8 beats).</li>
<li><b>Neutro</b>: apaga todos los efectos y deja EQ y filtros en neutro.</li>
</ul>`,
  },
  {
    id: 'botonera', title: 'Botonera de efectos de DJ', icon: '📯', html: `
<p>Se abre con el botón <b>🔊 Botonera ▾</b>, a la derecha de la barra de efectos (se cierra con Esc o haciendo clic fuera). Sonidos que se disparan al momento por el master, encima de la música: <b>Bocina</b>, <b>Sirena</b>, <b>¡Ey!</b>, <b>Subida</b> (riser antes de un drop), <b>Impacto</b> (golpe al entrar el estribillo), <b>Bajada</b>, <b>Platillo al revés</b>, <b>Caída de sub</b>, <b>Láser</b>, <b>Rebobinado</b>, <b>Scratch</b> y <b>Barrido</b>.</p>
<p>Atajos: ${k('H')} bocina, ${k('G')} sirena, ${k('E')} ¡Ey!. Puedes asignar los demás a teclas o a tu controlador MIDI. Usa <b>Vol.</b> para que no tapen la música.</p>
<div class="man-tip">Consejo: lánzalos justo en el primer beat de un compás (o de un estribillo). Fuera de tiempo se nota mucho.</div>`,
  },
  {
    id: 'biblioteca', title: 'Biblioteca', icon: '📚', html: `
<ul>
<li><b>+ Añadir archivos</b> / <b>📁 Añadir carpeta</b> / arrastrar: MP3, WAV, OGG, FLAC, M4A… Se guardan <b>solo en este navegador</b>; no se suben a ningún sitio. Cada canción se analiza (BPM, tono, forma de onda, volumen).</li>
<li><b>Buscar</b>: por título, artista, BPM o tono (p. ej. «128» o «8A»).</li>
<li><b>Ordenar</b>: clic en las cabeceras de columna.</li>
<li><b>Encaje</b> (★): cuánto encaja cada canción con la que suena (tempo cercano y tono compatible). Ordena por esta columna para ver la mejor siguiente.</li>
<li><b>Resaltar compatibles</b>: BPM en verde si el tempo encaja; tono en verde si suena bien con la actual.</li>
<li><b>A / B</b>: cargar en un deck. Doble clic: carga en el deck libre. También puedes arrastrar la fila.</li>
<li><b>☐</b>: marcar canciones para ${go('sesiones', 'crear una sesión DJ')}.</li>
<li><b>＋</b>: añadir a una lista o a la playlist del Auto DJ. <b>🗑</b>: eliminar de la biblioteca (tu archivo original no se toca).</li>
<li><b>Listas</b> (izquierda): crea con «+ Lista», renombra con doble clic y añade canciones arrastrándolas sobre el nombre.</li>
</ul>
<p>Por qué la app no trae canciones famosas: tienen derechos de autor y los servicios de streaming no permiten mezclarlas fuera de sus apps. Usa tus propios archivos, las pistas demo o lo que crees en el ${go('estudio', 'Estudio')}.</p>`,
  },
  {
    id: 'sesiones', title: 'Sesiones DJ (playlist con transiciones)', icon: '🎧', html: `
<p>Eliges canciones y la app te prepara una sesión de DJ completa.</p>
<ol>
<li>En Colección, marca con ☐ las canciones (la casilla de la cabecera marca todas las visibles).</li>
<li>Pulsa <b>🎧 Crear sesión DJ</b>.</li>
<li>La app <b>ordena</b> las canciones para que cada una encaje con la siguiente (tempo y tono; la primera que marcaste abre) y <b>planifica cada transición</b>.</li>
</ol>
<h4>Qué ves en cada transición</h4>
<ul>
<li><b>Nota de 1 a 5 ★</b> y el porqué (p. ej. «tempos casi iguales · tonos compatibles»). Las flojas salen en amarillo.</li>
<li><b>Técnica</b>: <i>Cambio de graves</i> (la mezcla clásica larga), <i>Filtro</i> (para tonos que chocan), <i>Eco</i> (tempos muy distintos) o <i>Fundido</i>.</li>
<li><b>Puente de tempo</b>: si dos canciones están algo lejos de tempo (hasta un ~15 %, p. ej. 124 → 110 BPM), la que suena se acerca poco a poco al tempo de la siguiente durante los compases anteriores (con Key lock, sin cambiar de tono) y la mezcla larga sigue siendo posible. Con tempos muy distintos (reggaetón 95 ↔ house 126) hace una <i>salida con eco</i>: abre el filtro y quita graves en los dos últimos compases, entra el eco y la nueva entra limpia en el «1».</li>
<li><b>Voces</b>: en el cambio, las voces de la canción que sale se apartan enseguida para que no se pisen con las de la nueva.</li>
<li>Cuándo empieza dentro de la sesión, cuánto se acelera o frena la siguiente canción y los tonos.</li>
<li>Puedes cambiar el <b>estilo</b> y los <b>compases</b> de cada transición.</li>
</ul>
<h4>Opciones</h4>
<ul><li><b>Orden</b>: inteligente o el tuyo (con ▲▼ pasa a «el mío»).</li><li><b>Cada canción</b>: cuánto suena cada una antes de mezclar.</li><li><b>Mezcla</b>: duración de las transiciones. <b>Volver al tempo original</b>: tras cada mezcla, la canción recupera poco a poco su velocidad.</li></ul>
<h4>Y después</h4>
<ul><li><b>▶ Pinchar sesión</b>: el Auto DJ la pincha en directo tal cual.</li>
<li><b>⇪ Exportar mezcla continua</b>: crea un único archivo con toda la sesión mezclada (se añade a la biblioteca; «⇩ Descargar WAV» para guardarlo).</li></ul>`,
  },
  {
    id: 'autodj', title: 'Auto DJ', icon: '🤖', html: `
<p>Pincha tu <b>playlist</b> de arriba abajo y mezcla cada canción con la siguiente, sin que hagas nada.</p>
<ol><li>Suelta canciones en «Suelta aquí tus canciones», pulsa <b>+ Toda la colección</b> o usa ＋ → «Playlist Auto DJ» en la colección. Con la playlist vacía usa toda la colección.</li>
<li>Pulsa <b>▶ Iniciar Auto DJ</b> (o el ▶ de una canción para empezar desde ella).</li></ol>
<h4>📁 Carpeta → playlist por BPM</h4>
<p>La forma más rápida de preparar una sesión: guarda tus canciones en una carpeta del ordenador (por ejemplo <b>Música › MAREA DJ - Canciones</b>; puede tener subcarpetas), pulsa <b>📁 Carpeta → playlist por BPM</b> y elígela. MAREA carga todas las canciones, analiza su BPM y su tono, y crea la playlist <b>ordenada de más lenta a más rápida</b>, así cada transición solo cambia un poco el tempo y la energía va subiendo. Si vuelves a elegir la carpeta tras añadir canciones nuevas, las que ya estaban no se duplican.</p>
<p>La playlist es <b>fija</b>: las canciones no desaparecen al sonar. Cada fila muestra su estado: <b>✓</b> ya sonó, <b>▶ SONANDO</b>, <b>⏭ SIGUIENTE</b> y el número de las que faltan. Suenan siempre en el orden que ves.</p>
<ul>
<li><b>▲ ▼</b> mueven una canción; <b>×</b> la quita de la playlist (no de tu colección); <b>⏭</b> hace que suene justo después de la actual.</li>
<li><b>✨ Ordenar para mezclar</b>: reordena las que faltan para que cada una encaje en tempo y tono con la anterior. El nuevo orden se ve en la lista y puedes retocarlo.</li>
</ul>
<ul>
<li><b>Cada canción</b>: cuánto suena cada tema antes de mezclar (45 s a entera). Para sets de reguetón, 1–1:30.</li>
<li><b>Mezcla</b>, <b>Estilo</b>, <b>Volver al tempo original</b>, <b>Repetir la playlist</b>, <b>📯 Bocina en cada mezcla</b>.</li>
<li><b>⏩ Mezclar ya</b>: mezcla en el siguiente compás. <b>⤼ Saltar siguiente</b>: no pone la siguiente y pasa a la de después (sigue en la lista).</li>
<li>La tarjeta morada muestra la próxima mezcla con su cuenta atrás. Cada mezcla hecha se anota en <b>Transiciones</b> (copiar, CSV o guardar como lista).</li>
<li>Si tocas el crossfader, la EQ o el transporte durante una mezcla, el Auto DJ <b>te cede el control</b> y se detiene.</li>
</ul>
<h4>📼 Descargar mezcla</h4>
<p>Convierte la playlist en una <b>playlist ya mezclada</b> que puedes llevarte a cualquier sitio: un solo archivo de audio que va pasando de una canción a otra con las transiciones del Auto DJ.</p>
<ol><li>Pon las canciones en la playlist en el orden que quieras (o pulsa ✨ Ordenar para mezclar).</li>
<li>Ajusta <b>Cada canción</b>, <b>Mezcla</b> y <b>Estilo</b>: la playlist usa esos ajustes.</li>
<li>Pulsa <b>📼 Descargar mezcla</b>. La app planifica la sesión, la mezcla y descarga dos archivos: la <b>mezcla .wav</b> y la <b>lista .txt</b> con el minuto en que entra cada canción.</li></ol>
<div class="man-tip">La playlist queda guardada en ${go('sesiones', 'Sesiones DJ')}: ahí puedes cambiar el orden o una transición y volver a exportarla. La mezcla también se añade a tu biblioteca para pincharla como una canción más.</div>
<div class="man-tip">El WAV es calidad máxima pero ocupa unos 10 MB por minuto. Una sesión de 1 hora ≈ 600 MB: mejor exportar sesiones de 20–40 canciones.</div>`,
  },
  {
    id: 'historial', title: 'Historial y grabación', icon: '⏺', html: `
<ul>
<li><b>⏺ Grabar</b> (barra superior): graba todo lo que sale por el master (decks, efectos, botonera y Estudio). Al pararla, la grabación se añade a la biblioteca y puedes descargarla.</li>
<li><b>🕘 Historial</b> (biblioteca): anota cada canción que suena al público 30 segundos o más, con la hora. Puedes copiarlo o guardar lo de hoy como lista.</li>
</ul>`,
  },
  {
    id: 'estudio', title: 'Estudio: crear canciones', icon: '🎹', html: `
<p>Pestaña <b>Estudio</b> (arriba). Funciona como un Ableton sencillo.</p>
<ol>
<li><b>Bases</b>: elige un estilo (Reguetón, Perreo, Reguetón romántico, Dembow dominicano, House, Techno, Hip hop, Trap, Pop, Disco, Drum &amp; Bass, Lo-fi) y pulsa «✦ Crear con esta base». «Solo ritmo» crea solo la batería. «Poner solo su ritmo» cambia la batería de tu canción actual.</li>
<li><b>Sesión</b>: 5 pistas (Batería, Bajo, Acordes, Melodía, Efectos) × 8 escenas. Cada celda es un clip. <b>▶ de una escena</b>: suena toda la fila. <b>▶ de un clip</b>: solo ese. Entran a tiempo en el siguiente compás. M = silenciar, S = solo, ■ = parar pista.</li>
<li><b>Editor</b> (clic en una celda):
<ul><li>Batería y Efectos: rejilla de pasos (16 por compás). Clic pone/quita golpe; clic derecho cambia la fuerza. «＋ Percusión latina» muestra timbales, güiro, shaker, cencerro, bongó, conga…</li>
<li>Bajo, Acordes y Melodía: <b>piano roll</b>. Clic añade o quita nota; las filas verdes son las notas de la escala (quédate en ellas y siempre sonará bien). «Poner acordes» añade el acorde entero.</li>
<li>Sonido: elige instrumento (808, supersaw, guitarra, piano, metales, voz cortada…) y ajusta brillo, ataque, caída…</li></ul></li>
<li><b>Arreglo</b> (abajo): el orden de las escenas en la canción y cuántos compases dura cada una. «▶ Canción» o ${k('Espacio')} la reproduce entera.</li>
<li><b>⇪ Exportar a la biblioteca</b>: tu canción pasa a la biblioteca con su BPM exacto, lista para pinchar o meter en una sesión DJ.</li>
</ol>
<p>BPM, swing (ritmo más «humano»), tono (traspone todas las notas) y kit de batería, arriba. ${k('Ctrl+Z')} deshace.</p>`,
  },
  {
    id: 'ajustes', title: 'Ajustes', icon: '⚙', html: `
<ul>
<li><b>Audio</b>: salida principal, modo de preescucha, ganancia automática (iguala el volumen entre canciones), limitador, latencia (si oyes cortes, sube a «Equilibrada»).</li>
<li><b>Teclado</b>: cambia cualquier atajo. Pulsa «Cambiar» y luego la tecla.</li>
<li><b>MIDI</b>: conecta tu controlador, pulsa «Aprender asignación», haz clic en un control de la pantalla y mueve el del controlador. Funciona en Chrome y Edge.</li>
<li><b>Datos</b>: almacenamiento, ver la guía de nuevo, restablecer ajustes o vaciar la biblioteca.</li>
</ul>`,
  },
  { id: 'atajos', title: 'Atajos de teclado', icon: '⌨', html: '' },
  {
    id: 'tecnicas', title: 'Técnicas de mezcla', icon: '🎓', html: `
<h4>1. Mezcla larga con cambio de graves (la básica)</h4>
<ol><li>Con A sonando, carga B, pulsa SYNC en B y baja sus GRAVES del todo.</li>
<li>Al empezar un compás (mejor una frase de 8 o 16 compases), dale ▶ a B.</li>
<li>Sube poco a poco el crossfader hasta el centro.</li>
<li>Al inicio de un compás, <b>intercambia los graves</b>: sube los de B y baja los de A a la vez.</li>
<li>Lleva el crossfader a B y para A.</li></ol>
<h4>2. Entrada con filtro</h4><p>Empieza B con el FILTRO a la izquierda (sin agudos) y ábrelo poco a poco mientras cierras A con el filtro a la derecha. Disimula tonos que no casan.</p>
<h4>3. Salida con eco</h4><p>Para canciones con tempos muy distintos: activa el Eco en A, quita A (fader o EQ) en el primer beat de un compás y entra B en el siguiente. La cola del eco tapa el cambio.</p>
<h4>4. Corte seco</h4><p>Crossfader en curva «Corte»: pasa de A a B en el beat 1 de un compás. Con FRENO en A queda espectacular.</p>
<h4>Reglas de oro</h4>
<ul><li>Mezcla en <b>frases</b>: las canciones van en bloques de 8, 16 o 32 compases. Empieza las mezclas al inicio de uno.</li>
<li>Nunca dos <b>graves</b> a la vez.</li>
<li>Elige la siguiente canción con la columna <b>Encaje</b>: tempo cercano y tono compatible.</li>
<li>Vigila el <b>CLIP</b>: si se enciende, baja el GAIN, no el master.</li></ul>`,
  },
  {
    id: 'glosario', title: 'Glosario', icon: '📖', html: `
<dl class="man-dl">
<dt>BPM</dt><dd>Golpes por minuto: el tempo. El reguetón va a 88–100, el house a 120–128, el techno a 128–140.</dd>
<dt>Beat / compás / frase</dt><dd>Un beat es un golpe; 4 beats forman un compás; 8, 16 o 32 compases forman una frase (una parte de la canción).</dd>
<dt>Cuadrícula (beatgrid)</dt><dd>Las marcas de dónde cae cada beat. La usan SYNC, loops y Auto DJ.</dd>
<dt>CUE</dt><dd>Punto de partida de una canción. También significa preescuchar por los auriculares.</dd>
<dt>Hot cue</dt><dd>Marcador para saltar al instante a un momento de la canción.</dd>
<dt>Loop / loop roll</dt><dd>Repetir un trozo. El roll repite mientras mantienes y luego continúa donde estaría la canción.</dd>
<dt>Beat jump</dt><dd>Saltar adelante o atrás un número exacto de beats o compases.</dd>
<dt>SYNC</dt><dd>Igualar automáticamente tempo y beats entre dos decks.</dd>
<dt>Pitch / tempo</dt><dd>Velocidad de reproducción. Sin key lock, cambiarla también cambia el tono.</dd>
<dt>Key lock</dt><dd>Mantener el tono al cambiar la velocidad.</dd>
<dt>Tono y rueda armónica</dt><dd>La tonalidad de la canción. En la rueda, cada tono tiene un código (1–12 con A o B). Dos canciones encajan si tienen el mismo código, un número de diferencia (8A→9A) o la misma cifra con distinta letra (8A→8B).</dd>
<dt>EQ</dt><dd>Ecualizador: graves, medios y agudos.</dd>
<dt>Filtro (LPF/HPF)</dt><dd>Paso bajo (quita agudos) / paso alto (quita graves).</dd>
<dt>Crossfader</dt><dd>Control horizontal que pasa el sonido de A a B.</dd>
<dt>Master</dt><dd>Lo que oye el público.</dd>
<dt>Clip</dt><dd>Saturación: el sonido se distorsiona por exceso de volumen.</dd>
<dt>Dembow</dt><dd>El patrón rítmico del reguetón: bombo en cada beat y caja «a destiempo» (tun-ch-tun-ch).</dd>
</dl>`,
  },
  {
    id: 'problemas', title: 'Solución de problemas', icon: '🛠', html: `
<ul>
<li><b>No suena nada</b>: pulsa «▶ Activar audio» arriba (los navegadores bloquean el sonido hasta que haces clic). Revisa master, faders y crossfader.</li>
<li><b>Se oyen cortes</b>: ⚙ Ajustes → Audio → Latencia «Equilibrada» y recarga. Cierra pestañas pesadas.</li>
<li><b>SYNC no cuadra</b>: corrige la cuadrícula (${go('grid', 'Cuadrícula y BPM')}). Prueba ×2 o ÷2.</li>
<li><b>El Auto DJ tarda en mezclar</b>: mira «Cada canción»; con «Entera» espera casi al final. «⏩ Mezclar ya» mezcla en el siguiente compás.</li>
<li><b>Un archivo no se añade</b>: el navegador no sabe leer ese formato o el archivo tiene DRM. Prueba con MP3 o WAV.</li>
<li><b>He perdido mi biblioteca</b>: se guarda en el navegador; si borras los datos del sitio o cambias de navegador u ordenador, empieza vacía. En ⚙ Ajustes → Datos pide «almacenamiento persistente».</li>
<li><b>El MIDI no aparece</b>: usa Chrome o Edge y acepta el permiso.</li>
</ul>`,
  },
];

export class Manual {
  constructor(app) {
    this.app = app;
    this.toc = el('nav', { class: 'man-toc', 'aria-label': 'Índice del manual' });
    this.body = el('div', { class: 'man-body', tabindex: 0 });
    this.search = el('input', { class: 'inp', type: 'search', placeholder: 'Buscar en el manual (p. ej. «loop», «graves», «auriculares»)…', 'aria-label': 'Buscar en el manual' });
    this.search.addEventListener('input', () => this.filter(this.search.value.trim().toLowerCase()));
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      e.stopPropagation();
    });
    const box = el('div', { class: 'man', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Manual de MAREA' },
      el('div', { class: 'man-head' }, el('b', { text: '📖 Manual de MAREA' }), this.search,
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar manual', onclick: () => this.close() }, '×')),
      el('div', { class: 'man-main' }, this.toc, this.body));
    this.el = el('div', { class: 'man-back', hidden: true, onclick: (e) => { if (e.target === this.el) this.close(); } }, box);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    this.el.addEventListener('click', (e) => {
      const a = e.target.closest('[data-go]');
      if (a) { e.preventDefault(); this.show(a.dataset.go); }
    });
    document.body.append(this.el);
    // Esc cierra el manual esté donde esté el foco
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) { e.stopPropagation(); this.close(); } }, true);
    this.build();
  }

  build() {
    this.toc.innerHTML = '';
    this.body.innerHTML = '';
    this.secEls = {};
    for (const s of SECTIONS) {
      this.toc.append(el('a', { href: '#', class: 'man-link', dataset: { go: s.id } }, `${s.icon} ${s.title}`));
      const sec = el('section', { class: 'man-sec', id: `man-${s.id}` }, el('h3', { text: `${s.icon} ${s.title}` }));
      const content = el('div', { class: 'man-content' });
      content.innerHTML = s.id === 'atajos' ? this.shortcutsHtml() : s.html;
      sec.append(content);
      this.secEls[s.id] = sec;
      this.body.append(sec);
    }
  }

  shortcutsHtml() {
    const kb = this.app.keyboard;
    const R = this.app.registry;
    const rows = KEY_ACTIONS.filter((id) => kb?.bindings[id]).map((id) => `<tr><td>${R.def(id)?.label || id}</td><td><kbd>${prettyKey(kb.bindings[id])}</kbd></td></tr>`).join('');
    return `<p>Estos son tus atajos actuales (puedes cambiarlos en ⚙ Ajustes → Teclado). No funcionan mientras escribes en un campo de texto.</p>
<table class="man-table"><tbody>${rows}
<tr><td>Deshacer / rehacer (cuadrícula, cues, Estudio)</td><td><kbd>Ctrl+Z</kbd> · <kbd>Ctrl+Mayús+Z</kbd></td></tr>
<tr><td>Estudio: reproducir / parar la canción</td><td><kbd>Espacio</kbd></td></tr>
<tr><td>Abrir esta chuleta</td><td><kbd>?</kbd></td></tr>
<tr><td>Cerrar paneles</td><td><kbd>Esc</kbd></td></tr></tbody></table>
<p>En knobs y faders: rueda del ratón para ajustar, <kbd>Mayús</kbd> para ajuste fino y doble clic para volver al valor inicial.</p>`;
  }

  open(id = 'inicio') {
    this.build(); // refresca atajos
    this.el.hidden = false;
    this.show(id);
    setTimeout(() => this.search.focus(), 30);
  }
  close() { this.el.hidden = true; }
  toggle(id) { this.el.hidden ? this.open(id) : this.close(); }

  show(id) {
    const sec = this.secEls[id] || this.secEls.inicio;
    for (const a of this.toc.children) a.classList.toggle('active', a.dataset.go === id);
    this.body.scrollTop = sec.offsetTop - this.body.offsetTop - 8;
  }

  filter(q) {
    for (const s of SECTIONS) {
      const sec = this.secEls[s.id];
      const hit = !q || sec.textContent.toLowerCase().includes(q);
      sec.hidden = !hit;
      const link = [...this.toc.children].find((a) => a.dataset.go === s.id);
      if (link) link.hidden = !hit;
    }
  }
}
