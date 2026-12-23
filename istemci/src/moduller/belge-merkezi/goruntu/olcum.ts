// STEP ve IGES modelinde ölçü alma (kart 4855): saf hesap, ekran ve three bilmez. Girdi görüntü ağıdır, ama ölçü üçgenlerden okunmaz:
// okuyucu her B-rep yüzünün üçgen aralığını verir ve ağın köşeleri gerçek yüzeyin üstündedir. Yüzün köşelerine düzlem, silindir ya da koni
// oturtulur; sonuç kiriş hatası taşımaz. Hiçbiri OTURMA_MM içinde oturmuyorsa yüz "eğri"dir ve oradan alınan ölçü yaklaşık işaretlenir.
// Koordinatlar CAD koordinatıdır (mm, Z yukarı).

export type V3 = readonly [number, number, number];
export interface OlcumAgi { konum: ArrayLike<number>; normal: ArrayLike<number> | null; dizin: ArrayLike<number>; yuzler: ArrayLike<number> }

// Oturma sınırı: köşelerin oturtulan yüzeyden en büyük uzaklığı. Ağ 32 bit sayıdır; büyük parçada sayı duyarlığı payı eklenir.
export const OTURMA_MM = 0.002;
const SAYI_PAYI = 5e-7;
// Okuyucunun normali oturan yüzeyin normaliyle en az bu kadar uyuşmalı (kosinüs, yaklaşık 25 derece): üçgen ortalaması ağ açısı kadar sapar.
const NORMAL_UYUMU = 0.9;
// Paralellik ve diklik sınırı (derece).
export const PARALEL_DERECE = 0.02;
// Bu açının altındaki yay yarıçapla (R), üstündeki çapla (Ø) yazılır; CAD programları deliği çoğu zaman iki yarım silindir yazar.
const CAP_YAYI_DERECE = 175;
// Kısa yayda çok küçük oturma hatası yarıçapı büyütür; tahmin edilen hata bunu aşarsa ölçü yaklaşıktır.
const KESIN_SINIR_MM = 0.01;

export interface Duzlem { tur: 'duzlem'; nokta: V3; normal: V3 }
export interface Silindir { tur: 'silindir'; nokta: V3; eksen: V3; yaricap: number; boy: number; yayDerece: number; ic: boolean; hata: number }
export interface Koni { tur: 'koni'; nokta: V3; eksen: V3; buyukCap: number; kucukCap: number; tepeDerece: number; boy: number; ic: boolean; hata: number }
export interface EgriYuz { tur: 'egri' }
export type Yuzey = Duzlem | Silindir | Koni | EgriYuz;
export interface DogruKenar { tur: 'dogru'; a: V3; b: V3; yon: V3; boy: number }
export interface CemberKenar { tur: 'cember'; merkez: V3; eksen: V3; yaricap: number; yayDerece: number; hata: number }
export interface EgriKenar { tur: 'egri-kenar'; boy: number }
export type KenarSekli = DogruKenar | CemberKenar | EgriKenar;
export interface Kenar { noktalar: V3[]; kapali: boolean; yuzler: readonly number[]; sekil: KenarSekli }

export type Secim =
  | { tur: 'yuz'; ag: number; yuz: number; yuzey: Yuzey; nokta: V3 }
  | { tur: 'kenar'; kenar: Kenar }
  | { tur: 'kose'; nokta: V3 };

export interface OlcuSatiri { ad: string; deger: number; birim: 'mm' | 'derece'; on?: 'Ø' | 'R'; ana?: boolean; yaklasik?: boolean; butunler?: boolean }
export interface OlcuSonucu { satirlar: OlcuSatiri[]; not?: string; cizgi?: readonly [V3, V3] }

