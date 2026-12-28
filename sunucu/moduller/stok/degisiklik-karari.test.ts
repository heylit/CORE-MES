// 5411: değişiklik emrindeki stok kararı bağlı uygunsuzluk açar, lotu o ayırır. Kabul tablosu planın "Bütün yollar" bölümüdür. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { degisiklikKarariOrtami, type Eco } from './degisiklik-karari-ortak.test.ts';

describe('Değişiklik emrinin stok kararı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = degisiklikKarariOrtami('stok_degisiklik_karari');
  const { ac, alindi, basla, bekler, eco, ekle, emri, etki, gonder, hareketSayisi, ilkParca, istek, kaliteKapatir, karar, kararIste, kayitlari, lotEco, lotNo, lotluEmir, lotta, malKabul, o, olur, satir, sil, yer } = t;
  const acikMi = (k: { govde: Record<string, unknown> | null }) => [k.govde?.durum, k.govde?.mrb];

  test('Hurda: lot kırmızı olur, uygunsuzluk "Karar bekliyor" ile açılır; kalite yazma yetkisi aranmaz, toplam değişmez', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti), lot = await lotNo(e.parti);
    assert.deepEqual([await lotta(e.parti), (await etki(d)).ayrilmayan], [[40, 0, 0], [{ parca: null, miktar: '40' }]]);
    assert.equal((await istek('depo', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-depo/yaz', { govde: { no: 'orn-depo', durum: 'Açık' }, surum: null })).durum, 403);
    const s = await karar(d, 'hurda', { aciklama: 'ORN çatlak' });
    assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
    const [k, ...baska] = await kayitlari(d);
    assert.equal(baska.length, 0);
    const kod = (await o().vt.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [yer.hm]))!.k;
    const { no, tarih, tanim, ...g } = k!.govde!;
    assert.match(String(no), /^NCR-\d{4}-\d+$/);
    assert.match(String(tarih), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(tanim, `${d.no} kararı: Hurdaya ayır. Karar anında lotta 40 adet. Not: ORN çatlak`);
    assert.deepEqual([g.kaynak, g.ciddiyet, g.hataTipi, g.parcaNo, g.lot, g.emir, g.miktar, g.durum, g.mrb, g.sorumlu],
      ['Mühendislik değişikliği', 'Majör', 'Doküman / konfigürasyon', kod, lot, '', '', 'Açık', 'Karar bekliyor', 'Deneme depo']);
    assert.deepEqual(s, {
      birim: 'adet', toplam: '40', ayrilmayan: [], yolda: '0', iadeBekliyor: false, silinen: false, baskaKayitlar: [],
      uygunsuzluklar: [{ kimlik: k!.kimlik, no, acik: true, sonuc: null, tutuyor: true, ayrilan: '40', birakilan: '0', baskaLot: null }],
    });
    const x = await emri(d);
    assert.equal(x.kararlar[0]?.verilenKod, 'hurda');
    assert.ok(x.gecmis.some((y) => y.ozet.endsWith(`Hurdaya ayır. ${String(no)} açıldı`)), JSON.stringify(x.gecmis));
    assert.equal((await o().vt.tek<{ u: string }>("SELECT alanlar->>'uygunsuzluk' AS u FROM degisiklik_yonetimi_olay WHERE kayit_no = $1 AND tur = 'stok_karari'", [d.no]))?.u, no);
    await kaliteKapatir(k!.kimlik, 'Hurda');
    assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
    assert.deepEqual((await etki(d)).uygunsuzluklar.map((u) => [u.acik, u.sonuc, u.ayrilan, u.birakilan]), [[false, 'Hurda', '40', '0']]);
  });

  test('işlenmiş ve işlenmemiş parça ayrı söylenir, ikisi de ayrılır; Kalite "Olduğu gibi kullan" derse lot bırakılır ve hücre yazar', async () => {
    const e = await lotluEmir(20), d = await lotEco(e.parti);
    assert.deepEqual((await etki(d)).ayrilmayan, [{ parca: null, miktar: '20' }, { parca: 'OP 10', miktar: '20' }]);
    await karar(d, 'hurda');
    assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
    await kaliteKapatir((await kayitlari(d))[0]!.kimlik, 'Olduğu gibi kullan (müşteri onaylı)');
    assert.deepEqual(await lotta(e.parti), [40, 0, 0]);
    assert.deepEqual((await etki(d)).uygunsuzluklar.map((u) => [u.sonuc, u.ayrilan, u.birakilan]), [['Olduğu gibi kullan (müşteri onaylı)', '40', '40']]);
  });

  test('beklet: lot ayrılır, karar açık kalır; ikinci beklet ve ardından hurda aynı kayda not düşer, yeni hareket yazılmaz', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await karar(d, 'beklet', { aciklama: 'ORN önce ölçülecek' });
    assert.deepEqual([await lotta(e.parti), (await satir(d)).verilenKod], [[0, 0, 40], null]);
    const once = await hareketSayisi(), ilk = (await kayitlari(d))[0]!;
    await karar(d, 'beklet');
    await karar(d, 'hurda', { aciklama: 'ORN ölçüldü' });
    const son = await kayitlari(d);
    assert.deepEqual([son.length, await hareketSayisi(), await lotta(e.parti)], [1, once, [0, 0, 40]]);
    // Notu düşen kişinin kalite yetkisi yoktur: yalnız tanım değişir.
    assert.deepEqual({ ...son[0]!.govde, tanim: '' }, { ...ilk.govde, tanim: '' });
    assert.equal(son[0]!.govde!.tanim,
      `${d.no} kararı: Karantinada beklet. Karar anında lotta 40 adet. Not: ORN önce ölçülecek ${d.no} kararı: Karantinada beklet. ${d.no} kararı: Hurdaya ayır. Not: ORN ölçüldü`);
    assert.ok(!(await emri(d)).gecmis.some((y) => y.ozet.includes('Hurdaya ayır. NCR')), 'yeni kayıt açılmadı');
  });

  test('beklet, sonra "İşlem yok", "Eski yedek" ya da "Yeniden işlem": not düşer, lot kırmızı kalır', async () => {
    for (const [kod, metin] of [['islem_yok', 'İşlem yok.'], ['eski_yedek', ''], ['rework', "Parça işlenip kontrolü geçince 'Yeniden işle' ile kapatın; geçen adet o zaman yazılır."]] as const) {
      const e = await lotluEmir(), d = await lotEco(e.parti);
      await karar(d, 'beklet');
      const once = await hareketSayisi();
      await karar(d, kod);
      const l = await kayitlari(d);
      assert.deepEqual([l.length, acikMi(l[0]!), await lotta(e.parti), await hareketSayisi()], [1, ['Açık', 'Karar bekliyor'], [0, 0, 40], once], kod);
      assert.ok(String(l[0]!.govde!.tanim).endsWith(metin), String(l[0]!.govde!.tanim));
    }
  });

  test('bekletilmemiş lotta "İşlem yok" ve "Eski yedek" uygunsuzluk açmaz, stok değişmez', async () => {
    for (const kod of ['islem_yok', 'eski_yedek'] as const) {
      const e = await lotluEmir(), d = await lotEco(e.parti), once = await hareketSayisi();
      assert.deepEqual([(await karar(d, kod)).uygunsuzluklar, await kayitlari(d), await lotta(e.parti), await hareketSayisi()], [[], [], [40, 0, 0], once], kod);
    }
  });

  test('yoldaki parça ayrılmaz ve teslim alınınca serbest girer; hücre söyler, sonraki karar onun için ikinci kayıt açar', async () => {
    const e = await lotluEmir(20), g = await gonder(e, 8), d = await lotEco(e.parti);
    const b = await karar(d, 'beklet');
    assert.deepEqual([await lotta(e.parti), b.yolda, b.ayrilmayan, b.uygunsuzluklar[0]?.ayrilan], [[8, 0, 32], '8', [], '32']);
    await alindi(g, 8);
    const sonra = await etki(d);
    assert.deepEqual([await lotta(e.parti), sonra.yolda, sonra.ayrilmayan], [[8, 0, 32], '0', [{ parca: 'OP 10', miktar: '8' }]]);
    const h = await karar(d, 'hurda');
    const [ilk, ikinci] = await kayitlari(d);
    assert.deepEqual([await lotta(e.parti), ikinci?.kimlik, h.uygunsuzluklar.map((u) => u.ayrilan), h.ayrilmayan], [[0, 0, 40], `${ilk!.kimlik}-2`, ['32', '8'], []]);
    assert.ok(String(ikinci!.govde!.tanim).includes('Lota sonradan gelen 8 adet için açıldı.'), String(ikinci!.govde!.tanim));
    assert.ok(String(ilk!.govde!.tanim).endsWith(`${d.no} kararı: Hurdaya ayır.`));
  });

  test('beklet, Kalite bıraktı, yine beklet, yine bıraktı, hurda: her seferinde yeni kayıt lotu yeniden ayırır', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    for (const n of [1, 2]) {
      await karar(d, 'beklet');
      const l = await kayitlari(d);
      assert.deepEqual([l.length, await lotta(e.parti)], [n, [0, 0, 40]]);
      await kaliteKapatir(l.at(-1)!.kimlik, 'Olduğu gibi kullan (müşteri onaylı)');
      assert.deepEqual(await lotta(e.parti), [40, 0, 0]);
    }
    await karar(d, 'hurda');
    const kok = `ncr-degisiklik-${String(d.kararlar[0])}`;
    assert.deepEqual([(await kayitlari(d)).map((k) => k.kimlik), await lotta(e.parti)], [[kok, `${kok}-2`, `${kok}-3`], [0, 0, 40]]);
  });

  test('bekletilen lotu Kalite "Hurda" ile kapattıysa sonraki hurda kararı ikinci kayıt açmaz', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await karar(d, 'beklet');
    await kaliteKapatir((await kayitlari(d))[0]!.kimlik, 'Hurda');
    const once = await kayitlari(d), s = await karar(d, 'hurda');
    assert.deepEqual([await kayitlari(d), s.uygunsuzluklar.map((u) => u.sonuc), await lotta(e.parti)], [once, ['Hurda'], [0, 0, 40]]);
  });

  test('bağlı kayıt silindi: hücre söyler; sonraki karar aynı kimlikle açar ve lotu bırakabilir', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await karar(d, 'beklet');
    const kimlik = (await kayitlari(d))[0]!.kimlik;
    await sil(kimlik);
    const s = await etki(d);
    assert.deepEqual([s.silinen, s.uygunsuzluklar], [true, []]);
    await karar(d, 'hurda');
    const l = await kayitlari(d);
    assert.deepEqual([l.map((k) => k.kimlik), await lotta(e.parti), (await etki(d)).silinen], [[kimlik], [0, 0, 40], false]);
    await kaliteKapatir(kimlik, 'Olduğu gibi kullan (müşteri onaylı)');
    assert.deepEqual(await lotta(e.parti), [40, 0, 0]);
  });

  test('bağlı kayıt silindikten sonra lota gelen parça da sonraki kararla ayrılır', async () => {
    const e = await lotluEmir(20), g = await gonder(e, 8), d = await lotEco(e.parti);
    await karar(d, 'beklet');
    await sil((await kayitlari(d))[0]!.kimlik);
    await alindi(g, 8);
    assert.deepEqual(await lotta(e.parti), [8, 0, 32]);
    const s = await karar(d, 'hurda');
    assert.deepEqual([await lotta(e.parti), s.uygunsuzluklar.map((u) => u.ayrilan), s.ayrilmayan], [[0, 0, 40], ['40'], []]);
  });

  test('değişiklikte iki malzeme varsa ikincisinin lotu da ayrılır ve hücresi okunur', async () => {
    const ilk = await lotluEmir(), ilkMalzeme = yer.hm, e = await lotluEmir();
    assert.notEqual(yer.hm, ilkMalzeme);
    const d = await eco([{ hedef: 'stok', hedefId: ilk.parti }, { hedef: 'stok', hedefId: e.parti }], [ilkMalzeme, yer.hm]), s = await karar(d, 'hurda', { sira: 1 });
    assert.deepEqual([await lotta(ilk.parti), await lotta(e.parti), s.toplam, s.uygunsuzluklar[0]?.ayrilan], [[40, 0, 0], [0, 0, 40], '40', '40']);
  });

  test('lotta başka uygunsuzluğun kırmızısı var: yalnız kalanı ayrılır, ötekinin numarası ve adedi söylenir', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await ac(`orn-once-${String(d.id)}`, e.parti, 6);
    const s = await karar(d, 'hurda');
    assert.deepEqual([await lotta(e.parti), s.uygunsuzluklar[0]?.ayrilan, s.baskaKayitlar], [[0, 0, 40], '34', [{ kimlik: `orn-once-${String(d.id)}`, no: `orn-once-${String(d.id)}`, miktar: '6' }]]);
    await kaliteKapatir(`orn-once-${String(d.id)}`, 'Hurda');
    assert.deepEqual((await etki(d)).baskaKayitlar, [], 'Hurda ile kapanan kaydın parçası serbest kalmaz, uyarılmaz');
    const f = await lotluEmir(), dd = await lotEco(f.parti);
    await ac(`orn-hepsi-${String(dd.id)}`, f.parti);
    const y = await karar(dd, 'hurda');
    assert.deepEqual([await lotta(f.parti), y.uygunsuzluklar.map((u) => [u.acik, u.ayrilan]), y.baskaKayitlar.map((b) => b.miktar)], [[0, 0, 40], [[true, '0']], ['40']]);
  });

  // İstenen, sıra ne olursa olsun lotun kırmızı kalmasıdır. Bugünkü kapanış kuralı parçayı ilk ayıran kaydın kararına bakar; 5385 bağlayana
  // kadar pencere ve hücre öteki kaydı söyler.
  test('aynı lot iki değişiklikte, biri Hurda öteki "Olduğu gibi kullan": sonucu lotu ilk ayıran ve kapanış sırası belirler', async () => {
    const sonuclar: Record<string, number[]> = {};
    for (const ilkAyiran of ['hurda', 'kullan'] as const) {
      for (const sira of [['hurda', 'kullan'], ['kullan', 'hurda']] as const) {
        const e = await lotluEmir(), a = await lotEco(e.parti), b = await lotEco(e.parti);
        await karar(a, 'hurda');
        const s = await karar(b, 'hurda'), [ka, kb] = [(await kayitlari(a))[0]!.kimlik, (await kayitlari(b))[0]!.kimlik];
        assert.deepEqual([s.uygunsuzluklar[0]?.ayrilan, s.baskaKayitlar.map((x) => [x.kimlik, x.miktar])], ['0', [[ka, '40']]]);
        const kayit = ilkAyiran === 'hurda' ? { hurda: ka, kullan: kb } : { hurda: kb, kullan: ka };
        for (const x of sira) await kaliteKapatir(kayit[x], x === 'hurda' ? 'Hurda' : 'Olduğu gibi kullan (müşteri onaylı)');
        sonuclar[`${ilkAyiran} ayırdı; ${sira.join(', ')}`] = await lotta(e.parti);
      }
    }
    assert.deepEqual(sonuclar, {
      'hurda ayırdı; hurda, kullan': [0, 0, 40], 'hurda ayırdı; kullan, hurda': [0, 0, 40],
      'kullan ayırdı; hurda, kullan': [40, 0, 0], 'kullan ayırdı; kullan, hurda': [0, 0, 40],
    });
  });

  test('ilk parça kararı bekleyen parça da ayrılır; dört sonuç', async () => {
    for (const [ilk, mrb, beklenen] of [['onay', 'Olduğu gibi kullan (müşteri onaylı)', [40, 0, 0]], ['ret', 'Olduğu gibi kullan (müşteri onaylı)', [38, 0, 2]], ['onay', 'Hurda', [0, 0, 40]], ['ret', 'Hurda', [0, 0, 40]]] as const) {
      const e = await lotluEmir(), d = await lotEco(e.parti);
      await basla(e.id);
      await bekler(e, 2);
      assert.deepEqual(await lotta(e.parti), [38, 2, 0]);
      assert.equal((await karar(d, 'hurda')).uygunsuzluklar[0]?.ayrilan, '40');
      assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
      await ilkParca(e, ilk);
      assert.deepEqual(await lotta(e.parti), [0, 0, 40], ilk);
      await kaliteKapatir((await kayitlari(d))[0]!.kimlik, mrb);
      assert.deepEqual(await lotta(e.parti), beklenen, `${ilk}, ${mrb}`);
    }
  });

  test('tükenmiş lotta karar yazılır, uygunsuzluk açılmaz; kesirli miktar yuvarlanmaz', async () => {
    const e = await lotluEmir(), lot = await malKabul(e, '3'), d = await lotEco(lot);
    const konum = await ekle('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [lot]);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: konum, partiId: lot, miktar: '3', cikisNedeni: 'fire', kaliteDurumu: 'serbest' }));
    const s = await karar(d, 'hurda');
    assert.deepEqual([s.toplam, s.uygunsuzluklar, await kayitlari(d), (await satir(d)).verilenKod], ['0', [], [], 'hurda']);
    const kesirli = await malKabul(e, '2.345'), k = await lotEco(kesirli);
    assert.equal((await karar(k, 'hurda')).uygunsuzluklar[0]?.ayrilan, '2.345');
    assert.ok(String((await kayitlari(k))[0]!.govde!.tanim).includes('lotta 2,345 adet'));
    assert.deepEqual(await lotta(kesirli), [0, 0, 2.345]);
  });

  test('lotsuz stokta hurda ve yeniden işlem uygunsuzluk açar, parça ayrılmaz; "İşlem yok" açmaz', async () => {
    const e = await lotluEmir();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 5, now())", [yer.hm, e.ist.konum]);
    const once = await hareketSayisi();
    for (const kod of ['hurda', 'rework'] as const) {
      const d = await eco([{ hedef: 'partisiz_stok', hedefId: yer.hm }]), s = await karar(d, kod), [k] = await kayitlari(d);
      assert.deepEqual([await hareketSayisi(), s.toplam, s.uygunsuzluklar[0]?.ayrilan, k!.govde!.lot, k!.govde!.miktar], [once, '5', '0', '', 5], kod);
      assert.ok(String(k!.govde!.tanim).includes('Lotu olmayan 5 adet; stokta ayrılmadı, depoda elle ayırın.'));
      await kaliteKapatir(k!.kimlik, kod === 'hurda' ? 'Hurda' : 'Yeniden işle');
      assert.deepEqual([await hareketSayisi(), (await etki(d)).uygunsuzluklar[0]?.acik], [once, false], 'kapanış adet sormaz, stoğa dokunmaz');
    }
    const r = await eco([{ hedef: 'partisiz_stok', hedefId: yer.hm }]);
    assert.deepEqual([(await karar(r, 'islem_yok')).uygunsuzluklar, await kayitlari(r)], [[], []]);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL', [yer.hm]);
  });

  test('yetki: uygunsuzluk kararı yetkisi olmayan 403 alır, hiçbir şey yazılmaz; yanlış uçtan da', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti), once = await hareketSayisi();
    for (const kod of ['hurda', 'rework', 'beklet'] as const) {
      for (const uc of ['mrb-karar', 'karar'] as const) assert.equal((await kararIste(d, kod, { kim: 'planlama_proje', uc })).durum, 403, `${kod} ${uc}`);
    }
    assert.equal((await kararIste(d, 'hurda', { kim: 'operator' })).durum, 403);
    assert.deepEqual([await kayitlari(d), await hareketSayisi(), await lotta(e.parti), (await satir(d)).verilenKod], [[], once, [40, 0, 0], null]);
  });

  test('toplu onay uygunsuzluk açmaz; emir ve sipariş kararı da', async () => {
    const e = await lotluEmir(), d = await eco([{ hedef: 'stok', hedefId: e.parti, mod: 'onayli', oneri: 'islem_yok' }, { hedef: 'emir', hedefId: e.id, izinli: ['hurda', 'beklet'] }, { hedef: 'emir', hedefId: (await lotluEmir()).id, izinli: ['rework'] }]);
    const once = await hareketSayisi();
    await olur(istek('planlama_proje', 'POST', `/degisiklik-yonetimi/emirler/${String(d.id)}/toplu-karar`, { surum: 1 }));
    await olur(kararIste(d, 'hurda', { sira: 1 }));
    await olur(kararIste(d, 'rework', { sira: 2 }));
    assert.deepEqual([(await emri(d)).kararlar.map((k) => k.verilenKod), await kayitlari(d), await kayitlari(d, 1), await kayitlari(d, 2), await hareketSayisi(), await lotta(e.parti)], [['islem_yok', 'hurda', 'rework'], [], [], [], once, [40, 0, 0]]);
  });

  test('bu sürümden önce verilmiş karar işlenmez ve kayıt göstermez; önce yayınlanmış açık kararda hurda yeni yolla işler, beklet yoktur', async () => {
    const e = await lotluEmir(), eskiKodlar = ['eski_yedek', 'islem_yok', 'hurda', 'rework'] as const;
    const verilmis = await lotEco(e.parti, { izinli: eskiKodlar });
    await o().sahip.sorgu("UPDATE degisiklik_yonetimi_karar SET verilen_kod = 'hurda', veren_kisi_id = (SELECT min(id) FROM kisi), verilme = now() WHERE id = $1", [verilmis.kararlar[0]]);
    const s = await etki(verilmis);
    assert.deepEqual([s.uygunsuzluklar, s.silinen, s.ayrilmayan], [[], false, [{ parca: null, miktar: '40' }]]);
    const acik = await lotEco(e.parti, { izinli: eskiKodlar });
    assert.equal((await kararIste(acik, 'beklet')).durum, 400);
    await karar(acik, 'hurda');
    assert.deepEqual([(await kayitlari(acik)).length, await lotta(e.parti)], [1, [0, 0, 40]]);
  });

  test('Kalite kaydın lotunu değiştirirse hücre bugünü okur', async () => {
    const e = await lotluEmir(), baska = await malKabul(e, '3'), d = await lotEco(e.parti);
    await karar(d, 'beklet');
    const [k] = await kayitlari(d), yeniLot = await lotNo(baska);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${k!.kimlik}/yaz`, { govde: { ...k!.govde, lot: yeniLot }, surum: k!.surum }));
    const u = (await etki(d)).uygunsuzluklar[0]!;
    assert.deepEqual([await lotta(baska), u.baskaLot, u.ayrilan], [[0, 0, 3], yeniLot, '40'], 'öteki lottan ayrılan bu kararın lotuna sayılmaz');
  });

  test('karardan sonra sayımda fazla çıkan parça serbest girer; hücre söyler', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await karar(d, 'hurda');
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, satirlar: [{ malzemeId: yer.hm, partiId: e.parti, sayilanMiktar: '40', beklenenMiktar: '40', statuId: null, kaliteDurumu: 'red' }, { malzemeId: yer.hm, partiId: e.parti, sayilanMiktar: '3', beklenenMiktar: '0', statuId: null, kaliteDurumu: 'serbest' }] }));
    const f = (await olur(istek<{ farklar: { id: number; surum: number; malzemeId: number; durum: string }[] }>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar;
    for (const x of f.filter((y) => y.malzemeId === yer.hm && y.durum === 'bekliyor')) await olur(istek('yonetici', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: [{ id: x.id, surum: x.surum }] }));
    assert.deepEqual([await lotta(e.parti), (await etki(d)).ayrilmayan], [[3, 0, 40], [{ parca: null, miktar: '3' }]]);
  });

  test('sayfa sorgu sayısı karar sayısıyla büyümez', async () => {
    const e = await lotluEmir(), lotlar: number[] = [];
    for (let i = 0; i < 30; i += 1) lotlar.push(await malKabul(e, '1'));
    const bir = await lotEco(lotlar[0]!), otuz = await eco(lotlar.map((hedefId) => ({ hedef: 'stok' as const, hedefId })));
    await karar(bir, 'beklet');
    for (let i = 0; i < 30; i += 1) await karar(otuz, 'beklet', { sira: i });
    const toplam = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === '/api/degisiklik-yonetimi/emirler/:id')!.toplamSorgu;
    const say = async (x: Eco): Promise<number> => { await emri(x); const once = toplam(); await emri(x); return toplam() - once; };
    const [n1, n30] = [await say(bir), await say(otuz)];
    assert.equal(n30, n1);
    assert.equal((await emri(otuz)).kararlar.filter((k) => k.stokEtkisi?.uygunsuzluklar.length === 1).length, 30);
  });
});
