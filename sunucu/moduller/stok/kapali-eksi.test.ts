import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { IslerCevabi, IsSatiri, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Teslim, Yer } from './karar-eksisi-ortak.test.ts';
import { isler, menuSayaclari } from './servis/isler.ts';
import { kapaliIslerinEksileri } from './servis/kapali-eksi.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 5812: bitmiş (iptal edilen) işin eksisi Depo işlerinde işin adıyla durur, nasıl kapanacağını söyler; söylediği yapılınca eksi kapanır. Uydurma veri (ORN-).
describe('stok: bitmiş işin eksisi Depo işlerinde (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, basla, denge, durumYaz, emirAc, istasyon, istek, kapaliVeAcik, kisi, kolAyir, lotAc, makineEkle, o, olur, say, statu, tx } = kapaliEmirOrtami('stokkapalieksi');

  const isAc = async (adet: number, g: { ist?: Yer; parti?: number; hamYeri?: Yer } = {}): Promise<Emir> => {
    const ist = g.ist ?? await istasyon('talasli');
    const e = await emirAc(adet, { ist, hamYeri: g.hamYeri ?? yer.depo, ...(g.parti === undefined ? {} : { parti: g.parti }) });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
    return e;
  };
  const kapanan = async (adet = 3, durum: 'bitti' | 'iptal' = 'bitti', g: Parameters<typeof isAc>[1] = {}): Promise<Emir> => {
    const e = await isAc(adet, g);
    await basla(e.id);
    await say(e.id, adet);
    await durumYaz(e.id, durum);
    return e;
  };
  const yolla = async (e: Emir, miktar: number | string, g: { emirsiz?: true; iade?: true } = {}): Promise<Teslim> => {
    const [depo, ist] = [{ istasyonId: yer.depo.id }, { istasyonId: e.ist.id }];
    return (await olur(istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: String(miktar), statuId: null, partiId: e.parti, kaynak: g.iade ? ist : depo, hedef: g.iade ? depo : ist, uretimEmriId: g.emirsiz || g.iade ? null : e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }))).teslim;
  };
  // Ekranın düğmesiyle: satırın önerdiği lot, iş ve istasyon.
  const satirdanYolla = async (s: IsSatiri, miktar: string): Promise<Teslim> => {
    const g = s.iseGonder!;
    return (await olur(istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: g.malzemeId, miktar, statuId: null, partiId: g.partiId, kaynak: { konumId: g.konumId }, hedef: { istasyonId: g.istasyonId }, uretimEmriId: g.uretimEmriId, isEmriId: await ilkAdim(g.uretimEmriId, g.istasyonId), kartOnayi: true, not: null, kaynakKimligi: randomUUID() }))).teslim;
  };
  const ilkAdim = async (e: number, ist: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND istasyon_id = $2 ORDER BY sira LIMIT 1', [e, ist]))!.id;
  const hepsi = async (kim = 'yonetici') => olur(istek<IslerCevabi>(kim, 'GET', '/stok/isler'));
  const satirlari = async (e: { id: number }, kim?: string): Promise<IsSatiri[]> => (await hepsi(kim)).satirlar.filter((s) => s.anahtar.startsWith(`kapali-eksi:${String(e.id)}:`));
  const satiri = async (e: { id: number }): Promise<IsSatiri> => { const l = await satirlari(e); assert.equal(l.length, 1, JSON.stringify(l)); return l[0]!; };
  const eylemler = (s: IsSatiri): string[] => s.eylemler.map((x) => x.anahtar);
  const ozet = async (): Promise<number> => Number((await hepsi()).satirlar.find((s) => s.anahtar === 'pano:eksi')?.no ?? 0);
  const eksiBakiye = async (): Promise<number> => (await olur(istek<{ eksiBakiye: number }>('yonetici', 'GET', '/stok/is-kutusu'))).eksiBakiye;
  const depoyuBosalt = async (miktar = 40): Promise<unknown> => olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: await sonParti(), miktar: String(miktar), cikisNedeni: 'fire', aciklama: 'ORN' }));
  const sonParti = async (): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]))!.id;
  const kapandi = async (e: Emir): Promise<void> => {
    assert.deepEqual(await satirlari(e), []);
    assert.equal((await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [yer.hm, e.ist.konum]))!.m, 0);
    await denge();
  };

  for (const durum of ['bitti', 'iptal'] as const) test(`K1, K2, K14: ${durum} işin eksisi tek satırda, özette ikinci kez sayılmaz; satırdan gönderilip alınınca kalkar`, async () => {
    const [ozetOnce, kutuOnce] = [await ozet(), await eksiBakiye()];
    const e = await kapanan(3, durum);
    const s = await satiri(e);
    assert.deepEqual([s.tur, s.miktar, s.birim, s.durum, s.emir?.id, s.malzemeKod !== null], ['uyari', '3', 'adet', 'Eksi', e.id, true]);
    assert.equal(s.ozet, `${durum === 'bitti' ? 'Bitmiş işin' : 'İptal edilen işin'} malzemesi verilmemiş`);
    assert.equal(s.aciklama, 'Depodan bu iş adına gönderilip alınınca kapanır.');
    assert.match(s.nereye ?? '', /^ORN istasyon/);
    assert.deepEqual([eylemler(s), s.iseGonder], [['ise-gonder'], { konumId: yer.depo.konum, konumKod: s.nereden, partiId: e.parti, malzemeId: yer.hm, uretimEmriId: e.id, istasyonId: e.ist.id, miktar: '3' }]);
    assert.deepEqual([await ozet(), await eksiBakiye()], [ozetOnce, kutuOnce + 1], 'özet artmaz, iş kutusunun sayısı değişmeden durur');
    // Pencerenin okuduğu yer satırı: aynı lot, iş ve miktar.
    const yerdeki = await olur(istek<{ satirlar: { partiId: number; uretimEmriId: number | null; kapaliIs?: string; miktar: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${String(yer.depo.konum)}`));
    assert.deepEqual(yerdeki.satirlar.filter((x) => x.uretimEmriId === e.id).map((x) => [x.partiId, x.kapaliIs, Number(x.miktar)]), [[e.parti, durum, 3]]);
    const t = await satirdanYolla(s, s.miktar!);
    const y = await satiri(e);
    assert.deepEqual([y.durum, y.miktar, y.aciklama, eylemler(y)], ['Yolda', '3', 'Malzeme yolda; istasyonda alınınca kapanır.', []]);
    await alindi(t, 3);
    await kapandi(e);
  });
  test('K4, K29: kısmi ve kesirli gönderimde satır kalanı gösterir', async () => {
    const e = await kapanan(3);
    await alindi(await yolla(e, '1.5'), '1.5');
    const t = await yolla(e, '1.375');
    const s = await satiri(e);
    assert.deepEqual([s.miktar, eylemler(s)], ['0.125', ['ise-gonder']]);
    await alindi(t, '1.375');
    await alindi(await satirdanYolla(await satiri(e), '0.125'), '0.125');
    await kapandi(e);
  });
  test('K3, K17: iş yazılmadan gelmiş malzemede önce iadeyi söyler; iade yoldayken yeniden istemez, söyleneni yapınca 0', async () => {
    const e = await kapanan(3);
    const g = await yolla(e, 5, { emirsiz: true });
    const once = await satiri(e);
    assert.deepEqual([once.aciklama, once.neden], ['Depodan bu iş adına gönderilip alınınca kapanır. İş yazılmadan 5 adet yolda; bu iş içinse önce onu alıp depoya geri gönderin.', 'İş yazılmadan 5 adet yolda.'], 'ikinci kez gönderilmesin');
    await alindi(g, 5);
    const s = await satiri(e);
    assert.match(s.aciklama, /^İstasyonda iş yazılmadan gelmiş malzeme var\. Bu iş için geldiyse önce 3 adet malzemeyi depoya geri gönderin, sonra bu iş adına gönderin\. Malzeme işlendiyse taşınmaz, yalnız kaydı düzelir\.$/);
    assert.deepEqual([s.miktar, eylemler(s)], ['3', ['incele']]);
    const t = await yolla(e, 5, { iade: true });
    const y = await satiri(e);
    assert.deepEqual([y.aciklama, eylemler(y)], ['Depodan bu iş adına gönderilip alınınca kapanır.', ['ise-gonder']]);
    await alindi(t, 5);
    await alindi(await satirdanYolla(await satiri(e), '3'), 3);
    await kapandi(e);
  });
  test('K22, K23: işe yazılmamış azı iade, kalanı gönderim; başka işin adına gelen iade sayılmaz', async () => {
    const e = await kapanan(5);
    await alindi(await yolla(e, 2, { emirsiz: true }), 2);
    const s = await satiri(e);
    assert.match(s.aciklama, /geldiyse önce 2 adet malzemeyi depoya .* Kalan 3 adet depodan bu iş adına gönderilir\.$/);
    assert.deepEqual(eylemler(s), ['ise-gonder', 'incele']);
    const a = await kapanan(3), b = await isAc(4, { ist: a.ist, parti: a.parti });
    await alindi(await yolla(b, 4), 4);
    assert.equal((await satiri(a)).aciklama, 'Depodan bu iş adına gönderilip alınınca kapanır.');
  });
  test('K17: işe yazılmamış malzeme, eksisi yolda kapanan işe değil ötekine sayılır', async () => {
    const a = await kapanan(3), b = await kapanan(3, 'bitti', { ist: a.ist, parti: a.parti });
    await alindi(await yolla(a, 3, { emirsiz: true }), 3);
    assert.match((await satiri(a)).aciklama, /geldiyse önce 3 adet malzemeyi depoya/);
    assert.equal((await satiri(b)).aciklama, 'Depodan bu iş adına gönderilip alınınca kapanır.', 'aynı malzeme iki işe birden sayılmaz');
    await yolla(a, 3);
    assert.equal((await satiri(a)).durum, 'Yolda');
    assert.match((await satiri(b)).aciklama, /geldiyse önce 3 adet malzemeyi depoya/);
  });
  test('K5, K24: depoda yoksa ya da lot kullanılamıyorsa Gönder yok, nedeni yazar', async () => {
    const e = await kapanan(3);
    const neden = async (kalite: string): Promise<void> => { await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $3 WHERE malzeme_id = $1 AND konum_id = $2', [yer.hm, yer.depo.konum, kalite]); };
    for (const [kalite, ileti] of [['karar_bekliyor', /kalite kararı bekliyor/], ['sartli', /şartlı kullanımda/], ['red', /Depoda bu malzemeden yok/]] as const) {
      await neden(kalite);
      const s = await satiri(e);
      assert.match(s.aciklama, ileti);
      assert.deepEqual([eylemler(s), s.iseGonder], [['incele'], undefined]);
    }
    await neden('serbest');
    await depoyuBosalt();
    const s = await satiri(e);
    assert.deepEqual([s.aciklama, eylemler(s)], ['Depoda bu malzemeden yok. Raf sayılmalı ya da kabul yazılmalı.', ['incele']]);
  });
  test('K6, K7, K13: açık iş satır olmaz; bir satırda iki bitmiş iş ayrı satır, açığın payı kaldıkça özet de durur', async () => {
    const once = await ozet();
    const a = await kapanan(3);
    const b = await kapanan(2, 'iptal', { ist: a.ist, parti: a.parti });
    const c = await isAc(4, { ist: a.ist, parti: a.parti });
    await almadanSay(c, 4);
    assert.deepEqual([(await satiri(a)).miktar, (await satiri(b)).miktar, await satirlari(c), await ozet()], ['3', '2', [], once + 1]);
    await alindi(await satirdanYolla(await satiri(b), '2'), 2);
    assert.deepEqual([(await satiri(a)).miktar, await satirlari(b)], ['3', []]);
  });
  test('K8: işlenmiş parçanın eksisi OP ile yazılır, Gönder düğmesi yoktur', async () => {
    const { a } = await kapaliVeAcik();
    await o().sahip.sorgu("UPDATE recete_rota_statu SET kaynak_adim = $1 WHERE kaynak_adim = 'orn-ke-10'", [`${String(yer.hm)}-o10`]);
    const s = (await satirlari(a)).find((x) => !x.anahtar.endsWith(':0'))!;
    assert.deepEqual([s.ozet, eylemler(s), s.miktar], ['Bitmiş işin OP 10 parçası eksi', ['incele'], '1']);
    assert.match(s.aciklama, /başka istasyonda duruyorsa bu iş adına gönderilince kapanır/);
  });
  test('K9: depoya gönderemeyen kişi satırı görür, düğmeyi görmez', async () => {
    const e = await kapanan(3);
    const k = { ...await kisi('yonetici'), islemler: (await kisi('yonetici')).islemler.filter((i) => i !== 'stok.istek') };
    const s = (await isler(o().vt, k)).satirlar.find((x) => x.anahtar.startsWith(`kapali-eksi:${String(e.id)}:`))!;
    assert.deepEqual([eylemler(s), s.miktar], [[], '3']);
  });
  test('K10: malzeme kartının eksi satırı işini söyler; açık iş de yazar', async () => {
    const a = await kapanan(3);
    const b = await isAc(2, { ist: a.ist, parti: a.parti });
    await almadanSay(b, 2);
    const m = await olur(istek<MalzemeAyrintiCevabi>('yonetici', 'GET', `/stok/malzemeler/${String(yer.hm)}`));
    const eksi = m.bakiyeler.filter((x) => x.miktar.startsWith('-') && x.statuId === null);
    assert.deepEqual(eksi.map((x) => x.eksiIsler?.map((i) => [i.uretimEmriId, i.durum, i.miktar])), [[[a.id, 'bitti', '3'], [b.id, 'acik', '2']]]);
    assert.ok(m.bakiyeler.filter((x) => !x.miktar.startsWith('-')).every((x) => x.eksiIsler === undefined));
  });
  test('K15: depoda iş adına eksiye çıkılmışsa Gönder yok, sayım istenir', async () => {
    const e = await isAc(3);
    await basla(e.id);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: null, miktar: '5', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, eksiOnay: true, aciklama: 'ORN' }));
    await durumYaz(e.id, 'bitti');
    const s = await satiri(e);
    assert.deepEqual([s.ozet, s.aciklama, eylemler(s)], ['Bitmiş işin eksisi', 'Sayım ya da düzeltme gerekir.', ['incele']]);
  });
  test('K16: raf başka işe ayrılıyken Gönder yok; bir kısmı ayrılıysa ne kadar gönderilebileceği yazar ve o kadarı gider', async () => {
    const e = await kapanan(3);
    const b = await isAc(38, { ist: e.ist, parti: e.parti });
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 38)', [yer.hm, b.id]);
    const s = await satiri(e);
    assert.deepEqual([s.aciklama, eylemler(s)], ['Depodaki malzeme başka işlere ayrılı. Bu işe gönderilemiyor.', ['incele']]);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 35 WHERE malzeme_id = $1 AND uretim_emri_id = $2', [yer.hm, b.id]);
    const k = await satiri(e);
    assert.equal(k.iseGonder?.miktar, '2');
    assert.equal(k.aciklama, 'Depodan bu iş adına gönderilip alınınca kapanır. Depodan şimdi en çok 2 adet gönderilebilir; ötesi başka işlere ayrılı.');
    await alindi(await satirdanYolla(k, '2'), 2);
  });
  test('K18, K19: bölünmüş işin kolları kendi numarasıyla ayrı satır; süren öteki kol satır almaz, biri kapanınca öteki değişmez', async () => {
    const e = await isAc(5);
    const kol = { ...e, id: await kolAyir(e.id, 2, 30, 1, e.ist) };
    for (const [x, n] of [[e, 3], [kol, 2]] as const) { await basla(x.id); await say(x.id, n); }
    await durumYaz(kol.id, 'bitti');
    assert.deepEqual([(await satiri(kol)).miktar, (await satiri(kol)).iseGonder?.uretimEmriId, await satirlari(e)], ['2', kol.id, []]);
    await durumYaz(e.id, 'bitti');
    assert.equal((await satiri(e)).miktar, '3');
    await alindi(await satirdanYolla(await satiri(kol), '2'), 2);
    assert.deepEqual([await satirlari(kol), (await satiri(e)).miktar], [[], '3']);
  });
  test('K21: istasyon sayımla sıfırlanınca satır kalkar', async () => {
    const e = await kapanan(3);
    await satiri(e);
    const g = await olur(istek<{ sonHareketId: number; bakiyeler: { malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string }[] }>('yonetici', 'GET', `/stok/konumlar/${String(e.ist.konum)}`));
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, okunanHareketId: g.sonHareketId, satirlar: g.bakiyeler.map(({ malzemeId, partiId, statuId, kaliteDurumu, miktar }) =>
      ({ malzemeId, partiId, statuId, kaliteDurumu, beklenenMiktar: miktar, sayilanMiktar: miktar.startsWith('-') ? '0' : miktar })) }));
    const f = await olur(istek<{ farklar: { id: number; surum: number; durum: string; malzemeId: number; konumId: number }[] }>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const x of f.farklar.filter((y) => y.konumId === e.ist.konum && y.durum === 'bekliyor')) await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(x.id)}/onayla`, { surum: x.surum }));
    await kapandi(e);
  });
  test('K25: başka işin lotsuz parçası eksinin bir kısmını örtüyorsa satır işin eksisini, kart ikisini de söyler', async () => {
    const { a, b } = await kapaliVeAcik({ a: 3 });
    // Açık B'nin bir lotsuz parçası aynı satıra girer: satır -2, A'nın eksisi 3.
    const satir = { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10)!, kaliteDurumu: 'serbest' as const };
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ malzemeId: yer.hm, miktar: '1', kisiId: (await kisi('yonetici')).id, partiId: null, partiSecimi: null, uretimEmriId: b.id, tur: 'giris', girisKaynagi: 'uretim',
        hedefKonumId: satir.konumId, hedefStatuId: satir.statuId, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...satir, fark: 1000n });
    });
    const m = await olur(istek<MalzemeAyrintiCevabi>('yonetici', 'GET', `/stok/malzemeler/${String(yer.hm)}`));
    const x = m.bakiyeler.find((y) => y.eksiIsler?.some((i) => i.uretimEmriId === a.id));
    assert.deepEqual([Number(x?.miktar), x?.eksiIsler?.map((i) => i.miktar), (await satirlari(a)).map((s) => s.miktar)], [-2, ['3'], ['3']]);
  });
  test('K20: tek lot yetmiyorsa ilk lot kadar önerir, sonra kalanla yeniden Gönder verir', async () => {
    const l1 = await lotAc(yer.depo.konum, 2);
    const e = await kapanan(3, 'bitti', { parti: l1 });
    const l2 = await lotAc(yer.depo.konum, 5);
    const s = await satiri(e);
    assert.deepEqual([s.iseGonder?.partiId, s.miktar], [l1, '3']);
    await alindi(await satirdanYolla(s, '2'), 2);
    const k = await satiri(e);
    assert.deepEqual([k.iseGonder?.partiId, k.miktar], [l2, '1']);
    await alindi(await satirdanYolla(k, '1'), 1);
    await kapandi(e);
  });
  test('K26, K28: iki iş iki istasyonda ayrı satır; sınır aşılınca söylenir, özet düşmez, menü sayacı satır sayısıdır', async () => {
    const a = await kapanan(3), b = await kapanan(2, 'bitti', { parti: a.parti });
    assert.deepEqual([(await satiri(a)).nereye === (await satiri(b)).nereye, (await satiri(b)).miktar], [false, '2']);
    const c = await kapaliIslerinEksileri(o().vt, { sinir: 1, yollu: true });
    assert.deepEqual([c.eksiler.length, c.toplam > 1], [1, true]);
    assert.equal((await menuSayaclari(o().vt, await kisi('yonetici')))['is-kutusu'], (await hepsi()).satirlar.length);
  });
  test('Yeniden açılan işin satırı kalkar', async () => {
    const e = await kapanan(3);
    await satiri(e);
    await durumYaz(e.id, 'basladi');
    assert.deepEqual(await satirlari(e), []);
  });
});