export const cikar = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const ekle = (a: V3, b: V3, k = 1): V3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const nokta = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const capraz = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const boyu = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const birim = (a: V3): V3 => { const l = boyu(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1]; };
const uzaklik = (a: V3, b: V3): number => boyu(cikar(a, b));
const derece = (r: number): number => (r * 180) / Math.PI;
const okuV = (d: ArrayLike<number>, i: number): V3 => [d[3 * i]!, d[3 * i + 1]!, d[3 * i + 2]!];
// İki yönün arasındaki dar açı (0-90 derece); küçük açıda sinüsten okunur, kosinüs orada duyarsızdır.
const darAci = (a: V3, b: V3): number => derece(Math.atan2(boyu(capraz(a, b)), Math.abs(nokta(a, b))));
const dikEksenler = (e: V3): [V3, V3] => {
  const u = birim(capraz(e, Math.abs(e[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return [u, capraz(e, u)];
};

// Simetrik 3x3 matrisin en küçük özdeğerinin yönü (Jacobi dönüşleri).
function enKucukYon(m: readonly number[]): V3 {
  const a = [[m[0]!, m[1]!, m[2]!], [m[1]!, m[3]!, m[4]!], [m[2]!, m[4]!, m[5]!]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let tur = 0; tur < 30; tur++) {
    if (Math.abs(a[0]![1]!) + Math.abs(a[0]![2]!) + Math.abs(a[1]![2]!) < 1e-18) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const apq = a[p]![q]!;
      if (apq === 0) continue;
      const teta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
      const t = (teta >= 0 ? 1 : -1) / (Math.abs(teta) + Math.sqrt(teta * teta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k]![p]!, y = a[k]![q]!; a[k]![p] = c * x - s * y; a[k]![q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p]![k]!, y = a[q]![k]!; a[p]![k] = c * x - s * y; a[q]![k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = v[k]![p]!, y = v[k]![q]!; v[k]![p] = c * x - s * y; v[k]![q] = s * x + c * y; }
    }
  }
  const i = [0, 1, 2].reduce((x, y) => (a[y]![y]! < a[x]![x]! ? y : x), 0);
  return birim([v[0]![i]!, v[1]![i]!, v[2]![i]!]);
}
function yayilim(d: readonly V3[], merkez: V3): number[] {
  const m = [0, 0, 0, 0, 0, 0];
  for (const x of d) {
    const [a, b, c] = cikar(x, merkez);
    m[0]! += a * a; m[1]! += a * b; m[2]! += a * c; m[3]! += b * b; m[4]! += b * c; m[5]! += c * c;
  }
  return m;
}
const ortalama = (d: readonly V3[]): V3 => {
  let t: V3 = [0, 0, 0];
  for (const x of d) t = ekle(t, x);
  return [t[0] / d.length, t[1] / d.length, t[2] / d.length];
};

// Cebirsel çember oturtma; noktalar ortalarına göre alınır (büyük koordinatta duyarlık kaybı olmasın).
function cemberOturt(p: readonly (readonly [number, number])[]): { x: number; y: number; r: number; sapma: number } | null {
  const n = p.length;
  if (n < 3) return null;
  const ox = p.reduce((t, v) => t + v[0], 0) / n, oy = p.reduce((t, v) => t + v[1], 0) / n;
  let uu = 0, vv = 0, uv = 0, uz = 0, vz = 0, z = 0;
  for (const [x, y] of p) { const u = x - ox, v = y - oy, k = u * u + v * v; uu += u * u; vv += v * v; uv += u * v; uz += u * k; vz += v * k; z += k; }
  const det = uu * vv - uv * uv;
  if (!(det > 1e-12 * (uu + vv) ** 2)) return null;
  const a = (uz * vv - vz * uv) / (2 * det), b = (vz * uu - uz * uv) / (2 * det);
  const r = Math.sqrt(a * a + b * b + z / n), x = ox + a, y = oy + b;
  let sapma = 0;
  for (const [px, py] of p) sapma = Math.max(sapma, Math.abs(Math.hypot(px - x, py - y) - r));
  return { x, y, r, sapma };
}

// Noktaların merkez etrafında kapladığı yay (derece): 360 eksi en büyük boşluk. Tam çemberde boşluk iki komşu nokta arasıdır, 360 sayılır.
function yayDerecesi(acilar: number[]): number {
  const s = [...acilar].sort((a, b) => a - b);
  let bosluk = 2 * Math.PI - (s[s.length - 1]! - s[0]!), ikinci = 0;
  for (let i = 1; i < s.length; i++) {
    const f = s[i]! - s[i - 1]!;
    if (f > bosluk) { ikinci = bosluk; bosluk = f; } else ikinci = Math.max(ikinci, f);
  }
  return bosluk <= 1.5 * ikinci + 1e-6 ? 360 : 360 - derece(bosluk);
}
// Yayın yarıçap hatası: oturma sapmasının yay yüksekliğine bölünmüş büyütmesi.
const yaricapHatasi = (sapma: number, yay: number): number => (yay >= 180 ? sapma : sapma / Math.max(1e-9, 1 - Math.cos((yay * Math.PI) / 360)));

function yuzNoktalari(ag: OlcumAgi, yuz: number): number[] {
  const l = new Set<number>();
  for (let u = ag.yuzler[2 * yuz]!; u <= ag.yuzler[2 * yuz + 1]!; u++) for (let k = 0; k < 3; k++) l.add(ag.dizin[3 * u + k]!);
  return [...l];
}
const oturmaSiniri = (p: readonly V3[]): number => {
  let enUzak = 0;
  for (const x of p) enUzak = Math.max(enUzak, Math.abs(x[0]), Math.abs(x[1]), Math.abs(x[2]));
  return OTURMA_MM + SAYI_PAYI * enUzak;
};

export function yuzeyTani(ag: OlcumAgi, yuz: number): Yuzey {
  const dizin = yuzNoktalari(ag, yuz);
  if (dizin.length < 3) return { tur: 'egri' };
  const p = dizin.map((i) => okuV(ag.konum, i));
  const sinir = oturmaSiniri(p);
  // Düzlem: yön üçgen alanlarıyla ağırlıklıdır.
  let yon: V3 = [0, 0, 0];
  for (let u = ag.yuzler[2 * yuz]!; u <= ag.yuzler[2 * yuz + 1]!; u++) {
    const a = okuV(ag.konum, ag.dizin[3 * u]!), b = okuV(ag.konum, ag.dizin[3 * u + 1]!), c = okuV(ag.konum, ag.dizin[3 * u + 2]!);
    yon = ekle(yon, capraz(cikar(b, a), cikar(c, a)));
  }
  const n = ag.normal === null ? null : dizin.map((i) => birim(okuV(ag.normal!, i)));
  const m = ortalama(p);
  const dn = birim(yon);
  if (boyu(yon) > 0 && p.every((x) => Math.abs(nokta(cikar(x, m), dn)) <= sinir)) {
    return { tur: 'duzlem', nokta: m, normal: dn };
  }
  // Altıdan az köşeye her silindir oturur; o yüz tanınmış sayılmaz.
  if (n === null || dizin.length < 6) return { tur: 'egri' };
  return silindirTani(p, n, sinir) ?? koniTani(p, n, sinir) ?? { tur: 'egri' };
}

// Doğrusal denklem takımı (kısmi pivotlu eleme); tekilse null.
function coz(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j]![i]!) > Math.abs(a[p]![i]!)) p = j;
    if (!(Math.abs(a[p]![i]!) > 1e-12)) return null;
    [a[i], a[p]] = [a[p]!, a[i]!]; [b[i], b[p]] = [b[p]!, b[i]!];
    for (let j = i + 1; j < n; j++) {
      const k = a[j]![i]! / a[i]![i]!;
      for (let m = i; m < n; m++) a[j]![m]! -= k * a[i]![m]!;
      b[j]! -= k * b[i]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) b[i]! -= a[i]![j]! * b[j]!;
    b[i]! /= a[i]![i]!;
  }
  return b;
}

