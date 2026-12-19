import { boostSoundOf, isRaceOver, roster, type BoostSound, type CarProfile, type RaceRun } from "@redline/shared";
import { displayRpm } from "../rpm";

// One engine's synth: a shaped tone, a low rumble and pulsed noise, all run through soft distortion.
// Ported from V19. Nodes are built once; each frame only nudges their frequencies and volume.
type EngineVoice = {
  readonly osc: OscillatorNode;
  readonly low: OscillatorNode;
  readonly lowGain: GainNode;
  readonly pulseOsc: OscillatorNode;
  readonly noiseBand: BiquadFilterNode;
  readonly noiseMix: GainNode;
  readonly filter: BiquadFilterNode;
  readonly vol: GainNode;
  // Forced induction, silent on naturally aspirated cars:
  readonly whine: OscillatorNode; // supercharged: the blower's whine, pitched with the crank
  readonly whineBand: BiquadFilterNode; // where the whine sings: lower for a roots blower, higher for a procharger
  readonly whineGain: GainNode;
  readonly spool: OscillatorNode; // turbo: the whistle as boost builds
  readonly spoolGain: GainNode;
  readonly flutterLfo: OscillatorNode; // turbo: the blow-off flutter on a shift ("stu-tu-tu")
  readonly flutterBand: BiquadFilterNode; // the flutter's hiss: bright for twin-scroll, low for a diesel puff
  readonly flutterEnv: GainNode;
  carId: string | null; // which car this voice is shaped for
  boost: number; // 0 … 1: how much boost the turbo has built (it lags the revs, and dumps on a shift)
  wasShifting: boolean; // last frame was mid-shift: the flutter fires on the way in
  lastClockS: number;
};

export type SoundSystem = {
  readonly ctx: AudioContext;
  readonly voices: readonly EngineVoice[]; // [0] is you, [1] is the rival
  readonly bus: GainNode; // the final mix: engines and cues all end here
  readonly tap: MediaStreamAudioDestinationNode | null; // the same mix as a stream, for the race video
  muted: boolean;
};

// Two seconds of white noise from a fixed seed, so every engine's texture is the same each run.
const noiseBuffer = (ctx: AudioContext): AudioBuffer => {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 21453;
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    samples[i] = seed / 2147483648 - 1;
  }
  return buffer;
};

// tanh curve: rounds off peaks like an overdriven speaker, which adds grit.
const softClipCurve = (): Float32Array<ArrayBuffer> => {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (2 * i) / (curve.length - 1) - 1;
    curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
  }
  return curve;
};

