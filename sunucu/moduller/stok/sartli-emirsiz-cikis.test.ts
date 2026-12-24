// 4835: emri yazılmamış hareketle çıkan şartlı parça, emirlerin payından düşer. Satın alma lotu emirsizdir; veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import { istasyonSepetiCevabi, type KaliteDurumu, type TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirArsiveAl } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kararEksisiOrtami, lotuBagla, type Emir } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir, tersCevir } from './servis/hareket.ts';
import { kartPaylari } from './servis/kart-payi.ts';
import { emirYerleri } from './servis/parca-yeri.ts';
import { rafaYerlestir } from './servis/rafa.ts';
import { sartliPaylari } from './servis/sartli-pay.ts';

describe('emirsiz çıkan şartlı parça (4835; gerçek PostgreSQL)', () => {
  const { yer, alindi, basla, bitir, denge, ekle, emirAc, gonder, istek, kisi, kisiler, kolAyir, makineEkle, o, olur, op10, say, statu, tx, yeniFreze } = kararEksisiOrtami('stok_sartli_emirsiz');
  beforeEach(yeniFreze);
  // Aynı istasyon ve lotta, OP 10'da `sayilan` parçası olan ve `sartli` kadarı şartlı kabul edilmiş emir.
  const emir = async (sayilan: number, sartli: number, ilk?: Emir): Promise<Emir> => {
    const e = await emirAc(sayilan, ilk === undefined ? {} : { ist: { ...ilk.ist, makine: await makineEkle(ilk.ist.id) }, parti: ilk.parti });
    await op10(e, sayilan);
    if (sartli > 0) await kalite(e, 'serbest', 'sartli', sartli, e.id);
    return e;
  };
  const kalite = (e: Emir, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number, uretimEmriId: number | null = null, konumId = e.ist.konum): Promise<number> =>
    tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId, partiId: e.parti, statuId: statu.get(10)!, kaynak, hedef, miktar: BigInt(miktar * 1000), uretimEmriId, aciklama: 'ORN' }));
  const redde = (e: Emir, miktar: number, konumId?: number) => kalite(e, 'sartli', 'red', miktar, null, konumId);
  // İstasyondaki satırlar: [emir, kalite, serbest miktar]; satır toplamı her zaman bakiyeden yoldaki düşülmüş miktardır.
  const satirlar = async (e: Emir, istasyonId = e.ist.id, q: KaliteDurumu = 'sartli') => {
    const c = await olur(istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(istasyonId)}`));
    const l = istasyonSepetiCevabi.parse(c).satirlar.filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10) && (x.kaliteDurumu ?? 'serbest') === q && Number(x.miktar) > 0);
    await denge();
    return l.map((x) => [x.uretimEmriId, Number(x.miktar)]);
  };
  const yolla = (e: Emir, miktar: number, g: object = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.freze.id }, uretimEmriId: e.id,
    kaliteDurumu: 'sartli', kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g });
  const EMIRSIZ = { uretimEmriId: null, emirsiz: true };
  const nerede = async (e: Emir): Promise<number> => ((await emirYerleri(o().vt, [e.id])).get(e.id) ?? []).filter((y) => y.kalite === 'sartli').reduce((t, y) => t + Number(y.miktar), 0);

  test('K1, K2: tek emirde şartlı parçası emirsiz çıkınca pay o kadar düşer, serbest payı azalmaz', async () => {
    const a = await emir(5, 2);
    await redde(a, 1);
    assert.deepEqual([await satirlar(a), await satirlar(a, a.ist.id, 'serbest')], [[[a.id, 1]], [[a.id, 3]]]);
    await redde(a, 1);
    assert.deepEqual([await satirlar(a), await satirlar(a, a.ist.id, 'serbest'), await nerede(a)], [[], [[a.id, 3]], 0]);
  });
  test('K3, K15, K18, T1, T2: iki emirli satırdan emirsiz çıkışta kesin kalan pay görünür; çekme sınırı aynı paydır', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    await redde(a, 2);
    assert.deepEqual(await satirlar(a), [[a.id, 1], [null, 2]]);
    assert.deepEqual([await nerede(a), await nerede(b)], [1, 0], 'parça nerede listesi istasyon ekranıyla aynı');
    assert.equal((await yolla(a, 2)).durum, 400, 'A kesin payından fazlasını alamaz');
    // Ayrılanlar (3 + 2) duran üç parçayı aşar: B emirsiz kalanı, A'nın çıkmış parçasının ayrılanı kaldırılınca alır.
    assert.match((await yolla(b, 2)).govde.mesaj ?? '', /başka emirlere ayrılmamış 0 var/u);
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: a.id, miktar: '2', neden: 'ORN' }));
    assert.equal((await yolla(b, 3)).durum, 400, 'emirsiz kalandan fazlası');
    await olur(yolla(b, 2));
    assert.deepEqual(await satirlar(a), [[a.id, 1]], 'B emirsiz kalanı aldı');
    await olur(yolla(a, 1));
    assert.deepEqual(await satirlar(a), []);
  });
  test('kural 9: başka istasyondaki emrin şartlı parçası, emirsiz çıkmış parçanın yerine sayılıp emrin serbest payını eksiltmez', async () => {
    const a = await emir(5, 3);
    const b = await emir(4, 4);
    await redde(a, 3);
    assert.deepEqual([await satirlar(a, a.ist.id, 'serbest'), await satirlar(b)], [[[a.id, 2]], [[b.id, 4]]]);
  });
  test('T1: üç parça bir seferde de parça parça da çıksa pay aynıdır', async () => {
    const a = await emir(3, 3);
    await emir(2, 2, a);
    await redde(a, 2);
    await redde(a, 1);
    assert.deepEqual(await satirlar(a), [[null, 2]]);
  });
  test('K4, K5: payı biten emir, sonradan ötekine gelen parçayı göremez ve serbest payı eksilmez', async () => {
    const a = await emir(5, 3);
    await redde(a, 3);
    const b = await emir(2, 2, a);
    assert.deepEqual(await satirlar(a), [[b.id, 2]]);
    assert.equal((await yolla(a, 1)).durum, 400);
    assert.deepEqual(await satirlar(a, a.ist.id, 'serbest'), [[a.id, 2]]);
  });
  test('K6, T8: şartlı parça emirsiz kararla serbest olunca emrin payı serbest satıra geçer, toplamı değişmez', async () => {
    const a = await emir(5, 2);
    await kalite(a, 'sartli', 'serbest', 2);
    assert.deepEqual([await satirlar(a), await satirlar(a, a.ist.id, 'serbest')], [[], [[a.id, 5]]]);
  });
  test('K8, K9, T7: emirsiz taşınan şartlı parça yeni yerinde sahipsizdir; orada red olunca serbest pay büyümez', async () => {
    const a = await emir(5, 2);
    await alindi((await olur(yolla(a, 2, EMIRSIZ))).teslim, 2);
    assert.deepEqual([await satirlar(a), await satirlar(a, yer.freze.id), await satirlar(a, a.ist.id, 'serbest')], [[], [[null, 2]], [[a.id, 3]]]);
    await redde(a, 1, yer.freze.konum);
    assert.deepEqual([await satirlar(a, yer.freze.id), await satirlar(a, a.ist.id, 'serbest')], [[[null, 1]], [[a.id, 3]]]);
  });
  // A 3, B 2 olan satırdan 2 parça emirsiz depoya gider; döner: taşıma hareketi.
  const emirsizTasindi = async (a: Emir): Promise<number> => {
    const { id } = (await olur(yolla(a, 2, { ...EMIRSIZ, hedef: { istasyonId: yer.depo.id } }))).teslim;
    const surum = await ekle('SELECT surum AS id FROM stok_teslim WHERE id = $1', [id]);
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(id)}/teslim-al`, { surum, alinan: '2' }));
    assert.deepEqual(await satirlar(a), [[a.id, 1], [null, 2]]);
    return ekle("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND uretim_emri_id IS NULL AND kaynak_konum_id <> hedef_konum_id", [yer.hm]);
  };
  const geriAl = (hareketId: number) => tx((db) => tersCevir(db, kisiler.get('yonetici')!, hareketId, false, null, true));
  test('K10: emirsiz çıkış geri alınınca hareket hiç olmamış gibidir, sonraki emirsiz çıkışın payı da öyle', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    await geriAl(await emirsizTasindi(a));
    assert.deepEqual(await satirlar(a), [[a.id, 3], [b.id, 2]]);
    await redde(a, 1);
    assert.deepEqual(await satirlar(a), [[a.id, 2], [b.id, 1], [null, 1]]);
  });
  test('T5: emirsiz çıkış, arada B kalanı aldıktan sonra geri alınınca B aldığını ikinci kez görmez', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    const hareketId = await emirsizTasindi(a);
    await olur(yolla(b, 2));
    assert.deepEqual(await satirlar(a), [[a.id, 1]]);
    await geriAl(hareketId);
    assert.deepEqual(await satirlar(a), [[a.id, 3]]);
  });
  test('K11, T11: emirsiz teslim yoldayken, alınınca ve reddedilince', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    await olur(yolla(a, 1));
    const t = (await olur(yolla(a, 2, EMIRSIZ))).teslim;
    assert.deepEqual(await satirlar(a), [[null, 2]]);
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN' }));
    assert.deepEqual(await satirlar(a), [[a.id, 2], [b.id, 2]]);
  });
  test('T10: kapanmış emrin artığı açık emrin payından önce gider', async () => {
    const eski = await emir(2, 2);
    const yonetici = await kisi('yonetici');
    const a = await emir(3, 3, eski);
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [eski.id]);
    await tx((db) => emirArsiveAl(db, yonetici, eski.id, surum));
    assert.deepEqual(await satirlar(a), [[a.id, 3], [null, 2]]);
    await redde(a, 2);
    assert.deepEqual([await satirlar(a), await nerede(eski)], [[[a.id, 3]], 0]);
    await redde(a, 1);
    assert.deepEqual(await satirlar(a), [[a.id, 2]]);
  });
  test('K14, T9: katılmış kolun parçası ana emrin hesabındadır', async () => {
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    const kol = await kolAyir(e.id, 3);
    await basla(kol);
    await say(kol, 3);
    await bitir(kol);
    const kalite20 = (miktar: number, hedef: KaliteDurumu, kaynak: KaliteDurumu, emirId: number | null) => tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(20)!, kaynak, hedef, miktar: BigInt(miktar * 1000), uretimEmriId: emirId, aciklama: 'ORN' }));
    await kalite20(2, 'sartli', 'serbest', kol);
    await kalite20(1, 'sartli', 'serbest', e.id);
    await kalite20(1, 'red', 'sartli', null);
    const p = await sartliPaylari(o().vt, [yer.hm]);
    const satir = { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(20)! };
    assert.deepEqual([p.acikEmirler(satir), await nerede(e)], [[{ uretimEmriId: e.id, miktar: 2000n }], 2]);
    assert.deepEqual([await nerede({ ...e, id: kol })], [2], 'kolun ekranı yalnız kendi parçasıdır');
  });
  // Emrin kartının istasyondaki şartlı satırda gösterdiği [payı, yola çıkardığı].
  const kartPayi = async (e: Emir, serbest: number): Promise<number[]> => {
    const oku = await kartPaylari(o().vt, { id: 0, malzemeId: yer.hm, partiId: e.parti, uretimEmriId: e.id } as Parameters<typeof kartPaylari>[1]);
    const p = oku({ konumId: e.ist.konum, konumTur: 'istasyon', statuId: statu.get(10)!, kaliteDurumu: 'sartli' }, BigInt(serbest * 1000))!;
    return [Number(p.pay) / 1000, Number(p.yolda) / 1000];
  };
  test('K18: kart payı istasyon ekranıyla aynı; emirsiz çıkan ve yola çıkan düşer', async () => {
    const a = await emir(3, 3);
    await redde(a, 3);
    const b = await emir(2, 2, a);
    assert.deepEqual([await kartPayi(a, 2), await kartPayi(b, 2)], [[0, 0], [2, 0]]);
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: a.id, miktar: '3', neden: 'ORN' }));
    await olur(yolla(b, 1));
    assert.deepEqual([await kartPayi(b, 1), await satirlar(a)], [[1, 1], [[b.id, 1]]]);
    await yeniFreze();
    const c = await emir(3, 3);
    const d = await emir(2, 2, c);
    await olur(yolla(c, 2));
    assert.deepEqual([await kartPayi(c, 3), await kartPayi(d, 3)], [[1, 2], [2, 0]], 'yola çıkan parça payda ikinci kez görünmez');
  });
  test('lotu bir emrin olan şartlı parçada kart payı hareket netidir; her kart yalnız kendi parçasını gösterir', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    await lotuBagla(o().sahip, a.parti, a.id);
    assert.equal((await sartliPaylari(o().vt, [yer.hm])).satirda({ malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: statu.get(10)! }), null);
    assert.deepEqual([await kartPayi(a, 5), await kartPayi(b, 5)], [[3, 0], [2, 0]]);
  });
  test('K18: rafa taşınan parçada kimin olduğu bilinmeyen pay emirsiz yazılır', async () => {
    const a = await emir(3, 3);
    const b = await emir(2, 2, a);
    await alindi((await olur(yolla(a, 3, { hedef: { istasyonId: yer.depo.id } }))).teslim, 3);
    await alindi((await olur(yolla(b, 2, { hedef: { istasyonId: yer.depo.id } }))).teslim, 2);
    await redde(a, 2, yer.depo.konum);
    const goz = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, bolme_no, kat_no) SELECT id, 'ORN-SE-G', 'raf_gozu', 1, 1 FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const bakiyeId = await ekle("SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = 'sartli'", [yer.hm, yer.depo.konum]);
    const { hareketIdler } = await tx((db) => rafaYerlestir(db, kisiler.get('yonetici')!, { bakiyeId, hedefKonumId: goz, miktar: '3' }));
    assert.deepEqual(await o().vt.sorgu('SELECT uretim_emri_id AS e, miktar::float AS m FROM stok_hareketi WHERE id = ANY($1::bigint[]) ORDER BY id', [hareketIdler]), [{ e: a.id, m: 1 }, { e: null, m: 2 }]);
    assert.deepEqual([await nerede(a), await nerede(b)], [1, 0]);
  });
  test('T12: pay okunurken gelen red bakiye kilidini bekler; ikisi birden aynı parçayı alamaz', async () => {
    const a = await emir(2, 2);
    const bekleyen: Promise<unknown>[] = [];
    await tx(async (db) => {
      await db.sorgu("SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'sartli' FOR UPDATE", [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const red = redde(a, 2);
      red.catch(() => undefined);
      bekleyen.push(red);
      await kilitteBekleyenler(o().sahip, pid, 1);
      bekleyen.push(yolla(a, 1));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    const [red, gonderim] = await Promise.allSettled(bekleyen);
    assert.equal(red!.status, 'fulfilled');
    assert.notEqual((gonderim as PromiseFulfilledResult<{ durum: number }>).value.durum, 200);
    assert.deepEqual(await satirlar(a), []);
  });
});
