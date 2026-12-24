import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { SaatEmriCevabi } from '#paylasilan/sozlesme/saat.ts';
import type { StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { devreyeStokHesabi } from './servis/devreye-alma.ts';
import { kartKalanlari } from './servis/kart-payi.ts';

// 5010: elle verilmiş malzeme bölünen işe pay olarak geçince, verileni okuyan her ekran payı da sayar. Malzemenin tamamı ana işe
// verilir ve iş dağıtılır: stok sıfırdır, hiçbir partide eksik malzeme görünmez. Payı saymayan okuma bütün ihtiyacı eksik gösterir.
describe('5010 elle verilen malzemenin payını okuyanlar (gerçek PostgreSQL)', () => {
  const { o, istek, kur, verildi, dagit } = ellePayiOrtami('stok_elle_payi_okuyan');
  const oku = async <T>(yol: string): Promise<T> => {
    const c = await istek<T>('yonetici', 'GET', yol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const dagitilmis = async (miktar = '45') => {
    const k = await kur({ stok: miktar });
    await verildi(k, miktar);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    return { k, a, b };
  };

  test('stok ana sayfası: eksik malzemeli iş sayısı artmaz', async () => {
    const once = (await oku<StokOzetiCevabi>('/stok/ozet')).eksikEmir;
    await dagitilmis();
    assert.equal((await oku<StokOzetiCevabi>('/stok/ozet')).eksikEmir, once);
  });

  test('malzeme ihtiyacı (MRP ve Reçete ve Rota): partide verilen payıdır, alınacak yoktur', async () => {
    const { k, a, b } = await dagitilmis();
    for (const [emir, ihtiyac] of [[a, 25], [b, 20]] as const) {
      const hm = (await oku<MalzemeIhtiyaciCevabi>(`/recete-rota/malzeme-ihtiyaci?emir=${String(emir)}`)).emirler.find((e) => e.emirId === emir)!.hammadde;
      assert.deepEqual(hm.map((x) => [x.malzemeNo, Number(x.verilen), Number(x.alinacak)]), [[k.ham, ihtiyac, 0]]);
    }
    const net = (await oku<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci')).satirlar.filter((s) => s.malzeme.id === k.ham).map((s) => s.net);
    assert.ok(net.every((n) => n === 0), JSON.stringify(net));
  });

  test('saat: partinin malzemesi hazırdır', async () => {
    const { a, b } = await dagitilmis();
    for (const e of [a, b]) assert.equal((await oku<SaatEmriCevabi>(`/saat/emirler/${String(e)}`)).malzemeHazir, true);
  });

  test('refakat kartı: partinin depodan verilecek kalanı payı kadar azdır', async () => {
    const { k, a, b } = await dagitilmis('10');
    const kart = (id: number, uretimEmriId: number) => ({
      id, uretimEmriId, sira: 1, malzemeId: k.ham, partiId: 1, lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, durum: 'acik' as const, surum: 1, kayitZamani: '',
      verilen: '0', adet: null, ustRefakatPartisiId: null, birlestigiRefakatPartisiId: null, birlesmeZamani: null, lotaBaglanmaZamani: null, uretimLotNo: null, kaliteKarari: null, bolunenler: null,
    });
    const kalan = await o().vt.okumaTx((db) => kartKalanlari(db, [kart(1, a), kart(2, b)]));
    assert.deepEqual([kalan.get(1)?.kalan, kalan.get(2)?.kalan], [19_444n, 15_556n]);
  });

  test('devreye alma: partinin ilerlemiş adedinin malzemesi önce payından düşülür', async () => {
    const { k, a } = await dagitilmis('10');
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [a]))!.id;
    const hesap = async (oncekiEmirler: number[]) => (await o().vt.okumaTx((db) => devreyeStokHesabi(db, {
      uretimEmriId: a, acilma: '2030-01-01T00:00:00Z', oncekiEmirler, secim: { girdiler: new Map(), onler: new Map(), kapanan: new Map(), kapananBitmis: 0, bitmis: null, oncekiDusulmeyen: new Map() },
      girdiler: [{ isEmriId: ie, istasyonId: null, adet: 5 }], onler: [], bitmis: null,
    }))).girdiler.map((g) => [g.malzemeId, Number(g.ihtiyac), Number(g.verilen), Number(g.miktar)]);
    assert.deepEqual(await hesap([]), [[k.ham, 25, 5.556, 19.444]]);
    // Bağı koparılmış eski emrin çektiği harekettir: payı bölünene geçmiş olsa da yeniden düşülmez.
    const [[, , , miktar]] = await hesap([k.id]) as [number[]];
    assert.equal(miktar, 9.444);
  });
});
