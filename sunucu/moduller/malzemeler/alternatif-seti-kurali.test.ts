import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alternatifOnceligi, kopyaAralikHatasi, setHatasi, setUyumu, setYakinlari, type OncelikGirdisi, type SetKarti, type SetNiteligiSatiri } from './alternatif/kurallar.ts';

// 3572 a: alternatif setinin saf eşleme kuralı ve K4 önceliği (ORN- örnek veri).
const kart = (ek: Partial<SetKarti> = {}): SetKarti => ({ form: 'cubuk', kalite: '6082', durum: 'T6', yuzey: 'Ham', standartlar: [], islemler: [], olcu: { d: 42, l: 3000 }, ...ek });
const liste = (nitelik: SetNiteligiSatiri['nitelik'], degerler: string[]): SetNiteligiSatiri => ({ nitelik, degerler, alt: null, ust: null });
const olcu = (nitelik: SetNiteligiSatiri['nitelik'], alt: number | null, ust: number | null): SetNiteligiSatiri => ({ nitelik, degerler: null, alt, ust });

describe('Alternatif seti kuralı (3572-1)', () => {
  test('alanda veya, alanlar arasında ve; boş uç sınırsız; ölçüsü olmayan kart uymaz', () => {
    const set = [liste('form', ['cubuk', 'boru']), liste('kalite', ['6082', '6061']), olcu('d', 40, 46)];
    assert.deepEqual(setUyumu(set, kart()), { uyar: true, neden: 'd 42 · kalite 6082' });
    assert.equal(setUyumu(set, kart({ kalite: '6060' })).uyar, false);
    assert.equal(setUyumu(set, kart({ olcu: { d: 46.0000001 } })).uyar, true);
    assert.deepEqual(setUyumu(set, kart({ olcu: { d: 47 } })), { uyar: false, neden: 'd 47' });
    assert.deepEqual(setUyumu([olcu('d', null, 50)], kart({ olcu: { a: 20 } })), { uyar: false, neden: 'd yok' });
    assert.equal(setUyumu([olcu('l', 2500, null)], kart()).uyar, true);
  });

  test('standart: kartın standartlarından biri yeter; kartta standart yoksa uymaz', () => {
    const set = [liste('standart', ['EN 755-2'])];
    assert.equal(setUyumu(set, kart({ standartlar: ['EN 573-3', 'EN 755-2'] })).uyar, true);
    assert.deepEqual(setUyumu(set, kart()), { uyar: false, neden: 'standart yok' });
  });

  test('doğrulama: boş set, yinelenen alan, listesiz değer, ters aralık', () => {
    assert.equal(setHatasi([])?.alan, 'nitelikler');
    assert.equal(setHatasi([olcu('d', 1, 2), olcu('d', 3, 4)])?.alan, 'nitelikler');
    assert.equal(setHatasi([{ nitelik: 'kalite', degerler: null, alt: 1, ust: null }])?.alan, 'kalite');
    assert.equal(setHatasi([liste('durum', ['T6', 'T6'])])?.alan, 'durum');
    assert.equal(setHatasi([olcu('d', null, null)])?.alan, 'd');
    assert.equal(setHatasi([olcu('d', 5, 4)])?.alan, 'd');
    assert.equal(setHatasi([liste('form', ['cubuk']), olcu('d', 4, 4)]), null);
  });

  test('K4: Önerilmesin > tekil > set > kural; eşdeğer en önde ve susturulamaz; iptal kart gelmez', () => {
    const k = (no: number) => ({ no, kod: `ORN-HM-${String(no)}`, ad: null });
    const g: OncelikGirdisi = {
      kullanimYeri: 'uretim',
      esdeger: [k(1)],
      secili: [
        { ...k(2), iptal: false, onerilmez: false, tur: 'tam', sira: 1, kullanimYerleri: ['talep'] },
        { ...k(3), iptal: false, onerilmez: true, tur: null, sira: null, kullanimYerleri: null },
        { ...k(6), iptal: true, onerilmez: false, tur: 'ust', sira: 2, kullanimYerleri: ['uretim'] },
        { ...k(1), iptal: false, onerilmez: true, tur: null, sira: null, kullanimYerleri: null },
      ],
      setler: [{ id: 9, ad: 'Set 1', tur: 'ust', sira: 0, kullanimYerleri: ['uretim'], uyanlar: [{ ...k(2), neden: 'd 42' }, { ...k(3), neden: 'd 43' }, { ...k(4), neden: 'd 44' }] }],
      kuraldan: [{ ...k(3), sonuc: 'ayni', nedenler: [] }, { ...k(4), sonuc: 'ayni', nedenler: [] }, { ...k(5), sonuc: 'sartli', nedenler: ['Kalite 6060 şartlı muadil'] }],
    };
    assert.deepEqual(alternatifOnceligi(g).map((x) => [x.no, x.tur, x.sonuc, x.setId]), [
      [1, 'esdeger', 'ayni', null], [4, 'set', 'icinde', 9], [5, 'alternatif', 'sartli', null],
    ]);
    assert.deepEqual(alternatifOnceligi({ ...g, kullanimYeri: 'talep' }).map((x) => [x.no, x.tur]), [[1, 'esdeger'], [2, 'secili'], [5, 'alternatif']]);
  });
});

