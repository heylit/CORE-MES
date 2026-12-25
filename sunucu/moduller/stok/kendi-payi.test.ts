import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import { lotuBagla, type Emir, type Teslim, type Yer } from './karar-eksisi-ortak.test.ts';
import { girdiSec } from './kurallar.ts';
import { kaliteDegistir } from './servis/hareket.ts';

test('5059 girdiSec: hak yalnız ortak parçayı sınırlar; kendi payından alınan ortak hakkı da azaltır', () => {
  const sec = (l: readonly [number, boolean][], istenen: number, hak: number) =>
    girdiSec(l.map(([m, kendi]) => ({ serbest: String(m), kaliteDurumu: 'serbest' as const, ...(kendi ? { kendi: true as const } : {}) })), BigInt(istenen) * 1000n, BigInt(hak) * 1000n).map((x) => Number(x.miktar) / 1000);
  assert.deepEqual(sec([[3, true]], 3, 1), [3]);
  assert.deepEqual(sec([[3, true], [2, false]], 5, 1), [3], 'hak kendi payıyla dolmuştur');
  assert.deepEqual(sec([[3, true], [2, false]], 5, 4), [3, 1]);
  assert.deepEqual(sec([[3, false]], 3, 1), [1]);
});

test('5092 girdiSec: aile hakkı yalnız emirsiz lotta, bir emre düşebilecek serbest parçayı sınırlar', () => {
  const k = (serbest: string, x: { ortak?: true; partiEmriId?: number } = {}) => ({ serbest, kaliteDurumu: 'serbest' as const, ...x });
  const sec = (l: readonly ReturnType<typeof k>[], aile: bigint | null): number[] => girdiSec(l, 9000n, 9000n, aile === null ? null : { serbest: aile, kusurlu: 0n, toplam: aile }).map((x) => Number(x.miktar) / 1000);
  assert.deepEqual(sec([k('3'), k('2')], 4000n), [3, 1], 'satırlar hakkı paylaşır');
  assert.deepEqual(sec([k('3'), k('2')], null), [3, 2], 'bölünmemiş iş');
  assert.deepEqual(sec([k('3'), k('2', { ortak: true })], 1000n), [1, 2], 'kimseye ayrılmamış parça girmez');
  assert.deepEqual(sec([k('2', { partiEmriId: 7 }), k('3')], 1000n), [2, 1], 'ailenin kendi lotu girmez');
});

test('5116 girdiSec: ailenin red ve karar bekleyen parçası ayrı sınırlanır; toplam ikisini birlikte tutar', () => {
  const k = (kaliteDurumu: 'serbest' | 'red' | 'karar_bekliyor', serbest: string, x: { ortak?: true; partiEmriId?: number } = {}) => ({ serbest, kaliteDurumu, ...x });
  const sec = (l: readonly ReturnType<typeof k>[], [serbest, kusurlu, toplam]: [bigint, bigint, bigint]): number[] =>
    girdiSec(l, 9000n, 9000n, { serbest: serbest * 1000n, kusurlu: kusurlu * 1000n, toplam: toplam * 1000n }).map((x) => Number(x.miktar) / 1000);
  assert.deepEqual(sec([k('red', '3'), k('karar_bekliyor', '2')], [0n, 4n, 4n]), [3, 1], 'red ile karar bekleyen aynı hakkı paylaşır');
  assert.deepEqual(sec([k('serbest', '2'), k('red', '3')], [2n, 4n, 4n]), [2, 2], 'reddin düşürdüğü ayrılan bir kez karşılanır');
  assert.deepEqual(sec([k('serbest', '2', { ortak: true }), k('red', '3')], [0n, 1n, 1n]), [2, 1], 'kimseye ayrılmamış sağlam parça hakkı azaltmaz');
  assert.deepEqual(sec([k('red', '3', { partiEmriId: 7 }), k('red', '3')], [0n, 1n, 1n]), [3, 1], 'ailenin kendi lotundaki red girmez');
});

