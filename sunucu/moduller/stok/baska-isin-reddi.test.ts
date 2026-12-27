import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi, type HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, uretimGirdiUyarisi, yenidenSunulanLotuKabulEt } from './disari.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { reddenAlinabilir } from './kurallar.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5109: istasyonda duran reddedilmiş ya da karar bekleyen parça sahibi işindir; parçasını teslim almadan sayan başka iş onu harcamaz, kendi eksisini
// yazar. Veriler uydurmadır (ORN-).
describe('stok: red parçadan emrin alabileceği', () => {
  const b = (n: number): bigint => BigInt(n) * 1000n;
  const al = (red: number, acik: number, netler: readonly [number, number, number][], ...emirler: number[]): number =>
    Number(reddenAlinabilir({ red: b(red), acik: b(acik), netler: netler.map(([uretimEmriId, r, a]) => ({ uretimEmriId, red: b(r), acik: b(a) })) }, emirler)) / 1000;
  test('red yazılı işindir; hiçbir işin olmayanı herkes alır', () => {
    assert.deepEqual([al(3, 0, [[1, 3, 0]], 1), al(3, 0, [[1, 3, 0]], 2), al(5, 0, [[1, 3, 0]], 2), al(4, 0, [], 2)], [3, 0, 2, 4]);
    assert.deepEqual([al(4, 0, [[1, 3, 0], [2, 1, 0]], 1), al(4, 0, [[1, 3, 0], [2, 1, 0]], 2), al(4, 0, [[1, 3, 0], [2, 1, 0]], 2, 1)], [3, 1, 4]);
  });
  test('emirsiz hareketle red olan parça, neti serbestte duranı aşan işlerindir', () => {
    const iki: [number, number, number][] = [[1, 0, 3], [2, 0, 3]];
    assert.deepEqual([al(2, 4, iki, 1), al(2, 4, iki, 2), al(2, 4, iki, 9)], [2, 2, 0]);
    // 9 serbest satırda eksiye düşmüştür; eksisi C'nin reddini sahipsiz göstermez.
    assert.deepEqual([al(3, -3, [[1, 0, 3], [9, 0, -3]], 1), al(3, -3, [[1, 0, 3], [9, 0, -3]], 9)], [3, 0]);
  });
  test('başkasının harcadığı eski red satırdan çoksa fazlası ilk girenden düşer', () => {
    const eski: [number, number, number][] = [[1, 3, 0], [4, 3, 0], [2, -3, 0]];
    assert.deepEqual([al(3, 0, eski, 1), al(3, 0, eski, 4), al(3, 0, eski, 2)], [0, 3, 0]);
  });
  test('kolunun ya da kardeşinin adıyla durandan yalnız onun beklemediği alınır', () => {
    const netler = [{ uretimEmriId: 1, red: 0n, acik: 0n }, { uretimEmriId: 2, red: 4n, acik: 0n }, { uretimEmriId: 3, red: 2n, acik: 1n }];
    const s = { red: 6n, acik: 1n, netler };
    assert.equal(reddenAlinabilir(s, [1]), 0n, 'aile verilmezse başkasınındır');
    assert.equal(reddenAlinabilir(s, [1], new Map([[2, 4n], [3, 3n]])), 0n, 'ikisi de parçasını sayacak');
    assert.equal(reddenAlinabilir(s, [1], new Map([[2, 0n], [3, 3n]])), 4n, 'kol payını başka parçadan aldı');
    assert.equal(reddenAlinabilir(s, [1], new Map([[2, 3n], [3, 1n]])), 3n, 'orada duran sağlamı da beklediğini karşılar');
  });
});

