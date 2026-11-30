import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

// Belge modelinden A4 dikey PDF: ekranların kendi kağıdını çizmemesi için tek parça. Metin seçilebilir kalır; Türkçe harfler için
// sabit TTF gömülür (uygulamanın değişken woff2 yazı tipleri PDF'te çizilmiyor). Sayı ve tarih biçimi çağıranın işidir.

export interface BelgeBilgisi { etiket: string; deger: string }
export interface BelgeSutunu { baslik: string; oran?: number; hiza?: 'sol' | 'sag' }
export type BelgeBolumu =
  | { tur: 'baslik'; metin: string }
  | { tur: 'paragraf'; metin: string }
  | { tur: 'liste'; satirlar: { etiket: string; deger: string; not?: string | null }[] }
  | { tur: 'tablo'; sutunlar: BelgeSutunu[]; satirlar: string[][]; toplamlar?: BelgeBilgisi[] };
export interface BelgeModeli {
  baslik: string;
  altBaslik?: string | null;
  bilgiler?: BelgeBilgisi[];
  bolumler: BelgeBolumu[];
  imzalar?: string[];
  altBilgi?: string | null;
}
export interface YaziTipleri { normal: Uint8Array | ArrayBuffer; kalin: Uint8Array | ArrayBuffer }

const A4: [number, number] = [595.28, 841.89];
const KENAR = 40;
const GENISLIK = A4[0] - 2 * KENAR;
const BOYUT = { baslik: 16, altBaslik: 10, bolum: 12, metin: 9.5, kucuk: 8 } as const;
const SATIR = 1.3;
const HUCRE = 4;
const MUREKKEP = rgb(0.1, 0.1, 0.12);
// Baskıda okunsun diye ikincil metin de koyu gridir.
const SOLUK = rgb(0.3, 0.32, 0.35);
const CIZGI = rgb(0.78, 0.8, 0.83);
const ZEMIN = rgb(0.94, 0.95, 0.96);

