import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5459 dilim 2B: bölünen işin fasondan dönen parçası (5514) ve fasondaki operasyonun kendi malzemesi (5517) müşterinin lotundansa. Veriler uydurmadır (ORN-).
describe('stok: müşterinin partisi fason dönüşünde (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = ilkAdimOrtami('stok_musteri_partisi_fason');
  const { istek, o } = t;
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  let sira = 0;
  before(async () => { await t.karantinaAc(); });
  const lotAkisi = (acik: boolean) => o().sahip.sorgu(
    "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $2::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [t.yonetici(), JSON.stringify(acik)]);
  const firma = async (): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, t.yonetici()]))!.id;
  // İşin müşterisi projesinden okunur; kartta iki tedarik yolu birlikte seçilidir.
  const musterisi = async (emir: number, malzemeId: number, f: number): Promise<void> => {
    const p = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.MF${String(sira += 1)}`, f, t.yonetici()]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [emir, p]);
    await o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [malzemeId]);
  };
  const sahipYaz = (parti: number, f: number) => o().sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) VALUES ($1, $2, $3)', [parti, f, t.yonetici()]);
  const kolAc = async (x: Is, op: number, adet: number): Promise<Is> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(await t.adimi(x.k.id, op))}/kismi-fason`, { adet, firmaId: x.firma, surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const id = (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id]))!.id;
    return { ...x, isEmriId: await t.adimi(id, op), k: { ...x.k, id } };
  };

  for (const [kontrol, hal] of [['karantina', 'karar_bekliyor'], ['rota', 'serbest']] as const) test(`ana işin müşteri lotunda fasona giden kolun dönüşü kısım kısım yazılır; parça aynı lotta kalır (${kontrol})`, async () => {
    await lotAkisi(true);
    testAcilisKontrolModeli(kontrol);
    const a = await firma(), k = await t.kur({ stok: '0' }).finally(() => testAcilisKontrolModeli('karantina')), x: Is = { k, firma: await t.fasonFirmasi(), isEmriId: 0 };
    await musterisi(k.id, k.ham, a);
    const lot = await t.uretimLotuKoy(x, '45', 9);
    await sahipYaz(lot.partiId, a);
    await t.lotaSay(x, lot.id, 9);
    const kol = await kolAc(x, 20, 4);
    assert.equal(await t.gidis(kol, 4), 0);
    for (const n of [1, 3]) await t.donusYazildi(kol, n);
    const kalan = await o().sahip.sorgu<{ s: number | null; q: string; i: boolean; m: number }>(
      `SELECT s.sahip_firma_id AS s, b.kalite_durumu AS q, (k.tur = 'istasyon') AS i, sum(b.miktar)::float8 / 5 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 3`, [k.ham]);
    assert.deepEqual(kalan.map((r) => [r.s, r.q, r.i, r.m]), [[a, hal, false, 4], [a, 'serbest', true, 5]]);
  });

  for (const kolda of [false, true]) test(`fasondaki operasyonun kendi malzemesi: başka müşterinin lotu sorulmaz, işin müşterisininki önce gelir (${kolda ? 'bölünen kolda' : 'işin kendisinde'})`, async () => {
    await lotAkisi(false);
    const [a, b] = [await firma(), await firma()];
    const x = kolda ? { k: await t.kur({ ikinciOp: 20 }), firma: await t.fasonFirmasi(), isEmriId: 0 } : await t.isKur({ ikinciOp: 20 });
    await musterisi(x.k.id, x.k.ikinci, a);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [x.k.ikinci]);
    const raf = await t.konumAc(`ORN-MF-${String(sira)}`, 'raf_gozu');
    const lotKoy = async (miktar: string, sahip: number | null): Promise<number> => {
      const p = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int AS id', [x.k.ikinci, `ORN-MF-${String(sira += 1)}`, t.yonetici()]))!.id;
      if (sahip !== null) await sahipYaz(p, sahip);
      await t.koy(x.k.ikinci, raf, miktar, { partiId: p });
      return p;
    };
    const onun = await lotKoy('30', b), bizim = await lotKoy('30', null), anin = await lotKoy('6', a);
    await t.say(x.k.id, 9, 0, 10);
    const is = kolda ? await kolAc(x, 20, 9 - 1) : x;
    await t.gidis(is, 8);
    const s = await t.sorulur(is, 8);
    assert.deepEqual(s.map((m) => [m.gereken, m.eksik, m.satirlar.map((r) => [r.partiId, r.miktar])]), [['16', '0', [[anin, '6'], [bizim, '10']]]]);
    // Ekranda başka müşterinin lotu seçilemez; elle gönderilirse de düşmez.
    const c = await t.donusDene(is, 8, t.cevapla(s.map((m) => ({ ...m, satirlar: [{ ...m.satirlar[0]!, partiId: onun, miktar: '16' }] })), 'dussun') as object[]);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await t.don(is, 8, 'dussun');
    const kalan = await o().sahip.sorgu<{ p: number; m: number }>('SELECT parti_id::int AS p, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY parti_id', [x.k.ikinci]);
    assert.deepEqual(kalan.map((r) => [r.p, r.m]), [[onun, 30], [bizim, 20]]);
  });
});
