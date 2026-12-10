import type { MetinOgesi } from './okuma.ts';

// Eğriye çevrilmiş yazı (4346): CAD çıktısında harfler metin değil çizgi ya da dolu şekildir; aynı harf sayfanın her yerinde aynı yoldur
// (yalnız ötelenir). OCR'ın güvenle okuduğu sözcüklerden şekil-harf sözlüğü öğrenilir, sözcükler şekillerden yeniden okunur: OCR'ın bir yerde
// yanlış okuduğu harf ("(15)", doğrusu "(1.5)") başka yerde doğru okunduysa düzelir. Saf: yollar sayfa pikselindedir (pdf.ts pdfAltYollar).

// Alt yol: noktalar düz dizi (x0, y0, x1, y1, ...), sayfa pikseli.
export interface AltYol { p: readonly number[]; x0: number; y0: number; x1: number; y1: number }
export function altYol(p: readonly number[]): AltYol {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]!); x1 = Math.max(x1, p[i]!); y0 = Math.min(y0, p[i + 1]!); y1 = Math.max(y1, p[i + 1]!); }
  return { p, x0, y0, x1, y1 };
}

// pdf.js çizim komut listesinden alt yollar (save/restore, transform, form matrisi; pdf.js 6 constructPath: [boyama, [komutlar], sınır],
// komutlar moveTo 0, lineTo 1, curveTo 2, quadraticCurveTo 3, closePath 4). Eğri yalnız uç noktasıyla alınır (imza için yeter).
// enBuyuk pikselden büyük alt yol (çizgi, çerçeve, kenar) alınmaz. vt sayfa görünüşünün dönüşümüdür (PDF biriminden sayfa pikseline).
export interface CizimKomutlari { save: number; restore: number; transform: number; paintFormXObjectBegin: number; paintFormXObjectEnd: number; constructPath: number }
type Matris = [number, number, number, number, number, number];
const carp = (a: Matris, b: readonly number[]): Matris => [a[0] * b[0]! + a[2] * b[1]!, a[1] * b[0]! + a[3] * b[1]!, a[0] * b[2]! + a[2] * b[3]!,
  a[1] * b[2]! + a[3] * b[3]!, a[0] * b[4]! + a[2] * b[5]! + a[4], a[1] * b[4]! + a[3] * b[5]! + a[5]];
export function komutlardanAltYollar(fn: ArrayLike<number>, args: readonly unknown[], O: CizimKomutlari, vt: readonly number[], enBuyuk: number): AltYol[] {
  let ctm: Matris = [1, 0, 0, 1, 0, 0];
  const yigin: Matris[] = [], out: AltYol[] = [];
  for (let k = 0; k < fn.length; k++) {
    const f = fn[k], a = args[k] as unknown[] | null | undefined;
    if (f === O.save) yigin.push(ctm);
    else if (f === O.restore) ctm = yigin.pop() ?? ctm;
    else if (f === O.transform && a) ctm = carp(ctm, a as number[]);
    else if (f === O.paintFormXObjectBegin) {
      // Form matrisi pdf.js'te dizi ya da Float32Array gelir.
      yigin.push(ctm); const m = a?.[0] as ArrayLike<number> | null | undefined;
      if (m && m.length === 6) ctm = carp(ctm, Array.from(m));
    }
    else if (f === O.paintFormXObjectEnd) ctm = yigin.pop() ?? ctm;
    else if (f === O.constructPath && a) {
      const d = (a[1] as (ArrayLike<number> | null)[] | undefined)?.[0];
      if (!d) continue;
      const m = carp(vt as Matris, ctm);
      let p: number[] = [];
      const bitir = () => { if (p.length >= 2) { const y = altYol(p); if (y.x1 - y.x0 <= enBuyuk && y.y1 - y.y0 <= enBuyuk) out.push(y); } p = []; };
      const nokta = (x: number, y: number) => { p.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]); };
      for (let i = 0; i < d.length;) {
        const c = d[i]!;
        if (c === 0) { bitir(); nokta(d[i + 1]!, d[i + 2]!); i += 3; }
        else if (c === 1) { nokta(d[i + 1]!, d[i + 2]!); i += 3; }
        else if (c === 2) { nokta(d[i + 5]!, d[i + 6]!); i += 7; }
        else if (c === 3) { nokta(d[i + 3]!, d[i + 4]!); i += 5; }
        else i += 1;
      }
      bitir();
    }
  }
  return out;
}

