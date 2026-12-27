import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { teslimAl } from './servis/uretim.ts';
import { hareketYaz } from './sorgular.ts';

// 5247 T9 (K13): aynı satıra aynı anda dokunan iki iş kullanıcıya hata vermez. Payların toplamının stoğu tuttuğu, iki işin de payında artık kalmadığı
// ve kaydın hatayla kapanmadığı her turda bakılır; yer başka işlemde kilitliyse kaydın `kilit` nedeniyle kapanması beklenen sonuçtur.
const TURLAR = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
describe('5247 parçanın sahibi: aynı anda iki iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { yer, alindi, basla, emirAc, fasonFirma, fasondanDondu, gonder, isEmriNo, istek, kismiFason, kisi, lotsuzParcali, o, op10, statu, surumu, yeniFreze } = ortakLotsuzOrtami('stok_pay_yaris');

  const birOku = async <T>(sql: string, p: unknown[]): Promise<T[]> => (await o().sahip.sorgu<{ x: T }>(sql, p)).map((r) => r.x);
  const kapanis = () => birOku<string | null>('SELECT kapanis_nedeni AS x FROM stok_pay_acilis WHERE malzeme_id = $1 ORDER BY id', [yer.hm]);
  const denetle = async (tur: number): Promise<boolean> => {
    const fark = await birOku<string>(
      `SELECT format('konum %s hâl %s: stok %s, pay %s', konum_id, statu_id, sum(b), sum(p)) AS x FROM (
         SELECT konum_id, parti_id, statu_id, kalite_durumu, miktar AS b, 0::numeric AS p FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL
         UNION ALL SELECT konum_id, parti_id, statu_id, kalite_durumu, 0, miktar FROM stok_pay WHERE malzeme_id = $1) t GROUP BY konum_id, parti_id, statu_id, kalite_durumu HAVING sum(b) <> sum(p)`, [yer.hm]);
    const neden = await kapanis();
    const acik = neden.at(-1) === null;
    assert.ok(neden.every((x) => x === null || x === 'kilit'), `tur ${String(tur)}: ${neden.join(', ')}`);
    if (acik) assert.deepEqual(fark, [], `tur ${String(tur)}`);
    return acik;
  };
  // Stok satırları tutulurken ilk iş kilitte bekler, ikincisi ona yetişir; tek turlarda tutmadan koşar.
  const birlikte = async (tur: number, isler: (() => Promise<unknown>)[]): Promise<void> => {
    const sirali = tur % 4 < 2 ? isler : [...isler].reverse();
    let sonuc: Promise<PromiseSettledResult<unknown>[]>;
    if (tur % 2 === 1) sonuc = Promise.allSettled(sirali.map((x) => x()));
    else {
      let tutulan: Promise<PromiseSettledResult<unknown>[]> | undefined;
      await o().vt.tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        tutulan = Promise.allSettled(sirali.map((x) => x()));
        await kilitteBekleyenler(o().sahip, pid, 1);
      });
      sonuc = tutulan!;
    }
    for (const x of await sonuc) assert.equal(x.status, 'fulfilled', x.status === 'rejected' ? `tur ${String(tur)}: ${String(x.reason)}` : '');
  };
  // Terminal ve teslim uçlarının koştuğu gibi: veritabanının düşürdüğü işlem yeniden koşar.
  const ucta = <T>(is: (db: Db) => Promise<T>): Promise<T> => kilitlenmedeYinele(o().vt, is);
  const say = async (id: number, adet: number): Promise<() => Promise<unknown>> => { const op = await kisi('operator'); return () => ucta((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' })); };
  const al = async (t: Teslim, adet: number): Promise<() => Promise<unknown>> => { const alan = await kisi('yonetici'); return () => ucta((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(adet) })); };
  const pay = (id: number, op = 10) => birOku<number>('SELECT COALESCE(sum(miktar), 0)::float8 AS x FROM stok_pay WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, id, statu.get(op)]).then((x) => x[0]!);

  test('aynı lotsuz satırdan iki iş aynı anda sayar', async () => {
    for (const i of TURLAR) {
      await yeniFreze();
      const [a, b] = [(await lotsuzParcali(3)).e.id, (await lotsuzParcali(4)).e.id];
      for (const id of [a, b]) await basla(id);
      await birlikte(i, [await say(a, 2), await say(b, 3)]);
      if (await denetle(i)) assert.deepEqual([await pay(a), await pay(b), await pay(a, 20), await pay(b, 20)], [1, 1, 2, 3], `tur ${String(i)}`);
    }
  });

  // C'nin hammaddesi yolda sayıldığı için parçası A'nınki gibi lotsuzdur.
  test('bir işin parçası satıra gelirken öteki aynı satırdan sayar', async () => {
    for (const i of TURLAR) {
      await yeniFreze();
      const a = (await lotsuzParcali(4)).e, c = await emirAc(3, { hamYeri: yer.depo });
      await gonder(c, 3, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
      await op10(c, 3);
      const t = await gonder({ ...c, parti: 0 }, 3, { partiId: null });
      await basla(a.id);
      await birlikte(i, [await al(t, 3), await say(a.id, 3)]);
      if (await denetle(i)) assert.deepEqual([await pay(a.id), await pay(a.id, 20), await pay(c.id)], [1, 3, 3], `tur ${String(i)}`);
    }
  });

  test('iki kardeş, birbirinin parçasını ters yönde aynı anda alır (takas)', async () => {
    for (const i of [-1, ...TURLAR]) {
      await yeniFreze();
      const e = await emirAc(6);
      await op10(e, 6);
      const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 3 }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const [a, b] = c.govde.altEmirIdleri as [number, number];
      // A'nın üç parçası frezede, B'ninki önceki istasyondadır; her biri ötekinin yerinden ikisini alır.
      await alindi(await gonder(e, 3, { uretimEmriId: a }), 3);
      const kisiId = (await kisi('yonetici')).id;
      const cik = (emir: number, konumId: number) => () => ucta(async (db) => {
        const y = { malzemeId: yer.hm, partiId: e.parti };
        const statuId = statu.get(10)!;
        await bakiyeDegistir(db, { ...y, konumId, statuId, fark: -2000n });
        await hareketYaz(db, hareket({ ...y, tur: 'cikis', cikisNedeni: 'fire', miktar: '2', kisiId, uretimEmriId: emir, partiSecimi: 'kisi', kaynakKonumId: konumId, kaynakStatuId: statuId }));
      });
      const isler = [cik(a, e.ist.konum), cik(b, yer.freze.konum)];
      // İlk tur sırayla koşar: yarış olmayınca kayıt kapanmaz.
      if (i === -1) { for (const x of isler) await x(); } else await birlikte(i, isler);
      const acik = await denetle(i);
      if (i === -1) assert.equal(acik, true);
      if (acik) assert.deepEqual([await pay(a), await pay(b)], [1, 1], `tur ${String(i)}`);
    }
  });

  // Yolların bir bölümü önce hareketi, bir bölümü önce bakiyeyi yazar. Hareket, payına dokunmadan önce bakiye satırını kilitlemeseydi ikisi birbirini beklerdi.
  test('bakiyeyi önce yazan ile hareketi önce yazan aynı işin parçasında birbirini kilitlemez', async () => {
    await yeniFreze();
    const { e } = await lotsuzParcali(4);
    const y = { malzemeId: yer.hm, partiId: null }, konumId = yer.freze.konum, statuId = statu.get(10)!, kisiId = (await kisi('yonetici')).id;
    const bakiye = (db: Db) => bakiyeDegistir(db, { ...y, konumId, statuId, fark: -1000n });
    const yaz = (db: Db) => hareketYaz(db, hareket({ ...y, tur: 'cikis', cikisNedeni: 'fire', miktar: '1', kisiId, uretimEmriId: e.id, kaynakKonumId: konumId, kaynakStatuId: statuId }));
    let ikinci: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await o().vt.tx(async (db) => {
      await bakiye(db);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      ikinci = Promise.allSettled([o().vt.tx(async (db2) => { await yaz(db2); await bakiye(db2); })]);
      await kilitteBekleyenler(o().sahip, pid, 1);
      await yaz(db);
    });
    assert.equal((await ikinci!)[0]!.status, 'fulfilled');
    assert.equal(await pay(e.id), 2);
  });

  test('iki kol aynı anda fasona kendi parçasından fazlasını gönderir, sonra ikisi birden döner', async () => {
    for (const i of TURLAR) {
      await yeniFreze();
      const e = await emirAc(12);
      await op10(e, 12);
      await alindi(await gonder(e, 12), 12);
      const kollar = [await kismiFason(e.id, 4, await fasonFirma(), false), await kismiFason(e.id, 4, await fasonFirma(), false)];
      const uc = (yol: string, g: object) => async (): Promise<void> => { const c = await istek<{ mesaj?: string }>('yonetici', 'POST', yol, g); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
      const gidisler = await Promise.all(kollar.map(async (k) => uc(`/adimli-emirler/${String(k)}/is-emirleri/${String(await isEmriNo(k, 20))}/fason-gidis`, { adet: 5, engelOnayi: true })));
      await birlikte(i, gidisler);
      if (await denetle(i)) assert.deepEqual([await pay(e.id), await pay(kollar[0]!), await pay(kollar[1]!)], [4, 4, 4], `tur ${String(i)}`);
      await birlikte(1, kollar.map((k) => async () => { const c = await fasondanDondu(k, 5); assert.equal(c.durum, 200, JSON.stringify(c.govde)); }));
      if (await denetle(i)) assert.equal(await pay(e.id, 20) + await pay(kollar[0]!, 20) + await pay(kollar[1]!, 20), 10, `tur ${String(i)}`);
    }
  });
});
