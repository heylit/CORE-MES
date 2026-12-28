// 5399 ikinci dilim: açık uygunsuzluk düzeltilince stok da düzelir. Parça no ya da lot düzelince lot yeniden aranır, miktar artınca yalnız fark
// ayrılır, 0'da parça ayrılmaz. F numaraları planın kabul tablosudur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotuBagla } from './karar-eksisi-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

describe('Uygunsuzluk düzeltilince ayrılan parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = uygunsuzlukKarariOrtami('stok_uygunsuzluk_duzeltme');
  const { alindi, baslayan, bekler, denge, emirAc, emirNo, gonder, ham, ilkParca, istek, kapat, lotNo, lotun, malKabul, o, olur, op10, sorulan, tamir, tx, yaz, yer, yeniFreze } = t;
  const kod = async (malzemeId: number): Promise<string> => (await o().vt.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [malzemeId]))!.k;
  const urunKodu = async (emirId: number): Promise<string> => kod((await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [emirId]))!.m);
  // 40'lık işlenmemiş lot.
  const lotlu = async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    return { e, parti: e.parti, lot: await lotNo(e.parti), hammadde: await kod(yer.hm), urun: await urunKodu(e.id) };
  };
  const cikis = (parti: number, konumId: number, miktar: string, cikisNedeni: 'fire' | 'diger' = 'fire', kaliteDurumu: 'red' | 'serbest' = 'red') =>
    olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId, partiId: parti, miktar, kaliteDurumu, cikisNedeni, aciklama: 'ORN çıkış' }));
  // Kurulumdan önce yazılmış kayıt: bugünkü kuralın kabul etmeyeceği gövde doğrudan tabloya konur.
  const eskiyeCevir = (kimlik: string, alanlar: Record<string, unknown>) =>
    o().sahip.sorgu("UPDATE kalite_merkezi_belge SET govde = govde || $2::jsonb WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik, JSON.stringify(alanlar)]);

  test('F1, F2, F18: parça no düzeltilince lot yeniden aranır; ayrıldıktan sonra parça no değişse de yenisi ayrılmaz', async () => {
    const { parti, lot, hammadde, urun } = await lotlu();
    await yaz('orn-f1', { lot, parcaNo: urun, miktar: 5 });
    assert.deepEqual(await yaz('orn-f1', { tanim: 'ORN çizik' }), {});
    assert.deepEqual(await ham(parti), [40, 0, 0], 'yalnız not değişince lot aranmaz');
    assert.deepEqual(await yaz('orn-f1', { parcaNo: hammadde }), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet.` });
    assert.deepEqual(await ham(parti), [35, 0, 5]);
    for (const parcaNo of ['', 'ORN-YOK', urun, hammadde]) {
      await yaz('orn-f1', { parcaNo });
      assert.deepEqual(await ham(parti), [35, 0, 5], parcaNo);
    }
  });

  test('F3, F4, F5, F12: miktar artınca yalnız fark ayrılır; azalınca ve lot silinip yeniden yazılınca stok aynı kalır', async () => {
    const { parti, lot } = await lotlu();
    const kirmizi = async (alanlar: Record<string, unknown>): Promise<number> => { await yaz('orn-f3', alanlar); return (await ham(parti))[2]!; };
    assert.equal(await kirmizi({ lot, miktar: 5 }), 5);
    assert.equal(await kirmizi({ miktar: 8 }), 8);
    assert.equal(await kirmizi({ miktar: 5 }), 8);
    assert.equal(await kirmizi({ lot: '' }), 8);
    assert.equal(await kirmizi({ lot, miktar: 8 }), 8);
    assert.equal(await kirmizi({ miktar: 9.5 }), 9.5);
    assert.deepEqual((await sorulan('orn-f3')).map((p) => p.redMiktar), ['9.5']);
    await tamir('orn-f3');
    assert.deepEqual(await ham(parti), [40, 0, 0]);
  });

  test('F6: lot başka lota çevrilince yenisinden kayıttaki miktar ayrılır, öncekinin ayrılanı durur; geri dönülünce ikinci kez ayrılmaz', async () => {
    const { e, parti, lot } = await lotlu(), y = await malKabul(e, '10'), yLot = await lotNo(y);
    await yaz('orn-f6', { lot, miktar: 5 });
    await yaz('orn-f6', { lot: yLot });
    assert.deepEqual([await ham(parti), await ham(y)], [[35, 0, 5], [5, 0, 5]]);
    await yaz('orn-f6', { lot });
    assert.deepEqual([await ham(parti), await ham(y)], [[35, 0, 5], [5, 0, 5]]);
  });

  test('F7, F15: miktar silinince ya da boşken sonradan yazılınca yenisi ayrılmaz', async () => {
    const { parti, lot, hammadde } = await lotlu();
    await yaz('orn-f7', { lot, miktar: 5 });
    await yaz('orn-f7', { miktar: '' });
    await yaz('orn-f7', { parcaNo: hammadde });
    await yaz('orn-f7', { lot: '' });
    await yaz('orn-f7', { lot });
    assert.deepEqual(await ham(parti), [35, 0, 5]);
    const b = await lotlu();
    await yaz('orn-f15', { lot: b.lot, miktar: '' });
    await yaz('orn-f15', { miktar: 5 });
    assert.deepEqual(await ham(b.parti), [0, 0, 40]);
  });

  test('F7: iş emrinin birinci lotundan ayıran kayıtta miktar silinince ikinci lotu ayrılmaz', async () => {
    // Bir emrin iki lotu ancak malzemeleri ayrıysa olur.
    const { e } = await lotlu(), a = await malKabul(e, '5'), b = await malKabul((await lotlu()).e, '7');
    for (const parti of [a, b]) await lotuBagla(o().sahip, parti, e.id);
    await yaz('orn-f7-emir', { emir: await emirNo(e.id), miktar: 3 });
    assert.deepEqual([await ham(a), await ham(b)], [[2, 0, 3], [7, 0, 0]]);
    await yaz('orn-f7-emir', { miktar: '' });
    assert.deepEqual([await ham(a), await ham(b)], [[2, 0, 3], [7, 0, 0]]);
    await yaz('orn-f7-emir', { miktar: 6 });
    assert.deepEqual([await ham(a), await ham(b)], [[0, 0, 5], [6, 0, 1]], 'fark önce birinci lottan tamamlanır');
  });

  test('F8, F14: ayrılanın bir bölümü kullanılmış ya da sayımda eksik çıkmışsa yerine sağlam parça alınmaz, yalnız artan ayrılır', async () => {
    const { e, parti, lot } = await lotlu();
    await yaz('orn-f8', { lot, miktar: 5 });
    await cikis(parti, e.ist.konum, '2');
    await yaz('orn-f8', { miktar: 6 });
    assert.deepEqual(await ham(parti), [34, 0, 4]);
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, satirlar: [['red', '4', '1'], ['serbest', '34', '34']].map(([kaliteDurumu, beklenenMiktar, sayilanMiktar]) => ({ malzemeId: yer.hm, partiId: parti, kaliteDurumu, beklenenMiktar, sayilanMiktar })) }));
    await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${await t.ekle("SELECT max(id)::int AS id FROM stok_sayim_farki WHERE durum = 'bekliyor'")}/onayla`, { surum: 1 }));
    await yaz('orn-f8', { miktar: 7 });
    assert.deepEqual(await ham(parti), [33, 0, 2]);
  });

  test('F9, F16: aynı lotta iki uygunsuzluk kendi ayırdığını sayar; artan için lotta az parça kaldıysa kalanı ayrılır, eksiği söylenir', async () => {
    const { e, parti, lot } = await lotlu();
    await yaz('orn-f9-a', { lot, miktar: 5 });
    await yaz('orn-f9-b', { lot, miktar: 4 });
    await yaz('orn-f9-a', { miktar: 8 });
    await yaz('orn-f9-b', { parcaNo: await kod(yer.hm) });
    assert.deepEqual(await ham(parti), [28, 0, 12]);
    await cikis(parti, e.ist.konum, '27', 'diger', 'serbest');
    assert.deepEqual(await yaz('orn-f9-a', { miktar: 11 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 9 adet. Kayıtta 11 adet yazıyor. 2 adet ayrılmadı; lotta başka hatalı parça varsa ayrı uygunsuzluk açın.` });
    assert.deepEqual(await ham(parti), [0, 0, 13]);
  });

  for (const karar of ['onay', 'ret'] as const) test(`F10: uygunsuzluk sürerken ilk parça kararı "${karar}" ayrılanı değiştirmez; parça no düzeltmesi 0, miktarın 1 artması 1 ayırır`, async () => {
    await yeniFreze();
    const e = await baslayan(), k = `orn-f10-${karar}`, lot = await lotNo(e.parti);
    await bekler(e, 8);
    await yaz(k, { lot });
    const y = await malKabul(e, '10');
    await yaz(k, { miktar: 40 });
    await ilkParca(e, karar);
    const hal = async () => [await ham(e.parti), await lotun(e.parti)];
    const once = await hal();
    await yaz(k, { parcaNo: await kod(yer.hm) });
    assert.deepEqual(await hal(), once);
    // Lota bir parça daha girer: artan 1 ondan ayrılır.
    await tx((db) => lotaDevret(db, t.kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: e.ist.konum, kaynakParti: y, hedefParti: e.parti, miktar: '1', uretimEmriId: e.id, aciklama: 'ORN devir' }));
    await yaz(k, { miktar: 41 });
    assert.deepEqual(await hal(), [[once[0]![0], once[0]![1], once[0]![2]! + 1], once[1]]);
    await denge();
  });

  test('F11: aynı anda iki düzeltmeden biri yazılır, öteki yeniden okumak zorunda kalır; stok bir kez değişir', async () => {
    const { parti, lot } = await lotlu(), govde = { no: 'orn-f11', durum: 'Açık', lot, miktar: 5 };
    const yolla = (g: Record<string, unknown>, surum: number | null) => istek<{ surum: number }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-f11/yaz', { govde: g, surum });
    const { surum } = await olur(yolla(govde, null));
    const sonuc = await Promise.all([yolla({ ...govde, miktar: 8 }, surum), yolla({ ...govde, miktar: 9 }, surum)]);
    assert.deepEqual(sonuc.map((c) => c.durum).sort(), [200, 409]);
    assert.deepEqual((await ham(parti))[2], sonuc[0]!.durum === 200 ? 8 : 9);
  });

  test('F13: ayrılanın bir bölümü başka lota geçmişse de ilk lotunda ayrılmış sayılır', async () => {
    const { e, parti, lot } = await lotlu(), y = await malKabul(e, '10');
    await yaz('orn-f13', { lot, miktar: 5 });
    await tx((db) => lotaDevret(db, t.kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: e.ist.konum, kaynakParti: parti, hedefParti: y, miktar: '3', uretimEmriId: e.id, kalite: 'red', aciklama: 'ORN bölme' }));
    assert.deepEqual([await ham(parti), await ham(y)], [[35, 0, 2], [10, 0, 3]]);
    await yaz('orn-f13', { miktar: 6 });
    assert.deepEqual([await ham(parti), await ham(y)], [[34, 0, 3], [10, 0, 3]]);
  });

  test('F17: artışta ayrılan parça kararını bekliyorduysa kapanınca yeniden bekler', async () => {
    await yeniFreze();
    const e = await baslayan(), lot = await lotNo(e.parti);
    await bekler(e, 8);
    await yaz('orn-f17', { lot, miktar: 32 });
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[0, 0, 32], [0, 8, 0]]);
    await yaz('orn-f17', { miktar: 35 });
    assert.deepEqual(await lotun(e.parti), [0, 5, 3]);
    await tamir('orn-f17');
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[32, 0, 0], [0, 8, 0]]);
    await ilkParca(e, 'ret');
    assert.deepEqual(await lotun(e.parti), [0, 0, 8]);
  });

  test('yoldan alınan parça, miktar değişince ayrılır', async () => {
    await yeniFreze();
    const e = await emirAc(35, { adimlar: 2 }), lot = await lotNo(e.parti);
    await op10(e, 35);
    const g = await gonder(e, 35);
    await yaz('orn-yolda', { lot, miktar: 5 });
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[0, 0, 5], [35, 0, 0]]);
    assert.deepEqual(await yaz('orn-yolda', { miktar: 8 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet. Kayıtta 8 adet yazıyor. 35 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.` });
    await alindi(g, 35);
    await yaz('orn-yolda', { miktar: 9 });
    assert.deepEqual([await ham(e.parti), await lotun(e.parti)], [[0, 0, 5], [31, 0, 4]]);
  });

  test('F20: miktar 0 ise parça ayrılmaz ve söylenir; eksi ya da dört ondalıklı miktar kaydedilmez', async () => {
    const { parti, lot } = await lotlu();
    const sifir = { uyari: 'Miktar 0, parça ayrılmadı; kayıt açıkken lot sevk edilmez.' };
    assert.deepEqual(await yaz('orn-f20', { lot, miktar: 0 }), sifir);
    for (const miktar of ['-3', '5.1234', '5 adet']) {
      const c = await istek<{ mesaj?: string }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-f20-ret/yaz', { govde: { no: 'orn-f20-ret', durum: 'Açık', lot, miktar }, surum: null });
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      assert.match(JSON.stringify(c.govde), /Etkilenen miktar 0 ya da daha büyük.*miktar|miktar.*Etkilenen miktar 0 ya da daha büyük/);
    }
    assert.deepEqual(await ham(parti), [40, 0, 0]);
    await yaz('orn-f20', { miktar: 2 });
    assert.deepEqual(await ham(parti), [38, 0, 2]);
  });

  test('F20: eskiden 0 ile lotun hepsini ayırmış kayıt düzeltilip kapatılabilir', async () => {
    const { parti, lot } = await lotlu();
    await yaz('orn-f20-eski', { lot, miktar: '' });
    await eskiyeCevir('orn-f20-eski', { miktar: 0 });
    assert.deepEqual(await yaz('orn-f20-eski', { miktar: 5 }), { uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 40 adet. Kayıtta 5 adet yazıyor; fazlası kapanışta bırakılır.` });
    await tamir('orn-f20-eski');
    assert.deepEqual(await ham(parti), [40, 0, 0]);
  });

  test('F21: eski kayıtta okunamayan miktar dururken lot, iş emri ya da parça no değişince miktar istenir; not ve kapanış geçer', async () => {
    const { e, parti, lot, hammadde } = await lotlu(), y = await malKabul(e, '10'), yLot = await lotNo(y);
    await yaz('orn-f21', { lot, miktar: '' });
    await eskiyeCevir('orn-f21', { miktar: '-3' });
    const { surum } = (await o().vt.tek<{ surum: number }>("SELECT surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = 'orn-f21'"))!;
    const eski = { no: 'orn-f21', durum: 'Açık', lot, emir: '', parcaNo: '', miktar: '-3' };
    for (const degisen of [{ lot: yLot }, { emir: await emirNo(e.id) }, { parcaNo: hammadde }]) {
      assert.equal((await istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-f21/yaz', { govde: { ...eski, ...degisen }, surum })).durum, 400, JSON.stringify(degisen));
    }
    assert.deepEqual(await ham(y), [10, 0, 0]);
    await yaz('orn-f21', { miktar: '-3', tanim: 'ORN not' });
    await kapat('orn-f21', 'Hurda');
    assert.deepEqual(await ham(parti), [0, 0, 40]);
  });

  // Bir kaydın bir lottan ayırdığı, o ana kadar o lot yazılıyken kayıtta durmuş en büyük miktarı hiçbir anda geçmez.
  for (let tohum = 1; tohum <= 12; tohum += 1) test(`F19 sıra ${String(tohum)}: kaydet, miktar, lot, parça no, çıkış ve kapanış rastgele sırada`, async () => {
    let s = tohum * 7919;
    const r = (n: number): number => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((s / 2_147_483_648) * n); };
    const { e, parti, lot, hammadde, urun } = await lotlu(), y = await malKabul(e, '30'), yLot = await lotNo(y);
    const lotlar = [{ parti, lot }, { parti: y, lot: yLot }], iz: string[] = [];
    const kayitlar = ['a', 'b'].map((x) => ({ k: `orn-f19-${String(tohum)}-${x}`, lot: '', miktar: '1', parcaNo: '', acik: true, enCok: new Map<string, number>() }));
    const ayirdigi = async (k: string, p: number): Promise<number> => (await o().vt.tek<{ m: number }>(
      `SELECT COALESCE(sum(CASE WHEN h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE -h.miktar END), 0)::float AS m
         FROM kalite_merkezi_karantina d JOIN stok_hareketi h ON h.id = d.stok_hareketi_id WHERE d.ncr_kimlik = $1 AND h.parti_id = $2`, [k, p]))!.m;
    const cikan = new Map<number, number>();
    for (let n = 0; n < 14; n += 1) {
      const x = kayitlar[r(2)]!, l = lotlar[r(2)]!, hamle = r(10);
      if (hamle === 9) {
        const [serbest, , red] = await ham(l.parti), kalite = r(2) === 0 ? 'red' : 'serbest', m = Math.min(1 + r(3), kalite === 'red' ? red! : serbest!);
        if (m > 0) { await cikis(l.parti, e.ist.konum, String(m), 'diger', kalite); cikan.set(l.parti, (cikan.get(l.parti) ?? 0) + m); iz.push(`cikis ${l.lot} ${kalite} ${String(m)}`); }
      } else if (hamle === 8 && x.acik && n > 8 && x.lot !== '') {
        await tamir(x.k);
        x.acik = false;
        iz.push(`kapat ${x.k}`);
      } else if (x.acik) {
        if (hamle < 4) x.miktar = String(r(12));
        else if (hamle < 6) x.lot = r(3) === 0 ? '' : l.lot;
        else x.parcaNo = [hammadde, urun, ''][r(3)]!;
        await yaz(x.k, { lot: x.lot, miktar: x.miktar, parcaNo: x.parcaNo });
        x.enCok.set(x.lot, Math.max(x.enCok.get(x.lot) ?? 0, Number(x.miktar)));
        iz.push(`${x.k} ${x.lot} ${x.miktar} ${x.parcaNo}`);
        // Lot eşleşiyorsa ve lotta parça kaldıysa kayıttaki miktarın tamamı ayrılmıştır.
        const yazili = lotlar.find((z) => z.lot === x.lot);
        if (yazili !== undefined && x.parcaNo !== urun && (await ham(yazili.parti))[0]! > 0) assert.ok(await ayirdigi(x.k, yazili.parti) >= Number(x.miktar), iz.join(' > '));
      }
      for (const z of lotlar) {
        for (const kk of kayitlar.filter((q) => q.acik)) assert.ok(await ayirdigi(kk.k, z.parti) <= (kk.enCok.get(z.lot) ?? 0), `${kk.k} ${z.lot}: ${iz.join(' > ')}`);
        assert.equal((await ham(z.parti)).reduce((a, b) => a + b, 0), (z.parti === parti ? 40 : 30) - (cikan.get(z.parti) ?? 0), iz.join(' > '));
      }
    }
  });
});
