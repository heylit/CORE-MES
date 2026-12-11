import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AdimPanosu } from './AdimPanosu.tsx';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { adimAqlsi, aqlYazisi, modelKur, type KokpitAqlsi, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';

afterEach(() => { cleanup(); });

// 4367 D3: AQL kurallı kalite adımında Kokpit numuneyi ve sıkılığı gösterir; plan süresi numune başınadır (D2). Veriler uydurmadır.
const is = (id: string, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: 'E', ad: 'Boyutsal muayene', m: 'T1', S: 8, C: 13, basladi: false, fason: false, kilitli: false, sira: 1, ...ek });
const emir = (aql?: KokpitAqlsi): KokpitEmri => ({
  id: 'E', no: 'ORN-E', urun: 'Deneme', adet: 500, termin: null, bitis: null, durum: 'iyi', gecikme: null,
  adimlar: [{ id: 'E.10', ad: 'Torna', adaylar: ['T1'] }, { id: 'E.20', ad: 'Boyutsal muayene', adaylar: ['T1'], ...(aql ? { aql } : {}) }],
});
const model = (x: KokpitIsi, e: KokpitEmri): KokpitModeli => ({
  simdi: 0, tezgahlar: [{ id: 'T1', kod: 'ORN-T1', ad: '', fason: false }], isler: { [x.id]: x }, emirler: [e], bas: 0, son: 336, acik: {}, durus: {},
});
const zaman = (t: number): string => `01.01 ${String(Math.floor(t)).padStart(2, '0')}:00`;
const NORMAL: KokpitAqlsi = { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0' };
const SIKI: KokpitAqlsi = { ...NORMAL, n: 80, siddet: 'Sıkılaştırılmış' };
const ciz = (kip: 'kart' | 'kenar', aql: KokpitAqlsi | undefined, x = is('E.20')) => {
  const e = emir(aql);
  render(<AdimPanosu kip={kip} m={model(x, e)} e={e} x={x} zaman={zaman} />);
  return document.querySelector<HTMLElement>('.tc-pyq-pano')!;
};

describe('Kokpit: kalite adımının AQL numunesi (4367 D3)', () => {
  it('kartta zaman satırında kısa yazı ve ayrı numune satırı (şerit ve dar ekran CSS seçer); normalde sıkı işareti yok', () => {
    const p = ciz('kart', NORMAL);
    expect(p.querySelector('[data-pano-aql-ici]')?.textContent).toBe(' · AQL 50 numune');
    expect(p.querySelector('[data-pano="aql-kart"]')?.textContent).toBe('AQL 50/500 numune');
    expect(p.querySelector('[data-pano-aql="siki"]')).toBeNull();
  });

  it('sıkılaştırılmışta sayı ve sıkılık uyarı tonunda (data-pano-aql="siki")', () => {
    const p = ciz('kart', SIKI);
    expect(p.querySelector('[data-pano-aql-ici]')?.textContent).toBe(' · AQL 80 numune (sıkı)');
    expect(p.querySelector('[data-pano="aql-kart"] [data-pano-aql="siki"]')?.textContent).toBe('AQL 80/500 numune · sıkılaştırılmış');
  });

  it('ayrıntıda Muayene satırı: kural, seviye ve plan süresinin numuneden sayıldığı', () => {
    const p = ciz('kenar', SIKI);
    const satir = p.querySelector<HTMLElement>('[data-pano="aql"]')!;
    expect(satir.querySelector('dt')?.textContent).toBe('Muayene');
    expect(satir.textContent).toContain('AQL 80/500 numune · sıkılaştırılmış');
    expect(satir.textContent).toContain('majör 1,0 · seviye II: plan süresi 500 adet yerine 80 numune üzerinden');
  });

  it('bölünmüş adımın payı adımın numunesini gösterir; kuralsız adımda AQL satırı yok', () => {
    expect(ciz('kart', NORMAL, is('E.20~2', { adim: 'E.20', pay: { no: 2, adet: 250 } as KokpitIsi['pay'] })).querySelector('[data-pano="aql-kart"]')?.textContent).toBe('AQL 50/500 numune');
    cleanup();
    const p = ciz('kenar', undefined);
    expect([p.querySelector('[data-pano="aql"]'), p.querySelector('[data-pano-aql-ici]')]).toEqual([null, null]);
  });

  it('modelin okuması: D.opNumune adımın kimliğiyle; bozuk sayı ya da yok null; durdurulmuşta %100 yazısı', () => {
    const D = { opNumune: { 'E.20': { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0', kr: '%100' }, 'E.30': { n: '5', N: 500 }, 'E.40': { n: 5, N: 0 } } };
    expect(adimAqlsi(D, 'E.20')).toEqual(NORMAL);
    expect([adimAqlsi(D, 'E.30'), adimAqlsi(D, 'E.40'), adimAqlsi(D, 'E.10'), adimAqlsi({}, 'E.20'), adimAqlsi({ opNumune: null }, 'E.20')]).toEqual([null, null, null, null, null]);
    expect(aqlYazisi({ ...NORMAL, n: 500, siddet: 'Durduruldu' })).toEqual({ normal: false, kisa: 'AQL 500 numune (%100, durduruldu)', kart: 'AQL 500/500 numune · %100 muayene, durduruldu' });
  });

  it('modelKur: D.opNumune olan adımın modeli aql taşır, kuralsız adım taşımaz', () => {
    const kur = (c: ReturnType<typeof ornekCalisma>) => {
      const p = planOku(c);
      return modelKur(c, p, derle(girdiKur(c, plandanBitenler(c, p))), (id) => id);
    };
    const c = ornekCalisma();
    const adimlar = kur(c).emirler.flatMap((e) => e.adimlar);
    const hedef = adimlar[1]!.id;
    expect(adimlar.some((a) => a.aql !== undefined)).toBe(false);
    const ile = kur({ ...c, D: { ...c.D, opNumune: { [hedef]: { n: 50, N: 500, siddet: 'Normal', seviye: 'II', mj: '1.0' } } } });
    const aqllilar = ile.emirler.flatMap((e) => e.adimlar).filter((a) => a.aql !== undefined);
    expect(aqllilar.map((a) => [a.id, a.aql])).toEqual([[hedef, NORMAL]]);
  });

  it('müşterinin AQL kuralından gelen numune (D.opNumune kaynak "musteri") Ayrıntı\'da müşteri kuralı yazar (4367 D5)', () => {
    const musteri = adimAqlsi({ opNumune: { 'E.20': { n: 80, N: 500, siddet: 'Normal', seviye: 'II', mj: '0.65', kaynak: 'musteri' } } }, 'E.20');
    expect(musteri).toEqual({ n: 80, N: 500, siddet: 'Normal', seviye: 'II', mj: '0.65', musteri: true });
    expect(adimAqlsi({ opNumune: { 'E.20': { n: 80, N: 500, kaynak: 'op' } } }, 'E.20')?.musteri).toBeUndefined();
    const satir = ciz('kenar', musteri!).querySelector<HTMLElement>('[data-pano="aql"]')!;
    expect(satir.textContent).toContain("Müşterinin AQL kuralı · majör 0,65 · seviye II: plan süresi 500 adet yerine 80 numune üzerinden");
  });
});
