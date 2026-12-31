import type { Sablon, SablonOgesi } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// 5702: etiketlerin ortak çizimi. Çizgiler yalnız IZGARALAR'dan çıkar; etiket hangi göze ne geleceğini
// söyler, çizgi elle konmaz. Göz: küçük ad üstte, kalın değer altta. Kalite ya da karar hâli etiketin tek siyah alanındadır.
// Burada üretim malzemesi, malzeme ve hatalı parça vardır; yer, koli ve refakat etiketleri tablo-cizimleri.ts'tedir. Alanların değerleri
// kunye-kurallar.ts'tedir.

const yuvarla = (v: number): number => Math.round(v * 100) / 100;
type MetinEki = { ters?: boolean; saga?: boolean; ortala?: boolean; mono?: boolean };
export const metin = (x: number, y: number, genislik: number, yukseklik: number, yaziMm: number, alan: string, kalin = false, ek: MetinEki = {}): SablonOgesi =>
  ({ tur: 'metin', x: yuvarla(x), y: yuvarla(y), genislik: yuvarla(genislik), yukseklik: yuvarla(yukseklik), yaziMm, kalin, alan, ...ek });
export const kutu = (x: number, y: number, genislik: number, yukseklik: number, kalinlik: number, kosul?: string): SablonOgesi =>
  ({ tur: 'kutu', x: yuvarla(x), y: yuvarla(y), genislik: yuvarla(genislik), yukseklik: yuvarla(yukseklik), kalinlik: yuvarla(kalinlik), ...(kosul === undefined ? {} : { kosul }) });
const dolu = (x: number, y: number, genislik: number, yukseklik: number): SablonOgesi => kutu(x, y, genislik, yukseklik, yukseklik);
const satirBoyu = (yaziMm: number): number => yaziMm * 1.2 + 0.05;

interface Olcu { kenar: number; cizgi: number; ince: number; bant: number; bantYazi: number; baslik: number; ust: number; deger: number; yan: number; cerceve: number; kod: number; kodUst: number; basimYazi: number; basimBosluk: number }
// kod: kodun kenarı, kodUst: gözün üstünden uzaklığı. basimYazi 0 ise basım günü yazılmaz (yer yok). ust: göz adının üst boşluğu, deger: değerin göz üstünden uzaklığı. cerceve kenardan incedir: kalın çerçeve yazıya değmez (5570).
export const IZGARALAR = {
  '100x100': {
    x: [3, 34.33, 65.67, 97], y: [15, 30, 40, 50, 70, 83.4, 97],
    olcu: { kenar: 3, cizgi: 0.6, ince: 0.3, bant: 12, bantYazi: 4.8, baslik: 2.3, ust: 1.6, deger: 5, yan: 2, cerceve: 2.2, kod: 28, kodUst: 1.2, basimYazi: 2, basimBosluk: 3 },
  },
  '100x50': {
    x: [2, 26, 50, 74, 98], y: [9, 18.1, 28, 38, 48],
    olcu: { kenar: 2, cizgi: 0.5, ince: 0.25, bant: 7, bantYazi: 3.6, baslik: 1.8, ust: 0.9, deger: 3.4, yan: 1.3, cerceve: 1.4, kod: 22, kodUst: 1.2, basimYazi: 1.8, basimBosluk: 2.6 },
  },
  // Refakat kartı büyük etiketin ilk üç satırını aynen taşır; işlem sırası ızgaranın altındadır.
  '100x150': {
    x: [3, 34.33, 65.67, 97], y: [15, 30, 40, 50, 64.2, 73.6],
    olcu: { kenar: 3, cizgi: 0.6, ince: 0.3, bant: 12, bantYazi: 4.8, baslik: 2.3, ust: 1.6, deger: 5, yan: 2, cerceve: 2.2, kod: 28, kodUst: 1.2, basimYazi: 2, basimBosluk: 3 },
  },
  '100x75': {
    x: [2, 34, 66, 98], y: [9, 21, 29.5, 38, 52, 62.5, 73],
    olcu: { kenar: 2, cizgi: 0.5, ince: 0.25, bant: 7, bantYazi: 3.6, baslik: 1.8, ust: 0.9, deger: 3.4, yan: 1.3, cerceve: 1.4, kod: 23, kodUst: 1.2, basimYazi: 1.8, basimBosluk: 2.6 },
  },
  '50x25': {
    x: [1, 10.6, 20.2, 29.8, 39.4, 49], y: [5.6, 14.8, 24],
    olcu: { kenar: 1, cizgi: 0.4, ince: 0.25, bant: 4.6, bantYazi: 2.6, baslik: 1.5, ust: 0.5, deger: 2.4, yan: 0.9, cerceve: 0, kod: 15.5, kodUst: 0.6, basimYazi: 0, basimBosluk: 0 },
  },
} as const satisfies Record<string, { x: readonly number[]; y: readonly number[]; olcu: Olcu }>;
export type Boy = keyof typeof IZGARALAR;

