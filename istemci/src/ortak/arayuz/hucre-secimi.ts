import { sade } from './duzenlenir-tablo.ts';

// Excel gibi seçilen tablonun saf kuralları: satır kimliğiyle tutulan seçim, panoyu yerini bozmadan okuma ve her toplu yazmayı (yapıştırma, doldurma, silme)
// tek olaya çevirme. Çizim `HucreTablosu.tsx`'tedir. `tsvCoz` ile `yapistirmaEsle` burada kullanılmaz: onlar boş satırı atar ve başlangıç hücresi bilmez.

export interface SecimSutunu {
  anahtar: string;
  baslik: string;
  // Excel başlığında görülebilecek başka adlar.
  esAdlar?: readonly string[];
  // Kendiliğinden dolan sütun: seçilir, kopyalanır, yazılmaz.
  kilitli?: boolean;
}

// Seçim sırayla değil kimlikle tutulur: kayıttan sonra satır eklenince ya da numara değişince başka satıra kaymaz. İlk çift etkin hücre, ikincisi seçimin ucudur.
export interface HucreSecimi { satir: string; sutun: string; ucSatir: string; ucSutun: string }
export interface SecimAlani { r1: number; r2: number; c1: number; c2: number }

export const tekHucre = (satir: string, sutun: string): HucreSecimi => ({ satir, sutun, ucSatir: satir, ucSutun: sutun });

// Uç satır ya da sütun artık yoksa seçim etkin hücreye iner; etkin hücre yoksa null.
export function secimAlani(s: HucreSecimi | null, satirlar: readonly string[], sutunlar: readonly string[]): SecimAlani | null {
  if (s === null) return null;
  const r = satirlar.indexOf(s.satir);
  const c = sutunlar.indexOf(s.sutun);
  if (r < 0 || c < 0) return null;
  const ur = satirlar.indexOf(s.ucSatir);
  const uc = sutunlar.indexOf(s.ucSutun);
  const [r2, c2] = [ur < 0 ? r : ur, uc < 0 ? c : uc];
  return { r1: Math.min(r, r2), r2: Math.max(r, r2), c1: Math.min(c, c2), c2: Math.max(c, c2) };
}

// Panodaki metin. Aradaki ve sondaki boş satır yerini korur; Excel'in en sona koyduğu tek satır sonu satır sayılmaz.
// Çok sütunlu metinde bütünüyle boş satırın hücresi yoktur (dokunulmaz); tek sütunda boş satır boş hücredir (değeri siler).
export function panoCoz(metin: string): string[][] {
  const m = metin.replace(/\r\n?/g, '\n');
  if (m === '') return [];
  const satirlar: string[][] = [];
  let satir: string[] = [];
  let hucre = '';
  let tirnak = false;
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if (tirnak) {
      if (c === '"' && m[i + 1] === '"') { hucre += '"'; i++; } else if (c === '"') tirnak = false; else hucre += c;
    } else if (c === '"' && hucre === '' && tirnakKapanir(m, i)) tirnak = true;
    else if (c === '\t') { satir.push(hucre); hucre = ''; } else if (c === '\n') { satir.push(hucre); satirlar.push(satir); satir = []; hucre = ''; } else hucre += c;
  }
  if (hucre !== '' || satir.length > 0 || !m.endsWith('\n')) { satir.push(hucre); satirlar.push(satir); }
  const cokSutun = satirlar.some((s) => s.length > 1);
  return satirlar.map((s) => (cokSutun && s.length === 1 && s[0] === '' ? [] : s.map((h) => h.trim())));
}

// `"` ile başlayan hücre ancak tırnağı hücrenin sonunda kapanıyorsa tırnaklıdır; yoksa parmak ölçüsü (`"A" tipi`, `"`) bütün listeyi tek hücreye toplardı.
function tirnakKapanir(m: string, bas: number): boolean {
  for (let i = bas + 1; i < m.length; i++) {
    if (m[i] !== '"') continue;
    if (m[i + 1] === '"') { i++; continue; }
    return m[i + 1] === undefined || m[i + 1] === '\t' || m[i + 1] === '\n';
  }
  return false;
}

