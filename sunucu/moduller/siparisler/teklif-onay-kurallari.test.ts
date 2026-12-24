import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  araToplam, fiyatIndirimi, iskontoOnayiGerekir, iskontoluFiyat, onayNedeniMetni, surumOnayiGerekir, tutarNedeni, yalnizKurEski, type OnayKalemi, type OncekiSurum,
} from './teklif-onay-kurallari.ts';

const kalem = (id: number, ek: Partial<OnayKalemi> = {}): OnayKalemi => ({ id, malzemeNo: id, tanim: `ORN parça ${id}`, birim: 'adet', miktar: '10', ...ek });
const f = (satirId: number, birimFiyat: string) => ({ satirId, birimFiyat });
// Verilmiş sürüm: iskontolu fiyat sunucudaki yuvarlamayla.
const v = (fiyatlar: { satirId: number; birimFiyat: string }[], iskonto = '0', onay: OncekiSurum['onay'] = 'gerekmez'): OncekiSurum => ({
  onay, fiyatlar: fiyatlar.map((x) => ({ ...x, iskontoluFiyat: (Number(iskontoluFiyat(x.birimFiyat, iskonto)) / 10_000).toFixed(4) })),
});
const BIR = [kalem(1)];
const indirim = (oncekiler: OncekiSurum[], fiyat: string, iskonto = '0', kalemler = BIR) => fiyatIndirimi({ fiyatlar: [f(1, fiyat)], iskontoOrani: iskonto }, oncekiler, kalemler);

