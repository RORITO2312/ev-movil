// E.V. Campus — "cerebro" local en JavaScript.
// Reemplaza al servidor Python del proyecto original (MIT, Ouru77) para poder
// correr sin instalar nada: habla el mismo protocolo que usa la interfaz
// (texto/audio/confirmación -> respuesta/confirmación) pero todo ocurre aquí.
(function () {
'use strict';
const TAURI = window.__TAURI__ && window.__TAURI__.core;
const MOBILE = !TAURI && /Android|iPhone|iPad/i.test(navigator.userAgent);
const invoke = (c, a) => TAURI ? TAURI.invoke(c, a) : Promise.reject(new Error('Esto solo funciona en la app de escritorio.'));
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
};
const cfg = {
  get name() { return LS.get('ev.name', '') || 'Rodri'; },
  get key() { return LS.get('ev.key', ''); },
  get elkey() { return LS.get('ev.elkey', ''); },
  get elvoice() { return LS.get('ev.elvoice', ''); },
  get elmodel() { return LS.get('ev.elmodel', 'eleven_multilingual_v2'); },
  get gvoice() { return LS.get('ev.gvoice', 'Kore'); },
  get city() { return LS.get('ev.city', ''); },
  get engine() { return LS.get('ev.engine', '') || (this.elkey ? 'eleven' : this.key ? 'gemini' : 'system'); },
};
const norm = t => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const pad = n => String(n).padStart(2, '0');
const short = t => { if (t.length <= 380) return t; const c = t.slice(0, 380); const i = Math.max(c.lastIndexOf('. '), c.lastIndexOf('\n')); return (i > 120 ? c.slice(0, i + 1) : c) + ' El resto está en pantalla.'; };

// ---------- Gemini ----------
const TTSM = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'];
const CHATM = () => [...new Set([LS.get('ev.model', '') || 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])];
const good = {}, bad = {}; let badMsg = '';
const FATAL = /API key|API_KEY_INVALID|permission denied|PERMISSION_DENIED/i, QUOTA = /quota|exhaust|429|rate limit/i;
async function gen(models, body) {
  const key = cfg.key; if (!key) throw new Error('sin clave');
  const k = models.join(); const list = good[k] ? [good[k]].concat(models.filter(x => x !== good[k])) : models;
  const avail = list.filter(m => !(bad[m] > Date.now()));
  if (!avail.length) throw new Error(badMsg || 'quota');
  let err;
  for (const m of avail) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (r.ok) { good[k] = m; return j; }
      err = new Error((j.error && j.error.message) || r.status);
    } catch (e) { err = e; }
    const msg = String(err.message || err);
    if (FATAL.test(msg)) throw err;
    if (QUOTA.test(msg)) { bad[m] = Date.now() + 600000; badMsg = msg; }
  }
  throw err;
}
const friendly = e => {
  const m = String(e && e.message || e);
  if (m === 'sin clave') return 'Para eso necesito tu clave de Gemini. Pulsa el engranaje ⚙ arriba a la derecha y pégala.';
  if (FATAL.test(m)) return 'Gemini rechazó la clave. Revísala en Ajustes (⚙).';
  if (QUOTA.test(m)) return 'Gemini llegó a su límite gratuito por ahora. Mañana se reinicia, o puedes activar la facturación de tu clave.';
  return 'No pude conectarme con Gemini: ' + m.slice(0, 140);
};

