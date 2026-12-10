import { bekle, tesseract } from './kitaplik.ts';
import { bolgeCarpanlari, bolgeYonu, capIsaretiMi, olcuOnerileri, kelimeAyikla, yonOnceligi, type BolgeYonu, ocrDuzelt, otsu, satirBirlestir, tabloBul, satirlaDegistir, yaziMaskele, yenidenOkumaBolgesi, yenidenOkunacaklar, type MetinOgesi } from './okuma.ts';
import { glifleOku } from './glif.ts';
import { pdfAltYollar, pdfBolge, type PdfBelgesi } from './pdf.ts';
import { donukKutuGeri, saatYonunde, yiginBolmesi, type Kutu } from './yigin.ts';
import { gdtCerceveleri, gdtDatum, gdtSembolu, gdtTolerans } from './gdt.ts';

// Çevrimdışı OCR (ocr.ts): metni çizgiye dönüştürülmüş ya da taranmış resimler için. Tesseract eski Arkon'un dosyasıdır (kitaplik.ts).

type OcrOgesi = MetinOgesi & { conf: number };

// ImageData'dan OCR'a hazır siyah-beyaz PNG: uzun yatay ve dikey çizgiler silinir, kırıntılar temizlenir; rot 90° saat yönü döndürür.
async function hazirla(img0: ImageData, rot: boolean, box?: readonly number[] | null) {
  const bx = box ? Math.max(0, Math.floor(box[0]!)) : 0, by = box ? Math.max(0, Math.floor(box[1]!)) : 0;
  const cw = box ? Math.min(img0.width - bx, Math.ceil(box[2]!)) : img0.width, ch = box ? Math.min(img0.height - by, Math.ceil(box[3]!)) : img0.height;
  // Küçük bölge iki kat büyütülür (Tesseract 30 px civarı yazı yüksekliğini sever).
  let img = img0, S = 1;
  if (box && cw * ch < 1.6e6) {
    S = 2;
    const c0 = document.createElement('canvas'); c0.width = cw; c0.height = ch; c0.getContext('2d')?.putImageData(img0, -bx, -by, bx, by, cw, ch);
    const c1 = document.createElement('canvas'); c1.width = cw * S; c1.height = ch * S;
    const x1 = c1.getContext('2d', { willReadFrequently: true });
    if (!x1) throw new Error('Tuval açılamadı');
    x1.imageSmoothingEnabled = true; x1.imageSmoothingQuality = 'high'; x1.drawImage(c0, 0, 0, cw * S, ch * S);
    img = x1.getImageData(0, 0, cw * S, ch * S);
  }
  const W0 = img.width, H0 = img.height, d = img.data;
  const bx2 = S > 1 ? 0 : bx, by2 = S > 1 ? 0 : by, bw = S > 1 ? W0 : cw, bh = S > 1 ? H0 : ch;
  const hist = new Uint32Array(256), g = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) { const j = ((y + by2) * W0 + x + bx2) * 4; const v = (d[j]! * 77 + d[j + 1]! * 150 + d[j + 2]! * 29) >> 8; g[y * bw + x] = v; hist[v]!++; }
  }
  const n = bw * bh, th = otsu(hist, n, 160, 90, 200);
  const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = g[i]! < th ? 1 : 0;
  // Uzun çizgiler silinir (yazı yüksekliğinin yaklaşık 2.5 katından uzun düz koşular).
  const L = Math.max(60 * S, Math.round(Math.max(img0.width, img0.height) * 0.017 * S)), kill = new Uint8Array(n);
  for (let y = 0; y < bh; y++) { let run = 0; for (let x = 0; x <= bw; x++) { if (x < bw && b[y * bw + x]) run++; else { if (run >= L) for (let k = x - run; k < x; k++) kill[y * bw + k] = 1; run = 0; } } }
  for (let x = 0; x < bw; x++) { let run = 0; for (let y = 0; y <= bh; y++) { if (y < bh && b[y * bw + x]) run++; else { if (run >= L) for (let k = y - run; k < y; k++) kill[k * bw + x] = 1; run = 0; } } }
  for (let i = 0; i < n; i++) if (kill[i]) b[i] = 0;
  // Tek piksel kırıntıları.
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x; if (!b[i]) continue;
      const c = b[i - 1]! + b[i + 1]! + b[i - bw]! + b[i + bw]! + b[i - bw - 1]! + b[i - bw + 1]! + b[i + bw - 1]! + b[i + bw + 1]!;
      if (c === 0) b[i] = 0;
    }
  }
  const ow = rot ? bh : bw, oh = rot ? bw : bh;
  const cv = document.createElement('canvas'); cv.width = ow; cv.height = oh;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Tuval açılamadı');
  const out = ctx.createImageData(ow, oh), od = out.data, ob = new Uint8Array(ow * oh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const on = b[y * bw + x]!, xr = rot ? bh - 1 - y : x, yr = rot ? x : y, q = yr * ow + xr, j = q * 4, v = on ? 0 : 255;
      ob[q] = on; od[j] = od[j + 1] = od[j + 2] = v; od[j + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const blob = await new Promise<Blob>((coz, reddet) => cv.toBlob((x) => { if (x) coz(x); else reddet(new Error('Görüntü üretilemedi')); }, 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), ow, oh, bx, by, bw, bh, bin: ob, S };
}

// yon: bölge okumasında bölgenin şekli; çakışan iki geçişten o yöndeki okuma kalır (dar uzun bölgede dikey yazı).
// enAzGuven: harf içermeyen sözcüğün en az güveni (varsayılan 50); tek harfli datum hücresinde OCR harfi düşük güvenle okur, doğrulama
// hücrenin kendi kuralındadır (gdtDatum).
export interface OcrSecenegi { box?: readonly number[] | null; rotate?: boolean; yon?: BolgeYonu; enAzGuven?: number; onProgress?: ((p: number) => void) | null }

// Sayfa görüntüsünden yazı okunur; öğeler pdf metin katmanıyla aynı biçimdedir. Büyük sayfa karo karo okunur: arayüz donmaz, ilerleme görünür.
export async function ocrGoruntu(img: ImageData, opt: OcrSecenegi = {}): Promise<OcrOgesi[]> {
  const { TM, api } = await tesseract();
  const passes = opt.rotate === false ? [false] : [false, true], items: OcrOgesi[] = [];
  let done = 0; const total = passes.length;
  for (const rot of passes) {
    const P = await hazirla(img, rot, opt.box);
    TM.FS.writeFile('/input', P.png);
    if (api.SetImageFile(1, 0) === 1) throw new Error('Görüntü OCR\'a verilemedi');
    const tw = 1600, th = 1600, ov = 220, tiles: [number, number, number, number][] = [];
    for (let y = 0; y < P.oh; y += th - ov) for (let x = 0; x < P.ow; x += tw - ov) tiles.push([x, y, Math.min(tw, P.ow - x), Math.min(th, P.oh - y)]);
    for (let t = 0; t < tiles.length; t++) {
      const [x, y, w, h] = tiles[t]!;
      if (w < 40 || h < 40) continue;
      api.SetRectangle(x, y, w, h);
      api.Recognize(null);
      const tsv = api.GetTSVText(0) || '';
      const sym = (api.GetBoxText(0) || '').split('\n').map((l) => l.split(' ')).filter((c) => c.length >= 6)
        .map((c) => ({ ch: c[0]!, x0: +c[1]!, y0: P.oh - +c[4]!, x1: +c[3]!, y1: P.oh - +c[2]! }));
      for (const ln of tsv.split('\n')) {
        const c = ln.split('\t'); if (c.length < 12 || c[0] !== '5') continue;
        let conf = +c[10]!, t0 = (c[11] || '').trim(); if (!t0) continue;
        const l = +c[6]!, tp = +c[7]!, ww = +c[8]!, hh = +c[9]!;
        if (hh < 7 * P.S || ww < 4) continue;
        // Çap işareti çoğu zaman 2, @, 0 ya da O okunur: ilk karakterin genişliği ve delik yapısıyla düzeltilir.
        if (/^[2@0OQ8693D%¢øo]\S*\d/.test(t0)) {
          const ss = sym.filter((q) => q.x0 >= l - 2 && q.x1 <= l + ww + 2 && q.y0 >= tp - 3 && q.y1 <= tp + hh + 3).sort((p, q) => p.x0 - q.x0);
          if (ss.length >= 2) {
            const f = ss[0]!, dw = ss.slice(1).filter((q) => /\d/.test(q.ch)).map((q) => q.x1 - q.x0).sort((p, q) => p - q), md = dw.length ? dw[dw.length >> 1]! : 0;
            if ((md && f.x1 - f.x0 >= md * 1.24 && /^[2@0OQ%¢øoD]/.test(t0)) || capIsaretiMi(P.bin, P.ow, P.oh, f.x0, f.y0, f.x1, f.y1)) { t0 = 'Ø' + t0.slice(1); conf = Math.max(conf, 72); }
          }
        }
        const txt = ocrDuzelt(t0); if (!txt || (conf < (opt.enAzGuven ?? 50) && !/\d/.test(txt))) continue;
        const k = 1 / P.S;
        items.push(!rot
          ? { s: txt, x: P.bx + l * k, y: P.by + (tp + hh) * k, h: hh / 0.72 * k, a: 0, w: ww * k, conf, font: 'ocr' }
          : { s: txt, x: P.bx + (tp + hh) * k, y: P.by + (P.bh - 1 - l) * k, h: hh / 0.72 * k, a: -Math.PI / 2, w: ww * k, conf, font: 'ocr' });
      }
      opt.onProgress?.((done + (t + 1) / tiles.length) / total);
      await bekle(0);
    }
    done++;
  }
  return kelimeAyikla(items, yonOnceligi(opt.yon ?? null));
}

export interface OcrSayfasi { w: number; h: number; scale: number; ink: Uint8Array | null }
// Bütün sayfa OCR'ı. Büyük paftada (A2-A0) yazılar sayfa görüntüsünde küçük kalır: sayfa karolara bölünüp her karo yüksek çözünürlükte
// yeniden çizilir. mask okunabilir PDF yazılarıdır, dpi pt başına piksel hedefidir.
export async function ocrPdfSayfasi(pdf: PdfBelgesi | null, n: number, P: OcrSayfasi,
  opt: { img?: ImageData | null; mask?: readonly MetinOgesi[] | null; dpi?: number; onProgress?: ((p: number) => void) | null } = {}): Promise<OcrOgesi[]> {
  const target = opt.dpi || 3.2, f = pdf && P.scale ? Math.min(3, target / P.scale) : 1;
  const mask = opt.mask && opt.mask.length ? opt.mask : null;
  if (f < 1.2 || !pdf) {
    let img = opt.img; if (!img) return [];
    if (mask) { img = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height); yaziMaskele(img, mask, 0, 0, 1); }
    const ilk = await ocrGoruntu(img, { onProgress: opt.onProgress ?? null });
    return pdf ? gdtOku(pdf, n, P, await glifDuzelt(pdf, n, P, await yenidenOku(pdf, n, P, ilk, 2))) : ilk;
  }
  const T = Math.round(1500 / f), ov = Math.round(T * 0.12), tiles: [number, number, number, number][] = [];
  for (let y = 0; y < P.h; y += T - ov) for (let x = 0; x < P.w; x += T - ov) tiles.push([x, y, Math.min(T, P.w - x), Math.min(T, P.h - y)]);
  // Boş karolar atlanır (mürekkep yoksa okunacak yazı da yok).
  const inkIn = (b: readonly number[]) => {
    if (!P.ink) return 1;
    let c = 0; const st = 3;
    for (let y = b[1]!; y < b[1]! + b[3]!; y += st) for (let x = b[0]!; x < b[0]! + b[2]!; x += st) if (P.ink[y * P.w + x]) c++;
    return c;
  };
  const work = tiles.filter((b) => b[2] > 20 && b[3] > 20 && inkIn(b) > 30);
  const all: OcrOgesi[] = [];
  for (let t = 0; t < work.length; t++) {
    const b = work[t]!, R = await pdfBolge(pdf, n, P.scale, b, f);
    if (mask) yaziMaskele(R.img, mask.filter((o) => o.x > b[0] - o.w - o.h && o.x < b[0] + b[2] + o.h && o.y > b[1] - o.w - o.h && o.y < b[1] + b[3] + o.h * 2), b[0], b[1], f);
    const ilerleme = opt.onProgress;
    const it = await ocrGoruntu(R.img, { onProgress: ilerleme ? (p) => ilerleme((t + p) / work.length) : null });
    for (const o of it) { o.x = b[0] + o.x / f; o.y = b[1] + o.y / f; o.w /= f; o.h /= f; all.push(o); }
  }
  return gdtOku(pdf, n, P, await glifDuzelt(pdf, n, P, await yenidenOku(pdf, n, P, kelimeAyikla(all), Math.min(4, f * 2))));
}

