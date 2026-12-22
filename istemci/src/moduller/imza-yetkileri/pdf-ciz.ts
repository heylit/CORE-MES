import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { satirlaraBol, type YaziTipleri } from '../../ortak/pdf/index.ts';
import { yaziTipleriniYukle } from '../../ortak/pdf/yazi-tipi.ts';
import { FINANS_DA, type ImzaPdfi, type MatrisHucresi, type MatrisSatiri } from './cikti.ts';

// Ortak belge parçası (`paylasilan/pdf/belge-pdf.ts`) renkli hücre ve bölünmüş hücre çizmez; üç çıktı burada aynı yazı tipiyle çizilir.
const A4 = { kisa: 595.28, uzun: 841.89 } as const;
const KENAR = 30;
const ALT = 46;
const KOYU = rgb(0.08, 0.2, 0.37);
const ACIK = rgb(0.87, 0.91, 0.95);
const MUREKKEP = rgb(0.08, 0.09, 0.11);
const SOLUK = rgb(0.33, 0.36, 0.41);
const CIZGI = rgb(0.72, 0.74, 0.78);
const ZEMIN = rgb(0.94, 0.95, 0.96);
const FILIGRAN = rgb(0.93, 0.93, 0.95);
const UYARI = rgb(0.6, 0.28, 0);
const BEYAZ = rgb(1, 1, 1);
type Renk = typeof MUREKKEP;
interface Yazi { x?: number; boy?: number; kalin?: boolean; renk?: Renk; g?: number }

const YURURLUKTE_DEGIL = 'YÜRÜRLÜKTE DEĞİL';

class Kagit {
  readonly g: number;
  readonly h: number;
  readonly sayfalar: PDFPage[] = [];
  y = 0;
  private readonly belge: PDFDocument;
  private readonly normal: PDFFont;
  private readonly kalin: PDFFont;
  private readonly m: ImzaPdfi;
  constructor(belge: PDFDocument, yazi: { normal: PDFFont; kalin: PDFFont }, m: ImzaPdfi) {
    this.belge = belge;
    this.normal = yazi.normal;
    this.kalin = yazi.kalin;
    this.m = m;
    [this.g, this.h] = m.tur === 'matris' ? [A4.uzun, A4.kisa] : [A4.kisa, A4.uzun];
    this.yeniSayfa();
  }
  get sayfa(): PDFPage { return this.sayfalar.at(-1)!; }
  get genislik(): number { return this.g - 2 * KENAR; }
  tip(kalin = false): PDFFont { return kalin ? this.kalin : this.normal; }
  bol(metin: string, boy: number, g: number, kalin = false): string[] { return metin === '' ? [] : satirlaraBol(metin, this.tip(kalin), boy, g); }
  // Tek satır; verilen yükseklikten yazar, akışı ilerletmez.
  yaz(metin: string, x: number, y: number, { boy = 9, kalin = false, renk = MUREKKEP }: Yazi = {}): void {
    this.sayfa.drawText(this.bol(metin, boy, this.g * 2, kalin)[0] ?? '', { x, y, size: boy, font: this.tip(kalin), color: renk });
  }
  cizgi(y: number, renk: Renk = CIZGI, kalinlik = 0.6): void {
    this.sayfa.drawLine({ start: { x: KENAR, y }, end: { x: this.g - KENAR, y }, thickness: kalinlik, color: renk });
  }
  yeniSayfa(): void {
    this.sayfalar.push(this.belge.addPage([this.g, this.h]));
    const { kunye, baslik } = this.m;
    if (!kunye.yururlukte) {
      const aci = Math.atan2(this.h, this.g);
      const boy = this.g / 11;
      const en = this.tip(true).widthOfTextAtSize(this.bol(YURURLUKTE_DEGIL, boy, this.g * 2, true)[0] ?? '', boy);
      this.sayfa.drawText(this.bol(YURURLUKTE_DEGIL, boy, this.g * 2, true)[0] ?? '', {
        x: this.g / 2 - (en / 2) * Math.cos(aci), y: this.h / 2 - (en / 2) * Math.sin(aci), size: boy, font: this.tip(true), color: FILIGRAN, rotate: degrees((aci * 180) / Math.PI),
      });
    }
    this.yaz(baslik, KENAR, this.h - 44, { boy: 17, kalin: true });
    let x = KENAR;
    for (const a of kunye.alanlar) {
      const etiket = `${a.etiket}: `;
      this.yaz(etiket, x, this.h - 60, { renk: SOLUK });
      x += this.tip().widthOfTextAtSize(this.bol(etiket.trimEnd(), 9, this.g)[0] ?? '', 9) + 3;
      const deger = this.bol(a.deger, 9, this.g / 3, true)[0] ?? '';
      this.yaz(deger, x, this.h - 60, { kalin: true });
      x += this.tip(true).widthOfTextAtSize(deger, 9) + 14;
    }
    this.cizgi(this.h - 68, MUREKKEP, 1.2);
    this.y = this.h - 84;
  }
  yer(yukseklik: number): boolean {
    if (this.y - yukseklik >= ALT) return false;
    this.yeniSayfa();
    return true;
  }
  paragraf(metin: string, { boy = 10, kalin = false, renk = MUREKKEP, g = this.genislik }: Yazi = {}): void {
    for (const s of this.bol(metin, boy, g, kalin)) {
      this.yer(boy * 1.4);
      this.yaz(s, KENAR, this.y - boy, { boy, kalin, renk });
      this.y -= boy * 1.4;
    }
  }
  kurallar(): void {
    const { kurallar } = this.m.kunye;
    if (kurallar.length === 0) return;
    this.y -= 8;
    this.yer(50);
    this.paragraf('Kurallar', { boy: 12, kalin: true });
    kurallar.forEach((k, i) => { this.paragraf(`${String(i + 1)}. ${k}`, { boy: 9.5, renk: SOLUK }); });
  }
}