// ---------- Memoria y persona ----------
const getMem = () => { try { const a = JSON.parse(LS.get('ev.mem', '[]')); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
const setMem = a => LS.set('ev.mem', JSON.stringify(a.slice(-50)));
const persona = () => {
  const m = getMem();
  return 'Eres E.V., una IA acompañante. El usuario se llama ' + cfg.name + '; llámalo exactamente por ese nombre, sin alargarlo ni cambiarlo. Funcionas con un modelo de Gemini de Google; no inventes más detalles sobre tu origen. Hablas siempre en español, con voz cálida, tranquila y cercana. Respuestas breves (máximo 3 frases). Eres honesta: sabes que eres una IA. No inventes datos que no sepas. Estás en la computadora de prácticas del usuario: sé discreta y profesional.' +
    (m.length ? ' Datos que recuerdas del usuario: ' + m.join('; ') + '.' : '');
};

// ---------- Voz (TTS) ----------
function u8ToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function pcmToWavB64(b64pcm, rate) {
  const bin = atob(b64pcm), n = bin.length, buf = new Uint8Array(44 + n), dv = new DataView(buf.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n, true);
  for (let i = 0; i < n; i++) buf[44 + i] = bin.charCodeAt(i);
  return u8ToB64(buf);
}
async function ttsGemini(text) {
  const j = await gen(TTSM, { contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.gvoice } } } } });
  const p = j.candidates[0].content.parts.find(x => x.inlineData).inlineData;
  const rate = +((/rate=(\d+)/.exec(p.mimeType || '') || [])[1]) || 24000;
  return pcmToWavB64(p.data, rate);
}
async function ttsEleven(text) {
  if (!cfg.elvoice) throw new Error('elige una voz de ElevenLabs en Ajustes');
  const r = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(cfg.elvoice) + '?output_format=mp3_44100_128', {
    method: 'POST', headers: { 'xi-api-key': cfg.elkey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: cfg.elmodel, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true } }),
  });
  if (!r.ok) { let m = ''; try { const j = await r.json(); const d = j.detail; m = d ? (d.message || d.status || JSON.stringify(d)) : JSON.stringify(j); } catch (e) {} throw new Error(r.status + ' ' + m); }
  return u8ToB64(new Uint8Array(await r.arrayBuffer()));
}
let lastVoiceErr = 0;
// Devuelve audio en base64, o '' para que la interfaz use la voz del sistema.
async function tts(text) {
  const eng = cfg.engine; if (eng === 'system') return '';
  try { return eng === 'eleven' ? await ttsEleven(text) : await ttsGemini(text); }
  catch (e) {
    const m = String(e.message || e);
    if (Date.now() > lastVoiceErr) {
      lastVoiceErr = Date.now() + (QUOTA.test(m) ? 600000 : 30000);
      emit({ type: 'status', text: 'Voz ' + (eng === 'eleven' ? 'ElevenLabs' : 'Gemini') + ' no disponible (' + m.slice(0, 90) + '). Uso la voz del sistema.' });
    }
    return '';
  }
}

// ---------- Salida hacia la interfaz ----------
let sock = null;
function emit(obj) { if (sock && sock.onmessage) sock.onmessage({ data: JSON.stringify(obj) }); }
async function say(text, opts) {
  opts = opts || {};
  const audio = opts.silent ? '' : await tts(short(text));
  emit({ type: opts.confirm ? 'confirm' : 'response', text, audio });
}

// ---------- Comandos locales ----------
const APPS = [['calculadora', 'calculadora'], ['calculator', 'calculadora'], ['bloc de notas', 'bloc de notas'], ['notepad', 'bloc de notas'], ['paint', 'paint'], ['explorador de archivos', 'explorador'], ['explorador', 'explorador'], ['administrador de tareas', 'administrador de tareas'], ['panel de control', 'panel de control'], ['recortes', 'recortes'], ['captura de pantalla', 'recortes'], ['power point', 'powerpoint'], ['powerpoint', 'powerpoint'], ['word', 'word'], ['excel', 'excel'], ['microsoft edge', 'edge'], ['navegador', 'edge'], ['edge', 'edge'], ['google chrome', 'chrome'], ['chrome', 'chrome'], ['configuracion de wifi', 'wifi'], ['configuracion de red', 'wifi'], ['ajustes de wifi', 'wifi'], ['ajustes de red', 'wifi'], ['configuracion de bluetooth', 'bluetooth'], ['configuracion de pantalla', 'pantalla'], ['ajustes de pantalla', 'pantalla'], ['configuracion de sonido', 'sonido'], ['ajustes de sonido', 'sonido'], ['configuracion', 'configuracion'], ['ajustes', 'configuracion'], ['wifi', 'wifi'], ['wi-fi', 'wifi'], ['bluetooth', 'bluetooth']].sort((a, b) => b[0].length - a[0].length);
const SITES = [['google drive', 'https://drive.google.com'], ['whatsapp web', 'https://web.whatsapp.com'], ['classroom', 'https://classroom.google.com'], ['youtube', 'https://www.youtube.com'], ['gmail', 'https://mail.google.com'], ['drive', 'https://drive.google.com'], ['outlook', 'https://outlook.office.com'], ['teams', 'https://teams.microsoft.com'], ['zoom', 'https://zoom.us'], ['wikipedia', 'https://es.wikipedia.org'], ['google', 'https://www.google.com']];
let pending = null;
const timers = [];

