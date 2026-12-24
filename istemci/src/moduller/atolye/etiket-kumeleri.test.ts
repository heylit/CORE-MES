import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { etiketOnceligi, etiketYeri, iceriCek, istasyonKumeleri, kumeBoyutu, kumeEtiketi, kumeMetni, kumeSirala, kumele } from './etiket-kumeleri.ts';
import type { Dikdortgen, KumeAdayi, KumeUyesi } from './etiket-kumeleri.ts';

interface Oge { ad: string; x: number; en: number }
const oge = (ad: string, x: number, en = 40): Oge => ({ ad, x, en });
// Ortak etiket iki adın toplam genişliğindedir ve ilk üyenin yerinde durur.
const kutu = (uyeler: readonly Oge[]) => {
  const x = uyeler[0]?.x ?? 0;
  const en = uyeler.slice(0, 2).reduce((t, u) => t + u.en, 0);
  return { x0: x - en / 2, x1: x + en / 2, y0: 0, y1: 20 };
};
const kumeler = (...ogeler: Oge[]) => kumele(ogeler, kutu).map((k) => k.map((o) => o.ad));

const uye = (kod: string, durum: KumeUyesi['durum'] = 'sirada', metin = 'Boş'): KumeUyesi => ({ anahtar: `istasyon:${kod}`, kod, durum, metin });

describe('ATL-47 binişen istasyon etiketleri', () => {
  it('binişmeyen etiketler ayrı kalır, kenarı değen binişmiş sayılmaz', () => {
    expect(kumeler(oge('A', 0), oge('B', 40), oge('C', 200))).toEqual([['A'], ['B'], ['C']]);
  });

  it('binişen iki etiket tek kümedir, öbürü yalnız kalır', () => {
    expect(kumeler(oge('A', 0), oge('B', 30), oge('C', 200))).toEqual([['A', 'B'], ['C']]);
  });

  it('birleşince genişleyen etiketin bindiği üçüncü ad da katılır, hiçbiri kaybolmaz', () => {
    // C tek başına A ya da B ile binişmez; "A · B" etiketi genişleyince biner.
    expect(kumeler(oge('A', 0), oge('B', 30), oge('C', -50, 30))).toEqual([['A', 'B', 'C']]);
  });

  it('sonra büyüyen küme önceki yalnız etikete binerse o da katılır', () => {
    expect(kumeler(oge('A', 0, 30), oge('B', 50), oge('C', 80))).toEqual([['A', 'B', 'C']]);
  });

  it('iki ad tam yazılır, fazlası sayıyla', () => {
    expect(kumeMetni(['A'])).toBe('A');
    expect(kumeMetni(['A', 'B'])).toBe('A · B');
    expect(kumeMetni(['A', 'B', 'C'])).toBe('A · B +1');
    expect(kumeMetni(['A', 'B', 'C', 'D', 'E'])).toBe('A · B +3');
  });

  it('tek üye kendi ölçüsünde, küme en geniş iki kısa adın ölçüsündedir; üye sırası ölçüyü değiştirmez', () => {
    const b = (tek: number, kisa: number) => ({ tek: { g: tek, y: 20 }, kisa: { g: kisa, y: 18 } });
    expect(kumeBoyutu([b(90, 40)])).toEqual({ g: 90, y: 20 });
    const uyeler = [b(90, 40), b(100, 60), b(80, 50)];
    expect(kumeBoyutu(uyeler)).toEqual({ g: 110, y: 18 });
    expect(kumeBoyutu([...uyeler].reverse())).toEqual({ g: 110, y: 18 });
  });

  it('seçili, sonra duran, sonra duraklayan önce gelir; kalanı kod sırasındadır', () => {
    const uyeler = [uye('T-10'), uye('T-2'), uye('T-5', 'durakli'), uye('T-7', 'durdu'), uye('T-9', 'calisiyor')];
    expect(kumeSirala(uyeler, 'istasyon:T-10').map((u) => u.kod)).toEqual(['T-10', 'T-7', 'T-5', 'T-2', 'T-9']);
    expect(kumeSirala(uyeler, null).map((u) => u.kod)).toEqual(['T-7', 'T-5', 'T-2', 'T-9', 'T-10']);
  });
});

