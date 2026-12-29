import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { geriDonenAyiriciKaydet } from './servis/geri-donen.ts';
import { uygunsuzlukLotuKilidi } from './sorgular.ts';
import { BIRAK, geriDonenOrtami } from './geri-donen-ortak.test.ts';

// 5488: malzemeyi elle geri getiren öteki yollar, uygunsuzluğun dışında kalan haller ve aynı anda gelen kayıt.
describe('geri dönen malzeme: yollar ve eş zamanlı kayıt', () => {
  const t = geriDonenOrtami('stok_geri_donen_yollar');
  const duzelt = async (id: number, govde: object): Promise<string | undefined> => {
    const c = await t.istek<{ uyari?: string }>('yonetici', 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { neden: 'ORN yanlış', ...govde });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyari;
  };

  test('Üretim akışından geri alınan sarf katılır', async () => {
    const { x, lot } = await t.kur();
    const h = await t.lottanVer(x, lot, '45');
    const k = await t.ac(lot);
    const uyari = await duzelt(h, { eylem: 'geri_al' });
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    assert.ok(uyari?.includes(`45 kg ${k.no} uygunsuzluğuna katıldı`) === true, uyari);
  });
  test('Üretim akışından miktarı azaltılan sarfta yalnız fark katılır', async () => {
    const { x, lot } = await t.kur();
    const h = await t.lottanVer(x, lot, '45');
    await t.ac(lot, { miktar: 40 });
    assert.deepEqual(await t.stokHali(lot), { red: 15 });
    const uyari = await duzelt(h, { eylem: 'miktar', miktar: '40' });
    assert.deepEqual(await t.stokHali(lot), { red: 20 });
    assert.ok(uyari?.includes('geri gelen 5 kg') === true, uyari);
  });
  test('kararı bölünmüş lot: 10 hurda, 5 bırakılmış; dönen 45 serbest girer ve söylenir', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    const b = await t.ac(lot, { miktar: 5 });
    await t.kapat(b, BIRAK);
    const a = await t.ac(lot, { miktar: 10 });
    await t.kapat(a, 'Hurda');
    const uyari = await t.geriAl(h);
    assert.equal((await t.stokHali(lot)).serbest, 50);
    assert.ok(uyari?.includes(a.no) === true && uyari.includes('Hurda'), uyari);
  });
  test('ikinci kabulü kararını bekleyen lot: ilk kabulün çıkışı serbest döner, beklemeye alınmaz, söylenir', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 60);
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'karar_bekliyor', 40, now())", [x.k.ham, x.k.konum, lot]);
    const uyari = await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { karar_bekliyor: 40, serbest: 60 });
    assert.ok(uyari?.includes('60 kg serbest girdi') === true, uyari);
  });
  test('kırmızıyken çıkan malzeme, lot sonradan bırakılsa da kırmızı döner', async () => {
    const { x, lot } = await t.kur();
    await t.tx((db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId: lot, hedef: 'red', aciklama: 'ORN karar', enCok: '15' }));
    const h = await t.cikis(x, lot, 15, { cikisNedeni: 'fire', kaliteDurumu: 'red' });
    assert.equal(await t.geriAl(h), undefined);
    assert.deepEqual(await t.stokHali(lot), { red: 15, serbest: 45 });
  });
  test('lot iki yerde: yalnız dönen miktar değişir, öteki yerdeki serbest durur', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    const raf = (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'EP-GD-2', 'depo_zemini' FROM stok_konum WHERE id = $1 RETURNING id", [x.k.konum]))!.id;
    await t.ac(lot, { miktar: 25 });
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 7, now())", [x.k.ham, raf, lot]);
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 25, serbest: 42 });
    assert.equal((await t.o().sahip.tek<{ m: number }>("SELECT miktar::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND kalite_durumu = 'serbest'", [lot, raf]))!.m, 7);
  });
  test('eksiye düşmüş yere dönen: yalnız elde kalan kırmızı olur', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 60);
    const eksi = await t.cikis(x, lot, 10, { eksiOnay: true });
    assert.ok(eksi > 0);
    await t.ac(lot);
    await t.geriAl(h);
    assert.deepEqual(await t.stokHali(lot), { red: 50 });
  });

  test('sarfın geri alınması: katılan malzeme işe ayrılmış kalmaz', async () => {
    const { x, lot } = await t.kur();
    const ayrilan = async (): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [x.k.ham]))!.m;
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 45)', [x.k.ham, x.k.id]);
    const h = await t.lottanVer(x, lot, '45');
    assert.equal(await ayrilan(), 0);
    await t.ac(lot);
    await t.geriAl(h);
    assert.deepEqual([await t.stokHali(lot), await ayrilan()], [{ red: 60 }, 0]);
  });

  // İki istek lotun kilidinde sırayla bekler; bırakılınca ilk gelen önce biter.
  for (const once of ['geri al', 'uygunsuzluk'] as const) for (const kalanVar of [true, false]) test(`aynı anda: önce ${once}, lotta ${kalanVar ? '15 duruyor' : 'hiç kalmamış'}: serbest kalmaz, kapanışta 60 sorulur`, async () => {
    const { x, lot } = await t.kur();
    const h = await t.lottanVer(x, lot, kalanVar ? '45' : '60');
    const isler = [() => t.geriAl(h), () => t.ac(lot)] as const;
    const baslayan: Promise<unknown>[] = [];
    await t.tx(async (db) => {
      await uygunsuzlukLotuKilidi(db, [lot]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const [n, is] of (once === 'geri al' ? isler : isler.toReversed()).entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(t.o().sahip, pid, n + 1);
      }
    });
    await Promise.all(baslayan);
    assert.deepEqual(await t.stokHali(lot), { red: 60 });
    const [{ kimlik }] = await t.o().sahip.sorgu<{ kimlik: string }>("SELECT kimlik FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' ORDER BY surum DESC LIMIT 1") as [{ kimlik: string }];
    assert.deepEqual((await t.sorulan({ kimlik, no: '', govde: {}, surum: 0 })).map((p) => Number(p.redMiktar)), [60]);
  });
  // Dosyanın son denemesidir: bozuk ayırıcı kaydedilir.
  test('uygunsuzluğa katılamazsa geri alma da yazılmaz', async () => {
    const { x, lot } = await t.kur();
    const h = await t.cikis(x, lot, 45);
    await t.ac(lot);
    geriDonenAyiriciKaydet(() => Promise.reject(new Error('ORN ayırıcı')));
    const c = await t.geriAlDene(h);
    geriDonenAyiriciKaydet(null);
    assert.equal(c.durum, 500);
    assert.deepEqual(await t.stokHali(lot), { red: 15 });
    assert.equal(await t.o().sahip.tek('SELECT 1 AS var FROM stok_hareketi WHERE geri_alinan_id = $1', [h]), null);
  });
});
