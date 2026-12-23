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
import { basladigiGunTakvimleri } from '../vardiya/disari.ts';
import { yoklamaVardiyaCozucusu } from './disari.ts';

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
    for (const ad of ['vardiyali', 'planli', 'plansiz', 'cikan', 'eskiGiren', 'ayrilan']) kisiler[ad] = await tek('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`Deneme ${ad}`]);
    await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kisiler['ayrilan']]);

    merkezId = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('AD-1', 'Deneme merkezi') RETURNING id");
    istasyonId = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('AD-1-1', 'Deneme istasyonu', $1) RETURNING id", [merkezId]);
    // İki saat önce başlamış, iki saat sonra bitecek vardiya; gece yarısını geçebilir, bu yüzden her gün açıktır.
    const suren = await tek("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('Süren', $1, $2) RETURNING id", [basla, bitir]);
    for (let gun = 1; gun <= 7; gun++) await ortam.sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [merkezId, gun, suren]);
    for (const ad of ['vardiyali', 'planli', 'cikan']) {
      await ortam.sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 30, '100')", [istasyonId, kisiler[ad]]);
      await ortam.sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisiler[ad], suren]);
    }
  });
  after(async () => { yoklamaVardiyaCozucusu(basladigiGunTakvimleri); await ortam?.kaldir(); });

  test('hiç giriş kaydı yokken etkin bütün personel "bilinmiyor" grubunda; vardiyada olması gereken saatiyle üstte, işten ayrılan yok', async () => {
    const l = await liste();
    assert.equal(l.pdksSonAktarim, null);
    assert.deepEqual([l.personel, l.cikan, l.planOkunamadi], [[], [], false]);
    const etkin = await o().vt.sorgu<{ id: number }>('SELECT id FROM kisi WHERE aktif');
    assert.deepEqual(l.belirsiz.map((b) => b.kisiId).sort((a, b) => a - b), etkin.map((k) => k.id).sort((a, b) => a - b));
    assert.equal(belirsiz(l, 'ayrilan'), undefined);
    assert.deepEqual(l.belirsiz.slice(0, 3).map((b) => b.plan.durum), ['vardiyada', 'vardiyada', 'vardiyada']);
    const plan = belirsiz(l, 'vardiyali')!.plan;
    assert.deepEqual([plan.baslangic, plan.bitis].map((z) => tesisSaati(Date.parse(z!)).slice(11)), [basla, bitir]);
    assert.deepEqual(belirsiz(l, 'plansiz')!.plan, { durum: 'bilinmiyor', baslangic: null, bitis: null });
  });

  test('kayıt gelince kişi tek gruba geçer; vardiyası yeniden başlayan eski çıkış ve bir günden eski giriş "bilinmiyor" kalır', async () => {
    await hareket('vardiyali', 'giris', 2);
    await hareket('planli', 'cikis', 20);
    await hareket('cikan', 'cikis', 1);
    await hareket('eskiGiren', 'giris', 30);
    const l = await liste();
    assert.deepEqual(l.personel.map((p) => p.kisiId), [kisiler['vardiyali']]);
    assert.deepEqual(l.cikan.map((p) => p.kisiId), [kisiler['cikan']]);
    assert.equal(belirsiz(l, 'planli')?.sonHareket?.yon, 'cikis');
    assert.equal(belirsiz(l, 'eskiGiren')?.sonHareket?.yon, 'giris');
    const hepsi = [...l.personel, ...l.belirsiz, ...l.cikan].map((p) => p.kisiId);
    assert.equal(new Set(hepsi).size, hepsi.length);
    assert.equal(hepsi.length, (await o().vt.sorgu('SELECT id FROM kisi WHERE aktif')).length);
  });

  test('vardiya planı okunamazsa liste yine gelir ve kimse düşmez', async () => {
    const once = await liste();
    yoklamaVardiyaCozucusu(async () => { throw new Error('deneme'); });
    const l = await liste();
    yoklamaVardiyaCozucusu(basladigiGunTakvimleri);
    assert.equal(l.planOkunamadi, true);
    const say = (x: AcilDurumCevabi) => x.personel.length + x.belirsiz.length + x.cikan.length;
    assert.equal(say(l), say(once));
    assert.equal(l.belirsiz.every((b) => b.plan.durum === 'bilinmiyor'), true);
  });
});
