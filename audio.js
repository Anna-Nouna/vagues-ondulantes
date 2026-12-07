(() => {
  const CHORDS = [
    [146.83, 220.0, 261.63, 329.63], // Dm9 (D3, A3, C4, E4)
    [116.54, 174.61, 220.0, 293.66], // Bbmaj7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [130.81, 196.0, 246.94, 293.66], // Cadd9/maj7
  ];

  const CHIME_NOTES = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];

  class WaveAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.analyser = null;
      this.freqData = null;
      this.isPlaying = false;
      this.mode = 'ambient'; // 'ambient' | 'file'
      this.volume = 0.6;
      this.chordIndex = 0;
      this.ambientNodes = null;
      this.chordTimer = null;
      this.chimeTimer = null;
      this.audioEl = null;
      this.mediaSource = null;
      this.fileUrl = null;
      this.fileName = '';
      this.smoothEnergy = { bass: 0, mid: 0, overall: 0 };
    }

    ensureContext() {
      if (this.ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    createEchoBus() {
      const input = this.ctx.createGain();
      const delayL = this.ctx.createDelay(2.0);
      const delayR = this.ctx.createDelay(2.0);
      const feedback = this.ctx.createGain();
      const tone = this.ctx.createBiquadFilter();

      delayL.delayTime.value = 0.48;
      delayR.delayTime.value = 0.72;
      feedback.gain.value = 0.38;
      tone.type = 'lowpass';
      tone.frequency.value = 1800;

      input.connect(this.masterGain);
      input.connect(delayL);
      delayL.connect(delayR);
      delayR.connect(tone);
      tone.connect(feedback);
      feedback.connect(delayL);
      tone.connect(this.masterGain);

      return input;
    }

    createOceanNoise(target) {
      const sampleRate = this.ctx.sampleRate;
      const bufferSize = sampleRate * 4;
      const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
      const data = buffer.getChannelData(0);

      let lastOut = 0;
      for (let i = 0; i < bufferSize; i += 1) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.8;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.value = 0.12;

      // Slow LFO to swell the ocean surf gently
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(target);

      noise.start();
      lfo.start();
      return { noise, lfo, noiseGain };
    }

    startAmbient() {
      this.stopAmbient();
      const echoBus = this.createEchoBus();

      const padFilter = this.ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 780;
      padFilter.Q.value = 0.7;
      padFilter.connect(echoBus);

      const padGain = this.ctx.createGain();
      padGain.gain.value = 0.14;
      padGain.connect(padFilter);

      const voices = CHORDS[0].map((freq, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = (idx - 1.5) * 4;

        const voiceGain = this.ctx.createGain();
        voiceGain.gain.value = idx === 0 ? 0.34 : 0.22;
        osc.connect(voiceGain);
        voiceGain.connect(padGain);
        osc.start();
        return osc;
      });

      const ocean = this.createOceanNoise(this.masterGain);

      this.ambientNodes = { voices, ocean, padGain, echoBus };

      this.chordTimer = window.setInterval(() => {
        if (!this.isPlaying || this.mode !== 'ambient' || !this.ambientNodes) return;
        this.chordIndex = (this.chordIndex + 1) % CHORDS.length;
        const nextChord = CHORDS[this.chordIndex];
        const now = this.ctx.currentTime;
        this.ambientNodes.voices.forEach((osc, idx) => {
          osc.frequency.setTargetAtTime(nextChord[idx], now, 1.4);
        });
      }, 7200);

      this.scheduleNextChime();
    }

    scheduleNextChime() {
      if (this.chimeTimer) window.clearTimeout(this.chimeTimer);
      const delayMs = 2600 + Math.random() * 3400;
      this.chimeTimer = window.setTimeout(() => {
        if (this.isPlaying && this.mode === 'ambient') {
          this.playSoftChime();
          this.scheduleNextChime();
        }
      }, delayMs);
    }

    playSoftChime() {
      if (!this.ctx || !this.ambientNodes) return;
      const now = this.ctx.currentTime;
      const note = CHIME_NOTES[Math.floor(Math.random() * CHIME_NOTES.length)];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.value = note;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

      osc.connect(gain);
      gain.connect(this.ambientNodes.echoBus);

      osc.start(now);
      osc.stop(now + 3.6);
    }

    stopAmbient() {
      if (this.chordTimer) {
        window.clearInterval(this.chordTimer);
        this.chordTimer = null;
      }
      if (this.chimeTimer) {
        window.clearTimeout(this.chimeTimer);
        this.chimeTimer = null;
      }
      if (!this.ambientNodes) return;
      const { voices, ocean } = this.ambientNodes;
      voices.forEach((osc) => {
        try {
          osc.stop();
          osc.disconnect();
        } catch (_) {
          // Ignore already stopped oscillators
        }
      });
      try {
        ocean.noise.stop();
        ocean.lfo.stop();
      } catch (_) {
        // Ignore already stopped noise nodes
      }
      this.ambientNodes = null;
    }

    async loadAudioFile(file) {
      this.ensureContext();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (this.fileUrl) {
        URL.revokeObjectURL(this.fileUrl);
      }
      this.fileUrl = URL.createObjectURL(file);
      this.fileName = file.name;

      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.loop = true;
        this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
        this.mediaSource.connect(this.masterGain);
      }

      this.audioEl.src = this.fileUrl;
      this.mode = 'file';
      this.stopAmbient();
      await this.play();
      return this.fileName;
    }

    async setMode(nextMode) {
      if (nextMode === 'file' && !this.fileUrl) return false;
      this.mode = nextMode;
      if (this.isPlaying) {
        if (this.mode === 'ambient') {
          if (this.audioEl) this.audioEl.pause();
          this.startAmbient();
        } else if (this.audioEl) {
          this.stopAmbient();
          await this.audioEl.play();
        }
      }
      return true;
    }

    async play() {
      this.ensureContext();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.isPlaying = true;

      if (this.mode === 'file' && this.audioEl && this.fileUrl) {
        this.stopAmbient();
        await this.audioEl.play();
      } else {
        this.mode = 'ambient';
        if (!this.ambientNodes) {
          this.startAmbient();
        }
      }

      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.25);
    }

    pause() {
      this.isPlaying = false;
      if (!this.ctx) return;
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2);
      if (this.audioEl) {
        this.audioEl.pause();
      }
      if (this.mode === 'ambient') {
        window.setTimeout(() => {
          if (!this.isPlaying) {
            this.stopAmbient();
          }
        }, 450);
      }
    }

    async toggle() {
      if (this.isPlaying) {
        this.pause();
      } else {
        await this.play();
      }
      return this.isPlaying;
    }

    setVolume(value) {
      this.volume = Math.max(0, Math.min(1, value));
      if (this.ctx && this.masterGain && this.isPlaying) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.08);
      }
    }

    getAudioEnergy() {
      if (!this.analyser || !this.isPlaying) {
        this.smoothEnergy.bass *= 0.92;
        this.smoothEnergy.mid *= 0.92;
        this.smoothEnergy.overall *= 0.92;
        return this.smoothEnergy;
      }

      this.analyser.getByteFrequencyData(this.freqData);
      let bassSum = 0;
      let midSum = 0;
      const bassBins = 10;
      const midEnd = 42;

      for (let i = 0; i < bassBins; i += 1) {
        bassSum += this.freqData[i];
      }
      for (let i = bassBins; i < midEnd; i += 1) {
        midSum += this.freqData[i];
      }

      const bass = bassSum / (bassBins * 255);
      const mid = midSum / ((midEnd - bassBins) * 255);
      const overall = bass * 0.6 + mid * 0.4;

      this.smoothEnergy.bass += (bass - this.smoothEnergy.bass) * 0.15;
      this.smoothEnergy.mid += (mid - this.smoothEnergy.mid) * 0.15;
      this.smoothEnergy.overall += (overall - this.smoothEnergy.overall) * 0.15;

      return this.smoothEnergy;
    }
  }

  window.WaveAudio = new WaveAudioEngine();
})();
