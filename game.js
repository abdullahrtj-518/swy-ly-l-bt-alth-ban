(() => {
  const GRID_SIZE = 20;
  const HIGH_SCORE_KEY = 'snake_game_high_score_v1';

  const SPEED_MS = {
    slow: 145,
    normal: 105,
    fast: 72,
  };

  const DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  const OPPOSITE = {
    up: 'down',
    down: 'up',
    left: 'right',
    right: 'left',
  };

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const scoreEl = document.getElementById('score');
  const highScoreEl = document.getElementById('highScore');
  const statusBadge = document.getElementById('statusBadge');
  const difficultySelect = document.getElementById('difficultySelect');
  const wallModeSelect = document.getElementById('wallModeSelect');
  const soundBtn = document.getElementById('soundBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const restartBtn = document.getElementById('restartBtn');
  const startBtn = document.getElementById('startBtn');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayMessage = document.getElementById('overlayMessage');

  let audioCtx = null;
  let soundEnabled = true;

  let snake = [];
  let direction = 'right';
  let inputQueue = [];
  let food = { x: 0, y: 0 };
  let bonusFood = null; // { x, y, expiresAt }
  let particles = [];
  let floatingTexts = [];
  let shakeTime = 0;
  let canvasLogicalSize = 480;

  let score = 0;
  let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
  let state = 'ready'; // 'ready' | 'running' | 'paused' | 'gameover'
  let lastTickTime = 0;
  let rafId = null;

  let touchStartX = 0;
  let touchStartY = 0;

  highScoreEl.textContent = String(highScore);

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = 'sine', volume = 0.08) {
    const ac = ensureAudio();
    if (!ac) return;

    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);

    gain.gain.setValueAtTime(volume, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);

    osc.connect(gain);
    gain.connect(ac.destination);

    osc.start();
    osc.stop(ac.currentTime + duration);
  }

  function playEatSound(isBonus = false) {
    if (isBonus) {
      playTone(660, 0.09, 'triangle', 0.1);
      setTimeout(() => playTone(880, 0.12, 'triangle', 0.1), 65);
    } else {
      playTone(520, 0.08, 'sine', 0.08);
      setTimeout(() => playTone(680, 0.08, 'sine', 0.07), 45);
    }
  }

  function playGameOverSound() {
    playTone(260, 0.16, 'sawtooth', 0.08);
    setTimeout(() => playTone(180, 0.25, 'sawtooth', 0.08), 120);
  }

  function setStatus(newState) {
    state = newState;
    statusBadge.classList.remove('paused', 'gameover');

    if (state === 'ready') {
      statusBadge.textContent = 'جاهز';
      pauseBtn.disabled = true;
      pauseBtn.textContent = 'إيقاف مؤقت';
    } else if (state === 'running') {
      statusBadge.textContent = 'جاري اللعب';
      pauseBtn.disabled = false;
      pauseBtn.textContent = 'إيقاف مؤقت';
    } else if (state === 'paused') {
      statusBadge.textContent = 'متوقف مؤقتاً';
      statusBadge.classList.add('paused');
      pauseBtn.disabled = false;
      pauseBtn.textContent = 'استئناف';
    } else if (state === 'gameover') {
      statusBadge.textContent = 'انتهت اللعبة';
      statusBadge.classList.add('gameover');
      pauseBtn.disabled = true;
      pauseBtn.textContent = 'إيقاف مؤقت';
    }
  }

  function showOverlay(title, message, btnText) {
    overlayTitle.textContent = title;
    overlayMessage.textContent = message;
    startBtn.textContent = btnText;
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function isCellOccupied(x, y) {
    if (snake.some((seg) => seg.x === x && seg.y === y)) return true;
    if (food && food.x === x && food.y === y) return true;
    if (bonusFood && bonusFood.x === x && bonusFood.y === y) return true;
    return false;
  }

  function randomFreeCell() {
    const freeCells = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (!isCellOccupied(x, y)) {
          freeCells.push({ x, y });
        }
      }
    }
    if (freeCells.length === 0) return null;
    return freeCells[Math.floor(Math.random() * freeCells.length)];
  }

  function spawnFood() {
    const cell = randomFreeCell();
    if (cell) food = cell;
  }

  function maybeSpawnBonusFood() {
    if (bonusFood || Math.random() > 0.2) return;
    const cell = randomFreeCell();
    if (!cell) return;
    bonusFood = {
      x: cell.x,
      y: cell.y,
      expiresAt: performance.now() + 7000,
    };
  }

  function spawnParticles(gridX, gridY, color) {
    const cellSize = canvasLogicalSize / GRID_SIZE;
    const cx = (gridX + 0.5) * cellSize;
    const cy = (gridY + 0.5) * cellSize;

    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.35;
      const speed = 1.5 + Math.random() * 2.8;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        color,
      });
    }
  }

  function spawnFloatingText(gridX, gridY, text, color) {
    const cellSize = canvasLogicalSize / GRID_SIZE;
    floatingTexts.push({
      x: (gridX + 0.5) * cellSize,
      y: (gridY + 0.3) * cellSize,
      text,
      color,
      life: 1,
    });
  }

  function resetGame() {
    const mid = Math.floor(GRID_SIZE / 2);
    snake = [
      { x: mid, y: mid },
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
    ];
    direction = 'right';
    inputQueue = [];
    bonusFood = null;
    particles = [];
    floatingTexts = [];
    shakeTime = 0;
    score = 0;
    scoreEl.textContent = '0';
    spawnFood();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    hideOverlay();
    setStatus('running');
    lastTickTime = performance.now();
  }

  function togglePause() {
    if (state === 'running') {
      setStatus('paused');
      showOverlay('اللعبة متوقفة', 'اضغط على استئناف أو مفتاح المسافة للمتابعة.', 'استئناف اللعب');
    } else if (state === 'paused') {
      hideOverlay();
      setStatus('running');
      lastTickTime = performance.now();
    }
  }

  function endGame(won = false) {
    setStatus('gameover');
    if (!won) shakeTime = 14;
    playGameOverSound();
    const title = won ? 'فوز رائع! 🏆' : 'انتهت اللعبة!';
    const msg = won
      ? `أكملت اللوحة بالكامل! نتيجتك النهائية: ${score}`
      : `نتيجتك: ${score} — أعلى نتيجة: ${highScore}`;
    showOverlay(title, msg, 'العب مجدداً');
  }

  function enqueueDirection(nextDir) {
    if (!DIRECTIONS[nextDir]) return;
    const lastPlanned = inputQueue.length > 0 ? inputQueue[inputQueue.length - 1] : direction;
    if (nextDir === lastPlanned || OPPOSITE[nextDir] === lastPlanned) return;
    if (inputQueue.length < 2) {
      inputQueue.push(nextDir);
    }
  }

  function updateScore(points) {
    score += points;
    scoreEl.textContent = String(score);
    if (score > highScore) {
      highScore = score;
      highScoreEl.textContent = String(highScore);
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    }
  }

  function step(now) {
    if (bonusFood && now >= bonusFood.expiresAt) {
      bonusFood = null;
    }

    if (inputQueue.length > 0) {
      direction = inputQueue.shift();
    }

    const vec = DIRECTIONS[direction];
    let nextX = snake[0].x + vec.x;
    let nextY = snake[0].y + vec.y;

    if (wallModeSelect.value === 'wrap') {
      nextX = (nextX + GRID_SIZE) % GRID_SIZE;
      nextY = (nextY + GRID_SIZE) % GRID_SIZE;
    } else if (nextX < 0 || nextX >= GRID_SIZE || nextY < 0 || nextY >= GRID_SIZE) {
      endGame(false);
      return;
    }

    const ateFood = nextX === food.x && nextY === food.y;
    const ateBonus = bonusFood && nextX === bonusFood.x && nextY === bonusFood.y;

    // Tail moves away unless snake is growing this tick
    const bodyToCheck = ateFood || ateBonus ? snake : snake.slice(0, -1);
    const hitSelf = bodyToCheck.some((seg) => seg.x === nextX && seg.y === nextY);
    if (hitSelf) {
      endGame(false);
      return;
    }

    snake.unshift({ x: nextX, y: nextY });

    if (ateFood) {
      updateScore(10);
      playEatSound(false);
      spawnParticles(food.x, food.y, '#fb7185');
      spawnFloatingText(food.x, food.y, '+10', '#fda4af');
      if (snake.length === GRID_SIZE * GRID_SIZE) {
        endGame(true);
        return;
      }
      spawnFood();
      maybeSpawnBonusFood();
    } else if (ateBonus) {
      updateScore(30);
      playEatSound(true);
      spawnParticles(bonusFood.x, bonusFood.y, '#fbbf24');
      spawnFloatingText(bonusFood.x, bonusFood.y, '+30', '#fde047');
      bonusFood = null;
    } else {
      snake.pop();
    }
  }

  function drawRoundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasLogicalSize = rect.width;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawGrid(cellSize) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
    ctx.lineWidth = 1;
    for (let i = 1; i < GRID_SIZE; i++) {
      const pos = Math.floor(i * cellSize) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, canvasLogicalSize);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(canvasLogicalSize, pos);
      ctx.stroke();
    }
  }

  function drawFood(cellSize, now) {
    const pulse = 1 + Math.sin(now * 0.008) * 0.08;

    // Regular food
    const fx = (food.x + 0.5) * cellSize;
    const fy = (food.y + 0.5) * cellSize;
    const radius = cellSize * 0.36 * pulse;

    ctx.save();
    ctx.shadowColor = 'rgba(244, 63, 94, 0.7)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(fx, fy, radius, 0, Math.PI * 2);
    ctx.fill();

    // Glossy highlight on apple
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.ellipse(fx - radius * 0.28, fy - radius * 0.28, radius * 0.26, radius * 0.14, -0.7, 0, Math.PI * 2);
    ctx.fill();

    // Small leaf highlight
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.ellipse(fx + radius * 0.25, fy - radius * 0.85, radius * 0.3, radius * 0.16, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Bonus golden food
    if (bonusFood) {
      const bx = (bonusFood.x + 0.5) * cellSize;
      const by = (bonusFood.y + 0.5) * cellSize;
      const bRadius = cellSize * 0.4 * (1 + Math.sin(now * 0.014) * 0.12);
      const remainingRatio = Math.max(0, (bonusFood.expiresAt - now) / 7000);

      ctx.save();
      ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(bx, by, bRadius, 0, Math.PI * 2);
      ctx.fill();

      // Countdown ring
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, cellSize * 0.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remainingRatio);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawSnake(cellSize, now) {
    const total = snake.length;

    for (let i = total - 1; i >= 0; i--) {
      const seg = snake[i];
      const isHead = i === 0;
      const pad = isHead ? 1.5 : 2.4;
      const x = seg.x * cellSize + pad;
      const y = seg.y * cellSize + pad;
      const size = cellSize - pad * 2;
      const radius = isHead ? size * 0.38 : size * 0.3;

      const t = total > 1 ? i / (total - 1) : 0;
      const lightness = Math.round(52 - t * 22);
      ctx.fillStyle = isHead ? '#34d399' : `hsl(158, 78%, ${lightness}%)`;

      ctx.save();
      if (isHead) {
        ctx.shadowColor = 'rgba(52, 211, 153, 0.5)';
        ctx.shadowBlur = 14;
      }
      drawRoundedRect(x, y, size, size, radius);

      // Subtle scale highlight
      if (!isHead && i % 2 === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.arc(x + size * 0.5, y + size * 0.5, size * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (isHead) {
        drawTongue(seg, cellSize, now);
        drawEyes(seg, cellSize);
      }
    }
  }

  function drawTongue(head, cellSize, now) {
    // Flick tongue periodically when running
    if (state !== 'running' || Math.sin(now * 0.008) < 0.45) return;
    const vec = DIRECTIONS[direction];
    const cx = (head.x + 0.5) * cellSize + vec.x * cellSize * 0.46;
    const cy = (head.y + 0.5) * cellSize + vec.y * cellSize * 0.46;
    const len = cellSize * 0.24;
    const tipX = cx + vec.x * len;
    const tipY = cy + vec.y * len;

    ctx.save();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = Math.max(1.5, cellSize * 0.08);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.restore();
  }

  function drawEyes(head, cellSize) {
    const cx = (head.x + 0.5) * cellSize;
    const cy = (head.y + 0.5) * cellSize;
    const offsetForward = cellSize * 0.16;
    const offsetSide = cellSize * 0.19;
    const scleraRadius = Math.max(2.5, cellSize * 0.125);
    const pupilRadius = Math.max(1.4, cellSize * 0.068);

    const vec = DIRECTIONS[direction];
    const perp = { x: -vec.y, y: vec.x };

    const e1x = cx + vec.x * offsetForward + perp.x * offsetSide;
    const e1y = cy + vec.y * offsetForward + perp.y * offsetSide;
    const e2x = cx + vec.x * offsetForward - perp.x * offsetSide;
    const e2y = cy + vec.y * offsetForward - perp.y * offsetSide;

    ctx.fillStyle = '#ecfdf5';
    ctx.beginPath();
    ctx.arc(e1x, e1y, scleraRadius, 0, Math.PI * 2);
    ctx.arc(e2x, e2y, scleraRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#022c22';
    ctx.beginPath();
    ctx.arc(e1x + vec.x * 1.2, e1y + vec.y * 1.2, pupilRadius, 0, Math.PI * 2);
    ctx.arc(e2x + vec.x * 1.2, e2y + vec.y * 1.2, pupilRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  function updateAndDrawParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.05;

      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function updateAndDrawFloatingTexts() {
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 0.7;
      ft.life -= 0.03;
      if (ft.life <= 0) {
        floatingTexts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = ft.life;
      ctx.fillStyle = ft.color;
      ctx.font = '800 15px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function render(now) {
    ctx.clearRect(0, 0, canvasLogicalSize, canvasLogicalSize);

    ctx.save();
    if (shakeTime > 0) {
      shakeTime--;
      const mag = (shakeTime / 14) * 5;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    const cellSize = canvasLogicalSize / GRID_SIZE;
    drawGrid(cellSize);
    drawFood(cellSize, now);
    drawSnake(cellSize, now);
    updateAndDrawParticles();
    updateAndDrawFloatingTexts();
    ctx.restore();
  }

  function loop(now) {
    if (state === 'running') {
      const tickInterval = SPEED_MS[difficultySelect.value] || SPEED_MS.normal;
      if (now - lastTickTime >= tickInterval) {
        lastTickTime = now;
        step(now);
      }
    }
    render(now);
    rafId = requestAnimationFrame(loop);
  }

  // Event listeners
  startBtn.addEventListener('click', () => {
    if (state === 'paused') {
      togglePause();
    } else {
      startGame();
    }
  });

  pauseBtn.addEventListener('click', togglePause);

  restartBtn.addEventListener('click', () => {
    startGame();
  });

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? '🔊' : '🔇';
    soundBtn.setAttribute('aria-pressed', String(soundEnabled));
    if (soundEnabled) ensureAudio();
  });

  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    const code = e.code;

    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key) || code === 'Space') {
      e.preventDefault();
    }

    if ((key === 'enter' || code === 'Enter') && (state === 'ready' || state === 'gameover')) {
      startGame();
      return;
    }

    if (code === 'Space' || code === 'KeyP' || key === 'p') {
      if (state === 'running' || state === 'paused') {
        togglePause();
      } else if (state === 'ready' || state === 'gameover') {
        startGame();
      }
      return;
    }

    let nextDir = null;
    if (key === 'arrowup' || code === 'KeyW') nextDir = 'up';
    else if (key === 'arrowdown' || code === 'KeyS') nextDir = 'down';
    else if (key === 'arrowleft' || code === 'KeyA') nextDir = 'left';
    else if (key === 'arrowright' || code === 'KeyD') nextDir = 'right';

    if (!nextDir) return;

    if (state === 'ready') {
      startGame();
    }
    if (state === 'running') {
      enqueueDirection(nextDir);
    }
  });

  canvas.addEventListener('touchstart', (e) => {
    const touch = e.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
  }, { passive: true });

  canvas.addEventListener('touchend', (e) => {
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;

    if (Math.abs(dx) < 22 && Math.abs(dy) < 22) return;

    if (state === 'ready') startGame();
    if (state !== 'running') return;

    if (Math.abs(dx) > Math.abs(dy)) {
      enqueueDirection(dx > 0 ? 'right' : 'left');
    } else {
      enqueueDirection(dy > 0 ? 'down' : 'up');
    }
  }, { passive: true });

  // Initialize
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  resetGame();
  setStatus('ready');
  showOverlay('مستعد للعب؟', 'استخدم الأسهم أو WASD أو اسحب على الشاشة للتحكم بالثعبان.', 'ابدأ اللعب');
  rafId = requestAnimationFrame(loop);
})();
