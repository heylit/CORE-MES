import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LOGODAN_ALMA_ILETILERI as I, LOGODAN_PROJE_ILETILERI as P, logodanAlmaDegerlendir, logodanProjeDegerlendir, type AlmaBaglami } from './logodan-alma-kurallari.ts';
import { logoBirimFiyati, ondalikYuvarla } from './kurallar.ts';
import type { SatisSiparisiIcerigi, SatisSiparisiSatiri } from './satis-siparisi-sozlesmesi.ts';

// 4174 (saf, veritabanısız): her eksik türü kaydı "eksikli" yapar; eksikli kayıtta gövde, Logo satır listesi ve proje yoktur.
const satir = (o: Partial<SatisSiparisiSatiri> = {}): SatisSiparisiSatiri => ({
  logoKayitNo: 11, siraNo: 1, hizmet: false, kod: 'ORN-MLZ-1', birim: 'ADET', miktar: '10', sevkEdilen: '0', kapali: false, iptal: false,
  fiyat: '100', dovizFiyati: null, dovizTuru: null, satirKuru: null, tutar: '1000', kdvOrani: '20', termin: '2026-12-20', sevkler: [], ...o,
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

describe('4464 döviz birim fiyatı yuvarlama (saf)', () => {
  test('dört ondalık yarım yukarı; sondaki sıfırlar atılır; eksi işaret korunur; sıfıra yuvarlanan döviz fiyatı okunamadı sayılır', () => {
    assert.deepEqual(
      ['0.00005', '-1.23455', '12.5000', '12.123456789', '7', '0.00004', '1.99995', 'x'].map((m) => ondalikYuvarla(m, 4)),
      ['0.0001', '-1.2346', '12.5', '12.1235', '7', '0', '2', null]);
    assert.deepEqual(logoBirimFiyati('USD', 1, { fiyat: '455.25', dovizFiyati: '0.00004', dovizTuru: 1 }), { fiyat: null, eksik: 'doviz-fiyati-yok' });
    assert.deepEqual(logoBirimFiyati('USD', 1, { fiyat: '455.25', dovizFiyati: '0.00005', dovizTuru: 1 }), { fiyat: '0.0001', eksik: null });
  });
});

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
  test('termin: sipariş tarihinden önce ya da hiç yok; sipariş alınır, termini boş kalır ve bilgi yazar (4763)', () => {
    const al = (termin: string | null) => logodanAlmaDegerlendir(siparis({ satirlar: [satir({ termin })] }), baglam(), false);
    const once = al('2026-11-30');
    assert.deepEqual([once.kayit.durum, once.kayit.eksikler, once.govde?.termin, once.govde?.satirlar[0]?.termin], ['alinabilir', [], null, null]);
    assert.ok(once.kayit.bilgiler.includes(I.terminOnce('ORN-MLZ-1')) && once.kayit.bilgiler.includes(I.terminYok));
    const yok = al(null);
    assert.deepEqual([yok.kayit.durum, yok.govde?.termin, yok.kayit.bilgiler.includes(I.terminYok)], ['alinabilir', null, true]);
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
    const r = logodanAlmaDegerlendir(siparis({ dovizTuru: 20, dovizNet: '55.00', satirlar: [satir({ fiyat: '455.25', dovizFiyati: '12.5', dovizTuru: 20 })] }), baglam(), true);
    assert.deepEqual([r.kayit.durum, r.govde?.paraBirimi, r.kayit.net], ['alinabilir', 'EUR', '55.00']);
  });
  test('4464: dövizli siparişte birim fiyat Logo döviz fiyatıdır; TL siparişte TL fiyat; döviz fiyatı yoksa ya da satır dövizi farklıysa eksik', () => {
    const doviz = (o: Partial<SatisSiparisiSatiri>) => logodanAlmaDegerlendir(siparis({ dovizTuru: 1, satirlar: [satir({ fiyat: '455.25', ...o })] }), baglam(), true);
    const usd = doviz({ dovizFiyati: '12.5', dovizTuru: 1 });
    assert.deepEqual([usd.kayit.durum, usd.govde?.paraBirimi, usd.govde?.satirlar[0]?.birimFiyat, usd.kayit.satirlar[0]?.birimFiyat], ['alinabilir', 'USD', '12.5', '12.5']);
    assert.equal(doviz({ dovizFiyati: '12.5', dovizTuru: 0 }).govde?.satirlar[0]?.birimFiyat, '12.5', 'satır PRCURR 0 belge dövizi sayılır');
    const tl = logodanAlmaDegerlendir(siparis({ satirlar: [satir({ fiyat: '455.25', dovizFiyati: '12.5', dovizTuru: 1 })] }), baglam(), true);
    assert.equal(tl.govde?.satirlar[0]?.birimFiyat, '455.25', 'TL siparişte döviz fiyatı kullanılmaz');
    for (const [o, ileti] of [
      [{ dovizFiyati: null, dovizTuru: null }, /USD birim fiyatı okunamadı/],
      [{ dovizFiyati: '0', dovizTuru: 1 }, /USD birim fiyatı okunamadı/],
      [{ dovizFiyati: '12.5', dovizTuru: 20 }, /fiyat dövizi belgenin dövizinden \(USD\) farklı/],
    ] as const) {
      eksikli(siparis({ dovizTuru: 1, satirlar: [satir({ fiyat: '455.25', ...o })] }), baglam(), ileti);
      assert.equal(doviz(o).kayit.satirlar[0]?.durum, 'fiyat-yok');
    }
    assert.equal(doviz({ dovizFiyati: '12.123456789', dovizTuru: 1 }).govde?.satirlar[0]?.birimFiyat, '12.1235', 'dört ondalığa yuvarlanır, kesilmez');
    assert.equal(doviz({ satirKuru: '36.42' }).govde?.satirlar[0]?.birimFiyat, '12.5', 'PRPRICE yok: PRICE / satır kuru (EkoTigerAPI okuması)');
    const belgeKuru = logodanAlmaDegerlendir(siparis({ dovizTuru: 1, kur: '36.42', satirlar: [satir({ fiyat: '455.25', satirKuru: '40' }), satir({ logoKayitNo: 12, fiyat: '455.25' })] }), baglam(), true);
    assert.deepEqual(belgeKuru.govde?.satirlar.map((x) => x.birimFiyat), ['11.3813', '12.5'], 'satır kuru önce, yoksa belge kuru');
  });
  test('proje (4612 D4): aynı firmada aktif CORE projesine taslakta da bağlanır; başka firma ya da pasifte otomatik kodlu yeni proje; CORE\'da yoksa Logo koduyla açılır', () => {
    const proje = { id: 9, kod: 'ORN.P1', aktif: true, firmaId: 3 };
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje }), true).projeId, 9);
    const taslak = logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje }), false);
    assert.deepEqual([taslak.projeId, taslak.kayit.bilgiler[0]], [9, 'Proje ORN.P1 CORE\'da var; sipariş bu projeye bağlanır.']);
    for (const p of [{ ...proje, firmaId: 4 }, { ...proje, aktif: false }]) {
      const r = logodanAlmaDegerlendir(siparis({ proje: 'ORN.P1' }), baglam({ proje: p }), true);
      assert.deepEqual([r.kayit.durum, r.projeId, r.projeKodu], ['alinabilir', null, null]);
      assert.match(r.kayit.bilgiler[0] ?? '', /müşterinin yeni projesi açılır/);
    }
    const yok = logodanAlmaDegerlendir(siparis({ proje: 'orn.p2' }), baglam(), true);
    assert.deepEqual([yok.kayit.durum, yok.projeId, yok.projeKodu], ['alinabilir', null, 'ORN.P2']);
    assert.equal(yok.kayit.bilgiler[0], 'Proje ORN.P2 CORE\'da yok; sipariş için bu Logo koduyla proje açılır.');
    assert.match(logodanAlmaDegerlendir(siparis({ proje: 'ORN-P 3' }), baglam(), true).kayit.bilgiler[0] ?? '', /CORE biçimine uymuyor/);
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: 'ORN-P 3' }), baglam(), true).projeKodu, null, 'CORE biçimine uymayan kod önerilmez');
    assert.equal(logodanAlmaDegerlendir(siparis({ proje: '01-26-orn' }), baglam(), true).projeKodu, '01-26-ORN', '4525: tireli kod aynen önerilir');
  });
});

