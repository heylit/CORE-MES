import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ayarKategorileri } from './kurallar.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261216044155_malzemeler_kategori_faaliyet_alanlari.sql';
const YENI = ['talasli', 'kaynakli', 'montaj', 'elektrik', 'kaucuk-plastik', 'dovme', 'kimyasal-uretim', 'boyama', 'presleme', 'dokum',
  'yapistirma', 'optik', 'raf-urunu', 'kalibrasyon', 'kesme-erozyon', 'takimlama', 'mastar'];

// 4513 D8 (kart maddesi 2 a): TL.002'nin 20 faaliyet alanından ağaçta olmayan 17'si hizmet grubu olarak eklenir; var olan satıra dokunulmaz,
// ikinci koşu bir şey değiştirmez; eklenenler yerleşik olduğundan ayarsız da etkindir, ayardan gizlenir.
describe('Kategori ağacı faaliyet alanları göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const hizmetler = async () => o().sahip.sorgu<{ tur: 'hizmet'; kod: string; ad: string; kisaKod: string | null; yerlesik: boolean }>(
    "SELECT tur, kod, ad, kisa_kod AS \"kisaKod\", yerlesik FROM malzeme_kategorisi WHERE tur = 'hizmet' ORDER BY kod");

  before(async () => {
    ortam = await testSemasiAc('mlzkfa');
    klasor = await mkdtemp(join(tmpdir(), 'mlz-kfa-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    const onune = `${String(BigInt(GOC.slice(0, 14)) - 1n)}_`;
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    for (const ad of hepsi.filter((a) => a > GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, `${onune}${ad}`));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eksik 16 alan eklenir, aynı anahtarlı var olan satır ve eski gruplar aynen kalır; ikinci koşu boş; ayarsız etkin, gizlenince pasif', async () => {
    await o().sahip.sorgu("INSERT INTO malzeme_kategorisi (tur, kod, ad, kisa_kod, yerlesik, aktif) VALUES ('hizmet', 'montaj', 'Deneme montaj', NULL, false, false)");
    const once = await hizmetler();
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [GOC]);
    const sonra = await hizmetler();
    assert.equal(sonra.length, once.length + YENI.length - 1);
    for (const e of once) assert.deepEqual(sonra.find((s) => s.kod === e.kod), e, `${e.kod} değişmemeli`);
    for (const kod of ['isil', 'yuzey', 'muayene']) assert.ok(once.some((s) => s.kod === kod), `${kod} zaten vardı`);
    const eklenen = sonra.filter((s) => !once.some((e) => e.kod === s.kod));
    assert.deepEqual(eklenen.map((s) => s.kod).sort(), YENI.filter((k) => k !== 'montaj').sort());
    assert.ok(eklenen.every((s) => s.yerlesik && s.kisaKod !== null));
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, `29991231235959_${GOC}`));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [`29991231235959_${GOC}`]);
    assert.deepEqual(await hizmetler(), sonra);
    const etkin = ayarKategorileri({}, sonra);
    assert.ok(!('hata' in etkin));
    if ('hata' in etkin) return;
    assert.equal(etkin.find((k) => k.kod === 'talasli')?.aktif, true);
    const gizli = ayarKategorileri({ gizliKategoriler: ['hizmet|talasli'] }, sonra);
    if ('hata' in gizli) return;
    assert.equal(gizli.find((k) => k.kod === 'talasli')?.aktif, false);
  });
});
