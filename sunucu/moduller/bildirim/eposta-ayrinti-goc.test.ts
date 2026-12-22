import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4686: kuyruktaki e-posta ayrıntısı nesnedir ve 16 KB'ı aşmaz; göçten önceki satır ayrıntısızdır.
describe('e-posta ayrıntısı göçü (4686, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.sahip;
  };
  const satir = (ayrinti: string | null) => sahip().sorgu(
    `INSERT INTO bildirim_eposta_kuyrugu (kisi_id, tur, baslik, onem, ayrinti) VALUES ($1, 'satin-alma.talep-onay-bekliyor', 'ORN', 'bilgi', $2::jsonb)`, [kisi, ayrinti]);
  const reddedilir = async (is: Promise<unknown>, kisit: string) => {
    await assert.rejects(is, (h: unknown) => (h as { constraint?: string }).constraint === kisit);
  };

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_eposta_ayrinti_goc');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
  });
  after(async () => { await ortam?.kaldir(); });

  test('ayrıntısız satır ve nesne kabul edilir; dizi, metin ve sayı reddedilir', async () => {
    await satir(null);
    await satir('{"firma":"ORN"}');
    for (const x of ['[1]', '"metin"', '5']) await reddedilir(satir(x), 'bildirim_eposta_kuyrugu_ayrinti_nesne');
  });

  test('tam sınırdaki nesne geçer, bir bayt fazlası reddedilir', async () => {
    const bos = (await sahip().tek<{ n: number }>(`SELECT octet_length('{"a": ""}'::jsonb::text) AS n`))?.n ?? 0;
    const nesne = (bayt: number) => JSON.stringify({ a: 'x'.repeat(bayt - bos) });
    await satir(nesne(16384));
    await reddedilir(satir(nesne(16385)), 'bildirim_eposta_kuyrugu_ayrinti_boyut');
  });
});
