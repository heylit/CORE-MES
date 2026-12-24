import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
import { stokDurumlari } from './kapanis.ts';
import { karsilanmayanEksiler, lotsuzSatirEksileri } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { emirsizSatirlariBol, emrinStatuPayi, kaynakPaylari, konumdakiSerbest } from './servis/rezerv-emri.ts';
import * as sorgular from './sorgular.ts';

// 4975: aynı istasyonda başka işin parçası bir işin eksisini gizlemez. Satırlar hareketiyle birlikte elle kurulur: A parçasını almadan saymış
// (eksi), C parçasını getirmiştir. Miktarlar adettir, veriler uydurmadır (ORN-).
const b = (m: Record<number, number>) => new Map(Object.entries(m).map(([e, x]) => [Number(e), BigInt(x)]));
const YOK = (): number[] => [];
test('4975 lotsuzSatirEksileri: toplam açık duran parçalar eksi bakiyedir; eski işten başlar, kendi eksisini ve ailenin açığını aşmaz', () => {
  const eksi = (bakiye: number, netler: Record<number, number>, ustleri: (e: number) => number[] = YOK) => Object.fromEntries([...lotsuzSatirEksileri(BigInt(bakiye), b(netler), ustleri)].map(([e, x]) => [e, Number(x)]));
  assert.deepEqual(eksi(-2, { 1: -2 }), { 1: 2 }, 'örtü yok');
  assert.deepEqual(eksi(1, { 1: -2, 3: 3 }), { 1: 2 }, 'K1');
  assert.deepEqual(eksi(0, { 1: -2, 3: 2 }), { 1: 2 }, 'K2');
  assert.deepEqual(eksi(-2, { 1: -2, 2: -2 }), { 1: 2 }, 'K4: emirsiz 2 gelmiş');
  assert.deepEqual(eksi(0, { 1: -2 }), {}, 'K5: sayımla kapanmış');
  assert.deepEqual(eksi(-3, { 1: -2, 2: -3 }), { 1: 2, 2: 1 }, 'K16');
  assert.deepEqual(eksi(1, { 1: -2, 2: -3, 3: 4 }), { 1: 2, 2: 1 }, 'K17');
  const kol = (e: number) => (e === 5 ? [1] : []);
  assert.deepEqual(eksi(0, { 1: 2, 5: -2 }, kol), {}, 'üstün duran parçası kolun eksisini karşılar');
  assert.deepEqual(eksi(0, { 1: -2, 5: 2 }, kol), {}, 'kolun duran parçası üstün eksisini karşılar');
  assert.deepEqual(eksi(-2, { 1: -2, 5: 2, 7: -2 }, kol), { 7: 2 }, 'ailesi karşılanan üst, sonraki işin açığını üstlenmez');
  assert.deepEqual(eksi(1, { 1: 1, 3: 3, 5: -3 }, kol), { 5: 2 }, 'K20: eksi kolun, üstün parçası düşülmüş');
});
test('4975 karsilanmayanEksiler: ailenin kendi parçası ve kimsenin olmayan parça karşılar, başka işinki karşılamaz; aynı parça iki eksiyi kapatmaz', () => {
  const kalan = (eksiler: Record<number, number>, satirlar: [number, Record<number, number>][], kok = (e: number) => e) =>
    Object.fromEntries([...karsilanmayanEksiler(b(eksiler), satirlar.map(([bakiye, n]) => ({ bakiye: BigInt(bakiye), netler: b(n) })), kok)].map(([e, x]) => [e, Number(x)]));
  assert.deepEqual(kalan({ 1: 2 }, []), { 1: 2 });
  assert.deepEqual(kalan({ 1: 2 }, [[3, { 3: 3 }]]), { 1: 2 }, 'K13');
  assert.deepEqual(kalan({ 1: 2 }, [[2, { 1: 2 }]]), {}, 'K9');
  assert.deepEqual(kalan({ 1: 2 }, [[2, {}]]), {}, 'K18');
  assert.deepEqual(kalan({ 1: 2, 2: 2 }, [[3, {}]]), { 2: 1 }, 'emirsiz 3 iki eksiye bölünür, eski iş önce');
  assert.deepEqual(kalan({ 1: 3 }, [[2, { 1: 3, 3: -1 }]]), { 1: 1 }, 'satırda duran kadar');
  assert.deepEqual(kalan({ 5: 2 }, [[2, { 1: 2 }]], () => 1), {}, 'üstün lotu kolun eksisini karşılar');
  assert.deepEqual(kalan({ 1: 1, 5: 1 }, [[1, { 1: 1 }]], () => 1), { 5: 1 }, 'ailenin bir parçası bir eksiyi kapatır');
});

