import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LOGODAN_ALMA_ILETILERI as I, LOGODAN_PROJE_ILETILERI as P, logodanAlmaDegerlendir, logodanProjeDegerlendir, type AlmaBaglami } from './logodan-alma-kurallari.ts';
import type { SatisSiparisiIcerigi, SatisSiparisiSatiri } from './satis-siparisi-sozlesmesi.ts';

// 4174 (saf, veritabanısız): her eksik türü kaydı "eksikli" yapar; eksikli kayıtta gövde, Logo satır listesi ve proje yoktur.
const satir = (o: Partial<SatisSiparisiSatiri> = {}): SatisSiparisiSatiri => ({
  logoKayitNo: 11, siraNo: 1, hizmet: false, kod: 'ORN-MLZ-1', birim: 'ADET', miktar: '10', sevkEdilen: '0', kapali: false, iptal: false,
  fiyat: '100', tutar: '1000', kdvOrani: '20', termin: '2026-12-20', sevkler: [], ...o,
});
const siparis = (o: Partial<SatisSiparisiIcerigi> = {}): SatisSiparisiIcerigi => ({
  logoKayitNo: 1, siparisNo: 'ORN-SS-1', tarih: '2026-12-01', belgeNo: null, musteriSiparisNo: 'ORN-PO-1', cariKodu: 'ORN-ALICI-1', durum: 4, iptal: false,
  dovizTuru: null, kur: null, brut: '1000', iskonto: '0', kdv: '200', net: '1200', dovizNet: null, odemePlani: null, proje: null, degisme: null,
  satirlar: [satir()], ...o,
});
const KART = { no: 7, kod: 'ORN-MLZ-1', ad: 'ORN Mil', birim: 'ADET', aktif: true };
const baglam = (o: Partial<AlmaBaglami> = {}): AlmaBaglami => ({
  firma: { id: 3, ad: 'ORN Makine', aktif: true }, kartlar: new Map([['ORN-MLZ-1', KART]]), core: null, proje: null, musteriNoKullanan: null, ...o,
});
const eksikli = (s: SatisSiparisiIcerigi, b: AlmaBaglami, ileti: string | RegExp): void => {
  const r = logodanAlmaDegerlendir(s, b, true);
  assert.equal(r.kayit.durum, 'eksikli');
  assert.equal(r.govde, null);
  assert.deepEqual(r.satirKayitNolari, []);
  assert.equal(r.projeId, null);
  if (typeof ileti === 'string') assert.ok(r.kayit.eksikler.includes(ileti), `${ileti} / ${r.kayit.eksikler.join(' | ')}`);
  else assert.match(r.kayit.eksikler.join(' | '), ileti);
};

