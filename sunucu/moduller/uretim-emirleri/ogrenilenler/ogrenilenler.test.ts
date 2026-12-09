import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { parcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import type { ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4320 D0: öğrenilen tabloları (kısıtlar, yalnız bir kez kaldırma, onay izi tekliği) ve parçanın öğrenilenlerini okuma ucu.
describe('uretim-emirleri öğrenilenler (4320, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kisi = (ad: string): number => {
    const k = kisiler.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  async function istek<T = unknown>(ad: string, yol: string): Promise<Cevap<T>> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' } });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      if ((await kullaniciYukle(db, yeni)) === null) throw new Error('kullanıcı yüklenemedi');
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    await giris(kullaniciAdi);
  }
  async function kartKur(): Promise<number> {
    sayac += 1;
    const kimlik = `og-dnm-${String(sayac)}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'OG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
  }
  async function dersEkle(
    malzemeNo: number, yazanId: number, d: { metin?: string; etki?: string; kategori?: string; zaman?: string } = {},
  ): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, zaman) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [malzemeNo, d.kategori ?? 'takim', d.metin ?? 'ORN not', d.etki ?? 'bilgi', yazanId, d.zaman ?? '2026-01-05T08:00:00Z']))!.id;
  }
  const okunan = async (ad: string, malzemeNo: number): Promise<ParcaOgrenilenleriCevabi> => {
    const c = await istek<ParcaOgrenilenleriCevabi>(ad, `/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(malzemeNo)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return parcaOgrenilenleriCevabi.parse(c.govde);
  };
  const reddedilir = async (sql: string, degerler: unknown[], kisit: RegExp): Promise<void> => {
    await assert.rejects(o().sahip.sorgu(sql, degerler), (h: unknown) => kisit.test(String((h as { constraint?: string; message?: string }).constraint ?? (h as Error).message)));
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_ogrenilen');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    kisiler.set('yonetici', yoneticiId);
    await giris('yonetici');
    for (const r of ['planlama_proje', 'operator', 'kalite']) await kisiEkle(r, r);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await ortam?.kaldir(); });

  test('göç: tablolar boş kurulur; metin, kategori, etki, OP ve malzeme kısıtları reddeder, geçerli satır girer', async () => {
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders'))?.n, 0);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders_onay'))?.n, 0);
    const no = await kartKur();
    const ekle = 'INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, op_no) VALUES ($1, $2, $3, $4, $5, $6)';
    await reddedilir(ekle, [no, 'takim', '   ', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_metin/);
    await reddedilir(ekle, [no, 'takim', 'x'.repeat(501), 'bilgi', yoneticiId, null], /uretim_emirleri_ders_metin/);
    await reddedilir(ekle, [no, 'bilinmeyen', 'not', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_kategori/);
    await reddedilir(ekle, [no, 'takim', 'not', 'zorunlu', yoneticiId, null], /uretim_emirleri_ders_etki/);
    await reddedilir(ekle, [no, 'takim', 'not', 'bilgi', yoneticiId, 0], /uretim_emirleri_ders_op/);
    await reddedilir(ekle, [2147483000, 'takim', 'not', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_malzeme/);
    await o().sahip.sorgu(ekle, [no, 'takim', 'x'.repeat(500), 'uygulanmali', yoneticiId, 30]);
    await reddedilir('INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, revizyon_kodu) VALUES ($1, $2, $3, $4, $5, $6)',
      [no, 'takim', 'not', 'bilgi', yoneticiId, 'B'], /uretim_emirleri_ders_revizyon_kaynakli/);
  });

  test('göç: metin değişmez; kaldırma bir kez ve yalnız kaldırma sütunlarıyla; satır boşaltılmaz', async () => {
    const no = await kartKur();
    const id = await dersEkle(no, yoneticiId, { metin: 'İlk metin' });
    await reddedilir("UPDATE uretim_emirleri_ders SET metin = 'Değişti' WHERE id = $1", [id], /değişmez/);
    await reddedilir('UPDATE uretim_emirleri_ders SET kaldiran_id = $2 WHERE id = $1', [id, yoneticiId], /uretim_emirleri_ders_kaldirma_butun/);
    await reddedilir("UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now(), etki = 'uygulanmali' WHERE id = $1", [id, yoneticiId], /değişmez/);
    await o().sahip.sorgu('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [id, yoneticiId]);
    await reddedilir('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [id, kisi('kalite')], /değişmez/);
    const satir = await o().sahip.tek<{ metin: string; kaldiran: number }>('SELECT metin, kaldiran_id AS kaldiran FROM uretim_emirleri_ders WHERE id = $1', [id]);
    assert.deepEqual(satir, { metin: 'İlk metin', kaldiran: yoneticiId }, 'satır kalır, kaldıran yazılı');
    await reddedilir('TRUNCATE uretim_emirleri_ders CASCADE', [], /./);
    await reddedilir('UPDATE uretim_emirleri_ders SET emir_id = NULL WHERE id = $1', [id], /değişmez/);
  });

  test('göç (Risk n1): emir silinince not kalır, emir bağı boşalır; o emrin onay izi emirle gider', async () => {
    const no = await kartKur();
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ('ORN-P', 'Deneme', 1, $1, $2) RETURNING id", [yoneticiId, no]))!.id;
    const id = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_ders (malzeme_no, emir_id, kategori, metin, etki, yazan_id) VALUES ($1, $2, 'diger', 'Emirde yazıldı', 'uygulanmali', $3) RETURNING id",
      [no, emir, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_ders_onay (ders_id, emir_id, kisi_id) VALUES ($1, $2, $3)', [id, emir, yoneticiId]);
    await reddedilir('INSERT INTO uretim_emirleri_ders_onay (ders_id, emir_id, kisi_id) VALUES ($1, $2, $3)', [id, emir, yoneticiId], /uretim_emirleri_ders_onay_tek/);
    await reddedilir('UPDATE uretim_emirleri_ders SET emir_id = NULL, metin = $2 WHERE id = $1', [id, 'x'], /değişmez/);
    await o().sahip.sorgu('DELETE FROM uretim_emri WHERE id = $1', [emir]);
    const kalan = await o().sahip.tek<{ emir: number | null; metin: string }>('SELECT emir_id AS emir, metin FROM uretim_emirleri_ders WHERE id = $1', [id]);
    assert.deepEqual(kalan, { emir: null, metin: 'Emirde yazıldı' }, 'not kalır, bağ boşalır');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders_onay WHERE ders_id = $1', [id]))?.n, 0, 'onay izi emirle gider');
  });

  test('okuma: not yokken boş liste; notlar yeniden eskiye, kaldırılan görünmez; yazan ve revizyon döner', async () => {
    const no = await kartKur();
    assert.deepEqual((await okunan('planlama_proje', no)).dersler, [], 'ilk üretim: liste boş');
    const eski = await dersEkle(no, kisi('kalite'), { metin: 'Eski not', etki: 'uygulanmali', kategori: 'fikstur' });
    const yeni = await dersEkle(no, kisi('planlama_proje'), { metin: 'Yeni not', zaman: '2026-01-06T08:00:00Z' });
    const kaldirilan = await dersEkle(no, kisi('planlama_proje'), { metin: 'Kaldırılan not' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [kaldirilan, yoneticiId]);
    const c = await okunan('planlama_proje', no);
    assert.deepEqual(c.dersler.map((d) => d.id), [yeni, eski]);
    const e = c.dersler[1];
    assert.deepEqual([e?.metin, e?.etki, e?.kategori, e?.yazan, e?.revizyonKodu, e?.emirId, e?.opNo], ['Eski not', 'uygulanmali', 'fikstur', 'Deneme kalite', null, null, null]);
    assert.equal(c.dersler[0]?.zaman !== undefined && Date.parse(c.dersler[0].zaman), Date.parse('2026-01-06T08:00:00Z'));
    assert.deepEqual((await okunan('planlama_proje', await kartKur())).dersler, [], 'başka parçanın notu gelmez');
  });

  test('okuma bayrakları: kaldırabilir yazan ya da yönetici; yazabilir emir düzenleme ya da kalite yazma', async () => {
    const no = await kartKur();
    await dersEkle(no, kisi('kalite'));
    const kaldirabilir = async (ad: string) => (await okunan(ad, no)).dersler[0]?.kaldirabilir;
    assert.equal(await kaldirabilir('kalite'), true, 'yazan');
    assert.equal(await kaldirabilir('yonetici'), true, 'yönetici');
    assert.equal(await kaldirabilir('planlama_proje'), false, 'başkası');
    assert.equal((await okunan('planlama_proje', no)).yazabilir, true, 'emir düzenleme');
    assert.equal((await okunan('kalite', no)).yazabilir, true, 'kalite yazma');
  });

  test('yetki: emri okuyamayan 403; oturumsuz 401; geçersiz malzeme no 400', async () => {
    const no = await kartKur();
    const okuyamayan = await istek('operator', `/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(no)}`);
    assert.equal(okuyamayan.durum, 403, JSON.stringify(okuyamayan.govde));
    assert.equal((await app.inject({ method: 'GET', url: `/api/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(no)}` })).statusCode, 401);
    assert.equal((await istek('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri?malzemeNo=abc')).durum, 400);
    assert.equal((await istek('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri')).durum, 400);
  });
});