interface Donel { o: V3; e: V3; r: number; k: number; sapma: number }
// Eksen, konum, yarıçap (konide eğim k: r + k t) köşe konumlarından Gauss-Newton ile iyileştirilir. Okuyucunun normalleri üçgen
// ortalamasıdır (birkaç derece sapar): yalnız ilk tahmini verir, ölçüye girmez.
function donelOturt(p: readonly V3[], ilk: { o: V3; e: V3; r: number; k: number }, konik: boolean): Donel | null {
  let { o, e, r, k } = ilk;
  const m = ortalama(p), say = konik ? 6 : 5;
  for (let tur = 0; tur < 25; tur++) {
    o = ekle(o, e, nokta(cikar(m, o), e));
    const [u, v] = dikEksenler(e);
    const a = Array.from({ length: say }, () => new Array<number>(say).fill(0)), b = new Array<number>(say).fill(0);
    for (const x of p) {
      const d = cikar(x, o), t = nokta(d, e), w = ekle(d, e, -t), l = boyu(w);
      if (l < 1e-9) continue;
      const wu = nokta(w, u) / l, wv = nokta(w, v) / l;
      const j = [-wu, -wv, -t * wu - k * nokta(d, u), -t * wv - k * nokta(d, v), -1, -t];
      const f = l - r - k * t;
      for (let x1 = 0; x1 < say; x1++) { b[x1]! -= j[x1]! * f; for (let x2 = 0; x2 < say; x2++) a[x1]![x2]! += j[x1]! * j[x2]!; }
    }
    const c = coz(a, b);
    if (c === null || c.some((x) => !Number.isFinite(x))) return null;
    o = ekle(ekle(o, u, c[0]!), v, c[1]!);
    e = birim(ekle(ekle(e, u, c[2]!), v, c[3]!));
    r += c[4]!;
    if (konik) k += c[5]!;
    if (Math.abs(c[0]!) + Math.abs(c[1]!) + Math.abs(c[4]!) < 1e-9 && Math.abs(c[2]!) + Math.abs(c[3]!) < 1e-12) break;
  }
  let sapma = 0;
  for (const x of p) { const d = cikar(x, o), t = nokta(d, e); sapma = Math.max(sapma, Math.abs(boyu(ekle(d, e, -t)) - r - k * t)); }
  return { o, e, r, k, sapma };
}

