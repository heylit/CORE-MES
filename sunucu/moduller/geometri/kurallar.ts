// Geometri kuralları: saf hesap, veritabanı ve saat yok. Ölçüler mm.

import { GEOMETRI_CEP_TURLERI, GEOMETRI_TEMEL_OZELLIK_TURLERI, GEOMETRI_YUZ_TURLERI, HAM_STOK_FORMLARI } from '#paylasilan/sozlesme/geometri.ts';
import type { GeometriDelikDibi, GeometriGrupTuru, GeometriIsoGrubu, GeometriOzellikTuru, GeometriTalasliAdim, GeometriTanimaDurumu } from '#paylasilan/sozlesme/geometri.ts';

// Güvenilmeyen girdi sınırları (VARSAYIM, kart 1441; geri alma ucuz).
export const DOSYA_EN_BUYUK_BAYT = 200 * 1024 * 1024;
export const IS_SURE_SINIRI_MS = 120_000;
export const SUREC_BELLEK_ESIGI_BAYT = 2 * 1024 * 1024 * 1024;
export const EN_COK_DENEME = 3;
export const HATA_METNI_EN_UZUN = 500;
export const TUR_BASINA_EN_COK_IS = 5;
export const MOTOR = 'occt-import-js@0.0.23';
// Kesin yüz türü (1923 b, 1983 a): ölçüler üçgen ağından kalır, yüz türü ve parametreleri B-rep'ten okunur.
export const YUZ_MOTORU = 'libcascade@3.1.0';
// Özellik tanımanın sürümü (4408): 1 yalnız delik, kademe, havşa, pah ve radyüs; 2 cep ve kanal türleri. Artınca eski modeller arka
// planda yeniden okunur.
export const TANIMA_SURUMU = 2;
// Bu sayıdan çok yüzlü modelde yüz listesi yazılmaz (VARSAYIM, kart 1984; geri alma ucuz): tablo ve yanıt büyüklüğü sınırlı kalır.
export const YUZ_EN_COK = 20_000;

export const ILETILER = {
  dosyaYok: 'Model dosyası Çizim Merkezi\'nde bulunamadı (belge arşivde ya da revizyon değişti).',
  dosyaBuyuk: `Model dosyası ${String(DOSYA_EN_BUYUK_BAYT / 1024 / 1024)} MB sınırını aşıyor.`,
  bicimYanlis: 'Dosya STEP ya da IGES biçiminde görünmüyor.',
  okunamadi: 'Model okunamadı (dosya bozuk ya da desteklenmeyen içerik).',
  bosModel: 'Modelde katı ya da yüzey yok.',
  sureAsimi: `Hesap ${String(IS_SURE_SINIRI_MS / 1000)} saniyede bitmedi.`,
  surecDustu: 'Hesap süreci beklenmedik biçimde kapandı.',
  modelYok: 'Bu revizyon bir malzeme kartına bağlı, yayındaki STEP ya da IGES modeli değil.',
} as const;

export type DosyaTuru = 'step' | 'iges';

export const YUZ_TURLERI = GEOMETRI_YUZ_TURLERI;
export type YuzTuru = (typeof YUZ_TURLERI)[number];

const GEOM_ABS: Readonly<Record<string, YuzTuru>> = {
  GeomAbs_Plane: 'duzlem', GeomAbs_Cylinder: 'silindir', GeomAbs_Cone: 'koni', GeomAbs_Sphere: 'kure', GeomAbs_Torus: 'torus',
  GeomAbs_BezierSurface: 'bezier', GeomAbs_BSplineSurface: 'bspline', GeomAbs_SurfaceOfRevolution: 'donel',
  GeomAbs_SurfaceOfExtrusion: 'ekstruzyon', GeomAbs_OffsetSurface: 'ofset',
};
export function yuzTuru(geomAbs: string): YuzTuru {
  return GEOM_ABS[geomAbs] ?? 'diger';
}

// B-rep yüzü. ters: yüz yönü yüzeyin doğal normalinin tersi (delik ile mil ayrımı bunu ister). yaricap: silindir ve küre yarıçapı, koninin
// eksen konumundaki yarıçapı, torusun büyük yarıçapı; ikinciYaricap yalnız torusun küçük yarıçapı; yariAci koninin yarı açısı (derece).
// eksen ve konum silindir, koni ve torusta eksen yönü ve eksen üstündeki nokta, kürede konum merkezdir. Türün taşımadığı alan null'dır.
export interface Yuz {
  tur: YuzTuru;
  ters: boolean;
  alanMm2: number;
  yaricapMm: number | null;
  ikinciYaricapMm: number | null;
  yariAciDerece: number | null;
  eksen: [number, number, number] | null;
  konum: [number, number, number] | null;
}

export function yuzSayilari(yuzler: readonly Yuz[]): Partial<Record<YuzTuru, number>> {
  const s: Partial<Record<YuzTuru, number>> = {};
  for (const y of yuzler) s[y.tur] = (s[y.tur] ?? 0) + 1;
  return s;
}

// Dosyanın başı biçimiyle tutmalı: STEP "ISO-10303-21", IGES 80 sütunluk satırın 73. sütununda 'S' (başlangıç bölümü).
export function bicimDenetimi(tur: DosyaTuru, bas: Uint8Array): string | null {
  const metin = Buffer.from(bas.subarray(0, 256)).toString('latin1');
  if (tur === 'step') return metin.trimStart().startsWith('ISO-10303-21') ? null : ILETILER.bicimYanlis;
  return metin.length >= 73 && metin[72] === 'S' ? null : ILETILER.bicimYanlis;
}

export function hataMetniKisalt(metin: string): string {
  const t = metin.trim() || ILETILER.okunamadi;
  return t.length <= HATA_METNI_EN_UZUN ? t : `${t.slice(0, HATA_METNI_EN_UZUN - 1)}…`;
}

// Kalıcı hata (biçim, boş model, okunamayan dosya) yinelenmez; geçici olan (süre, süreç düşmesi) EN_COK_DENEME'ye kadar yinelenir.
export function hataSonrasiDurum(denemeSayisi: number, kalici: boolean): 'bekliyor' | 'hata' {
  return kalici || denemeSayisi >= EN_COK_DENEME ? 'hata' : 'bekliyor';
}

export interface UcgenAgi {
  // x, y, z ardışık; indeks üçlüleri üçgendir.
  konum: ArrayLike<number>;
  indeks: ArrayLike<number>;
}

export interface Olcum {
  kutu: { x: number; y: number; z: number };
  // cap: uzun eksen (a) çevresinde parçayı kapsayan en küçük dairenin çapı (döner parçada parçanın çapı).
  obb: { a: number; b: number; c: number; cap: number; yon: [number, number, number][] };
  hacimMm3: number | null;
  alanMm2: number;
  govdeSayisi: number;
  kapali: boolean;
  ucgenSayisi: number;
}

type V3 = [number, number, number];

const nokta = (k: ArrayLike<number>, i: number): V3 => [k[i * 3] as number, k[i * 3 + 1] as number, k[i * 3 + 2] as number];
const cikar = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const capraz = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const ic = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Ağ kapalıysa her kenarı çift sayıda üçgen paylaşır. Konum aynı olan köşeler birleştirilir (OCCT yüz başına köşe çoğaltır). Çoğu kenar
// iki üçgendedir; matkap ucunun tepesi gibi birden çok yüzün bir noktada buluştuğu yerde aynı kenar dört üçgende olur ve katı yine
// kapalıdır. Tek sayıda üçgende kalan kenar açık sınırdır.
function kapaliMi(ag: UcgenAgi, anahtar: (i: number) => string): boolean {
  const sayac = new Map<string, number>();
  const ix = ag.indeks;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const k = [anahtar(ix[t] as number), anahtar(ix[t + 1] as number), anahtar(ix[t + 2] as number)];
    for (let j = 0; j < 3; j++) {
      const a = k[j] as string, b = k[(j + 1) % 3] as string;
      if (a === b) continue;
      const kenar = a < b ? `${a}|${b}` : `${b}|${a}`;
      sayac.set(kenar, (sayac.get(kenar) ?? 0) + 1);
    }
  }
  if (sayac.size === 0) return false;
  for (const n of sayac.values()) if (n % 2 !== 0) return false;
  return true;
}

// Simetrik 3x3 matrisin özvektörleri (Jacobi dönüşleri). Sütunlar özvektördür.
export function ozvektorler(m: number[][]): V3[] {
  const a = m.map((r) => [...r]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let tur = 0; tur < 50; tur++) {
    let p = 0, q = 1, en = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const d = Math.abs(a[i]![j]!);
      if (d > en) { en = d; p = i; q = j; }
    }
    if (en < 1e-12) break;
    const teta = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!);
    const t = Math.sign(teta || 1) / (Math.abs(teta) + Math.sqrt(teta * teta + 1));
    const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) {
      const akp = a[k]![p]!, akq = a[k]![q]!;
      a[k]![p] = c * akp - s * akq; a[k]![q] = s * akp + c * akq;
    }
    for (let k = 0; k < 3; k++) {
      const apk = a[p]![k]!, aqk = a[q]![k]!;
      a[p]![k] = c * apk - s * aqk; a[q]![k] = s * apk + c * aqk;
    }
    for (let k = 0; k < 3; k++) {
      const vkp = v[k]![p]!, vkq = v[k]![q]!;
      v[k]![p] = c * vkp - s * vkq; v[k]![q] = s * vkp + c * vkq;
    }
  }
  return [0, 1, 2].map((j) => [v[0]![j]!, v[1]![j]!, v[2]![j]!] as V3);
}

const birim = (a: V3): V3 => { const u = Math.hypot(...a); return [a[0] / u, a[1] / u, a[2] / u]; };

type V2 = [number, number];

// Dışbükey zarf (monoton zincir); sıralama girdinin kopyasındadır.
function zarf2B(noktalar: readonly V2[]): V2[] {
  const iz = [...noktalar].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const yon = (o: V2, a: V2, b: V2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const alt: V2[] = [], ust: V2[] = [];
  for (const p of iz) { while (alt.length >= 2 && yon(alt[alt.length - 2]!, alt[alt.length - 1]!, p) <= 0) alt.pop(); alt.push(p); }
  for (let i = iz.length - 1; i >= 0; i--) { const p = iz[i]!; while (ust.length >= 2 && yon(ust[ust.length - 2]!, ust[ust.length - 1]!, p) <= 0) ust.pop(); ust.push(p); }
  const z = [...alt.slice(0, -1), ...ust.slice(0, -1)];
  return z.length > 0 ? z : iz.slice(0, 1);
}

interface Daire { x: number; y: number; r: number }
const icinde = (d: Daire, p: V2): boolean => Math.hypot(p[0] - d.x, p[1] - d.y) <= d.r * (1 + 1e-12) + 1e-9;
const ikiNoktadan = (a: V2, b: V2): Daire => ({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2 });
function ucNoktadan(a: V2, b: V2, c: V2): Daire {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) {
    const adaylar = [ikiNoktadan(a, b), ikiNoktadan(a, c), ikiNoktadan(b, c)];
    return adaylar.reduce((en, x) => (x.r > en.r ? x : en));
  }
  const a2 = a[0] ** 2 + a[1] ** 2, b2 = b[0] ** 2 + b[1] ** 2, c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}

// Noktaları kapsayan en küçük daire (artımlı Welzl, zarf üzerinde). Çubuk hamı için: parça uzun ekseni çevresinde bu çapa sığar.
export function kapsayanDaireCapi(noktalar: readonly V2[]): number {
  const z = zarf2B(noktalar);
  if (z.length === 0) return 0;
  let d: Daire = { x: z[0]![0], y: z[0]![1], r: 0 };
  for (let i = 1; i < z.length; i++) {
    if (icinde(d, z[i]!)) continue;
    d = { x: z[i]![0], y: z[i]![1], r: 0 };
    for (let j = 0; j < i; j++) {
      if (icinde(d, z[j]!)) continue;
      d = ikiNoktadan(z[i]!, z[j]!);
      for (let k = 0; k < j; k++) if (!icinde(d, z[k]!)) d = ucNoktadan(z[i]!, z[j]!, z[k]!);
    }
  }
  return 2 * d.r;
}

// Sabit eksen n için dik düzlemdeki en küçük alanlı dikdörtgen: izdüşümün dışbükey zarfı üzerinde döner kumpas (zarfın bir kenarına
// hizalı dikdörtgenlerden biri en küçüktür). Dönen: üç kenar ve eksenler.
function sabitEksenliKutu(noktalar: readonly V3[], n: V3): { kenar: V3; yon: V3[] } {
  const ref: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = birim(capraz(n, ref)), v = capraz(n, u);
  let enN = Infinity, ustN = -Infinity;
  const iz: V2[] = noktalar.map((p) => {
    const d = ic(p, n);
    if (d < enN) enN = d;
    if (d > ustN) ustN = d;
    return [ic(p, u), ic(p, v)];
  });
  const zarf = zarf2B(iz);
  let en = { alan: Infinity, g: 0, y: 0, aci: [1, 0] as [number, number] };
  const kenarlar: [number, number][] = zarf.length < 2 ? [[1, 0]] : zarf.map((p, i) => {
    const q = zarf[(i + 1) % zarf.length]!;
    return [q[0] - p[0], q[1] - p[1]];
  });
  for (const [dx, dy] of kenarlar) {
    const l = Math.hypot(dx, dy);
    if (l === 0) continue;
    const ex: [number, number] = [dx / l, dy / l];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of zarf.length ? zarf : iz) {
      const x = p[0] * ex[0] + p[1] * ex[1], y = -p[0] * ex[1] + p[1] * ex[0];
      if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y;
    }
    const alan = (a1 - a0) * (b1 - b0);
    if (alan < en.alan) en = { alan, g: a1 - a0, y: b1 - b0, aci: ex };
  }
  const e1 = birim([u[0] * en.aci[0] + v[0] * en.aci[1], u[1] * en.aci[0] + v[1] * en.aci[1], u[2] * en.aci[0] + v[2] * en.aci[1]]);
  const e2 = capraz(n, e1);
  return { kenar: [en.g, en.y, ustN - enN], yon: [e1, e2, n] };
}

const yuvarla = (x: number, basamak = 4): number => {
  const k = 10 ** basamak;
  return Math.round(x * k) / k;
};

// Döndürülmüş kutu: aday eksenlerin (model eksenleri ve yüzey ağırlıklı ana bileşenler) her biri sabit tutulup dik düzlemde en küçük
// dikdörtgen aranır; hacmi en küçük olan seçilir. Bir ekseni bu adaylardan birine hizalı parçada (prizmatik, döner, ekstrüzyon) kesin
// sonuç verir; genel en küçük kutu değildir (VARSAYIM: ham önerisi için yeterli).
function donukKutu(aglar: readonly UcgenAgi[]): Olcum['obb'] {
  let alan = 0;
  const m: V3 = [0, 0, 0];
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const noktalar: V3[] = [];
  for (const ag of aglar) {
    for (let i = 0; i * 3 < ag.konum.length; i++) noktalar.push(nokta(ag.konum, i));
    const ix = ag.indeks;
    for (let t = 0; t + 2 < ix.length; t += 3) {
      const a = nokta(ag.konum, ix[t] as number), b = nokta(ag.konum, ix[t + 1] as number), d = nokta(ag.konum, ix[t + 2] as number);
      const s = Math.hypot(...capraz(cikar(b, a), cikar(d, a))) / 2;
      if (s === 0) continue;
      alan += s;
      // Üçgen yüzeyi üzerinde birinci ve ikinci moment (kesin): ∫p = s·Σp/3, ∫ppᵀ = s/12·(Σpᵢpᵢᵀ + ΣpΣpᵀ).
      const top: V3 = [a[0] + b[0] + d[0], a[1] + b[1] + d[1], a[2] + b[2] + d[2]];
      for (let i = 0; i < 3; i++) {
        m[i] = (m[i] as number) + (s * (top[i] as number)) / 3;
        for (let j = 0; j < 3; j++) {
          const kare = a[i]! * a[j]! + b[i]! * b[j]! + d[i]! * d[j]!;
          c[i]![j] = c[i]![j]! + (s / 12) * (kare + top[i]! * top[j]!);
        }
      }
    }
  }
  const adaylar: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (alan > 0) {
    const ort = m.map((x) => x / alan) as V3;
    adaylar.push(...ozvektorler(c.map((r, i) => r.map((x, j) => x / alan - (ort[i] as number) * (ort[j] as number)))));
  }
  let en: { kenar: V3; yon: V3[] } | null = null;
  for (const n of adaylar) {
    const k = sabitEksenliKutu(noktalar, birim(n));
    if (en === null || k.kenar[0] * k.kenar[1] * k.kenar[2] < en.kenar[0] * en.kenar[1] * en.kenar[2] - 1e-9) en = k;
  }
  const sirali = [0, 1, 2].map((i) => ({ k: en!.kenar[i] as number, y: en!.yon[i] as V3 })).sort((x, y) => y.k - x.k);
  const u = sirali[1]!.y, v = sirali[2]!.y;
  const cap = kapsayanDaireCapi(noktalar.map((p) => [ic(p, u), ic(p, v)] as V2));
  return {
    a: yuvarla(sirali[0]!.k), b: yuvarla(sirali[1]!.k), c: yuvarla(sirali[2]!.k), cap: yuvarla(cap),
    yon: sirali.map((s) => s.y.map((x) => yuvarla(x, 8) + 0) as [number, number, number]),
  };
}

// Ağ başına bir gövde sayılır (OCCT çıktısında her katı ayrı ağ). Hacim, kapalı ağda işaretli dört yüzlü toplamıdır.
export function agOlcumu(aglar: readonly UcgenAgi[]): Olcum | null {
  const dolu = aglar.filter((a) => a.indeks.length >= 3 && a.konum.length >= 9);
  if (dolu.length === 0) return null;
  const en = [Infinity, Infinity, Infinity], ust = [-Infinity, -Infinity, -Infinity];
  let hacim = 0, alan = 0, ucgen = 0, kapali = true;
  for (const ag of dolu) {
    const k = ag.konum;
    for (let i = 0; i < k.length; i += 3) for (let e = 0; e < 3; e++) {
      const d = k[i + e] as number;
      if (d < (en[e] as number)) en[e] = d;
      if (d > (ust[e] as number)) ust[e] = d;
    }
    let agHacmi = 0;
    for (let t = 0; t + 2 < ag.indeks.length; t += 3) {
      const a = nokta(k, ag.indeks[t] as number), b = nokta(k, ag.indeks[t + 1] as number), c = nokta(k, ag.indeks[t + 2] as number);
      agHacmi += ic(a, capraz(b, c)) / 6;
      alan += Math.hypot(...capraz(cikar(b, a), cikar(c, a))) / 2;
      ucgen++;
    }
    hacim += Math.abs(agHacmi);
    if (kapali) kapali = kapaliMi(ag, (i) => nokta(k, i).map((x) => x.toFixed(6)).join(','));
  }
  return {
    kutu: { x: yuvarla((ust[0] as number) - (en[0] as number)), y: yuvarla((ust[1] as number) - (en[1] as number)), z: yuvarla((ust[2] as number) - (en[2] as number)) },
    obb: donukKutu(dolu),
    hacimMm3: kapali && hacim > 0 ? yuvarla(hacim) : null,
    alanMm2: yuvarla(alan),
    govdeSayisi: dolu.length,
    kapali,
    ucgenSayisi: ucgen,
  };
}

// Ham önerisi: döndürülmüş kutunun her kenarına iki yüzün payı eklenir.
export function enAzHam(obb: { a: number; b: number; c: number }, payMm: number): { a: number; b: number; c: number } {
  return { a: yuvarla(obb.a + 2 * payMm), b: yuvarla(obb.b + 2 * payMm), c: yuvarla(obb.c + 2 * payMm) };
}

// Stok ölçüsüne yuvarlama (1433 a): ölçü adları Malzemeler'in hammadde formlarındakiyle aynıdır (çubuk d,l; altıgen s,l; lama a,b,l;
// levha t,w,l; blok a,b,h; boru D,t,l; disk d,t). Kutu profil, köşebent, tel ve rulo parçanın yönüyle eşlenemediği için önerilmez.
// 3321-1: Malzemeler sihirbazının "3B modelden öner"i de bu hesabı kullanır (tek hesap); sihirbaz yalnız standart ölçüye yuvarlar.
export const STOK_FORMLARI = HAM_STOK_FORMLARI;
export type StokFormu = (typeof HAM_STOK_FORMLARI)[number];
const FORM_OLCULERI: Record<StokFormu, readonly string[]> = {
  cubuk: ['d', 'l'], altigen: ['s', 'l'], lama: ['a', 'b', 'l'], levha: ['t', 'w', 'l'], blok: ['a', 'b', 'h'], boru: ['D', 't', 'l'], disk: ['d', 't'],
};

