import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayniKabul, duzeltmeYalnizDuzeltir, yenidenGirecekVarMi, yenidenGirisBul, yenidenGirisMetni, yenidenGirisUyarisi, type GirilenSatir, type KabulKimligi, type KalkanSatir, type YururluktekiGiris } from './kurallar/yeniden-giris.ts';

const kimlik = (ek: Partial<KabulKimligi> = {}): KabulKimligi => ({ malzemeId: 1, partiId: null, irsaliyeNo: null, siparisSatirId: null, tedarikciPartiNo: null, dokumNo: null, ...ek });
const girilen = (ek: Partial<GirilenSatir> = {}): GirilenSatir => ({ ...kimlik({ irsaliyeNo: 'ORN-1' }), gun: '2030-01-10', hareketId: null, ...ek });
const kalkan = (satirId: number, ek: Partial<KalkanSatir> = {}): KalkanSatir => ({
  ...kimlik({ irsaliyeNo: 'ORN-1', partiId: 100 + satirId }), satirId, belgeId: 10, belgeNo: 'MK-10', duzeltenId: 11, lotNo: `LT-${String(satirId)}`, miktar: '10', tersId: 500, sonGun: '2030-01-31', ...ek,
});
const giren = (belgeId: number, miktar: string, ek: Partial<KabulKimligi> = {}): YururluktekiGiris => ({ ...kimlik({ irsaliyeNo: 'ORN-1', partiId: 900 + belgeId }), belgeId, miktar, ...ek });
const karar = (...l: [number, bigint][]) => new Map(l);

