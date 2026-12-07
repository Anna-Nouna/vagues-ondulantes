(() => {
  const canvas = document.getElementById('pyramid-canvas');
  const ctx = canvas.getContext('2d');
  const sceneKey = document.body.dataset.scene || 'noir';
  const spinBtn = document.getElementById('pyramid-spin-btn');

  const THEMES = {
    noir: {
      bgCenter: '#06050a',
      bgEdge: '#000000',
      primary: '#ff2bd6',
      secondary: '#7df9ff',
      highlight: '#ffffff',
      faceAlpha: 0.14,
    },
    'vert-noir': {
      bgCenter: '#083217',
      bgEdge: '#010803',
      primary: '#39ff14',
      secondary: '#a7ff83',
      highlight: '#f0fff4',
      faceAlpha: 0.16,
    },
    'bleu-noir': {
      bgCenter: '#071f4a',
      bgEdge: '#01040c',
      primary: '#2997ff',
      secondary: '#5ce1e6',
      highlight: '#f0f8ff',
      faceAlpha: 0.16,
    },
  };

  const theme = THEMES[sceneKey] || THEMES.noir;

  // Square-base pyramid geometry
  const VERTICES = [
    { x: 0, y: -1.35, z: 0 },     // 0: apex
    { x: -1.05, y: 0.85, z: -1.05 }, // 1: back-left
    { x: 1.05, y: 0.85, z: -1.05 },  // 2: back-right
    { x: 1.05, y: 0.85, z: 1.05 },   // 3: front-right
    { x: -1.05, y: 0.85, z: 1.05 },  // 4: front-left
  ];

  const FACES = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 4],
    [0, 4, 1],
    [1, 4, 3, 2], // base
  ];

  const EDGES = [
    [0, 1], [0, 2], [0, 3], [0, 4],
    [1, 2], [2, 3], [3, 4], [4, 1],
  ];

  // Orbiting 3D sparkles
  const SPARKLES = Array.from({ length: 120 }, (_, i) => {
    const angle = (i / 120) * Math.PI * 2 + Math.random() * 0.5;
    const radius = 1.15 + Math.random() * 2.15;
    return {
      x: Math.cos(angle) * radius,
      y: (Math.random() - 0.5) * 2.9,
      z: Math.sin(angle) * radius,
      size: 0.8 + Math.random() * 2.2,
      speed: (0.12 + Math.random() * 0.35) * (Math.random() > 0.5 ? 1 : -1),
      twinkleSpeed: 2.2 + Math.random() * 4.5,
      phase: Math.random() * Math.PI * 2,
      isFlare: i % 5 === 0,
    };
  });

  // Sparks traveling along the 8 pyramid edges
  const EDGE_SPARKS = EDGES.map((edge, idx) => ({
    edge,
    progress: (idx * 0.37) % 1,
    speed: 0.28 + (idx % 3) * 0.11,
  }));

  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    time: 0,
    lastFrame: performance.now(),
    rotX: 0.34,
    rotY: 0.45,
    velX: 0.14,
    velY: 0.52,
    freeSpin: true,
    dragging: false,
  };

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    canvas.width = Math.floor(state.width * state.dpr);
    canvas.height = Math.floor(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function rotatePoint(p, rx, ry) {
    // Rotate around Y then X
    const cosY = Math.cos(ry);
    const sinY = Math.sin(ry);
    const x1 = p.x * cosY + p.z * sinY;
    const z1 = -p.x * sinY + p.z * cosY;

    const cosX = Math.cos(rx);
    const sinX = Math.sin(rx);
    const y2 = p.y * cosX - z1 * sinX;
    const z2 = p.y * sinX + z1 * cosX;

    return { x: x1, y: y2, z: z2 };
  }

  function project(p, scale, cx, cy) {
    const camDist = 4.6;
    const perspective = camDist / (camDist - p.z);
    return {
      x: cx + p.x * scale * perspective,
      y: cy + p.y * scale * perspective,
      z: p.z,
      scale: perspective,
    };
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  }

  function drawSparkleStar(x, y, radius, alpha, color, rotation = 0) {
    if (alpha <= 0.02) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.globalAlpha = Math.min(1, alpha);

    // Glow halo
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 2.6);
    glow.addColorStop(0, theme.highlight);
    glow.addColorStop(0.28, color);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 2.6, 0, Math.PI * 2);
    ctx.fill();

    // 4-point star flare
    ctx.fillStyle = theme.highlight;
    ctx.beginPath();
    const inner = radius * 0.18;
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      ctx.lineTo(Math.cos(a) * radius * 1.45, Math.sin(a) * radius * 1.45);
      ctx.lineTo(Math.cos(a + Math.PI / 4) * inner, Math.sin(a + Math.PI / 4) * inner);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawPyramid(cx, cy, scale, rx, ry, innerScale = 1, isInner = false) {
    const transformed = VERTICES.map((v) =>
      rotatePoint({ x: v.x * innerScale, y: v.y * innerScale, z: v.z * innerScale }, rx, ry)
    );
    const projected = transformed.map((p) => project(p, scale, cx, cy));

    // Sort faces back-to-front
    const sortedFaces = FACES.map((indices) => {
      const avgZ = indices.reduce((sum, idx) => sum + transformed[idx].z, 0) / indices.length;
      return { indices, avgZ };
    }).sort((a, b) => a.avgZ - b.avgZ);

    if (!isInner) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      sortedFaces.forEach(({ indices, avgZ }) => {
        const pts = indices.map((i) => projected[i]);
        const shimmer = 0.55 + 0.45 * Math.sin(state.time * 2.4 + avgZ * 2.5);
        const alpha = theme.faceAlpha * (0.65 + 0.55 * shimmer);

        const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[2].x, pts[2].y);
        grad.addColorStop(0, hexToRgba(theme.secondary, alpha * 1.15));
        grad.addColorStop(1, hexToRgba(theme.primary, alpha * 0.7));

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      });
      ctx.restore();
    }

    // Fluorescent glowing edges
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    EDGES.forEach(([a, b], idx) => {
      const p1 = projected[a];
      const p2 = projected[b];
      const pulse = 0.72 + 0.28 * Math.sin(state.time * 3.2 + idx * 0.9);

      // Outer fluorescent bloom
      ctx.shadowColor = theme.primary;
      ctx.shadowBlur = isInner ? 12 : 24 * pulse;
      ctx.strokeStyle = hexToRgba(theme.primary, isInner ? 0.55 : 0.88);
      ctx.lineWidth = isInner ? 1.4 : 3.2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Bright inner core
      ctx.shadowBlur = 0;
      ctx.strokeStyle = hexToRgba(theme.highlight, isInner ? 0.45 : 0.75 * pulse);
      ctx.lineWidth = isInner ? 0.7 : 1.15;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    });
    ctx.restore();

    if (!isInner) {
      // Twinkling flares on each vertex
      projected.forEach((p, idx) => {
        const twinkle = 0.45 + 0.55 * Math.sin(state.time * 4.2 + idx * 1.4);
        const starSize = (idx === 0 ? 15 : 10) * p.scale * (0.7 + twinkle * 0.45);
        drawSparkleStar(p.x, p.y, starSize, 0.65 + twinkle * 0.35, theme.secondary, state.time * 0.7 + idx);
      });

      // Shimmering sparks gliding along edges
      EDGE_SPARKS.forEach((spark, idx) => {
        const t = spark.progress;
        const p1 = projected[spark.edge[0]];
        const p2 = projected[spark.edge[1]];
        const sx = p1.x + (p2.x - p1.x) * t;
        const sy = p1.y + (p2.y - p1.y) * t;
        const twinkle = Math.max(0, Math.sin(state.time * 5 + idx * 2.1));
        drawSparkleStar(sx, sy, 6.5 * (0.6 + twinkle * 0.6), 0.35 + twinkle * 0.65, theme.primary, state.time * 1.4);
      });
    }
  }

  function render(now) {
    const dt = Math.min((now - state.lastFrame) / 1000, 0.05);
    state.lastFrame = now;
    state.time += dt;

    if (!state.dragging) {
      if (state.freeSpin) {
        state.velX += (0.14 - state.velX) * Math.min(1, dt * 1.6);
        state.velY += (0.55 - state.velY) * Math.min(1, dt * 1.6);
      } else {
        const damping = Math.pow(0.08, dt);
        state.velX *= damping;
        state.velY *= damping;
      }
      state.rotX += state.velX * dt;
      state.rotY += state.velY * dt;
    }

    EDGE_SPARKS.forEach((spark) => {
      spark.progress = (spark.progress + spark.speed * dt) % 1;
    });

    const { width, height } = state;
    const cx = width * 0.5;
    const cy = height * 0.52;
    const scale = Math.min(width, height) * 0.22;

    // Background (black, green-black, or blue-black)
    const bgGrad = ctx.createRadialGradient(cx, cy, scale * 0.2, cx, cy, Math.max(width, height) * 0.75);
    bgGrad.addColorStop(0, theme.bgCenter);
    bgGrad.addColorStop(1, theme.bgEdge);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Soft ambient fluorescent aura behind pyramid
    const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 2.4);
    aura.addColorStop(0, hexToRgba(theme.primary, 0.16));
    aura.addColorStop(0.5, hexToRgba(theme.secondary, 0.05));
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);

    // Project orbiting sparkles and split into back/front of pyramid
    const projectedSparkles = SPARKLES.map((s) => {
      const a = s.speed * state.time;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const orbitP = {
        x: s.x * cosA - s.z * sinA,
        y: s.y + Math.sin(state.time * 0.8 + s.phase) * 0.12,
        z: s.x * sinA + s.z * cosA,
      };
      const rotP = rotatePoint(orbitP, state.rotX * 0.35, state.rotY * 0.35);
      const proj = project(rotP, scale, cx, cy);
      const twinkle = 0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(state.time * s.twinkleSpeed + s.phase), 2);
      return { ...proj, twinkle, size: s.size, isFlare: s.isFlare, phase: s.phase };
    }).sort((a, b) => a.z - b.z);

    function drawSparkleBatch(list) {
      list.forEach((p) => {
        if (p.isFlare) {
          drawSparkleStar(
            p.x,
            p.y,
            p.size * 3.1 * p.scale,
            p.twinkle * 0.9,
            theme.secondary,
            state.time * 0.8 + p.phase
          );
        } else {
          ctx.save();
          ctx.globalAlpha = p.twinkle * 0.85;
          ctx.fillStyle = p.twinkle > 0.72 ? theme.highlight : theme.primary;
          ctx.shadowColor = theme.primary;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * p.scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      });
    }

    drawSparkleBatch(projectedSparkles.filter((p) => p.z < 0));

    // Inner counter-rotating sacred core pyramid + outer fluorescent pyramid
    drawPyramid(cx, cy, scale, -state.rotX * 0.8, -state.rotY * 1.25, 0.44, true);
    drawPyramid(cx, cy, scale, state.rotX, state.rotY, 1, false);

    drawSparkleBatch(projectedSparkles.filter((p) => p.z >= 0));

    requestAnimationFrame(render);
  }

  // Pointer drag interaction
  let activePointerId = null;
  let prevX = 0;
  let prevY = 0;
  let prevTime = 0;

  canvas.addEventListener('pointerdown', (e) => {
    activePointerId = e.pointerId;
    prevX = e.clientX;
    prevY = e.clientY;
    prevTime = performance.now();
    state.dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
  });

  window.addEventListener('pointermove', (e) => {
    if (!state.dragging || e.pointerId !== activePointerId) return;
    const now = performance.now();
    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    const dt = Math.max((now - prevTime) / 1000, 0.004);

    state.rotY += dx * 0.009;
    state.rotX += dy * 0.009;
    state.velY = Math.max(-6, Math.min(6, (dx * 0.009) / dt));
    state.velX = Math.max(-6, Math.min(6, (dy * 0.009) / dt));

    prevX = e.clientX;
    prevY = e.clientY;
    prevTime = now;
  });

  function stopDrag(e) {
    if (e.pointerId !== activePointerId) return;
    state.dragging = false;
    activePointerId = null;
  }

  window.addEventListener('pointerup', stopDrag);
  window.addEventListener('pointercancel', stopDrag);

  if (spinBtn) {
    spinBtn.addEventListener('click', () => {
      state.freeSpin = !state.freeSpin;
      spinBtn.classList.toggle('is-active', state.freeSpin);
      spinBtn.setAttribute('aria-pressed', String(state.freeSpin));
      spinBtn.textContent = state.freeSpin ? 'Rotation libre : On' : 'Rotation libre : Off';
    });
  }

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(render);
})();