// 5059: A teslim almadan fazla sayıp eksiye düşer; hâlin toplamı o kadar azalır. B ile C, kendilerine ayrılmış ve gerçekten duran parçalarını yine
// sayar ve gönderir. Rota: OP 10 torna, OP 20 freze. Veriler uydurmadır (ORN-).
describe('stok: başka işin eksisi işin kendi payını azaltmaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, ayrilan, bakiye, basla, bitir, denge, emirAc, gecti, isAc, istasyon, istek, kisi, kisiler, kolAyir, lotAc, makineEkle, o, rezerve, say, statu, tx, yeniFreze, yolla } = kapaliEmirOrtami('stokkendipayi');
  // Emrin frezeden çıkışları: [lotlu, lotsuz].
  const cikan = async (e: Emir): Promise<[number, number]> => {
    const r = await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS s
      FROM stok_hareketi WHERE uretim_emri_id = $1 AND kaynak_konum_id = $2 AND tur IN ('transfer', 'cikis') AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id`, [e.id, yer.freze.konum]);
    return [r!.l, r!.s];
  };
  // A bir parça üretir, frezede ikisini sayar: eksisi 2, bir parçası tornada. B ile C'nin üçer parçası vardır; getir: frezeye alınanlar.
  const kur = async (getir: 'ikisi' | 'yalniz C' | 'hicbiri' = 'ikisi') => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 10);
    const [a, b, c] = [await isAc(2, ist, l, [1]), await isAc(3, ist, l), await isAc(3, ist, l)];
    if (getir !== 'hicbiri') for (const e of getir === 'ikisi' ? [b, c] : [c]) await alindi(await gecti(yolla(e.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(a, 2);
    assert.equal(await bakiye(yer.freze.konum, null), -2);
    return { a, b, c, ist, l };
  };
  const frezede = async (l: number): Promise<[number, number]> => [await bakiye(yer.freze.konum, l), await bakiye(yer.freze.konum, null)];
  const makineSay = async (e: Emir, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
  };

  test('K1, K11: B ve C kendi üçünü lotuyla sayar, eksi yalnız A nındır ve A nın parçası gelince azalır', async () => {
    const { a, b, c, ist, l } = await kur();
    await almadanSay(b, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await cikan(b), await cikan(c), await frezede(l)], [[3, 0], [3, 0], [0, -2]]);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual([await frezede(l), await cikan(b)], [[0, -1], [3, 0]]);
    await denge();
  });
  test('K1: makineden gelen sayım da kendi parçasını alır', async () => {
    const { b, c, l } = await kur();
    await basla(b.id);
    await makineSay(b, 3);
    assert.deepEqual([await cikan(b), await frezede(l), await ayrilan(c.id)], [[3, 0], [3, -2], 3]);
  });
  test('K2, K16: hurda lotuyla çıkar; azaltılan sayımın parçası B ye döner ve yeniden sayılır', async () => {
    const { b, c, l } = await kur();
    await basla(b.id);
    await say(b.id, 1, 'hurda');
    await say(b.id, 2);
    assert.deepEqual([await cikan(b), await frezede(l)], [[3, 0], [3, -2]]);
    await say(b.id, -1);
    assert.deepEqual(await frezede(l), [4, -2]);
    await say(b.id, 1);
    assert.deepEqual([await frezede(l), await ayrilan(b.id), await ayrilan(c.id)], [[3, -2], 0, 3]);
    await denge();
  });
  test('K3: B parçasını önceki istasyondan ileri, frezeden geri gönderir; payından fazlası gitmez', async () => {
    const x = await kur('hicbiri');
    assert.equal((await yolla(x.b.id, 4, x.l, { istasyonId: x.ist.id })).durum, 400);
    await alindi(await gecti(yolla(x.b.id, 3, x.l, { istasyonId: x.ist.id })), 3);
    assert.equal((await yolla(x.b.id, 3, x.l, { istasyonId: x.ist.id })).durum, 400, 'payı artık frezede; burada C nin üçü durur')
    await gecti(yolla(x.c.id, 3, x.l, { istasyonId: x.ist.id }));
    await alindi(await gecti(yolla(x.b.id, 3, x.l, { istasyonId: yer.freze.id }, { hedef: x.ist.id })), 3);
    assert.deepEqual([await frezede(x.l), await bakiye(x.ist.konum, x.l), await ayrilan(x.c.id)], [[0, -2], 7, 3]);
    await denge();
  });
  test('K9: kol payından fazlasını sayınca üst işin payını almaz, A nın eksisi olsun olmasın', async () => {
    for (const eksik of [true, false]) {
      await yeniFreze();
      const ist = await istasyon('talasli');
      const l = await lotAc(ist.konum, 12);
      const [a, u, c] = [await isAc(2, ist, l, [1]), await isAc(6, ist, l), await isAc(3, ist, l)];
      for (const [e, n] of [[u, 6], [c, 3]] as const) await alindi(await gecti(yolla(e.id, n, l, { istasyonId: ist.id })), n);
      const kol = { ...u, id: await kolAyir(u.id, 2) };
      if (eksik) await almadanSay(a, 2);
      await basla(kol.id);
      await say(kol.id, 4);
      assert.deepEqual([await cikan(kol), await ayrilan(u.id), await ayrilan(c.id)], [[2, 2], 4, 3], `eksik ${String(eksik)}`);
    }
  });
  test('K5, K6: payından fazla sayan işin fazlası eksidir; ortak parça C ye yetmek için gerekliyse alınmaz', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 10);
    const [a, b, c] = [await isAc(2, ist, l, [1]), await isAc(4, ist, l, [3]), await isAc(3, ist, l)];
    await alindi(await gecti(yolla(b.id, 3, l, { istasyonId: ist.id })), 3);
    await alindi(await gecti(yolla(c.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(a, 2);
    await almadanSay(b, 4);
    assert.deepEqual([await cikan(b), await frezede(l)], [[3, 1], [3, -3]]);
    await almadanSay(c, 3);
    assert.deepEqual([await cikan(c), await frezede(l)], [[3, 0], [0, -3]]);
  });
  test('K7: müdür B nin ayrılanını C ye verdiyse B nin payı yoktur; parça C nindir', async () => {
    const { b, c, l, ist } = await kur();
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [b.id]);
    await rezerve(c.id, 6);
    assert.equal((await yolla(b.id, 3, l, { istasyonId: yer.freze.id }, { hedef: ist.id })).durum, 400);
    await almadanSay(b, 3);
    assert.deepEqual([await cikan(b), await frezede(l)], [[0, 3], [6, -5]]);
  });
  test('K14: B nin parçası önceki istasyondayken burada duran C ninkini alamaz', async () => {
    const { b, c, l, ist } = await kur('yalniz C');
    await almadanSay(b, 3);
    assert.deepEqual([await cikan(b), await frezede(l)], [[0, 3], [3, -5]]);
    await almadanSay(c, 3);
    assert.deepEqual([await cikan(c), await frezede(l)], [[3, 0], [0, -5]]);
    await alindi(await gecti(yolla(b.id, 3, l, { istasyonId: ist.id })), 3);
    assert.deepEqual([await cikan(c), await frezede(l)], [[3, 0], [0, -2]]);
    await denge();
  });
  test('K15: ayrılanlar duran parçadan fazlayken C, B nin parçasını alamaz; iki sırada da herkes kendisininkini alır', async () => {
    for (const once of ['b', 'c'] as const) {
      const ist = await istasyon('talasli');
      const l = await lotAc(ist.konum, 10);
      const [a, b, c] = [await isAc(2, ist, l, [1]), await isAc(3, ist, l), await isAc(3, ist, l, [1])];
      for (const [e, n] of [[b, 3], [c, 1]] as const) await alindi(await gecti(yolla(e.id, n, l, { istasyonId: ist.id })), n);
      await almadanSay(a, 2);
      await rezerve(c.id, 3);
      for (const e of once === 'b' ? [b, c] : [c, b]) await almadanSay(e, 3);
      assert.deepEqual([await cikan(b), await cikan(c), (await frezede(l))[0]], [[3, 0], [1, 2], 0], once);
      await yeniFreze();
    }
  });
  test('K18: B nin parçasının biri karar bekliyorsa o parça kendi payı değildir', async () => {
    const { b, c, l } = await kur();
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: b.id, kaynak: 'serbest', hedef: 'karar_bekliyor', miktar: 1000n, aciklama: 'ORN' }));
    assert.equal(await bakiye(yer.freze.konum, l), 5);
    await almadanSay(c, 3);
    assert.deepEqual([await cikan(c), await bakiye(yer.freze.konum, l)], [[3, 0], 2]);
  });
  test('K20: B nin parçası iki lottaysa ikisi de lotuyla sayılır', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 4), await lotAc(ist.konum, 5)];
    const a = await isAc(2, ist, l1, [1]);
    const b = await isAc(5, ist, l1, [3, 2]);
    const c = await isAc(3, ist, l2);
    await alindi(await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id })), 3);
    await alindi(await gecti(yolla(b.id, 2, l2, { istasyonId: ist.id })), 2);
    await alindi(await gecti(yolla(c.id, 3, l2, { istasyonId: ist.id })), 3);
    await almadanSay(a, 2);
    await basla(b.id);
    await say(b.id, 4);
    await say(b.id, 1);
    await almadanSay(c, 3);
    assert.deepEqual([await cikan(b), await cikan(c), await bakiye(yer.freze.konum, null)], [[5, 0], [3, 0], -2]);
    await denge();
  });
  test('K10: B ile C aynı anda sayar, ikisi de kendi üçünü alır', async () => {
    const { b, c, l } = await kur();
    for (const e of [b, c]) await basla(e.id);
    await Promise.all([say(b.id, 3), say(c.id, 3)]);
    assert.deepEqual([await cikan(b), await cikan(c), await frezede(l)], [[3, 0], [3, 0], [0, -2]]);
    await denge();
  });
  // B'nin payı, B sayarken başka kayıtta değişiyordur: ilk okumada pay eksiktir, seçim satır kilidini bekleyip yeniden yapılınca tamdır.
  test('Test 3: eksik görünen seçim, satırı tutan kayıt bitince yeniden yapılır; haksız eksi yazılmaz', async () => {
    const { b, c, l } = await kur();
    await rezerve(b.id, 1);
    await rezerve(c.id, 5);
    await basla(b.id);
    let sayim = Promise.resolve();
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 FOR UPDATE', [yer.hm, yer.freze.konum]);
      for (const e of [b, c]) await db.sorgu('UPDATE stok_rezerve SET miktar = 3 WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, e.id, statu.get(10)]);
      sayim = say(b.id, 3);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
    });
    await sayim;
    assert.deepEqual([await cikan(b), await frezede(l), await ayrilan(c.id)], [[3, 0], [3, -2], 3]);
    await denge();
  });
  test('Test 2: parçası işin kendi üretim lotundaysa da A nın eksisi onu azaltmaz', async () => {
    const ist = await istasyon('talasli');
    const l2 = await lotAc(ist.konum, 3);
    const b = await isAc(3, ist, l2);
    const l1 = await lotAc(ist.konum, 5);
    const [a, c] = [await isAc(2, ist, l1, [1]), await isAc(3, ist, l1)];
    await lotuBagla(o().sahip, l2, b.id);
    for (const [e, l] of [[b, l2], [c, l1]] as const) await alindi(await gecti(yolla(e.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(a, 2);
    await almadanSay(b, 3);
    assert.deepEqual([await cikan(b), await frezede(l2), await ayrilan(c.id)], [[3, 0], [0, -2], 3]);
    await denge();
  });

  // Hammadde depoda; istasyona B için gelir, depoda kalan C'ye ayrılmıştır.
  const hamKur = async (n: number): Promise<{ a: Emir; b: Emir; ist: Yer }> => {
    const ist = await istasyon('talasli');
    const a = await emirAc(3, { ist, hamYeri: yer.depo });
    const [b, c] = [await emirAc(n, { ist, hamYeri: yer.depo, parti: a.parti }), await emirAc(36, { ist, hamYeri: yer.depo, parti: a.parti })];
    for (const e of [a, b]) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [yer.hm, c.id, 36]);
    const t = await istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, miktar: '4', statuId: null, partiId: a.parti, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: ist.id },
      uretimEmriId: b.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await alindi(t.govde.teslim, 4);
    await basla(a.id);
    await say(a.id, 3);
    await bitir(a.id);
    await basla(b.id);
    return { a, b, ist };
  };
  const ham = async (ist: Yer): Promise<[number, number]> => {
    const r = await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS s
      FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL`, [yer.hm, ist.konum]);
    return [r!.l, r!.s];
  };
  test('K4: hammaddede B kendisi için geleni lotuyla harcar, sağlam ve hurda; A nın eksisi durur', async () => {
    const { b, ist } = await hamKur(4);
    assert.deepEqual(await ham(ist), [4, -3]);
    await say(b.id, 1, 'hurda');
    await say(b.id, 3);
    assert.deepEqual(await ham(ist), [0, -3]);
    await denge();
  });
});