// 4346: eğriye çevrilmiş yazıda sözcükler harf şekillerinden yeniden okunur (glif.ts). Çizim komutları alınamazsa OCR okuması kalır.
export async function glifDuzelt(pdf: PdfBelgesi, n: number, P: OcrSayfasi, ogeler: OcrOgesi[]): Promise<OcrOgesi[]> {
  try {
    const yollar = await pdfAltYollar(pdf, n, P.scale, 0.025 * Math.min(P.w, P.h));
    return yollar.length ? glifleOku(ogeler, yollar, P.scale) : ogeler;
  } catch (e) {
    console.warn('Harf şekilleri okunamadı', e);
    return ogeler;
  }
}

// Bölge okuması (4346): bölge yeniden çizilip iki yönde okunur, bölgenin şeklindeki yön öne geçer. Çarpanlar sırayla denenir (bolgeCarpanlari);
// ölçü önerisi çıkan ilk okuma, çıkmazsa önerisi çok olan alınır. İstifli tolerans varsa parçaları ayrı okunur (yiginOku). Sayfa okumasındaki
// gibi ± yeniden okuması ve harf şekli düzeltmesi uygulanır. box sayfa pikselidir [x, y, w, h].
// oku: OCR (birim testte sahte okuyucu).
export async function ocrBolge(pdf: PdfBelgesi, n: number, P: OcrSayfasi, box: readonly number[], onProgress: ((p: number) => void) | null = null,
  oku: typeof ocrGoruntu = ocrGoruntu): Promise<OcrOgesi[]> {
  const yon = bolgeYonu(box);
  let en: OcrOgesi[] = [], enSay = -1, enC: { img: ImageData; f: number } | null = null;
  for (const f of bolgeCarpanlari(box)) {
    const C = await pdfBolge(pdf, n, P.scale, box, f);
    const it = (await oku(C.img, { onProgress, yon }))
      .map((o) => Object.assign(o, { x: box[0]! + o.x / C.f, y: box[1]! + o.y / C.f, h: o.h / C.f, w: o.w / C.f }));
    const say = olcuOnerileri(it, 'm', { w: P.w, h: P.h, ink: P.ink, ocr: true, region: true }).length;
    if (say > enSay) { en = it; enSay = say; enC = C; }
    if (say > 0) break;
  }
  const yigin = enC ? await yiginOku(pdf, n, P, box, enC, yon, en, oku) : null;
  if (yigin) en = yigin.ogeler;
  // Ayrı okunan istif sözcükleri ± yeniden okumasına girmez: "+0.1" ile "-0.05" tek satır sanılıp "-0.05 ±0.1" olurdu.
  return gdtOku(pdf, n, P, await glifDuzelt(pdf, n, P, await yenidenOku(pdf, n, P, en, 2, oku, yigin?.istif)), oku, box);
}

