import type { SahneAdimi, SahneHareketi, SahneKaymasi, SahneYonu } from '#paylasilan/sozlesme/rota.ts';
import { girisVektoru, type ParcaKutusu, type Uc } from '../../../belge-merkezi/disari.ts';

// Talimatın 3B sahnesinin saf kuralları (3209 a): sıra ve yön önerisi, kayıt kuralları. Sunucu RT-90/RT-91'i ayrıca denetler.
// Oynatma kuralları oynatıcıyla birlikte Belge Merkezi'ndedir (terminal de kullanır); stüdyo ve testleri buradan da alır.
export { ADIM_BEKLEMESI_SN, YON_VEKTORU, donguSuresi, girisVektoru, modelBicimiBul, parcaHali, parcaIlerleyisi, type ParcaHali, type ParcaKutusu, type Uc } from '../../../belge-merkezi/disari.ts';

const kisit = (x: number, alt: number, ust: number): number => Math.min(ust, Math.max(alt, x));

// Sözleşmedeki sınırların ekrandaki kopyası (istemci sözleşmeyi yalnız tip olarak alır); asıl denetim sunucudadır.
export const SAHNE_YONLERI: readonly SahneYonu[] = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];
export const SAHNE_SINIRI = { adim: 100, parca: 100, parcaNo: 9999, mesafeMm: 2000, sureSnAlt: 0.3, sureSnUst: 10 } as const;

export const VARSAYILAN_HAREKET: SahneHareketi = { parcalar: [], yon: '+Z', mesafeMm: 80, sureSn: 1.6, sirali: false, kamera: null };

const hacim = (k: ParcaKutusu): number => Math.max(0, k.ust[0] - k.en[0]) * Math.max(0, k.ust[1] - k.en[1]) * Math.max(0, k.ust[2] - k.en[2]);
const merkez = (k: ParcaKutusu): Uc => [(k.en[0] + k.ust[0]) / 2, (k.en[1] + k.ust[1]) / 2, (k.en[2] + k.ust[2]) / 2];

// Parça, montajın merkezinden kendi merkezine doğru en baskın eksenden girer; merkezdeyse üstten (+Z).
export function yonOner(parca: ParcaKutusu, montaj: ParcaKutusu): SahneYonu {
  const p = merkez(parca), m = merkez(montaj);
  const fark = [p[0] - m[0], p[1] - m[1], p[2] - m[2]] as const;
  let eksen = 2;
  for (const e of [0, 1]) if (Math.abs(fark[e] ?? 0) > Math.abs(fark[eksen] ?? 0)) eksen = e;
  const d = fark[eksen] ?? 0;
  if (Math.abs(d) < 1e-6) return '+Z';
  const ad = ['X', 'Y', 'Z'][eksen] ?? 'Z';
  return `${d >= 0 ? '+' : '-'}${ad}` as SahneYonu;
}

// Öneri: en büyük parça gövdedir ve hareket etmez; kalanlar büyükten küçüğe talimat adımlarına sırayla dağıtılır, artan parçalar son adımda
// sıralı girer. Mesafe montaj boyunun yarısıdır. İnsan sonra düzeltir; öneri kayıtlı sahneyi kendiliğinden değiştirmez.
export function sahneOner(kutular: readonly ParcaKutusu[], adimSiralari: readonly number[]): SahneAdimi[] {
  if (kutular.length === 0 || adimSiralari.length === 0) return [];
  const montaj: ParcaKutusu = {
    en: [Math.min(...kutular.map((k) => k.en[0])), Math.min(...kutular.map((k) => k.en[1])), Math.min(...kutular.map((k) => k.en[2]))],
    ust: [Math.max(...kutular.map((k) => k.ust[0])), Math.max(...kutular.map((k) => k.ust[1])), Math.max(...kutular.map((k) => k.ust[2]))],
  };
  const boy = Math.hypot(montaj.ust[0] - montaj.en[0], montaj.ust[1] - montaj.en[1], montaj.ust[2] - montaj.en[2]);
  const mesafe = Math.round(kisit(boy / 2, 10, SAHNE_SINIRI.mesafeMm));
  const sirali = kutular.map((k, i) => ({ i, v: hacim(k) })).sort((a, b) => b.v - a.v || a.i - b.i).map((x) => x.i).slice(1);
  const adimlar: SahneAdimi[] = adimSiralari.map((sira) => ({ sira, hareket: { ...VARSAYILAN_HAREKET, mesafeMm: mesafe, parcalar: [] } }));
  sirali.forEach((p, j) => {
    const a = adimlar[Math.min(j, adimlar.length - 1)];
    if (a !== undefined && a.hareket.parcalar.length < SAHNE_SINIRI.parca) a.hareket.parcalar.push(p);
  });
  for (const a of adimlar) {
    const ilk = a.hareket.parcalar[0];
    const k = ilk === undefined ? undefined : kutular[ilk];
    if (k !== undefined) a.hareket.yon = yonOner(k, montaj);
    a.hareket.sirali = a.hareket.parcalar.length > 1;
  }
  return adimlar;
}

