// 5104 D4: yeni iş göçü. Eski kalemler satır satır aynı kalır; yeni kısıtlar kabul ve ret satırlarıyla denenir.
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261226040000_sevkiyat_yeni_is.sql';

let ortam: TestVeritabani;
let klasor = '';
before(async () => {
  ortam = await testSemasiAc('sevkyeniisgoc');
  klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sevkyeniis-'));
  for (const ad of (await readdir(GOC_KLASORU)).filter((a) => a.endsWith('.sql') && a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
});
after(async () => { await rm(klasor, { recursive: true, force: true }); await ortam.kaldir(); });

const id = async (sql: string, d: unknown[] = []) => (await ortam.vt.tek<{ id: number }>(`${sql} RETURNING id`, d))!.id;
// xmin satırı en son yazan işlemdir: değişmediyse satıra dokunulmamıştır.
const oku = () => ortam.vt.sorgu("SELECT xmin::text AS yazan, to_jsonb(t) - 'yer_metni' - 'nokta_id' AS satir FROM sevkiyat_bekleyen t ORDER BY id");

test('göç: eski elle kalemler değişmez; yeni üç tür depoya düşemez, adres yalnız firmasız elle işte, nokta yalnız adreste olur', async () => {
  const kisi = await id("INSERT INTO kisi (ad) VALUES ('Deneme Kişi')");
  const firma = await id("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1)", [kisi]);
  const nokta = await id("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('ORN Nokta', 'diger', 39.9, 32.8)");
  const ekle = (alanlar: Record<string, unknown>) => {
    const a = { kaynak: 'elle', yon: 'gidis', firma_id: null, istenen_tarih: '2026-12-10', aciklama: 'ORN iş', ...alanlar }, ad = Object.keys(a);
    return id(`INSERT INTO sevkiyat_bekleyen (${ad.join(', ')}) VALUES (${ad.map((_, i) => `$${String(i + 1)}`).join(', ')})`, Object.values(a));
  };
  const reddeder = (kisit: string, alanlar: Record<string, unknown>) => assert.rejects(ekle(alanlar), (h) => (h as { constraint?: string }).constraint === kisit, `${kisit}: ${JSON.stringify(alanlar)}`);
  for (const elle_turu of ['numune', 'tamir', 'kalibrasyon', 'iade', 'diger']) await ekle({ elle_turu, firma_id: firma, tasima: 'firma', serbest_zamani: '2026-12-01T06:00:00Z' });
  await ekle({ elle_turu: 'tamir', firma_id: firma, tasima: 'biz', serbest_zamani: '2026-12-01T06:00:00Z', depo_zamani: '2026-12-02T06:00:00Z', depo_kisi_id: kisi });
  const once = await oku();
  await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
  assert.deepEqual(await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema }), [GOC]);
  assert.deepEqual(await oku(), once);

  for (const elle_turu of ['malzeme', 'evrak', 'arac']) {
    await ekle({ elle_turu, yer_metni: 'ORN Cadde 1' });
    await ekle({ elle_turu, firma_id: firma, tasima: 'biz', serbest_zamani: '2026-12-01T06:00:00Z' });
    await reddeder('sevkiyat_bekleyen_deposuz', { elle_turu, firma_id: firma, tasima: 'firma', serbest_zamani: '2026-12-01T06:00:00Z' });
    await reddeder('sevkiyat_bekleyen_deposuz', { elle_turu, firma_id: firma, tasima: 'biz', serbest_zamani: '2026-12-01T06:00:00Z', depo_zamani: '2026-12-02T06:00:00Z', depo_kisi_id: kisi });
  }
  await ekle({ elle_turu: 'numune', yer_metni: 'ORN Cadde 1', nokta_id: nokta });
  await reddeder('sevkiyat_bekleyen_kaynak_alanlari', { elle_turu: 'numune' });
  await reddeder('sevkiyat_bekleyen_yer_ellede', { elle_turu: 'numune', firma_id: firma, yer_metni: 'ORN Cadde 1' });
  await reddeder('sevkiyat_bekleyen_nokta_yerde', { elle_turu: 'numune', firma_id: firma, nokta_id: nokta });
  await reddeder('sevkiyat_bekleyen_yer_metni', { elle_turu: 'numune', yer_metni: '  ' });
  await reddeder('sevkiyat_bekleyen_elle_turu', { elle_turu: 'baska', firma_id: firma });
});
