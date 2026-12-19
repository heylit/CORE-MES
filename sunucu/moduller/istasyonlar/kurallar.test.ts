import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SecimSatiri } from './kurallar.ts';
import { KAYNAK_BOS, etkinUretimKaynagi, ikisiGecisiMi, isMerkeziIzinliMi, kaynakSecimiIhlali, istasyonElleKapanisIhlali, smartesUretirMi, istasyonuKalkanMakineler, kapasiteKaynagiCoz, kisiteEklenemeyenler, kullanimdaIletisi, makineYetkinligiReddi, secimGruplari, sentYuzdeMetni, tekrarsiz, yetkinlikDegisiklikleri, yetkinlikUygula } from './kurallar.ts';

const satir = (id: number, kod: string, isMerkeziId: number, isMerkeziKod: string, aktif = true): SecimSatiri => ({
  id, kod, ad: `Ad ${kod}`, isMerkeziId, tip: 'talasli', aktif, isMerkeziKod, isMerkeziAd: `Merkez ${isMerkeziKod}`,
});

describe('kişi iş merkezi kısıtı (kural)', () => {
  test('ARK-IST-12: liste boşsa ya da kısıt yoksa her iş merkezi izinlidir; doluysa yalnız listedekiler', () => {
    assert.equal(isMerkeziIzinliMi(null, 5), true);
    assert.equal(isMerkeziIzinliMi([], 5), true);
    assert.equal(isMerkeziIzinliMi([1, 2], 2), true);
    assert.equal(isMerkeziIzinliMi([1, 2], 5), false);
  });

  test('ARK-IST-09: kısıta yalnız aktif iş merkezi eklenir; listede zaten olan pasif satır korunur', () => {
    assert.deepEqual(kisiteEklenemeyenler([1, 2, 3], [2], [1]), [3]);
    assert.deepEqual(kisiteEklenemeyenler([1, 2], [2], [1]), []);
    assert.deepEqual(kisiteEklenemeyenler([9], [], []), [9]);
  });

  test('tekrarlı kimlikler teke iner', () => {
    assert.deepEqual(tekrarsiz([3, 1, 3, 1]), [3, 1]);
  });
});

describe('seçim listesi (kural)', () => {
  const hepsi = [
    satir(1, 'B-2', 20, 'IM-B'),
    satir(2, 'A-2', 10, 'IM-A'),
    satir(3, 'A-1', 10, 'IM-A'),
    satir(4, 'A-3', 10, 'IM-A', false),
    satir(5, 'C-1', 30, 'IM-C', false),
  ];

  test('ARK-IST-16: iş merkezine göre gruplanır, sıra kodla; pasif istasyon (ARK-IST-09) ve boş grup görünmez', () => {
    const gruplar = secimGruplari(hepsi, null);
    assert.deepEqual(gruplar.map((g) => [g.isMerkeziKod, g.istasyonlar.map((i) => i.kod)]), [
      ['IM-A', ['A-1', 'A-2']],
      ['IM-B', ['B-2']],
    ]);
    assert.equal(gruplar[0]?.isMerkeziAd, 'Merkez IM-A');
  });

  test('ARK-IST-13: kısıtlı kişi yalnız kendi iş merkezlerinin istasyonlarını görür; boş liste hepsini', () => {
    assert.deepEqual(secimGruplari(hepsi, [20]).map((g) => g.isMerkeziKod), ['IM-B']);
    assert.deepEqual(secimGruplari(hepsi, []).map((g) => g.isMerkeziKod), ['IM-A', 'IM-B']);
  });
});

describe('istasyon kapasite kaynağı (kural, kart #1146)', () => {
  test('girilmemiş kaynak makine sayılır ve varsayılan diye işaretlenir; girilmiş kaynak olduğu gibi döner', () => {
    assert.deepEqual(kapasiteKaynagiCoz(null), { kaynak: 'makine', varsayilan: true });
    assert.deepEqual(kapasiteKaynagiCoz('insan'), { kaynak: 'insan', varsayilan: false });
    assert.deepEqual(kapasiteKaynagiCoz('makine'), { kaynak: 'makine', varsayilan: false });
  });

  test('yüzde toplamı iki ondalıklı metindir', () => {
    assert.equal(sentYuzdeMetni(0), '0.00');
    assert.equal(sentYuzdeMetni(15000), '150.00');
    assert.equal(sentYuzdeMetni(1205), '12.05');
  });
});