// Kaydedilecek adımlar: hareketi boş (parçasız) adım yazılmaz; sıra artan.
export const kaydedilecekler = (adimlar: readonly SahneAdimi[]): SahneAdimi[] =>
  adimlar.filter((a) => a.hareket.parcalar.length > 0).map((a) => ({ ...a, hareket: kaymaTemizle(a.hareket) })).sort((a, b) => a.sira - b.sira);

// Kayma yalnız adımda giren parçada kalır (sunucu RT-91); boş liste alan olarak yazılmaz, eski biçimdeki sahne aynen kalır.
function kaymaTemizle(h: SahneHareketi): SahneHareketi {
  const { kaymalar, ...kalan } = h;
  const k = (kaymalar ?? []).filter((x) => h.parcalar.includes(x.parca));
  return k.length > 0 ? { ...kalan, kaymalar: k } : kalan;
}

// Ekranda sunucuya gitmeden gösterilen eksik: parça iki adımda girerse (RT-91 ile aynı ileti).
export function sahneEksigi(adimlar: readonly SahneAdimi[]): string | null {
  const ilk = new Map<number, number>();
  for (const a of [...adimlar].sort((x, y) => x.sira - y.sira)) {
    for (const p of a.hareket.parcalar) {
      const once = ilk.get(p);
      if (once !== undefined && once !== a.sira) return `${String(p + 1)}. parça hem ${String(once)}. hem ${String(a.sira)}. adımda giriyor; parça tek adımda takılır.`;
      ilk.set(p, a.sira);
    }
  }
  return null;
}

// Parçayı adıma ekler ya da çıkarır; başka adımda giriyorsa oradan alınır (tek adımda girer).
export function parcaDegistir(adimlar: readonly SahneAdimi[], sira: number, parca: number): SahneAdimi[] {
  const vardi = adimlar.find((a) => a.sira === sira)?.hareket.parcalar.includes(parca) ?? false;
  const yeni = adimlar.map((a) => ({ ...a, hareket: kaymaTemizle({ ...a.hareket, parcalar: a.hareket.parcalar.filter((p) => p !== parca) }) }));
  if (vardi) return yeni;
  const hedef = yeni.find((a) => a.sira === sira);
  if (hedef === undefined) return [...yeni, { sira, hareket: { ...VARSAYILAN_HAREKET, parcalar: [parca] } }];
  if (hedef.hareket.parcalar.length < SAHNE_SINIRI.parca) hedef.hareket.parcalar = [...hedef.hareket.parcalar, parca];
  return yeni;
}

export const hareketYaz = (adimlar: readonly SahneAdimi[], sira: number, degisiklik: Partial<SahneHareketi>): SahneAdimi[] =>
  adimlar.some((a) => a.sira === sira)
    ? adimlar.map((a) => (a.sira === sira ? { ...a, hareket: { ...a.hareket, ...degisiklik } } : a))
    : [...adimlar, { sira, hareket: { ...VARSAYILAN_HAREKET, ...degisiklik } }];


