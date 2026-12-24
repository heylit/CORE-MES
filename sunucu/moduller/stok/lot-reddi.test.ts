import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { emirBirlestiYansit } from './servis.ts';
import { redCikisi } from './servis/giris.ts';
import { kaliteDegistir, partiKaliteDurumuYap } from './servis/hareket.ts';
import { kullanilabilirRezervler } from './servis/rezerv-emri.ts';
import { LOT_REDDI_KALKTI } from './sorgular.ts';
import { lotReddiOrtami } from './lot-reddi-ortak.test.ts';

// 4823: üretim lotu akışı kapalıyken parça satın alma lotundadır (partinin emri yok); emrin payı hareketlerindendir. Veriler uydurmadır (ORN-).
// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['emir', 'lot'] as const) describe(`stok: kalite istasyonunun lot reddi, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { hm, basla, depo, ekle, emir, gider, gonder, hatali, ikiEmir, istek, karar, kart, kilitteBulustur, kisi, kisiler, malKabul, o, op20, ret, satirlar, say, statu, tasi, yeniHm } = lotReddiOrtami(`stok_lot_reddi_${paket}`);

  if (paket === 'emir') {
  test('redde geçen parça ilerlemez: ara ve son adımda, emirsiz ve emre bağlı partide', async () => {
    for (const son of [undefined, true] as const) for (const partiVar of [undefined, true] as const) {
      await yeniHm();
      const e = await emir(10, { ...(son ? { son } : {}), ...(partiVar ? { partiVar } : {}) });
      assert.equal(await ret(e, 10), '10', `son ${String(son)}, emre bağlı parti ${String(partiVar)}`);
      assert.equal(await satirlar(e.kal), 'hm/10/red=10');
      assert.equal(await ret(e, 10), '0', 'ikinci ret aynı parçayı bir daha saymaz');
      assert.equal((await gonder(e, 10, e.kal, depo)).durum, 400);
    }
  });

  test('başka emrin parçası serbest kalır, kendi emriyle gönderilir ve sayılır', async () => {
    for (const ayni of [true, false]) {
      const [a, b] = await ikiEmir(ayni);
      assert.equal(await ret(a, 5), '5');
      assert.equal(await satirlar(a.kal), 'hm/10/red=5 hm/10/serbest=3');
      await gider(b, 3);
      const [c, d] = await ikiEmir(ayni);
      assert.equal(await ret(c, 5), '5');
      await basla(d);
      await say(d, 3);
      assert.equal(await satirlar(c.kal), 'hm/10/red=5 hm/20/serbest=3', 'B sayımı A reddini harcamaz');
    }
  });

  test('ayrı istasyondaki emir de kilitlenmez; red parça sayılınca A kalan parçasını korur', async () => {
    await yeniHm();
    const a = await emir(10);
    const b = await emir(3);
    assert.equal(await ret(a, 5), '5');
    assert.equal((await gonder(b, 4, a.kal, depo, { partiId: a.parti })).durum, 400, 'A kalan 5 parçası B için açılmaz');
    await gider(b, 3);
    await gider(a, 5);
  });

  test('red parça iade ya da parti kararıyla çıkınca başka emir yine gönderir', async () => {
    const y = kisiler.get('yonetici')!;
    const [a, b] = await ikiEmir(false);
    assert.equal(await ret(a, 5), '5');
    const karantina = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE parti_id = $2 AND statu_id = $3', [karantina, a.parti, statu.get(10)]);
    await o().vt.tx((db) => redCikisi(db, y, { partiId: a.parti, miktar: '5', aciklama: 'ORN iade', neden: 'tedarikci_iade' }));
    assert.equal(await satirlar(a.kal), 'hm/10/serbest=3');
    await gider(b, 3);
    // Uygunsuzluk (NCR) partiyi emirsiz hareketle red yapar.
    const [c, d] = await ikiEmir(false);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: c.parti, hedef: 'red', aciklama: 'ORN NCR' }));
    await gider(d, 3);
  });

  test('statüsüz ayrılan (depodaki hammadde) istasyondaki red hammaddeyle azalmaz', async () => {
    await yeniHm();
    const e = await emir(5);
    await malKabul(e.kal, 5);
    const partiId = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm()]);
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: hm(), konumId: e.kal.konum, partiId, statuId: null, kaynak: 'serbest', hedef: 'red', miktar: 5000n, uretimEmriId: e.id, aciklama: 'ORN' }));
    const rezerv = [{ malzemeId: hm(), statuId: null, uretimEmriId: e.id, miktar: '10' }];
    assert.deepEqual(await o().vt.tx((db) => kullanilabilirRezervler(db, rezerv)), rezerv);
  });

  test('yoldaki ve teslim edilmiş parça redde geçmez', async () => {
    for (const partiVar of [undefined, true] as const) {
      await yeniHm();
      const e = await emir(10, partiVar ? { partiVar } : {});
      await gider(e, 3);
      assert.equal(await ret(e, 10), '7', `emre bağlı parti ${String(partiVar)}`);
    }
    await yeniHm();
    const g = await emir(10);
    await tasi(g, 10, g.kal, depo);
    assert.equal(await ret(g, 10), '0');
    assert.equal(await satirlar(depo), 'hm/10/serbest=10');
  });

  test('sayılmış parça çıktıdan, kalanı girdiden redde geçer; aynı emrin öteki lotuna dokunulmaz', async () => {
    await yeniHm();
    const e = await emir(10);
    await basla(e);
    await say(e, 4);
    assert.equal(await ret(e, 10), '10');
    assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/20/red=4');
    // Hurdası sayılmış parça stoktan çıkmıştır: 10'luk lottan 4 sağlam ve 4 girdi redde geçer, öteki lotun 10 parçası kalır.
    await yeniHm();
    const h = await emir(20);
    await basla(h);
    await say(h, 4);
    const [k, hurdaNedeniId] = [await kisi('operator'), await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'LR-HN'", [])];
    await o().vt.tx((db) => emirSayim(db, k, h.id, sayimGovdesi.parse({ tur: 'hurda', adet: 2, hurdaNedeniId }), { ilkParca: 'gerekmez' }));
    assert.equal(await ret(h, 10), '8');
    assert.equal(await satirlar(h.kal), 'hm/10/red=4 hm/10/serbest=10 hm/20/red=4');
    // Bölünmüş işte iki lot aynı adımdadır: birincinin 4'ü sayılmış, ikincinin sayılanı yoktur.
    for (const [sayilan, beklenen] of [[4, 'hm/10/red=6 hm/10/serbest=10 hm/20/red=4'], [0, 'hm/10/red=10 hm/10/serbest=6 hm/20/serbest=4']] as const) {
      await yeniHm();
      const f = await emir(20);
      await basla(f);
      await say(f, 4);
      assert.equal(await ret(f, 10, { sayilan: { saglam: sayilan, hurda: 0 } }), '10');
      assert.equal(await satirlar(f.kal), beklenen);
    }
  });

  test('bir adede 0,5 giden malzeme: redde geçen adet, stokta yarısı', async () => {
    await yeniHm();
    const e = await emir(10, { birim: '0.5' });
    assert.equal(await ret(e, 6), '6');
    assert.equal(await satirlar(e.kal), 'hm/10/red=3 hm/10/serbest=2');
  });
  }

  if (paket === 'lot') {
  test('ortak lottan emirsiz çıkış olmuşsa bakiyeyi aşmaz; karar bekleyen, şartlı ve zaten red parça değişmez', async () => {
    const y = kisiler.get('yonetici')!;
    const [a] = await ikiEmir(true, [10, 10]);
    // Emirsiz çıkışın bıraktığı: 20 parçadan 12'si duruyor.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 12 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3", [hm(), a.kal.konum, statu.get(10)]);
    assert.equal(await ret(a, 10), '10');
    assert.equal(await satirlar(a.kal), 'hm/10/red=10 hm/10/serbest=2');
    await yeniHm();
    const e = await emir(10);
    for (const [hedef, miktar] of [['red', 1000n], ['karar_bekliyor', 2000n], ['sartli', 3000n]] as const) {
      await o().vt.tx((db) => kaliteDegistir(db, y, { malzemeId: hm(), konumId: e.kal.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar, uretimEmriId: e.id, aciklama: 'ORN' }));
    }
    assert.equal(await ret(e, 10), '4');
    assert.equal(await satirlar(e.kal), 'hm/10/karar_bekliyor=2 hm/10/red=5 hm/10/sartli=3');
  });

  test('adımın kendi reçete malzemesi redde geçmez; reddedilen lotun ürünü red girer, reddedilmeyeninki serbest', async () => {
    for (const reddedilir of [true, false]) {
      await yeniHm();
      const ek = await kart('hammadde');
      const e = await emir(10, { son: true, ek });
      const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ek, miktar: '10', konumId: e.kal.konum }] });
      assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
      if (reddedilir) assert.equal(await ret(e, 10), '10');
      assert.deepEqual(await o().vt.sorgu('SELECT kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0', [ek]), [{ k: 'serbest', m: 10 }]);
      await basla(e);
      await say(e, 4);
      assert.equal(await satirlar(e.kal), reddedilir ? 'hm/10/red=6 urun/-/red=4' : 'hm/10/serbest=6 urun/-/serbest=4');
    }
  });

  test('üste katılmış kolun parçası emrin sayılır', async () => {
    await yeniHm();
    const ust = await emir(5);
    const kol = await emir(3, { ist: ust.ist, kal: ust.kal });
    await o().sahip.sorgu(
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, ust.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId: kisiler.get('yonetici')! }));
    assert.equal(await ret(ust, 8), '8');
    assert.equal(await satirlar(ust.kal), 'hm/10/red=8');
  });

  test('bölünen kolun ana emirden aldığı parça ana emrin reddinde başka emirden karşılanmaz', async () => {
    const [a] = await ikiEmir(true, [10, 5]);
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [a.id]);
    const c = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${String(a.id)}/bol`, { adimSira: 2, adet: 4, surum, birlesmeOpNo: 90 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...a, id: c.govde.altEmirId };
    const y = await kisi('yonetici');
    const adim = await op20(kol);
    await o().vt.tx((db) => isEmriKaynagiYaz(db, y, adim, { tur: 'makine', id: a.kal.makine }));
    await basla(kol);
    await say(kol, 4);
    assert.equal(await ret(a, 10), '6');
    assert.equal(await satirlar(a.kal), 'hm/10/red=6 hm/10/serbest=5 hm/20/serbest=4');
  });

  test('aynı anda iki emrin reti, gönderim ile ret, ret ile kalite kararı: toplam değişmez, kilitlenme yok', async () => {
    const [a, b] = await ikiEmir(true);
    assert.deepEqual(await kilitteBulustur(() => ret(a, 5), () => ret(b, 3)), ['tamam', 'tamam']);
    assert.equal(await satirlar(a.kal), 'hm/10/red=8');
    await yeniHm();
    const e = await emir(10);
    let redde = '';
    assert.deepEqual(await kilitteBulustur<unknown>(() => gonder(e, 4, e.kal, depo), async () => { redde = await ret(e, 10); }), ['tamam', 'tamam']);
    assert.deepEqual([redde, await satirlar(e.kal)], ['6', 'hm/10/red=6 hm/10/serbest=4'], 'yola çıkan 4 parça redde geçmez');
    await yeniHm();
    const f = await emir(10);
    await basla(f);
    const kayit = await hatali(f, 4);
    assert.deepEqual(await kilitteBulustur<unknown>(() => ret(f, 10), () => karar(kayit, 'rework')), ['tamam', 'tamam']);
    assert.equal(await satirlar(f.kal), 'hm/10/red=6 hm/10/serbest=4');
  });

  test('hatalı parçanın kararı lot reddinin yerine geçer: parça ve ürün kararın kalitesindedir, kalanı red', async () => {
    for (const son of [undefined, true] as const) for (const [k, kalite] of [['kabul', 'serbest'], ['sartli_kabul', 'sartli'], ['hurda', null]] as const) for (const onceAyrildi of [false, true]) {
      await yeniHm();
      const e = await emir(10, son ? { son } : {});
      await basla(e);
      let kayit = onceAyrildi ? await hatali(e, 4) : 0;
      // Karar bekleyen parça lot kararına girmez: kararı kendisinindir.
      assert.equal(await ret(e, 10), onceAyrildi ? '6' : '10');
      if (!onceAyrildi) kayit = await hatali(e, 4);
      assert.equal((await karar(kayit, k)).uyari ?? null, null);
      const cikti = son ? 'urun/-' : 'hm/20';
      const [red, verilen] = [`${cikti}/red=6`, kalite === null ? '' : ` ${cikti}/${kalite}=4`];
      const kalkan = await o().vt.sorgu<{ k: string; m: number }>('SELECT hedef_kalite_durumu AS k, miktar::float AS m FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama LIKE $2', [hm(), `${LOT_REDDI_KALKTI}%`]);
      assert.deepEqual(kalkan, kalite === null || onceAyrildi ? [] : [{ k: kalite, m: 4 }]);
      assert.equal(await satirlar(e.kal), `hm/10/red=6${verilen}`, `${k}, son ${String(son)}, önce ayrıldı ${String(onceAyrildi)}`);
      await say(e, 6);
      assert.equal(await satirlar(e.kal), `${red}${verilen}`);
    }
  });

  test('kısmi kabul: yalnız kabul edilen ilerler; ikinci kabul kalandan düşer; başka emrin reddi durur', async () => {
    const [a, b] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(a, 10), await ret(b, 5)], ['10', '5']);
    await basla(a);
    await karar(await hatali(a, 4), 'kabul');
    assert.equal(await satirlar(a.kal), 'hm/10/red=11 hm/20/serbest=4');
    await gider(a, 4, { statuId: statu.get(20)! });
    await karar(await hatali(a, 6), 'kabul');
    assert.equal(await satirlar(a.kal), 'hm/10/red=5 hm/20/serbest=10');
    // Reddedilenden çok parça ayrılır: fazlası öteki emrin reddinden kalkmaz.
    const [c, d] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(c, 6), await ret(d, 5)], ['6', '5']);
    await basla(c);
    await karar(await hatali(c, 10), 'rework');
    assert.equal(await satirlar(c.kal), 'hm/10/red=5 hm/10/serbest=10');
  });
  }
});