describe('teklif onayının nedenleri (4935)', () => {
  test('TKL-26 iskonto: %10 onaysız, üstü onaylı; neden satırı olan sürüm iskontosuz da onay ister', () => {
    assert.deepEqual(['0', '9.99', '10', '10.01', '99.99'].map((x) => iskontoOnayiGerekir(x)), [false, false, false, true, true]);
    assert.equal(surumOnayiGerekir({ iskontoOrani: '0', nedenVar: true }), true);
    assert.equal(surumOnayiGerekir({ iskontoOrani: '10', nedenVar: false }), false);
  });

  test('TKL-26 indirim: ilk sürümde yok; %10 onaysız, üstü onaylı; fiyat artışı ve aynı fiyat onaysız', () => {
    assert.equal(indirim([], '1'), null);
    const once = [v([f(1, '100')])];
    assert.deepEqual(['100', '120', '90', '89.99', '50', '0'].map((x) => indirim(once, x)), [null, null, null, '10.01', '50.00', '100.00']);
    // İndirim fiyata ve iskontoya bölünse de birlikte ölçülür.
    assert.equal(indirim(once, '94', '5'), '10.70');
    assert.equal(indirim([v([f(1, '0')])], '0'), null);
    assert.equal(indirim([v([f(1, '0')])], '5'), null);
    // Karar yuvarlanmamış tutarladır; yazı eşiğin üstünde kalır.
    assert.deepEqual(['90.0001', '89.996'].map((x) => indirim(once, x)), [null, '10.01']);
  });

  test('TKL-26 indirim: küçük indirimler son onaya kadar birikir; onaylanan fiyat yeniden sorulmaz, onaylanmayan sayılmaz', () => {
    const [yuz, doksanBir] = [v([f(1, '100')]), v([f(1, '91')])];
    assert.equal(indirim([yuz, doksanBir], '82.9'), '17.10');
    const onayli80 = v([f(1, '80')], '0', 'onayli');
    assert.deepEqual(['80', '72', '71.9'].map((x) => indirim([yuz, onayli80], x)), [null, null, '10.13']);
    // Onaylanan iskontonun fiyatı, sonradan iskontosuz yazılınca aynı fiyattır.
    assert.equal(indirim([yuz, v([f(1, '100')], '15', 'onayli')], '85'), null);
    const onaysiz80 = v([f(1, '80')], '0', 'bekliyor');
    assert.equal(indirim([yuz, onaysiz80], '80'), '20.00');
    assert.equal(indirim([yuz, onaysiz80], '100'), null);
    // Yanlış yazılıp onaylanmadan geçilen yüksek fiyat dayanak olmaz; hiç verilmiş sürüm yokken bekleyen sürüm dayanaktır.
    assert.equal(indirim([yuz, v([f(1, '1000')], '0', 'bekliyor')], '100'), null);
    assert.equal(indirim([v([f(1, '100')], '15', 'bekliyor')], '85'), '15.00');
    // Onaydan sonra yükselen fiyat yeni dayanaktır.
    assert.equal(indirim([yuz, onayli80, v([f(1, '95')])], '80'), '15.79');
  });

  test('TKL-26 indirim: değişen kalemler kart, tanım ve birimle eşlenir; yeni kalem karşılaştırılmaz', () => {
    const kalemler = [
      kalem(1), kalem(2, { malzemeNo: null, tanim: 'ORN Braket' }),
      kalem(11, { malzemeNo: 1, miktar: '4' }), kalem(12, { malzemeNo: null, tanim: ' orn braket ' }), kalem(13, { malzemeNo: 99 }), kalem(14, { malzemeNo: 1, birim: 'kg' }),
    ];
    const once = [v([f(1, '100'), f(2, '10')])];
    const yeni = (...fiyatlar: { satirId: number; birimFiyat: string }[]) => fiyatIndirimi({ fiyatlar, iskontoOrani: '0' }, once, kalemler);
    assert.equal(yeni(f(11, '80')), '20.00');
    assert.equal(yeni(f(12, '5')), '50.00');
    assert.equal(yeni(f(13, '1')), null);
    assert.equal(yeni(f(14, '1')), null);
    // Ağırlık yeni miktardır: 4x100 + 10x10 = 500, yenisi 4x90 + 10x10 = 460.
    assert.equal(yeni(f(11, '90'), f(12, '10')), null);
    assert.equal(yeni(f(11, '80'), f(12, '5'), f(13, '1')), '26.00');
    // Artış indirimi örtmez: 4x120 yerine 4x100 sayılır.
    assert.equal(yeni(f(11, '120'), f(12, '4')), '12.00');
  });

  test('TKL-26 indirim: miktar kademeli kartta aynı kademenin fiyatı dayanaktır', () => {
    const kalemler = [
      kalem(1, { malzemeNo: 7, miktar: '100' }), kalem(2, { malzemeNo: 7, miktar: '1000' }),
      kalem(3, { malzemeNo: 7, miktar: '100' }), kalem(4, { malzemeNo: 7, miktar: '1000' }), kalem(5, { malzemeNo: 7, miktar: '500' }), kalem(6, { malzemeNo: 7, miktar: '50' }),
    ];
    const once = [v([f(1, '10'), f(2, '7')])];
    const yeni = (...fiyatlar: { satirId: number; birimFiyat: string }[]) => fiyatIndirimi({ fiyatlar, iskontoOrani: '0' }, once, kalemler);
    assert.equal(yeni(f(3, '10'), f(4, '7')), null);
    assert.equal(yeni(f(5, '7')), '30.00');
    assert.equal(yeni(f(6, '10')), null);
    assert.equal(yeni(f(6, '7')), '30.00');
    // Kademe silinirse kalan kademe kendi fiyatıyla ölçülür.
    assert.equal(yeni(f(4, '6.5')), null);
    assert.equal(yeni(f(3, '7')), '30.00');
  });

  test('TKL-26 indirim: aynı kart aynı miktarla iki satırdaysa her satır kendi eski fiyatıyla ölçülür', () => {
    const kalemler = [kalem(1, { malzemeNo: 7 }), kalem(2, { malzemeNo: 7 })];
    for (const once of [[v([f(1, '100'), f(2, '50')])], [v([f(2, '50'), f(1, '100')])]]) {
      assert.equal(fiyatIndirimi({ fiyatlar: [f(1, '60'), f(2, '50')], iskontoOrani: '0' }, once, kalemler), '26.67');
      assert.equal(fiyatIndirimi({ fiyatlar: [f(1, '100'), f(2, '50')], iskontoOrani: '0' }, once, kalemler), null);
    }
  });

  test('TKL-26 indirim: birimi boş kalem kartından, bir yanı kartsız kalem tanımından eşlenir', () => {
    const kalemler = [
      kalem(1, { malzemeNo: 7, birim: null }), kalem(2, { malzemeNo: 7 }),
      kalem(3, { malzemeNo: null, tanim: 'ORN Braket' }), kalem(4, { malzemeNo: 8, tanim: 'orn braket' }), kalem(5, { malzemeNo: 9, tanim: 'ORN Burç' }),
    ];
    const once = [v([f(1, '100'), f(3, '10')])];
    const yeni = (id: number, fiyat: string) => fiyatIndirimi({ fiyatlar: [f(id, fiyat)], iskontoOrani: '0' }, once, kalemler);
    assert.deepEqual([yeni(2, '80'), yeni(4, '5'), yeni(5, '1')], ['20.00', '50.00', null]);
  });

  test('TKL-26 tutar: iskonto öncesi, KDV hariç; sınıra eşit onaysız, bir kuruş üstü onaylı', () => {
    const kalemler = [kalem(1, { miktar: '3' }), kalem(2, { miktar: '0.5' })];
    assert.equal(araToplam([f(1, '33.3333'), f(2, '10.01')], kalemler), '105.01');
    const tl = (tutar: string) => ({ tutar, paraBirimi: 'TRY', kur: null });
    assert.equal(tutarNedeni(tl('100000.00'), tl('100000')), null);
    assert.deepEqual(tutarNedeni(tl('100000.01'), tl('100000.00')), { tutar: '100000.01', sinir: '100000.00', paraBirimi: 'TRY', kur: null, sinirKuru: null, kurGunu: null });
  });

  test('TKL-26 tutar: farklı para birimi TL üstünden karşılaştırılır; kur günü dövizin eski günü; kuru olmayan onaya gider', () => {
    const [bugun, dun] = ['2026-12-24', '2026-12-23'];
    const p = (tutar: string, paraBirimi: string, kur: string | null, tarih = bugun, eski = false) => ({ tutar, paraBirimi, kur: kur === null ? null : { kur, tarih, eski } });
    const sinir = p('100000.00', 'TRY', '1');
    assert.equal(tutarNedeni(p('2000.00', 'EUR', '50.000000', dun), sinir), null);
    assert.deepEqual(tutarNedeni(p('2000.01', 'EUR', '50.000000', dun), sinir),
      { tutar: '2000.01', sinir: '100000.00', paraBirimi: 'TRY', kur: '50.000000', sinirKuru: '1', kurGunu: dun });
    assert.equal(tutarNedeni(p('100000.00', 'TRY', '1'), p('2000.00', 'EUR', '50.000000')), null);
    assert.equal(tutarNedeni(p('100000.01', 'TRY', '1'), p('2000.00', 'EUR', '50.000000'))?.kurGunu, bugun);
    assert.equal(tutarNedeni(p('1250.00', 'USD', '40.000000'), p('1000.00', 'EUR', '50.000000', dun)), null);
    assert.equal(tutarNedeni(p('1250.01', 'USD', '40.000000'), p('1000.00', 'EUR', '50.000000', dun))?.kurGunu, dun);
    assert.deepEqual(tutarNedeni(p('1.00', 'EUR', null), sinir), { tutar: '1.00', sinir: '100000.00', paraBirimi: 'TRY', kur: null, sinirKuru: '1', kurGunu: null });
    const kursuz = tutarNedeni(p('1.00', 'TRY', '1'), p('1000.00', 'EUR', null));
    assert.deepEqual([kursuz?.kur, kursuz?.sinirKuru, kursuz?.kurGunu], ['1', null, null]);
    const eski = tutarNedeni(p('1.00', 'EUR', '50.000000', '2026-12-10', true), sinir)!;
    assert.deepEqual([eski.kur, eski.kurGunu, yalnizKurEski(eski)], ['50.000000', '2026-12-10', true]);
    assert.equal(yalnizKurEski(tutarNedeni(p('2000.01', 'EUR', '50.000000', '2026-12-10', true), sinir)!), false);
  });

  test('TKL-26 bildirim metni nedeni yazar; tutarı, sınırı ve indirimin yüzdesini yazmaz', () => {
    const tutar = { tutar: '777.00', sinir: '500.00', paraBirimi: 'TRY', kur: null, sinirKuru: null, kurGunu: null };
    assert.equal(onayNedeniMetni('15.00', { indirim: null, tutar: null }), '%15 iskonto');
    assert.equal(onayNedeniMetni('10', { indirim: '12.50', tutar: null }), 'önceki fiyata göre indirim');
    assert.equal(onayNedeniMetni('20', { indirim: '20.00', tutar }), '%20 iskonto, önceki fiyata göre indirim, tutar sınırı');
  });
});
