import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { belgeBaginiKaldir, LOGODAN_ALINAN_BAG_KALKMAZ } from './elle-bag.ts';
import { logodanAlmaOkuyucusu } from './isler.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { logodanSiparisAl, logodanSiparisOnizle } from './logodan-alma.ts';
import { logodanProjeAl, logodanProjeBagla, logodanProjeOnizle } from './logodan-proje-alma.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteSatisSiparisiKur } from './sahte-satis-siparisi.ts';

// 4174: Logo satış siparişini CORE'a alma. Köprü 127.0.0.1'deki sahte yardımcıdır; Logo'ya yazma isteği çıkmaz. Saat sabittir. Veri ORN-.
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-03T09:00:00.000Z');

const satir = (ref: number, code: string, ek: object = {}) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-20', dispatches: [], ...ek,
});
const siparis = (ref: number, number: string, lines: object[], ek: object = {}) => ({
  logicalRef: ref, number, date: '2026-11-28', docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: 'ORN-C-4174', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: '2026-11-28T10:00:00.000+03:00', lines, ...ek,
});

describe('4174: Logo satış siparişini CORE\'a alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let yoneticiId = 0;
  let yonetici: Kullanici;
  let kartKodu = '';
  const cerez = new Map<string, string>();
  const okuyucu = () => logodanAlmaOkuyucusu(kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 }));
  const onizle = (q: string, onayli = true) => logodanSiparisOnizle(ortam.vt, q, onayli, okuyucu());
  const al = (no: string, onayla: boolean, ek: DenetimSecimi[] = []) =>
    ortam.vt.tx((db) => logodanSiparisAl(db, yonetici, no, onayla, SIMDI, (x) => { ek.push(...x); }, okuyucu()));
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
  const sira = (siparisId: number) => ortam.sahip.tek<{ id: number; durum: string; logo_kayit_no: string | null; logodan_alindi: boolean; teklif_id: number | null }>(
    'SELECT id, durum, logo_kayit_no, logodan_alindi, teklif_id FROM siparisler_logo_gonderim WHERE siparis_id = $1', [siparisId]);

  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() };
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_la_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await ortam.vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    await giris(kullaniciAdi);
  }
  const ayar = async (anahtar: string, deger: boolean): Promise<void> => {
    const c = await istek('la-yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  before(async () => {
    ortam = await testVeritabaniKur('logodanalma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'la-yonetici', parola: PAROLA }));
    yonetici = { id: yoneticiId, ad: 'Deneme Yonetici', islemler: [...ISLEMLER] };
    await giris('la-yonetici');
    await girisliKisi('la-fiyatsiz', ['siparisler.oku', 'siparisler.yaz']);
    await girisliKisi('la-okur', ['siparisler.oku', 'siparisler.fiyat-oku']);
    await girisliKisi('la-taslakci', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    await girisliKisi('la-proje-okur', ['projeler.oku', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LA-', 0) ON CONFLICT DO NOTHING");
    await sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('la-1', 'mamul', 'LA-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'la-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    kartKodu = (await sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'la-1'"))!.stok_kodu;
    const firma = await istek('la-yonetici', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-4174' });
    assert.equal(firma.durum, 200, JSON.stringify(firma.govde));

    kopru = await sahteKopruAc();
    const veri = sahteSatisSiparisiKur(kopru);
    veri.siparisler.push(
      siparis(101, 'ORN-LA-1', [satir(1011, kartKodu, { shippedQuantity: 4 }), satir(1012, kartKodu, { closed: true })]),
      siparis(102, 'ORN-LA-2', [satir(1021, kartKodu, { dueDate: '2026-12-10' })]),
      siparis(103, 'ORN-LA-3', [satir(1031, 'ORN-YOK-9')], { arpCode: 'ORN-C-9999' }),
      siparis(104, 'ORN-LA-4', [satir(1041, kartKodu)], { cancelled: true }),
    );
    // Dilim 2: projeli siparişler (ORN-LP-*) ve Logo projeleri.
    veri.siparisler.push(
      siparis(105, 'ORN-LP-5', [satir(1051, kartKodu)], { project: '01-ORN.LP1' }),
      siparis(106, 'ORN-LP-6', [satir(1061, kartKodu)], { project: 'ORN.LP2' }),
      siparis(107, 'ORN-LP-7', [satir(1071, kartKodu)], { project: '01-ORN.LP1' }),
      // 4612 D4 Test bulgu 2: Logo projesinin carisi siparişin carisinden başka (biri etkin, biri pasif firmada).
      siparis(108, 'ORN-LP-8', [satir(1081, kartKodu)], { project: 'ORN.LP5' }),
      siparis(109, 'ORN-LP-9', [satir(1091, kartKodu)], { project: 'ORN.LP6' }),
    );
    for (const o of veri.siparisler) {
      kopru.logoBelgeleri.push({
        type: 'salesOrder', logicalRef: o['logicalRef'], number: o['number'], date: o['date'], arpCode: o['arpCode'], projectCode: o['project'],
        description: String(o['number']).startsWith('ORN-LP') ? 'ORN-LP' : 'ORN-LA', lines: [],
      });
    }
    kopru.logoBelgeleri.push(
      { type: 'project', logicalRef: 91, number: '01-ORN.LP1', projectCode: '01-ORN.LP1', projectName: 'ORN proje bir', lines: [] },
      { type: 'project', logicalRef: 92, number: 'ORN.LP2', projectCode: 'ORN.LP2', projectName: 'ORN proje iki', lines: [] },
      { type: 'project', logicalRef: 93, number: 'ORN-LP-3', projectCode: 'ORN LP 3', projectName: 'ORN.LP proje uc', lines: [] },
      { type: 'project', logicalRef: 94, number: 'ORN.LP4', projectCode: 'ORN.LP4', projectName: 'ORN proje dort', lines: [] },
      { type: 'project', logicalRef: 95, number: 'ORN.LP5', projectCode: 'ORN.LP5', projectName: 'ORN proje bes', arpCode: 'ORN-C-PRJ1', lines: [] },
      { type: 'project', logicalRef: 96, number: 'ORN.LP6', projectCode: 'ORN.LP6', projectName: 'ORN proje alti', arpCode: 'ORN-C-PRJ2', lines: [] },
    );
    for (const [ad, kod] of [['ORN proje carisi', 'ORN-C-PRJ1'], ['ORN pasif cari', 'ORN-C-PRJ2']]) {
      const f = await istek('la-yonetici', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', logoCariKodu: kod });
      assert.equal(f.durum, 200, JSON.stringify(f.govde));
    }
    await sahip.sorgu("UPDATE musteri_tedarikci_firma SET aktif = false WHERE logo_cari_kodu = 'ORN-C-PRJ2'");
    await sahip.sorgu("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.LP4', 'ORN proje dort', $1)", [yoneticiId]);
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('LA-1 anahtar kapalıyken önizleme Logo\'ya gitmez; açıkken alınabilir, eksikli ve iptal ayrılır', async () => {
    assert.equal((await onizle('ORN-LA')).durum, 'kapali');
    assert.equal(kopru.istekler.length, 0, 'kapalıyken istek yok');
    await ayar('logo.baglanti', true);
    await ayar('logo.belge-aramasi', true);
    await ayar('logo.satis-siparisi-okumasi', true);
    const r = await onizle('ORN-LA');
    assert.equal(r.durum, 'tamam');
    assert.deepEqual(r.kayitlar.map((x) => [x.no, x.durum]), [['ORN-LA-1', 'alinabilir'], ['ORN-LA-2', 'alinabilir'], ['ORN-LA-3', 'eksikli'], ['ORN-LA-4', 'iptal']]);
    const eksikli = r.kayitlar[2]!;
    assert.match(eksikli.eksikler.join(' '), /Firma CORE'da yok \(Logo cari ORN-C-9999\)/);
    assert.match(eksikli.eksikler.join(' '), /Malzeme ORN-YOK-9 CORE'da yok/);
    const ilk = r.kayitlar[0]!;
    assert.deepEqual(ilk.satirlar.map((x) => x.durum), ['eslesti', 'kapali'], 'kapalı satır alınmaz');
    assert.ok(ilk.bilgiler.some((b) => /toplam 10, sevk 4/.test(b)), 'Logo\'daki sevk bilgi olarak görünür');
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LA-2 onaylı alma: sipariş, Logo bağı ve denetim satırı tek işlemde; yeniden alma ve bağ kaldırma reddedilir', async () => {
    const denetim: DenetimSecimi[] = [];
    const c = await al('ORN-LA-1', true, denetim);
    assert.equal(c.onayli, true);
    const s = await ortam.sahip.tek<{ durum: string; aciklama: string | null; firma_id: number }>('SELECT durum, aciklama, firma_id FROM siparisler_siparis WHERE id = $1', [c.siparisId]);
    assert.equal(s?.durum, 'onayli');
    assert.match(s?.aciklama ?? '', /Logo'dan alındı: ORN-LA-1/);
    const satirlar = await ortam.sahip.sorgu<{ miktar: string; birim_fiyat: string }>('SELECT miktar, birim_fiyat FROM siparisler_siparis_satiri WHERE siparis_id = $1', [c.siparisId]);
    assert.deepEqual(satirlar.map((x) => [Number(x.miktar), Number(x.birim_fiyat)]), [[6, 100]], 'yalnız açık satır, sevk edilen düşülerek alınır (4464 a)');
    const g = await sira(c.siparisId);
    assert.deepEqual([g?.durum, g?.logo_kayit_no, g?.logodan_alindi, g?.teklif_id], ['gonderildi', '101', true, null]);
    const giden = await ortam.sahip.tek<{ son_sonuc: string; logo_kayit_no: string; elle: boolean }>(
      "SELECT son_sonuc, logo_kayit_no, elle_baglandi IS NOT NULL AS elle FROM logo_giden WHERE belge_turu = 'siparisler-siparisi' AND belge_no = $1", [g!.id]);
    assert.deepEqual(giden, { son_sonuc: 'zaten-vardi', logo_kayit_no: '101', elle: true });
    assert.deepEqual(denetim.map((d) => [d['olay'], d['logoKayitNo'], d['siparisId'], d['onayli']]), [["Logo'dan alındı", 101, c.siparisId, true]]);

    await assert.rejects(al('ORN-LA-1', true), /CORE'daki sipariş/, 'aynı Logo kaydı ikinci kez alınmaz');
    const r = await onizle('ORN-LA-1');
    assert.deepEqual(r.kayitlar.map((x) => [x.durum, x.core?.siparisId]), [['core', c.siparisId]], 'alınan kayıt CORE\'da görünür');
    await assert.rejects(ortam.vt.tx((db) => belgeBaginiKaldir(db, { tur: 'satis-siparisi', belgeId: c.siparisId })), new RegExp(LOGODAN_ALINAN_BAG_KALKMAZ.slice(0, 20)));
    await assert.rejects(
      ortam.sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, siparis_id, durum, logo_kayit_no, gonderildi, logodan_alindi) VALUES ('siparis', $1, 'gonderildi', '999', now(), true)", [c.siparisId]),
      /siparisler_logo_gonderim_alinan_siparis/, 'bir sipariş iki Logo kaydına alınmış olamaz',
    );
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LA-3 onay yetkisi olmayan için taslak açılır; eksikli kayıt hiçbir şey yazmadan reddedilir', async () => {
    const c = await al('ORN-LA-2', false);
    assert.equal(c.onayli, false);
    assert.equal((await ortam.sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [c.siparisId]))?.durum, 'taslak');
    assert.equal((await sira(c.siparisId))?.logodan_alindi, true);
    const once = (await ortam.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM siparisler_siparis'))!.n;
    await assert.rejects(al('ORN-LA-3', true), /Firma CORE'da yok/);
    await assert.rejects(al('ORN-LA-4', true), /iptal/);
    await assert.rejects(al('ORN-YOK', true), /Logo'da bu numarayla satış siparişi yok/);
    assert.equal((await ortam.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM siparisler_siparis'))!.n, once, 'reddedilen alma yazmaz');
  });

  test('LA-4 yetki: fiyat görmeyen ve sipariş açamayan 403 alır, Logo\'ya istek gitmez', async () => {
    const once = kopru.istekler.length;
    for (const kim of ['la-fiyatsiz', 'la-okur']) {
      assert.equal((await istek(kim, 'GET', '/logo/satis-siparisi-alma?q=ORN-LA')).durum, 403, kim);
      assert.equal((await istek(kim, 'POST', '/logo/satis-siparisi-alma/al', { no: 'ORN-LA-2' })).durum, 403, kim);
    }
    assert.equal(kopru.istekler.length, once);
    // Uçlar ortamdaki köprüyü kullanır; testte o yoktur, önizleme Logo'ya gitmeden döner ama açılış durumunu yine söyler.
    const taslakci = await istek('la-taslakci', 'GET', '/logo/satis-siparisi-alma?q=ORN-LA');
    assert.equal(taslakci.durum, 200, JSON.stringify(taslakci.govde));
    assert.equal((taslakci.govde as { onayliAcilir: boolean }).onayliAcilir, false, 'onaylayamayan taslak alır');
    assert.equal((((await istek('la-yonetici', 'GET', '/logo/satis-siparisi-alma?q=ORN-LA')).govde) as { onayliAcilir: boolean }).onayliAcilir, true);
  });

  const projeler = async () => Object.fromEntries((await logodanProjeOnizle(ortam.vt, 'ORN.LP', yoneticiId, okuyucu())).kayitlar.map((k) => [k.logoKayitNo, k]));
  const projeAl = (logoKayitNo: number, kod: string, siparisId: number | undefined, ek: DenetimSecimi[] = []) =>
    ortam.vt.tx((db) => logodanProjeAl(db, yonetici, { logoKayitNo, kod, ...(siparisId === undefined ? {} : { siparisId }) }, SIMDI, (x) => { ek.push(...x); }, okuyucu()));
  const projeBagi = (projeId: number) => ortam.sahip.tek<{ son_sonuc: string; logo_kayit_no: string; elle: boolean }>(
    "SELECT son_sonuc, logo_kayit_no, elle_baglandi IS NOT NULL AS elle FROM logo_giden WHERE belge_turu = 'proje' AND belge_no = $1", [projeId]);

  // 4612 D4: Logo'dan alınan sipariş Logo proje koduyla açılan projede gelir (o zaman Logo projesi "bağlanacak" görünür). Projeler >
  // Logo'dan al yolu 4612 öncesi projesiz alınmış siparişler içindir: o hâl siparişin projesi kaldırılarak kurulur.
  const projesizBirak = async (siparisId: number) => {
    const p = (await ortam.sahip.tek<{ proje_id: number }>('SELECT proje_id FROM siparisler_siparis WHERE id = $1', [siparisId]))!.proje_id;
    await ortam.sahip.sorgu('UPDATE siparisler_siparis_satiri SET proje_id = NULL WHERE siparis_id = $1', [siparisId]);
    await ortam.sahip.sorgu('UPDATE siparisler_siparis SET proje_id = NULL WHERE id = $1', [siparisId]);
    await ortam.sahip.sorgu('DELETE FROM projeler_proje_siparis WHERE siparis_id = $1', [siparisId]);
    await ortam.sahip.sorgu('DELETE FROM projeler_proje WHERE id = $1', [p]);
  };
  const eskiAl = async (no: string) => {
    const c = await al(no, false);
    await projesizBirak(c.siparisId);
    return c;
  };

  test('LA-5 proje önizlemesi: onaylı ya da taslak alınmış siparişi olan alınabilir (4612 D4), firmasız ve biçim dışı eksikli, aynı kodlu CORE projesi bağlanacak', async () => {
    const s5 = await al('ORN-LP-5', false);
    const p5 = await ortam.sahip.tek<{ kod: string; firma_id: number | null; siparis_id: number | null }>(
      'SELECT p.kod, p.firma_id, p.siparis_id FROM siparisler_siparis s JOIN projeler_proje p ON p.id = s.proje_id WHERE s.id = $1', [s5.siparisId]);
    const f5 = await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM siparisler_siparis WHERE id = $1', [s5.siparisId]);
    assert.deepEqual(p5, { kod: '01-ORN.LP1', firma_id: f5!.firma_id, siparis_id: null }, '4612 D4: CORE\'da olmayan Logo proje kodu siparişin projesi olarak açılır');
    assert.equal((await projeler())[91]?.durum, 'bagla');
    await projesizBirak(s5.siparisId);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'onayli', onay_zamani = $2, onaylayan_id = $3 WHERE id = $1", [s5.siparisId, SIMDI, yoneticiId]);
    const s6 = await eskiAl('ORN-LP-6');
    const k = await projeler();
    assert.deepEqual([k[91]?.durum, k[91]?.siparisler], ['alinabilir', [{ siparisId: s5.siparisId, no: s5.siparisNo, firmaAd: 'ORN alici', onayli: true }]]);
    assert.deepEqual([k[92]?.durum, k[92]?.siparisler.map((x) => [x.siparisId, x.onayli])], ['alinabilir', [[s6.siparisId, false]]]);
    assert.equal(k[93]?.durum, 'eksikli');
    assert.match(k[93]?.eksikler.join(' ') ?? '', /CORE biçimine uymuyor/);
    assert.match(k[93]?.eksikler.join(' ') ?? '', /carisi CORE'da yok ve CORE'a alınmış siparişi de yok/);
    assert.equal(k[94]?.durum, 'bagla');
    assert.equal(k[94]?.bagla?.kod, 'ORN.LP4');
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LA-6 proje alma: onaylı siparişle açılır ve bağlanır; taslak sipariş, başka sipariş ve ikinci alma reddedilir', async () => {
    const s7 = await eskiAl('ORN-LP-7');
    const k = await projeler();
    assert.deepEqual(k[91]?.siparisler.map((x) => x.onayli), [true, false], 'aynı projenin taslak siparişi de listelenir');
    assert.equal(k[91]?.durum, 'alinabilir');
    const onayli = k[91]!.siparisler[0]!.siparisId;
    const taslak = k[92]!.siparisler[0]!.siparisId;
    await assert.rejects(projeAl(91, '01-ORN.LP1', s7.siparisId), /yalnız onaylı siparişle/, 'alınabilir projede taslak siparişle açılmaz');
    await assert.rejects(projeAl(91, '01-ORN.LP1', taslak), /bu Logo projesinin CORE'a alınmış siparişi değil/);
    await assert.rejects(projeAl(92, 'ORN.LP2', taslak), /yalnız onaylı siparişle/);
    await assert.rejects(projeAl(91, 'ORN.LP2', onayli), /bu kod ve kayıtla proje yok/, 'kod ile kayıt eşleşmeli');
    const denetim: DenetimSecimi[] = [];
    const c = await projeAl(91, '01-ORN.LP1', onayli, denetim);
    assert.equal(c.kod, '01-ORN.LP1');
    const p = await ortam.sahip.tek<{ kod: string; ad: string; firma_id: number | null; siparis_id: number | null }>(
      'SELECT kod, ad, firma_id, siparis_id FROM projeler_proje WHERE id = $1', [c.projeId]);
    const firma = await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM siparisler_siparis WHERE id = $1', [onayli]);
    assert.deepEqual(p, { kod: '01-ORN.LP1', ad: 'ORN proje bir', firma_id: firma!.firma_id, siparis_id: onayli }, 'proje Logo kod ve adıyla, siparişin firmasıyla');
    assert.deepEqual(await projeBagi(c.projeId), { son_sonuc: 'zaten-vardi', logo_kayit_no: '91', elle: true });
    assert.deepEqual(denetim.map((d) => [d['olay'], d['logoKayitNo'], d['projeId'], d['siparisId']]), [["Logo'dan alındı", 91, c.projeId, onayli]]);
    await assert.rejects(projeAl(91, '01-ORN.LP1', onayli), /daha önce alınmış/);
    // 4612 D4: yalnız taslak siparişi olan Logo projesi siparişsiz alınır; firması siparişin firması, ana siparişi yok.
    const ikinci: DenetimSecimi[] = [];
    const c2 = await projeAl(92, 'ORN.LP2', undefined, ikinci);
    const p2 = await ortam.sahip.tek<{ kod: string; ad: string; firma_id: number | null; siparis_id: number | null; kategori: string }>(
      'SELECT kod, ad, firma_id, siparis_id, kategori FROM projeler_proje WHERE id = $1', [c2.projeId]);
    const f2 = await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM siparisler_siparis WHERE id = $1', [taslak]);
    assert.deepEqual(p2, { kod: 'ORN.LP2', ad: 'ORN proje iki', firma_id: f2!.firma_id, siparis_id: null, kategori: 'PRJ' });
    assert.deepEqual(await projeBagi(c2.projeId), { son_sonuc: 'zaten-vardi', logo_kayit_no: '92', elle: true });
    assert.deepEqual(ikinci.map((d) => [d['olay'], d['logoKayitNo'], d['siparisId']]), [["Logo'dan alındı", 92, null]]);
    assert.deepEqual((await projeler())[91]?.core, { projeId: c.projeId, ad: 'ORN proje bir' });
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LA-9 (4612 D4 Test bulgu 2) siparişsiz almada firma Logo projesinin etkin carisinden; cari firması pasifse alınmış siparişin firmasından', async () => {
    const s8 = await eskiAl('ORN-LP-8');
    const s9 = await eskiAl('ORN-LP-9');
    const firma = async (kod: string) => (await ortam.sahip.tek<{ id: number }>('SELECT id FROM musteri_tedarikci_firma WHERE logo_cari_kodu = $1', [kod]))!.id;
    const siparisFirmasi = async (id: number) => (await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM siparisler_siparis WHERE id = $1', [id]))!.firma_id;
    const cari = await firma('ORN-C-PRJ1');
    assert.notEqual(await siparisFirmasi(s8.siparisId), cari, 'senaryo: cari ile siparişin firması farklı');
    const c5 = await projeAl(95, 'ORN.LP5', undefined);
    assert.equal((await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM projeler_proje WHERE id = $1', [c5.projeId]))!.firma_id, cari, 'carinin CORE firması önce gelir');
    const c6 = await projeAl(96, 'ORN.LP6', undefined);
    const f6 = (await ortam.sahip.tek<{ firma_id: number }>('SELECT firma_id FROM projeler_proje WHERE id = $1', [c6.projeId]))!.firma_id;
    assert.notEqual(f6, await firma('ORN-C-PRJ2'), 'pasif cari firması kullanılmaz');
    assert.equal(f6, await siparisFirmasi(s9.siparisId));
  });

  test('LA-7 aynı kodlu CORE projesi yeni proje açmadan bağlanır; bağlı kayıt yeniden bağlanmaz', async (t) => {
    // Arama belleği Date.now() ile tutulur; bağlama saati SIMDI olduğundan saat de SIMDI'ye sabitlenir.
    t.mock.timers.enable({ apis: ['Date'], now: SIMDI });
    const once = (await ortam.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM projeler_proje'))!.n;
    await assert.rejects(projeAl(94, 'ORN.LP4', 1), /Aynı kodlu proje CORE'da var/);
    await assert.rejects(ortam.vt.tx((db) => logodanProjeBagla(db, yonetici, { logoKayitNo: 91, kod: '01-ORN.LP1' }, SIMDI, () => {}, okuyucu())), /daha önce bağlanmış/);
    const denetim: DenetimSecimi[] = [];
    const c = await ortam.vt.tx((db) => logodanProjeBagla(db, yonetici, { logoKayitNo: 94, kod: 'ORN.LP4' }, SIMDI, (x) => { denetim.push(...x); }, okuyucu()));
    assert.deepEqual(denetim.map((d) => [d['olay'], d['logoKayitNo'], d['projeId']]), [['Logo projesine bağlandı', 94, c.projeId]]);
    assert.deepEqual(await projeBagi(c.projeId), { son_sonuc: 'zaten-vardi', logo_kayit_no: '94', elle: true });
    assert.equal((await ortam.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM projeler_proje'))!.n, once, 'yeni proje açılmaz');
    assert.equal((await projeler())[94]?.durum, 'core');
  });

  test('LA-8 proje alma yetkisi: proje yazamayan (projeyi okuyan dahil) 403 alır', async () => {
    for (const [yontem, yol, govde] of [
      ['GET', '/logo/proje-alma?q=ORN.LP', undefined], ['POST', '/logo/proje-alma/al', { logoKayitNo: 91, kod: '01-ORN.LP1', siparisId: 1 }],
      ['POST', '/logo/proje-alma/bagla', { logoKayitNo: 94, kod: 'ORN.LP4' }],
    ] as const) {
      for (const kim of ['la-fiyatsiz', 'la-proje-okur']) assert.equal((await istek(kim, yontem, yol, govde)).durum, 403, `${kim} ${yol}`);
    }
  });
});
