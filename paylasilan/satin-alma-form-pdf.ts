import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import type { BelgeLogosu, YaziTipleri } from './pdf/belge-pdf.ts';

// 4441: satın alma formlarının (Satınalma Sipariş Emri, Teklif Talep Formu) eski form düzeninde A4 PDF'i. Ölçüler eski formun baskı
// stilinden (mm, pt); kod alınmadı. Her sayfada üst bant (gizlilik, logo, başlık, Dok. No, Revizyon, Sayfa n / N) ve künye tekrarlanır;
// kalem tablosu sığmazsa "Devamı sonraki sayfada", alt bölümün sığmayan bloğu sonraki sayfaya. Saf: DOM, ağ ve saat yok; yazı tipini çağıran verir.
// Genel belge çizicisine (`pdf/belge-pdf.ts`) dokunulmaz: başka modüller de onu kullanır.

export interface FormBandi { dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string }
export type MetinParcasi = { metin: string; kalin?: boolean };
export type KutuOgesi =
  | { tur: 'ad'; metin: string }
  | { tur: 'satir'; metin: string; soluk?: boolean }
  | { tur: 'bilgi'; satirlar: readonly (readonly [string, string])[] }
  | { tur: 'form'; satirlar: readonly { etiket: string; para?: readonly string[] }[] }
  | { tur: 'liste'; maddeler: readonly string[]; numarali: boolean }
  | { tur: 'paragraf'; parcalar: readonly MetinParcasi[]; boyut?: number }
  | { tur: 'zaman'; satirlar: readonly (readonly [string, string])[] }
  | { tur: 'cerceve'; yukseklik: number; etiket?: string }
  | { tur: 'bosluk'; yukseklik: number };
export interface Kutu { baslik: string; baslikEk?: string; ogeler: readonly KutuOgesi[]; enAz?: number }
export type FormBlogu =
  | { tur: 'kutular'; kutular: readonly Kutu[]; aralik?: number }
  // baslik (4581, şartname maddesi): paragrafın üstünde kalın satır; başlık ve paragraf aynı sayfada kalır. aralik: üst boşluk (mm, varsayılan 3).
  // devamBasligi (5314): önceki paragrafın süren metni; yeni sayfaya düşerse üstüne bu başlık yazılır, aynı sayfada başlıksız sürer.
  | { tur: 'paragraf'; parcalar: readonly MetinParcasi[]; baslik?: string; devamBasligi?: string; aralik?: number }
  | { tur: 'not'; metin: string };
// 5677: sık tablo; ekrandaki formla aynı bölüm düzeni. Hücrede etiket üstte küçük, değer altında; sütun başlığı verilirse her sayfada
// yinelenir. Satır satır bölünür: bölüm başlığı ile ilk satır aynı sayfada kalır.
export interface IzgaraHucresi { etiket?: string; deger?: string; kalin?: boolean; ton?: 'uygun' | 'degil' | 'uyari' | 'soluk'; kutular?: readonly { ad: string; secili?: boolean }[]; genis?: number; hiza?: 'orta'; dip?: string }
export interface Izgara {
  tur: 'izgara'; no?: string; baslik?: string; baslikEk?: string; altBaslik?: string;
  sutunlar: readonly { baslik?: string; genislik: number; hiza?: 'orta' }[];
  satirlar: readonly (readonly (string | IzgaraHucresi)[])[];
  // arkaya: ilk sayfadaysa sonraki sayfada başlar (çift yüzlü boş form). birlikte: ardındaki blokla aynı sayfada kalır (imza yeri tek başına kalmasın).
  // boya: uygun değil hücrenin yanında boyanan sütun sayısı (verilmezse satırın tamamı).
  enAz?: number; aralik?: number; arkaya?: boolean; birlikte?: boolean; boya?: number;
}
export interface KalemSutunu { baslik: string; genislik: number; hiza?: 'sol' | 'orta' | 'sag'; dolacak?: boolean }
export interface KalemSatiri {
  // Tanım sütununda ad (kalın), altında kod (eş aralıklı, küçük) ve ek açıklamalar; diğer sütunlar düz metin.
  hucreler: readonly (string | { ad: string; kod?: string; ek?: readonly string[] })[];
  kalin?: readonly number[];
  // Düz metin hücresinin altına küçük, soluk ikinci satır (ör. birim fiyatın altında "isk. %5"); sütunun hizasıyla.
  altlar?: readonly (string | null)[];
}
export interface ToplamSatiri { etiket: string; degerler: readonly string[]; vurgu?: boolean }
export interface FormKagidi {
  belgeAdi: string;
  baslik: string;
  bant: FormBandi;
  logo: BelgeLogosu | null;
  kunye: readonly (readonly [string, string])[];
  giris: readonly FormBlogu[];
  sutunlar: readonly KalemSutunu[];
  satirlar: readonly KalemSatiri[];
  // Etiket ilk `toplamEtiketSutunu` sütunu kaplar; değerler kalan sütunlara.
  toplamEtiketSutunu: number;
  toplamlar: readonly ToplamSatiri[];
  tabloAlti?: string;
  alt: readonly FormBlogu[];
  devamAlt: string;
}
// Satın alma kâğıdının sözleşmesi (FormKagidi) ızgarayı tanımaz; yalnız onu isteyen kâğıt bu türü verir.
export type IzgaraliKagit = Omit<FormKagidi, 'alt'> & { alt: readonly (FormBlogu | Izgara)[] };

const MM = 72 / 25.4;
const SAYFA = { g: 210, h: 297, yan: 19, ust: 12.5 } as const;
const GOVDE_G = SAYFA.g - 2 * SAYFA.yan;
const BANT_SATIR = 7.1;
const BANT_SUTUN = [13.4, 16.9, 41.3, 12.2, 16.2].map((y) => (y / 100) * GOVDE_G);
const ALT_BILGI_UST = SAYFA.h - 15 - 8.5; // alt bilginin üst kenarı: alt kenarı sayfa dibinden 15 mm (gizlilik satırı + çizgi + uyarı)
const SATIR = 1.3;
const pt2mm = (p: number) => p / MM;

