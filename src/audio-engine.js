// The Frog Theater — Shared WebAudio Engine
// Modal synthesis bronze & copper bowls (6 detuned inharmonic pairs, felt attack, 32-44s ring),
// sung rim bowls, small copper bell, wooden-tine thumb piano (kalimba) in 4-rest-2 rhythm,
// generated 7-second convolution reverb, bespoke per-act ambient beds, and master limiter.

class FrogAudioEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.muted = false;
    this.masterGain = null;
    this.limiter = null;
    this.dryBus = null;
    this.wetSend = null;
    this.convolver = null;
    this.noiseBuffer = null;

    this.currentBed = null;
    this.currentBedName = "foyer";
    this.bedTimers = [];

    this.activeBowls = [];
    this.maxBowls = 10;
    this.sungVoice = null;

    // Optional external stream tap for video recording
    this.captureDest = null;

    // 6 inharmonic bronze singing bowl modes (including ~1, 2.77, 5.2, 8.2)
    this.modes = [
      { ratio: 1.000, amp: 1.000, beat: 0.24, decayMul: 1.00, attack: 0.068 },
      { ratio: 2.770, amp: 0.420, beat: 0.51, decayMul: 0.62, attack: 0.048 },
      { ratio: 5.200, amp: 0.195, beat: 0.84, decayMul: 0.36, attack: 0.036 },
      { ratio: 8.200, amp: 0.092, beat: 1.18, decayMul: 0.21, attack: 0.028 },
      { ratio: 11.48, amp: 0.040, beat: 1.54, decayMul: 0.12, attack: 0.022 },
      { ratio: 15.12, amp: 0.018, beat: 1.92, decayMul: 0.075, attack: 0.018 }
    ];

    // Warmer copper bowl partial set for Act VII (The Penny)
    this.copperModes = [
      { ratio: 1.000, amp: 1.000, beat: 0.30, decayMul: 1.00, attack: 0.042 },
      { ratio: 2.730, amp: 0.480, beat: 0.58, decayMul: 0.58, attack: 0.032 },
      { ratio: 5.140, amp: 0.240, beat: 0.92, decayMul: 0.34, attack: 0.024 },
      { ratio: 8.120, amp: 0.115, beat: 1.30, decayMul: 0.19, attack: 0.019 },
      { ratio: 11.35, amp: 0.052, beat: 1.65, decayMul: 0.11, attack: 0.015 }
    ];
  }

  ensureContext() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === "suspended" && !document.hidden) {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      this.ctx = new AudioCtx();
    } catch (e) {
      return false;
    }

    const ctx = this.ctx;

    // Master limiter (transparent soft ceiling so nothing is ever harsh or loud)
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -7.0;
    this.limiter.knee.value = 10.0;
    this.limiter.ratio.value = 14.0;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.18;

    this.warmFilter = ctx.createBiquadFilter();
    this.warmFilter.type = "lowpass";
    this.warmFilter.frequency.value = 8800;
    this.warmFilter.Q.value = 0.5;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0.0 : 0.78;

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.86;

    this.wetSend = ctx.createGain();
    this.wetSend.gain.value = 0.42;

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this._buildReverbIR(7.0);

    this.wetFilter = ctx.createBiquadFilter();
    this.wetFilter.type = "lowpass";
    this.wetFilter.frequency.value = 4600;
    this.wetFilter.Q.value = 0.4;

    this.dryBus.connect(this.warmFilter);
    this.wetSend.connect(this.convolver);
    this.convolver.connect(this.wetFilter);
    this.wetFilter.connect(this.warmFilter);

    this.warmFilter.connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    this.noiseBuffer = this._buildPinkNoiseBuffer(6.0);
    this.initialized = true;

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    this.setBed(this.currentBedName);
    return true;
  }

  getCaptureStream() {
    if (!this.ensureContext()) return null;
    if (!this.captureDest && this.ctx.createMediaStreamDestination) {
      this.captureDest = this.ctx.createMediaStreamDestination();
      this.limiter.connect(this.captureDest);
    }
    return this.captureDest ? this.captureDest.stream : null;
  }

  _buildReverbIR(seconds) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);

    let seed = 133791;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      const taps = [0.017, 0.029, 0.043, 0.061, 0.083, 0.112, 0.145, 0.189];
      for (let i = 0; i < taps.length; i++) {
        const idx = Math.floor((taps[i] + ch * 0.0045) * sr);
        if (idx < len) {
          data[idx] += (0.28 / (1 + i * 0.42)) * (i % 2 === 0 ? 1 : -1);
        }
      }

      let lp1 = 0, lp2 = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.pow(1 - i / len, 1.35) * Math.exp(-t * 0.88);
        const fadeIn = Math.min(1, t / 0.045);
        const raw = rand();
        const alpha = Math.max(0.035, 0.34 * Math.exp(-t * 0.42));
        lp1 += alpha * (raw - lp1);
        lp2 += (alpha * 0.72) * (lp1 - lp2);
        data[i] += lp2 * env * fadeIn * 0.42;
      }
    }
    return buf;
  }

  _buildPinkNoiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
      const xLen = Math.floor(ctx.sampleRate * 0.25);
      for (let i = 0; i < xLen; i++) {
        const u = i / xLen;
        out[len - xLen + i] = out[len - xLen + i] * (1 - u) + out[i] * u;
      }
    }
    return buf;
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.initialized && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.78, now, 0.05);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  onVisibilityChange(hidden) {
    if (!this.initialized || !this.ctx) return;
    if (hidden) {
      this.stopSungBowl();
      this.ctx.suspend().catch(() => {});
    } else {
      this.ctx.resume().catch(() => {});
    }
  }

  strikeBowl(freq, velocity = 0.6, pan = 0, ringSec = null, useCopper = false) {
    if (!this.ensureContext()) return;
    if (this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.activeBowls.length >= this.maxBowls) {
      const oldest = this.activeBowls.shift();
      if (oldest && oldest.gain) {
        try {
          oldest.gain.gain.cancelScheduledValues(now);
          oldest.gain.gain.setTargetAtTime(0.0001, now, 0.25);
        } catch (_) {}
      }
    }

    const totalRing = ringSec || (33 + Math.random() * 10);
    const vel = Math.max(0.12, Math.min(1.0, velocity));

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 0.24 * vel;

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = Math.max(-0.75, Math.min(0.75, pan));
      voiceGain.connect(panner);
      panner.connect(this.dryBus);
      panner.connect(this.wetSend);
    } else {
      voiceGain.connect(this.dryBus);
      voiceGain.connect(this.wetSend);
    }

    // Soft felt mallet transient
    const thumpSrc = ctx.createBufferSource();
    thumpSrc.buffer = this.noiseBuffer;
    const thumpFilter = ctx.createBiquadFilter();
    thumpFilter.type = "bandpass";
    thumpFilter.frequency.value = Math.min(680, Math.max(190, freq * (useCopper ? 1.8 : 1.45)));
    thumpFilter.Q.value = 2.4;
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.08 * vel, now + 0.012);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    thumpSrc.connect(thumpFilter);
    thumpFilter.connect(thumpGain);
    thumpGain.connect(voiceGain);
    thumpSrc.start(now, Math.random() * 3.0, 0.1);

    const modeList = useCopper ? this.copperModes : this.modes;
    for (let i = 0; i < modeList.length; i++) {
      const m = modeList[i];
      const f = freq * m.ratio;
      if (f > 7800) continue;

      const beatHz = m.beat * (0.86 + Math.random() * 0.28);
      const modeDur = Math.max(2.0, totalRing * m.decayMul);
      const brightness = i === 0 ? 1.0 : Math.pow(vel, 0.35 + i * 0.12);
      const peakAmp = m.amp * brightness * 0.5;

      const modeGain = ctx.createGain();
      modeGain.gain.setValueAtTime(0.00008, now);
      modeGain.gain.linearRampToValueAtTime(peakAmp, now + m.attack);
      modeGain.gain.exponentialRampToValueAtTime(0.00005, now + m.attack + modeDur);
      modeGain.connect(voiceGain);

      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      oscA.type = "sine";
      oscB.type = "sine";
      oscA.frequency.value = f - beatHz * 0.5;
      oscB.frequency.value = f + beatHz * 0.5;

      oscA.connect(modeGain);
      oscB.connect(modeGain);
      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + m.attack + modeDur + 0.15);
      oscB.stop(now + m.attack + modeDur + 0.15);
    }

    const record = { gain: voiceGain, endTime: now + totalRing + 0.5 };
    this.activeBowls.push(record);
    setTimeout(() => {
      const idx = this.activeBowls.indexOf(record);
      if (idx !== -1) this.activeBowls.splice(idx, 1);
      try {
        voiceGain.disconnect();
        if (panner) panner.disconnect();
      } catch (_) {}
    }, (totalRing + 1.2) * 1000);
  }

  /**
   * Small crisp copper bell when the ferryman accepts the penny in Act VII.
   */
  ringCopperBell(pan = 0.08) {
    if (!this.ensureContext() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const baseF = 880.0; // Clear warm small copper bell
    const bellGain = ctx.createGain();
    bellGain.gain.value = 0.16;

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = pan;
      bellGain.connect(panner);
      panner.connect(this.dryBus);
      panner.connect(this.wetSend);
    } else {
      bellGain.connect(this.dryBus);
      bellGain.connect(this.wetSend);
    }

    const partials = [
      { r: 1.00, a: 1.00, d: 8.5, b: 0.7 },
      { r: 2.76, a: 0.44, d: 4.8, b: 1.3 },
      { r: 5.40, a: 0.18, d: 2.2, b: 2.1 },
      { r: 8.85, a: 0.07, d: 1.0, b: 2.8 }
    ];
    partials.forEach((p) => {
      const f = baseF * p.r;
      if (f > 8400) return;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.a * 0.45, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.00005, now + p.d);
      g.connect(bellGain);

      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = "sine"; o2.type = "sine";
      o1.frequency.value = f - p.b * 0.5;
      o2.frequency.value = f + p.b * 0.5;
      o1.connect(g); o2.connect(g);
      o1.start(now); o2.start(now);
      o1.stop(now + p.d + 0.1); o2.stop(now + p.d + 0.1);
    });
    setTimeout(() => {
      try { bellGain.disconnect(); if (panner) panner.disconnect(); } catch (_) {}
    }, 9500);
  }

  /**
   * Warm wooden-tine thumb piano (kalimba) for Act VII (The Penny).
   */
  pluckThumbPiano(freq, velocity = 0.5, pan = 0) {
    if (!this.ensureContext() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vel = Math.max(0.1, Math.min(1.0, velocity));

    const out = ctx.createGain();
    out.gain.value = 0.18 * vel;
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = Math.max(-0.7, Math.min(0.7, pan));
      out.connect(panner);
      panner.connect(this.dryBus);
      panner.connect(this.wetSend);
    } else {
      out.connect(this.dryBus);
      out.connect(this.wetSend);
    }

    // Fundamental woody-metallic kalimba tine
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, now);
    bodyG.gain.linearRampToValueAtTime(0.85, now + 0.007);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
    bodyG.connect(out);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freq * 1.008, now);
    osc1.frequency.exponentialRampToValueAtTime(freq, now + 0.035);
    osc1.connect(bodyG);
    osc1.start(now);
    osc1.stop(now + 1.65);

    // Metallic tine overtone (~2.95x & 6.2x, short crisp decay)
    [2.95, 6.25].forEach((ratio, i) => {
      const f = freq * ratio;
      if (f > 7600) return;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, now);
      tg.gain.linearRampToValueAtTime(i === 0 ? 0.24 : 0.08, now + 0.004);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + (i === 0 ? 0.22 : 0.07));
      tg.connect(out);
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.connect(tg);
      o.start(now);
      o.stop(now + 0.28);
    });

    setTimeout(() => {
      try { out.disconnect(); if (panner) panner.disconnect(); } catch (_) {}
    }, 2000);
  }

  /**
   * Play the Act VII signature phrase: copper bowl + thumb piano in the rhythm
   * FOUR NOTES, A REST, TWO NOTES.
   */
  playPennyPhrase(scale, rootOffset = 0) {
    if (!this.ensureContext() || this.muted) return;
    const sc = scale && scale.length ? scale : [196.0, 220.0, 261.63, 293.66, 329.63, 392.0, 440.0];
    const pick = (i) => sc[(i + rootOffset) % sc.length];

    // Warm copper bowl underneath beat 1
    this.strikeBowl(pick(0), 0.34, -0.22, 28, true);

    // Thumb piano: 4 notes (0, 0.34, 0.68, 1.02s), rest (1.02..1.84s), 2 notes (1.84, 2.24s)
    const pattern = [
      { t: 0.00, idx: 3, v: 0.42, p: -0.25 },
      { t: 0.34, idx: 4, v: 0.38, p: -0.10 },
      { t: 0.68, idx: 5, v: 0.44, p:  0.10 },
      { t: 1.02, idx: 4, v: 0.36, p:  0.22 },
      // --- rest ---
      { t: 1.84, idx: 3, v: 0.40, p: -0.08 },
      { t: 2.24, idx: 2, v: 0.44, p:  0.14 }
    ];
    pattern.forEach((n) => {
      const id = setTimeout(() => {
        if (!this.muted && this.currentBedName === "penny") {
          this.pluckThumbPiano(pick(n.idx), n.v, n.p);
        }
      }, n.t * 1000);
      this.bedTimers.push(id);
    });
  }

  startSungBowl(freq, targetLevel = 0.22) {
    if (!this.ensureContext()) return;
    if (this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.sungVoice) {
      if (Math.abs(this.sungVoice.freq - freq) < 1.0) {
        this.updateSungBowl(targetLevel);
        return;
      }
      this.stopSungBowl(0.6);
    }

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.0001, now);
    rootGain.gain.linearRampToValueAtTime(targetLevel, now + 2.8);
    rootGain.connect(this.dryBus);
    rootGain.connect(this.wetSend);

    const rimLfo = ctx.createOscillator();
    rimLfo.type = "sine";
    rimLfo.frequency.value = 0.44;
    const rimLfoDepth = ctx.createGain();
    rimLfoDepth.gain.value = targetLevel * 0.28;
    rimLfo.connect(rimLfoDepth);
    rimLfoDepth.connect(rootGain.gain);
    rimLfo.start(now);

    const nodes = [rimLfo, rimLfoDepth, rootGain];
    this.modes.slice(0, 4).forEach((m, idx) => {
      const f = freq * m.ratio;
      if (f > 5000) return;
      const mg = ctx.createGain();
      mg.gain.value = m.amp * (idx === 1 ? 0.65 : 0.45);
      mg.connect(rootGain);

      const beat = m.beat * 0.85;
      const oA = ctx.createOscillator();
      const oB = ctx.createOscillator();
      oA.type = "sine"; oB.type = "sine";
      oA.frequency.value = f - beat * 0.5;
      oB.frequency.value = f + beat * 0.5;
      oA.connect(mg); oB.connect(mg);
      oA.start(now); oB.start(now);
      nodes.push(oA, oB, mg);
    });

    const rubSrc = ctx.createBufferSource();
    rubSrc.buffer = this.noiseBuffer;
    rubSrc.loop = true;
    const rubBp = ctx.createBiquadFilter();
    rubBp.type = "bandpass";
    rubBp.frequency.value = Math.min(2800, freq * 2.77);
    rubBp.Q.value = 22;
    const rubGain = ctx.createGain();
    rubGain.gain.value = 0.045;
    rubSrc.connect(rubBp);
    rubBp.connect(rubGain);
    rubGain.connect(rootGain);
    rubSrc.start(now);
    nodes.push(rubSrc, rubBp, rubGain);

    this.sungVoice = { freq, rootGain, nodes, stopped: false };
  }

  updateSungBowl(level) {
    if (!this.sungVoice || this.sungVoice.stopped || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.sungVoice.rootGain.gain.setTargetAtTime(Math.max(0.0001, Math.min(0.32, level)), now, 0.35);
  }

  stopSungBowl(releaseSec = 3.8) {
    if (!this.sungVoice || this.sungVoice.stopped || !this.ctx) return;
    const voice = this.sungVoice;
    voice.stopped = true;
    this.sungVoice = null;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    try {
      voice.rootGain.gain.cancelScheduledValues(now);
      voice.rootGain.gain.setTargetAtTime(0.0001, now, releaseSec * 0.32);
    } catch (_) {}
    setTimeout(() => {
      voice.nodes.forEach((n) => {
        try { if (n.stop) n.stop(); } catch (_) {}
        try { n.disconnect(); } catch (_) {}
      });
    }, (releaseSec + 1.5) * 1000);
  }

  playScaleNote(scale, index, velocity = 0.45, pan = 0, ringSec = null, useCopper = false) {
    if (!scale || !scale.length) return;
    const safeIdx = ((index % scale.length) + scale.length) % scale.length;
    this.strikeBowl(scale[safeIdx], velocity, pan, ringSec, useCopper);
  }

  playDoorTransition(scale, isPenny = false) {
    if (!this.ensureContext() || this.muted) return;
    if (isPenny) {
      this.strikeBowl(196.0, 0.32, -0.2, 30, true);
      return;
    }
    const f0 = scale && scale.length ? scale[0] : 146.83;
    const f1 = scale && scale.length > 3 ? scale[3] : f0 * 1.5;
    this.strikeBowl(f0, 0.36, -0.25, 34);
    setTimeout(() => {
      if (!this.muted) this.strikeBowl(f1, 0.24, 0.25, 30);
    }, 340);
  }

  setBed(bedName) {
    this.currentBedName = bedName;
    if (!this.initialized || !this.ctx) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    this.bedTimers.forEach((id) => clearTimeout(id));
    this.bedTimers = [];

    if (this.currentBed) {
      const old = this.currentBed;
      this.currentBed = null;
      try {
        old.gain.gain.cancelScheduledValues(now);
        old.gain.gain.setTargetAtTime(0.0001, now, 0.7);
      } catch (_) {}
      setTimeout(() => {
        old.nodes.forEach((n) => {
          try { if (n.stop) n.stop(); } catch (_) {}
          try { n.disconnect(); } catch (_) {}
        });
      }, 3200);
    }

    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.0001, now);
    bedGain.connect(this.dryBus);
    const bedWet = ctx.createGain();
    bedWet.gain.value = 0.32;
    bedGain.connect(bedWet);
    bedWet.connect(this.wetSend);

    const nodes = [bedGain, bedWet];
    const makeNoiseLayer = (type, freq, q, gainVal, lfoFreq, lfoAmp) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = freq;
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      src.connect(flt);
      flt.connect(g);
      g.connect(bedGain);
      src.start(now, Math.random() * 4.0);
      nodes.push(src, flt, g);

      if (lfoFreq > 0) {
        const lfo = ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = lfoFreq;
        const lfoG = ctx.createGain();
        lfoG.gain.value = lfoAmp;
        lfo.connect(lfoG);
        lfoG.connect(flt.frequency);
        lfo.start(now);
        nodes.push(lfo, lfoG);
      }
    };

    if (bedName === "river") {
      makeNoiseLayer("bandpass", 360, 1.1, 0.28, 0.11, 120);
      makeNoiseLayer("bandpass", 1180, 1.8, 0.10, 0.19, 340);
      bedGain.gain.setTargetAtTime(0.32, now, 1.1);
    } else if (bedName === "door") {
      makeNoiseLayer("lowpass", 320, 0.7, 0.14, 0.08, 70);
      bedGain.gain.setTargetAtTime(0.24, now, 1.1);
      this._scheduleCricketLoop(bedGain, 0.022);
    } else if (bedName === "birds") {
      makeNoiseLayer("bandpass", 780, 1.4, 0.15, 0.12, 220);
      makeNoiseLayer("bandpass", 1650, 2.2, 0.05, 0.07, 300);
      bedGain.gain.setTargetAtTime(0.22, now, 1.1);
    } else if (bedName === "hill") {
      makeNoiseLayer("bandpass", 480, 1.2, 0.22, 0.085, 190);
      makeNoiseLayer("bandpass", 1420, 1.9, 0.09, 0.13, 380);
      bedGain.gain.setTargetAtTime(0.28, now, 1.2);
    } else if (bedName === "moons") {
      makeNoiseLayer("bandpass", 520, 2.2, 0.09, 0.06, 90);
      bedGain.gain.setTargetAtTime(0.18, now, 1.2);
    } else if (bedName === "breath") {
      makeNoiseLayer("lowpass", 360, 0.8, 0.14, 0.07, 80);
      bedGain.gain.setTargetAtTime(0.25, now, 1.2);
      this._scheduleCricketLoop(bedGain, 0.024);
      this._scheduleFarFrogLoop(bedGain);
    } else if (bedName === "penny") {
      // Dusk river water + scheduled copper bowl & thumb piano in 4-rest-2 rhythm!
      makeNoiseLayer("bandpass", 340, 1.15, 0.26, 0.10, 110);
      makeNoiseLayer("bandpass", 1080, 1.75, 0.09, 0.17, 290);
      bedGain.gain.setTargetAtTime(0.30, now, 1.1);
      this._schedulePennyMotifLoop(bedGain);
    } else if (bedName === "encore") {
      // Quiet dawn pond shimmer + distant soft frogs
      makeNoiseLayer("bandpass", 410, 1.3, 0.19, 0.08, 95);
      makeNoiseLayer("lowpass", 300, 0.8, 0.10, 0.05, 50);
      bedGain.gain.setTargetAtTime(0.24, now, 1.3);
      this._scheduleFarFrogLoop(bedGain);
    } else {
      makeNoiseLayer("lowpass", 220, 0.6, 0.08, 0.04, 30);
      bedGain.gain.setTargetAtTime(0.14, now, 1.2);
    }

    this.currentBed = { name: bedName, gain: bedGain, nodes };
  }

  playEncoreChord(scale, idx, pan = 0) {
    if (!this.ensureContext() || this.muted || !scale || !scale.length) return;
    const i0 = ((idx % scale.length) + scale.length) % scale.length;
    const i1 = (i0 + 2) % scale.length;
    this.strikeBowl(scale[i0], 0.38, Math.max(-0.6, pan - 0.18), 38, false);
    setTimeout(() => {
      if (!this.muted) this.strikeBowl(scale[i1], 0.28, Math.min(0.6, pan + 0.22), 34, true);
    }, 180);
  }

  _schedulePennyMotifLoop(destGain) {
    let step = 0;
    const scale = [196.0, 220.0, 261.63, 293.66, 329.63, 392.0, 440.0];
    const tick = () => {
      if (!this.currentBed || this.currentBed.gain !== destGain) return;
      if (!this.muted && this.ctx && this.ctx.state === "running") {
        this.playPennyPhrase(scale, step % 3);
        step++;
      }
      this.bedTimers.push(setTimeout(tick, 5600 + Math.random() * 1400));
    };
    this.bedTimers.push(setTimeout(tick, 900));
  }

  _scheduleCricketLoop(destGain, level) {
    const tick = () => {
      if (!this.currentBed || this.currentBed.gain !== destGain) return;
      if (!this.muted && this.ctx && this.ctx.state === "running") {
        const now = this.ctx.currentTime;
        const baseF = 4150 + Math.random() * 520;
        const pulses = 3 + Math.floor(Math.random() * 3);
        const pan = (Math.random() * 2 - 1) * 0.7;
        const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        const out = panner || destGain;
        if (panner) {
          panner.pan.value = pan;
          panner.connect(destGain);
        }
        for (let i = 0; i < pulses; i++) {
          const t0 = now + i * 0.048;
          const osc = this.ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.value = baseF;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(level, t0 + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.036);
          osc.connect(g);
          g.connect(out);
          osc.start(t0);
          osc.stop(t0 + 0.042);
        }
        if (panner) {
          setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 600);
        }
      }
      this.bedTimers.push(setTimeout(tick, 1100 + Math.random() * 2600));
    };
    this.bedTimers.push(setTimeout(tick, 900 + Math.random() * 1400));
  }

  _scheduleFarFrogLoop(destGain) {
    const tick = () => {
      if (!this.currentBed || this.currentBed.gain !== destGain) return;
      if (!this.muted && this.ctx && this.ctx.state === "running") {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const count = Math.random() < 0.55 ? 2 : 1;
        const baseF = 165 + Math.random() * 65;
        const pan = (Math.random() * 2 - 1) * 0.8;
        const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (panner) {
          panner.pan.value = pan;
          panner.connect(this.wetSend);
        }
        for (let i = 0; i < count; i++) {
          const t0 = now + i * 0.26;
          const osc = ctx.createOscillator();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(baseF, t0);
          osc.frequency.exponentialRampToValueAtTime(baseF * 1.24, t0 + 0.14);

          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = baseF * 2.4;
          bp.Q.value = 3.2;

          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(0.032, t0 + 0.035);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);

          osc.connect(bp);
          bp.connect(g);
          g.connect(panner || this.wetSend);
          osc.start(t0);
          osc.stop(t0 + 0.22);
        }
        if (panner) {
          setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 1200);
        }
      }
      this.bedTimers.push(setTimeout(tick, 3800 + Math.random() * 5200));
    };
    this.bedTimers.push(setTimeout(tick, 2200 + Math.random() * 2200));
  }
}

window.FrogAudioEngine = FrogAudioEngine;
