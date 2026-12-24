import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type PDFRef } from 'pdf-lib';

// Belge modelinden A4 PDF (dikey ya da yatay): ekranların ve sunucunun kendi kağıdını çizmemesi için tek parça (4425: sunucu da
// e-postaya eklenen belgeyi buradan üretir; DOM ve ağ yok, yazı tipini çağıran verir). Metin seçilebilir kalır; Türkçe harfler için
// sabit TTF gömülür (uygulamanın değişken woff2 yazı tipleri PDF'te çizilmiyor). Sayı ve tarih biçimi çağıranın işidir.

export interface BelgeBilgisi { etiket: string; deger: string }
export interface BelgeSutunu { baslik: string; oran?: number; hiza?: 'sol' | 'sag' }
export type BelgeBolumu =
  | { tur: 'baslik'; metin: string }
  | { tur: 'paragraf'; metin: string }
  | { tur: 'liste'; satirlar: { etiket: string; deger: string; not?: string | null }[] }
  | { tur: 'tablo'; sutunlar: BelgeSutunu[]; satirlar: string[][]; toplamlar?: BelgeBilgisi[] }
  // Birleşik hücreli kâğıt tablosu: satırlardaki her hücre kendi satır (s) ve sütununu (k) söyler; paylar sütun genişliğinin oranıdır.
  | { tur: 'izgara'; paylar: number[]; satirlar: IzgaraPdfHucresi[][] }
  // Yan yana küçük resimler, altında adıyla. `resim` null ise (çağıran okuyamadı) yerinde "Resim okunamadı" yazar.
  | { tur: 'resimler'; resimler: { ad: string; resim: BelgeLogosu | null }[] };
export interface IzgaraPdfHucresi { s: number; k: number; ss: number; ks: number; metin: string; kalin: boolean }
// Kâğıt başlığı (4016-4, şirket formları): her sayfanın üstünde logo, belge adı ve kimlik tablosu; son satır sayfa numarasıdır.
// Logo yalnız PNG ya da JPEG gömülür; başka biçim çağıranda dönüştürülür ya da null verilir (yerine boş kutu çizilir).
export interface BelgeLogosu { tur: 'png' | 'jpg'; veri: Uint8Array | ArrayBuffer }
export interface KagitBasligi { logo: BelgeLogosu | null; ad: string; kimlik: BelgeBilgisi[] }
export interface BelgeModeli {
  baslik: string;
  yon?: 'dikey' | 'yatay';
  // Yoksa A4.
  kagit?: 'A4' | 'A3' | undefined;
  // Verilirse büyük başlık yerine her sayfada bu tablo çizilir; `baslik` belge adı (PDF bilgisi) olarak kalır.
  kagitBasligi?: KagitBasligi | null;
  altBaslik?: string | null;
  bilgiler?: BelgeBilgisi[];
  bolumler: BelgeBolumu[];
  imzalar?: string[];
  altBilgi?: string | null;
}
export interface YaziTipleri { normal: Uint8Array | ArrayBuffer; kalin: Uint8Array | ArrayBuffer }

const A4: [number, number] = [595.28, 841.89];
const A3: [number, number] = [841.89, 1190.55];
const KENAR = 40;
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
  readonly boyut: [number, number];
  // Kenar boşlukları dışındaki yazı genişliği.
  readonly g: number;
  // Her sayfanın üstünde kâğıt başlığına ayrılan yükseklik (başlık yoksa 0).
  readonly ust: number;
  readonly sayfalar: PDFPage[] = [];
  sayfa: PDFPage;
  y: number;
  constructor(belge: PDFDocument, normal: PDFFont, kalin: PDFFont, boyut: [number, number] = A4, ust = 0) {
    this.belge = belge;
    this.normal = normal;
    this.kalin = kalin;
    this.boyut = boyut;
    this.g = boyut[0] - 2 * KENAR;
    this.ust = ust;
    this.sayfa = belge.addPage(boyut);
    this.sayfalar.push(this.sayfa);
    this.y = boyut[1] - KENAR - ust;
  }

  // Bölümlü belgede devam sayfasının üstüne bölüm adı yazılır ("<ad> (devam)"); okur hangi bölümde olduğunu kaybetmez.
  devamBasligi: string | null = null;
  yeniSayfa(): void {
    this.sayfa = this.belge.addPage(this.boyut);
    this.sayfalar.push(this.sayfa);
    this.y = this.boyut[1] - KENAR - this.ust;
    if (this.devamBasligi !== null) {
      const m = satirlaraBol(`${this.devamBasligi} (devam)`, this.kalin, BOYUT.altBaslik, this.g)[0] ?? '';
      this.yaz(m, KENAR, BOYUT.altBaslik, this.kalin, SOLUK);
      this.y -= BOYUT.altBaslik * SATIR + 4;
    }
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
  paragraf(metin: string, boyut: number, yazi: PDFFont = this.normal, renk = MUREKKEP, x = KENAR, genislik = this.g, ek = 0): void {
    const satirlar = satirlaraBol(metin, yazi, boyut, genislik);
    for (const [i, s] of satirlar.entries()) {
      this.yer(boyut * SATIR + (i === satirlar.length - 1 ? ek : 0));
      this.yaz(s, x, boyut, yazi, renk);
      this.y -= boyut * SATIR;
    }
  }
}