const createVoice = (
  ctx: AudioContext, out: AudioNode, noise: AudioBuffer, curve: Float32Array<ArrayBuffer>, pan: number, noiseOffsetS: number,
): EngineVoice => {
  const vol = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const osc = ctx.createOscillator();
  const low = ctx.createOscillator();
  const lowGain = ctx.createGain();
  const synth = ctx.createGain();
  const grit = ctx.createWaveShaper();
  const noiseSrc = ctx.createBufferSource();
  const noiseBand = ctx.createBiquadFilter();
  const pulse = ctx.createGain();
  const pulseOsc = ctx.createOscillator();
  const pulseDepth = ctx.createGain();
  const noiseMix = ctx.createGain();
  const panner = ctx.createStereoPanner();

  vol.gain.value = 0;
  synth.gain.value = 0.68;
  grit.curve = curve;
  grit.oversample = "2x";
  filter.type = "lowpass";
  filter.Q.value = 1.6;
  low.type = "triangle";
  noiseSrc.buffer = noise;
  noiseSrc.loop = true;
  noiseBand.type = "bandpass";
  noiseBand.frequency.value = 240;
  noiseBand.Q.value = 0.85;
  pulse.gain.value = 0.55;
  pulseOsc.type = "sine";
  pulseDepth.gain.value = 0.4;
  noiseMix.gain.value = 0.4;
  panner.pan.value = pan;

  // Supercharger whine: a tone narrowed to a singing band, after the engine's lowpass so it comes through.
  // Its wave and band width are the car's (breathe): round and wide for a smooth hum, never a harsh buzz.
  const whine = ctx.createOscillator();
  const whineBand = ctx.createBiquadFilter();
  const whineGain = ctx.createGain();
  whine.type = "triangle";
  whineBand.type = "bandpass";
  whineBand.Q.value = 1.5;
  whineGain.gain.value = 0;
  whine.connect(whineBand).connect(whineGain).connect(vol);
  whine.frequency.value = 1000;
  whineBand.frequency.value = 3000;

  // Turbo spool: a pure whistle that climbs with boost.
  const spool = ctx.createOscillator();
  const spoolGain = ctx.createGain();
  spool.type = "sine";
  spoolGain.gain.value = 0;
  spool.connect(spoolGain).connect(vol);

  // Blow-off flutter: hissing noise chopped about 20 times a second, then a quick fade. It goes straight to the
  // pan (not through vol), because vol dips during a shift and the flutter is the sound of the shift.
  const flutterSrc = ctx.createBufferSource();
  const flutterBand = ctx.createBiquadFilter();
  const flutterChop = ctx.createGain();
  const flutterLfo = ctx.createOscillator();
  const flutterDepth = ctx.createGain();
  const flutterEnv = ctx.createGain();
  flutterSrc.buffer = noise;
  flutterSrc.loop = true;
  flutterBand.type = "bandpass";
  flutterBand.frequency.value = 1500;
  flutterBand.Q.value = 1.1;
  flutterChop.gain.value = 0.5;
  flutterLfo.type = "square";
  flutterLfo.frequency.value = 21;
  flutterDepth.gain.value = 0.5; // the chop swings the gain 0 … 1
  flutterEnv.gain.value = 0;
  flutterSrc.connect(flutterBand).connect(flutterChop).connect(flutterEnv).connect(panner);
  flutterLfo.connect(flutterDepth).connect(flutterChop.gain);

  // tone + rumble + pulsed noise → grit → lowpass → volume → pan → out
  osc.connect(synth);
  low.connect(lowGain).connect(synth);
  noiseSrc.connect(noiseBand).connect(pulse).connect(noiseMix).connect(synth);
  pulseOsc.connect(pulseDepth).connect(pulse.gain); // the noise throbs with the firing pulses
  synth.connect(grit).connect(filter).connect(vol).connect(panner).connect(out);

  osc.start();
  low.start();
  noiseSrc.start(0, noiseOffsetS);
  pulseOsc.start();
  whine.start();
  spool.start();
  flutterSrc.start(0, noiseOffsetS + 0.71);
  flutterLfo.start();
  return {
    osc, low, lowGain, pulseOsc, noiseBand, noiseMix, filter, vol, whine, whineBand, whineGain, spool, spoolGain, flutterLfo, flutterBand, flutterEnv,
    carId: null, boost: 0, wasShifting: false, lastClockS: 0,
  };
};

// A stream of the mix for MediaRecorder. Older browsers lack it: the video is then silent.
const recorderTap = (ctx: AudioContext): MediaStreamAudioDestinationNode | null => {
  try {
    return ctx.createMediaStreamDestination();
  } catch {
    return null;
  }
};

// Browsers start audio suspended until the first tap. Call resumeSound from a tap or key press.
export const createSoundSystem = (): SoundSystem | null => {
  try {
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0.72;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    // One bus feeds both the speakers and the recorder tap, so the video hears what you hear.
    const bus = ctx.createGain();
    master.connect(compressor).connect(bus).connect(ctx.destination);
    const tap = recorderTap(ctx);
    if (tap) bus.connect(tap);
    const noise = noiseBuffer(ctx);
    const curve = softClipCurve();
    const voices = [
      createVoice(ctx, master, noise, curve, -0.25, 0),
      createVoice(ctx, master, noise, curve, 0.35, 0.137),
    ];
    return { ctx, voices, bus, tap, muted: false };
  } catch (error) {
    console.warn("Engine audio unavailable", error);
    return null;
  }
};

export const resumeSound = (sound: SoundSystem): void => {
  if (sound.ctx.state === "suspended") sound.ctx.resume().catch(() => {});
};

