(() => {
  const canvas = document.getElementById('wave-canvas');
  const ctx = canvas.getContext('2d');

  const PALETTES = {
    abyss: {
      accent: '#38bdf8',
      glow: 'rgba(56, 189, 248, 0.35)',
      stops: ['#0ea5e9', '#38bdf8', '#6366f1', '#1d4ed8'],
    },
    aurora: {
      accent: '#c084fc',
      glow: 'rgba(192, 132, 252, 0.35)',
      stops: ['#34d399', '#38bdf8', '#a855f7', '#ec4899'],
    },
    amber: {
      accent: '#fbbf24',
      glow: 'rgba(251, 191, 36, 0.32)',
      stops: ['#f59e0b', '#fbbf24', '#fb7185', '#b45309'],
    },
    silver: {
      accent: '#e2e8f0',
      glow: 'rgba(226, 232, 240, 0.25)',
      stops: ['#64748b', '#94a3b8', '#e2e8f0', '#475569'],
    },
  };

  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    time: 0,
    lastFrame: performance.now(),
    paused: false,
    paletteKey: 'abyss',
    amplitude: 1.0,
    speed: 1.0,
    layerCount: 12,
    audioEnergy: { bass: 0, mid: 0, overall: 0 },
    pointer: { x: 0.5, y: 0.5, active: false, smoothX: 0.5, smoothY: 0.5, energy: 0 },
  };

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    canvas.width = Math.floor(state.width * state.dpr);
    canvas.height = Math.floor(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function applyTheme(paletteKey) {
    const palette = PALETTES[paletteKey] || PALETTES.abyss;
    state.paletteKey = paletteKey;
    document.documentElement.style.setProperty('--accent', palette.accent);
    document.documentElement.style.setProperty('--accent-glow', palette.glow);
  }

  function computeWaveY(xNorm, layerRatio, t) {
    const { width, height, amplitude, pointer, audioEnergy } = state;
    const baseHeight = height * (0.44 + (layerRatio - 0.5) * 0.36);
    const musicBoost = 1 + audioEnergy.bass * 0.65;
    const ampScale = (0.55 + layerRatio * 0.65) * amplitude * musicBoost * Math.min(height * 0.085, 84);

    // Superposition of three harmonics for organic undulating motion
    const phase = layerRatio * 3.8;
    const w1 = Math.sin(xNorm * 5.2 + t * 1.15 + phase);
    const w2 = Math.sin(xNorm * 9.4 - t * 0.78 + phase * 1.6) * 0.45;
    const w3 = Math.cos(xNorm * 2.7 + t * 0.42 - phase * 0.9) * 0.6;

    // Gentle localized swell near the pointer
    const dx = xNorm - pointer.smoothX;
    const dy = (baseHeight / height) - pointer.smoothY;
    const distSq = dx * dx * 8 + dy * dy * 14;
    const pointerLift = Math.exp(-distSq) * pointer.energy * 38 * Math.sin(t * 2.2 + xNorm * 8);

    const xCurve = Math.sin(xNorm * Math.PI);
    return baseHeight + (w1 + w2 + w3) * ampScale * (0.45 + 0.55 * xCurve) - pointerLift;
  }

  function traceWavePath(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i += 1) {
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (points[i].y + points[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  function drawLayer(index, total) {
    const { width, height, time, paletteKey } = state;
    const palette = PALETTES[paletteKey];
    const ratio = total > 1 ? index / (total - 1) : 0.5;
    const step = Math.max(12, Math.floor(width / 85));

    const points = [];
    for (let x = -step; x <= width + step; x += step) {
      const xNorm = x / width;
      points.push({ x, y: computeWaveY(xNorm, ratio, time) });
    }

    traceWavePath(points);

    // Subtle translucent ribbon fill below the wave crest
    ctx.save();
    ctx.lineTo(width + step, height);
    ctx.lineTo(-step, height);
    ctx.closePath();

    const fillGrad = ctx.createLinearGradient(0, height * 0.25, 0, height);
    const stopColor = palette.stops[index % palette.stops.length];
    fillGrad.addColorStop(0, hexToRgba(stopColor, 0.045 + ratio * 0.055));
    fillGrad.addColorStop(0.65, hexToRgba(stopColor, 0.012));
    fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fillGrad;
    ctx.fill();
    ctx.restore();

    // Glowing undulating crest stroke
    traceWavePath(points);

    const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
    strokeGrad.addColorStop(0, hexToRgba(palette.stops[0], 0));
    strokeGrad.addColorStop(0.2, hexToRgba(stopColor, 0.28 + ratio * 0.45));
    strokeGrad.addColorStop(0.5, hexToRgba(palette.stops[(index + 1) % palette.stops.length], 0.42 + ratio * 0.48));
    strokeGrad.addColorStop(0.8, hexToRgba(stopColor, 0.28 + ratio * 0.45));
    strokeGrad.addColorStop(1, hexToRgba(palette.stops[palette.stops.length - 1], 0));

    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = 1 + ratio * 1.4 + state.audioEnergy.mid * 1.3;
    ctx.stroke();
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  }

  function render(now) {
    const dt = Math.min((now - state.lastFrame) / 1000, 0.05);
    state.lastFrame = now;

    if (!state.paused) {
      state.time += dt * 0.85 * state.speed;
    }

    if (window.WaveAudio) {
      state.audioEnergy = window.WaveAudio.getAudioEnergy();
    }

    // Smooth pointer tracking
    state.pointer.smoothX += (state.pointer.x - state.pointer.smoothX) * 0.08;
    state.pointer.smoothY += (state.pointer.y - state.pointer.smoothY) * 0.08;
    const targetEnergy = state.pointer.active ? 1 : 0;
    state.pointer.energy += (targetEnergy - state.pointer.energy) * 0.05;

    ctx.fillStyle = '#020204';
    ctx.fillRect(0, 0, state.width, state.height);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < state.layerCount; i += 1) {
      drawLayer(i, state.layerCount);
    }
    ctx.restore();

    requestAnimationFrame(render);
  }

  // UI wiring
  const zenToggle = document.getElementById('zen-toggle');
  const heroContent = document.getElementById('hero-content');
  const exploreBtn = document.getElementById('explore-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const controlsPanel = document.getElementById('controls-panel');
  const closeControls = document.getElementById('close-controls');

  const amplitudeInput = document.getElementById('amplitude-input');
  const speedInput = document.getElementById('speed-input');
  const layersInput = document.getElementById('layers-input');
  const amplitudeVal = document.getElementById('amplitude-val');
  const speedVal = document.getElementById('speed-val');
  const layersVal = document.getElementById('layers-val');

  zenToggle.addEventListener('click', () => {
    const isHidden = heroContent.classList.toggle('is-hidden');
    zenToggle.setAttribute('aria-pressed', String(isHidden));
    zenToggle.textContent = isHidden ? 'Afficher le texte' : 'Mode Zen';
  });

  exploreBtn.addEventListener('click', () => {
    controlsPanel.classList.toggle('is-open');
  });

  closeControls.addEventListener('click', () => {
    controlsPanel.classList.remove('is-open');
  });

  pauseBtn.addEventListener('click', () => {
    state.paused = !state.paused;
    pauseBtn.setAttribute('aria-pressed', String(state.paused));
    pauseBtn.textContent = state.paused ? 'Reprendre' : 'Mettre en pause';
  });

  document.querySelectorAll('.palette-list .palette-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.palette-list .palette-chip').forEach((el) => el.classList.remove('is-active'));
      chip.classList.add('is-active');
      applyTheme(chip.dataset.palette);
    });
  });

  // Audio UI wiring
  const musicToggle = document.getElementById('music-toggle');
  const musicToggleLabel = document.getElementById('music-toggle-label');
  const musicSourceAmbient = document.getElementById('music-source-ambient');
  const musicFileInput = document.getElementById('music-file-input');
  const audioTrackName = document.getElementById('audio-track-name');
  const volumeInput = document.getElementById('volume-input');
  const volumeVal = document.getElementById('volume-val');
  const fileUploadChip = document.querySelector('.file-upload-chip');

  function syncMusicButton(playing) {
    musicToggle.classList.toggle('is-playing', playing);
    musicToggle.setAttribute('aria-pressed', String(playing));
    musicToggleLabel.textContent = playing ? 'Musique : On' : 'Musique';
  }

  musicToggle.addEventListener('click', async () => {
    if (!window.WaveAudio) return;
    const playing = await window.WaveAudio.toggle();
    syncMusicButton(playing);
  });

  musicSourceAmbient.addEventListener('click', async () => {
    if (!window.WaveAudio) return;
    await window.WaveAudio.setMode('ambient');
    musicSourceAmbient.classList.add('is-active');
    fileUploadChip.classList.remove('is-active');
    audioTrackName.textContent = 'Ambiance Océan';
  });

  musicFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !window.WaveAudio) return;
    const name = await window.WaveAudio.loadAudioFile(file);
    musicSourceAmbient.classList.remove('is-active');
    fileUploadChip.classList.add('is-active');
    audioTrackName.textContent = name;
    syncMusicButton(true);
  });

  volumeInput.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    volumeVal.textContent = `${Math.round(val * 100)}%`;
    if (window.WaveAudio) {
      window.WaveAudio.setVolume(val);
    }
  });

  amplitudeInput.addEventListener('input', (e) => {
    state.amplitude = parseFloat(e.target.value);
    amplitudeVal.textContent = state.amplitude.toFixed(2);
  });

  speedInput.addEventListener('input', (e) => {
    state.speed = parseFloat(e.target.value);
    speedVal.textContent = state.speed.toFixed(2);
  });

  layersInput.addEventListener('input', (e) => {
    state.layerCount = parseInt(e.target.value, 10);
    layersVal.textContent = String(state.layerCount);
  });

  window.addEventListener('pointermove', (e) => {
    state.pointer.x = e.clientX / Math.max(state.width, 1);
    state.pointer.y = e.clientY / Math.max(state.height, 1);
    state.pointer.active = true;
  });

  window.addEventListener('pointerleave', () => {
    state.pointer.active = false;
  });

  window.addEventListener('resize', resize);

  resize();
  applyTheme(state.paletteKey);
  requestAnimationFrame(render);
})();