function bilgiIzgarasi(k: Kagit, bilgiler: readonly BelgeBilgisi[]): void {
  const sutun = k.g / 2;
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
  const genislikler = b.sutunlar.map((s) => (k.g * (s.oran ?? 1)) / toplamOran);
  const xler = genislikler.map((_, i) => KENAR + genislikler.slice(0, i).reduce((t, g) => t + g, 0));
  const satirCiz = (hucreler: readonly string[], yazi: PDFFont, zemin: boolean, sonaEk = 0): void => {
    const satirlar = hucreler.map((h, i) => satirlaraBol(h, yazi, BOYUT.metin, (genislikler[i] ?? 0) - HUCRE * 2));
    const yukseklik = Math.max(1, ...satirlar.map((s) => s.length)) * BOYUT.metin * SATIR + HUCRE * 2;
    if (k.yer(yukseklik + sonaEk) && !zemin) satirCiz(b.sutunlar.map((s) => s.baslik), k.kalin, true);
    if (zemin) k.sayfa.drawRectangle({ x: KENAR, y: k.y - yukseklik, width: k.g, height: yukseklik, color: ZEMIN });
    satirlar.forEach((s, i) => s.forEach((metin, n) => {
      const sag = b.sutunlar[i]?.hiza === 'sag';
      const x = sag ? (xler[i] ?? 0) + (genislikler[i] ?? 0) - HUCRE - yazi.widthOfTextAtSize(metin, BOYUT.metin) : (xler[i] ?? 0) + HUCRE;
      k.sayfa.drawText(metin, { x, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: yazi, color: MUREKKEP });
    }));
    k.y -= yukseklik;
    k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + k.g, y: k.y }, thickness: 0.5, color: CIZGI });
  };
  satirCiz(b.sutunlar.map((s) => s.baslik), k.kalin, true);
  const toplamlar = b.toplamlar ?? [];
  b.satirlar.forEach((s, i) => satirCiz(s, k.normal, false, i === b.satirlar.length - 1 && toplamlar.length === 0 ? ek : 0));
  toplamlar.forEach((t, i) => {
    k.yer(BOYUT.metin * SATIR + HUCRE + (i === toplamlar.length - 1 ? ek : 0));
    const deger = temizle(t.deger, k.kalin);
    k.sayfa.drawText(deger, { x: KENAR + k.g - HUCRE - k.kalin.widthOfTextAtSize(deger, BOYUT.metin), y: k.y - HUCRE - BOYUT.metin, size: BOYUT.metin, font: k.kalin, color: MUREKKEP });
    const etiket = temizle(t.etiket, k.normal);
    k.sayfa.drawText(etiket, { x: KENAR + k.g * 0.6, y: k.y - HUCRE - BOYUT.metin, size: BOYUT.metin, font: k.normal, color: SOLUK });
    k.y -= BOYUT.metin * SATIR + HUCRE;
  });
}

function liste(k: Kagit, b: Extract<BelgeBolumu, { tur: 'liste' }>, ek = 0): void {
  const etiketG = k.g * 0.55;
  for (const [i, s] of b.satirlar.entries()) {
    const etiket = satirlaraBol(s.etiket, k.normal, BOYUT.metin, etiketG - HUCRE * 2);
    const deger = satirlaraBol(s.deger, k.kalin, BOYUT.metin, k.g - etiketG - HUCRE);
    const not = s.not == null || s.not === '' ? [] : satirlaraBol(s.not, k.normal, BOYUT.kucuk, k.g - etiketG - HUCRE);
    const yukseklik = Math.max(etiket.length, deger.length + not.length) * BOYUT.metin * SATIR + HUCRE * 2;
    k.yer(yukseklik + (i === b.satirlar.length - 1 ? ek : 0));
    etiket.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + HUCRE, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.normal, color: MUREKKEP }));
    deger.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + etiketG, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: k.kalin, color: MUREKKEP }));
    not.forEach((m, n) => k.sayfa.drawText(m, { x: KENAR + etiketG, y: k.y - HUCRE - BOYUT.metin - (deger.length + n) * BOYUT.metin * SATIR, size: BOYUT.kucuk, font: k.normal, color: SOLUK }));
    k.y -= yukseklik;
    k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + k.g, y: k.y }, thickness: 0.5, color: CIZGI });
  }
}

