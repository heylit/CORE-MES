import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import * as sorgular from './sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// Lot üretime girmişse kalite hareketini sayım ve ayırma yazar; kabulün kalkması onu geri almaz. Veriler uydurmadır.
describe('stok: üretime girmiş lotun kabulü kalkar, üretimdeki parçanın kararı kalır (gerçek PostgreSQL)', { timeout: 480_000 }, () => {
  const { ac, baslayan, bekler, dogru, ilkParca, istek, kapat, karar, o, olc, olur, say, yeniFreze } = uygunsuzlukKarariOrtami('stok_kabul_kalite_uretim');
  type Is = Awaited<ReturnType<typeof baslayan>>;
  interface C { mesaj?: string; kod?: string; uyarilar?: string[] }
  beforeEach(yeniFreze);
  // Lotun üretimden geçmiş (karar almış ya da hâl almış) parçası ve bütün stoğu.
  const stok = async (e: Is): Promise<string> => (await o().sahip.sorgu<{ s: boolean; q: string; m: number }>(
    'SELECT statu_id IS NOT NULL AS s, kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0 ORDER BY 1, 2', [e.parti]))
    .map((x) => `${x.s ? 'parça' : 'ham'} ${x.q} ${String(x.m)}`).join(', ');
  const iptal = async (e: Is): Promise<void> => {
    const { b } = (await o().sahip.tek<{ b: number }>('SELECT mal_kabul_id::int AS b FROM stok_mal_kabul_satiri WHERE parti_id = $1', [e.parti]))!;
    const yaz = (ek: object = {}) => istek<C>('yonetici', 'POST', `/stok/mal-kabuller/${String(b)}/duzelt`, { satirlar: [], ...ek });
    const once = await stok(e), ilk = await yaz();
    assert.equal(ilk.govde.kod, 'ONAY_GEREKLI', JSON.stringify(ilk.govde));
    assert.equal(await stok(e), once);
    assert.match((await olur(yaz({ eksiOnay: true }))).uyarilar!.join(), /üretime girdiği için bu parça kabulle birlikte stoktan çıkmadı; kararı değişmedi/);
  };
  const kararli = (s: string): string => s.split(', ').filter((x) => !x.includes('serbest')).join(', ');
  const kalir = async (e: Is): Promise<void> => {
    const once = await stok(e);
    await iptal(e);
    const sonra = await stok(e);
    assert.notEqual(kararli(once), '');
    assert.equal(kararli(sonra), kararli(once));
    assert.ok(!sonra.includes('parça serbest'), sonra);
    assert.deepEqual(await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db)), []);
  };

  test('ölçümle ayrılan parça bekler kalır, sonra hatalı kararı yazılır', async () => {
    const e = await baslayan();
    await say(e.id, 8);
    const a = await dogru(await olc(e, false));
    await kalir(e);
    await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
  });
  test('kabulü kalkan lotun parçası yeniden girilince Kalite bekler; ileti eski lottakini söyler, onun kararı değişmez', async () => {
    const e = await baslayan();
    await o().sahip.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER stok_mal_kabul_degismez');
    await o().sahip.sorgu("UPDATE stok_mal_kabul SET irsaliye_no = 'ORN-IRS-U' WHERE id = (SELECT mal_kabul_id FROM stok_mal_kabul_satiri WHERE parti_id = $1)", [e.parti]);
    await o().sahip.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER stok_mal_kabul_degismez');
    const { m } = (await o().sahip.tek<{ m: number }>('SELECT malzeme_id AS m FROM stok_parti WHERE id = $1', [e.parti]))!;
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN-U', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    await say(e.id, 8);
    await dogru(await olc(e, false));
    await iptal(e);
    const once = await stok(e);
    const r = await olur(istek<C & { belge: { id: number } }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', irsaliyeNo: 'ORN-IRS-U', satirlar: [{ malzemeId: m, miktar: '40' }] }));
    assert.match(r.uyarilar!.join(), /ile 40 adet girmişti; 8 adet reddedilmiş/);
    const { metin } = (await o().sahip.tek<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'stok.gkk-bekliyor' ORDER BY id DESC LIMIT 1"))!;
    assert.match(metin, /Eski lotta \(\S+\) 8 adet hâlâ duruyor/);
    assert.deepEqual(await o().sahip.sorgu('SELECT b.kalite_durumu AS q, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_mal_kabul_satiri s ON s.parti_id = b.parti_id WHERE s.mal_kabul_id = $1 AND b.miktar <> 0', [r.belge.id]), [{ q: 'karar_bekliyor', m: 40 }]);
    assert.equal(await stok(e), once);
  });
  test('ayrılanın bir bölümüne hatalı denmişse o da kalır', async () => {
    const e = await baslayan();
    await say(e.id, 8);
    const a = await dogru(await olc(e, false));
    await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    await kalir(e);
  });
  test('ilk parçası reddedilen kalır', async () => {
    const e = await baslayan();
    await bekler(e, 3);
    await ilkParca(e, 'ret');
    await kalir(e);
  });
  test('ilk parça kararı beklenen kalır, onaylanınca serbesttir', async () => {
    const e = await baslayan();
    await bekler(e, 3);
    await kalir(e);
    await ilkParca(e, 'onay');
    assert.equal(kararli(await stok(e)), '');
    assert.match(await stok(e), /parça serbest 3/);
  });
  test('ham maddenin reddi üretimin ayırdığıyla aynı lottaysa ikisi de kalır', async () => {
    const e = await baslayan();
    await ac('ORN-NCR-KU', e.parti, 5);
    await say(e.id, 8);
    await dogru(await olc(e, false));
    assert.equal(kararli(await stok(e)), 'ham red 5, parça karar_bekliyor 8');
    await kalir(e);
  });
  for (const kapali of [false, true]) {
    test(`sayılmış parçaya lot numarasıyla açılan uygunsuzluk ${kapali ? 'bir bölümü bırakılıp kapanmışsa' : 'açıkken'} reddedilen kalır`, async () => {
      const e = await baslayan(), no = `ORN-NCR-KU${kapali ? '2' : '1'}`;
      await say(e.id, 8);
      await ac(no, e.parti);
      assert.equal(kararli(await stok(e)), 'ham red 32, parça red 8');
      if (kapali) await kapat(no, 'Yeniden işle', [{ partiId: e.parti, miktar: '5' }]);
      const once = await stok(e);
      await iptal(e);
      const sonra = await stok(e);
      assert.equal(kararli(sonra), kararli(once));
      assert.equal(/parça serbest \d+/.exec(sonra)?.[0], /parça serbest \d+/.exec(once)?.[0]);
    });
  }
});