// Yazı tipinde olmayan harf PDF'i bozar; yerine soru işareti çizilir (örnek: ₺ "TL" diye yazılmalı).
function temizle(metin: string, yazi: PDFFont): string {
  const kume = new Set(yazi.getCharacterSet());
  return [...metin.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')].map((h) => (h === '\n' || kume.has(h.codePointAt(0) ?? 0) ? h : '?')).join('');
}

// Sözcük sözcük kaydırır; tek sözcük sığmazsa harf harf böler. Satır sonları korunur.
export function satirlaraBol(metin: string, yazi: PDFFont, boyut: number, genislik: number): string[] {
  const sonuc: string[] = [];
  for (const parca of temizle(metin, yazi).split('\n')) {
    let satir = '';
    for (const sozcuk of parca.split(' ')) {
      const aday = satir === '' ? sozcuk : `${satir} ${sozcuk}`;
      if (yazi.widthOfTextAtSize(aday, boyut) <= genislik) { satir = aday; continue; }
      if (satir !== '') sonuc.push(satir);
      satir = '';
      let kalan = sozcuk;
      while (yazi.widthOfTextAtSize(kalan, boyut) > genislik && kalan.length > 1) {
        let n = kalan.length - 1;
        while (n > 1 && yazi.widthOfTextAtSize(kalan.slice(0, n), boyut) > genislik) n -= 1;
        sonuc.push(kalan.slice(0, n));
        kalan = kalan.slice(n);
      }
      satir = kalan;
    }
    sonuc.push(satir);
  }
  return sonuc;
}

class Kagit {
  readonly belge: PDFDocument;
  readonly normal: PDFFont;
  readonly kalin: PDFFont;
  readonly sayfalar: PDFPage[] = [];
  sayfa: PDFPage;
  y = A4[1] - KENAR;
  constructor(belge: PDFDocument, normal: PDFFont, kalin: PDFFont) {
    this.belge = belge;
    this.normal = normal;
    this.kalin = kalin;
    this.sayfa = belge.addPage(A4);
    this.sayfalar.push(this.sayfa);
  }

  yeniSayfa(): void {
    this.sayfa = this.belge.addPage(A4);
    this.sayfalar.push(this.sayfa);
    this.y = A4[1] - KENAR;
  }
  // Altta sayfa numarası için yer bırakılır.
  yer(yukseklik: number): boolean {
    if (this.y - yukseklik >= KENAR + BOYUT.kucuk * 2) return false;
    this.yeniSayfa();
    return true;
  }
  yaz(metin: string, x: number, boyut: number, yazi: PDFFont = this.normal, renk = MUREKKEP): void {
    this.sayfa.drawText(metin, { x, y: this.y - boyut, size: boyut, font: yazi, color: renk });
  }
  // ek: son satırla aynı sayfada kalması gereken yükseklik (imza kutuları).
  paragraf(metin: string, boyut: number, yazi: PDFFont = this.normal, renk = MUREKKEP, x = KENAR, genislik = GENISLIK, ek = 0): void {
    const satirlar = satirlaraBol(metin, yazi, boyut, genislik);
    for (const [i, s] of satirlar.entries()) {
      this.yer(boyut * SATIR + (i === satirlar.length - 1 ? ek : 0));
      this.yaz(s, x, boyut, yazi, renk);
      this.y -= boyut * SATIR;
    }
  }
}

function bilgiIzgarasi(k: Kagit, bilgiler: readonly BelgeBilgisi[]): void {
  const sutun = GENISLIK / 2;
  const etiketG = sutun * 0.38;
  for (let i = 0; i < bilgiler.length; i += 2) {
    const ikili = bilgiler.slice(i, i + 2).map((b) => ({ etiket: satirlaraBol(b.etiket, k.normal, BOYUT.metin, etiketG - HUCRE), deger: satirlaraBol(b.deger, k.kalin, BOYUT.metin, sutun - etiketG - HUCRE * 2) }));
    const satir = Math.max(...ikili.map((b) => Math.max(b.etiket.length, b.deger.length))) * BOYUT.metin * SATIR;
    k.yer(satir);
    ikili.forEach((b, j) => {
      const x = KENAR + j * sutun;
      b.etiket.forEach((s, n) => k.sayfa.drawText(s, { x, y: k.y - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.normal, color: SOLUK }));
      b.deger.forEach((s, n) => k.sayfa.drawText(s, { x: x + etiketG, y: k.y - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.kalin, color: MUREKKEP }));
    });
    k.y -= satir + 2;
  }
}

function tablo(k: Kagit, b: Extract<BelgeBolumu, { tur: 'tablo' }>, ek = 0): void {
  const toplamOran = b.sutunlar.reduce((t, s) => t + (s.oran ?? 1), 0);
  const genislikler = b.sutunlar.map((s) => (GENISLIK * (s.oran ?? 1)) / toplamOran);
  const xler = genislikler.map((_, i) => KENAR + genislikler.slice(0, i).reduce((t, g) => t + g, 0));
  const satirCiz = (hucreler: readonly string[], yazi: PDFFont, zemin: boolean, sonaEk = 0): void => {
    const satirlar = hucreler.map((h, i) => satirlaraBol(h, yazi, BOYUT.metin, (genislikler[i] ?? 0) - HUCRE * 2));
    const yukseklik = Math.max(1, ...satirlar.map((s) => s.length)) * BOYUT.metin * SATIR + HUCRE * 2;
    if (k.yer(yukseklik + sonaEk) && !zemin) satirCiz(b.sutunlar.map((s) => s.baslik), k.kalin, true);
    if (zemin) k.sayfa.drawRectangle({ x: KENAR, y: k.y - yukseklik, width: GENISLIK, height: yukseklik, color: ZEMIN });
    satirlar.forEach((s, i) => s.forEach((metin, n) => {
      const sag = b.sutunlar[i]?.hiza === 'sag';
      const x = sag ? (xler[i] ?? 0) + (genislikler[i] ?? 0) - HUCRE - yazi.widthOfTextAtSize(metin, BOYUT.metin) : (xler[i] ?? 0) + HUCRE;
      k.sayfa.drawText(metin, { x, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: yazi, color: MUREKKEP });
    }));
    k.y -= yukseklik;
    k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + GENISLIK, y: k.y }, thickness: 0.5, color: CIZGI });
  };
  satirCiz(b.sutunlar.map((s) => s.baslik), k.kalin, true);
  const toplamlar = b.toplamlar ?? [];
  b.satirlar.forEach((s, i) => satirCiz(s, k.normal, false, i === b.satirlar.length - 1 && toplamlar.length === 0 ? ek : 0));
  toplamlar.forEach((t, i) => {
    k.yer(BOYUT.metin * SATIR + HUCRE + (i === toplamlar.length - 1 ? ek : 0));
    const deger = temizle(t.deger, k.kalin);
    k.sayfa.drawText(deger, { x: KENAR + GENISLIK - HUCRE - k.kalin.widthOfTextAtSize(deger, BOYUT.metin), y: k.y - HUCRE - BOYUT.metin, size: BOYUT.metin, font: k.kalin, color: MUREKKEP });
    const etiket = temizle(t.etiket, k.normal);
    k.sayfa.drawText(etiket, { x: KENAR + GENISLIK * 0.6, y: k.y - HUCRE - BOYUT.metin, size: BOYUT.metin, font: k.normal, color: SOLUK });
    k.y -= BOYUT.metin * SATIR + HUCRE;
  });
}