// ---- Dönme ekseni (3321-1) ----
// Çap bugüne dek yalnız uzun eksen çevresinde ölçülüyordu; flanş, burç ve diskte dönme ekseni kısa kenardır ve çubuk yanlış yönde
// (Ø110 x 107 gibi) önerilirdi. Dönme ekseni B-rep yüzlerinden bulunur: dışbükey silindirlerin (ters değil: normal eksenden dışa)
// alanca baskın ekseni döndürülmüş kutunun bir kenarına DONEL_ACI_DERECE içinde hizalıysa ve en büyük dışbükey silindir öbür iki kenarı
// kapsıyorsa (DONEL_KAPSAMA) parça o eksende döner. Eşikler VARSAYIM (3321 kartı; geri alma ucuz). Yüz özeti yoksa null: eski kural.
export const DONEL_ACI_DERECE = 5;
export const DONEL_ALAN_PAYI = 0.3;
export const DONEL_KAPSAMA = 0.97;
// Eş eksenli iç silindirlerin boyları toplamı parça boyunun bu oranını geçerse delik boydan boyadır (boru için).
export const DONEL_DELIK_BOY_ORANI = 0.9;
const EKSEN_UZAKLIGI_MM = 0.5;

export type KutuKenari = 'a' | 'b' | 'c';
const KENARLAR: readonly KutuKenari[] = ['a', 'b', 'c'];
export interface DonelYuz {
  tur: YuzTuru; ters: boolean; alanMm2: number; yaricapMm: number | null;
  eksen: readonly number[] | null; konum: readonly number[] | null;
}
// capMm: dönme ekseni çevresinde parçayı kapsayan çap; boyMm: eksen boyunca parça boyu; icCapMm: boydan boya eş eksenli deliğin en dar
// çapı (yoksa null).
export interface DonelEksen { kenar: KutuKenari; capMm: number; boyMm: number; icCapMm: number | null }

const v3 = (x: readonly number[]): V3 => [x[0] ?? 0, x[1] ?? 0, x[2] ?? 0];
function eksenUzakligi(p1: V3, p2: V3, d: V3): number {
  const f = cikar(p1, p2), t = ic(f, d);
  return Math.hypot(f[0] - t * d[0], f[1] - t * d[1], f[2] - t * d[2]);
}

export function donelEksen(
  obb: { a: number; b: number; c: number; yon: readonly (readonly number[])[] }, yuzler: readonly DonelYuz[],
): DonelEksen | null {
  const sil = yuzler.filter((y) => y.tur === 'silindir' && y.yaricapMm !== null && y.yaricapMm > 0 && y.eksen !== null && Math.hypot(...v3(y.eksen)) > 0);
  const dis = sil.filter((y) => !y.ters);
  const toplam = dis.reduce((s, y) => s + y.alanMm2, 0);
  if (toplam <= 0) return null;
  const esik = Math.cos((DONEL_ACI_DERECE * Math.PI) / 180);
  const kenar = { a: obb.a, b: obb.b, c: obb.c };
  let en: { k: KutuKenari; alan: number; dir: V3; enBuyuk: DonelYuz } | null = null;
  KENARLAR.forEach((k, i) => {
    const dir = birim(v3(obb.yon[i] ?? [0, 0, 0]));
    const hizali = (y: DonelYuz) => Math.abs(ic(birim(v3(y.eksen!)), dir)) >= esik;
    const uyan = dis.filter(hizali);
    const alan = uyan.reduce((s, y) => s + y.alanMm2, 0);
    if (uyan.length === 0 || alan < DONEL_ALAN_PAYI * toplam) return;
    const enBuyuk = uyan.reduce((x, y) => (y.yaricapMm! > x.yaricapMm! ? y : x));
    const obur = KENARLAR.filter((x) => x !== k).map((x) => kenar[x]);
    if (2 * enBuyuk.yaricapMm! < DONEL_KAPSAMA * Math.max(...obur)) return;
    if (en === null || alan > en.alan) en = { k, alan, dir, enBuyuk };
  });
  if (en === null) return null;
  const s: { k: KutuKenari; dir: V3; enBuyuk: DonelYuz } = en;
  const boy = kenar[s.k];
  const obur = KENARLAR.filter((x) => x !== s.k).map((x) => kenar[x]);
  const merkez = s.enBuyuk.konum === null ? null : v3(s.enBuyuk.konum);
  // İç delik: eş eksenli (aynı doğrultu, eksen çizgileri EKSEN_UZAKLIGI_MM içinde) içbükey silindirler; boyları toplamı boydan boya mı.
  const icler = merkez === null ? [] : sil.filter((y) => y.ters && y.konum !== null
    && Math.abs(ic(birim(v3(y.eksen!)), s.dir)) >= esik && eksenUzakligi(v3(y.konum), merkez, s.dir) <= EKSEN_UZAKLIGI_MM);
  const icBoy = icler.reduce((t, y) => t + y.alanMm2 / (2 * Math.PI * y.yaricapMm!), 0);
  const icCap = icler.length > 0 && icBoy >= DONEL_DELIK_BOY_ORANI * boy ? 2 * Math.min(...icler.map((y) => y.yaricapMm!)) : null;
  return { kenar: s.k, capMm: yuvarla(Math.max(2 * s.enBuyuk.yaricapMm!, ...obur)), boyMm: yuvarla(boy), icCapMm: icCap === null ? null : yuvarla(icCap) };
}

// ---- Form başına gerek (3321-1) ----
// Ham ölçüleri (pay eklenmiş): L, B, C döndürülmüş kutu kenarları; D dönme ekseni çevresindeki çap; boy eksen boyunca uzunluk (dönel
// değilse uzun kenar ve çap uzun eksen çevresindedir: eski kural). Kesilen formlarda kesim boyu boy + kesme payıdır.
export interface HamGeregi {
  payMm: number; kesmeMm: number; donel: DonelEksen | null;
  L: number; B: number; C: number; D: number; boy: number; icCap: number | null;
  // Levhaya uygun ince parça mı: dönel değil, kalınlık kısa kenarın LEVHA_KALINLIK_ORANI'ndan ve LEVHA_EN_KALIN_MM'den az. Dönel parça
  // tornada çubuk ya da diskten çıkar; plakadan kesmek önerilmez (kullanıcı 16.11: "plaka öneriyor gereksiz").
  levhaUygun: boolean;
}
export const LEVHA_KALINLIK_ORANI = 1 / 3;
export const LEVHA_EN_KALIN_MM = 30;
export const LEVHA_KESIM_ADIMI_MM = 5;
export const HAM_KESME_VARSAYILAN_MM = 3;

export function hamGeregi(obb: { a: number; b: number; c: number; cap: number }, payMm: number, kesmeMm: number, donel: DonelEksen | null): HamGeregi {
  const p = 2 * payMm;
  return {
    payMm, kesmeMm, donel,
    L: obb.a + p, B: obb.b + p, C: obb.c + p,
    D: (donel?.capMm ?? obb.cap) + p, boy: (donel?.boyMm ?? obb.a) + p,
    icCap: donel?.icCapMm == null || donel.icCapMm - p <= 0 ? null : donel.icCapMm - p,
    levhaUygun: donel === null && obb.c <= obb.b * LEVHA_KALINLIK_ORANI + AYNI && obb.c <= LEVHA_EN_KALIN_MM + AYNI,
  };
}

const DONEL_FORMLAR: ReadonlySet<StokFormu> = new Set(['cubuk', 'altigen', 'boru', 'disk']);
const yukari5 = (x: number): number => Math.ceil(x / LEVHA_KESIM_ADIMI_MM - AYNI) * LEVHA_KESIM_ADIMI_MM;
const daire = (d: number): number => (Math.PI * d ** 2) / 4;
const altigenAlani = (s: number): number => (Math.sqrt(3) / 2) * s ** 2;

export type FormNedeni = 'donel-degil' | 'delik-yok' | 'plaka-degil';
// Formun en az ölçüsü (kart yokken ne gerektiği); uygun değilse olcu null ve neden dolu.
export interface FormGeregi {
  form: StokFormu; neden: FormNedeni | null; olcu: Record<string, number> | null;
  kesimBoyuMm: number | null; kesimEnMm: number | null; hamHacimMm3: number | null;
}

function formUygunlugu(g: HamGeregi, form: StokFormu): FormNedeni | null {
  if (form === 'levha') return g.levhaUygun ? null : 'plaka-degil';
  if (form === 'disk') return g.donel !== null && g.boy <= g.D + AYNI ? null : 'donel-degil';
  if (form === 'boru') return g.donel === null ? 'donel-degil' : g.icCap === null ? 'delik-yok' : null;
  return null;
}

export function formGerekleri(g: HamGeregi): FormGeregi[] {
  const kesim = g.boy + g.kesmeMm;
  const levhaEn = yukari5(g.B + g.kesmeMm), levhaBoy = yukari5(g.L + g.kesmeMm);
  return STOK_FORMLARI.map((form): FormGeregi => {
    const neden = formUygunlugu(g, form);
    if (neden !== null) return { form, neden, olcu: null, kesimBoyuMm: null, kesimEnMm: null, hamHacimMm3: null };
    const t = (olcu: Record<string, number>, kb: number | null, ke: number | null, h: number): FormGeregi => ({
      form, neden: null, olcu: Object.fromEntries(Object.entries(olcu).map(([k, v]) => [k, yuvarla(v)])),
      kesimBoyuMm: kb === null ? null : yuvarla(kb), kesimEnMm: ke === null ? null : yuvarla(ke), hamHacimMm3: yuvarla(h),
    });
    if (form === 'cubuk') return t({ d: g.D }, kesim, null, daire(g.D) * kesim);
    if (form === 'altigen') return t({ s: g.D }, kesim, null, altigenAlani(g.D) * kesim);
    if (form === 'lama') return t({ a: g.B, b: g.C }, g.L + g.kesmeMm, null, g.B * g.C * (g.L + g.kesmeMm));
    if (form === 'levha') return t({ t: g.C }, levhaBoy, levhaEn, g.C * levhaEn * levhaBoy);
    if (form === 'blok') return t({ a: g.L, b: g.B, h: g.C }, null, null, g.L * g.B * g.C);
    if (form === 'disk') return t({ d: g.D, t: g.boy }, null, null, daire(g.D) * g.boy);
    const et = (g.D - g.icCap!) / 2;
    return t({ D: g.D, t: et }, kesim, null, (daire(g.D) - daire(g.icCap!)) * kesim);
  });
}

export interface StokAdayi {
  malzemeNo: number; kod: string; ad: string | null; kalite: string | null; form: string; olcu: Readonly<Record<string, unknown>>;
  aile?: string | null; kaliteKodu?: string | null; yogunluk?: number | null;
}
export interface StokOnerisi {
  malzemeNo: number; kod: string; ad: string | null; kalite: string | null; form: StokFormu; olcu: Record<string, number>;
  // 1480: kalite yoğunluğu (g/cm³) sunucunun bildiği yerden; null ise ekran aile ve kalite koduyla Malzemeler tablosundan bulur.
  aile: string | null; kaliteKodu: string | null; yogunluk: number | null;
  // Çubuk, altıgen, lama, boru ve levhada kesilecek parça boyu (boy + kesme payı); blok ve diskte null (bütün kullanılır).
  kesimBoyuMm: number | null;
  // Yalnız levhada: plakadan kesilen parçanın eni.
  kesimEnMm: number | null;
  // Kullanılan ham parçanın hacmi; formlar arası sıra bununla (en az talaş önce).
  hamHacimMm3: number;
  // Hamın boy ekseni (döndürülmüş kutu kenarı): dönel formlarda dönme ekseni, öbürlerinde uzun kenar.
  eksen: KutuKenari;
}

const AYNI = 1e-9;
const sigar = (x: number, gereken: number) => x + AYNI >= gereken;

