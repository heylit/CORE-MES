import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { emirDurumlari } from '../uretim-emirleri/disari.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

// 5219: onayla fazla giden parçanın eksisi, üst iş bitince onun artan lotlu parçasıyla kapanır. Veriler uydurmadır.
for (const bolum of ['ilk', 'son'] as const) describe(`stok: biten işin artanı ailenin onaylı eksisini kapatır (gerçek PostgreSQL), ${bolum} yarı`, { timeout: 300_000 }, () => {
  const s = kararEksisiOrtami(`stok_biten_artan_${bolum}`);
  const { yer, alindi, basla, bitir, denge, dondu, emirAc, fasonFirma, girisKarari, gonder, isEmriNo, istek, kismiFason, o, olur, op10, say, surumu, statu, yeniFreze } = s;
  beforeEach(yeniFreze);
  type Emir = Awaited<ReturnType<typeof emirAc>>;
  const durumu = async (id: number) => (await emirDurumlari(o().vt, [id])).get(id);
  // [konum: önceki istasyon, freze, firma ya da dönüş; hâl; lotlu mu; kalite; miktar]
  const satirlar = async (e: Emir): Promise<[string, number, string, string, number][]> => (await o().vt.sorgu<{ y: string; op: number; l: boolean; q: string; m: number }>(
    `SELECT CASE WHEN b.konum_id = $2 THEN 'onceki' WHEN b.konum_id = $3 THEN 'freze' WHEN k.firma_id IS NOT NULL THEN 'firma' ELSE k.tur END AS y,
            CASE b.statu_id WHEN $4::int THEN 10 WHEN $5::int THEN 20 ELSE 30 END AS op, b.parti_id IS NOT NULL AS l, b.kalite_durumu AS q, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND b.statu_id IS NOT NULL GROUP BY 1, 2, 3, 4 ORDER BY 2, 1, 3 DESC, 4`,
    [yer.hm, e.ist.konum, yer.freze.konum, statu.get(10), statu.get(20)])).map((r) => [r.y, r.op, r.l ? 'lot' : 'lotsuz', r.q, r.m]);
  // OP 10 hâlinin serbest satırları: [yer, lotlu mu, miktar].
  const op10Hali = async (e: Emir): Promise<[string, string, number][]> => (await satirlar(e)).filter((x) => x[1] === 10 && x[3] === 'serbest').map((x) => [x[0], x[2], x[4]]);
  const gidis = async (kol: number, adet: number) => {
    const g = await olur(istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(await isEmriNo(kol, 20))}/fason-gidis`, { adet, engelOnayi: true }));
    assert.equal(g.tasinamayan, 0);
  };
  const gidisDuzelt = async (kol: number, dogruAdet: number) => {
    const ie = await isEmriNo(kol, 20);
    const h = await s.ekle("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [ie]);
    return istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(ie)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
  };
  const bitisiGeriAl = async (id: number, op: number): Promise<void> => {
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(await isEmriNo(id, op))}/bitisi-geri-al`));
  };
  // Parçası frezede duran iş; OP 20'nin `kol` adedi fasona ayrılır, OP 30'da ana işe katılır.
  const kur = async (adet = 10, g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => {
    const e = await emirAc(adet, g);
    await op10(e, adet);
    const miktar = Number((adet * Number(g.birim ?? '1')).toFixed(3));
    await alindi(await gonder(e, miktar), miktar);
    return e;
  };
  const kolAc = async (e: Emir, adet: number): Promise<number> => kismiFason(e.id, adet, await fasonFirma(), false);
  const adimiYap = async (id: number, adet: number): Promise<void> => { await basla(id); await say(id, adet); await bitir(id); };
  const kolDondu = async (kol: number, adet: number): Promise<void> => { await dondu(kol, adet); await girisKarari(kol, { serbest: adet }); };
  // Kol 4 gönderir, 4'ü döner, onayla 5 daha gider: 1'i kolun kendi parçası, 4'ü eksidir.
  const fazlaGonder = async (kol: number): Promise<void> => { await gidis(kol, 4); await dondu(kol, 4); await gidis(kol, 5); await dondu(kol, 5); await girisKarari(kol, { serbest: 9 }); };
  // İş partilere dağıtılır: ilki frezede, ikincisinin OP 20'si fasonda yapılır.
  const dagit = async (e: Emir, adetler: [number, number]): Promise<[number, number]> => {
    const [p1, p2] = (await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: adetler.map((adet) => ({ adet })) }))).altEmirIdleri as [number, number];
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND op_no = 20', [p2, await fasonFirma()]);
    return [p1, p2];
  };
  const ARTI_EKSI = [['freze', 'lot', 4], ['onceki', 'lotsuz', -4]];

  if (bolum === 'ilk') {
    test('kabul 1, 3: iş açıkken artı ile eksi durur, iş bitince kapanır; toplam ve Logo fişleri değişmez, dönen parça lotuna kavuşur', async () => {
      const e = await kur();
      const kol = await kolAc(e, 5);
      await fazlaGonder(kol);
      assert.deepEqual(await op10Hali(e), [['freze', 'lot', 5], ['onceki', 'lotsuz', -4]]);
      await adimiYap(e.id, 1);
      assert.deepEqual([await durumu(e.id), await op10Hali(e)], ['planli', ARTI_EKSI], 'adım bitti, iş bitmedi');
      await basla(e.id);
      await say(e.id, 10);
      const once = await denge();
      assert.deepEqual(await op10Hali(e), ARTI_EKSI);
      await bitir(e.id);
      assert.equal(await durumu(e.id), 'bitti');
      assert.deepEqual(await op10Hali(e), []);
      const sonra = await denge();
      assert.deepEqual([sonra.toplam, sonra.fis, sonra.ayrilan], [once.toplam, once.fis, null]);
      assert.deepEqual((await satirlar(e)).filter((x) => x[0] === 'kabul'), [['kabul', 20, 'lot', 'serbest', 9]]);
    });
    test('kabul 4: iş parçasının hepsini kullanıp bitince eksi kalır, başka işin parçasıyla kapanmaz', async () => {
      const e = await kur();
      const oteki = await emirAc(5, { ist: e.ist, parti: e.parti });
      await op10(oteki, 5);
      await alindi(await gonder(oteki, 5), 5);
      const kol = await kolAc(e, 5);
      await fazlaGonder(kol);
      await adimiYap(e.id, 5);
      await adimiYap(e.id, 14);
      assert.equal(await durumu(e.id), 'bitti');
      assert.deepEqual(await op10Hali(e), [['freze', 'lot', 5], ['onceki', 'lotsuz', -4]]);
      await denge();
    });
    test('kabul 4: aynı lotta başka işin ayrılanı kaldırılmış parçası da durur; yalnız biten işin artanı kapatır', async () => {
      const e = await kur();
      const oteki = await emirAc(5, { ist: e.ist, parti: e.parti });
      await op10(oteki, 5);
      await alindi(await gonder(oteki, 5), 5);
      await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: oteki.id, miktar: '5', neden: 'Deneme' }));
      await fazlaGonder(await kolAc(e, 5));
      await adimiYap(e.id, 4);
      await adimiYap(e.id, 13);
      assert.deepEqual([await durumu(e.id), await op10Hali(e)], ['bitti', [['freze', 'lot', 5], ['onceki', 'lotsuz', -3]]]);
      await denge();
    });
    test('kabul 5: artan bir kısmına yeterse o kadarı kapanır', async () => {
      const e = await kur();
      await fazlaGonder(await kolAc(e, 5));
      await adimiYap(e.id, 3);
      await adimiYap(e.id, 12);
      assert.deepEqual([await durumu(e.id), await op10Hali(e)], ['bitti', [['onceki', 'lotsuz', -2]]]);
      await denge();
    });
    test('kabul 5: iki kolun eksisi artandan fazlasını kapatmaz', async () => {
      const c = await kur(12);
      const [k1, k2] = [await kolAc(c, 3), await kolAc(c, 3)];
      for (const k of [k1, k2]) { await gidis(k, 6); await kolDondu(k, 6); }
      assert.deepEqual(await op10Hali(c), [['freze', 'lot', 6], ['onceki', 'lotsuz', -6]]);
      await adimiYap(c.id, 2);
      await adimiYap(c.id, 14);
      assert.deepEqual([await durumu(c.id), await op10Hali(c)], ['bitti', [['onceki', 'lotsuz', -2]]]);
      await denge();
    });
    test('kabul 6: bitiş geri alınınca kapanan eksi geri açılmaz, yeniden bitince ikinci kez kapanmaz', async () => {
      const e = await kur();
      await fazlaGonder(await kolAc(e, 5));
      await adimiYap(e.id, 3);
      await adimiYap(e.id, 8);
      const once = [await satirlar(e), (await denge()).toplam];
      await bitisiGeriAl(e.id, 30);
      assert.deepEqual([await durumu(e.id) === 'bitti', await satirlar(e)], [false, once[0]]);
      assert.equal((await denge()).ayrilan, `${String(e.id)}:${String(statu.get(20))}:4.000`, 'kapanışta harcanan parça işe geri ayrılmaz');
      await bitir(e.id).catch(async () => { await basla(e.id); await bitir(e.id); });
      assert.deepEqual([await satirlar(e), (await denge()).toplam], once);
    });
    test('kabul 7, 8: kol fasondayken iş biterse eksi parça dönünce kapanır; gidiş azaltılınca parça iki kez dönmez', async () => {
      const e = await kur();
      const [p1, p2] = await dagit(e, [5, 5]);
      await gidis(p2, 9);
      await adimiYap(p1, 1);
      await adimiYap(p1, 1);
      assert.deepEqual([await durumu(p1), await op10Hali(e)], ['bitti', [['firma', 'lot', 5], ['firma', 'lotsuz', 4], ...ARTI_EKSI]]);
      await kolDondu(p2, 7);
      assert.deepEqual(await op10Hali(e), [['firma', 'lotsuz', 2], ['freze', 'lot', 2], ['onceki', 'lotsuz', -2]], 'dönen kadarı kapandı');
      assert.equal((await gidisDuzelt(p2, 7)).durum, 200);
      assert.deepEqual(await satirlar(e), [['freze', 10, 'lot', 'serbest', 2], ['kabul', 20, 'lot', 'serbest', 7]]);
      await denge();
    });
  } else {
    test('kabul 9: artan yolda, şartlı ya da karar bekliyorsa veya başka işe ayrıldıysa eksi onunla kapanmaz', async () => {
      for (const ne of ['yolda', 'sartli', 'karar_bekliyor', 'ayrili'] as const) {
        await yeniFreze();
        const e = await kur();
        const [p1, p2] = await dagit(e, [5, 5]);
        await gidis(p2, 9);
        await adimiYap(p1, 1);
        await adimiYap(p1, 1);
        if (ne === 'yolda') await gonder({ ...e, ist: yer.freze }, 4, { hedef: { istasyonId: yer.kalite.id } });
        else if (ne === 'ayrili') {
          const oteki = await emirAc(4, { ist: e.ist, parti: e.parti });
          await olur(istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: oteki.id, miktar: '4' }));
        } else await s.tx((db) => kaliteDegistir(db, s.kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: ne, miktar: 4000n, uretimEmriId: null, aciklama: 'ORN' }));
        const once = await op10Hali(e);
        await kolDondu(p2, 9);
        assert.deepEqual((await op10Hali(e)).filter((x) => x[0] !== 'firma'), once.filter((x) => x[0] !== 'firma'), ne);
        assert.equal((await op10Hali(e)).some((x) => x[0] === 'onceki' && x[2] === -4), true, ne);
      }
    });
    test('kabul 10: dönüş kararı ile işin bitişi aynı anda; eksi bir kez kapanır, kilitlenme olmaz', async () => {
      for (let n = 0; n < 4; n += 1) {
        await yeniFreze();
        const e = await kur();
        const [p1, p2] = await dagit(e, [5, 5]);
        await gidis(p2, 9);
        await dondu(p2, 7);
        await adimiYap(p1, 1);
        await basla(p1);
        await say(p1, 1);
        const [, , d] = await Promise.all([bitir(p1), girisKarari(p2, { serbest: 7 }), gidisDuzelt(p2, 7)]);
        assert.equal(d.durum, 200, JSON.stringify(d.govde));
        // Kilit beklemesi kısadır: eksi o anda kapanamadıysa son partinin bitişinde kapanır.
        await adimiYap(p2, 7);
        assert.deepEqual([await durumu(p2), await op10Hali(e)], ['bitti', [['freze', 'lot', 2]]]);
        await denge();
      }
    });
    test('kabul 11: parça başına kesirli kiloda da artı ile eksi birlikte kapanır', async () => {
      const e = await kur(9, { birim: '0.3333' });
      const kol = await kolAc(e, 5);
      await gidis(kol, 7);
      await kolDondu(kol, 7);
      assert.deepEqual(await op10Hali(e), [['freze', 'lot', 1.333], ['onceki', 'lotsuz', -0.667]]);
      await adimiYap(e.id, 1);
      await adimiYap(e.id, 8);
      assert.deepEqual([await durumu(e.id), await op10Hali(e)], ['bitti', [['freze', 'lot', 0.332]]]);
      await denge();
    });
    for (const [durum, kalan] of [['iki parçası başka işe ayrılıysa yalnız kalanı', -2], ['başka işin ayrılanı kendi parçasından karşılanıyorsa hepsini', 0], ['depoya alınmışsa hiçbirini', -4]] as const) {
      test(`artan, ${durum} kapatır`, async () => {
        const e = await kur();
        const [p1, p2] = await dagit(e, [5, 5]);
        await gidis(p2, 9);
        await adimiYap(p1, 1);
        await adimiYap(p1, 1);
        if (kalan === -2) {
          const oteki = await emirAc(4, { ist: e.ist, parti: e.parti });
          await olur(istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: oteki.id, miktar: '2' }));
        } else if (kalan === 0) await op10(await emirAc(4, { ist: e.ist }), 4);
        else await o().sahip.sorgu("UPDATE stok_konum SET tur = 'depo_zemini', istasyon_id = NULL WHERE id = $1", [yer.freze.konum]);
        await kolDondu(p2, 9);
        assert.equal((await op10Hali(e)).reduce((t, x) => t + Math.min(x[2], 0), 0), kalan);
        await denge();
      });
    }
    test('ters sıra: iş bittikten sonra kolun fazlası işin artanından gider, eksi yazılmaz', async () => {
      const e = await kur();
      const [p1, p2] = await dagit(e, [5, 5]);
      await gidis(p2, 4);
      await adimiYap(p1, 1);
      await gidis(p2, 1);
      await adimiYap(p1, 1);
      await gidis(p2, 6);
      assert.deepEqual(await op10Hali(e), [['firma', 'lot', 9], ['firma', 'lotsuz', 2], ['onceki', 'lotsuz', -2]]);
      // Son gidiş geri alınınca önce eksi kapanır, artan parça geri gelir.
      assert.equal((await gidisDuzelt(p2, 0)).durum, 200);
      assert.deepEqual(await op10Hali(e), [['firma', 'lot', 5], ['onceki', 'lot', 4]]);
      await denge();
    });
    test('ters sıra: artan önceki istasyondan hiç alınmamışken de fazla ondan gider', async () => {
      const e = await emirAc(10);
      await op10(e, 10);
      const [p1, p2] = await dagit(e, [5, 5]);
      await gidis(p2, 5);
      await alindi(await gonder({ ...e, id: p1 }, 1), 1);
      await adimiYap(p1, 1);
      await adimiYap(p1, 1);
      assert.deepEqual((await op10Hali(e)).filter((x) => x[0] !== 'firma'), [['onceki', 'lot', 4]]);
      await gidis(p2, 6);
      assert.deepEqual((await op10Hali(e)).filter((x) => x[0] !== 'firma'), [['onceki', 'lotsuz', -2]]);
      await denge();
    });
    test('ters sırada aynı lottaki başka işin parçası durur: fazlanın artanı aşan kısmı eksidir', async () => {
      for (const fazla of [4, 5, 6]) for (const kaldir of [false, true]) {
        await yeniFreze();
        const e = await kur();
        const oteki = await emirAc(5, { ist: e.ist, parti: e.parti });
        await op10(oteki, 5);
        await alindi(await gonder(oteki, 5), 5);
        if (kaldir) await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: oteki.id, miktar: '5', neden: 'Deneme' }));
        const [p1, p2] = await dagit(e, [5, 5]);
        await gidis(p2, 4);
        await adimiYap(p1, 1);
        await gidis(p2, 1);
        await adimiYap(p1, 1);
        await gidis(p2, fazla);
        const eksi = fazla === 4 ? [] : [['onceki', 'lotsuz', 4 - fazla]];
        const ad = `fazla ${String(fazla)}, ayrılanı ${kaldir ? 'yok' : 'var'}`;
        assert.deepEqual((await op10Hali(e)).filter((x) => x[0] !== 'firma'), [['freze', 'lot', 5], ...eksi], ad);
        await basla(oteki.id);
        await say(oteki.id, 5);
        assert.deepEqual((await op10Hali(e)).filter((x) => x[0] !== 'firma'), eksi, ad);
        await denge();
      }
    });
  }
});