// 4346 D3b: bölgede istifli tolerans varsa ölçü sayısı, üst ve alt sapma ayrı kırpılıp ayrı okunur (her birinde harf
// yüksekliği ~35 piksel, yazı boyu ~48); okunan sözcükler bölge okumasının o yerdeki sözcüklerinin yerine geçer ve olcuOnerileri'nin istif birleştirmesine gider.
// İstifli öneri (ölçü üst/alt) çıkmazsa ya da bölge okumasındakinden az çıkarsa null: bölge okuması aynen kalır.
async function yiginOku(pdf: PdfBelgesi, n: number, P: OcrSayfasi, box: readonly number[], C: { img: ImageData; f: number }, yon: BolgeYonu,
  ilk: OcrOgesi[], oku: typeof ocrGoruntu): Promise<{ ogeler: OcrOgesi[]; istif: ReadonlySet<OcrOgesi> } | null> {
  const dikey = yon === 'dikey', { width: W, height: H, data } = C.img;
  const hist = new Uint32Array(256), g = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { const v = (data[i * 4]! * 77 + data[i * 4 + 1]! * 150 + data[i * 4 + 2]! * 29) >> 8; g[i] = v; hist[v]!++; }
  const th = otsu(hist, W * H, 160, 90, 200), bin = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) bin[i] = g[i]! < th ? 1 : 0;
  const Y = dikey ? yiginBolmesi(saatYonunde(bin, W, H), H, W) : yiginBolmesi(bin, W, H);
  if (!Y) return null;
  const sayfa = (k: Kutu) => { const o = dikey ? donukKutuGeri(k, H) : k; return [box[0]! + o[0] / C.f, box[1]! + o[1] / C.f, o[2] / C.f, o[3] / C.f]; };
  const kutular = [Y.sayi, Y.ust, Y.alt].map(sayfa), yeni: OcrOgesi[] = [];
  const merkez = (o: OcrOgesi) => dikey ? [o.x - o.h * 0.35, o.y - o.w / 2] : [o.x + o.w / 2, o.y - o.h * 0.35];
  const icinde = (o: OcrOgesi, b: readonly number[]) => { const [cx, cy] = merkez(o); return cx! >= b[0]! && cx! <= b[0]! + b[2]! && cy! >= b[1]! && cy! <= b[1]! + b[3]!; };
  for (const b0 of kutular) {
    // Tek rakam küçük görüntüde okunmayabilir: okunmazsa iki kat çarpan, o da okunmazsa bölge okumasının o kutudaki sözcükleri ("8").
    const yazi = (dikey ? b0[2]! : b0[3]!) / 1.6, e = b0 === kutular[0] ? yazi * 0.8 : 0;
    const b = dikey ? [b0[0]! - e, b0[1]!, b0[2]! + 2 * e, b0[3]! + e] : [b0[0]! - e, b0[1]! - e, b0[2]! + e, b0[3]! + 2 * e];
    const k0 = Math.max(0.5, Math.min(6, 35 / Math.max(1, yazi)));
    let okunan: OcrOgesi[] = [];
    for (const k of [...new Set([k0, k0 * 2].map((x) => Math.min(8, Math.round(x * 4) / 4)))]) {
      const R = await pdfBolge(pdf, n, P.scale, b, k);
      okunan = (await oku(R.img, dikey ? { yon } : { rotate: false })).filter((q) => Math.abs(q.a - (dikey ? -Math.PI / 2 : 0)) < 0.05 && /\d/.test(q.s))
        .map((q) => Object.assign(q, { x: b[0]! + q.x / R.f, y: b[1]! + q.y / R.f, w: q.w / R.f, h: q.h / R.f }));
      if (okunan.length) break;
    }
    yeni.push(...(okunan.length ? okunan : ilk.filter((o) => icinde(o, b))));
  }
  const x0 = Math.min(...kutular.map((b) => b[0]!)), y0 = Math.min(...kutular.map((b) => b[1]!));
  const birlesik = [x0, y0, Math.max(...kutular.map((b) => b[0]! + b[2]!)) - x0, Math.max(...kutular.map((b) => b[1]! + b[3]!)) - y0];
  const aday = [...ilk.filter((o) => !icinde(o, birlesik) && !yeni.includes(o)), ...yeni];
  // Eşitlikte ayrı okuma alınır: kırpılmış parçalar bütün bölgeden temiz okunur (bölge okuması "20" ile karışık sapmayı da istif sayabiliyor).
  const istif = (l: OcrOgesi[]) => olcuOnerileri(l, 'm', { w: P.w, h: P.h, ink: P.ink, ocr: true, region: true }).filter((p) => p.tol && p.raw.includes('/')).length;
  return istif(aday) > 0 && istif(aday) >= istif(ilk) ? { ogeler: aday, istif: new Set(yeni) } : null;
}