export function panoYaz(satirlar: readonly (readonly string[])[]): string {
  return satirlar.map((s) => s.map((h) => (/["\t\n\r]/.test(h) ? `"${h.replace(/"/g, '""')}"` : h)).join('\t')).join('\n');
}

export type YazmaKaynagi = 'yaz' | 'yapistir' | 'doldur' | 'sil' | 'kes';
export type CozumSonucu = { deger: string } | { neden: string };
export interface YazilanHucre { satir: string; sutun: string; metin: string; deger: string }
export interface YazilmayanHucre { satir: string; sutun: string; metin: string; neden: string }
export interface YeniSatirAdayi {
  hucreler: Record<string, { metin: string; deger: string }>;
  yazilmayan: { sutun: string; metin: string; neden: string }[];
}
// Bir hareketin (yapıştırma, doldurma, silme, tek hücre) bütün sonucu: ekran tek değişiklik olarak uygular, tek geri almayla döner.
export interface YazmaOlayi {
  kaynak: YazmaKaynagi;
  // Yazılan bütün satırların ortak grubu (parça); birden çok gruba yayılıyorsa ya da tablo gruplu değilse null. Yeni satırlar bu gruba aittir.
  grup: string | null;
  hucreler: YazilanHucre[];
  // Yazılmak istenen ama hücrede zaten duran metinler: kayıt gerektirmez, tek başına olay doğurmaz. Aynı harekette değişen başka hücre bu hücreyi sıfırlıyorsa ekran yeniden yazar.
  ayni: { satir: string; sutun: string; metin: string }[];
  // Metni anlaşılmayan ya da o satırda kapalı olan hücreler; ekran tutar ve tablo nedeniyle çizer.
  yazilmayan: YazilmayanHucre[];
  // Tablonun altına taşan satırlar. Boş olanı gelmez.
  yeniSatirlar: YeniSatirAdayi[];
  // Satır sınırına sığmayan satır ve sağa taşan sütun sayısı.
  sigmayanSatir: number;
  sigmayanSutun: number;
  baslikli: boolean;
  // Başlıkta adı geçen ama tabloda gizli olan sütunların başlıkları.
  gizliSutunlar: string[];
}

export interface YazmaOrtami {
  // Hücrede şimdi görünen metin. Aynı metin yeniden yazılmaz: tablodan kopyalayıp aynı yere yapıştırmak istek doğurmaz.
  oku: (satir: string, sutun: string) => string;
  // Bu satırda yazılamıyorsa nedeni; yazılabiliyorsa null.
  kapali?: (satir: string, sutun: string) => string | null;
  // Metni değere çevirir. `satir` null ise yeni satırdır. Verilmezse metin olduğu gibi yazılır.
  coz?: (satir: string | null, sutun: string, metin: string) => CozumSonucu;
}

const bosOlay = (kaynak: YazmaKaynagi): YazmaOlayi =>
  ({ kaynak, grup: null, hucreler: [], ayni: [], yazilmayan: [], yeniSatirlar: [], sigmayanSatir: 0, sigmayanSutun: 0, baslikli: false, gizliSutunlar: [] });

export const olayBosMu = (o: YazmaOlayi): boolean => o.hucreler.length === 0 && o.yazilmayan.length === 0 && o.yeniSatirlar.length === 0;

const coz = (ortam: YazmaOrtami, satir: string | null, sutun: string, metin: string): CozumSonucu => ortam.coz?.(satir, sutun, metin) ?? { deger: metin };

export function yazmaOlayi(kaynak: YazmaKaynagi, istekler: readonly { satir: string; sutun: string; metin: string }[], ortam: YazmaOrtami): YazmaOlayi {
  const o = bosOlay(kaynak);
  for (const { satir, sutun, metin } of istekler) {
    const kapali = ortam.kapali?.(satir, sutun) ?? null;
    if (metin === ortam.oku(satir, sutun)) { if (kapali === null) o.ayni.push({ satir, sutun, metin }); continue; }
    if (kapali !== null) {
      // Silmede ve doldurmada kapalı hücre sessizce geçilir; yapıştırılan metin kaybolmasın diye orada söylenir.
      if (metin !== '' && (kaynak === 'yapistir' || kaynak === 'yaz')) o.yazilmayan.push({ satir, sutun, metin, neden: kapali });
      continue;
    }
    const s = coz(ortam, satir, sutun, metin);
    if ('deger' in s) o.hucreler.push({ satir, sutun, metin, deger: s.deger }); else o.yazilmayan.push({ satir, sutun, metin, neden: s.neden });
  }
  return o;
}

// İlk satır ancak bütün dolu hücreleri ayrı birer sütun adıysa ve altında veri varsa başlıktır; yarısı tutan satır veridir.
export function baslikSatiri(tablo: readonly (readonly string[])[], sutunlar: readonly SecimSutunu[]): (SecimSutunu | null)[] | null {
  const ilk = tablo[0];
  if (ilk === undefined || tablo.length < 2) return null;
  const eslesen = ilk.map((h) => (h === '' ? null : sutunlar.find((s) => [s.baslik, ...(s.esAdlar ?? [])].some((a) => sade(a) === sade(h) && sade(h) !== '')) ?? undefined));
  const dolu = eslesen.filter((x) => x !== null);
  if (dolu.length === 0 || dolu.includes(undefined) || new Set(dolu).size !== dolu.length) return null;
  return eslesen.map((x) => x ?? null);
}

export interface YapistirmaGirdisi extends YazmaOrtami {
  metin: string;
  // Yazılacak satırlar, seçimin ilk satırından tablonun sonuna; ara başlık satırları burada yoktur.
  hedefler: readonly string[];
  // Görünen sütunlar ve başlık eşlemesi için gizliler dahil bütün sütunlar.
  sutunlar: readonly SecimSutunu[];
  tumSutunlar?: readonly SecimSutunu[] | undefined;
  basSutun: number;
  // Seçili satır ve sütun sayısı: seçim kopyanın katıysa kopya seçimi doldurur.
  seciliSatir: number;
  seciliSutun: number;
  // Aynı metin bu tablodan kopyalandıysa kopyanın sütunları: bütün satır kopyası, kilitli sütunlarıyla kendi yerine döner.
  kopyaSutunlari?: readonly string[] | null | undefined;
  // Tablonun altına eklenebilecek satır sayısı; verilmezse sınırsız, 0 ise satır eklenmez.
  yeniSatirSiniri?: number | undefined;
}

export interface YapistirmaSonucu { olay: YazmaOlayi; satirSayisi: number; ilkSutun: number; sonSutun: number }

export function yapistirmaOlayi(g: YapistirmaGirdisi): YapistirmaSonucu {
  const tablo = panoCoz(g.metin);
  const o = bosOlay('yapistir');
  const en = Math.max(0, ...tablo.map((s) => s.length));
  if (tablo.length === 0 || en === 0) return { olay: o, satirSayisi: 0, ilkSutun: g.basSutun, sonSutun: g.basSutun };
  const baslik = baslikSatiri(tablo, g.tumSutunlar ?? g.sutunlar);
  const sira = (a: string) => g.sutunlar.findIndex((s) => s.anahtar === a);

  // Metnin i. sütunu tablonun hangi sütununa gider; null: yeri yok.
  let yerler: (number | null)[];
  let veri: readonly (readonly string[])[] = tablo;
  let kat = { satir: 1, sutun: 1 };
  if (baslik !== null) {
    o.baslikli = true;
    veri = tablo.slice(1);
    yerler = Array.from({ length: en }, (_, i) => { const s = baslik[i]; const c = s ? sira(s.anahtar) : -1; return c < 0 ? null : c; });
    o.gizliSutunlar = baslik.flatMap((s) => (s !== null && sira(s.anahtar) < 0 ? [s.baslik] : []));
  } else if (g.kopyaSutunlari?.length === en && (g.sutunlar[g.basSutun]?.kilitli || en === g.sutunlar.length)) {
    // Bütün satırın kopyası hangi hücre seçiliyken yapıştırılırsa yapıştırılsın kendi sütunlarına gider.
    if (g.seciliSatir > 0 && g.seciliSatir % veri.length === 0) kat = { satir: g.seciliSatir / veri.length, sutun: 1 };
    yerler = g.kopyaSutunlari.map((a) => { const c = sira(a); return c < 0 ? null : c; });
  } else {
    // Metin yalnız yazılır sütunlara sırayla dağılır: dışarıdan gelen liste aradaki kilitli sütunu bilmez, değeri ona düşüp kaybolmaz.
    // Bu tablodan kopyalanan kilitli sütun yerine yazılmaz; yalnız o kopyalandıysa düz metindir.
    const yazilir = g.sutunlar.flatMap((s, i) => (i >= g.basSutun && !s.kilitli ? [i] : []));
    const kopya = g.kopyaSutunlari?.length === en ? g.kopyaSutunlari : null;
    const acik = Array.from({ length: en }, (_, i) => i).filter((i) => !kopya || !g.sutunlar[sira(kopya[i]!)]?.kilitli);
    const kaynak = acik.length > 0 ? acik : Array.from({ length: en }, (_, i) => i);
    const seciliSutun = yazilir.filter((i) => i < g.basSutun + g.seciliSutun).length;
    const boy = veri.length;
    if (g.seciliSatir >= boy && seciliSutun >= kaynak.length && g.seciliSatir % boy === 0 && seciliSutun % kaynak.length === 0) kat = { satir: g.seciliSatir / boy, sutun: seciliSutun / kaynak.length };
    yerler = Array.from({ length: en * kat.sutun }, (_, i) => {
      const k = kaynak.indexOf(i % en);
      return k < 0 ? null : yazilir[Math.floor(i / en) * kaynak.length + k] ?? null;
    });
    o.sigmayanSutun = kaynak.length * kat.sutun - yerler.filter((x) => x !== null).length;
  }

  const satirSayisi = veri.length * kat.satir;
  const istekler: { satir: string; sutun: string; metin: string }[] = [];
  for (let r = 0; r < satirSayisi; r++) {
    const metinler = veri[r % veri.length]!;
    const hucreler = yerler.flatMap((c, i) => {
      const metin = metinler[i % en];
      const s = c === null ? undefined : g.sutunlar[c];
      return metin === undefined || s === undefined || s.kilitli ? [] : [{ sutun: s.anahtar, metin }];
    });
    const satir = g.hedefler[r];
    if (satir !== undefined) { istekler.push(...hucreler.map((h) => ({ satir, ...h }))); continue; }
    if (hucreler.every((h) => h.metin === '')) continue;
    if (o.yeniSatirlar.length >= (g.yeniSatirSiniri ?? Number.POSITIVE_INFINITY)) { o.sigmayanSatir++; continue; }
    const yeni: YeniSatirAdayi = { hucreler: {}, yazilmayan: [] };
    for (const { sutun, metin } of hucreler) {
      if (metin === '') continue;
      const s = coz(g, null, sutun, metin);
      if ('deger' in s) yeni.hucreler[sutun] = { metin, deger: s.deger }; else yeni.yazilmayan.push({ sutun, metin, neden: s.neden });
    }
    o.yeniSatirlar.push(yeni);
  }
  const yazilan = yazmaOlayi('yapistir', istekler, g);
  o.hucreler = yazilan.hucreler;
  o.ayni = yazilan.ayni;
  o.yazilmayan = yazilan.yazilmayan;
  const dolu = yerler.filter((x): x is number => x !== null);
  return { olay: o, satirSayisi, ilkSutun: Math.min(...dolu, g.sutunlar.length - 1), sonSutun: Math.max(...dolu, 0) };
}

// Seçimin ilk `kaynakBoyu` satırı altındaki satırlara sırayla tekrarlanır (Ctrl+D'de tek satır, köşeden çekince bütün seçim).
export function doldurmaIstekleri(satirlar: readonly string[], kaynakBoyu: number, sutunlar: readonly SecimSutunu[], oku: YazmaOrtami['oku']): { satir: string; sutun: string; metin: string }[] {
  if (kaynakBoyu < 1) return [];
  return satirlar.slice(kaynakBoyu).flatMap((satir, i) =>
    sutunlar.filter((s) => !s.kilitli).map((s) => ({ satir, sutun: s.anahtar, metin: oku(satirlar[i % kaynakBoyu]!, s.anahtar) })));
}

// Yapıştırmadan sonra durum satırında yazan özet.
export function yapistirmaOzeti(o: YazmaOlayi, satirSayisi: number): { tur: 'bilgi' | 'uyari'; metin: string } {
  const p = [`${String(satirSayisi - o.sigmayanSatir)} satır yapıştırıldı`];
  if (o.baslikli) p.push('sütunlar başlık satırından eşlendi');
  const yazilmayan = o.yazilmayan.length + o.yeniSatirlar.reduce((n, y) => n + y.yazilmayan.length, 0);
  const bosalan = o.hucreler.filter((h) => h.metin === '').length;
  if (bosalan > 0) p.push(`${String(bosalan)} hücre boşaltıldı`);
  if (yazilmayan > 0) p.push(`${String(yazilmayan)} hücre yazılmadı`);
  if (o.gizliSutunlar.length > 0) p.push(`gizli sütun atlandı: ${o.gizliSutunlar.join(', ')}`);
  if (o.sigmayanSutun > 0) p.push(`${String(o.sigmayanSutun)} sütun sağa sığmadı`);
  if (o.sigmayanSatir > 0) p.push(`${String(o.sigmayanSatir)} satır sığmadı, yazılmadı`);
  return { tur: yazilmayan + o.gizliSutunlar.length + o.sigmayanSutun + o.sigmayanSatir > 0 ? 'uyari' : 'bilgi', metin: `${p.join('; ')}.` };
}

// Yalnız görünen satırlar çizilir; `tut` (yazılan ve etkin satır) görünmese de çizilir ki yarım yazı ve odak kaybolmasın.
// Sonuç sıralı satır sıraları ve aradaki çizilmeyen satır sayılarıdır.
export function cizilecekler(toplam: number, ilk: number, son: number, tut: readonly number[]): ({ satir: number } | { bosluk: number; once: number })[] {
  const l = new Set<number>(tut.filter((x) => x >= 0 && x < toplam));
  for (let i = Math.max(0, ilk); i <= Math.min(toplam - 1, son); i++) l.add(i);
  const sonuc: ({ satir: number } | { bosluk: number; once: number })[] = [];
  let sira = 0;
  for (const i of [...l].sort((a, b) => a - b)) {
    if (i > sira) sonuc.push({ bosluk: i - sira, once: i });
    sonuc.push({ satir: i });
    sira = i + 1;
  }
  if (sira < toplam) sonuc.push({ bosluk: toplam - sira, once: toplam });
  return sonuc;
}
