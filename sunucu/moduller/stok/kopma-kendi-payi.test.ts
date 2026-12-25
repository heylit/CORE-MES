import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { artanOrtami } from './artan-ortak.test.ts';
import { lotuBagla, sahipsizBirak } from './karar-eksisi-ortak.test.ts';
import { DEVREYE_STOK_DEGISTI } from './servis/devreye-alma.ts';
import { kopmaAraParcaCikar } from './servis/smartes-kopma.ts';
import { emrinStatuNeti } from './sorgular.ts';

// 5037: SmartES bağı kopan iş önce kendi parçasını çıkarır; başka açık işin eski lottaki parçası yerinde kalır.
describe('stok: SmartES kopmasında işin kendi payı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, artanlar, ayrilan, bakiye, denge, durumYaz, freze, gecti, isAc, istasyon, kisi, lotAc, o, statu, yolla } = artanOrtami('kopma_pay');
  const net = async (e: number): Promise<number> => Number(await emrinStatuNeti(o().vt, { uretimEmriId: e, malzemeId: yer.hm, statuId: statu.get(10)! }));
  const kopma = async (e: number) => ({
    uretimEmriId: e,
    onler: [{ isEmriId: (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]))!.id, oncekiOpNo: 10, istasyonId: freze().id }],
  });
  const kopar = async (e: number): Promise<void> => { const g = { ...await kopma(e), kisiId: (await kisi('yonetici')).id }; await o().vt.tx((db) => kopmaAraParcaCikar(db, g)); };
  const gecmis = async (parti: number): Promise<void> => { await o().sahip.sorgu("INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) VALUES ($1, '2020-01-01', $2)", [parti, (await kisi('yonetici')).id]); };

  test('T1: başka işin parçası eski lotta ve başka istasyondadır; işin kendi yerinden ve lotundan çıkar', async () => {
    const [cYeri, bYeri] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(cYeri.konum, 5), await lotAc(bYeri.konum, 5)];
    const c = await isAc(5, cYeri, l1), b = await isAc(5, bYeri, l2);
    await kopar(b.id);
    assert.deepEqual([await bakiye(cYeri.konum, l1), await bakiye(bYeri.konum, l2)], [5, 0]);
    assert.deepEqual([await net(b.id), await net(c.id), await ayrilan(b.id), await ayrilan(c.id)], [0, 5, 0, 5]);
    await denge();
  });
  test('T4: kendi parçası iki yerdedir; ikisi de başkasınınkinden önce çıkar', async () => {
    const [cYeri, bYeri] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(cYeri.konum, 5), await lotAc(bYeri.konum, 5)];
    const c = await isAc(5, cYeri, l1), b = await isAc(5, bYeri, l2);
    await alindi(await gecti(yolla(b.id, 2, l2, { istasyonId: bYeri.id })), 2);
    assert.deepEqual([await bakiye(bYeri.konum, l2), await bakiye(freze().konum, l2)], [3, 2]);
    await kopar(b.id);
    assert.deepEqual([await bakiye(cYeri.konum, l1), await bakiye(bYeri.konum, l2), await bakiye(freze().konum, l2), await ayrilan(c.id)], [5, 0, 0, 5]);
    await denge();
  });
  test('T9: ortak lotta başka işin payı durur; oradan yalnız işin kendi payı alınır', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 6), await lotAc(ist.konum, 3)];
    const c = await isAc(4, ist, l1), b = await isAc(5, ist, l2, [2, 3]);
    assert.deepEqual([await bakiye(ist.konum, l1), await bakiye(ist.konum, l2)], [6, 3], 'işin iki parçası ortak lottadır');
    await kopar(b.id);
    assert.deepEqual([await bakiye(ist.konum, l1), await bakiye(ist.konum, l2), await net(c.id), await ayrilan(c.id)], [4, 0, 4, 4]);
    await denge();
  });
  test('T5: açık işin parçasıyla aynı satırda duran artan listede kalır', async () => {
    const [ist, bYeri] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(ist.konum, 6), await lotAc(bYeri.konum, 5)];
    const a = await isAc(1, ist, l1);
    await isAc(5, ist, l1);
    const b = await isAc(5, bYeri, l2);
    await durumYaz(a.id, 'bitti');
    const once = (await artanlar()).filter((x) => x[2] === l1);
    assert.deepEqual(once, [[a.id, ist.konum, l1, 1]]);
    await kopar(b.id);
    assert.deepEqual([(await artanlar()).filter((x) => x[2] === l1), await bakiye(ist.konum, l1), await bakiye(bYeri.konum, l2)], [once, 6, 0]);
    await denge();
  });
  test('T5: işin parçası bitmiş işin artanıyla aynı satırdayken bütün payı oradan çıkar, artan kalır', async () => {
    const [cYeri, ist] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(cYeri.konum, 5), await lotAc(ist.konum, 6)];
    const c = await isAc(5, cYeri, l1), a = await isAc(1, ist, l2), b = await isAc(5, ist, l2);
    await durumYaz(a.id, 'bitti');
    await kopar(b.id);
    assert.deepEqual([await bakiye(cYeri.konum, l1), await ayrilan(c.id), (await artanlar()).filter((x) => x[2] === l2)], [5, 5, [[a.id, ist.konum, l2, 1]]]);
    await denge();
  });
  for (const sira of ['once', 'sonra'] as const) test(`T5: ortak lotta artan ve başka açık iş varken işin payı eksilmez (iş ötekinden ${sira === 'once' ? 'önce' : 'sonra'} açılmış)`, async () => {
    const [dYeri, ist] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(dYeri.konum, 5), await lotAc(ist.konum, 10)];
    const d = await isAc(5, dYeri, l1), a = await isAc(1, ist, l2);
    const ilk = await isAc(sira === 'once' ? 5 : 4, ist, l2), ikinci = await isAc(sira === 'once' ? 4 : 5, ist, l2);
    const [b, c] = sira === 'once' ? [ilk, ikinci] : [ikinci, ilk];
    await durumYaz(a.id, 'bitti');
    await kopar(b.id);
    assert.deepEqual([await bakiye(dYeri.konum, l1), await bakiye(ist.konum, l2), await net(c.id), await net(d.id)], [5, 5, 4, 5]);
    assert.deepEqual((await artanlar()).filter((x) => x[2] === l2), [[a.id, ist.konum, l2, 1]]);
    await denge();
  });
  test('T5: ortak lotta artan ve başka açık iş varken sahipsiz kalan da eksilmez', async () => {
    const [dYeri, ist] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2, l3] = [await lotAc(dYeri.konum, 5), await lotAc(ist.konum, 2), await lotAc(ist.konum, 8)];
    const d = await isAc(5, dYeri, l1), b = await isAc(5, ist, l2, [2, 3]), a = await isAc(1, ist, l3), c = await isAc(2, ist, l3), x = await isAc(2, ist, l3);
    await sahipsizBirak(o().vt, x.id, (await kisi('yonetici')).id);
    await durumYaz(x.id, 'iptal');
    await durumYaz(a.id, 'bitti');
    await gecmis(l2);
    await kopar(b.id);
    assert.deepEqual([await bakiye(dYeri.konum, l1), await bakiye(ist.konum, l2), await bakiye(ist.konum, l3)], [5, 2, 3], 'işin üçü ve sahipsiz ikisi ortak lottan çıkar');
    assert.deepEqual([await net(c.id), await net(d.id)], [2, 5]);
    await denge();
  });
  test('T4: lotu işe bağlı satır başka istasyondayken sorulan istasyondaki sahipsiz parçadan önce çıkar', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 5), await lotAc(ist.konum, 5)];
    const x = await isAc(5, ist, l1), b = await isAc(5, ist, l2);
    await alindi(await gecti(yolla(x.id, 5, l1, { istasyonId: ist.id })), 5);
    await sahipsizBirak(o().vt, x.id, (await kisi('yonetici')).id);
    await durumYaz(x.id, 'iptal');
    await lotuBagla(o().sahip, l2, b.id);
    await kopar(b.id);
    assert.deepEqual([await bakiye(freze().konum, l1), await bakiye(ist.konum, l2)], [5, 0]);
    await denge();
  });
  test('T11: seçilen satır yazımdan önce azalırsa stok değişti denir, hiçbir şey yazılmaz', async () => {
    const ilkYer = await istasyon('talasli');
    const l1 = await lotAc(ilkYer.konum, 5);
    const b = await isAc(5, ilkYer, l1);
    await alindi(await gecti(yolla(b.id, 2, l1, { istasyonId: ilkYer.id })), 2);
    const oku = async () => [await bakiye(freze().konum, l1), await bakiye(ilkYer.konum, l1), await net(b.id), await ayrilan(b.id)];
    assert.deepEqual(await oku(), [2, 3, 5, 5]);
    const g = { ...await kopma(b.id), kisiId: (await kisi('yonetici')).id };
    // İkinci satır kilitlenmeden hemen önce bir parça başka yere geçer; birinci satırın çıkışı yazılmıştır.
    let kilit = 0;
    const araya = (db: Db): Db => new Proxy(db, { get: (h, ad, alici) => {
      const deger: unknown = Reflect.get(h, ad, alici);
      if (ad !== 'tek' || typeof deger !== 'function') return deger;
      return async (sql: string, p?: readonly unknown[]) => {
        if (sql.includes('FOR UPDATE OF b') && p?.[1] === ilkYer.konum && ++kilit === 1) await h.sorgu('UPDATE stok_bakiye SET miktar = miktar - 1 WHERE parti_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL', [l1, ilkYer.konum]);
        return h.tek(sql, p);
      };
    } });
    await assert.rejects(o().vt.tx((db) => kopmaAraParcaCikar(araya(db), g)), new RegExp(DEVREYE_STOK_DEGISTI, 'u'));
    assert.equal(kilit, 1);
    assert.deepEqual(await oku(), [2, 3, 5, 5]);
    await denge();
  });
  test('T12: kendi parçasının son kullanma tarihi geçmişse kopma onu almaz', async () => {
    const [cYeri, bYeri] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(cYeri.konum, 5), await lotAc(bYeri.konum, 5)];
    await isAc(5, cYeri, l1);
    const b = await isAc(5, bYeri, l2);
    await gecmis(l2);
    await kopar(b.id);
    assert.equal(await bakiye(bYeri.konum, l2), 5);
    await denge();
  });
});