describe('stok: başka işin reddedilmiş parçası sayımda harcanmaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, ayir, basla, bitir, denge, durumYaz, gecti, gonder, isAc, istasyon, isEmriNo, karar, kisi, kolAyir, lotAc, makineEkle, o, say, statu, tx, yolla } = kapaliEmirOrtami('stokbaskared');
  const yonetici = async (): Promise<number> => (await kisi('yonetici')).id;
  // Frezedeki parça: "statü/kalite lotlu mu = adet".
  const freze = async (): Promise<string> => (await o().vt.sorgu<{ s: number; k: string; l: boolean; m: number }>(
    'SELECT statu_id AS s, kalite_durumu AS k, parti_id IS NOT NULL AS l, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL AND miktar <> 0 GROUP BY 1, 2, 3', [yer.hm, yer.freze.konum]))
    .map((x) => `${String([...statu].find(([, id]) => id === x.s)![0])}/${x.k}${x.l ? '/lot' : ''}=${String(x.m)}`).sort().join(' ');
  // Emrin frezede o hâldeki neti: [serbest, red].
  const neti = async (e: Emir, op: 10 | 20): Promise<[number, number]> => {
    const r = (await o().vt.tek<{ s: number; r: number }>(`SELECT COALESCE(sum(m) FILTER (WHERE k = 'serbest'), 0)::float AS s, COALESCE(sum(m) FILTER (WHERE k = 'red'), 0)::float AS r FROM (
        SELECT COALESCE(hedef_kalite_durumu, 'serbest') AS k, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND hedef_konum_id = $2 AND malzeme_id = $3 AND hedef_statu_id = $4
        UNION ALL SELECT COALESCE(kaynak_kalite_durumu, 'serbest'), -miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND kaynak_konum_id = $2 AND malzeme_id = $3 AND kaynak_statu_id = $4) x`,
    [e.id, yer.freze.konum, yer.hm, statu.get(op)]))!;
    return [r.s, r.r];
  };
  const lotKarari = async (e: Emir, op: number, adet: number) => ({ uretimEmriId: e.id, isEmriId: await isEmriNo(e.id, op), istasyonId: yer.freze.id, kisiId: await yonetici(), adet: String(adet), lotNo: 'ORN-LOT' });
  const reddet = async (e: Emir, op: number, adet: number): Promise<void> => {
    const g = await lotKarari(e, op, adet);
    assert.equal(await tx((db) => istasyonLotKarari(db, { ...g, karar: 'ret' })), String(adet));
  };
  // Parçaları aynı satın alma lotunda duran işler; C'ninki frezeye teslim alınmış, ötekilerinki tornada.
  const ortakLot = async (...adetler: number[]): Promise<{ c: Emir; isler: Emir[]; ist: Yer; l: number }> => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 30);
    const [c, ...isler] = [] as Emir[];
    const hepsi = [...(c === undefined ? [] : [c]), ...isler];
    for (const n of adetler) hepsi.push(await isAc(n, ist, l));
    await alindi(await gecti(yolla(hepsi[0]!.id, adetler[0]!, l, { istasyonId: ist.id })), adetler[0]!);
    return { c: hepsi[0]!, isler: hepsi.slice(1), ist, l };
  };
  // Parçası teslim alınmadan sayıldığı için frezede lotsuz duran iş (OP 30'u da frezededir) ve parçası başka istasyonda OP 20'den çıkmış iş.
  const lotsuzC = async (adet: number): Promise<Emir> => {
    const ist = await istasyon('talasli');
    const c = await isAc(adet, ist, await lotAc(ist.konum, adet));
    await almadanSay(c, adet);
    return c;
  };
  const baskaYerdeB = async (adet: number): Promise<{ b: Emir; g: Yer }> => {
    const [ist, g] = [await istasyon('talasli'), await istasyon('talasli')];
    const b = await isAc(adet, ist, await lotAc(ist.konum, adet));
    const op20 = await isEmriNo(b.id, 20);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [op20, await makineEkle(g.id), g.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [b.id, g.id]);
    await o().sahip.sorgu('DELETE FROM rota_is_emri_yeri WHERE is_emri_id = $1', [op20]);
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [op20, g.konum]);
    await alindi(await gonder(b, adet, { hedef: { istasyonId: g.id } }), adet);
    await basla(b.id);
    await say(b.id, adet);
    await bitir(b.id);
    return { b, g };
  };

  test('R1: lotsuz red parça durur, B kendi eksisini yazar; B\'nin parçası gelince eksi kapanır', async () => {
    const c = await lotsuzC(5);
    await reddet(c, 20, 3);
    await bitir(c.id);
    const { b, g } = await baskaYerdeB(3);
    await almadanSay(b, 3);
    assert.deepEqual([await neti(c, 20), await neti(b, 20)], [[2, 3], [-3, 0]]);
    assert.match(await freze(), /20\/red=3/);
    await alindi(await gonder(b, 3, { statuId: statu.get(20)!, partiId: b.parti, kaynak: { istasyonId: g.id }, hedef: { istasyonId: yer.freze.id } }), 3);
    assert.deepEqual([await neti(c, 20), await neti(b, 20)], [[2, 3], [0, 0]]);
    // C önce sağlamını, sonra kendi reddini sayar.
    await almadanSay(c, 2);
    assert.deepEqual(await neti(c, 20), [0, 3]);
    await say(c.id, 3);
    assert.deepEqual(await neti(c, 20), [0, 0]);
    await denge();
  });
  test('C\'nin sağlamı B\'nin eksisi yüzünden görünmezken de C önce onu, sonra reddini sayar', async () => {
    const c = await lotsuzC(5);
    await reddet(c, 20, 3);
    await bitir(c.id);
    const { b } = await baskaYerdeB(3);
    await almadanSay(b, 3);
    await almadanSay(c, 2);
    assert.deepEqual([await neti(c, 20), await neti(b, 20)], [[0, 3], [-3, 0]]);
    await say(c.id, 1);
    assert.deepEqual(await neti(c, 20), [0, 2]);
    await denge();
  });
  test('R2, R9: satın alma lotundaki red de sahibinindir; B\'nin sayımı geri alınınca ikisi de eski hâlindedir', async () => {
    const { c, isler: [b] } = await ortakLot(5, 3);
    await reddet(c, 20, 5);
    await almadanSay(b!, 3);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 5], [-3, 0]]);
    await say(b!.id, -3);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 5], [0, 0]]);
    assert.equal(await freze(), '10/red/lot=5');
    await denge();
  });
  test('R3: karar bekleyen parça da sahibinindir', async () => {
    const { c, isler: [b], l } = await ortakLot(3, 3);
    const y = await yonetici();
    await tx((db) => kaliteDegistir(db, y, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: c.id, kaynak: 'serbest', hedef: 'karar_bekliyor', miktar: 3000n, aciklama: 'ORN' }));
    await almadanSay(b!, 3);
    assert.match(await freze(), /10\/karar_bekliyor\/lot=3/);
    await denge();
  });
  test('R4, R7, R16: iş kendi sağlamını ve kendi reddini alır, yetmeyeni eksiye yazar; başkasının reddi kalır', async () => {
    const { c, isler: [b], ist, l } = await ortakLot(3, 3);
    await reddet(c, 20, 3);
    await alindi(await gecti(yolla(b!.id, 2, l, { istasyonId: ist.id })), 2);
    await reddet(b!, 20, 1);
    await almadanSay(b!, 3);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 3], [-1, 0]]);
    assert.equal(await freze(), '10/red/lot=3 10/serbest=-1 20/red/lot=1 20/red=1 20/serbest/lot=1', 'eksi yazılan parçanın ürünü de aynı sayımdaki kendi reddinin kalitesindedir (138 a)');
    await almadanSay(c, 3);
    assert.deepEqual(await neti(c, 10), [0, 0]);
    await denge();
  });
  test('R8: hurda sayımı da başka işin reddini harcamaz', async () => {
    const { c, isler: [b] } = await ortakLot(3, 3);
    await reddet(c, 20, 3);
    await basla(b!.id);
    await say(b!.id, 1, 'hurda');
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 3], [-1, 0]]);
    await denge();
  });
  test('R10: emirsiz hareketle red olan lotta da B başkasının parçasını almaz, sahipleri alır', async () => {
    const { c, isler: [d, b], ist, l } = await ortakLot(3, 3, 3);
    await alindi(await gecti(yolla(d!.id, 3, l, { istasyonId: ist.id })), 3);
    const y = await yonetici();
    await tx((db) => kaliteDegistir(db, y, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: null, kaynak: 'serbest', hedef: 'red', miktar: 6000n, aciklama: 'ORN' }));
    await almadanSay(b!, 3);
    assert.match(await freze(), /10\/red\/lot=6/);
    await almadanSay(c, 3);
    await almadanSay(d!, 3);
    assert.equal(await freze(), '10/serbest=-3 20/red/lot=6 20/serbest=3');
    await denge();
  });
  test('R11, R18: C kendi reddini sayarken B aynı anda sayar; B iki kez aynı anda da sayar', async () => {
    const { c, isler: [b, d] } = await ortakLot(3, 3, 3);
    await reddet(c, 20, 3);
    for (const e of [c, b!, d!]) await basla(e.id);
    await Promise.all([say(c.id, 3), say(b!.id, 3), say(d!.id, 2), say(d!.id, 1)]);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10), await neti(d!, 10)], [[0, 0], [-3, 0], [-3, 0]]);
    assert.equal(await freze(), '10/serbest=-6 20/red/lot=3 20/serbest=6');
    await denge();
  });
  test('R18: satır okunduktan sonra C reddini saymışsa B onu sahipsiz sanıp durmaz', async () => {
    const { c, isler: [b] } = await ortakLot(3, 3);
    await reddet(c, 20, 3);
    for (const e of [c, b!]) await basla(e.id);
    const op = await kisi('operator');
    let araya = false;
    await tx((db) => {
      const aralikli = new Proxy(db, { get: (h, ad, alici) => {
        const f = Reflect.get(h, ad, alici) as unknown;
        return typeof f !== 'function' ? f : async (...x: unknown[]) => {
          if (!araya && ad === 'sorgu' && String(x[0]).includes('"redBakiye"')) { araya = true; await say(c.id, 3); }
          return (f as (...y: unknown[]) => unknown).apply(h, x);
        };
      } });
      return operatorTerminaliyle(aralikli, () => emirSayim(aralikli, op, b!.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    });
    assert.deepEqual([araya, await neti(c, 10), await neti(b!, 10)], [true, [0, 0], [-3, 0]]);
    await denge();
  });
  test('R14: reddi kabul edilen parça C\'nindir, B\'nin açık eksisini kapatmaz', async () => {
    const { c, isler: [b] } = await ortakLot(3, 3);
    await reddet(c, 20, 3);
    await almadanSay(b!, 3);
    const g = await lotKarari(c, 20, 3);
    assert.deepEqual(await tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: 'ORN-LOT-Y', redler: ['ORN-LOT'] })), { serbest: '3', uyari: null });
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[3, 0], [-3, 0]]);
    await almadanSay(c, 3);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 0], [-3, 0]]);
    await denge();
  });
  test('R15: reddedilen parça hatalı ayrılıp hurda ya da kabul edilir, B\'nin eksisi değişmez', async () => {
    for (const ne of ['hurda', 'kabul'] as const satisfies readonly HataliKarari[]) {
      const { c, isler: [b] } = await ortakLot(3, 3);
      await reddet(c, 20, 3);
      await almadanSay(b!, 3);
      await basla(c.id);
      await karar(await ayir(c.id, 3), ne);
      assert.doesNotMatch(await freze(), /10\/red/);
      assert.deepEqual(await neti(b!, 10), [-3, 0], ne);
      await denge();
    }
  });
  test('RK6: bitmiş ya da iptal edilmiş işin reddi de onundur', async () => {
    for (const d of ['bitti', 'iptal'] as const) {
      const { c, isler: [b] } = await ortakLot(3, 3);
      await reddet(c, 20, 3);
      await durumYaz(c.id, d);
      await almadanSay(b!, 3);
      assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 3], [-3, 0]], d);
      await denge();
    }
  });
  test('RK3: bölünmüş işte kol, kardeşinin sayacağı red parçayı almaz; üstünün adıyla duranı alır', async () => {
    const { c: ust, isler: [baska], l } = await ortakLot(6, 1);
    const kol = { ...ust, id: await kolAyir(ust.id, 2) };
    const kardes = { ...ust, id: await kolAyir(ust.id, 2) };
    const y = await yonetici();
    const kirmizi = (e: Emir, adet: number) => tx((db) => kaliteDegistir(db, y, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.id, kaynak: 'serbest', hedef: 'red', miktar: BigInt(adet) * 1000n, aciklama: 'ORN' }));
    await kirmizi(kardes, 2);
    await kirmizi(ust, 4);
    await almadanSay(kol, 2);
    assert.deepEqual([await neti(kol, 10), (await neti(kardes, 10))[1], await neti(baska!, 10)], [[0, -2], 2, [0, 0]]);
    assert.match(await freze(), /10\/red\/lot=4/);
    await denge();
  });
  test('R19: eksik malzeme uyarısı başka işin reddini var saymaz', async () => {
    const { c, isler: [b] } = await ortakLot(3, 3);
    const uyari = async (): Promise<string | null> => { const isEmriId = await isEmriNo(b!.id, 20); return tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: b!.id, isEmriId, istasyonId: yer.freze.id, stokYok: true })); };
    const once = await uyari();
    await reddet(c, 20, 3);
    assert.equal((await uyari())?.replace(/ ?Bu istasyonda 3 red parça var;.*$/, '') ?? null, once ?? '');
  });
  test('RK5, R17: eskiden başka işin reddini harcamış sayım yeni gelen reddi kimseye açmaz; geri alınınca red sahibine döner', async () => {
    const { c, isler: [b, d], ist, l } = await ortakLot(3, 3, 3);
    await reddet(c, 20, 3);
    // Eski kayıt: C'nin hareketleri sayım sırasında sahipsiz görünür, B onun reddini harcar.
    const sahip = (eski: number | null, yeni: number | null) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
      await db.sorgu('UPDATE stok_hareketi SET uretim_emri_id = $2 WHERE uretim_emri_id IS NOT DISTINCT FROM $1 AND malzeme_id = $3 AND hedef_konum_id = $4 AND hedef_statu_id = $5', [eski, yeni, yer.hm, yer.freze.konum, statu.get(10)]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
    });
    await sahip(c.id, null);
    await almadanSay(b!, 3);
    await sahip(null, c.id);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 3], [0, -3]]);
    await alindi(await gecti(yolla(d!.id, 3, l, { istasyonId: ist.id })), 3);
    await reddet(d!, 20, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await neti(c, 10), await neti(d!, 10)], [[-3, 3], [0, 3]]);
    await say(c.id, -3);
    await say(b!.id, -3);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10), await neti(d!, 10)], [[0, 3], [0, 0], [0, 3]]);
    assert.equal(await freze(), '10/red/lot=6');
    await denge();
  });
  test('R12: eksiye düşülmeyen girişte B, parçası başka yerde duruyorsa kendi eksisini yazar (4719), yoksa sayımı yazılmaz; C\'nin reddi durur', async () => {
    const { c, isler: [b], ist, l } = await ortakLot(3, 3);
    const parcasiz = await isAc(3, ist, l, [1]);
    await reddet(c, 20, 3);
    const op = await kisi('operator');
    const girisSay = (e: Emir) => tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    await basla(b!.id);
    await girisSay(b!);
    assert.deepEqual([await neti(c, 10), await neti(b!, 10)], [[0, 3], [-3, 0]]);
    await basla(parcasiz.id);
    await assert.rejects(girisSay(parcasiz), /istasyon/iu);
    assert.deepEqual([await neti(c, 10), await neti(parcasiz, 10)], [[0, 3], [0, 0]]);
    await denge();
  });
  test('R13: red parça yokken ek okuma yok; varken okuma red satırı ve iş sayısıyla büyümez', async () => {
    const olc = async (adetler: readonly number[], red: boolean): Promise<[number, number]> => {
      const { c, isler } = await ortakLot(...adetler);
      const b = isler.at(-1)!;
      if (red) await reddet(c, 20, 3);
      await basla(b.id);
      const op = await kisi('operator');
      let [hepsi, ek] = [0, 0];
      await tx((db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const f = Reflect.get(h, ad, alici) as unknown;
          return typeof f !== 'function' ? f : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') { hepsi += 1; if (String(x[0]).includes('"acikBakiye"')) ek += 1; } return (f as (...y: unknown[]) => unknown).apply(h, x); };
        } });
        return operatorTerminaliyle(sayan, () => emirSayim(sayan, op, b.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
      });
      return [hepsi, ek];
    };
    const [yok, iki, dort] = [await olc([3, 3], false), await olc([3, 3], true), await olc([3, 1, 1, 3], true)];
    assert.equal(yok[1], 0);
    assert.ok(iki[1] > 0 && iki[1] <= 4, String(iki));
    assert.deepEqual(dort, iki);
  });
});