// Gives a voice this car's character: cylinder count sets the firing harmonics, timbre the tone.
const shapeVoice = (ctx: AudioContext, voice: EngineVoice, car: CarProfile): void => {
  if (voice.carId === car.id) return;
  voice.carId = car.id;
  const cylinders = car.cylinderCount;
  const timbre = car.soundTimbre;
  const firing = cylinders === 2 ? 6 : cylinders;
  const phaseSeed = car.engineName.startsWith("VQ37") ? 22
    : car.engineName.startsWith("VR30") ? 24
    : Math.max(0, roster.findIndex((c) => c.id === car.id));
  const real = new Float32Array(33);
  const imag = new Float32Array(33);
  for (let i = 1; i < 33; i++) {
    const order = i / firing;
    const fire = Math.abs(order - Math.round(order)) < 0.001
      ? 0.72 * Math.pow(0.19 + timbre * 0.18, Math.round(order) - 1)
      : 0;
    const rumble = i === 1 ? 0.58 : i === 2 ? 0.64 : i === 3 ? 0.3 : i === 4 ? 0.16 : 0.022 / Math.sqrt(i);
    imag[i] = fire + rumble * (1.13 - timbre * 0.37);
    real[i] = imag[i]! * 0.28 * Math.sin(i * (1.1 + phaseSeed * 0.13));
  }
  voice.osc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
  voice.lowGain.gain.value = 0.42 + (1 - timbre) * 0.35;
  voice.noiseMix.gain.value = 0.48 + (1 - timbre) * 0.24;
};

// How each boost sound behaves. spool: the whistle's pitch at no boost and how far it climbs, and its loudness.
// build/from: how fast boost comes in and from how far up the revs. flutter: the blow-off on a shift (the chop rate
// at the start and end, how long it lasts, where its hiss sits, how loud). whine: a blower's pitch per rpm, its wave
// (triangle and sine are round, sawtooth has an edge), where it sings and how wide (q: lower is smoother),
// how loud, and how hard it climbs with the revs (the power).
type BoostVoice = {
  readonly spool: { readonly base: number; readonly climb: number; readonly gain: number };
  readonly build: number;
  readonly from: number;
  readonly flutter: {
    readonly start: number; readonly end: number; readonly lengthS: number; readonly band: number; readonly gain: number;
    readonly delayS?: number; // how long after the shift starts it lets go (a ProCharger's hiss comes after the shift)
  } | null;
  readonly whine: {
    readonly perRpm: number; readonly wave: OscillatorType; readonly band: number; readonly q: number; readonly gain: number; readonly power: number;
  } | null;
};

const NO_SPOOL = { base: 0, climb: 0, gain: 0 };