function yolCiz(k: Kagit, m: Extract<ImzaPdfi, { tur: 'yol' }>): void {
  k.paragraf(m.is, { boy: 20, kalin: true });
  k.paragraf(m.altYazi, { renk: SOLUK });
  k.y -= 10;
  const ciftMi = m.adimlar.filter((a) => a.tur === 'imza').length > 1;
  const sagX = KENAR + 150;
  for (const a of m.adimlar) {
    const kim = k.bol(a.kim, 13, k.genislik - 162, true);
    const alt = k.bol(a.alt, 10, k.genislik - 162);
    const h = Math.max(38, 18 + kim.length * 16 + alt.length * 13);
    k.yer(h + 8);
    const koyu = a.tur === 'imza' && ciftMi;
    k.sayfa.drawRectangle({ x: KENAR, y: k.y - h, width: k.genislik, height: h, color: koyu ? KOYU : a.tur === 'imza' ? ACIK : BEYAZ, borderColor: CIZGI, borderWidth: a.tur === 'imza' ? 0 : 0.8 });
    k.yaz(a.baslik, KENAR + 12, k.y - 21, { boy: 10, renk: koyu ? BEYAZ : SOLUK });
    kim.forEach((s, i) => { k.yaz(s, sagX, k.y - 21 - i * 16, { boy: 13, kalin: true, renk: koyu ? BEYAZ : MUREKKEP }); });
    alt.forEach((s, i) => { k.yaz(s, sagX, k.y - 21 - kim.length * 16 + 1 - i * 13, { boy: 10, renk: koyu ? BEYAZ : MUREKKEP }); });
    k.y -= h + 8;
  }
  k.y -= 4;
  for (const n of m.notlar) k.paragraf(n);
}

