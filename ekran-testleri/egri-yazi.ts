import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Eğriye çevrilmiş yazılı sentetik PDF (4346): CAD çıktısındaki gibi harfler metin değil dolu şekildir, PDF'te metin katmanı yoktur.
// Harf şekilleri pdf.js'in getirdiği açık lisanslı Liberation Sans yazı tipinden okunur (TrueType glyf). Her harf form nesnesidir ve
// tamsayı konuma yerleşir: aynı harf sayfanın her yerinde aynı yoldur.
interface Yazitipi { em: number; harf: Map<string, { yol: string; en: number }> }

function yazitipiOku(): Yazitipi {
  const iste = createRequire(import.meta.url);
  const b = readFileSync(iste.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'));
  const tablo = new Map<string, number>();
  for (let i = 0; i < b.readUInt16BE(4); i++) tablo.set(b.toString('latin1', 12 + i * 16, 16 + i * 16), b.readUInt32BE(20 + i * 16));
  const t = (ad: string) => { const o = tablo.get(ad); if (o === undefined) throw new Error('Yazı tipi tablosu yok: ' + ad); return o; };
  const head = t('head'), em = b.readUInt16BE(head + 18), uzunLoca = b.readInt16BE(head + 50) === 1;
  const loca = (g: number) => (uzunLoca ? b.readUInt32BE(t('loca') + g * 4) : b.readUInt16BE(t('loca') + g * 2) * 2);
  const enSayisi = b.readUInt16BE(t('hhea') + 34);
  const en = (g: number) => b.readUInt16BE(t('hmtx') + Math.min(g, enSayisi - 1) * 4);
  // cmap: Windows Unicode (3, 1) biçim 4.
  const cmap = t('cmap');
  let alt = -1;
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    if (b.readUInt16BE(cmap + 4 + i * 8) === 3 && b.readUInt16BE(cmap + 6 + i * 8) === 1) alt = cmap + b.readUInt32BE(cmap + 8 + i * 8);
  }
  const kod = (c: number): number => {
    const n = b.readUInt16BE(alt + 6) / 2, son = alt + 14, bas = son + n * 2 + 2, del = bas + n * 2, aralik = del + n * 2;
    for (let i = 0; i < n; i++) {
      if (c > b.readUInt16BE(son + i * 2) || c < b.readUInt16BE(bas + i * 2)) continue;
      const r = b.readUInt16BE(aralik + i * 2);
      if (!r) return (c + b.readInt16BE(del + i * 2)) & 0xffff;
      const g = b.readUInt16BE(aralik + i * 2 + r + (c - b.readUInt16BE(bas + i * 2)) * 2);
      return g ? (g + b.readInt16BE(del + i * 2)) & 0xffff : 0;
    }
    return 0;
  };
  const sayi = (v: number) => String(Math.round(v * 100) / 100);
  // Basit harf: konturlar, ikinci derece eğriler (eğri dışı noktalar arası örtük nokta) kübik eğriye çevrilir.
  const ciz = (g: number, dx: number, dy: number, out: string[]): void => {
    const o = t('glyf') + loca(g);
    if (loca(g + 1) === loca(g)) return;
    const nk = b.readInt16BE(o);
    if (nk < 0) {
      let p = o + 10, f = 0;
      do {
        f = b.readUInt16BE(p); const alt2 = b.readUInt16BE(p + 2); p += 4;
        const x = f & 1 ? b.readInt16BE(p) : b.readInt8(p), y = f & 1 ? b.readInt16BE(p + 2) : b.readInt8(p + 1); p += f & 1 ? 4 : 2;
        if (f & 8) p += 2; else if (f & 0x40) p += 4; else if (f & 0x80) p += 8;
        ciz(alt2, dx + x, dy + y, out);
      } while (f & 0x20);
      return;
    }
    const sonlar: number[] = []; for (let i = 0; i < nk; i++) sonlar.push(b.readUInt16BE(o + 10 + i * 2));
    const np = (sonlar[nk - 1] ?? -1) + 1;
    let p = o + 10 + nk * 2; p += 2 + b.readUInt16BE(p);
    const bay: number[] = [];
    while (bay.length < np) { const f = b.readUInt8(p++); bay.push(f); if (f & 8) { let r = b.readUInt8(p++); while (r--) bay.push(f); } }
    const xs: number[] = [], ys: number[] = [];
    for (const [dizi, kisa, ayni] of [[xs, 2, 16], [ys, 4, 32]] as const) {
      let v = 0;
      for (const f of bay) {
        if (f & kisa) { const d = b.readUInt8(p++); v += f & ayni ? d : -d; } else if (!(f & ayni)) { v += b.readInt16BE(p); p += 2; }
        dizi.push(v);
      }
    }
    let ilk = 0;
    for (const s of sonlar) {
      const n = s - ilk + 1, nok = (i: number) => { const k = ilk + ((i % n) + n) % n; return { x: xs[k]! + dx, y: ys[k]! + dy, on: (bay[k]! & 1) === 1 }; };
      let bas = 0; while (bas < n && !nok(bas).on) bas++;
      const p0 = bas < n ? nok(bas) : { x: (nok(0).x + nok(1).x) / 2, y: (nok(0).y + nok(1).y) / 2, on: true };
      out.push(`${sayi(p0.x)} ${sayi(p0.y)} m`);
      let cur = p0;
      for (let i = 1; i <= n; i++) {
        const q = nok(bas + i);
        if (q.on) { out.push(`${sayi(q.x)} ${sayi(q.y)} l`); cur = q; continue; }
        const r0 = nok(bas + i + 1), r = r0.on ? r0 : { x: (q.x + r0.x) / 2, y: (q.y + r0.y) / 2, on: true };
        if (r0.on) i++;
        out.push(`${sayi(cur.x + (2 / 3) * (q.x - cur.x))} ${sayi(cur.y + (2 / 3) * (q.y - cur.y))} ${sayi(r.x + (2 / 3) * (q.x - r.x))} ${sayi(r.y + (2 / 3) * (q.y - r.y))} ${sayi(r.x)} ${sayi(r.y)} c`);
        cur = r;
      }
      out.push('h');
      ilk = s + 1;
    }
  };
  const harf = new Map<string, { yol: string; en: number }>();
  for (const ch of '0123456789().,±ØRABCDEFGHIJKLMNOPQRSTUVWXYZ:+-/ ') {
    const g = kod(ch.codePointAt(0) ?? 0), out: string[] = [];
    ciz(g, 0, 0, out);
    harf.set(ch, { yol: out.join(' '), en: en(g) });
  }
  return { em, harf };
}

