(() => {
  const stage = document.getElementById('cubes-stage');
  if (!stage) return;

  const modeRotateBtn = document.getElementById('mode-rotate-btn');
  const modeSwapBtn = document.getElementById('mode-swap-btn');
  const freeSpinAllBtn = document.getElementById('free-spin-all-btn');
  const resetOrderBtn = document.getElementById('reset-order-btn');

  let interactionMode = 'rotate'; // 'rotate' | 'swap'
  let swapSourceCard = null;
  const initialCards = Array.from(stage.querySelectorAll('.cube-card'));

  // Quaternion helpers for smooth, gimbal-lock-free 3D rotation
  function qNormalize(q) {
    const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
  }

  function qMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  }

  function qFromAxisAngle(ax, ay, az, angle) {
    const half = angle * 0.5;
    const s = Math.sin(half);
    const len = Math.hypot(ax, ay, az) || 1;
    return [(ax / len) * s, (ay / len) * s, (az / len) * s, Math.cos(half)];
  }

  function qToMatrix3d(q) {
    const [x, y, z, w] = q;
    const xx = x * x;
    const yy = y * y;
    const zz = z * z;
    const xy = x * y;
    const xz = x * z;
    const yz = y * z;
    const wx = w * x;
    const wy = w * y;
    const wz = w * z;

    return `matrix3d(${
      1 - 2 * (yy + zz)
    },${2 * (xy + wz)},${2 * (xz - wy)},0,${
      2 * (xy - wz)
    },${1 - 2 * (xx + zz)},${2 * (yz + wx)},0,${
      2 * (xz + wy)
    },${2 * (yz - wx)},${1 - 2 * (xx + yy)},0,0,0,0,1)`;
  }

  function captureRects() {
    return new Map(Array.from(stage.children).map((el) => [el, el.getBoundingClientRect()]));
  }

  function animateFlip(rectsBefore) {
    Array.from(stage.children).forEach((el) => {
      const prev = rectsBefore.get(el);
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (dx === 0 && dy === 0) return;

      el.style.transition = 'none';
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      el.getBoundingClientRect();
      el.style.transition = 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = '';
      window.setTimeout(() => {
        el.style.transition = '';
      }, 470);
    });
  }

  // Smooth FLIP swap between two cube cards
  function swapCards(cardA, cardB) {
    if (!cardA || !cardB || cardA === cardB) return;

    const rectsBefore = captureRects();
    const placeholder = document.createElement('div');
    stage.insertBefore(placeholder, cardA);
    stage.insertBefore(cardA, cardB);
    stage.insertBefore(cardB, placeholder);
    stage.removeChild(placeholder);

    animateFlip(rectsBefore);
  }

  function clearSwapSelection() {
    if (swapSourceCard) {
      swapSourceCard.classList.remove('is-swap-source');
      swapSourceCard = null;
    }
    stage.querySelectorAll('.cube-card').forEach((c) => c.classList.remove('is-swap-target'));
  }

  function handleSwapClick(card) {
    if (!swapSourceCard) {
      swapSourceCard = card;
      card.classList.add('is-swap-source');
      return;
    }
    if (swapSourceCard === card) {
      clearSwapSelection();
      return;
    }
    const source = swapSourceCard;
    clearSwapSelection();
    swapCards(source, card);
  }

  function findCardAtPoint(x, y, excludeCard) {
    const el = document.elementFromPoint(x, y);
    const target = el?.closest?.('.cube-card');
    return target && target !== excludeCard ? target : null;
  }

  // Per-cube state & interactions
  const cubeControllers = initialCards.map((card, index) => {
    const viewport = card.querySelector('.cube-viewport');
    const cubeEl = card.querySelector('.cube-3d');
    const spinToggleBtn = card.querySelector('.spin-toggle');
    const swapHandle = card.querySelector('.swap-handle');

    const baseSpin = [
      { vx: 0.42, vy: 0.65 },
      { vx: -0.36, vy: 0.72 },
      { vx: 0.5, vy: -0.58 },
    ][index % 3];

    let q = qNormalize(
      qMul(
        qFromAxisAngle(1, 0, 0, 0.45 + index * 0.25),
        qFromAxisAngle(0, 1, 0, 0.55 + index * 0.65)
      )
    );

    const ctrl = {
      card,
      freeSpin: true,
      draggingRotate: false,
      vx: baseSpin.vx,
      vy: baseSpin.vy,
      setFreeSpin(enabled) {
        this.freeSpin = enabled;
        spinToggleBtn.classList.toggle('is-active', enabled);
        spinToggleBtn.setAttribute('aria-pressed', String(enabled));
        syncGlobalFreeSpinBtn();
      },
      step(dt) {
        if (!this.draggingRotate) {
          if (this.freeSpin) {
            this.vx += (baseSpin.vx - this.vx) * Math.min(1, dt * 1.8);
            this.vy += (baseSpin.vy - this.vy) * Math.min(1, dt * 1.8);
          } else {
            const damping = Math.pow(0.08, dt);
            this.vx *= damping;
            this.vy *= damping;
          }

          const speed = Math.hypot(this.vx, this.vy);
          if (speed > 0.002) {
            const dq = qFromAxisAngle(this.vx, this.vy, 0, speed * dt);
            q = qNormalize(qMul(dq, q));
          }
        }
        cubeEl.style.transform = qToMatrix3d(q);
      },
    };

    spinToggleBtn.addEventListener('click', () => {
      ctrl.setFreeSpin(!ctrl.freeSpin);
    });

    // Drag-to-swap from the swap handle (works in any mode)
    function startSwapDrag(startEvent, allowClickSwap) {
      startEvent.preventDefault();
      const pointerId = startEvent.pointerId;
      const startX = startEvent.clientX;
      const startY = startEvent.clientY;
      let moved = 0;
      let hoverTarget = null;

      card.classList.add('is-swap-source');

      function onMove(ev) {
        if (ev.pointerId !== pointerId) return;
        moved = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (moved < 6) return;

        const nextTarget = findCardAtPoint(ev.clientX, ev.clientY, card);
        if (hoverTarget && hoverTarget !== nextTarget) {
          hoverTarget.classList.remove('is-swap-target');
        }
        hoverTarget = nextTarget;
        if (hoverTarget) {
          hoverTarget.classList.add('is-swap-target');
        }
      }

      function onEnd(ev) {
        if (ev.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        card.classList.remove('is-swap-source');
        if (hoverTarget) hoverTarget.classList.remove('is-swap-target');

        if (moved >= 10 && hoverTarget) {
          clearSwapSelection();
          swapCards(card, hoverTarget);
        } else if (moved < 10 && allowClickSwap) {
          handleSwapClick(card);
        }
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    }

    swapHandle.addEventListener('pointerdown', (e) => {
      startSwapDrag(e, true);
    });

    // Viewport interaction: rotate/click in rotate mode, drag/click-swap in swap mode
    viewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      if (interactionMode === 'swap') {
        startSwapDrag(e, true);
        return;
      }

      e.preventDefault();
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      let prevX = e.clientX;
      let prevY = e.clientY;
      let prevTime = performance.now();
      let totalMoved = 0;

      ctrl.draggingRotate = true;
      viewport.setPointerCapture?.(pointerId);

      function onMove(ev) {
        if (ev.pointerId !== pointerId) return;
        const now = performance.now();
        const dx = ev.clientX - prevX;
        const dy = ev.clientY - prevY;
        const dt = Math.max((now - prevTime) / 1000, 0.004);
        totalMoved += Math.hypot(dx, dy);

        const sensitivity = 0.011;
        const angle = Math.hypot(dx, dy) * sensitivity;
        if (angle > 0.0001) {
          const dq = qFromAxisAngle(-dy, dx, 0, angle);
          q = qNormalize(qMul(dq, q));
          ctrl.vx = (-dy * sensitivity) / dt;
          ctrl.vy = (dx * sensitivity) / dt;
          // Clamp flick velocity
          const maxVel = 8;
          const vMag = Math.hypot(ctrl.vx, ctrl.vy);
          if (vMag > maxVel) {
            ctrl.vx = (ctrl.vx / vMag) * maxVel;
            ctrl.vy = (ctrl.vy / vMag) * maxVel;
          }
        }

        prevX = ev.clientX;
        prevY = ev.clientY;
        prevTime = now;
      }

      function onEnd(ev) {
        if (ev.pointerId !== pointerId) return;
        ctrl.draggingRotate = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);

        const distFromStart = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (totalMoved < 6 && distFromStart < 6) {
          window.location.href = card.dataset.href;
        }
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    });

    viewport.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (interactionMode === 'swap') {
          handleSwapClick(card);
        } else {
          window.location.href = card.dataset.href;
        }
      }
    });

    return ctrl;
  });

  function setMode(nextMode) {
    interactionMode = nextMode;
    clearSwapSelection();
    const isSwap = nextMode === 'swap';
    modeRotateBtn.classList.toggle('is-active', !isSwap);
    modeRotateBtn.setAttribute('aria-pressed', String(!isSwap));
    modeSwapBtn.classList.toggle('is-active', isSwap);
    modeSwapBtn.setAttribute('aria-pressed', String(isSwap));
    initialCards.forEach((c) => c.classList.toggle('is-swap-mode', isSwap));
  }

  function syncGlobalFreeSpinBtn() {
    const anySpinning = cubeControllers.some((c) => c.freeSpin);
    freeSpinAllBtn.classList.toggle('is-active', anySpinning);
    freeSpinAllBtn.setAttribute('aria-pressed', String(anySpinning));
    freeSpinAllBtn.textContent = anySpinning
      ? 'Rotation libre : Activée'
      : 'Rotation libre : Arrêtée';
  }

  modeRotateBtn.addEventListener('click', () => setMode('rotate'));
  modeSwapBtn.addEventListener('click', () => setMode('swap'));

  freeSpinAllBtn.addEventListener('click', () => {
    const anySpinning = cubeControllers.some((c) => c.freeSpin);
    const target = !anySpinning;
    cubeControllers.forEach((c) => c.setFreeSpin(target));
  });

  resetOrderBtn.addEventListener('click', () => {
    clearSwapSelection();
    const rectsBefore = captureRects();
    initialCards.forEach((card) => stage.appendChild(card));
    animateFlip(rectsBefore);
  });

  let lastTime = performance.now();
  function animate(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    cubeControllers.forEach((c) => c.step(dt));
    requestAnimationFrame(animate);
  }

  requestAnimationFrame(animate);
})();