// Oturan yüzeyin eksen boyunca uçları, yayı ve iç/dış yüzü. Normaller oturan yüzeyle kabaca uyuşmuyorsa (rastlantıyla oturan eğri yüz) null.
function donelBilgisi(p: readonly V3[], n: readonly V3[], d: Donel): { taban: V3; alt: number; ust: number; yay: number; ic: boolean } | null {
  const [u, v] = dikEksenler(d.e);
  const kos = 1 / Math.sqrt(1 + d.k * d.k);
  const acilar: number[] = [], uyum: number[] = [];
  let alt = Infinity, ust = -Infinity;
  p.forEach((x, i) => {
    const y = cikar(x, d.o), t = nokta(y, d.e), w = ekle(y, d.e, -t), l = boyu(w);
    alt = Math.min(alt, t); ust = Math.max(ust, t);
    if (l < OTURMA_MM * 5) return;
    acilar.push(Math.atan2(nokta(w, v), nokta(w, u)));
    uyum.push((nokta(w, n[i]!) / l - d.k * nokta(d.e, n[i]!)) * kos);
  });
  if (acilar.length < 3) return null;
  const ic = uyum.reduce((t, x) => t + x, 0) < 0;
  if (!uyum.every((x) => (ic ? -x : x) > NORMAL_UYUMU)) return null;
  // Eksenin noktası yüzün ortasındadır: ölçü çizgisi parçanın üstünde görünür.
  return { taban: ekle(d.o, d.e, (alt + ust) / 2), alt, ust, yay: yayDerecesi(acilar), ic };
}

function silindirTani(p: readonly V3[], n: readonly V3[], sinir: number): Silindir | null {
  const e = enKucukYon(yayilim(n, [0, 0, 0]));
  const [u, v] = dikEksenler(e);
  const c = cemberOturt(p.map((x) => [nokta(x, u), nokta(x, v)] as const));
  if (c === null) return null;
  const d = donelOturt(p, { o: ekle(ekle([0, 0, 0], u, c.x), v, c.y), e, r: c.r, k: 0 }, false);
  if (d === null || d.sapma > sinir) return null;
  const b = donelBilgisi(p, n, d);
  if (b === null) return null;
  return { tur: 'silindir', nokta: b.taban, eksen: d.e, yaricap: d.r, boy: b.ust - b.alt, yayDerece: b.yay, ic: b.ic, hata: yaricapHatasi(d.sapma, b.yay) };
}

// Koni: normaller eksenle sabit açı yapar (ortalamadan sapmaları eksene diktir); her noktanın normali ekseni keser.
function koniTani(p: readonly V3[], n: readonly V3[], sinir: number): Koni | null {
  const on = ortalama(n), e = enKucukYon(yayilim(n, on));
  const [u, v] = dikEksenler(e);
  const m = ortalama(p);
  let aa = 0, ab = 0, bb = 0, ak = 0, bk = 0;
  p.forEach((x, i) => {
    const d = cikar(x, m), nu = nokta(n[i]!, u), nv = nokta(n[i]!, v), k = nokta(d, u) * nv - nokta(d, v) * nu;
    aa += nv * nv; ab -= nv * nu; bb += nu * nu; ak += nv * k; bk -= nu * k;
  });
  const det = aa * bb - ab * ab;
  if (!(det > 1e-9)) return null;
  const o = ekle(ekle(m, u, (ak * bb - bk * ab) / det), v, (bk * aa - ak * ab) / det);
  // İlk yarıçap ve eğim: r(t) doğrusunun en küçük kareleri.
  let t1 = 0, r1 = 0, tt = 0, tr = 0;
  for (const x of p) { const y = cikar(x, o), t = nokta(y, e), r = boyu(ekle(y, e, -t)); t1 += t; r1 += r; tt += t * t; tr += t * r; }
  const payda = p.length * tt - t1 * t1;
  if (!(payda > 1e-9)) return null;
  const k0 = (p.length * tr - t1 * r1) / payda;
  const d = donelOturt(p, { o, e, r: (r1 - k0 * t1) / p.length, k: k0 }, true);
  if (d === null || d.sapma > sinir || Math.abs(d.k) < 1e-4) return null;
  const b = donelBilgisi(p, n, d);
  if (b === null) return null;
  const uclar = [Math.abs(d.r + d.k * b.alt), Math.abs(d.r + d.k * b.ust)];
  return {
    tur: 'koni', nokta: b.taban, eksen: d.e, buyukCap: 2 * Math.max(...uclar), kucukCap: 2 * Math.min(...uclar), tepeDerece: 2 * derece(Math.atan(Math.abs(d.k))),
    boy: b.ust - b.alt, ic: b.ic, hata: yaricapHatasi(d.sapma, b.yay),
  };
}

