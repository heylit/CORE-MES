import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { MuayeneAyrintisi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Cevap } from './elle-payi-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5500 + 5526: OP 20'si bizde muayene olan 9 parçalık iş bölünür (parça başına 5 kg). Karar yalnız kendi partisinin lotunu değiştirir.
describe('5500: bölünen işte muayene kararı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = fasonOrtami('stok_bolunen_lot_muayene');
  const { o, istek } = t;
  let kym = 0, depo = 0;
  before(async () => {
    await t.karantinaAc();
    kym = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM'"))!.id;
    depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'BLM-DEPO', 'Deneme depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const isAc = async (): Promise<{ id: number; ham: number }> => {
    const k = await t.kur({ adet: 9, stok: '0', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], opEk: { 20: { operasyonTipiId: kym, muayene: { yer: 'bizde', yapan: 'musteri', haberGun: 3, belgeler: [] } } } });
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.ham, miktar: '45', konumId: depo }] }));
    const parti = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [k.ham]))!.id;
    const { teslim } = tamam(await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: k.ham, miktar: '45', statuId: null, partiId: parti, kaynak: { konumId: depo }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    tamam(await istek('operator', 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: '45' }));
    return { id: k.id, ham: k.ham };
  };
  const karar = async (e: number, kabul: number, red: number): Promise<string | null> => {
    const m = await t.adimi(e, 20), { satir, kararNo } = tamam(await istek<MuayeneAyrintisi>('yonetici', 'GET', `/kaynakta-muayeneler/${String(m)}`));
    return tamam(await istek<{ uyari: string | null }>('yonetici', 'POST', `/kaynakta-muayeneler/${String(m)}/karar`, {
      bekleyen: satir.bekleyen, kararNo, kabul, red, muayeneEden: 'ORN kişi', kurulus: 'ORN kuruluş', muayeneTarihi: tesisGunu(Date.now()), ...(red > 0 ? { hurdaNedeniKodu: 'EP-H' } : {}), aciklama: null, // saat-serbest: sunucu da aynı gerçek günü okur
    }, randomUUID())).uyari;
  };
  // İşlenmiş parça: işin adı, kalitesi ve adedi. Hatalıya ayrılanın lotu kendi işinin kolundadır.
  const parcalar = async (ham: number, adlar: Record<number, string>): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ e: number | null; ust: number | null; q: string; n: number }>(
    `SELECT r.uretim_emri_id AS e, k.uretim_emri_id AS ust, b.kalite_durumu AS q, (sum(b.miktar) / 5)::float8 AS n
       FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
            LEFT JOIN (SELECT DISTINCT hedef_emir_id, uretim_emri_id FROM uretim_emirleri_hatali_kaydi) k ON k.hedef_emir_id = r.uretim_emri_id AND k.uretim_emri_id <> r.uretim_emri_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [ham])).map((r) => [`${r.e === null ? 'lotsuz' : adlar[r.ust ?? r.e] ?? String(r.e)} ${r.q}`, r.n]));

  test('muayene beklerken iş dağıtılır: biri kabul biri ret, ret yalnız kendi partisinin parçasını tutar', async () => {
    const x = await isAc();
    await t.say(x.id, 9, 0, 10);
    const [p1, p2] = await t.dagit(x.id, [5, 4]) as [number, number], adlar = { [x.id]: 'ana', [p1]: 'p1', [p2]: 'p2' };
    assert.deepEqual(await parcalar(x.ham, adlar), { 'p1 serbest': 5, 'p2 serbest': 4 });
    await karar(p2, 0, 4);
    await karar(p1, 5, 0);
    assert.deepEqual(await parcalar(x.ham, adlar), { 'p1 serbest': 5, 'p2 karar_bekliyor': 4 });
    await t.say(p1, 5, 0, 30);
    assert.deepEqual(await parcalar(x.ham, adlar), { 'p2 karar_bekliyor': 4 });
  });

  test('muayene beklerken iş dağıtılır, ikisi de kabul: partiler bütün parçayla sürer', async () => {
    const x = await isAc();
    await t.say(x.id, 9, 0, 10);
    const [p1, p2] = await t.dagit(x.id, [5, 4]) as [number, number];
    await karar(p1, 2, 0);
    await karar(p1, 3, 0);
    await karar(p2, 4, 0);
    for (const [p, n] of [[p1, 5], [p2, 4]] as const) await t.say(p, n, 0, 30);
    assert.deepEqual(await parcalar(x.ham, {}), {});
  });

  for (const red of [0, 4] as const) test(`parti muayenede katıldıktan sonra karar gelir (${red === 0 ? 'kabul' : 'ret'}): kartı geçerli kalır, parça lotundadır`, async () => {
    const x = await isAc();
    const kol = await t.kolAyir(x.id, 1, 4, 20);
    await t.say(kol, 4, 0, 10);
    await t.say(x.id, 5, 0, 10);
    const adlar = { [x.id]: 'ana', [kol]: 'kol' };
    assert.deepEqual(await parcalar(x.ham, adlar), { 'ana serbest': 5, 'kol serbest': 4 });
    const uyari = await karar(x.id, 9 - red, red);
    // İki lottan hangisinin reddedildiğini muayene kararı söylemez: parça ayrılmaz, kişiye söylenir.
    assert.equal(/Hatalı lotu ayrılmadı: adımda birden çok üretim lotu var/.test(uyari ?? ''), red > 0, String(uyari));
    assert.deepEqual(await parcalar(x.ham, adlar), { 'ana serbest': 5, 'kol serbest': 4 });
    assert.deepEqual(await o().sahip.sorgu('SELECT durum FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL', [kol]), [{ durum: 'acik' }]);
  });
});