function olcuOku(form: StokFormu, ham: Readonly<Record<string, unknown>>): Record<string, number> | null {
  const o: Record<string, number> = {};
  for (const k of FORM_OLCULERI[form]) {
    const v = ham[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
    o[k] = v;
  }
  return o;
}

// Kartın formda kullanılan ham hacmi ve kesimi; sığmıyorsa null.
function kartaSigar(g: HamGeregi, form: StokFormu, o: Record<string, number>): { hacim: number; kesim: number | null; en: number | null } | null {
  const kesim = g.boy + g.kesmeMm;
  if (form === 'cubuk') return sigar(o['d']!, g.D) && sigar(o['l']!, kesim) ? { hacim: daire(o['d']!) * kesim, kesim, en: null } : null;
  // Altıgenin iç teğet dairesi anahtar ağzıdır: kapsayan daire buna sığmalı.
  if (form === 'altigen') return sigar(o['s']!, g.D) && sigar(o['l']!, kesim) ? { hacim: altigenAlani(o['s']!) * kesim, kesim, en: null } : null;
  if (form === 'lama') {
    const gen = Math.max(o['a']!, o['b']!), kal = Math.min(o['a']!, o['b']!), k = g.L + g.kesmeMm;
    return sigar(gen, g.B) && sigar(kal, g.C) && sigar(o['l']!, k) ? { hacim: gen * kal * k, kesim: k, en: null } : null;
  }
  if (form === 'levha') {
    const en = yukari5(g.B + g.kesmeMm), boy = yukari5(g.L + g.kesmeMm);
    const u = Math.max(o['w']!, o['l']!), e = Math.min(o['w']!, o['l']!);
    return sigar(o['t']!, g.C) && sigar(u, boy) && sigar(e, en) ? { hacim: o['t']! * en * boy, kesim: boy, en } : null;
  }
  if (form === 'blok') {
    const s = [o['a']!, o['b']!, o['h']!].sort((x, y) => y - x);
    return sigar(s[0]!, g.L) && sigar(s[1]!, g.B) && sigar(s[2]!, g.C) ? { hacim: s[0]! * s[1]! * s[2]!, kesim: null, en: null } : null;
  }
  if (form === 'disk') return sigar(o['d']!, g.D) && sigar(o['t']!, g.boy) ? { hacim: daire(o['d']!) * o['t']!, kesim: null, en: null } : null;
  const icCap = o['D']! - 2 * o['t']!;
  return g.icCap !== null && icCap > 0 && sigar(o['D']!, g.D) && sigar(g.icCap, icCap) && sigar(o['l']!, kesim)
    ? { hacim: (daire(o['D']!) - daire(icCap)) * kesim, kesim, en: null } : null;
}

// Ölçüsü eksik ya da sıfır olan aday önerilmez (uydurulmaz). Forma uygun olmayan parçada (levha kalın parçada, disk ve boru dönel
// olmayanda) o formun kartı önerilmez. Her formda sığan en küçük kart; sığmayan aday yoksa boş liste.
export function stokEslestir(g: HamGeregi, adaylar: readonly StokAdayi[]): StokOnerisi[] {
  const enIyi = new Map<StokFormu, StokOnerisi>();
  for (const aday of adaylar) {
    if (!(STOK_FORMLARI as readonly string[]).includes(aday.form)) continue;
    const form = aday.form as StokFormu;
    if (formUygunlugu(g, form) !== null) continue;
    const o = olcuOku(form, aday.olcu);
    if (o === null) continue;
    const s = kartaSigar(g, form, o);
    if (s === null) continue;
    const onceki = enIyi.get(form);
    if (onceki !== undefined && onceki.hamHacimMm3 <= s.hacim) continue;
    enIyi.set(form, {
      malzemeNo: aday.malzemeNo, kod: aday.kod, ad: aday.ad, kalite: aday.kalite, form, olcu: o,
      aile: aday.aile ?? null, kaliteKodu: aday.kaliteKodu ?? null, yogunluk: aday.yogunluk ?? null,
      kesimBoyuMm: s.kesim === null ? null : yuvarla(s.kesim), kesimEnMm: s.en === null ? null : yuvarla(s.en), hamHacimMm3: yuvarla(s.hacim),
      eksen: DONEL_FORMLAR.has(form) ? g.donel?.kenar ?? 'a' : 'a',
    });
  }
  return [...enIyi.values()].sort((x, y) => x.hamHacimMm3 - y.hamHacimMm3);
}

// Sığan kart olmayan formda en yakın kart: kart ölçüsünün gerekene oranının en küçüğü en büyük olan (en az eksik). eksik, yetmeyen
// ölçü adlarıdır. Uygun olmayan formda ya da kartı hiç olmayan formda null.
export interface EnYakinKart { malzemeNo: number; kod: string; olcu: Record<string, number>; eksik: string[] }
export function enYakinKart(g: HamGeregi, gerek: FormGeregi, adaylar: readonly StokAdayi[]): EnYakinKart | null {
  if (gerek.olcu === null) return null;
  const istenen: Record<string, number> = { ...gerek.olcu };
  if (gerek.kesimBoyuMm !== null) istenen['l'] = gerek.kesimBoyuMm;
  if (gerek.form === 'levha') { istenen['w'] = gerek.kesimEnMm ?? 0; istenen['l'] = gerek.kesimBoyuMm ?? 0; }
  let en: { k: EnYakinKart; oran: number } | null = null;
  for (const aday of adaylar) {
    if (aday.form !== gerek.form) continue;
    const o = olcuOku(gerek.form, aday.olcu);
    if (o === null) continue;
    const eksik: string[] = [];
    let oran = Infinity;
    for (const [k, v] of Object.entries(istenen)) {
      const var_ = o[k];
      if (var_ === undefined || v <= 0) continue;
      // Boruda et kalınlığı fazlası iç çapı daraltır: oran yalnız dış çap ve boya bakar, iç çap kartaSigar'da denetlenir.
      if (gerek.form === 'boru' && k === 't') continue;
      const r = var_ / v;
      if (r + AYNI < 1) eksik.push(k);
      oran = Math.min(oran, r);
    }
    if (eksik.length === 0) continue;
    if (en === null || oran > en.oran) en = { k: { malzemeNo: aday.malzemeNo, kod: aday.kod, olcu: o, eksik }, oran };
  }
  return en?.k ?? null;
}

// ---- Özellik tanıma (kart 2044; 1923 b) ----
// Girdi kesin B-rep yüzleri ve yüz komşuluğudur (hesap süreci libcascade ile çıkarır); kural saf hesaptır. Sonuç yalnız öneridir
// (1704 a ilkesi): rotaya, karta ya da Kalite Merkezi'ne kendiliğinden yazılmaz.

// yan: yüzün dış normali (malzemeden dışarı) eğrilik merkezine mi bakıyor ('ic': delik, iç köşe radyüsü) yoksa ondan uzağa mı ('dis':
// mil, dış kenar radyüsü). Düzlemde null. normal yalnız düzlemde (dış normal). u ve v yüzün parametre aralığıdır: silindirde u açı
// (radyan), v eksen boyunca mm; konide u açı, v doğru boyunca mm.
export interface TanimaYuzu {
  yuz: Yuz;
  yan: 'ic' | 'dis' | null;
  normal: [number, number, number] | null;
  u: [number, number] | null;
  v: [number, number] | null;
  // Yüzün köşe noktaları (mm); düzlem ve silindirde dolu. Cep derinliği duvarın bu noktalardan ölçülen yüksekliğidir.
  koseler?: readonly [number, number, number][];
}
export type KenarTuru = 'icbukey' | 'disbukey' | 'teget' | 'diger';
// a ve b yüzlerin dizideki yeri (0'dan). Aynı yüzün dikiş kenarı ve ikiden çok yüzlü kenar girdiye alınmaz.
// disA ve disB: kenar o yüzün dış sınırında mı (yalnız düzlem yüzde bilinir). İç sınırdaki duvar ada ya da çıkıntıdır, cep duvarı değildir.
export interface YuzKenari { a: number; b: number; tur: KenarTuru; uzunlukMm: number; disA?: boolean | undefined; disB?: boolean | undefined }

export interface Ozellik {
  tur: GeometriOzellikTuru;
  // Bağlı olduğu deliğin sonuç dizisindeki yeri (0'dan); kademe ve havşada dolu.
  ust: number | null;
  capMm: number | null;
  yaricapMm: number | null;
  derinlikMm: number | null;
  aciDerece: number | null;
  genislikMm: number | null;
  boyMm: number | null;
  gecis: boolean | null;
  dip: GeometriDelikDibi | null;
  ic: boolean | null;
  // Cep ve kanalda duvarların birleştiği köşe radyüssüz mü; yaricapMm o zaman null'dır. Öbür türlerde null.
  keskin: boolean | null;
  eksen: [number, number, number] | null;
  konum: [number, number, number] | null;
  // Yüzlerin analizdeki sıra numaraları (1'den).
  yuzler: number[];
}

// Tolerans (VARSAYIM, kart 2044; geri alma ucuz): uzunluk 0,01 mm, eksen yönü 1e-6, tam tur %99.
const UZ_TOL = 0.01;
const YON_TOL = 1e-6;
const TAM_TUR = 2 * Math.PI * 0.99;
// Pah: yüz iki komşusuna 10-80 derece eğik ve iki komşunun arasındaki açıyı böler (2 derece).
const PAH_EN_AZ = 10, PAH_EN_COK = 80, PAH_ACI_TOL = 2;

const derece = (r: number): number => (r * 180) / Math.PI;
const aciArasi = (a: V3, b: V3): number => derece(Math.acos(Math.max(-1, Math.min(1, ic(birim(a), birim(b))))));

// Eksen doğrusu: yön işaretten bağımsız (ilk sıfır olmayan bileşen artı), konum doğrunun orijine en yakın noktası.
interface Dogru { yon: V3; nokta: V3 }
function dogru(eksen: V3, konum: V3): Dogru {
  let y = birim(eksen);
  const ilk = Math.abs(y[0]) > YON_TOL ? y[0] : Math.abs(y[1]) > YON_TOL ? y[1] : y[2];
  if (ilk < 0) y = [-y[0], -y[1], -y[2]];
  const t = ic(konum, y);
  return { yon: y, nokta: [konum[0] - t * y[0], konum[1] - t * y[1], konum[2] - t * y[2]] };
}
const ayniDogru = (a: Dogru, b: Dogru): boolean =>
  Math.abs(ic(a.yon, b.yon)) > 1 - YON_TOL && Math.hypot(...cikar(a.nokta, b.nokta)) < UZ_TOL;
const eksenNoktasi = (d: Dogru, t: number): V3 => [d.nokta[0] + t * d.yon[0], d.nokta[1] + t * d.yon[1], d.nokta[2] + t * d.yon[2]];

// Silindir ya da koninin eksen doğrusu üzerindeki aralığı: t0 < t1, r0 ve r1 o uçlardaki yarıçap.
// Yuvarlak dip: silindirin ucundan dibe kalan pay; yuz düz dibin yeri, bilya uçta null.
interface YuvarlakDip { yuz: number | null; pay: number }
interface Parca {
  dogru: Dogru; tur: 'silindir' | 'koni'; t0: number; t1: number; r0: number; r1: number; yariAci: number | null; yuzler: number[]; kapsam: number;
  altDip?: YuvarlakDip | null; ustDip?: YuvarlakDip | null;
}

function parca(y: TanimaYuzu, i: number): Parca | null {
  const z = y.yuz;
  if ((z.tur !== 'silindir' && z.tur !== 'koni') || z.eksen === null || z.konum === null || z.yaricapMm === null || y.u === null || y.v === null) return null;
  const d = dogru(z.eksen, z.konum);
  const isaret = ic(birim(z.eksen), d.yon) < 0 ? -1 : 1;
  const taban = ic(z.konum, d.yon);
  const kapsam = Math.min(2 * Math.PI, y.u[1] - y.u[0]);
  let uclar: [number, number][];
  if (z.tur === 'silindir') {
    uclar = y.v.map((v) => [taban + isaret * v, z.yaricapMm!] as [number, number]);
  } else {
    const a = ((z.yariAciDerece ?? 0) * Math.PI) / 180;
    uclar = y.v.map((v) => [taban + isaret * v * Math.cos(a), Math.max(0, z.yaricapMm! + v * Math.sin(a))] as [number, number]);
  }
  uclar.sort((p, q) => p[0] - q[0]);
  const [u0, u1] = uclar as [[number, number], [number, number]];
  return { dogru: d, tur: z.tur, t0: u0[0], t1: u1[0], r0: u0[1], r1: u1[1], yariAci: z.tur === 'koni' ? Math.abs(z.yariAciDerece ?? 0) : null, yuzler: [i], kapsam };
}

// Aynı yüzeyin parçaları (dikişle ikiye bölünmüş silindir, iki yarım koni) tek parça olur; kapsam toplanır.
function parcalariBirlestir(liste: readonly Parca[]): Parca[] {
  const sonuc: Parca[] = [];
  const ayni = (a: number, b: number): boolean => Math.abs(a - b) < UZ_TOL;
  for (const p of liste) {
    const es = sonuc.find((q) => q.tur === p.tur && ayniDogru(q.dogru, p.dogru) && ayni(q.t0, p.t0) && ayni(q.t1, p.t1) && ayni(q.r0, p.r0) && ayni(q.r1, p.r1));
    if (es === undefined) sonuc.push({ ...p, yuzler: [...p.yuzler] });
    else { es.yuzler.push(...p.yuzler); es.kapsam = Math.min(2 * Math.PI, es.kapsam + p.kapsam); }
  }
  return sonuc;
}

const r4 = (x: number): number => yuvarla(x, 4) + 0;
const v4 = (v: V3): [number, number, number] => [r4(v[0]), r4(v[1]), r4(v[2])];
const v8 = (v: V3): [number, number, number] => [yuvarla(v[0], 8) + 0, yuvarla(v[1], 8) + 0, yuvarla(v[2], 8) + 0];
const bos = (tur: GeometriOzellikTuru, yuzler: number[]): Ozellik => ({
  tur, ust: null, capMm: null, yaricapMm: null, derinlikMm: null, aciDerece: null, genislikMm: null, boyMm: null,
  gecis: null, dip: null, ic: null, keskin: null, eksen: null, konum: null, yuzler,
});

export function ozellikleriTani(yuzler: readonly TanimaYuzu[], kenarlar: readonly YuzKenari[]): Ozellik[] {
  const komsu: { diger: number; tur: KenarTuru; uzunlukMm: number }[][] = yuzler.map(() => []);
  for (const k of kenarlar) {
    if (k.a === k.b || komsu[k.a] === undefined || komsu[k.b] === undefined) continue;
    komsu[k.a]!.push({ diger: k.b, tur: k.tur, uzunlukMm: k.uzunlukMm });
    komsu[k.b]!.push({ diger: k.a, tur: k.tur, uzunlukMm: k.uzunlukMm });
  }
  const sonuc: Ozellik[] = [];
  const kullanilan = new Set<number>();

  // Delik: içe bakan, tam tur silindir ve koni parçaları aynı eksen doğrusunda sıralanır. Değen parçalar (kademe ve havşa basamağı
  // eksen boyunca sıfır kalınlıktadır) ve aynı yarıçaplı iki silindir arasındaki boşluk (çapraz delikle kesilen delik) tek deliktir;
  // boşluğa bakan uçlardan birinde dip varsa arası doludur: iki uçtan açılmış iki kör deliktir.
  const icParcalar = parcalariBirlestir(yuzler.flatMap((y, i) => (y.yan === 'ic' ? [parca(y, i)].filter((p): p is Parca => p !== null) : [])))
    .filter((p) => p.kapsam >= TAM_TUR).map(dipPayiyla);
  const dogrular: Parca[][] = [];
  for (const p of icParcalar) {
    const g = dogrular.find((x) => ayniDogru(x[0]!.dogru, p.dogru));
    if (g === undefined) dogrular.push([p]); else g.push(p);
  }
  for (const grup of dogrular) {
    grup.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
    const zincirler: Parca[][] = [];
    for (const p of grup) {
      const z = zincirler[zincirler.length - 1];
      const son = z?.[z.length - 1];
      const deger = son !== undefined && p.t0 <= Math.max(...z!.map((x) => x.t1)) + UZ_TOL;
      const kopru = son !== undefined && son.tur === 'silindir' && p.tur === 'silindir' && Math.abs(son.r0 - p.r0) < UZ_TOL
        && dipBul([son], false) === null && dipBul([p], true) === null;
      if (z !== undefined && (deger || kopru)) z.push(p); else zincirler.push([p]);
    }
    for (const z of zincirler) deligiYaz(z);
  }

  // Dibi radyüslü ya da bilya uçlu delik: silindirin ucuna teğet yüz, deliğe bakan düz dibe ya da küreye geçer. Dibe kadar olan pay
  // deliğin boyuna girer: derinlik dibe kadardır, radyüslü kademe de altındaki deliğe değer. Yarıçapı deliğin yarısını aşan dip
  // radyüsünü bazı programlar torus değil dönel yüzey yazar; bu yüzden yüzün türüne değil arkasındaki dibe bakılır.
  function yuvarlakDip(p: Parca, disari: 1 | -1): YuvarlakDip | null {
    const t = disari === 1 ? p.t1 : p.t0;
    const uzaklik = (konum: V3): number => (ic(konum, p.dogru.yon) - t) * disari;
    for (const i of p.yuzler) for (const k of komsu[i]!) {
      const d = yuzler[k.diger]!;
      if (k.tur !== 'teget' || d.yuz.tur === 'silindir' || d.yuz.tur === 'koni' || d.yuz.tur === 'duzlem') continue;
      if (d.yuz.tur === 'kure') {
        if (d.yan === 'ic' && d.yuz.konum !== null && Math.abs(uzaklik(d.yuz.konum)) < UZ_TOL) return { yuz: null, pay: d.yuz.yaricapMm ?? 0 };
        continue;
      }
      for (const b of komsu[k.diger]!) {
        const y = yuzler[b.diger]!;
        if (b.tur !== 'teget' || y.yuz.tur !== 'duzlem' || y.normal === null || y.yuz.konum === null || ic(birim(y.normal), p.dogru.yon) * disari > -(1 - YON_TOL)) continue;
        const pay = uzaklik(y.yuz.konum);
        if (pay > 0 && pay < p.r0 + UZ_TOL) return { yuz: b.diger, pay };
      }
    }
    return null;
  }
  function dipPayiyla(p: Parca): Parca {
    if (p.tur !== 'silindir') return p;
    const alt = yuvarlakDip(p, -1), ust = yuvarlakDip(p, 1);
    return { ...p, t0: p.t0 - (alt?.pay ?? 0), t1: p.t1 + (ust?.pay ?? 0), altDip: alt, ustDip: ust };
  }

  function dipBul(z: Parca[], alt: boolean): { dip: GeometriDelikDibi | null; yuz: number | null; aci: number | null; t: number } | null {
    const uc = alt ? z[0]! : z[z.length - 1]!;
    const t = alt ? Math.min(...z.map((p) => p.t0)) : Math.max(...z.map((p) => p.t1));
    // Matkap ucu: uçtaki koni dışa doğru daralır ve zincir dışında komşusu yoktur (tepe noktası yüz sınırı değildir).
    const daralir = alt ? uc.r0 < uc.r1 - UZ_TOL : uc.r1 < uc.r0 - UZ_TOL;
    const zincirde = new Set(z.flatMap((p) => p.yuzler));
    if (uc.tur === 'koni' && daralir && uc.yuzler.every((i) => komsu[i]!.every((k) => zincirde.has(k.diger)))) {
      return { dip: 'matkap', yuz: null, aci: r4(2 * (uc.yariAci ?? 0)), t: alt ? uc.t1 : uc.t0 };
    }
    // Bilya uçta dip türü null'dır: delik kördür, dibi düz ya da matkap ucu değildir.
    const yuvarlak = alt ? uc.altDip : uc.ustDip;
    if (yuvarlak != null) return { dip: yuvarlak.yuz === null ? null : 'duz', yuz: yuvarlak.yuz, aci: null, t };
    for (const i of uc.yuzler) for (const k of komsu[i]!) {
      const d = yuzler[k.diger]!;
      if (k.tur !== 'icbukey' || d.yuz.tur !== 'duzlem' || d.normal === null || d.yuz.konum === null) continue;
      if (Math.abs(ic(birim(d.normal), uc.dogru.yon)) < 1 - YON_TOL) continue;
      if (Math.abs(ic(d.yuz.konum, uc.dogru.yon) - t) < UZ_TOL) return { dip: 'duz', yuz: k.diger, aci: null, t };
    }
    return null;
  }

  function deligiYaz(z: Parca[]): void {
    const silindirler = z.filter((p) => p.tur === 'silindir');
    if (silindirler.length === 0) return;
    const altDip = dipBul(z, true), ustDip = dipBul(z, false);
    const d = z[0]!.dogru;
    const tAlt = Math.min(...z.map((p) => p.t0)), tUst = Math.max(...z.map((p) => p.t1));
    const rEn = Math.min(...silindirler.map((p) => p.r0));
    // Giriş: kör delikte dibin karşı ucu; geçişte geniş (kademe ya da havşa) ucu, yoksa eksenin alt ucu.
    let girisAlt: boolean;
    if (altDip !== null && ustDip === null) girisAlt = false;
    else if (ustDip !== null && altDip === null) girisAlt = true;
    else girisAlt = !((z[z.length - 1]!.r1) > (z[0]!.r0) + UZ_TOL);
    const tGiris = girisAlt ? tAlt : tUst;
    const dip = girisAlt ? ustDip : altDip;
    const tSon = dip?.t ?? (girisAlt ? tUst : tAlt);
    const yon: V3 = girisAlt ? d.yon : [-d.yon[0], -d.yon[1], -d.yon[2]];
    const tum = z.flatMap((p) => p.yuzler);
    if (dip !== null && dip.yuz !== null) tum.push(dip.yuz);
    for (const i of tum) kullanilan.add(i);
    const delikYeri = sonuc.length;
    sonuc.push({
      ...bos('delik', [...new Set(tum)].sort((a, b) => a - b).map((i) => i + 1)),
      capMm: r4(2 * rEn), derinlikMm: r4(Math.abs(tSon - tGiris)), gecis: altDip === null && ustDip === null,
      dip: dip?.dip ?? null, aciDerece: dip?.aci ?? null, eksen: v8(yon), konum: v4(eksenNoktasi(d, tGiris)),
    });
    const ucIc = dip?.dip === 'matkap' ? (girisAlt ? z[z.length - 1] : z[0]) : undefined;
    for (const p of z) {
      if (p.tur === 'silindir' && p.r0 > rEn + UZ_TOL) {
        sonuc.push({ ...bos('kademe', p.yuzler.map((i) => i + 1)), ust: delikYeri, capMm: r4(2 * p.r0), derinlikMm: r4(p.t1 - p.t0) });
      } else if (p.tur === 'koni' && p !== ucIc) {
        sonuc.push({
          ...bos('havsa', p.yuzler.map((i) => i + 1)), ust: delikYeri, capMm: r4(2 * Math.max(p.r0, p.r1)),
          aciDerece: r4(2 * (p.yariAci ?? 0)), derinlikMm: r4(p.t1 - p.t0),
        });
      }
    }
  }

  // Radyüs: deliğe girmemiş silindir, torus ya da küre yüzü, iki ayrı komşusuna teğet geçiyor. Torusta yarıçap küçük yarıçaptır.
  yuzler.forEach((y, i) => {
    if (kullanilan.has(i)) return;
    const z = y.yuz;
    if (z.tur !== 'silindir' && z.tur !== 'torus' && z.tur !== 'kure') return;
    const tegetler = new Set(komsu[i]!.filter((k) => k.tur === 'teget').map((k) => k.diger));
    if (tegetler.size < 2) return;
    const yaricap = z.tur === 'torus' ? z.ikinciYaricapMm : z.yaricapMm;
    if (yaricap === null) return;
    const p = z.tur === 'silindir' ? parca(y, i) : null;
    kullanilan.add(i);
    sonuc.push({
      ...bos('radyus', [i + 1]), yaricapMm: r4(yaricap), ic: y.yan === null ? null : y.yan === 'ic',
      boyMm: p === null ? null : r4(p.t1 - p.t0), eksen: z.eksen === null ? null : v8(birim(z.eksen)), konum: z.konum === null ? null : v4(z.konum),
    });
  });

  // Pah: (1) düzlem yüz, en uzun iki kenarı dışbükey ve iki ayrı düzlem komşuya; yüz ikisine de 10-80 derece eğik ve aradaki açıyı
  // böler. Genişlik alan / en uzun kenar (dikdörtgen pah yüzünde kesin). Açı büyük komşuya göredir.
  // (2) Dışa bakan tam tur koni, dışbükey kenarla aynı eksenli dışa bakan silindire bağlı (mil ucu pahı). Açı koninin yarı açısıdır.
  yuzler.forEach((y, i) => {
    if (kullanilan.has(i)) return;
    const z = y.yuz;
    if (z.tur === 'duzlem' && y.normal !== null) {
      const kenar = [...komsu[i]!].sort((a, b) => b.uzunlukMm - a.uzunlukMm);
      const [e1, e2] = kenar;
      if (e1 === undefined || e2 === undefined || e1.diger === e2.diger || e1.tur !== 'disbukey' || e2.tur !== 'disbukey') return;
      const A = yuzler[e1.diger]!, B = yuzler[e2.diger]!;
      if (A.yuz.tur !== 'duzlem' || B.yuz.tur !== 'duzlem' || A.normal === null || B.normal === null) return;
      const ta = aciArasi(y.normal, A.normal), tb = aciArasi(y.normal, B.normal), tab = aciArasi(A.normal, B.normal);
      if (ta < PAH_EN_AZ || ta > PAH_EN_COK || tb < PAH_EN_AZ || tb > PAH_EN_COK || Math.abs(ta + tb - tab) > PAH_ACI_TOL) return;
      const boy = Math.max(e1.uzunlukMm, e2.uzunlukMm);
      if (boy <= 0) return;
      const genislik = z.alanMm2 / boy;
      if (genislik >= boy) return;
      kullanilan.add(i);
      sonuc.push({ ...bos('pah', [i + 1]), genislikMm: r4(genislik), boyMm: r4(boy), aciDerece: r4(A.yuz.alanMm2 >= B.yuz.alanMm2 ? ta : tb) });
      return;
    }
    if (z.tur === 'koni' && y.yan === 'dis') {
      const p = parca(y, i);
      if (p === null) return;
      const birlesik = parcalariBirlestir(yuzler.flatMap((x, j) => (x.yan === 'dis' && x.yuz.tur === 'koni' ? [parca(x, j)].filter((q): q is Parca => q !== null) : [])))
        .find((q) => q.yuzler.includes(i));
      if (birlesik === undefined || birlesik.kapsam < TAM_TUR) return;
      const milde = birlesik.yuzler.some((j) => komsu[j]!.some((k) => {
        if (k.tur !== 'disbukey') return false;
        const q = parca(yuzler[k.diger]!, k.diger);
        return q !== null && q.tur === 'silindir' && yuzler[k.diger]!.yan === 'dis' && ayniDogru(q.dogru, p.dogru);
      }));
      if (!milde) return;
      for (const j of birlesik.yuzler) kullanilan.add(j);
      const a = ((p.yariAci ?? 0) * Math.PI) / 180;
      sonuc.push({
        ...bos('pah', birlesik.yuzler.map((j) => j + 1).sort((x, w) => x - w)), capMm: r4(2 * Math.max(p.r0, p.r1)),
        genislikMm: r4((p.t1 - p.t0) / Math.cos(a)), aciDerece: r4(p.yariAci ?? 0), eksen: v8(p.dogru.yon),
        konum: v4(eksenNoktasi(p.dogru, p.t0)),
      });
    }
  });
  // Cep ve kanal satırları sona eklenir: yukarıdaki türlerin sırası ve ölçüsü onlardan etkilenmez.
  const delikYuzleri = new Set(sonuc.filter((o) => o.tur === 'delik' || o.ust !== null).flatMap((o) => o.yuzler.map((s) => s - 1)));
  const agizYuzleri = new Set(sonuc.filter((o) => o.tur === 'pah' || (o.tur === 'radyus' && o.ic === false)).flatMap((o) => o.yuzler.map((s) => s - 1)));
  return [...sonuc, ...cepleriTani(yuzler, kenarlar, delikYuzleri, agizYuzleri), ...cevreselKanallariTani(yuzler, komsu)];
}

// Süre tahmini, bağlama sayısı ve kalibrasyon yalnız bu türleri sayar: cep ve kanal satırları süreyi değiştirmez (4408).
export const temelOzellikler = <T extends { tur: GeometriOzellikTuru }>(liste: readonly T[]): T[] =>
  liste.filter((o) => (GEOMETRI_TEMEL_OZELLIK_TURLERI as readonly string[]).includes(o.tur));
const cepTuruMu = (t: GeometriOzellikTuru): boolean => (GEOMETRI_CEP_TURLERI as readonly string[]).includes(t);
export const cepOzellikleri = <T extends { tur: GeometriOzellikTuru }>(liste: readonly T[]): T[] => liste.filter((o) => cepTuruMu(o.tur));

// Cep ve kanal bilgisinin durumu: eski sürümle okunmuş model "bekliyor", yeniden okuması tükenmiş model "okunamadi".
export function tanimaDurumu(a: { tanimaSurumu: number; tanimaDenenen: number | null; tanimaDeneme: number }): GeometriTanimaDurumu {
  if (a.tanimaSurumu >= TANIMA_SURUMU) return 'guncel';
  return a.tanimaDenenen === TANIMA_SURUMU && a.tanimaDeneme >= EN_COK_DENEME ? 'okunamadi' : 'bekliyor';
}

// ---- Cep, kanal, basamak (kart 4408, CAPP K4) ----
// Taban düz yüzdür; duvar tabana diktir (düzlem ya da ekseni tabana dik silindir) ve tabandan içbükey kenarla ya da taban radyüsüyle
// yükselir. Eğik duvar, tavanı olan boşluk (T kanal), tabansız boşluk ve eğri taban tanınmaz: yanlış ad yazmaktansa satır yazılmaz.
// Oranlar VARSAYIM (kart 4408; geri alma ucuz).
export const KANAL_BOY_ORANI = 2;
export const CEVRESEL_KANAL_EN_COK_MM = 10;
export const CEVRESEL_KANAL_DERINLIK_KATI = 5;
const DIK_TOL = 1e-4;
const YARIM_TUR = Math.PI * 0.99;
type Komsuluk = readonly { diger: number; tur: KenarTuru; uzunlukMm: number }[];

const uzanim = (noktalar: readonly V3[], yon: V3): [number, number] => {
  let en = Infinity, ust = -Infinity;
  for (const p of noktalar) { const d = ic(p, yon); if (d < en) en = d; if (d > ust) ust = d; }
  return [en, ust];
};

function cepleriTani(yuzler: readonly TanimaYuzu[], kenarlar: readonly YuzKenari[], delikYuzleri: ReadonlySet<number>, agizYuzleri: ReadonlySet<number>): Ozellik[] {
  interface Bag { diger: number; tur: KenarTuru; dis: boolean }
  const komsu: Bag[][] = yuzler.map(() => []);
  for (const k of kenarlar) {
    if (k.a === k.b) continue;
    komsu[k.a]?.push({ diger: k.b, tur: k.tur, dis: k.disA === true });
    komsu[k.b]?.push({ diger: k.a, tur: k.tur, dis: k.disB === true });
  }
  const eksenYonu = (y: TanimaYuzu): V3 | null => (y.yuz.eksen === null ? null : birim(y.yuz.eksen));
  const duvarMi = (y: TanimaYuzu, n: V3): boolean => {
    if (y.yuz.tur === 'duzlem') return y.normal !== null && Math.abs(ic(birim(y.normal), n)) < DIK_TOL;
    const e = y.yuz.tur === 'silindir' ? eksenYonu(y) : null;
    return e !== null && Math.abs(ic(e, n)) > 1 - DIK_TOL;
  };
  // Taban ile duvar arasındaki radyüs: içbükey, ekseni tabana paralel silindir ya da köşedeki torus ve küre parçası.
  const tabanRadyusuMu = (y: TanimaYuzu): boolean => y.yan === 'ic' && (y.yuz.tur === 'silindir' || y.yuz.tur === 'torus' || y.yuz.tur === 'kure');
  const islenen = new Set<number>();
  // Bir basamağın duvarı yandan bakınca tabandır: aday bir başkasının duvarıysa ikisinden biri yazılır.
  const adaylar: { ozellik: Ozellik; taban: ReadonlySet<number>; duvarlar: ReadonlySet<number>; oncelik: readonly number[] }[] = [];

  yuzler.forEach((y, i) => {
    if (islenen.has(i) || delikYuzleri.has(i) || agizYuzleri.has(i) || y.yuz.tur !== 'duzlem' || y.normal === null || y.yuz.konum === null) return;
    const n = birim(y.normal);
    // Aynı düzlemde bölünmüş taban tek tabandır.
    const taban = new Set([i]);
    for (const j of taban) for (const k of komsu[j]!) {
      const d = yuzler[k.diger]!;
      if (k.tur === 'teget' && d.yuz.tur === 'duzlem' && d.normal !== null && ic(birim(d.normal), n) > 1 - DIK_TOL) taban.add(k.diger);
    }
    for (const j of taban) islenen.add(j);

    const duvarlar = new Set<number>(), radyusler = new Set<number>();
    let acik = false;
    for (const j of taban) for (const k of komsu[j]!) {
      if (!k.dis || taban.has(k.diger) || delikYuzleri.has(k.diger)) continue;
      const d = yuzler[k.diger]!;
      if (k.tur === 'disbukey') acik = true;
      else if (k.tur === 'icbukey' && duvarMi(d, n)) duvarlar.add(k.diger);
      else if (k.tur === 'teget' && tabanRadyusuMu(d) && !duvarMi(d, n)) {
        const ust = komsu[k.diger]!.filter((x) => x.tur === 'teget' && !taban.has(x.diger) && duvarMi(yuzler[x.diger]!, n)).map((x) => x.diger);
        // Torus köşesinin duvarı köşe silindiridir; onu düz kenarların radyüsü de getirir.
        if (ust.length === 0) return;
        radyusler.add(k.diger);
        // Dibi radyüslü kör delik ve kademe: duvar deliğin kendi silindiridir, düz dipteki gibi cep değildir.
        for (const u of ust) if (!delikYuzleri.has(u)) duvarlar.add(u);
      } else return;
    }
    if (duvarlar.size === 0) return;
    // Taban radyüsü köşe radyüsü kadar büyükse köşe silindiri tabana değmez; iki duvarı birleştirdiği için yine cebin köşesidir.
    for (const w of [...duvarlar]) for (const k of komsu[w]!) {
      const d = yuzler[k.diger]!;
      if (k.tur !== 'teget' || d.yuz.tur !== 'silindir' || d.yan !== 'ic' || duvarlar.has(k.diger) || !duvarMi(d, n)) continue;
      if (komsu[k.diger]!.filter((x) => x.tur === 'teget' && duvarlar.has(x.diger)).length >= 2) duvarlar.add(k.diger);
    }
    // Duvarın üstünde tabana bakan yüz varsa boşluk bu yönden işlenmez: T kanal ya da tabansız ve eğik duvarlı cebin yan yüzü.
    const tavanMi = (j: number): boolean => { const d = yuzler[j]!; return d.yuz.tur === 'duzlem' && d.normal !== null && ic(birim(d.normal), n) < -DIK_TOL; };
    for (const w of duvarlar) for (const k of komsu[w]!) {
      if (k.tur === 'icbukey' && tavanMi(k.diger)) return;
      if (k.tur === 'teget' && tabanRadyusuMu(yuzler[k.diger]!) && komsu[k.diger]!.some((x) => x.tur === 'teget' && tavanMi(x.diger))) return;
    }

    const noktalar = [...taban].flatMap((j) => [...(yuzler[j]!.koseler ?? [])]);
    const t0 = ic(y.yuz.konum, n);
    // Ağız pahı ve ağız radyüsü derinliğe girer: derinlik parça yüzünden ölçülür.
    const agiz = (w: number): number[] => komsu[w]!.filter((k) => agizYuzleri.has(k.diger)).map((k) => k.diger);
    const ustu = Math.max(...[...duvarlar].flatMap((w) => [w, ...agiz(w)]).map((w) => uzanim(yuzler[w]!.koseler ?? [], n)[1]));
    // Mildeki anahtar ağzı: yan duvar daire parçasıdır, köşeleri tabandadır; tepesi milin yüzeyidir.
    const milUstu = (): number => Math.max(...[...duvarlar].flatMap((w) => [w, ...agiz(w)].flatMap((x) => komsu[x]!).flatMap((k) => {
      const d = yuzler[k.diger]!, e = d.yan === 'dis' ? eksenYonu(d) : null, dn = yuzler[w]!.normal;
      return e === null || dn === null || d.yuz.tur !== 'silindir' || d.yuz.konum === null || Math.abs(ic(e, birim(dn))) < 1 - DIK_TOL
        ? [] : [ic(d.yuz.konum, n) + d.yuz.yaricapMm!];
    })));
    const yukseklik = Number.isFinite(ustu) && ustu - t0 > UZ_TOL ? ustu - t0 : milUstu() - t0;
    const derinlik = Number.isFinite(yukseklik) && yukseklik > UZ_TOL ? r4(yukseklik) : null;

    // Karşılıklı duvar: birbirine bakan iki paralel düzlem; yarım tur iç silindir kendi karşısıdır.
    const duzler = [...duvarlar].filter((w) => yuzler[w]!.yuz.tur === 'duzlem');
    const silindirler = [...duvarlar].filter((w) => yuzler[w]!.yuz.tur === 'silindir' && yuzler[w]!.yan === 'ic');
    let cift: { genislik: number; boy: number; ikiUcYuvarlak: boolean } | null = null;
    for (let p = 0; p < duzler.length; p++) for (let q = p + 1; q < duzler.length; q++) {
      const A = yuzler[duzler[p]!]!, B = yuzler[duzler[q]!]!;
      const na = birim(A.normal!), nb = birim(B.normal!);
      if (ic(na, nb) > -(1 - DIK_TOL) || A.yuz.konum === null || B.yuz.konum === null) continue;
      const genislik = ic(cikar(B.yuz.konum, A.yuz.konum), na);
      if (genislik <= UZ_TOL || (cift !== null && genislik >= cift.genislik)) continue;
      const boyYonu = birim(capraz(n, na));
      let [en, ust] = uzanim(noktalar, boyYonu);
      // Yuvarlak uç: yarıçapı genişliğin yarısı olan silindir; ucu köşe noktalarının dışına taşar.
      const orta = (en + ust) / 2;
      let bas = false, son = false;
      for (const w of silindirler) {
        const { yaricapMm, konum } = yuzler[w]!.yuz;
        if (konum === null || Math.abs(yaricapMm! - genislik / 2) >= UZ_TOL) continue;
        const m = ic(konum, boyYonu);
        if (m < orta) { bas = true; en = Math.min(en, m - genislik / 2); } else { son = true; ust = Math.max(ust, m + genislik / 2); }
      }
      cift = { genislik, boy: Number.isFinite(en) ? ust - en : 0, ikiUcYuvarlak: bas && son };
    }
    // Delik içindeki kama kanalı: karşılıklı iki duvarın ağzı aynı yöndeki iç silindirdedir ve o silindir ağzın karşısını da kapatır; takım
    // taban yönünden giremez. Ağzın karşısı açıksa (oluk dibindeki kanal) dışarıdan işlenir.
    // Silindire kırılan ağız pahı "pah" satırı olmaz (iki yanı düzlem değildir); eğik düzlem komşu burada ağız sayılır.
    const egikAgiz = (w: number): number[] => komsu[w]!.filter((k) => { const d = yuzler[k.diger]!; return k.tur === 'disbukey' && d.yuz.tur === 'duzlem' && d.normal !== null && ic(birim(d.normal), n) > DIK_TOL; }).map((k) => k.diger);
    const delikteMi = (w: number): boolean => [w, ...agiz(w), ...egikAgiz(w)].flatMap((x) => komsu[x]!).some((k) => {
      const d = yuzler[k.diger]!, e = d.yan === 'ic' && d.yuz.tur === 'silindir' && !duvarlar.has(k.diger) && !radyusler.has(k.diger) ? eksenYonu(d) : null;
      if (e === null || d.yuz.konum === null || Math.abs(ic(e, n)) > DIK_TOL || Math.abs(ic(e, birim(yuzler[w]!.normal!))) > DIK_TOL) return false;
      // Silindir dikişten bölünmüş olabilir: teğet komşu iç silindirler aynı deliktir.
      const m = ic(d.yuz.konum, n), delik = new Set([k.diger]);
      for (const j of delik) for (const b of komsu[j]!) {
        const s = yuzler[b.diger]!;
        if (b.tur === 'teget' && s.yan === 'ic' && s.yuz.tur === 'silindir' && Math.abs(s.yuz.yaricapMm! - d.yuz.yaricapMm!) < UZ_TOL && Math.abs(ic(eksenYonu(s)!, e)) > 1 - DIK_TOL) delik.add(b.diger);
      }
      return [...delik].some((j) => { const { u, koseler } = yuzler[j]!; return (u !== null && u[1] - u[0] > Math.PI + DIK_TOL) || (koseler ?? []).some((p) => ic(p, n) > m + UZ_TOL); });
    });
    const deliktekiler = duzler.filter(delikteMi);
    const delikIcinde = deliktekiler.some((p, i2) => deliktekiler.slice(i2 + 1).some((q) => ic(birim(yuzler[p]!.normal!), birim(yuzler[q]!.normal!)) < -(1 - DIK_TOL)));
    const ucSilindiri = (w: number): boolean => cift !== null && Math.abs(yuzler[w]!.yuz.yaricapMm! - cift.genislik / 2) < UZ_TOL;
    // Paralel olmayan ama birbirine bakan duvarlar (daralan boşluk) kanal değil açık ceptir; dik iki duvar köşe basamağıdır.
    const bakisan = duzler.some((p, i2) => duzler.slice(i2 + 1).some((q) => ic(birim(yuzler[p]!.normal!), birim(yuzler[q]!.normal!)) < -DIK_TOL));
    const yarimTur = silindirler.some((w) => { const u = yuzler[w]!.u; return u !== null && u[1] - u[0] >= YARIM_TUR; });
    const yuvarlakUclu = cift?.ikiUcYuvarlak === true && duzler.length === 2 && silindirler.every(ucSilindiri);
    const kanal = cift !== null && (acik ? cift.boy >= KANAL_BOY_ORANI * cift.genislik - UZ_TOL : yuvarlakUclu);
    const tur: GeometriOzellikTuru = kanal ? 'kanal' : !acik ? 'cep' : bakisan || yarimTur || duvarlar.size > 2 ? 'acik-cep' : 'basamak';

    const koseR = silindirler.filter((w) => !(kanal && ucSilindiri(w))).map((w) => yuzler[w]!.yuz.yaricapMm).filter((x): x is number => x !== null);
    const keskin = [...duvarlar].some((w) => komsu[w]!.some((k) => k.tur === 'icbukey' && duvarlar.has(k.diger)));
    const orta = noktalar.length === 0 ? null : noktalar.reduce<V3>((t, p) => [t[0] + p[0] / noktalar.length, t[1] + p[1] / noktalar.length, t[2] + p[2] / noktalar.length], [0, 0, 0]);
    const ozellik: Ozellik = {
      ...bos(tur, [...new Set([...taban, ...radyusler, ...duvarlar])].sort((a, b) => a - b).map((j) => j + 1)),
      derinlikMm: derinlik, eksen: v8([-n[0], -n[1], -n[2]]), konum: orta === null ? null : v4(orta),
      ...(tur === 'basamak' ? {} : { yaricapMm: keskin || koseR.length === 0 ? null : r4(Math.min(...koseR)), keskin }),
      ...(kanal ? { genislikMm: r4(cift!.genislik), boyMm: r4(cift!.boy) } : {}), ic: delikIcinde,
    };
    adaylar.push({ ozellik, taban, duvarlar, oncelik: [acik ? 1 : 0, cift === null ? 1 : 0, derinlik ?? Infinity, i] });
  });
  // Kapalı olan, sonra karşılıklı duvarı olan, sonra sığ olan kalır: takım o yönden en kısa boyla girer.
  adaylar.sort((x, y) => { const j = x.oncelik.findIndex((v, k) => v !== y.oncelik[k]); return j === -1 ? 0 : x.oncelik[j]! < y.oncelik[j]! ? -1 : 1; });
  const kalan: typeof adaylar = [];
  for (const a of adaylar) {
    const cakisir = kalan.some((b) => [...a.taban].some((j) => b.duvarlar.has(j)) || [...b.taban].some((j) => a.duvarlar.has(j)));
    if (!cakisir) kalan.push(a);
  }
  return kalan.sort((x, y) => x.oncelik[3]! - y.oncelik[3]!).map((a) => a.ozellik);
}

// Çevresel kanal (segman, faturalı kanal): tam tur silindirin iki ucunda da ona içbükey bağlı, eksene dik ve birbirine bakan düzlem yüz.
// Derinlik sığ yanın yüksekliğidir. Dar değilse iki omuz arasındaki boyundur, kanal değil. Delikteki kanalın kademe satırı ayrıca durur.
function cevreselKanallariTani(yuzler: readonly TanimaYuzu[], komsu: readonly Komsuluk[]): Ozellik[] {
  const parcalar = (['dis', 'ic'] as const).flatMap((yan) =>
    parcalariBirlestir(yuzler.flatMap((y, i) => (y.yan === yan && y.yuz.tur === 'silindir' ? [parca(y, i)].filter((p): p is Parca => p !== null) : [])))
      .filter((p) => p.kapsam >= TAM_TUR).map((p) => ({ p, yan })));
  return parcalar.flatMap(({ p, yan }) => {
    const d = p.dogru;
    // Yanak: silindirin ucundaki düzlem, doğrudan ya da dip radyüsü (torus) üzerinden.
    const komsular = p.yuzler.flatMap((i) => komsu[i]!.flatMap((k) => (k.tur === 'icbukey' ? [k.diger]
      : k.tur === 'teget' && yuzler[k.diger]!.yuz.tur === 'torus' && yuzler[k.diger]!.yan === 'ic'
        ? komsu[k.diger]!.filter((x) => x.tur === 'teget' && !p.yuzler.includes(x.diger)).map((x) => x.diger) : [])));
    const yanak = (yon: 1 | -1): { t: number; derinlik: number } | null => {
      for (const j of new Set(komsular)) {
        const y = yuzler[j]!;
        if (y.yuz.tur !== 'duzlem' || y.normal === null || y.yuz.konum === null || ic(birim(y.normal), d.yon) * yon < 1 - DIK_TOL) continue;
        const uzaklik = (y.koseler ?? []).map((k) => eksenUzakligi([k[0], k[1], k[2]], d.nokta, d.yon));
        if (uzaklik.length === 0) return null;
        return { t: ic(y.yuz.konum, d.yon), derinlik: yan === 'dis' ? Math.max(...uzaklik) - p.r0 : p.r0 - Math.min(...uzaklik) };
      }
      return null;
    };
    const alt = yanak(1), ust = yanak(-1);
    if (alt === null || ust === null) return [];
    const genislik = ust.t - alt.t, derinlik = Math.min(alt.derinlik, ust.derinlik);
    if (genislik <= UZ_TOL || derinlik <= UZ_TOL) return [];
    if (genislik > CEVRESEL_KANAL_EN_COK_MM + UZ_TOL || genislik > CEVRESEL_KANAL_DERINLIK_KATI * derinlik + UZ_TOL) return [];
    return [{
      ...bos('cevresel-kanal', p.yuzler.map((i) => i + 1).sort((a, b) => a - b)), capMm: r4(2 * p.r0), genislikMm: r4(genislik), derinlikMm: r4(derinlik),
      ic: yan === 'ic', eksen: v8(d.yon), konum: v4(eksenNoktasi(d, alt.t)),
    }];
  });
}

// Özellik grupları, desen ve diş adayı (kart 3281-1; 3281 a). Saf; her okumada kayıttan hesaplanır, yalnız öneridir.
// Toleranslar VARSAYIM (geri alma ucuz): ölçü 0,01 mm, yön 1e-6, açı 0,5 derece (dip ve havşa), desen açısı 0,1 derece.
const DESEN_ACI_TOL = 0.1, DIP_ACI_TOL = 0.5, DIS_TOL = 0.05;
export const LD_UYARI_ESIGI = 10;

// ISO metrik kaba diş için alışılmış kılavuz matkabı çapları (VARSAYIM: standart belgesi açılmadı; ayarla değiştirilir).
export const YERLESIK_DIS_TABLOSU: readonly { ad: string; capMm: number }[] = [
  { ad: 'M3', capMm: 2.5 }, { ad: 'M4', capMm: 3.3 }, { ad: 'M5', capMm: 4.2 }, { ad: 'M6', capMm: 5 }, { ad: 'M8', capMm: 6.8 },
  { ad: 'M10', capMm: 8.5 }, { ad: 'M12', capMm: 10.2 }, { ad: 'M14', capMm: 12 }, { ad: 'M16', capMm: 14 }, { ad: 'M20', capMm: 17.5 },
];

// Ayar metni "M6=5; M8=6,8" (satır sonu da ayırır). Okunamayan satır yok sayılır; hiç satır okunamazsa yerleşik tablo.
export function disTablosuOku(metin: string | null | undefined): { ad: string; capMm: number }[] {
  const satirlar = (metin ?? '').split(/[;\n]/).flatMap((p) => {
    const m = /^\s*([^=]{1,20}?)\s*=\s*(\d+(?:[.,]\d+)?)\s*$/.exec(p);
    if (m === null) return [];
    const capMm = Number(m[2]!.replace(',', '.'));
    return capMm > 0 ? [{ ad: m[1]!, capMm }] : [];
  });
  return satirlar.length > 0 ? satirlar : [...YERLESIK_DIS_TABLOSU];
}

export function disAdayi(capMm: number | null, tablo: readonly { ad: string; capMm: number }[]): string | null {
  if (capMm === null) return null;
  let en: { ad: string; fark: number } | null = null;
  for (const t of tablo) {
    const fark = Math.abs(t.capMm - capMm);
    if (fark <= DIS_TOL + 1e-9 && (en === null || fark < en.fark)) en = { ad: t.ad, fark };
  }
  return en?.ad ?? null;
}

export interface GrupOzelligi {
  sira: number; tur: GeometriOzellikTuru; ust: number | null; capMm: number | null; yaricapMm: number | null; derinlikMm: number | null;
  aciDerece: number | null; genislikMm: number | null; boyMm: number | null; gecis: boolean | null; dip: GeometriDelikDibi | null; ic: boolean | null;
  keskin: boolean | null; eksen: readonly number[] | null; konum: readonly number[] | null;
}
export interface Desen {
  tur: 'izgara' | 'dogrusal' | 'daire' | 'daginik';
  capMm: number | null; adimMm: number | null; adim2Mm: number | null; adimDerece: number | null; satir: number | null; sutun: number | null;
}
export interface OzellikGrubu { tur: GeometriGrupTuru; adet: number; siralar: number[]; desen: Desen | null; disAdayi: string | null; ldOrani: number | null }

const DAGINIK: Desen = { tur: 'daginik', capMm: null, adimMm: null, adim2Mm: null, adimDerece: null, satir: null, sutun: null };

// Kümeleme: sıralı değerleri tolerans içinde aynı kabul eder; küme ortalamalarını döner.
function kumeler(degerler: readonly number[]): number[] {
  const s = [...degerler].sort((a, b) => a - b);
  const k: number[][] = [];
  for (const x of s) { const son = k[k.length - 1]; if (son !== undefined && x - son[son.length - 1]! <= UZ_TOL) son.push(x); else k.push([x]); }
  return k.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}
const esitAdim = (d: readonly number[]): number | null => {
  if (d.length < 2) return null;
  const adim = d[1]! - d[0]!;
  for (let i = 1; i < d.length; i++) if (Math.abs(d[i]! - d[i - 1]! - adim) > UZ_TOL) return null;
  return adim;
};

// Desen: girişler eksene dik tek düzlemde olmalı. Sıra: ızgara (2 x 2 ve üstü), doğrusal (3 ve üstü, eşit adım), daire (3 ve üstü, merkeze eşit
// uzak, eşit açı adımı; kare 2 x 2 ızgara sayılır). Kısmi yay ve eşit olmayan aralık dağınıktır.
export function desenBul(konumlar: readonly (readonly number[])[], eksen: readonly number[]): Desen {
  if (konumlar.length < 3) return DAGINIK;
  const n = birim([eksen[0] ?? 0, eksen[1] ?? 0, eksen[2] ?? 1]);
  const p = konumlar.map((k) => [k[0] ?? 0, k[1] ?? 0, k[2] ?? 0] as V3);
  const d0 = ic(p[0]!, n);
  if (p.some((x) => Math.abs(ic(x, n) - d0) > UZ_TOL)) return DAGINIK;
  // Düzlem tabanı: birinci yön en yakın iki girişin farkı (ızgarada bir kenar), ikinci yön ona dik.
  let en: { i: number; j: number; d: number } | null = null;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
    const d = Math.hypot(...cikar(p[j]!, p[i]!));
    if (en === null || d < en.d - UZ_TOL) en = { i, j, d };
  }
  if (en === null || en.d <= UZ_TOL) return DAGINIK;
  const u = birim(cikar(p[en.j]!, p[en.i]!));
  const v = birim(capraz(n, u));
  const s = p.map((x) => ic(x, u)), t = p.map((x) => ic(x, v));
  const ks = kumeler(s), kt = kumeler(t);
  if (ks.length >= 2 && kt.length >= 2 && ks.length * kt.length === p.length) {
    const as = esitAdim(ks), at = esitAdim(kt);
    const hepsi = ks.every((a) => kt.every((b) => p.some((_, i) => Math.abs(s[i]! - a) <= UZ_TOL && Math.abs(t[i]! - b) <= UZ_TOL)));
    if (as !== null && at !== null && hepsi) {
      return { ...DAGINIK, tur: 'izgara', adimMm: r4(as), adim2Mm: r4(at), sutun: ks.length, satir: kt.length };
    }
  }
  for (const [a, b] of [[ks, kt], [kt, ks]] as const) {
    if (b.length === 1 && a.length === p.length) {
      const adim = esitAdim(a);
      if (adim !== null) return { ...DAGINIK, tur: 'dogrusal', adimMm: r4(adim), sutun: p.length };
    }
  }
  const ms = s.reduce((x, y) => x + y, 0) / p.length, mt = t.reduce((x, y) => x + y, 0) / p.length;
  const r = Math.hypot(s[0]! - ms, t[0]! - mt);
  if (r > UZ_TOL && p.every((_, i) => Math.abs(Math.hypot(s[i]! - ms, t[i]! - mt) - r) <= UZ_TOL)) {
    const acilar = p.map((_, i) => derece(Math.atan2(t[i]! - mt, s[i]! - ms))).sort((x, y) => x - y);
    const adim = 360 / p.length;
    const farklar = acilar.map((x, i) => (i === 0 ? x + 360 - acilar[acilar.length - 1]! : x - acilar[i - 1]!));
    if (farklar.every((f) => Math.abs(f - adim) <= DESEN_ACI_TOL)) return { ...DAGINIK, tur: 'daire', capMm: r4(2 * r), adimDerece: r4(adim) };
  }
  return DAGINIK;
}

