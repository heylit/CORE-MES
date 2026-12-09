import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ALT, IZ_BELIRSIZ, IZ_KAPSAM, IZ_PPAP, birimAyni, elleKaynak, ikameKullanimi, kalan, kendiligindenOnay, onayNedeni, ppapUyarir, secimDenetle, type SecimGirdisi } from './kurallar.ts';

// 4280 D4 (UE-ALT 1-7, madde 11): emirde alternatif seçiminin saf kuralları. Tarihler sabit günlerdir.
const emir = { mamulNo: 10, firmaId: 5, bugun: '2026-06-15' };
const onay = (ek: Partial<NonNullable<SecimGirdisi['onay']>> = {}): NonNullable<SecimGirdisi['onay']> => ({
  id: 1, setId: 7, firmaId: 5, mamulNo: null, baslangic: '2026-01-01', bitis: '2026-12-31', miktarSiniri: 100, iptal: false, ozetDegisti: false, kullanilan: 0, ...ek,
});
const g = (ek: Partial<SecimGirdisi> = {}): SecimGirdisi => ({
  kosul: { sonuc: 'gecer', nedenler: [] }, setId: 7, belirsizKabul: false, kapsamDegistiKabul: false, onay: null, emir, miktar: 10,
  set: { miktarSiniri: null, kullanilan: 0 }, anaKullanilan: 0, kart: { onayli: true, birim: 'kg' }, anaBirim: 'KG ', ppap: false, ppapKabul: false, ...ek,
});
const ileti = (x: ReturnType<typeof secimDenetle>) => (x.tamam ? 'tamam' : x.ileti);

