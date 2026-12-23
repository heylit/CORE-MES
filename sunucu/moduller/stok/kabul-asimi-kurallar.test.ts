import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KabulAsimi } from '#paylasilan/sozlesme/stok.ts';
import { asimOnaylandi, kabulAsimiIletisi, kabulAsimlari, lotAnahtari, type KabulTeslimi } from './kabul-asimi-kurallar.ts';

const teslim = (miktar: string, d: Partial<KabulTeslimi> = {}): KabulTeslimi => ({
  siparisSatirId: 1, siparisNo: 'ORN-SIP-1', kalemAdi: 'Deneme sac', birim: 'adet', siparis: '7', miktar, sayilan: miktar, lot: lotAnahtari(null), cevrildi: false, ...d,
});
const sonuc = (l: KabulAsimi[]) => l.map((x) => [x.siparisSatirId, Number(x.onceki), Number(x.simdiki), x.fazla === null ? null : Number(x.fazla), x.tekrar]);
const net = (n: string, id = 1) => new Map([[id, n]]);

describe('4820 mal kabul aşımı ve kopya kuralı', () => {
  test('kalan kadar ya da az sorulmaz; kalanı aşan ve tamamlanmış siparişe gelen sorulur', () => {
    assert.deepEqual(kabulAsimlari([teslim('7')], net('7')), []);
    assert.deepEqual(kabulAsimlari([teslim('3')], net('7')), [], 'kalan 3 iken 3');
    assert.deepEqual(sonuc(kabulAsimlari([teslim('4')], net('8'))), [[1, 4, 4, 1, false]], 'kalan 3 iken 4');
    assert.deepEqual(sonuc(kabulAsimlari([teslim('1')], net('8'))), [[1, 7, 1, 1, false]], 'tamamlanmış siparişe 1');
  });

  test('aynı sipariş satırının satırları toplanır; aşan her kalem tek listede', () => {
    assert.deepEqual(sonuc(kabulAsimlari([teslim('7'), teslim('7')], net('14'))), [[1, 0, 14, 7, true]]);
    const iki = kabulAsimlari([teslim('8'), teslim('5', { siparisSatirId: 2, siparis: '4' }), teslim('1', { siparisSatirId: 3 })], new Map([[1, '8'], [2, '5'], [3, '1']]));
    assert.deepEqual(sonuc(iki), [[1, 0, 8, 1, false], [2, 0, 5, 1, false]]);
  });

  test('karar a: sipariş aşılmadıysa yalnız kopya (aynı lot, aynı miktar) sorulur', () => {
    const on4 = (l: KabulTeslimi[]) => sonuc(kabulAsimlari(l.map((t) => ({ ...t, siparis: '14' })), net(String(l.reduce((n, t) => n + Number(t.miktar), 0)))));
    const lot = (no: string) => ({ lot: lotAnahtari({ tedarikciPartiNo: no }) });
    assert.deepEqual(on4([teslim('7'), teslim('7')]), [[1, 0, 14, null, true]], 'ikisi de lotsuz');
    assert.deepEqual(on4([teslim('7', lot('L1')), teslim('7', lot(' l1 '))]), [[1, 0, 14, null, true]], 'lot yazımı farklı');
    assert.deepEqual(on4([teslim('7', lot('L1')), teslim('7', lot('L2'))]), [], 'iki ayrı lot');
    assert.deepEqual(on4([teslim('4', lot('L1')), teslim('3', lot('L2'))]), [], '4+3 iki lot');
    assert.deepEqual(on4([teslim('4', lot('L1')), teslim('3', lot('L1'))]), [], 'aynı lot, miktar farklı');
    assert.deepEqual(on4([teslim('7'), teslim('7', { siparisSatirId: 2 })]), [], 'iki ayrı sipariş kalemi');
  });

  test('lot anahtarı harf ve boşluktan bağımsızdır; tedarikçi lotu ile döküm no karışmaz', () => {
    assert.equal(lotAnahtari({ tedarikciPartiNo: 'il-1' }), lotAnahtari({ tedarikciPartiNo: ' İL-1' }));
    assert.equal(lotAnahtari({}), lotAnahtari(null));
    assert.notEqual(lotAnahtari({ tedarikciPartiNo: 'A1' }), lotAnahtari({ dokumNo: 'A1' }));
  });

  test('karttan çevrilen miktarda yuvarlama farkı sorulmaz; tartılan aynı fark ve gerçek fazla sorulur', () => {
    const kg = (d: Partial<KabulTeslimi>) => teslim('33.333', { siparis: '33.33', birim: 'kg', sayilan: '10', cevrildi: true, ...d });
    assert.deepEqual(kabulAsimlari([kg({})], net('33.3330')), []);
    assert.deepEqual(sonuc(kabulAsimlari([kg({ cevrildi: false })], net('33.3330'))), [[1, 0, 33.333, 0.003, false]]);
    assert.deepEqual(sonuc(kabulAsimlari([kg({ miktar: '36.6663', sayilan: '11' })], net('36.6663'))), [[1, 0, 36.6663, 3.3363, false]], 'bir parça fazla');
  });

  test('düzeltmede daha önce görülen aşım ve kopya yeniden sorulmaz, büyüyen fazla sorulur', () => {
    const duzelt = (eski: string[], yeni: string[], baska = 0) => sonuc(kabulAsimlari(yeni.map((x) => teslim(x)), net(String(baska + yeni.reduce((n, x) => n + Number(x), 0))),
      { geriAlinan: eski.map((miktar) => ({ siparisSatirId: 1, miktar })), satirlar: eski.map((sayilanMiktar) => ({ siparisSatirId: 1, sayilanMiktar })) }));
    assert.deepEqual(duzelt(['7'], ['7']), []);
    assert.deepEqual(duzelt(['7', '7'], ['7']), [], '7+7 -> 7');
    assert.deepEqual(duzelt(['7', '7'], ['7', '7']), [], 'yalnız başka alan düzeltildi');
    assert.deepEqual(duzelt(['7'], ['9']), [[1, 0, 9, 2, false]]);
    assert.deepEqual(duzelt(['7'], ['7'], 7), [], 'sipariş başka belgeyle zaten aşılmış');
    assert.deepEqual(duzelt(['7'], ['5'], 7), []);
    assert.deepEqual(duzelt(['7'], ['8'], 7), [[1, 7, 8, 8, false]]);
    assert.deepEqual(duzelt(['7'], ['3', '3']), [[1, 0, 6, null, true]], 'düzeltmede yeni açılan kopya');
    // Eski belgede kopya başka siparişteydi: bu siparişte açılan kopya yeni sayılır.
    const [bir, iki] = [teslim('7', { siparis: '14' }), teslim('3', { siparisSatirId: 2 })];
    const eski = { geriAlinan: [], satirlar: [{ siparisSatirId: 1, sayilanMiktar: '7' }, { siparisSatirId: 1, sayilanMiktar: '7' }, { siparisSatirId: 2, sayilanMiktar: '6' }] };
    assert.deepEqual(sonuc(kabulAsimlari([bir, bir, iki, iki], new Map([[1, '14'], [2, '6']]), eski)), [[2, 0, 6, null, true]]);
  });

  test('onay görülen fazlaya bağlıdır: küçülen geçer, büyüyen ve yeni aşan kalem yeniden sorulur', () => {
    const a = (fazla: string | null, tekrar = false, siparisSatirId = 1): KabulAsimi => ({ siparisSatirId, siparisNo: null, kalemAdi: 'Deneme', birim: 'adet', siparis: '7', onceki: '0', simdiki: '8', fazla, tekrar });
    const o = (fazla: string | null, tekrar = false, siparisSatirId = 1) => ({ siparisSatirId, fazla, tekrar });
    assert.equal(asimOnaylandi([], []), true);
    assert.equal(asimOnaylandi([a('1.0000')], []), false);
    assert.equal(asimOnaylandi([a('1.0000')], [o('1')]), true, 'yazım değil sayı karşılaştırılır');
    assert.equal(asimOnaylandi([a('3')], [o('1')]), false);
    assert.equal(asimOnaylandi([a('1')], [o('3')]), true);
    assert.equal(asimOnaylandi([a('10')], [o('9')]), false, 'metin sırası değil');
    assert.equal(asimOnaylandi([a('1'), a('1', false, 2)], [o('1')]), false);
    assert.equal(asimOnaylandi([a(null, true)], [o('5')]), false, 'kopya ayrıca onaylanır');
    assert.equal(asimOnaylandi([a('1')], [o(null, true)]), false);
    assert.equal(asimOnaylandi([a('1', true)], [o('1', true), o('-5'), o('2', false, 99)]), true, 'belgede olmayan satır yok sayılır');
  });

  test('ileti kalemi, sayıları ve nedeni söyler', () => {
    const [x] = kabulAsimlari([teslim('7'), teslim('7')], net('14'));
    assert.equal(kabulAsimiIletisi([x!]), 'Mal kabul onay bekliyor. ORN-SIP-1 Deneme sac: sipariş 7, daha önce alınan 0, bu belgede 14, fazla 7 adet; aynı lot ve miktarla birden çok satırda. Doğruysa onaylayarak kaydedin.');
  });
});
