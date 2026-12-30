import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { adimliEmirCevabi, arsivOnizlemeCevabi, kapanisCevabi, telafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ustDonusCozuculeriKaydet, type UstDonusCozuculeri } from './birlestirme-baglari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hataliOrtami } from './hatali-ortak.test.ts';
import { hataliKarariVer } from './hatali-parca.ts';
import { reworkAdimiYaz } from './is-emri-servis.ts';
import { KAPAT_DAL_SURUYOR, KAPAT_DURMADI } from './kurallar.ts';

// 5326: sıradaki adımına parça kalmayan emri planlama kapatır (1064, 1079 a). Komutlar uçtan geçer: yetki ve sürüm dahil. Veriler uydurmadır.
describe('uretim-emirleri parçası kalmayan emri kapatma (5326; gerçek PostgreSQL)', () => {
  const { adim, hatali, ikinciAdimda, istasyon, istek, kim, o, op, projeId, rev, tx, urunNo, yonetici } = hataliOrtami('uretim_emir_kapat');
  const karar = (kayitId: number, k: 'kabul' | 'rework' | 'hurda' | 'red') => tx((db) => hataliKarariVer(db, yonetici(), kayitId, { karar: k, not: null, ncrKimlik: null }));
  const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
  const surumu = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const emri = (id: number) => o().sahip.tek<{ durum: string; saglam: number | null }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [id]);
  const adimlari = async (id: number) => (await o().sahip.sorgu<{ op: number; durum: string; saglam: number | null }>(
    'SELECT op_no AS op, durum, saglam_adet AS saglam FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((x) => [x.op, x.durum, x.saglam]);
  const say = async (sql: string, p: unknown[]) => (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, p))!.n;
  const kapat = async (id: number, surum?: number) => istek<{ mesaj?: string }>('planlama_proje', 'POST', `/adimli-emirler/${id}/kapat`, { surum: surum ?? await surumu(id) });
  const kapanir = async (id: number) => {
    const c = await kapat(id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await emri(id), { durum: 'bitti', saglam: 0 });
    assert.ok((await adimlari(id)).every((a) => a[1] === 'tamam'), 'bekleyen adım kalmaz');
    const k = await istek('planlama_proje', 'GET', `/adimli-emirler/${id}/kapanis`);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    return kapanisCevabi.parse(k.govde);
  };
  const kapanmaz = async (id: number, mesaj: string) => {
    const once = [await emri(id), await adimlari(id), await surumu(id)];
    const c = await kapat(id);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, mesaj]);
    assert.deepEqual([await emri(id), await adimlari(id), await surumu(id)], once, 'ret emre ve adımlara dokunmaz');
  };
  const telafi = async (id: number) => {
    const c = await istek('planlama_proje', 'GET', `/adimli-emirler/${id}/telafi`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const d = telafiDurumuCevabi.parse(c.govde);
    return [d.onerilen, d.engel];
  };
  // Kapatma penceresinin "stokta kalır" satırı.
  const birlesmeBekleyen = async (id: number) => adimliEmirCevabi.parse((await istek('planlama_proje', 'GET', `/adimli-emirler/${id}`)).govde).emir.birlesmeBekleyen;
  const isEmri = async (id: number, opNo: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, opNo]))!.id;
  const duran = async (adet = 3) => {
    const { id } = await ikinciAdimda(adet, 0);
    await karar((await hatali(id, adet)).kayitId, 'hurda');
    return { id, ie3: await isEmri(id, 30) };
  };
  const adimiBitir = async (id: number, ie: number, makine: number, adet: number) => {
    await tx((db) => emirBaslat(db, op(), id, [makine], undefined, ie));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie }));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici().id, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: adet - 1 }, { isEmriId: ie }));
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie));
  };

  test('parçası kalmayan emir kapanır: sağlam 0, kapanış onayda; öbür rol 403, eski sürüm ve ikinci basış 409; telafi önerisi aynı kalır', async () => {
    const { id } = await duran();
    assert.deepEqual(await birlesmeBekleyen(id), [], 'düz rotada sıradaki adımı bekleyen parça yok');
    const [once, surum] = [await telafi(id), await surumu(id)];
    assert.deepEqual(once, [3, null]);
    assert.equal((await istek('operator', 'POST', `/adimli-emirler/${id}/kapat`, { surum })).durum, 403);
    assert.equal((await kapat(id, surum - 1)).durum, 409);
    const c = await Promise.all([kapat(id, surum), kapat(id, surum)]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], 'aynı anda iki basış tek kapanış yazar');
    assert.deepEqual([await emri(id), await adimlari(id)], [{ durum: 'bitti', saglam: 0 }, [[10, 'tamam', 3], [20, 'tamam', 0], [21, 'tamam', 0]]]);
    assert.equal(await say('uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [id]), 1);
    assert.deepEqual(await telafi(id), once);
  });

  test('sayılmış parçası olan, karar bekleyen ya da rework\'teki emir kapanmaz (T5)', async () => {
    const suren = await ikinciAdimda(5, 2);
    await kapanmaz(suren.id, KAPAT_DURMADI);
    const bekleyen = await ikinciAdimda(5, 0);
    await hatali(bekleyen.id, 5);
    await kapanmaz(bekleyen.id, KAPAT_DURMADI);
    const rw = await ikinciAdimda(5, 0);
    await karar((await hatali(rw.id, 5)).kayitId, 'rework');
    await kapanmaz(rw.id, KAPAT_DURMADI);
  });

  test('dallı rota: öteki dal bitmeden kapanmaz; yalnız birleşme kalınca kapanır, öteki dalın sayımı durur (T1, T2)', async () => {
    const m = [await istasyon(), await istasyon(), await istasyon(), await istasyon(), await istasyon()].map((x) => x.makine) as [number, number, number, number, number];
    const adimlar: IsEmriGirdisi[] = [
      adim(1, m[0], { dal: 'A', onculler: [] }), adim(2, m[1], { dal: 'A', onculler: [bekle(10)] }),
      adim(3, m[2], { dal: 'B', onculler: [] }), adim(4, m[3], { dal: 'B', onculler: [bekle(30)] }), adim(5, m[4], { onculler: [bekle(20), bekle(40)] }),
    ];
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), { malzemeNo: urunNo(), adet: 2, teslim: null, kaynakRotaRevizyonId: rev(), isEmirleri: adimlar, projeId: projeId() }));
    const [ie1, , ie3, ie4] = r.isEmriIdleri as [number, number, number, number, number];
    const id = r.uretimEmriId;
    await tx((db) => emirBaslat(db, op(), id, [m[0]], undefined, ie1));
    await karar((await hatali(id, 2, { isEmriId: ie1 })).kayitId, 'hurda');
    await kapanmaz(id, KAPAT_DAL_SURUYOR);
    await adimiBitir(id, ie3, m[2], 2);
    await kapanmaz(id, KAPAT_DAL_SURUYOR);
    await tx((db) => emirBaslat(db, op(), id, [m[3]], undefined, ie4));
    await kapanmaz(id, KAPAT_DAL_SURUYOR);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie4 }));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici().id, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie4 }));
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie4));
    assert.deepEqual(await birlesmeBekleyen(id), [{ opNo: 40, ad: 'Adım 4', adet: 2 }]);
    await kapanir(id);
    assert.deepEqual(await adimlari(id), [[10, 'tamam', 0], [11, 'tamam', 0], [30, 'tamam', 2], [40, 'tamam', 2]], 'A dalının ve birleşmenin yapılmamış adımı kalkar');
  });

  test('hazırlığı işaretlenmiş ya da muaf tutulmuş bekleyen adım kapatmayı engellemez; adım sayımsız biter, kaydı durur (T3)', async () => {
    const isaretli = await duran();
    await o().sahip.sorgu("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad) VALUES ($1, $2, 1, 'ORN çapak al')", [isaretli.id, isaretli.ie3]);
    await o().sahip.sorgu("INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay) SELECT id, $2, 'tamamla' FROM emir_adimi WHERE is_emri_id = $1", [isaretli.ie3, yonetici().id]);
    await kapanir(isaretli.id);
    assert.deepEqual((await adimlari(isaretli.id)).at(-1), [30, 'tamam', 0]);
    assert.equal(await say('emir_adimi_olayi x JOIN emir_adimi a ON a.id = x.adim_id WHERE a.is_emri_id = $1', [isaretli.ie3]), 1);

    const muaf = await duran();
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_muafiyeti (uretim_emri_id, is_emri_id, madde, kisi_id, gerekce) VALUES ($1, $2, 'cnc', $3, 'ORN gerekçe')", [muaf.id, muaf.ie3, yonetici().id]);
    await kapanir(muaf.id);
    assert.deepEqual((await adimlari(muaf.id)).at(-1), [30, 'tamam', 0]);
    assert.equal(await say('uretim_emirleri_hazirlik_muafiyeti WHERE is_emri_id = $1', [muaf.ie3]), 1);

    // Adımla birlikte silinecek hazırlık onayı, elle yazılan durum ve son durum notu, bağını yitirecek yoldaki teslim de kayıttır.
    for (const [tablo, sql] of [
      ['uretim_emirleri_hazirlik_onayi', "INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, gerekce, kisi_id) VALUES ($1, 'cnc', 'onay', 'eksik', 'ORN gerekçe', $2)"],
      ['uretim_emirleri_adim_statusu', "INSERT INTO uretim_emirleri_adim_statusu (is_emri_id, olay, statu, aciklama, kisi_id) VALUES ($1, 'kaldir', NULL, 'ORN açıklama', $2)"],
      ['uretim_emirleri_adim_son_durum', "INSERT INTO uretim_emirleri_adim_son_durum (is_emri_id, metin, kisi_id) VALUES ($1, 'ORN not', $2)"],
    ] as const) {
      const e = await duran();
      await o().sahip.sorgu(sql, [e.ie3, yonetici().id]);
      await kapanir(e.id);
      assert.deepEqual((await adimlari(e.id)).at(-1), [30, 'tamam', 0], tablo);
      assert.equal(await say(`${tablo} WHERE is_emri_id = $1`, [e.ie3]), 1, tablo);
    }

    const yolda = await duran();
    const [k1, k2] = await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_konum ORDER BY id LIMIT 2');
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id, is_emri_id)
       VALUES ('ORN-5326', 'ORN-5326', $1, 1, $2, $3, $4, $5, $6)`, [urunNo(), k1!.id, k2!.id, yonetici().id, yolda.id, yolda.ie3]);
    await kapanir(yolda.id);
    assert.equal(await say('stok_teslim WHERE is_emri_id = $1', [yolda.ie3]), 1);

    // İşaretlenmemiş kontrol listesi kayıt değildir: adım listesiyle kalkar.
    const listeli = await duran();
    await o().sahip.sorgu("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad) VALUES ($1, $2, 1, 'ORN çapak al')", [listeli.id, listeli.ie3]);
    await kapanir(listeli.id);
    assert.deepEqual((await adimlari(listeli.id)).map((a) => a[0]), [10, 20, 21]);
  });

  test("rework'te de hepsi hurda olan emir kapanır: tekrar adımı sayımsız biter, öteki kalkar, kapanışta adım eksiği görünmez (T6)", async () => {
    const { id } = await ikinciAdimda(4, 0);
    await karar((await hatali(id, 4)).kayitId, 'rework');
    const rw = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework' ORDER BY sira LIMIT 1", [id]))!.id;
    const tipId = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'HI-T'"))!.id;
    const neden = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HI-TK'"))!.id;
    const { makine } = await istasyon();
    await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), id, rw, {
      surum: await surumu(id), ad: 'ORN rework', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '5', birimSureDk: '1', terminGun: null,
    }));
    await tx((db) => emirBaslat(db, op(), id, [makine], undefined, rw));
    await tx((db) => emirSayim(db, op(), id, { tur: 'hurda', adet: 4, hurdaNedeniId: neden }, { isEmriId: rw }));
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, rw));
    const tekrar = (await o().sahip.tek<{ id: number }>('SELECT tekrar_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 AND tekrar_is_emri_id IS NOT NULL', [id]))!.id;
    const son = await isEmri(id, 30);
    const k = await kapanir(id);
    assert.equal(k.maddeler.find((x) => x.madde === 'is-emirleri')?.durum, 'tamam');
    assert.deepEqual([await say("uretim_emirleri_is_emri WHERE id = $1 AND saglam_adet = 0", [tekrar]), await say('uretim_emirleri_is_emri WHERE id = $1', [son])], [1, 0]);
  });

  describe('fason adımı bekleyen emir (T4)', () => {
    let bag: UstDonusCozuculeri | null | undefined;
    after(() => { if (bag !== undefined) ustDonusCozuculeriKaydet(bag); });
    const siparisle = (l: Awaited<ReturnType<UstDonusCozuculeri['tedarikler']>>) => {
      const onceki = ustDonusCozuculeriKaydet({ tedarikler: () => Promise.resolve(l), acikGidisVar: () => Promise.resolve(false), uretimLotuVar: () => Promise.resolve(false) });
      if (bag === undefined) bag = onceki;
    };
    const fasonlu = async () => {
      const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [yonetici().id]))!.id;
      const m = (await istasyon()).makine;
      const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), { malzemeNo: urunNo(), adet: 2, teslim: null, kaynakRotaRevizyonId: rev(), projeId: projeId(), isEmirleri: [
        adim(1, m), adim(2, m, { kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 }), adim(3, m)] }));
      await tx((db) => emirBaslat(db, op(), r.uretimEmriId));
      await karar((await hatali(r.uretimEmriId, 2)).kayitId, 'hurda');
      return { id: r.uretimEmriId, fason: r.isEmriIdleri[1]! };
    };

    test('açık siparişi olan fason adım kapatmayı durdurur ve siparişi söyler', async () => {
      const { id, fason } = await fasonlu();
      siparisle([{ isEmriId: fason, asama: 'siparis', talepNo: 'ORN-TLP-1', siparisNo: 'ORN-SAS-1' }]);
      await kapanmaz(id, 'OP 20 fason adımının açık siparişi var (ORN-SAS-1); emri kapatmadan önce sipariş kapatılmalı ya da iptal edilmeli.');
    });

    test('siparişi olmayan fason adım silinmez: sayımsız biter, dış işlem belgesi yerinde kalır', async () => {
      const { id, fason } = await fasonlu();
      siparisle([{ isEmriId: fason, asama: 'talep', talepNo: 'ORN-TLP-2', siparisNo: null }]);
      const belge = await say('uretim_emirleri_dis_islem_emri WHERE is_emri_id = $1', [fason]);
      assert.equal(belge, 1);
      const k = await kapanir(id);
      assert.deepEqual(await adimlari(id), [[10, 'tamam', 0], [11, 'tamam', 0], [20, 'tamam', 0]]);
      assert.equal(await say('uretim_emirleri_dis_islem_emri WHERE is_emri_id = $1', [fason]), belge);
      assert.notEqual(k.maddeler.find((x) => x.madde === 'fason')?.durum, 'eksik');
    });
  });

  test('kapanınca emrin ayırması ve açık malzeme isteği kalkar (T7)', async () => {
    const { id } = await duran();
    const ham = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hi-dnm-ham', 'hammadde', 'HI-DNM-', 2, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'hi-dnm-ham', com: { ad: 'Deneme hammadde' } }), yonetici().id]))!.no;
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 5)', [ham, id]);
    await kapanir(id);
    assert.equal(await say('stok_rezerve WHERE uretim_emri_id = $1', [id]), 0);
  });

  test('arşiv penceresi: telafisi açılmamış adet ilk uyarıdır; eksik yoksa, adet zaten telafide ya da telafi açılamıyorsa yazmaz', async () => {
    const uyarilar = async (id: number): Promise<string[]> => {
      const c = await istek('planlama_proje', 'GET', `/adimli-emirler/${id}/arsiv-onizleme`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return arsivOnizlemeCevabi.parse(c.govde).uyarilar;
    };
    const telafiUyarisi = (l: readonly string[]) => l.filter((x) => x.includes('telafi'));
    const { id } = await duran(3);
    assert.equal((await uyarilar(id))[1], '3 adet için telafi emri açılmadı; arşive alınca açılamaz.');
    assert.deepEqual(telafiUyarisi(await uyarilar((await ikinciAdimda(3, 1)).id)), [], 'hurda yok');
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, telafi_kaynak_emir_id)
       VALUES ('ORN-TLF-1', 'P', 'Deneme', 3, $1, $2, 'telafi', $3)`, [yonetici().id, urunNo(), id]);
    assert.deepEqual(telafiUyarisi(await uyarilar(id)), [], 'telafisi açılmış');
  });
});