export interface GlifHucresi { u0: number; u1: number; imza: string }
const yatayMi = (o: Pick<MetinOgesi, 'a'>) => Math.abs(o.a) < 0.05;
const dikeyMi = (o: Pick<MetinOgesi, 'a'>) => Math.abs(o.a + Math.PI / 2) < 0.05;

// Sözcük kutusundaki harf hücreleri, okuma yönünde sıralı. Yalnız yatay ve aşağıdan yukarı dikey yazı (OCR'ın verdiği iki yön).
// Kutunun kenarı (çerçeve), uzun çizgi ve ok ucu harften büyük olduğu için alınmaz; okuma yönünde örtüşen yollar tek harftir ("±" üç çizgi).
// İmza hücre köşesine göre 0.1 pt çözünürlükte noktalardır: birim pt başına pikseldir.
export function glifHucreleri(yollar: readonly AltYol[], o: MetinOgesi, birim: number, marj = 1): GlifHucresi[] {
  const yat = yatayMi(o);
  if (!yat && !dikeyMi(o)) return [];
  const [x0, y0, x1, y1] = yat ? [o.x - marj, o.y - o.h * 0.75 - marj, o.x + o.w + marj, o.y + marj] : [o.x - o.h * 0.75 - marj, o.y - o.w - marj, o.x + marj, o.y + marj];
  const parca = yollar.filter((a) => a.x0 >= x0 && a.x1 <= x1 && a.y0 >= y0 && a.y1 <= y1
    && (yat ? a.x1 - a.x0 : a.y1 - a.y0) <= 0.9 * o.h && (yat ? a.y1 - a.y0 : a.x1 - a.x0) <= 0.8 * o.h)
    .map((a) => ({ a, u0: yat ? a.x0 : -a.y1, u1: yat ? a.x1 : -a.y0, v0: yat ? a.y0 : a.x0 }))
    .sort((p, q) => p.u0 - q.u0);
  const hucre: { p: typeof parca; u0: number; u1: number }[] = [];
  for (const q of parca) {
    const s = hucre[hucre.length - 1];
    if (s && q.u0 <= s.u1 + 0.5) { s.p.push(q); s.u1 = Math.max(s.u1, q.u1); } else hucre.push({ p: [q], u0: q.u0, u1: q.u1 });
  }
  const k = 10 / birim;
  return hucre.map((s) => {
    const v0 = Math.min(...s.p.map((q) => q.v0));
    const imza = s.p.map((q) => {
      const n: string[] = [];
      for (let i = 0; i + 1 < q.a.p.length; i += 2) {
        const x = q.a.p[i]!, y = q.a.p[i + 1]!, u = yat ? x : -y, v = yat ? y : x;
        n.push(String(Math.round((u - s.u0) * k)) + ':' + String(Math.round((v - v0) * k)));
      }
      return n.join(' ');
    }).sort().join('|');
    return { u0: s.u0, u1: s.u1, imza };
  });
}

const harfleri = (s: string) => [...s.replace(/\s+/g, '')];

