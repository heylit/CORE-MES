import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimStatusu, sayimCozumKapsaminda, sayimCozumunuHazirla } from '../recete-rota/disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { AYNI, type RotaAdimi, SONA, rotaUygulaOrtami } from './rota-uygula-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5540: rota açık emre uygulanınca korunan adımın malzemesi iki kez istenmez, kaybolmaz (D5); parçası girilmiş adımın son adım oluşu
// değişecekse uygulama reddedilir (D8).
describe('5540: rota uygulanınca malzeme ve son adım (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = rotaUygulaOrtami(verilenOrtami(fasonOrtami('rotauygulamlz')));
  const { basla, denkMi, guncelle, haller, kur, o, say, sayimYaz, sonunaKadar, stok, uygula, yeniRota } = t;
  // Emrin adımlarındaki reçete miktarı: OP numarası -> birim miktar.
  const miktarlar = async (k: Dizi, malzemeId = k.ham): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ op: number; m: number }>(
    `SELECT i.op_no AS op, b.miktar::float8 AS m FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
      WHERE i.uretim_emri_id = $1 AND b.malzeme_no = $2 ORDER BY i.sira`, [k.id, malzemeId])).map((x) => [x.op, x.m]));
  const satir = (degisenler: string[], ne: RegExp): string => {
    const s = degisenler.find((x) => ne.test(x));
    assert.ok(s, JSON.stringify(degisenler));
    return s;
  };

  describe('K9: malzeme', () => {
    for (const [ad, rota] of [
      ['biten adım yeni rotada yok', [{ ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30' }]],
      ['biten adım duruyor', [{ ad: 'Adım 10', ikinci: 1 }, { ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30' }]],
    ] as [string, RotaAdimi[]][]) test(`malzeme sonraki adıma alınmış, ${ad}: ikinci kez istenmez`, async () => {
      const k = await kur();
      await say(k.id, 9);
      assert.match(satir(await guncelle(k, rota), /istenir/), /^OP 20: \S+ OP 10 adımında girdi, 5 yerine 0 istenir$/);
      assert.deepEqual(await miktarlar(k), { 10: 5 });
      await sonunaKadar(k.id);
      await denkMi(k);
    });

    test('miktar artmışsa yalnız fark istenir; ikinci uygulama düşümü yinelemez', async () => {
      const k = await kur({ stok: '63' });
      await say(k.id, 9);
      const rota: RotaAdimi[] = [{ ad: 'Adım 10', ikinci: 1 }, { ad: 'Adım 20', ham: 7 }, { ad: 'Adım 30' }];
      assert.match(satir(await guncelle(k, rota), /istenir/), /7 yerine 2 istenir/);
      assert.deepEqual(await miktarlar(k), { 10: 5, 20: 2 });
      await guncelle(k, rota.map((a) => ({ ...a, sure: 2 })));
      assert.deepEqual(await miktarlar(k), { 10: 5, 20: 2 });
      await sonunaKadar(k.id);
      await denkMi(k);
    });

    test('düşüm yapılan adım bittikten sonra uygulama öteki adımın gerçek ihtiyacını silmez', async () => {
      const k = await kur({ stok: '72' });
      await say(k.id, 9);
      const rota: RotaAdimi[] = [{ ad: 'Adım 10', ikinci: 1 }, { ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30', ham: 3 }];
      await guncelle(k, rota);
      assert.deepEqual(await miktarlar(k), { 10: 5, 30: 3 });
      await say(k.id, 9);
      await guncelle(k, rota.map((a) => ({ ...a, sure: 2 })));
      assert.deepEqual(await miktarlar(k), { 10: 5, 30: 3 });
      await sonunaKadar(k.id);
      await denkMi(k);
    });

    test('adım sürerken de düşer', async () => {
      const k = await kur();
      await basla(k.id);
      await sayimYaz(k.id, 3);
      await guncelle(k, [{ ad: 'Adım 10', ikinci: 1 }, { ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30' }]);
      await sayimYaz(k.id, 5);
      await t.bitir(k.id);
      await sonunaKadar(k.id);
      await denkMi(k);
    });

    test('ikameli malzeme rotadaki asıl kartıyla sayılır', async () => {
      const k = await kur();
      const ana = k.ikinci;
      await o().sahip.sorgu("INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id) VALUES ($1, $2, $3, 'elle', $4)", [k.id, ana, k.ham, t.yonetici()]);
      await say(k.id, 9);
      await guncelle(k, [{ ad: 'Adım 20', ikinci: 5 }, { ad: 'Adım 30' }]);
      assert.deepEqual([await miktarlar(k), await miktarlar(k, ana)], [{ 10: 5 }, {}]);
      await sonunaKadar(k.id);
      await denkMi(k);
    });

    test('ters taşıma: malzeme bekleyen adımdan biten adıma alınmış; bekleyen adımda kalır, ikinci uygulamada da', async () => {
      for (const kalkar of [false, true]) {
        const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20, ikinci: '2' }, { op: 30 }] });
        await say(k.id, 9);
        const rota: RotaAdimi[] = [{ ad: 'Adım 10', ham: 5, ikinci: 2 }, ...(kalkar ? [] : [{ ad: 'Adım 20' }]), { ad: 'Adım 30' }];
        const op = kalkar ? 30 : 20;
        assert.match(satir(await guncelle(k, rota), /istenir/), new RegExp(`^OP ${op}: \\S+ bu adımda istenir \\(2\\), rotada OP 10 adımında ama o adım başlamıştı$`));
        await guncelle(k, rota.map((a) => ({ ...a, sure: 2 })));
        assert.deepEqual(await miktarlar(k, k.ikinci), { [op]: 2 });
        await sonunaKadar(k.id);
        await denkMi(k);
        assert.deepEqual(await stok(k.ikinci), {}, 'ikinci malzeme bir kez harcanır');
      }
    });

    test('başlamış adımın kendi miktarı artmışsa dokunulmaz; başlamamış emirde rotanınki yazılır', async () => {
      const k = await kur();
      await say(k.id, 9);
      assert.deepEqual((await guncelle(k, [{ ad: 'Adım 10', ham: 7 }, { ad: 'Adım 20' }, { ad: 'Adım 30' }])).filter((x) => /istenir/.test(x)), []);
      assert.deepEqual(await miktarlar(k), { 10: 5 });
      const m = await kur();
      assert.deepEqual((await guncelle(m, [{ ad: 'Adım 10', ikinci: 1 }, { ad: 'Adım 20', ham: 7 }, { ad: 'Adım 30' }])).filter((x) => /istenir/.test(x)), []);
      assert.deepEqual(await miktarlar(m), { 20: 7 });
    });
  });

  test('K10: emirde değiştirilmiş süre bugünkü gibi rotanınkine döner ve sonuç satırında yazar', async () => {
    const k = await kur();
    await say(k.id, 9);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 9 WHERE uretim_emri_id = $1 AND op_no = 20', [k.id]);
    assert.match(satir(await guncelle(k), /OP 20/), /birim süre 9 dk → 2 dk/);
  });

  describe('D8: son adım', () => {
    const hali = async (k: Dizi) => JSON.stringify([await stok(k.ham), await t.urunStogu(k.id), await o().sahip.sorgu(
      'SELECT op_no, sira, durum, ad, statu_revizyonu_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.id]), await o().sahip.tek('SELECT kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $1', [k.id])]);
    const reddedilir = async (k: Dizi, rota: RotaAdimi[], ileti: string): Promise<void> => {
      await yeniRota(k, rota);
      const once = await hali(k);
      const c = await uygula(k.id);
      assert.deepEqual([c.durum, c.govde.mesaj], [409, ileti]);
      assert.equal(await hali(k), once, 'stok ve emir değişmez');
    };
    const basla3 = async (k: Dizi, onceki: number): Promise<void> => {
      for (let n = 0; n < onceki; n += 1) await say(k.id, 9);
      await basla(k.id);
      await sayimYaz(k.id, 2);
    };

    test('K15: son adımı sayılmış emrin sonuna adım eklenmez', async () => {
      const k = await kur();
      await basla3(k, 2);
      await reddedilir(k, SONA, 'OP 30: 3 parça ürün olarak girdi, sonuna adım eklenemez. Emri bu rotayla bitirin.');
    });

    test('K16: parçası sayılmış ya da bitmiş adım son adım hâline gelmez', async () => {
      const k = await kur();
      await basla3(k, 1);
      await reddedilir(k, [AYNI[0]!, AYNI[1]!], 'OP 20: 3 parça sonraki adımı bekliyor, OP 30 bu emirden çıkarılamaz. Emri bu rotayla bitirin.');
      const m = await kur();
      await say(m.id, 9);
      await say(m.id, 9);
      await reddedilir(m, [AYNI[0]!, AYNI[1]!], 'OP 20: 9 parça sonraki adımı bekliyor, OP 30 bu emirden çıkarılamaz. Emri bu rotayla bitirin.');
    });

    test('K17: başlamış ama parçası girilmemiş son adımın arkasına adım eklenir; parça ham maddeye dönmez', async () => {
      const k = await kur();
      await basla3(k, 2);
      await sayimYaz(k.id, -3);
      await guncelle(k, SONA);
      await sayimYaz(k.id, 9);
      await t.bitir(k.id);
      assert.deepEqual(await haller(k.ham), { 'Adım 30/B': 45 });
      await sonunaKadar(k.id);
      await denkMi(k);
      assert.equal(await t.urunStogu(k.id), 9);
    });

    const DAL: RotaAdimi[] = [
      { ad: 'Adım 10', ham: 5, dal: 'A', oncul: [] }, { ad: 'Adım 20', dal: 'A', oncul: [10] }, { ad: 'Adım 25', ikinci: 2, dal: 'B', oncul: [] },
      { ad: 'Adım 30', oncul: [20, 25], birlesen: ['A', 'B'] },
    ];
    const dalli = () => kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }] });
    test('K18: dallı rotada paralel dalın değişmesi ret vermez; birleşen son adımın arkasına adım verir', async () => {
      const k = await dalli();
      await say(k.id, 9, 0, 10);
      await say(k.id, 9, 0, 20);
      await guncelle(k, DAL.map((a) => (a.ad === 'Adım 25' ? { ...a, sure: 4 } : a)));
      await say(k.id, 9, 0, 25);
      await say(k.id, 9, 0, 30);
      await denkMi(k);
      const m = await dalli();
      for (const op of [10, 20, 25]) await say(m.id, 9, 0, op);
      await basla(m.id, 30);
      await sayimYaz(m.id, 2);
      await reddedilir(m, [...DAL, { ad: 'Yeni', oncul: [30] }], 'OP 30: 3 parça ürün olarak girdi, sonuna adım eklenemez. Emri bu rotayla bitirin.');
    });

    test('K20: fasondan dönmüş parça da sayılmış parçadır', async () => {
      const urunuyle = async (x: FasonIsi) => ({ malzemeId: (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m });
      const x = await t.isKur({ fasonOp: 30 });
      await say(x.k.id, 9);
      await say(x.k.id, 9);
      assert.equal((await t.gidisYaz(x, 9)).durum, 200);
      assert.equal((await t.donus(x, 5, await urunuyle(x))).durum, 200);
      const fasonlu = (op: number): RotaAdimi[] => AYNI.map((a) => (a.ad === `Adım ${op}` ? { ad: a.ad, fason: x.firma } : a));
      await reddedilir(x.k, [...fasonlu(30), { ad: 'Yeni' }], 'OP 30: 5 parça ürün olarak girdi, sonuna adım eklenemez. Emri bu rotayla bitirin.');
      const y = await t.isKur();
      await say(y.k.id, 9);
      assert.equal((await t.gidisYaz(y, 9)).durum, 200);
      assert.equal((await t.donus(y, 5)).durum, 200);
      await reddedilir(y.k, [AYNI[0]!, { ad: 'Adım 20', fason: y.firma }], 'OP 20: 5 parça sonraki adımı bekliyor, OP 30 bu emirden çıkarılamaz. Emri bu rotayla bitirin.');
    });

    test('K7: parça firmadayken uygulanır; dönüş parçayı fason adımın yeni hâline yazar, iş biter', async () => {
      const x = await t.isKur();
      await say(x.k.id, 9);
      assert.equal((await t.gidisYaz(x, 9)).durum, 200);
      await guncelle(x.k, [AYNI[0]!, { ad: 'Adım 20', fason: x.firma }, { ad: 'Adım 30', sure: 2 }]);
      assert.equal((await t.donus(x, 9)).durum, 200);
      assert.equal(await t.tamamla(x), 200);
      assert.deepEqual(await haller(x.k.ham), { 'Adım 20/B': 45 });
      await t.istasyonaAl(x);
      await sonunaKadar(x.k.id);
      await denkMi(x.k);
    });
  });

  test('K13: rota uygulanmış emir ve kol çoğalınca statü çözümü daha çok sorgu istemez; parça her birinde eski hâlinde bulunur', async () => {
    const isler: Dizi[] = [];
    for (let n = 0; n < 4; n += 1) {
      const k = await kur();
      await say(k.id, 9);
      await guncelle(k);
      isler.push(k, { ...k, id: await t.kolAyir(k.id, 2, 3) });
    }
    const coz = async (emirler: readonly number[]): Promise<{ sorgu: number; haller: (string | null)[] }> => {
      let sorgu = 0;
      const bulunan: (number | null)[] = [];
      await t.tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') sorgu += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        } });
        await sayimCozumKapsaminda(sayan, async () => {
          await sayimCozumunuHazirla(sayan, emirler);
          for (const id of emirler) {
            const e = isler.find((x) => x.id === id)!;
            bulunan.push(await adimStatusu(sayan, { malzemeNo: urunler.get(e.ham)!, opNo: 10, uretimEmriId: id }) as number | null);
          }
        });
      });
      const harf = new Map((await o().sahip.sorgu<{ id: number; h: string }>('SELECT s.id, r.harf AS h FROM recete_rota_statu s JOIN rota_revizyonu r ON r.id = s.rota_revizyonu_id')).map((x) => [x.id, x.h]));
      return { sorgu, haller: bulunan.map((x) => (x === null ? null : harf.get(x) ?? null)) };
    };
    const urunler = new Map<number, number>();
    for (const k of isler) urunler.set(k.ham, (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [k.id]))!.m);
    const kollar = isler.filter((_, n) => n % 2 === 1).map((k) => k.id);
    const bir = await coz(kollar.slice(0, 1)), dort = await coz(kollar);
    assert.deepEqual([bir.haller, dort.haller], [['A'], ['A', 'A', 'A', 'A']]);
    assert.ok(bir.sorgu > 0, 'ölçüm boş');
    assert.equal(dort.sorgu, bir.sorgu);
  });
});