describe('4174 Logo satış siparişi alma kuralı (saf)', () => {
  test('eksiksiz kayıt alınabilir; gövde Logo satırlarından, sevk edilen düşülür ve not olur (4464 a)', () => {
    const r = logodanAlmaDegerlendir(siparis({ satirlar: [satir({ sevkEdilen: '4' })] }), baglam(), true);
    assert.equal(r.kayit.durum, 'alinabilir');
    assert.deepEqual(r.kayit.eksikler, []);
    assert.deepEqual(r.satirKayitNolari, [11]);
    assert.deepEqual(r.govde, {
      firmaId: 3, musteriSiparisNo: 'ORN-PO-1', siparisTarihi: '2026-12-01', termin: '2026-12-20', paraBirimi: 'TRY', kdvOrani: '20', aciklama: 'Logo\'dan alındı: ORN-SS-1.',
      satirlar: [{ malzemeNo: 7, miktar: '6', birimFiyat: '100', termin: '2026-12-20', aciklama: 'Logo\'da toplam 10, sevk 4' }],
    });
    assert.deepEqual(r.kayit.satirlar.map((x) => [x.miktar, x.sevkEdilen, x.durum]), [['10', '4', 'eslesti']]);
  });
  test('4464 a: sevk 0 ve null tam miktar; ondalıklı kısmi sevk kalan; tamamı ya da fazla sevkli satır alınmaz; hepsi sevkliyse açık satır yok', () => {
    const govdeMiktari = (sevkEdilen: string, miktar = '10') =>
      logodanAlmaDegerlendir(siparis({ satirlar: [satir({ miktar, sevkEdilen })] }), baglam(), true).govde?.satirlar.map((x) => x.miktar);
    assert.deepEqual(govdeMiktari('0'), ['10']);
    assert.deepEqual(govdeMiktari('2.5'), ['7.5']);
    const kismi = logodanAlmaDegerlendir(siparis({ satirlar: [satir({ sevkEdilen: '2.5' })] }), baglam(), true);
    assert.ok(kismi.kayit.bilgiler.includes(I.kismenSevk('ORN-MLZ-1', '10', '2.5', '7.5', 'ADET')), kismi.kayit.bilgiler.join(' | '));
    const karisik = logodanAlmaDegerlendir(siparis({ satirlar: [satir(), satir({ logoKayitNo: 12, sevkEdilen: '10' }), satir({ logoKayitNo: 13, sevkEdilen: '12' })] }), baglam(), true);
    assert.equal(karisik.kayit.durum, 'alinabilir');
    assert.deepEqual(karisik.satirKayitNolari, [11]);
    assert.deepEqual(karisik.kayit.satirlar.map((x) => x.durum), ['eslesti', 'sevk-edildi', 'sevk-edildi']);
    assert.ok(karisik.kayit.bilgiler.includes(I.sevkEdildi('ORN-MLZ-1')));
    eksikli(siparis({ satirlar: [satir({ sevkEdilen: '10' }), satir({ logoKayitNo: 12, sevkEdilen: '11' })] }), baglam(), I.acikSatirYok);
  });
  test('4464 a: tamamı sevkli satır hizmet ya da CORE\'da kartsız olsa da "sevk-edildi" sayılır, alımı durdurmaz', () => {
    const r = logodanAlmaDegerlendir(siparis({ satirlar: [
      satir(), satir({ logoKayitNo: 12, kod: 'ORN-HZM-1', hizmet: true, miktar: '5', sevkEdilen: '5' }), satir({ logoKayitNo: 13, kod: 'ORN-YOK-1', miktar: '5', sevkEdilen: '5' }),
    ] }), baglam(), true);
    assert.deepEqual(r.kayit.eksikler, []);
    assert.equal(r.kayit.durum, 'alinabilir');
    assert.deepEqual(r.kayit.satirlar.map((x) => x.durum), ['eslesti', 'sevk-edildi', 'sevk-edildi']);
    assert.deepEqual(r.satirKayitNolari, [11]);
  });
  test('kapalı satır alınmaz ama kalan satırla alınabilir; yalnız kapalı/iptal satır kalırsa eksikli', () => {
    const r = logodanAlmaDegerlendir(siparis({ satirlar: [satir(), satir({ logoKayitNo: 12, kapali: true }), satir({ logoKayitNo: 13, iptal: true })] }), baglam(), true);
    assert.equal(r.kayit.durum, 'alinabilir');
    assert.deepEqual(r.satirKayitNolari, [11]);
    eksikli(siparis({ satirlar: [satir({ kapali: true }), satir({ logoKayitNo: 12, iptal: true })] }), baglam(), I.acikSatirYok);
  });
  test('firma: cari yok, CORE\'da yok, pasif', () => {
    eksikli(siparis({ cariKodu: null }), baglam(), I.cariYok);
    eksikli(siparis(), baglam({ firma: null }), I.firmaYok('ORN-ALICI-1'));
    eksikli(siparis(), baglam({ firma: { id: 3, ad: 'ORN Makine', aktif: false } }), I.firmaPasif('ORN Makine'));
  });
  test('kalem: hizmet, kod yok, kart yok, kart pasif, birim farklı, fiyat yok', () => {
    eksikli(siparis({ satirlar: [satir({ hizmet: true })] }), baglam(), I.hizmet('ORN-MLZ-1'));
    eksikli(siparis({ satirlar: [satir({ kod: null })] }), baglam(), I.kodYok(1));
    eksikli(siparis({ satirlar: [satir({ kod: 'ORN-YOK-9' })] }), baglam(), I.kartYok('ORN-YOK-9'));
    eksikli(siparis(), baglam({ kartlar: new Map([['ORN-MLZ-1', { ...KART, aktif: false }]]) }), I.kartPasif('ORN-MLZ-1'));
    eksikli(siparis({ satirlar: [satir({ birim: 'KG' })] }), baglam(), I.birim('ORN-MLZ-1', 'KG', 'ADET'));
    eksikli(siparis({ satirlar: [satir({ fiyat: null })] }), baglam(), I.fiyat('ORN-MLZ-1'));
    eksikli(siparis({ satirlar: [satir({ fiyat: '0' })] }), baglam(), I.fiyat('ORN-MLZ-1'));
  });
  test('termin: sipariş tarihinden önce ya da hiç yok', () => {
    eksikli(siparis({ satirlar: [satir({ termin: '2026-11-30' })] }), baglam(), I.terminOnce('ORN-MLZ-1'));
    eksikli(siparis({ satirlar: [satir({ termin: null })] }), baglam(), I.terminYok);
  });
  test('KDV farklı ya da okunamadı; döviz karşılıksız; müşteri sipariş no kullanılıyor', () => {
    eksikli(siparis({ satirlar: [satir(), satir({ logoKayitNo: 12, kdvOrani: '10' })] }), baglam(), I.kdvFarkli);
    eksikli(siparis({ satirlar: [satir({ kdvOrani: null })] }), baglam(), I.kdvYok);
    eksikli(siparis({ dovizTuru: 99 }), baglam(), I.para(99));
    eksikli(siparis(), baglam({ musteriNoKullanan: 'SS-2026-007' }), I.musteriNo('ORN-PO-1', 'SS-2026-007'));
  });
  test('Logo\'da iptal sipariş "iptal" olur, CORE\'daki "core"; ikisinde de gövde yok', () => {
    const iptal = logodanAlmaDegerlendir(siparis({ iptal: true }), baglam(), true);
    assert.deepEqual([iptal.kayit.durum, iptal.govde, iptal.kayit.eksikler[0]], ['iptal', null, I.iptal]);
    const core = logodanAlmaDegerlendir(siparis(), baglam({ core: { siparisId: 5, no: 'SS-2026-005' } }), true);
    assert.deepEqual([core.kayit.durum, core.govde], ['core', null]);
  });
  test('döviz: USD ve EUR alınır, net döviz tutarıdır', () => {
    const r = logodanAlmaDegerlendir(siparis({ dovizTuru: 20, dovizNet: '55.00' }), baglam(), true);
    assert.deepEqual([r.kayit.durum, r.govde?.paraBirimi, r.kayit.net], ['alinabilir', 'EUR', '55.00']);
  });
  test('proje: aynı firmada aktif CORE projesine yalnız onaylı açılışta bağlanır; başka firma, pasif ya da CORE\'da yoksa projesiz', () => {
    const proje = { id: 9, kod: 'ORN.P1', aktif: true, firmaId: 3 };
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje }), true).projeId, 9);
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje }), false).projeId, null, 'taslakta bağlanmaz');
    for (const p of [{ ...proje, firmaId: 4 }, { ...proje, aktif: false }]) {
      const r = logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje: p }), true);
      assert.deepEqual([r.kayit.durum, r.projeId, r.projeKodu], ['alinabilir', null, null]);
    }
    const yok = logodanAlmaDegerlendir(siparis({ proje: 'orn.p2' }), baglam(), true);
    assert.deepEqual([yok.kayit.durum, yok.projeId, yok.projeKodu], ['alinabilir', null, 'ORN.P2']);
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: 'ORN-P 3' }), baglam(), true).projeKodu, null, 'CORE biçimine uymayan kod önerilmez');
  });
});

