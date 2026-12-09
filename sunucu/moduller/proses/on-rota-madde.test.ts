import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { onRotaCevabi, onRotaMaddeleriCevabi, type OnRotaEkleGovdesi, type OnRotaMaddesiGirdisi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4187 a: eBOM madde listesi ayrı tabloda; ön rotayı okuyan okur, yazan yazar. Operasyonlar ve matris sayıları değişmez.
describe('proses: ön rota eBOM maddeleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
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
  const govde = (ek: Partial<OnRotaEkleGovdesi> = {}): OnRotaEkleGovdesi => ({
    tanim: 'ORN gövde', malzemeNo: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null,
    teminTipi: 'uretim', sertifikalar: [], notlar: null,
    operasyonlar: [{ opNo: 10, sinif: 'freze', operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [],
      aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: null, birimDk: null }],
    ...ek,
  });
  const madde = (maddeNo: number, ek: Partial<OnRotaMaddesiGirdisi> = {}): OnRotaMaddesiGirdisi => ({
    maddeNo, kritiklik: null, tur: null, aciklama: `ORN- madde ${String(maddeNo)}`, islemTuru: null, islem: null, adet: null, stokOlculeri: null,
    operasyon: null, ayarDk: null, islemDk: null, notlar: null, tezgah: null, standart: null, talimat: null, ...ek,
  });
  const maddeler = async (id: number) => onRotaMaddeleriCevabi.parse(await tamam('kalite', 'GET', `/proses/on-rotalar/${String(id)}/maddeler`));

  before(async () => {
    ortam = await testVeritabaniKur('proses_onrota_madde');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('kalite', 'kalite');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: kalite okur ama yazamaz (403); oturumsuz 401; yeni ön rotanın madde listesi boş', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    assert.equal((await istek('yok', 'GET', `/proses/on-rotalar/${String(id)}/maddeler`)).durum, 401);
    assert.equal((await istek('kalite', 'POST', `/proses/on-rotalar/${String(id)}/maddeler/kaydet`, { surum: 1, maddeler: [madde(1)] })).durum, 403);
    assert.deepEqual(await maddeler(id), { id, surum: 1, durum: 'taslak', maddeler: [] });
    assert.equal((await istek('kalite', 'GET', '/proses/on-rotalar/999999/maddeler')).durum, 404);
  });

  test('kaydet: 15 sütun bütün yazılır ve sırayla okunur; ikinci kayıt listeyi değiştirir (silinen madde gider); operasyonlar değişmez', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    const tam = madde(2, {
      kritiklik: 1, tur: 'Malzeme', aciklama: 'ORN- Ham malzeme ORN-STD-100 standardına uygun olacaktır.', islemTuru: 'Üretim', islem: 'Freze', adet: 1,
      stokOlculeri: '12×50×50', operasyon: 'FRZ10, FRZ20', ayarDk: 45, islemDk: 12.5, notlar: 'ORN not', tezgah: 'ORN-T05', standart: 'ORN-STD-100', talimat: 'ORN talimat',
    });
    const s1 = await tamam<{ surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(id)}/maddeler/kaydet`, { surum: 1, maddeler: [tam, madde(1, { tur: '  Uyarı  ' })] });
    assert.equal(s1.surum, 2);
    const m = await maddeler(id);
    assert.deepEqual(m.maddeler.map((x) => x.maddeNo), [1, 2]);
    assert.equal(m.maddeler[0]?.tur, 'Uyarı', 'kenar boşluğu atılır');
    assert.deepEqual(m.maddeler[1], { ...tam, adet: '1.000', ayarDk: '45.00', islemDk: '12.50' });
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(id)}/maddeler/kaydet`, { surum: 2, maddeler: [madde(2)] });
    assert.deepEqual((await maddeler(id)).maddeler.map((x) => [x.maddeNo, x.aciklama, x.tur]), [[2, 'ORN- madde 2', null]]);
    const r = onRotaCevabi.parse(await tamam('kalite', 'GET', `/proses/on-rotalar/${String(id)}`)).onRota;
    assert.deepEqual([r.operasyonlar.map((o) => o.opNo), r.ozet.freze, r.ozet.operasyon], [[10], 1, 1], 'madde operasyon sayılmaz');
  });

  test('kurallar: aynı madde no, boş açıklama, kritiklik 0 ve eksi adet reddedilir (400); eski sürüm 409', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    const yol = `/proses/on-rotalar/${String(id)}/maddeler/kaydet`;
    const tekrar = await istek<{ ileti?: string }>('proses', 'POST', yol, { surum: 1, maddeler: [madde(3), madde(3)] });
    assert.equal(tekrar.durum, 400);
    assert.match(JSON.stringify(tekrar.govde), /Madde numarası tekrar ediyor: 3/);
    assert.equal((await istek('proses', 'POST', yol, { surum: 1, maddeler: [madde(1, { aciklama: '  ' })] })).durum, 400);
    assert.equal((await istek('proses', 'POST', yol, { surum: 1, maddeler: [madde(1, { kritiklik: 0 })] })).durum, 400);
    assert.equal((await istek('proses', 'POST', yol, { surum: 1, maddeler: [madde(1, { adet: -1 })] })).durum, 400);
    await tamam('proses', 'POST', yol, { surum: 1, maddeler: [madde(1)] });
    assert.equal((await istek('proses', 'POST', yol, { surum: 1, maddeler: [madde(1)] })).durum, 409, 'arada kaydedilen sürüm');
    assert.deepEqual((await maddeler(id)).maddeler.map((x) => x.maddeNo), [1], 'reddedilen yazım listeyi bozmaz');
  });

  test('kritiklik düzeyi (4313 madde 4): yeni maddede 4 reddedilir; kayıtlı eski 37 değişmedikçe kayıt geçer, 50 yapılırsa reddedilir (400)', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    const yol = `/proses/on-rotalar/${String(id)}/maddeler/kaydet`;
    const yeni = await istek('proses', 'POST', yol, { surum: 1, maddeler: [madde(1, { kritiklik: 4 })] });
    assert.equal(yeni.durum, 400);
    assert.match(JSON.stringify(yeni.govde), /Madde 1: kritiklik 1, 2 ya da 3 olmalı/);
    await tamam('proses', 'POST', yol, { surum: 1, maddeler: [madde(1, { kritiklik: 2 }), madde(4)] });
    await o().sahip.sorgu('UPDATE proses_on_rota_maddesi SET kritiklik = 37 WHERE on_rota_id = $1 AND madde_no = 4', [id]);
    await tamam('proses', 'POST', yol, { surum: 2, maddeler: [madde(1, { kritiklik: 3 }), madde(4, { kritiklik: 37, tur: 'Ölçü' })] });
    assert.deepEqual((await maddeler(id)).maddeler.map((x) => [x.maddeNo, x.kritiklik, x.tur]), [[1, 3, null], [4, 37, 'Ölçü']], 'eski değer aynen kalır');
    const degisen = await istek('proses', 'POST', yol, { surum: 3, maddeler: [madde(1, { kritiklik: 3 }), madde(4, { kritiklik: 50 })] });
    assert.equal(degisen.durum, 400, 'eski değer değişince yeni kurala uyar');
    assert.match(JSON.stringify(degisen.govde), /Madde 4: kritiklik/);
    assert.deepEqual((await maddeler(id)).maddeler.map((x) => x.kritiklik), [3, 37], 'reddedilen yazım listeyi bozmaz');
  });

  test('durum: onaylı ön rotanın maddesi değişince taslağa döner; rotaya aktarılmış ön rotanın maddesi yazılmaz', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(id)}/onayla`, { surum: 1 });
    const s = await tamam<{ surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(id)}/maddeler/kaydet`, { surum: 2, maddeler: [madde(1)] });
    assert.deepEqual([(await maddeler(id)).durum, s.surum], ['taslak', 3]);
    await o().sahip.sorgu(
      "UPDATE proses_on_rota SET durum = 'aktarildi', onaylayan_kisi_id = $2, onay = now() WHERE id = $1", [id, yoneticiId]);
    const red = await istek('proses', 'POST', `/proses/on-rotalar/${String(id)}/maddeler/kaydet`, { surum: 3, maddeler: [] });
    assert.equal(red.durum, 400);
    assert.deepEqual((await maddeler(id)).maddeler.map((x) => x.maddeNo), [1]);
  });
});
