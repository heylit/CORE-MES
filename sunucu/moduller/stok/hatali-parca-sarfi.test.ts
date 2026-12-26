import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { IstasyonSepetiCevabi, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { acikEmirKimlikleri, adimKokleri, isEmriKaynagiYaz, makineSayimAnlari } from '../uretim-emirleri/disari.ts';
import { adimRotaYerleri, emirlerinNetSarfi } from './disari.ts';
import { ilkAdimaGiren } from './kurallar.ts';
import { istasyonKonumuBul, uretimGirdiUyarisi } from './servis.ts';
import { emirMalzemesiHazirla, ilkAdimlar } from './servis/emir-isleri.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import type { Hata, HataliParcaOrtami } from './hatali-parca-ortak.test.ts';

type Kurulum = Awaited<ReturnType<HataliParcaOrtami['hazirla']>>;

describe('stok: hatalı parçanın hammaddesi bir kez düşer (gerçek PostgreSQL)', () => {
  const {
    kisiler, o, istek, istasyon, emirAc, terminal, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, hazirla, sonuc, kolYolu, adimlari, ayrilan, bol, ayriKur,
  } = hataliParcaOrtami();

  test('A statüsüz iki adım, OP10\'da hatalı kol: kol hammadde düşmez, ana OP20 10 düşer; istasyonda 12 -> 2, mamul 10', async () => {
    const x = await hazirla({ adim: 2 });
    const h = await kolYolu(x, 10, 2);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    // Emrin malzeme fişi ve Logo'ya giden sarf emrin net sarfından okunur: emir ve kolu toplam 10.
    const net = (await o().vt.tx((db) => emirlerinNetSarfi(db, [x.e, h.kol]))).filter((s) => s.malzemeId === x.hm);
    assert.deepEqual(net.map((s) => [s.emirId, s.miktar]).sort(), [[x.e, '10.000']]);
  });

  test('B OP10 statülü: kol 1 HM\'yi statüye çevirir, sarf yazmaz; ana OP20 10 statülü parça düşer; statüde parça kalmaz', async () => {
    const x = await hazirla({ adim: 2, statulu: [10] });
    const h = await kolYolu(x, 10, 2);
    const s10 = x.statu.get(10)!;
    const cevirme = await o().vt.tek<{ m: string }>(
      "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND uretim_emri_id = $2 AND kaynak_statu_id IS NULL AND hedef_statu_id = $3",
      [x.hm, h.kol, s10]);
    assert.equal(cevirme!.m, '1.000', 'kol hatalı parçanın hammaddesini bir kez çevirir');
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('G tek adımlı rota: kolun tek adımı 1 HM düşer ve 1 mamul girer (girdi ve taşınan çift değil); toplam 10', async () => {
    const x = await hazirla({ adim: 1 });
    const h = await kolYolu(x, 10, 1);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['9.000', '1.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  // 4695 D2: eksik bitirilen adım geri alınıp tamamlanınca ilk 8 parçanın stok hareketi yinelenmez.
  test('4695 bitişi geri alma: 8 ile bitir, geri al, 10 ile bitir: statüsüz ve statülü yolda 10 HM ve 10 mamul; geri alma stok yazmaz', async () => {
    const hareketSayisi = async (e: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [e]))!.n;
    for (const statulu of [[], [10]]) {
      const x = await hazirla({ adim: 2, statulu });
      const ie1 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = 1', [x.e]))!.id;
      await baslat(x.e);
      await bitir(x.e, 8);
      const once = [await hareketSayisi(x.e), await sonuc(x, [x.e])];
      const c = await istek<Hata>('operator', 'POST', `/adimli-emirler/${x.e}/is-emirleri/${ie1}/bitisi-geri-al`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await hareketSayisi(x.e), await sonuc(x, [x.e])], once, 'geri alma hareket yazmaz, silmez');
      await bitir(x.e, 10);
      if (statulu.length > 0) {
        const cevirme = await o().vt.tek<{ m: string }>(
          "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND uretim_emri_id = $2 AND hedef_statu_id = $3",
          [x.hm, x.e, x.statu.get(10)]);
        assert.equal(cevirme!.m, '10.000', 'yalnız kalan 2 parça çevrilir');
      }
      await baslat(x.e);
      await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, statulu.join());
    }
  });

  // 4695 D3 (Risk K3, K4): emir bittikten sonra geri alınan son adım.
  test('4695 D3 biten emir: 8 ile bitir, geri al, 10 ile bitir: 10 HM ve 10 mamul; geri alma stok yazmaz, kalkan ayırma geri gelmez', async () => {
    for (const adim of [1, 2]) {
      const x = await hazirla({ adim });
      for (let i = 1; i < adim; i += 1) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      await bitir(x.e, 8);
      const son = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [x.e]))!.id;
      const stok = async () => [await o().vt.sorgu('SELECT id, tur, miktar::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id', [x.e]), await sonuc(x, [x.e]), await ayrilan(x, [x.e])];
      const once = await stok();
      const c = await istek<Hata>('operator', 'POST', `/adimli-emirler/${x.e}/is-emirleri/${son}/bitisi-geri-al`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await stok(), once, 'geri alma hareket ve ayırma yazmaz, silmez');
      await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, String(adim));
    }
  });
  const sinir = async (e: number, isEmriId: number) => {
    const c = await istek<{ giren: number | null; sayilan: number; kesin: boolean } & Hata>('operator', 'GET', `/adimli-emirler/${e}/is-emirleri/${isEmriId}/giren-siniri`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const asimlar = async (e: number) => {
    const c = await istek<{ emir: { isEmirleri: { girenAsimi?: { giren: number; sayilan: number } | null }[] } }>('planlama_proje', 'GET', `/adimli-emirler/${e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.emir.isEmirleri.map((i) => i.girenAsimi);
  };
  test('4695 D5 ilk adım: giren teslim alınan hammaddedir; kola ayrılan hatalı da sayılır, bir fazlada uyarı çıkar, -1 ile kalkar', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10] = await adimlari(x.e);
    assert.deepEqual(await sinir(x.e, op10!), { giren: 12, sayilan: 0, kesin: true, ilkAdim: true });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 8 })).durum, 200);
    assert.equal((await hatali(x.e, 2)).kolAcildi, true);
    await terminal(x.e, { tur: 'saglam', adet: 2 }, false);
    assert.deepEqual(await sinir(x.e, op10!), { giren: 12, sayilan: 12, kesin: true, ilkAdim: true });
    assert.deepEqual(await asimlar(x.e), [null, null]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1 })).durum, 200);
    assert.deepEqual((await asimlar(x.e))[0], { giren: 12, sayilan: 13 });
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await asimlar(x.e), [null, null]);
  });

  test('4695 D5 ilk adım: depoya dönen hammadde girenden düşer; yolda teslim, açık istek ya da teslimden önce sayım varsa giren bilinmez', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10] = await adimlari(x.e);
    const giren = async () => { const s = await sinir(x.e, op10!); return [s.giren, s.kesin]; };
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const gonder = async (kim: string, miktar: string, kaynak: object, hedef: object) => {
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>(kim, 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.hm, miktar, statuId: null, kaynak, hedef, uretimEmriId: x.e, kartOnayi: true, kaynakKimligi: randomUUID() });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      return t.govde.teslim;
    };
    const iade = await gonder('operator', '3', { istasyonId: x.a.id }, { konumId: kabul });
    assert.deepEqual(await giren(), [null, false], 'yoldaki dönüş sonuçlanmadan bilinmez');
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${iade.id}/teslim-al`, { surum: iade.surum, alinan: '3' })).durum, 200);
    // Hedef 10, giren 9: devamı gelebilir, kesin değildir.
    assert.deepEqual(await giren(), [9, false]);
    const c = await istek<{ istek?: { id: number } } & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '1', istasyonId: x.a.id, uretimEmriId: x.e, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await giren(), [null, false], 'açık istek');
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'iptal', kapatan_kisi_id = $2 WHERE uretim_emri_id = $1", [x.e, kisiler.get('yonetici')]);
    assert.deepEqual(await giren(), [9, false]);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 1 });
    assert.deepEqual(await giren(), [9, false]);
    await o().sahip.sorgu("UPDATE stok_teslim SET kapanis = now() + interval '1 hour' WHERE uretim_emri_id = $1 AND durum = 'teslim'", [x.e]);
    assert.deepEqual(await giren(), [null, false], 'teslimden önce sayılmış');
  });

  test('4695 D5 ikinci adım: giren önceki adımın sağlamıdır; o bitince kesinleşir; bu adımın hatalısı iki kez düşmez', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10, op20] = await adimlari(x.e);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 6 });
    assert.deepEqual(await sinir(x.e, op20!), { giren: 6, sayilan: 0, kesin: false });
    await bitir(x.e, 10);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 8 });
    await hatali(x.e, 2);
    assert.deepEqual(await sinir(x.e, op20!), { giren: 10, sayilan: 10, kesin: true });
    assert.deepEqual(await asimlar(x.e), [null, null]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1 }, false)).durum, 200);
    assert.deepEqual(await asimlar(x.e), [null, { giren: 10, sayilan: 11 }]);
    assert.equal((await istek('operator', 'GET', `/adimli-emirler/${x.e + 100000}/is-emirleri/${op10}/giren-siniri`)).durum, 404);
  });

  test('4695 D5 kural: birden çok hammaddede en az geleni, aşağı yuvarlanır; biri kayıtsızsa giren bilinmez', () => {
    const t = (malzemeId: number, net: string, yolda = false) => ({ malzemeId, net, yolda });
    const hm = [{ malzemeId: 1, miktar: '0.2500' }, { malzemeId: 2, miktar: '1.0000' }];
    assert.equal(ilkAdimaGiren(hm, [t(1, '2.700'), t(2, '12.000')], new Set()), 10);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000'), t(2, '7.900')], new Set()), 7);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000')], new Set()), null);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000'), t(2, '-1.000')], new Set()), null);
    assert.equal(ilkAdimaGiren([], [], new Set()), null);
  });

  test('geriye uyum: ortadaki adımda hatalı kol (E) ve kök yolu (C) bugünkü gibi 10 HM, 10 mamul', async () => {
    const e = await hazirla({ adim: 3 });
    const he = await kolYolu(e, 20, 3);
    assert.deepEqual(await sonuc(e, [e.e, he.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    const c = await hazirla({ adim: 2 });
    await baslat(c.e);
    const hc = await hatali(c.e, 10);
    assert.equal(hc.kolAcildi, false, 'adımın bütün adedi hatalı: kök yolu');
    await karar(hc.kayit, 'rework');
    await bekleyenlereMakine(c.e, c.a.makine);
    for (let i = 0; i < 3; i += 1) { await baslat(c.e); await bitir(c.e, 10); }
    assert.deepEqual(await sonuc(c, [c.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  // 4722: parça işlenmiş hâliyle istasyondadır; depo kola yeniden hammadde vermez, tekrar adımı plan atamadan istasyonunda başlar.
  for (const [ad, statulu] of [['statüsüz', []], ['statülü', [10]]] as const) {
    test(`4722 ${ad}: rework kolunun tekrar adımı ham malzeme istemez; makine atanmadan kendi istasyonunda başlar ve biter`, async () => {
      const x = await hazirla({ adim: 2, statulu: [...statulu], stok: '20', teslim: '10' });
      const isteyen = async () => o().vt.tx(async (db) => (await ilkAdimlar(db, await acikEmirKimlikleri(db))).filter((i) => i.girdi.malzemeler.some((m) => m.malzemeId === x.hm)).map((i) => i.girdi.emirId));
      await baslat(x.e);
      const h = await hatali(x.e, 2);
      assert.deepEqual(await isteyen(), [x.e], 'ana emrin satırı kalır, kolun satırı yoktur');
      const y = await yonetici();
      await assert.rejects(o().vt.tx((db) => emirMalzemesiHazirla(db, y, h.kol, { kaynakKimligi: randomUUID() })), /hammadde bileşeni olan adım yok/);
      await karar(h.kayit, 'rework');
      const kolAdimlari = await o().vt.sorgu<{ id: number; op: number; m: number | null; ist: number | null }>(
        'SELECT id, op_no AS op, makine_id AS m, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [h.kol]);
      assert.deepEqual(kolAdimlari.slice(1).map((i) => [i.m, i.ist]), [[null, null], [null, x.a.id]], 'rework adımını planlama doldurur; tekrar adımı istasyonunda, makinesi seçilmemiş');
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, kolAdimlari[1]!.id, { tur: 'makine', id: x.a.makine }));
      await bitir(x.e, 8);
      await baslat(h.kol); await bitir(h.kol, 2);
      await baslat(h.kol); await bitir(h.kol, 2);
      assert.deepEqual(await o().vt.sorgu('SELECT id FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [h.kol]), [], 'başlatma da istek açmaz');
      await baslat(x.e); await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
    });
  }

  test('4728 rework kolu: tekrar adımı parçayı önceki istasyondan çeker, uyarı vermez; emir 10 mamulle biter, iki istasyonda da kalıntı yok', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.deepEqual(await x.yerler(), ['A OP10 2', 'B OP20 8']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] }, 'başlatma hazırlığı önceki istasyondaki parçayı sayar');
    assert.equal(await x.yap(kol, 2), null, 'eksik uyarısı yok');
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 önceki istasyondan sayımla çekilen parça burada üretilmiştir; terminalde teslim edilecek parça sayılır', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.yap(x.e, 10);
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]], 'düz emir');
    const y = await ayriKur();
    await y.yap(await y.reworkKolu(), 2);
    assert.deepEqual(await y.cikanOzeti(y.e), [[y.e, 10, 'uretim', 30]], 'rework kolu katılınca');
  });

  test('4738 bitmiş rework kolunun ekranında kendi parçası teslim edilir; ana emrin oradaki öteki parçası kola yazılmaz', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.deepEqual(await x.cikan(kol), [], 'kol OP20 tekrarını yapmadan gönderilecek parça yok');
    await x.yap(kol, 2);
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]]);
    assert.deepEqual(await x.cikanOzeti(kol), [[x.e, 2, 'uretim', 30]]);
    const satir = (await x.cikan(kol))[0]!;
    const gonder = async (miktar: string) => {
      const c = await istek<{ mesaj?: string }>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: satir.malzemeId, statuId: satir.statuId, miktar, uretimEmriId: satir.uretimEmriId, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await gonder('9');
    assert.deepEqual(await x.cikanOzeti(kol), [[x.e, 1, 'uretim', 30]], 'orada kalandan fazlası gösterilmez');
    await gonder('1');
    assert.deepEqual((await x.cikan(kol)).filter((s) => Number(s.miktar) > 0), []);
  });

  // 4909: OP20'de 4 adetlik kol ayrılır, OP30'da birleşir; ana emir OP20'yi 6 ile bitirir. sepet: istasyonun sepetindeki dolu satırlar.
  const kolKur = async (birlesme = 30, adim = 3, hazirlik: (x: Awaited<ReturnType<typeof ayriKur>>) => Promise<unknown> = () => Promise.resolve()) => {
    const x = await ayriKur(adim);
    await hazirlik(x);
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 4, birlesme);
    await x.yap(x.e, 6);
    await bekleyenlereMakine(kol, x.b.makine);
    const sepet = async (istasyonId: number, uretimEmriId?: number) => (await istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(istasyonId)}`)).govde.satirlar
      .filter((s) => s.uretimEmriId !== null && Number(s.miktar) > 0 && (uretimEmriId === undefined || s.uretimEmriId === uretimEmriId));
    const gonder = async (e: number, miktar: number) => {
      const s = (await x.cikan(e))[0]!;
      const c = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: s.malzemeId, statuId: s.statuId, miktar: String(miktar), uretimEmriId: s.uretimEmriId, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.teslim;
    };
    const teslimIsle = async (t: { id: number; surum: number }, yol: 'teslim-al' | 'reddet' | 'iptal-et', ek: object = {}) => {
      const c = await istek<Hata>('operator', 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...ek });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    return { ...x, kol, sepet, gonder, teslimIsle };
  };

  test('4909 kol bitmeden son adımından çıkan parçanın yeri birleşme adımıdır; oraya varan parça orada işlenir, kol katılınca emrindir', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    assert.deepEqual(await x.cikanOzeti(x.kol), [[x.kol, 2, 'uretim', 30]]);
    const gelecek = (await istek<{ satirlar: { uretimEmriId: number | null; miktar: string }[] }>('operator', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(x.c.id)}`)).govde.satirlar;
    assert.deepEqual(gelecek.map((s) => [s.uretimEmriId, Number(s.miktar)]).sort(), [[x.e, 6], [x.kol, 2]].sort(), 'her emrin hazır parçası bir kez');
    await x.teslimIsle(await x.gonder(x.kol, 2), 'teslim-al', { alinan: '2' });
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar), s.koken, s.sonraki, s.sonrakiYok, s.sonrakiAdim?.opNo]), [[x.kol, 2, 'teslim', null, 'ayni-istasyon', 30]]);
    await x.say(x.kol, 2);
    await x.kapat(x.kol);
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar)]), [[x.e, 2]]);
    assert.deepEqual(await x.cikanOzeti(x.kol), [[x.e, 2, 'uretim', 30]], 'kol bitince öneri aynı');
    assert.deepEqual(await x.yerler(), ['B OP20 8', 'C OP20 2']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, x.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  for (const son of ['teslim-al', 'reddet', 'iptal-et'] as const) test(`4909 kol katılırken yolda olan parça sonra ${son} ile kapanır; parça emrindir, toplam 10 kalır`, async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    const t = await x.gonder(x.kol, 2);
    await x.say(x.kol, 2);
    await x.kapat(x.kol);
    assert.deepEqual(await x.yerler(), ['B OP20 10'], 'yoldaki parça alınana kadar çıktığı yerdedir');
    await x.teslimIsle(t, son, son === 'teslim-al' ? { alinan: '2' } : son === 'reddet' ? { neden: 'ORN neden' } : {});
    assert.deepEqual(await x.yerler(), son === 'teslim-al' ? ['B OP20 8', 'C OP20 2'] : ['B OP20 10']);
    assert.deepEqual((await x.sepet(x.b.id, x.kol)).concat(await x.sepet(x.c.id, x.kol)), [], 'katılmış kolun adına satır kalmaz');
    const emrin = async (i: number) => (await x.sepet(i, x.e)).reduce((n, s) => n + Number(s.miktar), 0);
    assert.deepEqual([await emrin(x.b.id), await emrin(x.c.id)], son === 'teslim-al' ? [8, 2] : [10, 0]);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, x.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  const op30Burada = async (y: Awaited<ReturnType<typeof ayriKur>>) => {
    const op30 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [y.e]))!.id;
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), op30, { tur: 'makine', id: y.b.makine }));
  };
  test('4909 birleşme adımı aynı istasyondaysa teslim istenmez; kol bitmeden basılan etiket kol katılınca da sayılır, ikinci kez basılmaz', async () => {
    const x = await kolKur(30, 3, op30Burada);
    await x.basla(x.kol);
    await x.say(x.kol, 4);
    const s = (await x.cikan(x.kol))[0]!;
    assert.deepEqual([s.sonraki, s.sonrakiYok, s.sonrakiAdim?.opNo], [null, 'ayni-istasyon', 30]);
    const bas = (uretimEmriId: number) => istek<{ etiket: { miktar: string }; etiketsiz: string } & Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
      istasyonId: x.b.id, malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId, uretimEmriId, kaynakKimligi: randomUUID(),
    });
    const e1 = await bas(x.kol);
    assert.equal(e1.durum, 200, JSON.stringify(e1.govde));
    await x.kapat(x.kol);
    const emrin = await x.sepet(x.b.id, x.e);
    assert.deepEqual(emrin.map((r) => [Number(r.miktar), Number(r.etiketlenen ?? 0)]), [[10, 4]]);
    const e2 = await bas(x.e);
    assert.equal(e2.durum, 200, JSON.stringify(e2.govde));
    assert.deepEqual([Number(e2.govde.etiket.miktar), Number(e2.govde.etiketsiz)], [6, 0], 'kolun etiketli 4 parçası yeniden basılmaz');
  });

  test('4909 kolun etiketli parçası kol katıldıktan sonra emirden gönderilince etiketi de gider; kalan 6 parça etiketsizdir', async () => {
    const x = await kolKur(30, 3, op30Burada);
    await x.basla(x.kol);
    await x.say(x.kol, 4);
    const s = (await x.cikan(x.kol))[0]!;
    const e = await istek<Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
      istasyonId: x.b.id, malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId, uretimEmriId: x.kol, kaynakKimligi: randomUUID(),
    });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    await x.kapat(x.kol);
    const ozet = async () => (await x.sepet(x.b.id, x.e)).map((r) => [Number(r.miktar), Number(r.etiketlenen ?? 0)]);
    assert.deepEqual(await ozet(), [[10, 4]]);
    await x.gonder(x.e, 4);
    assert.deepEqual(await ozet(), [[6, 0]]);
  });

  test('4909 kolun kalanından biri hurda çıkınca birleşme adımına giden parça sahipsiz kalmaz; iki kol ayrı satırdır', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    await x.teslimIsle(await x.gonder(x.kol, 2), 'teslim-al', { alinan: '2' });
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    assert.equal((await terminal(x.kol, { tur: 'hurda', adet: 1, hurdaNedeniId })).durum, 200);
    await x.say(x.kol, 1);
    await x.kapat(x.kol);
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar)]), [[x.e, 2]]);
    await x.yap(x.e, 9);
    assert.deepEqual((await sonuc(x, [x.e, x.kol])).mamul, '9.000');
    assert.deepEqual(await x.yerler(), []);

    const y = await ayriKur();
    await y.yap(y.e, 10);
    const kollar = [await bol(y.e, 2, 3, 30), await bol(y.e, 2, 2, 30)];
    for (const [i, k] of kollar.entries()) {
      await bekleyenlereMakine(k, y.b.makine);
      await y.basla(k);
      await y.say(k, i + 1);
      const d = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(k)}/duraklat`, {});
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
    }
    for (const [i, k] of kollar.entries()) assert.deepEqual(await y.cikanOzeti(k), [[k, i + 1, 'uretim', 30]]);
  });

  test('4909 birleşme adımı bitmiş, üst emir kapalı ya da kol sona kadar ayrıysa son adımın yeri depodur', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 1);
    const yeri = async () => (await x.cikan(x.kol)).map((s) => [s.sonraki?.opNo ?? null, s.sonrakiYok]);
    assert.deepEqual(await yeri(), [[30, null]]);
    const op30 = async (sql: string) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET ${sql} WHERE uretim_emri_id = $1 AND op_no = 30`, [x.e]);
    await op30('istasyon_id = NULL, makine_id = NULL');
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'istasyonsuz');
    await op30(`istasyon_id = ${String(x.c.id)}, makine_id = ${String(x.c.makine)}`);
    assert.deepEqual(await yeri(), [[30, null]]);
    await op30("durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0");
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'birleşme adımı bitmiş');
    await op30("durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL");
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [x.kol]);
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'birleşmesiz');
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = 30 WHERE id = $1', [x.kol]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL WHERE id = $1", [x.e]);
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'üst kapalı');
  });

  for (const k of ['hurda', 'red', 'rework', 'kabul'] as const) test(`4804: terminalde girilen hatalı parça karar beklerken makinenin karar bekleyenidir; ${k} kararından sonra değildir`, async () => {
    const x = await ayriKur();
    const bekleyen = async () => [...(await o().vt.tx((db) => makineSayimAnlari(db, [x.a.makine], '2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z'))).values()].flat().reduce((t, a) => t + a.kararBekleyen, 0);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 3);
    assert.equal(await bekleyen(), 3);
    await karar(h.kayit, k);
    assert.equal(await bekleyen(), 0);
  });

  test('4728 planlamanın böldüğü kol: ilk adımı parçayı üst emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 30);
    await x.yap(x.e, 8);
    await bekleyenlereMakine(kol, x.b.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 kolun yalnız bölünen adımı üst emre bakar; sonraki adımının önceki yeri kolun kendi istasyonudur', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 40);
    await bekleyenlereMakine(kol, x.b.makine);
    const [op20, op30] = await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [kol]);
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), op30!.id, { tur: 'makine', id: x.c.makine }));
    const { a, b, yer } = await o().vt.tx(async (db) => ({
      a: await istasyonKonumuBul(db, x.a.id, 'istasyonId'), b: await istasyonKonumuBul(db, x.b.id, 'istasyonId'),
      yer: await adimRotaYerleri(db, [op20!, op30!].map((i) => ({ isEmriId: i.id, uretimEmriId: kol }))),
    }));
    assert.deepEqual([yer.get(op20!.id)!, yer.get(op30!.id)!].map((y) => [y.oncekiIstasyonKonumlari, y.ustEmirler]), [[[a], [x.e]], [[b], []]]);
  });

  test('4728 iki kol aynı anda sayar: payını aşan kendi eksisini yazar, ana emrin parçasını almaz (5092); birinin aldığını öteki ve ana emir ikinci kez almaz, başka emrin parçası yerinde', async () => {
    for (const [s1, s2, eksik] of [[5, 4, 0], [6, 6, 3]] as const) {
      const x = await ayriKur();
      await x.yap(x.e, 10);
      const kollar = [await bol(x.e, 2, 5, 30), await bol(x.e, 2, 4, 30)] as const;
      for (const [k, m] of [[kollar[0], x.b.makine], [kollar[1], x.c.makine]] as const) { await bekleyenlereMakine(k, m); await x.basla(k); }
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 20 WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, x.statu.get(10)]);
      const eksi = async () => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(-miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.hm]))!.m);
      const r = await Promise.all([terminal(kollar[0], { tur: 'saglam', adet: s1 }), terminal(kollar[1], { tur: 'saglam', adet: s2 })]);
      assert.deepEqual(r.map((c) => c.durum), [200, 200]);
      assert.ok((await x.yerler()).includes('A OP10 21'), JSON.stringify(await x.yerler()));
      assert.equal(await eksi(), eksik, 'payını (5 ve 4) aşan sayım eksiye düşer');
      for (const k of kollar) await x.kapat(k);
      await x.basla(x.e); await x.say(x.e, 1);
      assert.ok((await x.yerler()).includes('A OP10 20'), 'başka emrin 20 parçası');
      assert.equal(await eksi(), eksik, 'ana emrin sayımı eksi yazmaz');
    }
  });

  test('4728 ana emre katılmış kolun parçasını ana emir alınca öteki kolun payı eksilmez', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    const plan = await bol(x.e, 2, 2, 40);
    await bekleyenlereMakine(plan, x.b.makine);
    await x.basla(x.e);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await x.say(x.e, 7); await x.kapat(x.e);
    await bekleyenlereMakine(h.kol, x.b.makine);
    await x.yap(h.kol, 1); await x.yap(h.kol, 1);
    await bekleyenlereMakine(x.e, x.c.makine);
    await x.yap(x.e, 8);
    await x.yap(plan, 2);
    assert.deepEqual(await x.yerler(), ['B OP20 2', 'C OP30 8']);
    await bekleyenlereMakine(plan, x.c.makine);
    assert.equal(await x.yap(plan, 2), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  test('4728 bozuk veride emirler birbirinin üstü görünürse kök araması durur', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 30);
    const adim = (await o().vt.tek<{ id: number; sira: number }>('SELECT id, sira FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [kol]))!;
    const ustYaz = (ust: number | null, sira: number | null) => o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = $3 WHERE id = $1', [x.e, ust, sira]);
    await ustYaz(kol, adim.sira);
    try {
      assert.equal((await o().vt.tx((db) => adimKokleri(db, [adim.id]))).length, 20);
    } finally {
      // Döngü kalırsa bütün emirleri okuyan sonraki testler zaman aşımına düşer.
      await ustYaz(null, null);
    }
  });

  test('4728 ana emre katılmış rework kolunun bıraktığı parça, sonradan bölünen kolun da girdisidir', async () => {
    const x = await ayriKur();
    await x.basla(x.e);
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await x.say(x.e, 8); await x.kapat(x.e);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await x.yap(h.kol, 2); await x.yap(h.kol, 2);
    assert.deepEqual(await x.yerler(), ['A OP10 10']);
    const kol = await bol(x.e, 2, 9, 30);
    await bekleyenlereMakine(kol, x.b.makine);
    assert.equal(await x.yap(kol, 9), null, '8 ana emrin, 2 katılmış kolun parçası; 9 sayım eksiye düşmez');
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 9']);
  });

  test('4728 adımın bütünü hatalı: emirdeki tekrar adımı parçayı hatalı adımın önceki istasyonundan çeker', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayit, 'rework');
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30", [x.e])) {
      await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), a.id, { tur: 'makine', id: x.b.makine }));
    }
    await x.yap(x.e, 10);
    assert.equal(await x.yap(x.e, 10), null);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [], mamul: '10.000' });
  });

  // Rework adımında önceki adımın parçası aranmaz: parça hatalı adımın girdisi hâlinde durur. İkinci emir, aynı hâldeki yabancı parçadır.
  // OP10'un istasyonunda bekleyen parçanın gideceği operasyon.
  const oncekininSonrakisi = async (x: Kurulum) => (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(x.a.id)}&uretimEmriId=${String(x.e)}`)).govde.cikan.map((s) => [Number(s.miktar), s.sonraki?.opNo]);

  test('4755 adımın bütünü hatalı: rework adımı parça eksik demez, başka işin parçasını önermez; tekrar adımı kendi parçasını gösterir', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'rework');
    const d = await istasyon();
    const y = await yonetici();
    const adimlar = await o().vt.sorgu<{ id: number; op: number }>("SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30 ORDER BY op_no", [x.e]);
    assert.deepEqual(adimlar.map((a) => a.op), [22, 23]);
    for (const a of adimlar) await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: a.op === 22 ? d.makine : x.b.makine }));
    // C'de emirsiz, OP20 hâlinde parça: rework adımının eskiden önerdiği.
    await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, $3, 'serbest', 9, now())`,
      [x.hm, await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId')), x.statu.get(20)!]);
    type Isler = { isler: { opNo: number; malzemeler: { istasyonda: string; eksik: boolean; yerler: { istasyonId: number | null; miktar: string; buEmrin: boolean }[] }[] }[] };
    const malzemeler = async (istasyonId: number) => (await istek<Isler>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`)).govde.isler
      .map((i) => [i.opNo, i.malzemeler.map((m) => [m.eksik, m.yerler.map((r) => [r.istasyonId, Number(r.miktar), r.buEmrin])])]);
    assert.deepEqual(await malzemeler(d.id), [], 'rework adımının stoktan parçası yoktur');
    assert.deepEqual(await x.hazirMi(x.e, d.id), { hazir: true, eksikler: [] });
    const uyari = (op: number, istasyonId: number) => o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: adimlar.find((a) => a.op === op)!.id, istasyonId }));
    assert.equal(await uyari(22, d.id), null);
    assert.deepEqual(await malzemeler(x.b.id), [[23, [[true, [[x.a.id, 10, true]]]]]]);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 23]], 'önceki istasyondaki parça tekrar adımına gider');
    const durumYaz = (durum: string) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET durum = '${durum}', ${durum === 'tamam' ? 'bitis = now(), saglam_adet = 0' : 'bitis = NULL, saglam_adet = NULL'} WHERE uretim_emri_id = $1 AND op_no = 20`, [x.e]);
    await durumYaz('calisiyor');
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 20]], 'hatalı adım yeniden açıldıysa parça ondan geçer');
    await durumYaz('tamam');
    await x.yap(x.e, 10);
    assert.equal(await x.yap(x.e, 10), null, 'tekrar adımı parçayı hatalı adımın önceki istasyonundan çeker');
    assert.deepEqual(await x.yerler(), ['B OP20 10', 'C OP20 9'], 'yabancı parçaya dokunulmaz');
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]], 'biten kalite kararı değil OP30 sıradadır');
  });

  test('4755 adımın bir kısmı hatalı: önceki istasyonda bekleyen parça yine OP20 der; hatalı kayıt iptal edilince de', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 1);
    assert.deepEqual((await oncekininSonrakisi(x)).map((s) => s[1]), [20]);
    const iptal = await istek('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.deepEqual(await oncekininSonrakisi(x), [[5, 20]]);
  });

  test('4755 adımın bütünü hatalı, kayıt iptal: atlanan operasyon yoktur, parça yine OP20 der', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 23]]);
    // Bugün bu kayıt uçtan iptal edilemez (kol açılmadı); sorgu iptal kaydına bağlı kalmamalı.
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = kisi_id WHERE id = $1', [h.kayit]);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 20]]);
  });

  test('4755 adımın bütünü hatalı, karar kabul: parçanın sıradaki yeri biten kalite kararı değil OP30', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    assert.deepEqual((await x.cikan(x.e)).map((s) => s.sonraki?.opNo), [30]);
  });

  test('4755 kartla sepete eklenen parçanın önerilen yeri de biten kalite kararı değil sıradaki operasyondur', async () => {
    const x = await ayriKur(3, { statulu: [] });
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'kabul');
    const kart = (await o().vt.tek<{ id: number; partiId: number }>('SELECT id::int, parti_id::int AS "partiId" FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [x.e]))!;
    const konum = await o().vt.tx((db) => istasyonKonumuBul(db, x.a.id, 'istasyonId'));
    const c = await istek<{ satirlar: { refakat: { id: number } | null; hedef: { istasyonId: number | null } | null }[] } & Hata>('operator', 'POST', '/stok/sepet/satir-ekle', {
      malzemeId: x.hm, miktar: '10', kaynakKonumId: konum, partiId: kart.partiId, refakatPartisiId: kart.id,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.satirlar.filter((s) => s.refakat?.id === kart.id).map((s) => s.hedef?.istasyonId), [x.b.id]);
  });

  test('4728 kolda yeniden hatalı: kolun kolu da parçayı ana emrin önceki istasyonundan çeker', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const h = await hatali(kol, 1);
    assert.equal(h.kolAcildi, true);
    await karar(h.kayit, 'rework');
    assert.equal(await x.say(kol, 1), null); await x.kapat(kol);
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 9']);
    await bekleyenlereMakine(h.kol, x.b.makine);
    await x.yap(h.kol, 1);
    assert.equal(await x.yap(h.kol, 1), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10'], '4735: parça OP30\'dan geçmeden mamule girmez');
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, h.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4735 kabul edilen parçanın kolu kaçırdığı OP30\'da parçayı hatalı adımın istasyonundan çeker', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 1);
    await x.say(x.e, 9); await x.kapat(x.e);
    await bekleyenlereMakine(x.e, x.c.makine);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await x.yap(x.e, 9);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await x.yerler(), ['B OP20 1', 'C OP30 9']);
    await bekleyenlereMakine(h.kol, x.c.makine);
    assert.equal(await x.yap(h.kol, 1), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  // Kardeş kolun kaçırdığı OP30, kabul edilen parçayı OP20 hâlinde alır; hatalı adım öteki koldadır.
  test('4735 kardeş kolda karar beklerken OP30 9 ile biter; kabul edilen parça OP30\'u kolda yapar, OP40 10 ile biter, kalıntı yok', async () => {
    const x = await ayriKur(4);
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const h = await hatali(kol, 1);
    await x.say(kol, 1); await x.kapat(kol);
    await bekleyenlereMakine(x.e, x.c.makine);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await x.yap(x.e, 9);
    await karar(h.kayit, 'kabul');
    await bekleyenlereMakine(h.kol, x.c.makine);
    assert.equal(await x.yap(h.kol, 1), null);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, h.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 kolda hurda ve düzeltme: hurda önceki istasyondan düşer; geri alınan hurda oraya döner, geri alınan sağlam ana emirdeki gibi sayıldığı istasyonda önceki hâline döner', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    const hurda = await terminal(kol, { tur: 'hurda', adet: 1, hurdaNedeniId });
    assert.deepEqual([hurda.durum, hurda.uyari], [200, null], String(hurda.mesaj));
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 8']);
    assert.equal(await x.say(kol, 1), null);
    assert.deepEqual(await x.yerler(), ['B OP20 9']);
    for (const g of [{ tur: 'hurda', adet: -1, hurdaNedeniId }, { tur: 'saglam', adet: -1 }] as const) {
      const r = await terminal(kol, g, false);
      assert.equal(r.durum, 200, String(r.mesaj));
    }
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP10 1', 'B OP20 8']);
  });

  test('4728 önceki istasyondaki başka emrin parçası kola düşülmez; kolun payını aşan sayım kendi istasyonunda eksiye düşer', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar + 5 WHERE malzeme_id = $1 AND statu_id = $2 AND miktar = 2", [x.hm, x.statu.get(10)]);
    await x.basla(kol);
    assert.equal(await x.say(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'B OP20 10']);
    assert.match(String(await x.say(kol, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'B OP10 -1', 'B OP20 11'], 'başka emrin 5 parçası yerinde');
  });

  test('4728 parça istasyonda değil ara alandaysa (OP10\'un rota çıkışı ya da akıştan bırakılan yer) kol oradan çeker', async () => {
    for (const yol of ['rota', 'akis'] as const) {
      const x = await ayriKur();
      const ka = (await o().vt.tek<{ id: number; depo: number }>("SELECT id, depo_id AS depo FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon'", [x.a.id]))!;
      const ara = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, $2, 'ara_alan', 'ORN ara') RETURNING id", [ka.depo, `ORN-4728-${yol.toUpperCase()}`]))!.id;
      const op10 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]))!.id;
      const kol = await x.reworkKolu(async () => {
        if (yol === 'rota') {
          await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, NULL, $2)', [op10, ara]);
          await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE malzeme_id = $2 AND konum_id = $3', [ara, x.hm, ka.id]);
          return;
        }
        const c = await istek<Hata>('operator', 'POST', '/stok/teslimler/gonder', {
          malzemeId: x.hm, miktar: '10', statuId: x.statu.get(10), kaynak: { konumId: ka.id }, hedef: { konumId: ara }, uretimEmriId: x.e, kaynakKimligi: randomUUID(), birak: true,
          akis: { isEmriId: op10, gerekce: 'ORN tezgah dolu' },
        });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      });
      assert.deepEqual(await x.yerler(), ['? OP10 2', 'B OP20 8'], yol);
      assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] }, yol);
      assert.equal(await x.yap(kol, 2), null, yol);
      assert.deepEqual(await x.yerler(), ['B OP20 10'], yol);
    }
  });

  test('4728 üst emrin partisindeki parça kolun istasyonuna taşınmışsa kol onu eksik saymaz ve düşer', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await o().sahip.sorgu(
      `WITH p AS (INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $5, 'ORN-4728') RETURNING id)
       UPDATE stok_bakiye SET parti_id = (SELECT id FROM p), konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $3 AND tur = 'istasyon')
        WHERE malzeme_id = $1 AND statu_id = $4`, [x.hm, x.e, x.b.id, x.statu.get(10), kisiler.get('yonetici')]);
    // Başka istasyonda aynı parçadan (başka emrin) durması eksik saymaya yol açmaz.
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '5', now())", [x.hm, ck, x.statu.get(10)]);
    assert.deepEqual(await x.yerler(), ['B OP10 2', 'B OP20 8', 'C OP10 5']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] });
    // Teslim uyarısı kurulumda kapalıdır (4672); açıkken de istasyondaki parça için söylenmez.
    const teslimUyarisi = (acik: boolean) => o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(acik), kisiler.get('yonetici')]);
    await teslimUyarisi(true);
    try {
      const adim = (await o().vt.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20", [kol]))!.id;
      assert.equal(await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: kol, isEmriId: adim, istasyonId: x.b.id, stokYok: true })), null);
    } finally { await teslimUyarisi(false); }
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10', 'C OP10 5']);
  });

  // 4719: istasyonda duran başka emrin payı düşülmez.
  test('4728 kolun istasyonunda aynı lotta başka emrin payı dururken kol yalnız kendi parçasını alır', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    const baska = await emirAc(x.mm, x.hm, x.a.makine, 3);
    const op10 = x.statu.get(10)!;
    await o().sahip.sorgu(
      `UPDATE stok_bakiye SET miktar = miktar + 5, konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $3 AND tur = 'istasyon')
        WHERE malzeme_id = $1 AND statu_id = $2 AND miktar = 2`, [x.hm, op10, x.b.id]);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, op10]);
    for (const [e, m] of [[kol, 2], [baska, 5]] as const) {
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [x.hm, op10, e, m]);
    }
    // Ayrılmamış 3 parça başka istasyonda: kolun kullanabileceği toplam artar, sınırı istasyondaki pay koyar.
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '3', now())", [x.hm, ck, op10]);
    assert.deepEqual(await x.yerler(), ['B OP10 7', 'B OP20 8', 'C OP10 3']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] });
    await x.basla(kol);
    assert.equal(await x.say(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP10 5', 'B OP20 10', 'C OP10 3']);
    assert.match(String(await x.say(kol, 1)), /1 eksik; eksiye düştü/);
    const satirlar = await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY miktar', [x.hm, op10]);
    assert.deepEqual(satirlar.map((r) => Number(r.m)), [-1, 3, 5], 'başka emrin 5 parçası yerinde');
  });
});