// alt: değerin altındaki küçük satır. bol: değer iki parçalıysa üstü büyük basılır, tek parçaysa (Tek alanı) göze yayılır. ad '@' ile
// başlarsa gözün adı alandan gelir. orta: adı olmayan tek değer gözün düşey ortasındadır; ortala: yatay ortasında da.
interface Deger { ad: string; alan: string; boy: number; alt?: string; altBoy?: number; bol?: boolean; tekBoy?: number; siyah?: boolean; simge?: number; basliksiz?: boolean; orta?: boolean; ortala?: boolean }
export interface Goz {
  yer: readonly [sutun: number, satir: number]; kap?: readonly [sutun: number, satir: number];
  // Üçünden biri: değer, piktogram ya da kod (boyut verilmezse boyun ölçüsü).
  deger?: Deger; resim?: string; kod?: { boyut?: number; qr?: boolean };
}

function degerOgeleri(o: Olcu, x: number, y: number, w: number, h: number, d: Deger): SablonOgesi[] {
  const ters: MetinEki = d.siyah === true ? { ters: true } : {};
  const simge = d.simge ?? 0;
  const gx = x + o.yan;
  if (d.orta === true) {
    const ust = (h - satirBoyu(d.boy)) / 2;
    return [metin(gx, y + ust, w - 2 * o.yan, h - ust - 0.4, d.boy, d.alan, true, d.ortala === true ? { ortala: true } : {})];
  }
  const g = w - 2 * o.yan - (simge > 0 ? simge + o.yan * 0.6 : 0);
  const kalan = h - o.deger - 0.4;
  const satir = satirBoyu(d.boy);
  const altBoy = d.altBoy ?? d.boy;
  const deger = (alan: string, yukseklik: number, boy = d.boy): SablonOgesi => metin(gx, y + o.deger, g, Math.max(yukseklik, satirBoyu(boy)), boy, alan, true, ters);
  const alt = (alan: string, bosluk: number): SablonOgesi => metin(gx, y + o.deger + satir + bosluk, g, kalan - satir - bosluk, altBoy, alan, true, ters);
  return [
    ...(d.siyah === true ? [dolu(x, y, w, h)] : []),
    ...(d.basliksiz === true ? [] : [metin(gx, y + o.ust, w - 2 * o.yan, satirBoyu(o.baslik), o.baslik, d.ad.startsWith('@') ? d.ad.slice(1) : `=${d.ad}`, false, ters)]),
    ...(d.bol === true ? [deger(`${d.alan}Tek`, kalan, d.tekBoy), deger(`${d.alan}Ust`, satir), alt(`${d.alan}Alt`, 0.3)]
      : d.alt !== undefined ? [deger(d.alan, satir), alt(d.alt, 0.2)] : [deger(d.alan, kalan)]),
    ...(simge > 0 ? [{ tur: 'simge' as const, x: yuvarla(x + w - simge - o.yan), y: yuvarla(y + (h - simge) / 2), boyut: simge, alan: 'kSimge' }] : []),
  ];
}

