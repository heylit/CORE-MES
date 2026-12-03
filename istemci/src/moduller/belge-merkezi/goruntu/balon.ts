import type { KaynakBalonu, KatmanOgesi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';

// 4184-3: kalite balonu stüdyonun okuma pikselindedir; stüdyo sayfayı uzun kenarı en çok 4200 piksel (en çok 8 kat) çizer
// (ortak/cizim/pdf.ts pdfCiz, varsayılan çözünürlük). Sayfanın 1 ölçekli ölçüsüyle aynı ölçek bulunur ve balon PDF noktasına iner.
// Varsayım: balon varsayılan çözünürlükte konmuştur; "Keskin" ya da "Hızlı" ayarla konan balon orantılı kayar.
export const STUDYO_COZUNURLUGU = 4200;
export const studyoOlcegi = (sayfaEni: number, sayfaBoyu: number): number => Math.min(8, STUDYO_COZUNURLUGU / Math.max(sayfaEni, sayfaBoyu));

// Balon, stüdyodaki gibi numaralı dairedir (raptiye değil: raptiyeler toplantı notu sırasıyla numaralanır); kritik balon kırmızı.
const YARICAP = 11;
export function balonOgeleri(balonlar: readonly KaynakBalonu[], sayfa: number, sayfaEni: number, sayfaBoyu: number): KatmanOgesi['oge'][] {
  const o = studyoOlcegi(sayfaEni, sayfaBoyu);
  return balonlar.filter((b) => b.sayfa === sayfa).flatMap((b) => {
    const x = Math.max(YARICAP, b.x / o);
    const y = Math.max(YARICAP, b.y / o);
    const renk = b.kritik ? 'stop' as const : 'done' as const;
    const metin = String(b.no);
    return [
      { tur: 'daire' as const, x: x - YARICAP, y: y - YARICAP, g: YARICAP * 2, y2: YARICAP * 2, renk },
      { tur: 'yazi' as const, x: Math.max(0, x - metin.length * 4), y: y - 7, metin, renk },
    ];
  });
}
