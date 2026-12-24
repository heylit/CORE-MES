import type { OeeCevabi } from '#paylasilan/sozlesme/oee.ts';

// 4084: OEE tek sayfasının saf görünüm kuralları (tablo satırı, gruplar, ısı tonu, makine sıralaması).

export type MakineSatiri = OeeCevabi['makineler'][number];

// Tablo satırı makinedir; grup başlığı iş merkezi ya da istasyondur. Grup adı satırda durur (süzgeç, CSV ve kart için).
export interface OeeSatiri extends MakineSatiri {
  isMerkezi: string | null;
  istasyon: string | null;
}

export function makineSatirlari(veri: OeeCevabi): OeeSatiri[] {
  const merkez = new Map(veri.isMerkezleri.map((m) => [m.id, `${m.kod} ${m.ad}`]));
  const istasyon = new Map(veri.istasyonlar.map((i) => [i.id, `${i.kod} ${i.ad}`]));
  return veri.makineler.map((m) => ({ ...m, isMerkezi: merkez.get(m.isMerkeziId) ?? null, istasyon: istasyon.get(m.istasyonId) ?? null }));
}

// Performans kartının altındaki süre yüzdeyle aynı parçalardan: çalışma x performans, yani üretilen (hurda ve red dahil) parçanın standardı.
export const uretilenStandartDk = (o: { performans: number | null; calismaDk: number }): number | null => (o.performans === null ? null : o.performans * o.calismaDk);

// Duruş nedenleri uzundan kısaya; gösterilen beşin dışında kalan süre tek satırda, toplam tutsun diye.
export function durusSatirlari(d: MakineSatiri['duruslar']): { ad: string; dk: number }[] {
  const satirlar = d.nedenler.map((n) => ({ ad: n.neden, dk: n.dk }));
  const kalan = Math.round((d.toplamDk - satirlar.reduce((t, n) => t + n.dk, 0)) * 10) / 10;
  return kalan >= 1 ? [...satirlar, { ad: 'Öbür nedenler', dk: kalan }] : satirlar;
}

// OE-22: vardiyası girilmemiş makineler toplama girmez, kodlarıyla söylenir.
export const vardiyasizlar = (veri: OeeCevabi): string[] => veri.makineler.filter((m) => !m.vardiyaTanimli).map((m) => m.kod);
const ADI_YAZILAN = 5;
export function vardiyasizCumlesi(kodlar: readonly string[]): string | null {
  if (kodlar.length === 0) return null;
  const kalan = kodlar.length - ADI_YAZILAN;
  return `Vardiyası girilmemiş, hesaba girmedi: ${kodlar.slice(0, ADI_YAZILAN).join(', ')}${kalan > 0 ? ` ve ${kalan} makine daha` : ''}`;
}
export const vardiyasizNotu = (sayi: number): string => (sayi === 0 ? '' : `; vardiyasız ${sayi} makine hesapta yok`);

// Toplama giren makine kalmadıysa üst düzeyin adet ve süreleri sıfır değil, boştur.
export const hesabaGirenYok = (veri: OeeCevabi): boolean => veri.makineler.length > 0 && veri.makineler.every((m) => m.veriEksik || !m.vardiyaTanimli);

// Isı haritası tonu yalnız renktir, hesaba girmez: %85 ve üstü iyi, %60 altı zayıf (yaygın OEE ölçüsü). Bilinmeyen değer renksizdir.
// TEEP takvimin bütün saatine göredir, bu eşiklerle hep zayıf görünürdü: renklenmez.
export type IsiTonu = 'iyi' | 'orta' | 'zayif';
export const IYI_ESIK = 0.85;
export const ZAYIF_ESIK = 0.6;
export const isiTonu = (x: number | null): IsiTonu | null => (x === null ? null : x >= IYI_ESIK ? 'iyi' : x >= ZAYIF_ESIK ? 'orta' : 'zayif');

// Makine sıralaması: en zayıf OEE en üstte. Verisi eksik ya da OEE'si bilinmeyen makine sıralamaya girmez, sayısı ayrıca söylenir.
export function makineSiralamasi(veri: OeeCevabi): { satirlar: { id: number; kod: string; ad: string; oee: number }[]; disarida: number } {
  const bilinen = veri.makineler.flatMap((m) => (m.veriEksik || m.oee === null ? [] : [{ id: m.id, kod: m.kod, ad: m.ad, oee: m.oee }]));
  return { satirlar: bilinen.sort((a, b) => a.oee - b.oee || a.kod.localeCompare(b.kod, 'tr')), disarida: veri.makineler.length - bilinen.length };
}

// Sıralama kartının başlığı bulgudur.
export function siralamaBasligi(s: ReturnType<typeof makineSiralamasi>): string {
  if (s.satirlar.length === 0) return 'Dönemde OEE\'si hesaplanan makine yok';
  const zayif = s.satirlar.filter((m) => m.oee < ZAYIF_ESIK).length;
  const enZayif = s.satirlar[0]!;
  return zayif === 0 ? `Bütün makineler %60'ın üstünde; en zayıf ${enZayif.kod}` : `${zayif} makine %60'ın altında; en zayıf ${enZayif.kod}`;
}

// A x P x Q halkalarının bulgusu: en zayıf halka (bilinmeyen halka varsa söylenmez).
export function enZayifHalka(o: { kullanilabilirlik: number | null; performans: number | null; kalite: number | null }): string | null {
  const h = [['Kullanılabilirlik', o.kullanilabilirlik], ['Performans', o.performans], ['Kalite', o.kalite]] as const;
  if (h.some(([, v]) => v === null)) return null;
  return h.reduce((m, x) => ((x[1] ?? 0) < (m[1] ?? 0) ? x : m))[0];
}

// Sıralama ekranda yazılan metne değil değere göredir (oran, süre, adet); bilinmeyen sonda kalır.
export const SIRA_DEGERLERI: Readonly<Record<string, (s: OeeSatiri) => number | string | null>> = {
  ad: (s) => s.kod,
  oee: (s) => (s.veriEksik ? null : s.oee),
  teep: (s) => s.teep,
  kullanilabilirlik: (s) => s.kullanilabilirlik,
  performans: (s) => (s.veriEksik ? null : s.performans),
  kalite: (s) => s.kalite,
  planli: (s) => s.planliDk,
  calisma: (s) => s.calismaDk,
  adet: (s) => s.saglam,
  vardiyaDisi: (s) => s.vardiyaDisi.calismaDk,
  kisi: (s) => s.kisiPayi,
  birim: (s) => s.birimMaliyet,
};