function rolCiz(k: Kagit, m: Extract<ImzaPdfi, { tur: 'rol' }>): void {
  const sutun = [KENAR, KENAR + 225, KENAR + 385] as const;
  for (const g of m.gruplar) {
    k.y -= 6;
    k.yer(54);
    k.paragraf(`${g.baslik} (${String(g.satirlar.length)})`, { boy: 12, kalin: true });
    k.y -= 3;
    for (const s of g.satirlar) {
      // Sınırı olmayan grupta (hazırlar, görüş) iş adı bütün satırı kullanır.
      const hucreler = [k.bol(s.is, 9.5, s.sinir === '' ? k.genislik : 218, true), k.bol(s.sinir, 9.5, 153), k.bol(s.aciklama, 9, k.g - KENAR - sutun[2])];
      const h = Math.max(...hucreler.map((x) => x.length)) * 12.5 + 7;
      if (k.yer(h)) k.paragraf(`${g.baslik} (devam)`, { renk: SOLUK });
      k.cizgi(k.y);
      hucreler.forEach((l, j) => { l.forEach((t, i) => { k.yaz(t, sutun[j] ?? KENAR, k.y - 13 - i * 12.5, { boy: j === 2 ? 9 : 9.5, kalin: j === 0, renk: j === 2 ? SOLUK : MUREKKEP }); }); });
      k.y -= h;
    }
  }
}

const IS_G = 132;
const GORUS_G = 80;
const SATIR = 9.6;
interface Satir { metin: string; kalin: boolean }

function matrisCiz(k: Kagit, m: Extract<ImzaPdfi, { tur: 'matris' }>): void {
  const g = (k.genislik - IS_G - GORUS_G) / m.roller.length;
  const x = (j: number): number => KENAR + IS_G + j * g;
  const satirla = (metin: string, en: number, kalin = false): Satir[] => k.bol(metin, kalin ? 8 : 7.4, en - 10, kalin).map((s) => ({ metin: s, kalin }));
  const basla = (ad: string): void => {
    k.sayfa.drawRectangle({ x: KENAR, y: k.y - 20, width: k.genislik, height: 20, color: ZEMIN });
    k.yaz(k.bol(ad, 10, IS_G - 8, true)[0] ?? '', KENAR + 5, k.y - 14, { boy: 10, kalin: true, renk: KOYU });
    [...m.roller, 'Önce görüşü alınır'].forEach((r, j) => { k.yaz(r, x(j) + 5, k.y - 13, { boy: 7.6, kalin: true }); });
    k.y -= 20;
    k.cizgi(k.y, MUREKKEP, 0.8);
  };
  const metinler = (l: readonly Satir[], sol: number, ust: number, renk: Renk): void => {
    l.forEach((s, i) => { k.yaz(s.metin, sol, ust - i * SATIR, { boy: s.kalin ? 8 : 7.4, kalin: s.kalin, renk }); });
  };
  const parcala = (h: MatrisHucresi | null) => ({
    h, ana: h === null ? [] : [...satirla(h.ust, g, h.ton !== 'yazi'), ...h.alt.flatMap((a) => satirla(a, g))],
    ek: h?.esikUstu == null ? [] : [...satirla(h.esikUstu, g, true), ...satirla(FINANS_DA, g)],
  });
  const satirCiz = (bolum: string, s: MatrisSatiri): void => {
    const ilk = [...satirla(s.ad, IS_G, true), ...s.alt.flatMap((a) => satirla(a, IS_G))];
    const gorus = satirla(s.gorus, GORUS_G);
    const hucreler = s.hucreler.map(parcala);
    const h = Math.max(ilk.length, gorus.length, ...hucreler.map((p) => p.ana.length + (p.ek.length > 0 ? p.ek.length + 0.7 : 0))) * SATIR + 9;
    if (k.yer(h)) basla(`${bolum} (devam)`);
    const orta = (l: readonly Satir[], bosluk = h): number => k.y - (bosluk - l.length * SATIR) / 2 - 7.6;
    hucreler.forEach(({ h: hucre, ana, ek }, j) => {
      if (hucre === null) return;
      const ekH = ek.length === 0 ? 0 : ek.length * SATIR + 6;
      if (hucre.ton !== 'yazi') k.sayfa.drawRectangle({ x: x(j), y: k.y - h, width: g, height: h - 0.7, color: hucre.ton === 'cift' ? KOYU : ACIK });
      if (ekH > 0) {
        k.sayfa.drawRectangle({ x: x(j), y: k.y - h, width: g, height: ekH, color: KOYU });
        metinler(ek, x(j) + 5, k.y - h + ekH - 10, BEYAZ);
      }
      metinler(ana, x(j) + 5, orta(ana, h - ekH), hucre.ton === 'cift' ? BEYAZ : hucre.ton === 'yazi' ? SOLUK : MUREKKEP);
    });
    metinler(ilk, KENAR + 5, orta(ilk), MUREKKEP);
    metinler(gorus, x(m.roller.length) + 5, orta(gorus), MUREKKEP);
    for (let j = 0; j <= m.roller.length; j += 1) k.sayfa.drawLine({ start: { x: x(j), y: k.y }, end: { x: x(j), y: k.y - h }, thickness: 0.4, color: CIZGI });
    k.y -= h;
    k.cizgi(k.y, CIZGI, 0.5);
  };
  k.paragraf('Açık hücre: tek imza yeter. Koyu hücre: iki imza, Finans Müdürü de imzalar, yoksa Muhasebe Müdürü. Renksiz hücrede yazan rol yalnız hazırlar ya da görüş verir, onaylamaz. Boş hücre: yetkisi yok.', { boy: 8.5, renk: SOLUK });
  k.y -= 4;
  for (const b of m.bolumler) {
    // Bölüm başlığı sayfanın dibinde işsiz kalmaz.
    k.yer(20 + 3 * 34);
    basla(b.ad);
    for (const s of b.satirlar) satirCiz(b.ad, s);
    k.y -= 9;
  }
}

