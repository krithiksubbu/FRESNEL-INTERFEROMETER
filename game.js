"use strict";

const GAME_STATES = {
  START: "start",
  PLAYING: "playing",
  PAUSED: "paused",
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

    this.screens = {
      [GAME_STATES.START]: document.getElementById("screen-start"),
      [GAME_STATES.PAUSED]: document.getElementById("screen-pause"),
      [GAME_STATES.WIN]: document.getElementById("screen-win"),
      [GAME_STATES.GAME_OVER]: document.getElementById("screen-gameover"),
    };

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

    // Player & controls
    this.keys = new Set();
    this.player = { x: 180, y: 300, radius: 14, speed: 240 };
    this.mouse = { x: 0, y: 0 };
    this.optics = [];
    this.selectedOptic = null;
    this.hoveredOptic = null;

    this.bindEvents();
    this.resizeCanvas();
    this.setState(GAME_STATES.START);
    requestAnimationFrame((ts) => this.loop(ts));
  }

  bindEvents() {
    window.addEventListener("resize", () => this.resizeCanvas());

    document.getElementById("btn-start").addEventListener("click", () => this.startGame());
    document.getElementById("btn-pause").addEventListener("click", () => this.togglePause());
    document.getElementById("btn-resume").addEventListener("click", () => this.togglePause());

    document.getElementById("btn-restart-hud").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-restart-pause").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-restart-win").addEventListener("click", () => this.restartGame());
    document.getElementById("btn-restart-gameover").addEventListener("click", () => this.restartGame());

    window.addEventListener("keydown", (e) => {
      this.keys.add(e.key.toLowerCase());
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
          this.togglePause();
        }
      } else if (this.state === GAME_STATES.PLAYING && this.selectedOptic) {
        if (e.key === "q" || e.key === "Q") this.selectedOptic.angle -= 0.15;
        if (e.key === "e" || e.key === "E") this.selectedOptic.angle += 0.15;
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    this.canvas.addEventListener("mousemove", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      this.hoveredOptic = this.findOpticAt(this.mouse.x, this.mouse.y);
    });

    this.canvas.addEventListener("mousedown", (e) => {
      if (this.state !== GAME_STATES.PLAYING) return;
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      this.selectedOptic = this.findOpticAt(mx, my);
    });

    this.canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.state !== GAME_STATES.PLAYING || !this.selectedOptic) return;
        e.preventDefault();
        this.selectedOptic.angle += Math.sign(e.deltaY) * 0.1;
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
    this.initOpticsLayout();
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
    this.optics = [
      { id: "lens", type: "lens", x: w * 0.28, y: cy, radius: 34, angle: 0 },
      { id: "splitter", type: "splitter", x: w * 0.48, y: cy, radius: 36, angle: -Math.PI / 4 },
      { id: "prism", type: "prism", x: w * 0.64, y: cy - 110, radius: 32, angle: 0 },
      { id: "mirror", type: "mirror", x: w * 0.72, y: cy, radius: 36, angle: -Math.PI / 6 },
    ];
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

    if (newState === GAME_STATES.WIN) {
      this.winScoreEl.textContent = this.score;
      this.winTimeEl.textContent = this.formatTime(this.elapsedTime);
    } else if (newState === GAME_STATES.GAME_OVER) {
      this.gameoverScoreEl.textContent = this.score;
    }
  }

  startGame() {
    this.currentLevelIndex = 0;
    this.score = 0;
    this.elapsedTime = 0;
    this.loadLevel(this.currentLevelIndex);
    this.setState(GAME_STATES.PLAYING);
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
    const bounds = this.getChamberBounds();
    this.player.x = bounds.left + 60;
    this.player.y = (bounds.top + bounds.bottom) * 0.5;
    this.initOpticsLayout();
    this.updateHud();
  }

  updateHud() {
    this.hudLevel.textContent = `${this.currentLevelIndex + 1} / ${LEVELS.length}`;
    this.hudScore.textContent = this.score;
    this.hudTimer.textContent = this.formatTime(this.elapsedTime);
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

    if (this.state !== GAME_STATES.PLAYING) return;

    this.elapsedTime += dt;
    this.updatePlayer(dt);
    this.updateHud();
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
    this.renderOpticalElements(ctx);
    this.renderPlayer(ctx);

    if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
      const level = LEVELS[this.currentLevelIndex];
      ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
      ctx.font = "600 14px Segoe UI, sans-serif";
      ctx.fillText(`LEVEL ${level.id}: ${level.name.toUpperCase()}`, 24, this.height - 24);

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

  renderOceanAndSky(ctx) {
    const w = this.width;
    const h = this.height;

    // Stormy coastal sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    skyGrad.addColorStop(0, "#040812");
    skyGrad.addColorStop(0.6, "#0b172a");
    skyGrad.addColorStop(1, "#132945");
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
    ctx.roundRect(padX, topY, chamberW, chamberH, 16);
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

    // Stone/iron floor deck
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(padX - 10, bottomY - 14, chamberW + 20, 22);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(padX - 10, bottomY - 14, chamberW + 20, 22);
    ctx.restore();
  }

  renderWaterChannels(ctx) {
    const w = this.width;
    const h = this.height;
    const cy = h * 0.5;

    ctx.save();
    // Main horizontal & branched water channels on the optical bench
    ctx.strokeStyle = "rgba(14, 116, 144, 0.45)";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(w * 0.14, cy);
    ctx.lineTo(w * 0.86, cy);
    ctx.moveTo(w * 0.48, cy);
    ctx.lineTo(w * 0.48, cy - 110);
    ctx.lineTo(w * 0.72, cy - 110);
    ctx.stroke();

    // Animated water ripple highlight
    const shimmer = (this.animTime * 60) % 40;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 28]);
    ctx.lineDashOffset = -shimmer;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, cy);
    ctx.lineTo(w * 0.86, cy);
    ctx.stroke();
    ctx.restore();
  }

  renderOpticalElements(ctx) {
    for (const opt of this.optics) {
      if (opt === this.selectedOptic || opt === this.hoveredOptic) {
        ctx.save();
        ctx.strokeStyle = opt === this.selectedOptic ? "#38bdf8" : "rgba(125, 211, 252, 0.45)";
        ctx.lineWidth = opt === this.selectedOptic ? 2.5 : 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(opt.x, opt.y, opt.radius + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (opt.type === "lens") this.drawLens(ctx, opt.x, opt.y, 22, 92, opt.angle);
      else if (opt.type === "splitter") this.drawWaveSplitter(ctx, opt.x, opt.y, 74, opt.angle);
      else if (opt.type === "prism") this.drawPrism(ctx, opt.x, opt.y, 56, opt.angle);
      else if (opt.type === "mirror") this.drawMirror(ctx, opt.x, opt.y, 70, opt.angle);
    }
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