function liste(k: Kagit, b: Extract<BelgeBolumu, { tur: 'liste' }>, ek = 0): void {
  const etiketG = GENISLIK * 0.55;
  for (const [i, s] of b.satirlar.entries()) {
    const etiket = satirlaraBol(s.etiket, k.normal, BOYUT.metin, etiketG - HUCRE * 2);
    const deger = satirlaraBol(s.deger, k.kalin, BOYUT.metin, GENISLIK - etiketG - HUCRE);
    const not = s.not == null || s.not === '' ? [] : satirlaraBol(s.not, k.normal, BOYUT.kucuk, GENISLIK - etiketG - HUCRE);
    const yukseklik = Math.max(etiket.length, deger.length + not.length) * BOYUT.metin * SATIR + HUCRE * 2;
    k.yer(yukseklik + (i === b.satirlar.length - 1 ? ek : 0));
    etiket.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + HUCRE, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.normal, color: MUREKKEP }));
    deger.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + etiketG, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.kalin, color: MUREKKEP }));
    not.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + etiketG, y: k.y - HUCRE - BOYUT.metin - (deger.length + n) * BOYUT.metin * SATIR, size: BOYUT.kucuk, font: k.normal, color: SOLUK }));
    k.y -= yukseklik;
    k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + GENISLIK, y: k.y }, thickness: 0.5, color: CIZGI });
  }
}

const IMZA_YUKSEKLIGI = 60;
const IMZA_BOSLUGU = 12;
function imzalar(k: Kagit, adlar: readonly string[]): void {
  const yukseklik = IMZA_YUKSEKLIGI;
  k.y -= IMZA_BOSLUGU;
  k.yer(yukseklik);
  const g = (GENISLIK - (adlar.length - 1) * 16) / adlar.length;
  adlar.forEach((ad, i) => {
    const x = KENAR + i * (g + 16);
    k.sayfa.drawRectangle({ x, y: k.y - yukseklik, width: g, height: yukseklik, borderColor: CIZGI, borderWidth: 0.75 });
    k.sayfa.drawText(temizle(ad, k.kalin), { x: x + HUCRE, y: k.y - HUCRE - BOYUT.metin, size: BOYUT.metin, font: k.kalin, color: MUREKKEP });
  });
  k.y -= yukseklik;
}

