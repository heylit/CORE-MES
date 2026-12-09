import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { GECIKME_KAPANIS_NEDENLERI } from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import { GECIKME_NEDENLERI } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4319: gecikme tabloları. Kök neden ve kapanış nedeni kısıtları paylaşılan listeyle aynı kalır (Risk D0 notu: değer saklanan anahtardır).
describe('gecikme göçü (4319, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.sahip;
  };
  const kisitDegerleri = async (ad: string): Promise<string[]> => {
    const r = await sahip().tek<{ tanim: string }>(`SELECT pg_get_constraintdef(oid) AS tanim FROM pg_constraint WHERE conname = $1 AND conrelid = 'bildirim_gecikme'::regclass`, [ad]);
    assert.ok(r, ad);
    return [...r.tanim.matchAll(/'([^']+)'::text/g)].map((m) => m[1] ?? '');
  };
  const satir = (kayit: string, kokNeden: string | null, aciklama = '') => sahip().sorgu(
    'INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, kok_neden, aciklama) VALUES ($1, $2, $3, $4, $5, $6)',
    ['kalite-merkezi.dof', kayit, `ORN-DOF-${kayit}`, 'DÖF', kokNeden, aciklama]);
  const reddedilir = async (is: Promise<unknown>, kisit: string) => {
    await assert.rejects(is, (h: unknown) => (h as { constraint?: string }).constraint === kisit);
  };

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_gecikme_goc');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
  });
  after(async () => { await ortam?.kaldir(); });

  test('kök neden ve kapanış nedeni kısıtı paylaşılan listeyle aynıdır', async () => {
    assert.deepEqual((await kisitDegerleri('bildirim_gecikme_kok_neden')).sort(), [...GECIKME_NEDENLERI].sort());
    assert.deepEqual((await kisitDegerleri('bildirim_gecikme_kapanis_nedeni')).sort(), [...GECIKME_KAPANIS_NEDENLERI].sort());
  });

  test('"Diğer" açıklamasız reddedilir; açıklamalı, nedensiz ve listedeki neden kabul edilir; listede olmayan reddedilir', async () => {
    await reddedilir(satir('d1', 'diger'), 'bildirim_gecikme_diger_aciklamali');
    await reddedilir(satir('d2', 'diger', '   '), 'bildirim_gecikme_diger_aciklamali');
    await satir('d3', 'diger', 'Elle yazılan neden');
    await satir('d4', null);
    await satir('d5', 'malzeme');
    await reddedilir(satir('d6', 'bilinmeyen'), 'bildirim_gecikme_kok_neden');
  });

  test('kapanış anı ve nedeni birlikte yazılır', async () => {
    await satir('k1', null);
    await reddedilir(sahip().sorgu("UPDATE bildirim_gecikme SET kapandi = now() WHERE kayit = 'k1'"), 'bildirim_gecikme_kapanis_tutarli');
    await reddedilir(sahip().sorgu("UPDATE bildirim_gecikme SET kapanis_nedeni = 'is-bitti' WHERE kayit = 'k1'"), 'bildirim_gecikme_kapanis_tutarli');
    await sahip().sorgu("UPDATE bildirim_gecikme SET kapandi = now(), kapanis_nedeni = 'kaynak-kapali' WHERE kayit = 'k1'");
  });

  test('aksiyon gecikme satırına bağlıdır; boş metin ve satırsız aksiyon reddedilir', async () => {
    await satir('a1', null);
    const ekle = (kayit: string, metin: string) => sahip().sorgu(
      'INSERT INTO bildirim_gecikme_aksiyonu (kaynak, kayit, metin, sorumlu_id, yazan_id) VALUES ($1, $2, $3, $4, $4)', ['kalite-merkezi.dof', kayit, metin, kisi]);
    await ekle('a1', 'Tedarikçiyi ara');
    await reddedilir(ekle('a1', '  '), 'bildirim_gecikme_aksiyonu_metin');
    await reddedilir(ekle('yok', 'Tedarikçiyi ara'), 'bildirim_gecikme_aksiyonu_gecikme');
  });
});
