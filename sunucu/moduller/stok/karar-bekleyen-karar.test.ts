import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

// Kurulumdan önce karar beklenirken işlenmiş parça: hurda ve kabul onu ikinci kez düşerdi. Stok tabanı her dizide aynıdır (ortak `bitti`).
const SAYILMIS = /OP \d+ üzerinde \d+ parça kalite kararı gelmeden sayılmış\. Önce sayımı düzeltme yetkisi olan kişi/;
describe('5458 karar gelmeden işlenmiş parçanın kararı (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_karar');
  const { kim, tx } = t;

  for (const [saydi, karar] of [[1, 'hurda'], [2, 'kabul'], [2, 'sartli_kabul']] as const) test(`K5: tekrarda ${String(saydi)} sayılmış, karar ${karar}: sayım 0'a inince geçer`, async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => { await t.baslat(h.kol, tekrar.id); await t.sayAdim(h.kol, tekrar.id, saydi); });
    await t.reddeder(k, () => t.karar(h, karar), SAYILMIS);
    await t.sayAdim(h.kol, tekrar.id, -saydi);
    await t.karar(h, karar);
    await t.sonunaKadar(h.kol, 0);
    if (karar === 'sartli_kabul') return;
    await t.sonunaKadar(k.id, karar === 'hurda' ? 7 : 9);
    await t.bitti(k, karar === 'hurda' ? 7 : 9);
  });

  test('K5: tekrarda sayılmış parçaya Rework verilir, iş doğru biter', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => { await t.baslat(h.kol, tekrar.id); await t.sayAdim(h.kol, tekrar.id, 2); });
    await t.karar(h, 'rework');
    const rw = await t.rework(h);
    await t.makineliBaslat(h.kol, rw.id); await t.sayAdim(h.kol, rw.id, 2); await t.bitirAdim(h.kol, rw.id);
    await t.bitirAdim(h.kol, tekrar.id);
    await t.sonunaKadar(k.id, 9);
    await t.bitti(k, 9);
  });

  for (const [karar, saglam] of [['hurda', 0], ['kabul', 9]] as const) test(`K14: hepsi hatalı, sonraki operasyon sayılmış, karar ${karar}`, async () => {
    const { k, h, sonraki } = await t.hepsi();
    await t.eskiden(h, async () => { await t.baslat(k.id, sonraki.id); await t.sayAdim(k.id, sonraki.id, 9); });
    if (karar === 'hurda') {
      await t.reddeder(k, () => t.karar(h, 'hurda'), SAYILMIS);
      await t.sayAdim(k.id, sonraki.id, -9);
    }
    await t.karar(h, karar);
    assert.equal(await t.urun(k), saglam);
    t.uyarilar.splice(0);
    await t.denkMi(k);
    if (karar === 'kabul') { await t.bitirAdim(k.id, sonraki.id); await t.bitti(k, 9); }
  });

  test('K16: tekrarda yeniden hatalı ayrılmış parça varken yalnız Rework geçer; fire bir kez yazılır', async () => {
    const { k, h, tekrar } = await t.kismi();
    const ic = await t.eskiden(h, async () => { await t.baslat(h.kol, tekrar.id); return (await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${h.kol}/hatali`,
      { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: tekrar.id, sayilmayanNedeni: 'ORN deneme nedeni' })).govde; });
    const icKayit = { kayit: ic.kayitId, kol: ic.hedefEmir.id, kolAcildi: true };
    for (const karar of ['hurda', 'kabul'] as const) await t.reddeder(k, () => t.karar(h, karar), /1 parça karar gelmeden yeniden hatalı ayrılmış\. Bu kararı Rework verin/);
    await t.karar(icKayit, 'hurda');
    await t.reddeder(k, () => t.karar(h, 'hurda'), /yeniden hatalı ayrılmış/);
    await t.karar(h, 'rework');
    const rw = await t.rework(h);
    await t.makineliBaslat(h.kol, rw.id); await t.sayAdim(h.kol, rw.id, 1); await t.bitirAdim(h.kol, rw.id);
    await t.sayAdim(h.kol, tekrar.id, 1); await t.bitirAdim(h.kol, tekrar.id);
    await t.sonunaKadar(k.id, 8);
    await t.bitti(k, 8);
  });

  for (const tur of ['kismi', 'hepsi'] as const) for (const [karar, saglam] of [['hurda', tur === 'kismi' ? 7 : 0], ['kabul', 9]] as const) test(`M4: tekrar başlamış ama sayılmamış (${tur}), karar ${karar}: sayılmaz, 0 adetle biter`, async () => {
    const { k, h, tekrar } = await t[tur]();
    await t.eskiden(h, () => t.baslat(h.kol, tekrar.id));
    await t.karar(h, karar);
    await t.reddeder(k, () => t.sayAdim(h.kol, tekrar.id, 1), /OP \d+ için parça kalmadı/);
    await t.bitirAdim(h.kol, tekrar.id);
    if (saglam === 0) {
      await assert.rejects(async () => t.baslat(k.id, (await t.adim(k.id, (a) => a.op === 30)).id), /Emir durdu/);
      assert.equal(await t.toplam(k.ham), 0);
      return;
    }
    await t.sonunaKadar(k.id, saglam);
    await t.bitti(k, saglam);
  });

  test('K7: karardan sonra tekrarda yeniden hatalı ayrılan parça yalnız kendi işini durdurur', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.karar(h, 'rework');
    const rw = await t.rework(h);
    await t.baslat(h.kol, rw.id); await t.sayAdim(h.kol, rw.id, 2); await t.bitirAdim(h.kol, rw.id);
    await t.makineliBaslat(h.kol, tekrar.id);
    const ic = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${h.kol}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: tekrar.id });
    assert.equal(ic.durum, 200, JSON.stringify(ic.govde));
    const icKayit = { kayit: ic.govde.kayitId, kol: ic.govde.hedefEmir.id, kolAcildi: true };
    await t.makineVer(icKayit.kol);
    await t.reddeder(k, async () => t.baslat(icKayit.kol, (await t.tekrar(icKayit)).id), /1 parça kalite kararı bekliyor/);
    await t.sayAdim(h.kol, tekrar.id, 1);
    await t.karar(icKayit, 'hurda');
    await t.bitirAdim(h.kol, tekrar.id);
    await t.sonunaKadar(k.id, 8);
    await t.bitti(k, 8);
  });

  test('K8, K18: kısmi kararda ayrılan parça kararını alır, kalanın adımı durur; sayım varken kısmi hurda reddedilir', async () => {
    const { k, h, tekrar } = await t.kismi(6, 3);
    const kismiKarar = (karar: 'hurda' | 'rework') => tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar, not: 'ORN not', ncrKimlik: null, adet: 1, beklenenAdet: 3 }));
    await t.eskiden(h, async () => { await t.baslat(h.kol, tekrar.id); await t.sayAdim(h.kol, tekrar.id, 2); });
    await t.reddeder(k, () => kismiKarar('hurda'), SAYILMIS);
    await t.reddeder(k, () => kismiKarar('rework'), /bütün adede tek karar verilir/);
    const b = await t.kismi(6, 3);
    await tx((db) => hataliKarariVer(db, kim('yonetici'), b.h.kayit, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, adet: 1, beklenenAdet: 3 }));
    await t.reddeder(b.k, () => t.baslat(b.h.kol, b.tekrar.id), /2 parça kalite kararı bekliyor/);
    await tx((db) => hataliKarariVer(db, kim('yonetici'), b.h.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null, beklenenAdet: 2 }));
    await t.sonunaKadar(b.h.kol, 2);
    await t.sonunaKadar(b.k.id, 8);
    await t.bitti(b.k, 8);
  });

  test('K19: kararı bekleyen iş bölünmez ve partilere dağıtılmaz', async () => {
    const { k, h, tekrar } = await t.kismi();
    const bol = async (e: number, adimSira: number, birlesmeOpNo: number, adet = 1) => t.istek('planlama', 'POST', `/adimli-emirler/${e}/bol`, { adimSira, adet, birlesmeOpNo, surum: await t.surum(e) });
    const BOLUNMEZ = /iş karardan önce bölünmez/;
    await t.reddeder(k, () => bol(h.kol, tekrar.sira - 1, tekrar.op), BOLUNMEZ);
    const b = await t.hepsi();
    await t.reddeder(b.k, () => bol(b.k.id, b.tekrar.sira - 1, 30), BOLUNMEZ);
    await t.reddeder(b.k, async () => t.istek('planlama', 'POST', `/adimli-emirler/${b.k.id}/partilere-dagit`, { surum: await t.surum(b.k.id), partiler: [{ adet: 4 }, { adet: 5 }] }), BOLUNMEZ);
  });

  test('K23: karar ile sayım aynı anda: ikisi birden yazılmaz', async () => {
    for (let i = 0; i < 6; i += 1) {
      const { k, h, tekrar } = await t.kismi();
      await t.eskiden(h, () => t.baslat(h.kol, tekrar.id));
      const [a, s] = await Promise.allSettled([t.karar(h, 'hurda'), t.sayAdim(h.kol, tekrar.id, 2)]);
      assert.equal(a.status, 'fulfilled');
      assert.equal(s.status, 'rejected');
      assert.equal((await t.durum(k.id)) === 'iptal', false);
    }
  });
});
