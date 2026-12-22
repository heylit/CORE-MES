import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { imzaYolu, toplamDeger, type ImzaGorevlisi } from '#paylasilan/imza-yetkisi-hesap.ts';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { matrisPdfi, rolPdfi, yolPdfi, type ImzaPdfi } from './cikti.ts';
import { imzaPdfiCiz } from './pdf-ciz.ts';

// İşler ve tutarlar uydurmadır. Yerleşik yazı tipi ölçülür (test dosya okumaz); onda olmayan Türkçe harf "?" basılır.
const h = (rol: ImzaHucresi['rol'], ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (id: number, ad: string, hucreler: ImzaHucresi[], ek: Partial<ImzaIsi> = {}): ImzaIsi => ({
  id, bolum: 'ORN A', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, oncekiIsId: null, hucreler, ...ek,
});
const TUTARLI = is(1, 'ORN tutar', [
  h('birim-sefi', { eylem: 'hazirlar' }), h('birim-muduru', { ustSinir: '3000.00', vekil: 'birim-sefi' }), h('genel-mudur-yardimcisi', { ustSinir: '9000.00', vekil: 'genel-mudur' }), h('yonetim-kurulu'),
], { ciftImzaEsigi: '6000.00', gorus: 'ORN Danisman' });
const revizyon = (isler: ImzaIsi[], ek: Partial<ImzaRevizyonu> = {}): ImzaRevizyonu => ({
  id: 1, no: 3, belgeNo: 'ORN-BLG-1', belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: null, yururluk: null, degisiklikNotu: null, yayimZamani: null, surum: 1, kurallar: ['ORN kural bir'], isler, ...ek,
});
const kaynak = (isler: ImzaIsi[], bekliyor = false) => ({ r: revizyon(isler), bekliyor });
const basilan = (m: string) => m.replace(/[^\u0020-\u00ff]/g, '?').replace(/[ğışĞİŞ]/g, '?');

// PDF içerik akışındaki yazılar, çizildikleri sırayla; sayfa sayfa.
async function yazilar(m: ImzaPdfi): Promise<string[][]> {
  const pdf = await PDFDocument.load(await imzaPdfiCiz(m, 'yerlesik'));
  return pdf.getPages().map((s) => {
    const c = s.node.Contents();
    const akislar = c instanceof PDFArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
    const metin = akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('');
    return [...metin.matchAll(/<([0-9A-F]+)> Tj/gi)].map((x) => String.fromCharCode(...(x[1]?.match(/../g) ?? []).map((b) => parseInt(b, 16))));
  });
}

describe('İmza yetkileri PDF (4674 T27, T28)', () => {
  it('T27: imza yolu, hesabın bulduğu imzalayanları sırayla basar; tam sınırda tek, bir kuruş üstünde iki imza', async () => {
    for (const [deger, kimler] of [[600000n, ['Genel Müdür Yard?mc?s?']], [600001n, ['Genel Müdür Yard?mc?s?', 'Finans Müdürü']], [900001n, ['Yönetim Kurulu', 'Finans Müdürü']]] as const) {
      const yol = imzaYolu(TUTARLI, { deger });
      const y = (await yazilar(yolPdfi(kaynak([TUTARLI]), TUTARLI, 'ORN alt', yol, deger))).flat();
      const imzaci = (m: string, i: number) => (/^(\d\. imza|\?mza$)/.test(m) ? [y[i + 1]] : []);
      expect(y.flatMap(imzaci), String(deger)).toEqual(kimler);
      expect(y).toEqual(expect.arrayContaining(['ORN tutar', 'ORN alt', 'ORN Danisman', 'ORN-BLG-1', '1. ORN kural bir'].map(basilan)));
    }
  });

  it('T27: yerinde olmayanın vekili ve üst role gidiş nedeni kağıtta da yazar', async () => {
    const yok = new Set<ImzaGorevlisi>(['birim-muduru', 'birim-sefi']);
    const deger = toplamDeger(100000n, 100000n)!;
    const yol = imzaYolu(TUTARLI, { deger, yerindeDegil: yok });
    const y = (await yazilar(yolPdfi(kaynak([TUTARLI]), TUTARLI, '', yol, deger))).flat().join(' ');
    expect(yol.notlar).toHaveLength(1);
    expect(y).toContain(basilan(yol.notlar[0]!));
    expect(y).toContain(basilan('3 bin TL aşılırsa Genel Müdür Yardımcısı imzalar.'));
  });

  it('T27: rol kartı asıl, ikinci imza ve vekillikleri; bütün tablo her işi, hücreyi ve eşik üstünü basar', async () => {
    const rol = (await yazilar(rolPdfi(kaynak([TUTARLI]), 'finans-muduru')!)).flat();
    expect(rol).toEqual(expect.arrayContaining([basilan('Yetki Kartı: Finans Müdürü'), basilan('İkinci imzayı atar (1)'), 'ORN tutar', '6 bin TL üstü']));
    const tablo = (await yazilar(matrisPdfi(kaynak([TUTARLI]))!)).flat().join(' ');
    expect(tablo).toContain(basilan('Renksiz hücrede yazan rol yalnız hazırlar ya da görüş verir, onaylamaz.'));
    expect(tablo).toContain(basilan('Boş hücre: yetkisi yok.'));
    const isler = Array.from({ length: 40 }, (_, i) => ({ ...TUTARLI, id: i + 1, ad: `ORN no ${String(i + 1)}`, bolum: i < 20 ? 'ORN A' : 'ORN B' }));
    const sayfalar = await yazilar(matrisPdfi(kaynak(isler))!);
    const hepsi = sayfalar.flat();
    expect(sayfalar.length).toBeGreaterThan(2);
    for (const i of isler) expect(hepsi.filter((m) => m === i.ad), i.ad).toHaveLength(1);
    expect(hepsi.filter((m) => m === "9 bin TL'ye kadar")).toHaveLength(40);
    expect(hepsi.filter((m) => m === '9 bin TL üstü')).toHaveLength(40);
    sayfalar.forEach((s, i) => { expect(s.at(-1)).toBe(`${String(i + 1)} / ${String(sayfalar.length)}`); });
    // Devam sayfası hangi bölümde olduğunu yazar.
    expect(sayfalar[1]).toContain('ORN A (devam)');
  });

  it('T28: iş yoksa tablo, yetkisi yoksa kart basılmaz; yürürlükte olmayan revizyon her sayfada bunu yazar, yürürlükteki yazmaz', async () => {
    expect(matrisPdfi(kaynak([]))).toBeNull();
    expect(rolPdfi(kaynak([is(2, 'ORN', [h('genel-mudur')])]), 'birim-sefi')).toBeNull();
    const isler = Array.from({ length: 30 }, (_, i) => ({ ...TUTARLI, id: i + 1, ad: `ORN no ${String(i + 1)}` }));
    const damga = basilan('YÜRÜRLÜKTE DEĞİL');
    for (const bekliyor of [true, false]) {
      const s = await yazilar(matrisPdfi(kaynak(isler, bekliyor))!);
      expect(s.map((y) => y.includes(damga)), String(bekliyor)).toEqual(s.map(() => bekliyor));
      expect(s.map((y) => y.some((m) => m.includes(basilan('Yürürlükte değildir')))), String(bekliyor)).toEqual(s.map(() => bekliyor));
    }
  });
});