describe('4174 dilim 2 Logo projesi alma kuralı (saf)', () => {
  const b = { logoKayitNo: 91, kod: 'orn.lp1', ad: 'ORN proje', cariKodu: null, iptal: false };
  const onayli = { siparisId: 1, no: 'SS-1', firmaAd: 'ORN', onayli: true };
  const taslak = { ...onayli, siparisId: 2, onayli: false };
  const bos = { core: null, ayniKodlu: null, siparisler: [] };
  test('onaylı siparişi olan alınabilir; kod CORE biçimine çevrilir', () => {
    const r = logodanProjeDegerlendir(b, { ...bos, siparisler: [onayli, taslak] });
    assert.deepEqual([r.durum, r.kod, r.eksikler], ['alinabilir', 'ORN.LP1', []]);
  });
  test('CORE\'da bağlı ise "core", aynı kodlu varsa "bagla" (eksik aranmaz)', () => {
    assert.equal(logodanProjeDegerlendir({ ...b, iptal: true }, { ...bos, core: { projeId: 4, ad: null } }).durum, 'core');
    assert.equal(logodanProjeDegerlendir({ ...b, iptal: true }, { ...bos, ayniKodlu: { projeId: 4, kod: 'ORN.LP1', ad: 'x' } }).durum, 'bagla');
  });
  test('iptal, biçim dışı kod, siparişsiz ve yalnız taslak siparişli eksikli', () => {
    const e = (x: typeof b, s: typeof onayli[]) => logodanProjeDegerlendir(x, { ...bos, siparisler: s });
    assert.deepEqual(e({ ...b, iptal: true }, [onayli]).eksikler, [P.iptal]);
    assert.deepEqual(e({ ...b, kod: 'ORN-LP 3' }, [onayli]).eksikler, [P.kodUymaz('ORN-LP 3')]);
    assert.deepEqual(e(b, []).eksikler, [P.siparisYok]);
    assert.deepEqual(e(b, [taslak]).eksikler, [P.onayliYok]);
    for (const x of [e({ ...b, iptal: true }, [onayli]), e(b, []), e(b, [taslak])]) assert.equal(x.durum, 'eksikli');
  });
});
