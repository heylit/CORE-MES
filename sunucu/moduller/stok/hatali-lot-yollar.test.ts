import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { istasyonLotKarari } from './disari.ts';
import { hataliLotOrtami, type Hata, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { malzemeBakiyeleri } from './sorgular.ts';

// 5349 dilim 1: -H beklerken yapılan öteki işler ona dokunmaz.
describe('stok: hatalı lot beklerken öteki işler (gerçek PostgreSQL)', () => {
  const {
    basla, bitir, defterTutar, dusen, ekle, eskiKayitYap, gonderIste, hatali, hataliIste, ileti, istek, karar, kayitIptal, kisiler, kur, lotStogu, o, say, stok, tasi, teslim, yolla,
  } = hataliLotOrtami('stok_hatali_yollar');

  // OP20'de duran 10 parçanın 1'i hatalı.
  async function op20de(statulu: boolean, adet = 1) {
    const x = await kur({ statulu, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    return { x, h: await hatali(x.e, adet, x.lot) };
  }
  const gelen = async (x: Kurulum, istasyonId: number): Promise<number> => {
    const c = await istek<IstasyonSepetleriCevabi & Hata>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${x.e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.gelen.bekleyen.filter((s) => s.uretimEmriId === x.e).reduce((t, s) => t + Number(s.miktar), 0);
  };

  for (const statulu of [false, true]) {
    test(`H2 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: 11 parçanın 1'i hatalı, 10'u sağlam; sonraki istasyonun geleni 10`, async () => {
      const x = await kur({ statulu, adet: 11 });
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 1, x.lot);
      await say(x.e, 10, h.lot.id);
      await bitir(x.e);
      assert.equal(await gelen(x, x.ist[1]!.id), 10);
    });
  }

  test('H2 -H lotu gönderilmez, bölünmez, birleştirilmez; sağlam lottan -H kadar fazlası da gönderilmez', async () => {
    const { x, h } = await op20de(false);
    const once = await stok(x);
    const git = (lot: Lot, miktar: number) => gonderIste('depo', {
      malzemeId: x.hm, miktar: String(miktar), statuId: null, kaynak: { istasyonId: x.ist[1]!.id }, hedef: { istasyonId: x.ist[2]!.id }, refakatPartisiId: lot.id,
    });
    for (const [ad, c] of [
      ['-H gönder', await git(h.hLot!, 1)],
      ['fazla gönder', await git(h.lot, 10)],
      ['-H böl', await istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${h.hLot!.id}/bol`, { miktar: '1' })],
      ['birleştir', await istek<Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [h.lot.id, h.hLot!.id] })],
      ['emre bağla', await istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${h.hLot!.id}/emre-bagla`, { uretimEmriId: x.e })],
    ] as const) assert.ok(c.durum >= 400 && c.durum < 500 && c.govde.mesaj.length > 0, `${ad}: ${c.durum} ${JSON.stringify(c.govde)}`);
    assert.equal(await stok(x), once);
    assert.equal((await git(h.lot, 9)).durum, 200);
  });

  for (const statulu of [false, true]) {
    test(`R2 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: bir fazla sağlam ve bir fazla hurda sayımı -H'den almaz`, async () => {
      for (const tur of ['saglam', 'hurda'] as const) {
        const { x, h } = await op20de(statulu);
        await say(x.e, 9, h.lot.id);
        await ileti(say(x.e, 1, h.lot.id, tur));
        assert.equal(await lotStogu(x, h.hLot!), `B/hm1/${statulu ? '10' : '-'}/karar_bekliyor=1`, tur);
        await defterTutar(x);
      }
    });

    test(`R3, E1 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: -H varken lot reddi kalan 9'u reddeder; eski kayıtta da 9`, async () => {
      for (const eski of [false, true]) {
        const { x, h } = await op20de(statulu);
        if (eski) await eskiKayitYap(x, h);
        const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]);
        const adet = await o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.e, isEmriId, istasyonId: x.ist[1]!.id, kisiId: kisiler.get('yonetici')!, karar: 'ret', adet: '10', lotNo: 'ORN-LOT' }));
        const hal = statulu ? '10' : '-';
        assert.equal(adet, '9', `eski ${eski}`);
        assert.equal(await stok(x), eski ? `B/hm1/${hal}/red=9 B/hm1/${hal}/serbest=1` : `B/hm1/${hal}/karar_bekliyor=1 B/hm1/${hal}/red=9`);
        await defterTutar(x);
      }
    });
  }

  test('R4 lot reddinden sonra ayrılan hatalı geri alınınca parça yine red', async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]);
    await o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.e, isEmriId, istasyonId: x.ist[1]!.id, kisiId: kisiler.get('yonetici')!, karar: 'ret', adet: '10', lotNo: 'ORN-LOT' }));
    assert.equal(await stok(x), 'B/hm1/10/red=10');
    const h = await hatali(x.e, 1, x.lot);
    assert.equal(await lotStogu(x, h.hLot!), 'B/hm1/10/karar_bekliyor=1');
    assert.equal((await kayitIptal(x.e, h.kayit)).durum, 200);
    assert.equal(await stok(x), 'B/hm1/10/red=10');
    await defterTutar(x);
  });

  test('E3 ayırma, geri alma ve bölme Logo\'ya giden fiş doğurmaz; hurda ve reworkün fişleri eski kayıtla aynı', async () => {
    const fisler = (x: Kurulum) => o().vt.sorgu(
      `SELECT f.tur, sum(h.miktar)::text AS m, count(*)::int AS n FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi b ON b.fis_id = f.id JOIN stok_hareketi h ON h.id = b.hareket_id
        WHERE h.malzeme_id = ANY($1::int[]) GROUP BY 1 ORDER BY 1`, [[x.hm, x.mm]]);
    const x = await kur({ statulu: true });
    await basla(x.e, x.lot.id);
    await say(x.e, 4, x.lot.id);
    const once = await fisler(x);
    const a = await hatali(x.e, 1, x.lot);
    assert.equal((await kayitIptal(x.e, a.kayit)).durum, 200);
    await hatali(x.e, 3, a.lot);
    assert.deepEqual(await fisler(x), once);
    for (const k of ['hurda', 'rework'] as const) {
      const [yeni, eski] = [await op20de(true), await op20de(true)];
      await eskiKayitYap(eski.x, eski.h);
      for (const { h } of [yeni, eski]) await karar(h.kayit, k);
      assert.deepEqual(await fisler(yeni.x), await fisler(eski.x), k);
    }
  });

  test('E17 red -H envanter sayımının satırlarında kendi lotuyla durur, sağlam lota eklenmez', async () => {
    const { x, h } = await op20de(true);
    await karar(h.kayit, 'red');
    const satirlar = (await o().vt.tx((db) => malzemeBakiyeleri(db, x.hm))).filter((b) => b.konumId === x.ist[1]!.konum).map((b) => `${b.kaliteDurumu}=${Number(b.miktar)}`).sort();
    assert.deepEqual(satirlar, ['red=1', 'serbest=9']);
  });

  test('E16 benzeri: kalan parçalar yoldayken hatalıya karar; teslim alınabilir kalır', async () => {
    const x = await kur({ statulu: true, adim: 2 });
    await basla(x.e, x.lot.id);
    await say(x.e, 9, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    await bitir(x.e);
    const t = await yolla(x, h.lot, 9, x.ist[0]!, x.ist[1]!, x.statu(10));
    await karar(h.kayit, 'hurda');
    await teslim('operator', t, '9');
    assert.equal(await stok(x), 'B/hm1/10/serbest=9');
    assert.deepEqual(await dusen(x), { hm1: 1 });
    await defterTutar(x);
  });

  // İşler verilen sırayla aynı bakiye satırında beklemeye başlar, sonra kilit bırakılır.
  async function bulustur(x: Kurulum, ...isler: (() => Promise<unknown>)[]): Promise<string[]> {
    const baslayan: Promise<unknown>[] = [];
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.e]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (const [n, is] of isler.entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    return (await Promise.allSettled(baslayan)).map((r) => (r.status === 'fulfilled' ? 'tamam' : String((r.reason as Error).message)));
  }
  const olsun = async (c: Promise<{ durum: number; govde: Hata }>): Promise<void> => { const r = await c; if (r.durum !== 200) throw new Error(r.govde.mesaj); };

  test('H18 aynı anda iki hatalı; hatalı ile sayım; karar ile geri alma (iki sırada da): çift düşüm ve kilitlenme yok', async () => {
    for (let sira = 0; sira < 2; sira += 1) {
      const sirala = <T,>(a: T, b: T): [T, T] => (sira === 0 ? [a, b] : [b, a]);
      const x = await kur({ statulu: true });
      await basla(x.e, x.lot.id);
      const iki = await bulustur(x, () => olsun(hataliIste(x.e, 1, null)), () => olsun(hataliIste(x.e, 2, null)));
      assert.deepEqual(iki, ['tamam', 'tamam']);
      assert.equal(await stok(x), 'A/hm1/-/karar_bekliyor=3 A/hm1/-/serbest=7');
      await defterTutar(x);

      const y = await kur({ statulu: true });
      await basla(y.e, y.lot.id);
      const [hataliOl, sayOl] = [() => olsun(hataliIste(y.e, 1, null)), () => say(y.e, 9)];
      const s = await bulustur(y, ...sirala<() => Promise<unknown>>(hataliOl, sayOl));
      assert.ok(s.includes('tamam'), s.join());
      if (s.every((r) => r === 'tamam')) assert.equal(await stok(y), 'A/hm1/-/karar_bekliyor=1 A/hm1/10/serbest=9');
      await defterTutar(y);

      const { x: z, h } = await op20de(true);
      const k = await bulustur(z, ...sirala<() => Promise<unknown>>(() => karar(h.kayit, 'hurda'), () => olsun(kayitIptal(z.e, h.kayit))));
      assert.equal(k.filter((r) => r === 'tamam').length, 1, k.join(' | '));
      const hurda = (await dusen(z)).hm1 === 1;
      assert.equal(await stok(z), hurda ? 'B/hm1/10/serbest=9' : 'B/hm1/10/serbest=10');
      await defterTutar(z);
    }
  });
});