describe('toplu yetkinlik (565 a)', () => {
  test('değişiklik kişi başına toplanır, aynı istasyonda son değişiklik geçerli; mevcut listeye eklenir ve çıkarılır', () => {
    const m = yetkinlikDegisiklikleri([
      { kisiId: 1, istasyonId: 10, yetkin: true }, { kisiId: 2, istasyonId: 10, yetkin: false }, { kisiId: 1, istasyonId: 10, yetkin: false }, { kisiId: 1, istasyonId: 11, yetkin: true },
    ]);
    assert.deepEqual([...m.keys()], [1, 2]);
    assert.deepEqual(yetkinlikUygula([10, 12], m.get(1)!), [12, 11]);
    assert.deepEqual(yetkinlikUygula([10], m.get(2)!), []);
  });
});

describe('makine yetkinliği (563 c)', () => {
  test('yalnız yetkin olunan istasyonun var olan, aktif makinesi; istasyonsuz makine verilmez', () => {
    assert.equal(makineYetkinligiReddi({ istasyonId: 10, aktif: true }, [10]), null);
    assert.match(makineYetkinligiReddi({ istasyonId: 11, aktif: true }, [10]) ?? '', /önce makinenin istasyonunda/);
    assert.match(makineYetkinligiReddi({ istasyonId: null, aktif: true }, [10]) ?? '', /önce makinenin istasyonunda/);
    assert.match(makineYetkinligiReddi({ istasyonId: 10, aktif: false }, [10]) ?? '', /aktif makine/);
    assert.match(makineYetkinligiReddi(undefined, [10]) ?? '', /aktif makine/);
  });

  test('istasyon yetkinliği kalkınca yalnız o istasyondaki makine kayıtları kalkar', () => {
    assert.deepEqual(istasyonuKalkanMakineler([{ makineId: 1, istasyonId: 10 }, { makineId: 2, istasyonId: 11 }, { makineId: 3, istasyonId: null }], [10]), [1]);
  });
});

