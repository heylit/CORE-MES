import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { eskiSurumMu, type HataGovdesi } from '#paylasilan/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kesmeDegerleriCevabi, kesmeDegeriYazmaCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

describe('proses: kesme değerleri (4409; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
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
  const liste = async (kim: string) => {
    const c = await app.inject({ method: 'GET', url: '/api/proses/kesme-degerleri', headers: { cookie: cerez[kim] ?? '' } });
    return { durum: c.statusCode, govde: c.json() as unknown };
  };
  const yaz = async (kim: string, yol: string, govde: unknown, kimlik = randomUUID()) => {
    const c = await app.inject({
      method: 'POST', url: `/api/proses/kesme-degerleri${yol}`, headers: { cookie: cerez[kim] ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde as object,
    });
    return { durum: c.statusCode, govde: c.json() as unknown };
  };
  const matkap = (x: Record<string, unknown> = {}) => ({
    malzemeGrubu: 'P', takimSinifi: 'matkap', capAlt: 5, capUst: 10, takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 80, ilerleme: 0.15, kaynak: 'ORN atölye denemesi', ...x,
  });
  const uc = (x: Record<string, unknown> = {}) => matkap({ takimSinifi: 'kesici-uc', capAlt: null, capUst: null, ...x });
  const degerler = async () => kesmeDegerleriCevabi.parse((await liste('proses')).govde).degerler;
  const temizle = () => o().sahip.sorgu('DELETE FROM proses_kesme_degeri');
  const ekle = async (g: unknown) => {
    const c = await yaz('proses', '/ekle', g);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return kesmeDegeriYazmaCevabi.parse(c.govde);
  };

  before(async () => {
    ortam = await testVeritabaniKur('proses_kesme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await kisi('kalite', 'kalite');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: tablo boş gelir; okuyan yazamaz, proses.oku olmayan göremez, oturumsuz 401', async () => {
    assert.deepEqual(await degerler(), []);
    assert.equal((await liste('kalite')).durum, 200);
    assert.equal((await liste('operator')).durum, 403);
    assert.equal((await liste('yok')).durum, 401);
    assert.equal((await yaz('kalite', '/ekle', matkap())).durum, 403);
    assert.equal((await yaz('yok', '/ekle', matkap())).durum, 401);
    const { id } = await ekle(matkap());
    assert.equal((await yaz('kalite', `/${String(id)}/kaydet`, { ...matkap(), surum: 1, aktif: false })).durum, 403);
  });

  test('ekle ve kaydet: değerler hanesiyle döner, kişi sunucudan; eski sürüm 409, olmayan satır 404', async () => {
    await temizle();
    const { id } = await ekle(matkap({ capAlt: 5.125, vc: 82.5, ilerleme: 0.0125, guncelleyenKisiId: yoneticiId }));
    const [d] = await degerler();
    assert.deepEqual([d?.capAlt, d?.capUst, d?.vc, d?.ilerleme, d?.surum, d?.aktif, d?.guncelleyen], [5.125, 10, 82.5, 0.0125, 1, true, 'Deneme proses']);
    const k = await yaz('proses', `/${String(id)}/kaydet`, { ...matkap({ vc: 90 }), surum: 1, aktif: false });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual((await degerler()).map((x) => [x.vc, x.aktif, x.surum]), [[90, false, 2]]);
    const eski = await yaz('proses', `/${String(id)}/kaydet`, { ...matkap(), surum: 1, aktif: true });
    assert.equal(eski.durum, 409);
    assert.equal(eskiSurumMu(eski.govde as HataGovdesi), true);
    assert.equal((await yaz('proses', '/2147483000/kaydet', { ...matkap(), surum: 1, aktif: true })).durum, 404);
  });

  test('T20 denetim: sınır dışı, eksik ya da fazla alan 400 ve alanı; satır yazılmaz', async () => {
    await temizle();
    for (const [g, alan] of [
      [matkap({ capAlt: 10, capUst: 5 }), 'capUst'], [matkap({ capAlt: null }), 'capAlt'], [matkap({ capUst: null }), 'capUst'], [matkap({ capAlt: 0 }), 'capAlt'],
      [matkap({ capAlt: 5.0001 }), 'capAlt'], [uc({ capAlt: 5 }), 'capAlt'], [uc({ capUst: 5 }), 'capUst'], [matkap({ vc: 0 }), 'vc'], [matkap({ vc: 5001 }), 'vc'],
      [matkap({ vc: 80.25 }), 'vc'], [matkap({ ilerleme: -1 }), 'ilerleme'], [matkap({ ilerleme: 10.01 }), 'ilerleme'], [matkap({ kaynak: '   ' }), 'kaynak'],
      [matkap({ kaynak: 'x'.repeat(121) }), 'kaynak'], [matkap({ takimMalzemesi: 'celik' }), 'takimMalzemesi'], [matkap({ takimSinifi: 'tutucu' }), 'takimSinifi'],
      [matkap({ malzemeGrubu: 'X' }), 'malzemeGrubu'],
    ] as const) {
      const c = await yaz('proses', '/ekle', g);
      assert.equal(c.durum, 400, JSON.stringify(g));
      assert.equal((c.govde as HataGovdesi).alan, alan, JSON.stringify(c.govde));
    }
    assert.deepEqual(await degerler(), []);
    await ekle(matkap({ vc: 5000, ilerleme: 10, capAlt: 8, capUst: 8 }));
  });

  test('T20 göç: aynı sınırlar veritabanında da var', async () => {
    await temizle();
    const satir = (x: Record<string, unknown> = {}) => {
      const d = { malzeme: 'P', sinif: 'matkap', alt: 5, ust: 10, tm: 'hss', isleme: 'kaba', vc: 20, f: 0.1, kaynak: 'ORN deneme', ...x };
      return o().sahip.sorgu(
        `INSERT INTO proses_kesme_degeri (malzeme_grubu, takim_sinifi, cap_alt, cap_ust, takim_malzemesi, isleme, vc, ilerleme, kaynak, olusturan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`, [d.malzeme, d.sinif, d.alt, d.ust, d.tm, d.isleme, d.vc, d.f, d.kaynak, yoneticiId]);
    };
    for (const [x, kisit] of [
      [{ alt: 11 }, 'cap'], [{ alt: null }, 'cap'], [{ ust: null }, 'cap'], [{ alt: 0 }, 'cap'], [{ sinif: 'kesici-uc' }, 'cap'], [{ sinif: 'tutucu' }, 'sinif'],
      [{ vc: 0 }, 'vc'], [{ vc: 5001 }, 'vc'], [{ f: 0 }, 'ilerleme'], [{ f: 10.01 }, 'ilerleme'], [{ kaynak: '  a ' }, 'kaynak'], [{ tm: 'celik' }, 'takim_malzemesi'],
      [{ malzeme: 'X' }, 'malzeme'], [{ isleme: 'orta' }, 'isleme'],
    ] as const) {
      await assert.rejects(() => satir(x), (h: { constraint?: string }) => { assert.equal(h.constraint, `proses_kesme_degeri_${kisit}`, JSON.stringify(x)); return true; });
    }
    await satir();
    await satir({ sinif: 'kesici-uc', alt: null, ust: null });
  });

  test('T19 tekillik: aynı kapsam 409 (çapsız kesici uçta da); pasif satır engel değil, aktifleşirken yine 409', async () => {
    await temizle();
    await ekle(uc());
    const c = await yaz('proses', '/ekle', uc({ vc: 200, kaynak: 'ORN katalog' }));
    assert.equal(c.durum, 409);
    assert.match((c.govde as HataGovdesi).mesaj, /aktif bir satır var/);
    assert.equal((c.govde as HataGovdesi).alan, undefined, 'çakışma tek alanın değil satırın hatasıdır');
    await ekle(uc({ isleme: 'finis' }));
    await ekle(uc({ takimMalzemesi: 'cbn' }));
    const ilk = await ekle(matkap());
    await ekle(matkap({ capAlt: 10.001, capUst: 12 }));
    assert.equal((await yaz('proses', `/${String(ilk.id)}/kaydet`, { ...matkap(), surum: 1, aktif: false })).durum, 200);
    await ekle(matkap({ vc: 95 }));
    assert.equal((await yaz('proses', `/${String(ilk.id)}/kaydet`, { ...matkap(), surum: 2, aktif: true })).durum, 409);
    assert.equal((await degerler()).filter((x) => x.takimSinifi === 'matkap' && x.capAlt === 5 && x.aktif).length, 1);
  });

  test('4967: kesişen aktif aralık reddedilir, ileti kesişen satırı yazar; pasife alma serbest, aktifleştirme denetlenir', async () => {
    await temizle();
    const ilk = await ekle(matkap({ vc: 82.5 }));
    const red = await yaz('proses', '/ekle', matkap({ capAlt: 10, capUst: 12 }));
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match((red.govde as HataGovdesi).mesaj, /5-10 mm satırıyla \(Vc 82,5 m\/dk\)/);
    assert.equal((red.govde as HataGovdesi).alan, 'capAlt');
    assert.equal(((await yaz('proses', '/ekle', matkap({ capAlt: 2, capUst: 5 }))).govde as HataGovdesi).alan, 'capUst');
    assert.equal((await degerler()).length, 1);
    assert.equal((await yaz('proses', `/${String(ilk.id)}/kaydet`, { ...matkap(), surum: 1, aktif: false })).durum, 200);
    const ikinci = await ekle(matkap({ capAlt: 8, capUst: 12 }));
    assert.equal((await yaz('proses', `/${String(ilk.id)}/kaydet`, { ...matkap(), surum: 2, aktif: true })).durum, 400);
    assert.equal((await yaz('proses', `/${String(ikinci.id)}/kaydet`, { ...matkap({ capAlt: 10.5, capUst: 12 }), surum: 1, aktif: true })).durum, 200);
    assert.equal((await yaz('proses', `/${String(ilk.id)}/kaydet`, { ...matkap(), surum: 2, aktif: true })).durum, 200);
  });

  test('4967: denetimden önce kesişmiş satırda hız düzeltilir; aralığa dokunan ya da yeniden açan kayıt reddedilir', async () => {
    await temizle();
    const ilk = await ekle(matkap());
    const eski = await ekle(matkap({ capAlt: 20, capUst: 22 }));
    await ortam!.sahip.sorgu('UPDATE proses_kesme_degeri SET cap_alt = 10, cap_ust = 12 WHERE id = $1', [eski.id]);
    const kaydet = (surum: number, ek: Record<string, unknown>) => yaz('proses', `/${String(eski.id)}/kaydet`, { ...matkap({ capAlt: 10, capUst: 12 }), aktif: true, surum, ...ek });
    assert.equal((await kaydet(1, { vc: 95 })).durum, 200);
    assert.equal((await kaydet(2, { capUst: 13 })).durum, 400);
    assert.equal((await kaydet(2, { aktif: false })).durum, 200);
    assert.equal((await kaydet(3, {})).durum, 400);
    assert.deepEqual((await degerler()).filter((x) => x.id !== ilk.id).map((x) => [x.capAlt, x.capUst, x.vc]), [[10, 12, matkap().vc]]);
  });

  test('4967: henüz bitmemiş bir yazma kesişen aralığı bekletir; bitince kesişen reddedilir', async () => {
    await temizle();
    let bekleyen: ReturnType<typeof yaz> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu(`INSERT INTO proses_kesme_degeri (malzeme_grubu, takim_sinifi, cap_alt, cap_ust, takim_malzemesi, isleme, vc, ilerleme, kaynak, olusturan_kisi_id, guncelleyen_kisi_id)
        VALUES ('P', 'matkap', 5, 10, 'karbur', 'ayrimsiz', 80, 0.15, 'ORN ilk yazan', $1, $1)`, [yoneticiId]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      let bitti = false;
      bekleyen = yaz('proses', '/ekle', matkap({ capAlt: 8, capUst: 12 }));
      void bekleyen.finally(() => { bitti = true; });
      const bekliyor = async () => (await o().sahip.tek<{ n: number }>(
        'SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0;
      while (!bitti && !await bekliyor()) await setTimeout(10);
    });
    assert.equal((await bekleyen!).durum, 400);
    assert.equal((await degerler()).length, 1);
  });

  test('T19 eşzamanlı iki ekle tek satır yazar; aynı istek kimliği ikinci satır açmaz', async () => {
    await temizle();
    const iki = await Promise.all([yaz('proses', '/ekle', matkap()), yaz('proses', '/ekle', matkap({ vc: 95 }))]);
    assert.deepEqual(iki.map((x) => x.durum).sort(), [200, 409]);
    const kimlik = randomUUID();
    const a = await yaz('proses', '/ekle', uc(), kimlik), b = await yaz('proses', '/ekle', uc(), kimlik);
    assert.deepEqual([a.durum, b.durum, b.govde], [200, 200, a.govde]);
    assert.equal((await degerler()).length, 2);
  });
});
