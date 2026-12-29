import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { defterFarklariCevabi, type LotSayilari } from '#paylasilan/sozlesme/stok.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5473 kararının dayandığı sorgunun aslı: ekrandaki sayılar bununla aynı veritabanında aynı çıkmalı.
const ASLI = `WITH acik AS (
  SELECT e.id, e.ust_emir_id, EXISTS (SELECT 1 FROM stok_uretim_lotu_emri l WHERE l.uretim_emri_id = e.id) AS lotlu,
         EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.uretim_emri_id = e.id) AS hareketli
  FROM uretim_emri e WHERE e.durum IN ('planli', 'basladi') AND NOT e.arsiv
), istasyon AS (
  SELECT b.miktar, b.parti_id, p.refakat_partisi_id, p.uretim_emri_id AS parti_emri, r.lot_no AS uretim_lot_no
  FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
       LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
  WHERE k.tur = 'istasyon' AND b.miktar <> 0
)
SELECT 1 AS sira, ARRAY[count(*), count(*) FILTER (WHERE lotlu), count(*) FILTER (WHERE hareketli AND NOT lotlu)]::int[] AS deger FROM acik
UNION ALL SELECT 2, ARRAY[count(*) FILTER (WHERE ust_emir_id IS NOT NULL), count(*) FILTER (WHERE ust_emir_id IS NOT NULL AND lotlu)]::int[] FROM acik
UNION ALL SELECT 3, ARRAY[count(*), count(*) FILTER (WHERE uretim_lot_no IS NOT NULL), count(*) FILTER (WHERE refakat_partisi_id IS NOT NULL AND uretim_lot_no IS NULL),
  count(*) FILTER (WHERE parti_id IS NOT NULL AND refakat_partisi_id IS NULL AND parti_emri IS NOT NULL), count(*) FILTER (WHERE parti_id IS NOT NULL AND refakat_partisi_id IS NULL AND parti_emri IS NULL), count(*) FILTER (WHERE parti_id IS NULL)]::int[] FROM istasyon
UNION ALL SELECT 4, ARRAY[count(*) FILTER (WHERE miktar < 0), count(*) FILTER (WHERE miktar < 0 AND parti_id IS NULL)]::int[] FROM istasyon
UNION ALL SELECT 5, ARRAY[count(*), count(*) FILTER (WHERE COALESCE(h.hedef_parti_id, h.parti_id) IS NULL)]::int[]
  FROM stok_hareketi h WHERE h.tur = 'giris' AND h.giris_kaynagi = 'mal_kabul' AND h.zaman > now() - interval '30 days'
ORDER BY sira`;

