import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import { hataliKarariVer, hataliKurulCozucusuKaydet, isEmriKaynagiYaz, operasyonGirisi } from '../uretim-emirleri/disari.ts';
import { birlesmeOrtami } from './uretim-girisi-birlesme-ortak.test.ts';

// 5381: beklenen parçanın kalitede ve planlamada aldığı hâller, fasondan dönenin öteki okuyucuları ve aynı anda gelen kayıtlar.
describe('5381 stok: birleşmeyi bekleyen parçanın hâlleri (gerçek PostgreSQL)', () => {
  const { o, istek, ac, terminal, yukle, kisiler, oplar, sayilar, satir, govde, kontrol, kaydet, izler, t, uretenle, yaz, reddedilir, bitirme, emirNo, surum, emir, ayir, karar, bekleyenli, koluIlerlet, hammadde } = birlesmeOrtami('stok_uretim_girisi_birlesme_hal');
  // Kolun hatalı ayrılmadan, planlamanın kararıyla ayrılmışı.
  const bol = async (id: number, adimSira: number, adet: number, birlesmeOpNo: number): Promise<number> => {
    const c = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${id}/bol`, { adimSira, adet, birlesmeOpNo, surum: await surum(id) });
    assert.equal(c.durum, 200, c.ham);
    return c.govde.altEmirId;
  };

  test('E3: iki parçanın biri kabul, biri hurda: kabul edilen katılınca operasyon biter', async () => {
    const e = await bekleyenli(['m', 'm', 'm'], 2);
    const { k } = await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 8) }], uretenle()));
    assert.match(k.bekleyen[0]!.metin, /2 parça kalite kararı bekliyor/);
    const y = await yukle('yonetici');
    const birineKarar = (kayit: number, k: 'kabul' | 'hurda', beklenenAdet: number) => o().vt.tx((db) => hataliKarariVer(db, y, kayit, { karar: k, not: 'ORN karar', ncrKimlik: null, adet: 1, beklenenAdet }));
    await birineKarar(e.kayit, 'kabul', 2);
    const kalan = await o().sahip.sorgu<{ id: number; kol: number; adet: number }>(
      'SELECT id, hedef_emir_id AS kol, adet FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 AND karar IS NULL AND iptal_zamani IS NULL', [e.id]);
    assert.deepEqual(kalan.map((x) => x.adet), [1]);
    assert.deepEqual([(await satir(e.id, e.ie[1]!)).gelen, (await satir(e.id, e.ie[1]!)).katilacak?.adet], [9, 1]);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(8, 9) }], uretenle()));
    assert.deepEqual((await sayilar(e.id))[1], [9, null, 9, 0, 'calisiyor'], 'öteki parça hâlâ karar bekliyor');
    await birineKarar(kalan[0]!.id, 'hurda', 1);
    assert.equal((await satir(e.id, e.ie[1]!)).bitirilmedi, true);
    await yaz(govde([await bitirme(e.id, e.ie[1]!)]));
    assert.equal((await satir(e.id, e.ie[1]!)).durum, 'tamam');
  });

  test('E3: iki kolun biri kapanmış, biri açık: açık kol fasondan dönenin sonraki operasyona geçmesine yeter', async () => {
    const e = await ac(['m', 'h', 'm']);
    await terminal.say(e.id, e.ie[0]!, 8);
    const [ilk, ikinci] = [await ayir(e.id, e.ie[0]!), await ayir(e.id, e.ie[0]!)];
    await terminal.bitir(e.id, e.ie[0]!);
    await karar(ilk.kayit, 'hurda');
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 8), saglam: t(null, 8) }, { isEmriId: e.ie[2]!, saglam: t(null, 8) }], uretenle()));
    assert.deepEqual((await sayilar(e.id)).slice(1), [[8, 8, 8, 0, 'calisiyor'], [8, null, 8, 0, 'calisiyor']]);
    await karar(ikinci.kayit, 'hurda');
    await yaz(govde([await bitirme(e.id, e.ie[1]!), await bitirme(e.id, e.ie[2]!)]));
    assert.equal((await emir(e.id)).durum, 'bitti');
  });

  test('E3: rework kararı: parça yeniden işlenirken bekler, bitince katılır ve operasyon tamamlanır', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
    await karar(e.kayit, 'rework');
    assert.match((await satir(e.id, e.ie[1]!)).katilacak!.metin, /1 parça rework'te/);
    const makine = (await o().sahip.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [e.ie[0]]))!.m;
    const y = await yukle('yonetici');
    for (const a of await o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND makine_id IS NULL AND fason_firma_id IS NULL", [e.kol])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: makine }));
    }
    await koluIlerlet(e.kol, 1);
    assert.equal((await emir(e.kol)).katildi, true);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(9, 10) }], uretenle()));
    assert.deepEqual((await sayilar(e.id))[1], [10, null, 10, 0, 'tamam']);
  });

  test('E4: dönenin biri hasarlıysa sonraki operasyona sağlamı girer', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 8), hurda: t(null, 1) }], uretenle()));
    assert.deepEqual((await sayilar(e.id)).slice(1).map((x) => x.slice(0, 4)), [[9, 9, 8, 1], [8, null, null, null]]);
    await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 9) }], uretenle()), 409, /8 sağlam döndü|en çok 8 adet/);
    await yaz(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 8) }], uretenle()));
    await karar(e.kayit, 'hurda');
    await yaz(govde([await bitirme(e.id, e.ie[1]!), await bitirme(e.id, e.ie[2]!)]));
    assert.deepEqual([(await emir(e.id)).durum, (await sayilar(e.id))[2]![0]], ['bitti', 8]);
  });

  test('E5: sonraki operasyon da fasonsa dönen kadar gönderilir; parça katılınca ikinci gidiş durmaz', async () => {
    const e = await bekleyenli(['m', 'h', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
    await reddedilir(govde([{ isEmriId: e.ie[2]!, giden: t(null, 10) }]), 409, /9/);
    await yaz(govde([{ isEmriId: e.ie[2]!, giden: t(null, 9), saglam: t(null, 9) }]));
    await karar(e.kayit, 'kabul');
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(9, 10), saglam: t(9, 10) }, { isEmriId: e.ie[2]!, giden: t(9, 10), saglam: t(9, 10) }]));
    assert.deepEqual((await sayilar(e.id)).slice(1), [[10, 10, 10, 0, 'tamam'], [10, 10, 10, 0, 'tamam'], [10, null, null, null, 'bekliyor']]);
  });

  test('E7: fasondan dönen parça bütün okumalarda aynıdır: tablo, Üretim akışı, tek operasyon; fazla sayım ayarı sonucu değiştirmez', async () => {
    const ayar = (deger: string | null) => (deger === null ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.fazla-sayim-stogu'") : o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.fazla-sayim-stogu', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(deger), kisiler.get('yonetici')]));
    // Son operasyonun ürünü: emrin stoka giren parçası.
    const urun = async (id: number) => Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN uretim_emri e ON e.id = p.uretim_emri_id AND e.malzeme_no = b.malzeme_id WHERE e.id = $1', [id]))!.m);
    try {
      for (const deger of [null, 'sinirla'] as const) {
        await ayar(deger);
        const e = await bekleyenli(['m', 'h', 'm']);
        const son = e.ie[2]!;
        await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
        await yaz(govde([{ isEmriId: son, saglam: t(null, 4) }], uretenle()));
        const l = await istek<ElleHareketSecenekleri>('yonetici', 'GET', '/adimli-emirler/elle-hareket/secenekler');
        assert.equal(l.durum, 200, l.ham);
        const akis = l.govde.emirler.find((x) => x.id === e.id)!.adimlar.find((a) => a.id === son)!;
        assert.deepEqual([(await satir(e.id, son)).gelen, akis.giren, (await o().vt.tx((db) => operasyonGirisi(db, e.id, son)))!.giren], [9, 9, 9], String(deger));
        await yaz(govde([{ isEmriId: son, saglam: t(4, 9) }], uretenle()));
        assert.equal(await urun(e.id), 9, `${String(deger)}: sayılan parçanın hepsi stoka girer`);
      }
    } finally { await ayar(null); }
  });

  test('E10: planlamanın ayırdığı kol beklenirken başlamış operasyona adet yazılır, operasyon açık kalır ve kutu çıkmaz', async () => {
    const e = await ac(['m', 'm', 'm'], 10, 'akisli');
    await terminal.say(e.id, e.ie[0]!, 10);
    await terminal.bitir(e.id, e.ie[0]!);
    const parti = await emirNo(await bol(e.id, 2, 3, 30));
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 7) }], uretenle()));
    const g = govde([{ isEmriId: e.ie[2]!, saglam: t(null, 7) }], uretenle());
    const { k } = await yaz(g);
    assert.deepEqual(k.bekleyen, []);
    assert.match(k.uyarilar.join(' '), new RegExp(`OP 30: .*adım açık kaldı: .*Beklenen: ${parti}\\.`));
    const s = await satir(e.id, e.ie[2]!);
    assert.deepEqual([s.gelen, s.saglam, s.durum, s.katilacak?.adet, s.bitirilmedi], [7, 7, 'calisiyor', 3, false]);
    await reddedilir(govde([await bitirme(e.id, e.ie[2]!)]), 409, /adım parti gelmeden bitirilemez\. Beklenen: /);
  });

  test('E11: kurul imzası bekleyen parça cinsiyle yazar', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    hataliKurulCozucusuKaydet(async (_, idler) => new Map(idler.filter((i) => i === e.kayit).map((i) => [i, { karar: 'kabul', ciddiyet: 'major', durdur: false }])));
    try {
      assert.match((await satir(e.id, e.ie[1]!)).katilacak!.metin, /1 parça kurul/);
      const { k } = await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
      assert.match(k.bekleyen[0]!.metin, /1 parça kurul/);
    } finally { hataliKurulCozucusuKaydet(null); }
  });

  test('E14: birleşme operasyonu azalırken sonrakinin işlediğinin altına inen istek bütünüyle düşer', async () => {
    const e = await bekleyenli(['m', 'm', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }, { isEmriId: e.ie[2]!, saglam: t(null, 5) }], uretenle()));
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(9, 6) }, { isEmriId: e.ie[2]!, saglam: t(5, 8) }], { ...uretenle(), neden: 'ORN düzeltme' }), 409, /OP [23]0/);
  });

  test('E16: tablodan bitirme ile terminalden bitirme aynı anda: birleşme bir kez kayar', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const e = await bekleyenli(['m', 'm', 'm', 'm']);
      await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
      const g = govde([await bitirme(e.id, e.ie[1]!)]);
      const [tablo, elle] = await Promise.all([kaydet(g), terminal.bitir(e.id, e.ie[1]!).then(() => 'tamam', (h: Error) => h.message)]);
      assert.ok((tablo.durum === 200) !== (elle === 'tamam'), `biri biter, öteki reddedilir: ${tablo.ham} ${elle}`);
      assert.deepEqual([(await satir(e.id, e.ie[1]!)).durum, (await emir(e.kol)).birlesme], ['tamam', 30]);
    }
  });

  test('E16: parça katılırken aynı operasyona kayıt: ikisi de yazılır ya da kayıt yeniden okutur; parça sayısı korunur', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const e = await bekleyenli(['m', 'm', 'm']);
      const g = govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle());
      const k = await kontrol(g);
      const [y] = await Promise.all([kaydet({ ...g, onaylanan: k.govde.engeller }), karar(e.kayit, 'kabul')]);
      if (y.durum !== 200) { assert.equal(y.durum, 409, y.ham); await yaz(g); }
      assert.deepEqual([(await emir(e.kol)).katildi, (await sayilar(e.id))[1]!.slice(0, 3), (await satir(e.id, e.ie[1]!)).durum], [true, [10, null, 9], 'calisiyor']);
      await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(9, 10) }], uretenle()));
      assert.equal((await satir(e.id, e.ie[1]!)).durum, 'tamam');
    }
  });

  test('E18: son operasyonda adedi tamam ama açık kalan iş "bitirilmedi" görünür; Bitir emri kapatır', async () => {
    const e = await bekleyenli(['m', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
    assert.deepEqual([(await satir(e.id, e.ie[1]!)).bitirilmedi, (await emir(e.id)).durum], [true, 'basladi']);
    await karar(e.kayit, 'hurda');
    const s = await satir(e.id, e.ie[1]!);
    assert.deepEqual([s.bitirilmedi, s.katilacak], [true, null]);
    await yaz(govde([await bitirme(e.id, e.ie[1]!)]));
    assert.equal((await emir(e.id)).durum, 'bitti');
  });

  describe('iki öncüllü operasyon', () => {
    // OP 40'ın öncülleri OP 20 (hatalı parçasını bekleyen fason) ve OP 30 (`ikinci` kadar sağlamla biter).
    const dallidan = async (fason: 'h' | 'f', ikinci: number) => {
      const e = await ac(['m', fason, 'm', 'm'], 10, 'bekleyen', true);
      await terminal.say(e.id, e.ie[0]!, 9);
      const h = await ayir(e.id, e.ie[0]!);
      await terminal.bitir(e.id, e.ie[0]!);
      await terminal.say(e.id, e.ie[2]!, ikinci);
      await terminal.bitir(e.id, e.ie[2]!);
      for (const [yol, g] of [
        [`/adimli-emirler/${e.id}/is-emirleri/${e.ie[1]!}/fason-gidis`, { adet: 9, engelOnayi: true }],
        ['/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hammadde(), miktar: '9', fasonIsi: { isEmriId: e.ie[1]! } }] }],
      ] as const) { const r = await istek('yonetici', 'POST', yol, g); assert.equal(r.durum, 200, r.ham); }
      return { ...e, ...h };
    };
    const gelenler = async (id: number, isEmriId: number) => [(await satir(id, isEmriId)).gelen, (await o().vt.tx((db) => operasyonGirisi(db, id, isEmriId)))!.giren];

    test('dönüşü kalite kararına giren fason: karar yokken sonraki operasyona girmez, karardan sonra kabul edilen girer', async () => {
      const e = await dallidan('f', 9);
      const son = e.ie[3]!;
      assert.deepEqual(await gelenler(e.id, son), [0, 0]);
      const k = await istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${e.ie[1]!}/karar`, { serbest: 4 });
      assert.equal(k.durum, 200, k.ham);
      assert.deepEqual([await gelenler(e.id, son), (await satir(e.id, e.ie[1]!)).durum], [[4, 4], 'calisiyor']);
    });

    test('fazla sayım stoğa sınırlı girerken karar bekleyen dönüş stoğa yansımaz', async () => {
      await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.fazla-sayim-stogu', '\"sinirla\"'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
      try {
        const e = await dallidan('f', 9);
        await terminal.say(e.id, e.ie[3]!, 3);
        assert.equal((await o().sahip.tek<{ y: number | null }>('SELECT stoga_yansiyan AS y FROM uretim_emirleri_is_emri WHERE id = $1', [e.ie[3]]))!.y, 0);
      } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.fazla-sayim-stogu'"); }
    });

    test('dönüşü adet ve hasarla giren fason: dönen girer; önceki operasyonun sayımında olmayan parça doğru öncülle söylenir', async () => {
      const e = await dallidan('h', 1);
      const son = e.ie[3]!;
      assert.deepEqual(await gelenler(e.id, son), [1, 1]);
      await terminal.basla(e.id, son);
      const c = await istek<{ kayitId: number }>('yonetici', 'POST', `/uretim-emirleri/${e.id}/hatali`, { hurdaNedeniKodu: 'ORN-5381', adet: 2, isEmriId: son });
      assert.equal(c.durum, 409, c.ham);
      assert.deepEqual(c.govde.ayrinti, { neden: 'onceki-operasyonda-sayilmadi', adet: 1, opNo: 30, gelmedi: false });
    });
  });

  test('firmada parça varken bitirme isteği kalan adedi söyleyerek reddedilir', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 6) }]));
    await reddedilir(govde([await bitirme(e.id, e.ie[1]!)]), 409, /^OP 20: 3 parça hâlâ firmada; dönmeden operasyon bitirilmez\.$/);
  });

  test('geçmiş güne bitirilen operasyonun bitişi emrin son kaydından önceye düşmez', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
    const dun = (await o().sahip.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)::text AS g"))!.g;
    await yaz(govde([await bitirme(e.id, e.ie[1]!)], { tarih: dun }));
    const s = (await o().sahip.tek<{ sonra: boolean }>(
      'SELECT i.bitis >= (SELECT max(zaman) FROM uretim_sayimi WHERE emir_id = i.uretim_emri_id) AS sonra FROM uretim_emirleri_is_emri i WHERE i.id = $1', [e.ie[1]]))!;
    assert.equal(s.sonra, true);
  });

  test('rework edilen parça yeniden hatalı bulunursa bilgi yeni kayda göre yazar', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await karar(e.kayit, 'rework');
    assert.match((await satir(e.id, e.ie[1]!)).katilacak!.metin, /1 parça rework'te/);
    // Kolun ikinci kaydı: aynı parça yeniden kalite kararı bekler.
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       SELECT uretim_emri_id, is_emri_id, hedef_emir_id, $2, hurda_nedeni_id, adet, kisi_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1`, [e.kayit, e.ie[2]]);
    assert.match((await satir(e.id, e.ie[1]!)).katilacak!.metin, /1 parça kalite kararı bekliyor/);
  });

  test('hasarlı hücresi kilitli fasonda görülen sayılarla bitirme, kilit yüzünden reddedilmez', async () => {
    const e = await ac(['m', 'f', 'm'], 10);
    await terminal.say(e.id, e.ie[0]!, 9);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
    assert.match((await satir(e.id, e.ie[1]!)).hasarliKilidi!, /kalite kontrol verir/);
    const k = await istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${e.ie[1]!}/karar`, { serbest: 9 });
    assert.equal(k.durum, 200, k.ham);
    await terminal.bitir(e.id, e.ie[0]!);
    assert.equal((await satir(e.id, e.ie[1]!)).durum, 'calisiyor');
    await yaz(govde([await bitirme(e.id, e.ie[1]!)]));
    assert.equal((await satir(e.id, e.ie[1]!)).durum, 'tamam');
  });

  test('ilk parça kararı beklenirken bitirme reddedilir, toplam da yazılmaz', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 8) }], uretenle()));
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman) SELECT $1, i.id, $3, i.istasyon_id, 'karar_bekliyor', 1, now() FROM uretim_emirleri_is_emri i WHERE i.id = $2", [e.id, e.ie[1], kisiler.get('yonetici')]);
    const once = await izler();
    const c = await kaydet(govde([await bitirme(e.id, e.ie[1]!)]));
    assert.equal(c.durum, 409, c.ham);
    assert.deepEqual(await izler(), once);
    assert.equal((await oplar(e.id))[1]!.durum, 'calisiyor');
  });
});
