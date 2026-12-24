import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, isEmriKaynagiYaz, kararliSayimiSonuclandir, planlanacakIsEmirleri, takipAdimlari } from '../uretim-emirleri/disari.ts';
import { istasyonKonumuBul } from './servis.ts';
import { istasyonlarinIsMalzemeleri } from './servis/uretim.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import type { Hata } from './hatali-parca-ortak.test.ts';

describe('stok: hatalı parça istasyonun iş malzemesinde (gerçek PostgreSQL)', () => {
  const {
    kisiler, o, istek, istasyon, makineEkle, emirAc, terminal, siradaki, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, istasyonaVer, hazirla, sonuc,
    adimlari, surum, bol, ayriKur, dalliKur,
  } = hataliParcaOrtami();

  // 4772: iş malzemelerinin paydası adımın kalanıdır; iş panosunun okuduğu hedef ve işlenenle aynı sayıdır.
  const isMalzemesi = async (istasyonId: number, e: number, opNo: number) => {
    const c = await istek<IsMalzemeleriCevabi & Hata>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const satirlar = c.govde.isler.filter((i) => i.uretimEmriId === e && i.opNo === opNo);
    assert.equal(satirlar.length, 1);
    const { kalanAdet, malzemeler: [m] } = satirlar[0]!;
    const pano = await o().vt.tx(async (db) => {
      const is = (await planlanacakIsEmirleri(db)).find((i) => i.uretimEmriId === e && i.opNo === opNo)!;
      return Math.max(0, is.adimAdedi! - (await takipAdimlari(db, [e])).get(e)!.find((a) => a.opNo === opNo)!.tuketim);
    });
    assert.equal(kalanAdet, pano, 'iş panosunun kalanıyla aynı');
    return [Number(m!.istasyonda), Number(m!.gereken), kalanAdet, m!.eksik];
  };
  const isMalzemesiIste = (istasyonId: number, uretimEmriId: number, opNo: number, malzemeId: number, kaynakKonumId: number | null) =>
    istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId, uretimEmriId, opNo, malzemeId, kaynakKonumId, buEmrin: null, kaynakKimligi: randomUUID() });
  // Hurda düzeltmesi yetkilinindir.
  const istasyonSatirlari = async (istasyonId: number, e: number, opNo = 10) =>
    (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`)).govde.isler.find((i) => i.uretimEmriId === e && i.opNo === opNo)!.malzemeler;
  const sonOpNo = async (e: number) => (await o().vt.tek<{ n: number }>("SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'calisiyor'", [e]))!.n;
  const hurda = async (e: number, adet: number) =>
    terminal(e, { tur: 'hurda', adet, hurdaNedeniId: (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }, adet > 0);
  const konumOf = (istasyonId: number) => o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
  const istekler = async (e: number, malzemeId: number) =>
    (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id', [e, malzemeId])).map((x) => Number(x.m));

  test('4772 önceki adım 1 hurdayla bitti: sonraki adım 9 parça ister, önceki istasyondan 9 alır; önceden bitmemişken 10 yazar', async () => {
    const x = await ayriKur(3, { hammadde: '10' });
    await x.basla(x.e);
    await x.say(x.e, 9);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 10, 10, true]);
    assert.equal((await hurda(x.e, 1)).durum, 200);
    await x.kapat(x.e);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 9, 9, true]);
    const al = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [9, 9, 9, false]);
    const yine = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(yine.durum, 400);
    assert.match(yine.govde.mesaj ?? '', /istasyonda yeterli var/);
    // Malzeme geldikten sonra hedef düşerse fazlası durur, yeni istek açılmaz.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 7 WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [9, 7, 7, false]);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, null)).durum, 400);
  });

  test('4772 önceki istasyonda fazlası dururken alma, adımın hedefi kadardır', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 7 WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    assert.deepEqual(await x.yerler(), ['A OP10 3', 'B OP10 7']);
  });

  test('4772 hammaddeli adım: hurda kalandan düşer, geri alınınca döner; depodan yalnız kalan istenir, hurdanın yerine malzeme genel istekle istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], miktar: '2.5', stok: '40', teslim: '17.5' });
    await baslat(x.e);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [17.5, 25, 10, false]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [5, 12.5, 5, false]);
    assert.equal((await hurda(x.e, 2)).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 7.5, 3, true]);
    assert.equal((await hurda(x.e, -1)).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [2.5, 10, 4, false]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [7.5]);
    const genel = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '2.5', istasyonId: x.a.id, uretimEmriId: x.e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(genel.durum, 200, JSON.stringify(genel.govde));
    // İlk parça kararı bekleyen parça işlenmiştir.
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) SELECT uretim_emri_id, $2, $3, 'karar_bekliyor', 1, false, id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10",
      [x.e, kisiler.get('operator'), x.a.id]);
    assert.deepEqual((await isMalzemesi(x.a.id, x.e, 10)).slice(1, 3), [7.5, 3]);
  });

  test('4772 kalite kararı bekleyen hatalı parça rafta durur ama kalan işe yetmez: 7 gelmiş, 5 sağlam 2 hatalıyken 3 istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], teslim: '7' });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 2);
    const rafta = async () => (await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).map((r) => Number(r.m));
    assert.deepEqual(await rafta(), [2]);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await rafta(), []);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true], 'karar stoktan düşer, kalan değişmez');
  });

  test('4772 red kararı stok hareketi yazmaz: rafta duran 2 red parça kalan işe yetmez, yine 3 istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], teslim: '7' });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    await karar((await hatali(x.e, 2)).kayit, 'red');
    assert.deepEqual((await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).map((r) => Number(r.m)), [2]);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
  });

  test('4772 önceki adımdan gelen parça: kararı bekleyen ve red hatalı istasyondakinden bir kez düşer', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 2);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false], 'hatalı parça kola geçti, bir kez düşer');
    await karar(h.kayit, 'red');
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false], 'red parça sahipsiz kaldı, yine işe yetmez');
  });

  for (const k of ['hurda', 'kabul', 'rework'] as const) test(`4772 önceki adımdan gelen parça: ${k} kararı istasyondakini ikinci kez düşürmez`, async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    await karar((await hatali(x.e, 2)).kayit, k);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false]);
  });

  // 4826: 7 hammadde gelmiş, 5 sağlam, 2 hatalı. Rework koluna ayrılan parça hammaddesiyle rafta durur; ana emrin kalan işine yetmez.
  const yediGelmis = async (g: { statulu?: number[]; miktar?: string; teslim?: string; hatali?: number } = {}) => {
    const x = await hazirla({ adim: 2, statulu: g.statulu ?? [10], stok: '60', teslim: g.teslim ?? '7', ...(g.miktar === undefined ? {} : { miktar: g.miktar }) });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, g.hatali ?? 2);
    // Satırın istasyondaki ve gereken miktarı.
    const satir = async (e = x.e, istasyonId = x.a.id) => (await isMalzemesi(istasyonId, e, 10)).slice(0, 2);
    const rafta = async () => (await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).reduce((t, r) => t + Number(r.m), 0);
    const saglam = async (e: number, adet: number) => { const r = await terminal(e, { tur: 'saglam', adet }, adet > 0); assert.equal(r.durum, 200, String(r.mesaj)); };
    // Kolun tekrar adımı başka makinede başlar: ana emrin adımı sürer.
    const tekraraGel = async (kol: number, istasyonId = x.a.id) => {
      await bekleyenlereMakine(kol, await makineEkle(istasyonId));
      await baslat(kol); await bitir(kol, (await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [kol]))!.adet);
      await baslat(kol);
    };
    const konumId = await konumOf(x.a.id);
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [konumId, x.hm]))!.p;
    const elle = async (yol: 'cikis' | 'tasima', govde: object): Promise<number> => {
      const c = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', `/stok/${yol}`, { malzemeId: x.hm, partiId, aciklama: null, ...govde });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.hareketIdler[0]!;
    };
    const fire = (miktar: string, uretimEmriId: number | null = x.e) => elle('cikis', { konumId, miktar, cikisNedeni: 'fire', ...(uretimEmriId === null ? {} : { uretimEmriId }) });
    return { ...x, ...h, satir, rafta, saglam, tekraraGel, konumId, partiId, fire, elle };
  };

  test('4826 rework: kol tekrar adımını yapana kadar 2 parça ana emrin değildir, kolun satırında görünür; iki satırın toplamı raftakini aşmaz', async () => {
    const x = await yediGelmis();
    assert.deepEqual(await x.satir(), [0, 3], 'karar yok');
    await karar(x.kayit, 'rework');
    assert.deepEqual([await x.satir(), await x.satir(x.kol)], [[0, 3], [2, 2]]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 5]);
    await x.tekraraGel(x.kol);
    assert.deepEqual([await x.satir(), await x.satir(x.kol)], [[3, 3], [2, 2]], 'rework adımı malzeme düşmez');
    await x.saglam(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [1, 1], 4]);
    await x.saglam(x.kol, -1);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [2, 2], 5]);
    assert.equal((await hurda(x.kol, 1)).durum, 200);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [1, 1], 4]);
    await bitir(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3], 'kol bitti, rafta yalnız ana emrin malzemesi');
  });

  test('4826 kol tekrar adımını eksik bitirir: işlenmeyen parça rafta durur, ana emrin değildir', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    await x.saglam(x.kol, 1);
    await bitir(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
  });

  for (const k of [null, 'rework', 'red', 'hurda', 'kabul'] as const) test(`4826 kolun tekrar adımında 1 parça yeniden hatalı, karar ${k ?? 'yok'}: ana emre yine 0`, async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 1);
    if (k !== null) await karar(h.kayit, k);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], k === 'hurda' || k === 'kabul' ? 1 : 2]);
    if (k !== 'rework') return;
    await x.saglam(x.kol, 1);
    await bitir(x.kol, 1);
    await x.tekraraGel(h.kol);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await x.saglam(h.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 0]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3], 'kolun kolunda işlenen de düşmüştür');
  });

  test('4826 kolun bütünü yeniden hatalı: tekrar adımı kolun içinde açılır, ana emre yine 0', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 2);
    assert.equal(h.kolAcildi, false);
    assert.deepEqual(await x.satir(), [0, 3]);
    await karar(h.kayit, 'rework');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 2]);
    await x.tekraraGel(x.kol);
    await x.saglam(x.kol, 1);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 kolun kolu önce işler: kolda daha işlenmemiş parça düşülmeye devam eder', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 1);
    await karar(h.kayit, 'rework');
    await x.tekraraGel(h.kol);
    await x.saglam(h.kol, 1);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 rework kolu partilere dağıtılır: tekrar adımını yapan partinin parçası düşer, partinin yeniden hatalısı bir kez izlenir', async () => {
    const kolSatiri = (id: number) => o().vt.tek('SELECT adet, surum, birlesme_op_no FROM uretim_emri WHERE id = $1', [id]);
    const dagit = async (x: Awaited<ReturnType<typeof yediGelmis>>, adetler: number[]): Promise<number[]> => {
      const iste = async () => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.kol)}/partilere-dagit`, { surum: await surum(x.kol), partiler: adetler.map((adet) => ({ adet })) });
      assert.equal((await iste()).durum, 409, 'kararı bekleyen hatalı kol');
      await karar(x.kayit, 'rework');
      await x.tekraraGel(x.kol);
      const once = await kolSatiri(x.kol);
      const ret = await iste();
      assert.deepEqual([ret.durum, await kolSatiri(x.kol)], [409, once], 'ana emre katılacak kol dağıtılmaz');
      const ayri = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.kol)}/birlesme-plani`, { birlesmeOpNo: null, surum: await surum(x.kol) });
      assert.equal(ayri.durum, 200, JSON.stringify(ayri.govde));
      const c = await iste();
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const partiler = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.kol])).map((r) => r.id);
      for (const p of partiler) { await bekleyenlereMakine(p, await makineEkle(x.a.id)); await baslat(p); }
      return partiler;
    };
    const x = await yediGelmis();
    const [ilk, ikinci] = await dagit(x, [1, 1]) as [number, number];
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 5]);
    const butun = await hatali(ikinci, 1);
    assert.equal(butun.kolAcildi, false);
    await karar(butun.kayit, 'rework');
    await x.tekraraGel(ikinci);
    await x.saglam(ikinci, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4], 'partinin bütünü yeniden hatalı, kendi içinde işlendi');
    await x.saglam(ilk, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3]);

    const y = await yediGelmis({ teslim: '8', hatali: 3 });
    const [buyuk] = await dagit(y, [2, 1]) as [number, number];
    const biri = await hatali(buyuk, 1);
    assert.equal(biri.kolAcildi, true);
    await karar(biri.kayit, 'rework');
    await y.tekraraGel(biri.kol);
    await y.saglam(biri.kol, 1);
    await istasyonaVer(y, '2');
    assert.deepEqual([await y.satir(), await y.rafta()], [[2, 2], 4], 'partinin kolunda işlenen bir kez düşer');
  });

  test('4826 hatalı kayıt iptal edilince (Hatalı -1) parça yine ana emrindir', async () => {
    const x = await yediGelmis({ hatali: 1 });
    const ikinci = await hatali(x.e, 1);
    assert.deepEqual(await x.satir(), [0, 3]);
    const c = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(ikinci.kayit)}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await x.satir(), [1, 4]);
  });

  test('4826 red kararlı parça raftan elle çıkınca düşme biter: yeni gelen malzeme tam görünür; çıkış geri alınınca döner', async () => {
    const x = await yediGelmis();
    await x.fire('0.5');
    await istasyonaVer(x, '0.5');
    await karar(x.kayit, 'red');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 2], 'redden önceki fire redden sayılmaz');
    const ilk = await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3], '1 red hâlâ rafta');
    await x.fire('1', null);
    assert.deepEqual(await x.satir(), [2, 3], 'emri bilinmeyen çıkış redden sayılmaz');
    await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 3], 2]);
    const g = await istek<Hata>('depo', 'POST', `/stok/hareketler/${String(ilk)}/geri-al`, { aciklama: 'ORN geri alma' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 3], 3]);
  });

  test('4826 kolun içinde red: çıkış kola da ana emre de yazılsa bir kez sayılır', async () => {
    for (const kime of ['kol', 'e'] as const) {
      const x = await yediGelmis();
      await karar(x.kayit, 'rework');
      await x.tekraraGel(x.kol);
      await karar((await hatali(x.kol, 1)).kayit, 'red');
      await x.fire('1', x[kime]);
      assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[0, 3], [1, 1], 1], kime);
      await istasyonaVer(x, '3');
      assert.deepEqual(await x.satir(), [3, 3], kime);
      await x.saglam(x.kol, 1);
      await bitir(x.kol, 1);
      assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3], `${kime}: kol bitince de`);
    }
  });

  test('4826 rework kolu elle iptal edilemez: kalite adımı bitmiştir, parça yolda kalmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    const i = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.kol)}/iptal`, { surum: await surum(x.kol) });
    assert.equal(i.durum, 409);
    assert.deepEqual(await x.satir(), [0, 3]);
  });

  test('4826 birim miktar 2,5: elle çıkan yarım miktar da düşer', async () => {
    const x = await yediGelmis({ miktar: '2.5', teslim: '17.5' });
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '7.5');
    assert.deepEqual(await x.satir(), [7.5, 7.5]);
    await x.fire('2.5'); await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[7.5, 7.5], 9]);
  });

  test('4826 önceki adımdan gelen parça: rework kolunda yeniden red olan ne ana emrin ne kolun satırında işe yarar', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle(x.b.id));
    await baslat(h.kol); await bitir(h.kol, 2); await baslat(h.kol);
    await karar((await hatali(h.kol, 1)).kayit, 'red');
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.b.id, h.kol, 20)], [[3, 3, 3, false], [1, 1, 1, false]]);
  });

  test('4826 tekrar adımı başka istasyonda sayılınca bu raftaki parça yerinde kalır, ana emre yine 0', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    const b = await istasyon();
    await x.tekraraGel(x.kol, b.id);
    await x.saglam(x.kol, 1);
    const burada = (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [x.konumId, x.hm]))!.m;
    assert.deepEqual([await x.satir(), Number(burada)], [[0, 3], 2]);
  });

  for (const k of ['onay', 'ret'] as const) test(`4826 tekrar adımında ilk parça karar bekler, sonra ${k}: malzemesi sayılırken düşmüştür, ana emre üç anda da 0`, async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const y = await yonetici();
    await o().vt.tx((db) => emirSayim(db, y, x.kol, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, x.kol, k));
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
  });

  test('4826 red parça hurda alanına taşınınca düşme biter, geri gelince döner; emri bilinmeyen lotta düşme sürer', async () => {
    const no = siradaki();
    const hurdaAlani = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, $1, 'hurda', 'ORN hurda' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id", [`HPS-H${String(no)}`]))!.id;
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    // Üretim lotunun hammaddesi emrin partisindedir (4750).
    const emrinLotu = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-4826') RETURNING id", [x.hm, x.e, kisiler.get('depo')]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 2, now())", [x.hm, x.konumId, emrinLotu]);
    assert.deepEqual(await x.satir(), [5, 3]);
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: x.konumId, hedefKonumId: kabul, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'depoya dönen parça red değildir');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: kabul, hedefKonumId: x.konumId, miktar: '1' });
    await x.elle('tasima', { kaynakKonumId: x.konumId, hedefKonumId: hurdaAlani, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'tedarikçi lotunun emri bilinmez, düşme sürer');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: x.konumId, hedefKonumId: hurdaAlani, miktar: '2' });
    assert.deepEqual(await x.satir(), [4, 3], 'emrin lotundan çıkan 2 red artık rafta değil');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: hurdaAlani, hedefKonumId: x.konumId, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'geri gelen 1 parça yine red');
  });

  test('4826 iki red arasında çıkan fire ilk redden düşer', async () => {
    const x = await yediGelmis({ hatali: 1 });
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    await x.fire('1');
    await karar((await hatali(x.e, 1)).kayit, 'red');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 red bakiyeden çıkan fire rafı eksiltmez, düşme sürer', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'red', 2, now())", [x.hm, x.konumId, x.partiId]);
    await x.elle('cikis', { konumId: x.konumId, miktar: '2', cikisNedeni: 'fire', uretimEmriId: x.e, kaliteDurumu: 'red' });
    assert.deepEqual(await x.satir(), [3, 3]);
    await x.fire('2');
    assert.deepEqual(await x.satir(), [3, 3], 'serbest çıkış redden düşer');
  });

  test('4826 hurda sayımının kendi çıkışı ve fire dışında elle çıkış redden sayılmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    assert.equal((await hurda(x.e, 1)).durum, 200);
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 2], 4]);
    await x.elle('cikis', { konumId: x.konumId, miktar: '1', cikisNedeni: 'numune', uretimEmriId: x.e });
    assert.deepEqual([await x.satir(), await x.rafta()], [[1, 2], 3]);
  });

  test('4826 aynı istasyondaki hâl almış parçanın çıkışı hammaddedeki reddi azaltmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    // Elle çıkış ekranı hâl almış parçayı seçtirmez; kayıt doğrudan yazılır.
    const cikis = (statuId: number | null) => o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $6) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, miktar, kaynak_konum_id, kaynak_statu_id, cikis_nedeni, uretim_emri_id, kisi_id)
           VALUES ('cikis', $1, $2, 'kisi', 2, $3, $4, 'fire', $5, $6) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [x.hm, x.partiId, x.konumId, statuId, x.e, kisiler.get('depo')]);
    await cikis(x.statu.get(10)!);
    assert.deepEqual(await x.satir(), [3, 3]);
    await cikis(null);
    assert.deepEqual(await x.satir(), [5, 3]);
  });

  const isMalzemesiSorgusu = async (istasyonId: number): Promise<number> => o().vt.okumaTx(async (db) => {
    let n = 0;
    await istasyonlarinIsMalzemeleri(new Proxy(db, { get: (h, ad, al) => {
      const d = Reflect.get(h, ad, al) as unknown;
      return typeof d !== 'function' ? d : (...a: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, a); };
    } }), [istasyonId]);
    return n;
  });
  test('4826 iş malzemelerinin sorgu sayısı hatalı kayıt ve kol sayısıyla büyümez', async () => {
    const x = await yediGelmis({ hatali: 1 });
    await karar(x.kayit, 'red');
    const bir = await isMalzemesiSorgusu(x.a.id);
    for (let i = 0; i < 3; i += 1) await karar((await hatali(x.e, 1)).kayit, 'red');
    assert.equal(await isMalzemesiSorgusu(x.a.id), bir);
  });

  // 4852: hâl değiştirmeyen OP10; 7 gelmiş, 5 sağlam. OP20 başka istasyondadır (ayri: false ise aynı yerde).
  const yerinde = async (g: { statulu?: number[]; miktar?: string; teslim?: string; adim?: number; saglam?: number; ayri?: boolean } = {}) => {
    const x = await hazirla({ adim: g.adim ?? 3, statulu: g.statulu ?? [], stok: '60', teslim: g.teslim ?? '7', ...(g.miktar === undefined ? {} : { miktar: g.miktar }) });
    const b = await istasyon(), c = await istasyon();
    const ops = await adimlari(x.e);
    const y = await yonetici();
    const yerles = (n: number, makine: number) => o().vt.tx((db) => isEmriKaynagiYaz(db, y, ops[n]!, { tur: 'makine', id: makine }));
    if (ops.length > 1) await yerles(1, g.ayri === false ? await makineEkle(x.a.id) : b.makine);
    if (ops.length > 2) await yerles(2, c.makine);
    await baslat(x.e);
    const say = async (adet: number, e = x.e) => { const r = await terminal(e, { tur: 'saglam', adet }, adet > 0); assert.equal(r.durum, 200, String(r.mesaj)); };
    if ((g.saglam ?? 5) > 0) await say(g.saglam ?? 5);
    const satir = async (opNo = 10, istasyonId = x.a.id, e = x.e) => (await isMalzemesi(istasyonId, e, opNo)).slice(0, 2);
    const konumId = await konumOf(x.a.id);
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL ORDER BY id LIMIT 1', [konumId, x.hm]))!.p;
    const gonder = async (miktar: string, hedef: object, ek: object = {}, kaynakKonumId = konumId) => {
      const c2 = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder',
        { malzemeId: x.hm, miktar, statuId: null, kaynak: { konumId: kaynakKonumId }, hedef, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true, ...ek });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.teslim;
    };
    const kapat = async (t: { id: number; surum: number }, yol: 'teslim-al' | 'reddet' | 'iptal-et', miktar?: string, kim = 'operator') => {
      const c2 = await istek<Hata>(kim, 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...(yol === 'teslim-al' ? { alinan: miktar } : yol === 'reddet' ? { neden: 'ORN red' } : {}) });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
    };
    const elle = async (yol: 'cikis' | 'tasima', govde: object): Promise<number> => {
      const c2 = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', `/stok/${yol}`, { malzemeId: x.hm, partiId, aciklama: null, ...govde });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.hareketIdler[0]!;
    };
    const adimBaslat = (n: number) => o().vt.tx((db) => emirBaslat(db, y, x.e, undefined, undefined, ops[n], { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    // OP20 (ve OP30) önceki adım sürerken başlar.
    const paralel = async () => {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND sira > 1", [x.e]);
      await adimBaslat(1);
    };
    const adimSay = (n: number, tur: 'saglam' | 'hurda', adet: number) => o().vt.tx(async (db) => emirSayim(db, y, x.e, sayimGovdesi.parse(
      tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: (await db.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }), { ilkParca: 'gerekmez', isEmriId: ops[n]! }));
    return { ...x, b, c, ops, adimBaslat, paralel, adimSay, yerles, say, satir, konumId, partiId, gonder, kapat, elle };
  };
  // Partisi emre açılmış malzeme (fasondan ya da akıştan dönen gibi).
  const emrinLotu = async (x: { hm: number; e: number; konumId: number }, miktar: string): Promise<number> => {
    const id = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id", [x.hm, x.e, kisiler.get('depo'), `ORN-4852-${String(x.e)}`]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [x.hm, x.konumId, id, miktar]);
    return id;
  };

  test('4852 hâl değiştirmeyen ilk adım: sayılan parça hammadde değildir; istenen, gelen ve ileri giden', async () => {
    const x = await yerinde();
    assert.deepEqual(await x.satir(), [2, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 400);
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [5, 5], 'yolda');
    await x.kapat(t, 'teslim-al', '4');
    assert.deepEqual(await x.satir(), [5, 5], 'alındı');
    const geri = await x.gonder('1', { istasyonId: x.a.id }, {}, await konumOf(x.b.id));
    await x.kapat(geri, 'teslim-al', '1');
    assert.deepEqual(await x.satir(), [5, 5], 'biri geri geldi');
    await x.say(-1);
    assert.deepEqual(await x.satir(), [6, 6]);
    assert.equal((await hurda(x.e, 1)).durum, 200);
    assert.deepEqual(await x.satir(), [5, 5], 'hurda stoktan düşer');
  });

  for (const yol of ['iptal-et', 'reddet'] as const) test(`4852 ileri giden teslim ${yol}: parça yine burada`, async () => {
    const x = await yerinde();
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [2, 5]);
    await x.kapat(t, yol);
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 sonraki adım parçayı bu istasyondan sayımla çeker; sayımı düşünce geri döner', async () => {
    const x = await yerinde();
    await x.paralel();
    for (const [tur, adet] of [['saglam', 3], ['saglam', -1], ['hurda', 1]] as const) {
      await x.adimSay(1, tur, adet);
      assert.deepEqual(await x.satir(), [2, 5], `${tur} ${String(adet)}`);
    }
  });

  test('4852 sonraki adımın hurda kararı parçayı bu istasyondan kolun hareketiyle düşer', async () => {
    const x = await yerinde({ statulu: [20] });
    await x.paralel();
    await x.adimSay(1, 'saglam', 1);
    const h = await hatali(x.e, 2, x.ops[1]);
    assert.deepEqual(await x.satir(), [2, 5], 'karar yok');
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await x.satir(), [2, 5], 'karar verildi');
  });

  test('4852 arada hâl değiştirmeyen adım varken daha sonraki adım parçayı bu istasyondan çeker', async () => {
    const x = await yerinde();
    await x.paralel();
    await x.adimSay(1, 'saglam', 4);
    await x.adimBaslat(2);
    await x.adimSay(2, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20, x.b.id), await x.satir(30, x.c.id)], [[2, 5], [0, 6], [0, 7]]);
  });

  test('4852 depoya dönen malzeme ileri gitmiş sayılmaz, akıştan depoya bırakılan sayılır; fazlası gönderilince eksiye inmez', async () => {
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'YRD-R1', 'depo_zemini', 'ORN zemin' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const x = await yerinde();
    await x.kapat(await x.gonder('2', { konumId: depo }), 'teslim-al', '2', 'depo');
    assert.deepEqual(await x.satir(), [0, 5]);
    const y = await yerinde();
    await y.gonder('5', { konumId: depo }, { birak: true, akis: { isEmriId: y.ops[0], gerekce: 'ORN tezgah dolu' } });
    assert.deepEqual(await y.satir(), [2, 5]);
    const w = await yerinde();
    const yolda = await w.gonder('5', { konumId: depo }, { akis: { isEmriId: w.ops[0], gerekce: 'ORN depoda bekleyecek' } });
    assert.deepEqual(await w.satir(), [2, 5], 'akıştan depoya, yolda');
    await w.kapat(yolda, 'teslim-al', '5', 'depo');
    assert.deepEqual(await w.satir(), [2, 5]);
    const z = await yerinde();
    await z.kapat(await z.gonder('6', { istasyonId: z.b.id }), 'teslim-al', '6');
    assert.deepEqual([await z.satir(), await z.satir(20, z.b.id)], [[1, 5], [6, 10]]);
  });

  test('4852 iki ardışık adım aynı istasyonda, ikisi de hâl değiştirmiyor: sonraki adım yalnız öncekinden geçeni görür', async () => {
    const x = await yerinde({ ayri: false });
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [5, 10]]);
    await x.paralel();
    await x.adimSay(1, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]]);
    await x.kapat(await x.gonder('3', { istasyonId: x.b.id }), 'teslim-al', '3');
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]], 'OP20 bitirdiği 3 parçayı gönderdi');
  });

  test('4852 iş yarıda başka istasyona alınır: orada sayılmayan parça düşülmez', async () => {
    const x = await yerinde();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [x.ops[0], x.c.id]);
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId: x.hm, miktar: '2', statuId: null, kaynak: { konumId: x.konumId }, hedef: { istasyonId: x.c.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true });
    await x.kapat(t.govde.teslim, 'teslim-al', '2');
    assert.deepEqual(await x.satir(10, x.c.id), [2, 5]);
  });

  test('4852 sonraki adım hâl değiştirir: çektiği, hurdası, geri alınanı ve kendi satırı', async () => {
    for (const ayri of [true, false]) {
      const x = await yerinde({ statulu: [20], ayri });
      const op20 = async () => (ayri ? null : await x.satir(20));
      await x.paralel();
      for (const [tur, adet, kalan] of [['saglam', 3, 7], ['saglam', -1, 8], ['hurda', 1, 7]] as const) {
        await x.adimSay(1, tur, adet);
        assert.deepEqual([await x.satir(), await op20()], [[2, 5], ayri ? null : [kalan - 5, kalan]], `${String(ayri)} ${tur} ${String(adet)}`);
      }
    }
  });

  for (const k of [null, 'rework', 'red', 'hurda', 'kabul', 'sartli_kabul'] as const) test(`4852 hatalı 2 parça, karar ${k ?? 'yok'}: ana satır 0 / 3; kolun yaptığı da işlenmiştir`, async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    if (k !== null) await karar(h.kayit, k);
    assert.deepEqual(await x.satir(), [0, 3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3]);
    if (k !== 'rework') return;
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    for (const kalan of [1, 0]) {
      await x.say(1, h.kol);
      assert.deepEqual(await x.satir(), [3, 3], `kolda ${String(kalan)} kaldı`);
      if (kalan > 0) assert.deepEqual(await x.satir(await sonOpNo(h.kol), x.a.id, h.kol), [kalan, kalan], 'kolun satırı');
    }
    await bitir(h.kol, 2);
    assert.deepEqual(await x.satir(), [3, 3], 'kol katıldı');
  });

  for (const k of ['onay', 'ret'] as const) test(`4852 ilk parça karar bekler, sonra ${k}: üç anda da işlenmiştir`, async () => {
    const x = await yerinde({ saglam: 4 });
    const y = await yonetici();
    await o().vt.tx((db) => emirSayim(db, y, x.e, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    const bekleyen = await x.satir();
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, x.e, k));
    assert.deepEqual([bekleyen, await x.satir()], [[2, 5], [2, k === 'onay' ? 5 : 6]]);
  });

  test('4852 ortadaki hâl değiştirmeyen adım, birim miktar 2,5 ve girdisi sayımda düşen adım', async () => {
    const x = await yerinde({ statulu: [10], saglam: 0 });
    x.statu.set(20, x.statu.get(10)!);
    await bitir(x.e, 7);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, x.konumId)).durum, 200);
    await x.adimBaslat(1);
    assert.deepEqual(await x.satir(20, x.b.id), [7, 7]);
    await x.adimSay(1, 'saglam', 5);
    assert.deepEqual(await x.satir(20, x.b.id), [2, 2]);
    const y = await yerinde({ miktar: '2.5', teslim: '17.5' });
    assert.deepEqual(await y.satir(), [5, 12.5]);
    const z = await yerinde({ statulu: [10] });
    assert.deepEqual(await z.satir(), [2, 5]);
    const tek = await yerinde({ adim: 1 });
    assert.deepEqual(await tek.satir(), [2, 5]);
  });

  test('4852 elle taşınan parça: partisi emrinse ileri gitmiştir, emri bilinmiyorsa işlenmiş sayılmaya devam eder', async () => {
    const x = await yerinde();
    const hedefKonumId = await konumOf(x.b.id);
    await x.elle('tasima', { kaynakKonumId: x.konumId, hedefKonumId, miktar: '1' });
    assert.deepEqual(await x.satir(), [1, 5]);
    const lot = await emrinLotu(x, '2');
    assert.deepEqual(await x.satir(), [3, 5]);
    await x.elle('tasima', { partiId: lot, kaynakKonumId: x.konumId, hedefKonumId, miktar: '2' });
    assert.deepEqual(await x.satir(), [3, 5]);
  });

  test('4852 emrin partisindeki malzeme karantinaya taşınırsa ileri gitmiş sayılmaz', async () => {
    const x = await yerinde();
    const partiId = await emrinLotu(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    const karantina = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-4862', 'karantina' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    await x.elle('tasima', { partiId, miktar: '3', kaynakKonumId: x.konumId, hedefKonumId: karantina });
    assert.deepEqual(await x.satir(), [2, 5]);
  });
  test('4852 başka istasyondaki kolda kabul edilen hatalı parça bu istasyonda işlenmiş sayılmaz', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, x.c.makine);
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    const kk = await hatali(h.kol, 1);
    assert.deepEqual(await x.satir(), [0, 3]);
    await karar(kk.kayit, 'kabul');
    assert.deepEqual(await x.satir(), [1, 3]);
  });

  test('4852 emre elle verilen malzeme işlenenlerin içindedir: raftan yalnız kalanı düşer', async () => {
    for (const [statulu, ilk, sonra] of [[[], [5, 0], [5, 0]], [[10], [2, 3], [1, 4]]]) {
      const x = await yerinde({ statulu: statulu! });
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const verilen = async () => { const [m] = await istasyonSatirlari(x.a.id, x.e); return [Number(m!.istasyonda), Number(m!.emreVerilen ?? 0)]; };
      await x.elle('cikis', { konumId: kabul, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), ilk);
      await x.elle('cikis', { konumId: x.konumId, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), sonra);
    }
  });

  test('4852 iş malzemelerinin sorgu sayısı emirle ve işlenmiş parçayla büyümez', async () => {
    const x = await yerinde({ saglam: 0 });
    const islenmemis = await isMalzemesiSorgusu(x.a.id);
    await x.say(5);
    const sayilar = [islenmemis, await isMalzemesiSorgusu(x.a.id)];
    for (let i = 0; i < 3; i += 1) {
      const e = await emirAc(x.mm, x.hm, await makineEkle(x.a.id), 3);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
      await baslat(e);
      await x.say(1, e);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
    }
    // Hammaddesi gelmemiş emir başlayınca malzeme isteği açılır (4866); isteklerin teslimi tek sorguyla okunur.
    assert.equal(new Set(sayilar.slice(3)).size, 1, sayilar.join(' '));
  });

  test('4852 bölünen emir: iki kolun işlediği de aynı rafta durur, ikisinin satırından düşer', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[2, 3], [2, 2]]);
    await baslat(kol);
    await x.say(1, kol);
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 1]]);
  });

  test('4852 başka istasyondaki kol malzemesini bu raftan alır: giden parça işlenmemiştir', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.deepEqual(await x.satir(), [2, 3]);
    const t = await x.gonder('2', { istasyonId: x.c.id }, { uretimEmriId: kol });
    assert.deepEqual(await x.satir(), [0, 3], 'yolda');
    await x.kapat(t, 'teslim-al', '2');
    assert.deepEqual([await x.satir(), await x.satir(10, x.c.id, kol)], [[0, 3], [2, 2]]);
  });

  test('4852 rafta kolun ihtiyacından az malzeme kalınca kolun satırı da ana emrin işlediğini saymaz', async () => {
    const x = await yerinde({ teslim: '6' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 2]]);
  });

  test('4852 sonraki adımın kolu parçayı bu istasyondan çeker: burada işi süren kolun satırı değişmez', async () => {
    const x = await yerinde({ statulu: [20], teslim: '10' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    await bitir(x.e, 8);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
    const sonrakiKol = await bol(x.e, 2, 3, 30);
    await bekleyenlereMakine(sonrakiKol, await makineEkle(x.b.id));
    await baslat(sonrakiKol);
    await x.say(3, sonrakiKol);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
  });

  test('4852 kolun bütünü yeniden hatalı: kolun içindeki tekrar adımının işlediği de düşer', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await istasyonaVer(x, '3');
    const tekraraGel = async () => { await bekleyenlereMakine(h.kol, await makineEkle(x.a.id)); await baslat(h.kol); await bitir(h.kol, 2); await baslat(h.kol); };
    await tekraraGel();
    const ikinci = await hatali(h.kol, 2);
    assert.equal(ikinci.kolAcildi, false);
    await karar(ikinci.kayit, 'rework');
    await tekraraGel();
    assert.deepEqual(await x.satir(), [3, 3]);
    await x.say(2, h.kol);
    assert.deepEqual(await x.satir(), [3, 3], 'tekrar adımı işledi');
  });

  test('4852 adımın bütünü hatalı, emir içinde rework: tekrar adımının işlediği düşer, sonraki adıma yalnız o geçer', async () => {
    const x = await yerinde({ saglam: 0, ayri: false, teslim: '12' });
    const h = await hatali(x.e, 10);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(x.e, await makineEkle(x.a.id));
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    await x.say(4);
    assert.deepEqual([await x.satir(20), await x.satir(30)], [[4, 10], [0, 10]]);
  });

  test('4852 fasona giden parça gidişte, dönüşte ve gidiş geri alınınca işlenmiştir', async () => {
    const x = await yerinde();
    const fason = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'HPS-FSN', 'fason', 'ORN fason' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const lot = await emrinLotu(x, '7');
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2', [x.konumId, x.partiId]);
    const tasi = async (kaynakKonumId: number, hedefKonumId: number, miktar: string) => {
      const c = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', '/stok/tasima', { malzemeId: x.hm, partiId: lot, kaynakKonumId, hedefKonumId, miktar, aciklama: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await x.satir(), [2, 5]);
      return c.govde.hareketIdler[0]!;
    };
    await tasi(x.konumId, fason, '4');
    await tasi(fason, x.konumId, '3');
    const gidis = await tasi(x.konumId, fason, '2');
    const geri = await istek<Hata>('depo', 'POST', `/stok/hareketler/${String(gidis)}/geri-al`, { aciklama: 'ORN' });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 dalların birleştiği adım aynı istasyonda: her dalın parçasından yalnız o daldan geçen görünür', async () => {
    const d = await dalliKur();
    await d.adimBaslat(d.e, await d.ie(10));
    await o().vt.tx(async (db) => emirSayim(db, await yonetici(), d.e, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { ilkParca: 'gerekmez' }));
    const satir = async (op: number) => (await istasyonSatirlari(d.x.a.id, d.e, op)).map((m) => [m.malzemeId, Number(m.istasyonda), Number(m.gereken)]);
    assert.deepEqual([await satir(10), await satir(20)], [[[d.hm1, 7, 5]], [[d.hm2, 12, 10]]]);
    assert.deepEqual((await satir(30)).sort((a, b) => a[0]! - b[0]!), [[d.hm1, 5, 10], [d.hm2, 0, 10]].sort((a, b) => a[0]! - b[0]!));
  });

  test('4772 bölünen emir: ortak OP10 iki partiyi birden ister ve bir kez yazılır, OP20 her partiye kendi adedini; kol katılınca ana OP20 kolun yaptığını istemez', async () => {
    const x = await ayriKur();
    const kol = await bol(x.e, 2, 4, 30);
    await bekleyenlereMakine(kol, x.b.makine);
    const satirlar = (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(x.a.id)}`)).govde.isler;
    assert.deepEqual(satirlar.map((i) => [i.uretimEmriId, i.opNo, i.kalanAdet]), [[x.e, 10, 10]]);
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.b.id, kol, 20), await isMalzemesi(x.c.id, x.e, 30)].map((m) => m[2]), [6, 4, 10]);
    await x.yap(x.e, 10);
    await x.yap(kol, 4);
    assert.equal((await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [x.e]))!.adet, 10, 'kol katıldı');
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.c.id, x.e, 30)].map((m) => m[2]), [6, 10]);
  });

  test('4772 rework kolu: ana emrin sonraki adımı kol katılana kadar eldeki sağlamı ister, katılınca payda artar', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.equal((await isMalzemesi(x.c.id, x.e, 30))[2], 8);
    await x.yap(kol, 2);
    assert.equal((await isMalzemesi(x.c.id, x.e, 30))[2], 10);
  });

  test('4772 önceki adımın bütünü hurda: kalan 0, eksik yazmaz, istek nedeniyle reddedilir', async () => {
    const x = await ayriKur();
    await x.basla(x.e);
    assert.equal((await hurda(x.e, 10)).durum, 200);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 0 WHERE uretim_emri_id = $1 AND op_no = 10", [x.e]);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 0, 0, false]);
    const c = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /işlenecek parça kalmadı.*Malzeme iste/);
  });
});