// Izgara küçük yazıyla çizilir. Satır ortadan kesilmez; dikey birleşen satırlar bir sayfaya sığıyorsa birlikte kalır. Sayfadan uzun
// birleşik hücre sayfa sonunda bölünür, yazısı ilk parçadan başlayıp sığmayan satırları sonrakinde sürer.
const IZGARA_YAZI = 7.5;
const IZGARA_BOSLUK = 2.5;
const IZGARA_SATIR = 15;
function izgara(k: Kagit, b: Extract<BelgeBolumu, { tur: 'izgara' }>, ek = 0): void {
  const toplam = b.paylar.reduce((t, p) => t + p, 0);
  const x = [KENAR];
  for (const p of b.paylar) x.push((x.at(-1) ?? KENAR) + (k.g * p) / toplam);
  const satirBoyu = IZGARA_YAZI * SATIR;
  const hucreler = b.satirlar.flat().map((h) => ({
    ...h, yazi: h.kalin ? k.kalin : k.normal, x: x[h.k] ?? KENAR, g: (x[h.k + h.ks] ?? 0) - (x[h.k] ?? 0),
    satirlar: h.metin === '' ? [] : satirlaraBol(h.metin, h.kalin ? k.kalin : k.normal, IZGARA_YAZI, (x[h.k + h.ks] ?? 0) - (x[h.k] ?? 0) - IZGARA_BOSLUK * 2),
  }));
  const boy = b.satirlar.map(() => IZGARA_SATIR);
  const sayfaBoyu = k.boyut[1] - 2 * KENAR - k.ust - 20;
  // Önce tek satırlık hücreler, sonra birleşikler: birleşiğin yazısı satırlarına sığmazsa son satırı uzar.
  for (const h of hucreler.toSorted((a, c) => a.ss - c.ss)) {
    const gereken = h.satirlar.length * satirBoyu + IZGARA_BOSLUK * 2;
    const eldeki = boy.slice(h.s, h.s + h.ss).reduce((t, y) => t + y, 0);
    const son = h.s + h.ss - 1;
    if (gereken > eldeki) boy[son] = Math.min(sayfaBoyu, (boy[son] ?? 0) + gereken - eldeki);
  }
  // Kümeler: dikey birleşmeyle bağlı satırlar.
  const bagli = b.satirlar.map(() => false);
  for (const h of hucreler) for (let s = h.s + 1; s < h.s + h.ss; s += 1) bagli[s] = true;
  const parcalar: { sayfa: PDFPage; ust: number; alt: number }[] = [];
  for (let s = 0; s < boy.length; s += 1) {
    let kume = boy[s] ?? 0;
    if (bagli[s] !== true) for (let n = s + 1; bagli[n] === true; n += 1) kume += boy[n] ?? 0;
    const son = s === boy.length - 1 ? ek : 0;
    k.yer((bagli[s] !== true && kume <= sayfaBoyu ? kume : (boy[s] ?? 0)) + son);
    parcalar.push({ sayfa: k.sayfa, ust: k.y, alt: k.y - (boy[s] ?? 0) });
    k.y -= boy[s] ?? 0;
  }
  for (const h of hucreler) {
    let yazilan = 0;
    for (let s = h.s; s < h.s + h.ss; s += 1) {
      const ilk = parcalar[s];
      if (ilk === undefined) break;
      while (s + 1 < h.s + h.ss && parcalar[s + 1]?.sayfa === ilk.sayfa) s += 1;
      const alt = parcalar[s]?.alt ?? ilk.alt;
      ilk.sayfa.drawRectangle({ x: h.x, y: alt, width: h.g, height: ilk.ust - alt, borderColor: CIZGI, borderWidth: 0.5, ...(h.kalin ? { color: ZEMIN } : {}) });
      const sigan = Math.max(1, Math.floor((ilk.ust - alt - IZGARA_BOSLUK * 2 + 0.01) / satirBoyu));
      h.satirlar.slice(yazilan, yazilan + sigan).forEach((m, n) => {
        ilk.sayfa.drawText(m, { x: h.x + IZGARA_BOSLUK, y: ilk.ust - IZGARA_BOSLUK - IZGARA_YAZI - n * satirBoyu, size: IZGARA_YAZI, font: h.yazi, color: MUREKKEP });
      });
      yazilan += sigan;
    }
  }
}