// Kenarlar: yüz sınırındaki parçalar (yüz içinde bir kez geçen üçgen kenarı), komşu yüz çiftine göre zincirlenir. Okuyucu ortak
// kenarı iki yüzde aynı noktalarla böler; köşe, sınır yüzlerinin değiştiği yerdir.
const KAYNAK = 1e4;
export interface KenarDizini { kenarlar: Kenar[]; koseler: V3[]; yuzKenarlari: Map<number, number[]>; yuzKoseleri: Map<number, V3[]> }

export function kenarlariBul(ag: OlcumAgi): KenarDizini {
  const noktaNo = new Map<string, number>();
  const noktalar: V3[] = [];
  const kimlik = new Int32Array(ag.konum.length / 3).fill(-1);
  const no = (i: number): number => {
    if (kimlik[i]! >= 0) return kimlik[i]!;
    const p = okuV(ag.konum, i);
    const a = p.map((x) => Math.round(x * KAYNAK) + 0).join(',');
    let k = noktaNo.get(a);
    if (k === undefined) { k = noktalar.length; noktalar.push(p); noktaNo.set(a, k); }
    return (kimlik[i] = k);
  };
  const parcalar = new Map<string, { a: number; b: number; yuzler: number[] }>();
  for (let y = 0; y < ag.yuzler.length / 2; y++) {
    const say = new Map<string, { a: number; b: number; n: number }>();
    for (let u = ag.yuzler[2 * y]!; u <= ag.yuzler[2 * y + 1]!; u++) {
      const t = [no(ag.dizin[3 * u]!), no(ag.dizin[3 * u + 1]!), no(ag.dizin[3 * u + 2]!)];
      for (let k = 0; k < 3; k++) {
        const a = Math.min(t[k]!, t[(k + 1) % 3]!), b = Math.max(t[k]!, t[(k + 1) % 3]!);
        if (a === b) continue;
        const anahtar = `${String(a)}-${String(b)}`, s = say.get(anahtar);
        if (s) s.n++; else say.set(anahtar, { a, b, n: 1 });
      }
    }
    for (const [anahtar, s] of say) {
      if (s.n !== 1) continue;
      const v = parcalar.get(anahtar);
      if (v) v.yuzler.push(y); else parcalar.set(anahtar, { a: s.a, b: s.b, yuzler: [y] });
    }
  }
  const gruplar = new Map<string, { a: number; b: number; yuzler: number[] }[]>();
  const noktaGruplari = new Map<number, Set<string>>();
  for (const p of parcalar.values()) {
    const g = p.yuzler.join(',');
    const l = gruplar.get(g);
    if (l) l.push(p); else gruplar.set(g, [p]);
    for (const x of [p.a, p.b]) { const s = noktaGruplari.get(x); if (s) s.add(g); else noktaGruplari.set(x, new Set([g])); }
  }
  const sonuc: KenarDizini = { kenarlar: [], koseler: [], yuzKenarlari: new Map(), yuzKoseleri: new Map() };
  const koseNo = new Set<number>();
  for (const [x, s] of noktaGruplari) if (s.size > 1) koseNo.add(x);
  for (const grup of gruplar.values()) {
    const komsu = new Map<number, number[]>();
    for (const p of grup) for (const [x, y] of [[p.a, p.b], [p.b, p.a]] as const) { const l = komsu.get(x); if (l) l.push(y); else komsu.set(x, [y]); }
    const uc = (x: number): boolean => koseNo.has(x) || komsu.get(x)!.length !== 2;
    const gezilen = new Set<string>();
    const anahtari = (x: number, y: number): string => (x < y ? `${String(x)}-${String(y)}` : `${String(y)}-${String(x)}`);
    const yuru = (x: number, y: number): void => {
      if (gezilen.has(anahtari(x, y))) return;
      const zincir = [x];
      let once = x, simdi = y;
      for (;;) {
        gezilen.add(anahtari(once, simdi));
        zincir.push(simdi);
        if (uc(simdi) || simdi === x) break;
        const sonra = komsu.get(simdi)!.find((k) => k !== once && !gezilen.has(anahtari(simdi, k)));
        if (sonra === undefined) break;
        once = simdi; simdi = sonra;
      }
      const l = zincir.map((k) => noktalar[k]!);
      const kapali = zincir[0] === zincir[zincir.length - 1];
      const yuzler = grup[0]!.yuzler;
      const sira = sonuc.kenarlar.push({ noktalar: l, kapali, yuzler, sekil: kenarSekli(l, kapali) }) - 1;
      for (const f of yuzler) { const k = sonuc.yuzKenarlari.get(f); if (k) k.push(sira); else sonuc.yuzKenarlari.set(f, [sira]); }
    };
    for (const [x, l] of komsu) if (uc(x)) for (const y of l) yuru(x, y);
    for (const [x, l] of komsu) for (const y of l) yuru(x, y);
  }
  for (const x of koseNo) {
    const p = noktalar[x]!;
    sonuc.koseler.push(p);
    const yuzler = new Set([...noktaGruplari.get(x)!].flatMap((g) => g.split(',').map(Number)));
    for (const f of yuzler) { const k = sonuc.yuzKoseleri.get(f); if (k) k.push(p); else sonuc.yuzKoseleri.set(f, [p]); }
  }
  return sonuc;
}