const SIYAH = rgb(0, 0, 0);
const KIRMIZI = rgb(1, 0, 0);
const MAVI = rgb(16 / 255, 40 / 255, 136 / 255);
const MAVI_CIZGI = rgb(154 / 255, 163 / 255, 184 / 255);
const TABLO_CIZGI = rgb(197 / 255, 202 / 255, 214 / 255);
const DOLACAK_BASLIK = rgb(238 / 255, 241 / 255, 249 / 255);
const DOLACAK_HUCRE = rgb(247 / 255, 248 / 255, 252 / 255);
const SOLUK = rgb(0x55 / 255, 0x55 / 255, 0x55 / 255);
const OLCU = rgb(0x44 / 255, 0x44 / 255, 0x44 / 255);
const KASE = rgb(0x66 / 255, 0x66 / 255, 0x66 / 255);

interface Yazilar { normal: PDFFont; kalin: PDFFont; es: PDFFont }

// Harf kümesi ve metin genişliği yazı tipi nesnesinden bellidir; her hücrede yeniden kurulup ölçülürse GKK kaydı sunucuyu bekletir. Yazı
// tipi nesnesi belgeye özeldir, tablolar belgeyle birlikte bırakılır.
const harfKumeleri = new WeakMap<PDFFont, ReadonlySet<number>>();
function harfKumesi(yazi: PDFFont): ReadonlySet<number> {
  let kume = harfKumeleri.get(yazi);
  if (kume === undefined) { kume = new Set(yazi.getCharacterSet()); harfKumeleri.set(yazi, kume); }
  return kume;
}
function temizle(metin: string, yazi: PDFFont): string {
  const kume = harfKumesi(yazi);
  return [...metin.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')].map((h) => (h === '\n' || kume.has(h.codePointAt(0) ?? 0) ? h : '?')).join('');
}
const genislikler = new WeakMap<PDFFont, Map<string, number>>();
function gen(y: PDFFont, m: string, b: number): number {
  let tablo = genislikler.get(y);
  if (tablo === undefined) { tablo = new Map(); genislikler.set(y, tablo); }
  const anahtar = `${String(b)}|${m}`;
  let g = tablo.get(anahtar);
  if (g === undefined) { g = pt2mm(y.widthOfTextAtSize(m, b)); tablo.set(anahtar, g); }
  return g;
}

function sar(metin: string, yazi: PDFFont, boyut: number, genislik: number): string[] {
  const sonuc: string[] = [];
  for (const parca of temizle(metin, yazi).split('\n')) {
    let satir = '';
    for (const s of parca.split(' ')) {
      const aday = satir === '' ? s : `${satir} ${s}`;
      if (gen(yazi, aday, boyut) <= genislik || satir === '') { satir = aday; continue; }
      sonuc.push(satir);
      satir = s;
    }
    sonuc.push(satir);
  }
  return sonuc;
}

// Kalın ve düz parçalı metni satırlara böler (giriş paragrafındaki kalın son tarih gibi).
function parcaliSar(parcalar: readonly MetinParcasi[], y: Yazilar, boyut: number, genislik: number): MetinParcasi[][] {
  const satirlar: MetinParcasi[][] = [[]];
  let x = 0;
  for (const p of parcalar) {
    const yazi = p.kalin ? y.kalin : y.normal;
    for (const s of temizle(p.metin, yazi).split(/(\s+)/)) {
      if (s === '') continue;
      const w = gen(yazi, s, boyut);
      if (/^\s+$/.test(s)) { if (x > 0) { satirlar.at(-1)!.push({ metin: ' ', kalin: p.kalin }); x += gen(yazi, ' ', boyut); } continue; }
      if (x + w > genislik && x > 0) {
        const son = satirlar.at(-1)!;
        if (son.at(-1)?.metin === ' ') son.pop();
        satirlar.push([]); x = 0;
      }
      satirlar.at(-1)!.push({ metin: s, kalin: p.kalin }); x += w;
    }
  }
  // Aynı biçimli komşu parçalar tek parça çizilir (PDF'te sözcükler ayrı metin olmasın).
  return satirlar.map((satir) => satir.reduce<MetinParcasi[]>((l, p) => {
    const son = l.at(-1);
    if (son && !!son.kalin === !!p.kalin) son.metin += p.metin; else l.push({ ...p });
    return l;
  }, []));
}

// Çizim yüzeyi: koordinatlar mm ve sayfanın sol üstünden. Hedefi yoksa (`ciz` geçişi değil) yalnız ölçülür (sayfa sayısı için ilk geçiş).
// Hedef PDF sayfası ya da ekran görünümü (SVG için düz liste): ikisi aynı konum ve aynı ölçümle çizilir, ekran PDF'ten ayrılmaz.
// Test için çizim kaydı: her metin ve çerçeve sayfa numarası ve mm konumuyla (renk yalnız kırmızı mı).
export type CizimKaydi =
  | { tur: 'metin'; sayfa: number; metin: string; x: number; ust: number; boyut: number; kalin: boolean; kirmizi: boolean }
  | { tur: 'cerceve'; sayfa: number; x: number; ust: number; g: number; h: number };
// Ekran görünümünün öğeleri (mm, sol üstten). Metinde taban çizgisi ve PDF'teki genişlik vardır: ekran aynı genişliğe sığdırır.
export type GorunumOgesi =
  | { tur: 'metin'; metin: string; x: number; taban: number; boyut: number; genislik: number; yazi: 'normal' | 'kalin' | 'es'; renk: string }
  | { tur: 'cizgi'; x1: number; y1: number; x2: number; y2: number; kalinlik: number; renk: string; kesik: boolean }
  | { tur: 'kutu'; x: number; ust: number; g: number; h: number; zemin: string | null; cerceve: string | null; kalinlik: number }
  | { tur: 'resim'; x: number; ust: number; g: number; h: number };
export interface FormGorunumu { sayfalar: GorunumOgesi[][] }
interface Hedef {
  metin(m: string, x: number, taban: number, boyut: number, yazi: PDFFont, ad: 'normal' | 'kalin' | 'es', renk: RGB, genislik: number): void;
  cizgi(x1: number, y1: number, x2: number, y2: number, kalinlik: number, renk: RGB, kesik: boolean): void;
  kutu(x: number, ust: number, g: number, h: number, o: { zemin?: RGB; cerceve?: RGB; kalinlik?: number }): void;
  resim(r: PDFImage, x: number, ust: number, g: number, h: number): void;
}
function pdfHedefi(s: PDFPage): Hedef {
  return {
    metin: (m, x, taban, boyut, yazi, _ad, renk) => { s.drawText(m, { x: x * MM, y: (SAYFA.h - taban) * MM, size: boyut, font: yazi, color: renk }); },
    cizgi: (x1, y1, x2, y2, kalinlik, renk, kesik) => {
      s.drawLine({ start: { x: x1 * MM, y: (SAYFA.h - y1) * MM }, end: { x: x2 * MM, y: (SAYFA.h - y2) * MM }, thickness: kalinlik * MM, color: renk, ...(kesik ? { dashArray: [0.6, 0.9] } : {}) });
    },
    kutu: (x, ust, g, h, o) => {
      s.drawRectangle({
        x: x * MM, y: (SAYFA.h - ust - h) * MM, width: g * MM, height: h * MM,
        ...(o.zemin ? { color: o.zemin } : {}), ...(o.cerceve ? { borderColor: o.cerceve, borderWidth: (o.kalinlik ?? 0.15) * MM } : {}),
      });
    },
    resim: (r, x, ust, g, h) => { s.drawImage(r, { x: x * MM, y: (SAYFA.h - ust - h) * MM, width: g * MM, height: h * MM }); },
  };
}
const onalti = (r: RGB): string => {
  const c = r as unknown as { red: number; green: number; blue: number };
  return `#${[c.red, c.green, c.blue].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
};
function gorunumHedefi(l: GorunumOgesi[]): Hedef {
  return {
    metin: (metin, x, taban, boyut, _yazi, yazi, renk, genislik) => { l.push({ tur: 'metin', metin, x, taban, boyut, genislik, yazi, renk: onalti(renk) }); },
    cizgi: (x1, y1, x2, y2, kalinlik, renk, kesik) => { l.push({ tur: 'cizgi', x1, y1, x2, y2, kalinlik, renk: onalti(renk), kesik }); },
    kutu: (x, ust, g, h, o) => { l.push({ tur: 'kutu', x, ust, g, h, zemin: o.zemin ? onalti(o.zemin) : null, cerceve: o.cerceve ? onalti(o.cerceve) : null, kalinlik: o.kalinlik ?? 0.15 }); },
    resim: (_r, x, ust, g, h) => { l.push({ tur: 'resim', x, ust, g, h }); },
  };
}
class Kalem {
  readonly sayfa: Hedef | null;
  readonly y: Yazilar;
  readonly no: number;
  readonly kayit: CizimKaydi[] | null;
  constructor(sayfa: Hedef | null, y: Yazilar, no = 0, kayit: CizimKaydi[] | null = null) { this.sayfa = sayfa; this.y = y; this.no = no; this.kayit = kayit; }
  metin(m: string, x: number, ust: number, boyut: number, o: { yazi?: PDFFont; renk?: RGB } = {}): void {
    if (!this.sayfa || m === '') return;
    const yazi = o.yazi ?? this.y.normal;
    this.kayit?.push({ tur: 'metin', sayfa: this.no, metin: m, x, ust, boyut, kalin: yazi === this.y.kalin, kirmizi: o.renk === KIRMIZI });
    const t = temizle(m, yazi);
    // Taban çizgisi: satır kutusunun üstünden yazı boyunun ~%92'si aşağısı.
    this.sayfa.metin(t, x, ust + pt2mm(boyut * 0.92), boyut, yazi, yazi === this.y.kalin ? 'kalin' : yazi === this.y.es ? 'es' : 'normal', o.renk ?? SIYAH, gen(yazi, t, boyut));
  }
  cizgi(x1: number, y1: number, x2: number, y2: number, kalinlik: number, renk: RGB = SIYAH, kesik = false): void {
    this.sayfa?.cizgi(x1, y1, x2, y2, kalinlik, renk, kesik);
  }
  kutu(x: number, ust: number, g: number, h: number, o: { zemin?: RGB; cerceve?: RGB; kalinlik?: number }): void {
    if (!this.sayfa) return;
    if (o.cerceve) this.kayit?.push({ tur: 'cerceve', sayfa: this.no, x, ust, g, h });
    this.sayfa.kutu(x, ust, g, h, o);
  }
  resim(r: PDFImage, x: number, ust: number, g: number, h: number): void {
    if (!this.sayfa) return;
    const o = Math.min(g / pt2mm(r.width), h / pt2mm(r.height));
    const rg = pt2mm(r.width) * o, rh = pt2mm(r.height) * o;
    this.sayfa.resim(r, x + (g - rg) / 2, ust + (h - rh) / 2, rg, rh);
  }
}

function ustBant(k: Kalem, f: IzgaraliKagit, no: number, toplam: number, logo: PDFImage | null): number {
  const [c1, c2, c3, c4, c5] = BANT_SUTUN as [number, number, number, number, number];
  const x0 = SAYFA.yan, y0 = SAYFA.ust, h = BANT_SATIR * 4;
  const xs = [x0, x0 + c1, x0 + c1 + c2, x0 + c1 + c2 + c3, x0 + c1 + c2 + c3 + c4, x0 + GOVDE_G];
  const [, x1, x2, x3, x4] = xs as [number, number, number, number, number, number];
  const orta = (satir: number, boyut: number) => y0 + satir * BANT_SATIR + (BANT_SATIR - pt2mm(boyut)) / 2;
  k.metin('Gizlilik Derecesi', x0 + 1.4, orta(0, 8), Math.min(8, (8 * (c1 - 2.8)) / gen(k.y.normal, 'Gizlilik Derecesi', 8)));
  if (f.bant.gizlilik) k.metin(`: ${f.bant.gizlilik}`, x1 + 1.4, orta(0, 9), 9, { yazi: k.y.kalin, renk: KIRMIZI });
  k.cizgi(x1, y0, x1, y0 + BANT_SATIR, 0.1);
  k.cizgi(x0, y0 + BANT_SATIR, x2, y0 + BANT_SATIR, 0.1);
  if (logo) k.resim(logo, x0 + 1, y0 + BANT_SATIR + 0.6, x2 - x0 - 2, Math.min(19.5, BANT_SATIR * 3 - 1.2));
  const bas = sar(f.baslik, k.y.kalin, 14, c3 - 4);
  const bh = bas.length * pt2mm(14) * 1.15;
  bas.forEach((s, i) => { k.metin(s, x2 + (c3 - gen(k.y.kalin, s, 14)) / 2, y0 + (h - bh) / 2 + i * pt2mm(14) * 1.15, 14, { yazi: k.y.kalin }); });
  const sag: [string, string][] = [['Dok. No', f.bant.dokNo], ['Revizyon Tarihi', f.bant.revTarihi], ['Revizyon No', f.bant.revNo], ['Sayfa', `${String(no)} / ${String(toplam)}`]];
  sag.forEach(([et, dg], i) => {
    // Etiket hücreye sığmazsa küçülür (yazı tipi değişince ayırıcıya değmesin).
    const sigan = (m: string, g: number) => Math.min(8, (8 * (g - 2.8)) / Math.max(gen(k.y.normal, m, 8), 0.01));
    k.metin(et, x3 + 1.4, orta(i, 8), sigan(et, c4));
    k.metin(dg, x4 + 1.4, orta(i, 8), sigan(dg, c5));
    if (i < 3) k.cizgi(x3, y0 + (i + 1) * BANT_SATIR, x0 + GOVDE_G, y0 + (i + 1) * BANT_SATIR, 0.1, SIYAH, true);
  });
  k.cizgi(x4, y0, x4, y0 + h, 0.1, SIYAH, true);
  k.cizgi(x2, y0, x2, y0 + h, 0.55);
  k.cizgi(x3, y0, x3, y0 + h, 0.55);
  k.kutu(x0, y0, GOVDE_G, h, { cerceve: SIYAH, kalinlik: 0.55 });
  return y0 + h;
}

function altBilgi(k: Kalem, b: FormBandi): void {
  const x = SAYFA.yan;
  let y = ALT_BILGI_UST;
  if (b.gizlilik) k.metin(b.gizlilik, x, y, 8, { yazi: k.y.kalin, renk: KIRMIZI });
  y += pt2mm(8) * 1.2 + 0.4;
  if (b.gizlilik || b.uyari) k.cizgi(x, y, x + GOVDE_G, y, 0.1);
  y += 2;
  // "KONTROLSÜZ KOPYA" ifadesi uyarıda geçerse kırmızı basılır (eski formdaki gibi).
  const parcalar: MetinParcasi[] = b.uyari.split(/(KONTROLSÜZ KOPYA)/).filter(Boolean).map((m) => ({ metin: m, kalin: m === 'KONTROLSÜZ KOPYA' }));
  for (const satir of parcaliSar(parcalar, k.y, 6, GOVDE_G)) {
    let xx = x;
    for (const p of satir) { k.metin(p.metin, xx, y, 6, { renk: p.kalin ? KIRMIZI : SIYAH }); xx += gen(k.y.normal, p.metin, 6); }
    y += pt2mm(6) * 1.25;
  }
}

function kunye(k: Kalem, f: IzgaraliKagit, ust: number): number {
  if (f.kunye.length === 0) return ust;
  const h = pt2mm(9.6) * SATIR + 2.6;
  k.cizgi(SAYFA.yan, ust, SAYFA.yan + GOVDE_G, ust, 0.4, MAVI);
  // Sütunlar eşit paylaşılmaz: etiket kendi genişliği kadar, değer kalan yerin eşit payı (tablo otomatik düzeni gibi).
  const etiketler = f.kunye.map(([e]) => gen(k.y.normal, e, 8) + 3.2);
  const degerler = f.kunye.map(([, d]) => gen(k.y.kalin, d || '—', 9.6) + 3.2);
  const bos = Math.max(0, GOVDE_G - [...etiketler, ...degerler].reduce((t, x) => t + x, 0)) / (f.kunye.length * 2);
  let x = SAYFA.yan;
  f.kunye.forEach(([e, d], i) => {
    k.metin(e, x, ust + 1.3 + (pt2mm(9.6) - pt2mm(8)) * 0.7, 8, { renk: SOLUK });
    x += etiketler[i]! + bos;
    k.metin(d || '—', x + 1.6, ust + 1.3, 9.6, { yazi: k.y.kalin });
    x += degerler[i]! + bos;
  });
  k.cizgi(SAYFA.yan, ust + h, SAYFA.yan + GOVDE_G, ust + h, 0.4, MAVI);
  return ust + h;
}

function kutuOgesi(k: Kalem, o: KutuOgesi, x: number, ust: number, g: number): number {
  const y = k.y;
  const satirH = (b: number) => pt2mm(b) * SATIR;
  switch (o.tur) {
    case 'ad': return sar(o.metin, y.kalin, 10, g).reduce((u, s) => { k.metin(s, x, u, 10, { yazi: y.kalin }); return u + satirH(10); }, ust) + 0.4;
    case 'satir': return sar(o.metin, y.normal, 9.6, g).reduce((u, s) => { k.metin(s, x, u, 9.6, o.soluk ? { renk: SOLUK } : {}); return u + satirH(9.6); }, ust);
    case 'paragraf': {
      const b = o.boyut ?? 8.4;
      return parcaliSar(o.parcalar, y, b, g).reduce((u, satir) => {
        let xx = x;
        for (const p of satir) { const yz = p.kalin ? y.kalin : y.normal; k.metin(p.metin, xx, u, b, { yazi: yz }); xx += gen(yz, p.metin, b); }
        return u + satirH(b);
      }, ust);
    }
    case 'bilgi': {
      let u = ust + 1;
      const eg = Math.max(...o.satirlar.map(([e]) => gen(y.normal, e, 8))) + 2;
      for (const [e, d] of o.satirlar) {
        const sat = sar(d, y.kalin, 9.6, g - eg - 4);
        k.metin(e, x, u + 1 + (pt2mm(9.6) - pt2mm(8)) * 0.7, 8, { renk: SOLUK });
        sat.forEach((s, i) => { k.metin(s, x + eg, u + 1 + i * satirH(9.6), 9.6, { yazi: y.kalin }); });
        u += 2 + sat.length * satirH(9.6);
      }
      return u;
    }
    case 'form': {
      let u = ust;
      const eg = g * 0.4;
      for (const s of o.satirlar) {
        // Etiket sütununa sığmayan etiket kutunun tam genişliğinde kendi satır(lar)ında durur, doldurma çizgisi altında tam genişlikte
        // (çizgi etiketin üstüne binmez, soru ve cevap yeri ayrı kalır).
        if (!s.para && gen(y.normal, s.etiket, 8.4) > eg - 2) {
          const et = sar(s.etiket, y.normal, 8.4, g);
          et.forEach((m, i) => { k.metin(m, x, u + 2.35 + i * satirH(8.4), 8.4); });
          const h = 2.35 + et.length * satirH(8.4) + 5;
          k.cizgi(x, u + h - 0.4, x + g, u + h - 0.4, 0.2, MAVI_CIZGI);
          u += h;
          continue;
        }
        const h = 5.4 + 1.6;
        k.metin(s.etiket, x, u + h - 0.8 - satirH(8.4), 8.4);
        if (s.para) {
          let xx = x + eg;
          s.para.forEach((p, i) => {
            if (i > 0) xx += 1.6;
            k.kutu(xx, u + h - 0.8 - 3.4, 3, 3, { cerceve: MAVI, kalinlik: 0.25 });
            xx += 3 + 0.8 + gen(y.normal, ' ', 9.6);
            k.metin(p, xx, u + h - 0.8 - satirH(9.6), 9.6);
            xx += gen(y.normal, `${p} `, 9.6);
          });
        } else k.cizgi(x + eg, u + h - 0.4, x + g, u + h - 0.4, 0.2, MAVI_CIZGI);
        u += h;
      }
      return u;
    }
    case 'liste': {
      let u = ust;
      o.maddeler.forEach((m, i) => {
        const im = o.numarali ? `${String(i + 1)}.` : '•';
        k.metin(im, x + (o.numarali ? 4.2 - gen(y.normal, im, 7.8) - 0.8 : 1.6), u, 7.8);
        for (const s of sar(m, y.normal, 7.8, g - 4.2)) { k.metin(s, x + 4.2, u, 7.8); u += pt2mm(7.8) * 1.22; }
        u += 0.4;
      });
      return u;
    }
    case 'zaman': return o.satirlar.reduce((u, [e, d]) => { k.metin(e, x, u, 8.4, { renk: SOLUK }); k.metin(d, x + 9, u, 8.4); return u + satirH(8.4); }, ust);
    case 'cerceve':
      k.kutu(x, ust, g, o.yukseklik, { cerceve: TABLO_CIZGI });
      if (o.etiket) k.metin(o.etiket, x + g - 1.2 - gen(y.normal, o.etiket, 7.4), ust + o.yukseklik - 1.2 - pt2mm(7.4), 7.4, { renk: KASE });
      return ust + o.yukseklik;
    case 'bosluk': return ust + o.yukseklik;
  }
}

function kutuCiz(k: Kalem, kt: Kutu, x: number, ust: number, g: number): number {
  const y = k.y;
  let xx = x;
  const bas = kt.baslik.toLocaleUpperCase('tr-TR');
  // Harf aralığı 0,08em: harfler tek tek dizilir.
  for (const h of temizle(bas, y.kalin)) { k.metin(h, xx, ust, 7.8, { yazi: y.kalin, renk: MAVI }); xx += gen(y.kalin, h, 7.8) + pt2mm(7.8) * 0.08; }
  if (kt.baslikEk) k.metin(` ${kt.baslikEk}`, xx, ust, 7.8, { renk: MAVI });
  let u = ust + pt2mm(7.8) * SATIR + 1;
  k.cizgi(x, u, x + g, u, 0.2, MAVI_CIZGI);
  u += 1.6;
  for (const o of kt.ogeler) u = kutuOgesi(k, o, x, u, g);
  return Math.max(u, ust + (kt.enAz ?? 0));
}

function blokCiz(k: Kalem, b: FormBlogu | Izgara, ust: number): number {
  switch (b.tur) {
    case 'kutular': {
      const ara = b.aralik ?? 6;
      const g = (GOVDE_G - ara * (b.kutular.length - 1)) / b.kutular.length;
      // İmza kutuları (son öğe çerçeve) aynı çizgide durur: önce çerçevesiz içerik ölçülür, çerçeveler en uzun içeriğin altına çizilir.
      const hizali = b.kutular.length > 1 && b.kutular.every((kt) => kt.ogeler.at(-1)?.tur === 'cerceve');
      if (!hizali) return Math.max(...b.kutular.map((kt, i) => kutuCiz(k, kt, SAYFA.yan + i * (g + ara), ust + 3, g)));
      const govde = b.kutular.map((kt) => ({ ...kt, ogeler: kt.ogeler.slice(0, -1) }));
      const alt = Math.max(...govde.map((kt, i) => kutuCiz(new Kalem(null, k.y), kt, SAYFA.yan + i * (g + ara), ust + 3, g)));
      return Math.max(...b.kutular.map((kt, i) => {
        const x = SAYFA.yan + i * (g + ara);
        kutuCiz(k, govde[i]!, x, ust + 3, g);
        return kutuOgesi(k, kt.ogeler.at(-1)!, x, alt, g);
      }));
    }
    case 'paragraf': {
      const ilk = ust + (b.aralik ?? 3);
      const bas = b.baslik ? kutuOgesi(k, { tur: 'paragraf', parcalar: [{ metin: b.baslik, kalin: true }], boyut: 9.6 }, SAYFA.yan, ilk, GOVDE_G) + 0.8 : ilk;
      return kutuOgesi(k, { tur: 'paragraf', parcalar: b.parcalar, boyut: 9.6 }, SAYFA.yan, bas, GOVDE_G) + 2;
    }
    case 'izgara': return izgaraParcalari(k, b).reduce((u, p) => p.ciz(k, u), ust);
    case 'not': return kutuOgesi(k, { tur: 'paragraf', parcalar: [{ metin: b.metin }], boyut: 7.4 }, SAYFA.yan, ust + 1.3, GOVDE_G);
  }
}

const UYGUN = rgb(20 / 255, 105 / 255, 66 / 255);
const DEGIL = rgb(176 / 255, 24 / 255, 46 / 255);
const DEGIL_ZEMIN = rgb(252 / 255, 234 / 255, 236 / 255);
const UYARI = rgb(150 / 255, 82 / 255, 0);
const TON_RENGI = { uygun: UYGUN, degil: DEGIL, uyari: UYARI, soluk: SOLUK } as const;
interface IzgaraParcasi { h: number; baslikla: boolean; ciz: (k: Kalem, ust: number) => number }
// Bölüm başlığı, sütun başlığı ve satırlar ayrı parçadır; yerleşim sayfaya sığana kadar parça ekler.
function izgaraParcalari(k0: Kalem, b: Izgara): IzgaraParcasi[] {
  const y = k0.y;
  const toplam = b.sutunlar.reduce((t, s) => t + s.genislik, 0);
  const xs: number[] = [SAYFA.yan];
  for (const s of b.sutunlar) xs.push(xs.at(-1)! + (s.genislik / toplam) * GOVDE_G);
  const ET = 6.3, DG = 8.4, IC = 1.3;
  const parcalar: IzgaraParcasi[] = [];
  const parca = (h: number, baslikla: boolean, ciz: (k: Kalem, ust: number) => void) => { parcalar.push({ h, baslikla, ciz: (k, u) => { ciz(k, u); return u + h; } }); };
  const ara = b.aralik ?? (b.baslik ? 2.4 : 1.6);
  if (b.baslik) parca(ara + 5.2, true, (k, u) => {
    let x = SAYFA.yan;
    if (b.no) { k.kutu(x, u + ara, 4.4, 4.4, { zemin: MAVI }); k.metin(b.no, x + (4.4 - gen(y.kalin, b.no, 8)) / 2, u + ara + 0.75, 8, { yazi: y.kalin, renk: rgb(1, 1, 1) }); x += 6; }
    k.metin(b.baslik!, x, u + ara + 0.35, 10.2, { yazi: y.kalin });
    if (b.baslikEk) k.metin(b.baslikEk, SAYFA.yan + GOVDE_G - gen(y.normal, b.baslikEk, 7.8), u + ara + 1.1, 7.8, { renk: SOLUK });
  });
  else parca(ara, true, () => undefined);
  if (b.altBaslik) parca(3.5, true, (k, u) => { k.metin(b.altBaslik!, SAYFA.yan, u + 0.1, 7.4, { yazi: y.kalin, renk: SOLUK }); });
  const basliklar = b.sutunlar.map((s, i) => (s.baslik ? sar(s.baslik, y.kalin, 7.4, xs[i + 1]! - xs[i]! - 2 * IC) : []));
  const bh = Math.max(...basliklar.map((x) => x.length)) * pt2mm(7.4) * 1.2 + 1.8;
  if (basliklar.some((x) => x.length > 0)) parca(bh, true, (k, u) => {
    k.kutu(SAYFA.yan, u, GOVDE_G, bh, { zemin: DOLACAK_BASLIK, cerceve: TABLO_CIZGI });
    basliklar.forEach((l, i) => {
      if (i > 0) k.cizgi(xs[i]!, u, xs[i]!, u + bh, 0.15, TABLO_CIZGI);
      l.forEach((m, j) => { k.metin(m, b.sutunlar[i]!.hiza === 'orta' ? (xs[i]! + xs[i + 1]! - gen(y.kalin, m, 7.4)) / 2 : xs[i]! + IC, u + 0.9 + j * pt2mm(7.4) * 1.2, 7.4, { yazi: y.kalin, renk: MAVI }); });
    });
  });
  for (const satir of b.satirlar) {
    let i = 0;
    const hucreler = satir.map((ham) => {
      const h: IzgaraHucresi = typeof ham === 'string' ? { deger: ham } : ham;
      const x1 = xs[i]!; i += h.genis ?? 1;
      const x2 = xs[i]!;
      const yazi = h.kalin ?? (h.etiket !== undefined || h.ton === 'uygun' || h.ton === 'degil') ? y.kalin : y.normal;
      const sat = h.deger ? sar(h.deger, yazi, DG, x2 - x1 - 2 * IC) : [];
      return { h, x1, x2, yazi, sat, hiza: h.hiza ?? (h.etiket === undefined ? b.sutunlar[i - 1]?.hiza : undefined), yuk: (h.etiket === undefined ? 0 : pt2mm(ET) * 1.25) + Math.max(sat.length, h.kutular ? 1 : 0) * pt2mm(DG) * 1.2 };
    });
    const h = Math.max(b.enAz ?? 0, Math.max(...hucreler.map((x) => x.yuk)) + 1.2);
    const grup = b.boya ?? b.sutunlar.length;
    parca(h, false, (k, u) => {
      for (const c of hucreler) if (c.h.ton === 'degil') {
        const ilk = Math.floor(xs.indexOf(c.x1) / grup) * grup, x1 = xs[ilk]!;
        k.kutu(x1, u, xs[Math.min(ilk + grup, xs.length - 1)]! - x1, h, { zemin: DEGIL_ZEMIN });
      }
      for (const c of hucreler) {
        let uu = u + 0.6;
        if (c.h.etiket !== undefined) { k.metin(c.h.etiket, c.x1 + IC, uu, ET, { renk: SOLUK }); uu += pt2mm(ET) * 1.25; } else uu = u + (h - c.yuk) / 2;
        const renk = c.h.ton ? TON_RENGI[c.h.ton] : SIYAH;
        c.sat.forEach((m, j) => { k.metin(m, c.hiza === 'orta' ? (c.x1 + c.x2 - gen(c.yazi, m, DG)) / 2 : c.x1 + IC, uu + j * pt2mm(DG) * 1.2, DG, { yazi: c.yazi, renk }); });
        if (c.h.kutular) {
          let x = c.x1 + IC;
          for (const s of c.h.kutular) {
            k.kutu(x, uu + 0.1, 2.8, 2.8, { cerceve: MAVI, kalinlik: 0.25 });
            if (s.secili) { k.cizgi(x + 0.5, uu + 0.6, x + 2.3, uu + 2.4, 0.45, SIYAH); k.cizgi(x + 2.3, uu + 0.6, x + 0.5, uu + 2.4, 0.45, SIYAH); }
            k.metin(s.ad, x + 3.6, uu, DG, s.secili ? { yazi: y.kalin } : {});
            x += 3.6 + gen(s.secili ? y.kalin : y.normal, s.ad, DG) + 2.6;
          }
        }
        if (c.h.dip) k.metin(c.h.dip, c.x2 - IC - gen(y.normal, c.h.dip, ET), u + h - 0.8 - pt2mm(ET), ET, { renk: SOLUK });
        k.kutu(c.x1, u, c.x2 - c.x1, h, { cerceve: TABLO_CIZGI });
      }
    });
  }
  return parcalar;
}

// Kalem tablosu parçaları.
function sutunX(f: IzgaraliKagit): number[] {
  const toplam = f.sutunlar.reduce((t, s) => t + s.genislik, 0);
  const xs: number[] = [SAYFA.yan];
  for (const s of f.sutunlar) xs.push(xs.at(-1)! + (s.genislik / toplam) * GOVDE_G);
  return xs;
}
function hizali(k: Kalem, m: string, x1: number, x2: number, ust: number, boyut: number, hiza: KalemSutunu['hiza'], yazi: PDFFont, renk: RGB = SIYAH): void {
  const w = gen(yazi, m, boyut);
  const x = hiza === 'sag' ? x2 - 1.6 - w : hiza === 'orta' ? (x1 + x2 - w) / 2 : x1 + 1.6;
  k.metin(m, x, ust, boyut, { yazi, renk });
}
function tabloBasligi(k: Kalem, f: IzgaraliKagit, ust: number): number {
  const xs = sutunX(f);
  const satirlar = f.sutunlar.map((s, i) => sar(s.baslik, k.y.kalin, 8, xs[i + 1]! - xs[i]! - 2.4));
  const h = Math.max(...satirlar.map((s) => s.length)) * pt2mm(8) * 1.15 + 3.4;
  f.sutunlar.forEach((s, i) => {
    if (s.dolacak) k.kutu(xs[i]!, ust, xs[i + 1]! - xs[i]!, h, { zemin: DOLACAK_BASLIK });
    const sat = satirlar[i]!;
    const u = ust + (h - sat.length * pt2mm(8) * 1.15) / 2;
    sat.forEach((m, j) => { hizali(k, m, xs[i]!, xs[i + 1]!, u + j * pt2mm(8) * 1.15, 8, s.hiza, k.y.kalin, MAVI); });
  });
  k.cizgi(SAYFA.yan, ust, SAYFA.yan + GOVDE_G, ust, 0.4, MAVI);
  k.cizgi(SAYFA.yan, ust + h, SAYFA.yan + GOVDE_G, ust + h, 0.4, MAVI);
  return ust + h;
}
function kalemSatiri(k: Kalem, f: IzgaraliKagit, s: KalemSatiri, ust: number): number {
  const xs = sutunX(f);
  const y = k.y;
  const yuks = s.hucreler.map((h, i) => {
    const g = xs[i + 1]! - xs[i]! - 3.2;
    if (typeof h === 'string') return sar(h, s.kalin?.includes(i) ? y.kalin : y.normal, 9.6, g).length * pt2mm(9.6) * SATIR + (s.altlar?.[i] ? pt2mm(7) * SATIR : 0);
    return sar(h.ad, y.kalin, 8.8, g).length * pt2mm(8.8) * SATIR + (h.kod ? pt2mm(7.2) * SATIR : 0)
      + (h.ek ?? []).reduce((t, e) => t + sar(e, y.normal, 8, g).length * pt2mm(8) * SATIR + 0.7, 0);
  });
  const h = Math.max(7.6, Math.max(...yuks) + 2.2);
  f.sutunlar.forEach((c, i) => { if (c.dolacak) { k.kutu(xs[i]!, ust + 0.25, xs[i + 1]! - xs[i]!, h - 0.25, { zemin: DOLACAK_HUCRE }); k.cizgi(xs[i]!, ust, xs[i]!, ust + h, 0.15, TABLO_CIZGI); } });
  s.hucreler.forEach((hc, i) => {
    const x1 = xs[i]!, x2 = xs[i + 1]!, g = x2 - x1 - 3.2;
    let u = ust + 1.1;
    if (typeof hc === 'string') {
      const yz = s.kalin?.includes(i) ? y.kalin : y.normal;
      for (const m of sar(hc, yz, 9.6, g)) { hizali(k, m, x1, x2, u, 9.6, f.sutunlar[i]?.hiza, yz); u += pt2mm(9.6) * SATIR; }
      const alt = s.altlar?.[i];
      if (alt) hizali(k, alt, x1, x2, u, 7, f.sutunlar[i]?.hiza, y.normal, SOLUK);
      return;
    }
    for (const m of sar(hc.ad, y.kalin, 8.8, g)) { k.metin(m, x1 + 1.6, u, 8.8, { yazi: y.kalin }); u += pt2mm(8.8) * SATIR; }
    if (hc.kod) {
      // Kod eş aralıklı; yazı tipinde olmayan harf varsa (ğ, ş) düz yazı tipiyle basılır.
      const kume = harfKumesi(y.es);
      const es = [...hc.kod].every((c) => kume.has(c.codePointAt(0) ?? 0));
      k.metin(hc.kod, x1 + 1.6, u + 0.3, es ? 6.6 : 7.2, { yazi: es ? y.es : y.normal, renk: OLCU });
      u += pt2mm(7.2) * SATIR;
    }
    for (const e of hc.ek ?? []) { u += 0.7; for (const m of sar(e, y.normal, 8, g)) { k.metin(m, x1 + 1.6, u, 8); u += pt2mm(8) * SATIR; } }
  });
  k.cizgi(SAYFA.yan, ust + h, SAYFA.yan + GOVDE_G, ust + h, 0.15, TABLO_CIZGI);
  return ust + h;
}
// Uzun tutar (para birimi aynı hücredeyse) kendi sütunundan sola taşar; etiketler en uzun tutarın solunda, aynı hizada biter (4586).
function etiketSagi(k: Kalem, f: IzgaraliKagit): number {
  const xs = sutunX(f);
  const n = f.toplamEtiketSutunu;
  const sol = f.toplamlar.map((t) => (t.degerler[0] === undefined ? xs[n]! : xs[n + 1]! - 1.6 - gen(k.y.kalin, t.degerler[0], 9.6) - 1.4));
  return Math.min(xs[n]!, ...sol);
}
function toplamSatiri(k: Kalem, f: IzgaraliKagit, t: ToplamSatiri, ust: number, son: boolean): number {
  const xs = sutunX(f);
  const h = 7;
  const renk = t.vurgu ? MAVI : rgb(0x44 / 255, 0x44 / 255, 0x44 / 255);
  const n = f.toplamEtiketSutunu;
  hizali(k, t.etiket, xs[0]!, etiketSagi(k, f), ust + 1.2, 9.6, 'sag', k.y.kalin, renk);
  t.degerler.forEach((d, j) => {
    const i = n + j;
    if (f.sutunlar[i]?.dolacak) { k.kutu(xs[i]!, ust + 0.25, xs[i + 1]! - xs[i]!, h - 0.25, { zemin: DOLACAK_HUCRE }); k.cizgi(xs[i]!, ust, xs[i]!, ust + h, 0.15, TABLO_CIZGI); }
    hizali(k, d, xs[i]!, xs[i + 1]!, ust + 1.2, 9.6, j === 0 ? 'sag' : 'orta', k.y.kalin, renk);
  });
  k.cizgi(SAYFA.yan, ust + h, SAYFA.yan + GOVDE_G, ust + h, son ? 0.4 : 0.15, son ? MAVI : TABLO_CIZGI);
  return ust + h;
}

// Yerleşim: sayfa sayısı ilk geçişte ölçülür, ikinci geçişte "Sayfa n / N" ile çizilir.
function yerlestir(f: IzgaraliKagit, y: Yazilar, sayfaAc: () => Hedef | null, logo: PDFImage | null, toplam: number, kayit: CizimKaydi[] | null = null): number {
  let no = 0;
  let k!: Kalem;
  let u = 0;
  const sinir = ALT_BILGI_UST - 4;
  const yeni = (): void => {
    no++;
    k = new Kalem(sayfaAc(), y, no, kayit);
    ustBant(k, f, no, toplam, logo);
    altBilgi(k, f.bant);
    u = kunye(k, f, SAYFA.ust + BANT_SATIR * 4 + 4.5);
  };
  const olc = (ciz: (kk: Kalem, ust: number) => number, ust: number) => ciz(new Kalem(null, y), ust) - ust;
  const devam = (m: string) => { k.metin(m, SAYFA.yan + GOVDE_G - gen(y.normal, m, 7.6), u + 1.5, 7.6, { renk: SOLUK }); };
  yeni();
  for (const b of f.giris) u = blokCiz(k, b, u);
  // Kalem tablosu olmayan kâğıt (4581, şartname): yalnız bant, künye ve metin blokları.
  if (f.sutunlar.length > 0) {
    u = tabloBasligi(k, f, u + 1);
    f.satirlar.forEach((s) => {
      if (u + olc((kk, uu) => kalemSatiri(kk, f, s, uu), u) > sinir - 6) { devam('Devamı sonraki sayfada'); yeni(); u = tabloBasligi(k, f, u + 3); }
      u = kalemSatiri(k, f, s, u);
    });
    const toplamH = f.toplamlar.length * 7 + (f.tabloAlti ? 5 : 0);
    if (u + toplamH > sinir) { devam('Devamı sonraki sayfada'); yeni(); u = tabloBasligi(k, f, u + 3); }
    f.toplamlar.forEach((t, i) => { u = toplamSatiri(k, f, t, u, i === f.toplamlar.length - 1); });
    if (f.tabloAlti) u = blokCiz(k, { tur: 'not', metin: f.tabloAlti }, u);
  }
  // Alt bölüm blok blok yerleşir: sığmayan blok (ve ardındakiler) sonraki sayfaya geçer, sığanlar tablonun altında kalır.
  f.alt.forEach((b, i) => {
    let blok = b;
    if (b.tur === 'izgara') {
      const p = izgaraParcalari(k, b);
      const bas = p.filter((x) => x.baslikla), satirlar = p.filter((x) => !x.baslikla);
      const grup = f.alt.slice(i, i + 1 + f.alt.slice(i).findIndex((x) => x.tur !== 'izgara' || !x.birlikte));
      const ilkH = b.birlikte ? grup.reduce((t, x) => t + olc((kk, uu) => blokCiz(kk, x, uu), 0), 0) : bas.reduce((t, x) => t + x.h, 0) + (satirlar[0]?.h ?? 0);
      satirlar.forEach((x, j) => {
        const sigmaz = u + (j === 0 ? ilkH : x.h) > sinir;
        if (sigmaz || (j === 0 && b.arkaya && no === 1)) { devam('Devamı sonraki sayfada'); yeni(); }
        if (sigmaz || j === 0) bas.forEach((q) => { u = q.ciz(k, u); });
        u = x.ciz(k, u);
      });
      return;
    }
    if (u + olc((kk, uu) => blokCiz(kk, b, uu), u) > sinir) { devam(i === 0 ? f.devamAlt : 'Devamı sonraki sayfada'); yeni(); if (b.tur === 'paragraf' && b.devamBasligi) blok = { ...b, baslik: b.devamBasligi, aralik: 3 }; }
    u = blokCiz(k, blok, u);
  });
  return no;
}

// Bitişik harf (fi, tı gibi) kapalı: ölçülen genişlik çizilenle aynı kalsın. Yazı tipi alt kümesiz gömülür: Carlito alt kümeyle
// gömülünce harflerin çoğu çizilmiyor (denendi, 13.12); belge ~650 KB olur.
const BAGSIZ = { liga: false, clig: false, dlig: false, calt: false };
async function yaziTipleri(belge: PDFDocument, t: YaziTipleri | 'yerlesik'): Promise<Yazilar> {
  const es = await belge.embedFont(StandardFonts.Courier);
  if (t === 'yerlesik') return { normal: await belge.embedFont(StandardFonts.Helvetica), kalin: await belge.embedFont(StandardFonts.HelveticaBold), es };
  belge.registerFontkit(fontkit);
  return { normal: await belge.embedFont(t.normal, { subset: false, features: BAGSIZ }), kalin: await belge.embedFont(t.kalin, { subset: false, features: BAGSIZ }), es };
}
async function logoGom(belge: PDFDocument, l: BelgeLogosu | null): Promise<PDFImage | null> {
  if (!l) return null;
  try { return l.tur === 'png' ? await belge.embedPng(l.veri) : await belge.embedJpg(l.veri); } catch { return null; }
}

export async function satinAlmaFormPdf(f: IzgaraliKagit, t: YaziTipleri | 'yerlesik', kayit: CizimKaydi[] | null = null): Promise<Uint8Array> {
  const olcum = await PDFDocument.create();
  const toplam = yerlestir(f, await yaziTipleri(olcum, t), () => null, null, 0);
  const belge = await PDFDocument.create();
  belge.setTitle(f.belgeAdi);
  belge.setProducer('CORE MES');
  belge.setCreator('CORE MES');
  const y = await yaziTipleri(belge, t);
  const logo = await logoGom(belge, f.logo);
  yerlestir(f, y, () => pdfHedefi(belge.addPage([SAYFA.g * MM, SAYFA.h * MM])), logo, toplam, kayit);
  return belge.save({ useObjectStreams: false });
}

// Ekrandaki kâğıt: PDF'in aynı yerleşimi ve ölçümü (aynı yazı tipi), çizim yerine öğe listesi. Pencere bunu SVG olarak çizer.
export async function satinAlmaFormGorunumu(f: FormKagidi, t: YaziTipleri | 'yerlesik'): Promise<FormGorunumu> {
  const belge = await PDFDocument.create();
  const y = await yaziTipleri(belge, t);
  const toplam = yerlestir(f, y, () => null, null, 0);
  const logo = await logoGom(belge, f.logo);
  const sayfalar: GorunumOgesi[][] = [];
  yerlestir(f, y, () => { const l: GorunumOgesi[] = []; sayfalar.push(l); return gorunumHedefi(l); }, logo, toplam);
  return { sayfalar };
}
