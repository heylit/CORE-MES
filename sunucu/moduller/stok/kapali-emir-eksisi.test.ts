import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kapaliEmrinPayi } from './servis/kapali-is.ts';
import { emrinStatuPayi } from './servis/rezerv-emri.ts';
import { malzemeIstegiAc } from './servis/teslim.ts';
import { rezerveyiAsmasin } from './servis/uretim.ts';

// 4979: bitmiş ya da iptal edilmiş işin eksisini kapatacak kendi parçası, kalan parçalar başka işe ayrılmış olsa da gönderilip alınabilir. Rota: OP 10
// torna, OP 20 freze, OP 30. Veriler uydurmadır (ORN-).
describe('stok: kapanmış işin eksisini kapatacak kendi parçası (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, ayrilan, bakiye, basla, bitir, denge, dondu, durumYaz, ekle, emirAc, fasonFirma, gecti, girisKarari, isAc, istasyon, istek, kapaliVeAcik, kisi, kisiler, kismiFason, kolAyir, lotAc, o, okut, olur, op10, paylar, ret, rezerve, say, statu, tx, yeniFreze, yolla } = kapaliEmirOrtami('stokkapaliemir');

  test('K1, K2, E1: kolun fasondan dönen parçası bitmiş ana işin eksisini kapatır; öteki işin lotuna dokunulmaz', async () => {
    const op30 = await istasyon('talasli');
    const a = await emirAc(2, { op30 });
    await op10(a, 2);
    const b = await emirAc(3, { op30 });
    await op10(b, 3);
    for (const [e, n] of [[a, 1], [b, 3]] as const) await alindi(await gecti(yolla(e.id, n, e.parti, { istasyonId: e.ist.id })), n);
    const kol = await kismiFason(a.id, 1, await fasonFirma());
    await dondu(kol, 1);
    await girisKarari(kol, { serbest: 1 });
    await basla(a.id);
    await say(a.id, 1);
    await bitir(a.id);
    await almadanSay(a, 2);
    await bitir(a.id);
    await basla(b.id);
    await say(b.id, 3);
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [a.id]))!.d, 'bitti');
    // Bir parçası frezede, öteki fasondan dönüp Kabul'de; ikisi de sonraki istasyonda almadan sayıldı.
    const kabul = await ekle("SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND k.tur = 'kabul' AND b.miktar > 0", [yer.hm, statu.get(20)]);
    const op30a = (await gecti(yolla(a.id, 1, a.parti, { istasyonId: yer.freze.id }, { hedef: op30.id, op: 20 })));
    await alindi(op30a, 1);
    const hal = async () => [await bakiye(op30.konum, null, 20), await bakiye(op30.konum, a.parti, 20), await bakiye(kabul, a.parti, 20), await bakiye(yer.freze.konum, b.parti, 20), await ayrilan(b.id, 20)];
    assert.deepEqual(await hal(), [-1, 0, 1, 3, 3]);
    const git = (miktar: number, partiId: number, kaynak: { istasyonId: number } | { konumId: number }) => yolla(a.id, miktar, partiId, kaynak, { hedef: op30.id, op: 20 });
    await ret(git(1, b.parti, { istasyonId: yer.freze.id }), 0);
    const cok = await git(2, a.parti, { konumId: kabul });
    assert.equal(cok.durum, 400, 'kendi parçasından çoğu gönderilmez');
    await alindi(await gecti(git(1, a.parti, { konumId: kabul })), 1);
    assert.deepEqual(await hal(), [0, 0, 0, 3, 3]);
    // Lot izi: bitmiş işin sonraki istasyondaki çıkışları kendi lotundandır.
    assert.deepEqual(await o().vt.sorgu("SELECT h.parti_id AS p, sum(h.miktar)::int AS m FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.tur = 'cikis' AND h.kaynak_statu_id = $2 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1", [a.id, statu.get(20)]),
      [{ p: a.parti, m: 2 }]);
    await denge();
  });
  for (const durum of ['bitti', 'iptal'] as const) {
    test(`K2, K3, K4, K7, E4: almadan sayıp ${durum === 'bitti' ? 'bitmiş' : 'iptal edilmiş'} işin kendi parçası gönderilir, eksi kapanır; aynı lottaki öteki işin payı durur`, async () => {
      const { a, b, ist, l1 } = await kapaliVeAcik({ durum });
      assert.deepEqual([await bakiye(yer.freze.konum, null), await ayrilan(b.id), await paylar(l1, ist.konum)], [-1, 3, [[b.id, 3], [null, 1]]]);
      await ret(yolla(a.id, 2, l1, { istasyonId: ist.id }), 1);
      await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id })), 1);
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await ayrilan(b.id), await paylar(l1, ist.konum)], [0, 0, 3, [[b.id, 3]]]);
      await ret(yolla(a.id, 1, l1, { istasyonId: ist.id }), 0);
      await denge();
    });
  }
  test('K5: üretilmeden sayılan adet için öteki işin parçası bitmiş iş adına gönderilemez', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, b] = [await isAc(2, ist, l, [1]), await isAc(3, ist, l)];
    await almadanSay(a, 2);
    await durumYaz(a.id, 'bitti');
    assert.equal(await bakiye(yer.freze.konum, null), -2);
    await ret(yolla(a.id, 2, l, { istasyonId: ist.id }), 1);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    assert.equal(await bakiye(yer.freze.konum, null), -1);
    await ret(yolla(a.id, 1, l, { istasyonId: ist.id }), 0);
    assert.deepEqual(await paylar(l, ist.konum), [[b.id, 3]]);
  });
  test('K5, E2: aynı satırda başka bitmiş işin artığı dururken yoldaki parça ikinci kez kendi parçası sayılmaz', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, c, b] = [await isAc(2, ist, l, [1]), await isAc(1, ist, l), await isAc(3, ist, l)];
    await almadanSay(a, 2);
    for (const e of [a, c]) await durumYaz(e.id, 'iptal');
    const t = await gecti(yolla(a.id, 1, l, { istasyonId: ist.id }));
    await ret(yolla(a.id, 1, l, { istasyonId: ist.id }), 0);
    await alindi(t, 1);
    await ret(yolla(a.id, 1, l, { istasyonId: ist.id }), 0);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await paylar(l, ist.konum)], [-1, [[b.id, 3], [c.id, 1]]]);
  });
  test('K6: aynı satırda eksisi olan iki bitmiş iş kendi parçasını gönderir, ikisinin eksisi de kapanır', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, a2, b] = [await isAc(1, ist, l), await isAc(1, ist, l), await isAc(3, ist, l)];
    for (const e of [a, a2]) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    for (const e of [a2, a]) await ret(yolla(e.id, 2, l, { istasyonId: ist.id }), 1);
    const yolda = [await gecti(yolla(a2.id, 1, l, { istasyonId: ist.id })), await gecti(yolla(a.id, 1, l, { istasyonId: ist.id }))];
    for (const e of [a, a2]) assert.equal((await yolla(e.id, 1, l, { istasyonId: ist.id })).durum, 400);
    for (const t of yolda) await alindi(t, 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l), await paylar(l, ist.konum)], [0, 0, [[b.id, 3]]]);
    await denge();
  });
  // Ana işin 4 parçasının 2'si kolda; ikisi de ayrı biter. Kalan 3 parça açık B'nindir.
  const kolluKapanan = async (uretilen: readonly number[] = [2, 2]) => {
    const ist = await istasyon('talasli');
    const [l1, l2, l3] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 2), await lotAc(ist.konum, 3)];
    const a = await isAc(4, ist, l1, uretilen);
    const b = await isAc(3, ist, l3);
    return { a, b, ist, l1, l2, l3, kol: await kolAyir(a.id, 2) };
  };
  test('K8: bitmiş ana iş kolun adıyla duran parçayı kendi eksisi için taşıyamaz; kendi parçasını taşır', async () => {
    const { a, b, ist, l1, l2, l3, kol } = await kolluKapanan();
    await alindi(await gecti(yolla(kol, 2, l2, { istasyonId: ist.id }, { hedef: yer.depo.id })), 2);
    await almadanSay(a, 2);
    await durumYaz(a.id, 'bitti');
    await durumYaz(kol, 'iptal');
    // Kapanmış kolun parçası kimseye ayrılmış değildir; B onu da ayırmış olsun ki sınır kendi payından gelsin.
    await rezerve(b.id, 5);
    await ret(yolla(a.id, 1, l2, { istasyonId: yer.depo.id }), 0);
    await ret(yolla(a.id, 1, l3, { istasyonId: ist.id }), 0);
    await alindi(await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id })), 2);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.depo.konum, l2), await paylar(l3, ist.konum)], [0, 2, [[b.id, 3]]]);
    await denge();
  });
  test('K8: almadan sayıp biten kol, geldiği işin adıyla duran parçadan yalnız o işin eksisine gerekmeyeni taşır', async () => {
    const { a, b, ist, l1, l2, l3, kol } = await kolluKapanan();
    await almadanSay(a, 2);
    await almadanSay({ ...a, id: kol }, 2);
    for (const e of [a.id, kol]) await durumYaz(e, 'bitti');
    assert.equal(await bakiye(yer.freze.konum, null), -4);
    await ret(yolla(kol, 1, l3, { istasyonId: ist.id }), 0);
    // Geldiği işin parçası başka satırdadır; bu satırdaki parça başka bitmiş işin artanıdır.
    const l4 = await lotAc(ist.konum, 1);
    const oteki = await isAc(1, ist, l4);
    await durumYaz(oteki.id, 'iptal');
    assert.deepEqual(await paylar(l4, ist.konum), [[oteki.id, 1]]);
    assert.equal(await kapaliEmrinPayi(o().vt, yer.hm, statu.get(10)!, kol, { konumId: ist.konum, partiId: l4, kalite: 'serbest' }), 0n);
    await alindi(await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id })), 2);
    await alindi(await gecti(yolla(kol, 2, l2, { istasyonId: ist.id })), 2);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l1), await bakiye(ist.konum, l2), await paylar(l3, ist.konum)], [0, 0, 0, [[b.id, 3]]]);
    await denge();
  });
  test('K8: geldiği işin parçası eksiklerine yetmiyorsa biten kol yalnız artanı taşır', async () => {
    const { a, b, ist, l1, l2, l3, kol } = await kolluKapanan([2, 1]);
    await almadanSay(a, 2);
    await almadanSay({ ...a, id: kol }, 2);
    for (const e of [a.id, kol]) await durumYaz(e, 'bitti');
    await ret(yolla(kol, 2, l1, { istasyonId: ist.id }), 1);
    await alindi(await gecti(yolla(kol, 1, l1, { istasyonId: ist.id })), 1);
    for (const l of [l1, l2]) await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await paylar(l2, ist.konum), await paylar(l3, ist.konum)], [-1, [[b.id, 1]], [[b.id, 2]]]);
    await denge();
  });
  test('K8: bitmiş iş, süren kolunun kendi adıyla duran parçasını taşıyamaz', async () => {
    const { a, ist, l1, l2, kol } = await kolluKapanan([2, 1]);
    await almadanSay(a, 2);
    await durumYaz(a.id, 'bitti');
    const koluna = async () => [...await paylar(l1, ist.konum), ...await paylar(l2, ist.konum)].reduce((t, [e, m]) => (e === kol ? t + m : t), 0);
    assert.equal(await koluna(), 2);
    const cevaplar = [await yolla(a.id, 1, l1, { istasyonId: ist.id }), await yolla(a.id, 1, l1, { istasyonId: ist.id }), await yolla(a.id, 1, l2, { istasyonId: ist.id })];
    assert.deepEqual(cevaplar.filter((x) => x.durum === 200).length, 1, JSON.stringify(cevaplar.map((x) => x.govde)));
    assert.equal(await koluna(), 2);
  });
  test('K9: şartlı parça serbest eksinin payı sayılmaz; aynı lottaki serbest parça sayılır', async () => {
    const { a, ist, l1 } = await kapaliVeAcik({ a: 2, ayriLot: true });
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId: l1, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 1000n, uretimEmriId: a.id, aciklama: 'ORN' }));
    const pay = (kalite: 'sartli' | 'serbest') => kapaliEmrinPayi(o().vt, yer.hm, statu.get(10)!, a.id, { konumId: ist.konum, partiId: l1, kalite });
    assert.deepEqual([await pay('sartli'), await pay('serbest')], [null, 1000n]);
  });
  for (const [durum, a, ayrilanVar] of [['başka işe 3 ayrılmış', 1, true], ['başka işe ayrılan yok, işin 3 parçası var', 3, false]] as const) {
    test(`5000 K14: okutarak alma, ${durum}: bitmiş iş eksisi kadar alır, fazlası ve eksisi kapandıktan sonrası reddedilir`, async () => {
      const { a: is, b, ist, l1 } = await kapaliVeAcik({ a, sayilan: 1 });
      if (!ayrilanVar) await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [yer.hm, b.id]);
      await ret(okut(is.id, l1, ist, 2), 1);
      await ret(okut(is.id, l1, ist, 3), 1);
      assert.equal(await bakiye(yer.freze.konum, null), -1);
      await olur(okut(is.id, l1, ist, 1));
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await bakiye(ist.konum, l1)], [0, 0, a + 2]);
      const c = await okut(is.id, l1, ist, 1);
      assert.deepEqual([c.durum, /bitti; malzeme istenmez/u.test(c.govde.mesaj ?? '')], [400, true], JSON.stringify(c.govde));
      await denge();
    });
  }
  test('5000 K14, K20: aynı anda iki okutma ya da iki gönderim; biri geçer, eksi bir kez kapanır', async () => {
    for (const yap of [
      (x: Awaited<ReturnType<typeof kapaliVeAcik>>) => okut(x.a.id, x.l1, x.ist, 1),
      (x: Awaited<ReturnType<typeof kapaliVeAcik>>) => yolla(x.a.id, 1, x.l1, { istasyonId: x.ist.id }),
    ]) {
      await yeniFreze();
      const x = await kapaliVeAcik({ a: 3, sayilan: 1 });
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [yer.hm, x.b.id]);
      const l = await Promise.all([yap(x), yap(x)]);
      assert.deepEqual(l.map((c) => c.durum).sort(), [200, 400], JSON.stringify(l.map((c) => c.govde)));
      for (const c of l) if (c.durum === 200 && (c.govde as { teslim: Teslim & { durum: string } }).teslim.durum === 'yolda') await alindi((c.govde as { teslim: Teslim }).teslim, 1);
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, x.l1)], [0, 0]);
      await denge();
    }
  });
  test('5000 K14: hâlsiz hammaddede ve malzeme istemede bitmiş işe eski ret sürer', async () => {
    const { a, ist, l1 } = await kapaliVeAcik();
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '2', konumId: ist.konum }] }));
    const ham = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const c = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod: `LOT:${(await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [ham]))!.n}`, yerKodu: (await o().vt.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [ist.konum]))!.k,
      istasyonId: yer.freze.id, partiId: ham, statuId: null, miktar: '1', uretimEmriId: a.id, kaynakKimligi: randomUUID() });
    assert.match(c.govde.mesaj ?? '', /bitti; malzeme istenmez/u);
    const i = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: yer.hm, miktar: '1', uretimEmriId: a.id, istasyonId: yer.freze.id, not: null, kaynakKimligi: randomUUID() });
    assert.deepEqual([i.durum, /bitti; malzeme istenmez/u.test(i.govde.mesaj ?? '')], [400, true], JSON.stringify(i.govde));
    // Terminalin istek yolu ayrıdır (olay işleyicisi çağırır); ret orada da sürer.
    const k = await kisi('yonetici');
    await assert.rejects(o().vt.tx((db) => malzemeIstegiAc(db, k, { malzemeId: yer.hm, miktar: '1', istasyonId: yer.freze.id, uretimEmriId: a.id, not: null, kaynakKimligi: `ORN:${randomUUID()}` })), /bitti; malzeme istenmez/u);
    assert.equal(await bakiye(ist.konum, l1), 4);
  });
  // İşin kendi lotu ve kendi kartı eski kuralın dışındadır: bitmiş iş adına da alınır, sınır göndermedekiyle aynıdır.
  for (const yol of ['kendi lotu, emir yazılı', 'kendi lotu, emir boş', 'kendi kartı'] as const) {
    test(`K10: bitmiş iş ${yol} okutulunca eksisi kadar alınır, öteki işin parçası çıkmaz`, async () => {
      const { a, b, ist, l1, l2 } = await kapaliVeAcik({ a: 2, sayilan: 1, ayriLot: true });
      let kart = 0;
      if (yol === 'kendi kartı') {
        await durumYaz(a.id, 'basladi');
        kart = (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: a.id, partiId: l1, malzemeId: yer.hm, adet: 2 }))).refakat.id;
        await durumYaz(a.id, 'bitti');
      } else {
        await o().sahip.tx(async (db: Db) => {
          await db.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
          await db.sorgu('UPDATE stok_parti SET uretim_emri_id = $2 WHERE id = $1', [l1, a.id]);
          await db.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER');
        });
      }
      // B'nin ayrılanı A'nın artan parçasını da tutar.
      await rezerve(b.id, 4);
      const [lot, yerKodu] = [(await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [l1]))!.n, (await o().vt.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [ist.konum]))!.k];
      const ortak = { partiId: l1, statuId: statu.get(10), istasyonId: yer.freze.id };
      const al = (miktar: string) => (yol === 'kendi kartı'
        ? istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/refakat-partileri/${String(kart)}/serbest-al`, { ...ortak, konumId: ist.konum, miktar, kaynakKimligi: randomUUID() })
        : istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', { ...ortak, kod: `LOT:${lot}`, yerKodu, miktar, uretimEmriId: yol === 'kendi lotu, emir boş' ? null : a.id, kaynakKimligi: randomUUID() }));
      await ret(al('2'), 1);
      await olur(al('1'));
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l2), await ayrilan(b.id)], [0, 3, 4]);
      assert.equal((await al('1')).durum, 400);
      await denge();
    });
  }
  test('K13, K14: açık işte sabit sayıda ek okuma; bitmiş iş başka ayrılan yokken de eksisi durdukça fazlasını gönderemez; eksi kapanınca artanı gidebilir', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik({ a: 3, sayilan: 1 });
    const olc = async (e: number, yer2: boolean): Promise<number> => {
      let s = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await rezerveyiAsmasin(sayan, yer.hm, statu.get(10)!, e, 1000n, { [yer2 ? 'yerDegistirir' : 'alinan']: { konumId: ist.konum, partiId: l1, kalite: 'serbest' } } as Parameters<typeof rezerveyiAsmasin>[5]);
      return s;
    };
    // Yerde bitmiş işin parçası dururken artanın hesabı (4985) sabit sayıda okuma ekler; sayı parçayla ve işle büyümez.
    assert.deepEqual([await olc(b.id, true), await olc(b.id, false)], [13, 12]);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, b.id, statu.get(10)]);
    await ret(yolla(a.id, 2, l1, { istasyonId: ist.id }), 1);
    const t = await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }));
    await ret(yolla(a.id, 1, l1, { istasyonId: ist.id }), 0);
    await alindi(t, 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await bakiye(ist.konum, l1)], [0, 0, 5]);
    await alindi(await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id }, { hedef: yer.depo.id })), 2);
    assert.deepEqual([await bakiye(yer.depo.konum, l1), await bakiye(ist.konum, l1)], [2, 3]);
  });
  test('E2, E7: yoldaki parça bir kez sayılır; gönderim iptal ya da reddedilince yeniden gönderilir', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 1), await lotAc(ist.konum, 4)];
    const [a, b] = [await isAc(2, ist, l1, [1, 1]), await isAc(3, ist, l2)];
    await almadanSay(a, 1);
    await durumYaz(a.id, 'bitti');
    const git = (partiId: number) => yolla(a.id, 1, partiId, { istasyonId: ist.id });
    // B'nin ayrılanı ikinci lotta A'nın artan parçasını da tutar: eksi bir, kendi parçası iki.
    await rezerve(b.id, 4);
    let t = await gecti(git(l1));
    for (const p of [l1, l2]) assert.equal((await git(p)).durum, 400, 'eksisi kadar parça yolda');
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    t = await gecti(git(l1));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN red' }));
    assert.equal(await bakiye(yer.freze.konum, null), -1);
    await alindi(await gecti(git(l1)), 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l1), await bakiye(ist.konum, l2)], [0, 0, 4]);
    await denge();
  });
  test('E3: emir seçilmeden giden parça eksiyi kapatmaz (bilinen sınır); bitmiş iş yerine öteki işin parçasını alamaz', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik();
    const t = await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }, { emirsiz: true }));
    assert.equal((await yolla(a.id, 1, l1, { istasyonId: ist.id })).durum, 400, 'yoldayken');
    await alindi(t, 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await paylar(l1, ist.konum), await ayrilan(b.id)], [-1, 1, [[b.id, 3]], 3]);
    await ret(yolla(a.id, 1, l1, { istasyonId: ist.id }), 0);
    await denge();
  });
  test('E5: aynı satırda açık işin de eksisi varken bir kısmı kapanmışsa duran eksi önce eski işindir; açık işin payı ayrılanı kadar kalır', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 4);
    const [a, b] = [await isAc(1, ist, l), await isAc(3, ist, l)];
    for (const e of [a, b]) await almadanSay(e, 1);
    await durumYaz(a.id, 'bitti');
    const pay = () => kapaliEmrinPayi(o().vt, yer.hm, statu.get(10)!, a.id, { konumId: ist.konum, partiId: l, kalite: 'serbest' });
    const satir = (m: number) => o().sahip.sorgu('UPDATE stok_bakiye SET miktar = $4 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL', [yer.hm, yer.freze.konum, statu.get(10), m]);
    assert.deepEqual([await pay(), await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, b.id)], [1000n, { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: b.id, pay: 3000n, eksi: 1000n }]);
    await satir(-1);
    assert.deepEqual([await pay(), (await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, b.id)).pay], [1000n, 2000n]);
    await satir(-2);
    await alindi(await gecti(yolla(b.id, 3, l, { istasyonId: ist.id })), 3);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l)], [0, 2]);
    await denge();
  });
  test('E6, E8: parça yoldayken eksi sayım düzeltilerek kapanırsa ikinci kez kapanmaz; yeniden açılan işin payı bir kez okunur', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik();
    await durumYaz(a.id, 'basladi');
    assert.deepEqual(await paylar(l1, ist.konum), [[a.id, 1], [b.id, 3]]);
    assert.equal((await yolla(a.id, 2, l1, { istasyonId: ist.id })).durum, 400);
    const t = await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }));
    await say(a.id, -1);
    await durumYaz(a.id, 'bitti');
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await alindi(t, 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await ayrilan(b.id)], [0, 1, 3]);
    await denge();
  });
  test('E9: başka yere gönderilen parça da alınınca eksiyi kapatır, iki kez kapanmaz; statüsüzde sınır değişmez', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik();
    await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }, { hedef: yer.depo.id })), 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.depo.konum, l1), await ayrilan(b.id), await paylar(l1, ist.konum)], [0, 0, 3, [[b.id, 3]]]);
    await ret(yolla(a.id, 1, l1, { istasyonId: ist.id }), 0);
    const kaynak = { konumId: ist.konum, partiId: l1, kalite: 'serbest', hedefKonumId: yer.freze.konum } as const;
    await lotAc(ist.konum, 2);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 2)', [yer.hm, b.id]);
    await assert.rejects(rezerveyiAsmasin(o().vt, yer.hm, null, a.id, 1000n, { yerDegistirir: { ...kaynak, kisiId: 1 } }), /ayrılmamış 0 var/u);
    await denge();
  });
  test('E10: yer değiştirmeyen çıkışta bitmiş işin sınırı değişmez', async () => {
    const { a, ist, l1 } = await kapaliVeAcik();
    await assert.rejects(rezerveyiAsmasin(o().vt, yer.hm, statu.get(10)!, a.id, 1000n, { alinan: { konumId: ist.konum, partiId: l1, kalite: 'serbest' } }), /ayrılmamış 0 var/u);
    await rezerveyiAsmasin(o().vt, yer.hm, statu.get(10)!, a.id, 1000n, { yerDegistirir: { konumId: ist.konum, partiId: l1, kalite: 'serbest', hedefKonumId: yer.depo.konum, kisiId: 1 } });
  });
  test('K11, Z1: iki ekran aynı anda gönderir; biri geçer, öteki işin parçası çıkmaz', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      await yeniFreze();
      const { a, b, ist, l1 } = await kapaliVeAcik();
      const c = await Promise.all([1, 2].map(() => yolla(a.id, 1, l1, { istasyonId: ist.id })));
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 400], JSON.stringify(c.map((x) => x.govde)));
      await alindi(c.find((x) => x.durum === 200)!.govde.teslim, 1);
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l1), await paylar(l1, ist.konum)], [0, 3, [[b.id, 3]]]);
      await denge();
    }
  });
  test('Z2: bitmiş iş ile açık iş aynı satırdan aynı anda gönderir; herkes kendi parçasını alır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      await yeniFreze();
      const { a, b, ist, l1 } = await kapaliVeAcik();
      const isler = [() => yolla(a.id, 1, l1, { istasyonId: ist.id }), () => yolla(b.id, 3, l1, { istasyonId: ist.id })];
      const c = await Promise.all((tur % 2 === 0 ? isler : isler.reverse()).map((f) => f()));
      assert.deepEqual(c.map((x) => x.durum), [200, 200], JSON.stringify(c.map((x) => x.govde)));
      for (const x of c) await alindi(x.govde.teslim, x.govde.teslim.id === c[tur % 2]!.govde.teslim.id ? 1 : 3);
      assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l1), await bakiye(ist.konum, l1)], [0, 3, 0]);
      await denge();
    }
  });
});