describe('3760: üretim kaynağı makinede çözülür', () => {
  const t = (s: string) => new Date(`2026-11-${s}Z`);
  const istasyon = { kaynak: 'smartes' as const, elle: false, gecerlilik: t('20T08:00:00') };
  test('makine seçmişse onunki; istasyona uyuyorsa istasyonunki, geçerlilik ikisinin geç olanı', () => {
    assert.deepEqual(etkinUretimKaynagi(istasyon, { kaynak: 'terminal', elle: true, gecerlilik: t('21T08:00:00') }), { kaynak: 'terminal', elle: true, gecerlilik: t('21T08:00:00') });
    assert.deepEqual(etkinUretimKaynagi(istasyon, { kaynak: null, elle: null, gecerlilik: t('22T08:00:00') }), { kaynak: 'smartes', elle: false, gecerlilik: t('22T08:00:00') });
    assert.deepEqual(etkinUretimKaynagi(istasyon, { kaynak: null, elle: null, gecerlilik: t('19T08:00:00') }), { kaynak: 'smartes', elle: false, gecerlilik: t('20T08:00:00') });
    assert.deepEqual(etkinUretimKaynagi({ kaynak: 'terminal', elle: true, gecerlilik: null }, null), { kaynak: 'terminal', elle: true, gecerlilik: null });
    assert.deepEqual(etkinUretimKaynagi(istasyon, { kaynak: 'yok', elle: true, gecerlilik: t('21T08:00:00') }), { kaynak: 'yok', elle: true, gecerlilik: t('21T08:00:00') }, 'makinenin elle seçimi kaynağıyla birlikte');
  });
  test('komutun makinesi belliyse o makineler; değilse istasyonun bütün makineleri SmartES ise; makinesiz istasyonda istasyonunki', () => {
    const makineler = new Map([
      [1, { kaynak: null, elle: null, gecerlilik: null, istasyonId: 10 }],
      [2, { kaynak: 'terminal' as const, elle: true, gecerlilik: t('21T08:00:00'), istasyonId: 10 }],
    ]);
    assert.equal(smartesUretirMi(istasyon, makineler, 10, [1]), true);
    assert.equal(smartesUretirMi(istasyon, makineler, 10, [2]), false);
    assert.equal(smartesUretirMi(istasyon, makineler, 10, [1, 2]), true, 'seçimde SmartES makinesi varsa iş SmartES\'tendir');
    assert.equal(smartesUretirMi(istasyon, makineler, 10, []), false, 'bir makine terminaldeyse makinesiz komut açık kalır');
    assert.equal(smartesUretirMi(istasyon, new Map([[1, makineler.get(1)!]]), 10, []), true);
    assert.equal(smartesUretirMi(istasyon, makineler, 11, []), true, 'makinesiz istasyon');
    assert.equal(smartesUretirMi({ kaynak: 'terminal', elle: true, gecerlilik: null }, makineler, 11, []), false);
  });
  test('4248 K: ikisi SmartES sahibi sayılmaz (terminal açık, sahip çalışmada); yok yalnız elle açıkken; ikisi geçişi', () => {
    assert.equal(smartesUretirMi({ kaynak: 'ikisi', elle: false, gecerlilik: t('20T08:00:00') }, new Map(), 11, []), false);
    const ikisiMakine = new Map([[3, { kaynak: 'ikisi' as const, elle: true, gecerlilik: t('21T08:00:00'), istasyonId: 10 }]]);
    assert.equal(smartesUretirMi({ kaynak: 'terminal', elle: true, gecerlilik: null }, ikisiMakine, 10, [3]), false, 'makine yolunda da ikisi SmartES sayılmaz');
    assert.equal(smartesUretirMi({ kaynak: 'terminal', elle: true, gecerlilik: null }, ikisiMakine, 10, []), false);
    assert.equal(kaynakSecimiIhlali('yok', false), KAYNAK_BOS);
    assert.equal(kaynakSecimiIhlali('yok', null), KAYNAK_BOS);
    assert.equal(kaynakSecimiIhlali('yok', true), null);
    assert.equal(kaynakSecimiIhlali('smartes', false), null);
    assert.equal(kaynakSecimiIhlali(null, null), null, 'makine istasyona uyar');
    assert.deepEqual([ikisiGecisiMi('terminal', 'ikisi'), ikisiGecisiMi('ikisi', 'smartes'), ikisiGecisiMi('terminal', 'smartes'), ikisiGecisiMi('ikisi', 'ikisi')], [true, true, false, false]);
  });
  test('4248 K: makinede boş elle istasyonun elle seçimine uyar; istasyon elle kapanınca ona uyan yok makinesi kaynaksız kalamaz', () => {
    const ist = { kaynak: 'terminal' as const, elle: true, gecerlilik: null };
    assert.equal(etkinUretimKaynagi(ist, { kaynak: 'smartes', elle: null, gecerlilik: null }).elle, true);
    assert.equal(etkinUretimKaynagi({ ...ist, elle: false }, { kaynak: 'smartes', elle: null, gecerlilik: null }).elle, false);
    assert.equal(etkinUretimKaynagi(ist, { kaynak: 'smartes', elle: false, gecerlilik: null }).elle, false);
    assert.equal(istasyonElleKapanisIhlali(false, [{ kaynak: 'yok', elle: null }]), KAYNAK_BOS);
    assert.equal(istasyonElleKapanisIhlali(false, [{ kaynak: 'yok', elle: true }, { kaynak: null, elle: null }]), null);
    assert.equal(istasyonElleKapanisIhlali(true, [{ kaynak: 'yok', elle: null }]), null);
  });
});

describe('silme reddi iletisi (kural)', () => {
  test('engelleyen tablo tanıdık adla söylenir; bilinmeyen ya da boş tablo genel iletiye düşer, ham ad cevaba girmez', () => {
    assert.equal(kullanimdaIletisi('uretim_emri'), 'Kullanımdaki kayıt silinemez; pasife alın. Kullanıldığı yer: Üretim emirleri (başka yerlerde de olabilir).');
    assert.equal(kullanimdaIletisi('yeni_tablo'), 'Kullanımdaki kayıt silinemez; pasife alın.');
    assert.equal(kullanimdaIletisi(null), 'Kullanımdaki kayıt silinemez; pasife alın.');
  });
});
