import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { NEDEN_DUZELTME_YERI, PLANLANAMAMA_NEDENLERI } from '#paylasilan/sozlesme/planlanamama-sabitleri.ts';
import { adimKendiNedeni, adsizNeden, hedefsizMi, hedefYok, hedef, zamanNedeni, type NedenKaynagi, type NedenSecenegi, type ZamanAdayi } from './planlanamama-kurallar.ts';

// 2780: motorun 'zaman' nedeni (aday var, ufukta yer yok) aday tezgâhların ölçüsüyle tek nedene iner. Veriler uydurmadır.
const T1 = { tur: 'makine', id: 101, ad: 'Torna 1' } as const;
const T2 = { tur: 'makine', id: 102, ad: 'Torna 2' } as const;
const aday = (makine: ZamanAdayi['makine'], acikSaat: number, sureSaat = 4, personelYok = false): ZamanAdayi => ({ makine, acikSaat, sureSaat, personelYok });
const z = (adaylar: ZamanAdayi[], malzemeHazirSaat: number | null = null) => zamanNedeni({ ufukGun: 120, malzemeHazirSaat, adaylar });

describe('zaman nedeni (saf, 2780)', () => {
  test('PN-01: malzeme ufuk dışında hazırsa neden malzemedir (tezgâhtan önce)', () => {
    assert.deepEqual(z([aday(T1, 0)], 120 * 24), { kod: 'malzeme', metin: 'Malzemesi planlama ufkunda (120 gün) karşılanmıyor.', hedef: null });
    assert.deepEqual(z([aday(T1, 0)], Infinity).kod, 'malzeme');
    assert.notEqual(z([aday(T1, 0)], 120 * 24 - 1).kod, 'malzeme');
  });
  test('PN-02: hiçbir adayın ufukta açık saati yoksa takvim; tek aday adıyla, çok aday listeyle', () => {
    assert.deepEqual(z([aday(T1, 0)]), { kod: 'takvim-yok', metin: 'Torna 1 tezgâhının planlama ufkunda (120 gün) vardiyası yok.', hedef: T1 });
    assert.deepEqual(z([aday(T1, 0), aday(T2, 0)]).metin, 'Aday tezgâhların hiçbirinin planlama ufkunda (120 gün) vardiyası yok (Torna 1, Torna 2).');
  });
  test('PN-03: vardiyalı adayların hepsinde işçi yoksa kişi vardiyası; vardiyasız aday ölçüye girmez', () => {
    assert.deepEqual(z([aday(T1, 0), aday(T2, 100, 4, true)]), { kod: 'kisi-vardiyasiz', metin: 'Torna 2 tezgâhı için planlama ufkunda (120 gün) vardiyada çalışacak yetkin kişi yok.', hedef: T2 });
  });
  test('PN-04: işin süresi her uygun adayın açık süresinden uzunsa ufuk, en geniş tezgâhla', () => {
    const n = z([aday(T1, 10, 50), aday(T2, 20, 50)]);
    assert.deepEqual([n.kod, n.hedef], ['ufuk', T2]);
    assert.equal(n.metin, 'İşin süresi (50 sa) Torna 2 tezgâhının planlama ufkunda (120 gün) açık süresinden (20 sa) uzun.');
  });
  test('PN-11 (3501 a): takvim iki yıllık sınırındayken ileti ayardaki ufku değil iki yılı söyler', () => {
    const adaylar = [aday(T1, 10, 50), aday(T2, 20, 50)];
    assert.equal(zamanNedeni({ ufukGun: 730, takvimSinirda: true, malzemeHazirSaat: null, adaylar }).metin, 'İşin süresi (50 sa), Torna 2 tezgâhının önümüzdeki iki yıldaki açık süresinden (20 sa) uzun. Tezgâhın çalışma takvimini kontrol edin.');
    assert.equal(zamanNedeni({ ufukGun: 730, takvimSinirda: true, malzemeHazirSaat: null, adaylar: [aday(T1, 100)] }).metin, 'Torna 1 tezgâhı önümüzdeki iki yılda dolu.');
    assert.equal(zamanNedeni({ ufukGun: 480, takvimSinirda: false, malzemeHazirSaat: null, adaylar: [aday(T1, 100)] }).metin, 'Torna 1 tezgâhı planlama ufkunda (480 gün) dolu.');
  });
  test('PN-12 (3506): takvim süre sınırı yüzünden büyütülmediyse takvimle geçen neden bunu söyler; takvimle geçmeyen neden söylemez', () => {
    const EK = ' Hesap süresi yetmediği için plan iki yıla kadar uzatılamadı; bu iş daha ileri bir tarihe yerleşebilirdi. Yöneticinize bildirin.';
    const k = (g: Pick<Parameters<typeof zamanNedeni>[0], 'adaylar'> & { malzemeHazirSaat?: number }): string => zamanNedeni({ ufukGun: 240, malzemeHazirSaat: null, buyumeKesildi: true, ...g }).metin;
    assert.equal(k({ adaylar: [aday(T1, 100)] }), `Torna 1 tezgâhı planlama ufkunda (240 gün) dolu.${EK}`);
    assert.equal(k({ adaylar: [aday(T1, 10, 50)] }), `İşin süresi (50 sa) Torna 1 tezgâhının planlama ufkunda (240 gün) açık süresinden (10 sa) uzun.${EK}`);
    assert.equal(k({ adaylar: [aday(T1, 100)], malzemeHazirSaat: 240 * 24 }), `Malzemesi planlama ufkunda (240 gün) karşılanmıyor.${EK}`);
    assert.equal(k({ adaylar: [aday(T1, 0)] }), 'Torna 1 tezgâhının planlama ufkunda (240 gün) vardiyası yok.');
  });
  test('PN-05: süre sığıyor ama yer yoksa tezgâh doludur; adaysız ölçü bilinmiyor', () => {
    assert.deepEqual(z([aday(T1, 100)]), { kod: 'ufuk', metin: 'Torna 1 tezgâhı planlama ufkunda (120 gün) dolu.', hedef: T1 });
    assert.equal(z([aday(T1, 100), aday(T2, 100)]).metin, 'Aday tezgâhlar planlama ufkunda (120 gün) dolu (Torna 1, Torna 2).');
    assert.equal(z([]).kod, 'bilinmiyor');
  });
  test('4730: hedefi 0 olan başlamamış adım, hazırlık süresi olsa da, hedefsizdir; neden sıfırlayan adımı söyler', () => {
    const is = { durum: 'planli', adet: 10, adimAdedi: 0 };
    for (const x of [is, { durum: 'planli', adet: 0 }]) assert.equal(hedefsizMi(x), true, JSON.stringify(x));
    for (const x of [{ ...is, adimAdedi: 1 }, { ...is, durum: 'basladi' }, { durum: 'planli', adet: 10 }]) assert.equal(hedefsizMi(x), false, JSON.stringify(x));
    assert.deepEqual(hedefYok(10), { kod: 'hedef-yok', metin: 'Önceki adım (OP 10) sağlam parça vermeden bitti, işlenecek parça yok (hedef 0); sağlam yazılınca plana girer.', hedef: null });
    for (const x of [null, undefined]) assert.equal(hedefYok(x).metin, 'Adımın işleyeceği parça yok (hedef 0); parça gelince plana girer.');
  });
  test('PN-06: hedef yalnız pozitif tam sayı kimlikle kurulur; düzeltme tablosu her kodu kapsar', () => {
    assert.deepEqual(hedef('istasyon', '10', 'Torna'), { tur: 'istasyon', id: 10, ad: 'Torna' });
    for (const x of ['@3', 'kisi-5', 0, null, '']) assert.equal(hedef('makine', x, 'x'), null, String(x));
    assert.deepEqual(Object.keys(NEDEN_DUZELTME_YERI).sort(), [...PLANLANAMAMA_NEDENLERI].sort());
  });
});

