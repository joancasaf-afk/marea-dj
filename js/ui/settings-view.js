/*
 * Panel de ajustes: Audio, Teclado, MIDI y Datos.
 */
import { el } from '../core/utils.js';
import { OutputRouter, OutputSupport } from '../audio/output.js';
import { KEY_ACTIONS, prettyKey } from '../input/keyboard.js';
import { MidiManager, midiSupported } from '../midi/midi.js';
import { confirmDialog } from './overlay.js';

export class SettingsView {
  constructor(app) {
    this.app = app;
    this.tabs = {};
    this.body = el('div', { class: 'drawer-body' });
    const tabBar = el('div', { class: 'tabs', role: 'tablist' });
    for (const [key, label] of [['audio', 'Audio'], ['keys', 'Teclado'], ['midi', 'MIDI'], ['data', 'Datos'], ['about', 'Límites del navegador']]) {
      const b = el('button', { class: 'tab', type: 'button', role: 'tab', onclick: () => this.show(key) }, label);
      this.tabs[key] = b;
      tabBar.append(b);
    }
    this.el = el('aside', { class: 'drawer', 'aria-label': 'Ajustes', hidden: true },
      el('div', { class: 'drawer-head' }, el('h2', { text: 'Ajustes' }), el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar ajustes', onclick: () => this.close() }, '×')),
      tabBar, this.body);
    this.current = 'audio';
    app.midi.on('status', () => this.current === 'midi' && this.refresh());
    app.midi.on('devices', () => this.current === 'midi' && this.refresh());
    app.midi.on('change', () => this.current === 'midi' && this.refresh());
    app.midi.on('message', (m) => { if (this.midiMon) this.midiMon.textContent = `Último mensaje: ${MidiManager.describeKey(m.key)} = ${m.kind === 'note' ? (m.value ? 'pulsado' : 'suelto') : Math.round(m.value * 127)} (${m.device})`; });
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  open(tab) { this.el.hidden = false; this.show(tab || this.current); document.body.classList.add('drawer-open'); }
  close() { this.el.hidden = true; this.app.keyboard.cancelLearn(); document.body.classList.remove('drawer-open'); }
  toggle(tab) { if (this.el.hidden || (tab && tab !== this.current)) this.open(tab); else this.close(); }
  show(tab) {
    this.current = tab;
    for (const [k, b] of Object.entries(this.tabs)) { b.classList.toggle('active', k === tab); b.setAttribute('aria-selected', String(k === tab)); }
    this.refresh();
  }
  refresh() {
    if (this.el.hidden) return;
    this.body.innerHTML = '';
    this.midiMon = null;
    const fn = { audio: this.audioTab, keys: this.keysTab, midi: this.midiTab, data: this.dataTab, about: this.aboutTab }[this.current];
    fn.call(this);
  }

  _row(label, control, help) {
    return el('div', { class: 'set-row' }, el('div', { class: 'set-label' }, el('div', { text: label }), help ? el('div', { class: 'set-help', text: help }) : null), el('div', { class: 'set-ctl' }, control));
  }
  _toggle(checked, onchange) {
    return el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: checked ? true : null, onchange: (e) => onchange(e.target.checked) }), el('span'));
  }

  async audioTab() {
    const app = this.app, s = app.settings.audio, e = app.engine;
    const b = this.body;
    b.append(el('div', { class: 'info-box' },
      el('div', {}, el('b', { text: 'Estado: ' }), e.ctx.state === 'running' ? 'audio activo' : 'audio en pausa (haz clic en cualquier parte para activarlo)'),
      el('div', { text: `Frecuencia de muestreo: ${e.ctx.sampleRate} Hz · Latencia de salida estimada: ${e.latencyMs} ms` })));

    const { devices, labelled } = await OutputRouter.listOutputs().catch(() => ({ devices: [], labelled: false }));
    if (this.current !== 'audio') return;
    const devOptions = (selected) => [el('option', { value: '', text: 'Predeterminado del sistema' }),
      ...devices.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => el('option', { value: d.deviceId, text: d.label || `Salida ${i + 1}`, selected: d.deviceId === selected ? true : null }))];

    b.append(el('h3', { text: 'Salida principal (master)' }));
    if (OutputSupport.contextSinkId) {
      const sel = el('select', { class: 'sel' }, ...devOptions(s.masterDevice));
      sel.addEventListener('change', async () => {
        const ok = await e.router.setMasterDevice(sel.value);
        if (!ok) app.notify(e.router.lastError || 'No se pudo cambiar la salida.', 'error');
        app.setSetting('audio.masterDevice', sel.value);
      });
      b.append(this._row('Dispositivo', sel, 'Tarjeta de sonido o altavoces para el público.'));
    } else {
      b.append(el('p', { class: 'set-help', text: 'Tu navegador no permite elegir la salida desde la web: se usa la salida predeterminada del sistema. Cámbiala en los ajustes de sonido del sistema operativo (Chrome y Edge 110+ sí permiten elegirla aquí).' }));
    }
    if (devices.length && !labelled) {
      b.append(el('div', { class: 'set-row' }, el('div', { class: 'set-help', text: 'Por privacidad, el navegador oculta los nombres de los dispositivos hasta que concedes permiso de audio (micrófono). No se graba nada.' }),
        el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => { try { await OutputRouter.requestLabels(); this.refresh(); } catch { app.notify('Permiso denegado: los dispositivos se mostrarán sin nombre.', 'warn'); } } }, 'Mostrar nombres')));
    }

    b.append(el('h3', { text: 'Preescucha (auriculares)' }));
    const modes = [
      ['none', 'Desactivada', 'Solo hay salida master. Los botones CUE de canal quedan desactivados.'],
      ['split', 'Dividir: master izquierda · auriculares derecha', 'Funciona en todos los navegadores. Necesitas un cable divisor (estéreo a 2 × mono) o una interfaz con varias salidas. Ambas señales pasan a mono.'],
      ['device', 'Otro dispositivo de salida para auriculares', OutputSupport.mediaSinkId ? 'Envía la preescucha a otra tarjeta de sonido. Puede tener algo más de latencia que el master.' : 'No disponible en este navegador (requiere HTMLMediaElement.setSinkId: Chrome, Edge o Firefox reciente).'],
    ];
    const radios = el('div', { class: 'radios' });
    for (const [val, label, help] of modes) {
      const disabled = val === 'device' && !OutputSupport.mediaSinkId;
      radios.append(el('label', { class: 'radio' + (disabled ? ' disabled' : '') },
        el('input', { type: 'radio', name: 'cuemode', value: val, checked: s.cueMode === val ? true : null, disabled: disabled ? true : null, onchange: () => { app.setCueMode(val); this.refresh(); } }),
        el('div', {}, el('div', { text: label }), el('div', { class: 'set-help', text: help }))));
    }
    b.append(radios);
    if (s.cueMode === 'device') {
      const sel = el('select', { class: 'sel' }, ...devOptions(s.cueDevice));
      sel.addEventListener('change', async () => { await e.router.setCueDevice(sel.value); app.setSetting('audio.cueDevice', sel.value); if (e.router.lastError) app.notify(e.router.lastError, 'error'); });
      b.append(this._row('Dispositivo de auriculares', sel, 'Elige una salida distinta de la principal.'));
    }

    b.append(el('h3', { text: 'Procesado' }));
    b.append(this._row('Ganancia automática', this._toggle(s.autoGain, (v) => app.setSetting('audio.autoGain', v)), 'Iguala el volumen de las pistas según su sonoridad analizada.'));
    b.append(this._row('Limitador master', this._toggle(s.limiter, (v) => app.setSetting('audio.limiter', v)), 'Evita distorsión digital en la salida principal.'));
    const lat = el('select', { class: 'sel' },
      el('option', { value: 'interactive', text: 'Mínima (recomendada)' }),
      el('option', { value: 'balanced', text: 'Equilibrada' }),
      el('option', { value: 'playback', text: 'Máxima estabilidad' }));
    lat.value = s.latencyHint;
    lat.addEventListener('change', () => { app.setSetting('audio.latencyHint', lat.value); app.notify('La latencia se aplicará al recargar la página.', 'info'); });
    b.append(this._row('Latencia del motor', lat, 'Si oyes cortes o chasquidos, elige "Equilibrada" o "Máxima estabilidad" y recarga.'));
    b.append(this._row('Cargar en un deck que suena', this._toggle(app.settings.allowLoadWhilePlaying, (v) => app.setSetting('allowLoadWhilePlaying', v)), 'Desactivado por seguridad: evita cortar la música por error.'));
  }

  keysTab() {
    const app = this.app, kb = app.keyboard;
    const b = this.body;
    b.append(el('p', { class: 'set-help', text: 'Pulsa «Cambiar» y después la tecla deseada. Esc cancela, Retroceso deja la acción sin tecla. Los atajos no actúan mientras escribes en un campo de texto.' }));
    const table = el('div', { class: 'keys-list' });
    for (const id of KEY_ACTIONS) {
      const def = app.registry.def(id);
      if (!def) continue;
      const keyEl = el('kbd', { text: prettyKey(kb.bindings[id]) || '—' });
      const btn = el('button', { class: 'btn btn-xs', type: 'button' }, 'Cambiar');
      btn.addEventListener('click', () => {
        btn.textContent = 'Pulsa una tecla…';
        btn.classList.add('on');
        kb.learn(id, (changed, replaced) => {
          if (changed) {
            app.saveSettings();
            if (replaced) app.notify(`Esa tecla estaba asignada a «${app.registry.def(replaced)?.label}»; se ha reasignado.`, 'info');
          }
          this.refresh();
        });
      });
      table.append(el('div', { class: 'key-row' }, el('span', { text: def.label }), keyEl, btn));
    }
    b.append(table);
    b.append(el('div', { class: 'set-actions' }, el('button', { class: 'btn', type: 'button', onclick: async () => {
      if (await confirmDialog({ title: 'Restaurar atajos', message: '¿Volver a los atajos de teclado predeterminados? Perderás tus asignaciones personalizadas.', confirm: 'Restaurar' })) {
        kb.resetDefaults(); app.saveSettings(); this.refresh();
      }
    } }, 'Restaurar predeterminados')));
  }

  midiTab() {
    const app = this.app, midi = app.midi;
    const b = this.body;
    if (!midiSupported) {
      b.append(el('div', { class: 'info-box warn' }, 'Este navegador no ofrece Web MIDI API. Usa Chrome, Edge u Opera (o Firefox concediendo el permiso MIDI al sitio). Safari no lo admite.'));
    } else if (midi.status !== 'on') {
      b.append(el('p', { class: 'set-help', text: 'Conecta tu controlador por USB y pulsa «Activar MIDI». El navegador te pedirá permiso. Solo se leen mensajes de nota y control; no se usa SysEx.' }));
      if (midi.status === 'denied') b.append(el('div', { class: 'info-box warn', text: 'Permiso MIDI denegado o no disponible: ' + midi.error + '. Revisa los permisos del sitio en tu navegador.' }));
      b.append(el('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { await midi.enable(); app.setSetting('midi.enabled', midi.status === 'on'); this.refresh(); } }, 'Activar MIDI'));
    } else {
      const devs = midi.inputs;
      b.append(el('div', { class: 'info-box' }, el('b', { text: 'Dispositivos: ' }), devs.length ? devs.map((d) => d.name).join(', ') : 'ninguno detectado (conecta un controlador)'));
      this.midiMon = el('div', { class: 'midi-mon', text: 'Último mensaje: —' });
      b.append(this.midiMon);
      b.append(el('h3', { text: 'Asignaciones' }));
      b.append(el('p', { class: 'set-help', text: 'Modo aprendizaje: 1) pulsa «Aprender», 2) haz clic en un control de la pantalla (botón, knob o fader), 3) mueve o pulsa el control de tu controlador. Repite con otros controles y pulsa «Terminar».' }));
      b.append(el('button', { class: 'btn ' + (midi.learning ? 'on' : 'btn-primary'), type: 'button', onclick: () => { midi.learning ? midi.stopLearn() : (midi.startLearn(), this.close()); this.refresh(); } }, midi.learning ? 'Terminar aprendizaje' : 'Aprender asignación'));
      const list = el('div', { class: 'keys-list' });
      if (!midi.mappings.length) list.append(el('p', { class: 'set-help', text: 'Sin asignaciones todavía.' }));
      for (const m of midi.mappings) {
        list.append(el('div', { class: 'key-row' },
          el('span', { text: app.registry.def(m.ctl)?.label || m.ctl }),
          el('kbd', { text: MidiManager.describeKey(m.key) }),
          el('button', { class: 'btn btn-xs', type: 'button', onclick: () => { midi.remove(m.key); app.saveSettings(); } }, 'Quitar')));
      }
      b.append(list);
      if (midi.mappings.length) {
        b.append(el('div', { class: 'set-actions' }, el('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
          if (await confirmDialog({ title: 'Borrar asignaciones MIDI', message: '¿Borrar todas las asignaciones MIDI? No se puede deshacer.', confirm: 'Borrar todo' })) { midi.clear(); app.saveSettings(); }
        } }, 'Borrar todas')));
      }
      b.append(el('p', { class: 'set-help', text: 'Limitaciones: los jog wheels con codificación relativa y los mensajes de 14 bits se interpretan como controles absolutos; no hay retorno de luces (LED) al controlador.' }));
    }
  }

  async dataTab() {
    const app = this.app;
    const b = this.body;
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
    if (this.current !== 'data') return;
    b.append(el('p', { class: 'set-help', text: 'Todo (canciones, análisis, hot cues, listas, atajos, MIDI y la sesión) se guarda en IndexedDB dentro de este navegador. Nada se sube a ningún servidor. Si borras los datos del sitio en el navegador, se perderá.' }));
    b.append(this._row('Almacenamiento persistente', el('span', { text: persisted ? 'Concedido ✓' : 'No concedido' }), 'Si no está concedido, el navegador podría liberar espacio borrando la biblioteca cuando el disco esté muy lleno.'));
    if (!persisted && navigator.storage?.persist) {
      b.append(el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => { const ok = await navigator.storage.persist(); app.notify(ok ? 'Almacenamiento persistente concedido.' : 'El navegador no lo ha concedido (suele hacerlo si añades el sitio a favoritos o lo usas a menudo).', ok ? 'info' : 'warn'); this.refresh(); } }, 'Solicitar'));
    }
    b.append(el('h3', { text: 'Ayuda' }));
    b.append(el('div', { class: 'set-actions' },
      el('button', { class: 'btn', type: 'button', onclick: () => { this.close(); app.onboarding.start(); } }, 'Ver la guía de inicio'),
      el('button', { class: 'btn', type: 'button', onclick: () => { this.close(); app.practice.open(); } }, 'Abrir modo práctica')));
    b.append(el('h3', { text: 'Zona de borrado' }));
    b.append(el('div', { class: 'set-actions' },
      el('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
        if (await confirmDialog({ title: 'Restablecer ajustes', message: 'Se restablecerán mezclador, atajos, asignaciones MIDI y preferencias. La biblioteca y las listas se conservan.', confirm: 'Restablecer' })) app.resetSettings();
      } }, 'Restablecer ajustes'),
      el('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
        if (Object.values(app.decks).some((d) => d.playing)) { app.notify('Detén los decks antes de vaciar la biblioteca.', 'warn'); return; }
        if (await confirmDialog({ title: 'Vaciar biblioteca', message: 'Se borrarán TODAS las pistas, análisis, hot cues y listas guardadas en este navegador. Tus archivos originales no se tocan.', confirm: 'Vaciar biblioteca' })) {
          for (const d of Object.values(app.decks)) d.eject();
          await app.library.clearAll();
          app.notify('Biblioteca vaciada.', 'info');
        }
      } }, 'Vaciar biblioteca')));
  }

  aboutTab() {
    const b = this.body;
    const item = (t, d) => el('li', {}, el('b', { text: t + ': ' }), d);
    b.append(el('ul', { class: 'about' },
      item('Arquitectura', 'Web Audio API. Cada deck se reproduce en un AudioWorklet (hilo de audio) con interpolación Hermite, loops exactos a la muestra y key lock por WSOLA. Análisis de BPM, tono y forma de onda en un Web Worker. Datos en IndexedDB.'),
      item('Latencia', 'Depende del sistema operativo y del navegador (típicamente 10–40 ms). No hay acceso a ASIO ni a drivers de baja latencia desde la web.'),
      item('Auriculares / CUE', 'Un navegador normalmente solo entrega una salida estéreo. La preescucha separada requiere el modo dividido (cable divisor o interfaz) o un segundo dispositivo vía setSinkId, no disponible en todos los navegadores. La app no simula la preescucha.'),
      item('Interfaces multicanal', 'El navegador no expone de forma fiable las salidas 3/4 de una interfaz; por eso la preescucha usa los métodos anteriores.'),
      item('Key lock', 'Calidad buena en ±8 %; con cambios grandes pueden aparecer artefactos. Consume algo más de CPU.'),
      item('Formatos', 'Los que decodifique tu navegador: MP3, WAV, OGG/Vorbis y Opus, FLAC y AAC/M4A en la mayoría. AIFF solo en Safari. Los archivos con DRM no se pueden leer.'),
      item('MIDI', 'Web MIDI: Chrome, Edge y Opera; Firefox con permiso del sitio; Safari no.'),
      item('Análisis', 'BPM y tono son estimaciones automáticas. Pueden fallar con música sin percusión marcada o con cambios de tempo; se corrigen en "Cuadrícula y BPM".'),
      item('Segundo plano', 'Si minimizas la ventana el audio sigue sonando, pero algunos navegadores ralentizan la interfaz para ahorrar batería.')));
  }
}
