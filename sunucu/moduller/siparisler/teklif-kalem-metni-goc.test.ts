import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { talepSatirlari, teklifSurumleri } from './sorgular.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC_SONU = '_siparisler_teklif_kalem_aciklamasi.sql';
const TABLOLAR = ['siparisler_teklif_satiri', 'siparisler_teklif_surumu', 'siparisler_teklif_fiyati'] as const;

// 5044 D3 (T29): dolu tabloda göç; var olan kalem, fiyat ve toplam değişmez, yeni iki alan boş kalır.
describe('Teklif kaleminin açıklama ve müşteri kodu göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  let kisi = 0;
  let firma = 0;
  let malzeme = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const teklif = (): Promise<number> => {
    sayac += 1;
    return id("INSERT INTO siparisler_teklif (no, firma_id, baslik, olusturan_id) VALUES ($1, $2, 'ORN teklif', $3) RETURNING id", [`TK-2026-${String(900 + sayac)}`, firma, kisi]);
  };
  const satir = (teklifId: number, sira: number, miktar: string): Promise<number> =>
    id("INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar) VALUES ($1, $2, $3, 'ORN kalem', $4) RETURNING id", [teklifId, sira, malzeme, miktar]);
  const surum = async (teklifId: number, no: number, fiyatlar: readonly (readonly [number, string])[]): Promise<number> => {
    const v = await id('INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, iskonto_orani, olusturan_id) VALUES ($1, $2, 5, $3) RETURNING id', [teklifId, no, kisi]);
    for (const [s, f] of fiyatlar) await o().sahip.sorgu('INSERT INTO siparisler_teklif_fiyati (surum_id, satir_id, birim_fiyat) VALUES ($1, $2, $3)', [v, s, f]);
    return v;
  };
  // Göçün eklediği sütunlar dışında satırlar birebir aynı kalmalıdır.
  const dokum = async (): Promise<unknown[]> => {
    const sonuc: unknown[] = [];
    for (const t of TABLOLAR) sonuc.push(await o().sahip.sorgu(`SELECT to_jsonb(x) - 'aciklama' - 'musteri_kodu' AS s FROM ${t} x ORDER BY to_jsonb(x)::text COLLATE "C"`));
    return sonuc;
  };
  const kisitAdi = (ad: string) => (h: unknown): boolean => {
    assert.equal((h as { constraint?: string }).constraint, ad);
    return true;
  };

  before(async () => {
    ortam = await testSemasiAc('tkmetin');
    klasor = await mkdtemp(join(tmpdir(), 'tk-metin-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(GOC_SONU)) ?? '';
    assert.ok(goc, 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tkmetin', parola: 'dogru-parola-1' }));
    firma = await id("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, kisaltma) VALUES ('Deneme Müşteri', 'musteri', $1, 'DNM') RETURNING id", [kisi]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-tkmetin', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-tkmetin', com: { ad: 'Deneme' } }), kisi]))!.no;
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski teklifin kalemleri ve tutarı aynı kalır, iki alan boştur; boş, kırpılmamış ya da uzun metin yazılamaz', async () => {
    const t = await teklif();
    const [a, b] = [await satir(t, 1, '40'), await satir(t, 2, '7.5')];
    await surum(t, 1, [[a, '10'], [b, '20.25']]);
    // Sürümün kendi açıklaması da vardır; dökümden yalnız kalemin yeni alanı çıkar.
    const surumler = () => o().sahip.sorgu('SELECT to_jsonb(v) AS s FROM siparisler_teklif_surumu v ORDER BY v.id');
    const once = [await dokum(), await surumler()];
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [goc]);
    assert.deepEqual([await dokum(), await surumler()], once);
    const [satirlar, surumleri] = await o().vt.tx(async (db) => [await talepSatirlari(db, t), await teklifSurumleri(db, t)]);
    assert.deepEqual(satirlar.map((s) => [s.id, s.miktar, s.aciklama, s.musteri_kodu]), [[a, '40.000', null, null], [b, '7.500', null, null]]);
    assert.deepEqual(surumleri.map((v) => v.toplam), ['524.28']);

    const yaz = (sutun: string, deger: string) => o().sahip.sorgu(`UPDATE siparisler_teklif_satiri SET ${sutun} = $2 WHERE id = $1`, [a, deger]);
    for (const [sutun, azami] of [['aciklama', 400], ['musteri_kodu', 60]] as const) {
      for (const d of ['', ' ORN', 'x'.repeat(azami + 1)]) await assert.rejects(yaz(sutun, d), kisitAdi(`siparisler_teklif_satiri_${sutun}`));
      await yaz(sutun, 'x'.repeat(azami));
    }
  });
});
