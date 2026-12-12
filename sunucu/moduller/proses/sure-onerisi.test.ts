import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { onRotaCevabi, type OnRotaEkleGovdesi, type OnRotaOperasyonGirdisi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { sureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4407 (CAPP K3) süre önerisi: uygulanan önerinin ön rotada saklanması ve öneri ucu.
describe('proses: süre önerisi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  let tipTorna = 0;
  let tipFreze = 0;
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

  test('öneri ucu: proses.oku yok 403, oturumsuz 401; kart yok 404; iskelette her tip için boş öneri, sıra korunur', async () => {
    const yol = `/proses/sure-onerileri?malzemeNo=${String(parca)}&tip=${String(tipTorna)}&tip=${String(tipFreze)}&tip=${String(tipTorna)}`;
    assert.equal((await istek('operator', 'GET', yol)).durum, 403);
    assert.equal((await istek('yok', 'GET', yol)).durum, 401);
    assert.equal((await istek('proses', 'GET', '/proses/sure-onerileri?malzemeNo=999999')).durum, 404);
    const c = sureOnerileriCevabi.parse(await tamam('proses', 'GET', yol));
    assert.deepEqual(c.satirlar.map((x) => [x.sira, x.operasyonTipiId, x.ayar, x.birim]), [[0, tipTorna, null, null], [1, tipFreze, null, null], [2, tipTorna, null, null]]);
    const tek = sureOnerileriCevabi.parse(await tamam('proses', 'GET', `/proses/sure-onerileri?malzemeNo=${String(parca)}&tip=${String(tipFreze)}`));
    assert.deepEqual(tek.satirlar.map((x) => x.operasyonTipiId), [tipFreze]);
  });
});