// Resimler dikey kâğıtta üç, yatayda dört sütundur; satır sayfaya sığmazsa bütün olarak sonraki sayfaya geçer.
const RESIM_KUTUSU = { h: 120, bosluk: 8, adSatiri: 2 } as const;
type GomuluResimler = ReadonlyMap<BelgeLogosu, PDFImage | null>;
function resimler(k: Kagit, b: Extract<BelgeBolumu, { tur: 'resimler' }>, gomulu: GomuluResimler, ek = 0): void {
  const sutun = k.boyut[0] > k.boyut[1] ? 4 : 3;
  const g = (k.g - (sutun - 1) * RESIM_KUTUSU.bosluk) / sutun;
  const satirBoyu = RESIM_KUTUSU.h + RESIM_KUTUSU.adSatiri * BOYUT.kucuk * SATIR + HUCRE;
  for (let i = 0; i < b.resimler.length; i += sutun) {
    k.yer(satirBoyu + HUCRE + (i + sutun >= b.resimler.length ? ek : 0));
    k.y -= HUCRE;
    b.resimler.slice(i, i + sutun).forEach((r, j) => {
      const x = KENAR + j * (g + RESIM_KUTUSU.bosluk);
      const resim = r.resim === null ? null : (gomulu.get(r.resim) ?? null);
      k.sayfa.drawRectangle({ x, y: k.y - RESIM_KUTUSU.h, width: g, height: RESIM_KUTUSU.h, borderColor: CIZGI, borderWidth: 0.5 });
      if (resim === null) k.sayfa.drawText(temizle('Resim okunamadı', k.normal), { x: x + HUCRE, y: k.y - RESIM_KUTUSU.h / 2, size: BOYUT.kucuk, font: k.normal, color: SOLUK });
      else {
        const olcek = Math.min((g - HUCRE) / resim.width, (RESIM_KUTUSU.h - HUCRE) / resim.height);
        const [w, h] = [resim.width * olcek, resim.height * olcek];
        k.sayfa.drawImage(resim, { x: x + (g - w) / 2, y: k.y - (RESIM_KUTUSU.h + h) / 2, width: w, height: h });
      }
      satirlaraBol(r.ad, k.normal, BOYUT.kucuk, g).slice(0, RESIM_KUTUSU.adSatiri).forEach((m, n) => {
        k.sayfa.drawText(m, { x, y: k.y - RESIM_KUTUSU.h - BOYUT.kucuk * (1 + n * SATIR) - 2, size: BOYUT.kucuk, font: k.normal, color: SOLUK });
      });
    });
    k.y -= satirBoyu;
  }
}

const IMZA_YUKSEKLIGI = 60;
const IMZA_BOSLUGU = 12;
function imzalar(k: Kagit, adlar: readonly string[]): void {
  const yukseklik = IMZA_YUKSEKLIGI;
  k.y -= IMZA_BOSLUGU;
  k.yer(yukseklik);
  const g = (k.g - (adlar.length - 1) * 16) / adlar.length;
  adlar.forEach((ad, i) => {
    const x = KENAR + i * (g + 16);
    k.sayfa.drawRectangle({ x, y: k.y - yukseklik, width: g, height: yukseklik, borderColor: CIZGI, borderWidth: 0.75 });
    // İlk satır kutunun adı (kalın), sonrakiler doldurulmuş imza bilgisi (ad, tarih).
    satirlaraBol(ad, k.kalin, BOYUT.metin, g - HUCRE * 2).slice(0, 3).forEach((m, n) => {
      k.sayfa.drawText(m, { x: x + HUCRE, y: k.y - HUCRE - BOYUT.metin - n * BOYUT.metin * SATIR, size: BOYUT.metin, font: n === 0 ? k.kalin : k.normal, color: MUREKKEP });
    });
  });
  k.y -= yukseklik;
}

