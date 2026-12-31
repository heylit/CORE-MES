// 5383: kapanan uygunsuzluğun bıraktığı kırmızı parça uygunsuzluktan önceki hâline döner; uygunsuzluk sürerken verilen karar parçaya işlenir; başka
// kararla kırmızı olan kendi adedi kadar kırmızı kalır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UygulamaHatasi } from '#cekirdek/hata.ts';
import { fasonGkkSatirlari, karantinaSahibiCozucusu, partiKaliteDurumuYap } from '../stok/disari.ts';
import { emirArsiveAl, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import * as servis from './servis.ts';
import { type OrnEmir, TAMIR, uygunsuzlukOrtami } from './uygunsuzluk-ortak.test.ts';

describe('Uygunsuzluk kapanınca parça önceki hâline döner', { timeout: 300_000 }, () => {
  const { ac, bekleyenEmir, denk, durumu, fire, geriAl, kapanisi, kapat, karar, kisiler, konumAc, liste, lotlari, o, parti, satirlar, say, sayac, sorulan, stok, tamir, tasi, tx, yazilanlar } = uygunsuzlukOrtami('km_onceki_hal');
  const onerilen = async (kimlik: string): Promise<(string | undefined)[]> => (await liste(kimlik)).map((p) => p.onerilen);
  const enCok = async (kimlik: string): Promise<number[]> => (await liste(kimlik)).map((p) => Number(p.redMiktar));
  const notlar = async (kimlik: string): Promise<string[]> => (await liste(kimlik)).flatMap((p) => p.notlar ?? []);

  // D1: sonra gelen karar parçayı bulur; açılış ve kapanış arada hiç olmamış gibidir.
  for (const [ne, kalite] of [['ret', 'red'], ['onay', 'serbest']] as const) {
    test(`T1 kararını bekleyen 3 parça kapanışta yeniden bekler, sonraki ${ne} 3'ünü ${kalite} yapar`, async () => {
      const e = await bekleyenEmir(3), k = `orn-t1-${ne}`;
      await ac(k, e);
      assert.deepEqual(await stok(e), { red: 3 });
      assert.deepEqual([await enCok(k), await notlar(k)], [[3], ['3 adet ilk parça kararını bekliyordu, yeniden bekler.']]);
      assert.match(await tamir(k), /3 adet ilk parça kararını yeniden bekliyor\./);
      assert.deepEqual([await stok(e), await sayac(e)], [{ karar_bekliyor: 3 }, [0, 3, 0]]);
      assert.equal((await karar(e, ne)).adet, 3);
      assert.deepEqual([await stok(e), await sayac(e)], [{ [kalite]: 3 }, ne === 'ret' ? [0, 0, 3] : [3, 0, 0]]);
      await denk(e);
    });
  }

  test('T1 etkilenen 1: kapanışta 3 bekleyen; uygunsuzluk açıkken ret üçünü de kırmızı yapar', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t1c', e, 1);
    assert.deepEqual(await stok(e), { karar_bekliyor: 2, red: 1 });
    await tamir('orn-t1c');
    assert.deepEqual(await stok(e), { karar_bekliyor: 3 });
    await karar(e, 'ret');
    assert.deepEqual(await stok(e), { red: 3 });
    const f = await bekleyenEmir(3);
    await ac('orn-t1d', f, 1);
    assert.equal((await karar(f, 'ret')).adet, 3);
    assert.deepEqual([await stok(f), await enCok('orn-t1d')], [{ red: 3 }, []]);
    assert.match(await tamir('orn-t1d'), /3 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual(await stok(f), { red: 3 });
    await denk(f);
  });

  test('T2 uygunsuzluk açıkken ret: parça kapanışta bırakılmaz, kaç adedin neden kaldığı söylenir', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t2a', e);
    const c = await karar(e, 'ret');
    assert.equal(c.adet, 3);
    assert.match(c.uyari ?? '', /uygunsuzluk/);
    assert.deepEqual([await stok(e), await enCok('orn-t2a')], [{ red: 3 }, []]);
    assert.match(await tamir('orn-t2a'), /3 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual([await stok(e), await sayac(e)], [{ red: 3 }, [0, 0, 3]]);
    await denk(e);
  });

  test('T2 uygunsuzluk açıkken onay: parça kapanışa kadar kırmızı kalır, kapanınca serbest olur', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t2b', e);
    const c = await karar(e, 'onay');
    assert.match(c.uyari ?? '', /3 adet .*uygunsuzluk/);
    assert.deepEqual([await stok(e), await enCok('orn-t2b'), await notlar('orn-t2b')], [{ red: 3 }, [3], []]);
    assert.equal(await tamir('orn-t2b'), '');
    assert.deepEqual(await stok(e), { serbest: 3 });
    await denk(e);
  });

  const karisik = async (k: string): Promise<OrnEmir> => { const e = await bekleyenEmir(2, 5); await ac(k, e); assert.deepEqual(await stok(e), { red: 7 }); return e; };
  test('T2 5 sağlam ve 2 bekleyen birlikte alınmış, açıkken ret: en çok 5 bırakılır', async () => {
    const e = await karisik('orn-t2c');
    await karar(e, 'ret');
    assert.deepEqual([await enCok('orn-t2c'), await notlar('orn-t2c')], [[5], ['2 adet ilk parçada reddedildi, kırmızı kalır.']]);
    assert.match(await tamir('orn-t2c'), /2 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual(await stok(e), { red: 2, serbest: 5 });
    await denk(e);
  });
  test('T2 aynısı karar verilmeden: 7 yazılınca 5 serbest ve 2 bekleyen, 5 yazılınca 5 serbest ve kalan 2 kırmızı', async () => {
    const e = await karisik('orn-t2d');
    assert.equal(Number((await enCok('orn-t2d'))[0]), 7);
    await tamir('orn-t2d');
    assert.deepEqual(await stok(e), { karar_bekliyor: 2, serbest: 5 });
    const f = await karisik('orn-t2e');
    await tamir('orn-t2e', 5);
    assert.deepEqual(await stok(f), { red: 2, serbest: 5 });
    await denk(f);
  });
  test('T2 bırakılmayan 2 bekleyene sonradan karar: ret alan sonraki uygunsuzlukta da bırakılmaz, onay alan bırakılır', async () => {
    const e = await karisik('orn-t2f');
    await tamir('orn-t2f', 5);
    assert.equal((await karar(e, 'ret')).adet, 2);
    assert.deepEqual(await stok(e), { red: 2, serbest: 5 });
    await ac('orn-t2f2', e);
    assert.deepEqual([await stok(e), await enCok('orn-t2f2')], [{ red: 7 }, [5]]);
    await tamir('orn-t2f2');
    assert.deepEqual(await stok(e), { red: 2, serbest: 5 });
    const f = await karisik('orn-t2g');
    await tamir('orn-t2g', 5);
    assert.match((await karar(f, 'onay')).uyari ?? '', /2 adet .*uygunsuzluk/);
    assert.deepEqual(await stok(f), { red: 2, serbest: 5 });
    await ac('orn-t2g2', f);
    assert.deepEqual(await enCok('orn-t2g2'), [7]);
    await tamir('orn-t2g2');
    assert.deepEqual(await stok(f), { serbest: 7 });
    await denk(f);
  });

  test('T3 önce ret, sonra uygunsuzluk: 2 kırmızı kalır, sağlam 5 bırakılır (D5)', async () => {
    const e = await bekleyenEmir(2, 5);
    await karar(e, 'ret');
    await ac('orn-t3a', e);
    assert.deepEqual([await stok(e), await enCok('orn-t3a')], [{ red: 7 }, [5]]);
    assert.match(await tamir('orn-t3a'), /^Lot LT-\d+: 2 adet ilk parçada reddedildi, kırmızı kaldı\.$/);
    assert.deepEqual(await stok(e), { red: 2, serbest: 5 });
    await denk(e);
  });
  test('T3 3 adedi "Hurda" ile kapanmış uygunsuzluk: kalan 5 bırakılır, 3 kırmızı kalır (D6)', async () => {
    const e = await bekleyenEmir(0, 8);
    await ac('orn-t3b', e, 3);
    await kapat('orn-t3b', 'Hurda');
    await ac('orn-t3c', e);
    assert.deepEqual([await stok(e), await enCok('orn-t3c'), await notlar('orn-t3c')], [{ red: 8 }, [5], ['3 adet orn-t3b (Hurda) ile ayrılmış, kırmızı kalır.']]);
    assert.match(await tamir('orn-t3c'), /3 adet orn-t3b \(Hurda\) ile ayrılmış, kırmızı kaldı\./);
    assert.deepEqual(await stok(e), { red: 3, serbest: 5 });
    await denk(e);
  });

  test('T4 uygunsuzluk açıkken sayım 5 yerine 3: 3 bırakılır (D7); bekleyen 3 yerine 1: 1 bekler', async () => {
    const e = await bekleyenEmir(0, 5);
    await ac('orn-t4a', e);
    await say(e, -2);
    assert.deepEqual([await stok(e), await enCok('orn-t4a')], [{ red: 3 }, [3]]);
    assert.equal(await tamir('orn-t4a'), '');
    assert.deepEqual(await stok(e), { serbest: 3 });
    const f = await bekleyenEmir(3);
    await ac('orn-t4b', f);
    await say(f, -2);
    await tamir('orn-t4b');
    assert.deepEqual([await stok(f), await sayac(f)], [{ karar_bekliyor: 1 }, [0, 1, 0]]);
    await denk(f);
  });
  test('T4 bekleyen 3 parçanın sayımı bütünüyle geri alınır: kapanıştan önce ve sonra stok boşalır (D12)', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t4c', e);
    await say(e, -3);
    assert.deepEqual([await stok(e), await enCok('orn-t4c')], [{}, []]);
    assert.equal(await tamir('orn-t4c'), '');
    const f = await bekleyenEmir(3);
    await ac('orn-t4d', f);
    await tamir('orn-t4d');
    await say(f, -3);
    assert.deepEqual([await stok(f), await sayac(f)], [{}, [0, 0, 0]]);
    await denk(f);
  });

  // Bekleyenden düşen düzeltme, bırakılmayıp kırmızıda duran bekleyenden eksilir.
  for (const [ne, son] of [['ret', { red: 1, serbest: 5 }], ['onay', { serbest: 6 }]] as const) {
    test(`T4 bırakılmayan 2 bekleyenin sayımı 1 düzeltilir, sonra ${ne}: karar ve sonraki kapanış açık bekleyeni aşmaz (E6)`, async () => {
      const e = await karisik(`orn-t4e-${ne}`);
      await tamir(`orn-t4e-${ne}`, 5);
      await say(e, -1, true);
      assert.deepEqual([await stok(e), await sayac(e)], [{ red: 1, serbest: 5 }, [5, 1, 0]]);
      assert.equal((await karar(e, ne)).adet, 1);
      await ac(`orn-t4f-${ne}`, e);
      await tamir(`orn-t4f-${ne}`);
      assert.deepEqual(await stok(e), son);
      await denk(e);
    });
  }
  test('T4 aynı düzeltme kapanıştan önce: bekleyene yalnız açık bekleyen kadarı döner (E6)', async () => {
    const e = await karisik('orn-t4g');
    await tamir('orn-t4g', 5);
    await say(e, -1, true);
    await ac('orn-t4h', e);
    await tamir('orn-t4h');
    assert.deepEqual([await stok(e), await sayac(e)], [{ karar_bekliyor: 1, serbest: 5 }, [5, 1, 0]]);
    await denk(e);
  });

  test('T5 ret 2 ve uygunsuzluk 5, sonra 2 fire: en çok 5, hazır yazan 3; 6 kapanışı durdurur, 5 kabul edilir ve harekette izi kalır (D8)', async () => {
    const e = await bekleyenEmir(2, 5);
    await karar(e, 'ret');
    await ac('orn-t5a', e);
    await fire(e, 2);
    assert.deepEqual([await enCok('orn-t5a'), await onerilen('orn-t5a')], [[5], ['3']]);
    assert.match((await notlar('orn-t5a')).join(), /Lottan çıkan 2 adet kırmızının hangi karardan olduğu bilinmiyor/);
    const { mesaj, lotlar } = await sorulan(tamir('orn-t5a', 6));
    assert.match(mesaj, /bu arada değişti/);
    assert.deepEqual([lotlar.map((l) => l.redMiktar), await stok(e), await durumu('orn-t5a')], [['5'], { red: 5 }, 'Açık']);
    await tamir('orn-t5a', 5);
    assert.deepEqual(await stok(e), { serbest: 5 });
    const son = await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_hareketi WHERE parti_id = $1 ORDER BY id DESC LIMIT 1', [await parti(e)]);
    assert.match(son!.a, /MRB kararı.*çıkışı ayırt edilemeyen 2 adet dahil/);
    await denk(e);
  });
  test('T5 hazır yazan adetle kapanınca şüpheli 2 kırmızı kalır; fire geri alınınca reddedilen payı yerine döner (E7)', async () => {
    const e = await bekleyenEmir(2, 5);
    await karar(e, 'ret');
    await ac('orn-t5b', e);
    const cikis = await fire(e, 2);
    await geriAl(cikis);
    assert.deepEqual([await enCok('orn-t5b'), await onerilen('orn-t5b')], [[5], [undefined]]);
    await fire(e, 2);
    await tamir('orn-t5b', 'hazir');
    assert.deepEqual(await stok(e), { red: 2, serbest: 3 });
    await denk(e);
  });
  test('T5 "Hurda" ile kapanan 3 parça hurdaya çıkar: ötekinin 5 parçası bırakılabilir, hazır yazan 2', async () => {
    for (const once of ['hurda', 'tamir'] as const) {
      const e = await bekleyenEmir(0, 8), [h, t] = [`orn-t5h-${once}`, `orn-t5t-${once}`];
      if (once === 'hurda') { await ac(h, e, 3); await ac(t, e); } else { await ac(t, e, 5); await ac(h, e, 3); }
      await kapat(h, 'Hurda');
      await fire(e, 3);
      assert.deepEqual([await enCok(t), await onerilen(t)], [[5], ['2']], once);
      await denk(e);
    }
    // 5385: miktarı boş kayıt lotun hepsidir; ötekinin 5 parçası da hurdadır, çıkan 3'ten sonra da bırakılmaz.
    const b = await bekleyenEmir(0, 8);
    await ac('orn-t5-hepsi-t', b, 5);
    await ac('orn-t5-hepsi-h', b);
    await kapat('orn-t5-hepsi-h', 'Hurda');
    await fire(b, 3);
    assert.deepEqual(await enCok('orn-t5-hepsi-t'), []);
    const f = await bekleyenEmir(0, 8);
    await ac('orn-t5c', f, 3);
    await kapat('orn-t5c', 'Hurda');
    await fire(f, 3);
    await ac('orn-t5d', f);
    assert.deepEqual([await enCok('orn-t5d'), await onerilen('orn-t5d')], [[5], [undefined]], 'hurda çıktıktan sonra alınan parçada şüphe yoktur');
  });
  test('T30 ret 2, 2 fire, sonra uygunsuzluk 5: kapanışta 5 parça serbest', async () => {
    const e = await bekleyenEmir(2, 5);
    await karar(e, 'ret');
    await fire(e, 2);
    await ac('orn-t30a', e);
    assert.deepEqual([await stok(e), await enCok('orn-t30a'), await onerilen('orn-t30a')], [{ red: 5 }, [5], [undefined]]);
    assert.equal(await tamir('orn-t30a'), '');
    assert.deepEqual(await stok(e), { serbest: 5 });
    await denk(e);
  });

  test('T6 şartlı parça şartlı döner; kısmi adet önce serbestten sayılır, kalan şartlı sonraki uygunsuzlukta da şartlı döner (D9)', async () => {
    const sartli = async (k: string): Promise<OrnEmir> => {
      const e = await bekleyenEmir(0, 5), [s] = await satirlar(e);
      await tx(async (db) => partiKaliteDurumuYap(db, kisiler().yonetici.id, { partiId: s!.parti, hedef: 'sartli', aciklama: 'ORN şartlı', satirlar: [{ konumId: s!.konum, statuId: null, kaliteDurumu: 'serbest', miktar: '2' }] }));
      await ac(k, e);
      return e;
    };
    const e = await sartli('orn-t6a');
    assert.equal(await tamir('orn-t6a'), '');
    assert.deepEqual(await stok(e), { sartli: 2, serbest: 3 });
    const f = await sartli('orn-t6b');
    await tamir('orn-t6b', 3);
    assert.deepEqual(await stok(f), { red: 2, serbest: 3 });
    await ac('orn-t6c', f);
    await tamir('orn-t6c');
    assert.deepEqual(await stok(f), { sartli: 2, serbest: 3 });
    await denk(f);
  });

  // Kararı artık verilemeyen emirde parça bekleyene dönerse sonsuza dek bekler.
  test('T29 emir arşive alınınca bekleyen parça listede kalır ve yeniden bekler; kapanışı tamamlanmış emirde serbest olur, kapanış söyler (D14)', async () => {
    const arsivle = async (e: OrnEmir): Promise<void> => {
      const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!.surum;
      await tx((db) => emirArsiveAl(db, kisiler().yonetici, e.id, surum));
    };
    const listede = async (e: OrnEmir): Promise<boolean> => (await tx((db) => servis.ilkParcaBekleyenListesi(db))).emirler.some((x) => x.uretimEmriId === e.id);
    const e = await bekleyenEmir(8);
    await ac('orn-t29a', e);
    await arsivle(e);
    await tamir('orn-t29a');
    assert.deepEqual([await stok(e), await listede(e)], [{ karar_bekliyor: 8 }, true]);
    assert.equal((await karar(e, 'ret')).adet, 8);
    assert.deepEqual([await stok(e), await listede(e)], [{ red: 8 }, false]);
    await denk(e);

    const f = await bekleyenEmir(8);
    await ac('orn-t29b', f);
    await arsivle(f);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now()) ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()", [f.id]);
    assert.deepEqual([await listede(f), await notlar('orn-t29b')], [false, ['8 adet kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest kalır.']]);
    assert.match(await tamir('orn-t29b'), /8 adet kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest bırakıldı\./);
    assert.deepEqual(await stok(f), { serbest: 8 });
    // Serbest bırakan hareket ilk parçanın tutmasını da bırakır: o karar artık verilemez (5563).
    assert.deepEqual((await o().sahip.sorgu<{ tur: string }>(`SELECT DISTINCT b.tur FROM stok_tutan_olayi b JOIN stok_tutan_olayi u ON u.hareket_id = b.hareket_id
      WHERE u.kayit = 'orn-t29b' AND u.olay = 'birak' AND b.olay = 'birak' ORDER BY b.tur`)).map((s) => s.tur), ['ilk_parca', 'uygunsuzluk']);
    await denk(f);
  });

  test('T10 iki açık uygunsuzluk: önce A "Tamir", sonra B "Hurda"; A\'nın 2 parçası söylenir, sonraki uygunsuzluk yalnız onu bırakır (D16)', async () => {
    const e = await bekleyenEmir(0, 8);
    await ac('orn-t10a', e, 2);
    await ac('orn-t10b', e, 3);
    assert.match(await tamir('orn-t10a'), /başka açık NCR/);
    assert.equal(await kapat('orn-t10b', 'Hurda'), `Lot ${(await lotlari(e))[0]!.lot}: 2 adet orn-t10a (${TAMIR}) ile serbest bırakılabilir, kırmızı kaldı.`);
    assert.deepEqual(await stok(e), { red: 5, serbest: 3 });
    await ac('orn-t10c', e, 1);
    assert.deepEqual(await enCok('orn-t10c'), [3]);
    await tamir('orn-t10c');
    assert.deepEqual(await stok(e), { red: 3, serbest: 5 });
    await denk(e);
  });
  for (const once of ['onay', 'Hurda'] as const) {
    test(`T10 uygunsuzluktaki bekleyene onay ve "Hurda", önce ${once}: parça kırmızı kalır, sonraki uygunsuzluk bırakmaz (G3)`, async () => {
      const e = await bekleyenEmir(3), [k, sonraki] = [`orn-t10d-${once}`, `orn-t10e-${once}`];
      await ac(k, e);
      if (once === 'onay') { await karar(e, 'onay'); await kapat(k, 'Hurda'); } else { await kapat(k, 'Hurda'); await karar(e, 'onay'); }
      assert.deepEqual([await stok(e), await sayac(e)], [{ red: 3 }, [3, 0, 0]]);
      await ac(sonraki, e);
      assert.deepEqual(await enCok(sonraki), []);
      assert.match(await tamir(sonraki), /3 adet orn-t10d-\S+ \(Hurda\) ile ayrılmış, kırmızı kaldı\./);
      assert.deepEqual(await stok(e), { red: 3 });
      await denk(e);
    });
  }
  test('T37 iki açık uygunsuzluk aynı işin bekleyenini almış, onay gelir: her parça kendi uygunsuzluğunda kalır', async () => {
    const e = await bekleyenEmir(5);
    await ac('orn-t37a', e, 2);
    await ac('orn-t37b', e);
    assert.equal((await karar(e, 'onay')).adet, 5);
    assert.deepEqual(await stok(e), { red: 5 });
    await kapat('orn-t37a', 'Hurda');
    assert.deepEqual(await enCok('orn-t37b'), [3]);
    await tamir('orn-t37b');
    assert.deepEqual(await stok(e), { red: 2, serbest: 3 });
    await denk(e);
  });

  // 5383'ten önce verilmiş karar uygunsuzluktaki parçayı bulamamış, yalnız sayıma yazılmıştır.
  const eskiKarar = async (e: OrnEmir, ne: 'onay' | 'ret'): Promise<void> => {
    karantinaSahibiCozucusu(null);
    try { await karar(e, ne); } finally { karantinaSahibiCozucusu(servis.karantinaSahipleri); }
  };
  test('T8, T30 kurulumdan önce verilmiş karar: ret alan parça kırmızı kalır ve söylenir, onay alan serbest olur; hiçbiri bekleyene dönmez', async () => {
    const e = await karisik('orn-t8a');
    await eskiKarar(e, 'ret');
    assert.deepEqual([await sayac(e), await enCok('orn-t8a'), await notlar('orn-t8a')], [[5, 0, 2], [5], ['2 adet reddedilmişti, kırmızı kalır.']]);
    assert.match(await tamir('orn-t8a'), /2 adet reddedilmişti, kırmızı kaldı\./);
    assert.deepEqual(await stok(e), { red: 2, serbest: 5 });
    await ac('orn-t8b', e);
    assert.deepEqual(await enCok('orn-t8b'), [5], 'sonraki uygunsuzluk da bırakmaz');
    await denk(e);
    const f = await karisik('orn-t8c');
    await eskiKarar(f, 'onay');
    assert.equal(await tamir('orn-t8c'), '');
    assert.deepEqual([await stok(f), await sayac(f)], [{ serbest: 7 }, [7, 0, 0]]);
    await denk(f);
  });
  test('T30 kurulumdan önce onaylanmış 2 parça uygunsuzluktayken 4 parça daha sayıldı: onaylı parça onların bekleyen hakkını almaz', async () => {
    const e = await karisik('orn-t30b');
    await eskiKarar(e, 'onay');
    await say(e, 4, true);
    assert.equal(await tamir('orn-t30b'), '');
    assert.deepEqual([await stok(e), await sayac(e)], [{ karar_bekliyor: 4, serbest: 7 }, [7, 4, 0]]);
    await denk(e);
  });
  test('T8 eski biçimde reddedilen 2 parça hurdaya çıktı: hangisinin gittiği defterde yazmaz, sağlam 5 parçanın 3 tanesi bırakılabilir', async () => {
    const e = await karisik('orn-t8d');
    await eskiKarar(e, 'ret');
    await fire(e, 2);
    assert.deepEqual([await enCok('orn-t8d'), await onerilen('orn-t8d')], [[3], [undefined]]);
    await denk(e);
  });

  // Arkon'un periyodik kararı sayımı bu işlevle kapatır; adımı verir (arkon/servis.ts numuneKarariniYansit).
  for (const ne of ['ret', 'onay'] as const) {
    test(`T14 ${ne} Kalite Merkezi'nden de Arkon'dan da gelse aynı stok ve aynı cevap; uygunsuzlukta işlenen ve stokta bulunamayan ayrı söylenir`, async () => {
      const kur = async (k: string): Promise<OrnEmir> => {
        const e = await bekleyenEmir(6);
        await fire(e, 1, 'karar_bekliyor');
        await ac(k, e, 3);
        assert.deepEqual(await stok(e), { karar_bekliyor: 2, red: 3 });
        return e;
      };
      const [e, f] = [await kur(`orn-t14a-${ne}`), await kur(`orn-t14b-${ne}`)];
      const km = await karar(e, ne);
      const adim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [f.id]))!.id;
      const arkon = await tx((db) => kararliSayimiSonuclandir(db, kisiler().yonetici.id, f.id, ne, adim));
      const cevap = ne === 'ret' ? '3 adet uygunsuzlukta; reddedildi, uygunsuzluk kapansa da kırmızı kalır.' : '3 adet uygunsuzlukta; onaylandı, uygunsuzluk kapanışında bırakılana kadar kırmızı kalır.';
      assert.deepEqual([km.adet, km.uyari], [6, `${cevap} 1 adet stokta bulunamadı; karar o parçalara işlenmedi.`]);
      assert.deepEqual([arkon.adet, arkon.uyari], [km.adet, km.uyari]);
      assert.deepEqual([await stok(e), await stok(f)], ne === 'ret' ? [{ red: 5 }, { red: 5 }] : [{ red: 3, serbest: 2 }, { red: 3, serbest: 2 }]);
      assert.deepEqual([await sayac(e), await sayac(f)], ne === 'ret' ? [[0, 0, 6], [0, 0, 6]] : [[6, 0, 0], [6, 0, 0]]);
      await denk(e);
      await denk(f);
    });
  }
  test('T34 uygunsuzluk yoksa karar yalnız kendi hareketini yazar, deftere satır eklemez', async () => {
    for (const ne of ['ret', 'onay'] as const) {
      const e = await bekleyenEmir(3), once = await yazilanlar();
      assert.equal((await karar(e, ne)).uyari, undefined);
      assert.deepEqual(await yazilanlar(), { hareket: once.hareket + 1, defter: once.defter });
    }
  });

  test('T9 uygunsuzluk açıkken sayılan parça: ret hepsini reddeder, sonraki 4 parçanın onayı öncekilere dokunmaz (E1)', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t9a', e);
    await say(e, 2);
    assert.equal((await karar(e, 'ret')).adet, 5);
    assert.deepEqual(await stok(e), { red: 5 });
    await say(e, 4);
    assert.equal((await karar(e, 'onay')).adet, 4);
    assert.deepEqual([await stok(e), await enCok('orn-t9a')], [{ red: 5, serbest: 4 }, []]);
    await tamir('orn-t9a');
    assert.deepEqual([await stok(e), await sayac(e)], [{ red: 5, serbest: 4 }, [4, 0, 5]]);
    await denk(e);
  });
  test('T9 lot numarasıyla açılmış (emri yazılmamış) uygunsuzlukta da bekleyen parça bekleyene döner ve kararını alır', async () => {
    const e = await bekleyenEmir(3), f = await bekleyenEmir(3);
    await ac('orn-t9b', { lot: (await lotlari(e))[0]!.lot });
    await tamir('orn-t9b');
    assert.deepEqual(await stok(e), { karar_bekliyor: 3 });
    assert.equal((await karar(e, 'ret')).adet, 3);
    assert.deepEqual(await stok(e), { red: 3 });
    await ac('orn-t9c', { lot: (await lotlari(f))[0]!.lot });
    await karar(f, 'onay');
    await tamir('orn-t9c');
    assert.deepEqual(await stok(f), { serbest: 3 });
    await denk(f);
  });

  // Giriş kontrolü ve fason dönüşü kontrolü bekleyen satırlar.
  const girisIsleri = () => tx(async (db) => [await servis.girisBekleyenListesi(db, kisiler().yonetici.id), await fasonGkkSatirlari(db)]);
  test('T11 karantina konumundaki bekleyen önce eski yerine çıkar, fason giriş kontrolü listesine düşmez; eski yeri bilinmiyorsa konum istenir', async () => {
    const e = await bekleyenEmir(3), eski = (await satirlar(e))[0]!.konum;
    await ac('orn-t11a', e);
    const krn = await konumAc(e, 'karantina');
    await tasi(e, 'red', 3, { konum: krn });
    const once = await girisIsleri();
    await tamir('orn-t11a');
    assert.deepEqual([(await satirlar(e)).map((s) => [s.konum, s.kalite, s.miktar]), await girisIsleri()], [[[eski, 'karar_bekliyor', 3]], once]);
    assert.equal((await karar(e, 'ret')).adet, 3);
    assert.deepEqual(await stok(e), { red: 3 });
    await denk(e);

    const f = await bekleyenEmir(3), [eskiF, krnF, yeni] = [(await satirlar(f))[0]!.konum, await konumAc(f, 'karantina'), await konumAc(f, 'depo_zemini')];
    await ac('orn-t11b', f);
    await tasi(f, 'red', 3, { konum: krnF });
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [eskiF]);
    await assert.rejects(tamir('orn-t11b'), /önceki konumu bilinmiyor/);
    assert.deepEqual([await durumu('orn-t11b'), await stok(f)], ['Açık', { red: 3 }]);
    await tamir('orn-t11b', 'en-cok', yeni);
    assert.deepEqual((await satirlar(f)).map((s) => [s.konum, s.kalite, s.miktar]), [[yeni, 'karar_bekliyor', 3]]);
    assert.equal((await karar(f, 'onay')).adet, 3);
    assert.deepEqual(await stok(f), { serbest: 3 });
    await denk(f);
  });
  test('T11 lot iki karantina konumunda, 5 parçanın 3 tanesi bırakıldı: serbest olacak parça kendi konumundan çıkar, bekleyen yerinde kırmızı kalır', async () => {
    for (const once of ['bekleyen', 'serbest'] as const) {
      const e = await bekleyenEmir(2, 3), eski = (await satirlar(e))[0]!.konum, k = `orn-t11e-${once}`;
      const yer = { bekleyen: await konumAc(e, 'karantina'), serbest: await konumAc(e, 'karantina') };
      const isler = [() => tasi(e, 'karar_bekliyor', 2, { konum: yer.bekleyen }), () => tasi(e, 'serbest', 3, { konum: yer.serbest })];
      for (const is of once === 'bekleyen' ? isler : isler.reverse()) await is();
      await ac(k, e);
      await tamir(k, 3);
      const son = (await satirlar(e)).map((s) => [s.konum, s.kalite, s.miktar]).sort((x, y) => Number(x[0]) - Number(y[0]));
      assert.deepEqual(son, [[eski, 'serbest', 3], [yer.bekleyen, 'red', 2]], once);
      await denk(e);
    }
  });
  test('T11 uygunsuzluktayken başka yere konan parça orada yeniden bekler; sonraki ret onu bulur', async () => {
    const e = await bekleyenEmir(3), yeni = await konumAc(e, 'depo_zemini');
    await ac('orn-t11c', e);
    await tasi(e, 'red', 2, { konum: yeni });
    await tamir('orn-t11c');
    assert.deepEqual((await satirlar(e)).map((s) => [s.konum === yeni, s.kalite, s.miktar]).sort(), [[false, 'karar_bekliyor', 1], [true, 'karar_bekliyor', 2]]);
    assert.equal((await karar(e, 'ret')).adet, 3);
    assert.deepEqual(await stok(e), { red: 3 });
    await denk(e);
  });
  // Lot numarasıyla açılışın hareketi iş emrini taşımaz; dönüşünki de taşımazsa karar parçayı yeni yerinde bulamaz.
  test('T11 lot numarasıyla açılmış uygunsuzlukta da: başka yere konan parça orada bekler, sonraki ret onu bulur', async () => {
    const e = await bekleyenEmir(3), yeni = await konumAc(e, 'depo_zemini');
    await ac('orn-t11d', { lot: (await lotlari(e))[0]!.lot });
    await tasi(e, 'red', 2, { konum: yeni });
    await tamir('orn-t11d');
    assert.deepEqual((await satirlar(e)).map((s) => [s.konum === yeni, s.kalite, s.miktar]).sort(), [[false, 'karar_bekliyor', 1], [true, 'karar_bekliyor', 2]]);
    assert.equal((await karar(e, 'ret')).adet, 3);
    assert.deepEqual(await stok(e), { red: 3 });
    await denk(e);
  });
  for (const ne of ['ret', 'onay'] as const) {
    test(`T35 karantina konumuna taşınmış uygunsuzluk parçasına ${ne}: karar işlenir, giriş kontrolü listesi değişmez`, async () => {
      const e = await bekleyenEmir(3), k = `orn-t35-${ne}`;
      await ac(k, e);
      await tasi(e, 'red', 3, { konum: await konumAc(e, 'karantina') });
      const once = await girisIsleri();
      assert.equal((await karar(e, ne)).adet, 3);
      assert.deepEqual(await girisIsleri(), once);
      assert.deepEqual([await stok(e), await enCok(k)], [{ red: 3 }, ne === 'ret' ? [] : [3]]);
      await tamir(k);
      assert.deepEqual(await stok(e), ne === 'ret' ? { red: 3 } : { serbest: 3 });
      await denk(e);
    });
  }

  test('T13 kaydı bu arada başkası yazdıysa kapanış hiçbir şey yazmaz', async () => {
    const e = await bekleyenEmir(3);
    await ac('orn-t13c', e);
    const eskiKapanis = kapanisi('orn-t13c', TAMIR, (await liste('orn-t13c')).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
    await tx(async (db) => {
      const { surum } = (await db.tek<{ surum: number }>("SELECT surum FROM kalite_merkezi_belge WHERE kimlik = 'orn-t13c'"))!;
      await servis.yaz(db, kisiler().yonetici, 'ncr', 'orn-t13c', { no: 'orn-t13c', durum: 'Açık', emir: e.no, lot: '', tanim: 'ORN başkası yazdı' }, surum);
    });
    const once = await yazilanlar();
    await assert.rejects(tx(eskiKapanis), (h: UygulamaHatasi) => h.kod === 'CAKISMA' && (h.ayrinti as { neden: string }).neden === 'eski-surum');
    assert.deepEqual([await yazilanlar(), await durumu('orn-t13c'), await stok(e)], [once, 'Açık', { red: 3 }]);
  });
  test('T13, T36 hiçbir şey yazılmaz: pencere açıkken ret gelir, lot listeden düşer; 0 yazılınca kayıt kapanır, parça kırmızı kalır', async () => {
    const e = await karisik('orn-t13a');
    const { partiId } = (await liste('orn-t13a'))[0]!;
    await karar(e, 'ret');
    const once = await yazilanlar();
    const { mesaj, lotlar } = await sorulan(tx(kapanisi('orn-t13a', TAMIR, [{ partiId, miktar: '7' }])));
    assert.match(mesaj, /bu arada değişti/);
    assert.deepEqual([lotlar.map((l) => l.redMiktar), await yazilanlar(), await durumu('orn-t13a'), await stok(e)], [['5'], once, 'Açık', { red: 7 }]);
    assert.match(await tamir('orn-t13a', 0), /5 adet bırakılmadı, kırmızı kaldı\./);
    assert.deepEqual([await durumu('orn-t13a'), await stok(e), await yazilanlar()], ['Kapalı', { red: 7 }, once]);

    const f = await bekleyenEmir(3);
    await ac('orn-t13b', f);
    const eski = (await liste('orn-t13b')).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }));
    await karar(f, 'ret');
    const dusen = await sorulan(tx(kapanisi('orn-t13b', TAMIR, eski)));
    assert.deepEqual([dusen.lotlar, await durumu('orn-t13b'), await stok(f)], [[], 'Açık', { red: 3 }]);
    assert.match((await tx(kapanisi('orn-t13b', TAMIR, []))).uyari ?? '', /3 adet ilk parçada reddedildi/);
    await denk(f);
  });
});
