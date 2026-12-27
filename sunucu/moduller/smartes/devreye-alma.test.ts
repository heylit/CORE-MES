import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { DevralmaOnizlemesi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import type { DevreyeGeriAlGovdesi, DevreyeGeriAlmaOnizlemesi, DevreyeKayitlariCevabi, DevreyeListeCevabi, DevreyeOnizlemesi, DevreyeSayimCevabi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { DevreyeDuzeltGovdesi, DevreyeHareketiCevabi, EmirFisleriCevabi, EmirTamamlamaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirlerinNetSarfi, kapanisStokDurumlari as stokDurumlari, malzemeFisiDegisiklikleri } from '../stok/disari.ts';
import { devreyeFarkYaz, smartesHareketi } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import {
  DEVREYE_BASKASININ_ISTEGI, DEVREYE_BITMIS_SEC, DEVREYE_BOS, DEVREYE_DEGISTI, DEVREYE_FARK_GECERSIZ, DEVREYE_GERI_ALINAMAZ, DEVREYE_HAMMADDE_SEC, DEVREYE_ISTEK_ESKI, DEVREYE_ISTEK_KAPANDI,
  DEVREYE_ISTEK_VAR, DEVREYE_KENDI_ISTEGI, DEVREYE_ONAY_GEREKLI, DEVREYE_ONAY_KAPALI, DEVREYE_SECIM_GECERSIZ, DEVREYE_SON_DEGIL, DEVREYE_YALNIZ_YONETICI, devreyeListesi, REZERVE_BILINMIYOR,
} from './devreye-alma.ts';
import { devreyeDurumlari } from './devreye-alma-farklari.ts';
import { CORE_FAZLA, GECMIS_OKUNUYOR, SAYIM_ESKI, TABAN_YOK } from './devreye-alma-kurallar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { listeKayitlari } from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, okumaTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';
import { listeYaz } from './sorgular.ts';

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
  const sonuFasonluUrun = async (kod: string): Promise<string> => {
    await yururlugeAl(await kartAc(kod), [adim(tip.a, makine.a, true), adim(tip.b, makine.b, false), fasonAdimi()]);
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
    await tamam(c.yazan, 'POST', '/ayarlar/smartes.yeni-emir-sahibi/degistir', { deger: 'smartes' });
    await ortam.sahip.sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-12-01T00:00:00Z') ON CONFLICT (tek) DO UPDATE SET acilis_ani = EXCLUDED.acilis_ani");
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
    // Bekleyen 12 adet, SmartES'in adedi okunduktan sonra geldi: o adette olup olmadığı bilinmez, fark ondan artandır.
    await ilerlet(e, [100, 60, 20]);
    assert.deepEqual(await op10(), [100, 100, 12, 5, 0, 0, null]);
    await ilerlet(e, [88, 60, 20]);
    assert.deepEqual(await op10(), [88, 100, 12, 5, -12, 0, CORE_FAZLA]);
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

  test('emre bağlı olmayan partide elle çevrilen düşülmez, uyarı olarak görünür', async () => {
    const e = await al('ORN-D17', await fasonluUrun('ORN-DF-17'), FASONLU);
    const giris = (await o().sahip.tek<{ id: number; hedef: number }>(
      "SELECT h.id::int AS id, h.hedef_statu_id AS hedef FROM stok_hareketi h WHERE h.is_emri_id = $1 AND h.tur = 'giris' AND h.aciklama LIKE 'SmartES açılış devri%'", [adimi(e, 30)]))!;
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(giris.id)}/geri-al`, {});
    const konum = await istasyonKonumu(istasyon.b);
    await malKabul('40', konum);
    const parti = (await o().sahip.tek<{ p: number | null }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar = 40', [hammadde, konum]))!.p;
    await tamam(c.yazan, 'POST', '/stok/statu-degistir', { malzemeId: hammadde, konumId: konum, partiId: parti, kaynakStatuId: null, hedefStatuId: giris.hedef, miktar: '40' });
    const x = (await onizle(e)).araParcalar.find((y) => y.opNo === 30);
    assert.equal(x?.adet, 306);
    assert.match(x.uyarilar.join(' '), /Emre bağlı olmayan 40.* düşülmedi/);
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
    await tamam(c.yazan, 'POST', '/stok/mal-kabul', {
      tur: 'diger', satirlar: [{ malzemeId: hammadde, miktar: '450', konumId: depo }], miktarOnayi: [{ malzemeId: hammadde, miktar: '450' }],
    });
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
    // Alım tabanı sonra yazacağı için fark da yazılamaz.
    await ilerlet(e, [130, 60, 20]);
    assert.deepEqual((await onizle(e)).adimlar.map((x) => [x.fark, x.secilen, x.engel])[0], [30, 0, TABAN_YOK]);
    assert.equal((await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?farklar=${farkMetni(e, [[10, 30]])}`)).statusCode, 400);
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

  // ---- Yazma ------------------------------------------------------------------------------------------------------------------------
  interface Secim { farklar?: [number, number][]; girdiler?: string; onler?: string; bitmis?: string }
  interface YazEki extends Secim { hammadde?: 'dus' | 'dusme' | null; bitmisKarari?: 'gir' | 'girme' | null; gerekce?: string; ozet?: string }
  // Hammaddesi kendine ait düz ürün: parça başına yarım birim.
  const kendiUrunu = async (kod: string): Promise<{ kod: string; hm: number; urun: number }> => {
    const hm = await kartAc(null, 'ORN çubuk', 'hammadde');
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [hm]);
    const urun = await kartAc(kod);
    await yururlugeAl(urun, [{ ...adim(tip.a, makine.a, false), bilesenler: [{ malzemeId: hm, miktar: 0.5, fireYuzde: 0 }] }, adim(tip.b, makine.b, false), adim(tip.a, makine.a, false)]);
    return { kod, hm, urun };
  };
  const depoda = async (hm: number, miktar: string): Promise<void> => { await malKabul(miktar, await istasyonKonumu(istasyon.a), { malzemeId: hm }); };
  const secimliOnizle = (e: Emir, s: Secim) => {
    const p = new URLSearchParams();
    if (s.farklar !== undefined) p.set('farklar', farkMetni(e, s.farklar));
    if (s.girdiler !== undefined) p.set('girdiler', s.girdiler);
    if (s.onler !== undefined) p.set('onler', s.onler);
    if (s.bitmis !== undefined) p.set('bitmis', s.bitmis);
    return tamam<DevreyeOnizlemesi>(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?${p.toString()}`);
  };
  // Ekranın gönderdiği gövde: önizlemede görünen seçim ve özeti.
  const govde = async (e: Emir, g: YazEki = {}) => {
    const s = await secimliOnizle(e, g);
    return {
      farklar: s.adimlar.filter((a) => a.secilen > 0).map((a) => `${String(a.isEmriId)}:${String(a.secilen)}`).join(','), girdiler: g.girdiler ?? '', onler: g.onler ?? '', bitmis: g.bitmis ?? '',
      ozet: g.ozet ?? s.ozet, hammadde: g.hammadde === undefined ? 'dus' : g.hammadde, bitmisKarari: g.bitmisKarari === undefined ? 'girme' : g.bitmisKarari, gerekce: g.gerekce ?? 'ORN gerekçe',
    };
  };
  const gonder = (e: Emir, payload: unknown, cerez = c.yazan) => istek(cerez, 'POST', `/smartes/devreye-alma/${String(e.id)}/yaz`, payload);
  const yaz = async (e: Emir, g: YazEki = {}): Promise<number> => {
    const r = await gonder(e, await govde(e, g));
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  };
  const almaHareketleri = (almaId: number) => o().sahip.sorgu<{ id: number; tur: string; neden: string | null; miktar: number; malzeme: number; statulu: boolean; istasyon: number | null; parti: number | null; fis: string; adim: number | null }>(
    `SELECT h.id::int AS id, h.is_emri_id AS adim, h.tur, h.cikis_nedeni AS neden, h.miktar::float8 AS miktar, h.malzeme_id AS malzeme, COALESCE(h.kaynak_statu_id, h.hedef_statu_id) IS NOT NULL AS statulu,
            k.istasyon_id AS istasyon, p.uretim_emri_id AS parti, f.tur AS fis
       FROM stok_hareketi h JOIN stok_malzeme_fisi_hareketi b ON b.hareket_id = h.id JOIN stok_malzeme_fisi f ON f.id = b.fis_id JOIN stok_konum k ON k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id) LEFT JOIN stok_parti p ON p.id = h.parti_id
      WHERE f.devreye_alma_id = $1 ORDER BY h.id`, [almaId]);
  const stokta = async (malzeme: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [malzeme]))!.m;
  const yazilanlar = () => o().sahip.tek(`SELECT (SELECT count(*) FROM stok_hareketi) AS h, (SELECT count(*) FROM uretim_sayimi) AS s, (SELECT count(*) FROM smartes_devreye_alma) AS a,
    (SELECT count(*) FROM stok_malzeme_fisi) AS f, (SELECT sum(miktar) FROM stok_bakiye) AS b, (SELECT count(*) FROM stok_parti) AS p`);
  // İstekler gönderilirken emrin satırı başka işlemde kilitlidir; istekler beklerken kilit bırakılır.
  // arada: istekler kilitte beklerken, kilit bırakılmadan önce biten iş.
  const kilitBeklerken = async <T,>(emirId: number, kac: number, yap: () => Promise<T>[], arada?: () => Promise<void>): Promise<T[]> => {
    const istekler = await o().vt.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]))!;
      const hepsi = yap();
      await kilitteBekleyenler(o().sahip, pid, kac);
      await arada?.();
      return { hepsi };
    });
    return Promise.all(istekler.hepsi);
  };

  test('kabul 2, 3: fark, hammadde ve ara parça tek işlemde yazılır; CORE SmartES’e eşitlenir, hammadde reçete kadar düşer, parça istasyonda emrin partisiyle durur; ikinci açılış boştur', async () => {
    const u = await kendiUrunu('ORN-Y-1');
    const e = await al('ORN-Y1', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ilerlet(e, [125, 60, 20]);
    assert.deepEqual((await onizle(e)).girdiler.map((x) => [x.onerilen, x.adet, x.miktar, x.eksik]), [[125, 125, '62.5', null]]);
    await smartesYazari(`UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 100 WHERE id = ${String(adimi(e, 10))}`);
    const surum = async () => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e.id]))!.s;
    const once = await surum();
    const id = await yaz(e);
    assert.equal((await o().sahip.tek<{ a: number }>('SELECT saglam_adet AS a FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(e, 10)]))?.a, 125, 'bitmiş adımın kapanış adedi farkla büyür');
    assert.deepEqual((await almaHareketleri(id)).map((h) => [h.tur, h.neden, h.miktar, h.malzeme === u.hm, h.statulu, h.istasyon, h.parti, h.fis]), [
      ['cikis', 'uretime_sarf', 62.5, true, false, istasyon.a, null, 'devreye_sarf'], ['giris', null, 12.5, true, true, istasyon.b, e.id, 'devreye_ara'],
    ]);
    assert.deepEqual((await almaHareketleri(id)).map((h) => h.adim), [adimi(e, 10), adimi(e, 20)], 'hareket adımına bağlı');
    assert.equal(await stokta(u.hm), 17.5);
    assert.ok(await surum() > once, 'açık emir ekranı eski sürümle yazamaz');
    const s = await onizle(e);
    assert.deepEqual(s.adimlar.map((a) => [a.smartes, a.core, a.fark]), [[125, 125, 0], [60, 60, 0], [20, 20, 0]]);
    assert.deepEqual([s.girdiler, s.araParcalar], [[], []]);
    assert.equal(await listede(e), undefined, 'eşitlenen emir listeden çıkar');
    const fazla = await o().sahip.sorgu<{ kisi: number; kaynak: string }>("SELECT kisi_id AS kisi, kaynak FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' AND kaynak = 'gecmis' AND adet = 25", [adimi(e, 10)]);
    assert.equal(fazla.length, 1);
    assert.equal(fazla[0]?.kisi, yoneticiId);
    // Aynı istek bir daha: liste değişmiştir.
    assert.equal((await gonder(e, { ...(await govde(e)), ozet: 'a'.repeat(64) })).statusCode, 409);
  });

  test('kabul 2: "düşme" hareket yazmaz ama adedi karara bağlar ve izde kalır; soru cevapsızsa, gerekçe boşsa ya da satır yoksa yazılmaz', async () => {
    const u = await kendiUrunu('ORN-Y-2');
    const e = await al('ORN-Y2', u.kod, DUZ);
    await depoda(u.hm, '10');
    const once = await yazilanlar();
    for (const [ad, g, ileti] of [['cevapsız', { hammadde: null }, DEVREYE_HAMMADDE_SEC], ['gerekçesiz', { gerekce: '  ' }, 'Gerekçe yazın.'],
      ['boş', { girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:0`, bitmis: '0' }, DEVREYE_BOS]] as [string, YazEki, string][]) {
      const r = await gonder(e, await govde(e, g));
      assert.equal(r.statusCode, 400, ad);
      assert.ok(r.body.includes(ileti), `${ad}: ${r.body}`);
    }
    assert.deepEqual(await yazilanlar(), once);
    const id = await yaz(e, { hammadde: 'dusme', gerekce: 'ORN depo sayıldı' });
    assert.deepEqual(await almaHareketleri(id), []);
    assert.equal(await stokta(u.hm), 10);
    assert.deepEqual((await onizle(e)).girdiler, []);
    assert.equal(await listede(e), undefined);
    const iz = (await tamam<DevreyeKayitlariCevabi>(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}/kayitlar`)).kayitlar;
    assert.deepEqual(iz.map(({ zaman: _, ...x }) => x), [{
      id, kisiAd: 'ORN yönetici', onayli: false, hazirlayanAd: null, gerekce: 'ORN depo sayıldı', hammadde: 'dusme', bitmisKarari: 'girme', geriAlma: null,
      satirlar: [
        { tur: 'girdi', opNo: 10, oncekiOpNo: null, adet: 100, miktar: '50', malzeme: iz[0]?.satirlar[0]?.malzeme ?? '', birim: iz[0]?.satirlar[0]?.birim ?? null },
        { tur: 'bitmis', opNo: 30, oncekiOpNo: null, adet: 20, miktar: '20', malzeme: iz[0]?.satirlar[1]?.malzeme ?? '', birim: iz[0]?.satirlar[1]?.birim ?? null },
      ],
    }]);
    assert.ok(iz[0]?.satirlar[0]?.malzeme, 'malzeme adıyla');
    const denetim = JSON.stringify(await o().sahip.tek("SELECT govde FROM denetim_kaydi WHERE yol LIKE '/smartes/devreye-alma/%/yaz' AND govde::text LIKE '%' || $1 || '%' ORDER BY id DESC LIMIT 1", [e.no]));
    assert.match(denetim, /ORN depo sayıldı/);
  });

  test('kabul 6: yetmeyen hammaddede hiçbir şey yazılmaz, eksik miktar yazar; fazla ara parçanın kaynağı yetmezse de', async () => {
    const u = await kendiUrunu('ORN-Y-3');
    const e = await al('ORN-Y3', u.kod, DUZ);
    await depoda(u.hm, '37.5');
    await ilerlet(e, [125, 60, 20]);
    const once = await yazilanlar();
    const r = await gonder(e, await govde(e));
    assert.equal(r.statusCode, 409);
    assert.match(r.body, /OP 10 · .*CORE stoğunda 25 .*eksik\. Hiçbir şey yazılmadı\./);
    assert.deepEqual(await yazilanlar(), once);
    // Satır azaltılınca kalan yazılır; fark ve ara parça da yazılır, geri kalanı yeniden önerilir.
    await yaz(e, { girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:75` });
    assert.equal(await stokta(u.hm), 0);
    assert.deepEqual((await onizle(e)).girdiler.map((x) => [x.onerilen, x.miktar, x.eksik]), [[50, '25', '25']]);
    assert.deepEqual([(await listede(e))?.gecmis, (await listede(e))?.kalan], [50, true]);
    // OP20 25 fazla sayılınca önündeki 40'ın 25'i fazladır; biri başka yere alınmışsa düşülemez.
    const f = await al('ORN-Y3B', await duzUrun('ORN-DZ-Y3'), DUZ);
    await ilerlet(f, [100, 85, 20]);
    const araMiktar = (miktar: number) => o().sahip.sorgu('UPDATE stok_bakiye b SET miktar = $3 FROM stok_parti p WHERE p.id = b.parti_id AND p.uretim_emri_id = $1 AND b.konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $2)', [f.id, istasyon.b, miktar]);
    await araMiktar(15);
    const g = await govde(f, { girdiler: `${String(adimi(f, 10))}:${String(hammadde)}:0`, hammadde: null });
    const once2 = await yazilanlar();
    const r2 = await gonder(f, g);
    assert.equal(r2.statusCode, 409);
    assert.match(r2.body, /OP 20 · .*CORE stoğunda 10 .*eksik/);
    assert.deepEqual(await yazilanlar(), once2);
    await araMiktar(40);
  });

  test('fazla ara parça emirli çıkıştır: üretime sarf sayılmaz, emrin sarfına ve olağan fişine girmez; eksik parça aynı yazımda girer', async () => {
    const e = await al('ORN-Y4', await duzUrun('ORN-DZ-Y4'), DUZ);
    await ilerlet(e, [100, 85, 20]);
    const sarf = () => o().vt.tx((db) => emirlerinNetSarfi(db, [e.id]));
    const once = await sarf();
    const id = await yaz(e, { girdiler: `${String(adimi(e, 10))}:${String(hammadde)}:0`, hammadde: null });
    assert.deepEqual((await almaHareketleri(id)).map((h) => [h.tur, h.neden, h.miktar, h.istasyon, h.fis]), [['cikis', 'diger', 25, istasyon.b, 'devreye_ara'], ['giris', null, 25, istasyon.a, 'devreye_ara']]);
    assert.deepEqual(await sarf(), once);
    const s = await onizle(e);
    assert.deepEqual(s.araParcalar, [], 'düşülen fazla bir daha önerilmez');
    assert.deepEqual(s.adimlar.map((a) => a.core), [100, 85, 20]);
    // Tek satırı Stok Merkezi'nden geri alınamaz: devreye alma bütün olarak geri alınır.
    for (const h of await almaHareketleri(id)) assert.notEqual((await istek(c.yazan, 'POST', `/stok/hareketler/${String(h.id)}/geri-al`, {})).statusCode, 200);
  });

  test('kabul 7: iki kişi aynı anda onaylarsa biri yazar, öteki "liste değişti" alır', async () => {
    const u = await kendiUrunu('ORN-Y-5');
    const e = await al('ORN-Y5', u.kod, DUZ);
    await depoda(u.hm, '200');
    await ilerlet(e, [125, 60, 20]);
    const g = await govde(e);
    const r = await kilitBeklerken(e.id, 2, () => [gonder(e, g), gonder(e, g, c.onayci)]);
    assert.deepEqual(r.map((x) => x.statusCode).sort(), [200, 409]);
    assert.ok(r.find((x) => x.statusCode === 409)?.body.includes(DEVREYE_DEGISTI));
    assert.equal(await stokta(u.hm), 137.5);
    assert.equal((await onizle(e)).adimlar[0]?.core, 125);
  });

  test('ekranda görülenden sonra sayı ya da kaynak değişirse yazılmaz; yalnız eldeki artarsa yazılır', async () => {
    const u = await kendiUrunu('ORN-Y-6');
    const e = await al('ORN-Y6', u.kod, DUZ);
    await depoda(u.hm, '100');
    await ilerlet(e, [125, 60, 20]);
    const eski = await govde(e);
    await ilerlet(e, [126, 60, 20]);
    const once = await yazilanlar();
    const r = await gonder(e, eski);
    assert.equal(r.statusCode, 409);
    assert.ok(r.body.includes(DEVREYE_DEGISTI));
    assert.deepEqual(await yazilanlar(), once);
    const yeni = await govde(e);
    await depoda(u.hm, '40');
    assert.equal((await gonder(e, yeni)).statusCode, 200);
    assert.equal(await stokta(u.hm), 77);
  });

  test('yer seçimi: yalnız seçilen lottan düşer, yetmezse eksik görünür; seçim iki kez geçerse 400', async () => {
    const u = await kendiUrunu('ORN-Y-7');
    const e = await al('ORN-Y7', u.kod, DUZ);
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'ORN-RAF7', 'depo_zemini', 'ORN raf' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    await depoda(u.hm, '60');
    await malKabul('55', depo, { malzemeId: u.hm });
    const g = (await onizle(e)).girdiler[0]!;
    assert.deepEqual([g.kaynaklar.map((k) => k.konum), g.adaylar.map((k) => [k.konum, k.eldeki])], [['ORN istasyon a'], [['ORN istasyon a', '60'], ['ORN raf', '55']]]);
    const yer = g.adaylar[1]!;
    const metin = (adet: number) => `${String(adimi(e, 10))}:${String(u.hm)}:${String(adet)}:${String(yer.konumId)}:${String(yer.partiId ?? 0)}`;
    assert.deepEqual((await secimliOnizle(e, { girdiler: metin(120) })).girdiler.map((x) => [x.kaynaklar.map((k) => [k.konum, k.miktar]), x.eksik]), [[[['ORN raf', '55']], '5']]);
    const cift = await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?girdiler=${metin(1)},${metin(2)}`);
    assert.equal(cift.statusCode, 400);
    assert.ok(cift.body.includes(DEVREYE_SECIM_GECERSIZ));
    const id = await yaz(e, { girdiler: metin(100) });
    assert.deepEqual((await almaHareketleri(id)).map((h) => [h.miktar, h.istasyon]), [[50, null]]);
  });

  test('ayrılan hammadde düşer; ara parça önerilenden çok yazılamaz, azı yazılınca kalanı yeniden önerilir', async () => {
    const u = await kendiUrunu('ORN-Y-8');
    const e = await al('ORN-Y8', u.kod, DUZ);
    await depoda(u.hm, '100');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 70)', [u.hm, e.id]);
    await devirsiz(e);
    const on = (op: number, once: number, adet: number) => `${String(adimi(e, op))}:${String(once)}:${String(adet)}`;
    const cok = await istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?onler=${on(20, 10, 41)}`);
    assert.equal(cok.statusCode, 400);
    const id = await yaz(e, { onler: `${on(20, 10, 15)},${on(30, 20, 0)}` });
    assert.deepEqual((await almaHareketleri(id)).map((h) => [h.tur, h.miktar]), [['cikis', 50], ['giris', 7.5]]);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id IS NULL', [u.hm, e.id]))?.m, 20);
    assert.deepEqual((await onizle(e)).araParcalar.map((x) => [x.opNo, x.adet, x.var]), [[20, 25, 15], [30, 40, 0]]);
    assert.ok(await listede(e), 'önerisi kalan emir listede durur');
  });

  test('hesaptan sonra stok başka işlemde azalırsa yazma kilitte görür: hiçbir şey yazılmaz, stok eksiye düşmez', async () => {
    const u = await kendiUrunu('ORN-Y-12');
    const e = await al('ORN-Y12', u.kod, DUZ);
    await depoda(u.hm, '50');
    const g = await govde(e);
    const once = await yazilanlar();
    const { l } = await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('UPDATE stok_bakiye SET miktar = 20 WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar = 50 RETURNING pg_backend_pid() AS pid', [u.hm]))!;
      const l = gonder(e, g);
      await kilitteBekleyenler(o().sahip, pid, 1);
      return { l };
    });
    const r = await l;
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(await stokta(u.hm), 20);
    assert.deepEqual({ ...(await yazilanlar()) as object, b: 0 }, { ...once as object, b: 0 });
  });

  test('önerilenden çok düşülen hammadde (hurda payı) karara bağlanan adede sayılmaz: sonradan eklenen geçmiş adedin hammaddesi tam önerilir', async () => {
    const u = await kendiUrunu('ORN-Y-13');
    const e = await al('ORN-Y13', u.kod, DUZ);
    await depoda(u.hm, '100');
    await yaz(e, { girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:120` });
    assert.equal(await stokta(u.hm), 40);
    assert.deepEqual((await onizle(e)).girdiler, []);
    await ilerlet(e, [125, 60, 20]);
    assert.deepEqual((await onizle(e)).girdiler.map((x) => [x.onerilen, x.miktar]), [[25, '12.5']]);
  });

  test('ekranda görülenden sonra yalnız kaynak lotların payı değişirse, toplam yetse de yazılmaz', async () => {
    const u = await kendiUrunu('ORN-Y-14');
    const e = await al('ORN-Y14', u.kod, DUZ);
    await depoda(u.hm, '40');
    await depoda(u.hm, '60');
    const kaynaklar = async () => (await onizle(e)).girdiler.map((x) => [x.miktar, x.eksik, x.kaynaklar.map((k) => k.miktar)]);
    assert.deepEqual(await kaynaklar(), [['50', null, ['40', '10']]]);
    const g = await govde(e);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1 AND miktar = 40', [u.hm]);
    assert.deepEqual(await kaynaklar(), [['50', null, ['30', '20']]]);
    const once = await yazilanlar();
    const r = await gonder(e, g);
    assert.equal(r.statusCode, 409);
    assert.ok(r.body.includes(DEVREYE_DEGISTI));
    assert.deepEqual(await yazilanlar(), once);
  });

  test('devreye alınmış emrin geçmiş adedi sonradan değişirse emir yeniden listelenir ve yalnız yeni adet önerilir', async () => {
    const u = await kendiUrunu('ORN-Y-15');
    const e = await al('ORN-Y15', u.kod, DUZ);
    await depoda(u.hm, '100');
    await yaz(e);
    assert.equal(await listede(e), undefined);
    await ilerlet(e, [110, 60, 20]);
    await o().vt.tx((db) => devreyeFarkYaz(db, { uretimEmriId: e.id, kisiId: yoneticiId, farklar: new Map([[adimi(e, 10), 10]]) }));
    const x = await listede(e);
    assert.deepEqual([x?.fark, x?.gecmis, x?.kalan], [0, 10, true]);
    assert.deepEqual((await onizle(e)).girdiler.map((y) => y.onerilen), [10]);
  });

  test('kabul 10, T21: yönetici olmayan yazamaz ve yeniden deneyemez; izi emri okuyan görür; biten emir 409', async () => {
    const u = await kendiUrunu('ORN-Y-9');
    const e = await al('ORN-Y9', u.kod, DUZ);
    const g = await govde(e, { hammadde: 'dusme' });
    for (const yol of ['yaz', 'sayimlari-dene']) {
      const r = await istek(c.ayarci, 'POST', `/smartes/devreye-alma/${String(e.id)}/${yol}`, yol === 'yaz' ? g : {});
      assert.equal(r.statusCode, 403, yol);
      assert.ok(r.body.includes(DEVREYE_YALNIZ_YONETICI), yol);
    }
    assert.equal((await istek('', 'GET', `/smartes/devreye-alma/${String(e.id)}/kayitlar`)).statusCode, 401);
    assert.equal((await istek(c.ayarci, 'GET', `/smartes/devreye-alma/${String(e.id)}/kayitlar`)).statusCode, 403);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 20, istasyon_id = ${String(istasyon.a)} WHERE id = ${String(e.id)}`);
    assert.equal((await gonder(e, g)).statusCode, 409);
  });

  test('kabul 12: devreye fişi emrin Fişler listesinde ayrı karttır; Belgeler listesinde, tek fiş okumasında ve istenmeden Logo akışında yoktur; olağan sarf fişi açılmaz', async () => {
    const u = await kendiUrunu('ORN-Y-10');
    const e = await al('ORN-Y10', u.kod, DUZ);
    await depoda(u.hm, '80');
    const id = await yaz(e);
    const fis = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_malzeme_fisi WHERE devreye_alma_id = $1', [id]))!.id;
    const f = await tamam<EmirFisleriCevabi>(c.yazan, 'GET', `/stok/uretim-emirleri/${String(e.id)}/fisler`);
    const kart = f.kartlar.find((x) => x.tur === 'devreye');
    assert.deepEqual([kart?.toplam, kart?.logo], [null, null]);
    assert.deepEqual(f.hareketler.filter((h) => h.tur === 'devreye').map((h) => [h.miktar, h.belgeNo]), [['50', `DS-${String(fis).padStart(6, '0')}`]]);
    // Emrin olağan fişleri açılışta boş doğar; boş kalır.
    assert.deepEqual(await o().sahip.sorgu("SELECT b.hareket_id FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi b ON b.fis_id = f.id WHERE f.uretim_emri_id = $1 AND f.tur IN ('sarf', 'fire')", [e.id]), []);
    const akis = await o().vt.tx((db) => malzemeFisiDegisiklikleri(db, { zaman: null, id: 0, sinir: 1000 }));
    assert.ok(!akis.some((x) => x.id === fis), 'Logo değişim akışında yok');
    assert.notEqual((await istek(c.yazan, 'GET', `/stok/malzeme-fisleri/${String(fis)}`)).statusCode, 200);
  });

  test('göç: devreye fişi alma kaydına bağlıdır, alma kaydı değişmez ve boş gerekçe almaz', async () => {
    const e = await al('ORN-Y11', 'ORN-DZ-1', DUZ);
    const reddet = (sql: string, p: unknown[], kisit: RegExp) => assert.rejects(o().sahip.sorgu(sql, p), kisit);
    const ekle = "INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, hammadde, kalan, gecmis_adet) VALUES ($1, $2, $3, $4, false, 0) RETURNING id";
    await reddet(ekle, [e.id, yoneticiId, ' ', null], /smartes_devreye_alma_gerekce/);
    await reddet(ekle, [e.id, yoneticiId, 'ORN', 'belki'], /smartes_devreye_alma_hammadde/);
    const { id } = (await o().sahip.tek<{ id: number }>(ekle, [e.id, yoneticiId, 'ORN', null]))!;
    const satir = 'INSERT INTO smartes_devreye_alma_satiri (devreye_alma_id, tur, is_emri_id, malzeme_id, onceki_op_no, adet, onerilen, miktar) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)';
    const is = adimi(e, 20);
    await reddet(satir, [id, 'fark', is, hammadde, null, 5, 5, null], /smartes_devreye_alma_satiri_malzeme/);
    await reddet(satir, [id, 'eksik', is, hammadde, null, 5, 5, '5'], /smartes_devreye_alma_satiri_oncul/);
    await reddet(satir, [id, 'fark', is, null, null, 0, 5, null], /smartes_devreye_alma_satiri_adet/);
    await o().sahip.sorgu(satir, [id, 'eksik', is, hammadde, 10, 5, null, '5']);
    await reddet(satir, [id, 'eksik', is, hammadde, 10, 7, null, '7'], /smartes_devreye_alma_satiri_tek/);
    const fis = 'INSERT INTO stok_malzeme_fisi (tur, devreye_alma_id) VALUES ($1, $2)';
    await reddet(fis, ['devreye_sarf', null], /stok_malzeme_fisi_devreye_bagi/);
    await reddet(fis, ['ambar', id], /stok_malzeme_fisi_devreye_bagi/);
    await o().sahip.sorgu(fis, ['devreye_sarf', id]);
    await reddet(fis, ['devreye_sarf', id], /stok_malzeme_fisi_devreye_turu_tek/);
    await reddet('UPDATE smartes_devreye_alma SET gerekce = $2 WHERE id = $1', [id, 'ORN başka'], /yalnız ekleme|yalniz/i);
    await reddet('DELETE FROM smartes_devreye_alma_satiri WHERE devreye_alma_id = $1', [id], /yalnız ekleme|yalniz/i);
  });

  // ---- Bütün geri alma ve bitmiş parça (4760 D3a) -----------------------------------------------------------------------------------
  const pencereIstegi = (e: Emir, cerez = c.yazan) => istek(cerez, 'GET', `/smartes/devreye-alma/${String(e.id)}/geri-alma`);
  const pencere = async (e: Emir): Promise<DevreyeGeriAlmaOnizlemesi> => { const r = await pencereIstegi(e); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const geriAl = (e: Emir, almaId: number, ek: Partial<DevreyeGeriAlGovdesi> = {}, cerez = c.yazan) =>
    istek(cerez, 'POST', `/smartes/devreye-alma/${String(e.id)}/geri-al`, { devreyeAlmaId: almaId, gerekce: 'ORN yanlış yazıldı', sayimOnayi: false, ...ek });
  const geriAlindi = async (e: Emir, almaId: number, ek: Partial<DevreyeGeriAlGovdesi> = {}): Promise<void> => { const r = await geriAl(e, almaId, ek); assert.equal(r.statusCode, 200, r.body); };
  const reddedildi = async (e: Emir, almaId: number, kalip: RegExp): Promise<void> => {
    const once = await yazilanlar();
    const [w, r] = [await pencere(e), await geriAl(e, almaId)];
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, kalip);
    assert.ok(w.engeller.some((x) => kalip.test(x)), `pencere basmadan önce yazar: ${JSON.stringify(w)}`);
    assert.deepEqual(await yazilanlar(), once, 'hiçbir şey yazılmaz');
  };
  // Emrin stok, ayrılan, sayım ve öneri hâli.
  const hali = async (e: Emir, malzemeler: number[]) => ({
    bakiye: await o().sahip.sorgu(`SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0 ORDER BY 1, 2, 3, 4`, [malzemeler]),
    ayrilan: await o().sahip.sorgu('SELECT malzeme_id, statu_id, miktar::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND miktar <> 0 ORDER BY 1, 2', [e.id]),
    sayim: await o().sahip.sorgu("SELECT is_emri_id, sum(adet)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' GROUP BY 1 ORDER BY 1", [e.id]),
    kapanis: await o().sahip.sorgu('SELECT id, saglam_adet FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY id', [e.id]),
    oneri: await onizle(e),
  });
  const ayir = (malzeme: number, emirId: number, miktar: number, statu: number | null = null) =>
    o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [malzeme, statu, emirId, miktar]);
  const ayrilan = async (malzeme: number, emirId: number): Promise<number> =>
    (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [malzeme, emirId]))!.m;
  const bitmisAdim = (e: Emir, op: number, adet: number) =>
    smartesYazari(`UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = ${String(adet)} WHERE id = ${String(adimi(e, op))}`);
  const kapanis = async (e: Emir, op: number) => (await o().sahip.tek<{ a: number }>('SELECT saglam_adet AS a FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(e, op)]))?.a;
  const duzelt = (e: Emir, op: number, adet: number) => o().vt.tx((db) => devreyeFarkYaz(db, { uretimEmriId: e.id, kisiId: yoneticiId, farklar: new Map([[adimi(e, op), adet]]) }));
  const rafAc = async (kod: string, tur = 'depo_zemini'): Promise<number> =>
    (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, $1, $2, $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [kod, tur]))!.id;
  const kayitlari = async (e: Emir) => (await tamam<DevreyeKayitlariCevabi>(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}/kayitlar`)).kayitlar;
  const fisNeti = (almaId: number) => o().sahip.sorgu<{ tur: string; m: number }>(
    `SELECT f.tur, sum(CASE WHEN (h.tur = 'geri_alma') THEN -h.miktar ELSE h.miktar END)::float8 AS m FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi b ON b.fis_id = f.id JOIN stok_hareketi h ON h.id = b.hareket_id
      WHERE f.devreye_alma_id = $1 GROUP BY 1 ORDER BY 1`, [almaId]);
  // Başka akışın yazdığı hareket: fiş bağı yalnız bu satırlar için aranmaz.
  const fissiz = async (yap: () => Promise<unknown>): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_fisli');
    await yap();
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_fisli');
  };
  const sayimSayisi = (e: Emir) => o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1", [e.id]);

  for (const [ad, lotlu] of [['kapalı', false], ['açık', true]] as const) {
    test(`T29, T32, T51 (lot akışı ${ad}): fark, hammadde, ara parça ve bitmiş parça yazılıp geri alınır; bakiye, ayrılan, sayım, kapanış adedi ve öneri ilk hâliyle aynıdır; SmartES okuması ekleme yapmaz, yeniden alma ilkiyle aynıdır`, async () => {
      const kod = lotlu ? 'B' : 'A';
      const ayarla = (deger: boolean) => tamam(c.yazan, 'POST', '/ayarlar/stok.uretim-lotu-akisi/degistir', { deger });
      const eski = (await o().sahip.tek<{ d: boolean }>("SELECT COALESCE((SELECT deger::text = 'true' FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'), false) AS d"))!.d;
      if (eski !== lotlu) await ayarla(lotlu);
      const u = await kendiUrunu(`ORN-G-1${kod}`);
      const e = await al(`ORN-G1${kod}`, u.kod, DUZ);
      await devirsiz(e);
      await depoda(u.hm, '80');
      await ayir(u.hm, e.id, 5);
      await ilerlet(e, [125, 60, 30]);
      await bitmisAdim(e, 10, 100);
      const once = await hali(e, [u.hm, u.urun]);
      assert.deepEqual([once.oneri.bitmis?.onerilen, once.oneri.bitmis?.konum], [30, 'ORN istasyon a']);
      const g = await govde(e, { bitmisKarari: 'gir' });
      const r = await gonder(e, g);
      assert.equal(r.statusCode, 200, r.body);
      const id = (r.json() as { id: number }).id;
      const hareketler = await almaHareketleri(id);
      assert.deepEqual(hareketler.filter((h) => h.fis === 'devreye_giris').map((h) => [h.tur, h.miktar, h.malzeme, h.statulu, h.istasyon, h.parti]), [['giris', 30, u.urun, false, istasyon.a, e.id]]);
      assert.deepEqual([await stokta(u.urun), await ayrilan(u.hm, e.id), await kapanis(e, 10)], [30, 0, 125]);
      assert.deepEqual((await onizle(e)).bitmis, null, 'karara bağlanan yeniden sorulmaz');
      assert.deepEqual(await pencere(e), { devreyeAlmaId: id, emirNo: e.no, engeller: [], uyarilar: [], sayilanlar: [] });
      await geriAlindi(e, id);
      const sonra = await hali(e, [u.hm, u.urun]);
      assert.deepEqual(sonra, once);
      assert.deepEqual((await fisNeti(id)).map((x) => x.m), (await fisNeti(id)).map(() => 0), 'fişin neti sıfır');
      assert.deepEqual((await kayitlari(e)).map((k) => [k.id, k.bitmisKarari, k.geriAlma?.kisiAd, k.geriAlma?.gerekce]), [[id, 'gir', 'ORN yönetici', 'ORN yanlış yazıldı']]);
      assert.ok((await listede(e)) !== undefined, 'emir yeniden listelenir');
      const denetim = JSON.stringify(await o().sahip.tek("SELECT govde FROM denetim_kaydi WHERE yol LIKE '/smartes/devreye-alma/%/geri-al' AND govde::text LIKE '%' || $1 || '%' ORDER BY id DESC LIMIT 1", [e.no]));
      assert.match(denetim, /geri alındı/);
      // SmartES'in sonraki alımı tabanı bir daha yazmaz.
      const n = await sayimSayisi(e);
      await alimTuru(o().vt, ortami());
      assert.deepEqual(await sayimSayisi(e), n);
      assert.deepEqual(await govde(e, { bitmisKarari: 'gir' }), g, 'özet dahil aynı istek');
      await yaz(e, { bitmisKarari: 'gir' });
      assert.deepEqual([await stokta(u.urun), await stokta(u.hm)], [30, 17.5]);
      if (eski !== lotlu) await ayarla(eski);
    });
  }

  test('T30: taşınan bitmiş parça ve kullanılan ara parça geri almayı durdurur; ileti son hareketi adıyla söyler, pencere bunu basmadan önce yazar', async () => {
    const u = await kendiUrunu('ORN-G-2');
    const e = await al('ORN-G2', u.kod, DUZ);
    await devirsiz(e);
    await depoda(u.hm, '50');
    const id = await yaz(e, { bitmisKarari: 'gir' });
    const giris = (await almaHareketleri(id)).find((h) => h.fis === 'devreye_giris')!;
    const parti = (await o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_hareketi WHERE id = $1', [giris.id]))!.p;
    const raf = await rafAc('ORN-RG2');
    await tamam(c.yazan, 'POST', '/stok/tasima', { malzemeId: u.urun, kaynakKonumId: await istasyonKonumu(istasyon.a), partiId: parti, hedefKonumId: raf, miktar: '3', aciklama: 'ORN rafa' });
    await reddedildi(e, id, /ORN istasyon a.*20 .*yerinde değil \(kalan 17.*taşıma.* 3 .*ORN rafa.*Önce onu geri alın/);
    const tasima = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer'", [u.urun]))!.id;
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(tasima)}/geri-al`, {});
    // Ara parçanın statüsü değişmiş: yerinde değildir (kapanışın çeviriyle taşıdığı parça da bu hâldedir).
    const ara = (await o().sahip.tek<{ konum: number; parti: number; statu: number }>(
      "SELECT hedef_konum_id AS konum, parti_id::int AS parti, hedef_statu_id AS statu FROM stok_hareketi WHERE id = $1", [(await almaHareketleri(id)).find((h) => h.fis === 'devreye_ara' && h.istasyon === istasyon.b)!.id]))!;
    await tamam(c.yazan, 'POST', '/stok/statu-degistir', { malzemeId: u.hm, konumId: ara.konum, partiId: ara.parti, kaynakStatuId: ara.statu, hedefStatuId: null, miktar: '1' });
    await reddedildi(e, id, /ORN istasyon b.*yerinde değil.*statü değişimi/);
    const cevirme = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer'", [u.hm]))!.id;
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(cevirme)}/geri-al`, {});
    await geriAlindi(e, id);
  });

  test('T31: yalnız son devreye alma geri alınır; aynı anda iki geri almadan biri yazar', async () => {
    const u = await kendiUrunu('ORN-G-3');
    const e = await al('ORN-G3', u.kod, DUZ);
    await depoda(u.hm, '100');
    const ilk = await yaz(e, { girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:60` });
    const son = await yaz(e);
    const r = await geriAl(e, ilk);
    assert.equal(r.statusCode, 409);
    assert.ok(r.body.includes(DEVREYE_SON_DEGIL));
    const iki = await kilitBeklerken(e.id, 2, () => [geriAl(e, son), geriAl(e, son, {}, c.onayci)]);
    assert.deepEqual(iki.map((x) => x.statusCode).sort(), [200, 409]);
    assert.equal(await stokta(u.hm), 70);
    // Son geri alınınca önceki "son" olur.
    assert.equal((await pencere(e)).devreyeAlmaId, ilk);
    await geriAlindi(e, ilk);
    assert.equal(await stokta(u.hm), 100);
    assert.equal((await pencereIstegi(e)).statusCode, 404);
    assert.equal((await geriAl(e, ilk)).statusCode, 409);
  });

  test('T31: emir kilidini beklerken araya giren sayım görülür: yazma eski listeyle yazmaz, geri alma adedi eksiye düşürmez', async () => {
    const u = await kendiUrunu('ORN-G-16');
    const e = await al('ORN-G16', u.kod, DUZ);
    await ilerlet(e, [125, 60, 20]);
    const beklerken = async (op: number, adet: number, yap: () => ReturnType<typeof gonder>) => {
      const { istem } = await o().vt.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]))!;
        const istem = yap();
        await kilitteBekleyenler(o().sahip, pid, 1);
        await devreyeFarkYaz(db, { uretimEmriId: e.id, kisiId: yoneticiId, farklar: new Map([[adimi(e, op), adet]]) });
        return { istem };
      });
      return istem;
    };
    const g = await govde(e, { hammadde: 'dusme' });
    assert.equal((await beklerken(10, 5, () => gonder(e, g))).statusCode, 409);
    const id = await yaz(e, { hammadde: 'dusme' });
    const r = await beklerken(10, -106, () => geriAl(e, id));
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /OP 10 adedi 19; devreye almanın eklediği 20 geri alınamaz/);
  });

  test('T33, T60, T61: arada düzeltilmiş adet eksiye düşecekse durur, tam sınırda sıfıra iner; kapanış adedi eski değere yazılmaz, fark kadar iner', async () => {
    const u = await kendiUrunu('ORN-G-4');
    const e = await al('ORN-G4', u.kod, DUZ);
    await ilerlet(e, [125, 60, 20]);
    await bitmisAdim(e, 10, 100);
    const id = await yaz(e, { hammadde: 'dusme' });
    await duzelt(e, 10, -101);
    await reddedildi(e, id, /OP 10 adedi 24.*25 geri alınamaz/);
    await duzelt(e, 10, 1);
    assert.equal(await kapanis(e, 10), 25);
    await geriAlindi(e, id);
    assert.deepEqual([await kapanis(e, 10), (await onizle(e)).adimlar[0]?.core], [0, 0]);
    // Kapanış adedi elle küçültülmüşse sınır odur.
    const f = await al('ORN-G4B', u.kod, DUZ);
    await ilerlet(f, [125, 60, 20]);
    await bitmisAdim(f, 10, 100);
    const ikinci = await yaz(f, { hammadde: 'dusme' });
    await bitmisAdim(f, 10, 40);
    await geriAlindi(f, ikinci);
    assert.equal(await kapanis(f, 10), 15);
  });

  test('T33: bitmiş ya da iptal edilmiş emirde geri alma 409; T48: gerekçesiz 400, yönetici olmayan 403', async () => {
    const e = await al('ORN-G5', 'ORN-DZ-1', DUZ);
    const id = await yaz(e, { hammadde: 'dusme' });
    assert.equal((await geriAl(e, id, { gerekce: '  ' })).statusCode, 400);
    for (const r of [await geriAl(e, id, {}, c.ayarci), await pencereIstegi(e, c.ayarci)]) {
      assert.equal(r.statusCode, 403);
      assert.ok(r.body.includes(DEVREYE_YALNIZ_YONETICI));
    }
    assert.equal((await geriAl(e, id, {}, '')).statusCode, 401);
    for (const [hal, eski] of [["durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 20, istasyon_id = " + String(istasyon.a), "durum = 'planli', baslama = NULL, bitis = NULL, saglam_adet = NULL, istasyon_id = NULL"], ["durum = 'iptal', iptal = now()", "durum = 'planli', iptal = NULL"]]) {
      await smartesYazari(`UPDATE uretim_emri SET ${hal!} WHERE id = ${String(e.id)}`);
      for (const r of [await geriAl(e, id), await pencereIstegi(e)]) { assert.equal(r.statusCode, 409, hal); assert.ok(r.body.includes(DEVREYE_GERI_ALINAMAZ)); }
      await smartesYazari(`UPDATE uretim_emri SET ${eski!} WHERE id = ${String(e.id)}`);
    }
    await geriAlindi(e, id);
  });

  test('T34, T36: bitmiş parça sorusu cevapsızsa 400; “girme” hareket yazmaz ama karara bağlar; seçilen yere girer, karantina, hurda ve pasif konum reddedilir, önerilenden çok yazılmaz', async () => {
    const u = await kendiUrunu('ORN-G-6');
    const e = await al('ORN-G6', u.kod, DUZ);
    await depoda(u.hm, '10');
    const once = await yazilanlar();
    const cevapsiz = await gonder(e, await govde(e, { hammadde: 'dusme', bitmisKarari: null }));
    assert.equal(cevapsiz.statusCode, 400);
    assert.ok(cevapsiz.body.includes(DEVREYE_BITMIS_SEC));
    const [raf, karantina, hurda, pasif] = [await rafAc('ORN-RG6'), await rafAc('ORN-KRG6', 'karantina'), await rafAc('ORN-HRG6', 'hurda'), await rafAc('ORN-PRG6')];
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [pasif]);
    const bak = (s: string) => istek(c.yazan, 'GET', `/smartes/devreye-alma/${String(e.id)}?bitmis=${s}`);
    for (const s of [`20:${String(karantina)}`, `20:${String(hurda)}`, `20:${String(pasif)}`, '21', 'x']) assert.notEqual((await bak(s)).statusCode, 200, s);
    // Önizlemesi geçmiş istekte konum sonradan karantinaya çevrilirse yazılmaz.
    assert.equal((await gonder(e, { ...(await govde(e, { hammadde: 'dusme', bitmisKarari: 'gir' })), bitmis: `20:${String(karantina)}` })).statusCode, 409);
    assert.deepEqual(await yazilanlar(), once);
    const g = await secimliOnizle(e, { bitmis: `12:${String(raf)}` });
    assert.deepEqual([g.bitmis?.onerilen, g.bitmis?.adet, g.bitmis?.konumId, g.bitmis?.konum], [20, 12, raf, 'ORN-RG6']);
    const id = await yaz(e, { hammadde: 'dusme', bitmis: `12:${String(raf)}`, bitmisKarari: 'gir' });
    assert.deepEqual((await almaHareketleri(id)).map((h) => [h.tur, h.miktar, h.malzeme, h.fis]), [['giris', 12, u.urun, 'devreye_giris']]);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [u.urun, raf]))?.m, 12);
    assert.equal((await listede(e))?.kalan, true, 'kalan 8 için yeniden listelenir');
    const ikinci = await yaz(e, { hammadde: null, bitmisKarari: 'girme' });
    assert.deepEqual(await almaHareketleri(ikinci), []);
    assert.deepEqual([(await onizle(e)).bitmis, await listede(e), await stokta(u.urun)], [null, undefined, 12]);
    assert.deepEqual((await kayitlari(e)).map((k) => [k.bitmisKarari, k.satirlar.map((x) => [x.tur, x.opNo, x.adet])]), [['girme', [['bitmis', 30, 8]]], ['gir', [['girdi', 10, 100], ['bitmis', 30, 12]]]]);
  });

  test('T74: “girme” denen bitmiş parça sonradan “Stokta tamamla” ya da elle girişle ikinci kez girmez, kapanış maddesi eksik saymaz; geri alınmış “girme” sayılmaz', async () => {
    const u = await kendiUrunu('ORN-G-74');
    const e = await al('ORN-G74', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 60]]);
    await yaz(e, { hammadde: 'dusme', bitmis: '20', bitmisKarari: 'gir' });
    const girmeyen = await yaz(e, { hammadde: null, bitmisKarari: 'girme' });
    const oku = () => tamam<EmirTamamlamaCevabi>(c.yazan, 'GET', `/stok/uretim-emirleri/${String(e.id)}/tamamlama`);
    const bitir = (saglam: number) => smartesYazari(`UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = ${String(saglam)}, istasyon_id = ${String(istasyon.a)} WHERE id = ${String(e.id)}`);
    const kapanis = async () => (await stokDurumlari(o().sahip, [e.id])).get(e.id)?.ayrinti?.split(';')[0];
    await bitir(65);
    const kismi = await oku();
    assert.deepEqual([kismi.cikti, kismi.engel], [{ girilen: '20', kalan: '5', girmeyen: 40 }, null]);
    assert.equal(await kapanis(), '20 / 65 stoğa girdi, 40 parça devreye alırken girilmedi (zaten kayıtlı ya da sevk edilmiş)');
    const raf = await rafAc('ORN-RG74');
    const fazla = await istek(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: e.id, malzemeId: u.urun, miktar: '6', konumId: raf });
    assert.equal(fazla.statusCode, 400, fazla.body);
    assert.ok(fazla.body.includes('girilmemiş adedini (5) aşamaz; devreye alırken 40 parça için'), fazla.body);
    await tamam(c.yazan, 'POST', `/stok/uretim-emirleri/${String(e.id)}/tamamla`, {});
    assert.equal(await stokta(u.urun), 25);
    const son = await oku();
    assert.deepEqual([son.cikti.kalan, son.engel], ['0', 'Bu emir stokta zaten tamamlandı.']);
    assert.equal((await istek(c.yazan, 'POST', `/stok/uretim-emirleri/${String(e.id)}/tamamla`, {})).statusCode, 409);
    assert.equal(await kapanis(), '25 / 65 stoğa girdi, 40 parça devreye alırken girilmedi (zaten kayıtlı ya da sevk edilmiş)');
    assert.equal(await stokta(u.urun), 25);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'basladi', bitis = NULL, saglam_adet = NULL WHERE id = ${String(e.id)}`);
    await tamam(c.yazan, 'POST', `/smartes/devreye-alma/${String(e.id)}/geri-al`, { devreyeAlmaId: girmeyen, gerekce: 'ORN yanlış cevap', sayimOnayi: false });
    await bitir(65);
    assert.deepEqual((await oku()).cikti, { girilen: '25', kalan: '40', girmeyen: 0 });
  });

  test('T35, T67, T70: elle, düzeltmeyle ya da sevk akışıyla girmiş ürün önerilenden düşülür; devreye almanın kendi girişi iki kez düşülmez', async () => {
    const u = await kendiUrunu('ORN-G-7');
    const e = await al('ORN-G7', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 60]]);
    assert.equal((await onizle(e)).bitmis?.adet, 60);
    await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    assert.equal(await stokta(u.urun), 60);
    await ilerlet(e, [100, 100, 100]);
    assert.deepEqual([(await onizle(e)).bitmis?.onerilen, (await onizle(e)).bitmis?.girilmis], [40, 0]);
    // Aynı hâl, birincisi "girme" ve arada 10 elle giriş.
    const f = await al('ORN-G7B', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 60]]);
    await yaz(f, { hammadde: 'dusme', bitmisKarari: 'girme' });
    await ilerlet(f, [100, 100, 100]);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = ${String(f.id)}`);
    const raf = await rafAc('ORN-RG7');
    await tamam(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: f.id, malzemeId: u.urun, miktar: '10', konumId: raf });
    assert.deepEqual([(await onizle(f)).bitmis?.onerilen, (await onizle(f)).bitmis?.girilmis], [30, 10]);
    // Sayım dışı her üretimden giriş (doğrudan sevk, kalite, düzeltme) düşülür; açıklaması ne olursa olsun.
    const parti = (await o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2', [f.id, u.urun]))!.p;
    await fissiz(() => o().sahip.tx(async (db) => {
      await db.sorgu(`INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, hedef_konum_id, miktar, giris_kaynagi, uretim_emri_id, kisi_id, hedef_kalite_durumu, aciklama)
        VALUES ('giris', $1, $2, 'giris', $3, 7, 'uretim', $4, $5, 'serbest', 'Doğrudan sevk · ORN')`, [u.urun, parti, raf, f.id, yoneticiId]);
      await db.sorgu('UPDATE stok_bakiye SET miktar = miktar + 7 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3', [u.urun, raf, parti]);
    }));
    assert.deepEqual([(await onizle(f)).bitmis?.onerilen, (await onizle(f)).bitmis?.girilmis], [23, 17]);
    // Önizlemeden sonra elle giren parça ikinci kez girmez.
    const g = await govde(f, { hammadde: null, bitmisKarari: 'gir' });
    await tamam(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: f.id, malzemeId: u.urun, miktar: '3', konumId: raf });
    assert.equal((await gonder(f, g)).statusCode, 409);
  });

  test('T35: aynı anda elle giriş ve devreye alma: elle giren parça ikinci kez girmez, ikisi birbirini kilitlemez', async () => {
    const u = await kendiUrunu('ORN-G-15');
    const e = await al('ORN-G15', u.kod, DUZ);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = ${String(e.id)}`);
    const g = await govde(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    const { istekler } = await o().vt.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await islemKilidiAl(db, 'stok_emir_tamamlama', e.id);
      const istekler = [istek(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: e.id, malzemeId: u.urun, miktar: '4' })];
      await kilitteBekleyenler(o().sahip, pid, 1);
      istekler.push(gonder(e, g));
      await kilitteBekleyenler(o().sahip, pid, 2);
      return { istekler };
    });
    const [elle, yazim] = await Promise.all(istekler);
    assert.deepEqual([elle?.statusCode, yazim?.statusCode], [200, 409], `${elle?.body ?? ''} ${yazim?.body ?? ''}`);
    assert.equal(await stokta(u.urun), 4);
    assert.equal((await onizle(e)).bitmis?.onerilen, 16);
  });

  test('T37: son adım fasonsa bitmiş parça önerilmez; ardında adım olan ya da üst emre birleşen kolda satır yazılamaz', async () => {
    const f = await al('ORN-G8F', await sonuFasonluUrun('ORN-DS-8'), [['TRX10', 50], ['ORNFB10', 30]]);
    assert.equal((await onizle(f)).bitmis, null);
    const u = await kendiUrunu('ORN-G-8');
    const e = await al('ORN-G8', u.kod, DUZ);
    // Sonda kontrol adımı: son sayılan adım OP20'dir, canlı sayım ise ardında adım olan OP20'de ürün girmez.
    await smartesYazari(`UPDATE uretim_emirleri_is_emri SET kontrol_disi = true, fason_firmasiz = false, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, fason_firma_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = ${String(adimi(e, 30))}`);
    const b = (await onizle(e)).bitmis;
    assert.deepEqual([b?.opNo, b?.adet], [20, 60]);
    assert.match(b?.engel ?? '', /elle bakılmalı/);
    await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    assert.equal(await stokta(u.urun), 0);
  });

  test('T46: geri alma ve bitmiş parça kısıtları doğrudan veritabanında; D3a’dan önceki kayıt geçerlidir', async () => {
    const e = await al('ORN-G9', 'ORN-DZ-1', DUZ);
    const id = await yaz(e, { hammadde: 'dusme' });
    const reddet = (sql: string, p: unknown[], kisit: RegExp) => assert.rejects(o().sahip.sorgu(sql, p), kisit);
    const ekle = 'INSERT INTO smartes_devreye_alma_geri_alma (devreye_alma_id, geri_alan_kisi_id, gerekce) VALUES ($1, $2, $3)';
    await reddet(ekle, [id, yoneticiId, ' '], /geri_alma_gerekce/);
    await o().sahip.sorgu(ekle, [id, yoneticiId, 'ORN']);
    await reddet(ekle, [id, yoneticiId, 'ORN'], /geri_alma_tek/);
    await reddet('UPDATE smartes_devreye_alma_geri_alma SET gerekce = $2 WHERE devreye_alma_id = $1', [id, 'ORN başka'], /yalnız ekleme|yalniz/i);
    const satir = 'INSERT INTO smartes_devreye_alma_satiri (devreye_alma_id, tur, is_emri_id, malzeme_id, adet, onerilen, miktar, konum_id) VALUES ($1, $2, $3, $4, 1, 1, 1, $5)';
    const konum = await istasyonKonumu(istasyon.a);
    await reddet(satir, [id, 'girdi', adimi(e, 20), hammadde, konum], /satiri_konum/);
    await reddet(satir, [id, 'baska', adimi(e, 20), hammadde, null], /satiri_tur/);
    await o().sahip.sorgu(satir, [id, 'bitmis', adimi(e, 20), hammadde, konum]);
    await reddet("INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, kalan, gecmis_adet, bitmis_karari) VALUES ($1, $2, 'ORN', false, 0, 'belki')", [e.id, yoneticiId], /bitmis_karari/);
    // Sütun gelmeden önce yazılmış kayıt gibi: soru sorulmamıştır.
    assert.deepEqual(await o().sahip.tek("INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, kalan, gecmis_adet) VALUES ($1, $2, 'ORN', false, 0) RETURNING bitmis_karari AS k, bitmis_soruldu AS s", [e.id, yoneticiId]), { k: null, s: false });
    await reddet('INSERT INTO stok_devreye_rezerve_dususu (hareket_id, miktar) SELECT max(id), -1 FROM stok_hareketi', [], /dususu_miktar/);
  });

  test('T50, T64: çıkış ayrılanı sıfırda durarak düşer, geri alma yalnız düşeni verir; hareketlerden biri önceden geri alınmışsa kalanı bir kez döner', async () => {
    const u = await kendiUrunu('ORN-G-10');
    const e = await al('ORN-G10', u.kod, DUZ);
    await devirsiz(e);
    await depoda(u.hm, '80');
    await ayir(u.hm, e.id, 5);
    const id = await yaz(e);
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [30, 0]);
    // Ara parça girişlerinden biri başka yolla geri alınmış.

    const ara = (await almaHareketleri(id)).find((h) => h.fis === 'devreye_ara')!;
    await fissiz(() => o().sahip.tx(async (db) => {
      await db.sorgu(`INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, miktar, uretim_emri_id, geri_alinan_id, kisi_id, kaynak_statu_id, kaynak_kalite_durumu, is_emri_id)
        SELECT 'geri_alma', malzeme_id, parti_id, parti_secimi, hedef_konum_id, miktar, uretim_emri_id, id, kisi_id, hedef_statu_id, hedef_kalite_durumu, is_emri_id FROM stok_hareketi WHERE id = $1`, [ara.id]);
      await db.sorgu(`DELETE FROM stok_bakiye b USING stok_hareketi h WHERE h.id = $1 AND b.malzeme_id = h.malzeme_id AND b.konum_id = h.hedef_konum_id AND b.parti_id IS NOT DISTINCT FROM h.parti_id
        AND b.statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND b.miktar = h.miktar`, [ara.id]);
    }));
    assert.equal(await listede(e), undefined);
    await geriAlindi(e, id);
    assert.ok((await listede(e)) !== undefined, 'farkı olmasa da hammaddesi için yeniden listelenir');
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [80, 5]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE geri_alinan_id = $1', [ara.id]))?.n, 1);
    // "Fazla" ara parça çıkışında da.
    const f = await al('ORN-G10B', await duzUrun('ORN-DZ-G10'), DUZ);
    await ilerlet(f, [100, 85, 20]);
    const statu = (await onizle(f)).araParcalar.find((x) => x.yon === 'fazla')!.kaynaklar[0]!;
    const yer = (await o().sahip.tek<{ m: number; s: number }>('SELECT malzeme_id AS m, statu_id AS s FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2 AND miktar = 40', [statu.konumId, statu.partiId]))!;
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [f.id]);
    await ayir(yer.m, f.id, 9, yer.s);
    const ikinci = await yaz(f, { girdiler: `${String(adimi(f, 10))}:${String(hammadde)}:0`, hammadde: null });
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [f.id, yer.s]))?.m, 0);
    await geriAlindi(f, ikinci);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [f.id, yer.s]))?.m, 9);
  });

  test('T65: girilen ara ya da bitmiş parça başka emre ayrıldıysa geri alma durur', async () => {
    const u = await kendiUrunu('ORN-G-11');
    const e = await al('ORN-G11', u.kod, DUZ);
    const baska = await al('ORN-G11B', 'ORN-DZ-1', [['TRX10', 0], ['ORNFB10', 0], ['TRX20', 0]]);
    await devirsiz(e);
    await depoda(u.hm, '50');
    const id = await yaz(e, { bitmisKarari: 'gir' });
    await ayir(u.urun, baska.id, 5);
    await reddedildi(e, id, /20 .*emre ayrılmış; ayrılmamış 15.*Önce ayrılanı/);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [baska.id]);
    const ara = (await o().sahip.tek<{ statu: number }>('SELECT hedef_statu_id AS statu FROM stok_hareketi WHERE id = $1', [(await almaHareketleri(id)).find((h) => h.fis === 'devreye_ara')!.id]))!;
    await ayir(u.hm, baska.id, 1, ara.statu);
    await reddedildi(e, id, /emre ayrılmış/);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [baska.id]);
    await geriAlindi(e, id);
  });

  test('T67 eki: geri alınan elle giriş önerilenden düşülmez', async () => {
    const u = await kendiUrunu('ORN-G-31');
    const f = await al('ORN-G31', u.kod, DUZ);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = ${String(f.id)}`);
    const raf = await rafAc('ORN-RG31');
    await tamam(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: f.id, malzemeId: u.urun, miktar: '6', konumId: raf });
    assert.deepEqual([(await onizle(f)).bitmis?.onerilen, (await onizle(f)).bitmis?.girilmis], [14, 6]);
    const h = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'giris'", [u.urun]))!.id;
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
    assert.deepEqual([(await onizle(f)).bitmis?.onerilen, (await onizle(f)).bitmis?.girilmis], [20, 0]);
  });

  test('T30 eki: yoldaki teslime ayrılmış bitmiş parça geri almayı durdurur', async () => {
    const u = await kendiUrunu('ORN-G-32');
    const e = await al('ORN-G32', u.kod, DUZ);
    const id = await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    const giris = (await almaHareketleri(id)).find((h) => h.fis === 'devreye_giris')!;
    const raf = await rafAc('ORN-RG32');
    await o().sahip.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
      SELECT 'ORN-T32', 'orn-t32', malzeme_id, 4, parti_id, hedef_konum_id, $2, $3 FROM stok_hareketi WHERE id = $1`, [giris.id, raf, yoneticiId]);
    await reddedildi(e, id, /kalan 16.*yoldaki bir teslime ayrılmış/);
    await o().sahip.sorgu("DELETE FROM stok_teslim WHERE no = 'ORN-T32'");
    await geriAlindi(e, id);
  });

  test('T61 eki: kapanış adedi farkın altına indirilmişse geri alma 409', async () => {
    const u = await kendiUrunu('ORN-G-33');
    const f = await al('ORN-G33', u.kod, DUZ);
    await ilerlet(f, [125, 60, 20]);
    await bitmisAdim(f, 10, 100);
    const id = await yaz(f, { hammadde: 'dusme' });
    await bitmisAdim(f, 10, 24);
    await reddedildi(f, id, /OP 10 adedi 24.*25 geri alınamaz/);
    await bitmisAdim(f, 10, 25);
    await geriAlindi(f, id);
    assert.equal(await kapanis(f, 10), 0);
  });

  test('T66 eki: devreye almadan önceki sayım onay istemez', async () => {
    const u = await kendiUrunu('ORN-G-34');
    const e = await al('ORN-G34', u.kod, DUZ);
    await devirsiz(e);
    await depoda(u.hm, '80');
    await o().sahip.sorgu("UPDATE stok_konum SET son_sayim = now() - interval '1 hour' WHERE istasyon_id = $1", [istasyon.a]);
    const id = await yaz(e);
    assert.deepEqual((await pencere(e)).sayilanlar, []);
    await geriAlindi(e, id);
    await o().sahip.sorgu('UPDATE stok_konum SET son_sayim = NULL WHERE istasyon_id = $1', [istasyon.a]);
  });

  test('T34 eki: bitmiş satırında seçilen konum izde kalır', async () => {
    const u = await kendiUrunu('ORN-G-35');
    const e = await al('ORN-G35', u.kod, DUZ);
    const raf = await rafAc('ORN-RG35');
    const id = await yaz(e, { hammadde: 'dusme', bitmis: `12:${String(raf)}`, bitmisKarari: 'gir' });
    assert.equal((await o().sahip.tek<{ k: number }>("SELECT konum_id AS k FROM smartes_devreye_alma_satiri WHERE devreye_alma_id = $1 AND tur = 'bitmis'", [id]))?.k, raf);
  });

  // ---- Fiş düzeltmesi (D4) -----------------------------------------------------------------------------------------------------------
  const satirYolu = (id: number, ek = '') => `/stok/devreye-hareketleri/${String(id)}${ek}`;
  const satirDuzelt = (id: number, g: Partial<DevreyeDuzeltGovdesi>, cerez = c.yazan) => istek(cerez, 'POST', `${satirYolu(id)}/duzelt`, { miktar: '1', kaynak: null, gerekce: 'ORN sayıldı', ...g });
  const duzeltildi = async (id: number, g: Partial<DevreyeDuzeltGovdesi>): Promise<number> => { const r = await satirDuzelt(id, g); assert.equal(r.statusCode, 200, r.body); return (r.json() as { hareketId: number }).hareketId; };
  const satirReddi = async (id: number, g: Partial<DevreyeDuzeltGovdesi>, durum: number, kalip: RegExp, cerez = c.yazan): Promise<void> => {
    const once = await yazilanlar();
    const r = await satirDuzelt(id, g, cerez);
    assert.equal(r.statusCode, durum, r.body);
    assert.match(r.body, kalip);
    assert.deepEqual(await yazilanlar(), once, 'hiçbir şey yazılmaz');
  };
  const satiri = async (almaId: number, fis: string): Promise<number> => (await almaHareketleri(almaId)).find((h) => h.fis === fis && h.tur !== 'geri_alma')!.id;

  test('T54: hammadde satırı düzeltilir: eski hareket geri alınır, yenisi aynı fişe yazılır, gerekçe ve kişi izde kalır; yetkisiz 403, gerekçesiz 400, stok yetmezse 409 ve eski satır yerinde', async () => {
    const u = await kendiUrunu('ORN-F-1');
    const e = await al('ORN-F1', u.kod, DUZ);
    await depoda(u.hm, '80');
    const id = await yaz(e);
    const h = await satiri(id, 'devreye_sarf');
    assert.equal(await stokta(u.hm), 30);
    const oku = await tamam<DevreyeHareketiCevabi>(c.yazan, 'GET', satirYolu(h));
    assert.deepEqual([oku.miktar, oku.yon, oku.enCok, oku.kaynakSecilir, oku.adaylar.map((a) => a.eldeki)], ['50', 'cikis', null, true, ['80']], 'satırın kendi miktarı da seçilebilir');
    for (const [yontem, yol] of [['GET', satirYolu(h)], ['POST', `${satirYolu(h)}/duzelt`]] as const) {
      const r = await istek(c.ayarci, yontem, yol, yontem === 'POST' ? { miktar: '45', kaynak: null, gerekce: 'ORN' } : undefined);
      assert.equal(r.statusCode, 403);
      assert.match(r.body, /yalnız yönetici/);
    }
    await satirReddi(h, { miktar: '45', gerekce: '  ' }, 400, /Gerekçe yazın/);
    await satirReddi(h, { miktar: '50' }, 400, /değişen bir şey yok/);
    await satirReddi(h, { miktar: '80.001' }, 409, /./);
    await satirReddi(999_999, { miktar: '1' }, 404, /bulunamadı/);
    const yeni = await duzeltildi(h, { miktar: '45.5' });
    assert.equal(await stokta(u.hm), 34.5);
    assert.deepEqual((await almaHareketleri(id)).map((x) => [x.id === yeni, x.tur, x.miktar, x.fis]), [[false, 'cikis', 50, 'devreye_sarf'], [false, 'geri_alma', 50, 'devreye_sarf'], [true, 'cikis', 45.5, 'devreye_sarf']]);
    const f = await tamam<EmirFisleriCevabi>(c.yazan, 'GET', `/stok/uretim-emirleri/${String(e.id)}/fisler`);
    assert.deepEqual(f.devreyeFisleri.map((x) => x.satirlar.map((s) => s.miktar)), [['45.5']]);
    assert.deepEqual(f.hareketler.filter((x) => x.tur === 'devreye').map((x) => [x.miktar, x.duzeltilebilir, x.aciklama]).sort(), [['-50', false, null], ['45.5', true, 'ORN sayıldı'], ['50', false, null]]);
    await satirReddi(h, { miktar: '40' }, 409, /arada düzeltilmiş/);
    // Karara bağlanan adet değişmez: emir yeniden önerilmez.
    assert.deepEqual((await onizle(e)).girdiler, []);
    assert.equal(await listede(e), undefined);
    assert.deepEqual(await o().sahip.sorgu('SELECT eski_hareket_id::int AS eski, yeni_hareket_id::int AS yeni, asil_hareket_id::int AS asil, gerekce, kisi_id AS kisi FROM stok_devreye_duzeltmesi WHERE asil_hareket_id = $1', [h]),
      [{ eski: h, yeni, asil: h, gerekce: 'ORN sayıldı', kisi: yoneticiId }]);
  });

  test('4860: düzeltme penceresi, satır yazıldıktan sonra sayılmış malzemeyi söyler; önceki sayımı söylemez; düzeltmeyi durdurmaz', async () => {
    const [u, v] = [await kendiUrunu('ORN-F-92'), await kendiUrunu('ORN-F-93')];
    const e = await al('ORN-F92', u.kod, DUZ);
    await depoda(u.hm, '80');
    await depoda(v.hm, '60');
    const say = (zaman: string, p: unknown[] = []) => o().sahip.sorgu(`UPDATE stok_konum SET son_sayim = ${zaman} WHERE istasyon_id = $1`, [istasyon.a, ...p]);
    const sayimi = async (id: number, ek = '') => (await tamam<DevreyeHareketiCevabi>(c.yazan, 'GET', satirYolu(id, ek))).sonSayim;
    try {
      await say("now() - interval '1 hour'");
      const h = await satiri(await yaz(e), 'devreye_sarf');
      const baska = `?malzemeId=${String(v.hm)}`;
      assert.deepEqual([await sayimi(h), await sayimi(h, baska)], [null, null]);
      await say("(SELECT zaman + interval '5 milliseconds' FROM stok_hareketi WHERE id = $2)", [h]);
      assert.deepEqual([typeof await sayimi(h), typeof await sayimi(h, baska)], ['string', 'string']);
      const yeni = await duzeltildi(h, { miktar: '45' });
      assert.deepEqual([await sayimi(yeni), typeof await sayimi(yeni, baska)], [null, 'string'], 'sayımdan sonra yazılan satırın kendi malzemesi uyarmaz; yerine seçilen, devreye almadan sonra sayılmıştır');
    } finally {
      await say('NULL');
    }
  });

  test('T54: düzeltilen hammadde başka emre ayrılmış stoğu alamaz; ayrılmayan kadar artırılabilir', async () => {
    const u = await kendiUrunu('ORN-F-91');
    const e = await al('ORN-F91', u.kod, DUZ);
    await depoda(u.hm, '80');
    const h = await satiri(await yaz(e), 'devreye_sarf');
    const diger = await al('ORN-F91B', await duzUrun('ORN-DZ-F91'), DUZ);
    await ayir(u.hm, diger.id, 25);
    await satirReddi(h, { miktar: '56' }, 400, /ayrılmamış 55 var/);
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, diger.id)], [30, 25]);
    await duzeltildi(h, { miktar: '55' });
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, diger.id)], [25, 25]);
  });

  test('T54: iki kişi aynı satırı aynı anda düzeltirse biri yazar, öteki 409 alır', async () => {
    const u = await kendiUrunu('ORN-F-2');
    const e = await al('ORN-F2', u.kod, DUZ);
    await depoda(u.hm, '80');
    const h = await satiri(await yaz(e), 'devreye_sarf');
    const r = await kilitBeklerken(e.id, 2, () => [satirDuzelt(h, { miktar: '40' }), satirDuzelt(h, { miktar: '30' }, c.onayci)]);
    assert.deepEqual(r.map((x) => x.statusCode).sort(), [200, 409], r.map((x) => x.body).join());
    assert.ok([40, 50].includes(await stokta(u.hm)));
  });

  test('T54: hammadde başka lottan ya da başka malzemeden düzeltilir; stokta olmayan yer, girişte kaynak seçimi alınmaz', async () => {
    const u = await kendiUrunu('ORN-F-3');
    const e = await al('ORN-F3', u.kod, DUZ);
    await depoda(u.hm, '80');
    const id = await yaz(e, { bitmisKarari: 'gir' });
    const h = await satiri(id, 'devreye_sarf');
    const baska = await kartAc(null, 'ORN lama', 'hammadde');
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [baska]);
    const bos = await tamam<DevreyeHareketiCevabi>(c.yazan, 'GET', satirYolu(h, `?malzemeId=${String(baska)}`));
    assert.deepEqual(bos.adaylar, []);
    const konumId = await istasyonKonumu(istasyon.a);
    await satirReddi(h, { miktar: '10', kaynak: { malzemeId: baska, konumId, partiId: null } }, 400, /kullanılabilir stoğu yok/);
    await depoda(baska, '20');
    const a = (await tamam<DevreyeHareketiCevabi>(c.yazan, 'GET', satirYolu(h, `?malzemeId=${String(baska)}`))).adaylar[0]!;
    assert.equal(a.eldeki, '20');
    await satirReddi(h, { miktar: '21', kaynak: { malzemeId: baska, konumId: a.konumId, partiId: a.partiId } }, 409, /./);
    await duzeltildi(h, { miktar: '12', kaynak: { malzemeId: baska, konumId: a.konumId, partiId: a.partiId } });
    assert.deepEqual([await stokta(u.hm), await stokta(baska)], [80, 8]);
    const g = await satiri(id, 'devreye_giris');
    await satirReddi(g, { miktar: '10', kaynak: { malzemeId: u.urun, konumId, partiId: null } }, 400, /yalnız miktar düzeltilir/);
    assert.equal((await istek(c.yazan, 'GET', satirYolu(g, `?malzemeId=${String(baska)}`))).statusCode, 400);
  });

  test('T56, T73: düzeltilmiş devreye alma bütün geri alınır: düzeltilmiş miktar döner, her fişin neti 0 olur; ayrılana yalnız düzeltmeden sonra gerçekten düşen geri verilir', async () => {
    const u = await kendiUrunu('ORN-F-4');
    const e = await al('ORN-F4', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ayir(u.hm, e.id, 30);
    const id = await yaz(e, { bitmisKarari: 'gir' });
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [30, 0]);
    const h = await duzeltildi(await satiri(id, 'devreye_sarf'), { miktar: '20' });
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [60, 10], '30 geri verilir, 20 düşer');
    await duzeltildi(h, { miktar: '25' });
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [55, 5], 'zincirin ikinci düzeltmesi');
    const g = await satiri(id, 'devreye_giris');
    await duzeltildi(g, { miktar: '15' });
    assert.equal(await stokta(u.urun), 15);
    assert.equal((await onizle(e)).bitmis?.onerilen ?? 0, 0, 'karara bağlanan adet değişmez');
    await geriAlindi(e, id);
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id), await stokta(u.urun)], [80, 30, 0]);
    assert.ok((await fisNeti(id)).every((x) => x.m === 0), JSON.stringify(await fisNeti(id)));
    await satirReddi(g, { miktar: '10' }, 409, /geri alınmış/);
  });

  test('düzeltme yola çıkmış malzemeyi ve parçayı yerinden almaz; serbest kalan kadar düzeltilir', async () => {
    const u = await kendiUrunu('ORN-F-Y');
    const e = await al('ORN-FY', u.kod, DUZ);
    await depoda(u.hm, '80');
    const id = await yaz(e, { bitmisKarari: 'gir' });
    const yolaCikar = async (malzemeId: number, miktar: string) => {
      const b = (await o().sahip.tek<{ k: number; p: number | null }>('SELECT konum_id AS k, parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar >= $2 LIMIT 1', [malzemeId, miktar]))!;
      const hedef = await rafAc(`ORN-RFY${String(malzemeId)}`);
      return (await tamam<{ teslim: { id: number; surum: number } }>(c.yazan, 'POST', '/stok/teslimler/gonder', { malzemeId, partiId: b.p, statuId: null, miktar, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: b.k }, hedef: { konumId: hedef } })).teslim;
    };
    assert.equal(await stokta(u.hm), 30, '80 in 50 si düşer');
    await yolaCikar(u.hm, '25');
    const h = await satiri(id, 'devreye_sarf');
    await satirReddi(h, { miktar: '56' }, 409, /5 serbest var \(25 yolda\).*teslimi iptal edin/);
    await duzeltildi(h, { miktar: '55' });
    await yolaCikar(u.urun, '15');
    const g = await satiri(id, 'devreye_giris');
    await satirReddi(g, { miktar: '14' }, 409, /5 serbest var \(15 yolda\).*teslimi iptal edin/);
    await duzeltildi(g, { miktar: '15' });
  });

  test('T69: bitmiş ve ara parça girişi karara bağlanan miktarı aşamaz, düşürülüp yeniden o miktara çıkabilir; yerinde olmayan parça düşürülemez', async () => {
    const u = await kendiUrunu('ORN-F-5');
    const e = await al('ORN-F5', u.kod, DUZ);
    await devirsiz(e);
    const id = await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    let g = await satiri(id, 'devreye_giris');
    assert.deepEqual((await tamam<DevreyeHareketiCevabi>(c.yazan, 'GET', satirYolu(g))).enCok, '20');
    await satirReddi(g, { miktar: '20.001' }, 400, /20 .*değerini aşamaz/);
    g = await duzeltildi(g, { miktar: '12' });
    await satirReddi(g, { miktar: '21' }, 400, /aşamaz/);
    g = await duzeltildi(g, { miktar: '20' });
    assert.equal(await stokta(u.urun), 20);
    const ara = (await almaHareketleri(id)).find((h) => h.fis === 'devreye_ara')!.id;
    await satirReddi(ara, { miktar: '21' }, 400, /aşamaz/);
    await duzeltildi(ara, { miktar: '19' });
    // Parçanın 15'i başka emre ayrılmış: en çok 5'i geri çekilebilir.
    const diger = await al('ORN-F5B', await duzUrun('ORN-DZ-F5'), DUZ);
    await ayir(u.urun, diger.id, 15);
    await satirReddi(g, { miktar: '14' }, 400, /ayrılmamış 5 var/);
    await duzeltildi(g, { miktar: '15' });
    assert.equal(await stokta(u.urun), 15);
    // Düzeltilen miktar yeniden önerilmez: karara bağlanan adet değişmemiştir.
    const y = await onizle(e);
    assert.deepEqual([y.girdiler, y.araParcalar, y.bitmis, await listede(e)], [[], [], null, undefined]);
  });

  test('T69: girilen parçanın bir kısmı taşınmışsa yalnız yerinde duran kadar azaltılır', async () => {
    const u = await kendiUrunu('ORN-F-10');
    const e = await al('ORN-F10', u.kod, DUZ);
    await devirsiz(e);
    const id = await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
    const g = await satiri(id, 'devreye_giris');
    const { parti } = (await o().sahip.tek<{ parti: number }>('SELECT parti_id::int AS parti FROM stok_hareketi WHERE id = $1', [g]))!;
    await tamam(c.yazan, 'POST', '/stok/tasima', { malzemeId: u.urun, kaynakKonumId: await istasyonKonumu(istasyon.a), partiId: parti, hedefKonumId: await rafAc('ORN-RF10'), miktar: '15', aciklama: 'ORN rafa' });
    await satirReddi(g, { miktar: '14' }, 409, /Hiçbir şey yazılmadı|değişti/);
    await duzeltildi(g, { miktar: '15' });
    assert.equal(await stokta(u.urun), 15);
  });

  test('T69: kapanmış emirde düzeltme yapılır; kapalı emre yeniden stok ayrılmaz', async () => {
    const u = await kendiUrunu('ORN-F-6');
    const e = await al('ORN-F6', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ayir(u.hm, e.id, 50);
    const id = await yaz(e);
    await smartesYazari(`UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 20, istasyon_id = ${String(istasyon.a)} WHERE id = ${String(e.id)}`);
    await duzeltildi(await satiri(id, 'devreye_sarf'), { miktar: '40' });
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [40, 0]);
  });

  test('T69: düzeltme emir kilidini beklerken emir kapanırsa kapanmış hâlini görür, yeniden stok ayırmaz', async () => {
    const u = await kendiUrunu('ORN-F-19');
    const e = await al('ORN-F19', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ayir(u.hm, e.id, 50);
    const id = await yaz(e);
    const h = await satiri(id, 'devreye_sarf');
    const { istem } = await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]))!;
      const istem = satirDuzelt(h, { miktar: '40' });
      await kilitteBekleyenler(o().sahip, pid, 1);
      await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 20, istasyon_id = $2 WHERE id = $1", [e.id, istasyon.a]);
      return { istem };
    });
    const r = await istem;
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [40, 0]);
  });

  test('T45: Logo’ya gitmiş fişi olan devreye almada geri alma penceresi uyarır, geri alma durmaz', async () => {
    const u = await kendiUrunu('ORN-F-7');
    const e = await al('ORN-F7', u.kod, DUZ);
    await depoda(u.hm, '80');
    const id = await yaz(e);
    const fis = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_malzeme_fisi WHERE devreye_alma_id = $1', [id]))!.id;
    await o().sahip.sorgu("INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no, logo_kayit_no, son_sonuc, son_deneme) VALUES ('devreye-sarf', $1, '71', 'gonderildi', now())", [fis]);
    assert.deepEqual((await pencere(e)).uyarilar, [`DS-${String(fis).padStart(6, '0')}: Logo'daki fiş durur; geri aldıktan sonra fişten güncelleyin.`]);
    await geriAlindi(e, id);
  });

  test('T46: düzeltme bağı değişmez, boş gerekçe ve aynı hareketin ikinci düzeltmesi yazılmaz', async () => {
    const u = await kendiUrunu('ORN-F-8');
    const e = await al('ORN-F8', u.kod, DUZ);
    await depoda(u.hm, '80');
    const h = await satiri(await yaz(e), 'devreye_sarf');
    const yeni = await duzeltildi(h, { miktar: '40' });
    const ekle = (eski: number, yenisi: number, gerekce: string) => o().sahip.sorgu('INSERT INTO stok_devreye_duzeltmesi (eski_hareket_id, yeni_hareket_id, asil_hareket_id, gerekce, kisi_id) VALUES ($1, $2, $3, $4, $5)', [eski, yenisi, h, gerekce, yoneticiId]);
    await assert.rejects(ekle(yeni, h, ' '), /stok_devreye_duzeltmesi_gerekce/);
    await assert.rejects(ekle(yeni, yeni, 'ORN'), /stok_devreye_duzeltmesi_sira/);
    await assert.rejects(ekle(h, h - 1, 'ORN'), /stok_devreye_duzeltmesi_eski_tek/);
    for (const sql of ["UPDATE stok_devreye_duzeltmesi SET gerekce = 'x'", 'DELETE FROM stok_devreye_duzeltmesi', 'TRUNCATE stok_devreye_duzeltmesi']) await assert.rejects(o().sahip.sorgu(sql), /ekleme|değiş|silin/i);
  });

  test('T66: hammadde sonradan sayıldıysa onay işareti ister; adet azalınca sonraki adımla çelişki yazılır ama durdurmaz', async () => {
    const u = await kendiUrunu('ORN-G-12');
    const e = await al('ORN-G12', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 20]]);
    await devirsiz(e);
    await depoda(u.hm, '80');
    await ilerlet(e, [125, 100, 20]);
    const id = await yaz(e);
    // SmartES sonradan OP20'yi ilerletti; OP20 devreye almanın OP10'a eklediği parçayı da işlemiş.
    await duzelt(e, 20, 10);
    await o().sahip.sorgu("UPDATE stok_konum SET son_sayim = now() + interval '1 second' WHERE istasyon_id = $1", [istasyon.a]);
    const w = await pencere(e);
    assert.equal(w.sayilanlar.length, 1);
    assert.deepEqual([w.engeller, w.uyarilar.length], [[], 1], JSON.stringify(w));
    assert.match(w.uyarilar[0]!, /OP 10 adedi 100 olur; OP 20 ise 110 parça/);
    const r = await geriAl(e, id);
    assert.equal(r.statusCode, 400);
    assert.ok(r.body.includes('rafta olduğunu biliyorum'));
    await geriAlindi(e, id, { sayimOnayi: true });
    assert.equal(await stokta(u.hm), 80);
    await o().sahip.sorgu('UPDATE stok_konum SET son_sayim = NULL WHERE istasyon_id = $1', [istasyon.a]);
  });

  test('T71: ayrılandan ne düştüğü yazılmamış eski devreye alma geri alınır; ayrılan geri verilmez, pencere bunu söyler; bitmiş parçası sorulmamış emir yeniden listelenir', async () => {
    const u = await kendiUrunu('ORN-G-13');
    const e = await al('ORN-G13', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ayir(u.hm, e.id, 5);
    const id = await yaz(e);
    assert.equal(await listede(e), undefined);
    // Eski sürümün yazdığı hâl.
    await o().sahip.sorgu('ALTER TABLE stok_devreye_rezerve_dususu DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM stok_devreye_rezerve_dususu WHERE hareket_id = $1', [(await almaHareketleri(id))[0]!.id]);
    await o().sahip.sorgu('ALTER TABLE stok_devreye_rezerve_dususu ENABLE TRIGGER USER');
    await o().sahip.sorgu('ALTER TABLE smartes_devreye_alma DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE smartes_devreye_alma SET bitmis_soruldu = false WHERE id = $1', [id]);
    await o().sahip.sorgu('ALTER TABLE smartes_devreye_alma ENABLE TRIGGER USER');
    assert.equal((await listede(e))?.kalan, true);
    assert.deepEqual((await pencere(e)).uyarilar, [REZERVE_BILINMIYOR]);
    await geriAlindi(e, id);
    assert.deepEqual([await stokta(u.hm), await ayrilan(u.hm, e.id)], [80, 0]);
  });

  test('T36, T72: SmartES emrine adım eklenemez ve emir başka emre bağlanamaz: girilen bitmiş parçanın son adımı değişmez, ürünü bir üst emre ayrılmaz', async () => {
    const e = await al('ORN-G14', 'ORN-DZ-1', DUZ);
    const baska = await al('ORN-G14B', 'ORN-DZ-1', DUZ);
    const son = adimi(e, 30);
    await assert.rejects(o().vt.sorgu(`INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, op_no, sira, ad, tur, operasyon_tipi_id, istasyon_id)
      SELECT uretim_emri_id, 40, sira + 1, 'ORN ek', tur, operasyon_tipi_id, istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1`, [son]), /SmartES'ten gelen/);
    await assert.rejects(o().vt.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [e.id, baska.id]), /SmartES'ten gelen/);
  });

  // ---- 4850: CORE'a devralma ile sıra ------------------------------------------------------------------------------------------------
  const devralmasi = (e: Emir) => tamam<DevralmaOnizlemesi>(c.yazan, 'GET', `/smartes/devralma/${String(e.id)}`);
  const coreaDevral = async (e: Emir, adet: 'kalsin' | 'getir', cerez = c.yazan) =>
    istek(cerez, 'POST', `/smartes/devralma/${String(e.id)}/devral`, { sayim: 'durdur', adet, gerekce: 'ORN gerekçe', ozet: (await devralmasi(e)).ozetler[adet] });
  const okumaAcikken = async (yap: () => Promise<void>) => {
    await tamam(c.yazan, 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger: true });
    try { await yap(); } finally { await tamam(c.yazan, 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger: false }); }
  };
  const coreAdetleri = async (e: Emir) => (await devralmasi(e)).adimlar.map((a) => a.core);

  test('4850 T10: devralırken getirilen adet devreye almada fark olarak çıkmaz; hammadde bir kez düşer', () => okumaAcikken(async () => {
    const u = await kendiUrunu('ORN-V-1');
    const e = await al('ORN-V1', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ilerlet(e, [125, 60, 20]);
    const r = await coreaDevral(e, 'getir');
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([await coreAdetleri(e), await stokta(u.hm)], [[125, 60, 20], 80]);
    const s = await onizle(e);
    assert.deepEqual([s.adimlar.map((a) => a.fark), s.girdiler.map((x) => [x.adet, x.miktar])], [[null, null, null], [[125, '62.5']]]);
    await yaz(e);
    assert.deepEqual([await coreAdetleri(e), await stokta(u.hm), (await onizle(e)).girdiler], [[125, 60, 20], 17.5, []]);
  }));

  test('4850 T11: devreye almanın yazdığı fark devralırken ikinci kez getirilmez', () => okumaAcikken(async () => {
    const u = await kendiUrunu('ORN-V-2');
    const e = await al('ORN-V2', u.kod, DUZ);
    await depoda(u.hm, '80');
    await ilerlet(e, [125, 60, 20]);
    await yaz(e);
    assert.deepEqual((await devralmasi(e)).adimlar.map((a) => [a.smartes, a.core, a.eklenecek]), [[125, 125, 0], [60, 60, 0], [20, 20, 0]]);
    await ilerlet(e, [130, 60, 20]);
    const r = await coreaDevral(e, 'getir');
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([await coreAdetleri(e), await stokta(u.hm)], [[130, 60, 20], 17.5]);
  }));

  // ---- İkinci kişi onayı ------------------------------------------------------------------------------------------------------------
  const ikinciOnay = (deger: boolean) => tamam(c.yazan, 'POST', '/ayarlar/smartes.devreye-dort-goz/degistir', { deger });
  const istekAc = (e: Emir, payload: unknown, cerez = c.yazan) => istek(cerez, 'POST', `/smartes/devreye-alma/${String(e.id)}/onaya-gonder`, payload);
  const istegi = async (e: Emir, g: YazEki = {}): Promise<number> => {
    const r = await istekAc(e, await govde(e, g));
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  };
  const istekte = (e: Emir, id: number, komut: 'onayla' | 'reddet' | 'geri-cek', payload: unknown, cerez = c.onayci) =>
    istek(cerez, 'POST', `/smartes/devreye-alma/${String(e.id)}/istekler/${String(id)}/${komut}`, payload);
  const onaycininki = (e: Emir) => tamam<DevreyeOnizlemesi>(c.onayci, 'GET', `/smartes/devreye-alma/${String(e.id)}`);
  const onayla = async (e: Emir, id: number, cerez = c.onayci) => istekte(e, id, 'onayla', { ozet: (await onaycininki(e)).ozet }, cerez);
  const kaldi = async (is: Promise<{ statusCode: number; body: string }>, kod: number, ileti: string): Promise<void> => {
    const once = await yazilanlar();
    const r = await is;
    assert.equal(r.statusCode, kod, r.body);
    assert.ok(r.body.includes(ileti), r.body);
    assert.deepEqual(await yazilanlar(), once, 'hiçbir şey yazılmaz');
  };
  const onaylaYazan = async (e: Emir, id: number): Promise<void> => { const r = await onayla(e, id); assert.equal(r.statusCode, 200, r.body); };

  describe('ikinci kişi onayı açıkken', () => {
    before(() => ikinciOnay(true));
    after(() => ikinciOnay(false));

    test('4850 T26: onay bekleyen istek varken emir devralınırsa istek kapanır, sonra onaylanamaz; istek sonradan açılmışsa eski önizleme geçmez', async () => {
      for (const kim of [c.yazan, c.onayci]) {
        const u = await kendiUrunu(`ORN-V-${kim === c.yazan ? '3' : '4'}`);
        const e = await al(`ORN-V${kim === c.yazan ? '3' : '4'}`, u.kod, DUZ);
        await depoda(u.hm, '80');
        await ilerlet(e, [125, 60, 20]);
        const eski = await devralmasi(e);
        const id = await istegi(e);
        const { ozet } = await onaycininki(e);
        assert.deepEqual([eski.bekleyenIstek, (await devralmasi(e)).bekleyenIstek], [false, true]);
        assert.equal((await istek(kim, 'POST', `/smartes/devralma/${String(e.id)}/devral`, { sayim: 'durdur', adet: 'kalsin', gerekce: 'ORN gerekçe', ozet: eski.ozetler.kalsin })).statusCode, 409);
        const r = await coreaDevral(e, 'kalsin', kim);
        assert.equal(r.statusCode, 200, r.body);
        await kaldi(istekte(e, id, 'onayla', { ozet }), 409, DEVREYE_ISTEK_KAPANDI);
        assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM smartes_devreye_alma_istegi WHERE id = $1', [id]))!.durum, kim === c.yazan ? 'geri_cekildi' : 'reddedildi');
      }
    });

    const istekHaberleri = (id: number) => o().sahip.sorgu<{ kisi_id: number; tur: string; metin: string | null; yol: string }>(
      "SELECT kisi_id, tur, metin, yol FROM bildirim_kaydi WHERE tur LIKE 'smartes.devreye-%' AND tekil_anahtar LIKE '%' || $1", [`:${String(id)}`]);

    test('T38 (kabul 11): istek hiçbir satır yazmaz; hazırlayan onaylayamaz ve reddedemez; ikinci kişi hazırlayanın seçimini görür ve yazar, iz iki kişiyi de taşır', async () => {
      const u = await kendiUrunu('ORN-I-1');
      const e = await al('ORN-I1', u.kod, DUZ);
      await depoda(u.hm, '80');
      await ilerlet(e, [125, 60, 20]);
      const secim: YazEki = { farklar: [[10, 20]], girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:90`, bitmisKarari: 'gir', gerekce: 'ORN hazırlayanın gerekçesi' };
      const g = await govde(e, secim);
      assert.deepEqual([(await onizle(e)).ikinciOnay, (await onizle(e)).istek], [true, null]);
      await kaldi(gonder(e, g), 409, DEVREYE_ONAY_GEREKLI);
      const once = await yazilanlar();
      const id = await istegi(e, secim);
      assert.deepEqual(await yazilanlar(), once, 'istek sayım ve stok yazmaz');
      const benimki = await onizle(e, []);
      const onunki = await onaycininki(e);
      assert.deepEqual([benimki.istek?.benim, onunki.istek?.benim, onunki.istek?.hazirlayanAd, onunki.istek?.gerekce, onunki.istek?.hammadde, onunki.istek?.bitmisKarari, onunki.istek?.engel],
        [true, false, 'ORN yönetici', 'ORN hazırlayanın gerekçesi', 'dus', 'gir', null]);
      assert.deepEqual([onunki.adimlar[0]?.secilen, onunki.girdiler[0]?.adet, onunki.ozet], [20, 90, benimki.ozet], 'sorgudaki seçim değil, istekteki');
      assert.equal(onunki.ozet, g.ozet);
      await kaldi(onayla(e, id, c.yazan), 403, DEVREYE_KENDI_ISTEGI);
      await kaldi(istekte(e, id, 'reddet', { gerekce: 'ORN' }, c.yazan), 403, DEVREYE_KENDI_ISTEGI);
      await kaldi(istekte(e, id, 'geri-cek', {}), 403, DEVREYE_BASKASININ_ISTEGI);
      await kaldi(onayla(e, id, c.ayarci), 403, DEVREYE_YALNIZ_YONETICI);
      await kaldi(istekte(e, id, 'reddet', { gerekce: 'ORN' }, c.ayarci), 403, DEVREYE_YALNIZ_YONETICI);
      await kaldi(istekAc(e, g, c.ayarci), 403, DEVREYE_YALNIZ_YONETICI);
      assert.deepEqual(await istekHaberleri(id), [], '5046: 403 haber bırakmaz');
      const r = await onayla(e, id);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(await istekHaberleri(id), [{ kisi_id: yoneticiId, tur: 'smartes.devreye-onaylandi', metin: null, yol: `/smartes/devreye-alma/${String(e.id)}` }]);
      assert.deepEqual([await stokta(u.hm), await stokta(u.urun), (await onizle(e)).adimlar[0]?.core], [35, 20, 120]);
      const [k] = await kayitlari(e);
      assert.deepEqual([k?.id, k?.onayli, k?.hazirlayanAd, k?.kisiAd, k?.gerekce], [(r.json() as { id: number }).id, true, 'ORN yönetici', 'ORN onaycı', 'ORN hazırlayanın gerekçesi']);
      const denetim = JSON.stringify(await o().sahip.tek("SELECT govde FROM denetim_kaydi WHERE yol LIKE '/smartes/devreye-alma/%/onayla' AND govde::text LIKE '%' || $1 || '%' ORDER BY id DESC LIMIT 1", [e.no]));
      assert.match(denetim, new RegExp(`"hazirlayanId":${String(yoneticiId)}`));
      await kaldi(istekte(e, id, 'onayla', { ozet: g.ozet }), 409, DEVREYE_ISTEK_KAPANDI);
      // Geri alma ikinci onay istemez.
      await geriAlindi(e, (r.json() as { id: number }).id);
      assert.deepEqual([await stokta(u.hm), await stokta(u.urun)], [80, 0]);
    });

    test('T39: yazılacak satır değiştiyse 409; yalnız canlı adet değiştiyse yeni özetle onaylanır; emirde tek bekleyen istek; ret nedeni görünür, geri çekilen yeniden hazırlanır', async () => {
      const u = await kendiUrunu('ORN-I-2');
      const e = await al('ORN-I2', u.kod, DUZ);
      await depoda(u.hm, '100');
      await ilerlet(e, [125, 60, 20]);
      const ilk = await istegi(e);
      await kaldi(istekAc(e, await govde(e)), 409, DEVREYE_ISTEK_VAR);
      assert.equal((await istekte(e, ilk, 'reddet', { gerekce: ' ' })).statusCode, 400);
      assert.equal((await istekte(e, ilk, 'reddet', { gerekce: 'ORN adet yanlış' })).statusCode, 200);
      assert.deepEqual((await istekHaberleri(ilk)).map((h) => [h.kisi_id, h.tur, h.metin]), [[yoneticiId, 'smartes.devreye-reddedildi', 'Neden: ORN adet yanlış']]);
      const ret = await onizle(e);
      assert.deepEqual([ret.istek, ret.sonRet?.kisiAd, ret.sonRet?.neden], [null, 'ORN onaycı', 'ORN adet yanlış']);
      const ikinci = await istegi(e);
      assert.equal((await onizle(e)).sonRet, null);
      assert.equal((await istekte(e, ikinci, 'geri-cek', {}, c.yazan)).statusCode, 200);
      assert.deepEqual(await istekHaberleri(ikinci), [], 'geri çekme karar değildir');
      assert.equal((await onizle(e)).sonRet, null, 'sonraki istekten önceki ret eskimiştir');
      await kaldi(onayla(e, ikinci), 409, DEVREYE_ISTEK_KAPANDI);
      const id = await istegi(e);
      const eskiOzet = (await onaycininki(e)).ozet;
      // SmartES adedi ilerler: seçilen 25 aynıdır, ekran tazelenince onaylanır.
      await ilerlet(e, [131, 60, 20]);
      await kaldi(istekte(e, id, 'onayla', { ozet: eskiOzet }), 409, DEVREYE_DEGISTI);
      const taze = await onaycininki(e);
      assert.deepEqual([taze.istek?.engel, taze.adimlar[0]?.fark, taze.adimlar[0]?.secilen], [null, 31, 25]);
      // SmartES okuması sürerken neden okumadır, istek eskimiş sayılmaz.
      await o().sahip.sorgu("UPDATE smartes_is_emri SET son_okuma = now() + interval '1 hour' WHERE smartes_id = $1", [e.satirlar[0]]);
      assert.equal((await onaycininki(e)).istek?.engel, SAYIM_ESKI);
      await kaldi(onayla(e, id), 409, SAYIM_ESKI);
      // Geçmiş adet büyür: hammaddesi düşülecek adet artık başkadır.
      await ilerlet(e, [131, 60, 20]);
      await duzelt(e, 10, 3);
      assert.equal((await onaycininki(e)).istek?.engel, DEVREYE_ISTEK_ESKI);
      await kaldi(onayla(e, id), 409, DEVREYE_ISTEK_ESKI);
      assert.equal((await istekte(e, id, 'geri-cek', {}, c.yazan)).statusCode, 200);
      await onaylaYazan(e, await istegi(e));
      assert.equal(await stokta(u.hm), 34.5);
    });

    test('T39: SmartES adedi seçilen farkın altına inerse istek eskimiştir; ekran yine açılır ve geri çekilir', async () => {
      const u = await kendiUrunu('ORN-I-3');
      const e = await al('ORN-I3', u.kod, DUZ);
      await ilerlet(e, [125, 60, 20]);
      const id = await istegi(e, { hammadde: 'dusme' });
      await ilerlet(e, [110, 60, 20]);
      const d = await onaycininki(e);
      assert.deepEqual([d.istek?.engel, d.adimlar[0]?.fark], [DEVREYE_ISTEK_ESKI, 10]);
      await kaldi(onayla(e, id), 409, DEVREYE_ISTEK_ESKI);
      assert.equal((await istekte(e, id, 'geri-cek', {}, c.yazan)).statusCode, 200);
    });

    test('T52: istek beklerken son devreye alma geri alınırsa istek eski satırlarla onaylanamaz, hazırlayan geri çeker', async () => {
      const u = await kendiUrunu('ORN-I-4');
      const e = await al('ORN-I4', u.kod, DUZ);
      await depoda(u.hm, '100');
      await ilerlet(e, [125, 60, 20]);
      const yalnizFark = (adet: number): YazEki => ({ farklar: [[10, adet]], girdiler: `${String(adimi(e, 10))}:${String(u.hm)}:0`, bitmis: '0' });
      const ilk = await istegi(e, yalnizFark(5));
      const alma = (await onayla(e, ilk)).json() as { id: number };
      // Yalnız sayım farkı yazan istek: geri alma satırlarını değiştirmez, yine de önceki devreye almanın üstüne hazırlanmıştır.
      const id = await istegi(e, yalnizFark(20));
      assert.equal((await onaycininki(e)).istek?.engel, null);
      await geriAlindi(e, alma.id);
      assert.equal((await onaycininki(e)).istek?.engel, DEVREYE_ISTEK_ESKI);
      await kaldi(onayla(e, id), 409, DEVREYE_ISTEK_ESKI);
      assert.equal((await istekte(e, id, 'geri-cek', {}, c.yazan)).statusCode, 200);
      assert.equal((await onizle(e)).istek, null);
    });

    test('T53: istek beklerken ayar kapanır: kendiliğinden yazılmaz, hazırlayan yine onaylayamaz, doğrudan yazılamaz; ikinci kişi onaylar ya da geri çekilince tek kişi yazar', async () => {
      const u = await kendiUrunu('ORN-I-5');
      const [e, f] = [await al('ORN-I5', u.kod, DUZ), await al('ORN-I5B', u.kod, DUZ)];
      const [id, idF] = [await istegi(e, { hammadde: 'dusme' }), await istegi(f, { hammadde: 'dusme' })];
      const once = await yazilanlar();
      await ikinciOnay(false);
      try {
        assert.deepEqual(await yazilanlar(), once);
        await kaldi(onayla(e, id, c.yazan), 403, DEVREYE_KENDI_ISTEGI);
        await kaldi(gonder(e, await govde(e, { hammadde: 'dusme' })), 409, DEVREYE_ISTEK_VAR);
        await onaylaYazan(f, idF);
        assert.equal((await istekte(e, id, 'geri-cek', {}, c.yazan)).statusCode, 200);
        await kaldi(istekAc(e, await govde(e, { hammadde: 'dusme' })), 409, DEVREYE_ONAY_KAPALI);
        await yaz(e, { hammadde: 'dusme' });
        assert.deepEqual((await kayitlari(e)).map((k) => [k.onayli, k.hazirlayanAd, k.kisiAd]), [[false, null, 'ORN yönetici']]);
      } finally {
        await ikinciOnay(true);
      }
    });

    test('istek beklerken eşitlenecek bir şey kalmasa da emir listede "onay bekliyor" durur; geri çekilince düşer', async () => {
      const u = await kendiUrunu('ORN-I-9');
      const e = await al('ORN-I9', u.kod, DUZ);
      await onaylaYazan(e, await istegi(e, { hammadde: 'dusme' }));
      const satiri = async () => (await listesi()).satirlar.find((x) => x.uretimEmriId === e.id);
      assert.equal(await satiri(), undefined);
      await ilerlet(e, [125, 60, 20]);
      const id = await istegi(e, { hammadde: 'dusme' });
      await ilerlet(e, [100, 60, 20]);
      const s = await satiri();
      assert.deepEqual([s?.onayBekliyor, s?.fark, s?.gecmis, s?.kalan, s?.engel], [true, 0, 0, false, null]);
      assert.equal((await istekte(e, id, 'geri-cek', {}, c.yazan)).statusCode, 200);
      assert.equal(await satiri(), undefined);
    });

    test('ret nedeni, ardından tek kişiyle yazılan devreye almayla kalkar', async () => {
      const u = await kendiUrunu('ORN-I-10');
      const e = await al('ORN-I10', u.kod, DUZ);
      const id = await istegi(e, { hammadde: 'dusme' });
      assert.equal((await istekte(e, id, 'reddet', { gerekce: 'ORN adet yanlış' })).statusCode, 200);
      assert.equal((await onizle(e)).sonRet?.neden, 'ORN adet yanlış');
      await ikinciOnay(false);
      try {
        await yaz(e, { hammadde: 'dusme' });
      } finally {
        await ikinciOnay(true);
      }
      assert.equal((await onizle(e)).sonRet, null);
    });

    test('aynı anda iki onaydan, onay ile geri çekmeden ve iki istekten yalnız biri geçer', async () => {
      const u = await kendiUrunu('ORN-I-6');
      const e = await al('ORN-I6', u.kod, DUZ);
      await depoda(u.hm, '100');
      const g = await govde(e);
      const istekler = await kilitBeklerken(e.id, 2, () => [istekAc(e, g), istekAc(e, g, c.onayci)]);
      assert.deepEqual(istekler.map((x) => x.statusCode).sort(), [200, 409]);
      assert.ok(istekler.find((x) => x.statusCode === 409)?.body.includes(DEVREYE_ISTEK_VAR));
      const id = (istekler.find((x) => x.statusCode === 200)!.json() as { id: number }).id;
      const oteki = istekler[0]?.statusCode === 200 ? c.onayci : c.yazan;
      const { ozet } = await onaycininki(e);
      const r = await kilitBeklerken(e.id, 2, () => [istekte(e, id, 'onayla', { ozet }, oteki), istekte(e, id, 'onayla', { ozet }, oteki)]);
      assert.deepEqual(r.map((x) => x.statusCode).sort(), [200, 409]);
      assert.equal(await stokta(u.hm), 50);
      const f = await al('ORN-I6B', u.kod, DUZ);
      const idF = await istegi(f);
      const { ozet: ozetF } = await onaycininki(f);
      // Onay emir kilidini beklerken geri çekme geçer; onay artık bekleyen istek bulmaz.
      let geri: Awaited<ReturnType<typeof istekte>> | undefined;
      const [onay] = await kilitBeklerken(f.id, 1, () => [istekte(f, idF, 'onayla', { ozet: ozetF })], async () => { geri = await istekte(f, idF, 'geri-cek', {}, c.yazan); });
      assert.deepEqual([onay?.statusCode, geri?.statusCode], [409, 200]);
      assert.equal(await stokta(u.hm), 50);
    });

    test('T46: istek kısıtları doğrudan veritabanında', async () => {
      const e = await al('ORN-I7', 'ORN-DZ-1', DUZ);
      const id = await istegi(e, { hammadde: 'dusme' });
      const { baska } = (await o().sahip.tek<{ baska: number }>("SELECT id AS baska FROM kisi WHERE kullanici_adi = 'dv-onayci'"))!;
      const reddet = (sql: string, p: unknown[], kisit: RegExp) => assert.rejects(o().sahip.sorgu(sql, p), kisit);
      const karar = (durum: string, ek = '') => `UPDATE smartes_devreye_alma_istegi SET durum = '${durum}', karar_kisi_id = $2, karar_zamani = now()${ek} WHERE id = $1`;
      await reddet(`INSERT INTO smartes_devreye_alma_istegi (uretim_emri_id, hazirlayan_kisi_id, gerekce, farklar, girdiler, onler, bitmis, satir_ozeti) VALUES ($1, $2, 'ORN', '', '', '', '', repeat('a', 64))`, [e.id, baska], /tek_bekleyen/);
      await reddet(karar('reddedildi', ", karar_notu = 'ORN'"), [id, yoneticiId], /ikinci_kisi/);
      await reddet(karar('geri_cekildi'), [id, baska], /ikinci_kisi/);
      await reddet(karar('reddedildi'), [id, baska], /istegi_ret/);
      await reddet(karar('onaylandi'), [id, baska], /istegi_alma/);
      await reddet("UPDATE smartes_devreye_alma_istegi SET durum = 'geri_cekildi' WHERE id = $1", [id], /istegi_karar/);
      await o().sahip.sorgu(karar('geri_cekildi'), [id, yoneticiId]);
    });

    test('T40: emir hücresi listeyle aynı emirleri gösterir, onay bekleyeni ayırır, adet taşımaz; sorgu sayısı emir sayısıyla büyümez', async () => {
      const e = await al('ORN-I8', 'ORN-DZ-1', DUZ);
      const bos = await al('ORN-I8B', 'ORN-DZ-1', [['TRX10', 0], ['ORNFB10', 0], ['TRX20', 0]]);
      const hucreler = async () => new Map((await tamam<SmartesEmirDurumlariCevabi>(c.yazan, 'GET', `/smartes/emir-durumlari?emir=${(await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE smartes_no IS NOT NULL')).map((x) => x.id).join(',')}`)).emirler.map((x) => [x.emirId, x.devreye]));
      assert.deepEqual([(await hucreler()).get(e.id), (await hucreler()).get(bos.id)], ['bekliyor', null]);
      const id = await istegi(e, { hammadde: 'dusme' });
      const h = await hucreler();
      const l = (await listesi()).satirlar;
      assert.equal(l.length, (await listesi()).toplam, 'liste tek sayfada');
      assert.deepEqual([...h].filter(([, d]) => d !== null).map(([x, d]) => [x, d === 'onay-bekliyor']).sort(), l.map((x) => [x.uretimEmriId, x.onayBekliyor]).sort());
      assert.equal(h.get(e.id), 'onay-bekliyor');
      await onaylaYazan(e, id);
      assert.equal((await hucreler()).get(e.id), null);
      const say = async (idler: number[]): Promise<number> => {
        let n = 0;
        await o().vt.tx(async (db) => {
          const sayan = { sorgu: (...a: Parameters<Db['sorgu']>) => { n += 1; return db.sorgu(...a); }, tek: (...a: Parameters<Db['tek']>) => { n += 1; return db.tek(...a); } } as Db;
          await devreyeDurumlari(sayan, idler);
        });
        return n;
      };
      const hepsi = l.map((x) => x.uretimEmriId);
      const almali = hepsi.filter((x) => l.find((y) => y.uretimEmriId === x)!.kalan);
      assert.ok(almali.length > 0 && hepsi.length > 5);
      assert.equal(await say(hepsi), await say([almali[0]!]));
      assert.equal(await say([]), 0);
    });
  });

  // SmartES makine kayıtlarıyla canlı sayım: istasyonlar SmartES'ten sayılır, kayıt okuma turundan geçer.
  describe('canlı SmartES sayımıyla', () => {
    let kullanici = '';
    // Emir gerçek saatle açılır, sayım onun açılışından önce ve şimdiden sonra olamaz.
    const oku = async (takip: string, satirlar: { id: number; op: string; makine: 'a' | 'b' | 'c'; ok: number }[]) => {
      const simdi = new Date(); // saat-serbest: sayım anı emrin gerçek açılışıyla şimdi arasında olmalı
      const tablo = satirlar.map((x) => ({ WORKORDER_STATUS_ID: String(x.id), WORKORDER_NO: takip, OPERATION_CODE: x.op, MACHINE_CODE: `ORN-SM${x.makine}`, OK: String(x.ok),
        START_DATETIME: new Date(simdi.getTime() + 3 * 3_600_000).toISOString().slice(0, 19), ...acanAlanlari(kullanici) }));
      sahte.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: tablo }));
      await o().vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, simdi));
      assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', { ...ortami(), saat: () => simdi })).tur, 'okundu');
    };
    const baslat = (e: Emir, op: number) => o().vt.tx((db) => smartesHareketi(db, yoneticiId, e.id, adimi(e, op), { tur: 'baslat', an: new Date().toISOString() }, 1)); // saat-serbest: başlatma emrin açılışından sonra, şimdiden önce
    const duraklat = async (e: Emir, op: number) => {
      const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(e, op)]))!;
      await o().vt.tx((db) => smartesHareketi(db, yoneticiId, e.id, adimi(e, op), { tur: 'duraklat', an: new Date().toISOString() }, surum)); // saat-serbest: duraklatma sayımdan sonra, şimdiden önce
    };
    const core = async (e: Emir) => (await onizle(e)).adimlar.map((a) => [a.opNo, a.core, a.bekleyen]);
    before(async () => {
      kullanici = 'ORN-OPR';
      await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'kullanici', tmiId: yoneticiId, smartesKod: kullanici, surum: null });
      for (const h of ['a', 'b', 'c'] as const) await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: makine[h], smartesKod: `ORN-SM${h}`, surum: null });
      await tamam(c.yazan, 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger: true });
      await o().sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
      await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = ANY($1::int[])", [Object.values(istasyon)]);
    });

    test('kabul 3, 4: bekleyen sayım farka girmez; devreye alma sonrası bekleyen yazılınca adet bir kez sayılır, sonraki okuma eklemez', async () => {
      const u = await kendiUrunu('ORN-C-1');
      const e = await al('ORN-C1', u.kod, [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 0]]);
      await devirsiz(e);
      await baslat(e, 20);
      // Önünde parça görünmediği için OP20'nin 8 parçalık canlı sayımı takılır.
      await oku('ORN-C1', [{ id: 47_601, op: 'ORNFB10', makine: 'b', ok: 8 }]);
      assert.deepEqual((await core(e))[1], [20, 60, 8], JSON.stringify(await o().sahip.sorgu('SELECT durum, hata, bekleme FROM smartes_adet_onayi WHERE smartes_id = 47601')));
      await ilerlet(e, [100, 73, 0]);
      await o().sahip.sorgu("UPDATE smartes_okuma SET son_bitis = now() WHERE kaynak = 'is-emri-durumu'");
      const s = await onizle(e);
      assert.deepEqual([s.adimlar[1]?.fark, s.adimlar[1]?.secilen], [5, 5], '73 - 60 - bekleyen 8');
      await yaz(e, { hammadde: 'dusme' });
      const d = await tamam<DevreyeSayimCevabi>(c.yazan, 'POST', `/smartes/devreye-alma/${String(e.id)}/sayimlari-dene`, {});
      assert.deepEqual(d, { toplam: 1, yazilan: 1, bekleyen: 0, nedenler: [] });
      assert.deepEqual((await core(e))[1], [20, 73, 0]);
      await oku('ORN-C1', [{ id: 47_601, op: 'ORNFB10', makine: 'b', ok: 8 }]);
      assert.deepEqual((await core(e))[1], [20, 73, 0]);
      assert.deepEqual((await onizle(e)).adimlar[1]?.fark, 0);
      // Makine sonraki teste boş kalır.
      await duraklat(e, 20);
    });

    test('4874: aktarım kapalıyken devreye almayla yazılan adet açılınca reddedilirse CORE\'da bir kez durur, fark 0 kalır', async () => {
      const u = await kendiUrunu('ORN-C-KAPALI');
      const e = await al('ORN-CKAPALI', u.kod, [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 0]]);
      const aktarim = (deger: boolean) => tamam(c.yazan, 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger });
      const sayim = (ok: number) => oku('ORN-CKAPALI', [{ id: 47_661, op: 'ORNFB10', makine: 'b', ok }]);
      const adim = async () => { const a = (await onizle(e)).adimlar[1]; return [a?.smartes, a?.core, a?.bekleyen, a?.reddedilen, a?.terminalde, a?.fark, a?.engel]; };
      await baslat(e, 20);
      await sayim(5);
      await aktarim(false);
      try {
        await ilerlet(e, [100, 69, 0]);
        assert.deepEqual(await adim(), [69, 65, 0, 0, 0, 4, null]);
        await yaz(e, { hammadde: 'dusme' });
        await aktarim(true);
        await sayim(9);
        const bekleyen = await o().sahip.sorgu<{ id: number; bekleme: string }>("SELECT id::int AS id, bekleme FROM smartes_adet_onayi WHERE smartes_id = 47661 AND durum = 'bekliyor'");
        assert.deepEqual(bekleyen.map((x) => x.bekleme), ['terminal-isi']);
        await tamam(c.yazan, 'POST', '/smartes/adet-onaylari/reddet', { idler: bekleyen.map((x) => x.id), neden: 'Terminalde sayıldı' });
        // Reddin ardından SmartES'in emir adedi yeniden okunur: sayım artık o adedin içindedir.
        await o().sahip.sorgu('UPDATE smartes_is_emri SET son_okuma = now() WHERE smartes_id = ANY($1::bigint[])', [e.satirlar]);
        await o().sahip.sorgu("UPDATE smartes_okuma SET son_bitis = now() WHERE kaynak = 'is-emri-durumu'");
        assert.deepEqual(await adim(), [69, 69, 0, 0, 0, 0, null]);
        await duraklat(e, 20);
      } finally {
        await aktarim(true);
        await o().sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
      }
    });

    test('kabul 5: yazılamayan sayım nedeniyle döner ve devreye almayı geri çevirmez', async () => {
      const u = await kendiUrunu('ORN-C-2');
      const e = await al('ORN-C2', u.kod, [['TRX10', 40], ['ORNFB10', 10], ['TRX20', 0]]);
      await devirsiz(e);
      await baslat(e, 20);
      await oku('ORN-C2', [{ id: 47_611, op: 'ORNFB10', makine: 'b', ok: 4 }, { id: 47_612, op: 'ORNFB10', makine: 'b', ok: 50 }]);
      assert.deepEqual((await core(e))[1], [20, 10, 54]);
      const id = await yaz(e, { hammadde: 'dusme' });
      const d = await tamam<DevreyeSayimCevabi>(c.yazan, 'POST', `/smartes/devreye-alma/${String(e.id)}/sayimlari-dene`, {});
      assert.deepEqual([d.toplam, d.yazilan, d.bekleyen, d.nedenler.map((x) => x.sayi)], [2, 1, 1, [1]]);
      assert.ok((d.nedenler[0]?.neden.length ?? 0) > 10, 'neden okunur metindir');
      assert.equal((await almaHareketleri(id)).length, 2);
      assert.deepEqual((await core(e))[1], [20, 14, 50]);
      await duraklat(e, 20);
    });

    test('sayımları dene yalnız bu emrin kayıtlarını yazar; öteki emrinki sırada kalır', async () => {
      const u = await kendiUrunu('ORN-C-7');
      const ILER: [string, number][] = [['TRX10', 40], ['ORNFB10', 20], ['TRX20', 5]];
      const e = await al('ORN-C7A', u.kod, ILER);
      const oteki = await al('ORN-C7B', u.kod, ILER);
      // İki sayım da önünde parça görünmediği için takılır; ayrı makinelerdedirler, ikisi de açık kalır.
      for (const x of [e, oteki]) await devirsiz(x);
      await baslat(e, 20);
      await oku('ORN-C7A', [{ id: 47_651, op: 'ORNFB10', makine: 'b', ok: 4 }]);
      await baslat(oteki, 30);
      await oku('ORN-C7B', [{ id: 47_652, op: 'TRX20', makine: 'a', ok: 3 }]);
      assert.deepEqual([(await core(e))[1], (await core(oteki))[2]], [[20, 20, 4], [30, 5, 3]]);
      for (const x of [e, oteki]) await yaz(x, { hammadde: 'dusme' });
      const dene = (x: Emir) => tamam<DevreyeSayimCevabi>(c.yazan, 'POST', `/smartes/devreye-alma/${String(x.id)}/sayimlari-dene`, {});
      const TEK = { toplam: 1, yazilan: 1, bekleyen: 0, nedenler: [] };
      assert.deepEqual(await dene(e), TEK);
      assert.deepEqual([(await core(e))[1], (await core(oteki))[2]], [[20, 24, 0], [30, 5, 3]]);
      assert.deepEqual(await dene(oteki), TEK);
      await duraklat(e, 20);
      await duraklat(oteki, 30);
    });

    const geriAlinanDevreye = (id: number) => o().sahip.sorgu(
      'SELECT g.id FROM stok_hareketi g JOIN stok_malzeme_fisi_hareketi b ON b.hareket_id = g.geri_alinan_id JOIN stok_malzeme_fisi f ON f.id = b.fis_id WHERE f.devreye_alma_id = $1', [id]);
    test('canlı sayımın düzeltmesi devreye alma hammaddesine dokunmaz; canlı sayım kendi hammaddesini düşer', async () => {
      const u = await kendiUrunu('ORN-C-3');
      const e = await al('ORN-C3', u.kod, [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 20]]);
      await depoda(u.hm, '100');
      await baslat(e, 10);
      await oku('ORN-C3', [{ id: 47_621, op: 'TRX10', makine: 'a', ok: 10 }]);
      assert.equal(await stokta(u.hm), 95);
      // Devreye alma canlı sayımdan sonradır: düzeltme en yeni sarftan geri alırken onu atlamalıdır.
      const id = await yaz(e);
      assert.equal(await stokta(u.hm), 45);
      assert.deepEqual((await core(e))[0], [10, 110, 0]);
      await tamam(c.yazan, 'POST', '/ayarlar/smartes.sayim-yazimi/degistir', { deger: 'dogrudan' });
      await oku('ORN-C3', [{ id: 47_621, op: 'TRX10', makine: 'a', ok: 7 }]);
      const son = (await core(e))[0]!;
      assert.equal(await stokta(u.hm), 50 - ((son[1] ?? 0) - 100) / 2, 'yalnız canlı sayımın hammaddesi geri gelir');
      assert.deepEqual(await geriAlinanDevreye(id), []);
      await duraklat(e, 10);
    });

    test('T12: devreye almadan sonraki canlı sayım kendi hammaddesini düşer; devreye alma sarfı emrin net sarfındadır', async () => {
      const u = await kendiUrunu('ORN-C-5');
      const e = await al('ORN-C5', u.kod, [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 20]]);
      await depoda(u.hm, '100');
      await yaz(e);
      assert.equal(await stokta(u.hm), 50);
      assert.deepEqual((await o().vt.tx((db) => emirlerinNetSarfi(db, [e.id]))).map((x) => Number(x.miktar)), [50], 'net sarf');
      await baslat(e, 10);
      await oku('ORN-C5', [{ id: 47_641, op: 'TRX10', makine: 'a', ok: 10 }]);
      assert.equal(await stokta(u.hm), 45);
      await duraklat(e, 10);
    });

    test('tek adımlı emirde (hammadde sarf edilir) düzeltme en yeni sarf devreye almanınki olsa da canlı sayımın sarfını geri alır', async () => {
      const urun = await kartAc('ORN-C-4');
      const hm = await kartAc(null, 'ORN çubuk', 'hammadde');
      await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [hm]);
      await yururlugeAl(urun, [{ ...adim(tip.a, makine.a, false), bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] } as AdimGirdisi]);
      const e = await al('ORN-C4', 'ORN-C-4', [['TRX10', 100]]);
      await depoda(hm, '200');
      await baslat(e, 10);
      await oku('ORN-C4', [{ id: 47_631, op: 'TRX10', makine: 'a', ok: 10 }]);
      assert.equal(await stokta(hm), 190);
      const id = await yaz(e);
      assert.equal(await stokta(hm), 90);
      await oku('ORN-C4', [{ id: 47_631, op: 'TRX10', makine: 'a', ok: 7 }]);
      assert.equal(await stokta(hm), 93);
      assert.deepEqual(await geriAlinanDevreye(id), []);
      await duraklat(e, 10);
    });

    test('T75: son adımın istasyonuna elle girilmiş parça, canlı sayım düşünce sayım girişine dönmez; devreye alma onu bir daha önermez', async () => {
      const u = await kendiUrunu('ORN-C-10');
      const e = await al('ORN-C10', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 60]]);
      await baslat(e, 30);
      await oku('ORN-C10', [{ id: 47_701, op: 'TRX20', makine: 'a', ok: 10 }]);
      const yer = (await o().sahip.tek<{ k: number }>("SELECT hedef_konum_id AS k FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'giris'", [e.id, u.urun]))!.k;
      await tamam(c.yazan, 'POST', '/stok/uretim-girisi', { uretimEmriId: e.id, malzemeId: u.urun, miktar: '4', konumId: yer });
      const oneri = async (): Promise<(number | undefined)[]> => { const b = (await onizle(e)).bitmis; return [await stokta(u.urun), b?.onerilen, b?.girilmis]; };
      assert.deepEqual(await oneri(), [14, 56, 4]);
      await oku('ORN-C10', [{ id: 47_701, op: 'TRX20', makine: 'a', ok: 8 }]);
      assert.deepEqual(await oneri(), [12, 56, 4]);
      await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
      assert.equal(await stokta(u.urun), (await core(e))[2]![1], 'stok emrin adedini aşmaz');
      await duraklat(e, 30);
    });
    test('T35, T59: devreye alma ile canlı sayım aynı bitmiş parçayı bir kez girer; canlı girişin düzeltmesi devreye almanın girişine dokunmaz', async () => {
      const u = await kendiUrunu('ORN-C-8');
      const e = await al('ORN-C8', u.kod, [['TRX10', 100], ['ORNFB10', 100], ['TRX20', 60]]);
      await baslat(e, 30);
      await oku('ORN-C8', [{ id: 47_681, op: 'TRX20', makine: 'a', ok: 10 }]);
      assert.equal(await stokta(u.urun), 10);
      const g = (await onizle(e)).bitmis;
      assert.deepEqual([g?.onerilen, g?.girilmis, g?.engel], [60, 0, null], 'canlı sayımın girdiği bir daha önerilmez, geçmişten de düşülmez');
      const id = await yaz(e, { hammadde: 'dusme', bitmisKarari: 'gir' });
      assert.equal(await stokta(u.urun), 70);
      // Düzeltme en yeni girişten geri alır; en yenisi devreye almanınkidir, atlanmalıdır.
      await oku('ORN-C8', [{ id: 47_681, op: 'TRX20', makine: 'a', ok: 6 }]);
      assert.equal(await stokta(u.urun), (await core(e))[2]![1]);
      assert.deepEqual(await geriAlinanDevreye(id), []);
      const canli = await stokta(u.urun) - 60;
      await geriAlindi(e, id);
      assert.equal(await stokta(u.urun), canli);
      assert.equal((await onizle(e)).bitmis?.onerilen, 60);
      await duraklat(e, 30);
    });

    test('T49: devreye almadan sonra yazılan takılı sayım ara parçayı kullandıysa geri alma durur ve hareketi söyler', async () => {
      const u = await kendiUrunu('ORN-C-9');
      const e = await al('ORN-C9', u.kod, [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 0]]);
      await devirsiz(e);
      await baslat(e, 20);
      await oku('ORN-C9', [{ id: 47_691, op: 'ORNFB10', makine: 'b', ok: 8 }]);
      const id = await yaz(e, { hammadde: 'dusme' });
      assert.deepEqual(await tamam<DevreyeSayimCevabi>(c.yazan, 'POST', `/smartes/devreye-alma/${String(e.id)}/sayimlari-dene`, {}), { toplam: 1, yazilan: 1, bekleyen: 0, nedenler: [] });
      await reddedildi(e, id, /ORN istasyon b.*yerinde değil.*Üretim sayımı · emir/);
      await duraklat(e, 20);
    });

    test('T62, T63: onay beklerken canlı sayım hammaddeyi tüketir: satırlar aynıyken stok yetmezse 409, eksiye düşmez; art arda sayımda tazelenen ekran onaylanır', async () => {
      const u = await kendiUrunu('ORN-C-11');
      const e = await al('ORN-C11', u.kod, DUZ);
      await depoda(u.hm, '52');
      await baslat(e, 10);
      await ikinciOnay(true);
      try {
        const id = await istegi(e);
        const { ozet } = await onaycininki(e);
        await oku('ORN-C11', [{ id: 47_711, op: 'TRX10', makine: 'a', ok: 10 }]);
        assert.deepEqual([(await core(e))[0], await stokta(u.hm)], [[10, 110, 0], 47], 'canlı sayım kendi hammaddesini düşer');
        await ilerlet(e, [110, 60, 20]);
        await kaldi(istekte(e, id, 'onayla', { ozet }), 409, DEVREYE_DEGISTI);
        const d = await onaycininki(e);
        assert.deepEqual([d.istek?.engel, d.girdiler[0]?.adet, d.girdiler[0]?.eksik], [null, 100, '3']);
        await kaldi(istekte(e, id, 'onayla', { ozet: d.ozet }), 409, 'Hiçbir şey yazılmadı');
        assert.equal(await stokta(u.hm), 47);
        await depoda(u.hm, '10');
        await oku('ORN-C11', [{ id: 47_711, op: 'TRX10', makine: 'a', ok: 12 }]);
        await ilerlet(e, [112, 60, 20]);
        await onaylaYazan(e, id);
        assert.equal(await stokta(u.hm), 6);
      } finally {
        await ikinciOnay(false);
      }
      await duraklat(e, 10);
    });
  });

  test('4814 sıra: her sütun bütün listede iki yönde dizilir; izinsiz sütun 400', async () => {
    await al('ORN-D120', 'ORN-DZ-1', DUZ);
    await al('ORN-D99', 'ORN-DZ-1', DUZ);
    const hepsi = (await listesi()).satirlar;
    assert.ok(hepsi.length >= 2);
    const degerler: Record<string, (x: (typeof hepsi)[number]) => string | number> = {
      emir: (x) => x.emirNo, smartes: (x) => x.smartesNo ?? '', fark: (x) => x.fark, gecmis: (x) => x.gecmis, durum: (x) => (x.onayBekliyor ? 2 : x.engel !== null ? 3 : x.kalan ? 1 : 0),
    };
    for (const [alan, deger] of Object.entries(degerler)) {
      const beklenen = hepsi.map(deger).sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : turkceKarsilastir(String(a), String(b))));
      const artan = (await listesi(`&sirala=${alan}`)).satirlar;
      assert.deepEqual(artan.map(deger), beklenen, alan);
      assert.deepEqual((await listesi(`&sirala=${alan}&yon=azalan`)).satirlar.map(deger), [...beklenen].reverse(), `${alan} azalan`);
      assert.deepEqual(artan.map((x) => x.uretimEmriId).sort(), hepsi.map((x) => x.uretimEmriId).sort(), `${alan}: kayıp ya da yinelenen satır yok`);
    }
    const nolar = (await listesi('&sirala=smartes')).satirlar.map((x) => x.smartesNo);
    assert.ok(nolar.indexOf('ORN-D99') < nolar.indexOf('ORN-D120'), 'sayı değeriyle');
    assert.equal((await istek(c.yazan, 'GET', '/smartes/devreye-alma?sirala=urun')).statusCode, 400);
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
