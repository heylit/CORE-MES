import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MASRAF_ILETILERI, kopyaGruplari, masrafiEsitle, type MasrafKopyasi } from './bolunen-masraf-kurallar.ts';

const kopya = (talepId: string, d: Partial<MasrafKopyasi> = {}): MasrafKopyasi => ({
  iz: 'z', sira: 1, talepId, talepNo: `ORN-${talepId}`, durum: 'degerlendirme', teklifId: `${talepId}q`, kararda: false, nakliyeDahil: false,
  nakliye: '50.0000', digerMasraf: '10', baskaMasraf: null, ...d,
});
const onayda = { durum: 'onayda', kararda: true } as const;
const sifir = { nakliye: '0', digerMasraf: '0' };

test('5462: eski kayıtta iki bağlı kararda birden duran masraf, bağlılığı değişmeyen talepte düzeltilmez', () => {
  const k = [kopya('a', onayda), kopya('b', { ...onayda, durum: 'siparis_verildi' })];
  assert.deepEqual(masrafiEsitle('b', k, [], false), { yazimlar: [], hareketler: [] });
  assert.deepEqual(masrafiEsitle('b', k, ['bq'], false).yazimlar.map((x) => x.talepId), ['b']);
});
test('5462: masraf bir karardan kalkınca onu taşıyan başka karar varsa kalana yazılmaz', () => {
  assert.deepEqual(masrafiEsitle('a', [kopya('a', sifir), kopya('b', onayda), kopya('c', sifir)], [], true), { yazimlar: [], hareketler: [] });
});
test('5462: iptal edilmiş parçaya dokunulmaz; nakliyesi fiyata dahil teklifin yazılı nakliyesi masraf sayılmaz', () => {
  assert.deepEqual(masrafiEsitle('a', [kopya('a', { ...sifir, durum: 'iptal' }), kopya('b')], [], true).yazimlar, []);
  const dahil = { nakliyeDahil: true, digerMasraf: '0' };
  assert.deepEqual(masrafiEsitle('a', [kopya('a', { ...onayda, ...dahil }), kopya('b', dahil)], ['aq'], false), { yazimlar: [], hareketler: [] });
});
test('5462: öteki masraf boşsa boş kalır, doluysa sıfırlanır ve dolu döner', () => {
  const k = [kopya('a', { ...onayda, baskaMasraf: '7' }), kopya('b', { baskaMasraf: '7' })];
  assert.deepEqual(masrafiEsitle('a', k, ['aq'], false), {
    yazimlar: [{ talepId: 'b', teklifId: 'bq', nakliye: '0', digerMasraf: '0', baskaMasraf: '0' }], hareketler: [{ talepId: 'b', metin: MASRAF_ILETILERI.baskaKararda('ORN-a') }],
  });
  const donen = masrafiEsitle('a', [kopya('a', { baskaMasraf: '7' }), kopya('b', { ...sifir, baskaMasraf: '0' })], [], true);
  assert.deepEqual(donen.yazimlar.map((x) => [x.talepId, x.baskaMasraf]), [['b', '7']]);
});
test('5462: aynı tedarikçinin iki teklifi sırayla eşlenir; sayılar tutmuyorsa eşleme yapılmaz', () => {
  const iki = (t: string) => [kopya(t, { sira: 2, teklifId: `${t}2` }), kopya(t, { sira: 1, teklifId: `${t}1` })];
  assert.deepEqual(kopyaGruplari([...iki('a'), ...iki('b')]).map((g) => g.map((q) => q.teklifId)), [['a1', 'b1'], ['a2', 'b2']]);
  assert.deepEqual(kopyaGruplari([...iki('a'), kopya('b')]), []);
  assert.deepEqual(kopyaGruplari([kopya('a'), kopya('b', { iz: 'y' })]), []);
});
