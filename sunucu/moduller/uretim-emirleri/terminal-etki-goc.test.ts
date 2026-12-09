import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const ETKI_GOCU = '_uretim_emirleri_terminal_etki.sql';

// 4273 (G1, G2): dolu ayarlı veritabanında CNC'nin 4213-2 kipi madde satırına taşınır; adı değiştirilmiş CNC maddesi adını korur.
describe('4273 terminal etki göçü dolu ayarla (gerçek PostgreSQL)', () => {
  const ortamlar: TestVeritabani[] = [];
  const klasorler: string[] = [];
  after(async () => {
    for (const k of klasorler) await rm(k, { recursive: true, force: true });
    for (const o of ortamlar) await o.kaldir();
  });

  async function gocOncesi(onek: string): Promise<TestVeritabani> {
    const ortam = await testSemasiAc(onek);
    ortamlar.push(ortam);
    const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-etki-'));
    klasorler.push(klasor);
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(ETKI_GOCU));
    assert.ok(goc, 'etki göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    return ortam;
  }
  const cncKipi = (o: TestVeritabani, deger: string) => o.sahip.sorgu(
    `WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
     INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-cnc-kurulumu', to_jsonb($1::text), id FROM k`, [deger]);
  const cnc = async (o: TestVeritabani) => (await o.sahip.tek<{ etki: string; ad: string; kisa: string }>(
    "SELECT etki, ad, kisa FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'cnc'"))!;

  test('G1 + G2c: CNC Sorarak geç iken madde Gerekçeyle geç gelir; elle verilmiş ad ve kısa ad korunur', async () => {
    const o = await gocOncesi('etkigoc1');
    await cncKipi(o, 'sor');
    await o.sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET ad = 'ORN tezgah programı', kisa = 'ORP' WHERE kod = 'cnc'");
    await gocleriUygula(o.ayar, GOC_KLASORU, { sema: o.sema });
    assert.deepEqual(await cnc(o), { etki: 'sor', ad: 'ORN tezgah programı', kisa: 'ORP' });
  });

  test('G1b + G2: CNC Durdur iken madde Durdurur gelir; varsayılan ad NC program olur', async () => {
    const o = await gocOncesi('etkigoc2');
    await cncKipi(o, 'durdur');
    assert.deepEqual(await o.sahip.tek("SELECT ad, kisa FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'cnc'"), { ad: 'CNC kurulumu', kisa: 'CNC' }, 'göç öncesi ad');
    await gocleriUygula(o.ayar, GOC_KLASORU, { sema: o.sema });
    assert.deepEqual(await cnc(o), { etki: 'durdur', ad: 'NC program', kisa: 'NC' });
  });
});