const BOOST_VOICES: Record<BoostSound, BoostVoice> = {
  // ── Turbos (these were right: the variants only shift pitch and weight) ──
  // a big single: loud high whistle, long "stu-tu-tu" that slows as it empties
  garrett: { spool: { base: 1600, climb: 5200, gain: 0.16 }, build: 2.2, from: 0.35, flutter: { start: 18, end: 11, lengthS: 0.5, band: 1500, gain: 0.32 }, whine: null },
  // twin-scroll: on boost sooner, a lower whistle, a short crisp flutter
  twinScroll: { spool: { base: 1400, climb: 4200, gain: 0.11 }, build: 3.4, from: 0.28, flutter: { start: 28, end: 20, lengthS: 0.25, band: 2200, gain: 0.26 }, whine: null },
  // a factory twin-turbo: a softer, lower whistle and a quick muted flutter (the valve recirculates)
  oemTwin: { spool: { base: 1200, climb: 3300, gain: 0.08 }, build: 3.8, from: 0.25, flutter: { start: 24, end: 16, lengthS: 0.22, band: 1300, gain: 0.16 }, whine: null },
  // a big turbo's compressor surge: a long heavy "stu-tu-tu-tu", then a loud "vrrr" as it spools back up
  surge: { spool: { base: 1500, climb: 5600, gain: 0.19 }, build: 2, from: 0.35, flutter: { start: 13, end: 8, lengthS: 0.75, band: 1150, gain: 0.4 }, whine: null },
  // the "sneeze": a sharp "pssht-chu" from the blow-off valve, short and bright
  sneeze: { spool: { base: 1500, climb: 4600, gain: 0.12 }, build: 3, from: 0.3, flutter: { start: 45, end: 30, lengthS: 0.16, band: 3200, gain: 0.42 }, whine: null },
  // a darker turbo: a deep low whistle and a slow low flutter
  darkTurbo: { spool: { base: 850, climb: 2700, gain: 0.15 }, build: 2.4, from: 0.3, flutter: { start: 15, end: 9, lengthS: 0.45, band: 850, gain: 0.3 }, whine: null },
  // diesel: a deep whoosh as it spools, a low puff on a shift
  diesel: { spool: { base: 500, climb: 1400, gain: 0.2 }, build: 1.4, from: 0.2, flutter: { start: 7, end: 5, lengthS: 0.3, band: 450, gain: 0.3 }, whine: null },
  // ── Superchargers: belt-driven, so no lag, and all of them round (no harsh buzz) ──
  // the big aggressive one (Hellcat, Demon): the loudest, with a little edge, but a wide soft band
  hellcat: { spool: NO_SPOOL, build: 8, from: 0, flutter: null, whine: { perRpm: 0.55, wave: "sawtooth", band: 2600, q: 2.2, gain: 0.38, power: 2 } },
  // Whipple / Eaton TVS (GT500, ZL1): a clear singing whine, smooth
  twinScrew: { spool: NO_SPOOL, build: 8, from: 0, flutter: null, whine: { perRpm: 0.62, wave: "triangle", band: 2300, q: 1.6, gain: 0.32, power: 2 } },
  // a classic roots blower (Cobra, Terminator): a low round hum
  roots: { spool: NO_SPOOL, build: 8, from: 0, flutter: null, whine: { perRpm: 0.4, wave: "triangle", band: 1500, q: 1.2, gain: 0.28, power: 2 } },
  // factory luxury blowers (Audi 3.0T, Range Rover 5.0, CT5-V): a muted hum you feel more than hear
  luxury: { spool: NO_SPOOL, build: 8, from: 0, flutter: null, whine: { perRpm: 0.48, wave: "sine", band: 1800, q: 1, gain: 0.16, power: 2 } },
  // a big blower down low: a deep, smooth hum
  darkBlower: { spool: NO_SPOOL, build: 8, from: 0, flutter: null, whine: { perRpm: 0.3, wave: "sine", band: 1000, q: 0.9, gain: 0.32, power: 2 } },
  // procharger: centrifugal, so the whine "vroooom"s up hard with the revs; just after the shift the bypass valve
  // lets the charge go as a long smooth "kishhhhh" (the chop runs too fast to hear, so it's a clean hiss)
  procharger: { spool: NO_SPOOL, build: 8, from: 0.2, flutter: { start: 1800, end: 1800, lengthS: 0.8, band: 3400, gain: 0.3, delayS: 0.12 }, whine: { perRpm: 0.9, wave: "triangle", band: 3200, q: 1.5, gain: 0.42, power: 3 } },
};