describe('4174 dilim 2 Logo projesi alma kuralı (saf)', () => {
  const b = { logoKayitNo: 91, kod: 'orn.lp1', ad: 'ORN proje', cariKodu: null, iptal: false };
  const onayli = { siparisId: 1, no: 'SS-1', firmaAd: 'ORN', onayli: true };
  const taslak = { ...onayli, siparisId: 2, onayli: false };
  const bos = { core: null, ayniKodlu: null, siparisler: [], cariFirmaId: null };
  test('onaylı siparişi olan alınabilir; kod CORE biçimine çevrilir', () => {
    const r = logodanProjeDegerlendir(b, { ...bos, siparisler: [onayli, taslak] });
    assert.deepEqual([r.durum, r.kod, r.eksikler], ['alinabilir', 'ORN.LP1', []]);
  });
  test('4525: tireli Logo kodu alınabilir ve aynı kodla (yalnız büyük harf) açılır', () => {
    const r = logodanProjeDegerlendir({ ...b, kod: '01-26-orn.1' }, { ...bos, siparisler: [onayli] });
    assert.deepEqual([r.durum, r.kod, r.eksikler], ['alinabilir', '01-26-ORN.1', []]);
  });
  test('CORE\'da bağlı ise "core", aynı kodlu varsa "bagla" (eksik aranmaz)', () => {
    assert.equal(logodanProjeDegerlendir({ ...b, iptal: true }, { ...bos, core: { projeId: 4, ad: null } }).durum, 'core');
    assert.equal(logodanProjeDegerlendir({ ...b, iptal: true }, { ...bos, ayniKodlu: { projeId: 4, kod: 'ORN.LP1', ad: 'x' } }).durum, 'bagla');
  });
  test('iptal ve biçim dışı kod eksikli; 4612 D4: siparişsiz ya da yalnız taslak siparişli alınabilir, firması (cari ya da sipariş) yoksa eksikli', () => {
    const e = (x: typeof b, s: typeof onayli[], cariFirmaId: number | null = null) => logodanProjeDegerlendir(x, { ...bos, siparisler: s, cariFirmaId });
    assert.deepEqual(e({ ...b, iptal: true }, [onayli]).eksikler, [P.iptal]);
    assert.deepEqual(e({ ...b, kod: 'ORN-LP 3' }, [onayli]).eksikler, [P.kodUymaz('ORN-LP 3')]);
    assert.deepEqual([e(b, []).durum, e(b, []).eksikler], ['eksikli', [P.firmaYok]]);
    assert.deepEqual([e(b, [], 5).durum, e(b, [], 5).eksikler], ['alinabilir', []], 'carisi CORE\'da: siparişsiz alınır');
    assert.deepEqual([e(b, [taslak]).durum, e(b, [taslak]).eksikler], ['alinabilir', []], 'taslak siparişin firmasıyla siparişsiz alınır');
    assert.equal(e({ ...b, iptal: true }, [onayli]).durum, 'eksikli');
  });
});