// Eğri kenarın boyu: her kiriş, uçlarındaki dönüşün ortalaması kadar açılı yay sayılır; düz kiriş toplamı %1'e kadar kısa kalır.
function egriBoyu(l: readonly V3[], kapali: boolean): number {
  const n = l.length - 1, yon = l.slice(1).map((x, i) => cikar(x, l[i]!));
  const donus = (i: number): number => { const a = yon[i]!, b = yon[(i + 1) % n]!; return Math.atan2(boyu(capraz(a, b)), nokta(a, b)); };
  let boy = 0;
  for (let i = 0; i < n; i++) {
    const once = i > 0 || kapali ? donus((i + n - 1) % n) : null, sonra = i < n - 1 || kapali ? donus(i) : null;
    const t = (once === null ? sonra ?? 0 : sonra === null ? once : (once + sonra) / 2) / 2;
    boy += boyu(yon[i]!) * (t > 1e-6 && t < 1 ? t / Math.sin(t) : 1);
  }
  return boy;
}

function kenarSekli(l: readonly V3[], kapali: boolean): KenarSekli {
  const a = l[0]!, b = l[l.length - 1]!;
  const sinir = oturmaSiniri(l);
  if (!kapali) {
    const yon = birim(cikar(b, a));
    if (l.every((x) => boyu(capraz(cikar(x, a), yon)) <= sinir)) return { tur: 'dogru', a, b, yon, boy: uzaklik(a, b) };
  }
  const tek = kapali ? l.slice(0, -1) : l;
  // Üç noktadan her zaman çember geçer: tanımak için en az dört nokta gerekir.
  if (tek.length >= 4) {
    const m = ortalama(tek), e = enKucukYon(yayilim(tek, m));
    if (tek.every((x) => Math.abs(nokta(cikar(x, m), e)) <= sinir)) {
      const [u, v] = dikEksenler(e);
      const p = tek.map((x) => { const d = cikar(x, m); return [nokta(d, u), nokta(d, v)] as const; });
      const c = cemberOturt(p);
      if (c !== null && c.sapma <= sinir) {
        const yay = kapali ? 360 : yayDerecesi(p.map(([x, y]) => Math.atan2(y - c.y, x - c.x)));
        return { tur: 'cember', merkez: ekle(ekle(m, u, c.x), v, c.y), eksen: e, yaricap: c.r, yayDerece: yay, hata: yaricapHatasi(c.sapma, yay) };
      }
    }
  }
  return { tur: 'egri-kenar', boy: egriBoyu(l, kapali) };
}

const capSatiri = (yaricap: number, yay: number, hata: number): OlcuSatiri => ({
  ...(yay >= CAP_YAYI_DERECE ? { ad: 'Çap', deger: 2 * yaricap, on: 'Ø' as const } : { ad: 'Yarıçap', deger: yaricap, on: 'R' as const }),
  birim: 'mm', ana: true, ...(hata > KESIN_SINIR_MM ? { yaklasik: true } : {}),
});

export function secimAdi(s: Secim): string {
  if (s.tur === 'kose') return 'Köşe';
  if (s.tur === 'kenar') return s.kenar.sekil.tur === 'dogru' ? 'Düz kenar' : s.kenar.sekil.tur === 'cember' ? 'Yuvarlak kenar' : 'Eğri kenar';
  switch (s.yuzey.tur) {
    case 'duzlem': return 'Düz yüzey';
    case 'silindir': return s.yuzey.yayDerece < CAP_YAYI_DERECE ? 'Radyüs' : s.yuzey.ic ? 'Delik' : 'Silindir';
    case 'koni': return s.yuzey.ic ? 'Konik delik' : 'Konik yüzey';
    case 'egri': return 'Eğri yüzey';
  }
}

