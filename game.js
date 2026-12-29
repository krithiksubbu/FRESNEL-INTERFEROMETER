"use strict";

const GAME_STATES = {
  START: "start",
  PLAYING: "playing",
  PAUSED: "paused",
  LEVEL_COMPLETE: "level_complete",
  WIN: "win",
  GAME_OVER: "gameover",
};

const LEVELS = [
  { id: 1, name: "Coherent Source", targetFringes: 3, timeLimit: 90 },
  { id: 2, name: "Single Mirror", targetFringes: 4, timeLimit: 90 },
  { id: 3, name: "Fresnel Biprism", targetFringes: 5, timeLimit: 105 },
  { id: 4, name: "Dual Path Phase", targetFringes: 6, timeLimit: 120 },
  { id: 5, name: "Master Interferometer", targetFringes: 8, timeLimit: 120 },
];

class FresnelGame {
  constructor() {
    this.canvas = document.getElementById("game-canvas");
    this.ctx = this.canvas.getContext("2d");

    // UI elements
    this.hud = document.getElementById("hud");
    this.hudLevel = document.getElementById("hud-level");
    this.hudScore = document.getElementById("hud-score");
    this.hudTimer = document.getElementById("hud-timer");
    this.hudAlignment = document.getElementById("hud-alignment");
    this.hudRipples = document.getElementById("hud-ripples");
    this.hudEnergy = document.getElementById("hud-energy");
    this.hudFog = document.getElementById("hud-fog");

    this.screens = {
      [GAME_STATES.START]: document.getElementById("screen-start"),
      [GAME_STATES.PAUSED]: document.getElementById("screen-pause"),
      [GAME_STATES.LEVEL_COMPLETE]: document.getElementById("screen-level-complete"),
      [GAME_STATES.WIN]: document.getElementById("screen-win"),
      [GAME_STATES.GAME_OVER]: document.getElementById("screen-gameover"),
    };

    this.levelCompleteTitleEl = document.getElementById("level-complete-title");
    this.levelCompleteScoreEl = document.getElementById("level-complete-score");
    this.winScoreEl = document.getElementById("win-score");
    this.winTimeEl = document.getElementById("win-time");
    this.gameoverScoreEl = document.getElementById("gameover-score");

    // Game state
    this.state = GAME_STATES.START;
    this.currentLevelIndex = 0;
    this.score = 0;
    this.elapsedTime = 0;
    this.lastTimestamp = 0;
    this.animTime = 0;
    this.lightningAlpha = 0;
    this.nextLightningIn = 3.5;
    this.lightningBolt = [];
    this.lockTimer = 0;

    // Player & controls
    this.keys = new Set();
    this.player = { x: 180, y: 300, radius: 14, speed: 240 };
    this.mouse = { x: 0, y: 0 };
    this.optics = [];
    this.selectedOptic = null;
    this.hoveredOptic = null;
    this.isDraggingOptic = false;
    this.moveFeedback = { valid: true, message: "" };
    this.energy = 100;
    this.maxEnergy = 100;
    this.levelTimeRemaining = 90;
    this.fogDensity = 0.25;
    this.fogIntensity = 0.4;
    this.playerHistory = [];
    this.shadow = { x: 0, y: 0, radius: 13, active: false };
    this.particles = [];
    this.isMuted = false;
    this.audioCtx = null;

    this.bindEvents();
    this.resizeCanvas();
    this.setState(GAME_STATES.START);
    requestAnimationFrame((ts) => this.loop(ts));
  }

  bindEvents() {
    window.addEventListener("resize", () => this.resizeCanvas());

    document.getElementById("btn-start").addEventListener("click", () => this.startGame(0));
    document.querySelectorAll(".stage-btn").forEach((btn) => {
      btn.addEventListener("click", () => this.startGame(Number(btn.dataset.stage)));
    });
    document.getElementById("btn-mute").addEventListener("click", (e) => {
      this.isMuted = !this.isMuted;
      e.target.textContent = this.isMuted ? "UNMUTE" : "MUTE";
    });
    document.getElementById("btn-pause").addEventListener("click", () => this.togglePause());
    document.getElementById("btn-resume").addEventListener("click", () => this.togglePause());

    document.getElementById("btn-restart-hud").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-restart-pause").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-continue-level").addEventListener("click", () => {
      this.loadLevel(this.currentLevelIndex + 1);
      this.setState(GAME_STATES.PLAYING);
    });
    document.getElementById("btn-restart-level").addEventListener("click", () => {
      this.loadLevel(this.currentLevelIndex);
      this.setState(GAME_STATES.PLAYING);
    });
    document.getElementById("btn-restart-win").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-restart-gameover").addEventListener("click", () => this.restartGame());