// 3593: kip (birebir, pay, aralık) ve işlem; ana kart ORN-HM 6082 T6 d 40 boy 3000, işlemsiz.
describe('Alternatif kartı kipleri (3593)', () => {
  const ana = kart({ olcu: { d: 40, l: 3000 } });
  const kip = (nitelik: SetNiteligiSatiri['nitelik'], k: SetNiteligiSatiri['kip'], ek: Partial<SetNiteligiSatiri> = {}): SetNiteligiSatiri =>
    ({ nitelik, kip: k, degerler: null, alt: null, ust: null, payAlt: null, payUst: null, ...ek });

  test('birebir liste ve ölçü ana kartı izler; ana değişince sonuç da değişir', () => {
    const set = [kip('kalite', 'birebir'), kip('d', 'birebir')];
    assert.equal(setUyumu(set, kart({ olcu: { d: 40 } }), ana).uyar, true);
    assert.equal(setUyumu(set, kart({ olcu: { d: 42 } }), ana).uyar, false);
    assert.equal(setUyumu(set, kart({ kalite: '6061', olcu: { d: 40 } }), ana).uyar, false);
    assert.equal(setUyumu(set, kart({ olcu: { d: 42 } }), kart({ olcu: { d: 42 } })).uyar, true);
    assert.deepEqual(setUyumu(set, kart(), null), { uyar: false, neden: 'Ana kart okunamadı' });
  });

  test('pay ana ölçünün altı ve üstü; ana kartta ölçü yoksa set uymaz', () => {
    const set = [kip('d', 'pay', { payAlt: 0, payUst: 5 })];
    assert.equal(setUyumu(set, kart({ olcu: { d: 45 } }), ana).uyar, true);
    assert.equal(setUyumu(set, kart({ olcu: { d: 39.9 } }), ana).uyar, false);
    assert.equal(setUyumu(set, kart({ olcu: { d: 45.1 } }), ana).uyar, false);
    assert.deepEqual(setUyumu(set, kart(), kart({ olcu: { a: 20 } })), { uyar: false, neden: 'ana kartta d yok' });
  });

  test('işlem: istenenlerin hepsi kartta olmalı; birebirde işlemler aynı küme; eski kartta işlem satırı yoksa serbest', () => {
    const iki = [liste('islem', ['T6', 'eloksal'])];
    assert.equal(setUyumu(iki, kart({ islemler: ['eloksal', 'T6', 'kumlama'] })).uyar, true);
    assert.equal(setUyumu(iki, kart({ islemler: ['T6'] })).uyar, false);
    const birebir = [kip('islem', 'birebir')];
    assert.equal(setUyumu(birebir, kart(), ana).uyar, true);
    assert.deepEqual(setUyumu(birebir, kart({ islemler: ['eloksal'] }), ana), { uyar: false, neden: 'işlem eloksal' });
    assert.equal(setUyumu(birebir, kart({ islemler: ['eloksal'] }), kart({ islemler: ['eloksal'] })).uyar, true);
    assert.equal(setUyumu([liste('kalite', ['6082'])], kart({ islemler: ['eloksal'] })).uyar, true);
  });

  test('birebir listede ana değeri yoksa kartta da olmamalı', () => {
    const set = [kip('yuzey', 'birebir')];
    assert.equal(setUyumu(set, kart({ yuzey: null }), kart({ yuzey: null })).uyar, true);
    assert.equal(setUyumu(set, kart({ yuzey: 'Taşlanmış' }), kart({ yuzey: null })).uyar, false);
  });

  test('kip biçim hataları', () => {
    assert.equal(setHatasi([kip('kalite', 'birebir')]), null);
    assert.equal(setHatasi([kip('d', 'birebir')]), null);
    assert.equal(setHatasi([kip('d', 'pay', { payAlt: 0, payUst: 0 })]), null);
    assert.equal(setHatasi([kip('kalite', 'birebir', { degerler: ['6082'] })])?.alan, 'kalite');
    assert.equal(setHatasi([kip('kalite', 'pay', { payAlt: 1, payUst: 1 })])?.alan, 'kalite');
    assert.equal(setHatasi([kip('d', 'pay', { payAlt: 1 })])?.ileti, 'Aşağı ve yukarı payı girin (0 olabilir).');
    assert.equal(setHatasi([kip('d', 'pay', { payAlt: 1, payUst: 1, alt: 40 })])?.alan, 'd');
    assert.equal(setHatasi([kip('d', 'birebir', { alt: 40 })])?.alan, 'd');
    assert.equal(setHatasi([kip('d', 'aralik', { payAlt: 1, alt: 40 })])?.alan, 'd');
    assert.equal(setHatasi([kip('d', 'aralik', { alt: 48, ust: 45 })])?.ileti, 'En az en çoktan büyük olamaz.');
    assert.equal(setHatasi([kip('d', 'aralik', { alt: 40 })]), null);
  });
});

