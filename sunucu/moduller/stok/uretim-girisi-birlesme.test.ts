import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { birlesmeOrtami } from './uretim-girisi-birlesme-ortak.test.ts';

// 5381: hatalı parçanın katılacağı operasyona tablodan adet yazma, bekleme ve bitirme.
describe('5381 stok: birleşme operasyonuna tablodan giriş (gerçek PostgreSQL)', () => {
  const { o, istek, ac, terminal, kisiler, sayilar, satir, govde, kontrol, kaydet, t, uretenle, yaz, reddedilir, bitirme, emirNo, surum, emir, adimlari, ayir, karar, birlesmePlani, bekleyenli, hurdaNedeni } = birlesmeOrtami('stok_uretim_girisi_birlesme');

  test('K1, K3, K10: gelenin hepsi yazılınca operasyon açık kalır; parça katılınca adet aynı satırda tamamlanır ve operasyon biter', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    const op = e.ie[1]!;
    const once = await satir(e.id, op);
    assert.deepEqual([once.gelen, once.kilit, once.sorun, once.katilacak], [9, null, null, { adet: 1, metin: '1 parça kalite kararı bekliyor, bu operasyonda katılacak (/1).' }]);
    const kolStogu = () => o().sahip.sorgu('SELECT id FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id', [e.kol]);
    const kolda = await kolStogu();
    const { k, y } = await yaz(govde([{ isEmriId: op, saglam: t(null, 9) }], uretenle()));
    assert.deepEqual(k.bekleyen, [{ isEmriId: op, opNo: 20, adet: 1, metin: '1 parça kalite kararı bekliyor, bu operasyonda katılacak (/1).', bitirilebilir: true }]);
    assert.deepEqual(k.engeller, [], 'açık kalması onay istemez');
    assert.deepEqual([y.yazilan, y.bitirilen, y.uyarilar.at(-1)], [1, 0, 'OP 20 açık kalacak: 1 parça kalite kararı bekliyor, bu operasyonda katılacak (/1).']);
    const sonra = await satir(e.id, op);
    assert.deepEqual([sonra.durum, sonra.kalan, sonra.bitirilmedi, (await emir(e.kol)).birlesme], ['calisiyor', 0, true, 20]);
    assert.deepEqual(await kolStogu(), kolda, 'bekleyen parçanın stoğu değişmez');
    await karar(e.kayit, 'kabul');
    assert.equal((await emir(e.kol)).katildi, true);
    const katilan = await satir(e.id, op);
    assert.deepEqual([katilan.gelen, katilan.kalan, katilan.katilacak, katilan.bitirilmedi], [10, 1, null, false]);
    await yaz(govde([{ isEmriId: op, saglam: t(9, 10) }], uretenle()));
    assert.deepEqual((await sayilar(e.id)).slice(1), [[10, null, 10, 0, 'tamam'], [10, null, null, null, 'bekliyor']]);
  });

  test('K2: gelenden çoğu reddedilir, iletide bekleyen adet yazar', async () => {
    const e = await bekleyenli(['m', 'm', 'm'], 2);
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()), 409, /en çok 8 adet girilebilir\. 2 parça kalite kararı bekliyor; kabul edilip katılınca bu adet artar\.$/);
    await karar(e.kayit, 'rework');
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()), 409, /2 parça rework'te; katılınca bu adet artar\.$/);
  });

  test('K4: beklemeden bitir: operasyon biter, birleşme sonraki operasyona geçer, parça bu operasyonu kendi kolunda yapar', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    const { y } = await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9), hurda: t(null, 0), bitir: true }], uretenle()));
    assert.equal(y.bitirilen, 1);
    assert.deepEqual([(await satir(e.id, e.ie[1]!)).durum, (await emir(e.kol)).birlesme, await adimlari(e.kol)], ['tamam', 30, [10, 20]]);
    assert.deepEqual((await satir(e.id, e.ie[2]!)).katilacak?.adet, 1);
  });

  test('K5: kol hurda olunca adet değiştirmeden bitirilir; iki kez gelen aynı istek bir kez bitirir', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
    await karar(e.kayit, 'hurda');
    const s = await satir(e.id, e.ie[1]!);
    assert.deepEqual([s.gelen, s.katilacak, s.bitirilmedi, s.durum], [9, null, true, 'calisiyor']);
    const g = { ...govde([await bitirme(e.id, e.ie[1]!)]), onaylanan: [] };
    const kimlik = randomUUID();
    const [bir, iki] = [await kaydet(g, 'yonetici', kimlik), await kaydet(g, 'yonetici', kimlik)];
    assert.deepEqual([bir.durum, bir.govde.yazilan, bir.govde.bitirilen], [200, 0, 1], bir.ham);
    assert.deepEqual([iki.durum, iki.govde], [200, bir.govde]);
    assert.equal((await satir(e.id, e.ie[1]!)).durum, 'tamam');
    await reddedilir(govde([{ ...(await bitirme(e.id, e.ie[1]!)) }]), 409, /çalışmıyor; bitirilemez/);
  });

  test('K6, K17, K18: fasonda 9 gider 9 döner, operasyon açık kalır; sonraki operasyona 9 yazılır; parça katılınca 10. parça gidip döner ve kapanır', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    const [f, son] = [e.ie[1]!, e.ie[2]!];
    const { k } = await yaz(govde([{ isEmriId: f, giden: t(null, 9), saglam: t(null, 9) }, { isEmriId: son, saglam: t(null, 9) }], uretenle()));
    assert.deepEqual(k.bekleyen.map((x) => x.isEmriId), [f]);
    assert.deepEqual((await sayilar(e.id)).slice(1), [[9, 9, 9, 0, 'calisiyor'], [9, null, 9, 0, 'calisiyor']]);
    await karar(e.kayit, 'kabul');
    assert.deepEqual((await sayilar(e.id)).slice(1).map((x) => x[0]), [10, 9], 'katılan parça dönmeden sonraki operasyonun geleni değişmez');
    await yaz(govde([{ isEmriId: f, giden: t(9, 10), saglam: t(9, 10) }]));
    assert.deepEqual((await sayilar(e.id)).slice(1), [[10, 10, 10, 0, 'tamam'], [10, null, 9, 0, 'calisiyor']]);
    const hareketler = await o().sahip.sorgu<{ yon: string; adet: number }>('SELECT yon, adet FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 ORDER BY id', [f]);
    assert.deepEqual(hareketler.map((h) => [h.yon, h.adet]), [['gidis', 9], ['donus', 9], ['gidis', 1], ['donus', 1]]);
    await yaz(govde([{ isEmriId: son, saglam: t(9, 10) }], uretenle()));
    assert.equal((await emir(e.id)).durum, 'bitti');
  });

  test('K19: fasonun kolu hurda olunca sonraki operasyonun geleni düşmez, fason adet değiştirmeden kapanır', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
    await yaz(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 9) }], uretenle()));
    await karar(e.kayit, 'hurda');
    assert.deepEqual((await sayilar(e.id)).slice(1).map((x) => [x[0], x[4]]), [[9, 'calisiyor'], [9, 'calisiyor']]);
    // Aynı istekte ikisi, gövdede ters sırayla: rota sırasıyla biter.
    const { y } = await yaz(govde([await bitirme(e.id, e.ie[2]!), await bitirme(e.id, e.ie[1]!)]));
    assert.equal(y.bitirilen, 2);
    assert.equal((await emir(e.id)).durum, 'bitti');
  });

  test('K20: kolu olmayan yarım dönmüş fasonda sonraki operasyon bugünkü nedenle reddedilir; fasondan önce kapanmış kol da açmaz', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await karar(e.kayit, 'hurda');
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 5) }]));
    await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 5) }], uretenle()), 409, /OP 20 kapanınca yazılır/);
  });

  test('E6: yarım dönüşte sonraki operasyona dönen kadar yazılır; çoğu dönenin sayısını söyleyerek reddedilir', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 5) }]));
    await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 6) }], uretenle()), 409, /OP 20 fasonundan 5 sağlam döndü; kalanı dönünce bu adet artar\./);
    await yaz(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 5) }], uretenle()));
    assert.deepEqual((await sayilar(e.id))[2], [5, null, 5, 0, 'calisiyor']);
  });

  test('E1, E2: kol ayrı ilerleyince ya da hatalı kaydı geri alınınca sonraki operasyonun geleni düşmez', async () => {
    for (const sonuc of ['ayri', 'geri'] as const) {
      const e = await bekleyenli(['m', 'h', 'm']);
      await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
      await yaz(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 9) }], uretenle()));
      if (sonuc === 'ayri') await birlesmePlani(e.kol, null);
      else await o().sahip.sorgu("WITH k AS (UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $2) UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = kisi_id WHERE id = $1", [e.kayit, e.kol]);
      assert.equal((await satir(e.id, e.ie[2]!)).gelen, 9, sonuc);
      // Terminal ve tablonun yazma yolu aynı geleni okur: dokuzuncudan sonrası aşımdır.
      await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(9, 10) }], uretenle()), 409, /9 sağlam döndü|toplamı da artmalı|tamamı sayılmış/);
      if (sonuc === 'ayri') await yaz(govde([await bitirme(e.id, e.ie[1]!)]));
    }
  });

  test('Risk Ş2: dönüşten sonra red çıkarsa sonraki operasyonun geleni ve fasonun kapanışı aynı sayıdır', async () => {
    const e = await bekleyenli(['m', 'h', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET gkk_kabul_adet = 8 WHERE id = $1', [e.ie[1]]);
    assert.equal((await satir(e.id, e.ie[2]!)).gelen, 8);
    await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 9) }], uretenle()), 409, /en çok 8 adet/);
    await yaz(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 8) }], uretenle()));
    await karar(e.kayit, 'hurda');
    await yaz(govde([await bitirme(e.id, e.ie[1]!)]));
    assert.deepEqual((await sayilar(e.id))[2]!.slice(0, 3), [8, null, 8]);
  });

  test('K9: birleşme operasyonu ve sonraki bir kayıtta: kutu boşsa ikisi de açık kalır; işaretliyse birleşme kayar', async () => {
    const a = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: a.ie[1]!, saglam: t(null, 9) }, { isEmriId: a.ie[2]!, saglam: t(null, 9) }], uretenle()));
    assert.deepEqual([(await sayilar(a.id)).slice(1).map((x) => x[4]), (await emir(a.kol)).birlesme], [['calisiyor', 'calisiyor'], 20]);
    const b = await bekleyenli(['m', 'm', 'm', 'm']);
    const { k } = await yaz(govde([{ isEmriId: b.ie[2]!, saglam: t(null, 9) }, { isEmriId: b.ie[1]!, saglam: t(null, 9), hurda: t(null, 0), bitir: true }], uretenle()));
    assert.deepEqual([(await sayilar(b.id)).slice(1).map((x) => x[4]), (await emir(b.kol)).birlesme], [['tamam', 'calisiyor', 'bekliyor'], 30]);
    assert.deepEqual(k.bekleyen.map((x) => x.opNo), [20, 30], 'birleşme kayınca sonraki operasyon da parçayı bekler');
  });

  test('K21, 5439: son operasyon da beklemeden biter: adetle birlikte ya da sonradan; bekleyen parça bu operasyonu kendi kolunda yapar', async () => {
    const bitti = async (e: Awaited<ReturnType<typeof bekleyenli>>, uyarilar: readonly string[]) => {
      assert.ok(uyarilar.includes('OP 20: 9 parça bitti. 1 parça kalite kararı bekliyor; gelirse bu adım devam eder.'), uyarilar.join(' | '));
      assert.deepEqual([(await sayilar(e.id))[1], (await satir(e.id, e.ie[1]!)).katilacak, (await emir(e.kol)).birlesme], [[9, null, 9, 0, 'tamam'], null, null]);
    };
    const a = await bekleyenli(['m', 'm']);
    const { y } = await yaz(govde([{ isEmriId: a.ie[1]!, saglam: t(null, 9), hurda: t(null, 0), bitir: true }], uretenle()));
    assert.equal(y.bitirilen, 1);
    await bitti(a, y.uyarilar);
    const b = await bekleyenli(['m', 'm']);
    assert.equal((await yaz(govde([{ isEmriId: b.ie[1]!, saglam: t(null, 9) }], uretenle()))).y.bitirilen, 0, 'kendiliğinden bitmez');
    await bitti(b, (await yaz(govde([await bitirme(b.id, b.ie[1]!)]))).y.uyarilar);
  });

  test('K7, E12: ayar Durdur iken başlamamış operasyona ve fasonun ilk gidişine yazılmaz', async () => {
    const [a, b] = [await bekleyenli(['m', 'm', 'm']), await bekleyenli(['m', 'h', 'm'])];
    const ayar = (deger: string | null) => (deger === null ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.onceki-hatali-gecisi'") : o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.onceki-hatali-gecisi', $1::jsonb, $2)", [JSON.stringify(deger), kisiler.get('yonetici')]));
    await ayar('durdur');
    try {
      await reddedilir(govde([{ isEmriId: a.ie[1]!, saglam: t(null, 9) }], uretenle()), 409, /birleşecek parti henüz gelmedi.*Beklenen: .*\/1\./);
      await reddedilir(govde([{ isEmriId: b.ie[1]!, giden: t(null, 9) }]), 409, /birleşecek parti henüz gelmedi.*Beklenen: .*\/1\./);
    } finally { await ayar(null); }
  });

  test('K8, K22: planlamanın ayırdığı kol beklenirken kayıt, kolun numarasını söyleyerek reddedilir', async () => {
    const e = await ac(['m', 'm', 'm']);
    await terminal.say(e.id, e.ie[0]!, 9);
    const { kol: _ } = await ayir(e.id, e.ie[0]!);
    await terminal.bitir(e.id, e.ie[0]!);
    const bol = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${e.id}/bol`, { adimSira: 2, adet: 3, birlesmeOpNo: 30, surum: await surum(e.id) });
    assert.equal(bol.durum, 200, bol.ham);
    const parti = await emirNo(bol.govde.altEmirId);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 6) }], uretenle()));
    await yaz(govde([{ ...(await bitirme(e.id, e.ie[1]!)) }]));
    const s = await satir(e.id, e.ie[2]!);
    assert.match(s.katilacak!.metin, /1 parça kalite kararı bekliyor, 3 parça ayrı partide, bu operasyonda katılacak/);
    await reddedilir(govde([{ isEmriId: e.ie[2]!, saglam: t(null, 6) }], uretenle()), 409, new RegExp(`birleşecek parti henüz gelmedi.*Beklenen: .*${parti}`));
  });

  test('K23: kontrol ile kayıt arasında sayı değişirse kayıt reddedilir; kişi görmediği sayıyla bitirmez', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }], uretenle()));
    const g = govde([await bitirme(e.id, e.ie[1]!)]);
    assert.equal((await kontrol(g)).durum, 200);
    await karar(e.kayit, 'kabul');
    await reddedilir(g, 409, /Gelen 10, yazılan 9; ikisi eşit olmadan/);
    await yaz(govde([{ isEmriId: e.ie[1]!, hurda: t(0, 1) }], { ...uretenle(), hurdaNedeniId: hurdaNedeni() }));
    await reddedilir(g, 409, /Bu arada değişti/);
  });

  test('bitir false: kişi açık bırakmayı seçtiyse kol o arada kapansa da operasyon bitmez', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await karar(e.kayit, 'hurda');
    const { y } = await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9), bitir: false }], uretenle()));
    assert.deepEqual([y.uyarilar.at(-1), (await satir(e.id, e.ie[1]!)).bitirilmedi], ['OP 20 açık kalacak: adedi tamam, bitirilmedi.', true]);
  });

  test('Risk Ş3: başkasının açık çalışması masadan kapatılmaz; hiç başlamamış operasyon 0 adetle bitirilmez', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await terminal.say(e.id, e.ie[1]!, 9);
    const acikKatilim = () => o().sahip.sorgu('SELECT 1 FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND cikis IS NULL', [e.ie[1]]);
    const g = govde([await bitirme(e.id, e.ie[1]!)]);
    await reddedilir(g, 409, /Operasyonda açık çalışma var; terminalden bitirilir\./);
    assert.equal((await acikKatilim()).length, 1);
    const b = await bekleyenli(['m', 'm', 'm']);
    await reddedilir(govde([{ isEmriId: b.ie[1]!, saglam: t(null, 0), hurda: t(null, 0), bitir: true }], uretenle()), 409, /çalışmıyor/);
  });

  test('K27, E17: bitirmenin yetkisi girişi yapanındır; iç operasyon terminal.uret, fason uretim-emirleri.fason ister', async () => {
    const [a, b] = [await bekleyenli(['m', 'm', 'm']), await bekleyenli(['m', 'h', 'm'])];
    await yaz(govde([{ isEmriId: a.ie[1]!, saglam: t(null, 9) }], uretenle()));
    await yaz(govde([{ isEmriId: b.ie[1]!, giden: t(null, 9), saglam: t(null, 9) }]));
    const [ic, fason] = [govde([await bitirme(a.id, a.ie[1]!)], uretenle()), govde([await bitirme(b.id, b.ie[1]!)])];
    await reddedilir(ic, 403, /terminalde üretim yetkisi gerekir/, 'uretimsiz');
    await reddedilir(fason, 403, /fasonu kapatma yetkiniz yok/, 'fasonsuz');
    await yaz(fason, 'uretimsiz');
    await yaz(ic, 'fasonsuz');
    const kim = await o().sahip.tek<{ k: number }>("SELECT kisi_id AS k FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'bitir'", [a.ie[1]]);
    assert.equal(kim?.k, kisiler.get('fasonsuz'), 'bitirme kaydı girişi yapanın adıyladır');
  });

  test('K25: terminalde Bitir bugünkü gibi biter ve birleşme kayar; K26: toplam sonraki operasyonun işlediğinin altına inmez', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 9) }, { isEmriId: e.ie[2]!, saglam: t(null, 9) }], uretenle()));
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(9, 8) }], { neden: 'ORN düzeltme' }), 409, /sonraki adımda sayıldı/);
    await terminal.bitir(e.id, e.ie[1]!);
    assert.deepEqual([(await satir(e.id, e.ie[1]!)).durum, (await emir(e.kol)).birlesme], ['tamam', 30]);
  });

  test('E13: birleşmesi kaymış, yeniden açılan operasyon artınca yine biter; birleşme ikinci kez kaymaz', async () => {
    const e = await bekleyenli(['m', 'm', 'm']);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(null, 8) }], uretenle()));
    await terminal.bitir(e.id, e.ie[1]!);
    await yaz(govde([{ isEmriId: e.ie[1]!, saglam: t(8, 9) }], uretenle()));
    assert.deepEqual([(await sayilar(e.id))[1], (await emir(e.kol)).birlesme], [[9, null, 9, 0, 'tamam'], 30]);
  });
});
