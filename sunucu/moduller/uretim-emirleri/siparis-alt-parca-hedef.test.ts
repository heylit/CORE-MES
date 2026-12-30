import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { siparisAltParcaOrtami, T } from './siparis-alt-parca-ortak.test.ts';

// 5666: kişinin seçimi yalnız dokunduğu kalemin ve partinin emrine işler.
describe('5666 seçim kendi kaleminde ve partisinde kalır (gerçek PostgreSQL)', () => {
  const { c, montaj, siparisYaz, onayla, emirler, sayilar, surum, tamam } = siparisAltParcaOrtami('ue_siparis_altparca_hedef');
  test('aynı ürün iki kalemde: yalnız ikincide stoktan seçilen parça birincide üretilir', async () => {
    const { a1, m } = await montaj();
    const s = await onayla(await siparisYaz([{ malzemeNo: m, miktar: '3', termin: T }, { malzemeNo: m, miktar: '3', termin: T }]), [{ kalem: 1, malzemeNo: a1, secim: 'stok' }]);
    const [e1, e2] = [(await emirler(s.satirlar[0]!))[0]!, (await emirler(s.satirlar[1]!))[0]!];
    assert.deepEqual([Object.values(await sayilar(e1.id)), Object.values(await sayilar(e2.id))].map((x) => x.reduce((t, n) => t + n, 0)), [7, 5]);
  });
  test('tek kalemin FAI ve Seri partisi: seçim yalnız kendi partisinde', async () => {
    const { a1, m } = await montaj();
    const s = await siparisYaz([{ malzemeNo: m, miktar: '5', termin: T, partiler: [['fai', '1'], ['seri', '4']] }]);
    const l = await tamam<{ satirlar: { partiler: { id: number; emirTuru: string }[] }[] }>(c.yazan, 'GET', `/siparisler/${String(s.id)}`);
    const fai = l.satirlar[0]!.partiler.find((p) => p.emirTuru === 'fai')!;
    await tamam(c.yazan, 'POST', `/siparisler/${String(s.id)}/onayla`, { surum: await surum('siparisler_siparis', s.id), altParcaSecimleri: [{ kalemId: s.satirlar[0], partiId: fai.id, malzemeNo: a1, secim: 'stok' }] });
    const e = await emirler(s.satirlar[0]!);
    const adim = await Promise.all(e.map(async (x) => [x.adet, Object.values(await sayilar(x.id)).reduce((t, n) => t + n, 0)]));
    assert.deepEqual(adim.sort((x, y) => x[0]! - y[0]!), [[1, 5], [4, 7]]);
  });
});
