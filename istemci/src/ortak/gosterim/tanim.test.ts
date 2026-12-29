import { describe, expect, it } from 'vitest';
import { bolumSuresi, dakikaSaniye, gorunenGosterimler, gosterimleriTopla, tumGosterimler, type Adim, type GosterimTanimi } from './tanim.ts';

const tanim = (ek: Partial<GosterimTanimi> = {}): GosterimTanimi => ({
  ad: 'ornek', yol: '/stok', islemler: ['stok.istek'], baslik: 'Örnek', bitis: 'Bitti.', gercekUyari: [], hazir: [{ pencere: 0 }],
  bolumler: [{ baslik: 'Bir', adimlar: [{ metin: 'Bakın.', hedef: { secici: 'main' } }], son: [{ pencere: 0 }] }], ...ek,
});
const SAYFALAR = [{ yol: '/stok' }, { yol: '/kalite' }];

describe('gösterim listesi', () => {
  it('kişi sayfayı görmüyorsa ya da işlemi yapamıyorsa gösterim listede yoktur', () => {
    const liste = [tanim()];
    expect(gorunenGosterimler(liste, [{ yol: '/stok' }], ['stok.istek'])).toHaveLength(1);
    expect(gorunenGosterimler(liste, [{ yol: '/kalite' }], ['stok.istek'])).toEqual([]);
    expect(gorunenGosterimler(liste, [{ yol: '/stok' }], ['stok.transfer'])).toEqual([]);
  });

  it('açık sayfanın gösterimi başa gelir', () => {
    const liste = [tanim({ ad: 'kalite', yol: '/kalite', islemler: [] }), tanim({ islemler: [] })];
    const adlar = (yol?: string) => gorunenGosterimler(liste, SAYFALAR, [], yol).map((g) => g.ad);
    expect(adlar()).toEqual(['kalite', 'ornek']);
    expect(adlar('/stok/raflar')).toEqual(['ornek', 'kalite']);
    expect(adlar('/stoklar')).toEqual(['kalite', 'ornek']);
  });

  it('bozuk modül dosyası sessizce atlanmaz', () => {
    expect(() => gosterimleriTopla({ 'a/izle.ts': {} }, SAYFALAR)).toThrow(/gosterimler/);
    expect(() => gosterimleriTopla({ 'a/izle.ts': { gosterimler: [tanim({ yol: '/yok' })] } }, SAYFALAR)).toThrow(/sayfa değil/);
    expect(() => gosterimleriTopla({ 'a/izle.ts': { gosterimler: [tanim()] }, 'b/izle.ts': { gosterimler: [tanim()] } }, SAYFALAR)).toThrow(/Aynı adla/);
  });

  it('bölüm süresi yazıyla ve dokunuşla uzar', () => {
    const b = (adimlar: readonly [Adim, ...Adim[]]) => bolumSuresi({ baslik: 'x', adimlar, son: [{ pencere: 0 }] });
    const oku = { metin: 'Bakın.', hedef: { secici: 'main' } };
    expect(b([{ ...oku, metin: 'a'.repeat(120) }])).toBeGreaterThan(b([oku]));
    expect(b([{ ...oku, eylem: 'dokun', kez: 3, sonuc: [{ pencere: 0 }] }])).toBeGreaterThan(b([{ ...oku, eylem: 'dokun', sonuc: [{ pencere: 0 }] }]));
    expect(dakikaSaniye(125_400)).toBe('2:05');
  });
});

// Metin ile dokunulan düğme aynı adı söyler: düğmenin adı değişince ekran testi, metin değişince bu test durur.
describe.each(tumGosterimler.map((g) => [g.ad, g] as const))('%s', (_ad, g) => {
  const adimlar = g.bolumler.flatMap((b) => [...b.adimlar]);

  it('dokunulan düğmenin adı metinde geçer', () => {
    for (const a of adimlar) {
      if (a.eylem === 'yaz' || a.eylem === 'sec') { expect(a.metin.replaceAll('\u00a0', ' ')).toContain(a.deger); continue; }
      // Eklenen dosyanın biçimi ve düğmenin dar ekranda içinde durduğu menü de söylenir.
      if (a.eylem === 'dosya') expect(a.metin).toContain(a.deger.replace(/^.*\./, '').toUpperCase());
      if (a.eylem === 'dokun') for (const ek of [a.yoksa, a.ardindan]) if (ek !== undefined) expect(a.metin).toContain(ek.dugme);
      if (a.eylem === undefined || !('dugme' in a.hedef)) continue;
      // Rakam tuşları tek tek söylenmez, yazılacak sayı söylenir.
      const tuslar = [a.hedef.dugme, ...('sonraki' in a ? a.sonraki ?? [] : [])];
      const sayi = tuslar.filter((t) => /^\d$/.test(t)).join('');
      for (const soz of [...tuslar.filter((t) => !/^\d$/.test(t)), ...(sayi === '' ? [] : [sayi])]) expect(a.metin).toContain(soz);
    }
  });

  it('cümleler kısadır, bir adım tek iş anlatır', () => {
    for (const a of adimlar) expect(a.metin.length, a.metin).toBeLessThanOrEqual(90);
    expect(g.bolumler.length).toBeLessThanOrEqual(5);
  });
});