// sag yoksa sol yazı bandın bütününü alır.
export function tablo(boy: Boy, sol: string, sag: string | null, cerceve: string | null, gozler: readonly Goz[]): SablonOgesi[] {
  const { x: gx, y: gy, olcu: o }: { x: readonly number[]; y: readonly number[]; olcu: Olcu } = IZGARALAR[boy];
  const [W, H] = boy.split('x').map(Number) as [number, number], ic = W - 2 * o.kenar;
  const bantY = o.kenar + (o.bant - o.bantYazi * 1.2) / 2 + 0.1, solG = sag === null ? ic - o.yan : ic * 0.54, bantH = o.bantYazi * 1.2 + 0.1;
  const l: SablonOgesi[] = [
    ...(cerceve === null ? [] : [kutu(0, 0, W, H, o.cerceve, cerceve)]),
    kutu(o.kenar, o.kenar, ic, H - 2 * o.kenar, o.cizgi), dolu(o.kenar, o.kenar, ic, o.bant),
    metin(o.kenar + o.yan, bantY, solG - o.yan, bantH, o.bantYazi, sol, true, { ters: true }),
    ...(sag === null ? [] : [metin(o.kenar + solG, bantY, ic - solG - o.yan, bantH, o.bantYazi, sag, true, { ters: true, saga: true })]),
  ];
  for (const z of gozler) {
    const [c, s] = z.yer, [cw, ch] = z.kap ?? [1, 1];
    const x = gx[c]!, y = gy[s]!, w = gx[c + cw]! - x, h = gy[s + ch]! - y;
    if (c > 0) l.push(kutu(x, y, o.ince, h, o.ince));
    if (s > 0) l.push(kutu(x, y, w, o.ince, o.ince));
    if (z.deger !== undefined) { l.push(...degerOgeleri(o, x, y, w, h, z.deger)); continue; }
    if (z.resim !== undefined) {
      const boyut = yuvarla(Math.min(w, h, 30) - 2 * o.yan);
      l.push({ tur: 'simge', x: yuvarla(x + (w - boyut) / 2), y: yuvarla(y + (h - boyut) / 2), boyut, alan: z.resim });
      continue;
    }
    const kod = z.kod?.boyut ?? o.kod;
    l.push({ tur: 'kod', x: yuvarla(x + (w - kod) / 2), y: yuvarla(y + o.kodUst), boyut: kod, alan: 'qr', ...(z.kod?.qr === true ? { simge: 'qr' as const } : {}) });
    if (o.basimYazi > 0) l.push(metin(x + 0.5, y + h - o.basimBosluk, w - 1, satirBoyu(o.basimYazi), o.basimYazi, 'basimYazi', false, { ortala: true }));
  }
  return l;
}

// Aynı bilgi bütün etiketlerde aynı gözde ve aynı addadır; tür yalnız siyah alanın ve son satırın adını söyler.
interface Kunye { sol: string; sag: string; cerceve: string | null; parca: string; siyah: string; gkk: string; kim: string; kaynak: string; son: string }
const URETIM: Kunye = { sol: 'kartAdi', sag: 'kartNo', cerceve: null, parca: 'PARÇA', siyah: 'SONRAKİ', gkk: 'HAM MADDE GKK NO', kim: 'GÖNDEREN', kaynak: 'HAM MADDE LOTU', son: '@kSonAdi' };
const MALZEME: Kunye = { sol: '=MALZEME ETİKETİ', sag: 'lotNo', cerceve: 'cerceve', parca: 'MALZEME', siyah: 'SONRAKİ', gkk: 'GKK NO', kim: 'GİRİŞ', kaynak: 'TEDARİKÇİ', son: 'MALZEMEDEN AYRILAN' };
const HATALI: Kunye = { sol: '=HATALI PARÇA', sag: 'lot', cerceve: 'redCerceve', parca: 'PARÇA', siyah: 'KARAR', gkk: 'HAM MADDE GKK NO', kim: 'AYIRAN', kaynak: 'HAM MADDE LOTU', son: 'KARAR VEREN' };

// Büyük etiketlerin ilk üç satırı aynıdır: parça, emir ve proje kodun solunda. oran: 100x75'in yazıları bu kadar küçüktür.
export const kimlikGozleri = (parca: string, oran = 1): Goz[] => [
  { yer: [0, 0], kap: [2, 1], deger: { ad: parca, alan: 'kParca', boy: yuvarla(4.4 * oran), alt: 'kParcaAlt', altBoy: yuvarla(2.4 * oran) } },
  { yer: [0, 0], kap: [2, 1], deger: { ad: parca, alan: 'kParcaUzun', boy: yuvarla(2.8 * oran), basliksiz: true } },
  { yer: [0, 1], kap: [2, 1], deger: { ad: 'EMİR NO', alan: 'kEmir', boy: yuvarla(3.7 * oran) } },
  { yer: [0, 1], kap: [2, 1], deger: { ad: 'EMİR NO', alan: 'kEmirUzun', boy: 1.9, basliksiz: true } },
  { yer: [0, 2], kap: [2, 1], deger: { ad: 'PROJE', alan: 'kProje', boy: yuvarla(2.9 * oran) } },
  { yer: [2, 0], kap: [1, 3], kod: {} },
];

