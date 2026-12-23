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
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onayKarari } from '../../test-ortak.ts';

// 4445 D4: form kaydının onay bildirimi. Bekliyor, şablonun onaylayan rolünde OLAN ve formlar.onayla işlemini TAŞIYANA gider (T17);
// liste boşsa işlemi taşıyan herkese. Hazırlayan almaz. Onay ya da geri göndermeyle herkeste kapanır; sonuç hazırlayana gider. Başlıkta
// form numarası e-postada kayıt no olur; geri gönderme nedeni girmez. Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
const BEKLIYOR = 'formlar.kayit-onay-bekliyor';
const ONAYLANDI = 'formlar.kayit-onaylandi';
const GERI = 'formlar.kayit-geri-gonderildi';
const NEDEN = 'ORN gizli neden 4445';
const ICERIK = { ogeler: [{ anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' }] };

describe('formlar (gerçek PostgreSQL): kayıt onay bildirimi (4445)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let kategoriId = 0;
  const c = { yonetici: '', hazirlayan: '', onayci: '', islemsiz: '', disarida: '' };
  const k = { hazirlayan: 0, onayci: 0, islemsiz: 0, disarida: 0 };
  const rol = { onayci: 0, islemsiz: 0 };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(cerez, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) } });
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, islemler: readonly string[]): Promise<{ id: number; rolId: number }> {
    const r = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]))!;
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [r.id, [...islemler]]);
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const x = await rolAta(db, yoneticiId, yeni, r.id);
      for (const eski of x.roller) if (eski.id !== r.id) await rolAl(db, yoneticiId, yeni, eski.id);
      return yeni;
    });
    return { id, rolId: r.id };
  }
  let sablonSayaci = 0;
  async function yayinda(onaylayanRoller: number[]): Promise<number> {
    sablonSayaci += 1;
    const bilgi = { kod: `ORN-FR-9${String(sablonSayaci)}`, ad: 'ORN-Deneme Formu', kategoriId, yon: 'dikey', dolduranRoller: [], onaylayanRoller };
    const e = await tamam<{ id: number; surum: number }>(c.yonetici, 'POST', '/formlar/tasarim/ekle', { bilgi });
    const kayit = await tamam<{ surum: number }>(c.yonetici, 'POST', `/formlar/tasarim/${e.id}/kaydet`, { bilgi, icerik: ICERIK, surum: e.surum });
    await tamam(c.yonetici, 'POST', `/formlar/tasarim/${e.id}/yayinla`, { revNo: '01', revTarihi: '2026-11-30', ozet: 'ORN-İlk yayın', surum: kayit.surum });
    return e.id;
  }
  // Hazırlayan kaydı açar ve onaya gönderir; dönen sürüm sıradaki komutundur.
  async function gonder(sablonId: number): Promise<{ id: number; no: string; surum: number }> {
    const a = await tamam<{ id: number; surum: number }>(c.hazirlayan, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {});
    const g = await tamam<{ no: string; surum: number }>(c.hazirlayan, 'POST', `/formlar/kayitlar/${a.id}/onaya-gonder`, { cevaplar: {}, surum: a.surum });
    return { id: a.id, no: g.no, surum: g.surum };
  }

  type Satir = { kisiId: number; baslik: string; metin: string | null; yapildi: boolean };
  const bildirimler = (tur: string, id: number) => o().sahip.sorgu<Satir>(
    `SELECT kisi_id AS "kisiId", baslik, metin, yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi
      WHERE NOT kendi_gonderdi AND tur = $1 AND (tekil_anahtar = $1 || ':' || $2 OR tekil_anahtar LIKE $1 || ':' || $2 || ':%') ORDER BY kisi_id, id`, [tur, String(id)]);
  const kuyruk = (tur: string) => o().sahip.sorgu<{ kisiId: number; kayitNo: string | null; baslik: string }>(
    'SELECT kisi_id AS "kisiId", kayit_no AS "kayitNo", baslik FROM bildirim_eposta_kuyrugu WHERE tur = $1 ORDER BY id', [tur]);
  const olay = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO bildirim_olay_acik (tur, acik) SELECT unnest($1::text[]), $2 ON CONFLICT (tur) DO UPDATE SET acik = EXCLUDED.acik`,
    [[BEKLIYOR, ONAYLANDI, GERI], acik]);

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
    });
    ortam = await testVeritabaniKur('formlar_onay_bildirimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    const h = await kisi('ornhazir', ['sayfa.formlar', 'formlar.oku', 'formlar.doldur']);
    const on = await kisi('ornonay', ['sayfa.formlar', 'formlar.oku', 'formlar.onayla']);
    const is = await kisi('ornislemsiz', ['sayfa.formlar', 'formlar.oku']);
    const di = await kisi('orndisarida', ['sayfa.formlar', 'formlar.oku', 'formlar.onayla']);
    Object.assign(k, { hazirlayan: h.id, onayci: on.id, islemsiz: is.id, disarida: di.id });
    Object.assign(rol, { onayci: on.rolId, islemsiz: is.rolId });
    Object.assign(c, { hazirlayan: await giris('ornhazir'), onayci: await giris('ornonay'), islemsiz: await giris('ornislemsiz'), disarida: await giris('orndisarida') });
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', to_jsonb('kurum-ici'::text), $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yoneticiId]);
    kategoriId = (await tamam<{ kategoriler: { id: number }[] }>(c.yonetici, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'KAL', ad: 'Kalite' })).kategoriler[0]!.id;
    await olay(true);
  });
  after(async () => { await app.close(); await ortam?.kaldir(); });

  test('T17, T6, T8, T7: onaylayan rolünde ve işlemi taşıyana görev; geri gönderme nedeni girmez; yeniden gönderilip onaylanınca tek sonuç', async () => {
    const r = await gonder(await yayinda([rol.onayci, rol.islemsiz]));
    const alanlar = new Set((await bildirimler(BEKLIYOR, r.id)).map((b) => b.kisiId));
    assert.ok(alanlar.has(k.onayci) && alanlar.has(yoneticiId), 'rolde ve işlemi olan ile yönetici alır');
    assert.equal(alanlar.has(k.islemsiz), false, 'rolde ama formlar.onayla yok: almaz');
    assert.equal(alanlar.has(k.disarida), false, 'işlemi var ama rolde değil: almaz');
    assert.equal(alanlar.has(k.hazirlayan), false, 'hazırlayan almaz');
    const e = await kuyruk(BEKLIYOR);
    assert.ok(e.length >= 2 && e.every((x) => x.kayitNo === r.no && !x.baslik.includes('Deneme Formu')), 'kayıt no form numarasıdır, şablon adı girmez');

    // Rol dışındaki onaylayana form kapalıdır, karar veremez; bildirim değişmez.
    assert.equal((await istek(c.disarida, 'POST', `/formlar/kayitlar/${r.id}/onayla`, { surum: r.surum })).statusCode, 404);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => !b.yapildi));

    const geri = await tamam<{ surum: number }>(c.onayci, 'POST', `/formlar/kayitlar/${r.id}/geri-gonder`, { surum: r.surum, neden: NEDEN });
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi), 'karar verilince bekliyor herkeste kapanır');
    assert.deepEqual(await onayKarari(o().sahip, BEKLIYOR, r.id), ['reddedildi', k.onayci, null]);
    const sonuc = await bildirimler(GERI, r.id);
    assert.deepEqual(sonuc.map((b) => b.kisiId), [k.hazirlayan]);
    assert.ok(sonuc.every((b) => !(b.metin ?? '').includes(NEDEN) && !b.baslik.includes(NEDEN)));
    assert.ok((await kuyruk(GERI)).every((x) => x.kayitNo === r.no && !x.baslik.includes(NEDEN)));

    const ikinci = await tamam<{ surum: number }>(c.hazirlayan, 'POST', `/formlar/kayitlar/${r.id}/onaya-gonder`, { cevaplar: {}, surum: geri.surum });
    assert.ok((await bildirimler(BEKLIYOR, r.id)).filter((b) => !b.yapildi).length >= 2, 'ikinci gönderimde görev yeniden açılır');
    await tamam(c.onayci, 'POST', `/formlar/kayitlar/${r.id}/onayla`, { surum: ikinci.surum });
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi));
    assert.deepEqual(await onayKarari(o().sahip, BEKLIYOR, r.id), ['onaylandi', k.onayci, null]);
    assert.deepEqual((await bildirimler(ONAYLANDI, r.id)).map((b) => b.kisiId), [k.hazirlayan], 'tek onaylandı, yalnız hazırlayana');
  });

  test('T8: aynı kayıt iki kez geri gönderilirse okunmamış ilk sonuç ikinciyi yutmaz; hazırlayana iki ayrı satır', async () => {
    const r = await gonder(await yayinda([rol.onayci]));
    const g1 = await tamam<{ surum: number }>(c.onayci, 'POST', `/formlar/kayitlar/${r.id}/geri-gonder`, { surum: r.surum, neden: NEDEN });
    const s2 = await tamam<{ surum: number }>(c.hazirlayan, 'POST', `/formlar/kayitlar/${r.id}/onaya-gonder`, { cevaplar: {}, surum: g1.surum });
    await tamam(c.onayci, 'POST', `/formlar/kayitlar/${r.id}/geri-gonder`, { surum: s2.surum, neden: NEDEN });
    assert.deepEqual((await bildirimler(GERI, r.id)).map((b) => b.kisiId), [k.hazirlayan, k.hazirlayan]);
  });

  test('T6: onaylayan rolünde ve formlar.onayla taşıyan hazırlayan kendi formu için görev almaz', async () => {
    const ikisi = await kisi('ornikisi', ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla']);
    const cerez = await giris('ornikisi');
    const sablon = await yayinda([rol.onayci, ikisi.rolId]);
    const a = await tamam<{ id: number; surum: number }>(cerez, 'POST', `/formlar/sablonlar/${sablon}/kayit-ac`, {});
    await tamam(cerez, 'POST', `/formlar/kayitlar/${a.id}/onaya-gonder`, { cevaplar: {}, surum: a.surum });
    const alanlar = (await bildirimler(BEKLIYOR, a.id)).map((b) => b.kisiId);
    assert.ok(alanlar.includes(k.onayci), 'öteki onaylayan alır');
    assert.equal(alanlar.includes(ikisi.id), false, 'hazırlayan, onaylayabilse de almaz');
  });

  test('T17: onaylayan rol listesi boşsa formlar.onayla taşıyan herkes alır', async () => {
    const r = await gonder(await yayinda([]));
    const alanlar = new Set((await bildirimler(BEKLIYOR, r.id)).map((b) => b.kisiId));
    for (const x of [k.onayci, k.disarida, yoneticiId]) assert.ok(alanlar.has(x), `alıcı yok: ${String(x)}`);
    assert.equal(alanlar.has(k.islemsiz) || alanlar.has(k.hazirlayan), false);
  });

  test('T12, T13: olay kapalıyken görev Gelenler\'e yazılır, sonuç yalnız gönderene düşer (5046), e-posta yok; posta sunucusu yoksa e-posta kuyruğu yok', async () => {
    const sablon = await yayinda([rol.onayci]);
    await olay(false);
    await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    const r = await gonder(sablon);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).length >= 2);
    const geri = await tamam<{ surum: number }>(c.onayci, 'POST', `/formlar/kayitlar/${r.id}/geri-gonder`, { surum: r.surum, neden: NEDEN });
    assert.deepEqual((await bildirimler(GERI, r.id)).map((b) => b.kisiId), [k.hazirlayan]);
    assert.deepEqual([(await kuyruk(BEKLIYOR)).length, (await kuyruk(GERI)).length], [0, 0]);

    await olay(true);
    delete process.env['TMIV2_POSTA_SUNUCUSU'];
    try {
      await tamam(c.hazirlayan, 'POST', `/formlar/kayitlar/${r.id}/onaya-gonder`, { cevaplar: {}, surum: geri.surum });
      assert.ok((await bildirimler(BEKLIYOR, r.id)).some((x) => !x.yapildi));
      assert.equal((await kuyruk(BEKLIYOR)).length, 0);
    } finally {
      process.env['TMIV2_POSTA_SUNUCUSU'] = '127.0.0.1:2525';
    }
  });
});