// ---- Modo teléfono: sin control de la PC; abre sitios, apps con enlace y ajustes de Android ----
const M_APPS = [
  ['whatsapp', 'WhatsApp', 'whatsapp://send'], ['telegram', 'Telegram', 'tg://resolve'],
  ['mapas', 'Google Maps', 'https://www.google.com/maps'], ['maps', 'Google Maps', 'https://www.google.com/maps'],
  ['play store', 'Play Store', 'https://play.google.com/store'], ['spotify', 'Spotify', 'https://open.spotify.com'],
  ['tiktok', 'TikTok', 'https://www.tiktok.com'], ['instagram', 'Instagram', 'https://www.instagram.com'],
  ['facebook', 'Facebook', 'https://www.facebook.com'], ['calendario', 'Google Calendar', 'https://calendar.google.com'],
  ['traductor', 'Google Traductor', 'https://translate.google.com'],
];
const M_SETTINGS = [
  ['configuracion de wifi', 'los ajustes de wifi', 'android.settings.WIFI_SETTINGS'], ['ajustes de wifi', 'los ajustes de wifi', 'android.settings.WIFI_SETTINGS'], ['wifi', 'los ajustes de wifi', 'android.settings.WIFI_SETTINGS'],
  ['bluetooth', 'los ajustes de bluetooth', 'android.settings.BLUETOOTH_SETTINGS'], ['sonido', 'los ajustes de sonido', 'android.settings.SOUND_SETTINGS'],
  ['pantalla', 'los ajustes de pantalla', 'android.settings.DISPLAY_SETTINGS'], ['bateria', 'los ajustes de batería', 'android.settings.BATTERY_SAVER_SETTINGS'],
  ['ajustes', 'los ajustes', 'android.settings.SETTINGS'], ['configuracion', 'los ajustes', 'android.settings.SETTINGS'],
];
function mobileRule(q) {
  let m;
  if (/\b(volumen|silencia|mutea|bloquea|cancion|musica)\b/.test(q) && /\b(sube|baja|aumenta|disminuye|reduce|silencia|mutea|bloquea|siguiente|anterior|pausa|reanuda|pon)\b/.test(q)) return { err: 'En el teléfono eso lo haces con los botones del equipo; yo no controlo el volumen ni el bloqueo.' };
  if ((m = q.match(/^busca(?:r)?\s+(?:en|con)\s+(?:google|el navegador)\s+(.+)$/))) return { act: { action: 'open_url', arg: 'https://www.google.com/search?q=' + encodeURIComponent(m[1]) }, ask: '¿Busco «' + m[1] + '» en Google?' };
  if ((m = q.match(/^(?:abre|abrir|inicia|ejecuta|lanza|pon|muestrame)\s+(?:el |la |los |las |mi )?(.+)$/))) {
    const t = m[1].trim();
    const has = n => new RegExp('(^|\\s)' + n.replace(/[-]/g, '\\-') + '($|\\s)').test(t);
    const st = M_SETTINGS.find(([n]) => has(n));
    if (st) return { act: { action: 'open_url', arg: 'intent:#Intent;action=' + st[2] + ';end' }, ask: '¿Abro ' + st[1] + '?' };
    const ap = M_APPS.find(([n]) => has(n));
    if (ap) return { act: { action: 'open_url', arg: ap[2] }, ask: '¿Abro ' + ap[1] + '?' };
    const site = SITES.find(([n]) => has(n));
    if (site) return { act: { action: 'open_url', arg: site[1] }, ask: '¿Abro ' + site[0] + '?' };
    if (/(calculadora|bloc de notas|paint|explorador|administrador|word|excel|powerpoint|recortes|edge|chrome)/.test(t)) return { err: 'Eso es de la computadora. En el teléfono puedo abrir sitios, WhatsApp, mapas y algunos ajustes.' };
  }
  return undefined;
}