// Kâğıt başlığı üç sütundur: logo, belge adı, kimlik tablosu (etiket ve değer). Yükseklik en uzun sütundan.
const BASLIK_ORAN = { logo: 0.2, ad: 0.48, kimlik: 0.32 } as const;
const BASLIK_SATIR = BOYUT.kucuk * SATIR + HUCRE;
const BASLIK_AD = 13;
function kagitBasligiYuksekligi(b: KagitBasligi, kalin: PDFFont, g: number): number {
  const ad = satirlaraBol(b.ad, kalin, BASLIK_AD, g * BASLIK_ORAN.ad - HUCRE * 4).length * BASLIK_AD * SATIR + HUCRE * 4;
  // Kimliğin sonuna sayfa satırı eklenir.
  return Math.max(ad, (b.kimlik.length + 1) * BASLIK_SATIR, 48);
}

async function logoGom(belge: PDFDocument, logo: BelgeLogosu): Promise<PDFImage | null> {
  try {
    return logo.tur === 'png' ? await belge.embedPng(logo.veri) : await belge.embedJpg(logo.veri);
  } catch {
    // Bozuk resim belgeyi düşürmez: yerine boş logo kutusu çizilir.
    return null;
  }
}

async function resimleriGom(belge: PDFDocument, bolumler: readonly BelgeBolumu[]): Promise<GomuluResimler> {
  const gomulu = new Map<BelgeLogosu, PDFImage | null>();
  for (const b of bolumler) if (b.tur === 'resimler') for (const { resim } of b.resimler) if (resim !== null) gomulu.set(resim, await logoGom(belge, resim));
  return gomulu;
}

function kagitBasligiCiz(k: Kagit, s: PDFPage, b: KagitBasligi, logo: PDFImage | null, sayfaMetni: string): void {
  const h = k.ust - 10;
  const ust = k.boyut[1] - KENAR;
  const gLogo = k.g * BASLIK_ORAN.logo;
  const gAd = k.g * BASLIK_ORAN.ad;
  const gKimlik = k.g * BASLIK_ORAN.kimlik;
  const xAd = KENAR + gLogo;
  const xKimlik = xAd + gAd;
  const cizgi = { borderColor: MUREKKEP, borderWidth: 0.75 } as const;
  s.drawRectangle({ x: KENAR, y: ust - h, width: gLogo, height: h, ...cizgi });
  s.drawRectangle({ x: xAd, y: ust - h, width: gAd, height: h, ...cizgi });
  s.drawRectangle({ x: xKimlik, y: ust - h, width: gKimlik, height: h, ...cizgi });
  if (logo === null) {
    const bos = 'Logo';
    s.drawText(bos, { x: KENAR + (gLogo - k.normal.widthOfTextAtSize(bos, BOYUT.kucuk)) / 2, y: ust - h / 2 - BOYUT.kucuk / 2, size: BOYUT.kucuk, font: k.normal, color: SOLUK });
  } else {
    const olcek = Math.min((gLogo - HUCRE * 2) / logo.width, (h - HUCRE * 2) / logo.height);
    const w = logo.width * olcek;
    const lh = logo.height * olcek;
    s.drawImage(logo, { x: KENAR + (gLogo - w) / 2, y: ust - h + (h - lh) / 2, width: w, height: lh });
  }
  const adSatirlari = satirlaraBol(b.ad, k.kalin, BASLIK_AD, gAd - HUCRE * 4);
  const adY = ust - (h - adSatirlari.length * BASLIK_AD * SATIR) / 2;
  adSatirlari.forEach((m, n) => {
    s.drawText(m, { x: xAd + (gAd - k.kalin.widthOfTextAtSize(m, BASLIK_AD)) / 2, y: adY - BASLIK_AD - n * BASLIK_AD * SATIR, size: BASLIK_AD, font: k.kalin, color: MUREKKEP });
  });
  const satirlar = [...b.kimlik, { etiket: 'Sayfa', deger: sayfaMetni.replace(/^Sayfa /, '') }];
  const satirH = h / satirlar.length;
  const gEtiket = gKimlik * 0.45;
  satirlar.forEach((r, i) => {
    const y = ust - i * satirH;
    if (i > 0) s.drawLine({ start: { x: xKimlik, y }, end: { x: xKimlik + gKimlik, y }, thickness: 0.5, color: CIZGI });
    const metinY = y - (satirH + BOYUT.kucuk) / 2 + 1;
    const etiket = satirlaraBol(r.etiket, k.normal, BOYUT.kucuk, gEtiket - HUCRE * 2)[0] ?? '';
    const deger = satirlaraBol(r.deger, k.kalin, BOYUT.kucuk, gKimlik - gEtiket - HUCRE * 2)[0] ?? '';
    s.drawText(etiket, { x: xKimlik + HUCRE, y: metinY, size: BOYUT.kucuk, font: k.normal, color: SOLUK });
    s.drawText(deger, { x: xKimlik + gEtiket, y: metinY, size: BOYUT.kucuk, font: k.kalin, color: MUREKKEP });
  });
}

