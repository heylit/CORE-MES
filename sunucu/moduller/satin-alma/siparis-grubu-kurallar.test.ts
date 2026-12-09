import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SIPARIS_GRUBU_ILETILERI, eslemeSayilirMi, siparisGrubuAyirmaReddi, grupBasligiDegisenler, logodakiGrupAyirmaReddi, siparisGrubuReddi, type SiparisGrubuAdayi } from './kurallar.ts';

// 4217-2 D2: sipariş grubu koşulları saf kuraldır; veritabanı testi akışı ayrıca sınar.
const aday = (ek: Partial<SiparisGrubuAdayi> = {}): SiparisGrubuAdayi => ({
  no: 'ORN-SP-1', siparisNo: '', grupId: null, firmaId: 7, paraBirimi: 'TRY', projeId: null, talepDurumu: 'siparis_verildi',
  logoKayitNo: null, logoDurumu: null, logoDenendi: false, kapatildi: false, teslimVar: false, kur: null, iskontoYuzdesi: '0', logoIzi: false, ...ek,
});

describe('siparisGrubuReddi', () => {
  test('Logo kuyruğunda hiç denenmemiş (bekliyor) sipariş gruplanır; denenmiş (hata durumu ya da deneme izi) gruplanmaz', () => {
    assert.equal(siparisGrubuReddi([aday({ logoDurumu: 'bekliyor' }), aday({ logoDurumu: 'bekliyor' })], 2), null);
    assert.equal(siparisGrubuReddi([aday({ logoDurumu: 'bekliyor' }), aday({ no: 'B', logoDurumu: 'hata' })], 2), SIPARIS_GRUBU_ILETILERI.denendi('B'));
    assert.equal(siparisGrubuReddi([aday({ logoDurumu: 'bekliyor', logoDenendi: true }), aday()], 2), SIPARIS_GRUBU_ILETILERI.denendi('ORN-SP-1'));
  });
  test('4217 D2b: Logo gönderimi açıkken de grup kurulur; giden izi olan sipariş ve kur/iskontosu farklı üyeler gruplanmaz', () => {
    assert.equal(siparisGrubuReddi([aday(), aday({ no: 'B', logoIzi: true })], 2), SIPARIS_GRUBU_ILETILERI.logoIzi('B'), '4217 D2b: giden izi olan sipariş gruplanmaz');
    assert.equal(siparisGrubuReddi([aday({ iskontoYuzdesi: '5' }), aday()], 2), SIPARIS_GRUBU_ILETILERI.kurIskonto);
    assert.equal(siparisGrubuReddi([aday({ kur: '34.5' }), aday({ kur: '34.50' })], 2), null, 'aynı kur farklı yazım');
    assert.equal(siparisGrubuReddi([aday({ kur: '34.5' }), aday({ kur: '35' })], 2), SIPARIS_GRUBU_ILETILERI.kurIskonto);
    assert.equal(siparisGrubuReddi([aday(), aday()], 2), null);
  });
  test('aynı tedarikçi, para birimi ve proje (hepsi projesiz dahil) birleşir', () => {
    assert.equal(siparisGrubuReddi([aday(), aday({ no: 'ORN-SP-2' })], 2), null);
    assert.equal(siparisGrubuReddi([aday({ projeId: 3 }), aday({ projeId: 3 })], 2), null);
  });
  test('sayı sınırı: 2 altı ve 20 üstü reddedilir; okunamayan sipariş yok sayılır', () => {
    assert.equal(siparisGrubuReddi([aday()], 1), SIPARIS_GRUBU_ILETILERI.azCok(2, 20));
    assert.equal(siparisGrubuReddi([aday()], 21), SIPARIS_GRUBU_ILETILERI.azCok(2, 20));
    assert.equal(siparisGrubuReddi([aday()], 2), SIPARIS_GRUBU_ILETILERI.yok);
  });
  test('farklı tedarikçi, para birimi ve proje reddedilir; projeli ile projesiz de farklıdır', () => {
    assert.equal(siparisGrubuReddi([aday(), aday({ firmaId: 8 })], 2), SIPARIS_GRUBU_ILETILERI.tedarikci);
    assert.equal(siparisGrubuReddi([aday(), aday({ firmaId: null })], 2), SIPARIS_GRUBU_ILETILERI.tedarikci);
    assert.equal(siparisGrubuReddi([aday(), aday({ paraBirimi: 'USD' })], 2), SIPARIS_GRUBU_ILETILERI.paraBirimi);
    assert.equal(siparisGrubuReddi([aday({ projeId: 3 }), aday({ projeId: 4 })], 2), SIPARIS_GRUBU_ILETILERI.proje);
    assert.equal(siparisGrubuReddi([aday({ projeId: 3 }), aday()], 2), SIPARIS_GRUBU_ILETILERI.proje);
  });
  test('Logo\'ya gönderilmiş, teslim, iptal, kapatma ve başka grup reddedilir', () => {
    assert.equal(siparisGrubuReddi([aday({ logoKayitNo: 'L1' }), aday()], 2), SIPARIS_GRUBU_ILETILERI.logoda('ORN-SP-1'));
    assert.equal(siparisGrubuReddi([aday(), aday({ no: 'B', logoDurumu: 'gonderildi' })], 2), SIPARIS_GRUBU_ILETILERI.logoda('B'));
    assert.equal(siparisGrubuReddi([aday({ teslimVar: true }), aday()], 2), SIPARIS_GRUBU_ILETILERI.teslimli('ORN-SP-1'));
    assert.equal(siparisGrubuReddi([aday({ talepDurumu: 'iptal' }), aday()], 2), SIPARIS_GRUBU_ILETILERI.kapali('ORN-SP-1'));
    assert.equal(siparisGrubuReddi([aday({ kapatildi: true }), aday()], 2), SIPARIS_GRUBU_ILETILERI.kapali('ORN-SP-1'));
    assert.equal(siparisGrubuReddi([aday({ grupId: 'g' }), aday()], 2), SIPARIS_GRUBU_ILETILERI.grupta('ORN-SP-1'));
  });
});

