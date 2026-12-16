import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const INCELEME_GOCU = '_satin_alma_talep_inceleme.sql';

interface Ortam { ortam: TestVeritabani; klasor: string; goc: string }

// İnceleme göçünden önceki bütün göçler kurulur; göç var olan talebin üstüne uygulanır.
async function hazirla(): Promise<Ortam> {
  const ortam = await testSemasiAc('saincg');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-saincg-'));
  const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
  const goc = hepsi.find((ad) => ad.endsWith(INCELEME_GOCU)) ?? '';
  assert.ok(goc, 'İnceleme göçü bulunamadı');
  for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  return { ortam, klasor, goc };
}

describe('4507 talep inceleme göçü (gerçek PostgreSQL)', () => {
  let o: Ortam | undefined;
  const al = (): Ortam => { if (!o) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return o; };
  beforeEach(async () => { o = await hazirla(); });
  afterEach(async () => {
    if (o) { await rm(o.klasor, { recursive: true, force: true }); await o.ortam.kaldir(); }
    o = undefined;
  });

  test('var olan taslak talepte iki sütun boş kalır (Talepte görünür); ikisi birlikte yazılır, biri tek başına reddedilir; kişi kaydı zorunlu', async () => {
    const x = al();
    const kisi = await x.ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' }));
    const id = randomUUID();
    await x.ortam.vt.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 1, 'Deneme talep', $2, $2, 'taslak')`, [id, kisi]);
    await copyFile(join(GOC_KLASORU, x.goc), join(x.klasor, x.goc));
    assert.deepEqual(await gocleriUygula(x.ortam.ayar, x.klasor, { sema: x.ortam.sema }), [x.goc]);
    assert.deepEqual(await x.ortam.vt.tek('SELECT inceleme_zamani, inceleyen_kisi_id FROM satin_alma_talep WHERE id = $1', [id]),
      { inceleme_zamani: null, inceleyen_kisi_id: null });
    await assert.rejects(x.ortam.vt.sorgu('UPDATE satin_alma_talep SET inceleme_zamani = now() WHERE id = $1', [id]), /satin_alma_talep_inceleme_butun/);
    await assert.rejects(x.ortam.vt.sorgu('UPDATE satin_alma_talep SET inceleyen_kisi_id = $2 WHERE id = $1', [id, kisi]), /satin_alma_talep_inceleme_butun/);
    await assert.rejects(x.ortam.vt.sorgu('UPDATE satin_alma_talep SET inceleme_zamani = now(), inceleyen_kisi_id = $2 WHERE id = $1', [id, kisi + 999]), /foreign key/);
    await x.ortam.vt.sorgu('UPDATE satin_alma_talep SET inceleme_zamani = now(), inceleyen_kisi_id = $2 WHERE id = $1', [id, kisi]);
    assert.deepEqual(await gocleriUygula(x.ortam.ayar, x.klasor, { sema: x.ortam.sema }), [], 'ikinci koşu göç uygulamaz');
  });
});
