// 5327: eski ilk parça kararlarının izi. Bozuk durum, eski kodun yazdığı hareketlerle kurulur: karar en eski bekleyen satırdan başlar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ilkParcaKararIzleri } from './karar-izi.ts';
import { kararIzleri, type IzDuzeltmesi, type IzKarari, type IzNeti, type IzSatiri } from './karar-izi-kurallar.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

describe('Defter farkları: eski ilk parça kararlarının izi', () => {
  const { alindi, basla, emirAc, gonder, kisi, o, op10, statu, tx, yeniFreze, yer } = ayrilanParcaOrtami('karar_izi');
  const bekleyen = async (e: Emir, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true }));
  };
  const karar = async (e: Emir, ne: 'onay' | 'ret'): Promise<void> => { const y = await kisi('yonetici'); await tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, ne)); };
  const eskiKarar = async (e: Emir, ne: 'onay' | 'ret', yerler: readonly (readonly [Emir, number])[]): Promise<void> => {
    const y = await kisi('yonetici');
    for (const [nerede, adet] of yerler) {
      await tx((db) => kaliteDegistir(db, y.id, {
        malzemeId: yer.hm, konumId: nerede.ist.konum, partiId: nerede.parti, statuId: statu.get(10)!, kaynak: 'karar_bekliyor', hedef: ne === 'ret' ? 'red' : 'serbest',
        miktar: BigInt(adet) * 1000n, uretimEmriId: e.id, aciklama: `Kalite kararı: ${ne} · emir ORN`,
      }));
    }
  };
  // B 4, A 8 saydı.
  const ikiIs = async (): Promise<[Emir, Emir]> => {
    await yeniFreze();
    const [a, b] = [await emirAc(20), await emirAc(20)];
    await basla(b.id);
    await bekleyen(b, 4);
    await basla(a.id);
    await bekleyen(a, 8);
    return [a, b];
  };
  const izler = async (): Promise<unknown[]> => (await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === yer.hm)
    .map((i) => [i.tur, i.emirId, i.karar, i.konumId, Number(i.miktar), Number(i.yerde), i.sahipler.map((s) => s.emirId)]);

  test('A ret, B onay eski kodla yazılmış: iki yer de listelenir; sahibi, adedi ve orada kalan görünür', async () => {
    const [a, b] = await ikiIs();
    await eskiKarar(a, 'ret', [[b, 4], [a, 4]]);
    await eskiKarar(b, 'onay', [[a, 4]]);
    await karar(a, 'ret');
    await karar(b, 'onay');
    assert.deepEqual((await izler()).sort(), [
      ['karisan', a.id, 'ret', b.ist.konum, 4, 4, [b.id]],
      ['karisan', b.id, 'onay', a.ist.konum, 4, 4, [a.id]],
    ].sort());
    // Parçaya bakılıp kayıt elle düzeltilince satır düşer.
    const kaliteci = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, kaliteci.id, {
      malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'red', miktar: 4000n, uretimEmriId: null, aciklama: 'ORN düzeltme',
    }));
    assert.deepEqual(await izler(), [['karisan', a.id, 'ret', b.ist.konum, 4, 4, [b.id]]]);
  });
  test('iki işe de aynı karar verilmişse parçanın kalitesi doğrudur, listelenmez', async () => {
    const [a, b] = await ikiIs();
    await eskiKarar(a, 'onay', [[b, 4], [a, 4]]);
    await eskiKarar(b, 'onay', [[a, 4]]);
    await karar(a, 'onay');
    await karar(b, 'onay');
    assert.deepEqual(await izler(), []);
  });
  test("öteki işin kararı daha verilmemişse onun parçasına yazılan listelenir", async () => {
    const [a, b] = await ikiIs();
    await eskiKarar(a, 'ret', [[b, 4], [a, 4]]);
    assert.deepEqual(await izler(), [['karisan', a.id, 'ret', b.ist.konum, 4, 4, [b.id]]]);
  });
  test('bugünkü kodla verilen kararlar iz bırakmaz: yerde, sonraki istasyonda, adsız taşınmış', async () => {
    for (const adsiz of [false, true]) {
      const [a, b] = await ikiIs();
      await alindi(await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor', ...(adsiz && { uretimEmriId: null }) }), 3);
      await karar(a, 'ret');
      await karar(b, 'onay');
      assert.deepEqual(await izler(), [], `adsiz ${String(adsiz)}`);
    }
  });
  test('kararı verilmiş işin karar bekleyen kalmış parçası ayrı türle listelenir', async () => {
    const [a] = await ikiIs();
    await karar(a, 'ret');
    // Eski kod yoldaki parçayı kararın dışında bırakıyordu.
    const y = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, y.id, {
      malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: statu.get(10)!, kaynak: 'red', hedef: 'karar_bekliyor', miktar: 3000n, uretimEmriId: a.id, aciklama: 'ORN yolda kalan',
    }));
    assert.deepEqual(await izler(), [['bekleyen', a.id, 'ret', a.ist.konum, 3, 3, []]]);
  });
  test('son adımın ürettiği parçada (hâli yok) da orada kalan yazar, yanlış red parça da listelenir', async () => {
    const [op, y] = [await kisi('operator'), await kisi('yonetici')];
    const sayilan = async (adet: number): Promise<{ e: Emir; satir: { malzemeId: number; konumId: number; partiId: number | null; statuId: null } }> => {
      await yeniFreze();
      const e = await emirAc(20, { adimlar: 2 });
      await op10(e, adet);
      await alindi(await gonder(e, adet), adet);
      await basla(e.id);
      await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true }));
      const [satir] = await o().vt.sorgu<{ malzemeId: number; konumId: number; partiId: number | null; statuId: null }>(
        `SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", parti_id AS "partiId", statu_id AS "statuId" FROM stok_bakiye
          WHERE statu_id IS NULL AND kalite_durumu = 'karar_bekliyor' AND miktar = $1 ORDER BY id DESC LIMIT 1`, [adet]);
      return { e, satir: satir! };
    };
    const [b, a] = [await sayilan(4), await sayilan(8)];
    const eski = (e: Emir, nerede: typeof a, hedef: 'red' | 'serbest'): Promise<unknown> => tx((db) => kaliteDegistir(db, y.id, {
      ...nerede.satir, kaynak: 'karar_bekliyor', hedef, miktar: 4000n, uretimEmriId: e.id, aciklama: `Kalite kararı: ${hedef === 'red' ? 'ret' : 'onay'} · emir ORN`,
    }));
    await eski(a.e, b, 'red');
    await eski(a.e, a, 'red');
    await eski(b.e, a, 'serbest');
    const l = (await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === a.satir.malzemeId);
    assert.deepEqual(l.map((i) => [i.tur, i.emirId, i.karar, i.statuId, i.konumId, Number(i.miktar), Number(i.yerde), i.sahipler.map((x) => x.emirId)]).sort(), [
      ['karisan', a.e.id, 'ret', null, b.satir.konumId, 4, 4, [b.e.id]],
      ['karisan', b.e.id, 'onay', null, a.satir.konumId, 4, 4, [a.e.id]],
    ].sort());
  });
  test('kararı bugünkü kodla verilen yoldaki parça iz bırakmaz', async () => {
    const [a] = await ikiIs();
    await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' });
    await karar(a, 'ret');
    assert.deepEqual(await izler(), []);
  });
});

