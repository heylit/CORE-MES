import type { Ayrinti } from './sozlesme/saglik.ts';

// Sunucu yedekle ilgili dört ayrı şeyi aynı türle bildirir; karışırsa eski dış kopya "yedek alınmıyor" diye okunur.
export function yedekKonusu(ileti: string): 'yedek' | 'deneme' | 'arsiv' | 'dis-kopya' {
  if (/dış kopya/.test(ileti)) return 'dis-kopya';
  if (/^WAL arşivi /.test(ileti)) return 'arsiv';
  return /geri yükle/i.test(ileti) ? 'deneme' : 'yedek';
}

export const yedekOkunamadiMi = (ileti: string): boolean => ileti === 'Yedek durumu okunamadı.';

export type BakimIsi = 'yedek' | 'deneme' | 'arsiv' | 'dis-kopya' | 'vt-disk' | 'yedek-disk' | 'isler' | 'uzak-bekci';

// Bakılması gereken bakım işleri: menüdeki sayı ile Bakım listesindeki sarı ve kırmızı satırlar aynı işleri sayar.
export function bakilacakBakimlar(a: Pick<Ayrinti, 'uyarilar' | 'isler' | 'veritabaniDiski' | 'yedekDiski' | 'uzakBekci'>): BakimIsi[] {
  const yedekler = new Set(a.uyarilar.filter((u) => u.tur === 'yedek' && !yedekOkunamadiMi(u.ileti)).map((u) => yedekKonusu(u.ileti)));
  const is = a.uyarilar.some((u) => u.tur === 'is') || a.isler.some((i) => i.sonSonuc === 'hata');
  return [
    ...(['yedek', 'deneme', 'arsiv', 'dis-kopya'] as const).filter((x) => yedekler.has(x)),
    ...(a.veritabaniDiski?.az === true ? ['vt-disk' as const] : []), ...(a.yedekDiski?.az === true ? ['yedek-disk' as const] : []), ...(is ? ['isler' as const] : []),
    ...(a.uzakBekci?.durum === 'sustu' || a.uzakBekci?.durum === 'ayar-hatali' ? ['uzak-bekci' as const] : []),
  ];
}