// `yaziTipleri` yalnız testte verilir; tarayıcı uygulamayla gelen dosyayı indirir.
export async function imzaPdfiCiz(m: ImzaPdfi, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  const belge = await PDFDocument.create();
  belge.setTitle(m.baslik);
  belge.setProducer('CORE MES');
  belge.setCreator('CORE MES');
  belge.registerFontkit(fontkit);
  const tipler = yaziTipleri ?? await yaziTipleriniYukle();
  const yazi = tipler === 'yerlesik'
    ? { normal: await belge.embedFont(StandardFonts.Helvetica), kalin: await belge.embedFont(StandardFonts.HelveticaBold) }
    : { normal: await belge.embedFont(tipler.normal, { subset: true }), kalin: await belge.embedFont(tipler.kalin, { subset: true }) };
  const k = new Kagit(belge, yazi, m);
  if (m.tur === 'yol') yolCiz(k, m);
  else if (m.tur === 'rol') rolCiz(k, m);
  else matrisCiz(k, m);
  k.kurallar();
  const altYazi = `Tutarlar KDV hariçtir. Bilgi amaçlıdır, yetki vermez.${m.kunye.yururlukte ? '' : ' Yürürlükte değildir, Yönetim Kurulu kararı ve yürürlük günü gelmeden kullanılmaz.'}`;
  k.sayfalar.forEach((s, i) => {
    s.drawLine({ start: { x: KENAR, y: 34 }, end: { x: k.g - KENAR, y: 34 }, thickness: 0.6, color: CIZGI });
    s.drawText(k.bol(altYazi, 8, k.g - 2 * KENAR - 60)[0] ?? '', { x: KENAR, y: 22, size: 8, font: yazi.normal, color: m.kunye.yururlukte ? SOLUK : UYARI });
    const no = `${String(i + 1)} / ${String(k.sayfalar.length)}`;
    s.drawText(no, { x: k.g - KENAR - yazi.normal.widthOfTextAtSize(no, 8), y: 22, size: 8, font: yazi.normal, color: SOLUK });
  });
  return belge.save();
}