function pcRule(q) {
  let m;
  const need = r => (TAURI || (r.act && r.act.action === 'open_url')) ? r : { err: 'Esto solo funciona en la app de escritorio, no en el navegador.' };
  if (/\b(sube|aumenta|mas)\b.*\bvolumen\b|\bvolumen\b.*\b(sube|aumenta)\b/.test(q)) return need({ act: { action: 'volume_up' } });
  if (/\b(baja|disminuye|reduce|menos)\b.*\bvolumen\b|\bvolumen\b.*\b(baja|disminuye)\b/.test(q)) return need({ act: { action: 'volume_down' } });
  if (/\b(silencia|mutea|quita el sonido)\b/.test(q)) return need({ act: { action: 'volume_mute' } });
  if (/\b(pausa|reanuda|continua)\b.*\b(musica|cancion|video|reproduccion)\b|^(pon )?(play|pausa)\b/.test(q)) return need({ act: { action: 'media_play_pause' } });
  if (/\b(siguiente|proxima)\b.*\bcancion\b/.test(q)) return need({ act: { action: 'media_next' } });
  if (/\banterior\b.*\bcancion\b/.test(q)) return need({ act: { action: 'media_prev' } });
  if (/\bbloquea\b.*\b(pantalla|pc|computadora|sesion|equipo)\b/.test(q)) return need({ act: { action: 'lock' }, ask: '¿Bloqueo la pantalla?' });
  if ((m = q.match(/^busca(?:r)?\s+(?:en|con)\s+(?:google|el navegador)\s+(.+)$/))) return need({ act: { action: 'open_url', arg: 'https://www.google.com/search?q=' + encodeURIComponent(m[1]) }, ask: '¿Busco «' + m[1] + '» en Google, en el navegador?' });
  if ((m = q.match(/^(?:abre|abrir|inicia|ejecuta|lanza|pon|muestrame)\s+(?:el |la |los |las |mi )?(.+)$/))) {
    const t = m[1].trim();
    const has = n => new RegExp('(^|\\s)' + n.replace(/[-]/g, '\\-') + '($|\\s)').test(t);
    const app = APPS.find(([n]) => has(n));
    if (app) return need({ act: { action: 'open_app', arg: app[1] }, ask: '¿Abro ' + app[1] + '?' });
    const site = SITES.find(([n]) => has(n));
    if (site) return need({ act: { action: 'open_url', arg: site[1] }, ask: '¿Abro ' + site[0] + ' en el navegador?' });
  }
  return undefined;
}
function memRule(q, raw) {
  let m;
  if ((m = raw.match(/^(?:recuerda|acuerdate|acuérdate|anota|guarda)\s+(?:que\s+)?(.+)$/i))) {
    if (/(…|\.\.\.)\s*$/.test(m[1])) return 'Eso parece un ejemplo incompleto. Dime el dato completo, por ejemplo: recuerda que mi tutor es Carlos.';
    const a = getMem(); a.push(m[1].trim()); setMem(a); return 'Anotado: ' + m[1].trim() + '.';
  }
  if (/(que recuerdas|que sabes de mi|que has guardado|mi memoria)/.test(q)) { const a = getMem(); return a.length ? 'Recuerdo: ' + a.join('; ') + '.' : 'Aún no tengo nada guardado.'; }
  if (/^(olvida|borra)\s+(todo|toda tu memoria|tu memoria|la memoria)/.test(q)) { setMem([]); return 'Listo, olvidé todo lo que tenía guardado.'; }
  if ((m = q.match(/^(?:olvida|borra)\s+(?:que\s+)?(.+)$/))) { const a = getMem(), b = a.filter(x => !norm(x).includes(m[1])); setMem(b); return a.length !== b.length ? 'Olvidado.' : 'No encontré eso en mi memoria.'; }
  return undefined;
}
async function localRule(q) {
  const now = new Date();
  if (/^(hola|buenas|hey|oye)/.test(q) && q.length < 20) return 'Hola, ' + cfg.name + '. ¿En qué te ayudo?';
  if (/\bhora\b/.test(q) && !/\bahora\b/.test(q)) return 'Son las ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + '.';
  if (/\b(fecha|dia es hoy|que dia)\b/.test(q)) return 'Hoy es ' + now.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '.';
  if (/bateria/.test(q)) { try { const b = await navigator.getBattery(); return 'La batería está al ' + Math.round(b.level * 100) + '%' + (b.charging ? ' y cargando' : '') + '.'; } catch (e) { return 'No puedo ver la batería en este equipo.'; } }
  let m = q.match(/temporizador.*?(\d+)\s*(seg|s\b|min|m\b)/);
  if (m) {
    const n = +m[1], sec = /^s/.test(m[2]), ms = sec ? n * 1000 : n * 60000;
    timers.push(setTimeout(() => say('Tu temporizador terminó.'), ms));
    return 'Temporizador de ' + n + (sec ? ' segundos' : ' minutos') + ' en marcha.';
  }
  if (/ayuda|comandos|que puedes/.test(q)) return '' + (MOBILE ? 'Puedo abrir sitios, WhatsApp, mapas y algunos ajustes (siempre te pido confirmar), buscar en internet,' : 'Puedo abrir programas y sitios (siempre te pido confirmar), subir o bajar el volumen, bloquear la pantalla, buscar en internet,') + ' recordar datos tuyos («recuerda que…»), poner temporizadores y charlar contigo.';
  return undefined;
}

