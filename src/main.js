import { VolcanoEngine } from './engine.js';
import { PRESETS } from './presets.js';

const LABELS = {
  fuzz: 'FUZZ', tone: 'TONE', time: 'TIME', repeats: 'REPEATS',
  mix: 'MIX', heat: 'HEAT', level: 'LEVEL',
};
const DEFAULTS = { fuzz: 0.5, tone: 0.6, time: 0.694, repeats: 0.5, mix: 0.5, heat: 0.3, level: 0.7 };
const TIME_MIN = 20;
const TIME_MAX = 1500;
const STORE = 'volcano-proto-v1';
const $ = (id) => document.getElementById(id);

let ctx = null;
let engine = null;
let stream = null;

const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
const save = () => localStorage.setItem(STORE, JSON.stringify(saved));

const msFromKnob = (v) => Math.round(TIME_MIN * Math.pow(TIME_MAX / TIME_MIN, v));
const knobFromMs = (ms) => Math.log(ms / TIME_MIN) / Math.log(TIME_MAX / TIME_MIN);

// ---- Controls (prototype sliders; the real knobs come with the UI design) ----

const sliders = {};
document.querySelectorAll('.knob').forEach((el) => {
  const p = el.dataset.p;
  el.innerHTML = `<label>${LABELS[p]}<input type="range" min="0" max="1" step="0.001"></label><output></output>`;
  const input = el.querySelector('input');
  sliders[p] = input;
  input.value = saved[p] ?? DEFAULTS[p];
  input.addEventListener('input', () => {
    setParam(p, parseFloat(input.value));
    markModified();
  });
  showValue(p, parseFloat(input.value));
});

const octave = $('octave');
octave.checked = !!saved.octave;
octave.addEventListener('change', () => {
  setParam('octave', octave.checked);
  markModified();
});

function setParam(p, v) {
  if (engine) engine.set(p, v);
  saved[p] = v;
  save();
  if (p === 'octave') octave.checked = v;
  else {
    sliders[p].value = v;
    showValue(p, v);
  }
}

function showValue(p, v) {
  const out = sliders[p].closest('.knob').querySelector('output');
  if (p === 'time') {
    const ms = msFromKnob(v);
    out.textContent = `${ms} ms`;
    $('display').textContent = ms;
  } else {
    out.textContent = Math.round(v * 100);
  }
}

// ---- TIME typed on the keyboard: click the display, type ms, Enter ----

const displayBox = $('displayBox');
const displayInput = $('displayInput');
displayBox.addEventListener('click', () => {
  if (!displayInput.classList.contains('hidden')) return;
  displayInput.value = $('display').textContent;
  $('display').classList.add('hidden');
  displayInput.classList.remove('hidden');
  displayInput.focus();
  displayInput.select();
});
function closeTimeInput(apply) {
  if (displayInput.classList.contains('hidden')) return;
  if (apply) {
    const ms = parseInt(displayInput.value, 10);
    if (Number.isFinite(ms)) {
      const clamped = Math.min(TIME_MAX, Math.max(TIME_MIN, ms));
      setParam('time', knobFromMs(clamped));
      $('display').textContent = clamped; // show the exact typed value
      markModified();
    }
  }
  displayInput.classList.add('hidden');
  $('display').classList.remove('hidden');
}
displayInput.addEventListener('keydown', (e) => {
  e.stopPropagation(); // keep C and Esc for typing here, not for COOL / panic
  if (e.key === 'Enter') closeTimeInput(true);
  if (e.key === 'Escape') closeTimeInput(false);
});
displayInput.addEventListener('keyup', (e) => e.stopPropagation());
displayInput.addEventListener('blur', () => closeTimeInput(true));

// ---- Presets ----

const presetList = $('presetList');
PRESETS.forEach((preset, i) => {
  const b = document.createElement('button');
  b.className = 'preset';
  b.textContent = preset.name;
  b.addEventListener('click', () => loadPreset(i));
  presetList.appendChild(b);
});

function loadPreset(i) {
  const preset = PRESETS[i];
  for (const [p, v] of Object.entries(preset.params)) setParam(p, v);
  saved.preset = i;
  save();
  showPreset(i, false);
}

function showPreset(i, modified) {
  [...presetList.children].forEach((b, j) => {
    b.classList.toggle('active', j === i);
    b.classList.toggle('modified', j === i && modified);
  });
  $('presetNote').textContent = i == null
    ? 'Pick a preset to hear what Volcano can do.'
    : PRESETS[i].note + (modified ? ' (changed)' : '');
}

function markModified() {
  if (saved.preset == null) return;
  saved.presetModified = true;
  save();
  showPreset(saved.preset, true);
}

showPreset(saved.preset ?? null, !!saved.presetModified);
// Loading a preset clears the "changed" flag.
presetList.addEventListener('click', () => { saved.presetModified = false; save(); }, true);

// Copy the current settings so a good sound can be sent back and turned into a preset.
$('copy').addEventListener('click', async () => {
  const params = { octave: octave.checked };
  for (const p of Object.keys(sliders)) params[p] = +parseFloat(sliders[p].value).toFixed(3);
  const text = JSON.stringify({ timeMs: msFromKnob(params.time), params });
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
  } catch {
    prompt('Copy these settings:', text);
  }
  setTimeout(() => { $('copy').textContent = 'Copy settings'; }, 1500);
});

// ---- Audio start and devices ----

$('start').addEventListener('click', start);

