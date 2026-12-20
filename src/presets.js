// Factory presets. Values are knob positions (0..1); LEVEL is left alone so a
// preset never jumps the volume. Review every preset whenever the engine's
// mappings change, so each one still sounds the way its name says.
//
// Time knob ↔ ms: ms = 20 · 75^t, so t = ln(ms / 20) / ln(75).

const t = (ms) => +(Math.log(ms / 20) / Math.log(75)).toFixed(3);

export const PRESETS = [
  {
    name: 'Cold Rock',
    note: 'Little fuzz, plain echo: hear the delay on its own.',
    params: { fuzz: 0.1, tone: 0.7, octave: false, time: t(400), repeats: 0.45, mix: 0.4, heat: 0.05 },
  },
  {
    name: 'Ember',
    note: 'Fuzz with a short slapback that dies quickly.',
    params: { fuzz: 0.55, tone: 0.6, octave: false, time: t(120), repeats: 0.25, mix: 0.35, heat: 0.2 },
  },
  {
    name: 'Lava Flow',
    note: 'Long, dark repeats that cool slowly.',
    params: { fuzz: 0.45, tone: 0.35, octave: false, time: t(550), repeats: 0.6, mix: 0.55, heat: 0.25 },
  },
  {
    name: 'Octave Ash',
    note: 'Octave fuzz with tight, metallic repeats.',
    params: { fuzz: 0.7, tone: 0.5, octave: true, time: t(60), repeats: 0.45, mix: 0.45, heat: 0.3 },
  },
  {
    name: 'Endless',
    note: 'Repeats never die: an ambient bed to play over. Hold COOL to end it.',
    params: { fuzz: 0.3, tone: 0.45, octave: false, time: t(800), repeats: 1, mix: 0.7, heat: 0.15 },
  },
  {
    name: 'Eruption',
    note: 'One note is enough: the loop feeds itself and erupts.',
    params: { fuzz: 0.8, tone: 0.65, octave: false, time: t(330), repeats: 0.75, mix: 0.6, heat: 0.75 },
  },
];
