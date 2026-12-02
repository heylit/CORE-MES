import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { cihazEngelleriniSifirla, kisiEngeliBul, kisiEngeliniKaldir, kisiEngelleriniKur } from '#cekirdek/cihaz-engeli.ts';
import {
  UZUN_PENCERELER, YETKI_REDDI_ENGELI, YETKI_REDDI_SERISI, kisiEngelAdaylari, kisiEngelKaynakAnahtari, uzunPencereBulgulari, yetkiReddiBulgulari,
} from './kurallar.ts';
import type { KisiRetOzeti } from './kurallar.ts';

const SON = '2026-12-01T10:00:00.000Z';
const ozet = (kisiId: number, farkliUc: number, kapsam = 0, sonRet = SON): KisiRetOzeti => ({ kisiId, farkliUc, kapsam, sonRet });
const bos = { etkin: new Set<string>(), sonEngel: new Map<string, string>() };
const kisa = YETKI_REDDI_ENGELI.sureSn;
const gun = UZUN_PENCERELER[0].pencereSn;

// 4119 a kural 3 ve 4119 eki 2, 4: kişi engeli adayları (saf) ve çekirdeğin kişi engeli belleği.
describe('kişi engeli (4119 kural 3)', () => {
  afterEach(() => { cihazEngelleriniSifirla(); });

  test('eşik alarmla aynı: 5 farklı işlem ya da 10 kapsam reddi aday, altı değil; kapalı kip aday üretmez', () => {
    const satirlar = [ozet(1, YETKI_REDDI_SERISI.farkliUc), ozet(2, YETKI_REDDI_SERISI.farkliUc - 1), ozet(3, 0, YETKI_REDDI_SERISI.kapsam), ozet(4, 0, YETKI_REDDI_SERISI.kapsam - 1)];
    const adaylar = kisiEngelAdaylari({ kisa: satirlar, uzun: [] }, 'engelle', bos, null);
    assert.deepEqual(adaylar.map((a) => [a.kisiId, a.kip, a.sureSn]), [[1, 'engelle', kisa], [3, 'engelle', kisa]]);
    assert.deepEqual(kisiEngelAdaylari({ kisa: satirlar, uzun: [] }, 'kapali', bos, null), []);
  });

  test('son etkin yönetici engellenmez, kaydı yazılır', () => {
    const [a] = kisiEngelAdaylari({ kisa: [ozet(7, 9)], uzun: [] }, 'engelle', bos, 7);
    assert.deepEqual([a?.kip, a?.kisiId], ['kaydet', 7]);
  });

  test('etkin kayıt varken ve yeni olay gelmeden yeni aday yok; kısa ve uzun pencere ayrı kaynaktır', () => {
    const satir = ozet(5, 20);
    const etkin = { etkin: new Set([kisiEngelKaynakAnahtari(5, kisa)]), sonEngel: new Map<string, string>() };
    assert.deepEqual(kisiEngelAdaylari({ kisa: [satir], uzun: [[satir]] }, 'engelle', etkin, null).map((a) => [a.kip, a.sureSn]), [['kaydet', gun]]);
    const eski = { etkin: new Set<string>(), sonEngel: new Map([[kisiEngelKaynakAnahtari(5, kisa), SON]]) };
    assert.deepEqual(kisiEngelAdaylari({ kisa: [satir], uzun: [] }, 'engelle', eski, null), []);
    const yeni = ozet(5, 20, 0, '2026-12-01T10:00:01.000Z');
    assert.equal(kisiEngelAdaylari({ kisa: [yeni], uzun: [] }, 'engelle', eski, null).length, 1);
  });

  test('uzun pencere her zaman yalnız kaydet; eşik kısanın 3 ve 6 katı', () => {
    const uzun = [[ozet(8, UZUN_PENCERELER[0].farkliUc), ozet(9, UZUN_PENCERELER[0].farkliUc - 1)], [ozet(9, UZUN_PENCERELER[1].farkliUc - 1), ozet(10, 0, UZUN_PENCERELER[1].kapsam)]];
    const adaylar = kisiEngelAdaylari({ kisa: [], uzun }, 'engelle', bos, null);
    assert.deepEqual(adaylar.map((a) => [a.kisiId, a.kip, a.sureSn]), [[8, 'kaydet', gun], [10, 'kaydet', UZUN_PENCERELER[1].pencereSn]]);
  });

  test('uzun pencere alarmı yalnız kısa pencerede bulgusu olmayan kişiye, kişi başına bir', () => {
    const kisaBulgular = yetkiReddiBulgulari([ozet(1, 6)]);
    const uzun = [[ozet(1, 20), ozet(2, 20)], [ozet(2, 40), ozet(3, 40)]];
    assert.deepEqual(uzunPencereBulgulari(kisaBulgular, uzun).map((b) => [b.sinyal, b.kisiId]), [['yetki-reddi-serisi', 2], ['yetki-reddi-serisi', 3]]);
  });

  test('çekirdek: kişi engeli süre boyunca bulunur, geç biten geçerli, kaldırma hemen açar', () => {
    kisiEngelleriniKur([{ kisiId: 4, bitisMs: 1000, kod: 'G-0001' }, { kisiId: 4, bitisMs: 2000, kod: 'G-0002' }]);
    assert.equal(kisiEngeliBul(4, 1500)?.kod, 'G-0002');
    assert.equal(kisiEngeliBul(4, 2000), null);
    assert.equal(kisiEngeliBul(5, 0), null);
    kisiEngeliniKaldir(4);
    assert.equal(kisiEngeliBul(4, 1500), null);
  });
});
