import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { eslemeYaz } from './sorgular.ts';
import { ESLENMEDI, SUREN_IS_YOK, YAZMA_KAPALI } from './terminal-komut.ts';

// Kart 4289 D1: örnek makine terminali komut uçları (iskelet). Gerçek PostgreSQL; makine, cihaz ve emir adları uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const KOMUTLAR = ['sayim-onayla', 'fire', 'durdur', 'devam', 'bitir'] as const;
const GECERLI: Record<(typeof KOMUTLAR)[number], Record<string, unknown> | undefined> = {
  'sayim-onayla': { fark: 2 }, fire: { adet: 1, hurdaNedeniId: 1 }, durdur: { durusNedeniId: 1 }, devam: undefined, bitir: undefined,
};

describe('Örnek makine terminali komutları, iskelet (kart 4289 D1)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const giris = async (ad: string) => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
  };
  async function islemliKisi(ad: string, islemler: readonly string[]): Promise<void> {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]))!.id;
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const yoneticiRolu = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu);
    });
    await giris(ad);
  }
  const komut = (kim: string, cihaz: string, k: string, payload?: Record<string, unknown>) => app.inject({
    method: 'POST', url: `/api/tezgah-baglantisi/terminal/${cihaz}/${k}`,
    headers: { cookie: cerez.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(payload === undefined ? {} : { payload }),
  });
  const izler = async () => (await o().sahip.tek<{ n: string }>(
    `SELECT ((SELECT count(*) FROM uretim_sayimi) + (SELECT count(*) FROM uretim_kaydi) + (SELECT count(*) FROM uretim_emirleri_makine_kullanimi WHERE bitis IS NOT NULL))::text AS n`))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('tezterm');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await islemliKisi('operator4289', ['terminal.uret']);
    await islemliKisi('sayfaci4289', ['sayfa.tezgah-baglantisi']);
    const planlamaci = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('TZ.TRM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    const tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TZT-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-P-', 0) ON CONFLICT (onek) DO NOTHING");
    const urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-p-1', 'mamul', 'ORN-P-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-p-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    const revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TZTM', 'Deneme Merkezi') RETURNING id");
    const istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TZTI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    const makine = async (kod: string) => (await ortam!.sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'ORN tezgah', istasyonId]))!.id;
    const isli = await makine('ORN-M-1');
    const bos = await makine('ORN-M-2');
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: isli },
      ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    };
    const { uretimEmriId, isEmriIdleri: [i1] } = await ortam.vt.tx((db) => uretimEmriAc(db, planlamaci, {
      malzemeNo: urunNo, adet: 100, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim],
    }));
    await ortam.sahip.sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
       VALUES ($1, $2, $3, $4, $5, now() - interval '1 hour', NULL, NULL)`, [uretimEmriId, i1, istasyonId, isli, yoneticiId]);
    await ortam.vt.tx(async (db) => {
      await eslemeYaz(db, 'ORN-T01', { makineId: isli, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await eslemeYaz(db, 'ORN-T02', { makineId: bos, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await eslemeYaz(db, 'ORN-T03', { makineId: null, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
    });
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('gövde doğrulanır: sıfır ve eksi fark, nedensiz fire, nedensiz duruş 400', async () => {
    for (const [k, govde] of [
      ['sayim-onayla', { fark: 0 }], ['sayim-onayla', { fark: -3 }], ['sayim-onayla', {}], ['fire', { adet: 1 }], ['fire', { adet: 0, hurdaNedeniId: 1 }],
      ['durdur', {}], ['durdur', { durusNedeniId: 0 }],
    ] as const) {
      const c = await komut('yonetici', 'ORN-T01', k, govde);
      assert.equal(c.statusCode, 400, `${k} ${JSON.stringify(govde)}: ${c.body}`);
    }
  });

  test('D1 kayıt yazmaz: geçerli komut süren işe ulaşır, "henüz açılmadı" ile 409 döner, sayım ve olay sayısı değişmez', async () => {
    const once = await izler();
    for (const k of KOMUTLAR) {
      const c = await komut('operator4289', 'ORN-T01', k, GECERLI[k]);
      assert.equal(c.statusCode, 409, `${k}: ${c.body}`);
      assert.match(c.body, new RegExp(YAZMA_KAPALI));
    }
    assert.equal(await izler(), once);
  });

  test('yetki terminal.uret: yalnız sayfa işlemi olan 403, terminal işlemi olan sayfa işlemi olmadan da geçer', async () => {
    for (const k of KOMUTLAR) {
      const c = await komut('sayfaci4289', 'ORN-T01', k, GECERLI[k]);
      assert.equal(c.statusCode, 403, `${k}: ${c.body}`);
    }
  });

  test('eşlenmemiş tezgâh ve süren işi olmayan makine 409 ile nedenini söyler; bilinmeyen tezgâh 404', async () => {
    const eslenmemis = await komut('yonetici', 'ORN-T03', 'devam');
    assert.equal(eslenmemis.statusCode, 409, eslenmemis.body);
    assert.match(eslenmemis.body, /makineyle eşlenmedi/);
    const issiz = await komut('yonetici', 'ORN-T02', 'bitir');
    assert.equal(issiz.statusCode, 409, issiz.body);
    assert.match(issiz.body, /açılmış iş yok/);
    assert.equal((await komut('yonetici', 'ORN-YOK', 'devam')).statusCode, 404);
    assert.ok(ESLENMEDI.includes('eşlenmedi') && SUREN_IS_YOK.includes('iş yok'));
  });
});