// ---------- Conversación y búsqueda ----------
let hist = [];
async function chat(text) {
  hist.push({ role: 'user', parts: [{ text }] });
  try {
    const j = await gen(CHATM(), { systemInstruction: { parts: [{ text: persona() }] }, contents: hist.slice(-8), generationConfig: { maxOutputTokens: 400 } });
    const out = ((j.candidates && j.candidates[0] && j.candidates[0].content.parts || []).map(p => p.text || '').join('')).trim() || 'No supe qué responder.';
    hist.push({ role: 'model', parts: [{ text: out }] });
    return say(out);
  } catch (e) { hist.pop(); return say(friendly(e), { silent: true }); }
}
async function webSearch(qy) {
  if (!cfg.key) return say(friendly(new Error('sin clave')), { silent: true });
  try {
    const j = await gen(CHATM(), { systemInstruction: { parts: [{ text: persona() + ' Responde con datos actuales de la búsqueda, en dos a cuatro frases, sin listas.' }] }, contents: [{ role: 'user', parts: [{ text: qy }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 500 } });
    const c = j.candidates && j.candidates[0];
    const out = ((c && c.content && c.content.parts || []).map(p => p.text || '').join('')).trim() || 'No encontré nada claro sobre eso.';
    const src = ((c && c.groundingMetadata && c.groundingMetadata.groundingChunks || []).map(x => x.web && x.web.title).filter(Boolean)).slice(0, 3).join(', ');
    return say(out + (src ? '\nFuentes: ' + src : ''));
  } catch (e) {
    if (QUOTA.test(String(e.message || e))) return askAct({ act: { action: 'open_url', arg: 'https://www.google.com/search?q=' + encodeURIComponent(qy) }, ask: 'La búsqueda integrada llegó a su límite gratis. ¿Busco «' + qy + '» en Google, en el navegador?' });
    return say(friendly(e), { silent: true });
  }
}

// ---------- Acciones con confirmación ----------
function askAct(r) { pending = r; return say(r.ask, { confirm: true }); }
async function runAct(act) {
  if (!TAURI && act.action === 'open_url') {
    if (MOBILE && !/^https?:/i.test(act.arg)) {          // enlaces de app / ajustes de Android
      try { location.href = act.arg; return say('Listo. Si no se abrió, esa app o ajuste no está disponible en tu teléfono.'); } catch (e) { return say('No pude abrirlo.'); }
    }
    const w = window.open(act.arg, '_blank', 'noopener');
    return say(w ? 'Listo, lo abrí.' : 'El teléfono bloqueó la apertura. Toca el botón Sí en vez de decirlo por voz.');
  }
  try { return say(await invoke('pc_action', { action: act.action, arg: act.arg || null })); }
  catch (e) { return say('No pude hacerlo: ' + String(e && e.message || e).slice(0, 160)); }
}
async function answerPending(yes) {
  const p = pending; pending = null;
  if (!p) return emit({ type: 'idle' });
  if (yes) return runAct(p.act);
  return say('Cancelado.', { silent: true });
}

// ---------- Entrada principal ----------
async function handleText(text) {
  text = String(text || '').trim();
  if (!text) return emit({ type: 'idle' });
  if (text === '__hola__') {
    const nokey = !cfg.key && !cfg.elkey;
    return say('Hola, ' + cfg.name + '. Aquí estoy. Escribe «ayuda» para ver lo que puedo hacer.' + (nokey ? ' Para conversar y buscar necesito tu clave de Gemini: pulsa el engranaje ⚙ arriba a la derecha.' : ''), { silent: true });
  }
  const q = norm(text);
  if (pending) {
    if (/^(si|dale|hazlo|adelante|confirmo|ok|claro|abrelo|si por favor|si hazlo|si abrelo|si dale)[\s.!]*$/.test(q)) return answerPending(true);
    if (/^(no|cancela|cancelar|olvidalo|nada)\b/.test(q)) return answerPending(false);
    pending = null;
  }
  const pr = MOBILE ? mobileRule(q) : pcRule(q);
  if (pr) { if (pr.err) return say(pr.err, { silent: true }); return pr.ask ? askAct(pr) : runAct(pr.act); }
  const mr = memRule(q, text);
  if (mr) return say(mr);
  const lr = await localRule(q);
  if (lr !== undefined) return say(lr);
  const sm = q.match(/^(?:(?:por favor|oye|ev|e v|puedes|podrias|me puedes|quiero que|necesito que)\s+)*(?:busca|buscar|buscame|busques|investiga|averigua|googlea)\s+(?:en internet\s+|en la web\s+|en google\s+|sobre\s+)?(.+)$/)
    || (/\b(clima|pronostico|temperatura|noticias|cotizacion|tipo de cambio|precio del|resultado del|quien gano)\b/.test(q) && !/^(recuerda|anota)/.test(q) ? [0, text] : null);
  if (sm) return webSearch(sm[1]);
  return chat(text);
}
async function handleAudio(b64) {
  try {
    const j = await gen(CHATM(), { contents: [{ parts: [{ inlineData: { mimeType: 'audio/webm', data: b64 } }, { text: 'Transcribe este audio en español. Responde solo con la transcripción, sin comillas. Si no hay voz clara, no respondas nada.' }] }] });
    const t = ((j.candidates && j.candidates[0] && j.candidates[0].content.parts || []).map(p => p.text || '').join('')).trim();
    if (!t || /^[\d\s:.,\-]*$/.test(t)) return emit({ type: 'idle' });
    emit({ type: 'user_text', text: t });
    return handleText(t);
  } catch (e) { return say(friendly(e), { silent: true }); }
}

class EVSocket {
  constructor() { this.readyState = 0; sock = this; setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 30); }
  send(s) {
    let d; try { d = JSON.parse(s); } catch (e) { return; }
    if (typeof d.confirm === 'boolean') answerPending(d.confirm);
    else if (d.audio) handleAudio(d.audio);
    else if (typeof d.text === 'string') handleText(d.text);
  }
  close() {}
}

// ---------- Estadísticas y clima ----------
const WX = { 0: 'despejado', 1: 'casi despejado', 2: 'parcialmente nublado', 3: 'nublado', 45: 'niebla', 48: 'niebla', 51: 'llovizna', 53: 'llovizna', 55: 'llovizna', 61: 'lluvia ligera', 63: 'lluvia', 65: 'lluvia fuerte', 71: 'nieve', 80: 'chubascos', 81: 'chubascos', 82: 'chubascos fuertes', 95: 'tormenta', 96: 'tormenta', 99: 'tormenta' };
let wxCache = { at: 0, city: '', data: null, name: '' };
async function weather() {
  const city = cfg.city; if (!city || !navigator.onLine) return null;
  if (wxCache.city === city && Date.now() - wxCache.at < 600000) return wxCache;
  try {
    const g = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=' + encodeURIComponent(city))).json();
    const p = g.results && g.results[0]; if (!p) return null;
    const w = await (await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + p.latitude + '&longitude=' + p.longitude + '&current=temperature_2m,weather_code,wind_speed_10m')).json();
    const c = w.current;
    wxCache = { at: Date.now(), city, name: p.name, data: { temp: Math.round(c.temperature_2m), description: WX[c.weather_code] || '—', wind_kmh: Math.round(c.wind_speed_10m) } };
    return wxCache;
  } catch (e) { return null; }
}
async function stats() {
  let s;
  try { s = await invoke('sys_stats'); }
  catch (e) { s = { cpu: 0, ram: 0, disk: 0, ram_used_gb: '—', ram_total_gb: navigator.deviceMemory || '—', disk_free_gb: '—', disk_drive: '—' }; }
  const w = await weather();
  s.city = w ? w.name : '';
  s.weather = w ? w.data : null;
  const eng = cfg.engine;
  s.modules = { stt: cfg.key ? 'GEMINI' : 'SIN CLAVE', brain: cfg.key ? 'GEMINI' : 'LOCAL', voice: eng === 'eleven' ? 'ELEVENLABS' : eng === 'gemini' ? 'GEMINI' : 'SISTEMA', gpu: navigator.onLine ? 'EN LÍNEA' : 'SIN RED' };
  s.language = 'es';
  return s;
}

