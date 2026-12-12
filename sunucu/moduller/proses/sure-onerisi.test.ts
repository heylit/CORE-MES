import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import {
  onRotaAktarCevabi, onRotaAktarimCevabi, onRotaCevabi, type OnRotaEkleGovdesi, type OnRotaOperasyonGirdisi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { sureOnerileriCevabi, type SureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
// Geometri modülünün imza kuralı sürümü (benzer.test.ts ile aynı); test imzayı doğrudan yazar, geometri iç dosyası ithal edilmez.
const IMZA_SURUMU = 1;
interface Cevap<T = unknown> { durum: number; govde: T }

// 4407 (CAPP K3) süre önerisi: uygulanan önerinin ön rotada saklanması, öneri ucu ve hesabı. Adaylar 4405 ile aynı kaynaktan (şekil imzası,
// yürürlükteki rota); ölçümler rota ölçüm defterine doğrudan yazılır.
describe('proses: süre önerisi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  let tipTorna = 0;
  let tipFreze = 0;
  let tipKaplama = 0;
  let tipBaska = 0;
  let istasyon = 0;
  let makine = 0;
  let hammadde = 0;
  let sayac = 1;
  const kart: Record<string, number> = {};
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function reddedilir(kisit: string, f: () => Promise<unknown>): Promise<void> {
    await assert.rejects(f, (h: { constraint?: string; code?: string }) => {
      assert.equal(h.constraint, kisit, `beklenen kısıt ${kisit}, gelen ${String(h.constraint)} (${String(h.code)})`);
      return true;
    });
  }
  const op = (ek: Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif'> & Partial<OnRotaOperasyonGirdisi>): OnRotaOperasyonGirdisi => ({
    operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null, takimNotu: null,
    olcumAleti: null, ayarDk: null, birimDk: null, onerilenAyarDk: null, onerilenBirimDk: null, ...ek,
  });
  const govde = (operasyonlar: unknown[], ek: Partial<OnRotaEkleGovdesi> = {}) => ({
    tanim: 'ORN süre mili', malzemeNo: parca, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null,
    teminTipi: 'uretim', sertifikalar: [], notlar: null, operasyonlar, ...ek,
  });
  const getir = async (id: number) => onRotaCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(id)}`)).onRota;
  const onerilenler = (r: Awaited<ReturnType<typeof getir>>) => r.operasyonlar.map((x) => [x.opNo, x.ayarDk, x.birimDk, x.onerilenAyarDk, x.onerilenBirimDk]);
  const oneriler = async (kim: string, malzemeNo: number, tipler: number[]): Promise<SureOnerileriCevabi> => sureOnerileriCevabi.parse(
    await tamam(kim, 'GET', `/proses/sure-onerileri?malzemeNo=${String(malzemeNo)}${tipler.map((t) => `&tip=${String(t)}`).join('')}`));
  async function kartAc(ad: string): Promise<number> {
    sayac += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-SO-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`so-${String(sayac)}`, sayac, JSON.stringify({ id: `so-${String(sayac)}`, com: { ad: `ORN ${ad}` } }), yoneticiId]))!.no;
    kart[ad] = no;
    return no;
  }
  // Çizim Merkezi'nde yayınlanmış 3B model; analiz ve imza satırı geometri'nin yazacağı biçimde doğrudan konur (benzer.test.ts ile aynı).
  // hacim: hedef parçada kutudan küçük verilir ki talaş ve talaştan tahmin hesaplansın (kutuyla eşitse talaş yok).
  async function model(malzemeNo: number, vektor: number[], hacimMm3 = 192000): Promise<void> {
    const icerik = Buffer.from(`ISO-10303-21;\n/* ORN so ${String(malzemeNo)} */\nEND-ISO-10303-21;\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const ad = `ORN model ${String(malzemeNo)}`;
    const c = await tamam<{ belgeler: { id: number; ad: string; surum: number; revizyonlar: { id: number }[] }[] }>(
      'yonetici', 'POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi: `so-${String(malzemeNo)}.step` });
    const b = c.belgeler.find((x) => x.ad === ad)!;
    const rev = b.revizyonlar[0]!.id;
    await tamam('yonetici', 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(rev)}/yayinla`, { surum: b.surum });
    await o().sahip.sorgu(
      `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
         hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
       VALUES ($1, $2, $3, 'deneme', 120, 40, 40, 120, 40, 40, 40, '{1,0,0,0,1,0,0,0,1}', $4, 22400, 1, true, 12, 1)`, [rev, b.id, ozet, hacimMm3]);
    await o().sahip.sorgu(
      `INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor)
       SELECT revizyon_id, $2, hesap_zamani, true, false, $3::numeric[] FROM geometri_analiz WHERE revizyon_id = $1`, [rev, IMZA_SURUMU, vektor]);
  }
  const v = (fark: number): number[] => [0.3 + fark, 0.3, 0.5, 0.8, 0.3, 1, 0.2, 0.8, 0, 0, 0, 0.2, 0];
  // Ön rota -> onay -> rotaya aktar -> onaya gönder -> onayla ve yürürlüğe al (benzer.test.ts rotaKur ile aynı yol).
  async function rotaKur(malzemeNo: number, operasyonlar: OnRotaOperasyonGirdisi[]): Promise<void> {
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde(operasyonlar, { malzemeNo, tanim: `ORN ${String(malzemeNo)}` }));
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    const onay = await tamam<{ surum: number }>('proses', 'POST', `${yol}/onayla`, { surum: e.surum });
    const a = onRotaAktarCevabi.parse(await tamam('proses', 'POST', `${yol}/aktar`, { surum: onay.surum }));
    await o().sahip.sorgu(
      `UPDATE rota_adimi SET ayar_suresi_dk = COALESCE(hazirlik_dk, 0) + CASE WHEN ayar THEN COALESCE(ayar_dk, 0) ELSE 0 END, birim_sure_dk = 3, islem_suresi_dk = 3
        WHERE revizyon_id = $1 AND fason_firma_id IS NULL AND NOT fason_firmasiz AND NOT kontrol_disi`, [a.revizyonId]);
    await o().sahip.sorgu(
      `UPDATE rota_aday_kaynagi SET ayar_suresi_dk = 0, birim_sure_dk = 3, islem_suresi_dk = 3
        WHERE adim_id IN (SELECT id FROM rota_adimi WHERE revizyon_id = $1)`, [a.revizyonId]);
    await o().sahip.sorgu(
      `INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar, fire_yuzde)
       SELECT id, $2, 1, 0 FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira LIMIT 1`, [a.revizyonId, hammadde]);
    const s = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM rota_revizyonu WHERE id = $1', [a.revizyonId]))!.surum;
    const g = await tamam<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(a.revizyonId)}/onaya-gonder`, { surum: s });
    await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(a.revizyonId)}/onayla`, { surum: g.surum, yururlugeAl: true });
  }
  const olcum = (malzemeNo: number, opNo: number, tur: 'islem' | 'hazirlik', sureDk: number) => o().sahip.sorgu(
    "INSERT INTO rota_gerceklesen_sure (malzeme_id, op_no, tur, makine_id, sure_dk, kaynak, kisi_id) VALUES ($1, $2, $3, NULL, $4, 'elle', $5)",
    [malzemeNo, opNo, tur, sureDk, yoneticiId]);
  const ozet = (c: SureOnerileriCevabi) => c.satirlar.map((x) => [x.operasyonTipiId, x.ayar?.dk ?? null, x.birim?.dk ?? null, x.neden]);

  before(async () => {
    ortam = await testVeritabaniKur('proses_sure');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SO-', 0) ON CONFLICT (onek) DO NOTHING");
    parca = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('so-parca', 'mamul', 'ORN-SO-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'so-parca', com: { ad: 'ORN parça' } }), yoneticiId]))!.no;
    tipTorna = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'TRN'"))!.id;
    tipFreze = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'FRZ'"))!.id;
    tipKaplama = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'BM'"))!.id;
    tipBaska = (await ortam.sahip.tek<{ id: number }>(
      'SELECT id FROM istasyonlar_operasyon_tipi WHERE id <> ALL($1::int[]) ORDER BY id LIMIT 1', [[tipTorna, tipFreze, tipKaplama]]))!.id;
    const merkez = await tamam<{ id: number }>('yonetici', 'POST', '/is-merkezleri', { kod: 'SO-IM', ad: 'Deneme merkez', aciklama: null });
    istasyon = (await tamam<{ id: number }>('yonetici', 'POST', '/istasyonlar', { kod: 'SO-TALAS', ad: 'Deneme talaşlı', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-SO-01', ad: 'Deneme tezgâh', istasyonId: istasyon })).id;
    hammadde = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('so-hm', 'hammadde', 'ORN-SO-', 900, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'so-hm', com: { ad: 'Deneme hammadde' } }), yoneticiId]))!.no;
    await kisi('genel', 'genel_mudur');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('göç: önerilen birim sıfır ve önerilen ayar eksi reddedilir; boş kabul', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde([op({ opNo: 10, sinif: 'torna', operasyonTipiId: tipTorna })]));
    const yaz = (sutun: string, deger: number | null) => o().sahip.sorgu(`UPDATE proses_on_rota_operasyonu SET ${sutun} = $2 WHERE on_rota_id = $1`, [id, deger]);
    await reddedilir('proses_on_rota_operasyonu_onerilen_birim_dk', () => yaz('onerilen_birim_dk', 0));
    await reddedilir('proses_on_rota_operasyonu_onerilen_ayar_dk', () => yaz('onerilen_ayar_dk', -1));
    await yaz('onerilen_birim_dk', null);
    await yaz('onerilen_ayar_dk', 0);
  });

  test('kayıt önerilen değeri taşır: ikinci kayıtta da durur (operasyonlar silinip yeniden yazılır); elle değişen süre öneriyi silmez', async () => {
    const ops = [
      op({ opNo: 10, sinif: 'torna', operasyonTipiId: tipTorna, ayarDk: 25, birimDk: 4.5, onerilenAyarDk: 25, onerilenBirimDk: 4.5 }),
      op({ opNo: 20, sinif: 'freze', operasyonTipiId: tipFreze, birimDk: 3 }),
    ];
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde(ops));
    assert.deepEqual(onerilenler(await getir(e.id)), [[10, '25.00', '4.50', '25.00', '4.50'], [20, null, '3.00', null, null]]);
    const elle = [{ ...ops[0]!, birimDk: 5 }, ops[1]!];
    const k = await tamam<{ surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(e.id)}/kaydet`, { surum: e.surum, ...govde(elle) });
    assert.deepEqual(onerilenler(await getir(e.id)), [[10, '25.00', '5.00', '25.00', '4.50'], [20, null, '3.00', null, null]]);
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(e.id)}/kaydet`, { surum: k.surum, ...govde(elle, { notlar: 'ORN ikinci kayıt' }) });
    assert.deepEqual(onerilenler(await getir(e.id))[0], [10, '25.00', '5.00', '25.00', '4.50'], 'ikinci kayıtta öneri kaybolmaz');
  });

  test('eski gövde: önerilen alanları olmayan operasyon kaydedilir, okuma null döner; 0,005 altı önerilen birim null yazılır', async () => {
    const eski = { opNo: 10, sinif: 'torna', operasyonTipiId: tipTorna, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null,
      makineIdleri: [], aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: 10, birimDk: 2 };
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde([eski]));
    assert.deepEqual(onerilenler(await getir(e.id)), [[10, '10.00', '2.00', null, null]]);
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(e.id)}/kaydet`, { surum: e.surum, ...govde([{ ...eski, onerilenBirimDk: 0.004 }]) });
    assert.deepEqual(onerilenler(await getir(e.id)), [[10, '10.00', '2.00', null, null]]);
  });

  test('öneri ucu: proses.oku yok 403, oturumsuz 401; kart yok 404; modeli olmayan kart model-yok (T7), her tip boş öneri, sıra korunur', async () => {
    const yol = `/proses/sure-onerileri?malzemeNo=${String(parca)}&tip=${String(tipTorna)}&tip=${String(tipFreze)}&tip=${String(tipTorna)}`;
    assert.equal((await istek('operator', 'GET', yol)).durum, 403);
    assert.equal((await istek('yok', 'GET', yol)).durum, 401);
    assert.equal((await istek('proses', 'GET', '/proses/sure-onerileri?malzemeNo=999999')).durum, 404);
    const c = sureOnerileriCevabi.parse(await tamam('proses', 'GET', yol));
    assert.deepEqual([c.benzer, c.adaySayisi, c.tahmin], ['model-yok', 0, null]);
    assert.deepEqual(c.satirlar.map((x) => [x.sira, x.operasyonTipiId, x.ayar, x.birim, x.neden]),
      [[0, tipTorna, null, null, 'operasyon-yok'], [1, tipFreze, null, null, 'operasyon-yok'], [2, tipTorna, null, null, 'operasyon-yok']]);
    const tek = sureOnerileriCevabi.parse(await tamam('proses', 'GET', `/proses/sure-onerileri?malzemeNo=${String(parca)}&tip=${String(tipFreze)}`));
    assert.deepEqual(tek.satirlar.map((x) => x.operasyonTipiId), [tipFreze]);
  });
  // Hedef parça ve adaylar: a1, a2 rotalı (en benzerleri), a3 rotasız. a1: Torna, Freze, Kaplama (dış); a2: Torna, Torna.
  test('boş defter (T9): adaylar rotalı, ölçüm yok -> eşleşen satır olcum-yok, olmayan tip operasyon-yok; sıfır uydurulmaz', async () => {
    await model(await kartAc('hedef'), v(0), 150000);
    const ic = (opNo: number, operasyonTipiId: number, sinif: OnRotaOperasyonGirdisi['sinif']) =>
      op({ opNo, sinif, operasyonTipiId, istasyonId: istasyon, makineIdleri: [makine], ayarDk: 30, birimDk: 4 });
    await model(await kartAc('a1'), v(0.01));
    await rotaKur(kart.a1!, [ic(10, tipTorna, 'torna'), ic(20, tipFreze, 'freze'), op({ opNo: 30, sinif: 'dis', operasyonTipiId: tipKaplama, disIslem: 'ORN eloksal', disTur: 'yuzey-kaplama' })]);
    await model(await kartAc('a2'), v(0.02));
    await rotaKur(kart.a2!, [ic(10, tipTorna, 'torna'), ic(20, tipTorna, 'torna')]);
    await model(await kartAc('a3'), v(0.005));
    const c = await oneriler('proses', kart.hedef!, [tipTorna, tipFreze, tipKaplama, tipBaska]);
    assert.deepEqual([c.benzer, c.adaySayisi], ['tamam', 2], 'rotasız aday sayılmaz');
    assert.deepEqual(ozet(c), [[tipTorna, null, null, 'olcum-yok'], [tipFreze, null, null, 'olcum-yok'], [tipKaplama, null, null, 'operasyon-yok'], [tipBaska, null, null, 'operasyon-yok']]);
  });

  test('hesap: birim işlem ölçümünden, ayar hazırlık ölçümünden (karışmaz); k\'ıncı Torna k\'ıncı Torna ile; dış adım eşleşmez; az ölçüm ve kaynak', async () => {
    for (const x of [4, 5]) await olcum(kart.a1!, 10, 'islem', x);
    for (const x of [20, 30]) await olcum(kart.a1!, 10, 'hazirlik', x);
    await olcum(kart.a2!, 10, 'islem', 6);
    await olcum(kart.a2!, 20, 'islem', 9);
    await olcum(kart.a1!, 30, 'islem', 50);
    const c = await oneriler('proses', kart.hedef!, [tipTorna, tipFreze, tipTorna, tipKaplama]);
    assert.deepEqual(ozet(c), [[tipTorna, 25, 5.25, null], [tipFreze, null, null, 'olcum-yok'], [tipTorna, null, 9, null], [tipKaplama, null, null, 'operasyon-yok']]);
    const t = c.satirlar[0]!;
    assert.deepEqual([t.birim?.olcumAdedi, t.birim?.azOlcum, t.ayar?.olcumAdedi, t.ayar?.azOlcum], [3, false, 2, true]);
    assert.deepEqual(t.birim?.kaynaklar.map((k) => [k.malzeme.id, k.opNo, k.olcumDk, k.olcumAdedi]), [[kart.a1, 10, 4.5, 2], [kart.a2, 10, 6, 1]]);
    assert.ok(t.birim!.kaynaklar[0]!.benzerlik >= t.birim!.kaynaklar[1]!.benzerlik, 'kaynaklar benzerlik sırasıyla');
    assert.deepEqual(c.satirlar[2]!.birim?.kaynaklar.map((k) => [k.malzeme.id, k.opNo]), [[kart.a2, 20]]);
  });

  test('yetki (T8): recete-rota.oku yoksa öneri ve kaynak yok, neden yetki-yok; geometri.oku yoksa tahmin null', async () => {
    const tipler = [tipTorna, tipFreze];
    const tam = await oneriler('proses', kart.hedef!, tipler);
    const genel = await oneriler('genel', kart.hedef!, tipler);
    assert.deepEqual(ozet(genel), ozet(tam), 'genel müdür rota görür; yalnız geometri yetkisi yok');
    assert.equal(genel.tahmin, null);
    const t = tam.tahmin;
    assert.ok(t !== null, 'hedefin talaştan tahmini var');
    assert.ok(t.altDk > 0 && t.altDk <= t.ortaDk && t.ortaDk <= t.ustDk);
    assert.deepEqual([t.kalibre, t.n, t.hataYuzde], [false, 0, null], 'ölçülmüş parça yokken kalibresiz');
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'recete-rota.oku' AND rol_id = (SELECT id FROM rol WHERE kod = 'proses_muhendisi')");
    try {
      await giris('proses');
      const c = await oneriler('proses', kart.hedef!, tipler);
      assert.deepEqual([c.benzer, c.adaySayisi], ['tamam', 2]);
      assert.deepEqual(ozet(c), [[tipTorna, null, null, 'yetki-yok'], [tipFreze, null, null, 'yetki-yok']]);
      assert.ok(!JSON.stringify(c).includes('ORN-SO-'), 'aday parça kodu sızmaz');
      assert.deepEqual(c.tahmin, tam.tahmin, 'tahmin geometri.oku ile gelir, rota yetkisine bağlı değil');
    } finally {
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'recete-rota.oku' FROM rol WHERE kod = 'proses_muhendisi' ON CONFLICT DO NOTHING");
      await giris('proses');
    }
  });

  test('aktarım taşır (T1): uygulanmış öneri (ayar 25, birim 4,5) rota taslağına ayar 25, işlem 4,5 gider; önerilen değer rotaya gitmez', async () => {
    const ops = [op({ opNo: 10, sinif: 'torna', operasyonTipiId: tipTorna, istasyonId: istasyon, makineIdleri: [makine], ayarDk: 25, birimDk: 4.5, onerilenAyarDk: 25, onerilenBirimDk: 4.5 })];
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde(ops, { malzemeNo: kart.hedef!, tanim: 'ORN aktarılan' }));
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    const onay = await tamam<{ surum: number }>('proses', 'POST', `${yol}/onayla`, { surum: e.surum });
    const on = onRotaAktarimCevabi.parse(await tamam('proses', 'GET', `${yol}/aktarim`));
    assert.deepEqual(on.adimlar.map((a) => [a.ayarDk, a.islemDk]), [[25, 4.5]]);
    const a = onRotaAktarCevabi.parse(await tamam('proses', 'POST', `${yol}/aktar`, { surum: onay.surum }));
    const r = await o().sahip.sorgu<{ ayar_dk: string | null; islem_suresi_dk: string | null }>(
      'SELECT ayar_dk, islem_suresi_dk FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [a.revizyonId]);
    assert.deepEqual(r.map((x) => [Number(x.ayar_dk), Number(x.islem_suresi_dk)]), [[25, 4.5]]);
    const sutunlar = await o().sahip.sorgu<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'rota_adimi' AND column_name LIKE 'onerilen%'");
    assert.deepEqual(sutunlar, []);
  });
});
