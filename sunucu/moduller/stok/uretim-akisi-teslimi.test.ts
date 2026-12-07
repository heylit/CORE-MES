import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { kisitIhlali } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4248 G5 (STK-UA4): akıştan gönderilen teslimin izi. Rota dışı iz gerekçesiz yazılmaz, rota içi iz gerekçe taşımaz; iz değişmez,
// silinmez ve izi olan teslim silinemez. Veriler uydurmadır.
describe('stok_uretim_akisi_teslimi kısıtları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let teslim = 0;
  let sira = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function teslimAc(): Promise<number> {
    const { sahip } = o();
    sira += 1;
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'UA-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ua-${String(sira)}`, sira, JSON.stringify({ id: `ua-${String(sira)}`, com: { ad: 'Deneme parça' } }), kisi]))!.no;
    const depo = (await sahip.tek<{ id: number }>('INSERT INTO stok_depo (kod, ad) VALUES ($1, $2) RETURNING id', [`UA${String(sira)}`, 'Deneme depo']))!.id;
    const konum = async (kod: string): Promise<number> => (await sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, $2, 'depo_zemini', 'Deneme zemin') RETURNING id", [depo, kod]))!.id;
    const kaynak = await konum(`UA${String(sira)}-01`);
    const hedef = await konum(`UA${String(sira)}-02`);
    return (await sahip.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id)
       VALUES ($1, $2, $3, 1, $4, $5, NULL, $6) RETURNING id`, [`T-UA-${String(sira)}`, `ua-teslim-${String(sira)}`, kart, kaynak, hedef, kisi]))!.id;
  }

  const izYaz = (teslimId: number, rotaDisi: boolean, gerekce: string | null) => o().sahip.sorgu(
    `INSERT INTO stok_uretim_akisi_teslimi (teslim_id, uretim_emri_id, kaynak_is_emri_id, rota_disi, gerekce, kisi_id)
     VALUES ($1, 7, 11, $2, $3, $4)`, [teslimId, rotaDisi, gerekce, kisi]);
  const reddeder = async (is: Promise<unknown>, kisit: string): Promise<void> => {
    await assert.rejects(is, (h: unknown) => String((h as { constraint?: string }).constraint ?? (h as Error).message).includes(kisit));
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_ua_teslimi');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'uateslim', parola: 'dogru-parola-1' }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UA-', 0)");
    teslim = await teslimAc();
  });
  after(async () => { await ortam?.kaldir(); });

  test('STK-UA4: rota dışı iz gerekçe ister, rota içi iz gerekçe taşımaz; boş ve kırpılmamış gerekçe reddedilir', async () => {
    await reddeder(izYaz(teslim, true, null), 'stok_uretim_akisi_teslimi_gerekceli');
    await reddeder(izYaz(teslim, false, 'ORN gerekçe'), 'stok_uretim_akisi_teslimi_gerekceli');
    await reddeder(izYaz(teslim, true, ' ORN boşluklu '), 'stok_uretim_akisi_teslimi_gerekce_bicimi');
    await reddeder(izYaz(teslim, true, 'ab'), 'stok_uretim_akisi_teslimi_gerekce_bicimi');
    await izYaz(teslim, true, 'ORN ara alana alındı');
    const rotaIci = await teslimAc();
    await izYaz(rotaIci, false, null);
    const satir = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_uretim_akisi_teslimi');
    assert.equal(satir?.n, 2);
  });

  test('STK-UA4: iz değişmez ve silinmez; izi olan teslim silinemez; teslim başına tek iz', async () => {
    await assert.rejects(o().sahip.sorgu("UPDATE stok_uretim_akisi_teslimi SET gerekce = 'ORN değişti' WHERE teslim_id = $1", [teslim]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_uretim_akisi_teslimi WHERE teslim_id = $1', [teslim]));
    await reddeder(o().sahip.sorgu('DELETE FROM stok_teslim WHERE id = $1', [teslim]), 'stok_uretim_akisi_teslimi_teslim');
    // RESTRICT anahtarı (kisit-restrict listesi): sınır katmanında 409 BAGIMLI_KAYIT olur, 500 değil; izsiz teslim silinir.
    const ihlal = kisitIhlali(await o().sahip.sorgu('DELETE FROM stok_teslim WHERE id = $1', [teslim]).catch((h: unknown) => h));
    assert.deepEqual([ihlal?.hata.kod, ihlal?.hata.durum, ihlal?.iz.kisit], ['BAGIMLI_KAYIT', 409, 'stok_uretim_akisi_teslimi_teslim']);
    const izsiz = await teslimAc();
    await o().sahip.sorgu('DELETE FROM stok_teslim WHERE id = $1', [izsiz]);
    await reddeder(izYaz(teslim, false, null), 'stok_uretim_akisi_teslimi_pkey');
  });
});