describe('ATL-47 etiketlerin ekrandaki yeri', () => {
  const aday = (anahtar: string, x: number, y = 100, uzakta = true): KumeAdayi => ({ anahtar, x, y, uzakta, uzun: { g: 120, y: 20 }, kisa: { g: 60, y: 20 } });
  const adlar = (g: KumeAdayi[][]) => g.map((k) => k.map((u) => u.anahtar));

  it('gruplar geliş sırasına bağlı değildir: seçili istasyonun öne alınması grupları değiştirmez', () => {
    // A ile B, C ile D binişir; B önce gelseydi C'yi de çekerdi.
    const hepsi = [aday('A', 200), aday('B', 250, 98), aday('C', 340, 96), aday('D', 390, 94)];
    const beklenen = adlar(istasyonKumeleri(hepsi, 1000));
    for (const secili of ['A', 'B', 'C', 'D']) {
      const sirali = [...hepsi].sort((a, b) => Number(b.anahtar === secili) - Number(a.anahtar === secili));
      expect(adlar(istasyonKumeleri(sirali, 1000)), secili).toEqual(beklenen);
    }
  });

  it('uzakta kısa, yakında uzun biçimin ölçüsü kullanılır: seçilinin uzun etiketi uzakta komşuyu çekmez', () => {
    expect(adlar(istasyonKumeleri([aday('A', 100), aday('B', 180)], 1000))).toEqual([['A'], ['B']]);
    expect(adlar(istasyonKumeleri([aday('A', 100, 100, false), aday('B', 180, 100, false)], 1000))).toEqual([['A', 'B']]);
  });

  it('küme sahnenin kenarında içeri çekilir, sığmayan ad soldan başlar', () => {
    expect([iceriCek(10, 100, 360), iceriCek(180, 100, 360), iceriCek(355, 100, 360), iceriCek(355, 400, 360)]).toEqual([50, 180, 310, 200]);
    // Kenarda içeri çekilen küme, oradaki komşuya binerse komşu da katılır.
    expect(adlar(istasyonKumeleri([aday('A', 0), aday('B', 10), aday('C', 120)], 1000))).toEqual([['A', 'B', 'C']]);
  });

  it('istasyon ve seçili ad çakışınca yukarı kayar ve hiç gizlenmez; bölüm adı kayar, raf ve geçiş adı gizlenir', () => {
    const e = { x: 100, y: 100, g: 60, h: 20 };
    const k = (y1: number): Dikdortgen => ({ x0: 80, x1: 120, y0: y1 - 20, y1 });
    const istasyon = etiketOnceligi('istasyon', false);
    expect(etiketOnceligi('makine', false)).toBe(istasyon);
    expect(etiketYeri(e, [], istasyon)).toEqual({ alt: 100, gizle: false });
    for (const o of [istasyon, etiketOnceligi('raf', true), etiketOnceligi('bolum', false)]) expect(etiketYeri(e, [k(105)], o)).toEqual({ alt: 83, gizle: false });
    for (const tur of ['raf', 'gecis']) expect(etiketYeri(e, [k(105)], etiketOnceligi(tur, false))).toEqual({ alt: 100, gizle: true });
    const dolu = [105, 83, 61, 39, 17].map(k);
    expect(etiketYeri(e, dolu, istasyon).gizle).toBe(false);
    expect(etiketYeri(e, dolu, etiketOnceligi('raf', true)).gizle).toBe(false);
    expect(etiketYeri(e, dolu, etiketOnceligi('bolum', false)).gizle).toBe(true);
    // Açık liste yerinden oynamaz.
    expect(etiketYeri(e, [k(105)], istasyon, true)).toEqual({ alt: 100, gizle: false });
  });
});

describe('ATL-47 ortak etiket', () => {
  const sec = vi.fn();
  const degisti = vi.fn();
  let etiket: ReturnType<typeof kumeEtiketi>;
  const dugmeler = () => [...etiket.el.querySelectorAll('button')];

  beforeEach(() => {
    etiket = kumeEtiketi({ sec, degisti });
    document.body.append(etiket.el);
  });
  afterEach(() => { etiket.el.remove(); vi.clearAllMocks(); });

  it('iki istasyonda iki ad da yazılır, her ad kendi istasyonunu seçer ve kendi durumunu taşır', () => {
    etiket.yaz([uye('A', 'durdu'), uye('B', 'calisiyor')], null);
    expect(dugmeler().map((d) => [d.textContent, d.dataset.durum])).toEqual([['A', 'durdu'], ['B', 'calisiyor']]);
    dugmeler()[1]?.click();
    expect(sec).toHaveBeenCalledExactlyOnceWith('istasyon:B');
  });

  it('üç ve daha çok istasyonda iki ad ve kalan sayısı; dokununca hepsi durumuyla açılır, seçince kapanır', () => {
    etiket.yaz([uye('A'), uye('B'), uye('C', 'calisiyor', '3/10'), uye('D')], null);
    expect(dugmeler().map((d) => d.textContent)).toEqual(['AB+2']);
    dugmeler()[0]?.click();
    expect(etiket.acik()).toBe(true);
    expect(sec).not.toHaveBeenCalled();
    expect(degisti).toHaveBeenCalledTimes(1);
    expect(dugmeler().map((d) => d.textContent)).toEqual(['ABoş', 'BBoş', 'C3/10', 'DBoş']);
    dugmeler()[2]?.click();
    expect(sec).toHaveBeenCalledExactlyOnceWith('istasyon:C');
    expect(etiket.acik()).toBe(false);
    expect(dugmeler()).toHaveLength(1);
  });

  it('açık listede sayaç ilerleyince düğme değişmez, yalnız yazısı değişir', () => {
    etiket.yaz([uye('A'), uye('B'), uye('C', 'calisiyor', '3/10')], null);
    dugmeler()[0]?.click();
    const once = dugmeler()[2];
    etiket.yaz([uye('A'), uye('B'), uye('C', 'calisiyor', '4/10')], null);
    expect(dugmeler()[2]).toBe(once);
    expect(once?.textContent).toBe('C4/10');
  });

  it('Escape listeyi kapatır, odak etikette kalır; ekran okuyucuya bütün adlar okunur', () => {
    etiket.yaz([uye('A'), uye('B'), uye('C')], null);
    expect(etiket.el.getAttribute('aria-label')).toBe('Üst üste 3 istasyon: A, B, C');
    dugmeler()[0]?.click();
    dugmeler()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(etiket.acik()).toBe(false);
    expect(document.activeElement).toBe(dugmeler()[0]);
  });
});