describe('Kopyada Aralık (3593, Risk K1)', () => {
  const d = (alt: number | null, ust: number | null, kip: SetNiteligiSatiri['kip'] = 'aralik'): SetNiteligiSatiri => ({ nitelik: 'd', kip, degerler: null, alt, ust });
  test('hedefin ölçüsü aralıkta ise geçer; dışında, ölçüsüz ya da tek uçlu sınırı aşan reddedilir; Birebir ve Pay bakılmaz', () => {
    assert.equal(kopyaAralikHatasi([d(40, 45)], { d: 42 }), null);
    assert.equal(kopyaAralikHatasi([d(40, 45, null)], { d: 45 }), null);
    assert.match(kopyaAralikHatasi([d(40, 45)], { d: 60 })!, /Ø 60 aralığın \(40–45\) dışında/);
    assert.match(kopyaAralikHatasi([d(null, 45)], { d: 50 })!, /en çok 45/);
    assert.match(kopyaAralikHatasi([d(40, 45)], {})!, /kartta Ø yok/);
    assert.equal(kopyaAralikHatasi([{ nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 5 }, { nitelik: 'kalite', degerler: ['6082'], alt: null, ust: null }], {}), null);
  });
});

describe('Ayrı standart alanları, UT ve sertifika (4280)', () => {
  const kip = (nitelik: SetNiteligiSatiri['nitelik'], k: SetNiteligiSatiri['kip'], degerler: string[] | null = null): SetNiteligiSatiri =>
    ({ nitelik, kip: k, degerler, alt: null, ust: null, payAlt: null, payUst: null });
  const ana = kart({ kimstd: 'EN ISO 683-1', mekstd: 'EN ISO 683-1', olcustd: 'EN 10060', ut: 'EN 10308 sınıf 3', sertifikalar: ['EN 10204 3.1'] });

  test('her alan yalnız kendi değerini okur: birebir ana kartı izler, listede değerlerden biri yeter', () => {
    const set = [kip('kimstd', 'birebir'), kip('mekstd', null, ['EN ISO 683-1', 'EN 10277']), kip('olcustd', 'birebir')];
    const aday = kart({ kimstd: 'EN ISO 683-1', mekstd: 'EN 10277', olcustd: 'EN 10060' });
    assert.equal(setUyumu(set, aday, ana).uyar, true);
    assert.deepEqual(setUyumu(set, kart({ ...aday, kimstd: 'ASTM A29' }), ana), { uyar: false, neden: 'kimyasal standart ASTM A29' });
    assert.deepEqual(setUyumu(set, kart({ ...aday, mekstd: 'ASTM A108' }), ana), { uyar: false, neden: 'mekanik standart ASTM A108' });
    assert.deepEqual(setUyumu([kip('kaplamastd', null, ['MIL-A-8625 Tip II'])], kart(), ana), { uyar: false, neden: 'kaplama standardı yok' });
    assert.equal(setUyumu([kip('ut', 'birebir')], kart({ ut: 'EN 10308 sınıf 3' }), ana).uyar, true);
  });

  test('birebir sertifikada ana kartın bütün sertifikaları kartta olmalı; fazlası olabilir (ana boşsa hepsi uyar); listede biri yeter', () => {
    const set = [kip('sertifika', 'birebir')];
    assert.equal(setUyumu(set, kart({ sertifikalar: ['EN 10204 3.1', 'EN 10204 2.2'] }), ana).uyar, true);
    assert.deepEqual(setUyumu(set, kart({ sertifikalar: ['EN 10204 2.2'] }), ana), { uyar: false, neden: 'sertifika EN 10204 2.2 (istenen EN 10204 3.1)' });
    assert.equal(setUyumu(set, kart(), ana).uyar, false);
    assert.equal(setUyumu(set, kart({ sertifikalar: ['EN 10204 3.1'] }), kart()).uyar, true, 'ana kartta sertifika yoksa fazla belge uymamaya sebep olmaz');
    assert.equal(setUyumu([kip('sertifika', null, ['EN 10204 3.1', 'EN 10204 3.2'])], kart({ sertifikalar: ['EN 10204 3.2'] }), ana).uyar, true);
    // Ana kart iki belge ister: biri yetmez, ikisi gerekir.
    const ikiBelge = kart({ sertifikalar: ['EN 10204 3.1', 'EN 10204 2.2'] });
    assert.deepEqual(setUyumu(set, kart({ sertifikalar: ['EN 10204 3.1'] }), ikiBelge), { uyar: false, neden: 'sertifika EN 10204 3.1 (istenen EN 10204 3.1, EN 10204 2.2)' });
    assert.equal(setUyumu(set, kart({ sertifikalar: ['EN 10204 2.2', 'EN 10204 3.1'] }), ikiBelge).uyar, true);
  });

  test('yakınlar: uyan ve ana kart gelmez; az tutmayan alanı olan önce, eşitse kart no; en çok verilen sayı kadar', () => {
    const set = [kip('kimstd', 'birebir'), kip('ut', 'birebir'), kip('sertifika', 'birebir')];
    const tam = { kimstd: 'EN ISO 683-1', ut: 'EN 10308 sınıf 3', sertifikalar: ['EN 10204 3.1'] };
    const a = (no: number, ek: Partial<SetKarti>) => ({ no, kod: null, ad: null, kart: kart({ ...tam, ...ek }) });
    const adaylar = [
      a(5, { kimstd: 'ASTM A29', ut: 'EN 10308 sınıf 2', sertifikalar: [] }),
      a(1, { kimstd: 'ASTM A29' }),
      a(4, { sertifikalar: [] }),
      a(3, { ut: 'EN 10308 sınıf 2', sertifikalar: [] }),
      a(2, {}),
      a(6, { ut: 'EN 10308 sınıf 2' }),
    ];
    const y = setYakinlari(set, { no: 1 }, adaylar, ana, 20);
    assert.deepEqual(y.map((x) => x.no), [4, 6, 3, 5]);
    assert.equal(y.find((x) => x.no === 3)!.neden, 'UT EN 10308 sınıf 2 · sertifika yok (istenen EN 10204 3.1)');
    const cok = Array.from({ length: 25 }, (_, i) => a(100 + i, { ut: 'EN 10308 sınıf 2' }));
    assert.deepEqual(setYakinlari(set, { no: 1 }, cok, ana, 20).map((x) => x.no), cok.slice(0, 20).map((x) => x.no));
    assert.deepEqual(setYakinlari([], { no: 1 }, adaylar, ana, 20), []);
  });

  test('b1: eski standart niteliği yalnız birleşik listeye bakar; ayrı alanlar onu genişletmez', () => {
    const set = [kip('standart', null, ['EN ISO 683-1'])];
    assert.deepEqual(setUyumu(set, kart({ kimstd: 'EN ISO 683-1', mekstd: 'EN ISO 683-1' })), { uyar: false, neden: 'standart yok' });
    assert.equal(setUyumu(set, kart({ standartlar: ['EN ISO 683-1'] })).uyar, true);
  });

  test('yeni alanlardan önce dondurulmuş ana kart (alanlar yok) boş kart gibi okunur', () => {
    const eski = kart();
    assert.equal(setUyumu([kip('kimstd', 'birebir')], kart(), eski).uyar, true);
    assert.deepEqual(setUyumu([kip('kimstd', 'birebir')], kart({ kimstd: 'EN ISO 683-1' }), eski), { uyar: false, neden: 'kimyasal standart EN ISO 683-1' });
  });
});