    window.addEventListener("keydown", (e) => {
      this.keys.add(e.key.toLowerCase());
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
          this.togglePause();
        }
      } else if (e.key === "r" || e.key === "R") {
        if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.GAME_OVER) {
          this.restartGame();
        }
      } else if (this.state === GAME_STATES.PLAYING && this.selectedOptic) {
        if ((e.key === "q" || e.key === "Q") && this.consumeEnergy(2.5)) this.selectedOptic.angle -= 0.15;
        if ((e.key === "e" || e.key === "E") && this.consumeEnergy(2.5)) this.selectedOptic.angle += 0.15;
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    this.canvas.addEventListener("mousemove", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      if (this.isDraggingOptic && this.selectedOptic && this.selectedOptic.type === "splitter") {
        this.tryMoveSplitter(this.mouse.x, this.mouse.y);
      } else {
        this.hoveredOptic = this.findOpticAt(this.mouse.x, this.mouse.y);
      }
    });

    this.canvas.addEventListener("mousedown", (e) => {
      if (this.state !== GAME_STATES.PLAYING) return;
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      this.selectedOptic = this.findOpticAt(mx, my);
      if (this.selectedOptic && this.selectedOptic.type === "splitter") {
        this.isDraggingOptic = true;
      }
    });

    window.addEventListener("mouseup", () => {
      this.isDraggingOptic = false;
    });

    this.canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.state !== GAME_STATES.PLAYING || !this.selectedOptic) return;
        e.preventDefault();
        if (this.consumeEnergy(1.5)) {
          this.selectedOptic.angle += Math.sign(e.deltaY) * 0.1;
        }
      },
      { passive: false }
    );
  }

  resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.width = width;
    this.height = height;
    if (this.optics.length === 0) {
      this.initOpticsLayout();
    }
  }

  getChamberBounds() {
    const padX = Math.max(40, this.width * 0.08);
    const topY = 72;
    const bottomY = this.height - 68;
    return {
      left: padX,
      right: this.width - padX,
      top: topY,
      bottom: bottomY - 14,
    };
  }

  initOpticsLayout() {
    const w = this.width;
    const cy = this.height * 0.5;
    const isLevel2Plus = this.currentLevelIndex >= 1;
    this.optics = [
      { id: "lens", type: "lens", x: w * 0.28, y: cy, radius: 34, angle: 0 },
      { id: "splitter", type: "splitter", x: w * 0.44, y: cy, radius: 36, angle: -Math.PI / 4 },
      { id: "prism-1", type: "prism", x: w * 0.56, y: cy - 110, radius: 32, angle: isLevel2Plus ? 0.45 : 0 },
      { id: "prism-2", type: "prism", x: w * 0.72, y: cy - 110, radius: 32, angle: isLevel2Plus ? -0.35 : 0.2 },
      { id: "mirror", type: "mirror", x: w * 0.72, y: cy, radius: 36, angle: -Math.PI / 6 },
    ];
    if (isLevel2Plus) {
      this.optics.push({
        id: "splitter-2",
        type: "splitter",
        x: w * 0.36,
        y: cy + 95,
        radius: 34,
        angle: Math.PI / 4,
      });
    }
    this.selectedOptic = null;
    this.hoveredOptic = null;
  }

  findOpticAt(x, y) {
    for (const opt of this.optics) {
      const dx = x - opt.x;
      const dy = y - opt.y;
      if (dx * dx + dy * dy <= (opt.radius + 8) * (opt.radius + 8)) {
        return opt;
      }
    }
    return null;
  }

  setState(newState) {
    this.state = newState;

    Object.values(this.screens).forEach((el) => el.classList.add("hidden"));
    if (this.screens[newState]) {
      this.screens[newState].classList.remove("hidden");
    }

    const showHud = newState === GAME_STATES.PLAYING || newState === GAME_STATES.PAUSED;
    this.hud.classList.toggle("hidden", !showHud);

    if (newState === GAME_STATES.LEVEL_COMPLETE) {
      this.levelCompleteTitleEl.textContent = `LEVEL ${this.currentLevelIndex + 1} COMPLETE`;
      this.levelCompleteScoreEl.textContent = this.score;
    } else if (newState === GAME_STATES.WIN) {
      this.winScoreEl.textContent = this.score;
      this.winTimeEl.textContent = this.formatTime(this.elapsedTime);
    } else if (newState === GAME_STATES.GAME_OVER) {
      this.gameoverScoreEl.textContent = this.score;
    }
  }

  startGame(startIndex = 0) {
    this.initAudio();
    this.currentLevelIndex = startIndex;
    this.score = 0;
    this.elapsedTime = 0;
    this.loadLevel(this.currentLevelIndex);
    this.setState(GAME_STATES.PLAYING);
  }

  initAudio() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume();
    }
  }

  playTone(freq, duration = 0.08, type = "sine") {
    if (this.isMuted || !this.audioCtx) return;
    const osc = this.audioCtx.createOscillator();
    const gain = this.audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, this.audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.audioCtx.destination);
    osc.start();
    osc.stop(this.audioCtx.currentTime + duration);
  }

  restartGame() {
    this.startGame();
  }

  togglePause() {
    if (this.state === GAME_STATES.PLAYING) {
      this.setState(GAME_STATES.PAUSED);
    } else if (this.state === GAME_STATES.PAUSED) {
      this.setState(GAME_STATES.PLAYING);
    }
  }

  loadLevel(index) {
    this.currentLevelIndex = index;
    this.lockTimer = 0;
    this.energy = this.maxEnergy;
    this.levelTimeRemaining = LEVELS[index].timeLimit;
    this.playerHistory = [];
    this.shadow.active = false;
    const bounds = this.getChamberBounds();
    this.player.x = bounds.left + 60;
    this.player.y = (bounds.top + bounds.bottom) * 0.5;
    this.initOpticsLayout();
    this.updateHud();
  }

  updateHud() {
    this.hudLevel.textContent = `${this.currentLevelIndex + 1} / ${LEVELS.length}`;
    this.hudScore.textContent = this.score;
    this.hudTimer.textContent = this.formatTime(this.levelTimeRemaining);

    const alignPct = Math.round(((this.getInterferenceFactor() + 1) * 0.5) * 100);
    this.hudAlignment.textContent = `${alignPct}%`;
    this.hudAlignment.style.color =
      alignPct >= 85 ? "#34d399" : alignPct < 35 ? "#f87171" : "#fbbf24";

    const overlaps = this.getOverlappingRipples();
    this.hudRipples.textContent = overlaps.cancelReady ? `${overlaps.count} (CANCEL)` : `${overlaps.count}`;
    this.hudRipples.style.color = overlaps.cancelReady ? "#f87171" : "#38bdf8";

    const energyPct = Math.round(this.energy);
    this.hudEnergy.textContent = `${energyPct}%`;
    this.hudEnergy.style.color = energyPct < 25 ? "#f87171" : energyPct < 50 ? "#fbbf24" : "#34d399";

    const fogPct = Math.round(this.fogDensity * 100);
    this.hudFog.textContent = fogPct >= 55 ? `HIGH (${fogPct}%)` : `LOW (${fogPct}%)`;
    this.hudFog.style.color = fogPct >= 55 ? "#fbbf24" : "#94a3b8";
  }

  consumeEnergy(amount) {
    if (this.energy < amount) return false;
    this.energy = Math.max(0, this.energy - amount);
    return true;
  }

  formatTime(seconds) {
    const total = Math.floor(seconds);
    const mins = String(Math.floor(total / 60)).padStart(2, "0");
    const secs = String(total % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  update(dt) {
    this.animTime += dt;

    // Lightning timer & decay
    this.nextLightningIn -= dt;
    if (this.nextLightningIn <= 0) {
      this.lightningAlpha = 0.85;
      this.nextLightningIn = 4 + Math.random() * 7;
      this.generateLightningBolt();
    }
    if (this.lightningAlpha > 0) {
      this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 2.4);
    }
    this.updateParticles(dt);

    if (this.state !== GAME_STATES.PLAYING) return;

    this.elapsedTime += dt;
    this.fogDensity = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(this.animTime * 0.25 + this.currentLevelIndex));
    this.fogIntensity = 0.3 + this.fogDensity * 0.6;
    this.levelTimeRemaining = Math.max(0, this.levelTimeRemaining - dt);
    if (this.levelTimeRemaining <= 0) {
      this.setState(GAME_STATES.GAME_OVER);
      return;
    }
    this.energy = Math.min(this.maxEnergy, this.energy + dt * 4.5);
    this.updatePlayer(dt);
    this.updateShadow();
    this.updateSelectedSplitter(dt);
    this.updateParticles(dt);
    this.checkInterferenceObjective(dt);
    this.updateHud();
  }

  checkInterferenceObjective(dt) {
    const level = LEVELS[this.currentLevelIndex];
    const alignPct = Math.round(((this.getInterferenceFactor() + 1) * 0.5) * 100);
    const isCancelLevel = level.id % 2 === 0;
    const centerChannel = this.getNarrowChannels().find((c) => c.id === "center");
    const channelOpen = centerChannel ? !centerChannel.blocked : true;
    const met = channelOpen && (isCancelLevel ? alignPct <= 15 : alignPct >= 90);

    if (met) {
      this.lockTimer += dt;
      if (this.lockTimer >= 1.2) {
        const energyBonus = Math.round(this.energy * 2);
        this.score += 250 + energyBonus;
        this.playTone(660, 0.2, "triangle");
        this.spawnParticles(this.width * 0.84, this.height * 0.5, "#34d399", 18);
        if (this.currentLevelIndex + 1 < LEVELS.length) {
          this.setState(GAME_STATES.LEVEL_COMPLETE);
        } else {
          this.setState(GAME_STATES.WIN);
        }
      }
    } else {
      this.lockTimer = Math.max(0, this.lockTimer - dt * 2);
    }
  }

  updateSelectedSplitter(dt) {
    if (!this.selectedOptic || this.selectedOptic.type !== "splitter") return;
    let dx = 0;
    let dy = 0;
    if (this.keys.has("j")) dx -= 1;
    if (this.keys.has("l")) dx += 1;
    if (this.keys.has("i")) dy -= 1;
    if (this.keys.has("k")) dy += 1;
    if (dx !== 0 || dy !== 0) {
      const speed = 180;
      this.tryMoveSplitter(this.selectedOptic.x + dx * speed * dt, this.selectedOptic.y + dy * speed * dt);
    }
  }

  tryMoveSplitter(targetX, targetY) {
    const splitter = this.selectedOptic;
    if (!splitter || splitter.type !== "splitter") return;

    const b = this.getChamberBounds();
    const margin = splitter.radius + 16;
    const inBounds =
      targetX >= b.left + margin &&
      targetX <= b.right - margin &&
      targetY >= b.top + margin &&
      targetY <= b.bottom - margin;

    let overlaps = false;
    for (const opt of this.optics) {
      if (opt === splitter) continue;
      if (Math.hypot(targetX - opt.x, targetY - opt.y) < splitter.radius + opt.radius + 8) {
        overlaps = true;
        break;
      }
    }

    if (inBounds && !overlaps) {
      if (!this.consumeEnergy(0.4)) {
        this.moveFeedback = { valid: false, message: "LOW ENERGY" };
        return;
      }
      splitter.x = targetX;
      splitter.y = targetY;
      this.moveFeedback = { valid: true, message: "VALID" };
    } else {
      this.moveFeedback = { valid: false, message: "INVALID POSITION" };
    }
  }

  updatePlayer(dt) {
    let dx = 0;
    let dy = 0;
    if (this.keys.has("arrowleft") || this.keys.has("a")) dx -= 1;
    if (this.keys.has("arrowright") || this.keys.has("d")) dx += 1;
    if (this.keys.has("arrowup") || this.keys.has("w")) dy -= 1;
    if (this.keys.has("arrowdown") || this.keys.has("s")) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      this.player.x += (dx / len) * this.player.speed * dt;
      this.player.y += (dy / len) * this.player.speed * dt;
    }

    // Movement boundaries inside lighthouse chamber
    const b = this.getChamberBounds();
    const r = this.player.radius;
    this.player.x = Math.max(b.left + r, Math.min(b.right - r, this.player.x));
    this.player.y = Math.max(b.top + r, Math.min(b.bottom - r, this.player.y));

    // Collision detection against optical elements
    for (const opt of this.optics) {
      const ox = this.player.x - opt.x;
      const oy = this.player.y - opt.y;
      const dist = Math.hypot(ox, oy);
      const minDist = r + opt.radius;
      if (dist > 0 && dist < minDist) {
        const push = minDist - dist;
        this.player.x += (ox / dist) * push;
        this.player.y += (oy / dist) * push;
      }
    }

    // Record player movement history
    this.playerHistory.push({ t: this.elapsedTime, x: this.player.x, y: this.player.y });
    const cutoff = this.elapsedTime - 4.0;
    while (this.playerHistory.length > 0 && this.playerHistory[0].t < cutoff) {
      this.playerHistory.shift();
    }
  }

  updateShadow() {
    const targetTime = this.elapsedTime - 3.0;
    if (targetTime < 0 || this.playerHistory.length === 0) {
      this.shadow.active = false;
      return;
    }

    let chosen = this.playerHistory[0];
    for (const entry of this.playerHistory) {
      if (entry.t <= targetTime) chosen = entry;
      else break;
    }

    this.shadow.x = chosen.x;
    this.shadow.y = chosen.y;
    this.shadow.active = true;

    // Player-shadow collision detection
    const dist = Math.hypot(this.player.x - this.shadow.x, this.player.y - this.shadow.y);
    if (dist < this.player.radius + this.shadow.radius) {
      this.setState(GAME_STATES.GAME_OVER);
    }
  }

  generateLightningBolt() {
    const startX = this.width * (0.15 + Math.random() * 0.7);
    const points = [{ x: startX, y: 0 }];
    let x = startX;
    let y = 0;
    const targetY = this.height * 0.58;
    while (y < targetY) {
      y += 22 + Math.random() * 28;
      x += (Math.random() - 0.5) * 44;
      points.push({ x, y });
    }
    this.lightningBolt = points;
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    this.renderOceanAndSky(ctx);
    this.renderLighthouseChamber(ctx);
    this.renderWaterChannels(ctx);
    this.renderRefractionBands(ctx);
    this.renderWavePaths(ctx);
    this.renderOpticalNodes(ctx);
    this.renderOpticalElements(ctx);
    this.renderShadow(ctx);
    this.renderPlayer(ctx);
    this.renderParticles(ctx);
    this.renderSeaFog(ctx);

    if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
      const level = LEVELS[this.currentLevelIndex];
      const isCancel = level.id % 2 === 0;
      const objText = isCancel ? "OBJECTIVE: DESTRUCTIVE CANCELLATION (<=15%)" : "OBJECTIVE: CONSTRUCTIVE LOCK (>=90%)";
      ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
      ctx.font = "600 14px Segoe UI, sans-serif";
      ctx.fillText(`LEVEL ${level.id}: ${level.name.toUpperCase()}  —  ${objText}`, 24, this.height - 24);

      if (this.energy < 25) {
        ctx.fillStyle = "rgba(248, 113, 113, 0.92)";
        ctx.font = "700 13px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("LOW ENERGY WARNING — RECOVERING", this.width * 0.5, 86);
        ctx.textAlign = "left";
      } else if (this.fogDensity >= 0.55) {
        ctx.fillStyle = "rgba(251, 191, 36, 0.92)";
        ctx.font = "700 13px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("SEA FOG WARNING — REDUCED OPTICAL VISIBILITY", this.width * 0.5, 86);
        ctx.textAlign = "left";
      }

      if (level.id === 1) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.92)";
        ctx.font = "600 13px Segoe UI, sans-serif";
        ctx.fillText(
          "TUTORIAL: Click the Mirror or Prism and rotate (Q/E or Scroll) to align constructive interference!",
          24,
          this.height - 46
        );
      }

      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
      ctx.font = "500 12px Segoe UI, sans-serif";
      ctx.fillText(
        "WASD / Arrows: Move  |  Click: Select Optic  |  Q / E or Scroll: Rotate",
        this.width - 24,
        this.height - 24
      );
      ctx.textAlign = "left";
    }
  }

  renderSeaFog(ctx) {
    const w = this.width;
    const h = this.height;
    ctx.save();
    // Overall optical visibility haze
    ctx.fillStyle = `rgba(148, 163, 184, ${this.fogDensity * 0.22})`;
    ctx.fillRect(0, 0, w, h);

    // Animated moving sea-fog bands
    for (let i = 0; i < 4; i++) {
      const bandY = h * (0.24 + i * 0.16);
      const drift = ((this.animTime * (18 + i * 7)) % (w + 360)) - 180;
      const grad = ctx.createRadialGradient(drift, bandY, 20, drift, bandY, 220);
      grad.addColorStop(0, `rgba(203, 213, 225, ${this.fogIntensity * 0.28})`);
      grad.addColorStop(1, "rgba(203, 213, 225, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, bandY - 120, w, 240);
    }
    ctx.restore();
  }

  renderOceanAndSky(ctx) {
    const w = this.width;
    const h = this.height;

    // Stormy coastal sky (shifts palette per level)
    const isLevel2Plus = this.currentLevelIndex >= 1;
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    skyGrad.addColorStop(0, isLevel2Plus ? "#031014" : "#040812");
    skyGrad.addColorStop(0.6, isLevel2Plus ? "#082229" : "#0b172a");
    skyGrad.addColorStop(1, isLevel2Plus ? "#0f3842" : "#132945");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Lightning flash & bolt
    if (this.lightningAlpha > 0.01) {
      ctx.fillStyle = `rgba(186, 230, 253, ${this.lightningAlpha * 0.22})`;
      ctx.fillRect(0, 0, w, h);

      if (this.lightningBolt.length > 1) {
        ctx.save();
        ctx.strokeStyle = `rgba(224, 242, 254, ${this.lightningAlpha})`;
        ctx.lineWidth = 2.5;
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.moveTo(this.lightningBolt[0].x, this.lightningBolt[0].y);
        for (let i = 1; i < this.lightningBolt.length; i++) {
          ctx.lineTo(this.lightningBolt[i].x, this.lightningBolt[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ocean storm rain streaks
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 45; i++) {
      const rx = ((i * 97 + this.animTime * 220) % (w + 100)) - 50;
      const ry = ((i * 61 + this.animTime * 480) % (h * 0.72));
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 8, ry + 18);
    }
    ctx.stroke();
    ctx.restore();

    // Animated ocean waves
    const waveLayers = [
      { yBase: h * 0.68, amp: 8, freq: 0.012, speed: 1.1, color: "#0b2239" },
      { yBase: h * 0.74, amp: 11, freq: 0.016, speed: 1.6, color: "#081a2e" },
      { yBase: h * 0.81, amp: 14, freq: 0.02, speed: 2.1, color: "#051221" },
    ];

    waveLayers.forEach((layer) => {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 16) {
        const y =
          layer.yBase +
          Math.sin(x * layer.freq + this.animTime * layer.speed) * layer.amp +
          Math.cos(x * layer.freq * 0.5 - this.animTime * 0.8) * (layer.amp * 0.4);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    });
  }

  renderLighthouseChamber(ctx) {
    const w = this.width;
    const h = this.height;
    const padX = Math.max(40, w * 0.08);
    const topY = 72;
    const bottomY = h - 68;
    const chamberW = w - padX * 2;
    const chamberH = bottomY - topY;

    // Chamber glass backdrop
    ctx.save();
    ctx.fillStyle = "rgba(9, 17, 30, 0.52)";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(padX, topY, chamberW, chamberH, 16);
    } else {
      ctx.rect(padX, topY, chamberW, chamberH);
    }
    ctx.fill();
    ctx.stroke();

    // Brass/iron window mullions
    ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      const mx = padX + (chamberW / 4) * i;
      ctx.beginPath();
      ctx.moveTo(mx, topY);
      ctx.lineTo(mx, bottomY);
      ctx.stroke();
    }

    // Rotating Fresnel Beacon Beam sweeping from chamber apex
    ctx.save();
    const apexX = w * 0.5;
    const apexY = topY + 12;
    const sweepAngle = Math.sin(this.animTime * 0.45) * 0.55;
    ctx.translate(apexX, apexY);
    ctx.rotate(sweepAngle);
    const beamGrad = ctx.createLinearGradient(0, 0, 0, -260);
    beamGrad.addColorStop(0, "rgba(253, 224, 71, 0.24)");
    beamGrad.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(-140, -260);
    ctx.lineTo(140, -260);
    ctx.lineTo(14, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Stone/iron floor deck
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(padX - 10, bottomY - 14, chamberW + 20, 22);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(padX - 10, bottomY - 14, chamberW + 20, 22);
    ctx.restore();
  }

  getRefractionBands() {
    const w = this.width;
    const bands = [];
    const count = this.currentLevelIndex >= 2 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const span = w * 0.65;
      const x = w * 0.18 + ((this.animTime * (22 + i * 9) + i * (span / count)) % span);
      bands.push({ x, width: 34, shift: (i % 2 === 0 ? 1 : -1) * 0.35 });
    }
    return bands;
  }

  getRefractionShift() {
    const bands = this.getRefractionBands();
    const splitter = this.optics.find((o) => o.type === "splitter");
    const sx = splitter ? splitter.x : this.width * 0.44;
    let totalShift = 0;
    for (const b of bands) {
      if (Math.abs(b.x - sx) < b.width + 40) {
        totalShift += b.shift;
      }
    }
    return totalShift;
  }

  renderRefractionBands(ctx) {
    const h = this.height;
    const bands = this.getRefractionBands();
    ctx.save();
    for (const b of bands) {
      const grad = ctx.createLinearGradient(b.x - b.width * 0.5, 0, b.x + b.width * 0.5, 0);
      grad.addColorStop(0, "rgba(196, 181, 253, 0)");
      grad.addColorStop(0.5, "rgba(196, 181, 253, 0.18)");
      grad.addColorStop(1, "rgba(196, 181, 253, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(b.x - b.width * 0.5, 72, b.width, h - 140);

      // Refraction indicator
      ctx.fillStyle = "rgba(196, 181, 253, 0.75)";
      ctx.font = "600 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("REFRACT", b.x, 94);
    }
    ctx.restore();
  }

  getInterferenceFactor() {
    const splitter = this.optics.find((o) => o.type === "splitter");
    const prisms = this.optics.filter((o) => o.type === "prism");
    const mirror = this.optics.find((o) => o.type === "mirror");
    const pathOffset = splitter ? (splitter.x - this.width * 0.44) * 0.015 : 0;
    const prismPhase = prisms.reduce((acc, p) => acc + p.angle * 1.5, 0);
    const refractPhase = this.getRefractionShift();
    const phase = pathOffset + prismPhase + refractPhase + (mirror ? (mirror.angle + Math.PI / 6) * 2 : 0);
    return Math.cos(phase); // +1 constructive, -1 destructive cancellation
  }

  getRippleSources() {
    const w = this.width;
    const cy = this.height * 0.5;
    const sources = [{ x: w * 0.16, y: cy, strength: 1.0, radius: 130 }];
    if (this.currentLevelIndex >= 1) {
      sources.push({ x: w * 0.16, y: cy + 95, strength: 0.85, radius: 120 });
    }
    if (this.currentLevelIndex >= 2) {
      sources.push({ x: w * 0.16, y: cy - 110, strength: 0.75, radius: 115 });
    }
    return sources;
  }

  getOverlappingRipples() {
    const sources = this.getRippleSources();
    const splitters = this.optics.filter((o) => o.type === "splitter");
    let count = 0;
    let cancelReady = false;

    for (const src of sources) {
      for (const sp of splitters) {
        const d = Math.hypot(sp.x - src.x, sp.y - src.y);
        if (d < src.radius + sp.radius + 90) {
          count++;
        }
      }
    }

    if (this.getInterferenceFactor() < -0.3) {
      cancelReady = true;
    }
    return { count, cancelReady };
  }

  renderOpticalNodes(ctx) {
    const w = this.width;
    const cy = this.height * 0.5;
    const factor = this.getInterferenceFactor();

    // Multiple Ripple Sources
    const sources = this.getRippleSources();
    const labels = ["SOURCE A", "SOURCE B", "SOURCE C"];
    sources.forEach((src, idx) => {
      this.drawNode(ctx, src.x, src.y, labels[idx] || `SOURCE ${idx + 1}`, "#38bdf8", src.strength);
    });

    // Primary Detector
    const detColor = factor > 0.75 ? "#34d399" : factor < -0.3 ? "#f87171" : "#fbbf24";
    this.drawNode(ctx, w * 0.84, cy, "DETECTOR A", detColor, Math.max(0.2, (factor + 1) * 0.5));
    this.renderInterferenceRipples(ctx, w * 0.84, cy, factor, detColor);

    // Secondary Cancellation Target on Level 3+
    if (this.currentLevelIndex >= 2) {
      this.drawNode(ctx, w * 0.84, cy + 95, "DETECTOR B", detColor, Math.max(0.2, (factor + 1) * 0.5));
      this.renderInterferenceRipples(ctx, w * 0.84, cy + 95, factor, detColor);
    }

    // Visual feedback for cancellation opportunities
    if (factor < -0.3) {
      ctx.save();
      ctx.strokeStyle = "rgba(248, 113, 113, 0.75)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(w * 0.84, cy, 42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  renderInterferenceRipples(ctx, x, y, factor, color) {
    ctx.save();
    const rings = 3;
    for (let i = 0; i < rings; i++) {
      const r = 22 + ((this.animTime * 36 + i * 16) % 48);
      ctx.strokeStyle = color;
      ctx.globalAlpha = Math.max(0, (1 - (r - 22) / 48) * (0.35 + Math.abs(factor) * 0.45));
      ctx.lineWidth = factor > 0.75 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawNode(ctx, x, y, label, color, intensity) {
    ctx.save();
    // Ripple effect
    const rippleR = 18 + ((this.animTime * 28) % 24);
    ctx.strokeStyle = color;
    ctx.globalAlpha = Math.max(0, 0.55 * (1 - (rippleR - 18) / 24) * intensity);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, rippleR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16 * intensity;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "700 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, x, y + 28);
    ctx.restore();
  }

  renderWavePaths(ctx) {
    const w = this.width;
    const cy = this.height * 0.5;
    const factor = this.getInterferenceFactor();

    const splitter = this.optics.find((o) => o.type === "splitter");
    const prism1 = this.optics.find((o) => o.id === "prism-1");
    const prism2 = this.optics.find((o) => o.id === "prism-2");
    const mirror = this.optics.find((o) => o.type === "mirror");

    const srcX = w * 0.16;
    const splitX = splitter ? splitter.x : w * 0.44;
    const splitY = splitter ? splitter.y : cy;
    const p1X = prism1 ? prism1.x : w * 0.56;
    const p1Y = prism1 ? prism1.y : cy - 110;
    const p2X = prism2 ? prism2.x : w * 0.72;
    const p2Y = prism2 ? prism2.y : cy - 110;
    const mirX = mirror ? mirror.x : w * 0.72;
    const mirY = mirror ? mirror.y : cy;
    const detX = w * 0.84;

    // Path 1: Direct reference wave (distorted when overlapping refraction bands)
    const refractShift = this.getRefractionShift();
    if (Math.abs(refractShift) > 0.01) {
      const midX = (srcX + detX) * 0.5;
      const deflectY = cy + refractShift * 26;
      this.drawDirectionalWave(ctx, srcX, cy, midX, deflectY, "#38bdf8", 0.8);
      this.drawDirectionalWave(ctx, midX, deflectY, detX, cy, "#38bdf8", 0.8);
    } else {
      this.drawDirectionalWave(ctx, srcX, cy, detX, cy, "#38bdf8", 0.8);
    }

    // Path 2: Split wave -> Prism 1 -> Prism 2 -> Mirror -> Detector
    this.drawDirectionalWave(ctx, splitX, splitY, splitX, p1Y, "#34d399", 0.7);
    this.drawDirectionalWave(ctx, splitX, p1Y, p1X, p1Y, "#34d399", 0.7);
    this.drawDirectionalWave(ctx, p1X, p1Y, p2X, p2Y, "#c4b5fd", 0.75);
    this.drawDirectionalWave(ctx, p2X, p2Y, mirX, mirY, "#c4b5fd", 0.75);

    // Beam-splitting pulse animation at splitter
    const pulseR = 10 + ((this.animTime * 24) % 18);
    ctx.save();
    ctx.strokeStyle = "#34d399";
    ctx.globalAlpha = Math.max(0, 0.7 - (pulseR - 10) / 24);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(splitX, splitY, pulseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Combined interference output
    const outAlpha = Math.max(0.12, (factor + 1) * 0.5);
    const outColor = factor > 0.75 ? "#34d399" : factor < -0.3 ? "#f87171" : "#38bdf8";
    this.drawDirectionalWave(ctx, mirX, mirY, detX, cy, outColor, outAlpha);
  }

  drawDirectionalWave(ctx, x1, y1, x2, y2, color, alpha) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -(this.animTime * 90);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Direction chevron at midpoint
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(-5, -5);
    ctx.lineTo(5, 0);
    ctx.lineTo(-5, 5);
    ctx.stroke();
    ctx.restore();
  }

  getNarrowChannels() {
    const w = this.width;
    const cy = this.height * 0.5;
    const channels = [
      { id: "upper", x1: w * 0.44, y1: cy - 110, x2: w * 0.72, y2: cy - 110, width: 14 },
      { id: "center", x1: w * 0.16, y1: cy, x2: w * 0.84, y2: cy, width: 16 },
      { id: "lower", x1: w * 0.16, y1: cy + 95, x2: w * 0.72, y2: cy + 95, width: 14 },
    ];

    return channels.map((ch) => {
      let blocked = false;
      for (const opt of this.optics) {
        const onY = Math.abs(opt.y - ch.y1) < 22;
        const onX = opt.x >= ch.x1 && opt.x <= ch.x2;
        if (onY && onX && opt.type === "mirror" && Math.abs(Math.sin(opt.angle)) > 0.75) {
          blocked = true;
          break;
        }
      }
      return { ...ch, blocked };
    });
  }

  renderWaterChannels(ctx) {
    const channels = this.getNarrowChannels();
    const shimmer = (this.animTime * 65) % 36;

    ctx.save();
    for (const ch of channels) {
      // Channel boundaries
      ctx.strokeStyle = ch.blocked ? "rgba(248, 113, 113, 0.45)" : "rgba(14, 116, 144, 0.55)";
      ctx.lineWidth = ch.width;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ch.x1, ch.y1);
      ctx.lineTo(ch.x2, ch.y2);
      ctx.stroke();

      // Water-flow ripple feedback (animated when open, static/red when blocked)
      ctx.strokeStyle = ch.blocked ? "rgba(248, 113, 113, 0.8)" : "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 2;
      ctx.setLineDash(ch.blocked ? [4, 8] : [12, 24]);
      ctx.lineDashOffset = ch.blocked ? 0 : -shimmer;
      ctx.beginPath();
      ctx.moveTo(ch.x1, ch.y1);
      ctx.lineTo(ch.x2, ch.y2);
      ctx.stroke();

      if (ch.blocked) {
        ctx.setLineDash([]);
        ctx.fillStyle = "#f87171";
        ctx.font = "700 10px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("CHANNEL BLOCKED", (ch.x1 + ch.x2) * 0.5, ch.y1 - 12);
      }
    }
    ctx.restore();
  }

  renderOpticalElements(ctx) {
    for (const opt of this.optics) {
      if (opt === this.selectedOptic || opt === this.hoveredOptic) {
        const isInvalid = opt === this.selectedOptic && opt.type === "splitter" && !this.moveFeedback.valid;
        ctx.save();
        ctx.strokeStyle = isInvalid
          ? "#f87171"
          : opt === this.selectedOptic
          ? "#38bdf8"
          : "rgba(125, 211, 252, 0.45)";
        ctx.lineWidth = opt === this.selectedOptic ? 2.5 : 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(opt.x, opt.y, opt.radius + 8, 0, Math.PI * 2);
        ctx.stroke();

        // Position & feedback indicator for selected wave-splitter
        if (opt === this.selectedOptic && opt.type === "splitter") {
          ctx.setLineDash([]);
          ctx.fillStyle = isInvalid ? "#f87171" : "#34d399";
          ctx.font = "600 11px Segoe UI, sans-serif";
          ctx.textAlign = "center";
          const label = isInvalid
            ? this.moveFeedback.message
            : `(${Math.round(opt.x)}, ${Math.round(opt.y)})`;
          ctx.fillText(label, opt.x, opt.y - opt.radius - 14);
        }
        ctx.restore();
      }

      if (opt.type === "lens") this.drawLens(ctx, opt.x, opt.y, 22, 92, opt.angle);
      else if (opt.type === "splitter") this.drawWaveSplitter(ctx, opt.x, opt.y, 74, opt.angle);
      else if (opt.type === "prism") this.drawPrism(ctx, opt.x, opt.y, 56, opt.angle);
      else if (opt.type === "mirror") this.drawMirror(ctx, opt.x, opt.y, 70, opt.angle);
    }
  }

  spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 110;
      this.particles.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 0.7, color });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  renderParticles(ctx) {
    ctx.save();
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  renderShadow(ctx) {
    if (this.state !== GAME_STATES.PLAYING && this.state !== GAME_STATES.PAUSED) return;
    if (!this.shadow.active) return;

    const s = this.shadow;
    const pulse = 1 + 0.15 * Math.sin(this.animTime * 8);
    ctx.save();
    ctx.fillStyle = "rgba(127, 29, 29, 0.85)";
    ctx.strokeStyle = "#f87171";
    ctx.lineWidth = 2;
    ctx.shadowColor = "#ef4444";
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.radius * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fca5a5";
    ctx.font = "700 10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SHADOW (3s)", s.x, s.y - s.radius - 8);
    ctx.restore();
  }

  renderPlayer(ctx) {
    if (this.state !== GAME_STATES.PLAYING && this.state !== GAME_STATES.PAUSED) return;
    const p = this.player;
    ctx.save();
    ctx.fillStyle = "#fbbf24";
    ctx.shadowColor = "rgba(251, 191, 36, 0.55)";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#fef3c7";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  drawLens(ctx, x, y, width, height, angle = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, width * 0.5, height * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Concentric Fresnel stepped-lens rings
    ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, width * 0.28, height * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawWaveSplitter(ctx, x, y, size, angle = -Math.PI / 4) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "rgba(167, 243, 208, 0.2)";
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2.5;
    ctx.fillRect(-size * 0.5, -4, size, 8);
    ctx.strokeRect(-size * 0.5, -4, size, 8);
    ctx.restore();
  }

  drawPrism(ctx, x, y, size, angle = 0) {
    const h = (Math.sqrt(3) / 2) * size;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "rgba(196, 181, 253, 0.22)";
    ctx.strokeStyle = "#c4b5fd";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.6);
    ctx.lineTo(size * 0.5, h * 0.4);
    ctx.lineTo(-size * 0.5, h * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawMirror(ctx, x, y, length, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(-length * 0.5, -5, length, 10);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-length * 0.5, -5);
    ctx.lineTo(length * 0.5, -5);
    ctx.stroke();
    ctx.restore();
  }

  loop(timestamp) {
    if (!this.lastTimestamp) this.lastTimestamp = timestamp;
    const dt = Math.min((timestamp - this.lastTimestamp) / 1000, 0.1);
    this.lastTimestamp = timestamp;

    this.update(dt);
    this.render();

    requestAnimationFrame((ts) => this.loop(ts));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new FresnelGame();
});
