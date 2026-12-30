import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Emir, isizCikar } from './karar-eksisi-ortak.test.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';

// 5401: kararını beklerken sonraki adıma geçmiş parça uygunsuzluğa alınınca. Adetler [serbest, bekleyen, red].
describe('5401 sonraki adıma geçmiş parçanın uygunsuzluğu (gerçek PostgreSQL)', () => {
  const { ac, adimaSay, defter, denge, gecir, isEmriNo, istasyon, karisik, kararVer, kisi, lotun, o, sorulan, statu, tamir, urunLotu, urunu, ustEmir, uygunsuzlukAc, yer } = gecenKararOrtami('stok_gecen_uygunsuzluk');
  let no = 0;
  const yeniNo = (): string => `NCR-ORN-54${String(no += 1).padStart(2, '0')}`;
  // OP 10'da 4 parça karar bekler, OP 20 üçünü sayar.
  const ucuGecmis = async (): Promise<Emir> => {
    const e = await ac();
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3, 'karar_bekliyor');
    await adimaSay(e, 20, 3);
    return e;
  };
  const halleri = async (e: Emir): Promise<number[][]> => [await lotun(e.parti), await lotun(e.parti, 20)];
  // Hammaddesi tanımsız işin son adımı, OP 10'un kararını bekleyen 3 parçadan 3 ürün sayar.
  const urunuBekler = async (): Promise<Emir> => {
    const e = await ac({ girdisiz: true, adimlar: 2 });
    await adimaSay(e, 10, 4, true);
    await adimaSay(e, 20, 3);
    assert.deepEqual(await urunu(e), [0, 3, 0]);
    return e;
  };
  // Kararı parçaya işlemeyen eski sürümün bıraktığı kayıt: sayımda karar var, stokta yok.
  const eskiKarar = async (e: Emir, op: number, adet: number, ne: 'onay' | 'ret'): Promise<void> => {
    const { id: operator } = await kisi('operator'), isEmriId = await isEmriNo(e.id, op);
    for (const [tur, n] of [['karar_bekliyor', -adet], [ne === 'ret' ? 'red' : 'saglam', adet]] as const) {
      await o().sahip.sorgu('INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, $4, $5, true, $6)', [e.id, operator, e.ist.id, tur, n, isEmriId]);
    }
  };

  test('G14: uygunsuzluktaki geçmiş parçaya OP 10 kararı işler; Tamir ile kapanınca ret kırmızı kalır, onay serbest bırakır, karar yoksa yine bekler', async () => {
    for (const [ne, sonuc] of [['ret', [[0, 0, 1], [0, 0, 3]]], ['onay', [[1, 0, 0], [3, 0, 0]]], [null, [[0, 1, 0], [0, 3, 0]]]] as const) {
      const e = await ucuGecmis(), n = yeniNo();
      await uygunsuzlukAc(n, e.parti);
      assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
      if (ne !== null) await kararVer(e, 10, ne);
      await tamir(n);
      assert.deepEqual(await halleri(e), sonuc, String(ne));
      if (ne === null) {
        await kararVer(e, 10, 'ret');
        assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
      }
    }
    await denge();
  });
  test('G15: hammaddesi tanımsız işin ürünü, OP 10 kararsızken kapanan uygunsuzluktan sonra yeniden bekler', async () => {
    for (const [ne, sonuc] of [['ret', [0, 0, 3]], ['onay', [3, 0, 0]]] as const) {
      const e = await urunuBekler(), n = yeniNo();
      await uygunsuzlukAc(n, await urunLotu(e));
      assert.deepEqual(await urunu(e), [0, 0, 3]);
      await tamir(n);
      assert.deepEqual(await urunu(e), [0, 3, 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('G15b: uygunsuzluk sürerken verilen karar ürüne işler; ret edilen Tamir ile bırakılmaz', async () => {
    for (const [ne, sonuc] of [['ret', [0, 0, 3]], ['onay', [3, 0, 0]]] as const) {
      const e = await urunuBekler(), n = yeniNo();
      await uygunsuzlukAc(n, await urunLotu(e));
      await kararVer(e, 10, ne);
      assert.deepEqual(await urunu(e), [0, 0, 3]);
      if (ne === 'ret') assert.deepEqual(await sorulan(n), []);
      await tamir(n);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('izlenen işin karışık ürününde yalnız kararı bekleyen kadarı yeniden bekler', async () => {
    for (const [ne, sonuc] of [['ret', [3, 0, 2]], ['onay', [5, 0, 0]]] as const) {
      const e = await karisik(), n = yeniNo();
      await adimaSay(e, 20, 5);
      assert.deepEqual(await urunu(e), [3, 2, 0]);
      await uygunsuzlukAc(n, await urunLotu(e));
      assert.deepEqual(await urunu(e), [0, 0, 5]);
      await tamir(n);
      assert.deepEqual(await urunu(e), [3, 2, 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('ürüne kırmızı girmiş eski ret, uygunsuzluk sürerken onaylanan parçayı kapanışta kırmızı tutmaz; onayı eski sürüm vermiş olsa da', async () => {
    for (const onayla of [(e: Emir) => kararVer(e, 10, 'onay'), (e: Emir) => eskiKarar(e, 10, 2, 'onay')]) {
      const e = await ac({ girdisiz: true, adimlar: 2 }), n = yeniNo();
      await adimaSay(e, 10, 3);
      await adimaSay(e, 10, 2, true);
      await kararVer(e, 10, 'ret');
      await adimaSay(e, 10, 2, true);
      await adimaSay(e, 20, 7);
      assert.deepEqual(await urunu(e), [3, 2, 2]);
      await uygunsuzlukAc(n, await urunLotu(e));
      await onayla(e);
      assert.deepEqual(await urunu(e), [0, 0, 7]);
      await tamir(n);
      assert.deepEqual(await urunu(e), [5, 0, 2]);
    }
    await defter();
  });
  test('beklerken uygunsuzluğa alınıp sonraki adımda sayılan parça kapanışta yine bekler, kararı onu bulur', async () => {
    for (const [ne, op20] of [['ret', [0, 0, 3]], ['onay', [3, 0, 0]]] as const) {
      const e = await ac(), n = yeniNo();
      await adimaSay(e, 10, 3, true);
      await uygunsuzlukAc(n, e.parti);
      await gecir(e, 3, 'red');
      await adimaSay(e, 20, 3);
      assert.deepEqual(await halleri(e), [[0, 0, 0], [0, 0, 3]]);
      await tamir(n);
      assert.deepEqual(await halleri(e), [[0, 0, 0], [0, 3, 0]]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await halleri(e), [[0, 0, 0], op20], ne);
    }
    await denge();
  });
  test('eski sürümde verilmiş, ürüne işlenmemiş ret kapanışta görülür: ürün kırmızı kalır; onay ise serbest kalır', async () => {
    for (const [ne, sonuc] of [['ret', [0, 0, 3]], ['onay', [3, 0, 0]]] as const) {
      const e = await urunuBekler(), n = yeniNo();
      await uygunsuzlukAc(n, await urunLotu(e));
      await eskiKarar(e, 10, 4, ne);
      await tamir(n);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('sonraki adımda işlenmiş ret, orada onaylanıp uygunsuzlukta kalmış başka parçayı kırmızı tutmaz', async () => {
    const e = await ucuGecmis(), n = yeniNo();
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 10, 2);
    await gecir(e, 2);
    await adimaSay(e, 20, 2, true);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 2, 3]]);
    await uygunsuzlukAc(n, e.parti);
    await eskiKarar(e, 20, 2, 'onay');
    await tamir(n);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [2, 0, 3]]);
    await denge();
  });
  test('kırmızı malzemeli ürünün kapanışı yalnız kırmızı girmiş kadarını sorar; bölünerek girenin sağlamı serbest kalmıştır', async () => {
    // Lot 40 adettir: 35'i işlenmemiş, 5'i OP 10'un parçası. Uygunsuzluk önce işlenmemiş olanı alır.
    const e = await ac({ adimlar: 2 }), n = yeniNo();
    await adimaSay(e, 10, 5);
    await uygunsuzlukAc(n, e.parti, 37);
    assert.deepEqual(await lotun(e.parti), [3, 0, 2]);
    await gecir(e, 3);
    await gecir(e, 2, 'red');
    await adimaSay(e, 20, 5);
    assert.deepEqual(await urunu(e), [3, 0, 2]);
    const lot = await urunLotu(e);
    assert.deepEqual((await sorulan(n)).filter((p) => p.partiId === lot).map((p) => p.redMiktar), ['2']);
    await tamir(n);
    assert.deepEqual(await urunu(e), [5, 0, 0]);
    await denge();
  });
  test('geç gelen retle kırmızı olup depodan hurdaya çıkan parça, sonraki uygunsuzluğun kapanışında sağlam parçayı kırmızı tutmaz', async () => {
    const e = await ucuGecmis(), n = yeniNo();
    await kararVer(e, 10, 'ret');
    await isizCikar(o().vt, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(20)! }, 1, (await kisi('yonetici')).id, 'red');
    await adimaSay(e, 10, 2);
    await gecir(e, 2);
    await adimaSay(e, 20, 2);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [2, 0, 2]]);
    await uygunsuzlukAc(n, e.parti);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 4]]);
    await tamir(n);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [2, 0, 2]]);
    await denge();
  });
  test('sağlam parça OP 10\'da uygunsuzlukta dururken OP 20\'nin onayı, OP 10\'un kararını da bekleyen parçayı serbest bırakmaz', async () => {
    const e = await ac(), n = yeniNo();
    await adimaSay(e, 10, 3);
    await adimaSay(e, 10, 2, true);
    await gecir(e, 2, 'karar_bekliyor');
    await adimaSay(e, 20, 2, true);
    await uygunsuzlukAc(n, e.parti);
    assert.deepEqual(await halleri(e), [[0, 0, 3], [0, 0, 2]]);
    assert.match(await kararVer(e, 20, 'onay'), /^2 adet başka adımın kararını da bekliyor \(OP 10\)/u);
    await tamir(n);
    assert.deepEqual(await halleri(e), [[3, 0, 0], [0, 2, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[3, 0, 0], [0, 0, 2]]);
    await denge();
  });
  test('uygunsuzlukta duran ürün onaylanınca üst emre ayrılmaz, onun yerine başka işin serbest ürünü de ayrılmaz', async () => {
    const urunSay = async (bekler: boolean): Promise<Emir> => {
      const e = await ac({ girdisiz: true, adimlar: 4, opler: [10, 40] });
      await adimaSay(e, 10, 3, bekler);
      await adimaSay(e, 40, 3);
      return e;
    };
    await urunSay(false);
    const e = await urunSay(true), ayrilan = await ustEmir(e, 3), n = yeniNo();
    await uygunsuzlukAc(n, await urunLotu(e));
    await kararVer(e, 10, 'onay');
    assert.deepEqual([await urunu(e), await ayrilan()], [[0, 0, 3], 0]);
    await tamir(n);
    assert.deepEqual(await urunu(e), [3, 0, 0]);
    await defter();
  });
  test('5629: stokta başka işin serbest ürünü varken üst emre yalnız kendi parçası, bir kez ayrılır', async () => {
    const yeni = (): Promise<Emir> => ac({ girdisiz: true, adimlar: 4, opler: [10, 40] }), baskasi = await yeni();
    await adimaSay(baskasi, 10, 9);
    await adimaSay(baskasi, 40, 9);
    for (const [bekler, ...olaylar] of [
      [true, 'onay 3'], [true, 'uygunsuz 0', 'tamir 0', 'onay 3'], [true, 'uygunsuz 0', 'onay 0', 'tamir 3'], [false, 'uygunsuz 3', 'tamir 3'],
    ] as const) {
      const e = await yeni(), ayrilan = await ustEmir(e, 7), n = yeniNo();
      await adimaSay(e, 10, 3, bekler);
      await adimaSay(e, 40, 3);
      assert.equal(await ayrilan(), bekler ? 0 : 3);
      for (const olay of olaylar) {
        const [ne, beklenen] = olay.split(' ');
        if (ne === 'onay') await kararVer(e, 10, 'onay'); else if (ne === 'tamir') await tamir(n); else await uygunsuzlukAc(n, await urunLotu(e));
        assert.equal(await ayrilan(), Number(beklenen), `${String(bekler)} ${olaylar.join(', ')}: ${olay}`);
      }
      await o().sahip.sorgu('DELETE FROM stok_rezerve');
    }
    await defter();
  });
  test('5629: ham maddesi tanımsız işin sayımı azaltılınca üst işin ayırması da düşer', async () => {
    const yeni = (): Promise<Emir> => ac({ girdisiz: true, adimlar: 4, opler: [10, 40] }), baskasi = await yeni(), e = await yeni(), ayrilan = await ustEmir(e, 3);
    await adimaSay(e, 10, 3);
    await adimaSay(e, 40, 3);
    // Önceki denemelerin serbest ürünü başka işe ayrılıdır, karşılık olmaz.
    await o().sahip.sorgu(`INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) SELECT b.malzeme_id, NULL, $1, sum(b.miktar) - 3 FROM stok_bakiye b
      WHERE b.malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1) AND b.kalite_durumu = 'serbest' AND b.miktar > 0 GROUP BY 1 HAVING sum(b.miktar) > 3`, [baskasi.id]);
    assert.equal(await ayrilan(), 3);
    await adimaSay(e, 40, -1);
    assert.equal(await ayrilan(), 2);
    await o().sahip.sorgu('DELETE FROM stok_rezerve');
  });
  // OP 20 sayılmadan OP 30 sayar: 1 sağlam 3 bekleyen parça hem OP 10'da hem ürün olarak görünür.
  const araAdimsiz = async (): Promise<Emir> => {
    const e = await ac({ op30: await istasyon('talasli'), opler: [10, 20, 30] });
    await adimaSay(e, 10, 1);
    await adimaSay(e, 10, 3, true);
    await adimaSay(e, 30, 4);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[1, 3, 0], [1, 3, 0]]);
    return e;
  };
  test('ara adımı atlanarak sayılan ürünün uygunsuzluğu kapanınca kararı beklenen parça yine bekler, ret onu bulur', async () => {
    for (const [ne, sonuc] of [['ret', [1, 0, 3]], ['onay', [4, 0, 0]]] as const) {
      const e = await araAdimsiz(), n = yeniNo();
      await uygunsuzlukAc(n, await urunLotu(e));
      assert.deepEqual(await urunu(e), [0, 0, 4]);
      await tamir(n);
      assert.deepEqual(await urunu(e), [1, 3, 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await defter();
  });
  test('ara adımı atlanmış işte malzemenin uygunsuzluğu sürerken verilen karar iki yerde de işler; kapanış yalnız reddedileni kırmızı bırakır', async () => {
    for (const [ne, sonuc] of [['ret', [1, 0, 3]], ['onay', [4, 0, 0]]] as const) {
      const e = await araAdimsiz(), n = yeniNo();
      await uygunsuzlukAc(n, e.parti);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 4], [1, 3, 0]]);
      await kararVer(e, 10, ne);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 4], sonuc], ne);
      await tamir(n);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [sonuc, sonuc], ne);
    }
    await defter();
  });
});