export function tekOlcu(s: Secim): OlcuSonucu {
  if (s.tur === 'kose') {
    return { satirlar: (['X', 'Y', 'Z'] as const).map((ad, i) => ({ ad, deger: s.nokta[i]!, birim: 'mm' })) };
  }
  if (s.tur === 'kenar') {
    const k = s.kenar.sekil;
    if (k.tur === 'dogru') return { satirlar: [{ ad: 'Boy', deger: k.boy, birim: 'mm', ana: true }] };
    if (k.tur === 'cember') return { satirlar: [capSatiri(k.yaricap, k.yayDerece, k.hata)] };
    return { satirlar: [{ ad: 'Boy', deger: k.boy, birim: 'mm', ana: true, yaklasik: true }] };
  }
  const y = s.yuzey;
  switch (y.tur) {
    case 'duzlem': return { satirlar: [], not: 'İkinci yeri seçin.' };
    case 'silindir': return { satirlar: [capSatiri(y.yaricap, y.yayDerece, y.hata), { ad: 'Boy', deger: y.boy, birim: 'mm' }] };
    case 'koni': {
      const yaklasik = y.hata > KESIN_SINIR_MM ? { yaklasik: true } : {};
      return {
        satirlar: [
          { ad: 'Koni açısı', deger: y.tepeDerece, birim: 'derece', ana: true },
          { ad: 'Büyük çap', deger: y.buyukCap, birim: 'mm', on: 'Ø', ...yaklasik },
          { ad: 'Küçük çap', deger: y.kucukCap, birim: 'mm', on: 'Ø', ...yaklasik },
          { ad: 'Boy', deger: y.boy, birim: 'mm' },
        ],
      };
    }
    case 'egri': return { satirlar: [], not: 'Bu yüzey düz, silindir ya da konik değil. İkinci yeri seçerseniz ölçü tıklanan noktadan yaklaşık alınır.' };
  }
}

// İkili ölçü için seçimin yerine geçen şekil. Çember, karşısındaki eksense eksen, değilse merkez noktasıdır.
type Yer = { tur: 'nokta'; p: V3; ad: string; yaklasik: boolean } | { tur: 'eksen'; p: V3; yon: V3; ad: string } | { tur: 'duzlem'; p: V3; n: V3 };
function yeri(s: Secim, eksenOlarak: boolean): Yer {
  if (s.tur === 'kose') return { tur: 'nokta', p: s.nokta, ad: 'köşe', yaklasik: false };
  if (s.tur === 'kenar') {
    const k = s.kenar.sekil;
    if (k.tur === 'dogru') return { tur: 'eksen', p: ekle(k.a, k.yon, k.boy / 2), yon: k.yon, ad: 'kenar' };
    if (k.tur === 'cember') return eksenOlarak ? { tur: 'eksen', p: k.merkez, yon: k.eksen, ad: 'eksen' } : { tur: 'nokta', p: k.merkez, ad: 'merkez', yaklasik: false };
    return { tur: 'nokta', p: s.kenar.noktalar[s.kenar.noktalar.length >> 1]!, ad: 'nokta', yaklasik: true };
  }
  const y = s.yuzey;
  if (y.tur === 'duzlem') return { tur: 'duzlem', p: s.nokta, n: y.normal };
  if (y.tur === 'egri') return { tur: 'nokta', p: s.nokta, ad: 'nokta', yaklasik: true };
  return { tur: 'eksen', p: y.nokta, yon: y.eksen, ad: 'eksen' };
}
const eksenliMi = (s: Secim): boolean => s.tur === 'yuz' ? s.yuzey.tur === 'silindir' || s.yuzey.tur === 'koni' : s.tur === 'kenar' && s.kenar.sekil.tur === 'dogru';
const buyuk = (s: string): string => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);

