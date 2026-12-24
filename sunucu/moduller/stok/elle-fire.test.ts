import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { testAcilisKontrolModeli, emirMalzemeIhtiyaci, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { binde, istasyondanBeklenen } from './kurallar.ts';
import { devreyeStokHesabi } from './servis/devreye-alma.ts';
import { elleVerilenleriOku } from './servis/uretim.ts';

// 5029: elle malzeme verilmiş fireli işte sayım stoktan yalnız çıkan parçayı ve gerçekten çıkan hurdayı düşer. 9 parça x 5 kg, stokta 60 kg.
// Ölçü: sonunda kalan = 60 - parçaların gerektirdiği (elle verilen fazlaysa 60 - elle verilen); hiçbir hâlde artık ya da eksi yoktur.
type Fire = 'yok' | 'bilesen' | 'adim';
describe('5029 elle verilen malzeme ve fire payı (gerçek PostgreSQL)', () => {
  const { o, tx, kim, istek, kur, verildi, dagit, kolAyir, sayimYaz, basla, bitir, say, stok, hizmetSiparisi, denkMi, yonetici } = ellePayiOrtami('stok_elle_fire');

  const fireli = async (fire: Fire, g: Parameters<typeof kur>[0] = {}): Promise<Dizi> => {
    const k = await kur({ stok: '60', ...g });
    if (fire === 'adim') await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fire_payi_yuzde = 10 WHERE uretim_emri_id = $1', [k.id]);
    if (fire === 'bilesen') await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = ANY($1)', [[k.ham, k.ikinci]]);
    return k;
  };
  // Dallı rotada ikinci malzeme B dalınındır; hesabı 9 x 2 = 18 kg, elle verilmez.
  const rota = (dalli: boolean) => (dalli ? { dalli: true, ikinciOp: 20 } : {});
  const kapat = async (k: Dizi, dalli: boolean, adet = 9): Promise<void> => { await say(k.id, dalli ? 9 : adet); await say(k.id, adet); };
  const kaldi = async (k: Dizi, kg: number): Promise<void> => {
    assert.deepEqual(await stok(k.ham), kg === 0 ? { null: 0 } : { null: kg, ...Object.fromEntries(Object.entries(await stok(k.ham)).filter(([s, m]) => s !== 'null' && m === 0)) });
    await denkMi(k, kg);
  };

  for (const dalli of [false, true]) describe(dalli ? 'dallı rota' : 'doğrusal rota', () => {
    for (const fire of ['yok', 'bilesen', 'adim'] as const) test(`T1-T3: fire ${fire}; elle verilen ne olursa olsun dokuz parça 45 kg tüketir`, async () => {
      for (const elle of [null, '10', '45']) {
        const k = await fireli(fire, rota(dalli));
        if (elle !== null) await verildi(k, elle);
        await say(k.id, 9);
        await kapat(k, dalli);
        await kaldi(k, 15);
      }
    });

    test('T4, T5: fire payı kadar fazla verilmiş; sayım stoktan çekmez, hurda çıkınca yalnız yarım kilo çeker', async () => {
      for (const [hurda, kalan] of [[0, 10.5], [1, 10]] as const) {
        const k = await fireli('bilesen', rota(dalli));
        await verildi(k, '49.5');
        await say(k.id, 9, hurda);
        await kapat(k, dalli);
        await kaldi(k, kalan);
      }
    });

    test('T6, T7: hurda önce, sonra, arada; tek tek ve toplu: hep 50 kg, statüde artık kalmaz', async () => {
      for (const elle of ['10', '45']) for (const dizi of [[8, -1, 1], [-1, 9], [9, -1], [5, -1, 4], [1, 1, 1, 1, 1, 1, 1, 1, -1, 1]]) {
        const k = await fireli('bilesen', rota(dalli));
        await verildi(k, elle);
        await basla(k.id);
        for (const [i, n] of dizi.entries()) {
          if (n < 0) await sayimYaz(k.id, -n, 'hurda');
          else if (i > dizi.findIndex((x) => x > 0)) await sayimYaz(k.id, n);
          else if (n > 1) await sayimYaz(k.id, n - 1);
        }
        await bitir(k.id);
        await kapat(k, dalli);
        await kaldi(k, 10);
      }
    });

    test('hurda sonraki adımda çıkar: malzemesi ilk adımda çekilmiştir, dokuz parça yine 45 kg', async () => {
      for (const hurdaOp of [20, 30]) {
        const k = await fireli('adim', rota(dalli));
        await verildi(k, '10');
        await say(k.id, 9);
        if (hurdaOp === 20 && !dalli) { await say(k.id, 8, 1); await say(k.id, 8); }
        else { await say(k.id, 9); await say(k.id, 8, 1); }
        await kaldi(k, 15);
      }
    });

    test('T8: azaltıp yeniden sayma ve bütünüyle geri alma; elle verilenin sınırının iki yanında', async () => {
      for (const elle of ['10', '45']) {
        const k = await fireli('bilesen', rota(dalli));
        await verildi(k, elle);
        const bas = await stok(k.ham);
        await basla(k.id); await sayimYaz(k.id, 8);
        const dolu = await stok(k.ham);
        // Azaltınca stoğa yalnız stoktan çekilmiş kısım döner; elle verilenden karşılanan parça için stok artmaz.
        const stokta = (adet: number): number => bas['null']! - Math.min(45 - Number(elle), 5 * adet);
        for (const n of [1, 3, 8]) {
          await sayimYaz(k.id, -n);
          assert.equal((await stok(k.ham))['null'], stokta(9 - n), `${String(n)} azaltınca`);
          await sayimYaz(k.id, n); assert.deepEqual(await stok(k.ham), dolu, `${String(n)} azaltıp yeniden sayma`);
        }
        await sayimYaz(k.id, -9);
        assert.equal((await stok(k.ham))['null'], bas['null']);
        await sayimYaz(k.id, 9);
        await bitir(k.id);
        await say(k.id, 9);
        await basla(k.id); await sayimYaz(k.id, 8); await sayimYaz(k.id, -1); await sayimYaz(k.id, 1); await bitir(k.id);
        await kaldi(k, 15);
      }
    });

    test('kurulum anında yarıda kalan iş: eski kuralla fazla çekilmişken sayılır ve bütünüyle geri alınır; çekilen kadar döner', async () => {
      const k = await fireli('yok', rota(dalli));
      await verildi(k, '10');
      // Eski kuralın fazla çekişi, ihtiyacı büyük gösterilerek kurulur: sekiz parça 40 kg'ı stoktan çeker.
      await o().sahip.sorgu('UPDATE uretim_emri SET adet = 10 WHERE id = $1', [k.id]);
      await basla(k.id); await sayimYaz(k.id, 7);
      assert.equal((await stok(k.ham))['null'], 10);
      await o().sahip.sorgu('UPDATE uretim_emri SET adet = 9 WHERE id = $1', [k.id]);
      await sayimYaz(k.id, 1);
      assert.equal((await stok(k.ham))['null'], 10, 'dokuzuncu parça elle verilenden');
      await sayimYaz(k.id, -9);
      assert.deepEqual(Object.values(await stok(k.ham)).filter((m) => m !== 0), [50]);
      await denkMi(k, 50);
    });

    test('T15: iki kişi aynı anda sayar; toplam aynı', async () => {
      const k = await fireli('bilesen', rota(dalli));
      await verildi(k, '10');
      await basla(k.id);
      await Promise.all([sayimYaz(k.id, 4), sayimYaz(k.id, 4), sayimYaz(k.id, 1, 'hurda')]);
      await bitir(k.id);
      await kapat(k, dalli);
      await kaldi(k, 10);
    });

    test('T16: kesirli birim (0,3333 kg); sapma binde biri geçmez', async () => {
      const k = await fireli('bilesen', { ...rota(dalli), birAdet: '0.3333', stok: '6' });
      await verildi(k, '1');
      await basla(k.id); for (let i = 0; i < 8; i += 1) await sayimYaz(k.id, 1);
      await bitir(k.id);
      await kapat(k, dalli);
      await denkMi(k, 3);
    });
  });

  test('taşınmayan girdi (T11): elle verilen ikinci malzemede de fire payı çekilmez; azaltıp yeniden sayma aynı yere döner', async () => {
    for (const ikinciOp of [10, 20, 30]) for (const elle of ['4', '18']) {
      const k = await fireli('bilesen', { ikinciOp });
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1', [k.ikinci]);
      await verildi(k, elle, k.id, k.ikinci);
      for (const op of [10, 20, 30]) {
        await basla(k.id); await sayimYaz(k.id, 8);
        if (op === ikinciOp) { await sayimYaz(k.id, -2); await sayimYaz(k.id, 2); }
        await bitir(k.id);
      }
      await denkMi(k, 12, k.ikinci); await denkMi(k, 15);
    }
  });

  test('ihtiyacı yazılmayan malzeme (T17): elle verilmesi sayımı değiştirmez', async () => {
    const k = await fireli('bilesen');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 5, now())", [k.ikinci, k.konum]);
    await verildi(k, '3', k.id, k.ikinci);
    for (let i = 0; i < 3; i += 1) await say(k.id, 9);
    await kaldi(k, 15);
    await denkMi(k, 2, k.ikinci);
  });

  test('T12: dağıtma ve kol; pay fireli ihtiyaca göre geçer, sayım firesiz düşer; hurda çıkarsa yalnız o eklenir', async () => {
    // Hurda bölündükten sonra çıkarsa öteki partinin kullanmadığı 1,5 kg fire payı o partide artan kalır: 60 - 49,5 - 2 = 8,5.
    for (const once of [true, false]) for (const [elle, hurda, kalan] of [['10', 0, 15], ['10', 1, 10], ['49.5', 0, 10.5], ['49.5', 1, once ? 10 : 8.5]] as const) {
      const k = await fireli('bilesen');
      await verildi(k, elle);
      if (once) await say(k.id, 9, hurda);
      const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
      if (!once) { await say(a, 6, hurda); await say(b, 3); }
      for (let i = 0; i < 2; i += 1) { await say(a, 6); await say(b, 3); }
      await denkMi(k, kalan);

      // Kolda fire üç adımda da vardır; ana iş yalnız kendi parçasının gerektirdiğini elinde tutar, artanı kola geçer.
      if (hurda > 0 && !once) continue;
      const m = await fireli('adim');
      await verildi(m, elle);
      if (once) await say(m.id, 9, hurda);
      const c = await kolAyir(m.id, once ? 2 : 1, 4);
      if (!once) { await say(m.id, 5, hurda); await say(c, 4); }
      await say(m.id, 5); await say(c, 4); await say(m.id, 9);
      await denkMi(m, kalan);
    }
  });

  test('emir adedi değişir: büyüyünce artan parçanın tamamı, küçülünce eksi olmadan yalnız sayılan düşer', async () => {
    for (const [ilk, yeni, sonra, kalan] of [[9, 12, 3, 0], [4, 6, 2, 30]] as const) {
      const k = await fireli('bilesen');
      await verildi(k, '10');
      await basla(k.id); await sayimYaz(k.id, ilk - 1);
      await o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [k.id, yeni]);
      await sayimYaz(k.id, sonra);
      assert.equal((await stok(k.ham))['null'] ?? 0, kalan);
      await denkMi(k, 50);
    }
  });

  test('fason adımı: dönen parça gerçek stoktur, bütün dizide 45 kg', async () => {
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [yonetici()]))!.id;
    testAcilisKontrolModeli('rota');
    const k = await fireli('adim', { fasonFirma: firma }).finally(() => testAcilisKontrolModeli('karantina'));
    await verildi(k, '10');
    await say(k.id, 9);
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [k.id]))!.id;
    for (const n of [7, 2]) {
      const g = await istek<{ tasinamayan?: number }>('yonetici', 'POST', `/adimli-emirler/${k.id}/is-emirleri/${ie}/fason-gidis`, { adet: n });
      assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
      const d = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: k.ham, miktar: String(n), siparisSatirId: await hizmetSiparisi(firma), fasonIsi: { isEmriId: ie } }] });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
    }
    const t = await istek('yonetici', 'POST', `/adimli-emirler/${k.id}/is-emirleri/${ie}/fason-tamamla`);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar <> 0 AND statu_id IS NOT NULL AND konum_id = (SELECT id FROM stok_konum WHERE kod = 'KABUL')", [k.ham, k.konum]);
    await say(k.id, 9);
    await denkMi(k, 15);
  });

  test('devreye alma: ilerlemiş dokuz parçanın 10 kg’ı elle verilenden, 35 kg’ı stoktan', async () => {
    const k = await fireli('bilesen');
    await verildi(k, '10');
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]))!.id;
    const h = await o().vt.okumaTx((db) => devreyeStokHesabi(db, {
      uretimEmriId: k.id, acilma: '2030-01-01T00:00:00Z', oncekiEmirler: [], secim: { girdiler: new Map(), onler: new Map(), kapanan: new Map(), kapananBitmis: 0, bitmis: null, oncekiDusulmeyen: new Map() },
      girdiler: [{ isEmriId: ie, istasyonId: null, adet: 9 }], onler: [], bitmis: null,
    }));
    assert.deepEqual(h.girdiler.map((g) => [Number(g.ihtiyac), Number(g.verilen), Number(g.miktar)]), [[45, 10, 35]]);
  });

  test('T18: ihtiyaç, başlatma denetimi ve istek fireli kalır; bölünmüş işte de aynı', async () => {
    const k = await fireli('bilesen');
    await verildi(k, '10');
    await basla(k.id); await sayimYaz(k.id, 6);
    const oku = (id: number, ham = k.ham) => o().vt.okumaTx(async (db) => ({ v: (await elleVerilenleriOku(db, [id])).girdi(id, ham), brut: (await emirMalzemeIhtiyaci(db, id))?.map((m) => Number(m.brut)) }));
    const tek = await oku(k.id);
    assert.deepEqual([tek.v?.ihtiyac, tek.v?.cekilen, tek.brut], [binde('49.5'), binde('35'), [49.5]]);
    assert.equal(istasyondanBeklenen(binde('10'), tek.v), binde('4.5'), 'kalan iki parçada beklenen, fire payı kadardır');

    // Bölünmüş işte pay bölmede geçer; iki partiden beklenen toplam da fireli ihtiyacın elle verilmeyenidir.
    const b = await fireli('bilesen');
    await verildi(b, '10');
    const [x, y] = await dagit(b.id, [6, 3]) as [number, number];
    const [ox, oy] = [await oku(x, b.ham), await oku(y, b.ham)];
    assert.deepEqual([ox.brut, oy.brut], [[33], [16.5]]);
    assert.equal(istasyondanBeklenen(binde('33'), ox.v) + istasyondanBeklenen(binde('16.5'), oy.v), binde('39.5'));
  });

  test('dallı rotada hatalı parça rework ile sürer: rework adımının sayımı malzeme çekmez, dokuz parça yine 45 kg', async () => {
    for (const [elle, kalan] of [['10', 15], ['45', 15], ['49.5', 10.5]] as const) {
      const k = await fireli('yok', rota(true));
      await verildi(k, elle);
      await basla(k.id); await sayimYaz(k.id, 4);
      const h = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
      assert.deepEqual([h.durum, h.govde.kolAcildi], [200, true], JSON.stringify(h.govde));
      await tx((db) => hataliKarariVer(db, kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
      const kol = h.govde.hedefEmir.id;
      const once = await stok(k.ham);
      await say(kol, 1);
      assert.deepEqual(await stok(k.ham), once, 'rework adımı');
      await sayimYaz(k.id, 3);
      await say(kol, 1);
      assert.equal((await stok(k.ham))['null'], kalan, `elle ${elle}`);
    }
  });

  test('dallı rotada stoğa altısı yansımış ilk adım: birleşme, elle verilenle de yalnız altı parçayı bulur', async () => {
    for (const elle of ['45', '20']) {
      const k = await fireli('yok', rota(true));
      await verildi(k, elle);
      await say(k.id, 9);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 6 WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]);
      await say(k.id, 9);
      await basla(k.id); await sayimYaz(k.id, 5);
      await assert.rejects(sayimYaz(k.id, 1), /bu istasyonda yetmiyor; 5 eksik/);
      await kaldi(k, 15);
    }
  });

  test('karar bekleyen parça çekilmiş sayılır; elle verilen iki kez kullanılmaz', async () => {
    const k = await fireli('bilesen');
    await verildi(k, '45');
    await basla(k.id);
    const once = await stok(k.ham);
    await tx((db) => emirSayim(db, kim('operator'), k.id, { tur: 'saglam', adet: 8 }));
    assert.deepEqual(await stok(k.ham), once, 'hepsi elle verilenden');
    await sayimYaz(k.id, 1, 'hurda');
    assert.equal((await stok(k.ham))['null'], 10);
  });
});