async function start() {
  $('start').disabled = true;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.resume();
    engine = new VolcanoEngine(ctx);
    for (const p of Object.keys(sliders)) engine.set(p, parseFloat(sliders[p].value));
    engine.set('octave', octave.checked);
    await openInput(saved.inDevice);
    await listDevices();
    $('devices').classList.remove('hidden');
    $('start').textContent = 'Audio connected';
    $('power').disabled = false;
    setPower(true);
    requestAnimationFrame(tick);
  } catch (err) {
    $('start').disabled = false;
    $('start').textContent = 'Try again';
    alert(`Could not open the audio input: ${err.message}`);
  }
}

async function openInput(deviceId) {
  if (stream) stream.getTracks().forEach((tr) => tr.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      latency: { ideal: 0 },
    },
  });
  engine.connectStream(stream);
  const s = stream.getAudioTracks()[0].getSettings();
  const mono = (s.channelCount || 1) < 2;
  // With a mono device only the first channel carries sound.
  $('inChannel').disabled = mono;
  if (mono) $('inChannel').value = '0';
  else if (saved.inChannel) $('inChannel').value = saved.inChannel;
  engine.setChannel(parseChannel($('inChannel').value));
  showLatency(s.latency);
}

async function listDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const current = stream.getAudioTracks()[0].getSettings().deviceId;
  fill($('inDevice'), devices.filter((d) => d.kind === 'audioinput'), current);
  if (typeof ctx.setSinkId === 'function') {
    fill($('outDevice'), devices.filter((d) => d.kind === 'audiooutput'), saved.outDevice || 'default');
    if (saved.outDevice) ctx.setSinkId(saved.outDevice).catch(() => {});
  } else {
    $('outWrap').classList.add('hidden');
  }
}

function fill(select, list, selected) {
  select.innerHTML = '';
  list.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || `device ${i + 1}`;
    if (d.deviceId === selected) o.selected = true;
    select.appendChild(o);
  });
}

function parseChannel(v) {
  return v === 'both' ? 'both' : parseInt(v, 10);
}

function showLatency(inputLatency) {
  const total = engine.latencyMs() + Math.round((inputLatency || 0) * 1000);
  const el = $('latency');
  el.textContent = `${total} ms`;
  el.className = total <= 12 ? 'ok' : total <= 25 ? 'warn' : 'bad';
}

$('inDevice').addEventListener('change', async (e) => {
  saved.inDevice = e.target.value;
  save();
  await openInput(e.target.value);
});
$('inChannel').addEventListener('change', (e) => {
  saved.inChannel = e.target.value;
  save();
  engine?.setChannel(parseChannel(e.target.value));
});
$('outDevice').addEventListener('change', (e) => {
  saved.outDevice = e.target.value;
  save();
  ctx?.setSinkId(e.target.value).then(() => showLatency(stream?.getAudioTracks()[0].getSettings().latency));
});

// ---- ON/OFF: OFF passes the clean guitar and everything goes dark ----

let isOn = false;
let booting = false;
const bootTimers = [];

function setPower(on) {
  if (!engine) return;
  isOn = on;
  engine.setOn(on);
  document.body.classList.toggle('off', !on);
  $('powerLed').classList.toggle('power', on);
  bootTimers.splice(0).forEach(clearTimeout);
  booting = false;
  document.body.classList.remove('booting');
  if (on) boot();
}

// Power-on light show: display test, LEDs sweep, lava fills and drains.
// Visual timing only, so setTimeout is fine here (no audio is scheduled).
function boot() {
  booting = true;
  document.body.classList.add('booting');
  const shown = $('display');
  const frames = ['8888', '', '-', '--', '---', '----', 'HOT', ''];
  frames.forEach((f, i) => bootTimers.push(setTimeout(() => { shown.textContent = f; }, i * 140)));
  bootTimers.push(setTimeout(() => {
    booting = false;
    document.body.classList.remove('booting');
    showValue('time', parseFloat(sliders.time.value));
  }, frames.length * 140 + 300));
}

$('power').addEventListener('click', () => setPower(!isOn));

// ---- COOL: hold the button or the C key. Esc: panic ----

const cool = $('cool');
const coolOn = () => { if (engine) { engine.cool(true); cool.classList.add('on'); } };
const coolOff = () => { if (engine) { engine.cool(false); cool.classList.remove('on'); } };
cool.addEventListener('pointerdown', coolOn);
cool.addEventListener('pointerup', coolOff);
cool.addEventListener('pointerleave', coolOff);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'c' || e.key === 'C') coolOn();
  if (e.key === 'Escape') engine?.panic();
  if ((e.key === 'b' || e.key === 'B') && engine) setPower(!isOn);
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'c' || e.key === 'C') coolOff();
});

// ---- Meters. Eruption = the loop stays loud while the guitar is quiet ----

let quietFor = 0;
let last = performance.now();
function tick(now) {
  const dt = (now - last) / 1000;
  last = now;
  requestAnimationFrame(tick);
  if (booting) return;
  if (!isOn) {
    $('signalLed').className = 'led';
    $('eruptLed').classList.remove('erupt');
    $('magma').style.height = '0';
    return;
  }
  const { inputPeak, loopRms } = engine.readState();
  const led = $('signalLed');
  led.className = 'led' + (inputPeak > 0.98 ? ' clip' : inputPeak > 0.01 ? ' on' : '');
  led.style.opacity = inputPeak > 0.01 ? Math.min(1, 0.4 + inputPeak * 3) : 1;
  const h = Math.min(1, Math.sqrt(loopRms) * 1.6);
  $('magma').style.height = `${h * 100}%`;
  quietFor = inputPeak < 0.02 ? quietFor + dt : 0;
  $('eruptLed').classList.toggle('erupt', loopRms > 0.12 && quietFor > 1.5);
}