describe('yeniden girilen kabul', () => {
  test('malzeme aynıysa dört bilgiden ya da lottan biri yeter; harf ve boşluk farkı sayılmaz, boş bilgi eşit değildir', () => {
    assert.equal(ayniKabul(kimlik(), kimlik()), false);
    for (const ek of [{ partiId: 5 }, { siparisSatirId: 5 }, { irsaliyeNo: 'İRS ı1' }, { tedarikciPartiNo: 'TP-1' }, { dokumNo: 'D1' }]) {
      assert.equal(ayniKabul(kimlik(ek), kimlik(ek)), true);
      assert.equal(ayniKabul(kimlik(ek), kimlik({ ...ek, malzemeId: 2 })), false);
      assert.equal(ayniKabul(kimlik(ek), kimlik()), false);
    }
    assert.equal(ayniKabul(kimlik({ irsaliyeNo: ' irs  I1 ' }), kimlik({ irsaliyeNo: 'İRS ı1' })), true);
    assert.equal(ayniKabul(kimlik({ irsaliyeNo: ' ' }), kimlik({ irsaliyeNo: ' ' })), false);
    assert.equal(ayniKabul(kimlik({ tedarikciPartiNo: 'X' }), kimlik({ dokumNo: 'X' })), false);
  });
  test('kararı olmayan, süresi geçmiş ya da girişten sonra kalkmış kabul bulunmaz; son gün sayılır', () => {
    const k = [kalkan(1)];
    assert.equal(yenidenGirisBul(girilen(), k, karar()), null);
    assert.equal(yenidenGirisBul(girilen({ gun: '2030-02-01' }), k, karar([1, 3000n])), null);
    assert.equal(yenidenGirisBul(girilen({ hareketId: 499 }), k, karar([1, 3000n])), null);
    for (const g of [girilen({ gun: '2030-01-31' }), girilen({ hareketId: 501 })]) assert.deepEqual(yenidenGirisBul(g, k, karar([1, 3000n])), { belgeNo: 'MK-10', miktar: 10_000n, kararAlan: 3000n, lotlar: [{ partiId: 101, lotNo: 'LT-1' }] });
  });
  test('en son kalkan kabul anlatılır; satırları toplanır, aynı lotun kararı bir kez ve kabulün miktarı kadar sayılır', () => {
    const eskisi = kalkan(1, { belgeId: 8, belgeNo: 'MK-8', duzeltenId: 9 }), a = kalkan(2, { partiId: 200, miktar: '4' }), b = kalkan(3, { partiId: 200, miktar: '2' }), c = kalkan(4, { miktar: '5' });
    const y = yenidenGirisBul(girilen(), [a, b, c, eskisi], karar([1, 1000n], [2, 3000n], [3, 3000n], [4, 2000n]))!;
    assert.deepEqual([y.belgeNo, y.miktar, y.kararAlan, y.lotlar.length], ['MK-10', 11_000n, 5000n, 2]);
    assert.equal(yenidenGirisBul(girilen(), [a], karar([2, 9000n]))!.kararAlan, 4000n);
  });
  test('kalkan miktar dolunca yeniden girecek kalmaz: belgenin kararsız satırları sayılır; önce giren, başka malzeme ve eşleşmeyen sayılmaz', () => {
    const k = [kalkan(1, { miktar: '4' }), kalkan(2, { miktar: '6', irsaliyeNo: 'ORN-1' }), kalkan(3, { malzemeId: 2, miktar: '50' }), kalkan(4, { belgeId: 20, irsaliyeNo: 'ORN-2', miktar: '70' })], m = karar([1, 1000n]);
    const var_ = (...g: YururluktekiGiris[]) => yenidenGirecekVarMi(girilen(), k, m, g);
    assert.equal(yenidenGirecekVarMi(girilen(), k, karar(), []), false);
    assert.equal(var_(), true);
    assert.equal(var_(giren(11, '9.999')), true);
    assert.equal(var_(giren(11, '4'), giren(12, '6')), false);
    assert.equal(var_(giren(10, '10')), true);
    assert.equal(var_(giren(12, '10', { irsaliyeNo: 'ORN-2' })), true);
    assert.equal(var_(giren(12, '10', { irsaliyeNo: null, partiId: 102 })), false);
  });
  test('düzeltme yeni mal değildir: karar almış ya da bekleyen satır varsa ya da malzemenin toplamı büyüdüyse yeniden giriş aranır', () => {
    const s = (malzemeId: number, miktar: string) => ({ malzemeId, miktar }), eskiler = [s(1, '6'), s(1, '4'), s(2, '50')];
    const yalniz = (kararliVar: boolean, ...yeniler: { malzemeId: number; miktar: string }[]) => duzeltmeYalnizDuzeltir(1, { kararliVar, eskiler, yeniler });
    assert.deepEqual([yalniz(false, s(1, '10'), s(2, '60')), yalniz(false, s(1, '3')), yalniz(false, s(1, '6'), s(1, '4.001')), yalniz(true, s(1, '10'))], [true, true, false, false]);
    assert.equal(duzeltmeYalnizDuzeltir(3, { kararliVar: false, eskiler, yeniler: [s(3, '1')] }), false);
  });
  test('ileti: miktarlar, eski lotta duran, çok lotta kısaltma ve seçilen yer', () => {
    const y = { belgeNo: 'MK-10', miktar: 10_000n, kararAlan: 2500n, lotlar: [{ partiId: 1, lotNo: 'LT-1' }] };
    const govde = 'Bu parça MK-10 ile 10 kg girmişti; 2,5 kg reddedilmiş, karar bekliyor ya da şartlıydı ve o kabul kalktı.';
    assert.equal(yenidenGirisMetni(y, 'kg', 0n), govde);
    assert.equal(yenidenGirisMetni(y, 'kg', 3000n), `${govde} Eski lotta (LT-1) 3 kg hâlâ duruyor; aynı parçaysa önce orada serbest bırakın, sonra burada karar verin.`);
    assert.match(yenidenGirisMetni({ ...y, lotlar: [1, 2, 3, 4, 5].map((i) => ({ partiId: i, lotNo: `L${String(i)}` })) }, null, 1000n), /Eski lotta \(L1, L2, L3, 2 lot daha\) 1 adet/);
    assert.match(yenidenGirisMetni({ ...y, lotlar: [{ partiId: 1, lotNo: null }] }, null, 1000n), /Eski lotta 1 adet/);
    assert.deepEqual([null, { kod: 'Z1', raf: true }, { kod: 'A1', raf: false }].map((x) => yenidenGirisUyarisi('ORN', 'M.', x)), [
      'Kalite bakana kadar karantinada bekler: ORN. M.', 'Kalite bakana kadar karantinada bekler: ORN. M. Z1, kabulden sonra gideceği raf olarak yazıldı.',
      'Kalite bakana kadar karantinada bekler: ORN. M. Seçilen yer (A1) kullanılmadı.']);
  });
});