const anahtarSayi = (x: number | null, tol: number): string => (x === null ? '-' : String(Math.round(x / tol)));
const anahtarYon = (e: readonly number[] | null): string => (e === null ? '-' : e.map((x) => String(Math.round(x * 1e5))).join(','));

// Gruplar: delikte çap, derinlik, geçiş, dip, dip açısı, giriş yönü ve bağlı kademe/havşa zinciri; pahta genişlik, açı, çap; radyüste
// yarıçap ve iç/dış; cep ve kanalda bütün ölçüler. Yalnız üst düzey özellik gruplanır (kademe ve havşa deliğin parçasıdır). Sıra: adet çok olan önce, eşitse ölçü büyük.
export function ozellikGruplari(ozellikler: readonly GrupOzelligi[], disTablosu: readonly { ad: string; capMm: number }[]): OzellikGrubu[] {
  const bagli = new Map<number, GrupOzelligi[]>();
  for (const o of ozellikler) if (o.ust !== null) bagli.set(o.ust, [...(bagli.get(o.ust) ?? []), o]);
  const anahtar = (o: GrupOzelligi): string | null => {
    const u = (x: number | null) => anahtarSayi(x, UZ_TOL);
    if (o.tur === 'delik') {
      const zincir = (bagli.get(o.sira) ?? []).map((b) => `${b.tur}:${u(b.capMm)}:${u(b.derinlikMm)}:${anahtarSayi(b.aciDerece, DIP_ACI_TOL)}`).sort().join('|');
      return ['delik', u(o.capMm), u(o.derinlikMm), String(o.gecis), String(o.dip), anahtarSayi(o.aciDerece, DIP_ACI_TOL), anahtarYon(o.eksen), zincir].join('/');
    }
    if (o.tur === 'pah') return ['pah', u(o.genislikMm), anahtarSayi(o.aciDerece, DIP_ACI_TOL), u(o.capMm)].join('/');
    if (o.tur === 'radyus') return ['radyus', u(o.yaricapMm), String(o.ic)].join('/');
    if (cepTuruMu(o.tur)) return [o.tur, u(o.derinlikMm), u(o.genislikMm), u(o.boyMm), u(o.yaricapMm), String(o.keskin), u(o.capMm), String(o.ic)].join('/');
    return null;
  };
  const gruplar = new Map<string, GrupOzelligi[]>();
  for (const o of ozellikler) {
    if (o.ust !== null) continue;
    const a = anahtar(o);
    if (a !== null) gruplar.set(a, [...(gruplar.get(a) ?? []), o]);
  }
  const olcu = (o: GrupOzelligi): number => o.capMm ?? o.yaricapMm ?? o.genislikMm ?? -1;
  return [...gruplar.values()]
    .sort((a, b) => b.length - a.length || olcu(b[0]!) - olcu(a[0]!) || a[0]!.sira - b[0]!.sira)
    .map((g): OzellikGrubu => {
      const t = g[0]!;
      const siralar = g.map((o) => o.sira).sort((a, b) => a - b);
      if (t.tur !== 'delik') return { tur: t.tur as GeometriGrupTuru, adet: g.length, siralar, desen: null, disAdayi: null, ldOrani: null };
      const konumlar = g.every((o) => o.konum !== null) ? g.map((o) => o.konum!) : null;
      return {
        tur: 'delik', adet: g.length, siralar,
        desen: konumlar === null || t.eksen === null ? DAGINIK : desenBul(konumlar, t.eksen),
        disAdayi: disAdayi(t.capMm, disTablosu),
        ldOrani: t.capMm === null || t.derinlikMm === null || t.capMm <= 0 ? null : yuvarla(t.derinlikMm / t.capMm, 2) + 0,
      };
    });
}

