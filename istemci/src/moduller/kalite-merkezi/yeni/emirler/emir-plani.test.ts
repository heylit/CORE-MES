import { describe, expect, it } from 'vitest';
import type { KmBalon, KmNumuneKurali, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { baslangicKurallari, hedefYazisi, ilkParcaKalkar, kaydetEngeli, planDegisti, planKilitYazisi, resimdeOlmayan, secilebilirOlculer } from './emir-plani.ts';
import { ornekAdim } from './emir-ornek.ts';

const ILK: KmNumuneKurali = { kimlik: 'i', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true };
const HER: KmNumuneKurali = { kimlik: 'h', ne: 'her', n: 5, kim: ['operator'], balonlar: [2] };
const AQL = { seviye: 'S-3', kr: '%100', mj: '4.0', mn: '6.5' } as const;
const emirde = (kurallar: KmNumuneKurali[] | null) => ({ emir: { kurallar, surum: 2, kisi: 'Deneme', zaman: '2026-12-04T06:40:00.000Z' }, parca: { kurallar: [ILK], surum: 4 } });
const PARCADA = { emir: null, parca: { kurallar: [ILK], surum: 4 } };

describe('5682 emrin numune planı düzenleyicisi', () => {
  it('geçerli planla açılır: emrinki, yoksa ya da bırakılmışsa parçanınki; kalite adımında uygulanan lot kuralı gelir', () => {
    const uretim = ornekAdim(), kalite = ornekAdim({ tur: 'kalite', plan: { kaynak: 'genel', kurallar: [], aql: AQL, siddet: 'Normal', tabanGecti: false } });
    expect(baslangicKurallari(uretim, emirde([HER]))).toEqual([HER]);
    expect(baslangicKurallari(uretim, emirde(null))).toEqual([ILK]);
    expect(baslangicKurallari(uretim, { emir: null, parca: null })).toEqual([]);
    expect(baslangicKurallari(kalite, PARCADA).map((k) => [k.ne, k.aql ?? null])).toEqual([['ilk', null], ['aql', AQL]]);
  });

  it('değişiklik yazılacağı planla karşılaştırılır: emrin planı olduğu gibi parçaya da yazılabilir', () => {
    expect([planDegisti('emir', [ILK], [ILK], PARCADA), planDegisti('emir', [HER], [ILK], PARCADA)]).toEqual([false, true]);
    expect([planDegisti('parca', [HER], [HER], emirde([HER])), planDegisti('parca', [ILK], [ILK], PARCADA)]).toEqual([true, false]);
  });

  it('ilk parça onayı kalkacaksa sorulur; zaten öyle olan emirde yeniden sorulmaz; kalite adımında sorulmaz', () => {
    expect(ilkParcaKalkar('emir', 'uretim', [HER], PARCADA)).toBe(true);
    expect(ilkParcaKalkar('emir', 'uretim', [ILK, HER], PARCADA)).toBe(false);
    expect(ilkParcaKalkar('emir', 'uretim', [], emirde([HER]))).toBe(false);
    expect(ilkParcaKalkar('emir', 'uretim', [HER], emirde([ILK]))).toBe(true);
    expect([ilkParcaKalkar('parca', 'uretim', [HER], PARCADA), ilkParcaKalkar('parca', 'uretim', [], PARCADA)], 'parçada kapısız plan rotaya bırakır').toEqual([false, true]);
    expect(ilkParcaKalkar('emir', 'kalite', [], PARCADA)).toBe(false);
  });

  it('operasyonun ölçüleri ve kuralda adı geçenler seçilir; resimden kalkan numara kaydı durdurur', () => {
    const balon = (id: number, no: number, ek: Partial<KmBalon> = {}) => ({ id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', kritik: false, ...ek }) as KmBalon;
    const resim = (aktif: boolean, balonlar: KmBalon[]) => ({ aktif, balonlar }) as KmResim;
    const veri = { resimler: [resim(true, [balon(101, 1, { kritik: true }), balon(102, 2), balon(103, 3)]), resim(false, [balon(104, 4)])] };
    expect(secilebilirOlculer(veri, [101], [HER])).toEqual([{ no: 1, metin: 'Ø10 · 9,9 – 10,1', kritik: true }, { no: 2, metin: 'Ø20 · 9,9 – 10,1', kritik: false }]);
    expect(resimdeOlmayan(veri, [{ ...HER, balonlar: [2, 4] }])).toEqual([4]);
    expect([kaydetEngeli(veri, [{ ...HER, balonlar: [2, 4] }]), kaydetEngeli(veri, [HER])]).toEqual(['Ölçü 4 resimde yok; işaretini kaldırın.', null]);
    expect(kaydetEngeli(veri, [{ ...HER, balonlar: [] }])).toMatch(/en az bir ölçü/);
  });

  it('kaydetmeden önce kimin etkileneceği yazar', () => {
    const plan = { ...emirde([HER]), parcaYeri: { opNo: 20, operasyonId: 5 }, etkilenen: 3 }, adim = { opNo: 10, terminalde: true };
    expect(hedefYazisi('emir', plan, adim)).toBe('Parçanın planı ve öteki emirler değişmez. Terminaldeki iş yeni planı hemen alır.');
    expect(hedefYazisi('parca', plan, adim)).toMatch(/^Bu parçanın 3 açık emri daha .*başlamış olanlar da\. .*kendi planı kalkar\. .*OP 20\.$/);
    expect(hedefYazisi('parca', { ...plan, emir: null, etkilenen: 0 }, { ...adim, opNo: 20 })).toBe('Başka açık emir etkilenmez. Terminale gönderilmiş işte ölçme sıklığı Hazırlık\'ta "Güncelle" denince değişir. Sonraki emirler bu planla açılır; kendi planı olan emirler değişmez.');
    expect(hedefYazisi('emir', { ...plan, parcaYeri: null }, adim)).toMatch(/parçaya yazılamaz/);
  });

  it('kilit nedeni: önce emrin, sonra adımın', () => {
    expect([planKilitYazisi({ kilit: null }, { planKilidi: null }), planKilitYazisi({ kilit: null }, { planKilidi: 'ret' }), planKilitYazisi({ kilit: 'iptal' }, { planKilidi: 'bitti' })])
      .toEqual([null, 'Reddedilen lot sonuçlanmadan plan değişmez', 'Emir iptal edildi']);
  });
});
