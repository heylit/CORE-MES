import { ISARET_YAZI_BOYU, RAPTIYE_BOY, isaretKutusu, type Isaret, type IsaretRengi } from './isaret.ts';
import type { Kutu } from './sayfa.ts';

// İşaretlerin tuval çizimi. Ekrandaki katman ve dondurulan kopyanın resmi aynı işlevle çizilir. Renk tasarım değişkeninden okunur
// (tema değişince yeni renk); okunamazsa tuvalin varsayılan rengi kalır.

export type RenkCozucu = (r: IsaretRengi) => string;
export const degiskenRengi: RenkCozucu = (r) => getComputedStyle(document.documentElement).getPropertyValue(`--${r}`).trim();

const CIZGI_KALIN = 2;
const OK_UCU = 10;

function raptiyeCiz(c: CanvasRenderingContext2D, x: number, y: number, no: number, renk: string, olcek: number): void {
  const b = RAPTIYE_BOY / olcek, e = b / 2.6;
  c.save();
  c.translate(x, y);
  c.fillStyle = renk;
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(-e, -b * 0.4, -e, -b, 0, -b);
  c.bezierCurveTo(e, -b, e, -b * 0.4, 0, 0);
  c.fill();
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || c.fillStyle;
  c.font = `bold ${String(11 / olcek)}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(no), 0, -b * 0.6);
  c.restore();
}

function okCiz(c: CanvasRenderingContext2D, i: Extract<Isaret, { tur: 'ok' }>, olcek: number): void {
  const a = Math.atan2(i.y1 - i.y0, i.x1 - i.x0), u = OK_UCU / olcek;
  c.beginPath(); c.moveTo(i.x0, i.y0); c.lineTo(i.x1, i.y1); c.stroke();
  c.beginPath();
  c.moveTo(i.x1, i.y1);
  c.lineTo(i.x1 - u * Math.cos(a - 0.45), i.y1 - u * Math.sin(a - 0.45));
  c.lineTo(i.x1 - u * Math.cos(a + 0.45), i.y1 - u * Math.sin(a + 0.45));
  c.closePath(); c.fill();
}

// `olcek` tuval pikselinin sayfa noktasına oranıdır. Raptiyeler listedeki sırasıyla numaralanır (not listesindeki sıra).
export function isaretleriCiz(
  c: CanvasRenderingContext2D, olcek: number, liste: readonly Isaret[], secili: number | null, renkCoz: RenkCozucu = degiskenRengi,
): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.setTransform(olcek, 0, 0, olcek, 0, 0);
  let no = 0;
  liste.forEach((i) => {
    const renk = renkCoz(i.renk);
    if (renk) { c.strokeStyle = renk; c.fillStyle = renk; }
    c.lineWidth = CIZGI_KALIN / olcek; c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash([]);
    if (i.tur === 'raptiye') { no += 1; raptiyeCiz(c, i.x, i.y, no, renk, olcek); }
    else if (i.tur === 'ok') okCiz(c, i, olcek);
    else if (i.tur === 'daire') { c.beginPath(); c.ellipse(i.x + i.g / 2, i.y + i.y2 / 2, i.g / 2, i.y2 / 2, 0, 0, Math.PI * 2); c.stroke(); }
    else if (i.tur === 'cizgi') {
      c.beginPath();
      i.noktalar.forEach(([x, y], k) => { if (k === 0) c.moveTo(x, y); else c.lineTo(x, y); });
      c.stroke();
    } else {
      c.font = `${String(ISARET_YAZI_BOYU)}px sans-serif`; c.textBaseline = 'top'; c.textAlign = 'left';
      c.fillText(i.metin, i.x, i.y);
    }
  });
  const sec = secili === null ? undefined : liste[secili];
  if (sec) {
    const k = isaretKutusu(sec);
    c.strokeStyle = renkCoz('done') || c.strokeStyle;
    c.lineWidth = 1.5 / olcek;
    c.setLineDash([6 / olcek, 4 / olcek]);
    c.strokeRect(k.x - 3, k.y - 3, k.g + 6, k.y2 + 6);
    c.setLineDash([]);
  }
}

// 4184: örtü (silme) katmanı. Ekranda altını tam kapatmaz: kağıt rengiyle yarı saydam doldurulur ve kesikli çizgiyle çevrilir ki
// kişi altında ne kaldığını görsün. Dışa verilen dosyada örtü düzleşir ve altındaki içerik ayıklanır (belge-merkezi pdf-yaz).
export const ORTU_DOLGU = '#ffffff';
const ORTU_SAYDAMLIK = 0.82;
const ORTU_KESIK = 6;

export function ortuleriCiz(c: CanvasRenderingContext2D, olcek: number, liste: readonly Kutu[], renkCoz: (ad: string) => string = (ad) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--${ad}`).trim()): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.setTransform(olcek, 0, 0, olcek, 0, 0);
  const cizgi = renkCoz('hold');
  liste.forEach((k) => {
    c.globalAlpha = ORTU_SAYDAMLIK;
    c.fillStyle = ORTU_DOLGU;
    c.fillRect(k.x, k.y, k.g, k.y2);
    c.globalAlpha = 1;
    if (cizgi) c.strokeStyle = cizgi;
    c.lineWidth = CIZGI_KALIN / olcek;
    c.setLineDash([ORTU_KESIK / olcek, ORTU_KESIK / olcek]);
    c.strokeRect(k.x, k.y, k.g, k.y2);
  });
  c.setLineDash([]);
}