// 4346 D4: geometrik tolerans çerçevesi hücre hücre okunur. Çerçeve sayfa mürekkebinden (tablo içindekiler hariç), sembol hücrenin
// şeklinden (gdtSembolu), tolerans ve her datum hücresi ayrı kırpılıp okunur. Sembol tanınmaz ya da bir hücre okunamazsa o çerçevenin OCR
// okuması kalır. Okunan çerçeve tek yazı olur ("⌖ Ø0.05 A B"); çerçevenin içindeki OCR sözcükleri düşer. alan: bölge okumasında [x, y, w, h].
export async function gdtOku(pdf: PdfBelgesi, n: number, P: OcrSayfasi, ogeler: OcrOgesi[], oku: typeof ocrGoruntu = ocrGoruntu,
  alan?: readonly number[]): Promise<OcrOgesi[]> {
  const ink = P.ink;
  if (!ink) return ogeler;
  const tablolar = tabloBul(ink, P.w, P.h);
  const cerceveler = gdtCerceveleri(ink, P.w, P.h, alan ? [alan[0]!, alan[1]!, alan[0]! + alan[2]!, alan[1]! + alan[3]!] : undefined)
    // Tablo içindeki satır (antet, liste) çerçeve sayılmaz; tablo bulucu tek çerçeveyi de (iki kenar ve iç çizgi) tablo sanabildiğinden
    // yalnız çerçeveden belirgin büyük tablo dışlar.
    .filter((c) => !tablolar.some((t) => c.x0 >= t.x0 - 2 && c.x1 <= t.x1 + 2 && c.y0 >= t.y0 - 2 && c.y1 <= t.y1 + 2 && t.y1 - t.y0 > 1.6 * (c.y1 - c.y0))).slice(0, 30);
  let out = ogeler;
  for (const c of cerceveler) {
    const g = c.y1 - c.y0, pay = Math.max(2, Math.round(g * 0.12));
    const hucre = (i: number) => [c.hucreler[i]![0] + pay, c.y0 + pay, c.hucreler[i]![1] - c.hucreler[i]![0] - 2 * pay, g - 2 * pay].map(Math.round) as Kutu;
    const [sx, sy, sw, sh] = hucre(0), bin = new Uint8Array(Math.max(0, sw * sh));
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) bin[y * sw + x] = ink[(sy + y) * P.w + sx + x]!;
    const sembol = gdtSembolu(bin, sw, sh);
    if (!sembol) continue;
    // Tolerans hücresi tek başına kırpılıp okunur (yazı çerçeve yüksekliğinin yarısı; harf yüksekliği ~35 piksel olacak çarpan, okunmazsa
    // iki katı). Tek harfli datum hücresini OCR tek başına okuyamıyor: datumlar tolerans hücresinden çerçeve sonuna kadar birlikte okunur,
    // her harf ortası hangi hücreye düşüyorsa onundur (ayraç "|" atılır).
    const k0 = Math.max(0.5, Math.min(6, 35 / Math.max(1, g * 0.5))), carpanlar = [...new Set([k0, k0 * 2].map((x) => Math.min(8, Math.round(x * 4) / 4)))];
    const okuKutu = async (b: readonly number[], k: number) => {
      const R = await pdfBolge(pdf, n, P.scale, b, k);
      return (await oku(R.img, { rotate: false, enAzGuven: 0 })).filter((q) => Math.abs(q.a) < 0.05)
        .map((q) => ({ s: q.s, conf: q.conf, x: b[0]! + q.x / R.f, w: q.w / R.f })).sort((p, q) => p.x - q.x);
    };
    let tol: string | null = null, guven = 100;
    for (const k of carpanlar) {
      const it = await okuKutu(hucre(1), k);
      tol = gdtTolerans(it.map((q) => q.s).join(''));
      if (tol) { guven = Math.min(guven, ...it.map((q) => q.conf)); break; }
    }
    if (!tol) continue;
    const yazilar = [tol];
    if (c.hucreler.length > 2) {
      const span = [c.hucreler[1]![0] + pay, c.y0 + pay, c.x1 - c.hucreler[1]![0] - 2 * pay, g - 2 * pay];
      for (const k of carpanlar) {
        const it = await okuKutu(span, k);
        // OCR ayraç üstünden iki datumu tek sözcük okuyabilir ("A|B"): harfler sözcük kutusunda eşit aralıklı sayılıp ortası hangi hücreye
        // düşüyorsa ona verilir.
        const harfler = it.flatMap((q) => [...q.s].map((ch, j, l) => ({ ch, x: q.x + q.w * (j + 0.5) / l.length })));
        const datum = c.hucreler.slice(2).map(([h0, h1]) => gdtDatum(harfler.filter((h) => h.x >= h0 && h.x < h1).map((h) => h.ch).join('')));
        if (datum.every(Boolean)) {
          yazilar.push(...(datum as string[]));
          guven = Math.min(guven, ...it.filter((q) => q.x + q.w > c.hucreler[2]![0]).map((q) => q.conf));
          break;
        }
      }
    }
    if (yazilar.length !== c.hucreler.length - 1) continue;
    const icinde = (o: OcrOgesi) => { const cx = o.x + (Math.abs(o.a) < 0.05 ? o.w / 2 : -o.h * 0.35), cy = o.y - (Math.abs(o.a) < 0.05 ? o.h * 0.35 : o.w / 2); return cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1; };
    out = [...out.filter((o) => !icinde(o)), { s: [sembol, ...yazilar].join(' '), x: c.x0 + pay, y: c.y1 - g * 0.25, h: (g * 0.5) / 0.72, a: 0, w: c.x1 - c.x0 - 2 * pay, conf: guven, font: 'cerceve' }];
  }
  return out;
}

