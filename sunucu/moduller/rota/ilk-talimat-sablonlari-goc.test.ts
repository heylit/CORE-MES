import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const SABLON_GOCU = '_rota_ilk_talimat_sablonlari.sql';

type Satir = { kod: string; ad: string; tip: string | null; emreGelir: boolean; surum: number; maddeler: string[] };
const SABLONLAR = `
  SELECT s.kod, s.ad, t.kod AS tip, s.emre_gelir AS "emreGelir", s.surum,
         coalesce((SELECT array_agg(a.baslik || ' · ' || a.kontrol_turu || ' · ' || a.asama || (CASE WHEN a.zorunlu THEN ' · zorunlu' ELSE '' END) ORDER BY a.sira)
                     FROM rota_talimat_sablon_adimi a WHERE a.sablon_id = s.id), '{}') AS maddeler
    FROM rota_talimat_sablonu s LEFT JOIN istasyonlar_operasyon_tipi t ON t.id = s.operasyon_tipi_id
   ORDER BY s.kod`;

describe('rota - 4472 ilk talimat şablonları göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('ilksablon');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-ilksablon-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('yalnız ekler ve boş alanı doldurur; elle bağlanan tip, emre gelen şablonu olan tip ve aynı kodlu şablon değişmez; ikinci koşu bir şey değiştirmez', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(SABLON_GOCU));
    assert.ok(goc, 'şablon göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    // Kullanıcının göçten önce yaptığı: TS-MRK'yi pasife aldı; TS-CMM'yi elle başka tipe bağladı; Çapak alma tipine kendi emre gelen şablonunu bağladı;
    // Son kalite kontrol tipine kendi emre gelen şablonunu bağladı; TS-GM kodunu kendi şablonuna verdi.
    await sahip.sorgu("UPDATE rota_talimat_sablonu SET aktif = false WHERE kod = 'TS-MRK'");
    await sahip.sorgu("UPDATE rota_talimat_sablonu SET operasyon_tipi_id = (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'BM') WHERE kod = 'TS-CMM'");
    await sahip.sorgu(`INSERT INTO rota_talimat_sablonu (kod, ad, operasyon_tipi_id, emre_gelir)
                       SELECT 'TS-ORN-CPK', 'ORN çapak', id, true FROM istasyonlar_operasyon_tipi WHERE kod = 'CPK'`);
    await sahip.sorgu(`INSERT INTO rota_talimat_sablonu (kod, ad, operasyon_tipi_id, emre_gelir)
                       SELECT 'TS-ORN-SKK', 'ORN son kontrol', id, true FROM istasyonlar_operasyon_tipi WHERE kod = 'SKK'`);
    const gm = (await sahip.tek<{ id: number }>("INSERT INTO rota_talimat_sablonu (kod, ad) VALUES ('TS-GM', 'ORN görsel') RETURNING id"))!.id;
    await sahip.sorgu("INSERT INTO rota_talimat_sablon_adimi (sablon_id, sira, baslik, kontrol_turu, zorunlu) VALUES ($1, 1, 'ORN madde', 'yok', false)", [gm]);

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    const sonra = await sahip.sorgu<Satir>(SABLONLAR);
    const bul = (kod: string): Satir => { const s = sonra.find((x) => x.kod === kod); assert.ok(s, kod); return s; };

    assert.deepEqual([bul('TS-CNC').tip, bul('TS-CNC').emreGelir, bul('TS-CNC').surum], ['FRZ', true, 2]);
    assert.equal(bul('TS-CNC').maddeler.length, 6, 'var olan maddeler değişmez');
    // Pasif şablon tipe bağlanmaz, emre gelmez; elle bağlanmış tip ve tipin emre gelen şablonu korunur.
    assert.deepEqual([bul('TS-MRK').tip, bul('TS-MRK').emreGelir, bul('TS-MRK').surum], [null, false, 1]);
    assert.deepEqual([bul('TS-CMM').tip, bul('TS-CMM').emreGelir, bul('TS-CMM').surum], ['BM', false, 1]);
    assert.deepEqual([bul('TS-TES').tip, bul('TS-TES').emreGelir, bul('TS-TES').surum], [null, false, 1]);
    assert.deepEqual([bul('TS-ORN-CPK').tip, bul('TS-ORN-CPK').emreGelir], ['CPK', true]);
    // Aynı kodlu şablon: adı, tipi ve maddeleri değişmez, madde eklenmez.
    assert.deepEqual(bul('TS-GM'), { kod: 'TS-GM', ad: 'ORN görsel', tip: null, emreGelir: false, surum: 1, maddeler: ['ORN madde · yok · uretim'] });
    // Yeni şablon tipine bağlanır, emre gelir, iki örnek maddeyle gelir.
    assert.deepEqual(bul('TS-GKK'), {
      kod: 'TS-GKK', ad: 'Giriş kalite kontrol', tip: 'GKK', emreGelir: true, surum: 1,
      maddeler: ['İrsaliye ve sertifikayı siparişle karşılaştır · onay · hazirlik · zorunlu', 'Örnek parçada kritik ölçüyü ölç · olcum · uretim · zorunlu'],
    });
    // Tipin emre gelen şablonu varsa yeni şablon tipe bağlanır ama emre gelmez; var olan emre gelmeye devam eder.
    assert.deepEqual([bul('TS-SKK').tip, bul('TS-SKK').emreGelir, bul('TS-SKK').maddeler.length], ['SKK', false, 2]);
    assert.deepEqual([bul('TS-ORN-SKK').tip, bul('TS-ORN-SKK').emreGelir], ['SKK', true]);
    assert.deepEqual([bul('TS-SVK').tip, bul('TS-SVK').emreGelir, bul('TS-SVK').maddeler.length], ['PKT', true, 2]);
    // Katalogda olmayan tip: şablon tipsiz gelir, emre gelmez.
    assert.deepEqual([bul('TS-MM').tip, bul('TS-MM').emreGelir, bul('TS-MM').maddeler.length], [null, false, 2]);

    // Aynı göç ikinci kez koşarsa hiçbir satır değişmez.
    const tekrar = goc.replace(SABLON_GOCU, '_rota_ilk_talimat_sablonlari_tekrar.sql').replace(/^\d+/, (d) => String(Number(d) + 1));
    await copyFile(join(GOC_KLASORU, goc), join(klasor, tekrar));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [tekrar]);
    assert.deepEqual(await sahip.sorgu<Satir>(SABLONLAR), sonra);
  });
});
