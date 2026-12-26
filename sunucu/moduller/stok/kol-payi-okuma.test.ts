import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { type Emir } from './karar-eksisi-ortak.test.ts';
import * as sorgular from './sorgular.ts';
import { kartPaylari } from './servis/kart-payi.ts';
import { firmadakiPay } from './servis/fason-payi.ts';
import { paylaraBol } from './servis/kol-emri.ts';
import { rafaYerlestir } from './servis/rafa.ts';
import { emrinStatuPayi } from './servis/rezerv-emri.ts';
import { kolPayiOrtami } from './kol-payi-ortak.test.ts';

// 4980: sepet, gönderme, fason, kart ve sayım indirme aynı payı görür; kolun kolu ve geri alınan teslim.
describe('stok: bölünen işin payı, bütün okumalar (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, ekle, emirAc, fasonFirma, gonder, istasyon, istek, karar, kisiler, kismiFason, kolAyir, o, olur,
    op10, say, statu, tx, lotAc, isAc, ikiLot, frezede, netler, paylar, girdi, sonHareketler, sonId, kartAc, kartla, durumYaz, birlikte, yeniFreze } = kolPayiOrtami('stokkolpayiokuma');

  // Aynı pay her okumada: sepet ve gönderme sınırı, fason, kart, sayım indirme.
  test('Risk R7: kolun harcadığı parça gönderme sınırında, rafa kaldırmada ve kartta da ana işin payından düşmüştür', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 7);
    const [a, b] = [await isAc(4, ist, l), await isAc(3, ist, l)];
    await say(a.id, 4);
    await say(b.id, 3);
    for (const e of [a, b]) { await bitir(e.id); await alindi(await gonder(e, e === a ? 4 : 3, { partiId: l }), e === a ? 4 : 3); await basla(e.id); }
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    assert.deepEqual(await paylar(l), [[a.id, 3], [b.id, 3]]);
    const geri = (e: Emir, miktar: number) => istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, partiId: l, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: e.id,
      kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id }, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    for (const e of [a, b]) assert.equal((await geri(e, 4)).durum, 400, 'payından çoğu gönderilmez');
    const netleri = await paylaraBol(o().vt, await sorgular.yerdekiEmirNetleri(o().vt, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l, statuId: statu.get(10)!, kaliteDurumu: 'serbest' }));
    assert.deepEqual([...netleri], [[a.id, 3000n], [b.id, 3000n]]);
    for (const e of [a, b]) await olur(geri(e, 3));
    await denge();
  });
  test('Risk R7: kendi kartı olan açık kolun harcadığı parça ana işin kartında görünmez', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 7);
    const [a, b] = [await isAc(4, ist, l), await isAc(3, ist, l)];
    for (const [e, n] of [[a, 4], [b, 3]] as const) { await say(e.id, n); await bitir(e.id); await alindi(await gonder(e, n, { partiId: l }), n); await basla(e.id); }
    const kol = await kolAyir(a.id, 1);
    await kartAc(kol, l);
    await basla(kol);
    await say(kol, 1);
    const satir = { konumId: yer.freze.konum, konumTur: 'istasyon', statuId: statu.get(10)!, kaliteDurumu: 'serbest' as const };
    const payi = async (emir: number) => (await kartPaylari(o().vt, { id: 0, malzemeId: yer.hm, partiId: l, uretimEmriId: emir } as Parameters<typeof kartPaylari>[1]))(satir, 6000n)?.pay;
    assert.deepEqual([await payi(a.id), await payi(b.id)], [3000n, 3000n]);
  });
  test('Risk R7: firmadaki pay hesabında da kolun harcadığı ana işten düşer, öteki işin parçası ona sayılmaz', async () => {
    const { a, b, l1 } = await frezede();
    const k = await ayir(a.id, 1);
    await karar(k, 'hurda');
    const b1 = { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: l1, statuId: statu.get(10)!, kaliteDurumu: null };
    assert.deepEqual([await firmadakiPay(o().vt, b1, 2000n, [a.id]), await firmadakiPay(o().vt, b1, 2000n, [b.id])], [1000n, 1000n]);
  });
  test('B2: ana işin yola çıkardığı lot kola ayrılmaz; kolunki geride duran lottur', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 2)];
    const e = await isAc(4, ist, l1);
    for (const n of [2, 2]) await say(e.id, n);
    await bitir(e.id);
    const kol = await kolAyir(e.id, 2);
    const t = await gonder(e, 2, { partiId: l2 });
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[kol, 2]], []]);
    await alindi(t, 2);
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2)], [[[kol, 2]], [[e.id, 2]]]);
    await denge();
  });
  test('Risk R7: ana işin sayısı, kolun aynı istasyondan fasona götürdüğü parçanın altına indirilemez; öteki işin parçası sayılmaz', async () => {
    const { a, b, l1, l2, ist } = await ikiLot(5);
    await kismiFason(a.id, 2, await fasonFirma());
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[b.id, 5]], [[a.id, 2]]]);
    const sayimlar = await o().vt.sorgu<{ id: number }>("SELECT k.id FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id WHERE i.uretim_emri_id = $1 AND i.op_no = 10 AND k.tur = 'saglam' ORDER BY k.id", [a.id]);
    const sifirla = (sayimId: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/elle-duzeltme`, { sayimId, adet: 0, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    await olur(sifirla(sayimlar[0]!.id));
    const ret = await sifirla(sayimlar[1]!.id);
    assert.deepEqual([ret.durum, /^OP 10: 2 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual(await netler([b.id], ist.konum), [[l1, 5]]);
    await denge();
  });
  test('Risk R7: kolun depodan gönderdiği parça rafa kaldırmada öteki işin değil ana işin payından düşer', async () => {
    const { a, b, l1, ist } = await ikiLot(3);
    for (const [e, n] of [[a, 2], [b, 3]] as const) await alindi(await gonder(e, n, { partiId: l1, kaynak: { istasyonId: ist.id }, hedef: { istasyonId: yer.depo.id } }), n);
    const kol = await kolAyir(a.id, 1);
    await alindi(await gonder({ ...a, id: kol }, 1, { partiId: l1, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: yer.freze.id } }), 1);
    const raf = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-RAF-KP', 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const bakiyeId = await ekle('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4', [yer.hm, yer.depo.konum, l1, statu.get(10)]);
    const once = await sonId();
    await tx((db) => rafaYerlestir(db, kisiler.get('yonetici')!, { bakiyeId, hedefKonumId: raf, miktar: '4' }));
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.e, Number(x.m)]), [[a.id, 1], [b.id, 3]]);
    await denge();
  });
  test('Risk R1, R2: kolun açık eksisi varken ana işin payı ve eksisi değişmez; kolun parçası bir kez düşer', async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder(e, 4), 4);
    await basla(e.id);
    const k = await ayir(e.id, 1);
    await karar(k, 'hurda');
    await say(e.id, 3);
    // Kol almadan sayar: eksi kolundur, tornadaki 2 parça onundur.
    await basla(kol);
    await say(kol, 2);
    const okunan = async () => {
      const eksi = async (id: number) => (await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, id)).eksi;
      return [await paylar(e.parti), await paylar(e.parti, e.ist.konum), (await girdi())[1], await eksi(e.id), await eksi(kol)];
    };
    assert.deepEqual(await okunan(), [[], [[e.id, 2], [kol, 2]], -2, 0n, 2000n]);
    // Teslim alınca kolun eksisi kendi parçasından kapanır (4748); ana işinki durur.
    await alindi(await gonder(e, 2), 2);
    assert.deepEqual(await okunan(), [[[e.id, 2]], [], 0, 0n, 0n]);
    await say(e.id, 2);
    assert.deepEqual([await girdi(), await netler([e.id, kol, k.kol]), await netler([e.id, kol], e.ist.konum)], [[0, 0], [], []]);
    await denge();
  });
  test('kol önce kendi aldığı lotu, sonra ana işin aynı istasyondaki parçasını harcar', async () => {
    const { a, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { partiId: l1 }), 2);
    await alindi(await gonder({ ...a, id: kol }, 2, { partiId: l2 }), 2);
    await basla(kol);
    const once = await sonId();
    await say(kol, 1);
    await say(kol, 1);
    assert.deepEqual((await sonHareketler(once)).map((x) => [x.p, Number(x.m)]), [[l2, 1], [l2, 1]]);
    assert.deepEqual(await paylar(l1), [[a.id, 2]]);
    await denge();
  });
  test('kol ana işin aynı istasyondaki lotunun kartını okutursa o lot gider', async () => {
    const { a, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { partiId: l1 }), 2);
    await alindi(await gonder({ ...a, id: kol }, 1, { partiId: l2 }), 1);
    await basla(kol);
    assert.deepEqual([await kartla(kol, 1, await kartAc(kol, l1)), await paylar(l2)], [[[l1, 1]], [[kol, 1]]]);
    await denge();
  });
  test('Risk R5: kardeş koldan hatalı ayrılanın hurdası, ana işin değil ayrıldığı kolun payından düşer', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 3);
    await alindi(await gonder({ ...e, id: kol }, 3), 3);
    await alindi(await gonder(e, 2), 2);
    await basla(kol);
    const k = await ayir(kol, 1);
    assert.deepEqual(await paylar(e.parti), [[e.id, 2], [kol, 2], [k.kol, 1]], 'karar beklerken de ayrıldığı koldandır');
    await karar(k, 'hurda');
    assert.deepEqual(await paylar(e.parti), [[e.id, 2], [kol, 2]]);
    await denge();
  });
  test('Risk R5: koldan ayrılan hatalının payı kolun lotundadır, iptal işin eski lottaki artığında değil', async () => {
    const { a, b, l1, l2 } = await ikiLot(1, 3);
    const kol = await kolAyir(a.id, 3);
    await alindi(await gonder({ ...a, id: kol }, 3, { partiId: l2 }), 3);
    await alindi(await gonder(b, 1, { partiId: l1 }), 1);
    await durumYaz(b.id, 'iptal');
    await basla(kol);
    const k = await ayir(kol, 1);
    assert.deepEqual([await paylar(l1), await paylar(l2)], [[[b.id, 1]], [[kol, 2], [k.kol, 1]]]);
  });
  test('Risk R6: teslim alınıp geri alınan parça teslim alınmış sayılmaz; kolunki tornada üretilenden ayrılır', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 2);
    await alindi(await gonder(e, 2), 2);
    const hareketId = await ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2', [yer.hm, yer.freze.konum]);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2]], [[kol, 2]]]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: 'ORN deneme' }));
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[], [[e.id, 2], [kol, 2]]]);
    await denge();
  });
  test('Risk R6: tornaya geri taşınması geri alınan parça tornada üretilmiş sayılır; kolunki oradan ayrılır', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    await alindi(await gonder(e, 2), 2);
    await alindi(await gonder(e, 1, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: e.ist.id } }), 1);
    const hareketId = await ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2', [yer.hm, e.ist.konum]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: 'ORN deneme' }));
    const kol = await kolAyir(e.id, 3);
    assert.deepEqual([await paylar(e.parti), await paylar(e.parti, e.ist.konum)], [[[e.id, 2]], [[kol, 3]]]);
    await denge();
  });
  test('ana iş eski lotu, almamış kol yeni lotu alır; kolun yola çıkardığı, çıktığı lottan düşer', async () => {
    const { a, b, l1, l2, ist } = await ikiLot();
    const kol = await kolAyir(a.id, 2);
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[a.id, 2], [b.id, 1]], [[kol, 2]]]);
    await gonder({ ...a, id: kol }, 1, { partiId: l1 });
    assert.deepEqual([await paylar(l1, ist.konum), await paylar(l2, ist.konum)], [[[a.id, 1], [b.id, 1]], [[a.id, 1], [kol, 1]]]);
  });
  test('Risk R8: ana iş ve kolu iki ayrı satırdan, öteki iş ana işin satırından aynı anda sayar; herkes kendi parçasını harcar', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      await yeniFreze();
      const { a, b, l1, l2 } = await ikiLot();
      const kol = await kolAyir(a.id, 2);
      await alindi(await gonder(a, 2, { partiId: l1 }), 2);
      await alindi(await gonder(b, 1, { partiId: l1 }), 1);
      await alindi(await gonder({ ...a, id: kol }, 2, { partiId: l2 }), 2);
      for (const id of [a.id, b.id, kol]) await basla(id);
      const once = await sonId();
      const isler = [() => say(a.id, 2), () => say(kol, 2), () => say(b.id, 1)];
      await birlikte([...isler.slice(tur), ...isler.slice(0, tur)]);
      assert.deepEqual((await sonHareketler(once)).map((x) => [x.e, x.p, Number(x.m)]).sort(([x], [y]) => Number(x) - Number(y)), [[a.id, l1, 2], [b.id, l1, 1], [kol, l2, 2]]);
      assert.deepEqual([await girdi(), await netler([a.id, kol]), await netler([b.id])], [[0, 0], [], []]);
      await denge();
    }
  });
  test('E20, G1: pay okumasının sorgu sayısı emir ve kol sayısıyla artmaz', async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    const olc = async (): Promise<number> => {
      let s = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await emrinStatuPayi(sayan, yer.hm, statu.get(10)!, e.id);
      return s;
    };
    const kolsuz = await olc();
    await kolAyir(e.id, 1);
    const bir = await olc();
    for (let i = 0; i < 4; i += 1) await kolAyir(e.id, 1);
    assert.deepEqual([bir, await olc()], [kolsuz, kolsuz]);
  });
});