export function ikiliOlcu(a: Secim, b: Secim): OlcuSonucu {
  const ya = yeri(a, eksenliMi(b)), yb = yeri(b, eksenliMi(a));
  const mesafe = (ad: string, p: V3, q: V3, ek: OlcuSatiri[] = [], yaklasik = false): OlcuSonucu => ({
    satirlar: [{ ad, deger: uzaklik(p, q), birim: 'mm', ana: true, ...(yaklasik ? { yaklasik } : {}) }, ...ek], cizgi: [p, q],
  });
  if (ya.tur === 'nokta' && yb.tur === 'nokta') {
    const d = cikar(yb.p, ya.p), yaklasik = ya.yaklasik || yb.yaklasik;
    const ad = ya.ad === 'merkez' && yb.ad === 'merkez' ? 'Merkezden merkeze' : 'Uzaklık';
    return mesafe(ad, ya.p, yb.p, (['X farkı', 'Y farkı', 'Z farkı'] as const).map((x, i) => ({ ad: x, deger: Math.abs(d[i]!), birim: 'mm', ...(yaklasik ? { yaklasik } : {}) })), yaklasik);
  }
  if (ya.tur === 'duzlem' && yb.tur === 'duzlem') {
    const aci = darAci(ya.n, yb.n);
    if (aci > PARALEL_DERECE) return { satirlar: [aciSatiri('Yüzeyler arası açı', aci)] };
    return mesafe('Yüzeyler arası', ya.p, ekle(ya.p, ya.n, nokta(cikar(yb.p, ya.p), ya.n)));
  }
  if (ya.tur === 'duzlem' || yb.tur === 'duzlem') {
    const d = ya.tur === 'duzlem' ? ya : yb as Extract<Yer, { tur: 'duzlem' }>, o = ya.tur === 'duzlem' ? yb as Exclude<Yer, { tur: 'duzlem' }> : ya;
    if (o.tur === 'eksen') {
      const aci = 90 - darAci(o.yon, d.n);
      if (aci > PARALEL_DERECE) return { satirlar: [{ ad: `${buyuk(o.ad)} ile yüzey arası açı`, deger: aci, birim: 'derece', ana: true }] };
    }
    const ayak = ekle(o.p, d.n, nokta(cikar(d.p, o.p), d.n));
    return mesafe(`${buyuk(o.ad)} ile yüzey arası`, o.p, ayak, [], o.tur === 'nokta' && o.yaklasik);
  }
  if (ya.tur === 'eksen' && yb.tur === 'eksen') {
    const ad = ya.ad === yb.ad ? (ya.ad === 'eksen' ? 'Eksenler arası' : 'Kenarlar arası') : 'Eksen ile kenar arası';
    const aci = darAci(ya.yon, yb.yon);
    if (aci <= PARALEL_DERECE) {
      const d = cikar(yb.p, ya.p);
      return mesafe(ad, ya.p, ekle(ya.p, ekle(d, ya.yon, -nokta(d, ya.yon))));
    }
    const n = birim(capraz(ya.yon, yb.yon));
    return { satirlar: [aciSatiri(`${ad} açı`, aci), { ad: 'En kısa uzaklık', deger: Math.abs(nokta(cikar(yb.p, ya.p), n)), birim: 'mm' }] };
  }
  const e = (ya.tur === 'eksen' ? ya : yb) as Extract<Yer, { tur: 'eksen' }>, n = (ya.tur === 'eksen' ? yb : ya) as Extract<Yer, { tur: 'nokta' }>;
  return mesafe(`${buyuk(n.ad)} ile ${e.ad} arası`, n.p, ekle(e.p, e.yon, nokta(cikar(n.p, e.p), e.yon)), [], n.yaklasik);
}
// İki yüzey ya da iki doğru 180'e tamamlayan iki açı yapar; hangisinin parçanın iç açısı olduğu buradan bilinmez, ikisi de yazılır.
const aciSatiri = (ad: string, aci: number): OlcuSatiri => ({ ad, deger: aci, birim: 'derece', ana: true, ...(90 - aci > PARALEL_DERECE ? { butunler: true } : {}) });

export function ayniSecim(a: Secim, b: Secim): boolean {
  if (a.tur === 'yuz' && b.tur === 'yuz') return a.ag === b.ag && a.yuz === b.yuz && a.yuzey.tur !== 'egri';
  if (a.tur === 'kenar' && b.tur === 'kenar') return a.kenar === b.kenar;
  return a.tur === 'kose' && b.tur === 'kose' && uzaklik(a.nokta, b.nokta) < 1 / KAYNAK;
}

// Ana ölçünün modeldeki yazı yeri: ölçü çizgisinin ortası, çizgi yoksa son seçilen yer. ustunde: yazı bu noktaların hepsinin
// yukarısında durur, seçilen halkaları örtmez.
export function etiketYeri(secimler: readonly Secim[], sonuc: OlcuSonucu): { yer: V3; ustunde: readonly V3[] } | null {
  const s = secimler[secimler.length - 1];
  if (s === undefined || !sonuc.satirlar.some((x) => x.ana)) return null;
  const ustunde = secimler.flatMap((x) => (x.tur === 'kenar' && x.kenar.sekil.tur === 'cember' ? x.kenar.noktalar : []));
  if (sonuc.cizgi) return { yer: ekle(sonuc.cizgi[0], cikar(sonuc.cizgi[1], sonuc.cizgi[0]), 0.5), ustunde: [...ustunde, ...sonuc.cizgi] };
  return { yer: s.tur === 'yuz' ? s.nokta : yeri(s, false).p, ustunde };
}

// mm en çok üç, derece en çok iki basamak; yaklaşık değer iki basamakla ve işaretiyle.
export function olcuMetni(s: OlcuSatiri): string {
  const basamak = s.birim === 'derece' || s.yaklasik ? 2 : 3;
  const d = (Math.abs(s.deger) < 5e-4 ? 0 : s.deger).toLocaleString('tr-TR', { minimumFractionDigits: s.birim === 'mm' ? 2 : 0, maximumFractionDigits: basamak });
  if (s.butunler) return `${d}° (${(180 - s.deger).toLocaleString('tr-TR', { maximumFractionDigits: basamak })}°)`;
  return `${s.yaklasik ? '≈ ' : ''}${s.on ?? ''}${d}${s.birim === 'mm' ? ' mm' : '°'}`;
}
