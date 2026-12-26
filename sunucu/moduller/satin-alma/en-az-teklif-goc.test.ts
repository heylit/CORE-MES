import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));

// Göçten önceki şemayı kurar, verilen hâle getirir, göçü uygular ve ayardaki sayıyı okur.
async function gocSonrasi(hazirla: (o: TestVeritabani) => Promise<unknown>): Promise<number> {
  const ortam = await testSemasiAc('sateklif');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sateklif-'));
  try {
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith('_satin_alma_en_az_teklif.sql'));
    assert.ok(goc, 'en az teklif göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    await hazirla(ortam);
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    return (await ortam.sahip.sorgu<{ n: number }>('SELECT en_az_teklif AS n FROM satin_alma_ayar'))[0]!.n;
  } finally {
    await rm(klasor, { recursive: true, force: true });
    await ortam.kaldir();
  }
}

describe('4921: en az teklif sayısının başlangıç değeri 2 (gerçek PostgreSQL)', () => {
  test('kullanılmamış kurulumda 2 olur', async () => {
    assert.equal(await gocSonrasi(async () => {}), 2);
  });

  test('ayarı bir kez kaydedilmiş sistemde 3 kalır', async () => {
    assert.equal(await gocSonrasi((o) => o.sahip.sorgu('UPDATE satin_alma_ayar SET surum = 2')), 3);
  });

  test('talebi olan sistemde 3 kalır', async () => {
    assert.equal(await gocSonrasi((o) => o.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' });
      await db.sorgu("INSERT INTO satin_alma_talep (id, no, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, 'ST-ORN-1', 2026, 7, 'Deneme talep', $2, $2)", [randomUUID(), k]);
    })), 3);
  });
});
