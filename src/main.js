import { VolcanoEngine } from './engine.js';

const LABELS = {
  fuzz: 'FUZZ', tone: 'TONE', time: 'TIME', repeats: 'REPEATS',
  mix: 'MIX', heat: 'HEAT', level: 'LEVEL',
};
const STORE = 'volcano-proto-v1';
const $ = (id) => document.getElementById(id);

let ctx = null;
let engine = null;
let stream = null;

const saved = JSON.parse(localStorage.getItem(STORE) || '{}');

// Prototype controls: plain sliders. The real knobs come with the UI design.
document.querySelectorAll('.knob').forEach((el) => {
  const p = el.dataset.p;
  el.innerHTML = `<label>${LABELS[p]}<input type="range" min="0" max="1" step="0.001"></label><output></output>`;
  const input = el.querySelector('input');
  input.value = saved[p] ?? defaults()[p];
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    if (engine) engine.set(p, v);
    saved[p] = v;
    localStorage.setItem(STORE, JSON.stringify(saved));
    showValue(el, p, v);
  });
  showValue(el, p, parseFloat(input.value));
});

const octave = $('octave');
octave.checked = !!saved.octave;
octave.addEventListener('change', () => {
  if (engine) engine.set('octave', octave.checked);
  saved.octave = octave.checked;
  localStorage.setItem(STORE, JSON.stringify(saved));
});

function defaults() {
  return { fuzz: 0.5, tone: 0.6, time: 0.69, repeats: 0.5, mix: 0.5, heat: 0.3, level: 0.7 };
}

function showValue(el, p, v) {
  const out = el.querySelector('output');
  if (p === 'time') {
    const ms = Math.round(20 * Math.pow(1500 / 20, v));
    out.textContent = `${ms} ms`;
    $('display').textContent = ms;
  } else {
    out.textContent = Math.round(v * 100);
  }
}

$('start').addEventListener('click', start);

async function start() {
  $('start').disabled = true;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.resume();
    engine = new VolcanoEngine(ctx);
    document.querySelectorAll('.knob').forEach((el) => {
      engine.set(el.dataset.p, parseFloat(el.querySelector('input').value));
    });
    engine.set('octave', octave.checked);
    await openInput(saved.inDevice);
    await listDevices();
    engine.setChannel(parseChannel($('inChannel').value));
    $('devices').classList.remove('hidden');
    $('start').textContent = 'Volcano działa';
    requestAnimationFrame(tick);
  } catch (err) {
    $('start').disabled = false;
    $('start').textContent = 'Spróbuj jeszcze raz';
    alert(`Nie udało się włączyć wejścia audio: ${err.message}`);
  }
}

async function openInput(deviceId) {
  if (stream) stream.getTracks().forEach((t) => t.stop());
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
    o.textContent = d.label || `urządzenie ${i + 1}`;
    if (d.deviceId === selected) o.selected = true;
    select.appendChild(o);
  });
}

function parseChannel(v) {
  return v === 'both' ? 'both' : parseInt(v, 10);
}

function showLatency(inputLatency) {
  const out = engine.latencyMs();
  const inp = Math.round((inputLatency || 0) * 1000);
  const total = out + inp;
  const el = $('latency');
  el.textContent = `${total} ms`;
  el.className = total <= 12 ? 'ok' : total <= 25 ? 'warn' : 'bad';
}

$('inDevice').addEventListener('change', async (e) => {
  saved.inDevice = e.target.value;
  localStorage.setItem(STORE, JSON.stringify(saved));
  await openInput(e.target.value);
});
$('inChannel').addEventListener('change', (e) => {
  saved.inChannel = e.target.value;
  localStorage.setItem(STORE, JSON.stringify(saved));
  engine?.setChannel(parseChannel(e.target.value));
});
$('outDevice').addEventListener('change', (e) => {
  saved.outDevice = e.target.value;
  localStorage.setItem(STORE, JSON.stringify(saved));
  ctx?.setSinkId(e.target.value).then(() => showLatency(stream?.getAudioTracks()[0].getSettings().latency));
});

// COOL: hold the button or the C key.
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
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'c' || e.key === 'C') coolOff();
});

// Meters. Eruption = the loop stays loud while the guitar is quiet.
let quietFor = 0;
let last = performance.now();
function tick(now) {
  const dt = (now - last) / 1000;
  last = now;
  const { inputPeak, loopRms } = engine.readState();
  const led = $('signalLed');
  led.className = 'led' + (inputPeak > 0.98 ? ' clip' : inputPeak > 0.01 ? ' on' : '');
  led.style.opacity = inputPeak > 0.01 ? Math.min(1, 0.4 + inputPeak * 3) : 1;
  const h = Math.min(1, Math.sqrt(loopRms) * 1.6);
  $('magma').style.height = `${h * 100}%`;
  quietFor = inputPeak < 0.02 ? quietFor + dt : 0;
  $('eruptLed').classList.toggle('erupt', loopRms > 0.12 && quietFor > 1.5);
  requestAnimationFrame(tick);
}
