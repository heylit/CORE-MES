import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { denetlenmeyenBolumler, gorunenYillar, onayEngeli, planFarki, planOnaysiz, planOzeti, ucYilSonra, yilinPlani } from './kurallar.ts';
import type { BolumDenetimi, PlanDenetimi } from './kurallar.ts';

const d = (denetimId: number, ek: Partial<PlanDenetimi> = {}): PlanDenetimi => ({
  denetimId, no: `DNT-${String(denetimId)}`, departmanNo: 1, bolum: 'Örnek Depo', listeId: 1, liste: 'Örnek liste', denetciId: 1, planTarihi: '2027-03-10', durum: 'planli', ...ek,
});
const fark = (eski: PlanDenetimi[], yeni: PlanDenetimi[]) => planFarki(eski, yeni, (id) => `DNT-${String(id)}`, (id) => `Kişi ${String(id)}`);

describe('yıllık plan (4881 D4)', () => {
  test('A7, A8: planın yılı plan tarihindendir, iptal edilen planda yoktur', () => {
    const l = [d(1, { planTarihi: '2026-12-31' }), d(2, { planTarihi: '2027-01-05' }), d(3, { durum: 'iptal' }), d(4, { planTarihi: '2027-01-02', durum: 'bitti' })];
    assert.deepEqual(yilinPlani(l, 2027).map((x) => x.denetimId), [4, 2]);
  });

  const degisimler: [string, Partial<PlanDenetimi>, { alan: string; eski: string; yeni: string }][] = [
    ['bölüm', { departmanNo: 2, bolum: 'Örnek Kalite' }, { alan: 'bolum', eski: 'Örnek Depo', yeni: 'Örnek Kalite' }],
    ['liste', { listeId: 2, liste: 'Örnek liste 2' }, { alan: 'liste', eski: 'Örnek liste', yeni: 'Örnek liste 2' }],
    ['denetçi', { denetciId: 2 }, { alan: 'denetci', eski: 'Kişi 1', yeni: 'Kişi 2' }],
    ['tarih', { planTarihi: '2027-04-02' }, { alan: 'tarih', eski: '10.03.2027', yeni: '02.04.2027' }],
  ];
  for (const [ad, ek, alan] of degisimler) {
    test(`A2: ${ad} değişikliği onaydan sonra sayılır, parmak izi de değişir`, () => {
      assert.deepEqual(fark([d(1)], [d(1, ek)]), [{ denetimId: 1, no: 'DNT-1', bolum: ek.bolum ?? 'Örnek Depo', tur: 'degisti', alanlar: [alan] }]);
      assert.notEqual(planOzeti([d(1)]), planOzeti([d(1, ek)]));
    });
  }
  test('A2, T-a: ekleme ve çıkma sayılır; iki alan birden değişince bir değişiklik', () => {
    assert.deepEqual(fark([d(1), d(2)], [d(2, { denetciId: 2, planTarihi: '2027-05-01' }), d(3)]).map((x) => [x.no, x.tur, x.alanlar.map((a) => a.alan)]),
      [['DNT-1', 'cikti', []], ['DNT-2', 'degisti', ['denetci', 'tarih']], ['DNT-3', 'eklendi', []]]);
  });
  test('A14, A16: başlamak, bitmek ve adın değişmesi planı değiştirmez; sıra parmak izini etkilemez', () => {
    const yeni = [d(2), d(1, { durum: 'bitti', bolum: 'Yeni ad', liste: 'Yeni liste adı' })];
    assert.deepEqual(fark([d(1), d(2)], yeni), []);
    assert.equal(planOzeti([d(1), d(2)]), planOzeti(yeni));
  });

  test('A6, T-b, T-h: boş, geçmiş ve değişmemiş plan onaylanmaz', () => {
    const p = { yil: 2027, adet: 3, onayli: false, fark: 0 };
    assert.equal(onayEngeli(p, '2027-02-01'), null);
    assert.equal(onayEngeli({ ...p, yil: 2028 }, '2027-12-01'), null);
    assert.match(onayEngeli({ ...p, yil: 2026 }, '2027-01-01') ?? '', /2026 yılı geçti/);
    assert.match(onayEngeli({ ...p, adet: 0 }, '2027-02-01') ?? '', /planlanmış denetim yok/);
    assert.match(onayEngeli({ ...p, onayli: true }, '2027-02-01') ?? '', /değişen bir şey yok/);
    assert.equal(onayEngeli({ ...p, onayli: true, fark: 1 }, '2027-02-01'), null);
  });
  test('T-o: gelecek yıl Aralık\'ta ya da denetimi varsa, geçmiş yıl yalnız onayı varsa görünür', () => {
    assert.deepEqual(gorunenYillar([], [], '2027-11-30'), [2027]);
    assert.deepEqual(gorunenYillar([], [2025], '2027-12-01'), [2028, 2027, 2025]);
    assert.deepEqual(gorunenYillar([d(1, { planTarihi: '2028-01-04' }), d(2, { planTarihi: '2026-05-01' }), d(3, { planTarihi: '2029-01-04', durum: 'iptal' })], [], '2027-06-01'), [2028, 2027]);
  });
  test('T-j: onaysız plan 1 Nisan\'da ya da ilk denetim başlayınca eksiktir', () => {
    const o = { yil: 2027, adet: 2, basladi: false, onayli: false, fark: 0 };
    assert.deepEqual([planOnaysiz(o, '2027-03-31'), planOnaysiz(o, '2027-04-01'), planOnaysiz({ ...o, basladi: true }, '2027-01-10')], [false, true, true]);
    assert.deepEqual([planOnaysiz({ ...o, onayli: true }, '2027-04-01'), planOnaysiz({ ...o, adet: 0 }, '2027-04-01')], [false, false]);
  });
});

