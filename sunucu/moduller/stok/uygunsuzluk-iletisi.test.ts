// 5399: açık uygunsuzluk kaydedilince ekrana dönen ileti, stoktaki gerçek sayıyla. K numaraları planın kabul tablosudur; metinlerin tamamı
// Kalite Merkezi'nin saf testindedir (ayirma-iletisi-kurallar.test.ts). Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotuBagla } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

describe('Uygunsuzluğun stoktan ayırdığını söyleyen ileti (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = uygunsuzlukKarariOrtami('stok_uygunsuzluk_iletisi');
  const { ac, alindi, baslayan, bekler, denge, dus, emirAc, emirNo, gonder, ham, ilkParca, kapat, lotNo, lotun, malKabul, o, olur, istek, op10, sorulan, tamir, yaz, yer, yeniFreze } = t;
  const kod = async (malzemeId: number): Promise<string> => (await o().vt.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [malzemeId]))!.k;
  const urunKodu = async (emirId: number): Promise<string> => kod((await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [emirId]))!.m);
  const kirmizi = async (parti: number): Promise<number> => (await ham(parti))[2]! + (await lotun(parti))[2]!;
  // 40'lık lot: 20 işlenmemiş, 20'si OP 10'dan geçmiş.
  const yarisiIslenmis = async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await op10(e, 20);
    return { e, lot: await lotNo(e.parti), hammadde: await kod(yer.hm), urun: await urunKodu(e.id), emir: await emirNo(e.id) };
  };
  const islenmemis = async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    return { e, lot: await lotNo(e.parti), hammadde: await kod(yer.hm) };
  };

  test('K1-K5, K29: stokta parça ayrılmayan kayıt nedenini söyler, lota dokunulmaz', async () => {
    const { e, lot, hammadde, urun, emir } = await yarisiIslenmis();
    const nedenler: [string, Record<string, unknown>, string][] = [
      ['orn-k1', { lot: 'LT-999999' }, 'LT-999999 numaralı lot stokta yok.'],
      ['orn-k29', { lot: lot.toLowerCase() }, `${lot.toLowerCase()} numaralı lot stokta yok. Stokta ${lot} var, lot no'yu öyle yazın.`],
      ['orn-k2', { lot, parcaNo: urun }, `${lot} lotu ${hammadde} malzemesinin, kayıtta ${urun} yazıyor. Parça no'ya ${hammadde} yazıp lot no'yu silerek kaydedin, sonra lot no'yu yeniden yazın.`],
      ['orn-k3', { lot, emir }, `${lot} lotu ${emir} iş emrinin değil. Hammadde lotunda iş emri boş bırakılır.`],
      ['orn-k4', { emir }, `${emir} iş emrinin stokta lotu yok. Üretimdeki parça hammaddesinin lotunda durur; lot no'yu yazın.`],
      ['orn-k5', { emir: '2099-9999' }, '2099-9999 iş emri bulunamadı.'],
    ];
    for (const [kimlik, alanlar, neden] of nedenler) assert.deepEqual(await yaz(kimlik, { miktar: 5, ...alanlar }), { uyari: `Stoktan hiçbir parça ayrılmadı: ${neden}` }, kimlik);
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[20, 0, 0], [20, 0, 0]]);
    // İş emrinin kendi lotu varsa ve başka malzemeninse o söylenir.
    const baska = await malKabul(e, '3');
    await lotuBagla(o().sahip, baska, e.id);
    assert.deepEqual(await yaz('orn-k4-lotlu', { emir, parcaNo: urun, miktar: 5 }), { uyari: `Stoktan hiçbir parça ayrılmadı: ${emir} iş emrinin lotu ${hammadde} malzemesinin, kayıtta ${urun} yazıyor. Hatalı parçanın lot no'sunu yazın.` });
    assert.deepEqual(await ham(baska), [3, 0, 0]);
  });

  test('K10, K11: ayrılan sayı ve parçanın adı stoktakiyle aynıdır', async () => {
    const a = await yarisiIslenmis();
    assert.deepEqual(await yaz('orn-k10', { lot: a.lot, parcaNo: a.hammadde, miktar: 5 }), {
      uyari: `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 5 adet (işlenmemiş). Lotta başka adımın parçası da var; ayrılanın hatalı olan olduğuna bakın.` });
    assert.deepEqual([await ham(a.e.parti), await lotun(a.e.parti)], [[15, 0, 5], [20, 0, 0]]);
    const b = await yarisiIslenmis();
    assert.deepEqual(await yaz('orn-k11', { lot: b.lot }), { bilgi: `Stokta bu kayıtla ayrılan: ${b.lot} lotundan 40 adet (20 işlenmemiş, 20 OP 10). Miktar boş, lotun hepsi ayrıldı.` });
    assert.deepEqual([await ham(b.e.parti), await lotun(b.e.parti)], [[0, 0, 20], [0, 0, 20]]);
    const c = await islenmemis();
    assert.deepEqual(await yaz('orn-k10-tek', { lot: c.lot, miktar: '5' }), { bilgi: `Stokta bu kayıtla ayrılan: ${c.lot} lotundan 5 adet.` });
    assert.deepEqual(await ham(c.e.parti), [35, 0, 5]);
  });

  test('K8: yoldaki parça ayrılmaz, söylenir; teslim alınınca da serbesttir', async () => {
    const { e, lot } = await yarisiIslenmis();
    const g = await gonder(e, 20);
    assert.deepEqual(await yaz('orn-k8', { lot }), {
      uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 20 adet. Miktar boş, lotta duranın hepsi ayrıldı. 20 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.` });
    await alindi(g, 20);
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[0, 0, 20], [20, 0, 0]]);
    await yeniFreze();
    const f = await emirAc(35, { adimlar: 2 });
    await op10(f, 35);
    await yaz('orn-k8-ham', { lot: await lotNo(f.parti), miktar: 5 });
    await gonder(f, 35);
    assert.deepEqual(await yaz('orn-k8-hepsi', { lot: await lotNo(f.parti), miktar: 5 }), { uyari: 'Stoktan hiçbir parça ayrılmadı: 35 adet yolda. Teslim alınınca ayrı uygunsuzluk açın.' });
  });

  test('K6, K7, K9, K27: miktar lottan çoksa eksiği, lotun parçasını başka uygunsuzluk almışsa onu söyler', async () => {
    const a = await islenmemis();
    assert.deepEqual(await yaz('orn-k9', { lot: a.lot, miktar: 60 }), { uyari: `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 40 adet. Kayıtta 60 adet yazıyor. Lotta başka parça yok.` });
    assert.deepEqual(await yaz('orn-k7', { lot: a.lot, miktar: 5 }), { bilgi: `${a.lot} lotundaki 40 adet zaten kırmızı.` });
    const b = await islenmemis();
    await yaz('orn-k27-once', { lot: b.lot, miktar: 38 });
    assert.deepEqual(await yaz('orn-k27', { lot: b.lot, miktar: 5 }), { uyari: `Stokta bu kayıtla ayrılan: ${b.lot} lotundan 2 adet. Kayıtta 5 adet yazıyor. Lotta 38 adet zaten kırmızıydı.` });
    assert.equal(await kirmizi(b.e.parti), 40);
    const c = await islenmemis();
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: c.e.ist.konum, partiId: c.e.parti, miktar: '40', cikisNedeni: 'diger', aciklama: 'ORN çıkış' }));
    assert.deepEqual(await yaz('orn-k6', { lot: c.lot, miktar: 5 }), { bilgi: `${c.lot} lotunda stokta parça kalmamış (sevk edilmiş ya da kullanılmış).` });
  });

  test('K21, K22, K32: kg virgülle yazılır; iş emrinin birden çok lotu ayrı ayrı, birimleri ayrıysa miktarla karşılaştırılmadan söylenir', async () => {
    const a = await islenmemis();
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{com,birim}', '"kg"') WHERE no = $1`, [yer.hm]);
    assert.deepEqual(await yaz('orn-k21', { lot: a.lot, miktar: '12.5' }), { bilgi: `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 12,5 kg.` });
    assert.deepEqual(await ham(a.e.parti), [27.5, 0, 12.5]);
    const kgLot = await malKabul(a.e, '1.5');
    const b = await islenmemis(), adetLot = await malKabul(b.e, '3');
    await lotuBagla(o().sahip, kgLot, b.e.id);
    await lotuBagla(o().sahip, adetLot, b.e.id);
    assert.deepEqual(await yaz('orn-k32', { emir: await emirNo(b.e.id), miktar: 60 }), { bilgi: `Stokta bu kayıtla ayrılan: ${await lotNo(kgLot)} lotundan 1,5 kg, ${await lotNo(adetLot)} lotundan 3 adet.` });
  });

  test('K23, K24: miktar 0, eksi ya da dört ondalıklıysa lotun hepsi ayrılır ve söylenir', async () => {
    for (const [kimlik, miktar, yazan] of [['orn-k23-0', 0, '0'], ['orn-k23-eksi', '-3', '-3'], ['orn-k24', '5.1234', '5,1234']] as const) {
      const { e, lot } = await islenmemis();
      assert.deepEqual(await yaz(kimlik, { lot, miktar }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet. Kayıtta ${yazan} yazıyor, lotun hepsi ayrıldı.` });
      assert.deepEqual(await ham(e.parti), [0, 0, 40]);
    }
  });

  test('K25, K26: tanınmayan iş emri ve parça no aramayı daraltmaz, söylenir', async () => {
    const { e, lot } = await islenmemis();
    assert.deepEqual(await yaz('orn-k25', { lot, emir: '2099-9999', miktar: 5 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet. 2099-9999 iş emri bulunamadı.` });
    assert.deepEqual(await yaz('orn-k26', { lot, parcaNo: 'ORN-YOK', miktar: 4 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 4 adet. ORN-YOK parça no'su Malzemeler'de yok, lotun hepsine bakıldı.` });
    assert.deepEqual(await ham(e.parti), [31, 0, 9]);
  });

  test('K12, K13, K30: lot ve iş emri boşsa yalnız ilk kayıtta söylenir; stoğu ilgilendirmeyen düzeltmede ileti yoktur', async () => {
    const { lot } = await islenmemis();
    assert.deepEqual(await yaz('orn-k12', { lot: '', emir: '', miktar: 5 }), { bilgi: 'Lot ve iş emri boş, stoktan parça ayrılmadı.' });
    assert.deepEqual(await yaz('orn-k12', { miktar: 8 }), {});
    await yaz('orn-k13', { lot, miktar: '5' });
    for (const degisen of [{ tanim: 'ORN çizik' }, { durum: 'DÖF açıldı' }, { miktar: '5,0' }, { lot: ` ${lot} ` }]) assert.deepEqual(await yaz('orn-k13', degisen), {}, JSON.stringify(degisen));
  });

  test('K14: parça no düzeltilince lot yeniden aranmaz, ileti yolunu söyler; söylenen yol parçayı ayırır', async () => {
    const { e, lot, hammadde, urun } = await yarisiIslenmis();
    await yaz('orn-k14', { lot, parcaNo: urun, miktar: 40 });
    assert.deepEqual(await yaz('orn-k14', { parcaNo: hammadde }), { uyari: 'Stoktan hiçbir parça ayrılmadı: lot yeniden aranmadı. Lot no\'yu silip kaydedin, sonra yeniden yazın.' });
    assert.equal(await kirmizi(e.parti), 0);
    assert.deepEqual(await yaz('orn-k14', { lot: '' }), {});
    assert.deepEqual(await yaz('orn-k14', { lot }), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet (20 işlenmemiş, 20 OP 10).` });
    // Parça ayrıldıktan sonra parça no ürününkine çevrilirse kaydın lotu değişmiş olmaz; stok aynı kalır.
    assert.deepEqual(await yaz('orn-k14', { parcaNo: urun }), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet.` });
    assert.equal(await kirmizi(e.parti), 40);
  });

  test('K2, K3: iletinin söylediği yol parçayı ayırır', async () => {
    const { e, lot, hammadde, urun, emir } = await yarisiIslenmis(), ayrildi = (n: number) => ({ bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan ${n} adet (işlenmemiş).` });
    // İş emri de değişince lot aynı kayıtta yeniden aranır.
    assert.deepEqual(await yaz('orn-k3-yol', { lot, emir, parcaNo: urun, miktar: 5 }), {
      uyari: `Stoktan hiçbir parça ayrılmadı: ${lot} lotu ${emir} iş emrinin değil, ${hammadde} malzemesinin. İş emrini boşaltın, parça no'ya ${hammadde} yazın.` });
    assert.equal(await kirmizi(e.parti), 0);
    const baska = ' Lotta başka adımın parçası da var; ayrılanın hatalı olan olduğuna bakın.';
    assert.deepEqual(await yaz('orn-k3-yol', { emir: '', parcaNo: hammadde }), { uyari: `${ayrildi(5).bilgi}${baska}` });
    await yaz('orn-k2-yol', { lot, parcaNo: urun, miktar: 3 });
    assert.deepEqual(await yaz('orn-k2-yol', { parcaNo: hammadde, lot: '' }), {});
    assert.deepEqual(await yaz('orn-k2-yol', { lot }), { uyari: `${ayrildi(3).bilgi}${baska}` });
    assert.equal(await kirmizi(e.parti), 8);
  });

  test('K2: iş emri doğru, parça no yanlışsa iletinin söylediği yol parçayı bir kez ayırır', async () => {
    const { e, hammadde, urun, emir } = await yarisiIslenmis(), parti = await malKabul(e, '20'), lot = await lotNo(parti);
    await lotuBagla(o().sahip, parti, e.id);
    assert.deepEqual(await yaz('orn-k2-emirli', { lot, emir, parcaNo: urun, miktar: 5 }), {
      uyari: `Stoktan hiçbir parça ayrılmadı: ${lot} lotu ${hammadde} malzemesinin, kayıtta ${urun} yazıyor. Parça no'ya ${hammadde} yazıp lot no'yu ve iş emrini silerek kaydedin, sonra ikisini yeniden yazın.` });
    assert.deepEqual(await yaz('orn-k2-emirli', { parcaNo: hammadde, lot: '', emir: '' }), {});
    assert.deepEqual(await yaz('orn-k2-emirli', { lot, emir }), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet.` });
    assert.deepEqual(await ham(parti), [15, 0, 5]);
  });

  test('K15, K28: miktar değişince stok değişmez, fark söylenir; lot silinip yeniden yazılınca ayrılan toplam söylenir', async () => {
    const { e, lot } = await islenmemis(), ayrilan = (n: number): string => `Stokta bu kayıtla ayrılan: ${lot} lotundan ${String(n)} adet.`;
    await yaz('orn-k15', { lot, miktar: 5 });
    assert.deepEqual(await yaz('orn-k15', { miktar: 8 }), { uyari: `${ayrilan(5)} Kayıtta 8 adet yazıyor. Kalan 3 adet için ayrı uygunsuzluk açın.` });
    assert.deepEqual(await yaz('orn-k15', { miktar: '' }), { uyari: `${ayrilan(5)} Miktar boş ama lotta kalan 35 adet ayrılmadı; onlar için ayrı uygunsuzluk açın.` });
    assert.deepEqual(await yaz('orn-k15', { miktar: 3 }), { uyari: `${ayrilan(5)} Kayıtta 3 adet yazıyor; fazlası kapanışta bırakılır.` });
    assert.deepEqual(await yaz('orn-k15', { miktar: 5 }), { bilgi: ayrilan(5) });
    assert.equal(await kirmizi(e.parti), 5);
    assert.deepEqual(await yaz('orn-k15', { lot: '', miktar: 8 }), { uyari: `${lot} lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.` });
    assert.deepEqual(await yaz('orn-k15', { lot }), { uyari: `${ayrilan(13)} Kayıtta 8 adet yazıyor; fazlası kapanışta bırakılır.` });
    assert.equal(await kirmizi(e.parti), 13);
  });

  test('K16: lot başka lota çevrilince ikisi de söylenir; önceki lottan ayrılanın kullanılan bölümü sayılmaz', async () => {
    const { e, lot } = await islenmemis(), y = await malKabul(e, '10'), yLot = await lotNo(y);
    await yaz('orn-k16', { lot, miktar: 5 });
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, miktar: '2', kaliteDurumu: 'red', cikisNedeni: 'fire', aciklama: 'ORN fire' }));
    assert.deepEqual(await yaz('orn-k16', { lot: yLot }), { uyari: `Stokta bu kayıtla ayrılan: ${yLot} lotundan 5 adet. ${lot} lotundan önce ayrılan 3 adet kırmızı kaldı, kapanışta sorulur.` });
    assert.deepEqual([await ham(e.parti), await ham(y)], [[35, 0, 3], [5, 0, 5]]);
    assert.deepEqual(await yaz('orn-k16', { lot: 'LT-999999' }), {
      uyari: `Stoktan yeni parça ayrılmadı: LT-999999 numaralı lot stokta yok. ${lot} lotundan önce ayrılan 3 adet kırmızı kaldı, kapanışta sorulur. ${yLot} lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.` });
  });

  // Karantina konumundaki parça bırakılırken oradan önce kırmızı çıkar, sonra serbest olur; çıkış yeni bir ayırma değildir.
  for (const [nerede, k] of [['istasyonda', 'orn-k16'], ['karantina konumunda', 'orn-k16-krn']] as const) test(`K16: önceki lottaki (${nerede}) parçayı başka uygunsuzluğun kapanışı bıraktıysa söylenmez; lota dönülünce yalnız yeniden ayrılan sayılır`, async () => {
    const { e, lot } = await islenmemis(), yLot = await lotNo(await malKabul(e, '10')), a = `${k}-a`, b = `${k}-b`;
    if (nerede !== 'istasyonda') {
      const krn = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-KRN', 'karantina' FROM stok_konum WHERE id = $1 RETURNING id", [e.ist.konum]))!.id;
      await olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId: yer.hm, partiId: e.parti, kaynakKonumId: e.ist.konum, hedefKonumId: krn, miktar: '40' }));
    }
    await yaz(b, { lot, miktar: 5 });
    await yaz(b, { lot: yLot });
    await yaz(a, { lot, miktar: 3 });
    assert.deepEqual((await sorulan(a)).map((p) => p.redMiktar), ['8']);
    await tamir(a);
    assert.deepEqual(await ham(e.parti), [40, 0, 0]);
    assert.deepEqual(await yaz(b, { miktar: '5.0', parcaNo: await kod(yer.hm) }), { bilgi: `Stokta bu kayıtla ayrılan: ${yLot} lotundan 5 adet.` });
    assert.deepEqual(await yaz(b, { lot }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet. ${yLot} lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.` });
  });

  test('kaydın eski ayırması başka kapanışta bırakıldıysa ve parça no ürününse "yeniden aranmadı" denmez, neden söylenir', async () => {
    const { e, lot, hammadde, urun } = await yarisiIslenmis(), yLot = await lotNo(await malKabul(e, '10'));
    await yaz('orn-eski-b', { lot, miktar: 5 });
    await yaz('orn-eski-b', { lot: yLot });
    await yaz('orn-eski-a', { lot, miktar: 3 });
    await tamir('orn-eski-a');
    assert.deepEqual(await yaz('orn-eski-b', { lot, parcaNo: urun }), {
      uyari: `Stoktan yeni parça ayrılmadı: ${lot} lotu ${hammadde} malzemesinin, kayıtta ${urun} yazıyor. Parça no'ya ${hammadde} yazıp lot no'yu silerek kaydedin, sonra lot no'yu yeniden yazın. ${yLot} lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.` });
  });

  test('K28: kararı bekleyen parça da lotta kalandır', async () => {
    await yeniFreze();
    const e = await baslayan(), lot = await lotNo(e.parti);
    await bekler(e, 8);
    await yaz('orn-k28-bekleyen', { lot, miktar: 5 });
    assert.deepEqual(await yaz('orn-k28-bekleyen', { miktar: '' }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet. Miktar boş ama lotta kalan 35 adet ayrılmadı; onlar için ayrı uygunsuzluk açın.` });
  });

  test('tersi yazılmış ayırma sayılmaz', async () => {
    const { e, lot } = await islenmemis(), kisiId = t.kisiler.get('yonetici')!;
    await yaz('orn-ters', { lot, miktar: 5 });
    const id = await t.ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE parti_id = $1', [e.parti]);
    const yeri = { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, statuId: null };
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({
        tur: 'geri_alma', geriAlinanId: id, malzemeId: yer.hm, partiId: e.parti, partiSecimi: 'kisi', miktar: '5', kisiId, aciklama: 'ORN',
        kaynakKonumId: yeri.konumId, kaynakKaliteDurumu: 'red', hedefKonumId: yeri.konumId, hedefKaliteDurumu: 'serbest',
      }));
      await bakiyeDegistir(db, { ...yeri, kaliteDurumu: 'red', fark: -5000n });
      await bakiyeDegistir(db, { ...yeri, kaliteDurumu: 'serbest', fark: 5000n });
    });
    assert.deepEqual(await yaz('orn-ters', { miktar: 6 }), { uyari: 'Stoktan hiçbir parça ayrılmadı: lot yeniden aranmadı. Lot no\'yu silip kaydedin, sonra yeniden yazın.' });
  });

  // Kararın uygunsuzluktan çekip geri verdiği parça uygunsuzluğun yeni ayırması ya da bırakması değildir.
  for (const karar of ['onay', 'ret'] as const) test(`uygunsuzluk sürerken ilk parça kararı "${karar}" ve sayı azaltılması ayrılan sayıyı değiştirmez`, async () => {
    await yeniFreze();
    const e = await baslayan(), k = `orn-iletisi-${karar}`, lot = await lotNo(e.parti);
    await bekler(e, 8);
    await yaz(k, { lot });
    await ilkParca(e, karar);
    assert.deepEqual(await yaz(k, { miktar: 40 }), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet.` });
    if (karar === 'onay') {
      await dus(e.id, 3);
      assert.deepEqual(await yaz(k, { miktar: 41 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet. Kayıtta 41 adet yazıyor. Lotta başka parça yok.` });
    }
    await denge();
  });

  test('K18, K33: kapalı açılan kayıt ileti taşımaz; kapanışta yalnız kapanışın uyarısı döner', async () => {
    const { lot, e } = await islenmemis();
    assert.deepEqual(await olur(istek<{ uyari?: string; bilgi?: string }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-k18/onayla', {
      govde: { no: 'orn-k18', durum: 'Kapalı', lot, miktar: 5, mrb: 'Hurda', mrbGerekce: 'ORN' }, surum: null })).then(({ uyari, bilgi }) => [uyari, bilgi]), [undefined, undefined]);
    assert.equal(await kirmizi(e.parti), 0);
    await ac('orn-k33', e.parti, 5);
    await ac('orn-k33-oteki', e.parti, 5);
    assert.deepEqual(await sorulan('orn-k33'), []);
    const uyari = await kapat('orn-k33', 'Tamir (müşteri onaylı)');
    assert.ok(uyari !== '' && !uyari.includes('bu kayıtla ayrılan'), uyari);
  });

  test('K20: onay ucundan yazılıp açık kalan kayıt da iletiyi taşır', async () => {
    const { lot } = await islenmemis();
    const c = await olur(istek<{ uyari?: string; bilgi?: string }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-k20/onayla', { govde: { no: 'orn-k20', durum: 'Açık', lot, miktar: 5, mrb: 'Hurda' }, surum: null }));
    assert.deepEqual([c.uyari, c.bilgi], [undefined, `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet.`]);
  });
});