// Yazı tipini çağıran verir: tarayıcı uygulamayla gelen dosyayı indirir (`istemci/src/ortak/pdf`), sunucu diskten okur.
async function yaziTipleriniGom(belge: PDFDocument, tipler: YaziTipleri | 'yerlesik'): Promise<{ normal: PDFFont; kalin: PDFFont }> {
  belge.registerFontkit(fontkit);
  const normal = tipler === 'yerlesik' ? await belge.embedFont(StandardFonts.Helvetica) : await belge.embedFont(tipler.normal, { subset: true });
  const kalin = tipler === 'yerlesik' ? await belge.embedFont(StandardFonts.HelveticaBold) : await belge.embedFont(tipler.kalin, { subset: true });
  return { normal, kalin };
}

function yeniBelge(baslik: string): Promise<PDFDocument> {
  return PDFDocument.create().then((belge) => {
    belge.setTitle(baslik);
    belge.setProducer('CORE MES');
    belge.setCreator('CORE MES');
    return belge;
  });
}

// Modelin gövdesini yeni sayfalardan başlayarak çizer; kâğıt başlığı ve sayfa numarası sonra, bütün sayfalar bilinince çizilir.
function govdeCiz(belge: PDFDocument, normal: PDFFont, kalin: PDFFont, model: BelgeModeli, gomulu: GomuluResimler, kagitBasligi: KagitBasligi | null, baslikCiz: boolean, bolumlu = false): Kagit {
  const [en, boy] = model.kagit === 'A3' ? A3 : A4;
  const boyut: [number, number] = model.yon === 'yatay' ? [boy, en] : [en, boy];
  const ust = kagitBasligi ? kagitBasligiYuksekligi(kagitBasligi, kalin, boyut[0] - 2 * KENAR) + 10 : 0;
  const k = new Kagit(belge, normal, kalin, boyut, ust);
  if (bolumlu) k.devamBasligi = model.baslik;

  if (baslikCiz) k.paragraf(model.baslik, BOYUT.baslik, kalin);
  if (model.altBaslik) k.paragraf(model.altBaslik, BOYUT.altBaslik, normal, SOLUK);
  if (baslikCiz) {
    k.y -= 6;
    k.sayfa.drawLine({ start: { x: KENAR, y: k.y }, end: { x: KENAR + k.g, y: k.y }, thickness: 1, color: MUREKKEP });
  }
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
      k.paragraf(b.metin, BOYUT.metin, k.normal, MUREKKEP, KENAR, k.g, ek + 4);
      k.y -= 4;
    } else if (b.tur === 'liste') liste(k, b, ek);
    else if (b.tur === 'izgara') izgara(k, b, ek);
    else if (b.tur === 'resimler') resimler(k, b, gomulu, ek);
    else tablo(k, b, ek);
  }
  if (model.imzalar && model.imzalar.length > 0) imzalar(k, model.imzalar);
  return k;
}

interface Damga { kagit: Kagit | null; kagitBasligi: KagitBasligi | null }

// Dış PDF sayfası döndürülmüş (/Rotate) ya da MediaBox'ı sıfırdan başlamayan olabilir (taranmış, tedarikçi belgesi). Yazı okurun gördüğü
// sayfaya göre konur: görünen (sol alt kökenli) nokta kullanıcı uzayına çevrilir, yazı sayfanın dönüşü kadar döndürülür.
interface Gorunum { g: number; h: number; aci: number; yer: (vx: number, vy: number) => { x: number; y: number } }
function gorunum(s: PDFPage): Gorunum {
  const { x, y, width: w, height: h } = s.getMediaBox();
  const aci = ((s.getRotation().angle % 360) + 360) % 360;
  if (aci === 90) return { g: h, h: w, aci, yer: (vx, vy) => ({ x: x + w - vy, y: y + vx }) };
  if (aci === 180) return { g: w, h, aci, yer: (vx, vy) => ({ x: x + w - vx, y: y + h - vy }) };
  if (aci === 270) return { g: h, h: w, aci, yer: (vx, vy) => ({ x: x + vy, y: y + h - vx }) };
  return { g: w, h, aci: 0, yer: (vx, vy) => ({ x: x + vx, y: y + vy }) };
}