const buyuk = (k: Kunye): SablonOgesi[] => {
  const alt = (sutun: number, satir: number, ad: string, alan: string): Goz => ({ yer: [sutun, satir], deger: { ad, alan, boy: 2.7, alt: `${alan}Alt`, altBoy: 1.8 } });
  return tablo('100x100', k.sol, k.sag, k.cerceve, [
    ...kimlikGozleri(k.parca),
    { yer: [0, 3], deger: { ad: 'ÇIKTIĞI', alan: 'kCikis', boy: 4.4, altBoy: 2.9, bol: true, tekBoy: 5 } },
    { yer: [1, 3], kap: [2, 1], deger: { ad: k.siyah, alan: 'kSonuc', boy: 8, altBoy: 3.3, bol: true, siyah: true, simge: 14 } },
    { yer: [0, 4], deger: { ad: 'ADET', alan: 'kAdet', boy: 5 } },
    alt(1, 4, 'STATÜ', 'kStatu'), alt(2, 4, k.gkk, 'kGkk'), alt(0, 5, k.kim, 'kKim'), alt(1, 5, k.kaynak, 'kKaynak'), alt(2, 5, k.son, 'kSon'),
  ]);
};
const kucuk = (k: Kunye): SablonOgesi[] => {
  const goz = (sutun: number, satir: number, ad: string, alan: string, boy: number): Goz => ({ yer: [sutun, satir], deger: { ad, alan, boy } });
  return tablo('100x50', k.sol, k.sag, k.cerceve, [
    { yer: [0, 0], kap: [2, 1], deger: { ad: k.parca, alan: 'kParcaK', boy: 2.5, alt: 'kParcaAltK', altBoy: 1.8 } },
    { yer: [0, 0], kap: [2, 1], deger: { ad: k.parca, alan: 'kParcaUzunK', boy: 2, basliksiz: true } },
    goz(2, 0, 'EMİR NO', 'kEmirK', 2),
    { yer: [3, 0], kap: [1, 3], kod: {} },
    goz(0, 1, 'PROJE', 'kProje', 2),
    { yer: [1, 1], kap: [2, 1], deger: { ad: k.siyah, alan: 'kSonuc', boy: 2.7, altBoy: 1.9, bol: true, tekBoy: 4, siyah: true, simge: 7.4 } },
    { yer: [0, 2], deger: { ad: 'ÇIKTIĞI', alan: 'kCikis', boy: 2.7, altBoy: 1.9, bol: true } },
    goz(1, 2, 'ADET', 'kAdet', 3.4), goz(2, 2, 'STATÜ', 'kStatuK', 1.8),
    goz(0, 3, k.gkk, 'kGkkK', 1.8), goz(1, 3, k.kim, 'kKimK', 1.8), goz(2, 3, k.kaynak, 'kKaynakK', 1.8), goz(3, 3, k.son, 'kSonK', 1.8),
  ]);
};

// Anahtarlar 4871 tasarımlarınınkidir: cihazdaki seçim, kayıtlı ölçü ve baskı geçmişi sürer.
export const KUNYE_CIZIMLERI: ReadonlyMap<string, Sablon['ogeler']> = new Map([
  ['teslim-100x100', buyuk(URETIM)], ['teslim-100x50', kucuk(URETIM)],
  ['malzeme-etiketi-100x100', buyuk(MALZEME)], ['malzeme-etiketi-100x50', kucuk(MALZEME)],
  ['malzeme-durum-100x100', buyuk(MALZEME)], ['malzeme-durum-100x50', kucuk(MALZEME)],
  ['hatali-parca-100x100', buyuk(HATALI)], ['hatali-parca-100x50', kucuk(HATALI)],
]);