describe('Defter farkları: ölçümle ayrılan parça', () => {
  const { basla, dogru, emirAc, kisi, kalite, olc, tx, yer, yeniFreze } = olcumAyirmasiOrtami('karar_izi_ayrilan');
  test('ilk parça kararı verilmiş işin ölçüm yüzünden ayrılan parçası listelenmez', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await basla(e.id);
    const [op, y] = [await kisi('operator'), await kisi('yonetici')];
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { kararBekliyor: true }));
    await tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, 'onay'));
    await dogru(await olc(e, false));
    assert.deepEqual(await kalite(), [0, 5, 0]);
    assert.deepEqual((await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === yer.hm), []);
  });
});

describe('kararIzleri', () => {
  const [A, B] = [1, 2];
  const zaman = (gun: number): string => `2026-12-0${String(gun)}T09:00:00+03:00`;
  const y = (konumId: number) => ({ malzemeId: 1, statuId: 5, konumId, partiId: 1 });
  const k = (konumId: number, uretimEmriId: number, hedef: IzKarari['hedef']): IzKarari => ({ ...y(konumId), uretimEmriId, hedef, zaman: zaman(5) });
  const n = (konumId: number, uretimEmriId: number, net: number): IzNeti => ({ ...y(konumId), uretimEmriId, net: String(net) });
  const s = (konumId: number, kaliteDurumu: IzSatiri['kaliteDurumu'], miktar: number): IzSatiri => ({ ...y(konumId), kaliteDurumu, miktar: String(miktar) });
  const al = (...p: Parameters<typeof kararIzleri>) => kararIzleri(...p).map((i) => [i.tur, i.uretimEmriId, Number(i.miktar) / 1000, Number(i.yerde) / 1000]);
  const [kararlar, netler] = [[k(20, A, 'red'), k(10, B, 'serbest')], [n(20, A, -4), n(20, B, 4), n(10, A, 4), n(10, B, -4)]];

  test('yanlış red kullanılıp gitmişse satır kalkar, yanlış onay yerde kalmasa da görünür', () => {
    assert.deepEqual(al(kararlar, netler, [], new Set()), [['karisan', B, 4, 0]]);
    assert.deepEqual(al(kararlar, netler, [s(20, 'red', 3)], new Set()), [['karisan', A, 4, 3], ['karisan', B, 4, 0]]);
  });
  test('elle düzeltilen adet listeden düşer; karardan önceki ya da öteki kalitedeki değişiklik düşürmez', () => {
    const d = (konumId: number, kaliteDurumu: 'serbest' | 'red', gun: number, miktar: number): IzDuzeltmesi => ({ ...y(konumId), kaliteDurumu, zaman: zaman(gun), miktar: String(miktar) });
    const ile = (...l: IzDuzeltmesi[]) => al(kararlar, netler, [s(20, 'red', 4), s(10, 'serbest', 4)], new Set(), l);
    assert.deepEqual(ile(), [['karisan', A, 4, 4], ['karisan', B, 4, 4]]);
    assert.deepEqual(ile(d(10, 'serbest', 9, 4)), [['karisan', A, 4, 4]]);
    assert.deepEqual(ile(d(10, 'serbest', 9, 3), d(20, 'red', 9, 4)), [['karisan', B, 1, 1]]);
    assert.deepEqual(ile(d(10, 'serbest', 1, 4), d(10, 'red', 9, 4)), [['karisan', A, 4, 4], ['karisan', B, 4, 4]]);
  });
  test('sahiplerin payı yerde duruyorsa karar onların parçasına yazılmamıştır', () => {
    assert.deepEqual(al([k(20, A, 'red')], [n(20, A, -4), n(20, B, 4)], [s(20, 'karar_bekliyor', 4), s(20, 'red', 4)], new Set([B])), []);
  });
  test('başka işin kendi adıyla götürdüğü parça, vardığı yerde götürenin sayılmaz', () => {
    // B, A'nın 6 parçasını 10'dan 30'a kendi adıyla taşıdı; A'nın kararı onları 30'da buldu.
    const g: Parameters<typeof kararIzleri> = [[k(30, A, 'red')], [n(10, A, 6), n(10, B, -6), n(30, A, -6), n(30, B, 6)], [s(30, 'red', 6)], new Set()];
    assert.deepEqual(al(...g), []);
    assert.deepEqual(al(g[0], [n(10, A, 6), n(10, B, -2), n(30, A, -6), n(30, B, 6)], g[2], g[3]), [['karisan', A, 4, 4]], 'taşıdığından fazlası kendi parçasıdır');
  });
  test('sayımı hâlâ karar bekleyen işin parçası "bekleyen" değildir', () => {
    const g: Parameters<typeof kararIzleri> = [[k(10, A, 'red')], [n(10, A, 3)], [s(10, 'karar_bekliyor', 3)], new Set([A])];
    assert.deepEqual(al(...g), []);
    assert.deepEqual(al(g[0], g[1], g[2], new Set()), [['bekleyen', A, 3, 3]]);
  });
});
