// Volcano audio engine: fuzz inside the delay feedback loop.
// All knob values come in as 0..1 and are mapped here.

const CURVE_SIZE = 4096;
const FUZZ_SCALE = 30; // internal drive of the fuzz curve
const HEAT_SCALE = 12; // internal drive of the loop curve
const SMOOTH = 0.03; // default time constant for parameter changes (s)

function makeCurve(fn) {
  const curve = new Float32Array(CURVE_SIZE);
  for (let i = 0; i < CURVE_SIZE; i++) {
    const x = (i / (CURVE_SIZE - 1)) * 2 - 1;
    curve[i] = fn(x);
  }
  return curve;
}

// Asymmetric fuzz: soft on the positive side, harder and lower on the
// negative side. The asymmetry adds even harmonics, like a biased transistor.
function fuzzShape(u) {
  return u >= 0 ? Math.tanh(u) : -0.85 * (1 - Math.exp(1.6 * u));
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const expMap = (t, lo, hi) => lo * Math.pow(hi / lo, t);

export class VolcanoEngine {
  constructor(ctx) {
    this.ctx = ctx;
    this.params = {
      fuzz: 0.5, tone: 0.6, octave: false,
      time: 0.69, repeats: 0.5, mix: 0.5,
      heat: 0.3, level: 0.7,
    };
    this.cooling = false;
    this.on = true;
    this.build();
  }

  build() {
    const c = this.ctx;
    const g = (v = 1) => { const n = c.createGain(); n.gain.value = v; return n; };
    const filt = (type, f, q = 0.707) => {
      const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n;
    };

    // Input: two channels of the interface, mixed by the channel selector.
    this.splitter = c.createChannelSplitter(2);
    this.ch = [g(0), g(1)];
    this.input = g(2); // fixed pre-gain: guitar signals arrive quite low
    this.splitter.connect(this.ch[0], 0);
    this.splitter.connect(this.ch[1], 1);
    this.ch.forEach((n) => n.connect(this.input));
    this.inputMeter = c.createAnalyser();
    this.inputMeter.fftSize = 1024;
    this.input.connect(this.inputMeter);

    // Octave up: full-wave rectifier, then remove the DC it creates.
    this.octDry = g(1);
    this.octWet = g(0);
    this.rectifier = c.createWaveShaper();
    this.rectifier.curve = makeCurve((x) => Math.abs(x) * 1.6 - 0.3);
    this.rectifier.oversample = '4x';
    const octHP = filt('highpass', 60);
    this.input.connect(this.octDry);
    this.input.connect(this.rectifier).connect(octHP).connect(this.octWet);
    this.preFuzz = g(1);
    this.octDry.connect(this.preFuzz);
    this.octWet.connect(this.preFuzz);

    // Fuzz: tighten the lows, drive, shape, makeup, tone.
    const tight = filt('highpass', 90);
    this.fuzzDrive = g(0.1);
    this.fuzzShaper = c.createWaveShaper();
    this.fuzzShaper.curve = makeCurve((x) => fuzzShape(x * FUZZ_SCALE));
    this.fuzzShaper.oversample = '4x';
    this.fuzzMakeup = g(1);
    this.toneLP = filt('lowpass', 4000, 0.9);
    this.preFuzz.connect(tight).connect(this.fuzzDrive).connect(this.fuzzShaper)
      .connect(this.fuzzMakeup).connect(this.toneLP);

    // Delay with the fuzz inside its feedback loop.
    this.loopSum = g(1);
    this.delay = c.createDelay(2.0);
    this.delay.delayTime.value = 0.45;
    this.feedback = g(0.5);
    this.heatDrive = g(0.1);
    this.heatShaper = c.createWaveShaper();
    this.heatShaper.curve = makeCurve((x) => Math.tanh(x * HEAT_SCALE));
    this.heatShaper.oversample = '2x';
    this.heatMakeup = g(1);
    this.loopLP = filt('lowpass', 3500);
    this.loopHP = filt('highpass', 45);
    this.toneLP.connect(this.loopSum);
    this.loopSum.connect(this.delay);
    this.delay.connect(this.feedback).connect(this.heatDrive).connect(this.heatShaper)
      .connect(this.heatMakeup).connect(this.loopLP).connect(this.loopHP).connect(this.loopSum);

    // Slow wobble of the delay time keeps the loop moving (tape-like).
    this.wobble = c.createOscillator();
    this.wobble.frequency.value = 0.23;
    const wobbleDepth = g(0.0012);
    this.wobble.connect(wobbleDepth).connect(this.delay.delayTime);
    this.wobble.start();

    this.loopMeter = c.createAnalyser();
    this.loopMeter.fftSize = 2048;
    this.delay.connect(this.loopMeter);

    // Output: mix, level, limiter.
    this.dryOut = g(0.7);
    this.wetOut = g(0.7);
    this.toneLP.connect(this.dryOut);
    this.delay.connect(this.wetOut);
    this.level = g(0.5);
    this.dryOut.connect(this.level);
    this.wetOut.connect(this.level);
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    // ON/OFF like a pedal: OFF lets the clean guitar through (bypass).
    this.fxOut = g(1);
    this.bypass = g(0);
    this.level.connect(this.fxOut).connect(this.limiter);
    this.input.connect(this.bypass).connect(this.limiter); // input has a pre-gain of 2
    this.limiter.connect(c.destination);

    this.meterBuf = new Float32Array(2048);
    Object.keys(this.params).forEach((k) => this.set(k, this.params[k]));
  }

  connectStream(stream) {
    if (this.source) this.source.disconnect();
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.splitter);
  }

  // which: 0 = input 1, 1 = input 2, 'both'
  setChannel(which) {
    const t = this.ctx.currentTime;
    const a = which === 'both' ? 0.7 : which === 0 ? 1 : 0;
    const b = which === 'both' ? 0.7 : which === 1 ? 1 : 0;
    this.ch[0].gain.setTargetAtTime(a, t, SMOOTH);
    this.ch[1].gain.setTargetAtTime(b, t, SMOOTH);
  }

  set(name, value) {
    this.params[name] = value;
    const t = this.ctx.currentTime;
    const p = this.params;
    switch (name) {
      case 'fuzz': {
        // Effective drive 0.8..120 (exponential), makeup keeps loudness similar.
        const drive = expMap(value, 0.8, 120);
        this.fuzzDrive.gain.setTargetAtTime(drive / FUZZ_SCALE, t, SMOOTH);
        const makeup = clamp(0.9 / Math.tanh(drive * 0.25), 1, 4);
        this.fuzzMakeup.gain.setTargetAtTime(makeup * 0.6, t, SMOOTH);
        break;
      }
      case 'tone': {
        this.toneLP.frequency.setTargetAtTime(expMap(value, 700, 9000), t, SMOOTH);
        if (!this.cooling) this.loopLP.frequency.setTargetAtTime(this.loopCutoff(), t, SMOOTH);
        break;
      }
      case 'octave': {
        this.octWet.gain.setTargetAtTime(value ? 0.8 : 0, t, SMOOTH);
        this.octDry.gain.setTargetAtTime(value ? 0.35 : 1, t, SMOOTH);
        break;
      }
      case 'time': {
        // Slower glide than other params: turning TIME bends the pitch of the repeats.
        this.delay.delayTime.setTargetAtTime(this.timeMs() / 1000, t, 0.12);
        break;
      }
      case 'repeats':
        if (!this.cooling && this.on) this.feedback.gain.setTargetAtTime(this.feedbackGain(), t, SMOOTH);
        break;
      case 'mix': {
        const a = value * Math.PI / 2;
        this.dryOut.gain.setTargetAtTime(Math.cos(a), t, SMOOTH);
        this.wetOut.gain.setTargetAtTime(Math.sin(a) * 1.1, t, SMOOTH);
        break;
      }
      case 'heat': {
        // Loop curve is tanh(k·x)/tanh(k): ceiling stays at 1, small-signal gain
        // k/tanh(k) grows with heat. Above ~1/REPEATS the loop feeds itself.
        const k = expMap(value, 0.25, 9);
        this.heatDrive.gain.setTargetAtTime(k / HEAT_SCALE, t, SMOOTH);
        this.heatMakeup.gain.setTargetAtTime(1 / Math.tanh(k), t, SMOOTH);
        if (!this.cooling) this.loopLP.frequency.setTargetAtTime(this.loopCutoff(), t, SMOOTH);
        break;
      }
      case 'level':
        this.level.gain.setTargetAtTime(value * value * 1.2, t, SMOOTH);
        break;
    }
  }

  timeMs() { return Math.round(expMap(this.params.time, 20, 1500)); }
  feedbackGain() { return Math.pow(this.params.repeats, 0.6); }
  loopCutoff() {
    // Darker with low TONE; hotter loops keep a little more top end.
    return expMap(this.params.tone, 900, 7000) * (0.8 + 0.4 * this.params.heat);
  }

  // Hold to cool: drain the loop and darken it, instead of cutting.
  cool(on) {
    this.cooling = on;
    const t = this.ctx.currentTime;
    if (on) {
      this.feedback.gain.setTargetAtTime(0, t, 0.35);
      this.loopLP.frequency.setTargetAtTime(250, t, 0.25);
    } else {
      this.feedback.gain.setTargetAtTime(this.on ? this.feedbackGain() : 0, t, 0.2);
      this.loopLP.frequency.setTargetAtTime(this.loopCutoff(), t, 0.2);
    }
  }

  // ON: effect in. OFF: clean guitar through, the loop is drained so it
  // starts empty next time.
  setOn(on) {
    this.on = on;
    const t = this.ctx.currentTime;
    this.fxOut.gain.setTargetAtTime(on ? 1 : 0, t, 0.015);
    this.bypass.gain.setTargetAtTime(on ? 0 : 0.5, t, 0.015);
    if (on) {
      this.feedback.gain.setTargetAtTime(this.cooling ? 0 : this.feedbackGain(), t + 0.05, 0.05);
    } else {
      this.feedback.gain.cancelScheduledValues(t);
      this.feedback.gain.setTargetAtTime(0, t, 0.02);
    }
  }

  // Panic: silence the loop almost instantly.
  panic() {
    const t = this.ctx.currentTime;
    const back = t + 2; // the loop is empty by then; restore quietly
    for (const prm of [this.feedback.gain, this.wetOut.gain]) {
      prm.cancelScheduledValues(t);
      prm.setTargetAtTime(0, t, 0.01);
    }
    this.feedback.gain.setTargetAtTime(this.cooling || !this.on ? 0 : this.feedbackGain(), back, 0.2);
    this.wetOut.gain.setTargetAtTime(Math.sin(this.params.mix * Math.PI / 2) * 1.1, back, 0.2);
  }

  peak(analyser) {
    const buf = this.meterBuf.subarray(0, analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    let p = 0;
    for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i]));
    return p;
  }

  rms(analyser) {
    const buf = this.meterBuf.subarray(0, analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  // Data for the meters now and for the light animation later.
  readState() {
    return {
      inputPeak: this.peak(this.inputMeter),
      loopRms: this.rms(this.loopMeter),
    };
  }

  latencyMs() {
    const c = this.ctx;
    return Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000);
  }
}