// Şekil-harf sözlüğü: hücre sayısı harf sayısına eşit, güveni en az %60 sözcükler oy verir (ağırlık OCR güveni). Harf için toplam ağırlık
// en az 0.8 (tek düşük güvenli oy yetmez); eşit oyda harf yok.
export function glifOgren(ogeler: readonly MetinOgesi[], yollar: readonly AltYol[], birim: number): Map<string, string> {
  const oy = new Map<string, Map<string, number>>();
  for (const o of ogeler) {
    const guven = o.conf ?? 100;
    if (guven < 60) continue;
    const h = glifHucreleri(yollar, o, birim), t = harfleri(o.s);
    if (!h.length || h.length !== t.length) continue;
    t.forEach((ch, i) => {
      const m = oy.get(h[i]!.imza) ?? new Map<string, number>();
      m.set(ch, (m.get(ch) ?? 0) + guven / 100);
      oy.set(h[i]!.imza, m);
    });
  }
  const sozluk = new Map<string, string>();
  for (const [imza, m] of oy) {
    const s = [...m].sort((a, b) => b[1] - a[1]);
    if (s[0]![1] < 0.8 || (s.length > 1 && s[0]![1] === s[1]![1])) continue;
    sozluk.set(imza, s[0]![0]);
  }
  return sozluk;
}

// OCR'ın ayrıca düzelttiği işaretler: OCR "±" ya da "Ø" okuduysa şekil okuması onu silemez. OCR "±"yı çoğu yerde güvenle "+" okur; sözlük
// "±" şeklini "+" öğrenirse doğru okunmuş "±0.05" tek yönlü "+0.05" sapmasına dönerdi.
const KORUNAN = ['±', 'Ø', '⌀'] as const;
const say = (s: string, c: string) => s.split(c).length - 1;

// Sözcük şekillerden yeniden okunur: bütün hücreler sözlükteyse ve okuma OCR'dan farklıysa sözcük değişir (güven 90). Bir hücre bile
// bilinmiyorsa ya da hücre OCR harfinden azsa OCR okuması kalır. Boşluk hücre aralığından (OCR yazı boyunun 0.45'i; dar "1" ile komşusu
// arası boşluk sayılmaz); hücre sayısı OCR harf sayısına eşitse OCR'ın koyduğu boşluk da kalır (küçük yazıda harf aralığı dar kalır).
export function glifleOku<T extends MetinOgesi>(ogeler: readonly T[], yollar: readonly AltYol[], birim: number, sozluk = glifOgren(ogeler, yollar, birim)): T[] {
  if (!sozluk.size) return [...ogeler];
  return ogeler.map((o) => {
    const h = glifHucreleri(yollar, o, birim, 3), t = harfleri(o.s);
    // OCR'ın okuduğundan az hücre: kutu sözcüğü kapsamıyor (bozuk OCR kutusu), şekil okuması eksik kalır.
    if (!h.length || h.length < t.length || h.some((c) => !sozluk.has(c.imza))) return o;
    const g = h.map((c) => sozluk.get(c.imza)!);
    // OCR'daki boşluklar: boşluktan sonraki harfin sırası.
    const bosluk = new Set<number>();
    if (h.length === t.length) { let i = 0; for (const ch of o.s.trim()) { if (/\s/.test(ch)) bosluk.add(i); else i++; } }
    let s = '';
    h.forEach((c, i) => { if (i && (bosluk.has(i) || c.u0 - h[i - 1]!.u1 > 0.45 * o.h)) s += ' '; s += g[i]!; });
    if (KORUNAN.some((c) => say(s, c) < say(o.s, c))) return o;
    // Harf harf eşleşen sözcükte OCR'ın rakamı rakam ya da tolerans işareti dışında bir harfe dönmez: ölçünün değeri kaybolurdu
    // ("±02," -> "±0.,"). "±" çoğu kez "1" okunur ("10.1" -> "+0.1" kalır).
    if (h.length === t.length && t.some((c, i) => /\d/.test(c) && !/[\d+±-]/.test(g[i]!))) return o;
    return harfleri(s).join('') === t.join('') ? o : { ...o, s, conf: Math.max(o.conf ?? 0, 90), glif: true };
  });
}
