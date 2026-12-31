import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kalemAltParcaKarari } from '#paylasilan/alt-parca-karari.ts';
import type { KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import { siparisAltParcaOrtami, T, type Sip } from './siparis-alt-parca-ortak.test.ts';

// 5666: siparişten açılan emir rotalı alt parçalarını da taşır. Tarihler sabittir, veriler uydurmadır (ORN- kodlu).
describe('5666 siparişten açılan emirde alt parçalar (gerçek PostgreSQL)', () => {
  const { o, c, istek, tamam, kart, adim, siparisYaz, onayla, siparisOnayla, emirler, acilis, surum, urunAc, yururlugeAl, parca, montaj, rotaKalksin, stokGir, sayilar, ihtiyac, tekEmir, siparis, elleAc, tumEmir, yoneticiId, hammadde } = siparisAltParcaOrtami('siparis_alt_parca');

  test('stok yokken alt parçaların bütün adımları emre girer; emir elle çok katmanlı açılanla aynıdır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    const e = await tekEmir(s);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
    const proje = (await o().sahip.tek<{ p: number }>('SELECT proje_id AS p FROM uretim_emri WHERE id = $1', [e.id]))!.p;
    assert.deepEqual(await tumEmir(e.id), await tumEmir(await elleAc(m, 7, proje)));
  });

  test('stoğu yeten parça emre girmez, montaj adımında girdi kalır; ikisi de yeterse emir tek katmanlıdır', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '7');
    const e = await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]));
    assert.deepEqual(await sayilar(e.id), { '0.2': 3, 0: 2 });
    assert.deepEqual([...await ihtiyac(e.id)].sort(([x], [y]) => x - y), [[hammadde(), 14], [a1, 7]].sort(([x], [y]) => x! - y!));
    const iki = await montaj();
    await stokGir(iki.a1, '7');
    await stokGir(iki.a2, '14');
    const s = await siparisOnayla([{ malzemeNo: iki.m, miktar: '7', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(s)).id), s.uyarilar], [{ '-': 2 }, []]);
    assert.deepEqual((await ihtiyac((await tekEmir(s)).id)).get(a2), undefined);
  });

  test('gereken 7: 6 stok yetmez, tamamı üretilir; 7 stok yeter; bitmemiş girişin durumu sayılmaz', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '6');
    await stokGir(a2, '14');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 2 });
    const b = await montaj();
    await stokGir(b.a2, '14');
    await stokGir(b.a1, '7');
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE malzeme_id = $1", [b.a1]);
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: b.m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 2 }, 'kontrol bekleyen giriş serbest değildir');
  });

  test('ikinci sipariş birincinin beklediği stoğu saymaz; birinci iptal edilince yeniden sayar', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const s1 = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    assert.deepEqual(await sayilar((await tekEmir(s1)).id), { '-': 1 });
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 1 });
    await tamam(c.yazan, 'POST', `/siparisler/${s1.id}/iptal`, { surum: await surum('siparisler_siparis', s1.id), neden: 'Deneme' });
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '-': 1 });
  });

  test('aynı siparişin kalemleri stoğu sırayla kullanır; stoktan satılan yedek parça da düşülür', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '10');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }, { malzemeNo: m, miktar: '5', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(s, 0)).id), await sayilar((await tekEmir(s, 1)).id)], [{ '-': 1 }, { '0.1': 2, 0: 1 }]);
    const p2 = await parca();
    const m2 = await urunAc([[[p2, 1]]]);
    await stokGir(p2, '10');
    const yedekli = await siparisYaz([{ malzemeNo: p2, miktar: '4', termin: T, karsilama: 'stok' }, { malzemeNo: m2, miktar: '7', termin: T }]);
    const on = await acilis(yedekli.id);
    assert.deepEqual(on.altParcaStogu?.map((x) => [x.malzemeNo, x.serbest, x.bekleyen]), [[p2, 6, 4]], 'önizleme henüz onaylanmamış siparişin stoktan kalemini de düşer');
    await onayla(yedekli);
    assert.deepEqual(await sayilar((await tekEmir(yedekli, 1)).id), { '0.1': 2, 0: 1 });
  });

  test('aynı parça iki adımdaysa gerekenler toplanır; üç katta stoktaki parçanın altı üretilmez', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 3]], [[p, 4]]]);
    await stokGir(p, '6');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '1', termin: T }]);
    assert.deepEqual(await sayilar((await tekEmir(s)).id), { '0.1': 2, '0.2': 2, 0: 2 });
    const alt = await parca();
    const orta = await urunAc([[[alt, 2]]]);
    const ust = await urunAc([[[orta, 1]]]);
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '0.1.1': 2, '0.1': 1, 0: 1 });
    await stokGir(alt, '30');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '0.1': 1, 0: 1 });
    await stokGir(orta, '5');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '-': 1 });
  });

  test('gereken, fire ve ondalıkla da emrin malzeme ihtiyacına eşittir', async () => {
    const alt = await urunAc([[[hammadde(), 1]]]);
    const orta = await urunAc([[[alt, 3, 7]], []]);
    const m = await urunAc([[[orta, 2, 5]]]);
    const s = await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }]);
    const { dugumler } = (await acilis(s.id)).satirlar[0]!.altParcalar!;
    const gereken = new Map(kalemAltParcaKarari(dugumler, 7, new Map(), new Map()).parcalar.map((x) => [x.malzemeNo, x.gereken]));
    await onayla(s, [{ kalem: 0, malzemeNo: alt, secim: 'stok' }]);
    const e = await tekEmir(s);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, 0: 1 });
    assert.equal((await ihtiyac(e.id)).get(alt), gereken.get(alt));
    const t = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }], [{ kalem: 0, malzemeNo: orta, secim: 'stok' }]);
    assert.equal((await ihtiyac((await tekEmir(t)).id)).get(orta), gereken.get(orta));
  });

  test('kişinin seçimi varsayılandan önce gelir; yetmeyen stok uyarı olur', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '7');
    await stokGir(a2, '3');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }], [{ kalem: 0, malzemeNo: a1, secim: 'uret' }, { kalem: 0, malzemeNo: a2, secim: 'stok' }]);
    assert.deepEqual(await sayilar((await tekEmir(s)).id), { '0.1': 2, 0: 2 });
    assert.deepEqual(s.uyarilar.map((u) => u.replace(/: .* stoktan/, ': KOD stoktan')), ['Kalem 1: KOD stoktan karşılanacak, 11 adet eksik.']);
  });

  test('emre giremeyen alt parça onayı durdurmaz: o kalem tek katmanlı açılır, neden döner', async () => {
    // Üst rota yürürlüğe girdikten sonra alt parçanın rotası yürürlükten kalkmış.
    const [satinAlinan, tam, taslak] = [await kart('hammadde'), await parca(), await parca()];
    const buyuk = await parca();
    const taslakli = await urunAc([[[taslak, 1], [tam, 1]]]);
    await rotaKalksin(taslak);
    const s = await siparisOnayla([
      { malzemeNo: taslakli, miktar: '3', termin: T },
      { malzemeNo: await urunAc([[[buyuk, 1.5]]]), miktar: '4', termin: T },
      { malzemeNo: await urunAc([[[tam, 1], [satinAlinan, 1]]]), miktar: '3', termin: T },
    ]);
    assert.deepEqual([await sayilar((await tekEmir(s, 0)).id), await sayilar((await tekEmir(s, 1)).id), await sayilar((await tekEmir(s, 2)).id)], [{ '-': 1 }, { '-': 1 }, { '0.1': 2, 0: 1 }]);
    // Emre girebilen parça da üretilmez; stoktan beklenen eksiği ayrıca söylenir.
    assert.equal(s.uyarilar.length, 5, JSON.stringify(s.uyarilar));
    assert.match(s.uyarilar[0]!, /^Kalem 1: \S+ alt parçası emre eklenemedi: rotası yürürlükte değil\.$/);
    for (const u of s.uyarilar.slice(1, 3)) assert.match(u, /^Kalem 1: \S+ stoktan karşılanacak, 3 adet eksik\.$/);
    assert.match(s.uyarilar[3]!, /^Kalem 2: \S+ alt parçası emre eklenemedi: ürün başına adedi \(1,5\)/);
    assert.match(s.uyarilar[4]!, /^Kalem 2: \S+ stoktan karşılanacak, 6 adet eksik\.$/);
    await stokGir(taslak, '6');
    const r = await siparisOnayla([{ malzemeNo: taslakli, miktar: '3', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(r)).id), r.uyarilar], [{ '0.1': 2, 0: 1 }, []], 'stoğu yeten parçanın rotası sorulmaz');
  });

  test('teslim takvimi: her parti bütün adımları kendi adediyle taşır, elle bölme yine kapalıdır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '90', termin: '2027-02-10', takvim: [['10', '2027-01-10'], ['30', '2027-01-20'], ['50', '2027-02-10']] }]);
    assert.deepEqual(s.uyarilar, []);
    const l = await emirler(s.satirlar[0]!);
    const ana = l.find((e) => e.ust === null)!;
    const p = l.filter((e) => e.ust !== null);
    assert.deepEqual(p.map((e) => [e.adet, e.teslim, e.takvim]), [[10, '2027-01-10', s.takvim[0]![0]], [30, '2027-01-20', s.takvim[0]![1]], [50, '2027-02-10', s.takvim[0]![2]]]);
    for (const e of p) {
      assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
      assert.deepEqual([...await ihtiyac(e.id)], [[hammadde(), e.adet * 3]]);
    }
    const bol = await istek(c.yazan, 'POST', `/adimli-emirler/${String(p[1]!.id)}/partilere-dagit`, { surum: await surum('uretim_emri', p[1]!.id), partiler: [{ adet: 10 }, { adet: 20 }] });
    assert.equal(bol.statusCode, 409, bol.body);
    assert.match(bol.body, /Çok katmanlı emir bölünmez/);
    assert.equal(ana.ustKayit, true);
    const tasan = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: '2027-02-10', takvim: [['3.5', '2027-01-10'], ['3.5', '2027-02-10']] }]);
    assert.deepEqual(tasan.uyarilar, ['Kalem 1: teslim takvimi partileri açılamadı (teslim takviminde tam sayı olmayan adet var); emir tek parça kaldı, plan son teslime bakar.']);
    assert.equal((await acilis(tasan.id)).satirlar[0]!.dagitimUyarisi, tasan.uyarilar[0]);
  });

  test('rota sonradan yürürlüğe girince emir alt parçaları ve takvimiyle dolar; engelde tek katmanlı dolar', async () => {
    const p = await parca();
    const bekleyen = async (alt: number, takvim: boolean, kesirli = false) => {
      const urun = await kart('mamul');
      const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
      const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: [{ ...adim(), bilesenler: [{ malzemeId: alt, miktar: kesirli ? 1.5 : 1, fireYuzde: 0 }] }] });
      const s = await siparisOnayla([{ malzemeNo: urun, miktar: '9', termin: '2027-02-10', ...(takvim ? { takvim: [['4', '2027-01-10'], ['5', '2027-02-10']] as const } : {}) }]);
      const e = await tekEmir(s);
      assert.deepEqual(await sayilar(e.id), {});
      await yururlugeAl(id, k.surum);
      return { s, e, urun };
    };
    const a = await bekleyen(p, false);
    const proje = (await o().sahip.tek<{ p: number }>('SELECT proje_id AS p FROM uretim_emri WHERE id = $1', [a.e.id]))!.p;
    assert.deepEqual(await tumEmir(a.e.id), await tumEmir(await elleAc(a.urun, 9, proje)));
    const b = await bekleyen(p, true);
    const partiler_ = (await emirler(b.s.satirlar[0]!)).filter((e) => e.ust !== null);
    assert.deepEqual(partiler_.map((e) => [e.adet, e.teslim]), [[4, '2027-01-10'], [5, '2027-02-10']]);
    assert.deepEqual(await sayilar(partiler_[0]!.id), { '0.1': 2, 0: 1 });
    const d = await bekleyen(await urunAc([[[hammadde(), 1]]]), false, true);
    assert.deepEqual(await sayilar(d.e.id), { '-': 1 });
  });

  test('onayı geri alıp yeniden onaylayınca aynı emir bağlanır; stoktan beklenen yetmezse uyarı döner', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    const e = await tekEmir(s);
    const geriAl = async (): Promise<unknown> => tamam(c.yazan, 'POST', `/siparisler/${s.id}/onay-geri-al`, { surum: await surum('siparisler_siparis', s.id), neden: 'Deneme' });
    await geriAl();
    assert.deepEqual((await onayla(s)).uyarilar, []);
    await geriAl();
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 9 WHERE id = $1', [s.satirlar[0]]);
    const son = await onayla(s);
    assert.deepEqual([(await tekEmir(s)).id, (await tekEmir(s)).adet, (await emirler(s.satirlar[0]!)).length, await sayilar(e.id)], [e.id, 9, 1, { '-': 1 }]);
    assert.match(son.uyarilar.join('|'), /^Kalem 1: \S+ stoktan karşılanacak, 2 adet eksik\.$/);
  });

  test('ayar kapalıyken onaylanan siparişte "Eksik emirleri aç" aynı emri açar ve seçimi alır', async () => {
    const { a1, m } = await montaj();
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId()]);
    let s: Sip;
    try { s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]); } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'"); }
    assert.equal((await emirler(s.satirlar[0]!)).length, 0);
    const ac = () => istek(c.yazan, 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, { altParcaSecimleri: [{ kalemId: s.satirlar[0], partiId: null, malzemeNo: a1, secim: 'stok' }] });
    const cevaplar = await Promise.all([ac(), ac()]);
    assert.deepEqual(cevaplar.map((x) => x.statusCode), [200, 200], cevaplar.map((x) => x.body).join());
    assert.deepEqual([(await emirler(s.satirlar[0]!)).length, await sayilar((await tekEmir(s)).id)], [1, { '0.2': 3, 0: 2 }]);
  });

  test('aynı anda onaylanan iki siparişten yalnız biri stoğa güvenir', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const [a, b] = [await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }]), await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }])];
    await Promise.all([onayla(a), onayla(b)]);
    const n = [await sayilar((await tekEmir(a)).id), await sayilar((await tekEmir(b)).id)].map((x) => Object.keys(x).length).sort();
    assert.deepEqual(n, [1, 2]);
  });

  test('FAI partisinde alt parça da FAI kuralıyla açılır; önizleme emrin türünü kullanır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '9', termin: T, partiler: [['fai', '1'], ['seri', '8']] }]);
    const l = await emirler(s.satirlar[0]!);
    assert.equal(l.length, 2);
    for (const e of l) assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('sipariş adedi artınca açılan ek emir aynı kuralla açılır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    // Emir başladığı için büyümez; fark yeni emirdir.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [(await tekEmir(s)).id]);
    const x = await siparis(s.id);
    const govde = {
      firmaId: x.firmaId, musteriSiparisNo: x.musteriSiparisNo, siparisTarihi: x.siparisTarihi, termin: x.termin, paraBirimi: x.paraBirimi, kdvOrani: x.kdvOrani, odemeKosulu: x.odemeKosulu, aciklama: x.aciklama,
      cezaOraniGun: x.cezaOraniGun, cezaTavaniOrani: x.cezaTavaniOrani, odemeVadesiGun: x.odemeVadesiGun, surum: x.surum, gerekce: 'Müşteri adedi artırdı',
      satirlar: x.satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar: '12', birimFiyat: k.birimFiyat, termin: k.termin, aciklama: k.aciklama, karsilama: k.karsilama, siparisBirimiId: null, partiler: [] })),
    };
    const sor = await istek(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, govde);
    assert.equal(sor.statusCode, 409, sor.body);
    const ozet = (sor.json() as { ayrinti: { adetEtkisi: { ozet: string } } }).ayrinti.adetEtkisi.ozet;
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, { ...govde, adetOnayi: ozet });
    const l = await emirler(s.satirlar[0]!);
    assert.deepEqual(l.map((e) => e.adet), [7, 5]);
    assert.deepEqual(await sayilar(l[1]!.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });
});
