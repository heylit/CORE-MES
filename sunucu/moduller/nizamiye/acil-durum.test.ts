import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilDurumCevabi } from '#paylasilan/sozlesme/nizamiye.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { calisanPersonel } from '../ik/disari.ts';
import { basladigiGunTakvimleri } from '../vardiya/disari.ts';
import { yoklamaPersonelCozucusu, yoklamaVardiyaCozucusu } from './disari.ts';

const PAROLA = 'dogru-parola-1';

// NIZ-1: acil durum listesinde her etkin personel tam bir gruptadır; içeride olduğu bilinmeyen kişi adıyla yazılır.
describe('nizamiye (gerçek PostgreSQL): acil durum yoklaması', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yoneticiId = 0;
  let istasyonId = 0;
  let merkezId = 0;
  const kisiler: Record<string, number> = {};
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const an = Date.now(); // saat-serbest: liste veritabanının now() anına göre kurulur; vardiya o ana göre açılır, takvim değeri ölçülmez
  const [basla, bitir] = [-2, 2].map((s) => tesisSaati(an + s * 3_600_000).slice(11));
  const hareket = async (kisi: string, yon: 'giris' | 'cikis', saatOnce: number): Promise<void> => {
    const aktarim = await tek(
      "INSERT INTO nizamiye_pdks_aktarim (dosya_adi, aktaran_kisi_id, satir_sayisi, eslesmeyen) VALUES ('ornek.csv', $1, 1, 0) RETURNING id", [yoneticiId]);
    await o().sahip.sorgu(
      "INSERT INTO nizamiye_pdks_hareket (aktarim_id, kisi_id, zaman, yon) VALUES ($1, $2, now() - $3 * interval '1 hour', $4)", [aktarim, kisiler[kisi], saatOnce, yon]);
  };
  const liste = async (): Promise<AcilDurumCevabi> => {
    const cevap = await app.inject({ method: 'GET', url: '/api/nizamiye/acil-durum', headers: { cookie: cerez } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return cevap.json();
  };
  const belirsiz = (l: AcilDurumCevabi, kisi: string) => l.belirsiz.find((b) => b.kisiId === kisiler[kisi]);

  before(async () => {
    ortam = await testVeritabaniKur('nizamiye_acil');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    for (const ad of ['vardiyali', 'planli', 'plansiz', 'cikan', 'eskiGiren', 'ayrilan', 'vardiyasiz', 'erkenCikan', 'hesabiKapali']) kisiler[ad] = await tek('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`Deneme ${ad}`]);
    await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = ANY($1::int[])', [[kisiler['ayrilan'], kisiler['hesabiKapali']]]);

    merkezId = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('AD-1', 'Deneme merkezi') RETURNING id");
    const personel = (kimlik: string, kisiId: number | null, ek: { durum?: string; cikis?: string } = {}) => ortam!.sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, sicil_no, durum, kisi_id, cikis_tarihi, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, 'Deneme', $1, $1, $2, $3, $4::date, $5, $6, $6)`,
      [kimlik, ek.durum ?? 'Aktif', kisiId, ek.cikis ?? null, merkezId, yoneticiId]);
    await personel('bagli', kisiler['vardiyali']!);
    await personel('hesapsiz', null);
    await personel('hesabiKapali', kisiler['hesabiKapali']!);
    await personel('isten-ayrilan', kisiler['ayrilan']!, { durum: 'Ayrıldı' });
    await personel('iptal-kart', null);
    await ortam.sahip.sorgu("UPDATE ik_personel SET iptal = true, surum = surum + 1 WHERE kimlik = 'iptal-kart'");
    await personel('gecen-ay-cikan', null, { cikis: '2020-01-31' });
    istasyonId = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('AD-1-1', 'Deneme istasyonu', $1) RETURNING id", [merkezId]);
    // İki saat önce başlamış, iki saat sonra bitecek vardiya; gece yarısını geçebilir, bu yüzden her gün açıktır.
    const suren = await tek("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('Süren', $1, $2) RETURNING id", [basla, bitir]);
    for (let gun = 1; gun <= 7; gun++) await ortam.sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [merkezId, gun, suren]);
    for (const ad of ['vardiyali', 'planli', 'cikan', 'vardiyasiz']) {
      await ortam.sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 30, '100')", [istasyonId, kisiler[ad]]);
      if (ad !== 'vardiyasiz') await ortam.sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisiler[ad], suren]);
    }
  });
  after(async () => { yoklamaVardiyaCozucusu(basladigiGunTakvimleri); yoklamaPersonelCozucusu(calisanPersonel); await ortam?.kaldir(); });

  test('hiç giriş kaydı yokken etkin bütün personel "bilinmiyor" grubunda; vardiyada olması gereken saatiyle üstte, işten ayrılan yok', async () => {
    const l = await liste();
    assert.equal(l.pdksSonAktarim, null);
    assert.deepEqual([l.personel, l.cikan, l.planOkunamadi, l.ikOkunamadi, l.eslesmeyenKayit], [[], [], false, false, 0]);
    const etkin = await o().vt.sorgu<{ id: number }>('SELECT id FROM kisi WHERE aktif');
    const beklenen = [...etkin.map((k) => k.id), kisiler['hesabiKapali']!].sort((a, b) => a - b);
    assert.deepEqual(l.belirsiz.flatMap((b) => b.kisiId ?? []).sort((a, b) => a - b), beklenen, 'hesabı kapalı ama çalışan listede, iki yerde olan bir kez');
    assert.deepEqual(l.belirsiz.filter((b) => b.kisiId === null).map((b) => b.ad), ['Deneme hesapsiz'], 'hesabı olmayan çalışan adıyla; çıkış tarihi geçmiş olan ve iptal edilen kart yok');
    assert.equal(belirsiz(l, 'ayrilan'), undefined);
    assert.deepEqual(l.belirsiz.slice(0, 3).map((b) => b.plan.durum), ['vardiyada', 'vardiyada', 'vardiyada']);
    const plan = belirsiz(l, 'vardiyali')!.plan;
    assert.deepEqual([plan.baslangic, plan.bitis].map((z) => tesisSaati(Date.parse(z!)).slice(11)), [basla, bitir]);
    assert.equal(belirsiz(l, 'vardiyasiz')!.plan.durum, 'is-gunu', 'iş merkezinin saati vardiyası seçilmemiş kişinin saati sayılmaz');
    assert.deepEqual(belirsiz(l, 'plansiz')!.plan, { durum: 'bilinmiyor', baslangic: null, bitis: null });
  });

  test('kayıt gelince kişi tek gruba geçer; vardiyası yeniden başlayan eski çıkış ve bir günden eski giriş "bilinmiyor" kalır', async () => {
    await hareket('vardiyali', 'giris', 2);
    await hareket('planli', 'cikis', 20);
    await hareket('cikan', 'cikis', 1);
    await hareket('eskiGiren', 'giris', 30);
    await hareket('erkenCikan', 'cikis', 0.01);
    await hareket('hesabiKapali', 'giris', 1);
    await o().sahip.sorgu("INSERT INTO nizamiye_pdks_aktarim (dosya_adi, aktaran_kisi_id, satir_sayisi, eslesmeyen) VALUES ('ornek2.csv', $1, 4, 3)", [yoneticiId]);
    const l = await liste();
    assert.deepEqual(l.personel.map((p) => p.kisiId), [kisiler['hesabiKapali'], kisiler['vardiyali']]);
    assert.deepEqual([l.cikan, belirsiz(l, 'erkenCikan')?.sonHareket?.yon], [[], 'cikis'], 'planı bilinmeyen bugün çıktıysa da dönmüş olabilir');
    assert.equal(belirsiz(l, 'cikan')?.sonHareket?.yon, 'cikis', 'vardiyası sürerken çıkan dönmüş olabilir');
    assert.equal(l.eslesmeyenKayit, 3);
    assert.equal(belirsiz(l, 'planli')?.sonHareket?.yon, 'cikis');
    assert.equal(belirsiz(l, 'eskiGiren')?.sonHareket?.yon, 'giris');
    const hepsi = [...l.personel, ...l.belirsiz, ...l.cikan].map((p) => p.kisiId ?? `ik${String(p.ikNo)}`);
    assert.equal(new Set(hepsi).size, hepsi.length);
    assert.equal(hepsi.length, (await o().vt.sorgu('SELECT id FROM kisi WHERE aktif')).length + 2);
  });

  const say = (x: AcilDurumCevabi) => x.personel.length + x.belirsiz.length + x.cikan.length;
  const bozuk = [
    ['veritabanı hatası', 'SELECT 1 FROM olmayan_tablo'],
    ['yavaşlık', 'SELECT pg_sleep(4)'],
  ] as const;
  for (const [neden, sql] of bozuk) {
    test(`vardiya planı ya da İK okuması düşerse (${neden}) liste yine gelir, uyarısını taşır`, async () => {
      const once = await liste();
      yoklamaVardiyaCozucusu(async (db) => { await db.sorgu(sql); return new Map(); });
      const plansiz = await liste();
      yoklamaVardiyaCozucusu(basladigiGunTakvimleri);
      assert.deepEqual([plansiz.planOkunamadi, plansiz.ikOkunamadi, say(plansiz)], [true, false, say(once)]);
      assert.deepEqual(plansiz.cikan, [], 'plan yokken bugün çıkan da "bilinmiyor" olur');
      assert.equal(plansiz.belirsiz.every((b) => b.plan.durum === 'bilinmiyor'), true);
      yoklamaPersonelCozucusu(async (db) => { await db.sorgu(sql); return []; });
      const iksiz = await liste();
      yoklamaPersonelCozucusu(calisanPersonel);
      assert.deepEqual([iksiz.planOkunamadi, iksiz.ikOkunamadi, say(iksiz)], [false, true, say(once) - 2]);
    });
  }
});
