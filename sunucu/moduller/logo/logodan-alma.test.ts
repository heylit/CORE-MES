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
    for (const o of veri.siparisler) {
      kopru.logoBelgeleri.push({ type: 'salesOrder', logicalRef: o['logicalRef'], number: o['number'], date: o['date'], arpCode: o['arpCode'], description: 'ORN-LA', lines: [] });
    }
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
    assert.ok(ilk.bilgiler.some((b) => /sevk edilmiş/.test(b)), 'Logo\'daki sevk bilgi olarak görünür');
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
    assert.deepEqual(satirlar.map((x) => [Number(x.miktar), Number(x.birim_fiyat)]), [[10, 100]], 'yalnız açık satır alınır');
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
});