// Montaj ağacı (kart 2109, M1). occt-import-js çıktısı: düğümler montajdır, parçalar düğümün ağlarıdır (`meshes`); ağ konumları dünya
// koordinatındadır (montaj yerleşimi uygulanmış). Alt düğümü olmayan ve tek ağlı düğüm parçanın kendisidir (bazı yazıcılar parçayı
// düğüm yapar, ağa genel ad verir). Ölçüler yalnız öneridir (2101-2 b): gerçek montaj dosyasıyla denenmedi.
export const MONTAJ_DUGUM_EN_COK = 20_000;
export const MONTAJ_AD_EN_UZUN = 200;

export interface OcctDugumu { name?: unknown; meshes?: unknown; children?: unknown }
export interface AdliAg extends UcgenAgi { ad: string | null }
export type MontajDugumTuru = 'montaj' | 'parca';

// sira 1'den, ön sıralı (üst her zaman alttan önce); ust üstün sırası, kökte null. Parçada obb, hacim, alan ve kapalı dolu; montajda
// null. kutuEn ve kutuUst dünya koordinatında eksenlere hizalı kutu; montajda altındaki parçaların kapsayanı, parçası yoksa null.
export interface MontajDugumu {
  sira: number;
  ust: number | null;
  tur: MontajDugumTuru;
  ad: string | null;
  kutuEn: V3 | null;
  kutuUst: V3 | null;
  obb: { a: number; b: number; c: number } | null;
  hacimMm3: number | null;
  alanMm2: number | null;
  kapali: boolean | null;
}

export function montajAdi(ad: unknown): string | null {
  if (typeof ad !== 'string') return null;
  const t = ad.trim().slice(0, MONTAJ_AD_EN_UZUN);
  return t === '' ? null : t;
}

const agIndeksleri = (d: OcctDugumu): number[] =>
  (Array.isArray(d.meshes) ? d.meshes : []).filter((i): i is number => Number.isInteger(i) && (i as number) >= 0);
const altDugumler = (d: OcctDugumu): OcctDugumu[] =>
  (Array.isArray(d.children) ? d.children : []).filter((c): c is OcctDugumu => typeof c === 'object' && c !== null);

function agSiniri(ag: UcgenAgi): { en: V3; ust: V3 } {
  const en: V3 = [Infinity, Infinity, Infinity], ust: V3 = [-Infinity, -Infinity, -Infinity];
  const k = ag.konum;
  for (let i = 0; i + 2 < k.length; i += 3) for (let e = 0; e < 3; e++) {
    const d = k[i + e] as number;
    if (d < en[e]!) en[e] = d;
    if (d > ust[e]!) ust[e] = d;
  }
  return { en: en.map((x) => yuvarla(x) + 0) as V3, ust: ust.map((x) => yuvarla(x) + 0) as V3 };
}

// Ağdan parça düğümü; katısı olmayan (boş) ağ parça sayılmaz.
function parcaDugumu(ag: AdliAg | undefined, ad: string | null, ust: number | null): Omit<MontajDugumu, 'sira'> | null {
  if (ag === undefined) return null;
  const o = agOlcumu([ag]);
  if (o === null) return null;
  const s = agSiniri(ag);
  return {
    ust, tur: 'parca', ad: ad ?? ag.ad, kutuEn: s.en, kutuUst: s.ust,
    obb: { a: o.obb.a, b: o.obb.b, c: o.obb.c }, hacimMm3: o.hacimMm3, alanMm2: o.alanMm2, kapali: o.kapali,
  };
}

// Kökün adsız tek sarmalayıcısı (dosya kökü) atlanır. Düğüm sınırını aşan ya da parçasız model null verir. Yığınla gezilir: güvenilmeyen
// dosyada derin iç içe yapı çağrı yığınını taşırmaz.
export function montajAgaci(kok: OcctDugumu, aglar: readonly AdliAg[]): MontajDugumu[] | null {
  let bas = kok;
  while (montajAdi(bas.name) === null && agIndeksleri(bas).length === 0 && altDugumler(bas).length === 1) bas = altDugumler(bas)[0]!;
  const dugumler: MontajDugumu[] = [];
  const ekle = (d: Omit<MontajDugumu, 'sira'>): number => {
    dugumler.push({ sira: dugumler.length + 1, ...d });
    return dugumler.length;
  };
  const yigin: { d: OcctDugumu; ust: number | null }[] = [{ d: bas, ust: null }];
  while (yigin.length > 0) {
    const { d, ust } = yigin.pop()!;
    if (dugumler.length > MONTAJ_DUGUM_EN_COK || yigin.length > MONTAJ_DUGUM_EN_COK) return null;
    const indeksler = agIndeksleri(d), altlar = altDugumler(d);
    if (altlar.length === 0 && indeksler.length === 1) {
      const p = parcaDugumu(aglar[indeksler[0]!], montajAdi(d.name), ust);
      if (p !== null) ekle(p);
      continue;
    }
    const sira = ekle({ ust, tur: 'montaj', ad: montajAdi(d.name), kutuEn: null, kutuUst: null, obb: null, hacimMm3: null, alanMm2: null, kapali: null });
    for (const i of indeksler) {
      const p = parcaDugumu(aglar[i], null, sira);
      if (p !== null) ekle(p);
    }
    for (let i = altlar.length - 1; i >= 0; i--) yigin.push({ d: altlar[i]!, ust: sira });
  }
  if (dugumler.length > MONTAJ_DUGUM_EN_COK || !dugumler.some((d) => d.tur === 'parca')) return null;
  // Montaj kutusu: ön sırada alt her zaman üstten sonra gelir; sondan başa gezmek her üste altlarının kutusunu taşır.
  for (let i = dugumler.length - 1; i >= 0; i--) {
    const d = dugumler[i]!;
    if (d.ust === null || d.kutuEn === null || d.kutuUst === null) continue;
    const u = dugumler[d.ust - 1]!;
    u.kutuEn = u.kutuEn === null ? [...d.kutuEn] : (u.kutuEn.map((x, e) => Math.min(x, d.kutuEn![e]!)) as V3);
    u.kutuUst = u.kutuUst === null ? [...d.kutuUst] : (u.kutuUst.map((x, e) => Math.max(x, d.kutuUst![e]!)) as V3);
  }
  return dugumler;
}

// Bileşen listesi: aynı ad ve aynı ölçüdeki (döndürülmüş kutu ve hacim, 0,01 mm ve 1 mm3 duyarlıkla) parçalar tek satırda toplanır;
// yerleşim yönü sonucu değiştirmez. Sıra ilk görünüşe göre. dugumler: o bileşenin parça düğümlerinin sıraları.
export interface MontajBileseni {
  sira: number;
  ad: string | null;
  adet: number;
  obb: { a: number; b: number; c: number };
  hacimMm3: number | null;
  alanMm2: number;
  kapali: boolean;
  dugumler: number[];
}

export function bilesenListesi(dugumler: readonly MontajDugumu[]): MontajBileseni[] {
  const gruplar = new Map<string, MontajBileseni>();
  for (const d of dugumler) {
    if (d.tur !== 'parca' || d.obb === null) continue;
    const anahtar = JSON.stringify([d.ad, Math.round(d.obb.a * 100), Math.round(d.obb.b * 100), Math.round(d.obb.c * 100), d.hacimMm3 === null ? null : Math.round(d.hacimMm3)]);
    const g = gruplar.get(anahtar);
    if (g !== undefined) {
      g.adet++;
      g.dugumler.push(d.sira);
      continue;
    }
    gruplar.set(anahtar, {
      sira: gruplar.size + 1, ad: d.ad, adet: 1, obb: { ...d.obb }, hacimMm3: d.hacimMm3, alanMm2: d.alanMm2 ?? 0, kapali: d.kapali ?? false, dugumler: [d.sira],
    });
  }
  return [...gruplar.values()];
}

// Dosya sağlık raporu (kart 2143, 2140-1 a). Ölçüm B-rep okumasında, okuyucunun kendi onarımından sonra yapılır: onarımın kapattığı
// kusur görünmez, onarılamayan kalır. Onarımın yüzeyi kaydırarak kapattığı boşluk kenar toleransını büyütür (ölçülen: 5 mm kaymış yüzde
// tolerans 5 mm); bu yüzden tolerans da bulgudur.
export interface SaglikOlcumu {
  acikKenarSayisi: number;
  acikSinirSayisi: number;
  gecersizYuzSayisi: number;
  sekilGecerli: boolean;
  enBuyukToleransMm: number;
  kucukKenarSayisi: number;
  dosyaBirimi: string | null;
}

// Sınırlar (VARSAYIM, kart 2143; geri alma ucuz). Kenar 0,01 mm'den kısaysa ağ ve ölçü hesabını bozar; tolerans 0,01 mm'yi aşarsa ölçü o
// kadar belirsizdir, 0,1 mm'yi aşarsa CNC ölçüsü için güvenilmez. Parçanın en uzun kenarı 1 mm'den kısa ya da 10 m'den uzunsa birim
// büyük olasılıkla yanlıştır (inç dosya mm diye yazılmış ya da tersi). Serbest kenar dikişi 0,001 mm içinde aranır.
export const KUCUK_KENAR_MM = 0.01;
export const TOLERANS_DIKKAT_MM = 0.01;
export const TOLERANS_GUVENME_MM = 0.1;
export const OLCU_EN_AZ_MM = 1;
export const OLCU_EN_COK_MM = 10_000;
export const SERBEST_KENAR_DIKIS_MM = 0.001;
export const BIRIM_EN_UZUN = 40;

const MM_ADLARI = new Set(['millimetre', 'millimeter', 'mm']);

export type SaglikDurumu = 'iyi' | 'dikkat' | 'guvenme';
export type SaglikBulguKodu =
  | 'acik-kenar' | 'gecersiz-yuz' | 'gecersiz-sekil' | 'acik-ag' | 'buyuk-tolerans' | 'tolerans' | 'kucuk-kenar' | 'birim-mm-degil'
  | 'olcu-cok-kucuk' | 'olcu-cok-buyuk';
export interface SaglikBulgusu { kod: SaglikBulguKodu; durum: Exclude<SaglikDurumu, 'iyi'>; metin: string }

const sayi = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 4 });

// Bulgular ve genel durum. kapali ağ ölçümünden (occt-import-js), enBuyukOlcuMm döndürülmüş kutunun en uzun kenarıdır; ikisi de
// analizden gelir. Herhangi bir "guvenme" bulgusu genel durumu "guvenme", yalnız "dikkat" bulgusu "dikkat" yapar.
export function saglikDegerlendir(
  o: SaglikOlcumu, analiz: { kapali: boolean; enBuyukOlcuMm: number } | null,
): { durum: SaglikDurumu; bulgular: SaglikBulgusu[] } {
  const b: SaglikBulgusu[] = [];
  if (o.acikKenarSayisi > 0) {
    b.push({ kod: 'acik-kenar', durum: 'guvenme', metin: `${String(o.acikKenarSayisi)} açık kenar (${String(o.acikSinirSayisi)} açık sınır): model kapalı değil, hacim ve ağırlık güvenilmez.` });
  }
  if (o.gecersizYuzSayisi > 0) {
    b.push({ kod: 'gecersiz-yuz', durum: 'guvenme', metin: `${String(o.gecersizYuzSayisi)} geçersiz yüz: bu yüzlerdeki delik ve ölçü önerilerine güvenme.` });
  } else if (!o.sekilGecerli) {
    b.push({ kod: 'gecersiz-sekil', durum: 'guvenme', metin: 'Şekil geçerlilik denetiminden geçmedi (yüzler tek tek geçerli, aralarındaki bağ bozuk).' });
  }
  if (analiz !== null && !analiz.kapali && o.acikKenarSayisi === 0) {
    b.push({ kod: 'acik-ag', durum: 'guvenme', metin: 'Üçgen ağı kapanmadı: hacim hesaplanamadı.' });
  }
  if (o.enBuyukToleransMm > TOLERANS_GUVENME_MM) {
    b.push({ kod: 'buyuk-tolerans', durum: 'guvenme', metin: `En büyük kenar toleransı ${sayi(o.enBuyukToleransMm)} mm: yüzler arasında boşluk ya da kayma var, ölçüler bu kadar belirsiz.` });
  } else if (o.enBuyukToleransMm > TOLERANS_DIKKAT_MM) {
    b.push({ kod: 'tolerans', durum: 'dikkat', metin: `En büyük kenar toleransı ${sayi(o.enBuyukToleransMm)} mm: ince ölçülerde dikkat.` });
  }
  if (o.kucukKenarSayisi > 0) {
    b.push({ kod: 'kucuk-kenar', durum: 'dikkat', metin: `${String(o.kucukKenarSayisi)} kenar ${sayi(KUCUK_KENAR_MM)} mm'den kısa.` });
  }
  if (o.dosyaBirimi !== null && !MM_ADLARI.has(o.dosyaBirimi.toLowerCase())) {
    b.push({ kod: 'birim-mm-degil', durum: 'dikkat', metin: `Dosya birimi ${o.dosyaBirimi}; ölçüler mm'ye çevrildi, ilk parçada denetle.` });
  }
  if (analiz !== null && analiz.enBuyukOlcuMm < OLCU_EN_AZ_MM) {
    b.push({ kod: 'olcu-cok-kucuk', durum: 'dikkat', metin: `En uzun ölçü ${sayi(analiz.enBuyukOlcuMm)} mm: birim yanlış olabilir.` });
  } else if (analiz !== null && analiz.enBuyukOlcuMm > OLCU_EN_COK_MM) {
    b.push({ kod: 'olcu-cok-buyuk', durum: 'dikkat', metin: `En uzun ölçü ${sayi(analiz.enBuyukOlcuMm)} mm: birim yanlış olabilir.` });
  }
  const durum: SaglikDurumu = b.some((x) => x.durum === 'guvenme') ? 'guvenme' : b.length > 0 ? 'dikkat' : 'iyi';
  return { durum, bulgular: b };
}

