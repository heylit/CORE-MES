import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onayKarari, malKabulAlaniCiz } from '../../test-ortak.ts';

// 4445 D6 (KURGU T19, R1): onaya giden sayım farkı stok.sayim-onayla taşıyanlara sayan başına tek görevdir; sayanın bekleyen farkı
// kalmayınca kapanır. Toplu onayda sayana tek bildirim ve tek e-posta gider. Red nedeni girmez. Bildirim yazılamazsa sayım ve onay
// yine biter. Depo mal kabul eder, ayrı rollü kişi sayar, müdür (göçle gelen rol) onaylar. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const BEKLIYOR = 'stok.sayim-farki-onay-bekliyor';
const ONAYLANDI = 'stok.sayim-farki-onaylandi';
const REDDEDILDI = 'stok.sayim-farki-reddedildi';
const NEDEN = 'ORN gizli neden 4445';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('stok (gerçek PostgreSQL): sayım farkı onay bildirimi (4445)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kim = (ad: string): number => kisiler.get(ad)!;

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(ad) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde; };
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kim('yonetici'), y, rol!.id);
      const yonetici = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAl(db, kim('yonetici'), y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let kartSira = 0;
  async function kart(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ORN-SB-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'ORN-SB-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-sb-${kartSira}`, kartSira, JSON.stringify({ id: `orn-sb-${kartSira}`, com: { ad: `Deneme sarf ${kartSira}` } }), kim('yonetici')]))!.no;
  }
  // Mal kabul edilir ve eşiği aşan farkla sayılır: fark onaya gider. Dönen fark kimliği ve sürümüdür.
  async function onayaGiden(sayan = 'sayici'): Promise<{ id: number; surum: number }> {
    const k = await kart();
    await tamam(istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k, miktar: '12' }] }));
    const p = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [k]))!.id;
    const konumId = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const s = await tamam(istek<{ onayaGiden: number }>(sayan, 'POST', '/stok/sayim', { konumId, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '5' }] }));
    assert.equal(s.onayaGiden, 1);
    const f = (await tamam(istek<SayimFarklariCevabi>('mudur', 'GET', '/stok/sayim-farklari'))).farklar.find((x) => x.malzemeId === k && x.durum === 'bekliyor')!;
    return { id: f.id, surum: f.surum };
  }

  type Satir = { kisiId: number; baslik: string; metin: string | null; yapildi: boolean };
  const bildirimler = (tur: string, sayan = 'sayici') => o().sahip.sorgu<Satir>(
    `SELECT kisi_id AS "kisiId", baslik, metin, yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi
      WHERE NOT kendi_gonderdi AND tur = $1 AND tekil_anahtar LIKE $1 || ':sayan-' || $2 || '%' ORDER BY kisi_id, id`, [tur, String(kim(sayan))]);
  const kuyruk = (tur: string) => o().sahip.sorgu<{ kisiId: number; baslik: string }>(
    'SELECT kisi_id AS "kisiId", baslik FROM bildirim_eposta_kuyrugu WHERE tur = $1 ORDER BY id', [tur]);
  const sifirla = async () => {
    await o().sahip.sorgu("DELETE FROM bildirim_kaydi WHERE tur LIKE 'stok.sayim-farki-%'");
    await o().sahip.sorgu("DELETE FROM bildirim_eposta_kuyrugu WHERE tur LIKE 'stok.sayim-farki-%'");
  };

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
    });
    ortam = await testVeritabaniKur('stok_sayim_onay_bildirimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    // Depo rolü Arkon operatörüdür, e-posta almaz (BIL-2); sayan ayrı rolle e-postalı kişidir.
    await ortam.sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_sayici', 'Deneme sayıcı')");
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, unnest(ARRAY['sayfa.stok', 'stok.sayim']) FROM rol WHERE kod = 'orn_sayici'");
    for (const [ad, rol] of [['depo', 'depo'], ['sayici', 'orn_sayici'], ['mudur', 'mudur'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', to_jsonb('kurum-ici'::text), $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kim('yonetici')]);
    await ortam.sahip.sorgu('INSERT INTO bildirim_olay_acik (tur, acik) SELECT unnest($1::text[]), true ON CONFLICT (tur) DO UPDATE SET acik = true', [[BEKLIYOR, ONAYLANDI, REDDEDILDI]]);
    await ortam.sahip.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = 1 WHERE kod = 'ANA'");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('T19, T6, T7: iki sayım sayan başına tek görev; tek tek onayda görev son farka kadar açık; toplu onayda sayana tek sonuç ve tek e-posta', async () => {
    await sifirla();
    const a = await onayaGiden();
    const b = await onayaGiden();
    const gorev = await bildirimler(BEKLIYOR);
    const alanlar = gorev.map((g) => g.kisiId);
    assert.ok(alanlar.includes(kim('mudur')) && alanlar.includes(kim('yonetici')), 'onaylayabilenler alır');
    assert.equal(alanlar.includes(kim('sayici')) || alanlar.includes(kim('operator')), false, 'sayan ve onaylayamayan almaz');
    assert.equal(new Set(alanlar).size, alanlar.length, 'ikinci sayım açık görevi tazeler, ikinci satır açmaz');
    assert.ok(gorev.every((g) => g.metin === '2 fark onay bekliyor' && !g.baslik.includes('ORN')));

    const c = await onayaGiden();
    await tamam(istek('mudur', 'POST', `/stok/sayim-farklari/${a.id}/onayla`, { surum: a.surum }));
    assert.ok((await bildirimler(BEKLIYOR)).some((g) => !g.yapildi), 'bekleyen fark kalınca görev açık kalır');
    assert.equal((await bildirimler(ONAYLANDI)).length, 1);

    await tamam(istek('mudur', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: [b, c] }));
    assert.ok((await bildirimler(BEKLIYOR)).every((g) => g.yapildi), 'son fark karara bağlanınca görev herkeste kapanır');
    assert.deepEqual(await onayKarari(o().sahip, BEKLIYOR, `sayan-${String(kim('sayici'))}`), ['kapandi', kim('mudur'), null], 'farkların kararı ayrı olabilir: yalnız son karar veren (4455)');
    const sonuc = await bildirimler(ONAYLANDI);
    assert.deepEqual(sonuc.map((x) => [x.kisiId, x.metin]), [[kim('sayici'), '1 fark'], [kim('sayici'), '2 fark']], 'toplu onay sayana tek bildirim');
    assert.equal((await kuyruk(ONAYLANDI)).filter((x) => x.kisiId === kim('sayici')).length, 2, 'tek onay ve toplu onay: iki e-posta, toplu için tek');
    assert.equal((await kuyruk(ONAYLANDI)).some((x) => x.kisiId === kim('mudur')), false, 'onaylayan almaz');
  });

  test('T6: onaylayabilen sayan (müdür) kendi farkı için görev almaz; öteki onaylayan alır', async () => {
    await sifirla();
    await onayaGiden('mudur');
    const alanlar = (await bildirimler(BEKLIYOR, 'mudur')).map((g) => g.kisiId);
    assert.ok(alanlar.includes(kim('yonetici')), 'öteki onaylayan alır');
    assert.equal(alanlar.includes(kim('mudur')), false, 'sayan, onaylayabilse de almaz');
  });

  test('T8: red sonucu sayana gider, neden girmez; onaylayamayan karar veremez', async () => {
    await sifirla();
    const f = await onayaGiden();
    assert.equal((await istek('operator', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: NEDEN })).durum, 403);
    assert.ok((await bildirimler(BEKLIYOR)).every((g) => !g.yapildi));
    await tamam(istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: NEDEN }));
    assert.ok((await bildirimler(BEKLIYOR)).every((g) => g.yapildi));
    const red = await bildirimler(REDDEDILDI);
    assert.deepEqual(red.map((x) => x.kisiId), [kim('sayici')]);
    assert.ok(red.every((x) => !`${x.baslik} ${x.metin ?? ''}`.includes('gizli')));
    assert.ok((await kuyruk(REDDEDILDI)).every((x) => !x.baslik.includes('gizli')));
  });

  test('R1: bildirim yazılamazsa sayım onaya gider ve onay yine biter', async () => {
    await sifirla();
    await o().sahip.sorgu(`CREATE OR REPLACE FUNCTION test_bildirim_bozuk() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN bozuk bildirim'; END $$`);
    await o().sahip.sorgu(`CREATE TRIGGER test_bildirim_bozuk BEFORE INSERT ON bildirim_kaydi FOR EACH ROW WHEN (NEW.tur LIKE 'stok.sayim-farki-%') EXECUTE FUNCTION test_bildirim_bozuk()`);
    try {
      const f = await onayaGiden();
      assert.equal((await bildirimler(BEKLIYOR)).length, 0);
      await tamam(istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum }));
      assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM stok_sayim_farki WHERE id = $1', [f.id]))?.durum, 'onaylandi');
    } finally {
      await o().sahip.sorgu('DROP TRIGGER test_bildirim_bozuk ON bildirim_kaydi');
      await o().sahip.sorgu('DROP FUNCTION test_bildirim_bozuk()');
    }
  });
});