describe('üç yıldır denetlenmeyen bölüm (4881 D4)', () => {
  const BOLUM = [{ no: 1, ad: 'Örnek Depo' }];
  const b = (ek: Partial<BolumDenetimi>): BolumDenetimi => ({ departmanNo: 1, planTarihi: '2028-02-01', durum: 'bitti', bitisGunu: '2028-02-29', ...ek });
  const bak = (l: BolumDenetimi[], bugun: string) => denetlenmeyenBolumler(BOLUM, l, bugun);
  test('A9, T1: süre takvimle, bitiş gününden sayılır; 29 Şubat 28 Şubat\'ta dolar', () => {
    assert.deepEqual([ucYilSonra('2028-02-29'), ucYilSonra('2027-12-31')], ['2031-02-28', '2030-12-31']);
    assert.deepEqual(bak([b({})], '2031-02-27'), { ucYil: [], kayitsiz: [] });
    assert.deepEqual(bak([b({ bitisGunu: '2027-01-01' }), b({})], '2031-02-28'), { ucYil: [{ ad: 'Örnek Depo', son: '2028-02-29' }], kayitsiz: [] });
  });
  test('T2: süren ya da günü gelmemiş plan satırı kaldırır, günü geçmiş plan kaldırmaz', () => {
    const acik = (durum: 'planli' | 'suruyor', planTarihi: string) => bak([b({}), b({ durum, planTarihi, bitisGunu: null })], '2032-01-10').ucYil.length;
    assert.deepEqual([acik('suruyor', '2031-01-01'), acik('planli', '2032-01-10'), acik('planli', '2032-02-01'), acik('planli', '2032-01-09')], [0, 0, 0, 1]);
  });
  test('A10, A11, T-k, T-l: biteni olmayan bölüm "denetlenmedi" denmez; listede olmayan (kapanmış) bölüm hiç girmez', () => {
    assert.deepEqual(bak([b({ durum: 'iptal', bitisGunu: null }), b({ durum: 'planli', planTarihi: '2029-01-01', bitisGunu: null }), b({ departmanNo: 9, bitisGunu: '2020-01-01' })], '2030-01-01'),
      { ucYil: [], kayitsiz: ['Örnek Depo'] });
  });
});
