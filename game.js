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
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
          this.togglePause();
        }
      }
    });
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
    if (this.state !== GAME_STATES.PLAYING) return;

    this.elapsedTime += dt;
    this.updateHud();
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // Optical bench grid background
    ctx.fillStyle = "#070b14";
    ctx.fillRect(0, 0, this.width, this.height);

    const gridSize = 40;
    ctx.strokeStyle = "rgba(30, 53, 87, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < this.width; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let y = 0; y < this.height; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();

    if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
      const level = LEVELS[this.currentLevelIndex];
      ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
      ctx.font = "600 14px Segoe UI, sans-serif";
      ctx.fillText(`LEVEL ${level.id}: ${level.name.toUpperCase()}`, 24, this.height - 24);
    }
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
