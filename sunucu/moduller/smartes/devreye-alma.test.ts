import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { DevreyeListeCevabi, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { DEVREYE_FARK_GECERSIZ, DEVREYE_YALNIZ_YONETICI, devreyeListesi } from './devreye-alma.ts';
import { CORE_FAZLA, GECMIS_OKUNUYOR, SAYIM_ESKI, TABAN_YOK } from './devreye-alma-kurallar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';

// 4760: SmartES'te ilerlemiş emrin devreye alma önizlemesi. Düz rota: OP10 torna (hammadde 1), OP20 freze, OP30 torna; fasonlu rota:
// OP10 torna, OP20 freze, OP30 fason, OP40 torna, OP50 freze, OP60 torna. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('SmartES devreye alma önizlemesi (4760, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const c = { yazan: '', onayci: '', ayarci: '' };
  let yoneticiId = 0;
  let firma = 0;
  let hammadde = 0;
  let sayac = 0;
  let smartesId = 0;
  const tip = { a: 0, b: 0, f: 0 };
  const makine = { a: 0, b: 0, c: 0 };
  const istasyon = { a: 0, b: 0, c: 0 };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) } });
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(cerez, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  const ortami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date('2026-12-16T08:00:00Z'), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const kartAc = async (smartesKodu: string | null, ad = 'ORN flanş', tur = 'mamul'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, smartes_kodu)
       VALUES ($1, $6, 'ORD-', $2, 'aktif', $3, $4, $4, $5) RETURNING no`,
      [`ord-${sayac}`, sayac, JSON.stringify({ id: `ord-${sayac}`, com: { ad } }), yoneticiId, smartesKodu, tur]))!.no;
  };
  const adim = (operasyonTipiId: number, makineId: number, hm: boolean): AdimGirdisi => ({
    opNo: null, operasyonTipiId, ad: 'ORN adım', kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: hm ? [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
  });
  const fasonAdimi = (): AdimGirdisi => ({
    ...adim(tip.f, 0, false), ad: 'ORN ısıl işlem', kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3,
  } as AdimGirdisi);
  async function yururlugeAl(urun: number, adimlar: AdimGirdisi[]): Promise<void> {
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
  }
  const duzUrun = async (kod: string, tur = 'mamul'): Promise<string> => {
    await yururlugeAl(await kartAc(kod, 'ORN flanş', tur), [adim(tip.a, makine.a, true), adim(tip.b, makine.b, false), adim(tip.a, makine.a, false)]);
    return kod;
  };
  const fasonluUrun = async (kod: string): Promise<string> => {
    await yururlugeAl(await kartAc(kod), [adim(tip.a, makine.a, true), adim(tip.b, makine.b, false), fasonAdimi(), adim(tip.a, makine.a, false), adim(tip.b, makine.c, false), adim(tip.a, makine.a, false)]);
    return kod;
  };
  // Grubun SmartES satırları, tabanlarıyla (açılıştan önceki üretim).
  const grup = async (takip: string, stok: string, satirlar: [string, number][]): Promise<number[]> => {
    const idler: number[] = [];
    for (const [op, taban] of satirlar) {
      smartesId += 1;
      idler.push(smartesId);
      await o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, termin, pasif, bitti, ham, durum, ilk_okuma, son_okuma)
         VALUES ($1, $2, $2, $3, $4, 500, $5, $5, '2026-12-20T10:00:00Z', false, false, '{}', 'bekliyor', now(), now())`, [smartesId, takip, stok, op, taban]);
    }
    return idler;
  };
  const DUZ: [string, number][] = [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 20]];
  const FASONLU: [string, number][] = [['TRX10', 399], ['ORNFB10', 399], ['TRX20', 93], ['ORNFB20', 13], ['TRX30', 0]];
  interface Adim { id: number; op: number; istasyon: number | null; fason: boolean }
  interface Emir { id: number; no: string; adimlar: Adim[]; satirlar: number[] }
  async function al(takip: string, stok: string, satirlar: [string, number][]): Promise<Emir> {
    const idler = await grup(takip, stok, satirlar);
    const r = await alimTuru(o().vt, ortami());
    assert.deepEqual(r, { tur: 'islendi', acilan: 1, bekleyen: 0 }, JSON.stringify(await o().sahip.sorgu("SELECT smartes_id, eksikler FROM smartes_is_emri WHERE eksikler <> '{}'")));
    const e = (await o().sahip.tek<{ id: number; no: string }>('SELECT id, emir_no AS no FROM uretim_emri WHERE smartes_no = $1', [takip]))!;
    const adimlar = await o().sahip.sorgu<Adim>(
      'SELECT id, op_no AS op, istasyon_id AS istasyon, (fason_firma_id IS NOT NULL OR fason_firmasiz) AS fason FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id]);
    return { ...e, adimlar, satirlar: idler };
  }
  const listesi = (ek = '') => tamam<DevreyeListeCevabi>(c.yazan, 'GET', `/smartes/devreye-alma?sayfa=1&sayfaBoyu=100${ek}`);
  const listede = async (e: Emir) => (await listesi()).satirlar.find((x) => x.uretimEmriId === e.id);
  const farkMetni = (e: Emir, f: [number, number][]): string => f.map(([op, adet]) => `${String(adimi(e, op))}:${String(adet)}`).join(',');
  const adimi = (e: Emir, op: number): number => e.adimlar.find((a) => a.op === op)!.id;
  const onizle = (e: Emir, farklar?: [number, number][]) =>
    tamam<DevreyeOnizlemesi>(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}${farklar === undefined ? '' : `?farklar=${farkMetni(e, farklar)}`}`);
  // Devri yazılmamış eski emir: alımın girişleri ters hareketle kapatılır. Düz adımın devrini Stok Merkezi geri almaz (terminal akışı), bu
  // yüzden satır doğrudan yazılır; fiş bağı yalnız bu satırlar için aranmaz.
  const devirsiz = async (e: Emir): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_fisli');
    const DEVIR = "h.uretim_emri_id = $1 AND h.tur = 'giris' AND h.aciklama LIKE 'SmartES açılış devri%'";
    await o().sahip.sorgu(`DELETE FROM stok_bakiye b USING stok_hareketi h WHERE ${DEVIR} AND b.malzeme_id = h.malzeme_id AND b.konum_id = h.hedef_konum_id AND b.parti_id IS NOT DISTINCT FROM h.parti_id
      AND b.statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND b.miktar = h.miktar`, [e.id]);
    await o().sahip.sorgu(`INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, miktar, uretim_emri_id, geri_alinan_id, kisi_id, kaynak_statu_id, kaynak_kalite_durumu, is_emri_id)
      SELECT 'geri_alma', malzeme_id, parti_id, parti_secimi, hedef_konum_id, miktar, uretim_emri_id, id, kisi_id, hedef_statu_id, hedef_kalite_durumu, is_emri_id
        FROM stok_hareketi h WHERE ${DEVIR}`, [e.id]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_fisli');
  };
  const smartesYazari = (sql: string) => o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true); ${sql}; END $$`);
  // SmartES'in satırdaki adedi ilerler; açılıştan sonraki geçmişi okunmuş, sayım okuması aynadan yenidir.
  const ilerlet = async (e: Emir, uretilen: number[]): Promise<void> => {
    for (const [i, n] of uretilen.entries())
      await o().sahip.sorgu("UPDATE smartes_is_emri SET uretilen = $2, gecmis_sayim_bitti = now(), son_okuma = now() - interval '1 minute' WHERE smartes_id = $1", [e.satirlar[i], n]);
    await o().sahip.sorgu("INSERT INTO smartes_okuma (kaynak, son_bitis, son_deneme, son_sonuc) VALUES ('is-emri-durumu', now(), now(), 'tamam') ON CONFLICT (kaynak) DO UPDATE SET son_bitis = now()");
  };
  // Adımın SmartES sayım satırı (karar bekleyen, reddedilen).
  const onay = async (e: Emir, takip: string, op: string, adet: number, durum: string): Promise<void> => {
    smartesId += 1;
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, operasyon_kodu, saglam, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, '{}', now(), now())", [smartesId, takip, op, adet]);
    await o().sahip.sorgu(`INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, durum, karar_veren_kisi_id, karar_zamani, red_nedeni)
      VALUES ($1, 'saglam', $2, false, now(), $3, $4, $5, $6)`, [smartesId, adet, durum, ...(durum === 'reddedildi' ? [yoneticiId, new Date(), 'ORN neden'] : [null, null, null])]); // saat-serbest: karar anı yalnız dolu olmalı
  };
  const malKabul = (miktar: string, konumId: number, ek: object = {}) =>
    tamam(c.yazan, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hammadde, miktar, konumId, ...ek }] });
  const istasyonKonumu = async (id: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [id]))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('smartes_devreye_alma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'dv-yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN onaycı', kullaniciAdi: 'dv-onayci', parola: PAROLA }));
    c.yazan = await giris('dv-yonetici');
    c.onayci = await giris('dv-onayci');
    // Sistem Ayarları yazan ama yönetici rolü olmayan kişi.
    const ayarci = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN ayarcı', kullaniciAdi: 'dv-ayarci', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_ayarci', 'ORN ayarcı')");
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'ayarlar.yaz' FROM rol WHERE kod = 'orn_ayarci'");
    await ortam.sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'orn_ayarci') WHERE kisi_id = $1", [ayarci]);
    c.ayarci = await giris('dv-ayarci');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORD-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-OM', ad: 'ORN merkez', aciklama: null });
    for (const h of ['a', 'b', 'c'] as const) {
      istasyon[h] = (await tamam<{ id: number }>(c.yazan, 'POST', '/istasyonlar', { kod: `ORN-O${h}`, ad: `ORN istasyon ${h}`, isMerkeziId: merkez.id })).id;
      makine[h] = (await tamam<{ id: number }>(c.yazan, 'POST', '/makineler', { kod: `ORN-OK${h}`, ad: 'ORN makine', istasyonId: istasyon[h] })).id;
      await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyon[h], smartesKod: `ORN-SO${h}`, surum: null });
    }
    const tipAc = async (kod: string) => (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [kod]))!.id;
    tip.a = await tipAc('ORNTA');
    tip.b = await tipAc('ORNFB');
    tip.f = await tipAc('ORNFS');
    await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'operasyon-tipi', tmiId: tip.a, smartesKod: 'TRX', surum: null });
    firma = (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    hammadde = await kartAc(null, 'ORN çubuk', 'hammadde');
    // Mal kabul doğrudan kullanılabilir stok olur.
    await ortam.sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [hammadde]);
    await duzUrun('ORN-DZ-1');
    await fasonluUrun('ORN-DF-1');
    await malKabulAlaniCiz(ortam.vt);
    for (const b of smartesBaglari()) { assert.ok(!b.eksik, b.ad); b.kur(); }
    await tamam(c.yazan, 'POST', '/ayarlar/smartes.baglanti/degistir', { deger: true });
    await tamam(c.yazan, 'POST', '/ayarlar/smartes.is-emri-senkronu/degistir', { deger: true });
    await ortam.sahip.sorgu('INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, now()) ON CONFLICT (tek) DO UPDATE SET acilis_ani = now()');
    sahte = await sahteSmartesAc();
  });
  after(async () => {
    rotaAdimCozucusuKaydet(null);
    smartesEmriAciciKaydet(null);
    await sahte?.kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('kabul 1: 100/60/20 ilerlemiş, devri yazılmamış emirde hammadde 100, iki önde 40, bitmiş 20; alım devri yazılmışken ara parça önerilmez; geri alınınca yeniden önerilir', async () => {
    const e = await al('ORN-D1', 'ORN-DZ-1', DUZ);
    const ilk = await onizle(e);
    assert.deepEqual([ilk.engel, ilk.araParcalar], [null, []], 'alımda yazılmış devir bir daha önerilmez');
    assert.deepEqual(ilk.girdiler.map((x) => [x.opNo, x.adet, x.ihtiyac, x.verilen, x.miktar, x.engel]), [[10, 100, '100', '0', '100', null]]);
    assert.deepEqual(ilk.adimlar.map((a) => [a.opNo, a.smartes, a.core, a.bekleyen, a.fark, a.secilen, a.engel]), [[10, 100, 100, 0, 0, 0, null], [20, 60, 60, 0, 0, 0, null], [30, 20, 20, 0, 0, 0, null]]);
    assert.deepEqual([ilk.bitmis?.opNo, ilk.bitmis?.adet], [30, 20]);
    await devirsiz(e);
    const s = await onizle(e);
    assert.deepEqual(s.araParcalar.map((x) => [x.opNo, x.oncekiOpNo, x.yon, x.adet, x.miktar, x.olmali, x.var, x.konum, x.engel]), [
      [20, 10, 'eksik', 40, '40', 40, 0, 'ORN istasyon b', null], [30, 20, 'eksik', 40, '40', 40, 0, 'ORN istasyon a', null],
    ]);
    assert.ok(s.araParcalar.every((x) => x.statuAd !== null), 'statü adıyla');
    assert.deepEqual([(await listede(e))?.fark, (await listede(e))?.gecmis], [0, 100]);
  });

  test('sayım farkı SmartES eksi CORE eksi bekleyendir; bekleyen fark dışında, reddedilen görünür; okuma eskiyse, geçmiş bitmediyse ya da CORE fazlaysa seçilmez', async () => {
    const e = await al('ORN-D2', 'ORN-DZ-1', DUZ);
    await ilerlet(e, [130, 60, 20]);
    await onay(e, 'ORN-D2', 'TRX10', 12, 'bekliyor');
    await onay(e, 'ORN-D2', 'TRX10', 5, 'reddedildi');
    const op10 = async () => (await onizle(e)).adimlar.map((a) => [a.smartes, a.core, a.bekleyen, a.reddedilen, a.fark, a.secilen, a.engel])[0];
    assert.deepEqual(await op10(), [130, 100, 12, 5, 18, 18, null]);
    assert.equal((await listede(e))?.fark, 18);
    await o().sahip.sorgu("UPDATE smartes_is_emri SET son_okuma = now() + interval '1 hour' WHERE smartes_id = $1", [e.satirlar[0]]);
    assert.deepEqual(await op10(), [130, 100, 12, 5, 18, 0, SAYIM_ESKI]);
    assert.deepEqual([(await listede(e))?.fark, (await listede(e))?.engel], [0, SAYIM_ESKI]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = NULL WHERE smartes_id = $1', [e.satirlar[0]]);
    assert.deepEqual((await op10())?.slice(5), [0, GECMIS_OKUNUYOR]);
    await ilerlet(e, [100, 60, 20]);
    assert.deepEqual(await op10(), [100, 100, 12, 5, -12, 0, CORE_FAZLA]);
    for (const [ad, f] of [['eksi fark', [[10, 1]]], ['farksız adım', [[20, 1]]], ['aynı adım iki kez', [[10, 0], [10, 0]]]] as [string, [number, number][]][]) {
      const r = await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?farklar=${farkMetni(e, f)}`);
      assert.equal(r.statusCode, 400, ad);
      assert.ok(r.body.includes(DEVREYE_FARK_GECERSIZ), ad);
    }
  });

  test('seçilen fark hesaba girer: OP20 25 fazla sayılınca önünde 25 fazla, ardında 25 eksik; farkın azı yazılır, fazlası reddedilir; hiçbiri seçilmezse satır çıkmaz', async () => {
    const e = await al('ORN-D3', await duzUrun('ORN-DZ-3'), DUZ);
    await ilerlet(e, [100, 85, 20]);
    const tam = await onizle(e);
    assert.deepEqual(tam.adimlar.map((a) => a.secilen), [0, 25, 0]);
    assert.deepEqual(tam.araParcalar.map((x) => [x.opNo, x.yon, x.adet, x.var, x.olmali, x.yetmeyen]), [[20, 'fazla', 25, 40, 15, null], [30, 'eksik', 25, 40, 65, null]]);
    assert.deepEqual(tam.araParcalar[0]?.kaynaklar.map((k) => [k.konum, k.miktar, k.eldeki]), [['ORN istasyon b', '25', '40']]);
    assert.deepEqual((await onizle(e, [[20, 10]])).araParcalar.map((x) => [x.yon, x.adet]), [['fazla', 10], ['eksik', 10]]);
    assert.deepEqual((await tamam<DevreyeOnizlemesi>(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?farklar=`)).araParcalar, []);
    assert.equal((await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?farklar=${farkMetni(e, [[20, 26]])}`)).statusCode, 400);
  });

  test('fason önü: OP20 399, OP40 93 ise 306 beklemeli, öncülün istasyonuna girer; elle bu statüye çevrilmiş 80 düşülür', async () => {
    const e = await al('ORN-D4', 'ORN-DF-1', FASONLU);
    assert.deepEqual((await onizle(e)).araParcalar, []);
    const giris = (await o().sahip.tek<{ id: number; hedef: number }>(
      "SELECT h.id::int AS id, h.hedef_statu_id AS hedef FROM stok_hareketi h WHERE h.is_emri_id = $1 AND h.tur = 'giris' AND h.aciklama LIKE 'SmartES açılış devri%'", [adimi(e, 30)]))!;
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(giris.id)}/geri-al`, {});
    const on = async () => (await onizle(e)).araParcalar.map((x) => [x.opNo, x.fason, x.yon, x.adet, x.konum, x.uyarilar.length]);
    assert.deepEqual(await on(), [[30, true, 'eksik', 306, 'ORN istasyon b', 0]]);
    const b = (await o().sahip.tek<{ malzeme: number; konum: number; parti: number; statu: number }>(
      `SELECT b.malzeme_id AS malzeme, b.konum_id AS konum, b.parti_id::int AS parti, b.statu_id AS statu FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.miktar = 80`, [e.id]))!;
    await tamam(c.yazan, 'POST', '/stok/statu-degistir', { malzemeId: b.malzeme, konumId: b.konum, partiId: b.parti, kaynakStatuId: b.statu, hedefStatuId: giris.hedef, miktar: '80' });
    assert.deepEqual((await on()).find((x) => x[0] === 30), [30, true, 'eksik', 226, 'ORN istasyon b', 1]);
  });

  test('önünde bekleyenin statüsü henüz açılmamışsa (alımda önünde parça yoktu) satır yine çıkar; stoktan düşmemiş fason gidişi uyarıdır', async () => {
    const e = await al('ORN-D15', await duzUrun('ORN-DZ-15'), [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 100]]);
    assert.deepEqual((await onizle(e)).araParcalar, []);
    await ilerlet(e, [110, 100, 100]);
    assert.deepEqual((await onizle(e)).araParcalar.map((x) => [x.opNo, x.yon, x.adet, x.var, x.statuAd, x.engel]), [[20, 'eksik', 10, 0, null, null]]);
    const f = await al('ORN-D16', await fasonluUrun('ORN-DF-16'), FASONLU);
    await devirsiz(f);
    const gidis = await tamam<{ tasinamayan: number | null }>(c.yazan, 'POST', `/adimli-emirler/${String(f.id)}/is-emirleri/${String(adimi(f, 30))}/fason-gidis`, { adet: 100 });
    assert.equal(gidis.tasinamayan, 100);
    const on = (await onizle(f)).araParcalar.find((x) => x.opNo === 30);
    assert.equal(on?.adet, 306);
    assert.deepEqual(on.uyarilar, ['Fason gidişinin 100 parçası stoktan düşmemiş; stoğa yazdıktan sonra gidişi düzeltip yeniden yazın.']);
  });

  test('hammadde: emre elle verilen düşülür; kaynak önce adımın istasyonu, sonra ilk giren; yetmeyen ve son sayım görünür', async () => {
    const e = await al('ORN-D5', 'ORN-DZ-1', DUZ);
    const bos = (await onizle(e)).girdiler[0]!;
    assert.deepEqual([bos.kaynaklar, bos.eksik, bos.sonSayim, bos.acilisGirisi], [[], '100', null, null]);
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'ORN-ZEMIN', 'depo_zemini', 'ORN zemin' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    await malKabul('30', depo);
    await malKabul('25', depo);
    await malKabul('20', await istasyonKonumu(istasyon.a));
    const g = (await onizle(e)).girdiler[0]!;
    assert.deepEqual(g.kaynaklar.map((k) => [k.konum, k.miktar]), [['ORN istasyon a', '20'], ['ORN zemin', '30'], ['ORN zemin', '25']]);
    assert.deepEqual([g.miktar, g.eksik], ['100', '25']);
    // Başka emre ayrılan 40 önerilmez: eldeki 75'in 35'i bu emre kalır.
    const baska = await al('ORN-D5B', 'ORN-DZ-1', [['TRX10', 0], ['ORNFB10', 0], ['TRX20', 0]]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 40)', [hammadde, baska.id]);
    const r = (await onizle(e)).girdiler[0]!;
    assert.deepEqual([r.kaynaklar.map((k) => k.miktar), r.eksik], [['20', '15'], '65']);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [baska.id]);
    // Son sayım ve açılış girişi, kişinin "depoda hâlâ görünüyor mu" kararı içindir.
    await o().sahip.sorgu("UPDATE stok_konum SET son_sayim = '2026-12-10T08:00:00Z' WHERE id = $1", [depo]);
    const sayim = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_acilis_sayimi (depo_id, acan_id) SELECT id, $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu(`INSERT INTO stok_acilis_satiri (sayim_id, kaynak_kimligi, konum_id, malzeme_id, palet_no, miktar, durum, hareket_id, kisi_id)
      SELECT $1, 'orn-acilis-1', hedef_konum_id, malzeme_id, 1, miktar, 'yazildi', id, kisi_id FROM stok_hareketi WHERE malzeme_id = $2 AND miktar = 30 ORDER BY id LIMIT 1`, [sayim, hammadde]);
    const acilis = (await o().sahip.tek<{ z: Date }>('SELECT zaman AS z FROM stok_hareketi WHERE malzeme_id = $1 AND miktar = 30 ORDER BY id LIMIT 1', [hammadde]))!.z;
    const z = (await onizle(e)).girdiler[0]!;
    assert.deepEqual([Date.parse(z.sonSayim ?? ''), Date.parse(z.acilisGirisi ?? '')], [Date.parse('2026-12-10T08:00:00Z'), acilis.getTime()]);
    // Son kullanma tarihi geçmiş lot önerilmez (kullanımı müdür onayı ister).
    await o().sahip.sorgu("INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) VALUES ($1, '2020-01-01', $2)", [g.kaynaklar[1]?.partiId, yoneticiId]);
    assert.deepEqual((await onizle(e)).girdiler[0]?.kaynaklar.map((k) => k.miktar), ['20', '25']);
    // Emrin 500'lük ihtiyacının 450'si elle verilmişse geriye 50 kalır: 100 adedin girdisinden 50'si düşülmüş sayılır.
    await malKabul('450', depo);
    const parti = (await o().sahip.tek<{ id: number }>('SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND miktar = 450', [hammadde]))!.id;
    await tamam(c.yazan, 'POST', '/stok/cikis', { malzemeId: hammadde, konumId: depo, partiId: parti, miktar: '450', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id });
    const v = (await onizle(e)).girdiler[0]!;
    assert.deepEqual([v.ihtiyac, v.verilen, v.miktar, v.eksik, v.kaynaklar.map((k) => k.miktar)], ['100', '50', '50', '5', ['20', '25']]);
  });

  test('stoğa yazılmış "Geçmiş üretim gir" hesaba girmez', async () => {
    const e = await al('ORN-D6', 'ORN-DZ-1', DUZ);
    await smartesYazari(`INSERT INTO uretim_emirleri_gecmis_giris (uretim_emri_id, is_emri_id, saglam_adet, hurda_adet, giren_id, stok_yazildi)
      VALUES (${String(e.id)}, ${String(adimi(e, 10))}, 30, 0, ${String(yoneticiId)}, true)`);
    assert.deepEqual((await onizle(e)).girdiler.map((x) => x.adet), [70]);
  });

  test('yetki: oturumsuz 401; ayar yazan ama yönetici olmayan 403; önizleme hiçbir şey yazmaz', async () => {
    const e = await al('ORN-D7', await duzUrun('ORN-DZ-7'), DUZ);
    for (const yol of ['/smartes/devreye-alma', `/smartes/devreye-alma/${String(e.id)}`]) {
      assert.equal((await istek('', 'GET', yol)).statusCode, 401);
      const r = await istek(c.ayarci, 'GET', yol);
      assert.equal(r.statusCode, 403, yol);
      assert.ok(r.body.includes(DEVREYE_YALNIZ_YONETICI));
    }
    const say = () => o().sahip.tek(`SELECT (SELECT count(*) FROM stok_hareketi) AS h, (SELECT count(*) FROM uretim_sayimi) AS s, (SELECT count(*) FROM recete_rota_statu) AS st,
      (SELECT count(*) FROM stok_konum) AS k, (SELECT count(*) FROM stok_parti) AS p, (SELECT sum(miktar) FROM stok_bakiye) AS b, (SELECT count(*) FROM denetim_kaydi) AS d`);
    const once = await say();
    await onizle(e);
    await listesi();
    assert.deepEqual(await say(), once);
  });

  test('tabanı yazılmamış emirde neden görünür, stok satırı çıkmaz', async () => {
    const e = await al('ORN-D9', 'ORN-DZ-1', DUZ);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = NULL WHERE smartes_id = $1', [e.satirlar[1]]);
    const b = await onizle(e);
    assert.equal(b.engel, TABAN_YOK);
    assert.deepEqual([b.girdiler, b.araParcalar, b.bitmis], [[], [], null]);
    assert.equal((await listede(e))?.engel, TABAN_YOK);
  });

  test('liste: ilerlememiş, biten, iptal edilen ve partilere dağıtılan emir yok, önizlemesi 404; arama emir ve SmartES numarasında', async () => {
    const e = await al('ORN-D10', 'ORN-DZ-1', DUZ);
    const yeni = await al('ORN-D11', 'ORN-DZ-1', [['TRX10', 0], ['ORNFB10', 0], ['TRX20', 0]]);
    assert.equal(await listede(yeni), undefined);
    assert.deepEqual((await listesi('&ara=orn-d10')).satirlar.map((x) => x.uretimEmriId), [e.id]);
    assert.deepEqual((await listesi(`&ara=${encodeURIComponent(e.no.toLowerCase())}`)).satirlar.map((x) => x.smartesNo), ['ORN-D10']);
    const kapanan = await al('ORN-D14', 'ORN-DZ-1', DUZ);
    const yok = async (ad: string, x = e) => {
      assert.equal(await listede(x), undefined, ad);
      assert.equal((await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(x.id)}`)).statusCode, 404, ad);
    };
    await smartesYazari(`UPDATE uretim_emri SET durum = 'basladi', calisma = 'calisiyor', baslama = now(), istasyon_id = ${String(istasyon.a)} WHERE id = ${String(e.id)}`);
    assert.ok(await listede(e), 'başlamış emir listededir');
    await smartesYazari(`UPDATE uretim_emri SET ust_kayit = true WHERE id = ${String(e.id)}`);
    await yok('partilere dağıtılan');
    await smartesYazari(`UPDATE uretim_emri SET ust_kayit = false WHERE id = ${String(e.id)}`);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 20 WHERE id = ${String(e.id)}`);
    await yok('biten');
    // İptal, SmartES'te kapalı satır ister.
    await o().sahip.sorgu('UPDATE smartes_is_emri SET pasif = true WHERE smartes_id = ANY($1::bigint[])', [kapanan.satirlar]);
    assert.ok(await listede(kapanan));
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [kapanan.id]))!;
    await tamam(c.yazan, 'POST', `/adimli-emirler/${String(kapanan.id)}/iptal`, { surum });
    await yok('iptal edilen', kapanan);
  });

  test('liste sorgu sayısı emir sayısıyla büyümez', async () => {
    const say = async (): Promise<number> => {
      let n = 0;
      const k = { id: yoneticiId } as Kullanici;
      await o().vt.tx(async (db) => {
        const sayan = { sorgu: (...a: Parameters<Db['sorgu']>) => { n += 1; return db.sorgu(...a); }, tek: (...a: Parameters<Db['tek']>) => { n += 1; return db.tek(...a); } } as Db;
        await devreyeListesi(sayan, k, { sayfa: 1, sayfaBoyu: 100 });
      });
      return n;
    };
    const once = await say();
    await al('ORN-D12', 'ORN-DZ-1', DUZ);
    await al('ORN-D13', 'ORN-DF-1', FASONLU);
    assert.equal(await say(), once);
  });
});