// Gerçek yollar bu hâllerin hepsini tek denemede üretmez; satırlar tablo sahibiyle yazılır. Veriler uydurmadır.
describe('5512 lot takibi sayıları (gerçek PostgreSQL)', () => {
  const { o, istek, yonetici } = hataliElleOrtami('stok_lot_sayilari');
  const ekle = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(`${sql} RETURNING id`, p))!.id;
  const oku = async (): Promise<LotSayilari> => {
    const c = await istek('yonetici', 'GET', '/stok/defter-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = defterFarklariCevabi.parse(c.govde).lotSayilari!;
    const i = s.istasyonSatiri, dizi = [
      [s.acikIs.toplam, s.acikIs.lotAkisinda, s.acikIs.eskiAkista], [s.bolunmusIs.toplam, s.bolunmusIs.lotAkisinda],
      [i.toplam, i.uretimLotlu, i.eskiKartli, i.iseBagli, i.alisLotlu, i.lotsuz], [s.eksiSatir.toplam, s.eksiSatir.lotsuz], [s.malKabul.toplam, s.malKabul.lotsuz],
    ];
    assert.deepEqual(dizi, (await o().sahip.sorgu<{ deger: number[] }>(ASLI)).map((x) => x.deger));
    assert.equal(i.uretimLotlu + i.eskiKartli + i.iseBagli + i.alisLotlu + i.lotsuz, i.toplam);
    return s;
  };
  const sayilar = ({ zaman: _, ...s }: LotSayilari) => s;

  test('boş atölyede hepsi sıfır; yetkisiz göremez', async () => {
    assert.deepEqual(sayilar(await oku()), {
      acikIs: { toplam: 0, lotAkisinda: 0, eskiAkista: 0 }, bolunmusIs: { toplam: 0, lotAkisinda: 0 },
      istasyonSatiri: { toplam: 0, uretimLotlu: 0, eskiKartli: 0, iseBagli: 0, alisLotlu: 0, lotsuz: 0 }, eksiSatir: { toplam: 0, lotsuz: 0 }, malKabul: { gun: 30, toplam: 0, lotsuz: 0 },
    });
    assert.equal((await istek('planlama', 'GET', '/stok/defter-farklari')).durum, 403);
  });

  test('her sınıf ayrı sayılır: iş durumu, bölünme, lotun türü, eksi satır, kabulün günü ve kaynağı', async () => {
    const kisi = yonetici();
    let sira = 0;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-LS-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = async (): Promise<number> => {
      sira += 1;
      return (await o().sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'hammadde', 'ORN-LS-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`orn-ls-${String(sira)}`, sira, JSON.stringify({ id: `orn-ls-${String(sira)}`, com: { ad: `ORN ${String(sira)}` } }), kisi]))!.no;
    };
    const m = await kart();
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-LSM', 'ORN')"), ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORN-LSI', 'ORN', $1, true)", [merkez]);
    const konum = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'istasyon' AND istasyon_id = $1", [ist]))?.id
      ?? await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'ORN-LSK', 'istasyon', $1 FROM stok_depo WHERE kod = 'ANA'", [ist]);
    const depo = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const emir = async (durum: string, ust: number | null = null, arsiv = false): Promise<number> => {
      sira += 1;
      const bas = durum === 'basladi' || durum === 'bitti', bit = durum === 'bitti';
      return ekle(
        `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, durum, arsiv, ust_emir_id, bolunme_sira, malzeme_no, istasyon_id, baslama, bitis, iptal, saglam_adet)
         VALUES ($1, 'ORN-P', 'ORN', 5, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::boolean THEN now() END, CASE WHEN $10::boolean THEN now() END, CASE WHEN $3 = 'iptal' THEN now() END, CASE WHEN $10::boolean THEN 5 END)`,
        [`ORN-LS-${String(sira)}`, kisi, durum, arsiv, ust, ust === null ? null : sira, arsiv ? null : m, ist, bas, bit]);
    };
    const lotlu = (id: number) => o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [id, kisi]);
    const ana = await emir('basladi'), eski = await emir('basladi'), dal = await emir('basladi', ana);
    // Hareketi olmayan iş ne lot akışında ne eski akıştadır; dalın biri lotsuz.
    await emir('planli');
    await emir('planli', ana);
    const sayilmayan = [await emir('taslak'), await emir('bitti'), await emir('iptal'), await emir('basladi', null, true)];
    for (const id of [ana, dal, ...sayilmayan]) await lotlu(id);

    const parti = async (g: { is?: number; refakat?: number }) => { sira += 1; return ekle(
      'INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no, uretim_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5)', [m, kisi, `ORN-LT-${String(sira)}`, g.is ?? null, g.refakat ?? null]); };
    const alis = await parti({});
    const refakat = (no: number, lotNo: string | null) => ekle(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, adet, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, 5, $5, $6)', [ana, no, m, alis, kisi, lotNo]);
    const ul = await parti({ is: ana, refakat: await refakat(1, 'ORN-UL-1') }), eskiKart = await parti({ is: ana, refakat: await refakat(2, null) }), isin = await parti({ is: ana });
    const satir = (k: number, miktar: string, p: number | null, malzeme = m) => o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, parti_id) VALUES ($1, $2, $3, now(), $4)', [malzeme, k, miktar, p]);
    for (const [miktar, p] of [['5', ul], ['2', eskiKart], ['4', isin], ['3', alis], ['6', null]] as const) await satir(konum, miktar, p);
    // Eksi satırların biri lotlu, ikisi lotsuz; depodaki eksi sayılmaz (sıfır satırı veritabanı zaten almaz).
    const alis2 = await parti({});
    await satir(konum, '-1', alis2);
    await satir(konum, '-2', null, await kart());
    await satir(konum, '-3', null, await kart());
    await satir(depo, '-7', null);

    const hareket = (g: { tur?: string; kaynak?: string | null; gun?: number; is?: number; p?: number | null; geri?: number }) => ekle(
      `INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, giris_kaynagi, zaman, parti_id, parti_secimi, uretim_emri_id, cikis_nedeni, kaynak_konum_id, hedef_konum_id, geri_alinan_id)
       VALUES ($1, $2, 1, $3, $4, now() - make_interval(days => $5), $6::bigint, CASE WHEN $6::bigint IS NULL THEN NULL ELSE 'giris' END, $7, CASE WHEN $1 = 'cikis' THEN 'uretime_sarf' END,
               CASE WHEN $1 <> 'giris' THEN $8::int END, CASE WHEN $1 = 'giris' THEN $8::int END, $9)`,
      [g.tur ?? 'giris', m, kisi, g.kaynak === undefined ? 'mal_kabul' : g.kaynak, g.gun ?? 0, g.p ?? null, g.is ?? null, depo, g.geri ?? null]);
    // Fişsiz hareketi tetik geri çevirir; burada yalnız sayılacak satır gerekir.
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await hareket({ p: alis });
    await hareket({ p: alis, gun: 29 });
    const geriAlinan = await hareket({});
    await hareket({ tur: 'geri_alma', kaynak: null, geri: geriAlinan });
    await hareket({ gun: 31 });
    await hareket({ kaynak: 'uretim', is: ana });
    await hareket({ tur: 'cikis', kaynak: null, is: eski });
    for (const id of sayilmayan) await hareket({ tur: 'cikis', kaynak: null, is: id });
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');

    assert.deepEqual(sayilar(await oku()), {
      acikIs: { toplam: 5, lotAkisinda: 2, eskiAkista: 1 }, bolunmusIs: { toplam: 2, lotAkisinda: 1 },
      istasyonSatiri: { toplam: 8, uretimLotlu: 1, eskiKartli: 1, iseBagli: 1, alisLotlu: 2, lotsuz: 3 }, eksiSatir: { toplam: 3, lotsuz: 2 }, malKabul: { gun: 30, toplam: 3, lotsuz: 1 },
    });
  });
});
