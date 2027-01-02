/** Renders a 1200x630 shareable PNG match card in Hexed's graphic style and copies it to the clipboard. */
import type { Board, BoardPlayer } from "../../core/board.ts";
import type { MatchSummary } from "../../core/matchSummary.ts";
import { t } from "../../core/text.ts";
import { compact, picture } from "../format.ts";

const W = 1200;
const H = 630;
const GRADE_COLOR: Record<MatchSummary["grade"], string> = {
  "S+": "#ffd34d",
  S: "#7dff5c",
  A: "#7dff5c",
  B: "#2fd6ff",
  C: "#ffa41f",
  D: "#ff7a66",
};
const SLOT_COLOR: Record<string, string> = {
  weapon: "#ffa41f",
  vitality: "#6be82f",
  spirit: "#b66dff",
};

function loadImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = picture(src);
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const formatDuration = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export async function renderMatchCard(
  board: Board,
  player: BoardPlayer,
  summary: MatchSummary,
  art?: { card?: string | null; color?: string | null } | null,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");

  const accent = art?.color || "#ff3038";
  const won = board.teams.find(({ players }) => players.includes(player))?.won ?? board.teams[0]?.won ?? false;
  const activeItems = player.items.filter(({ soldAt, isPart }) => !soldAt && !isPart).slice(-12);

  const [heroImg, rankImg, ...itemImgs] = await Promise.all([
    loadImage(art?.card ?? player.hero.image),
    loadImage(player.rank?.image),
    ...activeItems.map(({ image }) => loadImage(image)),
  ]);

  // Base flat black wall
  ctx.fillStyle = "#0b0a10";
  ctx.fillRect(0, 0, W, H);

  // Left hero strip (slanted right edge, matching Hexed's strips)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(410, 0);
  ctx.lineTo(350, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 410, H);
  if (heroImg) {
    const scale = Math.max(410 / heroImg.width, H / heroImg.height);
    const dw = heroImg.width * scale;
    const dh = heroImg.height * scale;
    ctx.drawImage(heroImg, (410 - dw) / 2, (H - dh) / 2, dw, dh);
  }
  const grad = ctx.createLinearGradient(0, H * 0.45, 0, H);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.88)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 410, H);
  ctx.restore();

  // Accent slash line
  ctx.strokeStyle = "#ff3038";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(410, 0);
  ctx.lineTo(350, H);
  ctx.stroke();

  // Hero name at bottom-left of portrait
  ctx.fillStyle = "#f4f1ea";
  ctx.font = '800 54px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
  ctx.fillText(player.hero.name.toUpperCase(), 30, H - 64);
  ctx.fillStyle = "#b5aec4";
  ctx.font = '600 22px "Outfit Variable", "Segoe UI", sans-serif';
  ctx.fillText(player.name ?? t("Private profile"), 30, H - 28);

  // Right column header: WON/LOST + duration + MVP + Grade
  const rx = 436;
  ctx.fillStyle = won ? "#7dff5c" : "#ff7a66";
  ctx.font = '800 58px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
  const resultText = (won ? t("Won") : t("Lost")).toUpperCase();
  ctx.fillText(resultText, rx, 82);

  const resultW = ctx.measureText(resultText).width;
  ctx.fillStyle = "#b5aec4";
  ctx.font = '600 24px "Outfit Variable", "Segoe UI", sans-serif';
  ctx.fillText(formatDuration(board.duration), rx + resultW + 20, 76);

  // MVP slanted plate
  if (player.isMvp) {
    const mx = rx + resultW + 106;
    ctx.save();
    ctx.fillStyle = "#ffd34d";
    ctx.beginPath();
    ctx.moveTo(mx + 10, 44);
    ctx.lineTo(mx + 92, 44);
    ctx.lineTo(mx + 82, 82);
    ctx.lineTo(mx, 82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#000000";
    ctx.font = '800 26px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
    ctx.fillText("MVP", mx + 26, 72);
    ctx.restore();
  }

  // Impact Grade pill on far right
  const gx = W - 168;
  roundRect(ctx, gx, 36, 128, 80, 12);
  ctx.fillStyle = "#15131d";
  ctx.fill();
  ctx.strokeStyle = GRADE_COLOR[summary.grade];
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = GRADE_COLOR[summary.grade];
  ctx.font = '800 44px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(summary.grade, gx + 64, 82);
  ctx.fillStyle = "#b5aec4";
  ctx.font = '600 13px "Outfit Variable", "Segoe UI", sans-serif';
  ctx.fillText(`${t("Impact")} ${summary.score}`, gx + 64, 105);
  ctx.textAlign = "left";

  // Rank emblem beside Grade
  if (rankImg) {
    ctx.drawImage(rankImg, gx - 82, 42, 66, 66);
  }

  // Giant K / D / A
  ctx.fillStyle = "#f4f1ea";
  ctx.font = '800 92px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
  ctx.fillText(`${player.kills} / ${player.deaths} / ${player.assists}`, rx, 204);

  // 4 Statlocker-style metric cards
  const stats = [
    { label: t("Souls"), value: compact(player.souls), sub: `${summary.spm}/min` },
    { label: t("Damage"), value: compact(player.damage), sub: `${summary.damageSharePct}%` },
    { label: t("Objectives"), value: compact(player.objectives), sub: `#${summary.objectivesRank}` },
    { label: t("Kill participation"), value: `${summary.killParticipationPct}%`, sub: `KDA ${summary.kda.toFixed(1)}` },
  ];
  const cardW = 168;
  const cardGap = 16;
  stats.forEach((stat, idx) => {
    const cx = rx + idx * (cardW + cardGap);
    const cy = 240;
    roundRect(ctx, cx, cy, cardW, 112, 12);
    ctx.fillStyle = "#15131d";
    ctx.fill();
    ctx.fillStyle = "#b5aec4";
    ctx.font = '600 14px "Outfit Variable", "Segoe UI", sans-serif';
    ctx.fillText(stat.label, cx + 16, cy + 30);
    ctx.fillStyle = "#f4f1ea";
    ctx.font = '800 40px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
    ctx.fillText(stat.value, cx + 16, cy + 76);
    ctx.fillStyle = "#7dff5c";
    ctx.font = '600 14px "Outfit Variable", "Segoe UI", sans-serif';
    ctx.fillText(stat.sub, cx + 16, cy + 98);
  });

  // Final items row
  ctx.fillStyle = "#b5aec4";
  ctx.font = '600 14px "Outfit Variable", "Segoe UI", sans-serif';
  ctx.fillText(t("Final build").toUpperCase(), rx, 396);
  const tile = 54;
  const tileGap = 7;
  activeItems.forEach((item, idx) => {
    const ix = rx + idx * (tile + tileGap);
    const iy = 412;
    ctx.save();
    roundRect(ctx, ix, iy, tile, tile, 8);
    ctx.clip();
    ctx.fillStyle = "#231f30";
    ctx.fillRect(ix, iy, tile, tile);
    const img = itemImgs[idx];
    if (img) ctx.drawImage(img, ix, iy, tile, tile - 4);
    ctx.fillStyle = SLOT_COLOR[item.slot] ?? "#b5aec4";
    ctx.fillRect(ix, iy + tile - 4, tile, 4);
    ctx.restore();
  });

  // Footer branding
  ctx.fillStyle = "#231f30";
  ctx.fillRect(rx, H - 72, W - rx - 40, 1);
  ctx.fillStyle = "#ff3038";
  ctx.font = '800 30px "Big Shoulders Display Variable", "Bahnschrift", sans-serif';
  ctx.fillText("HEXED", rx, H - 30);
  ctx.fillStyle = "#b5aec4";
  ctx.font = '500 16px "Outfit Variable", "Segoe UI", sans-serif';
  ctx.fillText("Deadlock Builds & Match Companion", rx + 82, H - 32);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode match card"))), "image/png");
  });
}

export async function copyMatchCard(
  board: Board,
  player: BoardPlayer,
  summary: MatchSummary,
  art?: { card?: string | null; color?: string | null } | null,
): Promise<boolean> {
  const blob = await renderMatchCard(board, player, summary, art);
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hexed-${player.hero.name.toLowerCase().replace(/\s+/g, "-")}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return false;
  }
}
