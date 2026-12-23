import type { Sablon, SablonOgesi, SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// 4871: 100x100 yazıcı denemesi; üstte siyah başlık, altında yazıcının basabildiği kod, harf, ters yazı ve piktogramlar. Ölçüler mm.
type Ek = { ters?: boolean };
const metin = (x: number, y: number, genislik: number, yukseklik: number, yaziMm: number, alan: string, kalin = false, ek: Ek = {}): SablonOgesi =>
  ({ tur: 'metin', x, y, genislik, yukseklik, yaziMm, kalin, alan, ...ek });
const kutu = (x: number, y: number, genislik: number, yukseklik: number, kalinlik = 0.3): SablonOgesi => ({ tur: 'kutu', x, y, genislik, yukseklik, kalinlik });
const dolu = (x: number, y: number, genislik: number, yukseklik: number): SablonOgesi => kutu(x, y, genislik, yukseklik, yukseklik);
const kod = (x: number, y: number, boyut: number): SablonOgesi => ({ tur: 'kod', x, y, boyut, alan: 'qr' });
const simge = (x: number, y: number, boyut: number, alan: string): SablonOgesi => ({ tur: 'simge', x, y, boyut, alan });

const siyahBaslik = (ad: string): SablonOgesi[] => [kutu(3, 3, 94, 94, 0.6), dolu(3, 3, 94, 12), metin(5, 6.1, 90, 7, 4.8, ad, true, { ters: true })];

const DENEME_SIMGELERI = ['konum', 'raf', 'malzeme', 'lot', 'refakat', 'tezgah', 'kalite', 'hatali', 'koli', 'kumpas'];
const yaziciDenemesi: SablonOgesi[] = [
  ...siyahBaslik('=YAZICI DENEMESİ'), kod(7, 19, 27), { tur: 'kod', x: 38, y: 19, boyut: 22, alan: 'kimlik', simge: 'qr' }, metin(64, 20, 31, 20, 3, 'yazici', true),
  kutu(3, 49, 94, 0.6, 0.6), metin(5, 51, 90, 7.2, 6, '=ÇĞİÖŞÜ çğıöşü', true), metin(5, 59, 60, 4.1, 3.4, '=Yazı 3,4 mm: 0123456789', true), metin(5, 64, 60, 3, 2.3, '=Yazı 2,3 mm: 0123456789'),
  dolu(3, 69, 94, 14), metin(5, 71.5, 90, 10, 8, '=TERS YAZI 123', true, { ters: true }),
  ...DENEME_SIMGELERI.map((p, n) => simge(Math.round((5 + n * 9.1) * 10) / 10, 85.5, 8, `=siyah:${p}`)),
];

const form = (anahtar: string, ad: string, tur: SablonTuru, ogeler: SablonOgesi[]): Sablon => ({ anahtar, ad: `${ad} 100x100`, tur, genislik: 100, yukseklik: 100, ogeler });
export const FORM_SABLONLARI: readonly Sablon[] = [form('deneme-100x100', 'Yazıcı denemesi', 'deneme', yaziciDenemesi)];
