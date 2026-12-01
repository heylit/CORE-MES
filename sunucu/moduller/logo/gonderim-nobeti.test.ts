import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { gonderilemiyorMetni } from '#paylasilan/logo-baglanti-metni.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { gonderimNobetiIsi } from './gonderim-nobeti.ts';
import { GONDERILEMIYOR_ESIGI_MS, gonderilemiyorDurumu } from './kurallar.ts';
import { BEKLEME_NEDENLERI, hazirlik } from './servis.ts';
import * as s from './sorgular.ts';

// 4112: Logo'ya N gündür belge gönderilemiyor. Giden kutusu satırları testte doğrudan yazılır; Logo'ya istek yoktur. Veri uydurmadır.
const SAAT = 3_600_000;
const GUN = 24 * SAAT;
const SIMDI = new Date('2026-12-01T12:00:00Z');
const once = (ms: number): Date => new Date(SIMDI.getTime() - ms);

describe('4112: gönderim kesintisi kuralı', () => {
  const h = (o: Partial<{ sonUlasma: Date | null; sonTakilma: Date | null; ilkTakilma: Date | null; bekleyen: number }>) =>
    ({ sonUlasma: null, sonTakilma: null, ilkTakilma: null, bekleyen: 0, ...o });

  test('son ulaşmadan 8 gün sonra hâlâ takılan belge varsa 8 gün; bekleyen ve son ulaşma taşınır', () => {
    assert.deepEqual(gonderilemiyorDurumu(h({ sonUlasma: once(8 * GUN + SAAT), sonTakilma: once(SAAT), ilkTakilma: once(8 * GUN), bekleyen: 37 }), SIMDI),
      { gun: 8, sonUlasma: once(8 * GUN + SAAT).toISOString(), bekleyen: 37 });
  });

  test('(ret) bekleyen yoksa, ulaşma takılmadan yeniyse ya da 24 saat dolmadıysa uyarı yok', () => {
    assert.equal(gonderilemiyorDurumu(h({ sonUlasma: once(9 * GUN), sonTakilma: once(SAAT), bekleyen: 0 }), SIMDI), null);
    assert.equal(gonderilemiyorDurumu(h({ sonUlasma: once(2 * GUN), sonTakilma: once(3 * GUN), ilkTakilma: once(9 * GUN), bekleyen: 3 }), SIMDI), null);
    assert.equal(gonderilemiyorDurumu(h({ sonUlasma: once(GONDERILEMIYOR_ESIGI_MS - 60_000), sonTakilma: once(60_000), bekleyen: 3 }), SIMDI), null);
    assert.notEqual(gonderilemiyorDurumu(h({ sonUlasma: once(GONDERILEMIYOR_ESIGI_MS), sonTakilma: once(60_000), bekleyen: 3 }), SIMDI), null);
  });

  test('hiç ulaşılmadıysa ilk takılmadan sayılır; metin bunu söyler', () => {
    const d = gonderilemiyorDurumu(h({ sonTakilma: once(SAAT), ilkTakilma: once(3 * GUN), bekleyen: 2 }), SIMDI);
    assert.deepEqual(d, { gun: 3, sonUlasma: null, bekleyen: 2 });
    assert.equal(gonderilemiyorMetni(d!), "Logo'ya 3 gündür belge gönderilemiyor (giden kutularında hiç ulaşma yok; bekleyen 2 belge).");
    assert.match(gonderilemiyorMetni({ gun: 8, sonUlasma: '2026-11-23T11:02:00Z', bekleyen: 37 }),
      /^Logo'ya 8 gündür belge gönderilemiyor \(son ulaşma 23\.11\.2026 \d\d:02; bekleyen 37 belge\)\.$/);
  });
});

describe('4112: giden kutuları ve nöbet işi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const giden = (tablo: string, tur: string, no: number, sonuc: string, zaman: Date, islem?: string) => {
    const basarili = sonuc === 'gonderildi' || sonuc === 'zaten-vardi';
    const sutunlar = ['belge_turu', 'belge_no', 'son_deneme', 'son_sonuc', 'logo_kayit_no', 'son_hata', ...(islem ? ['islem'] : [])];
    const degerler = [tur, no, zaman, sonuc, basarili ? String(no) : null, basarili ? null : 'ORN hata', ...(islem ? [islem] : [])];
    return o().sahip.sorgu(`INSERT INTO ${tablo} (${sutunlar.join(', ')}) VALUES (${degerler.map((_, i) => `$${String(i + 1)}`).join(', ')})`, degerler);
  };
  const baglanti = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('logo.baglanti', $1::jsonb, $2)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik), yoneticiId]);

  before(async () => {
    ortam = await testVeritabaniKur('logonobet');
    yoneticiId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'ln-yonetici', parola: 'dogru-parola-1' }));
  });
  after(async () => { await ortam?.kaldir(); });
  beforeEach(async () => {
    for (const t of ['logo_giden', 'logo_malzeme_fisi_giden', 'logo_irsaliye_giden']) await o().sahip.sorgu(`DELETE FROM ${t}`);
    await baglanti(true);
  });

  test('üç kutu birlikte okunur; reddedilen ulaşma sayılır, pasife alma izi sayılmaz', async () => {
    await giden('logo_giden', 'malzeme', 1, 'gonderildi', once(9 * GUN));
    await giden('logo_irsaliye_giden', 'satis-irsaliyesi', 2, 'reddedildi', once(8 * GUN));
    await giden('logo_giden', 'malzeme', 3, 'gonderildi', once(SAAT), 'pasif');
    await giden('logo_malzeme_fisi_giden', 'sarf-fisi', 4, 'ulasilamadi', once(7 * GUN));
    await giden('logo_irsaliye_giden', 'satin-alma-irsaliyesi', 5, 'belirsiz', once(SAAT));
    await giden('logo_giden', 'malzeme', 6, 'yazilamadi', once(2 * SAAT));
    const h = await o().vt.tx((db) => s.gonderimNobeti(db));
    assert.deepEqual(h, { sonUlasma: once(8 * GUN), sonTakilma: once(SAAT), ilkTakilma: once(7 * GUN), bekleyen: 3 });
    const d = await o().vt.tx(async (db) => (await hazirlik(db, null, { adres: null, anahtarTanimli: false })).gonderilemiyor);
    assert.equal(d?.bekleyen, 3);
    assert.equal(d?.sonUlasma, once(8 * GUN).toISOString());
  });

  test("'zaten-vardi' ulaşma, 'yetkisiz' takılma sayılır", async () => {
    await giden('logo_giden', 'malzeme', 1, 'gonderildi', once(9 * GUN));
    await giden('logo_malzeme_fisi_giden', 'sarf-fisi', 2, 'zaten-vardi', once(2 * GUN));
    await giden('logo_irsaliye_giden', 'satis-irsaliyesi', 3, 'yetkisiz', once(SAAT));
    assert.deepEqual(await o().vt.tx((db) => s.gonderimNobeti(db)), { sonUlasma: once(2 * GUN), sonTakilma: once(SAAT), ilkTakilma: once(SAAT), bekleyen: 1 });
  });

  test('(ret) süren kesinti işi metniyle hata verir; bildirim kaydı açılmaz (4112 b)', async () => {
    await giden('logo_giden', 'malzeme', 1, 'gonderildi', once(8 * GUN + SAAT));
    await giden('logo_giden', 'malzeme', 2, 'ulasilamadi', once(SAAT));
    await assert.rejects(gonderimNobetiIsi(o().vt, true, () => SIMDI), /^Error: Logo'ya 8 gündür belge gönderilemiyor \(son ulaşma .*; bekleyen 1 belge\)\.$/);
    await assert.rejects(gonderimNobetiIsi(o().vt, true, () => new Date(SIMDI.getTime() + GUN)), /9 gündür/);
    assert.equal((await o().sahip.sorgu("SELECT 1 FROM bildirim_kaydi WHERE tur LIKE 'logo.%'")).length, 0);
  });

  test('kesinti yoksa iş sağlıklı biter; "Logo bağlantısı" kapalıysa ya da köprü değişkeni yoksa bekler', async () => {
    await giden('logo_giden', 'malzeme', 1, 'gonderildi', once(SAAT));
    assert.equal(await gonderimNobetiIsi(o().vt, true, () => SIMDI), undefined);
    await baglanti(false);
    await giden('logo_giden', 'malzeme', 2, 'ulasilamadi', once(60_000));
    await o().sahip.sorgu("UPDATE logo_giden SET son_deneme = $1 WHERE belge_no = 1", [once(9 * GUN)]);
    const r = await gonderimNobetiIsi(o().vt, true, () => SIMDI);
    assert.equal(r?.neden, BEKLEME_NEDENLERI.kapali);
    assert.equal((await gonderimNobetiIsi(o().vt, false, () => SIMDI))?.neden, BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
  });
});
