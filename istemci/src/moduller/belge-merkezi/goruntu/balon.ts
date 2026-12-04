import type { KaynakBalonu } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { degiskenRengi, type RenkCozucu } from '../../../ortak/cizim/isaret/katman.ts';

// 4184-3: kalite balonu stüdyonun okuma pikselindedir; stüdyo sayfayı uzun kenarı en çok 4200 piksel (en çok 8 kat) çizer
// (ortak/cizim/pdf.ts pdfCiz, varsayılan çözünürlük). Sayfanın 1 ölçekli ölçüsüyle aynı ölçek bulunur ve balon PDF noktasına iner.
// Varsayım: balon varsayılan çözünürlükte konmuştur; "Keskin" ya da "Hızlı" ayarla konan balon orantılı kayar.
export const STUDYO_COZUNURLUGU = 4200;
export const studyoOlcegi = (sayfaEni: number, sayfaBoyu: number): number => Math.min(8, STUDYO_COZUNURLUGU / Math.max(sayfaEni, sayfaBoyu));

// Balon, stüdyodaki gibi numaralı dairedir (raptiye değil: raptiyeler toplantı notu sırasıyla numaralanır); kritik balon kırmızı.
// 4184-3b: sayfa küçük gösterildiğinde (telefon, uzaklaştırma) balon sayfayla küçülüp okunmaz olur; daire ve numara ekranda
// en az ALT_YARICAP_PX / ALT_YAZI_PX CSS pikseli kalır. Yakınlaştırınca sayfayla büyür.
const YARICAP = 11;
export const ALT_YARICAP_PX = 11;
export const ALT_YAZI_PX = 12;

export interface BalonYeri { x: number; y: number; r: number; yazi: number; metin: string; renk: 'stop' | 'done' }

// `ekranOlcegi`: bir sayfa noktasının ekrandaki CSS pikseli. Sonuç sayfa noktasındadır.
export function balonYerleri(balonlar: readonly KaynakBalonu[], sayfa: number, sayfaEni: number, sayfaBoyu: number, ekranOlcegi: number): BalonYeri[] {
  const o = studyoOlcegi(sayfaEni, sayfaBoyu);
  const r = Math.max(YARICAP, ALT_YARICAP_PX / ekranOlcegi);
  const yazi = Math.max(YARICAP * 1.1, ALT_YAZI_PX / ekranOlcegi);
  return balonlar.filter((b) => b.sayfa === sayfa).map((b) => ({
    x: b.x / o, y: b.y / o, r, yazi, metin: String(b.no), renk: b.kritik ? 'stop' : 'done',
  }));
}

// İşaret tuvaline, işaretler çizildikten sonra çizilir (isaretleriCiz tuvali siler). `olcek` tuval pikselinin sayfa noktasına oranı.
export function balonlariCiz(c: CanvasRenderingContext2D, olcek: number, yerler: readonly BalonYeri[], renkCoz: RenkCozucu = degiskenRengi): void {
  c.setTransform(olcek, 0, 0, olcek, 0, 0);
  c.setLineDash([]);
  const zemin = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  for (const b of yerler) {
    const renk = renkCoz(b.renk);
    c.beginPath();
    c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    if (zemin) { c.fillStyle = zemin; c.fill(); }
    if (renk) { c.strokeStyle = renk; c.fillStyle = renk; }
    c.lineWidth = 2 / olcek;
    c.stroke();
    c.font = `bold ${String(b.yazi)}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(b.metin, b.x, b.y);
  }
}
