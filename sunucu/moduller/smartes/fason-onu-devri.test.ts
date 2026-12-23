import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { smartesHareketi, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';

// 4679: SmartES'ten alınan emirde fason önünde bekleyen parça alımda stoğa girer (önce alınmış emirde devreye alma yazar, 4760). Rota:
// OP10 torna, OP20 freze, OP30 fason, OP40 torna, OP50 freze, OP60 torna. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('SmartES açılış devri: fason önü (4679, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const c = { yazan: '', onayci: '' };
  let yoneticiId = 0;
  let firma = 0;
  let hammadde = 0;
  let fasonsuzKart = 0;
  let sayac = 0;
  let smartesId = 0;
  const tip = { a: 0, b: 0, f: 0 };
  const makine = { a: 0, b: 0, c: 0, d: 0 };
  const istasyon = { a: 0, b: 0, c: 0, d: 0 };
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
  // Gidiş, dönüş ve geri alma aynı ürünün başka emrinden kalan parçayı da görür (ilk giren önce): onları ölçen test kendi ürününü açar.
  const urunAc = async (kod: string): Promise<string> => {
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
  // Emrin açılış devri girişleri: miktar, istasyon, statünün kaynak adımı (OP) ve bağlı adım.
  const devirler = async (emirId: number) => (await o().sahip.sorgu<{ miktar: string; istasyon: number; statu: string; adim: number | null; kalite: string; aciklama: string }>(
    `SELECT h.miktar::text AS miktar, k.istasyon_id AS istasyon, s.kaynak_adim AS statu, h.is_emri_id AS adim, h.hedef_kalite_durumu AS kalite, h.aciklama
       FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id LEFT JOIN recete_rota_statu s ON s.id = h.hedef_statu_id
      WHERE h.uretim_emri_id = $1 AND h.tur = 'giris' AND h.aciklama LIKE 'SmartES açılış devri%' ORDER BY h.id`, [emirId])).map((x) => ({ ...x, miktar: Number(x.miktar), statu: Number(/(\d+)$/.exec(x.statu)?.[1]) }));
  const fasonOnuGirisi = async (e: Emir) => (await o().sahip.tek<{ id: number }>(
    "SELECT max(h.id)::int AS id FROM stok_hareketi h WHERE h.is_emri_id = $1 AND h.tur = 'giris' AND h.aciklama LIKE 'SmartES açılış devri%'", [fason(e).id]))!.id;
  const fason = (e: Emir): Adim => e.adimlar.find((a) => a.fason)!;
  const gidis = (e: Emir, adet: number) => tamam<{ tasinamayan: number | null; hareketId: number }>(c.yazan, 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(fason(e).id)}/fason-gidis`, { adet });
  // Emrin istasyondaki, öncül (OP 20) statüsündeki serbest stoğu.
  const onculStogu = async (e: Emir): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE p.uretim_emri_id = $1 AND k.istasyon_id = $2 AND s.kaynak_adim LIKE '%20' AND b.kalite_durumu = 'serbest'`, [e.id, istasyon.b]))!.m);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_fason_onu_devri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'od-yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN onaycı', kullaniciAdi: 'od-onayci', parola: PAROLA }));
    c.yazan = await giris('od-yonetici');
    c.onayci = await giris('od-onayci');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORD-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-OM', ad: 'ORN merkez', aciklama: null });
    for (const h of ['a', 'b', 'c', 'd'] as const) {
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
    await urunAc('ORN-DV-1');
    fasonsuzKart = await kartAc('ORN-DV-2');
    await yururlugeAl(fasonsuzKart, [adim(tip.a, makine.a, true), adim(tip.b, makine.b, false), adim(tip.a, makine.a, false)]);
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina')");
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

  test('kabul 1: OP20 399, OP40 93 ise alımda fason önüne 306 girer (OP20 çıktısı, OP20 istasyonu); öteki devirler aynı; ikinci tur yazmaz', async () => {
    const e = await al('ORN-F1', 'ORN-DV-1', FASONLU);
    assert.deepEqual(e.adimlar.map((a) => [a.op, a.fason]), [[10, false], [20, false], [30, true], [40, false], [50, false], [60, false]]);
    assert.deepEqual((await devirler(e.id)).map((x) => [x.miktar, x.statu, x.istasyon, x.adim, x.kalite]), [
      [306, 20, istasyon.b, fason(e).id, 'serbest'], [80, 40, istasyon.c, null, 'serbest'], [13, 50, istasyon.a, null, 'serbest'],
    ]);
    assert.equal((await devirler(e.id))[0]?.aciklama, `SmartES açılış devri · emir ${e.no} · OP 30 önü`);
    await alimTuru(o().vt, ortami());
    assert.equal((await devirler(e.id)).length, 3);
    // Logo'ya giden malzeme fişine bağlanmaz.
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_fisi_hareketi WHERE hareket_id = $1', [await fasonOnuGirisi(e)]))?.n, 0);
  });

  test('kabul 2, 3: giriş fason gidişinin aldığı parçadır; dönüş, kalite kabulü ve istasyona teslimden sonra OP40 SmartES sayımı yazılır, öncesinde girdi yetmez', async () => {
    const e = await al('ORN-F2', await urunAc('ORN-DV-F2'), FASONLU);
    const op40 = e.adimlar[3]!;
    let kimlik = 46_790;
    const say = (adet: number) => o().vt.tx((db) => smartesSayimi(db, yoneticiId, e.id, { tur: 'saglam', adet }, { onayKimligi: (kimlik += 1), isEmriId: op40.id }));
    await o().vt.tx((db) => smartesHareketi(db, yoneticiId, e.id, op40.id, { tur: 'baslat', an: new Date().toISOString() }, 46_790)); // saat-serbest: hareket anı yalnız açılıştan sonra olmalı; iddia saate bağlı değil
    await assert.rejects(say(281), /Önceki adımın parçası .* yetmiyor/, 'stoğa giriş tek başına yetmez: parça fasondan dönmeli');
    const g = await gidis(e, 306);
    assert.equal(g.tasinamayan, 0, 'gidişin tamamı stoktan düşer');
    assert.equal(await onculStogu(e), 0);
    await donus(e, 306);
    await assert.rejects(say(281), /yetmiyor/, 'kabul edilen parça önce OP40 istasyonuna teslim edilir');
    await istasyona(e, 306);
    await say(281);
    const sayilan = await o().sahip.sorgu<{ adet: number; kaynak: string }>("SELECT adet, kaynak FROM uretim_sayimi WHERE is_emri_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [op40.id]);
    assert.deepEqual(sayilan.map((x) => [x.adet, x.kaynak]), [[93, 'gecmis'], [281, 'smartes']]);
  });

  test('Risk K2: yazılan girişin parçası fasona gittiyse geri alma reddedilir, stok sessizce eksiye düşmez; gitmediyse geri alınır', async () => {
    const e = await al('ORN-F9', await urunAc('ORN-DV-F9'), FASONLU);
    const h = await fasonOnuGirisi(e);
    await gidis(e, 306);
    const red = await istek(c.yazan, 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
    assert.equal(red.statusCode, 409, red.body);
    assert.equal(await onculStogu(e), 0);
    const e2 = await al('ORN-F9B', await urunAc('ORN-DV-F9B'), FASONLU);
    await tamam(c.yazan, 'POST', `/stok/hareketler/${String(await fasonOnuGirisi(e2))}/geri-al`, {});
    assert.equal(await onculStogu(e2), 0);
  });

  test('D4: devir kurulamazsa eksik görünür kalır: öncülün istasyonu kullanılamıyorsa ya da öncülün tabanı bilinmiyorsa ardıl satırda "devir-yok"', async () => {
    const eksikler = async (id: number | undefined) => (await o().sahip.tek<{ e: string[] }>('SELECT eksikler AS e FROM smartes_is_emri WHERE smartes_id = $1', [id]))?.e;
    // Öncülün istasyonu pasif ve stok konumu yok.
    await yururlugeAl(await kartAc('ORN-DV-D4'), [adim(tip.a, makine.a, true), adim(tip.b, makine.d, false), fasonAdimi(), adim(tip.a, makine.a, false)]);
    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [istasyon.d]);
    await o().sahip.sorgu('DELETE FROM stok_konum WHERE istasyon_id = $1', [istasyon.d]);
    const e = await al('ORN-F15', 'ORN-DV-D4', [['TRX10', 40], ['ORNFB10', 40], ['TRX20', 10]]);
    assert.deepEqual(await devirler(e.id), []);
    assert.deepEqual(await eksikler(e.satirlar[2]), ['devir-yok']);
    // Öncülün SmartES satırı aynadan silinmiş, tabanlar henüz yazılmamış.
    const e2 = await al('ORN-F16', 'ORN-DV-1', FASONLU.map(([op]) => [op, 0]));
    await o().sahip.sorgu('DELETE FROM smartes_is_emri WHERE smartes_id = $1', [e2.satirlar[1]]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = NULL, taban_uretilen = 7, uretilen = 7 WHERE smartes_id = $1', [e2.satirlar[2]]);
    await alimTuru(o().vt, ortami());
    assert.deepEqual(await eksikler(e2.satirlar[2]), ['devir-yok']);
  });

  test('ardışık iki fasonda parça yalnız ilkinin önündedir', async () => {
    await yururlugeAl(await kartAc('ORN-DV-I'), [adim(tip.a, makine.a, true), adim(tip.b, makine.b, false), fasonAdimi(), fasonAdimi(), adim(tip.a, makine.a, false)]);
    const i = await al('ORN-F18', 'ORN-DV-I', [['TRX10', 40], ['ORNFB10', 40], ['TRX20', 10]]);
    assert.deepEqual((await devirler(i.id)).map((x) => [x.miktar, x.statu, x.adim]), [[30, 20, fason(i).id]]);
  });

  test('kabul 5: fasonsuz SmartES emrinde devirler bugünkü gibi', async () => {
    const e = await al('ORN-F14', 'ORN-DV-2', [['TRX10', 10], ['ORNFB10', 6], ['TRX20', 2]]);
    assert.deepEqual((await devirler(e.id)).map((x) => [x.miktar, x.statu, x.istasyon, x.adim]), [[4, 10, istasyon.b, null], [4, 20, istasyon.a, null]]);
  });

  async function donus(e: Emir, adet: number): Promise<void> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'ORD-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`, [`ord-h${sayac}`, sayac, JSON.stringify({ id: `ord-h${sayac}`, com: { ad: 'ORN ısıl işlem' } }), yoneticiId]))!.no;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'ORN talep', $3, $3, 'siparis_verildi')", [t, 46_790 + sayac, yoneticiId]);
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'ORN kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 1000, 'adet') RETURNING id", [t, tk, kl]))!.id;
    if ((await sh.tek("SELECT 1 FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [firma])) === null) {
      await sh.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo WHERE kod = 'ANA'", [`FSN-${String(firma)}`, firma]);
    }
    await tamam(c.yazan, 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hammadde, miktar: String(adet), siparisSatirId, fasonIsi: { isEmriId: fason(e).id } }] });
    await tamam(c.yazan, 'POST', `/kalite-merkezi/giris/fason/${String(fason(e).id)}/karar`, { serbest: adet });
  }
  // Kabul edilen dönüş depodan OP 40'ın istasyonuna teslim edilir.
  async function istasyona(e: Emir, adet: number): Promise<void> {
    const b = (await o().sahip.tek<{ konum: number; parti: number | null; statu: number }>(
      `SELECT b.konum_id AS konum, b.parti_id::int AS parti, b.statu_id AS statu FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN recete_rota_statu s ON s.id = b.statu_id
        WHERE p.uretim_emri_id = $1 AND s.kaynak_adim LIKE '%30' AND b.kalite_durumu = 'serbest' AND b.miktar = $2`, [e.id, adet]))!;
    const t = await tamam<{ teslim: { id: number; surum: number } }>(c.yazan, 'POST', '/stok/teslimler/gonder', {
      malzemeId: hammadde, miktar: String(adet), partiId: b.parti, statuId: b.statu, kaynak: { konumId: b.konum }, hedef: { istasyonId: istasyon.a }, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID(),
    });
    await tamam(c.onayci, 'POST', `/stok/teslimler/${String(t.teslim.id)}/teslim-al`, { surum: t.teslim.surum, alinan: String(adet) });
  }
});
