import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DENETIM_TABLO_ADLARI, denetimAlanAdi, denetimAlaniAdli, denetimTabloAdi } from '#paylasilan/denetim-adlari.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { kayitEtiketiKaydet, kayitEtiketleri } from './kayit-etiketleri.ts';

test('alan adı: tabloya özgü ad ortak adın önündedir; JSON alanı ve karşılıksız ad okunur yazılır', () => {
  assert.equal(denetimAlanAdi('uretim_emri', 'baslangic'), 'Planlanan başlangıç');
  assert.equal(denetimAlanAdi('vardiya', 'baslangic'), 'Başlangıç');
  assert.equal(denetimAlanAdi('malzeme_katalog_karti', 'kayit.cap'), 'Kart bilgisi: Cap');
  assert.equal(denetimAlanAdi('deneme', 'ic_kisim_adi'), 'İc kisim adi');
  assert.equal(denetimTabloAdi('deneme_tablosu'), 'Deneme tablosu');
});

describe('değişiklik defterinin adları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  before(async () => { ortam = await testVeritabaniKur('denetim_adlar'); });
  after(async () => { await ortam.kaldir(); });

  // Kişi iç tablo adı görmesin: deftere yeni bağlanan tablo adını da getirir.
  test('deftere yazan her tablonun ekranda adı vardır, adı olan tablo deftere yazar', async () => {
    const satirlar = await ortam.vt.sorgu<{ tablo: string }>(
      `SELECT DISTINCT c.relname AS tablo FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_class c ON c.oid = t.tgrelid
        WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace ORDER BY 1`,
    );
    assert.deepEqual(satirlar.map((s) => s.tablo), Object.keys(DENETIM_TABLO_ADLARI).sort());
  });

  test('anahtar sütunlarının hepsinin adı vardır', async () => {
    const satirlar = await ortam.vt.sorgu<{ alan: string }>(
      `SELECT DISTINCT a.attname AS alan FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_constraint k ON k.conrelid = t.tgrelid AND k.contype = 'p'
         JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = ANY(k.conkey)
         JOIN pg_class c ON c.oid = t.tgrelid WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace`,
    );
    assert.deepEqual(satirlar.map((s) => s.alan).filter((a) => !denetimAlaniAdli(a)), []);
  });

  // Bütün okuyucular gerçek şemada koşar: sahibi modülün sütunu değişirse sorgu burada düşer. Boş veritabanında karşılık yoktur.
  test('bağlı her okuyucu gerçek şemada koşar; olmayan kaydın etiketi yoktur', async () => {
    const UUID = '7f0c0e2a-1111-4222-8333-944445555666';
    const anahtarlar = await ortam.vt.sorgu<{ tablo: string; alan: string; tur: string }>(
      `SELECT DISTINCT c.relname AS tablo, a.attname AS alan, format_type(a.atttypid, NULL) AS tur
         FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'p' JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(k.conkey)
        WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace`,
    );
    const satirlar = anahtarlar.map(({ tablo, alan, tur }) => ({ tablo, anahtar: { [alan]: tur === 'uuid' ? UUID : tur === 'text' ? 'yok' : 2147483000 } }));
    assert.deepEqual(await kayitEtiketleri(ortam.vt, satirlar), satirlar.map(() => ({})));
  });

  test('ayar ekrandaki başlığıyla, rol adıyla, kişi ve rol ayrı ayrı etiketlenir; türü tutmayan anahtar sorguya gitmez', async () => {
    const rol = await ortam.vt.tek<{ id: number; ad: string }>('SELECT id, ad FROM rol ORDER BY id LIMIT 1');
    assert.ok(rol);
    const etiketler = await kayitEtiketleri(ortam.vt, [
      { tablo: 'ayar', anahtar: { anahtar: 'sevkiyat.fabrika-enlem' } },
      { tablo: 'ayar', anahtar: { anahtar: 'kaldirilmis.ayar' } },
      { tablo: 'rol_islemi', anahtar: { rol_id: rol.id, islem: 'denetim.oku' } },
      { tablo: 'rol', anahtar: { id: 'metin' } },
      { tablo: 'rol', anahtar: { id: 99999999999 } },
      { tablo: 'satin_alma_siparis', anahtar: { talep_id: 'uuid-degil', teklif_id: 5 } },
    ]);
    assert.deepEqual(etiketler, [
      { anahtar: { ad: AYAR_TANIMLARI['sevkiyat.fabrika-enlem'].baslik, yol: '/ayarlar' } }, {},
      { rol_id: { ad: rol.ad, yol: '/personel/sistem-yetkileri' } }, {}, {}, {},
    ]);
  });

  test('sayfadaki değerler okuyucu başına tek çağrıyla, yinelenmeden okunur; aynı alan iki kez bağlanamaz', async () => {
    const cagrilar: (readonly (number | string)[])[] = [];
    const oku = (_db: unknown, d: readonly (number | string)[]) => { cagrilar.push(d); return Promise.resolve(new Map(d.map((x) => [x, { ad: `N-${String(x)}`, yol: null }] as const))); };
    kayitEtiketiKaydet(['deneme_a.id', 'deneme_b.a_id'], 'sayi', oku);
    const e = await kayitEtiketleri(ortam.vt, [
      { tablo: 'deneme_a', anahtar: { id: 1 } }, { tablo: 'deneme_a', anahtar: { id: 1 } }, { tablo: 'deneme_b', anahtar: { a_id: 2, sira: 1 } },
    ]);
    assert.deepEqual(cagrilar, [[1, 2]]);
    assert.deepEqual(e, [{ id: { ad: 'N-1', yol: null } }, { id: { ad: 'N-1', yol: null } }, { a_id: { ad: 'N-2', yol: null } }]);
    assert.throws(() => { kayitEtiketiKaydet(['deneme_a.id'], 'sayi', oku); }, /iki kez/);
  });
});