// Şablonun hareketini talimat adımlarına uygular (3646): şablonun i. adımı talimatın i. adımına gider; fazla adım yok sayılır. Adımın var olan
// parçaları ve kamerası korunur (şablonda parça ve kamera yok); yön, mesafe, süre ve sıralı şablondan gelir. Parçası olmayan adım kayda girmez,
// bu yüzden beklenen parça sayısı ayrıca döner ve ekran "parça bekleniyor" der.
export interface SablonHareketAdimi { sahneHareketi: { yon: SahneYonu; mesafeMm: number; sureSn: number; sirali: boolean; parcaSayisi: number } | null }
export interface SablonUygulamaOzeti {
  adimlar: SahneAdimi[];
  beklenen: ReadonlyMap<number, number>;
  uygulanan: number;
  // Şablonda hareketi olup talimatta karşılığı olmayan adım sayısı ve şablonun toplam hareketli adımı.
  atlanan: number;
  hareketli: number;
  // Uygulanınca mevcut hareketi (parçası ya da değerleri) değişecek talimat adımlarının sırası.
  degisen: number[];
}
export function sablonHareketiUygula(
  adimlar: readonly SahneAdimi[], talimatSiralari: readonly number[], sablonAdimlari: readonly SablonHareketAdimi[],
): SablonUygulamaOzeti {
  let sonuc = [...adimlar];
  const beklenen = new Map<number, number>();
  const degisen: number[] = [];
  let uygulanan = 0;
  sablonAdimlari.slice(0, talimatSiralari.length).forEach((s, i) => {
    const sira = talimatSiralari[i];
    const h = s.sahneHareketi;
    if (sira === undefined || h === null) return;
    const once = sonuc.find((a) => a.sira === sira)?.hareket;
    if (once !== undefined && (once.yon !== h.yon || once.mesafeMm !== h.mesafeMm || once.sureSn !== h.sureSn || once.sirali !== h.sirali)) degisen.push(sira);
    sonuc = hareketYaz(sonuc, sira, { yon: h.yon, mesafeMm: h.mesafeMm, sureSn: h.sureSn, sirali: h.sirali });
    uygulanan += 1;
    const mevcutParca = sonuc.find((a) => a.sira === sira)?.hareket.parcalar.length ?? 0;
    if (mevcutParca < h.parcaSayisi) beklenen.set(sira, h.parcaSayisi);
  });
  const hareketli = sablonAdimlari.filter((s) => s.sahneHareketi !== null).length;
  return { adimlar: sonuc, beklenen, uygulanan, atlanan: hareketli - uygulanan, hareketli, degisen };
}

// Şablon önizlemesi (3646): şablonda parça yoktur; seçilen ürün modelinde adım başına istenen sayıda parça, gövde (en büyük parça) hariç
// büyükten küçüğe sırayla verilir. Yalnız göstermek içindir, hiçbir yere kaydedilmez. Model yetmezse son adımlar eksik parçayla kalır.
export function onizlemeParcalari(kutular: readonly ParcaKutusu[], sayilar: readonly number[]): number[][] {
  const sirali = kutular.map((k, i) => ({ i, v: hacim(k) })).sort((a, b) => b.v - a.v || a.i - b.i).map((x) => x.i).slice(1);
  let basla = 0;
  return sayilar.map((n) => { const dilim = sirali.slice(basla, basla + n); basla += n; return dilim; });
}

/* ---------------- parça başına kayma (3846) ---------------- */

const kaymaSiniri = (x: number): number => Math.round(kisit(x, -SAHNE_SINIRI.mesafeMm, SAHNE_SINIRI.mesafeMm) * 10) / 10;
export type Eksen = 'x' | 'y' | 'z';

// Adımdaki parçaların kaymasını değiştirir. Kayması olmayan parça önce adımın yön ve mesafesinden başlar; böylece "parça parça"ya
// geçince sahne yerinden oynamaz. Adımda girmeyen parça yok sayılır.
function kaymaDegistir(adimlar: readonly SahneAdimi[], sira: number, parcalar: readonly number[], f: (v: Uc) => Uc): SahneAdimi[] {
  return adimlar.map((a) => {
    if (a.sira !== sira) return a;
    const h = a.hareket;
    const hedef = parcalar.filter((p) => h.parcalar.includes(p));
    if (hedef.length === 0) return a;
    const kalan = (h.kaymalar ?? []).filter((k) => !hedef.includes(k.parca));
    const yeni: SahneKaymasi[] = hedef.map((p) => {
      const [x, y, z] = f(girisVektoru(h, p));
      return { parca: p, x: kaymaSiniri(x), y: kaymaSiniri(y), z: kaymaSiniri(z) };
    });
    return { ...a, hareket: { ...h, kaymalar: [...kalan, ...yeni].sort((m, n) => m.parca - n.parca) } };
  });
}