describe('stok: başka işin parçasıyla örtülen eksi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, basla, bitir, emirAc, gonder, istasyon, kisiler, kolAyir, o, op10, say, statu, tx, yeniFreze } = kararEksisiOrtami('stokortulueksi');
  let ist: Yer;
  let lot: number;
  beforeEach(async () => {
    await yeniFreze();
    ist = await istasyon('talasli');
    lot = (await emirAc(1, { ist })).parti;
  });
  const isler = async (n: number): Promise<number[]> => { const l: number[] = []; for (let i = 0; i < n; i += 1) l.push((await emirAc(5, { ist, parti: lot })).id); return l; };
  // Satıra hareket: artı giriştir, eksi onaylı eksi sarf; işi verilmeyen sayım farkıdır. Yer verilmezse freze, statü verilmezse OP 10.
  const yaz = async (e: number | null, adet: number, g: { konum?: number; parti?: number; statuId?: number | null; kalite?: 'sartli' } = {}): Promise<void> => {
    const [konum, partiId, statuId] = [g.konum ?? yer.freze.konum, g.parti ?? null, g.statuId === undefined ? statu.get(10)! : g.statuId];
    const kalite = g.kalite ?? 'serbest' as const;
    const ortak = { malzemeId: yer.hm, miktar: String(Math.abs(adet)), kisiId: kisiler.get('yonetici')!, partiId, partiSecimi: partiId === null ? null : 'kisi' as const, uretimEmriId: e };
    const [giren, cikan] = [{ hedefKonumId: konum, hedefStatuId: statuId, hedefKaliteDurumu: kalite }, { kaynakKonumId: konum, kaynakStatuId: statuId, kaynakKaliteDurumu: kalite }];
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket(adet > 0
        ? e === null ? { ...ortak, ...giren, tur: 'sayim_fazla' } : { ...ortak, ...giren, tur: 'giris', girisKaynagi: 'uretim' }
        : e === null ? { ...ortak, ...cikan, tur: 'sayim_eksik' } : { ...ortak, ...cikan, tur: 'cikis', cikisNedeni: 'uretime_sarf', onayliEksi: partiId === null }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: konum, partiId, statuId, kaliteDurumu: kalite, fark: BigInt(adet) * 1000n });
    });
  };
  const ayir = (e: number, adet: number) => o().sahip.sorgu(
    'INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [yer.hm, statu.get(10), e, adet]);
  const pay = async (...l: number[]): Promise<[number, number][]> => {
    const s: [number, number][] = [];
    for (const e of l) { const p = await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, e); s.push([Number(p.pay) / 1000, Number(p.eksi) / 1000]); }
    return s;
  };
  // Lotun OP 10 istasyonundaki satırının payları: [iş, miktar]; kimseye ayrılmayan null.
  const lotPayi = async (serbest: number): Promise<[number | null, number][]> => {
    const k = { malzemeId: yer.hm, statuId: statu.get(10)!, konumId: ist.konum, partiId: lot, serbest: String(serbest) };
    return (await kaynakPaylari(o().vt, [k]))(k).map((x) => [x.uretimEmriId, Number(x.miktar) / 1000]);
  };
  const durumYaz = (id: number, durum: 'iptal' | 'bitti') => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = $2, baslama = COALESCE(baslama, now()), bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1", [id, durum]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  const satir = async (): Promise<number | null> => {
    const s = await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL', [yer.hm, yer.freze.konum, statu.get(10)]);
    return s === null ? null : Number(s.m);
  };
  // Kapatma maddesinin freze satırları: [istasyondaki eksi, istasyonda kalan]; yazmıyorsa null.
  const madde = async (e: number): Promise<[number | null, number | null]> => {
    const ayrinti = (await stokDurumlari(o().vt, [e])).get(e)?.ayrinti ?? '';
    const konum = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [yer.freze.konum]))!.kod;
    const oku = (baslik: string): number | null => { const m = new RegExp(`${baslik}: [^;]*?${konum} \\S+ (-?[\\d.]+)`).exec(ayrinti); return m === null ? null : Number(m[1]); };
    return [oku('istasyonda eksi'), oku('istasyonda kalan')];
  };
  // A almadan saymış, kendi lotu OP 10'da; C'nin lotsuz parçası frezede.
  const ortulu = async (a: number, c: number): Promise<[number, number]> => {
    const [A, C] = await isler(2) as [number, number];
    await yaz(A, a, { konum: ist.konum, parti: lot });
    await yaz(A, -a);
    await yaz(C, c);
    await ayir(C, c);
    return [A, C];
  };

  test('K1, K8, K10, K11, K15: örtülen eksi sepet payında ve kapatmada görünür; C kendi parçasını korur', async () => {
    const [a, c] = await ortulu(2, 3);
    assert.deepEqual([await satir(), await pay(a, c), await lotPayi(2)], [1, [[2, 2], [3, 0]], [[a, 2]]]);
    assert.deepEqual([await madde(a), await madde(c)], [[-2, null], [null, 3]]);
    const sepet = (await emirsizSatirlariBol(o().vt, await konumdakiSerbest(o().vt, yer.freze.konum))).map((x) => [x.uretimEmriId, Number(x.miktar), x.baskaYerde]);
    assert.deepEqual(sepet, [[c, 1, undefined]], 'satır kayıttaki kadar görünür');
    await yaz(a, -1);
    assert.deepEqual([await satir(), await madde(a), await madde(c)], [null, [-3, null], [null, 3]]);
  });
  test('K2: C nin parçası eksiye eşitse satır yoktur, sonuç aynıdır', async () => {
    const [a, c] = await ortulu(2, 2);
    assert.deepEqual([await satir(), await pay(a, c), await lotPayi(2), await madde(a), await madde(c)], [null, [[2, 2], [2, 0]], [[a, 2]], [-2, null], [null, 2]]);
  });
  test('K21: kapatma yazısı C nin taşıyamadığı kısmı ve beklenen işi söyler; örtü yokken söylemez', async () => {
    const kalan = async (e: number) => /istasyonda kalan: \S+ \S+ (.*?\)) \(/.exec((await stokDurumlari(o().vt, [e])).get(e)?.ayrinti ?? '')?.[1];
    const [a, c] = await ortulu(2, 3);
    const no = `UE-${String(a)}`;
    await o().sahip.sorgu('UPDATE uretim_emri SET emir_no = $2 WHERE id = $1', [a, no]);
    assert.equal(await kalan(c), `3 (statülü; 2 kadarı ${no} teslim alınca taşınabilir)`);
    await yaz(a, -1);
    assert.equal(await kalan(c), `3 (statülü; 3 kadarı ${no} teslim alınca taşınabilir)`);
    await yaz(a, -1);
    assert.deepEqual([await satir(), await kalan(c)], [-1, `3 (statülü; 3 kadarı ${no} teslim alınca taşınabilir)`], 'satır eksideyken de C nin parçası kadar');
    await yaz(a, 4);
    assert.equal(await kalan(c), '3 (statülü)');
  });
  test('K22: onaylı eksisi oradaki lotuyla karşılanan A, C nin maddesine parça eklemez', async () => {
    const [a, c] = await isler(2) as [number, number];
    await yaz(a, -2);
    await yaz(c, 3);
    await yaz(a, 1, { parti: lot });
    assert.deepEqual([await madde(a), await madde(c)], [[-1, 1], [null, 2]]);
    await yaz(a, 1, { parti: lot });
    assert.deepEqual([await madde(a), await madde(c)], [[null, 2], [null, 1]]);
  });
  test('A nın lotsuz eksisi, C nin lotundan başka işin harcadığını geri getirmez', async () => {
    const [a, c, d] = await isler(3) as [number, number, number];
    await yaz(c, 3, { parti: lot });
    await yaz(d, -2, { parti: lot });
    await yaz(a, -2);
    await yaz(c, 1);
    assert.deepEqual([await madde(a), await madde(c)], [[-2, null], [null, 2]], 'lottan kalan 1, lotsuz 1');
  });
  test('K23: A almadan sayınca C nin parçası sessizce harcanmışsa C yi tezgâhta olmayan parça tutmaz, A teslim aldıktan sonra da', async () => {
    const [c] = await isler(1) as [number];
    await yaz(c, 2);
    const a = await emirAc(2);
    await op10(a, 2);
    const t = await gonder(a, 2);
    await basla(a.id);
    await say(a.id, 2);
    // A nın eksisi yazılmamıştır; frezede yazan 2, OP 20 den çıkan kendi parçasıdır.
    assert.deepEqual([await satir(), await madde(a.id), await madde(c)], [null, [null, 2], [null, null]]);
    await alindi(t, 2);
    assert.deepEqual([(await madde(a.id))[0], await madde(c)], [null, [null, null]]);
  });
  test('C eski işse ve lot kimin olduğu yazılmadan gelmişse C yine kendi 3 ünü alır, lot boşta kalır', async () => {
    const [c, a] = await isler(2) as [number, number];
    await yaz(null, 2, { konum: ist.konum, parti: lot });
    await yaz(a, -2);
    await yaz(c, 3);
    await ayir(c, 3);
    assert.deepEqual([await pay(c, a), await lotPayi(2)], [[[3, 0], [0, 2]], [[null, 2]]]);
  });
  test('K3: örtü yokken pay ve kapatma maddesi eskisi gibi', async () => {
    const [a, c] = await isler(2) as [number, number];
    await yaz(a, 2, { konum: ist.konum, parti: lot });
    await yaz(a, -2);
    await yaz(c, 3, { konum: ist.konum, parti: lot });
    await ayir(c, 3);
    assert.deepEqual([await pay(a, c), await lotPayi(5), await madde(a), await madde(c)], [[[2, 2], [3, 0]], [[a, 2], [c, 3]], [-2, null], [null, null]]);
    assert.match((await stokDurumlari(o().vt, [a])).get(a)?.ayrinti ?? '', /istasyonda eksi: \S+ \S+ -2 \(statülü; aynı statüde IST-\d+: 5\)/);
  });
  test('K4, K5: emirsiz gelen parça eksiyi bir kez kapatır, eski işin eksisi önce sayılır', async () => {
    const [a, d] = await isler(2) as [number, number];
    for (const e of [a, d]) await yaz(e, -2);
    await yaz(null, 2);
    assert.deepEqual([await pay(a, d), await madde(a), await madde(d)], [[[0, 2], [0, 0]], [-2, null], [null, null]]);
    await yaz(null, 2);
    assert.deepEqual([await pay(a, d), await madde(a), await madde(d)], [[[0, 0], [0, 0]], [null, null], [null, null]]);
  });
  for (const durum of ['iptal', 'bitti'] as const) test(`K6: C ${durum === 'iptal' ? 'iptal edilmiş' : 'bitmiş'}se de A nın eksisi görünür`, async () => {
    const [a, c] = await ortulu(2, 3);
    await durumYaz(c, durum);
    assert.deepEqual([await pay(a), await madde(a)], [[[2, 2]], [-2, null]]);
  });
  test('K9, K13, K18: aynı istasyondaki lot: A nınki ve emirsiz gelen karşılar, başka işinki karşılamaz', async () => {
    const [a, c] = await isler(2) as [number, number];
    await yaz(a, -2);
    await yaz(c, 3, { parti: lot });
    assert.deepEqual([await madde(a), await madde(c)], [[-2, null], [null, 3]]);
    await yaz(null, 1, { parti: lot });
    assert.deepEqual(await madde(a), [-1, null], 'emirsiz gelen 1');
    await yaz(a, 1, { parti: lot, kalite: 'sartli' });
    assert.deepEqual(await madde(a), [null, 1], 'şartlı kendi parçası da karşılar; tezgâhta durduğu yazılır');
  });
  test('K14: hâlsiz hammaddede başka işin lotu ve lotsuz fazlası eksiyi örtmez', async () => {
    const [a, c, d] = await isler(3) as [number, number, number];
    await yaz(a, -2, { statuId: null });
    await yaz(c, 3, { statuId: null, parti: lot });
    assert.deepEqual([await madde(a), await madde(c)], [[-2, null], [null, 3]]);
    await yaz(d, 3, { statuId: null });
    assert.deepEqual([await madde(a), await madde(d)], [[-2, null], [null, 3]]);
  });
  test('K16, K17: iki işin eksisinin bir kısmı sayımla kapanmışsa toplam gerçek açık kadardır; C örtse de aynı', async () => {
    const [a, d, c] = await isler(3) as [number, number, number];
    await yaz(a, -2);
    await yaz(d, -3);
    await yaz(null, 2);
    const hal = async () => [await pay(a, d), await madde(a), await madde(d)];
    const beklenen = [[[0, 2], [0, 1]], [-2, null], [-1, null]];
    assert.deepEqual([await satir(), await hal()], [-3, beklenen]);
    await yaz(c, 4);
    assert.deepEqual([await satir(), await hal()], [1, beklenen]);
    await durumYaz(a, 'bitti');
    assert.deepEqual([await pay(d), await madde(d)], [[[0, 1]], [-1, null]], 'A kapanınca D nin eksisi büyümez');
    await yaz(a, 2);
    assert.deepEqual([await pay(d), await madde(a), await madde(d)], [[[0, 1]], [null, null], [-1, null]]);
  });
  test('K19: C nin parçası yoldayken de A nın eksisi görünür', async () => {
    const [a, c] = await ortulu(2, 3);
    await gonder({ id: c, ist: yer.freze, parti: 0 }, 1, { partiId: null, hedef: { istasyonId: ist.id } });
    assert.deepEqual([await pay(a, c), await madde(a)], [[[2, 2], [3, 0]], [-2, null]]);
  });
  test('K20: eksi yalnız sahibinin maddesinde; ailenin aynı yerdeki parçası karşılar, katılmış kolunki üstündür', async () => {
    const ana = async (): Promise<[Emir, number]> => { const e = await emirAc(4); await op10(e, 4); return [e, await kolAyir(e.id, 2)]; };
    const [c] = await isler(1) as [number];
    await yaz(c, 5);
    const [e1, k1] = await ana();
    await yaz(k1, -2);
    assert.deepEqual([await madde(e1.id), await madde(k1), await madde(c)], [[null, null], [-2, null], [null, 5]]);
    await yaz(e1.id, 2);
    assert.deepEqual([await madde(k1), await madde(e1.id)], [[null, null], [null, 2]]);
    const [e4, k4] = await ana();
    await yaz(k4, -2);
    await yaz(e4.id, 2, { parti: lot });
    assert.deepEqual([await madde(k4), await madde(e4.id)], [[null, null], [null, 2]], 'üstün oradaki lotu kolun eksisini karşılar');
    const [e2, k2] = await ana();
    await yaz(e2.id, -2);
    assert.deepEqual([await madde(e2.id), await madde(k2)], [[-2, null], [null, null]]);
    const [e3, k3] = await ana();
    await yaz(k3, -2);
    await basla(k3);
    await bitir(k3);
    assert.deepEqual(await madde(e3.id), [-2, null]);
  });
  test('K12: iş ve satır sayısı sorgu sayısını artırmaz', async () => {
    const say = async (is: (db: Db) => Promise<unknown>): Promise<number> => {
      let n = 0;
      await tx((db) => is(new Proxy(db, { get: (h, ad) => {
        const d = Reflect.get(h, ad) as unknown;
        return typeof d !== 'function' ? d : (...y: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...z: unknown[]) => unknown).apply(h, y); };
      } })));
      return n;
    };
    const olc = async (n: number, idler: readonly number[]) => {
      for (const e of idler) { await yaz(e, -1); await yaz(e, 1, { konum: ist.konum, parti: lot }); }
      const [c] = await isler(1) as [number];
      for (let i = 0; i < n; i += 1) await yaz(c, 2, { konum: (await istasyon('talasli')).konum });
      await yaz(c, idler.length);
      await ayir(c, 1);
      return [await say((db) => emrinStatuPayi(db, yer.hm, statu.get(10)!, c)), await say((db) => stokDurumlari(db, idler.slice(0, 1))), await say((db) => stokDurumlari(db, idler))];
    };
    const bir = await olc(1, await isler(1));
    await yeniFreze();
    lot = (await emirAc(1, { ist })).parti;
    assert.deepEqual(await olc(5, await isler(5)), bir);
  });
});
