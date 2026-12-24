import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onayKarari } from '../../test-ortak.ts';

// 4445 D3: rota revizyonunun onay bildirimi. Bekliyor onaylayabilenlere görevdir (gönderen hariç), onay ya da geri göndermeyle herkeste
// kapanır; sonuç gönderene gider, onaylayan almaz; onayla birlikte ya da sonra yürürlüğe alma ikinci sonuç yazmaz. Geri gönderme nedeni
// bildirime ve e-postaya girmez. Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
const BEKLIYOR = 'rota.revizyon-onay-bekliyor';
const ONAYLANDI = 'rota.revizyon-onaylandi';
const GERI = 'rota.revizyon-geri-gonderildi';
const NEDEN = 'ORN gizli neden 4445';
const YAZAN_ISLEMLERI = ['sayfa.rota', 'rota.taslak-ac', 'rota.revizyon-yaz', 'rota.onaya-gonder'];

describe('rota (gerçek PostgreSQL): revizyon onay bildirimi (4445)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let makine = 0;
  let tipId = 0;
  let hammadde = 0;
  let sayac = 0;
  const c = { yonetici: '', yazan: '', onayci1: '', onayci2: '', okur: '' };
  const k = { yazan: 0, onayci1: 0, onayci2: 0, okur: 0 };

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
  async function kisi(ad: string, islemler: readonly string[]): Promise<number> {
    const rol = await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol!.id, [...islemler]]);
    return o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const x = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of x.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
  }

  const mamul = async (): Promise<number> => kart('mamul');
  async function kart(tur: 'mamul' | 'hammadde'): Promise<number> {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornob-${sayac}`, tur, sayac, JSON.stringify({ id: `ornob-${sayac}`, com: { ad: 'Deneme malzeme' } }), yoneticiId]))!.no;
  }
  const adim = (): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  // Taslak açılır, kaydedilir ve gönderilir; dönen sürüm sıradaki komutundur.
  async function gonder(cerez: string): Promise<{ id: number; surum: number }> {
    const urun = await mamul();
    const { id } = await tamam<KomutCevabi>(cerez, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const kayit = await tamam<KomutCevabi>(cerez, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: [adim()] });
    const g = await tamam<KomutCevabi>(cerez, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: kayit.surum });
    return { id, surum: g.surum };
  }
  const komut = async (cerez: string, id: number, ad: string, surum: number, govde: Record<string, unknown> = {}): Promise<number> =>
    (await tamam<KomutCevabi>(cerez, 'POST', `/rota/revizyonlar/${id}/${ad}`, { surum, ...govde })).surum;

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
    ortam = await testVeritabaniKur('rota_onay_bildirimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    k.yazan = await kisi('ornyazan', YAZAN_ISLEMLERI);
    k.onayci1 = await kisi('ornonay1', ['sayfa.rota', 'rota.onayla']);
    k.onayci2 = await kisi('ornonay2', ['sayfa.rota', 'rota.onayla']);
    k.okur = await kisi('ornokur', ['sayfa.rota']);
    c.yazan = await giris('ornyazan');
    c.onayci1 = await giris('ornonay1');
    c.onayci2 = await giris('ornonay2');
    c.okur = await giris('ornokur');
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', to_jsonb('kurum-ici'::text), $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ORN-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ORN-I', ad: 'Deneme istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'ORN-M', ad: 'Deneme makine', istasyonId: istasyon })).id;
    const tipler = (await tamam<SeceneklerCevabi>(c.yonetici, 'GET', '/rota/secenekler')).operasyonTipleri;
    tipId = (tipler.find((t) => t.kod === 'TRN') ?? tipler[0])!.id;
    hammadde = await kart('hammadde');
    await olay(true);
  });
  after(async () => { await ortam?.kaldir(); });

  test('T6, T8, T7, T11: gönderilen revizyon onaylayabilenlere görev ve e-posta; geri gönderme nedeni girmez; yeniden gönderilip onaylanınca tek sonuç', async () => {
    const r = await gonder(c.yazan);
    const bekleyen = await bildirimler(BEKLIYOR, r.id);
    const alanlar = new Set(bekleyen.map((b) => b.kisiId));
    for (const x of [k.onayci1, k.onayci2, yoneticiId]) assert.ok(alanlar.has(x), `alıcı yok: ${String(x)}`);
    assert.equal(alanlar.has(k.yazan), false, 'gönderen kendi revizyonu için görev almaz');
    assert.equal(alanlar.has(k.okur), false, 'onaylayamayan almaz');
    assert.ok(bekleyen.every((b) => b.baslik === 'Onay bekleyen rota revizyonu' && !b.yapildi && (b.metin ?? '').includes('Rev A')));
    const e = await kuyruk(BEKLIYOR);
    assert.ok(e.length >= 3 && e.every((x) => x.kayitNo === null && !x.baslik.includes('ORN')), 'e-posta kuyruğu: stok kodu kayıt no olmaz');

    // T11: onaylayamayan onaylayamaz; bildirim değişmez.
    assert.equal((await istek(c.okur, 'POST', `/rota/revizyonlar/${r.id}/onayla`, { surum: r.surum, yururlugeAl: false })).statusCode, 403);
    assert.equal((await bildirimler(ONAYLANDI, r.id)).length, 0);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => !b.yapildi));

    const geriSurum = await komut(c.onayci1, r.id, 'geri-gonder', r.surum, { neden: NEDEN });
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi), 'karar verilince bekliyor herkeste kapanır');
    assert.deepEqual(await onayKarari(o().sahip, BEKLIYOR, r.id), ['reddedildi', k.onayci1, null]);
    const geri = await bildirimler(GERI, r.id);
    assert.deepEqual(geri.map((b) => b.kisiId), [k.yazan]);
    assert.ok(geri.every((b) => !(b.metin ?? '').includes(NEDEN) && !b.baslik.includes(NEDEN)));
    assert.ok((await kuyruk(GERI)).every((x) => !(x.kayitNo ?? '').includes('gizli') && !x.baslik.includes(NEDEN)));

    const ikinci = await komut(c.yazan, r.id, 'onaya-gonder', geriSurum);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).filter((b) => !b.yapildi).length >= 3, 'ikinci gönderimde görev yeniden açılır');
    await komut(c.onayci2, r.id, 'onayla', ikinci, { yururlugeAl: true });
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi));
    assert.deepEqual(await onayKarari(o().sahip, BEKLIYOR, r.id), ['onaylandi', k.onayci2, null]);
    assert.deepEqual((await bildirimler(ONAYLANDI, r.id)).map((b) => b.kisiId), [k.yazan], 'tek onaylandı, yalnız gönderene; onaylayan almaz');
  });

  test('T16: onay ve sonradan yürürlüğe alma tek "onaylandı" yazar', async () => {
    const r = await gonder(c.yazan);
    const onayli = await komut(c.onayci1, r.id, 'onayla', r.surum, { yururlugeAl: false });
    await komut(c.onayci1, r.id, 'yururluge-al', onayli);
    assert.deepEqual((await bildirimler(ONAYLANDI, r.id)).map((b) => b.kisiId), [k.yazan]);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi));
  });

  test('T8: aynı revizyon iki kez geri gönderilirse okunmamış ilk sonuç ikinciyi yutmaz; gönderene iki ayrı satır', async () => {
    const r = await gonder(c.yazan);
    const g1 = await komut(c.onayci1, r.id, 'geri-gonder', r.surum, { neden: NEDEN });
    const s2 = await komut(c.yazan, r.id, 'onaya-gonder', g1);
    await komut(c.onayci1, r.id, 'geri-gonder', s2, { neden: NEDEN });
    assert.deepEqual((await bildirimler(GERI, r.id)).map((b) => b.kisiId), [k.yazan, k.yazan]);
  });

  test('T6, T10: onaylayabilen gönderen görev almaz; dört göz kapalıyken kendi revizyonunu onaylayan kendine sonuç almaz', async () => {
    const r = await gonder(c.yonetici);
    const gorev = await bildirimler(BEKLIYOR, r.id);
    assert.ok(gorev.some((b) => b.kisiId === k.onayci1), 'öteki onaylayanlar alır');
    assert.equal(gorev.some((b) => b.kisiId === yoneticiId), false, 'rota.onayla taşıyan gönderen kendi revizyonu için görev almaz');
    await komut(c.yonetici, r.id, 'onayla', r.surum, { yururlugeAl: false });
    assert.equal((await bildirimler(ONAYLANDI, r.id)).length, 0);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).every((b) => b.yapildi));
  });

  test('T12, T13: olay kapalıyken görev Gelenler\'e yazılır, sonuç yalnız gönderene düşer (5046), e-posta yok; posta sunucusu yoksa e-posta kuyruğu yok', async () => {
    await olay(false);
    await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    const r = await gonder(c.yazan);
    assert.ok((await bildirimler(BEKLIYOR, r.id)).length >= 3);
    const geriSurum = await komut(c.onayci1, r.id, 'geri-gonder', r.surum, { neden: NEDEN });
    assert.deepEqual((await bildirimler(GERI, r.id)).map((b) => b.kisiId), [k.yazan]);
    assert.deepEqual([(await kuyruk(BEKLIYOR)).length, (await kuyruk(GERI)).length], [0, 0]);

    await olay(true);
    delete process.env['TMIV2_POSTA_SUNUCUSU'];
    try {
      await komut(c.yazan, r.id, 'onaya-gonder', geriSurum);
      assert.ok((await bildirimler(BEKLIYOR, r.id)).some((x) => !x.yapildi));
      assert.equal((await kuyruk(BEKLIYOR)).length, 0);
    } finally {
      process.env['TMIV2_POSTA_SUNUCUSU'] = '127.0.0.1:2525';
    }
  });
});
