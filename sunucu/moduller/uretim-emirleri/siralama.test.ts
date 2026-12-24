import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { bitenEmirlerSorgusu, kapanislarSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { BitenEmirlerSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kapanisCozucusuKaydet, kapanislar } from './kapanis.ts';
import { bitenEmirler } from './servis.ts';

// 4814 D2c: biten emirler ve kapanış kuyruğu her izinli sütunda sunucuda, bütün listede sıralanır. Veriler uydurmadır.
interface Satir { no: string; parcaNo: string; parcaAd: string; adet: number; saglam: number | null; teslim: string | null; durum: 'bitti' | 'iptal'; gun: number; kapanis: 'yok' | 'eksik' | 'iki-onay' | 'mudur' | 'tamam' }
const SATIRLAR: readonly Satir[] = [
  { no: 'ORN-10', parcaNo: 'P-2', parcaAd: 'ORN Zımba', adet: 9, saglam: 9, teslim: '2027-01-02', durum: 'bitti', gun: 1, kapanis: 'eksik' },
  { no: 'ORN-2', parcaNo: 'P-10', parcaAd: 'ORN Çelik', adet: 100, saglam: 20, teslim: '2026-12-31', durum: 'bitti', gun: 3, kapanis: 'iki-onay' },
  { no: 'ORN-1', parcaNo: 'P-1', parcaAd: 'ORN Cıvata', adet: 20, saglam: 3, teslim: null, durum: 'bitti', gun: 2, kapanis: 'mudur' },
  { no: 'ORN-3', parcaNo: 'P-3', parcaAd: 'ORN Şase', adet: 5, saglam: 0, teslim: '2026-12-01', durum: 'bitti', gun: 5, kapanis: 'tamam' },
  { no: 'ORN-4', parcaNo: 'P-4', parcaAd: 'ORN Sac', adet: 6, saglam: 6, teslim: '2026-12-02', durum: 'bitti', gun: 4, kapanis: 'tamam' },
  { no: 'ORN-5', parcaNo: 'P-5', parcaAd: 'ORN Pim', adet: 7, saglam: null, teslim: null, durum: 'iptal', gun: 6, kapanis: 'yok' },
];

describe('üretim emri listelerinin sıralaması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const kimlik = new Map<string, number>();
  let onceki: ReturnType<typeof kapanisCozucusuKaydet> = null;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_emirleri_siralama');
    const kisi = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yazan', kullaniciAdi: 'orn-emir-siralama', parola: 'dogru-parola-1' }));
    const s = o().sahip;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-IM', 'ORN İş merkezi') RETURNING id"))!.id;
    const ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-IST', 'ORN İstasyon', $1) RETURNING id", [im]))!.id;
    for (const e of SATIRLAR) {
      const id = (await s.tek<{ id: number }>(
        `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, saglam_adet, teslim, durum, acan_id, istasyon_id, baslama, bitis, iptal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $10, now() - interval '30 days', CASE WHEN $7 = 'bitti' THEN now() - make_interval(days => $9) END, CASE WHEN $7 = 'iptal' THEN now() END) RETURNING id`,
        [e.no, e.parcaNo, e.parcaAd, e.adet, e.saglam, e.teslim, e.durum, kisi, e.gun, ist]))!.id;
      kimlik.set(e.no, id);
      if (e.kapanis === 'yok') continue;
      const kalite = e.kapanis === 'mudur' || e.kapanis === 'tamam' ? kisi : null;
      const mudur = e.kapanis === 'tamam' ? kisi : null;
      await s.sorgu(
        `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, kalite_kisi_id, kalite_zamani, mudur_kisi_id, mudur_zamani, tamamlanma)
         VALUES ($1, $2, $3::int, CASE WHEN $3::int IS NOT NULL THEN now() END, $4::int, CASE WHEN $4::int IS NOT NULL THEN now() END, CASE WHEN $2 = 'tamam' THEN now() - make_interval(days => $5) END)`,
        [id, e.kapanis === 'tamam' ? 'tamam' : 'acik', kalite, mudur, e.gun]);
    }
    onceki = kapanisCozucusuKaydet('ncr', (_db, idler) => Promise.resolve(new Map(idler.map((id) => [id, { durum: id === kimlik.get('ORN-10') ? 'eksik' as const : 'tamam' as const, ayrinti: null }]))));
  });
  after(async () => { kapanisCozucusuKaydet('ncr', onceki); await ortam?.kaldir(); });

  const biten = (s: BitenEmirlerSorgusu) => o().vt.tx(async (db) => (await bitenEmirler(db, { durum: null, ara: null }, true, bitenEmirlerSorgusu.parse(s))).satirlar);
  const kuyruk = (s: Record<string, unknown>) => o().vt.tx(async (db) => (await kapanislar(db, kapanislarSorgusu.parse(s))));
  const bitenNo = async (sirala: NonNullable<BitenEmirlerSorgusu['sirala']>, yon: 'artan' | 'azalan') => (await biten({ sirala, yon })).map((e) => e.emirNo.slice(4));
  const kuyrukNo = async (s: Record<string, unknown>) => (await kuyruk(s)).satirlar.map((e) => e.emirNo.slice(4));

  test('biten emirler: emir ve malzeme no doğal sayı, adet büyüklük; terminsiz ve iptal (sağlamsız) emir iki yönde de sonda', async () => {
    assert.deepEqual((await biten({})).map((e) => e.emirNo.slice(4)), ['5', '4', '3', '1', '2', '10'], 'sıralama istenmeyince son açılan önce');
    assert.deepEqual(await bitenNo('emirNo', 'artan'), ['1', '2', '3', '4', '5', '10']);
    assert.deepEqual(await bitenNo('parca', 'artan'), ['1', '10', '3', '4', '5', '2']);
    assert.deepEqual(await bitenNo('adet', 'azalan'), ['2', '1', '10', '5', '4', '3']);
    assert.deepEqual((await bitenNo('termin', 'artan')).slice(0, 4), ['3', '4', '2', '10']);
    assert.deepEqual((await bitenNo('termin', 'azalan')).slice(0, 4), ['10', '2', '4', '3']);
    assert.deepEqual(await bitenNo('saglam', 'azalan'), ['2', '10', '4', '1', '3', '5']);
    assert.equal((await bitenNo('saglam', 'artan')).at(-1), '5');
  });

  test('açık kapanışlar: bekleme uzun ve kısa, parça Türkçe harf; aşama önce eksikli belge, sonra iki onay, sonra tek onay', async () => {
    assert.deepEqual(await kuyrukNo({}), ['2', '1', '10'], 'sıralama istenmeyince en eski biten önce');
    assert.deepEqual(await kuyrukNo({ sirala: 'bekleme', yon: 'azalan' }), ['2', '1', '10']);
    assert.deepEqual(await kuyrukNo({ sirala: 'bekleme' }), ['10', '1', '2']);
    assert.deepEqual(await kuyrukNo({ sirala: 'parca' }), ['1', '2', '10'], 'Cıvata, Çelik, Zımba');
    assert.deepEqual(await kuyrukNo({ sirala: 'emir', yon: 'azalan' }), ['10', '2', '1']);
    assert.deepEqual(await kuyrukNo({ sirala: 'adet', yon: 'azalan' }), ['2', '10', '1']);
    assert.deepEqual(await kuyrukNo({ sirala: 'asama' }), ['10', '2', '1']);
    assert.deepEqual(await kuyrukNo({ sirala: 'asama', yon: 'azalan' }), ['1', '2', '10']);
  });

  test('onay süzgeci bütün listede çalışır: toplam yalnız o onayı bekleyenlerdir', async () => {
    const kalite = await kuyruk({ asama: 'onay', onay: 'kalite', sayfaBoyu: 1 });
    assert.deepEqual([kalite.toplam, kalite.satirlar.map((x) => x.emirNo)], [1, ['ORN-2']]);
    const mudur = await kuyruk({ asama: 'onay', onay: 'mudur', sayfaBoyu: 1, sayfa: 2 });
    assert.deepEqual([mudur.toplam, mudur.satirlar.map((x) => x.emirNo)], [2, ['ORN-1']]);
  });

  test('tamamlanan kapanışlar: sonuç sırası tamamlandı, sağlamsız; sıralama istenmeyince son tamamlanan önce', async () => {
    assert.deepEqual(await kuyrukNo({ asama: 'tamam' }), ['4', '3']);
    assert.deepEqual(await kuyrukNo({ asama: 'tamam', sirala: 'asama', yon: 'azalan' }), ['3', '4']);
    assert.deepEqual(await kuyrukNo({ asama: 'tamam', sirala: 'parca', yon: 'azalan' }), ['3', '4'], 'Şase, Sac');
  });

  test('her izinli alan iki yönde sayfalanınca satır yinelenmez ve kaybolmaz', async () => {
    await siralamaSayfalariniDene(bitenEmirlerSorgusu.shape.sirala.unwrap().options, [...kimlik.values()], async (s) => ({ satirlar: await biten(s as BitenEmirlerSorgusu) }));
    for (const [asama, nolar] of [[undefined, ['ORN-10', 'ORN-2', 'ORN-1']], ['tamam', ['ORN-3', 'ORN-4']]] as const) {
      await siralamaSayfalariniDene(kapanislarSorgusu.shape.sirala.unwrap().options, nolar.map((n) => kimlik.get(n)!),
        async (s) => ({ satirlar: (await kuyruk({ ...s, ...(asama === undefined ? {} : { asama }) })).satirlar.map((x) => ({ id: x.uretimEmriId })) }));
    }
  });
});