// Dosyadaki birim adı: boşluk kırpılır, 40 karakteri aşan ya da boş ad null (güvenilmeyen girdi).
export function birimAdi(ad: unknown): string | null {
  if (typeof ad !== 'string') return null;
  const t = ad.trim();
  return t === '' || t.length > BIRIM_EN_UZUN ? null : t;
}

// IGES global bölümünün (sütun 73 'G') 14. alanı birim bayrağıdır; 3 ise 15. alandaki ad geçerlidir. Alan ayıracı 1., kayıt ayıracı 2.
// alandadır (boşsa ',' ve ';'). Metin Hollerith biçimindedir (nHxxx). Okunamazsa null.
const IGES_BIRIMLERI: Readonly<Record<number, string>> = {
  1: 'INCH', 2: 'MM', 4: 'FT', 5: 'MI', 6: 'M', 7: 'KM', 8: 'MIL', 9: 'UM', 10: 'CM', 11: 'UIN',
};
const IGES_GLOBAL_EN_COK_SATIR = 200;
export function igesBirimi(veri: Uint8Array): string | null {
  const metin = new TextDecoder('latin1').decode(veri.subarray(0, 82 * (IGES_GLOBAL_EN_COK_SATIR + 100)));
  const g = metin.split(/\r?\n/).filter((s) => s.length >= 73 && s[72] === 'G').slice(0, IGES_GLOBAL_EN_COK_SATIR).map((s) => s.slice(0, 72)).join('');
  if (g === '') return null;
  let i = 0;
  const ayirac = (): string | null => {
    if (g.startsWith('1H', i)) { const c = g[i + 2]; i += 3; return c ?? null; }
    return null;
  };
  const p = ayirac() ?? ',';
  if (g[i] === p) i++;
  const k = ayirac() ?? ';';
  const alanlar: string[] = [p, k];
  if (g[i] === p) i++;
  while (i < g.length && alanlar.length < 15) {
    const h = /^(\d+)H/.exec(g.slice(i, i + 12));
    let deger: string;
    if (h !== null) {
      const n = Number(h[1]);
      deger = g.slice(i + h[0].length, i + h[0].length + n);
      i += h[0].length + n;
      while (i < g.length && g[i] !== p && g[i] !== k) i++;
    } else {
      const j0 = i;
      while (i < g.length && g[i] !== p && g[i] !== k) i++;
      deger = g.slice(j0, i).trim();
    }
    alanlar.push(deger);
    if (g[i] === k) break;
    i++;
  }
  const bayrak = Number(alanlar[13]);
  if (bayrak === 3) return birimAdi(alanlar[14]);
  return IGES_BIRIMLERI[bayrak] ?? null;
}

// ---------------- Yüzey işaretleri (kart 2144) ----------------

export const YUZEY_ILETILERI = {
  analizYok: 'Model analizi bitmeden yüzey işaretlenemez.',
  yuzYok: 'Bu modelin yüzleri okunamadı; yüzey işaretlenemez.',
  yuzBilinmiyor: (sira: number): string => `${String(sira)} numaralı yüz bu modelde yok.`,
  yuzYinelendi: (sira: number): string => `${String(sira)} numaralı yüz birden çok kez işaretlendi; bir yüz tek işleme atanır.`,
  adimYok: (opNo: number): string => `OP ${String(opNo)} adımı ya da şartnamesi bugünkü rotada yüzey işlemi olarak yok.`,
} as const;

export type YuzeyIslemi = { tur: 'maske' } | { tur: 'rota'; opNo: number; sartnameId: number };

export const islemAnahtari = (i: YuzeyIslemi): string => (i.tur === 'maske' ? 'maske' : `rota:${String(i.opNo)}:${String(i.sartnameId)}`);

export interface YuzeyAlanYuzu { sira: number; alanMm2: number }
export interface YuzeyIsaretGirdisi { yuzSira: number; islem: YuzeyIslemi; oneri: boolean }

// İşlem başına toplam alan (ilk geçiş sırasıyla), işaretsiz ve toplam alan. Modelde olmayan yüzün işareti sayılmaz.
export function yuzeyAlanlari(yuzler: readonly YuzeyAlanYuzu[], isaretler: readonly YuzeyIsaretGirdisi[]): {
  alanlar: { islem: YuzeyIslemi; yuzSayisi: number; alanMm2: number; oneriVar: boolean }[];
  isaretsizMm2: number;
  toplamMm2: number;
} {
  const alan = new Map(yuzler.map((y) => [y.sira, y.alanMm2]));
  const gruplar = new Map<string, { islem: YuzeyIslemi; yuzSayisi: number; alanMm2: number; oneriVar: boolean }>();
  let isaretli = 0;
  for (const x of isaretler) {
    const a = alan.get(x.yuzSira);
    if (a === undefined) continue;
    const k = islemAnahtari(x.islem);
    const g = gruplar.get(k) ?? { islem: x.islem, yuzSayisi: 0, alanMm2: 0, oneriVar: false };
    g.yuzSayisi += 1;
    g.alanMm2 += a;
    g.oneriVar ||= x.oneri;
    gruplar.set(k, g);
    isaretli += a;
  }
  const toplamMm2 = yuzler.reduce((t, y) => t + y.alanMm2, 0);
  return { alanlar: [...gruplar.values()], isaretsizMm2: Math.max(0, toplamMm2 - isaretli), toplamMm2 };
}

// Kayıt denetimi: yüz modelde olmalı ve bir kez geçmeli; rota işaretinin adımı bugünkü rotada olmalı. Rotadan kalkmış adımın aynı yüzdeki
// kayıtlı işareti kalabilir (silinmez, uyarıyla görünür); yeni atama yapılamaz. Hata yoksa null.
export function yuzeyKaydiDenetle(
  yuzSiralari: ReadonlySet<number>, rotadaki: ReadonlySet<string>, kayitli: readonly YuzeyIsaretGirdisi[], isaretler: readonly YuzeyIsaretGirdisi[],
): string | null {
  const eski = new Map(kayitli.map((x) => [x.yuzSira, islemAnahtari(x.islem)]));
  const gorulen = new Set<number>();
  for (const x of isaretler) {
    if (!yuzSiralari.has(x.yuzSira)) return YUZEY_ILETILERI.yuzBilinmiyor(x.yuzSira);
    if (gorulen.has(x.yuzSira)) return YUZEY_ILETILERI.yuzYinelendi(x.yuzSira);
    gorulen.add(x.yuzSira);
    if (x.islem.tur === 'rota') {
      const k = islemAnahtari(x.islem);
      if (!rotadaki.has(k) && eski.get(x.yuzSira) !== k) return YUZEY_ILETILERI.adimYok(x.islem.opNo);
    }
  }
  return null;
}

export interface EslesenYuz {
  sira: number;
  tur: YuzTuru;
  ters: boolean;
  alanMm2: number;
  yaricapMm: number | null;
  eksen: readonly number[] | null;
  konum: readonly number[] | null;
}

const ESLESME_ALAN_ORANI = 1e-3;
const ESLESME_ALAN_MM2 = 0.01;
const ESLESME_UZUNLUK_MM = 0.01;
const ESLESME_YON = 1 - 1e-6;

function ayniYuzMu(a: EslesenYuz, b: EslesenYuz): boolean {
  if (a.tur !== b.tur || a.ters !== b.ters) return false;
  if (Math.abs(a.alanMm2 - b.alanMm2) > Math.max(ESLESME_ALAN_MM2, ESLESME_ALAN_ORANI * Math.max(a.alanMm2, b.alanMm2))) return false;
  if ((a.yaricapMm === null) !== (b.yaricapMm === null)) return false;
  if (a.yaricapMm !== null && b.yaricapMm !== null && Math.abs(a.yaricapMm - b.yaricapMm) > ESLESME_UZUNLUK_MM) return false;
  if (a.eksen !== null && b.eksen !== null) {
    const nokta = Math.abs(a.eksen.reduce((t, v, i) => t + v * (b.eksen![i] ?? 0), 0));
    if (nokta < ESLESME_YON) return false;
  }
  if (a.konum !== null && b.konum !== null && a.konum.some((v, i) => Math.abs(v - (b.konum![i] ?? Number.NaN)) > ESLESME_UZUNLUK_MM)) return false;
  return true;
}

// Önceki revizyonun yüzünü yeni revizyonda bulur (2140-4 a): tür, yön, alan, yarıçap, eksen ve konum aynı olan, daha önce alınmamış ilk yüz.
// Yüz sırası revizyonlar arasında değişebilir; eşleşmeyen işaret taşınmaz. Sonuç eski sıra -> yeni sıra.
export function yuzleriEslestir(eski: readonly EslesenYuz[], yeni: readonly EslesenYuz[]): Map<number, number> {
  const alinan = new Set<number>();
  const sonuc = new Map<number, number>();
  for (const e of eski) {
    const ayniSira = yeni.find((y) => y.sira === e.sira && !alinan.has(y.sira) && ayniYuzMu(e, y));
    const bulunan = ayniSira ?? yeni.find((y) => !alinan.has(y.sira) && ayniYuzMu(e, y));
    if (bulunan === undefined) continue;
    alinan.add(bulunan.sira);
    sonuc.set(e.sira, bulunan.sira);
  }
  return sonuc;
}

// Yeniden okunan modelin yüz listesi kayıttakiyle sırasıyla aynı mı: yüzey işaretleri ve özellik yüzleri sıraya bağlıdır.
export function yuzListesiAyni(kayitli: readonly EslesenYuz[], okunan: readonly Omit<EslesenYuz, 'sira'>[]): boolean {
  return kayitli.length === okunan.length && kayitli.every((k, i) => k.sira === i + 1 && ayniYuzMu(k, { ...okunan[i]!, sira: k.sira }));
}

// ---- Talaştan kaba süre (kart 3278; 1195 c: yalnız ekranda, rotaya yazılmaz) ----
// Kaldırma hızı güç sınırından: Q = Pc x verim x 60000 / kc (cm³/dk; Sandvik Coromant freze formülleri, Pc = ap ae vf kc / 60e6).
// kc P, M, K, N için Mitsubishi Materials freze gücü tablosunda fz 0,2 değeri; S ve H ile tezgâh gücü, verim, alt oran, finiş ve
// matkap değerleri VARSAYIM (kart 3278; geri alma ucuz: ölçümle kalibrasyon katmanı gelince değişir). kavrama CNC Kurulum'un
// malzeme davranışı kaba kavrama çarpanıyla aynı değerlerdir. Sonuç kalibresiz aralıktır.
export const SURE_TEZGAH_GUCU_KW = 7.5;
export const SURE_VERIM = 0.8;
export const SURE_KABA_ALT_ORAN = 0.3;
export const SURE_FINIS_CM2_DK = { alt: 20, ust: 80 } as const;
export const SURE_DELIK_KONUM_DK = 0.1;
export const SURE_DELIK_BANT = { alt: 0.7, ust: 1.5 } as const;
interface IsoSureKatsayisi { kc: number; kavrama: number; vcMatkap: number }
export const SURE_ISO: Readonly<Record<GeometriIsoGrubu, IsoSureKatsayisi>> = {
  P: { kc: 1950, kavrama: 1, vcMatkap: 80 },
  M: { kc: 1970, kavrama: 0.8, vcMatkap: 50 },
  K: { kc: 2500, kavrama: 1, vcMatkap: 90 },
  N: { kc: 480, kavrama: 1.1, vcMatkap: 200 },
  S: { kc: 2800, kavrama: 0.6, vcMatkap: 25 },
  H: { kc: 3500, kavrama: 0.45, vcMatkap: 30 },
};

// 3321-2: Kienzle bağıntısı kc = kc1 x hm^-mc (ISCAR "Machining calculations"); hm kaba frezede ortalama talaş kalınlığı, VARSAYIM 0,1 mm
// (ISCAR örneği; geri alma ucuz, kalibrasyon farkı taşır). kc1 ve mc Malzemeler sınıfından (malzemeler KESME_SINIFLARI).
export const SURE_HM_MM = 0.1;
export function kienzleKc(kc1: number, mc: number, hmMm: number = SURE_HM_MM): number {
  return Math.round(kc1 * hmMm ** -mc);
}

export interface SureDeligi { capMm: number; derinlikMm: number }
// kc ve gucKw verilmezse ISO grubunun ortalama kc'si ve SURE_TEZGAH_GUCU_KW.
export interface SureGirdisi {
  iso: GeometriIsoGrubu; hamHacimMm3: number; parcaHacimMm3: number; alanMm2: number; delikler: readonly SureDeligi[] | null;
  kc?: number | undefined; gucKw?: number | undefined;
}
export interface SureKalemi { kalem: 'kaba' | 'finis' | 'delik'; altDk: number; ustDk: number; adet: number | null }
export interface SureSonucu { talasMm3: number; kalemler: SureKalemi[]; altDk: number; ortaDk: number; ustDk: number }

const dk4 = (x: number): number => Math.round(x * 1e4) / 1e4;

// GEO-SU1: kaba üst hız güç sınırıdır, alt hız onun SURE_KABA_ALT_ORAN katı (takım, strateji, hava kesme).
export function kabaHiziCm3Dk(iso: GeometriIsoGrubu, kc?: number, gucKw?: number): { alt: number; ust: number } {
  const k = SURE_ISO[iso];
  const ust = ((gucKw ?? SURE_TEZGAH_GUCU_KW) * SURE_VERIM * 60_000 / (kc ?? k.kc)) * k.kavrama;
  return { alt: ust * SURE_KABA_ALT_ORAN, ust };
}

// GEO-SU2: matkap süresi boy / (f x n); n = 1000 vc / (pi D), f = 0,015 D (0,05-0,4 mm/dev), delik başına konumlama eklenir.
export function delikDk(iso: GeometriIsoGrubu, d: SureDeligi): number {
  const n = (1000 * SURE_ISO[iso].vcMatkap) / (Math.PI * d.capMm);
  const f = Math.min(0.4, Math.max(0.05, 0.015 * d.capMm));
  return d.derinlikMm / (f * n) + SURE_DELIK_KONUM_DK;
}

// GEO-SU3: talaş ham - parça; delik hacmi matkapla alındığı için kabadan düşülür. Talaş yoksa (ham parçadan küçük ya da eşit) null.
// Aralık kalemlerin alt ve üst toplamıdır; orta, ikisinin geometrik ortalamasıdır (süre hataları çarpımsaldır).
export function sureTahmini(g: SureGirdisi): SureSonucu | null {
  const talas = g.hamHacimMm3 - g.parcaHacimMm3;
  if (!(talas > 0)) return null;
  const delikler = (g.delikler ?? []).filter((d) => d.capMm > 0 && d.derinlikMm > 0);
  const delikHacmi = delikler.reduce((t, d) => t + (Math.PI * d.capMm ** 2 / 4) * d.derinlikMm, 0);
  const kabaCm3 = Math.max(0, talas - delikHacmi) / 1000;
  const q = kabaHiziCm3Dk(g.iso, g.kc, g.gucKw);
  const oran = SURE_ISO[g.iso].vcMatkap / SURE_ISO.P.vcMatkap;
  const alanCm2 = g.alanMm2 / 100;
  const kalemler: SureKalemi[] = [
    { kalem: 'kaba', altDk: dk4(kabaCm3 / q.ust), ustDk: dk4(kabaCm3 / q.alt), adet: null },
    { kalem: 'finis', altDk: dk4(alanCm2 / (SURE_FINIS_CM2_DK.ust * oran)), ustDk: dk4(alanCm2 / (SURE_FINIS_CM2_DK.alt * oran)), adet: null },
  ];
  if (g.delikler !== null && delikler.length > 0) {
    const t = delikler.reduce((s, d) => s + delikDk(g.iso, d), 0);
    kalemler.push({ kalem: 'delik', altDk: dk4(t * SURE_DELIK_BANT.alt), ustDk: dk4(t * SURE_DELIK_BANT.ust), adet: delikler.length });
  }
  const alt = kalemler.reduce((s, k) => s + k.altDk, 0), ust = kalemler.reduce((s, k) => s + k.ustDk, 0);
  return { talasMm3: dk4(talas), kalemler, altDk: dk4(alt), ortaDk: dk4(Math.sqrt(alt * ust)), ustDk: dk4(ust) };
}

// GEO-SU11 (3278 D): rota karşılaştırmasının toplamları. Teorik toplam işlem süresi dolu adımlardır; boş adım varsa eksik true. Ölçüm toplamı
// ölçülmüş adımların ortancalarıdır; hiç ölçüm yoksa null. Talaşlı adım yoksa iki toplam da null (sıfır uydurulmaz).
export function rotaToplamlari(adimlar: readonly GeometriTalasliAdim[]): {
  adimlar: GeometriTalasliAdim[]; islemToplamDk: number | null; olcumToplamDk: number | null; eksik: boolean;
} {
  const islem = adimlar.flatMap((a) => (a.islemDk === null ? [] : [a.islemDk]));
  const olcum = adimlar.flatMap((a) => (a.olcumOrtancaDk === null ? [] : [a.olcumOrtancaDk]));
  const topla = (x: number[]) => (x.length === 0 ? null : dk4(x.reduce((s, v) => s + v, 0)));
  return { adimlar: [...adimlar], islemToplamDk: topla(islem), olcumToplamDk: topla(olcum), eksik: islem.length < adimlar.length };
}

// ---- Süre kalibrasyonu (3321-3; KURGU 3321 bölüm 2 ve 6, S1 a: okumada hesaplanır, tabloya yazılmaz) ----
// Eşleme parça düzeyindedir: tahmin parçanın kalibresiz olası süresi, ölçüm rotadaki bütün talaşlı adımların ölçüm ortancalarının
// toplamı (yalnız bütün adımları ölçülmüş parça). Hata oransaldır: r = ln(ölçüm / tahmin). Aşama veriyle kendiliğinden ilerler:
// 5 parçadan az kalibresiz; 5'ten sonra tek çarpan exp(ortanca r); 20'den sonra malzeme grubu (ISO), tezgâh ve işlem türü çarpanı
// kısmi havuzlamayla exp((n x grup ort + tau x genel ort) / (n + tau)), tau 5; 40'tan sonra bileşen regresyonu (negatif olmayan en
// küçük kareler: kaba, finiş, delik, özellik sayısı). Aralık bölünmüş konformal: düzeltilmiş artıkların P10-P90'ı; 9 çiftten azsa en
// küçük ve en büyük artık, "geniş" işaretli. Eşikler ve tau VARSAYIM (geri alma ucuz).
export const KALIBRASYON_ESIGI = { tek: 5, grup: 20, regresyon: 40 } as const;
export const KALIBRASYON_TAU = 5;
export const KALIBRASYON_ARALIK_EN_AZ = 9;
export const KALIBRASYON_GRUP_TURLERI = ['malzeme', 'tezgah', 'islem', 'geometri'] as const;
export type KalibrasyonGrupTuru = (typeof KALIBRASYON_GRUP_TURLERI)[number];
export type KalibrasyonAsamasi = 'kalibresiz' | 'tek' | 'grup' | 'regresyon';

