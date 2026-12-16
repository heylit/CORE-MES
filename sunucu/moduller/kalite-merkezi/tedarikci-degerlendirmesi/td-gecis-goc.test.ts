import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
const GOC = '20261216044152_kalite_merkezi_td_gecis.sql';

// 4513 D6 (KURGU madde 6a): eski Kalite tedarikçi kaydı firma durumuna bugünkü eşlemeyle kopyalanır (firmaId, yoksa kod, yoksa ad;
// Türkçe küçük harf; en kısıtlayıcı); durum satırı olan firma ve geçersiz onay atlanır; ikinci koşu bir şey değiştirmez. Veri uydurmadır.
describe('Tedarikçi değerlendirme geçiş göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let kisi = 0;
  let kisi2 = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const firma = async (ad: string, kod: string | null) =>
    (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, kod, tur, olusturan_id) VALUES ($1, $2, 'tedarikci', $3) RETURNING id", [ad, kod, kisi]))!.id;
  const kayit = (kimlik: string, govde: object, kim = kisi) =>
    o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('sup', $1, $2, $3)", [kimlik, JSON.stringify(govde), kim]);
  const durumlar = async () => new Map((await o().sahip.sorgu<{ firma_id: number; durum: string; kaynak: string; kisi_id: number; zaman: string }>(
    "SELECT firma_id, durum, kaynak, kisi_id, to_char(zaman AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS zaman FROM kalite_merkezi_td_durum")).map((d) => [d.firma_id, d]));

  before(async () => {
    ortam = await testSemasiAc('kmtdg');
    klasor = await mkdtemp(join(tmpdir(), 'km-td-gecis-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    // Hedeften sonraki göçler hedefin önüne sıralanan adla kopyalanır (karne-geri-doldurma-goc.test.ts ile aynı yol).
    const onune = `${String(BigInt(GOC.slice(0, 14)) - 1n)}_`;
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    for (const ad of hepsi.filter((a) => a > GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, `${onune}${ad}`));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdg-yon', parola: 'dogru-parola-1' }));
    kisi2 = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kalite', kullaniciAdi: 'tdg-kal', parola: 'dogru-parola-1' }));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('firmaId, kod ve Türkçe adla eşler; en kısıtlayıcı durum ve son değiştiren; dolu satıra ve geçersiz onaya dokunmaz; ikinci koşu boş', async () => {
    const kimlikli = await firma('Deneme Kimlikli', 'ORN-K1');
    const kodlu = await firma('Deneme Kodlu', 'ORN-K2');
    const adli = await firma('IŞIK DENEME', null);
    const iki = await firma('Deneme İki Kayıt', 'ORN-K4');
    const dolu = await firma('Deneme Dolu', 'ORN-K5');
    const gecersiz = await firma('Deneme Geçersiz', 'ORN-K6');
    const baska = await firma('Deneme Başka', 'ORN-K7');
    await kayit('S1', { firmaId: kimlikli, kod: 'ORN-K7', ad: 'Deneme Başka', onay: 'Şartlı onaylı' });
    await kayit('S2', { kod: ' orn-k2 ', ad: 'Farklı Ad', onay: 'Onaylı' });
    await kayit('S3', { kod: '', ad: 'ışık deneme', onay: 'Aday' });
    await kayit('S4', { kod: 'ORN-K4', ad: 'x', onay: 'Onaylı' });
    await kayit('S5', { kod: 'ORN-K4', ad: 'y', onay: 'Askıda' }, kisi2);
    await kayit('S6', { kod: 'ORN-K5', ad: 'z', onay: 'Askıda' });
    await kayit('S7', { kod: 'ORN-K6', ad: 'z', onay: 'Belirsiz' });
    // Risk D6-3: bölünmez boşluk da kırpılır; Risk D6-1: zaman kaydın değiştiği andır (kategori askısının tarihi).
    const nbsp = await firma('Deneme Nbsp', null);
    await kayit('S8', { kod: '', ad: '\u00a0deneme nbsp\u00a0', onay: 'Askıda' });
    await o().sahip.sorgu("UPDATE kalite_merkezi_belge SET degisti = '2026-11-03T10:00:00Z' WHERE koleksiyon = 'sup' AND kimlik IN ('S5', 'S8')");
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, kisi_id) VALUES ($1, 'onayli', 'degerlendirme', $2)", [dolu, kisi]);
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [GOC]);
    const d = await durumlar();
    assert.equal(d.get(kimlikli)?.durum, 'sartli_onayli');
    assert.equal(d.has(baska), false, 'firmaId olan kayıt yalnız o firmaya bağlanır');
    assert.equal(d.get(kodlu)?.durum, 'onayli');
    assert.equal(d.get(adli)?.durum, 'aday');
    assert.equal(d.get(iki)?.durum, 'askida');
    assert.equal(d.get(iki)?.zaman, '2026-11-03 10:00');
    assert.deepEqual([d.get(nbsp)?.durum, d.get(nbsp)?.zaman], ['askida', '2026-11-03 10:00']);
    assert.equal(d.get(iki)?.kisi_id, kisi2);
    assert.equal(d.get(dolu)?.kaynak, 'degerlendirme');
    assert.equal(d.has(gecersiz), false);
    assert.equal(d.get(kodlu)?.kaynak, 'gecis');
    const gecmis = await o().sahip.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_td_durum_gecmisi WHERE kaynak = 'gecis'");
    assert.equal(gecmis[0]?.n, 5);
    // İkinci koşu: aynı dosya en sona sıralanan adla yeniden uygulanır.
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, `29991231235959_${GOC}`));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [`29991231235959_${GOC}`]);
    assert.equal((await o().sahip.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_td_durum_gecmisi WHERE kaynak = 'gecis'"))[0]?.n, 5);
    assert.equal((await durumlar()).size, d.size);
  });
});