// 5525: adımın kendi nedeni; önceki adımın beklediğinden ve motorun yer aramasından önce gelir.
describe('deftere yazılan neden (saf, 5525)', () => {
  test('kaynak, kişi ya da merkez adı taşıyan neden adsız yazılır; adsız neden olduğu gibi kalır', () => {
    const ad = 'Gizli ad', h = { tur: 'makine' as const, id: 1, ad };
    for (const kod of PLANLANAMAMA_NEDENLERI) {
      assert.ok(!adsizNeden({ kod, metin: `${ad} yok.`, hedef: h }).includes(ad), kod);
      assert.ok(!adsizNeden({ kod, metin: `${ad} yok.`, hedef: null, anilan: [h] }).includes(ad), kod);
      assert.equal(adsizNeden({ kod, metin: 'Olduğu gibi.', hedef: null }), 'Olduğu gibi.');
    }
  });
});

describe('adımın kendi nedeni (saf, 5525)', () => {
  const TORNA = { tur: 'istasyon', id: 10, ad: 'Torna' } as const, MERKEZ = { tur: 'is-merkezi', id: 1, ad: 'Talaşlı' } as const;
  const makine = (id: number, ek: Partial<NedenKaynagi> = {}): NedenKaynagi => ({ hedef: { tur: 'makine', id, ad: `T${String(id)}` }, aktif: true, gorunur: true, takvimVar: true, vardiyali: false, merkezdeAcik: false, ...ek });
  const kisi = (id: number, ek: Partial<NedenKaynagi> = {}): NedenKaynagi => ({ ...makine(id), hedef: { tur: 'kisi', id, ad: `Kişi ${String(id)}` }, takvimVar: false, vardiyali: true, merkezdeAcik: true, ...ek });
  const yer = (ek: Partial<NedenSecenegi> = {}): NedenSecenegi => ({ istasyon: TORNA, istasyonAktif: true, insanli: false, merkez: { hedef: MERKEZ, acik: true }, gorunur: true, sureVar: true, secili: null, kaynaklar: [makine(1)], ...ek });
  const elYeri = (kaynaklar: NedenKaynagi[], ek: Partial<NedenSecenegi> = {}) => yer({ insanli: true, kaynaklar, ...ek });
  const n = (...s: NedenSecenegi[]) => { const x = adimKendiNedeni(s); return x === null ? null : [x.kod, x.metin, x.hedef] as const; };

  test('her neden kendi cümlesi ve düzeltilecek yeriyle yazılır; eksiği olmayan adımın nedeni yoktur', () => {
    const vardiyasiz = { vardiyali: false, merkezdeAcik: false }, kapali = { hedef: MERKEZ, acik: false };
    const beklenen: [NedenSecenegi, ReturnType<typeof n>][] = [
      [yer(), null],
      [elYeri([kisi(1), kisi(2, vardiyasiz)]), null],
      [yer({ sureVar: false }), ['sure-bos', 'Adımın Torna istasyonundaki işlem süresi girilmemiş.', TORNA]],
      [yer({ istasyon: null, merkez: null, kaynaklar: [] }), ['istasyon-yok', 'Adıma istasyon ya da kaynak atanmamış.', null]],
      [yer({ istasyonAktif: false }), ['istasyon-pasif', 'Torna istasyonu pasif.', TORNA]],
      [yer({ secili: makine(2, { aktif: false }) }), ['makine-pasif', 'T2 makinesi kullanımda değil.', makine(2).hedef]],
      [yer({ secili: kisi(3, { aktif: false }) }), ['kisi-pasif', 'Kişi 3 kullanımda değil.', kisi(3).hedef]],
      [yer({ kaynaklar: [makine(1, { aktif: false })] }), ['makine-yok', 'Torna istasyonunda aktif makine yok.', TORNA]],
      [elYeri([]), ['yetkin-kisi-yok', 'Torna insanlı istasyonunda yetkin kişi tanımlı değil.', TORNA]],
      [yer({ merkez: kapali }), ['is-merkezi-kapali', 'Talaşlı iş merkezinde açık vardiya yok.', MERKEZ]],
      [yer({ kaynaklar: [makine(1, { takvimVar: false })] }), ['takvim-yok', 'T1 tezgâhının vardiyası tanımsız.', makine(1).hedef]],
      [elYeri([kisi(1, vardiyasiz)]), ['kisi-vardiyasiz', 'Torna istasyonundaki yetkin kişinin vardiyası seçilmedi.', kisi(1).hedef]],
      [elYeri([kisi(1, vardiyasiz), kisi(2, vardiyasiz)]), ['kisi-vardiyasiz', 'Torna istasyonundaki yetkin 2 kişinin hiçbirinin vardiyası seçilmedi.', TORNA]],
      [elYeri([kisi(1)], { secili: kisi(2, vardiyasiz) }), ['kisi-vardiyasiz', 'Kişi 2 kişisinin vardiyası seçilmedi.', kisi(2).hedef]],
      [elYeri([kisi(1, { merkezdeAcik: false })]), ['kisi-vardiyasiz', 'Kişi 1 için seçilen vardiya Talaşlı iş merkezinde açık değil.', kisi(1).hedef]],
      [elYeri([kisi(1, { merkezdeAcik: false }), kisi(2, vardiyasiz)]), ['kisi-vardiyasiz', 'Torna istasyonundaki yetkin 2 kişinin hiçbiri Talaşlı iş merkezinin açık vardiyalarında değil.', TORNA]],
      [elYeri([kisi(1, vardiyasiz)], { secili: makine(4) }), ['kisi-vardiyasiz', 'T4 makinesi insanlı Torna istasyonunda; istasyondaki yetkin kişilerin hiçbirinin vardiyası seçilmemiş.', TORNA]],
      [elYeri([], { secili: makine(4) }), ['yetkin-kisi-yok', 'T4 makinesi insanlı Torna istasyonunda; istasyonda yetkin kişi tanımlı değil.', TORNA]],
    ];
    for (const [s, b] of beklenen) assert.deepEqual(n(s), b, String(b?.[1]));
  });
  test('kişi birini düzeltince sonraki eksik görünür: süre, istasyon, makine, vardiya sırası', () => {
    const hepsi = { sureVar: false, istasyonAktif: false, kaynaklar: [makine(1, { aktif: false })], merkez: { hedef: MERKEZ, acik: false } };
    const kod = (ek: Partial<NedenSecenegi>) => n(yer({ ...hepsi, ...ek }))?.[0];
    assert.deepEqual([kod({}), kod({ sureVar: true }), kod({ sureVar: true, istasyonAktif: true }), kod({ sureVar: true, istasyonAktif: true, kaynaklar: [makine(1)] })],
      ['sure-bos', 'istasyon-pasif', 'makine-yok', 'is-merkezi-kapali']);
  });
  test('yapılabilecek bir alternatif varken neden yazılmaz; hiçbiri olmuyorsa ana yerin nedeni yazılır', () => {
    const alt = (ek: Partial<NedenSecenegi> = {}) => yer({ istasyon: { ...TORNA, id: 11, ad: 'Freze' }, ...ek });
    assert.equal(n(yer({ sureVar: false }), alt()), null);
    assert.equal(n(yer({ sureVar: false }), alt({ kaynaklar: [] }))?.[0], 'sure-bos');
    assert.equal(adimKendiNedeni([])?.kod, 'istasyon-yok');
  });
  test('kısıtlı kullanıcı göremediği kaynağın adını ve sayısını okumaz', () => {
    const YETKI = ['yetki-disi', 'Adımın kaynakları görebildiğiniz kaynaklar dışında.', null];
    const gizli = { gorunur: false }, vardiyasiz = { vardiyali: false, merkezdeAcik: false };
    assert.deepEqual(n(yer({ gorunur: false, istasyonAktif: false })), YETKI);
    assert.deepEqual(n(yer({ secili: makine(2, { aktif: false, ...gizli }) })), YETKI);
    assert.deepEqual(n(yer({ kaynaklar: [makine(1, gizli)] })), YETKI, 'yalnız görünmeyen makinede yapılabilir');
    assert.deepEqual(n(elYeri([kisi(1, vardiyasiz), kisi(2, { ...vardiyasiz, ...gizli })])), YETKI, 'sayı da yazılmaz');
    assert.equal(n(yer({ kaynaklar: [makine(1), makine(2, gizli)] })), null);
  });
});
