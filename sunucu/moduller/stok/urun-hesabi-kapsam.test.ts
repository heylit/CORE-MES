// 5494 K15, K16, K20, K25: kuralın dokunmadığı işlerde hareketler, ürünün hesabı gelmeden önceki sürümde yazılanın aynısıdır. Beklenen satırlar o sürümde
// alınmıştır: [tür, hâl, kalite, adet, açıklama].
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { type DalAdimi, type Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5494 kapsam dışındaki iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = urunHesabiOrtami('stok_urunhesabi_kapsam'), { ac, denge, hareketleri, o, yurut } = t;
  test('K15: sırası düzgün, karar beklemiş iş', async () => {
    const e = await ac();
    await yurut(e, '10+6 10?4 20+8 30+7 10ret 20+2 30+3');
    assert.deepEqual(await hareketleri(e), [
      'transfer ->OP10 serbest>serbest 6 Üretim sayımı · emir · OP 10',
      'transfer ->OP10 serbest>karar_bekliyor 4 Üretim sayımı · emir · OP 10',
      'transfer OP10>OP20 serbest>serbest 6 Üretim sayımı · emir · OP 20',
      'transfer OP10>OP20 karar_bekliyor>karar_bekliyor 2 Üretim sayımı · emir · OP 20',
      'cikis OP20>- serbest>- 6 Üretim sayımı · emir · OP 30',
      'cikis OP20>- karar_bekliyor>- 1 Üretim sayımı · emir · OP 30',
      'giris ->- ->serbest 6 Üretim sayımı · emir · OP 30',
      'giris ->- ->karar_bekliyor 1 Üretim sayımı · emir · OP 30 · önceki adımın kararını bekler',
      'transfer OP10>OP10 karar_bekliyor>red 2 Kalite kararı: ret · emir',
      'transfer OP20>OP20 karar_bekliyor>red 1 Kalite kararı: ret · emir · OP 10',
      'transfer ->- karar_bekliyor>red 1 Kalite kararı: ret · emir · OP 10',
      'transfer OP10>OP20 red>red 2 Üretim sayımı · emir · OP 20',
      'cikis OP20>- red>- 3 Üretim sayımı · emir · OP 30',
      'giris ->- ->red 3 Üretim sayımı · emir · OP 30',
    ]);
    await denge();
  });
  test('K15: hiç karar beklenmemiş, sırası bozuk iş', async () => {
    const e = await ac();
    await yurut(e, '20+3 10+5 30+4 20+2');
    assert.deepEqual(await hareketleri(e), [
      'transfer OP10>OP20 serbest>serbest 3 Üretim sayımı · emir · OP 20',
      'transfer ->OP10 serbest>serbest 5 Üretim sayımı · emir · OP 10',
      'cikis OP20>- serbest>- 3 Üretim sayımı · emir · OP 30',
      'cikis OP20>- serbest>- 1 Üretim sayımı · emir · OP 30',
      'giris ->- ->serbest 4 Üretim sayımı · emir · OP 30',
      'geri_alma ->OP20 ->serbest 3 İlerleyen parça eksiyi kapattı · Üretim sayımı · emir · OP 30',
      'transfer OP20>OP10 serbest>serbest 3 İlerleyen parça eksiyi kapattı · Üretim sayımı · emir · OP 20',
      'transfer OP10>OP20 serbest>serbest 3 İlerleyen parça eksiyi kapattı · Üretim sayımı · emir · OP 20',
      'cikis OP20>- serbest>- 3 Üretim sayımı · emir · OP 30 · İlerleyen parça eksiyi kapattı',
      'transfer OP10>OP20 serbest>serbest 2 Üretim sayımı · emir · OP 20',
    ]);
    await denge();
  });
  test('K15: bir bölümü başka iş emrine ayrılmış, ham maddesi elle verilen iş (5476)', async () => {
    const e = await ac({ baslat: 10 });
    await t.elleVer(e, 20);
    await yurut(e, '10+4 10?4');
    // Ayrı ilerleyen kol: birleşmesi beklenmez, iş kendi adediyle sona gider.
    const kol = await t.kolAyir(e.id, 2, 30, 2, e.ist);
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(kol) }));
    for (const op of [20, 30]) await t.adimaBasla(e, op);
    await yurut(e, '30+5 20+7 10ret 10+2 30+1');
    assert.deepEqual(await hareketleri(e), [
      'cikis ->- serbest>- 20 ',
      'transfer ->OP10 serbest>serbest 4 Üretim sayımı · emir · OP 10',
      'transfer ->OP10 serbest>karar_bekliyor 4 Üretim sayımı · emir · OP 10',
      'cikis OP20>- serbest>- 2 Üretim sayımı · emir · OP 30',
      'cikis OP20>- serbest>- 3 Üretim sayımı · emir · OP 30',
      'giris ->- ->serbest 2 Üretim sayımı · emir · OP 30',
      'giris ->- ->karar_bekliyor 3 Üretim sayımı · emir · OP 30 · önceki adımın kararını bekler',
      'transfer OP10>OP20 serbest>serbest 2 Üretim sayımı · emir · OP 20',
      'transfer OP10>OP20 karar_bekliyor>karar_bekliyor 4 Üretim sayımı · emir · OP 20',
      'transfer OP10>OP20 serbest>serbest 1 Üretim sayımı · emir · OP 20',
      'transfer OP20>OP20 karar_bekliyor>red 2 Kalite kararı: ret · emir · OP 10',
      'transfer OP20>OP20 karar_bekliyor>serbest 2 Kalite kararı: beklemeyen parça serbest · emir · OP 10',
      'transfer ->- karar_bekliyor>red 2 Kalite kararı: ret · emir · OP 10',
      'transfer ->- karar_bekliyor>red 1 Kalite kararı: ret · hangi parça olduğu bilinmiyor · emir · OP 10',
      // Karar istasyondaki parçayı serbest bıraktı: teslimden önce sayılan beş parçanın eksisi kapanır (5754).
      'geri_alma ->OP20 ->serbest 2 İlerleyen parça eksiyi kapattı · Üretim sayımı · emir · OP 30',
      'cikis OP20>- serbest>- 2 Üretim sayımı · emir · OP 30 · İlerleyen parça eksiyi kapattı',
      'geri_alma ->OP20 ->serbest 3 İlerleyen parça eksiyi kapattı · Üretim sayımı · emir · OP 30',
      'cikis OP20>- serbest>- 2 Üretim sayımı · emir · OP 30 · İlerleyen parça eksiyi kapattı',
      'cikis OP20>- serbest>- 1 Üretim sayımı · emir · OP 30 · İlerleyen parça eksiyi kapattı',
      'transfer ->OP10 serbest>serbest 2 Üretim sayımı · emir · OP 10',
      'cikis OP20>- red>- 1 Üretim sayımı · emir · OP 30',
      'giris ->- ->red 1 Üretim sayımı · emir · OP 30',
    ]);
    await denge();
  });
  test('K15: ilk operasyondan bölünmüş, sırası bozuk işte ürünü stok satırı söylemeyi sürdürür (5476)', async () => {
    const e = await ac({ baslat: 0 });
    const kol = await t.kolAyir(e.id, 15, 30, 1, e.ist);
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(kol) }));
    for (const op of [10, 20, 30]) await t.adimaBasla(e, op);
    assert.deepEqual(await t.sonuc(e, '20+2 10?1 10?4 30+3 10ret 10+1 20+4 30+1 30+2 20+1 10+1 30+1'), [1, 0, 6]);
    await denge();
  });
  test('K16: ham maddesi yazılmamış iş', async () => {
    const e = await t.ac({ es: undefined, izlenmeyen: true });
    await yurut(e, '30+3 10?4 20+5 10+2 10ret 30+2');
    assert.deepEqual(await hareketleri(e), [
      'giris ->- ->serbest 3 Üretim sayımı · emir · OP 30',
      'transfer ->- serbest>red 3 Kalite kararı: ret · emir · OP 10',
      'giris ->- ->red 1 Üretim sayımı · emir · OP 30',
      'giris ->- ->serbest 1 Üretim sayımı · emir · OP 30',
    ]);
    await denge();
  });
  test('K20: sırası düzgün işte ölçümle ayrılan parça', async () => {
    const e = await ac();
    await yurut(e, '10+6 10?4 20+10 30+10');
    const is = (await o().vt.tek<{ id: number; makine: number }>('SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]))!;
    const a = await t.dogru(await t.olc(e, false, { op: 30, makine: is.makine }));
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 10 WHERE id = $1", [is.id]);
    assert.equal((await t.karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' })).durum, 200);
    await yurut(e, '10ret');
    assert.deepEqual(await hareketleri(e), [
      'transfer ->OP10 serbest>serbest 6 Üretim sayımı · emir · OP 10',
      'transfer ->OP10 serbest>karar_bekliyor 4 Üretim sayımı · emir · OP 10',
      'transfer OP10>OP20 serbest>serbest 6 Üretim sayımı · emir · OP 20',
      'transfer OP10>OP20 karar_bekliyor>karar_bekliyor 4 Üretim sayımı · emir · OP 20',
      'cikis OP20>- serbest>- 6 Üretim sayımı · emir · OP 30',
      'cikis OP20>- karar_bekliyor>- 4 Üretim sayımı · emir · OP 30',
      'giris ->- ->serbest 6 Üretim sayımı · emir · OP 30',
      'giris ->- ->karar_bekliyor 4 Üretim sayımı · emir · OP 30 · önceki adımın kararını bekler',
      'transfer ->- serbest>karar_bekliyor 6 Sınır dışı ölçüm (balon 1): kalite kararına ayrıldı · emir',
      'transfer ->- karar_bekliyor>red 2 Sınır dışı ölçüm (balon 1): kalite reddetti · emir',
      'transfer ->- karar_bekliyor>red 4 Kalite kararı: ret · emir · OP 10',
    ]);
    await denge();
  });
  test('K18: hesap okunan işte sayımın sorgu sayısı, işin sayım satırlarıyla artmaz', async () => {
    const vt = o().vt, { tx } = vt;
    let sorgu = 0;
    Object.defineProperty(vt, 'tx', { configurable: true, writable: true, value: (f: (db: Db) => Promise<unknown>) => tx((db: Db) => {
      for (const ad of ['sorgu', 'tek'] as const) {
        const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
        Object.defineProperty(db, ad, { configurable: true, value: (...x: unknown[]) => { sorgu += 1; return asil(...x); } });
      }
      return f(db);
    }) });
    try {
      const sayilar: number[] = [];
      const e = await ac();
      await yurut(e, '20+3 10+3 10?2 20+2 30+5 10ret');
      for (const once of ['10+1 20+1', '10+1 20+1 30+1 10+1 20+1 30+1 10+1 20+1 30+1 10+1 20+1 30+1 10+1 20+1']) {
        await yurut(e, once);
        sorgu = 0;
        await yurut(e, '30+1');
        sayilar.push(sorgu);
      }
      assert.ok(sayilar[0]! > 0);
      assert.equal(sayilar[1], sayilar[0], JSON.stringify(sayilar));
    } finally { vt.tx = tx; }
  });
});

describe('5494 dallı rotada sırası bozuk iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { kim, kur, o, tx, yonetici } = ellePayiOrtami('stok_urunhesabi_dalli');
  test('K25: birleşen dalda ürün, düştüğü satırların kararını taşımayı sürdürür', async () => {
    const adimlar: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }], x: Dizi = await kur({ adet: 5, stok: '25', adimlar });
    const adimi = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
    const say = async (op: number, adet: number, kararBekliyor = false): Promise<void> => {
      const isEmriId = await adimi(op);
      await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kim('operator'), x.id, { tur: 'saglam', adet }, kararBekliyor ? { kararBekliyor, isEmriId } : { ilkParca: 'gerekmez', isEmriId })));
    };
    for (const a of adimlar) { const isEmriId = await adimi(a.op); await tx((db) => emirBaslat(db, kim('operator'), x.id, undefined, undefined, isEmriId)); }
    await say(10, 2);
    await say(30, 1);
    await say(50, 3);
    await say(30, 4, true);
    await say(10, 3);
    const op30 = await adimi(30);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici(), x.id, 'ret', op30));
    await say(50, 2);
    const satirlar = await o().sahip.sorgu<{ x: string }>(
      `SELECT concat_ws(' ', tur, CASE WHEN malzeme_id = $2 THEN 'A' WHEN malzeme_id = $3 THEN 'B' ELSE 'ürün' END, COALESCE(kaynak_kalite_durumu, '-') || '>' || COALESCE(hedef_kalite_durumu, '-'), miktar::float) AS x
         FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id`, [x.id, x.ham, x.ikinci]);
    assert.deepEqual(satirlar.map((s) => s.x), [
      'cikis A serbest>- 15',
      'cikis B serbest>- 6',
      'giris ürün ->serbest 3',
      'transfer ürün serbest>red 2',
      'cikis A serbest>- 10',
      'cikis B serbest>- 4',
      'giris ürün ->serbest 2',
    ]);
  });
});
