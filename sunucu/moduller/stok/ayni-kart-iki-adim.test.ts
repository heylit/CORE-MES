import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type DalAdimi, type Dizi } from './elle-payi-ortak.test.ts';

// 5434: aynı malzeme kartı işin iki adımında sarf edilir. Bir adımın sayımı azaltılınca o adımın kendi sarfı döner; stok, işin baştan doğru
// sayılmış hâliyle aynıdır. Veriler uydurmadır.
describe('stok: aynı kart iki adımda sarf edilince azaltma kendi adımının sarfını geri alır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { o, kur, say, istek, basla, dagit, yolla, kanalSec, kim, verildi, toplam } = ellePayiOrtami('stok_ayni_kart_iki_adim');
  const ac = async (adimlar: DalAdimi[]): Promise<Dizi> => {
    const x = await kur({ adimlar, stok: '100' });
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 100 WHERE malzeme_id = $1', [x.ikinci]);
    await o().sahip.sorgu(
      `INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT (SELECT min(id) FROM stok_depo), 'EP-IST-' || i.istasyon_id, 'istasyon', i.istasyon_id
         FROM (SELECT DISTINCT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1) i WHERE NOT EXISTS (SELECT 1 FROM stok_konum k WHERE k.istasyon_id = i.istasyon_id)`, [x.id]);
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris)
         SELECT m, k.id, 'serbest', 100, now() FROM unnest($1::int[]) m, stok_konum k
          WHERE k.istasyon_id IN (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2) AND NOT EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.malzeme_id = m AND b.konum_id = k.id)`,
      [[x.ham, x.ikinci], x.id]);
    return x;
  };
  // Hâl ve istasyon başına iki malzemenin stoğu ve adım başına geri alınmamış sarf. Geri alınan adımın parçası o adımın istasyonunda kalır:
  // işlenmiş parçanın yeri karşılaştırılmaz.
  const durum = async (x: Dizi): Promise<unknown> => ({
    stok: await o().sahip.sorgu(
      `SELECT CASE b.malzeme_id WHEN $1 THEN 'ham' ELSE 'ikinci' END AS kart, right(s.kaynak_adim, 2) AS hal,
              CASE WHEN b.statu_id IS NULL THEN (SELECT min(op_no) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3 AND istasyon_id = k.istasyon_id) END AS yer, sum(b.miktar)::float8 AS m
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
        WHERE b.malzeme_id IN ($1, $2) GROUP BY 1, 2, 3 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2 NULLS FIRST, 3`, [x.ham, x.ikinci, x.id]),
    sarf: await o().sahip.sorgu(
      `SELECT CASE h.malzeme_id WHEN $1 THEN 'ham' ELSE 'ikinci' END AS kart, i.op_no AS op, right(s.kaynak_adim, 2) AS hal, sum(h.miktar)::float8 AS m
         FROM stok_hareketi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id LEFT JOIN recete_rota_statu s ON s.id = h.kaynak_statu_id
        WHERE h.uretim_emri_id = $2 AND h.tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 NULLS FIRST`, [x.ham, x.id]),
  });
  const duzelt = async (x: Dizi, op: number, fark: number): Promise<void> => {
    const k = (await o().sahip.tek<{ id: number; adet: number }>(
      `SELECT k.id, k.adet FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
        WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.tur = 'saglam' AND k.adet > 0 ORDER BY k.adet DESC LIMIT 1`, [x.id, op]))!;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/elle-duzeltme`, { sayimId: k.id, adet: k.adet + fark, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const sayilmis = async (adimlar: DalAdimi[], sayimlar: [op: number, adet: number][]): Promise<Dizi> => {
    const x = await ac(adimlar);
    for (const [op, adet] of sayimlar) await say(x.id, adet, 0, op);
    return x;
  };

  const ayri = { ayriIstasyon: true };
  const ROTALAR: [string, DalAdimi[]][] = [
    ['parçanın kartı ara adımda da girer', [{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }]],
    ['parçanın kartı ara adımda da girer, ayrı istasyon', [{ op: 10, ham: '5' }, { op: 20, ham: '2', ...ayri }, { op: 30, ...ayri }]],
    ['parçanın kartı son adımda da girer', [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ham: '2' }]],
    ['ayrı malzeme iki adımda, ayrı istasyon', [{ op: 10, ham: '5', ikinci: '3' }, { op: 20, ikinci: '2', ...ayri }, { op: 30, ikinci: '1', ...ayri }]],
  ];
  for (const [ad, adimlar] of ROTALAR) for (const op of [10, 20, 30]) test(`OP ${String(op)} azaltılır: ${ad}`, async () => {
    const adet = new Map([[10, 9], [20, 6], [30, 4]]);
    const dogru = await sayilmis(adimlar, [...adet].map(([p, n]): [number, number] => [p, p === op ? n - 2 : n]));
    const x = await sayilmis(adimlar, [...adet]);
    const once = await durum(x);
    await duzelt(x, op, -2);
    assert.deepEqual(await durum(x), await durum(dogru));
    await duzelt(x, op, 0);
    assert.deepEqual(await durum(x), once);
    await duzelt(x, op, -2);
    assert.deepEqual(await durum(x), await durum(dogru));
  });

  const IKI: DalAdimi[] = [{ op: 10, ham: '5', ikinci: '3' }, { op: 20, ikinci: '2', ...ayri }, { op: 30 }];
  const adiminSarfi = async (x: Dizi, op: number, malzeme = x.ikinci): Promise<number> => (await o().sahip.tek<{ m: number }>(
    `SELECT COALESCE(sum(h.miktar), 0)::float8 AS m FROM stok_hareketi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND i.op_no = $3 AND h.tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [x.id, malzeme, op]))!.m;

  test('sayımdan sonra parçanın hâli yenilenmişse adımın kendi sarfı alınır, daha yeni öteki sarf oynamaz', async () => {
    const x = await sayilmis([{ op: 10, ham: '5' }, { op: 20, ham: '2' }, { op: 30 }], [[10, 9], [20, 6], [30, 4]]);
    await duzelt(x, 20, 2);
    assert.deepEqual([await adiminSarfi(x, 20, x.ham), await adiminSarfi(x, 30, x.ham)], [16, 20]);
    const eski = (await o().sahip.tek<{ id: number }>("SELECT DISTINCT kaynak_statu_id AS id FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'cikis' AND kaynak_statu_id IS NOT NULL", [x.id]))!.id;
    await o().sahip.sorgu("UPDATE recete_rota_statu SET kaynak_adim = 'eski-' || kaynak_adim WHERE id = $1", [eski]);
    await o().sahip.sorgu(
      `INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur, rota_revizyonu_id)
         SELECT malzeme_no, ad || ' yeni', replace(kaynak_adim, 'eski-', ''), renk, tur, rota_revizyonu_id FROM recete_rota_statu WHERE id = $1`, [eski]);
    await duzelt(x, 30, -2);
    assert.deepEqual([await adiminSarfi(x, 20, x.ham), await adiminSarfi(x, 30, x.ham)], [16, 10]);
  });
  test('sarfı öteki adıma yazılmış işte azaltma malzemeyi yine geri verir', async () => {
    const x = await sayilmis(IKI, [[10, 9], [20, 6]]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu(
      `UPDATE stok_hareketi SET is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20)
        WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'cikis'`, [x.id, x.ikinci]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    const once = await toplam(x.ikinci);
    await duzelt(x, 10, -2);
    assert.equal(await toplam(x.ikinci), once + 6);
  });
  // Elle verilen 16 önce OP 20'nin sarfını karşılar: onun azalması stoğu değiştirmez.
  for (const [op, donen] of [[10, 6], [20, 0]] as const) test(`elle malzeme verilmişken OP ${String(op)} azaltılınca öteki adımın sarfı oynamaz`, async () => {
    const x = await ac(IKI);
    await verildi(x, '16', x.id, x.ikinci);
    await say(x.id, 9, 0, 10);
    await say(x.id, 6, 0, 20);
    const oteki = op === 10 ? 20 : 10;
    const once = [await toplam(x.ikinci), await adiminSarfi(x, oteki)];
    await duzelt(x, op, -2);
    assert.deepEqual([await toplam(x.ikinci), await adiminSarfi(x, oteki)], [once[0]! + donen, once[1]]);
  });
  test('bölünen işte, sayım terminalden geri alınınca kendi adımının sarfı döner', async () => {
    const x = await ac(IKI);
    const e = { ...x, id: (await dagit(x.id, [6, 3]))[0]! };
    // Üst işin adımları gibi her adım kendi makinesinde: iki adım birlikte çalışır.
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri i SET makine_id = u.makine_id, istasyon_id = u.istasyon_id FROM uretim_emirleri_is_emri u
        WHERE i.uretim_emri_id = $1 AND u.uretim_emri_id = $2 AND u.op_no = i.op_no`, [e.id, x.id]);
    kanalSec('terminal');
    const ie = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op]))!.id;
    const sayim = async (op: number, adet: number): Promise<unknown> => {
      const isEmriId = await ie(op);
      return yolla((db) => emirSayim(db, kim('yonetici'), e.id, { tur: 'saglam', adet }, { isEmriId, ilkParca: 'gerekmez' }));
    };
    await basla(e.id, 10);
    await sayim(10, 5);
    const op20 = await ie(20);
    await yolla((db) => emirBaslat(db, kim('operator'), e.id, undefined, undefined, op20));
    await sayim(20, 3);
    assert.deepEqual([await adiminSarfi(e, 10), await adiminSarfi(e, 20)], [18, 6]);
    await sayim(10, -2);
    assert.deepEqual([await adiminSarfi(e, 10), await adiminSarfi(e, 20)], [12, 6]);
    await sayim(20, -1);
    assert.deepEqual([await adiminSarfi(e, 10), await adiminSarfi(e, 20)], [12, 4]);
    kanalSec('ret');
  });
});