// Bütün sayfalar çizildikten sonra: kâğıt başlığı, "Sayfa n / N", alt bilgi ve filigran. Dış PDF sayfasına (kagit null) yalnız numara ve filigran.
function damgala(sayfalar: readonly { sayfa: PDFPage; damga: Damga }[], normal: PDFFont, logo: PDFImage | null, altBilgi: string | null, filigran: string | null): void {
  const toplam = sayfalar.length;
  sayfalar.forEach(({ sayfa: s, damga }, i) => {
    const sag = `Sayfa ${String(i + 1)} / ${String(toplam)}`;
    const k = damga.kagit;
    if (k && damga.kagitBasligi) kagitBasligiCiz(k, s, damga.kagitBasligi, logo, sag);
    const v = gorunum(s);
    const yazi = (metin: string, vx: number, vy: number, boy: number, ek: { renk?: typeof SOLUK; saydam?: number; aci?: number } = {}) => {
      s.drawText(metin, { ...v.yer(vx, vy), size: boy, font: normal, color: ek.renk ?? SOLUK, opacity: ek.saydam ?? 1, rotate: degrees(v.aci + (ek.aci ?? 0)) });
    };
    yazi(sag, v.g - KENAR - normal.widthOfTextAtSize(sag, BOYUT.kucuk), KENAR - BOYUT.kucuk, BOYUT.kucuk);
    if (k && altBilgi) yazi(temizle(altBilgi, normal).replace(/\n/g, ' '), KENAR, KENAR - BOYUT.kucuk, BOYUT.kucuk);
    if (filigran) {
      const boy = Math.min(v.g, v.h) / 8;
      const metin = temizle(filigran, normal);
      const g = normal.widthOfTextAtSize(metin, boy);
      const aci = Math.atan2(v.h, v.g);
      yazi(metin, v.g / 2 - (g / 2) * Math.cos(aci), v.h / 2 - (g / 2) * Math.sin(aci), boy, { saydam: 0.18, aci: (aci * 180) / Math.PI });
    }
  });
}

// 'yerlesik': pdf-lib'in Helvetica'sı; ğ, ş, ı, İ gibi harfler '?' olur. Yalnız dizgi ölçümü (test) içindir; belge gömülü TTF ile basılır.
export async function belgePdf(model: BelgeModeli, yaziTipleri: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  const belge = await yeniBelge(model.baslik);
  const { normal, kalin } = await yaziTipleriniGom(belge, yaziTipleri);
  const kagitBasligi = model.kagitBasligi ?? null;
  const k = govdeCiz(belge, normal, kalin, model, await resimleriGom(belge, model.bolumler), kagitBasligi, !kagitBasligi);
  const logo = kagitBasligi?.logo ? await logoGom(belge, kagitBasligi.logo) : null;
  damgala(k.sayfalar.map((sayfa) => ({ sayfa, damga: { kagit: k, kagitBasligi } })), normal, logo, model.altBilgi ?? null, null);
  return belge.save({ useObjectStreams: false });
}

// Bölümlü belge (4206 D3b, PPAP paketi gibi): her parça yeni sayfadan başlar, yönü kendinedir; numara bütün belgede "n / N"; parça başına
// yer imi; dış PDF sayfaları aynen, resim A4'e oturtularak eklenir; istenirse her sayfaya filigran.
export type BelgeParcasi =
  | { tur: 'belge'; yerImi: string; model: Omit<BelgeModeli, 'kagitBasligi' | 'altBilgi'> }
  | { tur: 'pdf'; yerImi: string; veri: Uint8Array | ArrayBuffer }
  | { tur: 'resim'; yerImi: string; baslik: string; resim: BelgeLogosu };
export interface BolumluBelge {
  baslik: string;
  kagitBasligi?: KagitBasligi | null;
  altBilgi?: string | null;
  filigran?: string | null;
  parcalar: BelgeParcasi[];
}
export class EklenemeyenPdf extends Error {
  readonly yerImi: string;
  constructor(yerImi: string, neden: 'sifreli' | 'bozuk') {
    super(neden === 'sifreli' ? `${yerImi}: şifreli PDF eklenemez.` : `${yerImi}: PDF okunamadı.`);
    this.yerImi = yerImi;
  }
}