export interface KalibrasyonCifti {
  malzemeNo: number; tahminDk: number; olcumDk: number; disarida: boolean;
  gruplar: Readonly<Record<KalibrasyonGrupTuru, string | null>>;
  // Bileşenler (regresyon): kalemlerin olası süresi (alt ve üstün geometrik ortası) ve tanınan özellik sayısı.
  kabaDk: number; finisDk: number; delikDk: number; ozellikSayisi: number;
}
export interface KalibrasyonGrubu { tur: KalibrasyonGrupTuru; anahtar: string; n: number; carpan: number; hataYuzde: number | null; azVeri: boolean }
export interface KalibrasyonSonucu {
  asama: KalibrasyonAsamasi; n: number; disarida: number;
  carpan: number | null; hataYuzde: number | null; kalibresizHataYuzde: number | null;
  gruplar: KalibrasyonGrubu[];
  // Düzeltilmiş tahminin log artık bandı (ln); n 5'ten azsa null.
  aralik: { altLn: number; ustLn: number; genis: boolean } | null;
  regresyon: { kaba: number; finis: number; delik: number; ozellik: number } | null;
}

const ortanca = (x: readonly number[]): number => {
  const s = [...x].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const ortalama = (x: readonly number[]): number => x.reduce((t, v) => t + v, 0) / x.length;
const yuzde4 = (x: number): number => Math.round(x * 1e4) / 1e2;
const carpan4 = (x: number): number => Math.round(x * 1e4) / 1e4;

// Negatif olmayan en küçük kareler (az sütunlu; izdüşümlü koordinat inişi, dışbükey problemde en küçüğe yakınsar).
export function negatifOlmayanEnKucukKareler(x: readonly (readonly number[])[], y: readonly number[], tur = 500): number[] {
  const p = x[0]?.length ?? 0;
  const b = new Array<number>(p).fill(0);
  const kare = Array.from({ length: p }, (_, j) => x.reduce((t, s) => t + s[j]! ** 2, 0));
  for (let k = 0; k < tur; k += 1) {
    let degisim = 0;
    for (let j = 0; j < p; j += 1) {
      if (kare[j]! === 0) continue;
      const artikCarpim = x.reduce((t, s, i) => t + s[j]! * (y[i]! - s.reduce((u, v, l) => u + v * b[l]!, 0)), 0);
      const yeni = Math.max(0, b[j]! + artikCarpim / kare[j]!);
      degisim = Math.max(degisim, Math.abs(yeni - b[j]!));
      b[j] = yeni;
    }
    if (degisim < 1e-9) break;
  }
  return b;
}

const bilesenler = (c: KalibrasyonCifti): number[] => [c.kabaDk, c.finisDk, c.delikDk, c.ozellikSayisi];

// Bir parçanın düzeltilmiş olası süresi (dk). Regresyon aşamasında bileşenlerden; öteki aşamalarda tahmin x çarpan. Grup aşamasında
// çarpan genel x her grubun genele oranı (log uzayında toplanır: üç grup genel sapmayı üç kez saymaz). Bilinmeyen grup genel kalır.
export function kalibreOrta(s: KalibrasyonSonucu, c: Pick<KalibrasyonCifti, 'tahminDk' | 'gruplar' | 'kabaDk' | 'finisDk' | 'delikDk' | 'ozellikSayisi'>): number | null {
  if (s.carpan === null) return null;
  if (s.regresyon !== null) {
    const r = s.regresyon;
    const t = r.kaba * c.kabaDk + r.finis * c.finisDk + r.delik * c.delikDk + r.ozellik * c.ozellikSayisi;
    if (t > 0) return t;
  }
  return c.tahminDk * parcaCarpani(s, c.gruplar);
}

export function parcaCarpani(s: KalibrasyonSonucu, gruplar: Readonly<Record<KalibrasyonGrupTuru, string | null>>): number {
  if (s.carpan === null) return 1;
  const g = Math.log(s.carpan);
  let ln = g;
  for (const tur of KALIBRASYON_GRUP_TURLERI) {
    const k = s.gruplar.find((x) => x.tur === tur && x.anahtar === gruplar[tur]);
    if (k !== undefined) ln += Math.log(k.carpan) - g;
  }
  return Math.exp(ln);
}

const hataYuzde = (ciftler: readonly KalibrasyonCifti[], tahmin: (c: KalibrasyonCifti) => number | null): number | null => {
  const h = ciftler.flatMap((c) => { const t = tahmin(c); return t === null || !(t > 0) ? [] : [Math.abs(c.olcumDk / t - 1)]; });
  return h.length === 0 ? null : yuzde4(ortanca(h));
};

export function kalibrasyonHesapla(tum: readonly KalibrasyonCifti[]): KalibrasyonSonucu {
  const ciftler = tum.filter((c) => !c.disarida && c.tahminDk > 0 && c.olcumDk > 0);
  const n = ciftler.length;
  const disarida = tum.filter((c) => c.disarida).length;
  const bos: KalibrasyonSonucu = { asama: 'kalibresiz', n, disarida, carpan: null, hataYuzde: null, kalibresizHataYuzde: hataYuzde(ciftler, (c) => c.tahminDk), gruplar: [], aralik: null, regresyon: null };
  if (n < KALIBRASYON_ESIGI.tek) return bos;
  const r = ciftler.map((c) => Math.log(c.olcumDk / c.tahminDk));
  const genelOrt = ortalama(r);
  const asama: KalibrasyonAsamasi = n >= KALIBRASYON_ESIGI.regresyon ? 'regresyon' : n >= KALIBRASYON_ESIGI.grup ? 'grup' : 'tek';
  const carpan = carpan4(Math.exp(ortanca(r)));
  const gruplar: KalibrasyonGrubu[] = [];
  if (asama !== 'tek') {
    for (const tur of KALIBRASYON_GRUP_TURLERI) {
      const anahtarlar = [...new Set(ciftler.flatMap((c) => (c.gruplar[tur] === null ? [] : [c.gruplar[tur]!])))].sort((a, b) => a.localeCompare(b, 'tr'));
      for (const anahtar of anahtarlar) {
        const ic = ciftler.filter((c) => c.gruplar[tur] === anahtar);
        const ort = ortalama(ic.map((c) => Math.log(c.olcumDk / c.tahminDk)));
        const k = carpan4(Math.exp((ic.length * ort + KALIBRASYON_TAU * genelOrt) / (ic.length + KALIBRASYON_TAU)));
        gruplar.push({ tur, anahtar, n: ic.length, carpan: k, hataYuzde: hataYuzde(ic, (c) => c.tahminDk * k), azVeri: ic.length < KALIBRASYON_ESIGI.grup });
      }
    }
  }
  let regresyon: KalibrasyonSonucu['regresyon'] = null;
  if (asama === 'regresyon') {
    const [kaba = 0, finis = 0, delik = 0, ozellik = 0] = negatifOlmayanEnKucukKareler(ciftler.map(bilesenler), ciftler.map((c) => c.olcumDk));
    regresyon = { kaba: carpan4(kaba), finis: carpan4(finis), delik: carpan4(delik), ozellik: carpan4(ozellik) };
  }
  const s: KalibrasyonSonucu = { ...bos, asama, carpan, gruplar, regresyon };
  // Regresyon gruptan kötüyse kullanılmaz (az bileşenli parçalarda tek çarpan daha iyi olabilir); karşılaştırma aynı çiftlerde.
  if (regresyon !== null) {
    const regHata = hataYuzde(ciftler, (c) => kalibreOrta(s, c));
    const grupHata = hataYuzde(ciftler, (c) => c.tahminDk * parcaCarpani(s, c.gruplar));
    if (regHata === null || (grupHata !== null && regHata >= grupHata)) s.regresyon = null;
  }
  const artik = ciftler.map((c) => Math.log(c.olcumDk / (kalibreOrta(s, c) ?? c.tahminDk))).sort((a, b) => a - b);
  const genis = n < KALIBRASYON_ARALIK_EN_AZ;
  const alt = genis ? artik[0]! : artik[Math.max(0, Math.floor((n + 1) * 0.1) - 1)]!;
  const ust = genis ? artik[n - 1]! : artik[Math.min(n - 1, Math.ceil((n + 1) * 0.9) - 1)]!;
  return { ...s, hataYuzde: hataYuzde(ciftler, (c) => kalibreOrta(s, c)), aralik: { altLn: alt, ustLn: ust, genis } };
}

export const KALIBRASYON_ILETILERI = { malzemeYok: 'Malzeme kartı bulunamadı.' } as const;

// Süre kartının kalibre aralığı: parçanın düzeltilmiş olası süresi ve log artık bandı. Çarpan parçanın kendi çarpanıdır (grup aşamasında
// genelden farklı; regresyonda düzeltilmiş / kalibresiz). Kalibresizse null.
export function kalibreAralik(s: KalibrasyonSonucu, c: Pick<KalibrasyonCifti, 'tahminDk' | 'gruplar' | 'kabaDk' | 'finisDk' | 'delikDk' | 'ozellikSayisi'>): {
  asama: KalibrasyonAsamasi; n: number; carpan: number; altDk: number; ortaDk: number; ustDk: number; genis: boolean; hataYuzde: number | null; regresyon: boolean;
} | null {
  const orta = kalibreOrta(s, c);
  if (orta === null || s.aralik === null || !(c.tahminDk > 0)) return null;
  const d4 = (x: number): number => Math.round(x * 1e4) / 1e4;
  return {
    asama: s.asama, n: s.n, carpan: d4(orta / c.tahminDk), altDk: d4(orta * Math.exp(s.aralik.altLn)), ortaDk: d4(orta),
    ustDk: d4(orta * Math.exp(s.aralik.ustLn)), genis: s.aralik.genis, hataYuzde: s.hataYuzde, regresyon: s.regresyon !== null,
  };
}

// Kalibrasyonda her malzemenin tek modeli: kapak seçili olan, yoksa en son yayına giren (en büyük revizyon; malzemeGeometrisi kuralı).
export function malzemeBasinaModel<T extends { malzemeNo: number; kapak: boolean; revizyonId: number }>(liste: readonly T[]): Map<number, T> {
  const secili = new Map<number, T>();
  for (const m of liste) {
    const o = secili.get(m.malzemeNo);
    if (o === undefined || Number(m.kapak) > Number(o.kapak) || (m.kapak === o.kapak && m.revizyonId > o.revizyonId)) secili.set(m.malzemeNo, m);
  }
  return secili;
}

// ---- Başlangıç katsayıları (3363; ARASTIRMA 3363 bölüm 2) ----
// Ölçüm gelmeden tahmin malzemeye, tasarıma ve geometriye göre değişsin diye kalibresiz kalemlerin üstüne gelen çarpanlar:
//   süre = [kaba x Mk + (finiş x Y + delik x D) x T x Mf] x G / V + B x E
// Yerleşik değerler burada (kaynak 'kaynakli' ya da 'tahmin', dayanak metni); elle değişen değer tabloda durur ve yerleşiğin yerine
// geçer. Ölçüm kalibrasyonu bu tahminin üstüne düzeltir (artık ln(ölçüm / başlangıç)).
// Malzeme: hedef K = 78 / işlenebilirlik (1018 = 1; Engineering ToolBox, Machining Doctor; Armillotta 2021 malzeme çarpanı). Fizik
// modeli kabada kc ve ISO kavramayı, finişte ISO matkap hızını zaten taşır; çarpan yalnız artan farktır (Mk = K / fizik kaba oranı,
// Mf = K / fizik finiş oranı). Yüzey: Ra ~ f²/(32 r) ise finiş süresi sqrt(3,2 / Ra) ile büyür. Tolerans: Armillotta karmaşıklık üssü
// 0,37 ile Modus teslim tablosu arası. V: Makino taraması (çevrimin %30'u kesme dışı). E: Armillotta tutma süresi (ağırlığa göre).
export type OnselKaynagi = 'kaynakli' | 'tahmin';
export interface OnselYerlesik { deger: number; kaynak: OnselKaynagi; dayanak: string }
export const ONSEL_TURLERI = ['malzeme', 'yuzey', 'tolerans', 'delik', 'geometri', 'cidar', 'kesme', 'tutma'] as const;
export type OnselTuru = (typeof ONSEL_TURLERI)[number];
export const YUZEY_RA = ['6.3', '3.2', '1.6', '0.8', '0.4'] as const;
export type YuzeyRa = (typeof YUZEY_RA)[number];
export const TOLERANS_SINIFLARI = ['genel', 'hassas', 'cok-hassas', 'ultra'] as const;
export type ToleransSinifi = (typeof TOLERANS_SINIFLARI)[number];
export const GEOMETRI_TIPLERI = ['donel', 'prizmatik', 'plaka'] as const;
export type GeometriTipi = (typeof GEOMETRI_TIPLERI)[number];
export const VARSAYILAN_TASARIM: { ra: YuzeyRa; tolerans: ToleransSinifi } = { ra: '3.2', tolerans: 'genel' };
// Delik L/D, cidar ve ağırlık bant sınırları (üst sınırlar; son bant açık).
export const DELIK_LD_SINIRI = { kisa: 3, orta: 5 } as const;
export const CIDAR_SINIRI_MM = { ince: 3, orta: 6 } as const;
export const TUTMA_SINIRI_KG = [0.2, 5, 15, 25] as const;
export const ONSEL_SINIRI = { carpan: { en: 0.05, cok: 20 }, kesme: { en: 0.3, cok: 1 }, tutma: { en: 0, cok: 30 } } as const;

const y = (deger: number, kaynak: OnselKaynagi, dayanak: string): OnselYerlesik => ({ deger, kaynak, dayanak });
const MALZEME_ONSEL: Readonly<Record<string, readonly [number, number, OnselKaynagi, string]>> = {
  'metal/karbon': [1, 1, 'kaynakli', '1018 işlenebilirlik 78 (taban)'],
  'metal/sac': [1, 1, 'kaynakli', 'Karbon çeliğiyle aynı'],
  'metal/islah': [0.86, 1.3, 'kaynakli', 'Armillotta orta karbon 1,3; 1040 64, 4140 66'],
  'metal/celikdokum': [0.86, 1.3, 'tahmin', 'İslah çeliğiyle aynı alındı'],
  'metal/yay': [0.92, 1.75, 'kaynakli', '1095 işlenebilirlik 42'],
  'metal/takim': [1.16, 2.2, 'kaynakli', 'D2 27, O1 42, A2 42; Armillotta alaşımlı 2'],
  'metal/paslanmaz': [0.9, 1.09, 'kaynakli', '304 ve 316 işlenebilirlik 45; Armillotta 1,5'],
  'metal/dokme': [1.56, 1.46, 'kaynakli', 'Armillotta dökme demir 1,3; gri sınıf 25 55'],
  'metal/aluminyum': [0.58, 0.75, 'kaynakli', 'Armillotta alüminyum 0,3; soğuk çekme 360'],
  'metal/aldokum': [0.68, 0.87, 'tahmin', 'Silisyum aşındırır; dökümde 450, basınçlıda 76'],
  'metal/bakir': [0.92, 1.25, 'kaynakli', 'Armillotta bakır alaşımı 0,5'],
  'metal/magnezyum': [1, 0.5, 'kaynakli', 'Magnezyum işlenebilirlik 480'],
  'metal/cinko': [2.51, 1.25, 'tahmin', 'Kaynak bulunamadı'],
  'metal/titanyum': [1.77, 1.22, 'kaynakli', 'Ti-6Al-4V işlenebilirlik %20'],
  'metal/nikel': [1.79, 2.44, 'kaynakli', 'Inconel 718 işlenebilirlik %10; Hastelloy X 19'],
  'metal/kobalt': [1.37, 1.88, 'tahmin', 'Nikel ile Hastelloy arası alındı'],
  'metal/wha': [1.41, 0.94, 'tahmin', 'Kaynak bulunamadı'],
  'metal/refrakter': [2.35, 1.56, 'tahmin', 'Kaynak bulunamadı'],
};
export const ONSEL_YERLESIK: Readonly<Record<string, OnselYerlesik>> = {
  ...Object.fromEntries(Object.entries(MALZEME_ONSEL).flatMap(([s, [k, f, kaynak, d]]) => [
    [`malzeme.kaba.${s}`, y(k, kaynak, d)], [`malzeme.finis.${s}`, y(f, kaynak, d)],
  ])),
  'yuzey.6.3': y(0.71, 'kaynakli', 'sqrt(3,2 / Ra)'), 'yuzey.3.2': y(1, 'kaynakli', 'Taban'), 'yuzey.1.6': y(1.41, 'kaynakli', 'sqrt(3,2 / Ra)'),
  'yuzey.0.8': y(2, 'kaynakli', 'sqrt(3,2 / Ra)'), 'yuzey.0.4': y(2.83, 'kaynakli', 'sqrt(3,2 / Ra); taşlama ayrı adım olabilir'),
  'tolerans.genel': y(1, 'tahmin', '±0,1 ve gevşek; taban'), 'tolerans.hassas': y(1.1, 'tahmin', '±0,05; Armillotta 1,04 ile Modus 1,25 arası'),
  'tolerans.cok-hassas': y(1.25, 'tahmin', '±0,02'), 'tolerans.ultra': y(1.45, 'tahmin', '±0,01 ve sıkı'),
  'delik.kisa': y(1, 'tahmin', 'L/D ≤ 3'), 'delik.orta': y(1.3, 'tahmin', 'L/D 3-5; kademeli delme'), 'delik.derin': y(1.6, 'tahmin', 'L/D > 5'),
  'geometri.donel': y(1, 'kaynakli', 'Armillotta: şekil anlamlı çıkmadı'), 'geometri.prizmatik': y(1, 'kaynakli', 'Armillotta: şekil anlamlı çıkmadı'),
  'geometri.plaka': y(1, 'kaynakli', 'Armillotta: şekil anlamlı çıkmadı'),
  'cidar.ince': y(1.3, 'tahmin', '2 x hacim / alan < 3 mm'), 'cidar.orta': y(1.15, 'tahmin', '2 x hacim / alan 3-6 mm'),
  'kesme.pay': y(0.7, 'kaynakli', 'Makino: çevrimin %30\'u kesme dışı'),
  'tutma.0': y(0.5, 'kaynakli', 'Armillotta: 0,2 kg altı'), 'tutma.1': y(0.75, 'kaynakli', 'Armillotta: 5 kg altı'),
  'tutma.2': y(1, 'kaynakli', 'Armillotta: 15 kg altı'), 'tutma.3': y(1.5, 'kaynakli', 'Armillotta: 25 kg altı'), 'tutma.4': y(3, 'tahmin', '25 kg ve üstü'),
};

export function onselTuru(anahtar: string): OnselTuru | null {
  const t = anahtar.split('.')[0] ?? '';
  return (ONSEL_TURLERI as readonly string[]).includes(t) ? (t as OnselTuru) : null;
}

// Elle yazılabilecek değerin sınırı; anahtar yerleşikte yoksa null (bilinmeyen anahtar yazılmaz).
export function onselSiniri(anahtar: string): { en: number; cok: number } | null {
  if (!Object.hasOwn(ONSEL_YERLESIK, anahtar)) return null;
  const t = onselTuru(anahtar);
  return t === 'kesme' ? ONSEL_SINIRI.kesme : t === 'tutma' ? ONSEL_SINIRI.tutma : ONSEL_SINIRI.carpan;
}

export const ONSEL_ILETILERI = {
  anahtarYok: 'Bu katsayı tanınmıyor.',
  sinirDisi: (en: number, cok: number) => `Değer ${String(en).replace('.', ',')} ile ${String(cok).replace('.', ',')} arasında olmalı.`,
} as const;

export interface OnselElle { deger: number; not: string | null; kisi: string | null; zaman: string }
export interface OnselSatiri extends OnselYerlesik { anahtar: string; tur: OnselTuru; yerlesik: number; elle: OnselElle | null }
// Yerleşik ve elle değerlerin birleşimi; elle değer tanınmayan anahtardaysa (ileride kaldırılan katsayı) yok sayılır.
export function onselSatirlari(elle: ReadonlyMap<string, OnselElle>): OnselSatiri[] {
  return Object.entries(ONSEL_YERLESIK).map(([anahtar, ys]) => {
    const e = elle.get(anahtar) ?? null;
    return { anahtar, tur: onselTuru(anahtar)!, ...ys, yerlesik: ys.deger, deger: e?.deger ?? ys.deger, elle: e };
  });
}
export type OnselDegerleri = ReadonlyMap<string, number>;
export function onselDegerleri(satirlar: readonly OnselSatiri[]): Map<string, number> {
  return new Map(satirlar.map((s) => [s.anahtar, s.deger]));
}
const deger = (k: OnselDegerleri, anahtar: string, yoksa = 1): number => k.get(anahtar) ?? ONSEL_YERLESIK[anahtar]?.deger ?? yoksa;

export function delikBandi(ld: number): 'kisa' | 'orta' | 'derin' {
  return ld <= DELIK_LD_SINIRI.kisa ? 'kisa' : ld <= DELIK_LD_SINIRI.orta ? 'orta' : 'derin';
}
export function cidarBandi(mm: number | null): 'ince' | 'orta' | null {
  if (mm === null) return null;
  return mm < CIDAR_SINIRI_MM.ince ? 'ince' : mm < CIDAR_SINIRI_MM.orta ? 'orta' : null;
}
export function tutmaBandi(kg: number | null): number {
  if (kg === null) return 1;
  const i = TUTMA_SINIRI_KG.findIndex((s) => kg < s);
  return i === -1 ? TUTMA_SINIRI_KG.length : i;
}
// Ortalama cidar kalınlığı 2 x hacim / alan (ince levhada kalınlığa eşit; kalın parçada büyür).
export function ortalamaCidarMm(hacimMm3: number | null, alanMm2: number): number | null {
  return hacimMm3 === null || !(alanMm2 > 0) ? null : (2 * hacimMm3) / alanMm2;
}
// Bağlama sayısı: dönel ve plaka 2; prizmatikte özelliklerin farklı eksen yönü sayısı (zıt yön ayrı yüzdür), en az 2 en çok 6.
export function baglamaSayisi(tip: GeometriTipi, eksenler: readonly (readonly number[])[]): number {
  if (tip !== 'prizmatik') return 2;
  const yonler: number[][] = [];
  for (const e of eksenler) {
    const n = Math.hypot(e[0] ?? 0, e[1] ?? 0, e[2] ?? 0);
    if (!(n > 0)) continue;
    const u = [(e[0] ?? 0) / n, (e[1] ?? 0) / n, (e[2] ?? 0) / n];
    if (!yonler.some((v) => v[0]! * u[0]! + v[1]! * u[1]! + v[2]! * u[2]! > 0.98)) yonler.push(u);
  }
  return Math.min(6, Math.max(2, yonler.length));
}

export interface OnselGirdisi {
  sinif: string | null; kalemler: readonly SureKalemi[];
  // Delik kaleminin L/D çarpanı için her deliğin kalibresiz süresi ve L/D oranı.
  delikler: readonly { dk: number; ld: number }[];
  ra: YuzeyRa; tolerans: ToleransSinifi; tip: GeometriTipi; cidarMm: number | null; baglama: number; agirlikKg: number | null;
}
export type OnselDokumSatiri =
  | { tur: 'kaba' | 'finis' | 'delik'; kalibresizDk: number; carpanlar: { anahtar: string; deger: number }[]; araToplamDk: number }
  | { tur: 'geometri'; carpanlar: { anahtar: string; deger: number }[]; araToplamDk: number }
  | { tur: 'kesme'; anahtar: string; deger: number; araToplamDk: number }
  | { tur: 'baglama'; anahtar: string; adet: number; tutmaDk: number; araToplamDk: number };
export interface OnselSonucu { altDk: number; ortaDk: number; ustDk: number; dokum: OnselDokumSatiri[] }

const olasiDk = (k: { altDk: number; ustDk: number } | undefined): number => (k === undefined ? 0 : Math.sqrt(k.altDk * k.ustDk));

// GEO-ON1: kalemlerin alt, orta ve üst değerlerine aynı çarpanlar uygulanır; tutma süresi üç değere de eklenir. Sınıf tabloda yoksa
// malzeme çarpanı 1 (fizik modeli olduğu gibi). Döküm olası değer (orta) üzerindendir; ara toplam her satırdan sonraki toplamdır.
export function onselSure(g: OnselGirdisi, k: OnselDegerleri): OnselSonucu {
  const kalem = (ad: SureKalemi['kalem']) => g.kalemler.find((x) => x.kalem === ad);
  const mk = g.sinif === null ? null : `malzeme.kaba.${g.sinif}`;
  const mf = g.sinif === null ? null : `malzeme.finis.${g.sinif}`;
  const mkD = mk !== null && Object.hasOwn(ONSEL_YERLESIK, mk) ? deger(k, mk) : 1;
  const mfD = mf !== null && Object.hasOwn(ONSEL_YERLESIK, mf) ? deger(k, mf) : 1;
  const yA = `yuzey.${g.ra}`, tA = `tolerans.${g.tolerans}`;
  const toplamDelik = g.delikler.reduce((t, d) => t + d.dk, 0);
  const dCarpan = toplamDelik > 0 ? g.delikler.reduce((t, d) => t + d.dk * deger(k, `delik.${delikBandi(d.ld)}`), 0) / toplamDelik : 1;
  const dBantlar = [...new Set(g.delikler.map((d) => `delik.${delikBandi(d.ld)}`))];
  const gA = `geometri.${g.tip}`;
  const cb = cidarBandi(g.cidarMm);
  const gCarpan = deger(k, gA) * (cb === null ? 1 : deger(k, `cidar.${cb}`));
  const v = deger(k, 'kesme.pay', ONSEL_YERLESIK['kesme.pay']!.deger);
  const tutmaA = `tutma.${String(tutmaBandi(g.agirlikKg))}`;
  const e = deger(k, tutmaA, 0);
  const cKaba = mkD, cFinis = deger(k, yA) * deger(k, tA) * mfD, cDelik = dCarpan * deger(k, tA) * mfD;
  const uygula = (sec: (x: { altDk: number; ustDk: number }) => number): number => {
    const v0 = (ad: SureKalemi['kalem']) => { const x = kalem(ad); return x === undefined ? 0 : sec(x); };
    return ((v0('kaba') * cKaba + v0('finis') * cFinis + v0('delik') * cDelik) * gCarpan) / v + g.baglama * e;
  };
  const kabaO = olasiDk(kalem('kaba')) * cKaba, finisO = olasiDk(kalem('finis')) * cFinis, delikO = olasiDk(kalem('delik')) * cDelik;
  const dokum: OnselDokumSatiri[] = [];
  let ara = 0;
  const kc = (anahtar: string | null, d: number) => (anahtar === null ? [] : [{ anahtar, deger: d }]);
  if (kalem('kaba') !== undefined) { ara += kabaO; dokum.push({ tur: 'kaba', kalibresizDk: dk4(olasiDk(kalem('kaba'))), carpanlar: kc(mk, mkD), araToplamDk: dk4(ara) }); }
  if (kalem('finis') !== undefined) {
    ara += finisO;
    dokum.push({ tur: 'finis', kalibresizDk: dk4(olasiDk(kalem('finis'))), carpanlar: [...kc(yA, deger(k, yA)), ...kc(tA, deger(k, tA)), ...kc(mf, mfD)], araToplamDk: dk4(ara) });
  }
  if (kalem('delik') !== undefined) {
    ara += delikO;
    const dc = dBantlar.length === 1 ? [{ anahtar: dBantlar[0]!, deger: dCarpan }] : [{ anahtar: 'delik.karma', deger: dk4(dCarpan) }];
    dokum.push({ tur: 'delik', kalibresizDk: dk4(olasiDk(kalem('delik'))), carpanlar: [...dc, ...kc(tA, deger(k, tA)), ...kc(mf, mfD)], araToplamDk: dk4(ara) });
  }
  ara *= gCarpan;
  dokum.push({ tur: 'geometri', carpanlar: [{ anahtar: gA, deger: deger(k, gA) }, ...(cb === null ? [] : [{ anahtar: `cidar.${cb}`, deger: deger(k, `cidar.${cb}`) }])], araToplamDk: dk4(ara) });
  ara /= v;
  dokum.push({ tur: 'kesme', anahtar: 'kesme.pay', deger: v, araToplamDk: dk4(ara) });
  ara += g.baglama * e;
  dokum.push({ tur: 'baglama', anahtar: tutmaA, adet: g.baglama, tutmaDk: e, araToplamDk: dk4(ara) });
  const alt = uygula((x) => x.altDk), ust = uygula((x) => x.ustDk);
  return { altDk: dk4(alt), ortaDk: dk4(ara), ustDk: dk4(ust), dokum };
}

// ---- Şekil imzası ve benzerlik (4405, CAPP K1; 1196 a değişti: imza geometri'de) ----
// İmza yalnız kayıtlı analizden (kutu, hacim, alan, yüz özeti, tanınan özellik sayısı) türer; dosya yeniden okunmaz.
// Ağırlıklar ve ölçekler VARSAYIM: gerçek parça ailesiyle denenmedi; değişirse IMZA_SURUMU artar, eski imzalar yeniden hesaplanır.
export const IMZA_SURUMU = 1;
// Bir turda en çok bu kadar imza yazılır (Risk k2): ilk kurulumda bütün analizler birkaç tura yayılır.
export const IMZA_TUR_BASINA = 200;
// İlk beş boyut ölçüdür (oranlar, boy, doluluk, yüzey yoğunluğu); kaba imzayla karşılaştırma yalnız bunlarla yapılır.
export const IMZA_OLCU_BOYUTU = 5;
export const IMZA_AGIRLIKLARI: readonly number[] = [16, 16, 9, 9, 4, 9, 4, 4, 4, 4, 2, 2, 2];
const IMZA_SAYI_TAVANI = 50;
const KURE_YOGUNLUGU = 4.836; // alan / hacim^(2/3), kürede en küçük

type YuzGrubu = 0 | 1 | 2 | 3;
const YUZ_GRUBU: Record<YuzTuru, YuzGrubu> = {
  duzlem: 0, silindir: 1, koni: 2, kure: 2, torus: 2, donel: 2, bezier: 3, bspline: 3, ekstruzyon: 3, ofset: 3, diger: 3,
};

export interface ImzaGirdisi {
  obb: { a: number; b: number; c: number; yon: readonly (readonly number[])[] };
  hacimMm3: number | null;
  alanMm2: number;
  // Yüz özeti yoksa (libcascade okuyamadı ya da sınırı aştı) null: imza kaba olur.
  yuzler: readonly DonelYuz[] | null;
  ozellikSayisi: { delik: number; pah: number; radyus: number };
}
export interface SekilImzasi { donel: boolean; kaba: boolean; vektor: number[] }

const sinirla = (x: number, alt = 0, ust = 1): number => (Number.isFinite(x) ? Math.min(ust, Math.max(alt, x)) : alt);
const sayiOlcegi = (n: number): number => sinirla(Math.log1p(Math.max(0, n)) / Math.log1p(IMZA_SAYI_TAVANI));
const sayiGeri = (v: number): number => Math.round(Math.expm1(v * Math.log1p(IMZA_SAYI_TAVANI)));
const yuvarla6 = (x: number): number => Math.round(x * 1e6) / 1e6;

// Ölçeğe bağlı tek boyut boydur (log); öbürleri oran: aynı şeklin iki katı büyüğü yalnız boyda ayrılır. Kenarı sıfır olan kutu imzasızdır.
export function sekilImzasi(g: ImzaGirdisi): SekilImzasi | null {
  const { a, b, c } = g.obb;
  if (!(a > 0) || !(b >= 0) || !(c >= 0) || !Number.isFinite(a + b + c)) return null;
  const kutu = a * b * c;
  const hacim = g.hacimMm3 !== null && g.hacimMm3 > 0 ? g.hacimMm3 : null;
  const dolgu = hacim !== null && kutu > 0 ? sinirla(hacim / kutu) : 0.5;
  const yogunluk = hacim !== null ? sinirla(Math.log(g.alanMm2 / hacim ** (2 / 3) / KURE_YOGUNLUGU) / 3) : 0.5;
  const olcu = [sinirla(b / a), sinirla(c / a), sinirla(Math.log10(Math.max(a, 1)) / 3), dolgu, yogunluk];
  const kaba = g.yuzler === null || g.yuzler.length === 0;
  if (kaba) return { donel: false, kaba: true, vektor: [...olcu, 0, 0, 0, 0, 0, 0, 0, 0].map(yuvarla6) };
  const yuzler = g.yuzler!;
  const donel = donelEksen(g.obb, yuzler) !== null;
  const toplam = yuzler.reduce((t, y) => t + Math.max(0, y.alanMm2), 0);
  const pay = [0, 0, 0, 0];
  for (const y of yuzler) pay[YUZ_GRUBU[y.tur]]! += toplam > 0 ? Math.max(0, y.alanMm2) / toplam : 0;
  const s = g.ozellikSayisi;
  return {
    donel, kaba: false,
    vektor: [...olcu, donel ? 1 : 0, ...pay, sayiOlcegi(s.delik), sayiOlcegi(s.pah), sayiOlcegi(s.radyus)].map(yuvarla6),
  };
}

// Ağırlıklı Öklid uzaklığı; biri kabaysa yalnız ölçü boyutları. Benzerlik 1 / (1 + d): aynı imza 1.
export function imzaUzakligi(x: SekilImzasi, y: SekilImzasi): number {
  const n = x.kaba || y.kaba ? IMZA_OLCU_BOYUTU : Math.min(x.vektor.length, y.vektor.length, IMZA_AGIRLIKLARI.length);
  let t = 0;
  for (let i = 0; i < n; i++) t += (IMZA_AGIRLIKLARI[i] ?? 0) * ((x.vektor[i] ?? 0) - (y.vektor[i] ?? 0)) ** 2;
  return Math.sqrt(t);
}
export const benzerlik = (x: SekilImzasi, y: SekilImzasi): number => yuvarla6(1 / (1 + imzaUzakligi(x, y)));

// Kullanıcıya en çok dört kısa neden: şekil türü, boy, oranlar, delik sayısı; kaba karşılaştırma ayrıca söylenir.
export function benzerlikNedenleri(kaynak: SekilImzasi, aday: SekilImzasi): string[] {
  const n: string[] = [];
  if (kaynak.kaba || aday.kaba) n.push('yalnız ölçüyle karşılaştırıldı');
  else if (kaynak.donel === aday.donel) n.push(kaynak.donel ? 'ikisi de dönel' : 'ikisi de prizmatik');
  else n.push(`şekil türü farklı (kaynak ${kaynak.donel ? 'dönel' : 'prizmatik'})`);
  const boy = (v: SekilImzasi) => 10 ** (3 * (v.vektor[2] ?? 0));
  const oran = boy(aday) / boy(kaynak);
  n.push(Math.abs(oran - 1) <= 0.15 ? 'boyu yakın' : `boyu %${String(Math.round(Math.abs(oran - 1) * 100))} ${oran > 1 ? 'büyük' : 'küçük'}`);
  const oranFarki = Math.max(Math.abs((kaynak.vektor[0] ?? 0) - (aday.vektor[0] ?? 0)), Math.abs((kaynak.vektor[1] ?? 0) - (aday.vektor[1] ?? 0)));
  if (oranFarki <= 0.1) n.push('en-boy oranları yakın');
  if (!kaynak.kaba && !aday.kaba) {
    const d1 = sayiGeri(kaynak.vektor[10] ?? 0), d2 = sayiGeri(aday.vektor[10] ?? 0);
    if (d1 > 0 && d1 === d2) n.push(`delik sayısı aynı (${String(d1)})`);
  }
  return n.slice(0, 4);
}

// ---- Özellik özeti (4406, CAPP K2) ----
// Proses ön rotaya operasyon önerirken parçanın şeklini buradan okur. Yalnız tanınan özelliklerden sayılır; tanıma yapılmadıysa
// (Risk k1) bu işlev çağrılmaz ve özet null kalır, "0 adet" uydurulmaz.

// Parça tipi süre başlangıç katsayısıyla aynı ayrım (3363): dönel eksen varsa dönel; levha formu uygunsa plaka; değilse prizmatik.
export function parcaTipi(ham: { donel: unknown; formlar: readonly { form: string; neden: unknown }[] }): GeometriTipi {
  if (ham.donel !== null) return 'donel';
  return ham.formlar.some((f) => f.form === 'levha' && f.neden === null) ? 'plaka' : 'prizmatik';
}

// ---- Cep, kanal, yön ve serbest yüzey özeti (4408, CAPP K4) ----
export interface OzetCebi { derinlikMm: number | null; koseRadyusuMm: number | null; keskin: boolean; kapali: boolean; delikIcinde: boolean }
export interface OzetKanali { genislikMm: number | null; derinlikMm: number | null; delikIcinde: boolean }
export interface CepSayimi { cepler: OzetCebi[]; kanallar: OzetKanali[]; cevreselKanallar: OzetKanali[]; islemeYonu: number }

// İşleme yönü 5 eksen kararına girer: 5 derecelik eğik delik ayrı yöndür, bu yüzden bağlama sayısının geniş açısı kullanılmaz.
const ISLEME_YONU_KOSINUS = Math.cos(Math.PI / 180);
type YonOzelligi = Pick<GrupOzelligi, 'sira' | 'tur' | 'ust' | 'gecis' | 'eksen' | 'ic'>;
// Farklı işleme yönü sayısı (zıt yön ayrı): delik, cep ve kanaldan. Düz geçiş deliği iki yandan da delinir: var olan yönlerden biri
// uyuyorsa yeni yön eklemez, hiçbiri uymuyorsa bir yön ekler. Basamak, çevresel kanal ve delik içindeki kanal sayılmaz.
export function islemeYonuSayisi(ozellikler: readonly YonOzelligi[]): number {
  const bagli = new Set(ozellikler.flatMap((o) => (o.ust === null ? [] : [o.ust])));
  const yonler: V3[] = [];
  const ayni = (a: V3, b: V3): boolean => ic(a, b) > ISLEME_YONU_KOSINUS;
  const duzGecis: V3[] = [];
  for (const o of ozellikler) {
    if (o.eksen === null || !['delik', 'cep', 'acik-cep', 'kanal'].includes(o.tur) || (o.tur !== 'delik' && o.ic === true)) continue;
    const e = v3(o.eksen);
    if (!(Math.hypot(...e) > 0)) continue;
    const y = birim(e);
    if (o.tur === 'delik' && o.gecis === true && !bagli.has(o.sira)) duzGecis.push(y);
    else if (!yonler.some((x) => ayni(x, y))) yonler.push(y);
  }
  for (const y of duzGecis) if (!yonler.some((x) => ayni(x, y) || ayni(x, [-y[0], -y[1], -y[2]]))) yonler.push(y);
  return yonler.length;
}

export function cepSayimi(ozellikler: readonly GrupOzelligi[]): CepSayimi {
  const kanal = (tur: GeometriOzellikTuru): OzetKanali[] => ozellikler.filter((o) => o.tur === tur).map((o) => ({ genislikMm: o.genislikMm, derinlikMm: o.derinlikMm, delikIcinde: o.ic === true }));
  return {
    cepler: ozellikler.filter((o) => o.tur === 'cep' || o.tur === 'acik-cep')
      .map((o) => ({ derinlikMm: o.derinlikMm, koseRadyusuMm: o.yaricapMm, keskin: o.keskin === true, kapali: o.tur === 'cep', delikIcinde: o.ic === true })),
    kanallar: kanal('kanal'), cevreselKanallar: kanal('cevresel-kanal'), islemeYonu: islemeYonuSayisi(ozellikler),
  };
}

// Eğri (bspline, bezier) yüzlerin alan payı, yüzde. Ekstrüzyon, dönel ve ofset yüzey sayılmaz: çoğu 3 eksende işlenir. IGES'te düz yüz de
// bspline yazılabildiği için pay bilinmez (null).
export function serbestYuzeyYuzdesi(yuzler: readonly { tur: YuzTuru; alanMm2: number }[], dosyaTuru: DosyaTuru): number | null {
  if (dosyaTuru === 'iges') return null;
  const toplam = yuzler.reduce((t, y) => t + y.alanMm2, 0);
  if (!(toplam > 0)) return null;
  return yuvarla((100 * yuzler.reduce((t, y) => t + (y.tur === 'bspline' || y.tur === 'bezier' ? y.alanMm2 : 0), 0)) / toplam, 1) + 0;
}

export interface OzetDeligi { capMm: number | null; derinlikMm: number | null; gecis: boolean | null; ldOrani: number | null; disAdayi: string | null; adet: number }
export interface OzellikSayimi { delikler: OzetDeligi[]; icRadyusEnKucukMm: number | null; pahSayisi: number; havsaSayisi: number }

// Delikler gruptan (aynı ölçü, aynı geçiş tek satır; ölçüsü bilinmeyen ölçü null kalır). İç radyüs yalnız içbükey köşeden; yoksa null.
// Havşa sayısına kademe (havşa başı) da girer.
export function ozellikSayimi(ozellikler: readonly GrupOzelligi[], gruplar: readonly OzellikGrubu[]): OzellikSayimi {
  const sirayla = new Map(ozellikler.map((o) => [o.sira, o]));
  const delikler = gruplar.flatMap((g): OzetDeligi[] => {
    const t = g.tur === 'delik' ? sirayla.get(g.siralar[0] ?? 0) : undefined;
    return t === undefined ? [] : [{ capMm: t.capMm, derinlikMm: t.derinlikMm, gecis: t.gecis, ldOrani: g.ldOrani, disAdayi: g.disAdayi, adet: g.adet }];
  });
  const icler = ozellikler.flatMap((o) => (o.tur === 'radyus' && o.ic === true && o.yaricapMm !== null ? [o.yaricapMm] : []));
  return {
    delikler,
    icRadyusEnKucukMm: icler.length === 0 ? null : Math.min(...icler),
    pahSayisi: ozellikler.filter((o) => o.tur === 'pah').length,
    havsaSayisi: ozellikler.filter((o) => o.tur === 'havsa' || o.tur === 'kademe').length,
  };
}