describe('4280 D4: emirde alternatif seçimi kuralları (UE-ALT)', () => {
  test('1: koşul dışı kart seçilmez; set dışı kart (koşulsuz) ve geçen kart seçilir', () => {
    assert.equal(ileti(secimDenetle(g({ kosul: { sonuc: 'gecmez', nedenler: ['Yalnız belirli mamullerde'] } }))), ALT.kosulDisi('Yalnız belirli mamullerde'));
    assert.deepEqual(secimDenetle(g()), { tamam: true, izler: [], onayId: null });
    assert.deepEqual(secimDenetle(g({ kosul: null, setId: null, set: null })), { tamam: true, izler: [], onayId: null });
  });

  test('2: belirsiz koşul kabulsüz reddedilir, kabulle geçer ve iz bırakır', () => {
    const b = { sonuc: 'belirsiz' as const, nedenler: ['Müşteri bilinmiyor'] };
    assert.equal(ileti(secimDenetle(g({ kosul: b }))), ALT.belirsiz('Müşteri bilinmiyor'));
    assert.deepEqual(secimDenetle(g({ kosul: b, belirsizKabul: true })), { tamam: true, izler: [IZ_BELIRSIZ], onayId: null });
  });

  test('3: onay isteyen sette onay zorunlu; başka set, iptal, müşterisiz emir, başka müşteri, başka mamul, süre ve kalan reddedilir', () => {
    const k = { kosul: { sonuc: 'onay-ister' as const, nedenler: ['Müşteri onayı gerekir'] } };
    assert.equal(ileti(secimDenetle(g(k))), ALT.onayGerekir);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ setId: 8 }) }))), ALT.onayBaskaSet);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ iptal: true }) }))), ALT.onayIptal);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay(), emir: { ...emir, firmaId: null } }))), ALT.musteriYok);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ firmaId: 6 }) }))), ALT.onayBaskaMusteri);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ mamulNo: 11 }) }))), ALT.onayBaskaMamul);
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ baslangic: '2026-07-01' }) }))), ALT.onayBaslamadi('2026-07-01'));
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ bitis: '2026-06-14' }) }))), ALT.onayBitti('2026-06-14'));
    assert.equal(ileti(secimDenetle(g({ ...k, onay: onay({ kullanilan: 95 }) }))), ALT.onayKalani('5', '10'));
    assert.deepEqual(secimDenetle(g({ ...k, onay: onay({ kullanilan: 90, mamulNo: 10 }) })), { tamam: true, izler: [], onayId: 1 });
    assert.deepEqual(secimDenetle(g({ ...k, onay: onay({ miktarSiniri: null, kullanilan: 1e6, bitis: null }) })), { tamam: true, izler: [], onayId: 1 }, 'sınırsız onay');
  });

  test('4: kapsamı değişmiş onay kabulsüz reddedilir, kabulle geçer ve iz bırakır', () => {
    const k = { kosul: { sonuc: 'onay-ister' as const, nedenler: [] }, onay: onay({ ozetDegisti: true }) };
    assert.equal(ileti(secimDenetle(g(k))), ALT.kapsamDegisti);
    assert.deepEqual(secimDenetle(g({ ...k, kapsamDegistiKabul: true })), { tamam: true, izler: [IZ_KAPSAM], onayId: 1 });
  });

  test('5, 6, 7: set sınırı, ana kart kullanımı, onaysız kart, birim farkı ve ihtiyaçsız bileşen reddedilir', () => {
    assert.equal(ileti(secimDenetle(g({ set: { miktarSiniri: 25, kullanilan: 20 } }))), ALT.setSiniri('5', '10'));
    assert.equal(ileti(secimDenetle(g({ set: { miktarSiniri: 25, kullanilan: 15 } }))), 'tamam');
    assert.equal(ileti(secimDenetle(g({ anaKullanilan: 0.5 }))), ALT.anaKullanildi);
    assert.equal(ileti(secimDenetle(g({ kart: { onayli: false, birim: 'kg' } }))), ALT.kartOnaysiz);
    assert.equal(ileti(secimDenetle(g({ kart: { onayli: true, birim: 'adet' } }))), ALT.birimFarkli);
    assert.equal(ileti(secimDenetle(g({ kart: { onayli: true, birim: null }, anaBirim: null }))), ALT.birimFarkli, 'boş birim eşleşmez');
    assert.equal(ileti(secimDenetle(g({ miktar: 0 }))), ALT.ihtiyacYok);
    assert.equal(birimAyni(' Kg', 'kG'), true);
  });

  test('r3: ikamenin kullanımı yazılan miktar ile bugünkü ihtiyacın büyüğü; kalan sınırsızda null, eksiye düşmez', () => {
    assert.equal(ikameKullanimi(10, 12), 12);
    assert.equal(ikameKullanimi(10, 4), 10);
    assert.equal(ikameKullanimi(null, 4), 4);
    assert.equal(kalan(null, 50), null);
    assert.equal(kalan(10, 50), 0);
  });

  test('madde 11: satın almada kapsamı değişmemiş, geçerli, kalanı yeten ve en erken biten onay seçilir; yoksa null', () => {
    const l = [
      onay({ id: 1, bitis: null }), onay({ id: 2, bitis: '2026-09-30' }), onay({ id: 3, bitis: '2026-08-31', kullanilan: 95 }),
      onay({ id: 4, bitis: '2026-07-31', ozetDegisti: true }), onay({ id: 5, bitis: '2026-07-15', iptal: true }),
    ];
    assert.equal(kendiligindenOnay(l, 7, emir, 10), 2);
    assert.equal(kendiligindenOnay(l.filter((o) => o.id >= 3), 7, emir, 10), 4, 'yalnız kapsamı değişmiş kalırsa o');
    assert.equal(kendiligindenOnay([onay({ firmaId: 9 })], 7, emir, 10), null);
    assert.equal(onayNedeni(onay(), 7, emir), null);
  });

  test('kaynak: elle seçimin kaynağı izleri taşır', () => {
    assert.equal(elleKaynak([]), 'Üretim emri');
    assert.equal(elleKaynak([IZ_BELIRSIZ, IZ_KAPSAM]), 'Üretim emri: koşul doğrulanamadı; onay kapsamı değişti');
  });

  test('UE-ALT-12 (D6a): onaylı ya da şartlı PPAP onaysız seçimde teyit ister, onaylı seçimde uyarmaz', () => {
    assert.equal(ppapUyarir('onaylandi'), true);
    assert.equal(ppapUyarir('sartli'), true);
    for (const d of ['hazirlaniyor', 'gonderildi', 'ret', null]) assert.equal(ppapUyarir(d), false, String(d));
    assert.equal(ileti(secimDenetle(g({ ppap: ppapUyarir('sartli') }))), ALT.ppap);
    assert.deepEqual(secimDenetle(g({ ppap: true, ppapKabul: true })), { tamam: true, izler: [IZ_PPAP], onayId: null });
    assert.deepEqual(secimDenetle(g({ ppap: true, kosul: null, setId: null, set: null, ppapKabul: true })), { tamam: true, izler: [IZ_PPAP], onayId: null });
    const onayli = g({ ppap: true, kosul: { sonuc: 'onay-ister', nedenler: [] }, onay: onay() });
    assert.deepEqual(secimDenetle(onayli), { tamam: true, izler: [], onayId: 1 });
  });
});