// ---------- Panel de ajustes ----------
function buildSettings() {
  const el = document.createElement('div'); el.id = 'ev-settings'; el.hidden = true;
  el.innerHTML = `<div class="box">
    <h3>// AJUSTES</h3>
    <label>Tu nombre<input id="s-name" autocomplete="off"></label>
    <label>Clave de Gemini<input id="s-key" type="password" autocomplete="off" placeholder="aistudio.google.com/apikey"></label>
    <label>Voz<select id="s-engine"><option value="system">Del sistema (sin límite)</option><option value="gemini">Gemini (natural, ~10 audios/día gratis)</option><option value="eleven">ElevenLabs (natural, plan gratis limitado)</option></select></label>
    <div id="s-g" hidden><label>Voz de Gemini<select id="s-gv"><option>Kore</option><option>Aoede</option><option>Leda</option><option>Zephyr</option><option>Puck</option><option>Charon</option></select></label></div>
    <div id="s-e" hidden>
      <label>Clave de ElevenLabs<input id="s-elkey" type="password" autocomplete="off"></label>
      <label>Voz de ElevenLabs<select id="s-elv"></select></label>
      <label>ID de voz (si la lista no carga)<input id="s-elid" autocomplete="off"></label>
      <label>Modelo<select id="s-elm"><option value="eleven_multilingual_v2">Multilingual v2 (más calidad)</option><option value="eleven_flash_v2_5">Flash v2.5 (rápido, gasta menos)</option></select></label>
    </div>
    <label>Ciudad para el clima (opcional)<input id="s-city" autocomplete="off" placeholder="Ej.: Lima"></label>
    <div class="row"><button id="s-test">PROBAR VOZ</button><button id="s-save">GUARDAR</button><button id="s-close">CERRAR</button></div>
    <div id="s-msg"></div>
    <p class="note">${TAURI ? 'Tus claves y la memoria se guardan en la carpeta EV-datos, junto a este programa.' : 'Tus claves y la memoria se guardan solo en este navegador, en este dispositivo.'} Con la voz y el chat activados, lo que dices se envía a Google (Gemini) y, si lo eliges, a ElevenLabs. Esta app no lee tus archivos.</p>
    <div class="row"><button id="s-wipe" class="danger">BORRAR MIS DATOS Y CLAVES</button></div>
  </div>`;
  document.body.appendChild(el);
  const $ = id => el.querySelector('#' + id);
  const msg = (t, bad) => { const m = $('s-msg'); m.textContent = t || ''; m.className = bad ? 'bad' : ''; };
  const sync = () => { $('s-g').hidden = $('s-engine').value !== 'gemini'; $('s-e').hidden = $('s-engine').value !== 'eleven'; };
  const okKey = v => !/[^\x21-\x7E]/.test(v);
  async function loadVoices() {
    const k = $('s-elkey').value.trim(); const sel = $('s-elv'); sel.innerHTML = '';
    if (!k) return;
    if (!okKey(k)) { msg('La clave de ElevenLabs tiene caracteres raros. Cópiala completa con el botón de copiar al crearla.', true); return; }
    try {
      const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': k } }); const j = await r.json();
      if (!j.voices) { const d = j.detail || {}; msg('ElevenLabs no dejó cargar las voces: ' + String(d.message || d.status || r.status).slice(0, 140) + '. Usa el ID de voz manual.', true); return; }
      let v = j.voices.filter(x => !/cloned|professional/i.test(x.category || '')); const pm = v.filter(x => x.category === 'premade'); if (pm.length) v = pm;
      v.forEach(x => { const o = document.createElement('option'); o.value = x.voice_id; o.textContent = x.name + (x.labels && x.labels.gender ? ' (' + x.labels.gender + ')' : ''); sel.appendChild(o); });
      const cur = LS.get('ev.elvoice', ''); if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
      msg('Voces cargadas: ' + v.length + '.');
    } catch (e) { msg('No pude conectar con ElevenLabs: ' + String(e.message || e).slice(0, 120), true); }
  }
  function fill() {
    $('s-name').value = LS.get('ev.name', ''); $('s-key').value = LS.get('ev.key', ''); $('s-engine').value = cfg.engine; $('s-gv').value = cfg.gvoice;
    $('s-elkey').value = LS.get('ev.elkey', ''); $('s-elid').value = LS.get('ev.elvoice', ''); $('s-elm').value = cfg.elmodel; $('s-city').value = LS.get('ev.city', '');
    sync(); msg(''); if ($('s-elkey').value) loadVoices();
  }
  function save() {
    const key = $('s-key').value.trim(), elk = $('s-elkey').value.trim();
    if (!okKey(key) || !okKey(elk)) { msg('Una clave tiene caracteres raros: cópiala de nuevo con el botón de copiar.', true); return false; }
    LS.set('ev.name', $('s-name').value.trim()); LS.set('ev.key', key); LS.set('ev.engine', $('s-engine').value); LS.set('ev.gvoice', $('s-gv').value);
    LS.set('ev.elkey', elk); LS.set('ev.elmodel', $('s-elm').value); LS.set('ev.city', $('s-city').value.trim());
    LS.set('ev.elvoice', $('s-elid').value.trim() || $('s-elv').value || ''); wxCache.at = 0;
    msg('Guardado.'); return true;
  }
  $('s-engine').onchange = sync;
  $('s-elkey').onchange = loadVoices;
  $('s-elv').onchange = () => { $('s-elid').value = $('s-elv').value; };
  $('s-save').onclick = save;
  $('s-close').onclick = () => { el.hidden = true; };
  $('s-test').onclick = async () => {
    if (!save()) return;
    msg('Probando…'); const eng = cfg.engine;
    try {
      if (eng === 'system') { const u = new SpeechSynthesisUtterance('Hola, ' + cfg.name + '. Así suena mi voz del sistema.'); u.lang = 'es-ES'; speechSynthesis.cancel(); speechSynthesis.speak(u); msg('Voz del sistema reproducida.'); return; }
      const b = eng === 'eleven' ? await ttsEleven('Hola, ' + cfg.name + '. Así suena mi voz.') : await ttsGemini('Hola, ' + cfg.name + '. Así suena mi voz.');
      const a = new Audio('data:' + (eng === 'eleven' ? 'audio/mpeg' : 'audio/wav') + ';base64,' + b); await a.play(); msg('Voz reproducida correctamente.');
    } catch (e) { msg('Error de voz: ' + String(e.message || e).slice(0, 200), true); }
  };
  let armed = false;
  $('s-wipe').onclick = () => { if (!armed) { armed = true; $('s-wipe').textContent = '¿SEGURO? PULSA DE NUEVO'; setTimeout(() => { armed = false; $('s-wipe').textContent = 'BORRAR MIS DATOS Y CLAVES'; }, 5000); return; } try { localStorage.clear(); } catch (e) {} location.reload(); };
  return { open() { fill(); el.hidden = false; }, el };
}
const panel = buildSettings();
document.addEventListener('keydown', e => { if (e.ctrlKey && e.key === ',') { e.preventDefault(); panel.open(); } });
const gear = document.getElementById('btn-settings'); if (gear) gear.addEventListener('click', e => { e.stopPropagation(); panel.open(); });

window.EVSocket = EVSocket;
window.EVBrain = { stats, name: () => cfg.name };
})();