// 'yerlesik': pdf-lib'in Helvetica'sı; ğ, ş, ı, İ gibi harfler '?' olur. Yalnız dizgi ölçümü (test) içindir; belge gömülü TTF ile basılır.
export async function belgePdf(model: BelgeModeli, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  const tipler = yaziTipleri ?? await (await import('./yazi-tipi.ts')).yaziTipleriniYukle();
  const belge = await PDFDocument.create();
  belge.registerFontkit(fontkit);
  belge.setTitle(model.baslik);
  belge.setProducer('CORE MES');
  belge.setCreator('CORE MES');
  const normal = tipler === 'yerlesik' ? await belge.embedFont(StandardFonts.Helvetica) : await belge.embedFont(tipler.normal, { subset: true });
  const kalin = tipler === 'yerlesik' ? await belge.embedFont(StandardFonts.HelveticaBold) : await belge.embedFont(tipler.kalin, { subset: true });
  const k = new Kagit(belge, normal, kalin);

  k.paragraf(model.baslik, BOYUT.baslik, kalin);
  if (model.altBaslik) k.paragraf(model.altBaslik, BOYUT.altBaslik, normal, SOLUK);
  k.y -= 6;
  k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + GENISLIK, y: k.y }, thickness: 1, color: MUREKKEP });
  k.y -= 8;
  if (model.bilgiler && model.bilgiler.length > 0) { bilgiIzgarasi(k, model.bilgiler); k.y -= 6; }
  // İmza kutuları son içerik satırıyla aynı sayfada kalır; sayfaya tek başına düşmez.
  const imzaEki = model.imzalar && model.imzalar.length > 0 ? IMZA_YUKSEKLIGI + IMZA_BOSLUGU : 0;
  for (const [i, b] of model.bolumler.entries()) {
    const ek = i === model.bolumler.length - 1 ? imzaEki : 0;
    if (b.tur === 'baslik') {
      k.y -= 8;
      k.yer(BOYUT.bolum * SATIR * 3);
      k.paragraf(b.metin, BOYUT.bolum, kalin);
      k.y -= 2;
    } else if (b.tur === 'paragraf') {
      k.paragraf(b.metin, BOYUT.metin, k.normal, MUREKKEP, KENAR, GENISLIK, ek + 4);
      k.y -= 4;
    } else if (b.tur === 'liste') liste(k, b, ek);
    else tablo(k, b, ek);
  }
  if (model.imzalar && model.imzalar.length > 0) imzalar(k, model.imzalar);

  const toplam = k.sayfalar.length;
  k.sayfalar.forEach((s, i) => {
    const sag = `Sayfa ${String(i + 1)} / ${String(toplam)}`;
    s.drawText(sag, { x: A4[0] - KENAR - normal.widthOfTextAtSize(sag, BOYUT.kucuk), y: KENAR - BOYUT.kucuk, size: BOYUT.kucuk, font: normal, color: SOLUK });
    if (model.altBilgi) s.drawText(temizle(model.altBilgi, normal).replace(/\n/g, ' '), { x: KENAR, y: KENAR - BOYUT.kucuk, size: BOYUT.kucuk, font: normal, color: SOLUK });
  });
  return belge.save({ useObjectStreams: false });
}

// Dosya adı Windows'ta geçersiz harflerden arındırılır.
export const pdfDosyaAdi = (ad: string): string => `${ad.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 150)}.pdf`;

export function pdfIndir(veri: Uint8Array, dosyaAdi: string): void {
  const adres = URL.createObjectURL(new Blob([veri as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = adres;
  a.download = dosyaAdi.endsWith('.pdf') ? dosyaAdi : pdfDosyaAdi(dosyaAdi);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(adres), 0);
}
