import { describe, expect, it } from 'vitest';
import type { HazirlikCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hazirlikOzeti, hazirlikSatirlari } from './HazirlikListesi.tsx';

// 2146-1 a: Üretim Terminali hazırlık listesinde uyaran madde (rota, malzeme, takım ömrü, makine) eksikken iş başlar; çip kırmızı
// "eksik" demez, sarı "uyarı" der. Durduran madde eksikse çip eksik sayar. Veriler uydurmadır.
const cevap = (cnc: 'eksik' | 'tamam', makine: 'eksik' | 'tamam'): HazirlikCevabi => ({
  maddeler: [
    { madde: 'cnc', durum: cnc, muafTutulur: true, isEmriDuzeyi: true },
    { madde: 'cizim', durum: 'gerekmez', muafTutulur: false, isEmriDuzeyi: false },
    { madde: 'malzeme', durum: 'tamam', muafTutulur: false, isEmriDuzeyi: true },
    { madde: 'makine', durum: makine, muafTutulur: false, isEmriDuzeyi: true },
  ],
  muafiyetler: [],
  isEmirleri: [
    { isEmriId: 90, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: cnc }, { madde: 'malzeme', durum: 'tamam' }, { madde: 'makine', durum: makine }] },
  ],
});

describe('Üretim Terminali hazırlık listesi, uyaran maddeler (2146-1 a)', () => {
  it('yalnız uyaran madde eksikse çip uyarı der, eksik saymaz; satır eksikten sonra, tamamdan önce gelir', () => {
    const l = hazirlikSatirlari(cevap('tamam', 'eksik'), 90);
    expect(hazirlikOzeti(l)).toEqual({ ton: 'uyari', simge: 'alert', metin: 'Hazır · 1 uyarı', eksik: 0 });
    expect(l.map((x) => [x.madde, x.hal, x.uyarir])).toEqual([
      ['makine', 'eksik', true], ['cnc', 'tamam', false], ['malzeme', 'tamam', true], ['cizim', 'gerekmez', false],
    ]);
  });

  it('durduran madde eksikse çip eksik sayar; uyarı ondan sonra gelir', () => {
    const l = hazirlikSatirlari(cevap('eksik', 'eksik'), 90);
    expect(hazirlikOzeti(l)).toEqual({ ton: 'hata', simge: 'x', metin: 'Hazırlık · 1 eksik', eksik: 1 });
    expect(l.slice(0, 2).map((x) => x.madde)).toEqual(['cnc', 'makine']);
  });

  it('4960: etki cevaptan okunur; iş emri hücresindeki etki (elle "hazır değil") madde satırındakinin önündedir', () => {
    const c = cevap('eksik', 'eksik');
    const etkili = (madde: 'gec' | 'sor' | 'durdur', hucre?: 'durdur') => hazirlikSatirlari({
      ...c, maddeler: c.maddeler.map((m) => (m.madde === 'cnc' ? { ...m, etki: madde } : m)),
      isEmirleri: c.isEmirleri.map((i) => ({ ...i, maddeler: i.maddeler.map((m) => (m.madde === 'cnc' && hucre ? { ...m, etki: hucre } : m)) })),
    }, 90).find((x) => x.madde === 'cnc')!;
    expect([etkili('gec'), etkili('sor'), etkili('durdur'), etkili('gec', 'durdur')].map((x) => [x.etki, x.uyarir])).toEqual([['gec', true], ['sor', true], ['durdur', false], ['durdur', false]]);
    expect(hazirlikSatirlari({ ...c, maddeler: c.maddeler.map((m) => ({ ...m, etki: 'gec' as const })) }, 90).filter((x) => x.hal === 'eksik').map((x) => [x.madde, x.terminalde])).toEqual([['cnc', true], ['makine', false]]);
  });

  it('4960: emir geneli madde iş emrinin kendi hâliyle okunur; başka iş emrindeki elle "hazır değil" bu işi durdurmaz', () => {
    const c = cevap('tamam', 'tamam');
    const v = { ...c, maddeler: [{ madde: 'cizim' as const, durum: 'eksik' as const, muafTutulur: false, isEmriDuzeyi: false, etki: 'durdur' as const }],
      isEmirleri: [90, 91].map((isEmriId) => ({ isEmriId, opNo: isEmriId, ad: 'Deneme', bitti: false, maddeler: [],
        emirMaddeleri: [{ madde: 'cizim' as const, durum: isEmriId === 90 ? 'eksik' as const : 'tamam' as const, etki: 'durdur' as const }] })) };
    expect([90, 91, null].map((i) => hazirlikSatirlari(v, i)[0]!.hal)).toEqual(['eksik', 'tamam', 'eksik']);
  });

  it('hepsi tamamsa çip hazır der', () => {
    expect(hazirlikOzeti(hazirlikSatirlari(cevap('tamam', 'tamam'), 90)).metin).toBe('Hazır');
  });
});
