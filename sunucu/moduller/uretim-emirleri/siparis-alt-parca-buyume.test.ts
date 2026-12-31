import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { siparisAltParcaOrtami, T, type Sip } from './siparis-alt-parca-ortak.test.ts';

// 5688: sipariş adedi artınca yerinde büyüyen emrin stoktan beklediği alt parça yetmiyorsa plancıya giden bildirim eksiği yazar. Veriler uydurmadır.
describe('5688 büyüyen emirde stoktan beklenen alt parça (gerçek PostgreSQL)', () => {
  const t = siparisAltParcaOrtami('ue_siparis_altparca_buyume');
  const { o, c, istek, tamam, siparisOnayla, emirler, siparis, urunAc, parca, montaj, stokGir, sayilar, tekEmir, rotaKalksin, siparisYaz, elleAc, adim, yururlugeAl, tek } = t;
  // Bildirim değişikliği yapana gitmez; plancı ayrı kişidir.
  before(async () => {
    await t.kisi('planlama_proje');
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, t.yoneticiId()));
  });
  // Kalemlerin yeni adedi yazılır; bildirimdeki eksik cümleleri döner.
  const adetYaz = async (s: Sip, miktarlar: readonly string[], partiler: readonly string[] = []): Promise<string[]> => {
    const x = await siparis(s.id);
    const govde = {
      firmaId: x.firmaId, musteriSiparisNo: x.musteriSiparisNo, siparisTarihi: x.siparisTarihi, termin: x.termin, paraBirimi: x.paraBirimi, kdvOrani: x.kdvOrani, odemeKosulu: x.odemeKosulu, aciklama: x.aciklama,
      cezaOraniGun: x.cezaOraniGun, cezaTavaniOrani: x.cezaTavaniOrani, odemeVadesiGun: x.odemeVadesiGun, surum: x.surum, gerekce: 'Müşteri adedi değiştirdi',
      satirlar: x.satirlar.map((k, i) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar: miktarlar[i]!, birimFiyat: k.birimFiyat, termin: k.termin, aciklama: k.aciklama, karsilama: k.karsilama, siparisBirimiId: null,
        partiler: k.partiler.map((q, j) => ({ emirTuru: q.emirTuru, adet: partiler[j] ?? q.adet, rotaId: q.rotaId })) })),
    };
    const sor = await istek(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, govde);
    assert.equal(sor.statusCode, 409, sor.body);
    const ozet = (sor.json() as { ayrinti: { adetEtkisi: { ozet: string } } }).ayrinti.adetEtkisi.ozet;
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, { ...govde, adetOnayi: ozet });
    const b = await o().sahip.tek<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.siparis-adedi-degisti' AND baslik LIKE '%' || $1 ORDER BY id DESC LIMIT 1", [x.no]);
    return b!.metin.match(/Kalem \d+: \S+ stoktan karşılanacak, [\d,]+ adet eksik\./g) ?? [];
  };
  const eksik = (l: readonly string[]): (string | undefined)[][] => l.map((x) => [/^Kalem (\d+)/.exec(x)?.[1], /, ([\d,]+) adet/.exec(x)?.[1]]);
  // p stoktan beklenen parça, m onu birer tane alan ürün.
  const urun = async (stok: string): Promise<{ p: number; m: number }> => {
    const p = await parca();
    await stokGir(p, stok);
    return { p, m: await urunAc([[[p, 1]]]) };
  };
  const ac = (m: number, miktar: string) => siparisOnayla([{ malzemeNo: m, miktar, termin: T }]);

  test('B1: 7 den 10 a, stok 7: 3 eksik yazar; emir aynı emirdir, adımı değişmez', async () => {
    const { m } = await urun('7');
    const s = await ac(m, '7');
    const once = await tekEmir(s);
    assert.deepEqual(eksik(await adetYaz(s, ['10'])), [['1', '3']]);
    const l = await emirler(s.satirlar[0]!);
    assert.deepEqual(l.map((e) => [e.id, e.adet]), [[once.id, 10]]);
    assert.deepEqual(await sayilar(once.id), { '-': 1 });
  });

  test('B2, B3, B4: yetiyorsa yazmaz; büyürken eksik toplamdır; küçülürken yazmaz', async () => {
    const { p, m } = await urun('10');
    const s = await ac(m, '7');
    assert.deepEqual(await adetYaz(s, ['10']), []);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 4 WHERE malzeme_id = $1', [p]);
    assert.deepEqual(eksik(await adetYaz(s, ['12'])), [['1', '8']]);
    assert.deepEqual(await adetYaz(s, ['9']), []);
  });

  test('B5: önce büyüyen emir, sonra yeni emir stoğu kullanır', async () => {
    const { p, m } = await urun('12');
    const m2 = await urunAc([[[p, 1]]]);
    const s = await siparisOnayla([{ malzemeNo: m2, miktar: '3', termin: T }, { malzemeNo: m, miktar: '7', termin: T }]);
    // Birinci kalemin emri başladı: farkı yeni emirdir; ikincininki büyür.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [(await tekEmir(s)).id]);
    assert.deepEqual(await adetYaz(s, ['5', '9']), [], 'büyüyen 9 alır, başlayanın 3 ü de bekler; yeni emre stok kalmaz ve parçasını kendi üretir');
    const yeni = (await emirler(s.satirlar[0]!)).at(-1)!;
    assert.deepEqual([yeni.adet, await sayilar(yeni.id)], [2, { '0.1': 2, 0: 1 }]);
  });

  test('B6, B7: iki kalem aynı parçayı beklerse ikincinin eksiği birinciden sonradır; öteki siparişin beklediği serbest değildir', async () => {
    const { p, m } = await urun('10');
    const m2 = await urunAc([[[p, 1]]]);
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '3', termin: T }, { malzemeNo: m2, miktar: '3', termin: T }]);
    await ac(await urunAc([[[p, 1]]]), '2');
    // 10 stok, 2 öteki siparişin; kalem 1 altı alır, kalan 2.
    assert.deepEqual(eksik(await adetYaz(s, ['6', '5'])), [['2', '3']]);
  });

  test('B8: alt parçası emirde üretilen büyürse yazmaz; karışıkta yalnız stoktan beklenen yazar', async () => {
    const { m } = await montaj();
    assert.deepEqual(await adetYaz(await ac(m, '3'), ['5']), []);
    const k = await montaj();
    await stokGir(k.a1, '4');
    const s = await ac(k.m, '4');
    assert.deepEqual(await sayilar((await tekEmir(s)).id), { '0.2': 3, 0: 2 });
    assert.deepEqual(eksik(await adetYaz(s, ['6'])), [['1', '2']]);
  });

  test('B9, B10: alt parçasız ürün ve rota bekleyen emir büyürken uyarı yok, kayıt durmaz', async () => {
    const duz = await parca();
    assert.deepEqual(await adetYaz(await ac(duz, '3'), ['5']), []);
    const { m } = await urun('1');
    await rotaKalksin(m);
    const s = await ac(m, '3');
    assert.deepEqual(await adetYaz(s, ['5']), []);
    assert.equal((await tekEmir(s)).adet, 5);
  });

  const durumYaz = (id: number, durum: string) => o().sahip.sorgu('UPDATE uretim_emri SET durum = $2 WHERE id = $1', [id, durum]);

  test('B11: emre ayrılmış stok onundur, eksik sayılmaz; başkasına ayrılan sayılır', async () => {
    const { p, m } = await urun('10');
    const s = await ac(m, '7');
    const e = await tekEmir(s);
    await durumYaz(e.id, 'planli');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 7)', [p, e.id]);
    assert.deepEqual(await adetYaz(s, ['10']), []);
    assert.deepEqual(eksik(await adetYaz(s, ['12'])), [['1', '2']]);
  });

  test('B12: alt parçayı besleyen ayrı emrin getireceği düşülür; bitirdiği adet stoktadır, iki kez düşülmez', async () => {
    const { p, m } = await urun('7');
    const s = await ac(m, '7');
    const e = await tekEmir(s);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [p]);
    const besleyen = await elleAc(p, 7, await tek('SELECT proje_id AS id FROM uretim_emri WHERE id = $1', [e.id]));
    await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [besleyen, e.id]);
    assert.deepEqual(eksik(await adetYaz(s, ['10'])), [['1', '3']]);
    // Besleyen emir 3 adet bitirdi, onlar stokta; 4 daha getirecek: 12 gerekir, 5 eksik.
    await stokGir(p, '3');
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
      SELECT $1, $2, (SELECT min(id) FROM istasyon), 'saglam', 3, max(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [besleyen, t.yoneticiId()]);
    assert.deepEqual(eksik(await adetYaz(s, ['12'])), [['1', '5']]);
    // Besleyen emir bitti, getirdiği 7 stokta: 13 gerekir, 6 eksik.
    await stokGir(p, '4');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 7 WHERE id = $1", [besleyen]);
    assert.deepEqual(eksik(await adetYaz(s, ['13'])), [['1', '6']]);
  });

  test('B15: bölünen besleyen emrin partileri birlikte sayılır; iptal parti getirmez, biten adet iki kez düşülmez, dönecek kolun sağlamı stok sayılmaz', async () => {
    const p = await parca();
    await stokGir(p, '14');
    const m = await urunAc([[[p, 1]]]);
    const besleyenli = async () => {
      const s = await ac(m, '7');
      const e = await tekEmir(s);
      // Çok katmanlı emir bölünmez (1476): rotadan kesilen besleyen tek katmanlı açılır.
      const { uretimEmriId: b } = await tamam<{ uretimEmriId: number }>(c.yazan, 'POST', `/rota/revizyonlar/${String(await tek("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [p]))}/emre-kopyala`,
        { projeId: await tek('SELECT proje_id AS id FROM uretim_emri WHERE id = $1', [e.id]), adet: 7, teslim: null, taslak: true });
      await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1', durum = 'planli' WHERE id = $1", [b, e.id]);
      return { s, e, b, surum: await tek('SELECT surum AS id FROM uretim_emri WHERE id = $1', [b]) };
    };
    const say = (emirId: number, adet: number, sira: 'min' | 'max') => o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
      SELECT $1, $2, (SELECT min(id) FROM istasyon), 'saglam', $3, ${sira}(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [emirId, t.yoneticiId(), adet]);
    const x = await besleyenli();
    const y = await besleyenli();
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [p]);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${String(x.b)}/partilere-dagit`, { surum: x.surum, partiler: [{ adet: 3 }, { adet: 4 }] });
    assert.deepEqual(eksik(await adetYaz(x.s, ['10'])), [['1', '3']]);
    const [uc, dort] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY adet', [x.b])).map((q) => q.id);
    // Dörtlük parti 2 bitirdi (stokta), 2 daha getirecek; üçlük iptal oldu: 12 gerekir, 2 stok, 2 yolda.
    await say(dort!, 2, 'max');
    await stokGir(p, '2');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [uc]);
    // Stoktaki 2 öteki siparişin (y) beklediğidir: 12 - 2 yolda.
    assert.deepEqual(eksik(await adetYaz(x.s, ['12'])), [['1', '10']]);

    const { altEmirId } = await tamam<{ altEmirId: number }>(c.yazan, 'POST', `/adimli-emirler/${String(y.b)}/bol`, { adimSira: 1, adet: 2, birlesmeOpNo: 20, surum: y.surum });
    await say(altEmirId, 2, 'max');
    // Kolun 2 parçası üst emirden geçecek: besleyen yine 7 getirir.
    assert.deepEqual(eksik(await adetYaz(y.s, ['10'])), [['1', '3']]);
  });

  test('B13, B14: beklenen parça emrin kendi adımındandır; reçete değişse de rota yürürlükten kalksa da yazar', async () => {
    const a = await urun('7');
    const s1 = await ac(a.m, '7');
    const b = await parca();
    const { id } = await tamam<{ id: number }>(c.yazan, 'POST', `/rota/urunler/${String(a.m)}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<{ surum: number }>(c.yazan, 'POST', `/rota/revizyonlar/${String(id)}/kaydet`, { surum: 1, aciklama: null, adimlar: [{ ...adim(), bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] }] });
    await yururlugeAl(id, k.surum);
    assert.deepEqual(eksik(await adetYaz(s1, ['10'])), [['1', '3']]);
    for (const kalkan of ['m', 'p'] as const) {
      const u = await urun('7');
      const s = await ac(u.m, '7');
      await rotaKalksin(u[kalkan]);
      assert.deepEqual(eksik(await adetYaz(s, ['10'])), [['1', '3']], kalkan);
    }
  });

  test('aynı kalemin iki partisi büyürse stok sırayla düşer; biri küçülüp öteki büyürse boşalan kullanılır', async () => {
    const u = await urun('7');
    const s = await siparisOnayla([{ malzemeNo: u.m, miktar: '7', termin: T, partiler: [['fai', '1'], ['seri', '6']] }]);
    assert.deepEqual(eksik(await adetYaz(s, ['12'], ['2', '10'])), [['1', '5']]);
    const { p, m } = await urun('17');
    const iki = await siparisOnayla([{ malzemeNo: m, miktar: '10', termin: T }, { malzemeNo: m, miktar: '7', termin: T }]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 14 WHERE malzeme_id = $1', [p]);
    assert.deepEqual(await adetYaz(iki, ['4', '10']), []);
  });

  test('aynı anda büyüyen iki sipariş ve büyürken onaylanan sipariş aynı stoğa güvenmez', async () => {
    const { m } = await urun('14');
    const [s1, s2] = [await ac(m, '7'), await ac(m, '7')];
    const l = await Promise.all([adetYaz(s1, ['10']), adetYaz(s2, ['10'])]);
    assert.deepEqual(l.map((x) => eksik(x)[0]?.[1]).sort(), ['3', '6']);
    const v = await urun('14');
    const buyuyen = await ac(v.m, '7');
    const yeni = await siparisYaz([{ malzemeNo: v.m, miktar: '5', termin: T }]);
    const [b] = await Promise.all([adetYaz(buyuyen, ['10']), t.onayla(yeni)]);
    // Onay önce geçtiyse 5'i alır ve büyüyen 1 eksik yazar; büyüyen önce geçtiyse yeni emir parçasını kendisi üretir.
    const kendi = (await sayilar((await tekEmir(yeni)).id))['0.1'] !== undefined;
    assert.deepEqual(eksik(b), kendi ? [] : [['1', '1']]);
  });
});
