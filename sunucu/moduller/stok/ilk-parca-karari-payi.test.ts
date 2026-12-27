// 5327: ilk parça kararı yalnız kendi işinin parçasını çevirir. Aynı parçadan iki iş birden karar bekler; ölçü yer ve kalite başına bakiyedir,
// toplam ve defter denkliği bu hatada temiz görünür. B hep önce sayar: satırı eskidir, süzülmezse karar önce ona yazılır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ilkParcaKararIzleri } from './karar-izi.ts';
import { kararPayi } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

describe('İlk parça kararı işin kendi payına yazılır', () => {
  const { alindi, basla, denge, emirAc, gonder, isEmriNo, istasyon, kisi, kolAyir, makineEkle, o, statu, tx, yeniFreze, yer } = ayrilanParcaOrtami('ilk_parca_payi');
  const bekleyen = async (e: Emir, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true }));
  };
  const karar = async (e: Emir, ne: 'onay' | 'ret'): Promise<void> => {
    const y = await kisi('yonetici');
    await tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, ne));
    await denge();
  };
  // Karar doğru parçaya yazıldıysa Defter farkları'nda iz görünmez, parçayı kim taşımış olursa olsun.
  const izsiz = async (): Promise<void> => { assert.deepEqual((await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === yer.hm), []); };
  // Yerdeki OP 10 parçası, kalite başına (yola çıkan gönderenin satırındadır).
  const yerde = async (konum: number): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ k: string; m: number }>(
    'SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0 GROUP BY 1', [yer.hm, konum, statu.get(10)])).map((r) => [r.k, r.m]));
  const hamTasi = async (e: Emir, hedef: number, adet: number): Promise<void> => {
    const y = await kisi('yonetici');
    await tx(async (db) => {
      const satir = { malzemeId: yer.hm, partiId: e.parti, statuId: null, kaliteDurumu: 'serbest' as const };
      await bakiyeDegistir(db, { ...satir, konumId: e.ist.konum, fark: BigInt(adet) * -1000n });
      await bakiyeDegistir(db, { ...satir, konumId: hedef, fark: BigInt(adet) * 1000n });
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, partiId: e.parti, partiSecimi: 'kisi', miktar: String(adet), kisiId: y.id, aciklama: 'ORN', kaynakKonumId: e.ist.konum, hedefKonumId: hedef }));
    });
  };
  // B 4, sonra A 8 parça sayar; ikisi de karar bekler.
  const ikiIs = async (g: { ayniYer?: true; ayniLot?: true } = {}): Promise<[Emir, Emir]> => {
    await yeniFreze();
    const a = await emirAc(20);
    const b = await emirAc(20, g.ayniYer === true ? { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti } : g.ayniLot === true ? { parti: a.parti } : {});
    if (g.ayniLot === true) await hamTasi(a, b.ist.konum, 10);
    await basla(b.id);
    await bekleyen(b, 4);
    await basla(a.id);
    await bekleyen(a, 8);
    return [a, b];
  };

  for (const [ilk, sonra] of [['ret', 'onay'], ['onay', 'ret']] as const) {
    const hal = { onay: 'serbest', ret: 'red' } as const;
    test(`iki iş ayrı istasyonda: A ${ilk}, sonra B ${sonra}; her işin parçası kendi kararını alır`, async () => {
      const [a, b] = await ikiIs();
      await karar(a, ilk);
      assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ [hal[ilk]]: 8 }, { karar_bekliyor: 4 }]);
      await karar(b, sonra);
      assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ [hal[ilk]]: 8 }, { [hal[sonra]]: 4 }]);
    });
  }

  test("A'nın 3'ü sonraki istasyonda teslim alınmış: karar orada da yazılır, B bekler", async () => {
    const [a, b] = await ikiIs();
    await alindi(await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' }), 3);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum), await yerde(b.ist.konum)], [{ red: 5 }, { red: 3 }, { karar_bekliyor: 4 }]);
  });

  test("A'nın 3'ü yolda: karar yoldakini de çevirir, B'nin parçasına geçmez; B kendi kararını alır", async () => {
    const [a, b] = await ikiIs();
    await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' });
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ red: 8 }, { karar_bekliyor: 4 }]);
    await karar(b, 'onay');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ red: 8 }, { serbest: 4 }]);
  });

  test("aynı istasyon ve aynı satın alma lotu: tek satırdan A'nın adedi red, B'ninki serbest; A'nın 3'ü yolda", async () => {
    const [a, b] = await ikiIs({ ayniYer: true });
    assert.deepEqual(await yerde(a.ist.konum), { karar_bekliyor: 12 });
    await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' });
    await karar(a, 'ret');
    assert.deepEqual(await yerde(a.ist.konum), { red: 8, karar_bekliyor: 4 });
    await karar(b, 'onay');
    assert.deepEqual(await yerde(a.ist.konum), { red: 8, serbest: 4 });
  });

  // Bekleyen OP 10 parçası verilen işin adıyla (null: adsız) taşınır; hedef yoksa sarf edilir.
  const goturur = async (kim: Emir | null, sahibi: Emir, adet: number, hedef: number | null): Promise<void> => {
    const y = await kisi('yonetici');
    const satir = { malzemeId: yer.hm, partiId: sahibi.parti, statuId: statu.get(10)!, kaliteDurumu: 'karar_bekliyor' as const };
    await tx(async (db) => {
      await hareketYaz(db, hareket({
        ...(hedef === null ? { tur: 'cikis', cikisNedeni: 'uretime_sarf' } : { tur: 'transfer', hedefKonumId: hedef, hedefStatuId: satir.statuId, hedefKaliteDurumu: 'karar_bekliyor' }),
        malzemeId: yer.hm, partiId: sahibi.parti, partiSecimi: 'kisi', miktar: String(adet), kisiId: y.id, aciklama: 'ORN', uretimEmriId: kim?.id ?? null,
        kaynakKonumId: sahibi.ist.konum, kaynakStatuId: satir.statuId, kaynakKaliteDurumu: 'karar_bekliyor',
      }));
      await bakiyeDegistir(db, { ...satir, konumId: sahibi.ist.konum, fark: BigInt(adet) * -1000n });
      if (hedef !== null) await bakiyeDegistir(db, { ...satir, konumId: hedef, fark: BigInt(adet) * 1000n });
    });
  };

  for (const ilk of ['A', 'B'] as const) {
    test(`iki işin parçası da iş adı yazılmadan aynı yerde teslim alınmış, lotlar ayrı: önce ${ilk} kararı`, async () => {
      const [a, b] = await ikiIs();
      await alindi(await gonder(b, 4, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: null }), 4);
      await alindi(await gonder(a, 8, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: null }), 8);
      if (ilk === 'A') { await karar(a, 'ret'); await karar(b, 'onay'); } else { await karar(b, 'onay'); await karar(a, 'ret'); }
      const lotta = async (parti: number) => o().vt.sorgu('SELECT kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2 AND statu_id = $3 AND miktar > 0', [yer.freze.konum, parti, statu.get(10)]);
      assert.deepEqual([await lotta(a.parti), await lotta(b.parti)], [[{ k: 'red', m: 8 }], [{ k: 'serbest', m: 4 }]]);
    });
  }

  for (const ilk of ['A', 'B'] as const) {
    test(`iki işin aynı lottan parçası iş adı yazılmadan aynı yerde teslim alınmış, önce ${ilk} kararı: ikinci karar da tam yazılır`, async () => {
      const [a, b] = await ikiIs({ ayniLot: true });
      await alindi(await gonder(b, 4, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: null }), 4);
      await alindi(await gonder(a, 8, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: null }), 8);
      if (ilk === 'A') { await karar(a, 'ret'); await karar(b, 'onay'); } else { await karar(b, 'onay'); await karar(a, 'ret'); }
      assert.deepEqual(await yerde(yer.freze.konum), { red: 8, serbest: 4 });
    });
  }

  test('iki işin aynı lottan parçası iş adı yazılmadan ayrı yerlere taşınmış: her karar kendi yolunu izler', async () => {
    const [a, b] = await ikiIs({ ayniLot: true });
    assert.equal(a.parti, b.parti);
    const [rafA, rafB] = [await istasyon('talasli'), await istasyon('talasli')];
    await goturur(null, b, 4, rafB.konum);
    await goturur(null, a, 8, rafA.konum);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(rafA.konum), await yerde(rafB.konum)], [{ red: 8 }, { karar_bekliyor: 4 }]);
    await karar(b, 'onay');
    assert.deepEqual([await yerde(rafA.konum), await yerde(rafB.konum)], [{ red: 8 }, { serbest: 4 }]);
  });

  test("A'nın parçasını B kendi adıyla taşımış: taşınan A'nın kararını alır, B'nin kararı yalnız kendi saydığını çevirir", async () => {
    const [a, b] = await ikiIs({ ayniYer: true });
    const raf = await istasyon('talasli');
    await goturur(b, a, 10, raf.konum);
    await karar(b, 'onay');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(raf.konum)], [{ karar_bekliyor: 2 }, { karar_bekliyor: 6, serbest: 4 }]);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(raf.konum)], [{ red: 2 }, { red: 6, serbest: 4 }]);
    await izsiz();
  });

  test("A'nın parçası B'nin adıyla yolda: B'nin kararı B'nin kendi parçasını, A'nınki yoldakini çevirir", async () => {
    const [a, b] = await ikiIs();
    await gonder(a, 8, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: b.id });
    await karar(b, 'onay');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ karar_bekliyor: 8 }, { serbest: 4 }]);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(b.ist.konum)], [{ red: 8 }, { serbest: 4 }]);
  });
  test("A'nın 3'ü yolda, 2'si adsız taşınıp varmış: karar yoldaki 3'ü, yerdeki 3'ü ve varan 2'yi bulur", async () => {
    const [a] = await ikiIs();
    const raf = await istasyon('talasli');
    await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' });
    await goturur(null, a, 2, raf.konum);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(raf.konum)], [{ red: 6 }, { red: 2 }]);
  });
  test("A'nın bekleyen parçasını B harcamış, kendi parçasını aynı yerden taşımış: A'nın kararı B'ninkine geçmez", async () => {
    const [a, b] = await ikiIs({ ayniYer: true });
    const raf = await istasyon('talasli');
    await goturur(b, a, 8, null);
    await goturur(b, a, 4, raf.konum);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(raf.konum)], [{}, { karar_bekliyor: 4 }]);
  });

  test("aynı satırda A'nın önceki kararı onay, yeni 3'ü yolda: yeni karar B'nin bekleyenine geçmez", async () => {
    const [a, b] = await ikiIs({ ayniYer: true });
    await karar(a, 'onay');
    await bekleyen(a, 3);
    await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor' });
    await karar(a, 'ret');
    assert.deepEqual(await yerde(b.ist.konum), { serbest: 8, red: 3, karar_bekliyor: 4 });
  });

  test('üst işin bekleyeni kolun adıyla gönderilmiş: üstün kararı onu orada bulur', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const kol: Emir = { id: await kolAyir(a.id, 6, 30, 1, a.ist), ist: a.ist, parti: a.parti };
    await basla(a.id);
    await bekleyen(a, 8);
    await alindi(await gonder(kol, 8, { kaliteDurumu: 'karar_bekliyor' }), 8);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{}, { red: 8 }]);
    await izsiz();
  });

  test('bölünmüş iş: kolun kararı üst işin bekleyenine, üstünki kolunkine geçmez', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const ist = await istasyon('talasli');
    const kol: Emir = { id: await kolAyir(a.id, 6, 30, 1, ist), ist, parti: a.parti };
    await hamTasi(a, ist.konum, 6);
    assert.ok(await isEmriNo(kol.id, 10) > 0);
    await basla(a.id);
    await bekleyen(a, 8);
    await basla(kol.id);
    await bekleyen(kol, 6);
    await karar(kol, 'ret');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(ist.konum)], [{ karar_bekliyor: 8 }, { red: 6 }]);
    await karar(a, 'onay');
    assert.deepEqual([await yerde(a.ist.konum), await yerde(ist.konum)], [{ serbest: 8 }, { red: 6 }]);
  });

  test("kol üstün parçasını kendi adıyla taşımış, kendi parçasını önce saymış: iki karar da yalnız kendi parçasını çevirir", async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const ist = await istasyon('talasli');
    const kol: Emir = { id: await kolAyir(a.id, 6, 30, 1, ist), ist, parti: a.parti };
    await hamTasi(a, ist.konum, 6);
    await basla(kol.id);
    await bekleyen(kol, 6);
    await basla(a.id);
    await bekleyen(a, 8);
    const raf = await istasyon('talasli');
    await goturur(kol, a, 8, raf.konum);
    await karar(a, 'ret');
    assert.deepEqual([await yerde(raf.konum), await yerde(ist.konum)], [{ red: 8 }, { karar_bekliyor: 6 }]);
    await karar(kol, 'onay');
    assert.deepEqual([await yerde(raf.konum), await yerde(ist.konum)], [{ red: 8 }, { serbest: 6 }]);
    await izsiz();
  });
});