// Yazı boyu em'in 10·m'de biri (m tek): harf içi koordinatlar 0.1 pt ızgarasında yarım adım sınırına düşmez, aynı harfin imzası her yerde
// aynıdır. Dikey yazı aşağıdan yukarı okunur. oran: küçük yazı (istifli tolerans) için boy çarpanı.
export type EgriYazi = readonly [x: number, y: number, metin: string, dikey?: boolean, oran?: number];
// yorumlar: serbest metin yorumu (FreeText) kutusu ve metni; eğri yazılı resme sonradan yazılmış ölçü gibi.
export function egriYaziliPdf(yazilar: readonly EgriYazi[], cizgiler: readonly string[], m = 25, yorumlar: readonly [readonly number[], string][] = []): Buffer {
  const y = yazitipiOku(), k = 1 / (10 * m), harfler = [...new Set(yazilar.flatMap(([, , s]) => [...s]))].filter((c) => c !== ' ');
  const ad = (c: string) => 'G' + String(c.codePointAt(0));
  const akis: string[] = ['0.4 w', ...cizgiler];
  for (const [x0, y0, s, dikey, oran = 1] of yazilar) {
    let u = 0;
    for (const c of s) {
      const h = y.harf.get(c); if (!h) throw new Error('Harf yok: ' + c);
      const o = String(oran), yer = dikey ? `0 ${o} -${o} 0 ${String(x0)} ${(y0 + u).toFixed(3)}` : `${o} 0 0 ${o} ${(x0 + u).toFixed(3)} ${String(y0)}`;
      if (c !== ' ') akis.push(`q ${yer} cm /${ad(c)} Do Q`);
      u += h.en * k * oran;
    }
  }
  const govde = akis.join('\n');
  const nesneler: string[] = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</XObject<<${harfler.map((c, i) => `/${ad(c)} ${String(5 + i)} 0 R`).join('')}>>>>/Contents 4 0 R${
      yorumlar.length ? `/Annots[${yorumlar.map((_, i) => `${String(5 + harfler.length + i)} 0 R`).join(' ')}]` : ''}>>`,
    `<</Length ${String(govde.length)}>>stream\n${govde}\nendstream`,
    ...harfler.map((c) => { const g = `${y.harf.get(c)!.yol} f`; return `<</Type/XObject/Subtype/Form/BBox[-200 -500 2200 2200]/Matrix[${String(k)} 0 0 ${String(k)} 0 0]/Length ${String(g.length)}>>stream\n${g}\nendstream`; }),
    ...yorumlar.map(([r, t]) => `<</Type/Annot/Subtype/FreeText/Rect[${r.join(' ')}]/Contents(${t.replace(/[\\()]/g, (c) => '\\' + c)})/DA(/Helv 10 Tf 0 g)/F 4>>`),
  ];
  let s = '%PDF-1.4\n'; const yer: number[] = [];
  nesneler.forEach((n, i) => { yer.push(s.length); s += `${String(i + 1)} 0 obj\n${n}\nendobj\n`; });
  const xref = s.length;
  s += `xref\n0 ${String(nesneler.length + 1)}\n0000000000 65535 f \n${yer.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  s += `trailer<</Size ${String(nesneler.length + 1)}/Root 1 0 R>>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}

// Geometrik tolerans çerçevesi çizimi (4346 D4): kutu, hücre ayraçları ve sembol hücresinde sembol (yol olarak). Hücre yazıları ayrıca
// eğri yazı olarak verilir (gdtYazilari). x, y sol alt köşe; g çerçeve yüksekliği; hucreler genişlikler (ilki sembol hücresi).
export function gdtCercevesiCiz(x: number, y: number, g: number, hucreler: readonly number[], sembol: string): string[] {
  const top = hucreler.reduce((a, b) => a + b, 0), f = (v: number) => v.toFixed(2), out = [`${f(x)} ${f(y)} ${f(top)} ${f(g)} re S`];
  let k = x; for (const w of hucreler.slice(0, -1)) { k += w; out.push(`${f(k)} ${f(y)} m ${f(k)} ${f(y + g)} l S`); }
  const s = hucreler[0]!, cx = x + s / 2, cy = y + g / 2, r = g * 0.28;
  const cember = (rr: number) => { const c = rr * 0.5523; return `${f(cx + rr)} ${f(cy)} m ${f(cx + rr)} ${f(cy + c)} ${f(cx + c)} ${f(cy + rr)} ${f(cx)} ${f(cy + rr)} c ${f(cx - c)} ${f(cy + rr)} ${f(cx - rr)} ${f(cy + c)} ${f(cx - rr)} ${f(cy)} c ${f(cx - rr)} ${f(cy - c)} ${f(cx - c)} ${f(cy - rr)} ${f(cx)} ${f(cy - rr)} c ${f(cx + c)} ${f(cy - rr)} ${f(cx + rr)} ${f(cy - c)} ${f(cx + rr)} ${f(cy)} c S`; };
  const cizgi = (x0: number, y0: number, x1: number, y1: number) => `${f(x0)} ${f(y0)} m ${f(x1)} ${f(y1)} l S`;
  const d = g * 0.36;
  if (sembol === '⌖') out.push(cember(r), cizgi(cx - d, cy, cx + d, cy), cizgi(cx, cy - d, cx, cy + d));
  else if (sembol === '⟂') out.push(cizgi(cx - d, cy - d * 0.8, cx + d, cy - d * 0.8), cizgi(cx, cy - d * 0.8, cx, cy + d * 0.8));
  else if (sembol === '∥') out.push(cizgi(cx - d * 0.7, cy - d * 0.8, cx - d * 0.1, cy + d * 0.8), cizgi(cx + d * 0.1, cy - d * 0.8, cx + d * 0.7, cy + d * 0.8));
  else if (sembol === '⏥') out.push(`${f(cx - d)} ${f(cy - d * 0.5)} m ${f(cx + d * 0.5)} ${f(cy - d * 0.5)} l ${f(cx + d)} ${f(cy + d * 0.5)} l ${f(cx - d * 0.5)} ${f(cy + d * 0.5)} l h S`);
  else if (sembol === '○') out.push(cember(r));
  else if (sembol === '◎') out.push(cember(r), cember(r * 0.45));
  else throw new Error('Sembol yok: ' + sembol);
  return out;
}
// Hücre yazıları: her hücrenin ortasına (yazı boyu boy pt, yaklaşık genişlik harf başına 0.55 boy).
export function gdtYazilari(x: number, y: number, g: number, hucreler: readonly number[], yazilar: readonly string[], boy: number): EgriYazi[] {
  const out: EgriYazi[] = [];
  let k = x + hucreler[0]!;
  yazilar.forEach((s, i) => { const w = hucreler[i + 1]!; out.push([k + (w - s.length * 0.55 * boy) / 2, y + (g - 0.72 * boy) / 2, s]); k += w; });
  return out;
}
