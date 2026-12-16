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
const GOC = '20261216103000_kalite_merkezi_td_kalite_bilgisi.sql';

// 4524 D3 (karar 1 a): eski Kalite tedarikçi kaydının kalite alanları firma kimliğiyle kopyalanır. Eşleme 4513 D6 (firmaId, yoksa kod,
// yoksa Türkçe ad); birleşim onaylı listeninki (kritiklik en yükseği, sertifika birleşimi, bitiş en yakını, denetim en sonu), tek değerli
// metin en son değişen dolu kayıttan; bağsız kayıt kopyalanmaz (tablo yeni açıldığı için göç ikinci kez koşmaz). Veri uydurmadır.
describe('Tedarikçi kalite bilgisi göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let kisi = 0;
  let kisi2 = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const firma = async (ad: string, kod: string | null, tur = 'tedarikci') =>
    (await o().sahip.tek<{ id: number }>('INSERT INTO musteri_tedarikci_firma (ad, kod, tur, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [ad, kod, tur, kisi]))!.id;
  const kayit = (kimlik: string, govde: object, kim = kisi) =>
    o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('sup', $1, $2, $3)", [kimlik, JSON.stringify(govde), kim]);
  interface Satir {
    firma_id: number; kritiklik: string | null; yetkili_distributor: string | null; sertifikalar: string[]; sertifika_bitisi: string | null;
    son_denetim: string | null; kalite_irtibati: string | null; flow_down_notu: string | null; kaynak: string; kisi_id: number | null;
  }
  const satirlar = async () => new Map((await o().sahip.sorgu<Satir>(
    `SELECT firma_id, kritiklik, yetkili_distributor, sertifikalar, sertifika_bitisi::text, son_denetim::text, kalite_irtibati, flow_down_notu, kaynak, kisi_id
     FROM kalite_merkezi_td_kalite_bilgisi`)).map((d) => [d.firma_id, d]));
  const kaynaklar = async () => (await o().sahip.sorgu<{ k: string }>(
    "SELECT kayit_kimligi || '>' || firma_id AS k FROM kalite_merkezi_td_kalite_bilgisi_kaynagi ORDER BY 1")).map((r) => r.k);

  before(async () => {
    ortam = await testSemasiAc('kmtdk');
    klasor = await mkdtemp(join(tmpdir(), 'km-td-kalite-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    const onune = `${String(BigInt(GOC.slice(0, 14)) - 1n)}_`;
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    for (const ad of hepsi.filter((a) => a > GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, `${onune}${ad}`));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdk-yon', parola: 'dogru-parola-1' }));
    kisi2 = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kalite', kullaniciAdi: 'tdk-kal', parola: 'dogru-parola-1' }));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eşler ve birleştirir; bağsız kaydı kopyalamaz; eski kayda dokunmaz', async () => {
    const kimlikli = await firma('Deneme Kimlikli', 'ORN-K1');
    const baska = await firma('Deneme Başka', 'ORN-K7');
    const iki = await firma('Deneme İki Kayıt', 'ORN-K4');
    const adli = await firma('IŞIK DENEME', null);
    const musteri = await firma('Bağsız Kayıt', null, 'musteri');
    const kodFarkli = await firma('x', 'ORN-K8');
    await kayit('S1', { firmaId: kimlikli, kod: 'ORN-K7', ad: 'Deneme Başka', kritik: 'Standart', yetkili: 'Evet', serts: ['ISO 9001', ' '], sertBitis: '2027-03-01',
      sonDenetim: '2026-05-01', iletisim: ' ORN irtibat ', not: 'ORN flow-down' });
    await kayit('S4', { kod: 'ORN-K4', ad: 'x', kritik: 'Standart', serts: ['ISO 9001'], sertBitis: '2027-06-01', sonDenetim: '2026-01-01', not: 'eski not' });
    await kayit('S5', { kod: 'ORN-K4', ad: 'y', kritik: 'Kritik', serts: ['AS9100', 7], sertBitis: '2027-02-01', sonDenetim: '2025-12-01', not: 'yeni not', iletisim: '' }, kisi2);
    await kayit('S6', { kod: '', ad: 'ışık deneme', kritik: 'Bilinmez', yetkili: 'Belki', sertBitis: '01.02.2027' });
    await kayit('S9', { kod: 'ORN-YOK', ad: 'Bağsız Kayıt', kritik: 'Kritik' });
    await o().sahip.sorgu("UPDATE kalite_merkezi_belge SET degisti = '2026-11-03T10:00:00Z' WHERE koleksiyon = 'sup' AND kimlik = 'S4'");
    await o().sahip.sorgu("UPDATE kalite_merkezi_belge SET degisti = '2026-11-05T10:00:00Z' WHERE koleksiyon = 'sup' AND kimlik = 'S5'");
    const onceki = await o().sahip.sorgu("SELECT kimlik, govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'sup' ORDER BY kimlik");
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [GOC]);
    const s = await satirlar();
    assert.deepEqual(s.get(kimlikli), {
      firma_id: kimlikli, kritiklik: 'Standart', yetkili_distributor: 'Evet', sertifikalar: ['ISO 9001'], sertifika_bitisi: '2027-03-01', son_denetim: '2026-05-01',
      kalite_irtibati: 'ORN irtibat', flow_down_notu: 'ORN flow-down', kaynak: 'gecis', kisi_id: kisi,
    });
    assert.equal(s.has(baska), false, 'firmaId olan kayıt yalnız o firmaya bağlanır');
    assert.deepEqual(s.get(iki), {
      firma_id: iki, kritiklik: 'Kritik', yetkili_distributor: null, sertifikalar: ['AS9100', 'ISO 9001'], sertifika_bitisi: '2027-02-01', son_denetim: '2026-01-01',
      kalite_irtibati: null, flow_down_notu: 'yeni not', kaynak: 'gecis', kisi_id: kisi2,
    });
    assert.deepEqual(s.get(adli), {
      firma_id: adli, kritiklik: null, yetkili_distributor: null, sertifikalar: [], sertifika_bitisi: null, son_denetim: null,
      kalite_irtibati: null, flow_down_notu: null, kaynak: 'gecis', kisi_id: kisi,
    });
    assert.equal(s.has(musteri), false, 'yalnız müşteri olan firma eşleşmez');
    assert.equal(s.has(kodFarkli), false, 'iki tarafta kod varsa ad eşlemesi yapılmaz');
    assert.equal(s.size, 3, 'bağsız kayıt kopyalanmaz');
    assert.deepEqual(await kaynaklar(), [`S1>${kimlikli}`, `S4>${iki}`, `S5>${iki}`, `S6>${adli}`]);
    assert.deepEqual(await o().sahip.sorgu("SELECT kimlik, govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'sup' ORDER BY kimlik"), onceki, 'eski kayıt değişmez');

  });

  test('kısıtlar: geçersiz kritiklik ve boş irtibat reddedilir; kaynak defteri değişmez', async () => {
    const f = await firma('Deneme Kısıt', 'ORN-KS');
    await assert.rejects(o().sahip.sorgu("INSERT INTO kalite_merkezi_td_kalite_bilgisi (firma_id, kritiklik, kaynak) VALUES ($1, 'Orta', 'elle')", [f]),
      /kalite_merkezi_td_kalite_bilgisi_kritiklik/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO kalite_merkezi_td_kalite_bilgisi (firma_id, kalite_irtibati, kaynak) VALUES ($1, '  ', 'elle')", [f]),
      /kalite_merkezi_td_kalite_bilgisi_irtibat/);
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_td_kalite_bilgisi (firma_id, kritiklik, kaynak) VALUES ($1, 'Kritik', 'elle')", [f]);
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_td_kalite_bilgisi_kaynagi (kayit_kimligi, firma_id) VALUES ('SX', $1)", [f]);
    await assert.rejects(o().sahip.sorgu("DELETE FROM kalite_merkezi_td_kalite_bilgisi_kaynagi WHERE kayit_kimligi = 'SX'"));
  });
  test('ikinci koşu: satırlar ve kaynak defteri aynı kalır; elle yazılmış satır ezilmez', async () => {
    const elle = await firma('Deneme Elle', 'ORN-K10');
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_td_kalite_bilgisi (firma_id, kritiklik, kaynak) VALUES ($1, 'Standart', 'elle')", [elle]);
    await kayit('S10', { kod: 'ORN-K10', ad: 'Deneme Elle', kritik: 'Kritik', serts: ['AS9100'] });
    const iki = (await o().sahip.tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE kod = 'ORN-K4'"))!.id;
    await o().sahip.sorgu("UPDATE kalite_merkezi_td_kalite_bilgisi SET kritiklik = 'Önemli', kaynak = 'elle' WHERE firma_id = $1", [iki]);
    const onceSatir = await satirlar();
    const onceKaynak = await kaynaklar();
    const ikinci = `29991231235959_${GOC.slice(15)}`;
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, ikinci));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [ikinci]);
    assert.deepEqual(await satirlar(), onceSatir);
    assert.equal(onceSatir.get(elle)?.kritiklik, 'Standart');
    assert.equal(onceSatir.get(iki)?.kritiklik, 'Önemli');
    assert.deepEqual(await kaynaklar(), onceKaynak);
  });
});