describe('siparisGrubuAyirmaReddi', () => {
  test('Logo\'ya gitmemiş ve izsiz duran açık grup serbesttir; Logo kaydı, gönderilmiş ya da giden izi olan ve iptal grup reddedilir', () => {
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: null, logoKayitNo: null }), null);
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: 'bekliyor', logoKayitNo: null }), null, '4217 D2b: kuyrukta denenmemiş grup ayrılır');
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: 'bekliyor', logoKayitNo: null }, true), SIPARIS_GRUBU_ILETILERI.logoGrubu, 'giden izi var');
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: 'hata', logoKayitNo: null }), null, '4217 D2b-1 Risk 2: izsiz duran grup ayrılır');
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: 'hata', logoKayitNo: null }, true), SIPARIS_GRUBU_ILETILERI.logoGrubu, 'izli duran grup');
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'acik', logoDurumu: 'gonderildi', logoKayitNo: 'L1' }), SIPARIS_GRUBU_ILETILERI.logoGrubu);
    assert.equal(siparisGrubuAyirmaReddi({ durum: 'iptal', logoDurumu: null, logoKayitNo: null }), SIPARIS_GRUBU_ILETILERI.grupIptal);
  });
});

describe('4217 D2b-1 (Risk 1): grupBasligiDegisenler', () => {
  const t = (q: Record<string, unknown>, sabit: { paraBirimi: string; kur: string }[] = []) => ({ kalemler: [], teklifler: [{ id: 'q1', firmaId: 1, paraBirimi: 'USD', kur: '30', iskontoYuzdesi: '0', fiyatlar: [], ...q }], karar: { sabitKurlar: sabit } }) as never;
  test('firma, para birimi, etkin kur ve iskonto değişeni bulur; ondalık yazımı ve sabit kur varken teklif kuru fark değildir', () => {
    assert.deepEqual(grupBasligiDegisenler(t({}), t({ firmaId: 2 }), ['q1']), ['q1']);
    assert.deepEqual(grupBasligiDegisenler(t({}), t({ paraBirimi: 'EUR' }), ['q1']), ['q1']);
    assert.deepEqual(grupBasligiDegisenler(t({}), t({ kur: '31' }), ['q1']), ['q1']);
    assert.deepEqual(grupBasligiDegisenler(t({}), t({ iskontoYuzdesi: '5' }), ['q1']), ['q1']);
    assert.deepEqual(grupBasligiDegisenler(t({}), t({ iskontoYuzdesi: '0.00', kur: '30.0' }), ['q1']), []);
    assert.deepEqual(grupBasligiDegisenler(t({}, [{ paraBirimi: 'USD', kur: '32' }]), t({ kur: '31' }, [{ paraBirimi: 'USD', kur: '32' }]), ['q1']), [], 'etkin kur sabit kur');
    assert.deepEqual(grupBasligiDegisenler(t({}, [{ paraBirimi: 'USD', kur: '32' }]), t({}, [{ paraBirimi: 'USD', kur: '33' }]), ['q1']), ['q1'], 'sabit kur değişti');
    assert.deepEqual(grupBasligiDegisenler(t({ paraBirimi: 'TRY', kur: '1' }), t({ paraBirimi: 'TRY', kur: '2' }), ['q1']), [], "TRY'de kur yok");
  });
});

describe('4217 D2b-2: logodakiGrupAyirmaReddi', () => {
  test('sürerken ikinci istek, teslimli üye ve iptal grup reddedilir; hata sonrası yeniden istek serbest', () => {
    assert.equal(logodakiGrupAyirmaReddi({ durum: 'acik', logoIptalDurumu: null, no: 'ORN-G1' }, false), null);
    assert.equal(logodakiGrupAyirmaReddi({ durum: 'acik', logoIptalDurumu: 'hata', no: 'ORN-G1' }, false), null);
    assert.equal(logodakiGrupAyirmaReddi({ durum: 'acik', logoIptalDurumu: 'bekliyor', no: 'ORN-G1' }, false), SIPARIS_GRUBU_ILETILERI.ayirmaSuruyor('ORN-G1'));
    assert.equal(logodakiGrupAyirmaReddi({ durum: 'acik', logoIptalDurumu: null, no: 'ORN-G1' }, true), SIPARIS_GRUBU_ILETILERI.ayirmaTeslim('ORN-G1'));
    assert.equal(logodakiGrupAyirmaReddi({ durum: 'iptal', logoIptalDurumu: null, no: 'ORN-G1' }, false), SIPARIS_GRUBU_ILETILERI.grupIptal);
  });
});

describe('4217 D4: eslemeSayilirMi', () => {
  test('belgenin kendi siparişi her zaman; grup üyesi yalnız açık grup kümesindeyken; başka sipariş hiç', () => {
    assert.equal(eslemeSayilirMi('t1:q1', 't1:q1', new Set()), true);
    assert.equal(eslemeSayilirMi('t2:q2', 't1:q1', new Set()), false, 'grup yok');
    assert.equal(eslemeSayilirMi('t2:q2', 't1:q1', new Set(['t1:q1', 't2:q2'])), true, 'açık grup üyesi');
    assert.equal(eslemeSayilirMi('t3:q3', 't1:q1', new Set(['t1:q1', 't2:q2'])), false, 'grup dışı');
  });
});
