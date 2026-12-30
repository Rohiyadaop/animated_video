import type {
  CharacterDesign,
  SceneAction,
  SceneCastMember,
  SceneMood,
  SceneSetting,
  TimeOfDay,
} from "../services/aiService";

export const ANIME_WIDTH = 1280;
export const ANIME_HEIGHT = 720;

function seeded(index: number, salt = 0): number {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function getSkyColors(setting: SceneSetting, timeOfDay: TimeOfDay, mood: SceneMood): [string, string, string] {
  if (setting === "space") return ["#030712", "#1e1b4b", "#4c1d95"];
  if (setting === "storm") return ["#0b1120", "#1e293b", "#334155"];
  if (setting === "battlefield") return ["#1c0a0a", "#7f1d1d", "#ea580c"];
  if (setting === "night-city") return ["#06091b", "#172554", "#3b0764"];

  if (mood === "sad" && timeOfDay !== "night") return ["#1e293b", "#475569", "#94a3b8"];
  if (timeOfDay === "night") return ["#070b1e", "#172554", "#312e81"];
  if (timeOfDay === "dawn") return ["#1e1b4b", "#9d174d", "#fdba74"];
  if (timeOfDay === "sunset" || setting === "sunset-rooftop") {
    return ["#311b47", "#c2410c", "#fde047"];
  }
  if (setting === "sakura-park") return ["#38bdf8", "#bae6fd", "#fce7f3"];
  if (setting === "forest") return ["#0284c7", "#7dd3fc", "#dcfce7"];
  return ["#0ea5e9", "#60a5fa", "#e0f2fe"];
}

function drawSunOrMoon(
  ctx: CanvasRenderingContext2D,
  timeOfDay: TimeOfDay,
  setting: SceneSetting,
  t: number
) {
  if (setting === "classroom" || setting === "storm") return;

  const isNight = timeOfDay === "night" || setting === "night-city" || setting === "space";
  const cx = setting === "space" ? ANIME_WIDTH * 0.78 : ANIME_WIDTH * 0.52;
  const cy =
    timeOfDay === "sunset" || setting === "sunset-rooftop"
      ? ANIME_HEIGHT * 0.52
      : ANIME_HEIGHT * 0.25;

  if (setting === "space") {
    // Glowing ringed planet
    const grad = ctx.createRadialGradient(cx - 35, cy - 35, 20, cx, cy, 130);
    grad.addColorStop(0, "#c4b5fd");
    grad.addColorStop(0.6, "#6366f1");
    grad.addColorStop(1, "#1e1b4b");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 118, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.28);
    ctx.strokeStyle = "rgba(253, 224, 71, 0.55)";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.ellipse(0, 0, 210, 32, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pulse = 1 + Math.sin(t * 1.4) * 0.04;
  const glowR = (isNight ? 150 : 260) * pulse;
  const glow = ctx.createRadialGradient(cx, cy, 12, cx, cy, glowR);
  if (isNight) {
    glow.addColorStop(0, "rgba(241, 245, 249, 0.95)");
    glow.addColorStop(0.35, "rgba(186, 230, 253, 0.35)");
    glow.addColorStop(1, "rgba(186, 230, 253, 0)");
  } else {
    glow.addColorStop(0, "rgba(255, 251, 235, 1)");
    glow.addColorStop(0.3, "rgba(253, 186, 116, 0.55)");
    glow.addColorStop(1, "rgba(251, 146, 60, 0)");
  }
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isNight ? "#f8fafc" : "#fffbeb";
  ctx.beginPath();
  ctx.arc(cx, cy, isNight ? 52 : 68, 0, Math.PI * 2);
  ctx.fill();
}

function drawClouds(ctx: CanvasRenderingContext2D, t: number, timeOfDay: TimeOfDay) {
  const color =
    timeOfDay === "night"
      ? "rgba(51, 65, 85, 0.45)"
      : timeOfDay === "sunset" || timeOfDay === "dawn"
      ? "rgba(254, 215, 170, 0.45)"
      : "rgba(255, 255, 255, 0.65)";

  ctx.fillStyle = color;
  for (let i = 0; i < 6; i++) {
    const baseX = seeded(i, 1) * (ANIME_WIDTH + 300) - 150;
    const speed = 10 + seeded(i, 2) * 16;
    const x = ((baseX + t * speed) % (ANIME_WIDTH + 420)) - 210;
    const y = 75 + seeded(i, 3) * 190;
    const w = 130 + seeded(i, 4) * 140;
    const h = 34 + seeded(i, 5) * 26;

    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.55, h * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(x - w * 0.25, y + 6, w * 0.35, h * 0.45, 0, 0, Math.PI * 2);
    ctx.ellipse(x + w * 0.28, y + 8, w * 0.4, h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSettingBackground(
  ctx: CanvasRenderingContext2D,
  setting: SceneSetting,
  timeOfDay: TimeOfDay,
  mood: SceneMood,
  t: number
) {
  const [c1, c2, c3] = getSkyColors(setting, timeOfDay, mood);
  const sky = ctx.createLinearGradient(0, 0, 0, ANIME_HEIGHT);
  sky.addColorStop(0, c1);
  sky.addColorStop(0.55, c2);
  sky.addColorStop(1, c3);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, ANIME_WIDTH, ANIME_HEIGHT);

  // Twinkling stars for night/space
  if (timeOfDay === "night" || setting === "night-city" || setting === "space") {
    for (let i = 0; i < 90; i++) {
      const sx = seeded(i, 11) * ANIME_WIDTH;
      const sy = seeded(i, 12) * ANIME_HEIGHT * (setting === "space" ? 1 : 0.65);
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + seeded(i, 13) * 2.5) + i));
      ctx.fillStyle = `rgba(255,255,255,${twinkle * 0.85})`;
      const r = seeded(i, 14) > 0.85 ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawSunOrMoon(ctx, timeOfDay, setting, t);
  if (setting !== "space" && setting !== "classroom") {
    drawClouds(ctx, t, timeOfDay);
  }

  // Setting-specific layered scenery
  if (setting === "night-city" || setting === "sunset-rooftop") {
    const farColor = setting === "night-city" ? "#0f172a" : "#3f1d2e";
    const nearColor = setting === "night-city" ? "#090d1a" : "#1c1917";

    // Distant city skyline
    ctx.fillStyle = farColor;
    for (let i = 0; i < 20; i++) {
      const bw = 55 + seeded(i, 20) * 65;
      const bh = 130 + seeded(i, 21) * 240;
      const bx = i * 68 - 20;
      ctx.fillRect(bx, ANIME_HEIGHT - bh - 70, bw, bh + 70);
    }

    // Glowing building windows
    for (let i = 0; i < 20; i++) {
      const bw = 55 + seeded(i, 20) * 65;
      const bh = 130 + seeded(i, 21) * 240;
      const bx = i * 68 - 20;
      for (let wy = ANIME_HEIGHT - bh - 50; wy < ANIME_HEIGHT - 120; wy += 24) {
        for (let wx = bx + 10; wx < bx + bw - 14; wx += 18) {
          const lit = seeded(wx + wy, 29);
          if (lit > 0.58) {
            ctx.fillStyle =
              setting === "night-city"
                ? lit > 0.9
                  ? "rgba(244, 114, 182, 0.85)"
                  : lit > 0.76
                  ? "rgba(56, 189, 248, 0.8)"
                  : "rgba(253, 224, 71, 0.72)"
                : "rgba(254, 215, 170, 0.55)";
            ctx.fillRect(wx, wy, 9, 12);
          }
        }
      }
    }

    // Foreground rooftop ledge + fence
    ctx.fillStyle = nearColor;
    ctx.fillRect(0, ANIME_HEIGHT - 110, ANIME_WIDTH, 110);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(0, ANIME_HEIGHT - 112, ANIME_WIDTH, 4);

    if (setting === "sunset-rooftop") {
      ctx.strokeStyle = "rgba(20, 20, 20, 0.65)";
      ctx.lineWidth = 2;
      for (let x = 0; x < ANIME_WIDTH; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, ANIME_HEIGHT - 270);
        ctx.lineTo(x + 160, ANIME_HEIGHT - 110);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, ANIME_HEIGHT - 110);
        ctx.lineTo(x + 160, ANIME_HEIGHT - 270);
        ctx.stroke();
      }
      ctx.fillStyle = "#141414";
      ctx.fillRect(0, ANIME_HEIGHT - 272, ANIME_WIDTH, 6);
    }
    return;
  }

  if (setting === "mountain" || setting === "battlefield") {
    const ridge1 = setting === "battlefield" ? "#450a0a" : "#1e293b";
    const ridge2 = setting === "battlefield" ? "#1c1917" : "#0f172a";

    ctx.fillStyle = ridge1;
    ctx.beginPath();
    ctx.moveTo(0, ANIME_HEIGHT);
    ctx.lineTo(0, 420);
    ctx.lineTo(240, 280);
    ctx.lineTo(480, 410);
    ctx.lineTo(740, 240);
    ctx.lineTo(1020, 390);
    ctx.lineTo(1280, 290);
    ctx.lineTo(1280, ANIME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = ridge2;
    ctx.beginPath();
    ctx.moveTo(0, ANIME_HEIGHT);
    ctx.lineTo(0, 540);
    ctx.lineTo(360, 450);
    ctx.lineTo(640, 560);
    ctx.lineTo(980, 460);
    ctx.lineTo(1280, 550);
    ctx.lineTo(1280, ANIME_HEIGHT);
    ctx.closePath();
    ctx.fill();
    return;
  }

  if (setting === "temple") {
    // Distant hills
    ctx.fillStyle = timeOfDay === "night" ? "#0f172a" : "#3f2c2e";
    ctx.beginPath();
    ctx.moveTo(0, ANIME_HEIGHT);
    ctx.quadraticCurveTo(320, 430, 640, 500);
    ctx.quadraticCurveTo(960, 420, ANIME_WIDTH, 510);
    ctx.lineTo(ANIME_WIDTH, ANIME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Stone steps
    ctx.fillStyle = "#292524";
    ctx.fillRect(0, ANIME_HEIGHT - 120, ANIME_WIDTH, 120);
    for (let s = 0; s < 4; s++) {
      ctx.fillStyle = s % 2 === 0 ? "#44403c" : "#332f2d";
      ctx.fillRect(360 + s * 22, ANIME_HEIGHT - 120 + s * 28, 560 - s * 44, 24);
    }

    // Iconic vermilion Torii Gate
    const gx = ANIME_WIDTH * 0.5;
    ctx.fillStyle = "#b91c1c";
    ctx.fillRect(gx - 210, 210, 32, 390);
    ctx.fillRect(gx + 178, 210, 32, 390);
    ctx.fillRect(gx - 250, 250, 500, 26);
    ctx.fillStyle = "#991b1b";
    ctx.fillRect(gx - 290, 185, 580, 38);
    ctx.fillStyle = "#1c1917";
    ctx.fillRect(gx - 300, 178, 600, 12);

    // Warm lanterns
    for (const lx of [gx - 330, gx + 330]) {
      const pulse = 0.75 + 0.25 * Math.sin(t * 3 + lx);
      const lg = ctx.createRadialGradient(lx, 460, 4, lx, 460, 75);
      lg.addColorStop(0, `rgba(254, 240, 138, ${0.85 * pulse})`);
      lg.addColorStop(1, "rgba(251, 146, 60, 0)");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, 460, 75, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(lx - 12, 444, 24, 32);
      ctx.fillStyle = "#1c1917";
      ctx.fillRect(lx - 18, 436, 36, 8);
      ctx.fillRect(lx - 18, 476, 36, 8);
    }
    return;
  }

  if (setting === "sakura-park" || setting === "forest") {
    const hill1 = setting === "sakura-park" ? "#4ade80" : "#15803d";
    const hill2 = setting === "sakura-park" ? "#166534" : "#14532d";
    const dark = timeOfDay === "night";

    ctx.fillStyle = dark ? "#064e3b" : hill1;
    ctx.beginPath();
    ctx.moveTo(0, ANIME_HEIGHT);
    ctx.quadraticCurveTo(320, 460, 680, 520);
    ctx.quadraticCurveTo(1000, 450, ANIME_WIDTH, 520);
    ctx.lineTo(ANIME_WIDTH, ANIME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Trees
    const treeCount = 7;
    for (let i = 0; i < treeCount; i++) {
      const tx = i * 210 + 40;
      const sway = Math.sin(t * 1.1 + i) * 6;
      ctx.fillStyle = "#3f2e21";
      ctx.fillRect(tx - 12, 340, 24, 240);

      ctx.fillStyle =
        setting === "sakura-park"
          ? i % 2 === 0
            ? "#f9a8d4"
            : "#fbcfe8"
          : dark
          ? "#052e16"
          : "#166534";
      ctx.beginPath();
      ctx.arc(tx + sway, 320, 95, 0, Math.PI * 2);
      ctx.arc(tx - 65 + sway, 355, 70, 0, Math.PI * 2);
      ctx.arc(tx + 65 + sway, 350, 74, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = dark ? "#052e16" : hill2;
    ctx.fillRect(0, ANIME_HEIGHT - 125, ANIME_WIDTH, 125);
    return;
  }

  if (setting === "ocean") {
    const horizon = ANIME_HEIGHT * 0.56;
    const sea = ctx.createLinearGradient(0, horizon, 0, ANIME_HEIGHT);
    sea.addColorStop(0, timeOfDay === "sunset" ? "#c2410c" : "#0369a1");
    sea.addColorStop(1, timeOfDay === "night" ? "#020617" : "#0c4a6e");
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizon, ANIME_WIDTH, ANIME_HEIGHT - horizon);

    // Shimmering wave highlights
    ctx.strokeStyle =
      timeOfDay === "sunset" ? "rgba(254, 240, 138, 0.55)" : "rgba(224, 242, 254, 0.45)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 18; i++) {
      const wy = horizon + 18 + i * 16;
      const wx = ((seeded(i, 41) * ANIME_WIDTH + t * (22 + i * 2)) % (ANIME_WIDTH + 200)) - 100;
      const ww = 60 + seeded(i, 42) * 140;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww, wy);
      ctx.stroke();
    }
    return;
  }

  if (setting === "classroom") {
    ctx.fillStyle = timeOfDay === "night" ? "#1e293b" : "#fef3c7";
    ctx.fillRect(0, 0, ANIME_WIDTH, ANIME_HEIGHT);

    // Bright classroom windows
    const winSky = ctx.createLinearGradient(0, 80, 0, 460);
    winSky.addColorStop(0, timeOfDay === "sunset" ? "#fb923c" : "#38bdf8");
    winSky.addColorStop(1, timeOfDay === "sunset" ? "#fef08a" : "#e0f2fe");
    for (let i = 0; i < 4; i++) {
      const wx = 80 + i * 290;
      ctx.fillStyle = winSky;
      ctx.fillRect(wx, 70, 230, 360);
      ctx.strokeStyle = "#78350f";
      ctx.lineWidth = 8;
      ctx.strokeRect(wx, 70, 230, 360);
      ctx.beginPath();
      ctx.moveTo(wx + 115, 70);
      ctx.lineTo(wx + 115, 430);
      ctx.stroke();

      // Gently blowing sheer curtain
      const wave = Math.sin(t * 2 + i) * 16;
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath();
      ctx.moveTo(wx, 70);
      ctx.lineTo(wx + 58, 70);
      ctx.quadraticCurveTo(wx + 80 + wave, 250, wx + 46 + wave, 430);
      ctx.lineTo(wx, 430);
      ctx.closePath();
      ctx.fill();
    }

    // Wooden floor / ledge
    ctx.fillStyle = "#78350f";
    ctx.fillRect(0, 520, ANIME_WIDTH, 200);
    ctx.fillStyle = "#92400e";
    ctx.fillRect(0, 512, ANIME_WIDTH, 14);
    return;
  }

  // Storm ground
  ctx.fillStyle = "#090d16";
  ctx.fillRect(0, ANIME_HEIGHT - 125, ANIME_WIDTH, 125);
  // Lightning flash
  if (Math.sin(t * 4.7) > 0.96) {
    ctx.fillStyle = "rgba(224, 242, 254, 0.35)";
    ctx.fillRect(0, 0, ANIME_WIDTH, ANIME_HEIGHT);
  }
}

export function drawAnimeCharacter(params: {
  ctx: CanvasRenderingContext2D;
  design: CharacterDesign;
  x: number;
  y: number;
  scale: number;
  t: number;
  action: SceneAction;
  isSpeaking: boolean;
  mouthOpen: number;
  facing: -1 | 1;
}) {
  const { ctx, design, x, y, scale, t, action, isSpeaking, mouthOpen, facing } = params;

  const breath = Math.sin(t * 2.6) * 4;
  let bobY = breath;
  let offsetX = 0;
  let tilt = 0;
  let auraAlpha = 0;

  if (action === "walking") {
    bobY = Math.abs(Math.sin(t * 5.2)) * -10;
    offsetX = Math.sin(t * 1.4) * 14;
    tilt = Math.sin(t * 5.2) * 0.025;
  } else if (action === "running") {
    bobY = Math.abs(Math.sin(t * 9.5)) * -18;
    tilt = facing * 0.09;
    auraAlpha = 0.25;
  } else if (action === "fighting" || action === "power-up") {
    bobY = Math.sin(t * 7.5) * 6;
    offsetX = (Math.sin(t * 24) * 2.5);
    auraAlpha = 0.65 + 0.3 * Math.sin(t * 8);
  } else if (action === "surprised") {
    bobY = Math.max(0, Math.sin(t * 6)) * -14;
  } else if (action === "dramatic-reveal") {
    auraAlpha = 0.35;
  } else if (isSpeaking) {
    bobY = breath - mouthOpen * 5;
  }

  // Natural blinking every ~3.4 seconds
  const blinkPhase = (t + x * 0.01) % 3.6;
  const isBlinking = blinkPhase > 3.45;
  const isHappyEyes = action === "smiling" && !isSpeaking;

  ctx.save();
  ctx.translate(x + offsetX, y + bobY);
  ctx.scale(scale * facing, scale);
  ctx.rotate(tilt);

  // Power-up / fighting / active-speaker aura
  if (auraAlpha > 0 || isSpeaking) {
    const r = 170 + Math.sin(t * 9) * 16;
    const aura = ctx.createRadialGradient(0, -145, 25, 0, -145, r);
    const auraColor = isSpeaking || action === "power-up" || action === "fighting"
      ? design.accentColor
      : design.eyeColor;
    aura.addColorStop(0, `${auraColor}66`);
    aura.addColorStop(0.6, `${auraColor}22`);
    aura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -145, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Back cape / flowing hair
  const sway = Math.sin(t * 3.1) * (action === "running" || action === "power-up" ? 26 : 12);

  if (design.accessory === "cape") {
    ctx.fillStyle = design.accentColor;
    ctx.beginPath();
    ctx.moveTo(-78, -90);
    ctx.quadraticCurveTo(-135 - sway, 30, -155 - sway * 1.4, 150);
    ctx.lineTo(135 - sway * 0.8, 150);
    ctx.quadraticCurveTo(105, 10, 78, -90);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  if (design.accessory === "sword") {
    ctx.save();
    ctx.translate(64, -70);
    ctx.rotate(action === "fighting" ? -0.35 + Math.sin(t * 8) * 0.12 : 0.6);
    // Blade glow
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(-5, -175, 10, 145);
    ctx.strokeStyle = design.accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(-5, -175, 10, 145);
    // Guard + hilt
    ctx.fillStyle = "#facc15";
    ctx.fillRect(-16, -34, 32, 8);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-6, -26, 12, 46);
    ctx.restore();
  }

  if (design.accessory === "wand") {
    ctx.save();
    ctx.translate(78, -30);
    ctx.rotate(-0.25 + Math.sin(t * 4) * 0.08);
    ctx.fillStyle = "#fde68a";
    ctx.fillRect(-4, -140, 8, 150);
    ctx.fillStyle = design.accentColor;
    ctx.beginPath();
    ctx.arc(0, -146, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, -146, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Long hair / ponytail back layer
  ctx.fillStyle = design.hairColor;
  if (design.hairStyle === "long") {
    ctx.beginPath();
    ctx.moveTo(-76, -220);
    ctx.quadraticCurveTo(-112 - sway * 0.7, -95, -95 - sway, 30);
    ctx.lineTo(95 - sway * 0.5, 30);
    ctx.quadraticCurveTo(108, -95, 76, -220);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 4;
    ctx.stroke();
  } else if (design.hairStyle === "ponytail") {
    ctx.beginPath();
    ctx.moveTo(-40, -238);
    ctx.quadraticCurveTo(-135 - sway, -200, -120 - sway * 1.4, -75);
    ctx.quadraticCurveTo(-78 - sway * 0.6, -125, -45, -205);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // Torso / outfit
  ctx.fillStyle = design.outfitColor;
  ctx.beginPath();
  ctx.moveTo(-36, -98);
  ctx.lineTo(-92, -60);
  ctx.quadraticCurveTo(-112, 35, -104, 150);
  ctx.lineTo(104, 150);
  ctx.quadraticCurveTo(112, 35, 92, -60);
  ctx.lineTo(36, -98);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#0a0a0a";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Outfit collar & accent trim
  ctx.fillStyle = design.accentColor;
  ctx.beginPath();
  ctx.moveTo(-38, -96);
  ctx.lineTo(0, -18);
  ctx.lineTo(38, -96);
  ctx.lineTo(22, -102);
  ctx.lineTo(0, -48);
  ctx.lineTo(-22, -102);
  ctx.closePath();
  ctx.fill();

  // Scarf with animated flowing tail
  if (design.accessory === "scarf") {
    ctx.fillStyle = design.accentColor;
    ctx.beginPath();
    ctx.moveTo(-58, -102);
    ctx.quadraticCurveTo(-135 - sway, -65, -152 - sway * 1.3, 4);
    ctx.lineTo(-108 - sway, 18);
    ctx.quadraticCurveTo(-88 - sway * 0.5, -40, -34, -84);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, -96, 54, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Neck
  ctx.fillStyle = design.skinTone;
  ctx.fillRect(-19, -138, 38, 46);
  // Subtle chin shadow
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.beginPath();
  ctx.ellipse(0, -124, 19, 12, 0, 0, Math.PI);
  ctx.fill();

  // Head (classic anime tapered jawline)
  ctx.fillStyle = design.skinTone;
  ctx.beginPath();
  ctx.moveTo(-64, -206);
  ctx.quadraticCurveTo(-68, -148, -32, -126);
  ctx.quadraticCurveTo(0, -110, 32, -126);
  ctx.quadraticCurveTo(68, -148, 64, -206);
  ctx.quadraticCurveTo(62, -268, 0, -270);
  ctx.quadraticCurveTo(-62, -268, -64, -206);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#0a0a0a";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Subtle cheek blush on smiling/romantic/speaking
  if (action === "smiling" || action === "crying") {
    ctx.fillStyle = "rgba(251, 113, 133, 0.35)";
    ctx.beginPath();
    ctx.ellipse(-36, -162, 12, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(36, -162, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyes
  for (const side of [-1, 1]) {
    const ex = side * 26;
    const ey = -182;

    if (isBlinking || isHappyEyes) {
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (isHappyEyes) {
        ctx.arc(ex, ey + 4, 13, Math.PI * 1.1, Math.PI * 1.9);
      } else {
        ctx.moveTo(ex - 13, ey + 2);
        ctx.lineTo(ex + 13, ey + 2);
      }
      ctx.stroke();
    } else {
      // Sclera
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(ex, ey, 14, action === "surprised" ? 18 : 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iris
      const irisGrad = ctx.createLinearGradient(ex, ey - 10, ex, ey + 12);
      irisGrad.addColorStop(0, "#0f172a");
      irisGrad.addColorStop(0.55, design.eyeColor);
      irisGrad.addColorStop(1, "#e0f2fe");
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ex + side * 0.5, ey + 1, action === "surprised" ? 7 : 9, action === "surprised" ? 9 : 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular anime highlights
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex - 3.5, ey - 4, 3.6, 0, Math.PI * 2);
      ctx.arc(ex + 4, ey + 4.5, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Upper eyelash arc
      ctx.strokeStyle = "#0a0a0a";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(ex, ey + 2, 15, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }

    // Tears if crying
    if (action === "crying") {
      const tearY = ey + 16 + ((t * 48 + side * 12) % 34);
      ctx.fillStyle = "rgba(125, 211, 252, 0.85)";
      ctx.beginPath();
      ctx.ellipse(ex, tearY, 3.2, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expressive eyebrows
    ctx.strokeStyle = design.hairColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    if (action === "fighting" || action === "power-up" || action === "running") {
      ctx.moveTo(ex - side * 14, ey - 18);
      ctx.lineTo(ex + side * 14, ey - 26);
    } else if (action === "crying" || action === "thinking") {
      ctx.moveTo(ex - side * 14, ey - 26);
      ctx.lineTo(ex + side * 14, ey - 18);
    } else if (action === "surprised") {
      ctx.moveTo(ex - 13, ey - 30);
      ctx.lineTo(ex + 13, ey - 30);
    } else {
      ctx.moveTo(ex - 13, ey - 23);
      ctx.lineTo(ex + 13, ey - 23);
    }
    ctx.stroke();
  }

  // Glasses accessory
  if (design.accessory === "glasses") {
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 3;
    ctx.strokeRect(-44, -196, 36, 26);
    ctx.strokeRect(8, -196, 36, 26);
    ctx.beginPath();
    ctx.moveTo(-8, -184);
    ctx.lineTo(8, -184);
    ctx.stroke();
  }

  // Subtle nose
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.arc(1, -162, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Audio-synced mouth / lip-sync!
  const my = -140;
  const openAmt = isSpeaking ? Math.max(0.08, Math.min(1, mouthOpen)) : action === "surprised" ? 0.75 : 0;
  if (openAmt > 0.14) {
    ctx.fillStyle = "#881337";
    ctx.beginPath();
    ctx.ellipse(0, my, 12 + openAmt * 6, 4 + openAmt * 11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tongue hint
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.ellipse(0, my + 3 + openAmt * 4, 8, 3 + openAmt * 3, 0, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, my, 12 + openAmt * 6, 4 + openAmt * 11, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "#451a03";
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (action === "smiling") {
      ctx.arc(0, my - 4, 12, Math.PI * 0.15, Math.PI * 0.85);
    } else if (action === "crying") {
      ctx.arc(0, my + 8, 11, Math.PI * 1.15, Math.PI * 1.85);
    } else {
      ctx.moveTo(-10, my);
      ctx.lineTo(10, my);
    }
    ctx.stroke();
  }

  // Front hair bangs (drawn on top of forehead!)
  ctx.fillStyle = design.hairColor;
  ctx.beginPath();
  ctx.moveTo(-70, -196);
  if (design.hairStyle === "spiky" || design.hairStyle === "samurai") {
    ctx.lineTo(-90, -238);
    ctx.lineTo(-58, -252);
    ctx.lineTo(-68, -296);
    ctx.lineTo(-28, -276);
    ctx.lineTo(0, -310);
    ctx.lineTo(28, -276);
    ctx.lineTo(66, -296);
    ctx.lineTo(58, -250);
    ctx.lineTo(90, -236);
    ctx.lineTo(70, -196);
  } else {
    ctx.quadraticCurveTo(-78, -276, 0, -280);
    ctx.quadraticCurveTo(78, -276, 70, -196);
  }
  // Jagged bangs across brow
  const bSway = Math.sin(t * 2.8) * 3;
  ctx.lineTo(48 + bSway, -206);
  ctx.lineTo(36, -184);
  ctx.lineTo(16 + bSway, -212);
  ctx.lineTo(0, -186);
  ctx.lineTo(-18 + bSway, -212);
  ctx.lineTo(-38, -182);
  ctx.lineTo(-52 + bSway, -206);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#0a0a0a";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Anime hair sheen highlight
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.beginPath();
  ctx.ellipse(-18, -242, 16, 6, -0.2, 0, Math.PI * 2);
  ctx.ellipse(22, -240, 13, 5, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Headband accessory
  if (design.accessory === "headband") {
    ctx.fillStyle = design.accentColor;
    ctx.fillRect(-62, -232, 124, 16);
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-62, -232, 124, 16);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(-20, -230, 40, 12);
  }

  // Surprised burst mark
  if (action === "surprised") {
    ctx.fillStyle = "#facc15";
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 3;
    ctx.font = '900 62px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.strokeText("!", 90, -235);
    ctx.fillText("!", 90, -235);
  }

  ctx.restore();
}

export function drawMoodParticles(
  ctx: CanvasRenderingContext2D,
  setting: SceneSetting,
  mood: SceneMood,
  t: number
) {
  ctx.save();

  // Rain streaks
  if (setting === "storm" || mood === "sad") {
    ctx.strokeStyle = "rgba(186, 230, 253, 0.42)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 65; i++) {
      const rx = ((seeded(i, 61) * ANIME_WIDTH + t * 240) % (ANIME_WIDTH + 120)) - 60;
      const ry = ((seeded(i, 62) * ANIME_HEIGHT + t * 920) % (ANIME_HEIGHT + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 14, ry + 36);
      ctx.stroke();
    }
  }

  // Sakura petals
  if (setting === "sakura-park" || mood === "romantic") {
    for (let i = 0; i < 28; i++) {
      const px = ((seeded(i, 71) * ANIME_WIDTH + t * (45 + seeded(i, 73) * 40)) % (ANIME_WIDTH + 60)) - 30;
      const py = ((seeded(i, 72) * ANIME_HEIGHT + t * (55 + seeded(i, 74) * 35)) % (ANIME_HEIGHT + 40)) - 20;
      const rot = t * 2 + i;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = "rgba(251, 207, 232, 0.85)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Rising fire embers / battle sparks
  if (setting === "battlefield" || mood === "action" || mood === "epic") {
    for (let i = 0; i < 30; i++) {
      const ex = seeded(i, 81) * ANIME_WIDTH + Math.sin(t * 2 + i) * 28;
      const ey = ANIME_HEIGHT - ((seeded(i, 82) * ANIME_HEIGHT + t * (85 + seeded(i, 83) * 90)) % (ANIME_HEIGHT + 40));
      ctx.fillStyle = i % 2 === 0 ? "rgba(251, 146, 60, 0.85)" : "rgba(254, 240, 138, 0.9)";
      ctx.beginPath();
      ctx.arc(ex, ey, 2 + seeded(i, 84) * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Floating sunlit fireflies / dust motes
  if (setting === "forest" || setting === "classroom" || mood === "calm" || mood === "mysterious") {
    for (let i = 0; i < 24; i++) {
      const fx = seeded(i, 91) * ANIME_WIDTH + Math.sin(t * 0.9 + i) * 22;
      const fy = seeded(i, 92) * ANIME_HEIGHT + Math.cos(t * 0.7 + i) * 18;
      const alpha = 0.25 + 0.5 * Math.abs(Math.sin(t * 1.8 + i));
      ctx.fillStyle = `rgba(254, 249, 195, ${alpha})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2 + seeded(i, 93) * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dynamic anime speed lines during action / fighting / running
  if (mood === "action") {
    const cx = ANIME_WIDTH / 2;
    const cy = ANIME_HEIGHT * 0.45;
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 36; i++) {
      const angle = (i / 36) * Math.PI * 2 + Math.floor(t * 12) * 0.17;
      const r1 = 290 + seeded(i, 101) * 110;
      const r2 = 860;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawProceduralAnimeScene(params: {
  ctx: CanvasRenderingContext2D;
  setting: SceneSetting;
  mood: SceneMood;
  timeOfDay: TimeOfDay;
  action: SceneAction;
  cast: SceneCastMember[];
  characterDesigns: CharacterDesign[];
  t: number;
  sceneProgress: number;
  mouthOpen: number;
  alpha: number;
}) {
  const {
    ctx,
    setting,
    mood,
    timeOfDay,
    action,
    cast,
    characterDesigns,
    t,
    sceneProgress,
    mouthOpen,
    alpha,
  } = params;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Subtle camera pan/zoom & action shake
  const shakeX =
    action === "fighting" || action === "power-up" ? Math.sin(t * 42) * 4 : 0;
  const shakeY =
    action === "fighting" || action === "power-up" ? Math.cos(t * 36) * 3 : 0;
  const camZoom =
    action === "dramatic-reveal" || action === "power-up"
      ? 1.0 + sceneProgress * 0.08
      : 1.0 + Math.sin(sceneProgress * Math.PI) * 0.03;

  ctx.translate(ANIME_WIDTH / 2 + shakeX, ANIME_HEIGHT / 2 + shakeY);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-ANIME_WIDTH / 2, -ANIME_HEIGHT / 2);

  drawSettingBackground(ctx, setting, timeOfDay, mood, t);

  // Resolve cast designs & draw characters
  const resolvedCast =
    cast.length > 0
      ? cast
      : characterDesigns.slice(0, 1).map((d) => ({
          name: d.name,
          position: "center" as const,
          role: "speaking" as const,
        }));

  for (let i = 0; i < resolvedCast.length; i++) {
    const member = resolvedCast[i];
    const design =
      characterDesigns.find((d) => d.name.toLowerCase() === member.name.toLowerCase()) ??
      characterDesigns[i % Math.max(1, characterDesigns.length)];
    if (!design) continue;

    const isTwo = resolvedCast.length >= 2;
    let cx = ANIME_WIDTH * 0.5;
    let facing: -1 | 1 = 1;
    if (member.position === "left" || (isTwo && i === 0 && member.position === "center")) {
      cx = ANIME_WIDTH * 0.31;
      facing = 1;
    } else if (member.position === "right" || (isTwo && i === 1 && member.position === "center")) {
      cx = ANIME_WIDTH * 0.69;
      facing = -1;
    }

    const isSpeaking = member.role === "speaking";
    const scale = isTwo ? (isSpeaking ? 1.04 : 0.94) : 1.12;
    const baseY = ANIME_HEIGHT - 148;

    drawAnimeCharacter({
      ctx,
      design,
      x: cx,
      y: baseY,
      scale,
      t: t + i * 0.4,
      action: isSpeaking ? action : action === "fighting" ? "fighting" : "talking",
      isSpeaking,
      mouthOpen: isSpeaking ? mouthOpen : 0,
      facing,
    });
  }

  drawMoodParticles(ctx, setting, mood, t);

  ctx.restore();
}