// Seçili parçaların bir eksenini aynı değere yazar (X/Y/Z alanı).
export const kaymaYaz = (adimlar: readonly SahneAdimi[], sira: number, parcalar: readonly number[], eksen: Eksen, mm: number): SahneAdimi[] =>
  kaymaDegistir(adimlar, sira, parcalar, (v) => [eksen === 'x' ? mm : v[0], eksen === 'y' ? mm : v[1], eksen === 'z' ? mm : v[2]]);

// Seçili parçaların kaymasına vektör ekler (komut: "3 yukarı 20"). Adımda olmayan parça önce adıma alınır.
export function kaymaEkle(adimlar: readonly SahneAdimi[], sira: number, parcalar: readonly number[], v: Uc): SahneAdimi[] {
  let yeni: SahneAdimi[] = [...adimlar];
  for (const p of parcalar) {
    if (!(yeni.find((a) => a.sira === sira)?.hareket.parcalar.includes(p) ?? false)) yeni = parcaDegistir(yeni, sira, p);
  }
  return kaymaDegistir(yeni, sira, parcalar, (g) => [g[0] + v[0], g[1] + v[1], g[2] + v[2]]);
}

// "Hepsi tek yönden": adımın kaymaları silinir, parçalar yeniden yön ve mesafeyle girer.
export const tekYoneDon = (adimlar: readonly SahneAdimi[], sira: number): SahneAdimi[] =>
  adimlar.map((a) => (a.sira === sira ? { ...a, hareket: kaymaTemizle({ ...a.hareket, kaymalar: [] }) } : a));

// X/Y/Z alanlarında gösterilen değer: seçili parçaların ortak değeri, farklıysa null ("karışık"); seçim yoksa null.
export function kaymaOzeti(h: SahneHareketi, secili: readonly number[]): Record<Eksen, number | null> {
  const vs = secili.filter((p) => h.parcalar.includes(p)).map((p) => girisVektoru(h, p));
  const ortak = (i: number): number | null => {
    const ilk = vs[0]?.[i];
    return ilk !== undefined && vs.every((v) => Math.abs((v[i] ?? 0) - ilk) < 0.05) ? ilk : null;
  };
  return { x: ortak(0), y: ortak(1), z: ortak(2) };
}

export const parcaParcaMi = (h: SahneHareketi): boolean => (h.kaymalar?.length ?? 0) > 0;

/* ---------------- taslak adımlarıyla sahne (3846 1b) ---------------- */

// Metin ve kontrol sekmesinde adım eklenince, silinince ya da taşınınca hareket adımın anahtarıyla gider (sahne sırası adım sırasıdır).
// Silinen adımın hareketi düşer; kaç adımın hareketi düştüğü uyarı için döner.
export function adimlariYenidenSirala(
  adimlar: readonly SahneAdimi[], eskiAnahtarlar: readonly string[], yeniAnahtarlar: readonly string[],
): { adimlar: SahneAdimi[]; dusen: number } {
  let dusen = 0;
  const yeni = adimlar.flatMap((a) => {
    const i = yeniAnahtarlar.indexOf(eskiAnahtarlar[a.sira - 1] ?? '');
    if (i < 0) { if (a.hareket.parcalar.length > 0) dusen += 1; return []; }
    return [{ ...a, sira: i + 1 }];
  });
  return { adimlar: yeni.sort((x, y) => x.sira - y.sira), dusen };
}

// Stüdyonun kendi koyduğu sınır ve okuma hataları (medya sınırı, 10 MB, iptal): ileti kullanıcıya olduğu gibi gösterilir.
export class StudyoHatasi extends Error {}