// 4342: ± okunamayan yazının bölgesi iki kat çözünürlükte yeniden çizilip okunur; satır ± ölçü çıkarsa ilk okumanın sözcüklerinin yerine geçer.
// Sayfa başına en çok 60 bölge (her biri küçük bir karo).
async function yenidenOku(pdf: PdfBelgesi, n: number, P: OcrSayfasi, ilk: OcrOgesi[], f: number, oku: typeof ocrGoruntu = ocrGoruntu,
  atla: ReadonlySet<OcrOgesi> = new Set()): Promise<OcrOgesi[]> {
  let out = ilk, sayac = 0;
  for (const o of yenidenOkunacaklar(ilk)) {
    if (sayac >= 60 || !out.includes(o) || atla.has(o)) continue;
    sayac++;
    const [x0, y0, w0, h0] = yenidenOkumaBolgesi(o), x = Math.max(0, x0), y = Math.max(0, y0);
    const b = [x, y, Math.min(P.w - x, w0 - (x - x0)), Math.min(P.h - y, h0 - (y - y0))];
    if (b[2]! < 8 || b[3]! < 8) continue;
    // Büyük yazı yüksek çarpanla OCR'ın en iyi okuduğu boydan çok büyür ("6 ±0.3" iki katta "6403" okunur): önce yazı boyu ~48 piksel olacak
    // çarpan, okunmazsa genel çarpan denenir.
    const fler = [...new Set([Math.max(0.5, Math.min(4, 48 / o.h)), f].map((k) => Math.round(k * 4) / 4))];
    let yeni: MetinOgesi | null = null;
    for (const k of fler) {
      const R = await pdfBolge(pdf, n, P.scale, b, k);
      const it = await oku(R.img, { rotate: Math.abs(o.a) > 0.05 });
      for (const q of it) { q.x = b[0]! + q.x / R.f; q.y = b[1]! + q.y / R.f; q.w /= R.f; q.h /= R.f; }
      yeni = satirBirlestir(it, o);
      if (yeni) break;
    }
    // Yeniden okuma ilkinden kötü çıkabilir (dikey "19.9" ve "+0.1" ilk okumada ayrı ama doğru sözcüklerdi): o zaman ilk okumanın satırı.
    yeni ??= satirBirlestir(out, o);
    if (yeni) out = satirlaDegistir(out, { ...yeni, conf: yeni.conf ?? 0 });
  }
  return out;
}