describe('kararPayi', () => {
  const satir = (konumId: number, miktar: number, serbest = miktar, partiId = 1) => ({ konumId, partiId, miktar: String(miktar), serbest: String(serbest) });
  // yurutulen verilmezse net kadardır: iş parçayı orada üretti ya da oraya taşıdı.
  const net = (konumId: number, uretimEmriId: number, n: number, g: { yurutulen?: number; yolda?: number; tasindi?: true; partiId?: number } = {}) =>
    ({ konumId, partiId: g.partiId ?? 1, uretimEmriId, net: String(n), yurutulen: String(g.yurutulen ?? n), yolda: String(g.yolda ?? 0), yerinde: g.tasindi !== true });
  // Taşıma: nereden, nereye, kimin adıyla (verilmezse adsız).
  const yol = (konumId: number, hedefKonumId: number, uretimEmriId: number | null = null, hedefPartiId = 1) => ({ konumId, partiId: 1, hedefKonumId, hedefPartiId, uretimEmriId });
  const al = (...p: Parameters<typeof kararPayi>) => kararPayi(...p).map((x) => [x.konumId, Number(x.alinan) / 1000]);
  const [A, B, KOL] = [1, 2, 3];

  test('işin payı satır sırasına bakmadan önce alınır, istenenle sınırlıdır', () => {
    assert.deepEqual(al([satir(20, 4), satir(10, 8)], [net(20, B, 4), net(10, A, 8)], [], A, 8000n), [[10, 8]]);
    assert.deepEqual(al([satir(20, 4), satir(10, 8)], [net(20, B, 4), net(10, A, 8)], [], A, 5000n), [[10, 5]]);
  });
  test('kaybı yoksa, kaybı varsa da yolu yoksa sahipsiz parçaya geçilmez', () => {
    assert.deepEqual(al([satir(30, 6), satir(10, 8, 5)], [net(10, A, 5)], [yol(10, 30)], A, 8000n), [[10, 5]]);
    assert.deepEqual(al([satir(30, 8)], [net(10, A, 8)], [yol(20, 30)], A, 8000n), []);
  });
  test('kayıp, taşınarak varılan yerlerde aranır (ara yer ve lot değişimi dahil); ortak satırda başka işin payı düşülür', () => {
    assert.deepEqual(al([satir(20, 10), satir(10, 5)], [net(10, A, 8), net(20, B, 4)], [yol(10, 20)], A, 8000n), [[20, 3], [10, 5]]);
    assert.deepEqual(al([satir(20, 6)], [net(10, A, 8), net(20, B, 4)], [yol(10, 20)], A, 8000n), [[20, 2]]);
    assert.deepEqual(al([satir(40, 8)], [net(10, A, 8)], [yol(30, 40), yol(10, 30)], A, 8000n), [[40, 8]]);
    assert.deepEqual(al([satir(40, 8, 8, 2)], [net(10, A, 8)], [yol(10, 40, null, 2)], A, 8000n), [[40, 8]]);
    assert.deepEqual(al([satir(40, 8, 8, 2)], [net(10, A, 8)], [yol(10, 40)], A, 8000n), []);
    assert.deepEqual(al([satir(20, 8)], [net(10, A, 5)], [yol(10, 20)], A, 8000n), [[20, 5]], 'kayıptan fazlası alınmaz');
    assert.deepEqual(al([satir(20, 7), satir(30, 5)], [net(10, A, 5), net(20, A, 3)], [yol(10, 20, A), yol(10, 30)], A, 8000n), [[20, 3], [30, 5]], 'kendi adıyla taşıdığı yerde kaybı aranmaz');
  });
  test('iki işin de parçası adsız taşındıysa her biri kendi yolunda aranır; aynı yere vardıysa ötekinin kaybına kalacak parça alınmaz', () => {
    const netler = [net(10, A, 8), net(20, B, 4)];
    assert.deepEqual(al([satir(30, 4), satir(40, 8)], netler, [yol(20, 30), yol(10, 40)], A, 8000n), [[40, 8]]);
    assert.deepEqual(al([satir(30, 4)], netler, [yol(20, 30), yol(10, 30)], A, 8000n), [], "duran 4 parça B'nin olabilir");
    assert.deepEqual(al([satir(30, 12)], netler, [yol(20, 30), yol(10, 30)], A, 8000n), [[30, 8]]);
  });
  test('kararla bulunmuş kayıp ikinci kez aranmaz: ne öteki işe ayrılır ne işin sonraki kararına eklenir', () => {
    const karardanSonra = [net(10, A, 8), net(30, A, -8, { yurutulen: 0 }), net(20, B, 4)];
    assert.deepEqual(al([satir(30, 4)], karardanSonra, [yol(20, 30), yol(10, 30)], B, 4000n), [[30, 4]]);
    assert.deepEqual(al([satir(30, 4)], [net(10, A, 8), net(30, A, -8, { yurutulen: 0 })], [yol(10, 30)], A, 4000n), [], 'duran 4 parça sahipsiz, işinki sekizi de çevrildi');
  });
  test('başka işin adıyla götürülen parça bulunur, götürenin kendi saydığı alınmaz; götüren de emaneti kendi kararıyla çevirmez', () => {
    const goturdu = [net(10, A, 8), net(10, KOL, -8), net(20, KOL, 8, { tasindi: true }), net(30, KOL, 4)];
    const satirlar = [satir(20, 8), satir(30, 4)];
    assert.deepEqual(al(satirlar, goturdu, [yol(10, 20, KOL)], A, 8000n), [[20, 8]]);
    assert.deepEqual(al([satir(20, 12)], [net(10, A, 8), net(10, KOL, -8), net(20, KOL, 12)], [yol(10, 20, KOL)], A, 9000n), [[20, 8]]);
    assert.deepEqual(al(satirlar, goturdu, [yol(10, 20, KOL)], KOL, 4000n), [[30, 4]]);
    assert.deepEqual(al(satirlar, goturdu, [yol(10, 20, KOL)], KOL, 9000n), [[30, 4]]);
  });
  test('yoldaki parça hiçbir yere varmamıştır: götürenin payından düşülmez, satırda duranı kaybı örtmez', () => {
    assert.deepEqual(al([satir(10, 8, 0), satir(20, 4)], [net(10, A, 8), net(10, B, -8, { yolda: 8 }), net(20, B, 4)], [], B, 4000n), [[20, 4]]);
    assert.deepEqual(al([satir(10, 6, 3), satir(30, 2)], [net(10, A, 5, { yolda: 3 })], [yol(10, 30)], A, 8000n), [[10, 3], [30, 2]]);
  });
  test('başka işin parçayı harcaması götürme değildir: harcayanın aynı yerden taşıdığı kendi parçası alınmaz', () => {
    assert.deepEqual(al([satir(20, 4)], [net(10, A, 8), net(10, KOL, -8, { yurutulen: 0 }), net(20, KOL, 4)], [yol(10, 20, KOL)], A, 8000n), []);
  });
  test('parçası eksilmiş ortak satır en son çevrilir', () => {
    assert.deepEqual(al([satir(10, 4), satir(20, 5)], [net(10, A, 8), net(10, B, 4), net(20, A, 5)], [], A, 5000n), [[20, 5]]);
  });
});