async function disPdfAc(p: Extract<BelgeParcasi, { tur: 'pdf' }>): Promise<PDFDocument> {
  let kaynak: PDFDocument;
  try {
    kaynak = await PDFDocument.load(p.veri, { updateMetadata: false });
  } catch (h) {
    // pdf-lib EncryptedPDFError'u ad vermeden atar; iletisinden tanınır.
    throw new EklenemeyenPdf(p.yerImi, h instanceof Error && /encrypted/i.test(h.message) ? 'sifreli' : 'bozuk');
  }
  return kaynak;
}

// pdf-lib'in yer imi API'si yok: katalogdaki Outlines sözlüğü elle kurulur (PDF 1.7, 12.3.3). Tek düzey, belge sırasıyla.
function yerImleriEkle(belge: PDFDocument, imler: readonly { ad: string; sayfa: PDFRef }[]): void {
  if (imler.length === 0) return;
  const ctx = belge.context;
  const kok = ctx.nextRef();
  const refler = imler.map(() => ctx.nextRef());
  imler.forEach((im, i) => {
    const d = ctx.obj({ Title: PDFHexString.fromText(im.ad), Parent: kok, Dest: [im.sayfa, 'Fit'] });
    if (i > 0) d.set(PDFName.of('Prev'), refler[i - 1]!);
    if (i < refler.length - 1) d.set(PDFName.of('Next'), refler[i + 1]!);
    ctx.assign(refler[i]!, d);
  });
  ctx.assign(kok, ctx.obj({ Type: 'Outlines', First: refler[0]!, Last: refler[refler.length - 1]!, Count: refler.length }));
  belge.catalog.set(PDFName.of('Outlines'), kok);
  belge.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export async function bolumluBelgePdf(b: BolumluBelge, yaziTipleri: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  const belge = await yeniBelge(b.baslik);
  const { normal, kalin } = await yaziTipleriniGom(belge, yaziTipleri);
  const kagitBasligi = b.kagitBasligi ?? null;
  const sayfalar: { sayfa: PDFPage; damga: Damga }[] = [];
  const imler: { ad: string; sayfa: PDFRef }[] = [];
  for (const p of b.parcalar) {
    const ilk = sayfalar.length;
    if (p.tur === 'belge') {
      const k = govdeCiz(belge, normal, kalin, p.model, await resimleriGom(belge, p.model.bolumler), kagitBasligi, true, true);
      for (const sayfa of k.sayfalar) sayfalar.push({ sayfa, damga: { kagit: k, kagitBasligi } });
    } else if (p.tur === 'pdf') {
      const kaynak = await disPdfAc(p);
      const kopyalar = await belge.copyPages(kaynak, kaynak.getPageIndices());
      for (const sayfa of kopyalar) sayfalar.push({ sayfa: belge.addPage(sayfa), damga: { kagit: null, kagitBasligi: null } });
    } else {
      // Yatay resim yatay kâğıda konur: dikey sayfada küçük kalmasın.
      const resim = await logoGom(belge, p.resim);
      const yon = resim !== null && resim.width > resim.height ? 'yatay' : 'dikey';
      const k = govdeCiz(belge, normal, kalin, { baslik: p.baslik, yon, bolumler: [] }, new Map(), kagitBasligi, true);
      const alan = { g: k.g, h: k.y - KENAR - BOYUT.kucuk * 2 };
      if (resim === null) k.paragraf('Resim okunamadı.', BOYUT.metin, normal, SOLUK);
      else {
        const olcek = Math.min(alan.g / resim.width, alan.h / resim.height, 1);
        k.sayfa.drawImage(resim, { x: KENAR + (alan.g - resim.width * olcek) / 2, y: k.y - resim.height * olcek, width: resim.width * olcek, height: resim.height * olcek });
      }
      for (const sayfa of k.sayfalar) sayfalar.push({ sayfa, damga: { kagit: k, kagitBasligi } });
    }
    const sayfa = sayfalar[ilk]?.sayfa;
    if (sayfa) imler.push({ ad: p.yerImi, sayfa: sayfa.ref });
  }
  const logo = kagitBasligi?.logo ? await logoGom(belge, kagitBasligi.logo) : null;
  damgala(sayfalar, normal, logo, b.altBilgi ?? null, b.filigran ?? null);
  yerImleriEkle(belge, imler);
  return belge.save({ useObjectStreams: false });
}

// Dosya adı Windows'ta geçersiz harflerden arındırılır.
export const pdfDosyaAdi = (ad: string): string => `${ad.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 150)}.pdf`;
