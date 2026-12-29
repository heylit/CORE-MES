import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { malzemeAra, tamKodluKartlar } from './servis.ts';

// İndeks ifadeleri sorgudaki ifadelerle birebir aynı değilse planlayıcı indeksi sessizce bırakır ve arama tam taramaya döner.
// Arama sorguları gerçek yoldan (malzemeAra) yakalanır ve aynı parametrelerle EXPLAIN edilir. Küçük tabloda planlayıcı
// sıralı taramayı ya da başka indeksi seçer; bu yüzden katalog sentetik satırlarla doldurulur. VACUUM, GIN'in bekleyen listesini
// indekse yazar: liste doluyken planlayıcı indeksi pahalı sayar ve sıralı taramayı seçer.
const SATIR = 20_000;
const PARCA = 2_000;
const INDEKSLER = ['stok_kodu', 'ad', 'eski_kod', 'tkod', 'onceki_kod'].map((s) => `malzemeler_malzeme_katalog_karti_${s}_trgm`);
describe('malzemeler arama indeksi (kart #1244, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  before(async () => {
    ortam = await testVeritabaniKur('malzemeindeks');
    const kisi = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme İndeks', kullaniciAdi: 'ix-yonetici', parola: 'dogru-parola-1' }));
    await vt().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HM-IX-', $1)", [SATIR + 1]);
    // Her satır beş trigram indeksine yazılır; tek komutta 20 bin satır yükte sorgu süre sınırını aşıyordu. Parçalar sınırın çok altında kalır.
    for (let ilk = 1; ilk <= SATIR; ilk += PARCA) {
      await vt().sorgu(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         SELECT 'ix' || i, 'hammadde', 'HM-IX-', i, 'aktif',
                jsonb_build_object('com', jsonb_build_object('ad', 'Deneme çubuk ' || i, 'eskiKod', 'E-' || i, 'tkod', 'T-' || i)), $1, $1
           FROM generate_series($2::int, $3::int) AS i`, [kisi, ilk, Math.min(ilk + PARCA - 1, SATIR)]);
    }
    await ortam.sahip.sorgu('VACUUM ANALYZE malzeme_katalog_karti');
  });
  after(async () => { await ortam?.kaldir(); });

  async function planlar(metin: string, ara: (db: Db) => Promise<unknown> = (db) => malzemeAra(db, { metin, sayfa: 1 }), sorguSayisi = 2): Promise<string[]> {
    const yakalanan: { sql: string; p: readonly unknown[] }[] = [];
    const kaydeden: Db = {
      sorgu: async (sql, p = []) => { yakalanan.push({ sql, p }); return []; },
      tek: async (sql, p = []) => { yakalanan.push({ sql, p }); return null; },
    };
    await ara(kaydeden);
    // Deneme işareti okuması (ayarlar, 3395 madde 2) kataloğa dokunmaz; plana yalnız liste ve sayım girer.
    const katalog = yakalanan.filter((q) => q.sql.includes('malzeme_katalog_karti'));
    assert.equal(katalog.length, sorguSayisi);
    return vt().tx(async (db) => {
      const sonuc: string[] = [];
      for (const { sql, p } of katalog) {
        const satirlar = await db.sorgu<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`, p);
        sonuc.push(satirlar.map((s) => s['QUERY PLAN']).join('\n'));
      }
      return sonuc;
    });
  }

  test('kodda ya da adda geçen metin araması (liste ve sayım) beş trigram indeksini kullanır', async () => {
    for (const plan of await planlar('çubuk 1234')) {
      for (const ad of INDEKSLER) assert.ok(plan.includes(ad), `${ad}\n${plan}`);
      assert.doesNotMatch(plan, /Seq Scan on malzeme_katalog_karti/, plan);
    }
  });

  test('seçici rakamlı arama kart no ile birlikte yine indekse düşer', async () => {
    for (const plan of await planlar('987654')) {
      for (const ad of INDEKSLER) assert.ok(plan.includes(ad), `${ad}\n${plan}`);
      assert.match(plan, /malzeme_katalog_karti_no_tek/, plan);
      assert.doesNotMatch(plan, /Seq Scan on malzeme_katalog_karti/, plan);
    }
  });

  test('5441: tam kod araması kodların indekslerini kullanır; kartı stok, eski, tedarikçi ya da önceki kodundan bulur', async () => {
    for (const plan of await planlar('', (db) => tamKodluKartlar(db, 'E-12345'), 1)) {
      for (const ad of INDEKSLER.filter((i) => !i.endsWith('_ad_trgm'))) assert.ok(plan.includes(ad), `${ad}\n${plan}`);
      assert.doesNotMatch(plan, /Seq Scan on malzeme_katalog_karti/, plan);
    }
    const { sahip } = ortam!;
    await sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(jsonb_set(kayit, '{com,eskiKod}', '" Eİ_7%x "'), '{com,tkod}', '"T-7"') WHERE kimlik = 'ix7'`);
    await sahip.sorgu(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, onceki_kodlar)
      SELECT 'ix-onceki', tur, onek, $1::int + 1, onay_durumu, '{}', acan_kisi_id, guncelleyen_kisi_id, ARRAY['ESKI-8', 'IŞ 9'] FROM malzeme_katalog_karti WHERE kimlik = 'ix8'`, [SATIR]);
    const bul = async (kod: string) => (await vt().sorgu<{ kimlik: string }>('SELECT kimlik FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) ORDER BY array_position($1::int[], no)', [await vt().tx((db) => tamKodluKartlar(db, kod))])).map((k) => k.kimlik);
    const stokKodu = (await sahip.tek<{ kod: string }>("SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE kimlik = 'ix7'"))!.kod;
    assert.deepEqual(await Promise.all([stokKodu.toLowerCase(), 'ei_7%X', 't-7', 'iş 9', 'eski-8', 'E-1234', 'ESKI-8 IŞ', 'E-', '_-7', ' '].map(bul)),
      [['ix7'], ['ix7'], ['ix7'], ['ix-onceki'], ['ix-onceki'], ['ix1234'], [], [], [], []]);
  });
});