// Each car's own slight pitch: 0.9 … 1.1 from its id, so two cars with the same kind of boost still differ.
const pitchOf = (car: CarProfile): number => {
  let h = 0;
  for (const ch of car.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 0.9 + ((h % 1000) / 1000) * 0.2;
};

// Forced induction, every frame. A blower's whine rides the revs, louder as they climb (it's belt-driven, so
// there's no lag). A turbo's boost builds behind the revs, the whistle climbs with it, and on each shift the
// boost dumps through the blow-off valve. What each of those sounds like comes from the car's boost sound.
const breathe = (
  ctx: AudioContext, voice: EngineVoice, car: CarProfile, rpm: number, pulling: boolean, shifting: boolean, proximity: number, clockS: number,
): void => {
  const now = ctx.currentTime;
  const dt = Math.min(0.1, Math.max(0, clockS - voice.lastClockS));
  voice.lastClockS = clockS;
  const revs = Math.min(1, rpm / car.redlineRpm);
  const kind = boostSoundOf(car);
  const sound = kind ? BOOST_VOICES[kind] : null;
  const pitch = pitchOf(car);

  // Blower whine (roots, procharger)
  const whine = sound?.whine ?? null;
  if (whine && voice.whine.type !== whine.wave) voice.whine.type = whine.wave; // only when the car changes
  voice.whine.frequency.setTargetAtTime(Math.max(200, rpm * (whine?.perRpm ?? 0.5) * pitch), now, 0.02);
  voice.whineBand.frequency.setTargetAtTime((whine?.band ?? 2000) * pitch, now, 0.05);
  voice.whineBand.Q.setTargetAtTime(whine?.q ?? 1.5, now, 0.05);
  voice.whineGain.gain.setTargetAtTime(whine && pulling ? 0.06 + whine.gain * Math.pow(revs, whine.power) : whine ? 0.03 : 0, now, 0.03);

  // Boost: follows the revs from `from` up, with lag (`build`), and only on throttle.
  const target = sound && pulling ? Math.min(1, Math.max(0, (revs - sound.from) / (1 - sound.from - 0.1))) : 0;
  voice.boost += (target - voice.boost) * Math.min(1, dt * (target > voice.boost ? (sound?.build ?? 2.2) : 6));
  const spool = sound?.spool;
  voice.spool.frequency.setTargetAtTime(((spool?.base ?? 1600) + voice.boost * (spool?.climb ?? 0)) * pitch, now, 0.03);
  voice.spoolGain.gain.setTargetAtTime(spool ? spool.gain * voice.boost * voice.boost : 0, now, 0.04);

  // The shift starts: the blow-off lets go. Stronger with more boost; the rival's is quieter at a distance.
  const flutter = sound?.flutter ?? null;
  if (flutter && shifting && !voice.wasShifting && voice.boost > 0.25) {
    const peak = (0.18 + flutter.gain * voice.boost) * proximity;
    const at = now + (flutter.delayS ?? 0); // when the valve lets go: at once, or just after the shift
    voice.flutterBand.frequency.setValueAtTime(flutter.band * pitch, at);
    voice.flutterLfo.frequency.cancelScheduledValues(now);
    voice.flutterLfo.frequency.setValueAtTime((flutter.start + voice.boost * 8) * pitch, at); // a slightly different chatter per car
    voice.flutterLfo.frequency.linearRampToValueAtTime(flutter.end * pitch, at + flutter.lengthS * 0.9); // the flutter slows as it empties
    voice.flutterEnv.gain.cancelScheduledValues(now);
    voice.flutterEnv.gain.setValueAtTime(0.0001, now);
    voice.flutterEnv.gain.setValueAtTime(peak, at);
    voice.flutterEnv.gain.exponentialRampToValueAtTime(0.0001, at + flutter.lengthS);
    voice.boost *= 0.25; // the boost is gone: it has to build again in the next gear
  }
  voice.wasShifting = shifting;
};

// Engines off: before the race starts, and whenever a race is thrown away mid-run.
export const silenceEngines = (sound: SoundSystem): void => {
  for (const voice of sound.voices) voice.vol.gain.setTargetAtTime(0, sound.ctx.currentTime, 0.025);
};

// Called every frame: follows each car's RPM. The rival fades as it pulls away or falls behind.
export const updateEngines = (sound: SoundSystem, run: RaceRun, playerIndex: number, clockS: number): void => {
  const now = sound.ctx.currentTime;
  const player = run.racers[playerIndex];
  const rival = run.racers.find((_, i) => i !== playerIndex);
  const active = !sound.muted && !isRaceOver(run);

  sound.voices.forEach((voice, i) => {
    const racer = i === 0 ? player : rival;
    if (!racer || !player) {
      voice.vol.gain.setTargetAtTime(0, now, 0.025);
      return;
    }
    const { car } = racer.racer.driver;
    shapeVoice(sound.ctx, voice, car);

    const rpm = displayRpm(racer, run);
    const rev = rpm / 60;
    const cylinders = car.cylinderCount;
    const wobble = 1 + 0.008 * Math.sin(clockS * 47 + i * 2) + 0.005 * Math.sin(clockS * 71 + i * 4);
    voice.osc.frequency.setTargetAtTime((rev / 2) * wobble, now, 0.025);
    voice.low.frequency.setTargetAtTime(Math.max(24, rev * (cylinders === 2 ? 1 : 0.5)) * wobble, now, 0.04);
    voice.pulseOsc.frequency.setTargetAtTime(rev * (cylinders === 2 ? 3 : cylinders / 2) * wobble, now, 0.025);
    voice.noiseBand.frequency.setTargetAtTime(165 + rpm * 0.025 + car.soundTimbre * 45, now, 0.04);
    voice.filter.frequency.setTargetAtTime(180 + rpm * (0.05 + car.soundTimbre * 0.08), now, 0.035);

    const gapM = Math.abs(player.state.distanceM - racer.state.distanceM);
    const proximity = i === 0 ? 1 : 0.38 / (1 + gapM / 18);
    const running = active && racer.state.finishTimeS === null;
    const shifting = racer.state.shiftDelayS > 0;
    const level = running ? (shifting ? 0.06 : 0.34) * proximity : 0;
    voice.vol.gain.setTargetAtTime(level, now, 0.025);
    breathe(sound.ctx, voice, car, rpm, running && !shifting, running && shifting, proximity, clockS);
  });
};