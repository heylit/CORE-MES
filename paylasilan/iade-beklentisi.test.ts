import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { iadeDusumu, iadeNedeni, iadeSonucu, type IadeLotu } from './iade-beklentisi.ts';

const lot = (ek: Partial<IadeLotu> = {}): IadeLotu => ({ siparisMiktari: '7', siparisNeti: '7', lotNeti: '7', lotStogu: '7', birim: 'adet', engel: null, ...ek });
describe('iade edilenin yenisi (4829)', () => {
  test('beklenen: iade edilen kadar, siparişi aşan kısım hariç', () => {
    assert.deepEqual(iadeSonucu(lot(), '3'), { hal: 'sorulur', iade: '3', beklenen: '3' });
    assert.deepEqual(iadeSonucu(lot({ siparisNeti: '9', lotNeti: '9', lotStogu: '9' }), '3'), { hal: 'sorulur', iade: '3', beklenen: '1' });
    assert.deepEqual(iadeSonucu(lot({ siparisNeti: '10', lotNeti: '10', lotStogu: '10' }), '3'), { hal: 'fazla', iade: '3', beklenen: '0' });
    // Eksik gelmiş siparişte beklenen yalnız iade edilendir; gelmemiş 2 zaten bekleniyor.
    assert.deepEqual(iadeSonucu(lot({ siparisNeti: '5', lotNeti: '5', lotStogu: '5' }), '2'), { hal: 'sorulur', iade: '2', beklenen: '2' });
  });
  test('Evet iadenin tamamını düşer; Hayır yalnız siparişi aşanı; düşecek yoksa null', () => {
    const asan = lot({ siparisNeti: '9', lotNeti: '9', lotStogu: '9' });
    assert.deepEqual([iadeDusumu(lot(), '3', true), iadeDusumu(lot(), '3', false)], [{ miktar: '3', stokMiktar: '3' }, null]);
    assert.deepEqual([iadeDusumu(asan, '3', true), iadeDusumu(asan, '3', false)], [{ miktar: '3', stokMiktar: '3' }, { miktar: '2', stokMiktar: '2' }]);
  });
  test('birim farkı: kısmi iade lotun oranıyla, tamamı tam net kadar', () => {
    const kg = lot({ siparisMiktari: '10', siparisNeti: '9.9999', lotNeti: '9.9999', lotStogu: '3', birim: 'kg' });
    assert.deepEqual(iadeDusumu(kg, '1', true), { miktar: '3.3333', stokMiktar: '1' });
    assert.deepEqual(iadeDusumu(kg, '3', true), { miktar: '9.9999', stokMiktar: '3' });
    assert.deepEqual(iadeDusumu({ ...kg, siparisMiktari: '5' }, '3', false), { miktar: '4.9999', stokMiktar: '1.5' });
  });
  test('birim çevriminde yuvarlama artığı yeni mal bekletmez', () => {
    // 30 kg istendi, 4 adet 40 kg geldi; biri dönünce kalan 29,9999 kg sipariş kadardır.
    const l = lot({ siparisMiktari: '30', siparisNeti: '39.9999', lotNeti: '39.9999', lotStogu: '4', birim: 'kg' });
    assert.equal(iadeSonucu(l, '1').hal, 'fazla');
    assert.equal(iadeSonucu({ ...l, lotStogu: '39.9999' }, '10').hal, 'sorulur', 'aynı birimde küçük açık da açıktır');
  });
  test('sıfıra yuvarlanan ve engelli iade teslimi değiştirmez; nedeni yazılır', () => {
    const kucuk = lot({ siparisMiktari: '1', siparisNeti: '0.01', lotNeti: '0.01', lotStogu: '1000', birim: 'ton' });
    assert.deepEqual([iadeSonucu(kucuk, '1').hal, iadeDusumu(kucuk, '1', true)], ['kucuk', null]);
    assert.match(iadeNedeni(kucuk, iadeSonucu(kucuk, '1'))!, /\(ton\) sıfıra yuvarlanıyor/);
    const kapali = lot({ engel: 'ORN kapalı' });
    assert.deepEqual([iadeSonucu(kapali, '3').hal, iadeDusumu(kapali, '3', true), iadeNedeni(kapali, iadeSonucu(kapali, '3'))], ['engel', null, 'ORN kapalı']);
    assert.equal(iadeNedeni(lot(), iadeSonucu(lot(), '3')), null);
  });
});
