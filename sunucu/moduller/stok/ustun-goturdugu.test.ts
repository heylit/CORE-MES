// 5226: üst iş, kol ayrıldıktan sonra kendi parçasını başka yere götürünce kaynakta kalan kolundur; bir daha kendi adıyla gönderemez.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Emir, Teslim, Yer } from './karar-eksisi-ortak.test.ts';
import { geriGonderimOrtami } from './geri-gonderilen-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

for (const bolum of ['ilk', 'orta', 'son'] as const) describe(`stok: üst işin bölünmeden sonra götürdüğü parça (gerçek PostgreSQL), ${bolum} bölüm`, { timeout: 180_000 }, () => {
  const { yer, alindi, basla, bitir, depoya, emirAc, geri, hazirla, istek, kolAyir, liste, o, op10, gonder, satirlar, say, statu, surumu, tx, kisiler } = geriGonderimOrtami(`stok_ustun_goturdugu_${bolum}`);
  beforeEach(hazirla);
  type Cevap = { durum: number; govde: { mesaj?: string; teslim?: Teslim } };
  const yolla = (e: Emir, miktar: number, g: { emir?: number | null; kaynak?: Yer; hedef?: Yer } = {}): Promise<Cevap> => istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: (g.kaynak ?? yer.freze).id }, hedef: { istasyonId: (g.hedef ?? yer.kalite).id },
    ...(g.emir === null ? {} : { uretimEmriId: g.emir ?? e.id }), kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const gitti = async (e: Emir, miktar: number, g: Parameters<typeof yolla>[2] = {}): Promise<void> => {
    const c = await yolla(e, miktar, g);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, miktar);
  };
  const gitmez = async (e: Emir, miktar: number, g: Parameters<typeof yolla>[2] = {}): Promise<void> => { const c = await yolla(e, miktar, g); assert.equal(c.durum, 400, JSON.stringify(c.govde)); };
  const lotsuz = async (): Promise<number[]> => (await o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm])).map((x) => x.m);
  const listesi = async (y: Yer): Promise<[number | null, number][]> => (await istek<{ satirlar: { malzemeId: number; statuId: number | null; uretimEmriId: number | null; miktar: string }[] }>(
    'yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${String(y.id)}`)).govde.satirlar
    .filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10)).map((x): [number | null, number] => [x.uretimEmriId, Number(x.miktar)]);
  // 10 parçalık işin 5'i Freze'de sayılı, 5'i sayılmamış; `kollar` kadarı ayrılır.
  const kur = async (kollar: number[], birim = '1'): Promise<{ e: Emir; kollar: number[] }> => {
    const e = await emirAc(10, { birim });
    await op10(e, 10);
    const hepsi = Math.round(10_000 * Number(birim)) / 1000;
    await alindi(await gonder(e, hepsi), hepsi);
    await basla(e.id);
    await say(e.id, 5);
    const l: number[] = [];
    for (const k of kollar) l.push(await kolAyir(e.id, k));
    return { e, kollar: l };
  };
  const kolSayar = async (kol: number, adet: number): Promise<void> => { await basla(kol); await say(kol, adet); };

  // Kolun taşıdığı, düzeltmeden önce olabildiği gibi üstün adına yazılır.
  const usteYaz = async (e: Emir, kol: number): Promise<void> => {
    for (const [t, tetik] of [['stok_hareketi', 'stok_hareketi_degismez'], ['stok_teslim', 'USER']] as const) {
      await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER ${tetik}`);
      await o().sahip.sorgu(`UPDATE ${t} SET uretim_emri_id = $1 WHERE uretim_emri_id = $2`, [e.id, kol]);
      await o().sahip.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER ${tetik}`);
    }
  };
  if (bolum === 'ilk') {
    test('kendi parçası gittikten sonra kolunki üst iş adıyla gidemez, işi yazılmayan gönderim kolun adıyla gider; kol lotuyla sayar', async () => {
      const { e, kollar: [kol] } = await kur([4]);
      await gitti(e, 1);
      assert.deepEqual(await listesi(yer.freze), [[kol, 4]]);
      await gitmez(e, 1);
      const c = await yolla(e, 1, { emir: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((c.govde.teslim as unknown as { uretimEmriId: number }).uretimEmriId, kol);
      assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim!.id)}/iptal-et`, { surum: c.govde.teslim!.surum })).durum, 200);
      await kolSayar(kol!, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [1], []]);
    });
    test('iki parçası tek tek gider, üçüncüsü gitmez; ilki yoldayken de', async () => {
      const { e } = await kur([3]);
      const c = await yolla(e, 1);
      await gitti(e, 1);
      await gitmez(e, 1);
      await alindi(c.govde.teslim!, 1);
      await gitmez(e, 1);
    });
    test('götürdüğünü geri getirir, üçüncü yere götürür; Freze\'den fazlasını yine alamaz', async () => {
      const { e, kollar: [kol] } = await kur([4]);
      await gitti(e, 1);
      await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze });
      await gitti(e, 1);
      await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.depo });
      await gitmez(e, 1);
      await gitti(e, 1, { kaynak: yer.depo, hedef: yer.freze });
      await kolSayar(kol!, 4);
      await say(e.id, 1);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('önce götürüp sonra bölünen işte de kaynakta kalan kolundur', async () => {
      const { e } = await kur([]);
      await gitti(e, 1);
      const kol = await kolAyir(e.id, 4);
      await gitmez(e, 1);
      await kolSayar(kol, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('bölünmeden önce iki parça giden işte üst yalnız kendi kalanını götürür', async () => {
      const { e } = await kur([]);
      await gitti(e, 2);
      const kol = await kolAyir(e.id, 2);
      await gitti(e, 1);
      await gitmez(e, 1);
      await kolSayar(kol, 2);
      assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [3], []]);
    });
    test('bölünmeden önce giden parça geri gelip yine giderse ikincisi gitmez', async () => {
      const { e } = await kur([]);
      await gitti(e, 1);
      const kol = await kolAyir(e.id, 4);
      await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze });
      await gitti(e, 1);
      await gitmez(e, 1);
      await kolSayar(kol, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('biri bölünmeden önce, biri sonra giden parça; satır tek, ayrım adettedir', async () => {
      const { e } = await kur([]);
      await gitti(e, 1);
      const kol = await kolAyir(e.id, 3);
      await gitti(e, 1);
      await gitmez(e, 1);
      await kolSayar(kol, 3);
      assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [2], []]);
    });
    test('iş bölünürken yolda olan parça üstündür', async () => {
      const { e } = await kur([]);
      const c = await yolla(e, 1);
      const kol = await kolAyir(e.id, 4);
      await gitmez(e, 1);
      await alindi(c.govde.teslim!, 1);
      await gitmez(e, 1);
      await kolSayar(kol, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('götürüp getirme parçayı çoğaltmaz', async () => {
      const { e } = await kur([3]);
      for (let i = 0; i < 3; i += 1) { await gitti(e, 1); await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze }); }
      await gitti(e, 1);
      await gitti(e, 1);
      await gitmez(e, 1);
    });
    test('iptal edilen gönderim götürme sayılmaz', async () => {
      const { e, kollar: [kol] } = await kur([4]);
      const c = await yolla(e, 1);
      assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim!.id)}/iptal-et`, { surum: c.govde.teslim!.surum })).durum, 200);
      await gitti(e, 1);
      await gitmez(e, 1);
      await kolSayar(kol!, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('depoda hem üstün hem kolun parçası varken liste üst işe kalanı kadarını yazar', async () => {
      const { e } = await kur([]);
      const t = await depoya(e, 1);
      const kol = await kolAyir(e.id, 4);
      await alindi(t, 1);
      await alindi(await depoya(e, 1), 1);
      assert.deepEqual(await liste(), [[e.id, 1], [kol, 1]]);
      await gitmez(e, 1);
      assert.equal((await geri(e, 2)).durum, 400);
      assert.equal((await geri(e, 1)).durum, 200);
    });
    test('hata canlıda oluşmuşsa kol lotuyla durduğu kadar sayar, eksiği yazılır', async () => {
      const { e, kollar: [kol] } = await kur([4]);
      await gitti(e, 1);
      await gitti(e, 1, { emir: kol! });
      await usteYaz(e, kol!);
      await kolSayar(kol!, 4);
      assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[-1], [2], [-1, 1]]);
    });
    test('iki kol: üst kendininkini götürür, kollar kendi parçalarını sayar', async () => {
      const { e, kollar } = await kur([2, 2]);
      await gitti(e, 1);
      await gitmez(e, 1);
      for (const kol of kollar) await kolSayar(kol, 2);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('ikinci kol taşımadan sonra ayrılırsa kendi payını kaynakta kalandan alır', async () => {
      const { e, kollar: [bir] } = await kur([2]);
      await gitti(e, 1);
      const iki = await kolAyir(e.id, 2);
      await gitmez(e, 1);
      await kolSayar(bir!, 2);
      await kolSayar(iki, 2);
      assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
    });
    test('kol kendi parçasını taşır, üst kendininkini; sonra ikisi de fazlasını alamaz', async () => {
      const { e, kollar: [kol] } = await kur([4]);
      await gitti(e, 4, { emir: kol! });
      await gitti(e, 1);
      await gitmez(e, 1);
      assert.deepEqual(await satirlar(yer.kalite.konum), [5]);
    });
    test('son parçayı aynı anda iki kez isteyenin biri geçer', async () => {
      const { e } = await kur([4]);
      assert.deepEqual((await Promise.all([yolla(e, 1), yolla(e, 1)])).map((c) => c.durum).sort(), [200, 400]);
    });
    test('aynı satırda başka işin parçası üst iş adıyla gitmez', async () => {
      const { e } = await kur([4]);
      await gitti(e, 1);
      const diger = await emirAc(3, { ist: e.ist, parti: e.parti });
      await op10(diger, 3);
      await gitti(diger, 3, { kaynak: e.ist, hedef: yer.freze });
      await gitmez(e, 1);
      await gitti(diger, 3);
    });
    test('parça başına 1,6666 kg', async () => {
      const { e, kollar: [kol] } = await kur([4], '1.6666');
      await gitti(e, 1.666);
      await gitmez(e, 1.666);
      await kolSayar(kol!, 4);
      assert.deepEqual(await lotsuz(), []);
    });
  } else {
    // 5230: işi olmayan parça, aynı lottan `yeri`ne getirilir.
    const sahipsizGetir = async (e: Emir, adet: number, yeri = yer.freze): Promise<Emir> => {
      const diger = await emirAc(adet, { ist: e.ist, parti: e.parti });
      await op10(diger, adet);
      await gitti(diger, adet, { kaynak: e.ist, hedef: yeri });
      assert.equal((await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: diger.id, miktar: String(adet), neden: 'Deneme' })).durum, 200);
      return diger;
    };
    const ayir = (emir: number, adet: number): Promise<Cevap> => istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: emir, miktar: String(adet) });
    const kaciGider = async (e: Emir, kaynak = yer.freze): Promise<number> => {
      for (let i = 0; ; i += 1) {
        const c = await yolla(e, 1, { kaynak });
        if (c.durum !== 200) return i;
        await alindi(c.govde.teslim!, 1);
      }
    };
    const kolSayinca = async (kol: number, adet: number): Promise<void> => { await kolSayar(kol, adet); assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]); };
    if (bolum === 'orta') {
      for (const [ad, once, sahipsiz, gider] of [['kendi parçası gittikten sonra gelince', 1, 2, 2], ['kendi parçası gitmeden gelince', 0, 2, 3], ['kendisininkinden çoksa', 1, 6, 6]] as const) {
        test(`sahipsiz parça ${ad} üst o kadarını götürür, kolunkini götüremez`, async () => {
          const { e, kollar: [kol] } = await kur([4]);
          if (once > 0) await gitti(e, once);
          await sahipsizGetir(e, sahipsiz);
          assert.equal(await kaciGider(e), gider);
          assert.deepEqual(await listesi(yer.freze), [[kol, 4]]);
          await kolSayinca(kol!, 4);
        });
      }
      test('sahipsiz parça yoldayken de bir kez sayılır', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        const yoldaki = [await yolla(e, 1), await yolla(e, 1)];
        assert.deepEqual(yoldaki.map((c) => c.durum), [200, 200]);
        await gitmez(e, 1);
        for (const c of yoldaki) await alindi(c.govde.teslim!, 1);
        await gitmez(e, 1);
        await kolSayinca(kol!, 4);
      });
      test('fazladan götürdüğünü geri getirince yine o kadarını götürür; gittiği yerde sahipsizdir', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        await gitti(e, 2);
        assert.deepEqual(await listesi(yer.kalite), [[e.id, 1], [null, 2]]);
        await gitti(e, 2, { emir: null, kaynak: yer.kalite, hedef: yer.freze });
        assert.equal(await kaciGider(e), 2);
        await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze });
        assert.equal(await kaciGider(e), 1);
        const alan = await emirAc(2, { ist: e.ist, parti: e.parti });
        assert.equal((await ayir(alan.id, 2)).durum, 200);
        assert.deepEqual([await listesi(yer.freze), await listesi(yer.kalite)], [[[kol, 4]], [[e.id, 1], [alan.id, 2]]]);
        await gitmez(e, 1);
        await kolSayinca(kol!, 4);
      });
      test('sahipsiz parça üst götürmeden başka işe ayrılırsa üst onu alamaz', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        const alan = await emirAc(2, { ist: e.ist, parti: e.parti });
        assert.equal((await ayir(alan.id, 2)).durum, 200);
        await gitmez(e, 1);
        await gitti(alan, 2);
        await kolSayinca(kol!, 4);
      });
      test('iki kolun da payı durur; biri önce, öteki parça parça sayar', async () => {
        const { e, kollar: [bir, iki] } = await kur([2, 2]);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        await gitti(e, 1);
        await kolSayar(bir!, 2);
        assert.equal(await kaciGider(e), 1);
        await kolSayar(iki!, 1);
        await gitmez(e, 1);
        await say(iki!, 1);
        assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
      });
      test('satırda hem başka işin hem sahipsiz parça varken üst yalnız sahipsizi alır', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        const diger = await emirAc(3, { ist: e.ist, parti: e.parti });
        await op10(diger, 3);
        await gitti(diger, 3, { kaynak: e.ist, hedef: yer.freze });
        await sahipsizGetir(e, 2);
        assert.equal(await kaciGider(e), 2);
        await gitti(diger, 3);
        await kolSayinca(kol!, 4);
      });
      for (const ne of ['başka lottaki sahipsiz', 'üstün hiç uğramadığı yerdeki sahipsiz', 'aynı satırdaki başka işin'] as const) {
        test(`hata canlıda oluşmuşsa kolun eksiği ${ne} parçayla tamamlanmaz`, async () => {
          const { e, kollar: [kol] } = await kur([4]);
          await gitti(e, 1);
          await gitti(e, 1, { emir: kol! });
          await usteYaz(e, kol!);
          let oteki: [number | null, number][] = [];
          if (ne === 'aynı satırdaki başka işin') {
            const diger = await emirAc(3, { ist: e.ist, parti: e.parti });
            await op10(diger, 3);
            await gitti(diger, 3, { kaynak: e.ist, hedef: yer.freze });
            oteki = [[diger.id, 3]];
          } else if (ne === 'başka lottaki sahipsiz') {
            await sahipsizGetir(await emirAc(1), 2);
            oteki = [[null, 2]];
          } else await sahipsizGetir(e, 2, yer.depo);
          assert.deepEqual([await listesi(yer.freze), await listesi(yer.kalite)], [[[kol, 3], ...oteki], [[e.id, 1], [kol, 1]]]);
        });
      }
      for (const sahipsiz of [0, 2]) {
        test(`başka işin lotsuz eksisi varken üst yalnız kendininkini ve ${String(sahipsiz)} sahipsizi götürür`, async () => {
          const diger = await emirAc(3);
          await op10(diger, 3);
          await kolSayar(diger.id, 3);
          await bitir(diger.id);
          const { e, kollar: [kol] } = await kur([4]);
          if (sahipsiz > 0) await sahipsizGetir(e, sahipsiz);
          assert.equal(await kaciGider(e), 1 + sahipsiz);
          await kolSayar(kol!, 4);
          assert.deepEqual(await satirlar(yer.freze.konum), [-3]);
        });
      }
    } else {
      test('kolun şartlı parçası varken üst depoya bıraktığının hepsini geri alır', async () => {
        const { e, kollar: [kol] } = await kur([2]);
        await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 1000n, uretimEmriId: kol!, aciklama: 'ORN' }));
        await gitti(e, 3, { hedef: yer.depo });
        await gitti(e, 3, { kaynak: yer.depo, hedef: yer.freze });
        await gitti(e, 3);
        await gitmez(e, 1);
      });
      test('başka işin ayrılanının bir kısmı kaldırılmışsa üst yalnız o kısmı alır', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        const diger = await emirAc(5, { ist: e.ist, parti: e.parti });
        await op10(diger, 5);
        await gitti(diger, 5, { kaynak: e.ist, hedef: yer.freze });
        assert.equal((await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: diger.id, miktar: '2', neden: 'Deneme' })).durum, 200);
        assert.equal(await kaciGider(e), 2);
        await gitti(diger, 3);
        await kolSayinca(kol!, 4);
      });
      test('sahipsiz parça başka lottaysa kolun payı ona kaymaz', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        const diger = await emirAc(2);
        await op10(diger, 2);
        await gitti(diger, 2, { kaynak: diger.ist, hedef: yer.freze });
        assert.equal((await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: diger.id, miktar: '2', neden: 'Deneme' })).durum, 200);
        await gitmez(e, 1);
        assert.deepEqual(await listesi(yer.freze), [[kol, 4], [null, 2]]);
      });
      test('sahipsiz parça şartlıysa ya da redse üst kolun serbest parçasını onun yerine götüremez', async () => {
        for (const hedef of ['sartli', 'red'] as const) {
          await hazirla();
          const { e, kollar: [kol] } = await kur([4]);
          await gitti(e, 1);
          await sahipsizGetir(e, 2);
          await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar: 2000n, uretimEmriId: null, aciklama: 'ORN' }));
          await gitmez(e, 1);
          await kolSayar(kol!, 4);
          assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[2], []], hedef);
        }
      });
      test('kolun adımı başka istasyona alınmışken de parçası durduğu yerde onundur', async () => {
        const { e } = await kur([]);
        const ucuncu = (await emirAc(1)).ist;
        const kol = await kolAyir(e.id, 4, 30, 2, ucuncu);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        assert.equal(await kaciGider(e), 2);
        await gitti(e, 4, { emir: kol, hedef: ucuncu });
        await kolSayinca(kol, 4);
        assert.deepEqual(await satirlar(ucuncu.konum), []);
      });
      test('kol iptal edilince parçası üste döner, üst onu da götürür', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1);
        await sahipsizGetir(e, 2);
        assert.equal(await kaciGider(e), 2);
        assert.equal((await istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await surumu(kol!) })).durum, 200);
        assert.equal(await kaciGider(e), 4);
      });
      test('sahipsiz parça bölünmeden önce de oradaysa sınır aynıdır', async () => {
        const { e } = await kur([]);
        await sahipsizGetir(e, 2);
        await gitti(e, 1);
        const kol = await kolAyir(e.id, 4);
        assert.equal(await kaciGider(e), 2);
        await kolSayinca(kol, 4);
      });
      test('sahipsizle birlikte depodayken de kolunki durur', async () => {
        const { e, kollar: [kol] } = await kur([4]);
        await gitti(e, 1, { hedef: yer.depo });
        await gitti(e, 4, { emir: kol!, hedef: yer.depo });
        await gitti(e, 1, { kaynak: yer.depo });
        await sahipsizGetir(e, 2, yer.depo);
        assert.equal(await kaciGider(e, yer.depo), 2);
        await gitti(e, 4, { emir: kol!, kaynak: yer.depo, hedef: yer.freze });
        await kolSayinca(kol!, 4);
      });
      test('sahipsiz parçayla, parça başına 1,6666 kg', async () => {
        const { e, kollar: [kol] } = await kur([4], '1.6666');
        await gitti(e, 1.666);
        const diger = await emirAc(2, { ist: e.ist, parti: e.parti, birim: '1.6666' });
        await op10(diger, 2);
        await gitti(diger, 3.333, { kaynak: e.ist, hedef: yer.freze });
        assert.equal((await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: diger.id, miktar: '3.333', neden: 'Deneme' })).durum, 200);
        await gitti(e, 3.332);
        await gitmez(e, 1.666);
        await kolSayar(kol!, 4);
        assert.deepEqual(await lotsuz(), []);
      });
    }
  }
});
