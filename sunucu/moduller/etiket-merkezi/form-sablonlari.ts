import type { Sablon, SablonOgesi, SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// 4706 (karar A) ve 4871: 100x100 etiketler çizgili form tablosudur. Üstte siyah başlık (etiketin adı ve numarası), solda kimlik, sağ üstte
// kod, ortada tek siyah kutu: etikete bakanın bilmesi gereken tek şey (nereye gidecek, karar ne, kaçıncı koli). Her bilgi bir kez, kendi
// hücresinde yazar. Ölçüler mm.
type Ek = { ters?: boolean; kosul?: string; ortala?: boolean; saga?: boolean };
const metin = (x: number, y: number, genislik: number, yukseklik: number, yaziMm: number, alan: string, kalin = false, ek: Ek = {}): SablonOgesi =>
  ({ tur: 'metin', x, y, genislik, yukseklik, yaziMm, kalin, alan, ...ek });
const kutu = (x: number, y: number, genislik: number, yukseklik: number, kalinlik = 0.3, kosul?: string): SablonOgesi =>
  ({ tur: 'kutu', x, y, genislik, yukseklik, kalinlik, ...(kosul === undefined ? {} : { kosul }) });
const dolu = (x: number, y: number, genislik: number, yukseklik: number): SablonOgesi => kutu(x, y, genislik, yukseklik, yukseklik);
const kod = (x: number, y: number, boyut: number, alan = 'qr'): SablonOgesi => ({ tur: 'kod', x, y, boyut, alan });
const simge = (x: number, y: number, boyut: number, alan: string): SablonOgesi => ({ tur: 'simge', x, y, boyut, alan });
const baslik = (x: number, y: number, genislik: number, ad: string, ek: Ek = {}): SablonOgesi => metin(x, y, genislik, 2.8, 2.3, `=${ad}`, false, ek);

const siyahBaslik = (sol: string, sag: string | null): SablonOgesi[] => [
  kutu(3, 3, 94, 94, 0.6), dolu(3, 3, 94, 12), metin(5, 6.1, sag === null ? 90 : 48, 7, 4.8, sol, true, { ters: true }),
  ...(sag === null ? [] : [metin(53, 6.1, 42, 7, 4.8, sag, true, { ters: true, saga: true })]),
];
// Kodun altındaki elle yazılacak numarayı yerleşim yazar (kurallar.ts); onun altında basım izi durur.
const iskelet = (sol: string, sag: string): SablonOgesi[] => [
  ...siyahBaslik(sol, sag), kutu(65, 15, 0.3, 34), kod(67.5, 15.6, 27), metin(66, 46.3, 30.5, 2.5, 2, 'basimIzi', true, { ortala: true }), kutu(3, 49, 94, 0.6, 0.6),
];
const parcaHucresi = (ad: string, no: string, adi: string): SablonOgesi[] => [
  baslik(5, 16.6, 58, ad), metin(5, 20, 58, 7, 5.4, no, true), metin(5, 26.6, 59, 8.6, 3.4, adi, true), kutu(3, 35.6, 62, 0.3),
];
const siyahKutu = (yukseklik: number, ad: string): SablonOgesi[] => [dolu(37, 49, 60, yukseklik), baslik(40, 50.6, 40, ad, { ters: true })];

const malzemeKarti = [
  ...iskelet('kartAdi', 'kartNo'), ...parcaHucresi('PARÇA', 'parcaNo', 'parcaAd'),
  baslik(5, 37, 15, 'EMİR NO', { kosul: 'emirNo' }), metin(5, 40.6, 58, 6, 5, 'emirNo', true), metin(20.5, 36.8, 43, 3.6, 2.8, 'altNo', true, { saga: true }),
  baslik(5, 50.6, 30, 'ÇIKTIĞI'), metin(5, 54.4, 31, 7, 5.8, 'cikanOp', true), metin(5, 63, 31, 15, 3.6, 'cikanYer', true),
  ...siyahKutu(31, 'SONRAKİ'), metin(40, 54, 55, 13, 10.6, 'sonrakiOp', true, { ters: true }), metin(40, 68, 55, 11.4, 5, 'sonrakiYer', true, { ters: true }),
  kutu(3, 80, 94, 0.6, 0.6),
  baslik(5, 81.6, 30, 'ADET'), metin(5, 85.2, 31, 11.2, 6, 'adet', true), kutu(37, 80, 0.3, 17),
  baslik(39, 81.6, 24, 'STATÜ'), metin(39, 85.2, 25, 4.7, 3.8, 'statuUst', true), metin(39, 89.9, 25, 4.8, 3.8, 'statuAlt', true), kutu(65, 80, 0.3, 17),
  baslik(67, 81.6, 28, 'GÖNDEREN'), metin(67, 85.2, 29, 7.3, 3, 'gonderenKisi', true), metin(67, 92.7, 29, 3.8, 2.8, 'gonderenZaman', true),
];

// Mal kabul, GKK, açılış sayımı ve kalite durumu aynı etikettir; durumun resmi ve redde kalın çerçeve değerden gelir.
const malzemeEtiketi = [
  ...iskelet('=MALZEME ETİKETİ', 'lotNo'), ...parcaHucresi('MALZEME', 'malzemeKod', 'malzemeAd'),
  baslik(5, 37, 58, 'ÖLÇÜ · KALİTE', { kosul: 'olcuKalite' }), metin(5, 40.4, 59, 8.2, 3.4, 'olcuKalite', true),
  baslik(5, 50.6, 30, 'ÇIKTIĞI'), metin(5, 54.4, 31, 6, 4.4, 'cikanOp', true), metin(5, 60.4, 31, 4.2, 3.4, 'cikanYer', true), metin(5, 65.4, 31, 6.6, 2.6, 'gkkSonuc', true),
  ...siyahKutu(24, 'SONRAKİ'), metin(40, 54, 55, 11, 9, 'sonrakiOp', true, { ters: true }), metin(40, 65, 55, 7, 5, 'sonrakiYer', true, { ters: true }),
  kutu(3, 73, 94, 0.6, 0.6),
  baslik(5, 74.6, 30, 'MİKTAR', { kosul: 'adet' }), metin(5, 78, 31, 7, 5.6, 'adet', true), kutu(37, 73, 0.3, 13),
  baslik(39, 74.6, 30, 'DURUM', { kosul: 'statu' }), metin(39, 78, 48, 4.8, 4, 'statu', true), metin(39, 82.6, 48, 3, 2.3, 'durumAlt'), simge(87.6, 75.2, 8.4, 'bantSimge'),
  kutu(3, 86, 94, 0.3),
  metin(5, 87, 90, 3.3, 2.7, 'tedarikci', true), metin(5, 90.2, 90, 3.3, 2.7, 'girisKisa', true), metin(5, 93.4, 90, 3.3, 2.7, 'sertifika', true),
  kutu(0, 0, 100, 100, 2.4, 'cerceve'),
];

const hataliParca = [
  ...iskelet('=HATALI PARÇA', 'parcaEmri'), ...parcaHucresi('PARÇA', 'parcaNo', 'parcaAd'),
  baslik(5, 37, 30, 'LOT', { kosul: 'lot' }), metin(5, 40.4, 59, 4.6, 3.8, 'lot', true), metin(5, 45, 59, 3.4, 2.8, 'kolEmri', true),
  baslik(5, 50.6, 30, 'HATALI ADET'), metin(5, 54.6, 31, 18, 14, 'adetSayi', true),
  ...siyahKutu(27, 'KARAR'), metin(40, 54.6, 42, 20.7, 8.6, 'durum', true, { ters: true }), simge(82.6, 55, 13, 'kararSimge'),
  kutu(3, 76, 94, 0.6, 0.6),
  baslik(5, 77.2, 58, 'NEDEN'), metin(5, 80.2, 59, 6.4, 3.8, 'neden', true), kutu(3, 87, 62, 0.3), kutu(65, 76, 0.3, 21),
  baslik(5, 87.8, 58, 'ÇIKTIĞI ADIM'), metin(5, 90.9, 59, 5, 3.8, 'islem', true),
  baslik(67, 77.6, 28, 'AYIRAN'), metin(67, 81, 29, 7.2, 3, 'ayiranKisi', true), metin(67, 88.2, 29, 3.2, 2.6, 'ayiranZaman', true), metin(67, 91.4, 29, 5.6, 2.3, 'kararKisa'),
  kutu(0, 0, 100, 100, 2.4, 'redCerceve'),
];

const sevkKolisi = [
  ...iskelet('=SEVK KOLİSİ', 'emirNo'),
  baslik(5, 16.6, 58, 'MÜŞTERİ', { kosul: 'musteri' }), metin(5, 20.4, 59, 15, 6.4, 'musteri', true), kutu(3, 35.6, 62, 0.3),
  baslik(5, 37, 58, 'SEVK · BELGE', { kosul: 'sevk' }), metin(5, 40.4, 59, 8.2, 3.8, 'sevk', true),
  metin(5, 50.6, 31, 2.8, 2.3, 'adetBaslik', false, { kosul: 'adetSayi' }), metin(5, 54.6, 31, 13.4, 11, 'adetSayi', true), metin(5, 68, 31, 4.2, 3.4, '=adet', true, { kosul: 'adetSayi' }),
  ...siyahKutu(27, 'KOLİ'), metin(40, 54, 55, 21, 17, 'koliSira', true, { ters: true }),
  kutu(3, 76, 94, 0.6, 0.6), baslik(5, 77.6, 58, 'PARÇA', { kosul: 'parca' }), metin(5, 81, 90, 8, 6, 'parcaNo', true), metin(5, 89, 90, 6, 3.8, 'parcaAd', true),
];

const malzemeKodu = [
  ...siyahBaslik('=MALZEME', 'kart'), metin(5, 17, 90, 11.6, 9, 'kod', true, { ortala: true }), metin(5, 29, 90, 10.6, 4.4, 'ad', true, { ortala: true }), kod(23.5, 40.6, 53),
];

const DENEME_SIMGELERI = ['konum', 'raf', 'malzeme', 'lot', 'refakat', 'tezgah', 'kalite', 'hatali', 'koli', 'kumpas'];
const yaziciDenemesi: SablonOgesi[] = [
  ...siyahBaslik('=YAZICI DENEMESİ', null), kod(7, 19, 27), { tur: 'kod', x: 38, y: 19, boyut: 22, alan: 'kimlik', simge: 'qr' }, metin(64, 20, 31, 20, 3, 'yazici', true),
  kutu(3, 49, 94, 0.6, 0.6), metin(5, 51, 90, 7.2, 6, '=ÇĞİÖŞÜ çğıöşü', true), metin(5, 59, 60, 4.1, 3.4, '=Yazı 3,4 mm: 0123456789', true), metin(5, 64, 60, 3, 2.3, '=Yazı 2,3 mm: 0123456789'),
  dolu(3, 69, 94, 14), metin(5, 71.5, 90, 10, 8, '=TERS YAZI 123', true, { ters: true }),
  ...DENEME_SIMGELERI.map((p, n) => simge(Math.round((5 + n * 9.1) * 10) / 10, 85.5, 8, `=siyah:${p}`)),
];

const form = (anahtar: string, ad: string, tur: SablonTuru, ogeler: SablonOgesi[]): Sablon => ({ anahtar, ad: `${ad} 100x100`, tur, genislik: 100, yukseklik: 100, ogeler });
export const FORM_SABLONLARI: readonly Sablon[] = [
  form('malzeme-100x100', 'Malzeme kodu', 'malzeme', malzemeKodu),
  form('malzeme-etiketi-100x100', 'Malzeme etiketi', 'lot', malzemeEtiketi),
  form('teslim-100x100', 'Malzeme kartı ve etiketi', 'teslim', malzemeKarti),
  form('malzeme-durum-100x100', 'Malzeme etiketi', 'kalite-durum', malzemeEtiketi),
  form('hatali-parca-100x100', 'Hatalı parça', 'hatali-parca', hataliParca),
  form('sevk-koli-100x100', 'Sevk kolisi', 'sevk-koli', sevkKolisi),
  form('deneme-100x100', 'Yazıcı denemesi', 'deneme', yaziciDenemesi),
];
// Kodu sağ üstteki kendi hücresinde duran formlar: hücrede kodun altına elle yazılacak numara ve basım izi sığar.
export const KOD_HUCRELI_TABANLAR: ReadonlySet<string> = new Set(FORM_SABLONLARI.filter((s) => s.tur !== 'malzeme' && s.tur !== 'deneme').map((s) => s.anahtar));
