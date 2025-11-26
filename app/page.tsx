'use client';

import { useEffect, useRef, useState } from "react";

type Rect = { x: number; y: number; w: number; h: number };

type Player = {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  onGround: boolean;
  facing: 1 | -1;
};

type Collectible = Rect & { collected: boolean };

const VW = 320; // virtual width (pixels)
const VH = 180; // virtual height (pixels)

function aabbIntersect(a: Rect, b: Rect) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [score, setScore] = useState(0);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    const gfx = ctx as CanvasRenderingContext2D;
    const canvasEl = canvas as HTMLCanvasElement;

    // Input
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "Space", "KeyA", "KeyD", "KeyW"].includes(
          e.code
        )
      ) {
        e.preventDefault();
      }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Resize handling to keep pixel-perfect scaling
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const scale = Math.max(1, Math.floor(Math.min(rect.width / VW, rect.height / VH)));
      canvasEl.width = VW * scale;
      canvasEl.height = VH * scale;
      gfx.imageSmoothingEnabled = false;
      canvasEl.style.width = `${VW * scale}px`;
      canvasEl.style.height = `${VH * scale}px`;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    // Physics constants tuned for 8-bit feel
    const gravity = 0.35;
    const moveAccel = 0.6;
    const maxSpeedX = 2.2;
    const groundFriction = 0.85;
    const airFriction = 0.95;
    const jumpVelocity = -6.8;
    const levelLength = 2600; // world width in virtual pixels
    // Cloud vertical placement (bring gameplay toward the middle of the screen)
    const CLOUD_BASE_Y = 100;
    const CLOUD_MIN_Y = 60;
    const CLOUD_MAX_Y = 125;
    const CLOUD_H = 16;

    // Level data: clouds as platforms
    const platforms: Rect[] = [];
    // starting cloud
    platforms.push({ x: 0, y: CLOUD_BASE_Y, w: 80, h: CLOUD_H });
    // generate a path of clouds to the right
    {
      let x = 120;
      let y = CLOUD_BASE_Y;
      const rng = ((seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0))(12345);
      while (x < levelLength - 160) {
        const gap = 50 + (rng() % 40); // 50..89
        const dy = (rng() % 3) - 1; // -1..1
        y = clamp(y + dy * 12, CLOUD_MIN_Y, CLOUD_MAX_Y);
        const w = 56 + (rng() % 24); // 56..79
        platforms.push({ x, y, w, h: CLOUD_H });
        x += gap + w;
      }
      // finish platform
      platforms.push({ x: levelLength - 120, y: CLOUD_BASE_Y - 5, w: 120, h: CLOUD_H });
    }

    // Place gum "stripz" on some clouds
    const packs: Collectible[] = [];
    platforms.forEach((p, i) => {
      if (i % 3 === 1 && p.x > 0 && p.x < levelLength - 200) {
        packs.push({
          x: p.x + (p.w - 12) / 2,
          y: p.y - 18,
          w: 12,
          h: 12,
          collected: false,
        });
      }
      if (i % 5 === 2) {
        packs.push({ x: p.x + p.w + 8, y: p.y - 26, w: 12, h: 12, collected: false });
      }
    });

    const player: Player = {
      x: 16,
      y: CLOUD_BASE_Y - 18,
      w: 12,
      h: 18,
      vx: 0,
      vy: 0,
      onGround: false,
      facing: 1,
    };

    let cameraX = 0;
    let lastTime = performance.now();
    let collectedCount = 0;
    let running = true;

    function step(dt: number) {
      // Input processing
      const left = keys.has("ArrowLeft") || keys.has("KeyA");
      const right = keys.has("ArrowRight") || keys.has("KeyD");
      const jump = keys.has("ArrowUp") || keys.has("KeyW") || keys.has("Space");

      if (left) {
        player.vx -= moveAccel;
        player.facing = -1;
      } else if (right) {
        player.vx += moveAccel;
        player.facing = 1;
      } else {
        // friction
        player.vx *= player.onGround ? groundFriction : airFriction;
      }
      player.vx = clamp(player.vx, -maxSpeedX, maxSpeedX);

      // Jump (simple: can only jump if grounded)
      if (jump && player.onGround) {
        player.vy = jumpVelocity;
        player.onGround = false;
      }

      // Gravity
      player.vy += gravity;
      if (player.vy > 12) player.vy = 12;

      // Horizontal movement and collision
      player.x += player.vx;
      for (const plat of platforms) {
        const a: Rect = { x: player.x, y: player.y, w: player.w, h: player.h };
        if (aabbIntersect(a, plat)) {
          if (player.vx > 0) {
            player.x = plat.x - player.w;
          } else if (player.vx < 0) {
            player.x = plat.x + plat.w;
          }
          player.vx = 0;
        }
      }

      // Vertical movement and collision
      player.y += player.vy;
      let grounded = false;
      for (const plat of platforms) {
        const a: Rect = { x: player.x, y: player.y, w: player.w, h: player.h };
        if (aabbIntersect(a, plat)) {
          if (player.vy > 0) {
            player.y = plat.y - player.h;
            grounded = true;
          } else if (player.vy < 0) {
            player.y = plat.y + plat.h;
          }
          player.vy = 0;
        }
      }
      player.onGround = grounded;

      // World bounds
      if (player.x < 0) player.x = 0;
      if (player.x + player.w > levelLength) player.x = levelLength - player.w;
      if (player.y > VH + 100) {
        // fell - reset to start
        player.x = 16;
        player.y = CLOUD_BASE_Y - 18;
        player.vx = 0;
        player.vy = 0;
        cameraX = 0;
      }

      // Collect gum packs
      for (const p of packs) {
        if (
          !p.collected &&
          aabbIntersect({ x: player.x, y: player.y, w: player.w, h: player.h }, p)
        ) {
          p.collected = true;
          collectedCount += 1;
        }
      }

      // Camera follow
      const targetCam = clamp(
        player.x + player.w / 2 - VW / 2,
        0,
        levelLength - VW
      );
      cameraX += (targetCam - cameraX) * 0.15; // smooth

      // Check completion (reach far right platform area)
      const finished = player.x > levelLength - 140;
      setComplete(finished);
      setScore(collectedCount);
    }

    function drawPixelCloud(
      g: CanvasRenderingContext2D,
      x: number,
      y: number,
      w: number,
      h: number
    ) {
      // 16-bit retro cloud: multi-shade sprite, tiled horizontally to fit width
      // Legend: '.' transparent, 'a' highlight, 'b' light body, 'c' mid, 'd' shadow
      const sprite = [
        "...........aa...........",
        ".........aaabba.........",
        ".......aabbbbbbba.......",
        ".....aabbbbbbbbbba......",
        "...aabbbbbbbbbbbbbba....",
        "..abbbbbbbbbbbbbbbbba...",
        ".abbbbbbbbbbbbbbbbbbb...",
        ".abbbbbbbbbbbbbbbbbbb...",
        "..abbbbbbbbbbbbbbbbba...",
        "...abbbbbbbbbbbbbbb.....",
        "....cbbbbbbbbbbbbbc.....",
        ".....ccbbbbbbbbbcc......",
        "......dddbbbbbddd.......",
        "........dddddddd........",
      ];
      const sw = sprite[0].length;
      const sh = sprite.length;
      // choose pixel size to fit height; also ensure it doesn't exceed width
      const pxByH = Math.max(1, Math.floor(h / sh));
      const pxByW = Math.max(1, Math.floor(w / sw));
      const px = Math.min(pxByH, pxByW);
      const segW = sw * px;
      const drawH = sh * px;
      const top = Math.floor(y + h - drawH); // sit on platform top line
      const leftBound = Math.floor(x);
      const rightBound = Math.floor(x + w);
      const overlap = Math.max(1, Math.floor(px * 2)); // slight overlap to hide seams
      const step = Math.max(1, segW - overlap);

      const colors: Record<string, string> = {
        a: "#ffffff",
        b: "#eaf5ff",
        c: "#cfe6ff",
        d: "#9fc8ff",
      };
      const outline = "#6aa8ff";

      g.save();
      g.translate(Math.floor(-cameraX), 0);

      // Center the sprite tiling within the platform width
      const totalSegments = Math.max(1, Math.ceil((w + overlap) / step));
      const totalDrawW = step * (totalSegments - 1) + segW;
      let startX = Math.floor(x + (w - totalDrawW) / 2);
      if (startX < leftBound) startX = leftBound;

      const drawSpriteAt = (sx: number) => {
        for (let row = 0; row < sh; row++) {
          const line = sprite[row];
          for (let col = 0; col < sw; col++) {
            const ch = line[col];
            if (ch === ".") continue;
            g.fillStyle = colors[ch] || "#ffffff";
            g.fillRect(sx + col * px, top + row * px, px, px);
          }
        }
        // simple outline along bottom to pop
        g.fillStyle = outline;
        g.fillRect(sx, top + drawH, segW, Math.max(1, Math.floor(px / 2)));
      };

      for (let i = 0, sx = startX; i < totalSegments && sx < rightBound; i++, sx += step) {
        drawSpriteAt(sx);
      }

      g.restore();
    }

    function drawGumPack(g: CanvasRenderingContext2D, pack: Rect) {
      g.save();
      g.translate(Math.floor(-cameraX), 0);
      const { x, y, w, h } = pack;
      const X = Math.floor(x);
      const Y = Math.floor(y);
      // red body
      g.fillStyle = "#e53935";
      g.fillRect(X, Y, w, h);
      // darker red border for 16-bit depth
      g.fillStyle = "#b71c1c";
      g.fillRect(X, Y, w, 1);
      g.fillRect(X, Y + h - 1, w, 1);
      g.fillRect(X, Y, 1, h);
      g.fillRect(X + w - 1, Y, 1, h);
      // white horizontal stripe across the middle
      g.fillStyle = "#ffffff";
      const stripeY = Y + Math.floor(h / 2) - 1;
      g.fillRect(X + 1, stripeY, w - 2, 2);
      g.restore();
    }

    function drawPlayer(g: CanvasRenderingContext2D) {
      g.save();
      g.translate(Math.floor(-cameraX), 0);
      const x = Math.floor(player.x);
      const y = Math.floor(player.y);
      // body
      g.fillStyle = "#ffcc66";
      g.fillRect(x, y, player.w, player.h);
      // head
      g.fillStyle = "#ffdd77";
      g.fillRect(x, y - 6, player.w, 6);
      // eye
      g.fillStyle = "#333333";
      const eyeX = player.facing === 1 ? x + player.w - 5 : x + 3;
      g.fillRect(eyeX, y - 4, 2, 2);
      g.restore();
    }

    function drawBackground(g: CanvasRenderingContext2D) {
      // SKY
      g.fillStyle = "#75b6ff";
      g.fillRect(0, 0, canvasEl.width, canvasEl.height);
      // Dither dots for retro feel
      const scaleX = canvasEl.width / VW;
      const scaleY = canvasEl.height / VH;
      g.save();
      g.scale(scaleX, scaleY);
      g.globalAlpha = 0.25;
      g.fillStyle = "#5aa3ef";
      for (let y = 4; y < VH; y += 6) {
        for (let x = (y % 12 === 4 ? 3 : 0); x < VW; x += 6) {
          g.fillRect(x, y, 1, 1);
        }
      }
      g.globalAlpha = 1;

      // FAR CLIFFS/BACKGROUND
      g.translate(-Math.floor(cameraX * 0.25), 0); // slow parallax
      for (let i = -2; i < Math.ceil(levelLength / 160) + 2; i++) {
        const baseX = i * 160 + 40;
        const height = 70 + ((i * 53) % 30);
        // cliff
        g.fillStyle = "#9a5b3a";
        g.fillRect(baseX, VH - height - 16, 40, height);
        // highlight
        g.fillStyle = "#c1784d";
        g.fillRect(baseX + 3, VH - height - 12, 34, 6);
        // grass rim
        g.fillStyle = "#2ecb52";
        g.fillRect(baseX - 2, VH - height - 18, 44, 4);
      }

      // TREES on ground
      const drawTree = (tx: number, ty: number) => {
        // simple pixel tree
        g.fillStyle = "#4a2b16";
        g.fillRect(tx + 5, ty + 10, 2, 6);
        g.fillRect(tx + 4, ty + 14, 4, 3);
        g.fillStyle = "#1f9b3a";
        g.fillRect(tx + 0, ty + 4, 12, 6);
        g.fillStyle = "#2ecb52";
        g.fillRect(tx + 2, ty + 2, 8, 4);
      };
      g.translate(-Math.floor(cameraX * 0.15), 0); // even slower layer
      for (let i = 0; i < 20; i++) {
        drawTree((i * 140) % (levelLength + 100), VH - 34);
      }
      g.restore();

      // FOREGROUND DECORATIVE GROUND BAND (visual only)
      g.save();
      g.translate(Math.floor(-cameraX * 0.6), 0);
      const groundY = canvasEl.height - Math.floor((VH - (VH - 14)) * (canvasEl.height / VH)); // align to bottom
      g.fillStyle = "#1f9b3a";
      g.fillRect(0, canvasEl.height - 18, canvasEl.width, 2);
      g.fillStyle = "#2ecb52";
      g.fillRect(0, canvasEl.height - 16, canvasEl.width, 6);
      g.fillStyle = "#9a5b3a";
      g.fillRect(0, canvasEl.height - 10, canvasEl.width, 10);
      g.restore();
    }

    function render() {
      const g = gfx;
      drawBackground(g);
      // platforms
      for (const plat of platforms) {
        drawPixelCloud(g, plat.x, plat.y, plat.w, plat.h);
      }
      // gum packs
      for (const pack of packs) {
        if (!pack.collected) drawGumPack(g, pack);
      }
      // player
      drawPlayer(g);
      // ground line
      g.save();
      g.translate(Math.floor(-cameraX), 0);
      g.fillStyle = "#5aa34d";
      g.fillRect(0, VH - 2, levelLength, 2);
      g.restore();
    }

    function loop(now: number) {
      if (!running) return;
      const dt = Math.min(33, now - lastTime) / 16.6667; // ~60fps normalized
      lastTime = now;
      step(dt);
      render();
      requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);

    return () => {
      running = false;
      ro.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 flex items-center justify-center"
      style={{ backgroundColor: "#75b6ff" }}
    >
      <div className="relative" style={{ width: "100vw", height: "100vh" }}>
        <canvas
          ref={canvasRef}
          style={{
            display: "block",
            margin: "0 auto",
            imageRendering: "pixelated",
            touchAction: "none",
          }}
        />
        <div
          className="pointer-events-none absolute left-0 top-0 flex w-full items-start justify-between p-4 text-white"
          style={{ fontFamily: "monospace", textShadow: "1px 1px 0 #000" }}
        >
          <div className="text-sm sm:text-base">Stripz: {score}</div>
          <div className="text-right text-[10px] sm:text-sm opacity-90">
            Move: ← → or A D
            <br />
            Jump: ↑ or W or Space
          </div>
        </div>
        {complete && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="px-6 py-4 text-center font-mono text-white"
              style={{ textShadow: "1px 1px 0 #000" }}
            >
              <div className="text-xl">Level Complete!</div>
              <div className="mt-2 text-sm">Stripz collected: {score}</div>
              <div className="mt-1 text-xs opacity-80">Refresh to play again</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

