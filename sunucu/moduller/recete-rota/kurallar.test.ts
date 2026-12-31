import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Hareket } from '#paylasilan/sozlesme/stok.ts';
import { ANAHTAR_BICIMI, durumEmirlerSemasi } from '#paylasilan/sozlesme/recete-rota.ts';
import {
  beslemeleriCevir, degerBicimeUyarMi, dugumleriCevir, emirAdiminiRotayaCevir, oncekiRotaAdimi, kayitMaliyetiniKoru, kayitMaliyetiniSuz, emirleriCevir, hareketleriCevir, isMerkeziCevir, istasyonCevir, kisiCevir, makineCevir, malzemeCevir, metindenSayi, degerCokBuyukMu, nulKarakteriVarMi, operasyonCevir,
  rotaAramaSonuclari, rotasizAdimlariCevir, surumUyarMi, tatilTarihleri, vardiyaCevir,
} from './kurallar.ts';
import type { EmirKaydi } from './kurallar.ts';

describe('recete-rota kuralları (saf)', () => {
  test('RR-K1: yazma yalnız beklenen sürümde geçer; null yalnız kayıt yokken', () => {
    assert.equal(surumUyarMi(null, null), true);
    assert.equal(surumUyarMi(5, 5), true);
    assert.equal(surumUyarMi(5, null), false);
    assert.equal(surumUyarMi(null, 5), false);
    assert.equal(surumUyarMi(6, 5), false);
  });

  test('RR-K2: metin biçimi yalnız dize alır; json her JSON değerini alır', () => {
    assert.equal(degerBicimeUyarMi('metin', 'abc'), true);
    assert.equal(degerBicimeUyarMi('metin', { a: 1 }), false);
    assert.equal(degerBicimeUyarMi('json', { a: [1, 'x', null] }), true);
    assert.equal(degerBicimeUyarMi('json', 3), true);
  });

  test('RR-K3: U+0000 içeren değer yakalanır, öteki denetim karakterleri geçer', () => {
    assert.equal(nulKarakteriVarMi({ t: 'G0 X0\u0000' }), true);
    assert.equal(nulKarakteriVarMi({ t: 'G0 X0\n\tY1' }), false);
  });

  test('RR-K3b: değer JSON metninin UTF-8 baytıyla sınırlanır; 1 MB geçer, bir bayt fazlası ve çok baytlı karakterle aşan reddedilir', () => {
    assert.equal(degerCokBuyukMu({ t: 'x'.repeat(1_000_000 - 8) }), false);
    assert.equal(degerCokBuyukMu({ t: 'x'.repeat(1_000_000 - 7) }), true);
    assert.equal(degerCokBuyukMu('ş'.repeat(499_999)), false);
    assert.equal(degerCokBuyukMu('ş'.repeat(500_000)), true);
  });

  test('RR-K4: anahtar prototipin önekiyle başlar; başka anahtar ve yol karakteri reddedilir', () => {
    assert.equal(ANAHTAR_BICIMI.test('recete-rota-motoru-v1'), true);
    assert.equal(ANAHTAR_BICIMI.test('recete-rota-motoru-v1:studio:scab12cd3'), true);
    assert.equal(ANAHTAR_BICIMI.test('recete-rota-motoru-v1:'), false);
    assert.equal(ANAHTAR_BICIMI.test('recete-rota-motoru.'), false);
    assert.equal(ANAHTAR_BICIMI.test('mesai:tercih'), false);
    assert.equal(ANAHTAR_BICIMI.test('recete-rota-motoru-v1:a/b'), false);
  });

  test('RR-K6 (2783, Veri N1, Güvenlik K1): maliyet görmeyenin yazmasında gelen cost yok sayılır; kayıttaki aynı kimlikli değer kalır, yoksa null', () => {
    const eski = { bicim: 'json', deger: { items: [{ id: 'i1', cost: 5 }, { id: 'i2', cost: 6 }, { cost: 7 }, { id: 'i4' }], people: [{ id: 'p1', cost: 0 }] } };
    const yeni = { bicim: 'json', deger: {
      items: [{ id: 'i1', cost: null }, { id: 'i2', cost: 9 }, { cost: 8 }, { id: 'i3', cost: 4 }, { id: 'i4' }, { id: 'i5', cost: null }, { id: 'i2' }], people: [{ id: 'p1', cost: null }],
    } };
    assert.deepEqual(kayitMaliyetiniKoru(yeni, eski).deger, {
      items: [{ id: 'i1', cost: 5 }, { id: 'i2', cost: 6 }, { cost: null }, { id: 'i3', cost: null }, { id: 'i4' }, { id: 'i5', cost: null }, { id: 'i2', cost: 6 }], people: [{ id: 'p1', cost: 0 }],
    });
    // Kayıt yoksa gelen her dolu cost null'a iner.
    assert.deepEqual(kayitMaliyetiniKoru({ bicim: 'json', deger: { items: [{ id: 'i1', cost: 3 }, { id: 'i2' }] } }, null).deger, { items: [{ id: 'i1', cost: null }, { id: 'i2' }] });
    const temiz = { bicim: 'json', deger: { items: [{ id: 'i9', cost: null }] } };
    assert.equal(kayitMaliyetiniKoru(temiz, eski), temiz);
    const metin = { bicim: 'metin', deger: '{"items":[{"id":"i1","cost":1}]}' };
    assert.deepEqual(JSON.parse(String(kayitMaliyetiniKoru(metin, eski).deger)), { items: [{ id: 'i1', cost: 5 }] });
    const bozuk = { bicim: 'metin', deger: 'düz metin' };
    assert.equal(kayitMaliyetiniKoru(bozuk, eski), bozuk);
  });

  test('RR-K5 (2783): kayıt süzgeci kalem, istasyon ve kişi maliyetini null yapar; maliyetsiz kayıt aynı nesne, çözülemeyen metin aynen döner', () => {
    const json = { bicim: 'json', deger: { items: [{ id: 'i1', cost: 5 }], stations: [{ id: 's1', cost: 0 }], people: 'dizi değil', orders: [{ cost: 1 }] } };
    assert.deepEqual(kayitMaliyetiniSuz(json).deger, { items: [{ id: 'i1', cost: null }], stations: [{ id: 's1', cost: null }], people: 'dizi değil', orders: [{ cost: 1 }] });
    assert.equal(json.deger.items[0]?.cost, 5);
    const temiz = { bicim: 'json', deger: { items: [{ id: 'i1', cost: null }, { id: 'i2' }] } };
    assert.equal(kayitMaliyetiniSuz(temiz), temiz);
    assert.deepEqual(JSON.parse(String(kayitMaliyetiniSuz({ bicim: 'metin', deger: '{"items":[{"cost":-2}]}' }).deger)), { items: [{ cost: null }] });
    const bozuk = { bicim: 'metin', deger: 'düz metin {"cost":3' };
    assert.equal(kayitMaliyetiniSuz(bozuk), bozuk);
    const dizi = { bicim: 'json', deger: [1, 2] };
    assert.equal(kayitMaliyetiniSuz(dizi), dizi);
  });
});

describe('recete-rota durum çevirisi (saf)', () => {
  test('RR-D1: malzeme kartı prototipin türüne, stok ve kritik seviye sayıya çevrilir', () => {
    const ozet = { id: 12, kimlik: 'k', kod: 'HM-00012', tur: 'hammadde', ad: 'Çubuk', birim: 'KG', onayDurumu: 'aktif', kategori: null, kategoriAdi: null, hizmetYonu: null } as const;
    assert.deepEqual(malzemeCevir(ozet, { serbest: '12.500', kritikSeviye: '5' }), {
      id: '12', kayitNo: 12, code: 'HM-00012', name: 'Çubuk', type: 'ham', unit: 'KG', cost: null, stock: 12.5, min: 5, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true,
    });
    assert.equal(malzemeCevir({ ...ozet, tur: 'yarimamul' }, undefined).type, 'yari');
    assert.equal(malzemeCevir({ ...ozet, tur: 'yarimamul' }, undefined, undefined, 'Tornalanmış parça').parcaTipi, 'Tornalanmış parça');
    // Ticari mal ve hizmet reçetede girdi olmaz (kart #1218).
    assert.deepEqual((['ticari_mal', 'hizmet', 'sarf'] as const).map((tur) => malzemeCevir({ ...ozet, tur }, undefined).girdiOlabilir), [false, false, true]);
  });

  test('RR-D2: boş girdi uydurulmaz: stok, kritik seviye ve birim yoksa null; adı olmayan kart koduyla', () => {
    const c = malzemeCevir({ id: 3, kimlik: 'k', kod: 'MM-3', tur: 'mamul', ad: null, birim: null, onayDurumu: 'taslak', kategori: null, kategoriAdi: null, hizmetYonu: null }, undefined);
    assert.deepEqual({ ad: c.name, birim: c.unit, stok: c.stock, min: c.min, aktif: c.aktif }, { ad: 'MM-3', birim: null, stok: null, min: null, aktif: false });
    assert.equal(metindenSayi(null), null);
    assert.equal(metindenSayi(''), null);
    assert.equal(metindenSayi('x'), null);
    assert.equal(metindenSayi('0'), 0);
    assert.equal(malzemeCevir({ id: 3, kimlik: 'k', kod: 'MM-3', tur: 'mamul', ad: 'A', birim: null, onayDurumu: 'aktif', kategori: null, kategoriAdi: null, hizmetYonu: null }, { serbest: '0', kritikSeviye: null }).stock, 0);
  });

  test('RR-D3: operasyon tipi grup adıyla gelir; süre yoksa null', () => {
    const tip = { id: 4, kod: 'KES-1', ad: 'Testere', grup: 'KES', aktif: true, kisaltma: 'TST', varsayilanAyarDk: '10.5', varsayilanBirimDk: null, varsayilanIstasyonId: 7 } as const;
    assert.deepEqual(operasyonCevir(tip), {
      id: '4', code: 'KES-1', abbr: 'TST', name: 'Testere', group: 'KES', groupName: 'Kesim', stationId: '7', setup: 10.5, cycle: null, aktif: true,
    });
    assert.equal(operasyonCevir({ ...tip, varsayilanIstasyonId: null, kisaltma: null }).stationId, null);
  });

  test('RR-D4: iş merkezinin haftası, istasyonun maliyeti ve kişinin vardiyası ile maliyeti karşılıksız olduğu için null', () => {
    assert.deepEqual(isMerkeziCevir({ id: 1, kod: 'IM-1', ad: 'Torna', aciklama: null, aktif: true }), { id: '1', code: 'IM-1', name: 'Torna', week: null, aktif: true });
    const i = istasyonCevir({ id: 5, kod: 'IS-5', ad: 'Tezgah', isMerkeziId: 1, tip: 'talasli', aktif: true }, { verimYuzde: '85.00', operatorIhtiyaci: '0.50' }, 2);
    assert.deepEqual(i, { id: '5', code: 'IS-5', name: 'Tezgah', wcId: '1', eff: 85, opPer: 0.5, count: 2, cost: null, aktif: true });
    const k = kisiCevir({ id: 9, ad: 'Ali', sicilNo: '100' }, 5, new Map([[5, 1]]), [5, 6]);
    assert.deepEqual(k, { id: '9', name: 'Ali', code: '100', role: null, stationId: '5', stationAtama: true, wcId: '1', shiftId: null, skills: ['5', '6'], cost: null, active: true, machines: [], maxMachines: null });
    const makineli = kisiCevir({ id: 9, ad: 'Ali', sicilNo: '100' }, 5, new Map([[5, 1]]), [5], { makineler: [20, 21], enCok: 2 });
    assert.deepEqual([makineli.machines, makineli.maxMachines], [['20', '21'], 2]);
  });

  test('RR-D5: plan ayarı olmayan istasyon %100 verim ve 1 operatör; ataması olmayan kişinin iş merkezi null', () => {
    const i = istasyonCevir({ id: 5, kod: 'IS-5', ad: 'Tezgah', isMerkeziId: 1, tip: 'talasli', aktif: true }, undefined, 0);
    assert.deepEqual({ eff: i.eff, opPer: i.opPer, count: i.count }, { eff: 100, opPer: 1, count: 0 });
    const k = kisiCevir({ id: 9, ad: 'Ali', sicilNo: null }, undefined, new Map(), []);
    assert.deepEqual({ wcId: k.wcId, code: k.code, skills: k.skills }, { wcId: null, code: null, skills: [] });
  });

  test('RR-D7: ataması olmayan kişinin istasyonu yetkin olduğu ilk aktif istasyon, iş merkezi onunki; pasif istasyon atlanır', () => {
    const k = kisiCevir({ id: 9, ad: 'Ali', sicilNo: null }, undefined, new Map([[6, 2], [7, 3]]), [5, 7, 6]);
    assert.deepEqual({ stationId: k.stationId, stationAtama: k.stationAtama, wcId: k.wcId }, { stationId: '7', stationAtama: false, wcId: '3' });
    const atamali = kisiCevir({ id: 9, ad: 'Ali', sicilNo: null }, 6, new Map([[6, 2], [7, 3]]), [7]);
    assert.deepEqual({ stationId: atamali.stationId, stationAtama: atamali.stationAtama, wcId: atamali.wcId }, { stationId: '6', stationAtama: true, wcId: '2' });
  });

  test('RR-D6: makine durumu prototipin adına çevrilir; satırı olmayan çalışır sayılır', () => {
    const m = { id: 2, kod: 'MK-2', ad: 'Torna', tur: null, markaModel: null, seriNo: null, istasyonId: 5, baglantiTuru: null, baglantiAdresi: null, aktif: true };
    assert.equal(makineCevir(m, undefined).status, 'aktif');
    assert.equal(makineCevir(m, 'calisir').status, 'aktif');
    assert.equal(makineCevir(m, 'bakim').status, 'bakim');
    assert.equal(makineCevir(m, 'ariza').status, 'ariza');
    assert.equal(makineCevir({ ...m, istasyonId: null }, undefined).stationId, null);
  });

  test('RR-D7, 677 a: vardiya molalarıyla çevrilir; takvimden tatil ve kapalı günler alınır', () => {
    const v = { id: 1, ad: '1. vardiya', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 1, molalar: [{ baslangic: '12:00', bitis: '12:30' }], netDakika: 450 };
    assert.deepEqual(vardiyaCevir(v), { id: '1', name: '1. vardiya', start: '08:00', end: '16:00', breaks: [{ start: '12:00', end: '12:30' }], netDakika: 450 });
    assert.deepEqual(tatilTarihleri([{ tarih: '2026-05-01', tur: 'tatil' }, { tarih: '2026-05-02', tur: 'kapali' }]), ['2026-05-01', '2026-05-02']);
    assert.deepEqual(tatilTarihleri([]), []);
  });

  test('RR-K21: stok hareketi prototipin moves satırına çevrilir; işaret yöne göre, statü atlatma iki satır, net etkisi olmayan hareket listede yok', () => {
    const h = (id: number, ek: Partial<Hareket>): Hareket => ({
      id, zaman: `2026-10-14T0${String(id % 10)}:00:00.000Z`, tur: 'giris', malzemeId: 7, malzemeAd: null, partiId: null, partiEtiketi: null, kaynakKonumKod: null,
      hedefKonumKod: null, miktar: '2.500', onayliEksi: false, girisKaynagi: 'mal_kabul', cikisNedeni: null, uretimEmriId: null, geriAlinanId: null, geriAlindi: false,
      fisId: null, fisNo: null, kisiAd: null, aciklama: null, kaynakStatuId: null, hedefStatuId: null, ...ek,
    });
    const satirlar = hareketleriCevir([
      h(1, {}),
      h(2, { tur: 'giris', girisKaynagi: 'uretim', uretimEmriId: 9, miktar: '4' }),
      h(3, { tur: 'cikis', cikisNedeni: 'fire', miktar: '1', aciklama: ' kırık ' }),
      h(4, { tur: 'sayim_eksik', miktar: '0.5' }),
      h(5, { tur: 'sayim_fazla', miktar: '2' }),
      h(6, { tur: 'transfer', kaynakKonumKod: 'A', hedefKonumKod: 'B' }),
      h(7, { tur: 'transfer', miktar: '3', kaynakStatuId: null, hedefStatuId: 11 }),
      h(8, { tur: 'cikis', cikisNedeni: 'sevk', geriAlindi: true }),
      h(9, { tur: 'geri_alma', geriAlinanId: 8 }),
    ], new Map([[11, 'step:p1']]));
    assert.deepEqual(satirlar.map((x) => [x.id, x.qty, x.note, x.status]), [
      ['h1', 2.5, 'Mal kabul girişi', ''], ['h2', 4, 'Üretim girişi (emir 9)', ''], ['h3', -1, 'Fire: kırık', ''], ['h4', -0.5, 'Sayım düzeltmesi', ''],
      ['h5', 2, 'Sayım düzeltmesi', ''], ['h7-k', -3, 'Statü atlatma', ''], ['h7-h', 3, 'Statü atlatma', 'step:p1'],
    ]);
    assert.equal(satirlar.every((x) => x.itemId === '7' && x.batch === null && Number.isFinite(x.t)), true);
    assert.deepEqual(hareketleriCevir([h(1, { tur: 'transfer', kaynakStatuId: 4, hedefStatuId: null })], new Map()).map((x) => x.status), ['statu:4', ''], 'tanımsız statü kimliği korunur');
  });

  test('RR-K-RE: rotasız emrin iş emirleri sıraya dizilir; okunamayan süre null kalır, sıfır uydurulmaz', () => {
    const a = rotasizAdimlariCevir([
      { sira: 2, opNo: 20, ad: 'Frezeleme', operasyonTipiId: 4, istasyonId: 9, ayarSuresiDk: '15.5', birimSureDk: null, durum: 'bekliyor' },
      { sira: 1, opNo: 10, ad: 'Kesim', operasyonTipiId: null, istasyonId: null, ayarSuresiDk: 'x', birimSureDk: '2', durum: 'tamam' },
    ]);
    assert.deepEqual(a, [
      { seq: 1, opNo: 10, ad: 'Kesim', opId: null, stationId: null, setup: null, cycle: 2, durum: 'tamam' },
      { seq: 2, opNo: 20, ad: 'Frezeleme', opId: '4', stationId: '9', setup: 15.5, cycle: null, durum: 'bekliyor' },
    ]);
  });
});

describe('recete-rota genel arama sonuçları (saf, kart #1241)', () => {
  const adaylar = [
    { id: 1, kod: 'MIL-0010A', ad: 'Mil uzun' },
    { id: 2, kod: 'XMIL-0010', ad: null },
    { id: 3, kod: 'MIL-0010', ad: 'Mil' },
    { id: 4, kod: 'MIL-0099', ad: '  ' },
  ];
  const harf = new Map([[1, 'A'], [2, 'B'], [3, 'C'], [4, 'D']]);

  test('RR-A1: tam kod önce, sonra koddan başlayan, sonra öteki gelen sırayla; sınır uygulanır', () => {
    assert.deepEqual(rotaAramaSonuclari(adaylar, harf, 'mil-0010', 10).map((s) => s.anahtar), ['3', '1', '2', '4']);
    assert.deepEqual(rotaAramaSonuclari(adaylar, harf, ' mil-0010 ', 2).map((s) => s.anahtar), ['3', '1']);
    const isik = [{ id: 9, kod: 'XIŞIK-01', ad: null }, { id: 8, kod: 'IŞIK-01', ad: null }];
    assert.deepEqual(rotaAramaSonuclari(isik, new Map([[8, 'A'], [9, 'A']]), 'ışık-01', 5).map((s) => s.anahtar), ['8', '9']);
  });

  test('RR-A2: yürürlükte rotası olmayan aday düşer; boş ad açıklamaya girmez; yol Ürün ve rotalar bölümüdür', () => {
    assert.deepEqual(rotaAramaSonuclari(adaylar, new Map([[4, 'D'], [2, 'B']]), 'mil', 5), [
      { anahtar: '4', baslik: 'MIL-0099', aciklama: 'Rota D · yürürlükte', yol: '/recete-rota/schema?kayit=4' },
      { anahtar: '2', baslik: 'XMIL-0010', aciklama: 'Rota B · yürürlükte', yol: '/recete-rota/schema?kayit=2' },
    ]);
    assert.equal(rotaAramaSonuclari(adaylar, harf, 'mil', 5)[0]?.aciklama, 'Mil uzun · Rota A · yürürlükte');
  });
});

describe('recete-rota çok katmanlı emrin düğümleri (saf, 1476-D)', () => {
  // 1476-D: emir 7, kök ürün 1 (OP10, OP20), alt düğüm 0.1 ürün 2 (OP10 -> 1010, OP20 -> 1020; kök başına 2), onun altı 0.1.1 ürün 3
  // (OP10 -> 1030; kök başına 6). Sıra alt katmandan başlar (rota cokKatmanaCevir); tüketen adım öncülünden okunur.
  const katmanliEmir = (): EmirKaydi => {
    const adim = (sira: number, opNo: number, dugum: [string, number, number, string], onculler: number[], durum: 'bekliyor' | 'tamam' = 'bekliyor') => ({
      sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2', tur: 'rota' as const,
      dugum: { ad: dugum[0], malzemeNo: dugum[1], kaynakOpNo: dugum[2], birimCarpani: dugum[3] }, onculler: onculler.map((opNo) => ({ opNo })),
    });
    return {
      id: 7, emirNo: 'E7', malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 8, durum: 'taslak',
      emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z', bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1,
      isEmirleri: [
        adim(1, 1030, ['0.1.1', 3, 10, '6.0000'], [], 'tamam'),
        adim(2, 1010, ['0.1', 2, 10, '2.0000'], []),
        adim(3, 1020, ['0.1', 2, 20, '2.0000'], [1010, 1030]),
        adim(4, 10, ['0', 1, 10, '1.0000'], [], 'tamam'),
        adim(5, 20, ['0', 1, 20, '1.0000'], [10, 1020]),
      ],
    };
  };

  test('5780: alt parçanın arkasına elle eklenen düğümsüz işler üst adımın bağını koparmaz; bağ rotadaki tüketen adımadır', () => {
    const e = katmanliEmir();
    const kok = e.isEmirleri[4]!;
    const ek = (sira: number, opNo: number, oncul: number) => ({ ...e.isEmirleri[2]!, id: undefined, dugum: null, sira, opNo, tur: 'ek' as const, onculler: [{ opNo: oncul }] });
    const bag = (x: EmirKaydi) => emirleriCevir([x]).orders[0]!.dugumler!.map((d) => [d.dugum, d.ustOpNo]);
    const ekli = { ...e, isEmirleri: [...e.isEmirleri.slice(0, 3), ek(4, 1025, 1020), ek(5, 1026, 1025), { ...e.isEmirleri[3]!, sira: 6 }, { ...kok, sira: 7, onculler: [{ opNo: 10 }, { opNo: 1026 }] }] };
    assert.deepEqual(bag(e), [['0.1.1', 20], ['0.1', 20]]);
    assert.deepEqual(bag(ekli), bag(e));
  });

  test('1476-D: çok katmanlı emirde kök adımın yeri kökün rota adımları arasındaki sırasıdır; alt düğüm adımı kök anahtarı almaz', () => {
    const c = emirleriCevir([katmanliEmir()]);
    assert.deepEqual(c.opStatus, { '7|root|1': 'tamam' }, 'kökün OP10\'u rotanın 1. adımı; biten alt düğüm adımı kök anahtarına girmez');
    assert.deepEqual(Object.keys(c.opYer ?? {}), ['7|root|2']);
  });

  test('4479 D3: iptal adım (arşivlenen emir) rota görünümünde süren ya da biten sayılmaz', () => {
    const e = katmanliEmir();
    e.isEmirleri = e.isEmirleri.map((i) => (i.opNo === 10 ? { ...i, durum: 'iptal' as const } : i));
    assert.deepEqual(emirleriCevir([e]).opStatus, {});
  });

  // Adımın emirdeki yeri kendi testlerindedir (4981, 4984); öteki testler onsuz karşılaştırır.
  const yersiz = (e: EmirKaydi) => dugumleriCevir(e)?.map((d) => ({ ...d, adimlar: d.adimlar.map(({ yer: _y, bitenYer: _b, ...a }) => a) }));

  test('4981: bitmemiş düğüm adımı emirdeki yerini kökteki opYer ile aynı biçimde taşır; biten adım taşımaz', () => {
    const e = katmanliEmir();
    const yerleri = (degisen: Partial<EmirKaydi['isEmirleri'][number]>) => {
      const c = emirleriCevir([{ ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === 2 || i.sira === 5 ? { ...i, ...degisen } : i)) }]);
      assert.doesNotThrow(() => durumEmirlerSemasi.parse(c));
      return [c.orders[0]!.dugumler!.find((d) => d.dugum === '0.1')!.adimlar[0]!.yer, c.opYer!['7|root|2']];
    };
    const bos = { fasonId: null, terminGun: null, stationId: '4', setup: 5, cycle: 2 };
    for (const [degisen, beklenen] of [
      [{}, bos],
      [{ istasyonId: 6, ayarSuresiDk: '7.5', birimSureDk: '3', beklemeDk: '90.0000' }, { ...bos, stationId: '6', setup: 7.5, cycle: 3, bekleme: 90 }],
      [{ istasyonId: null, ayarSuresiDk: null, birimSureDk: null, beklemeDk: null }, { ...bos, stationId: null, setup: null, cycle: null, bekleme: null }],
      [{ istasyonId: null, kontrolDisi: true, terminGun: 3, disKontrolGecenGun: 1 }, { ...bos, stationId: null, terminGun: 3, kontrolDisi: true, gecenGun: 1 }],
      [{ kaynak: { tur: 'fason', id: 9 }, tahminGun: 6 }, { ...bos, fasonId: '9', tahminGun: 6 }],
      [{ kaynak: { tur: 'fason', id: null as unknown as number } }, bos],
    ] as const) {
      const [dugum, kok] = yerleri(degisen);
      assert.deepEqual(dugum, beklenen);
      assert.deepEqual(kok, beklenen, 'kök adımla aynı kural');
    }
    assert.equal('yer' in emirleriCevir([e]).orders[0]!.dugumler!.find((d) => d.dugum === '0.1.1')!.adimlar[0]!, false, 'biten adım');
  });

  test('4984: açık emrin biten adımı yerini ayrı alanda taşır (kökte opBitenYer, düğümde bitenYer); biten ve iptal emrinki gönderilmez', () => {
    const e = katmanliEmir(), kok = Math.max(...e.isEmirleri.map((i) => i.sira));
    const biten = { ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === kok ? { ...i, durum: 'tamam' as const } : i.sira === 1 ? { ...i, kaynak: { tur: 'fason' as const, id: 9 }, terminGun: 2 } : i)) };
    const c = emirleriCevir([biten]), adim = c.orders[0]!.dugumler!.find((d) => d.dugum === '0.1.1')!.adimlar[0]!;
    assert.doesNotThrow(() => durumEmirlerSemasi.parse(c));
    assert.deepEqual([adim.bitenYer?.fasonId, adim.bitenYer?.terminGun, 'yer' in adim], ['9', 2, false]);
    const anahtarlar = Object.keys(c.opBitenYer!);
    assert.ok(anahtarlar.length > 0);
    assert.deepEqual(anahtarlar.filter((a) => a in c.opYer! || c.opStatus[a] !== 'tamam'), []);
    for (const durum of ['bitti', 'iptal'] as const) {
      const k = emirleriCevir([{ ...biten, durum }]);
      assert.equal('opBitenYer' in k || k.orders[0]!.dugumler!.some((d) => d.adimlar.some((a) => 'bitenYer' in a)), false, durum);
    }
  });

  test('1476-D: alt düğümler ürün, kök ve üst başına adet, tüketen üst adım ve adım eşlemesiyle gider', () => {
    assert.deepEqual(yersiz(katmanliEmir()), [
      { dugum: '0.1.1', itemId: '3', carpan: 6, birim: 3, ust: '0.1', ustOpNo: 20, adimlar: [{ opNo: 1030, kaynakOpNo: 10, durum: 'tamam' }] },
      { dugum: '0.1', itemId: '2', carpan: 2, birim: 2, ust: '0', ustOpNo: 20,
        adimlar: [{ opNo: 1010, kaynakOpNo: 10, durum: 'bekliyor' }, { opNo: 1020, kaynakOpNo: 20, durum: 'bekliyor' }] },
    ]);
    assert.deepEqual(emirleriCevir([katmanliEmir()]).orders[0]!.dugumler?.map((d) => d.dugum), ['0.1.1', '0.1']);
  });

  test('5773: alt parçaya elle eklenen iş rotadaki adımın yerine geçmez, ek adımlarda görünür; son iş ise üst adım ona bağlıdır', () => {
    const e = katmanliEmir();
    const alt = e.isEmirleri[2]!, kok = e.isEmirleri[4]!;
    const ekli = { ...e, isEmirleri: [...e.isEmirleri.slice(0, 3), { ...alt, sira: 4, opNo: 1025, tur: 'ek' as const, onculler: [{ opNo: 1020 }] },
      { ...e.isEmirleri[3]!, sira: 5 }, { ...kok, sira: 6, onculler: [{ opNo: 10 }, { opNo: 1025 }] }] };
    assert.deepEqual(yersiz(ekli), yersiz(e));
    const c = emirleriCevir([ekli]);
    assert.deepEqual(c.orders[0]!.ekAdimlar?.map((x) => [x.opNo, x.tur]), [[1025, 'ek']]);
    assert.deepEqual([c.opStatus, Object.keys(c.opYer ?? {})], [{ '7|root|1': 'tamam' }, ['7|root|2']]);
  });

  test('1559 a: emirde fasona alınan bitmemiş düğüm adımı firmasını ve termin gününü taşır; biten ve içerideki adım taşımaz', () => {
    const e = katmanliEmir();
    const fasonlu = { ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === 3 ? { ...i, kaynak: { tur: 'fason', id: 9 }, terminGun: 4 }
      : i.sira === 1 ? { ...i, kaynak: { tur: 'fason', id: 9 }, terminGun: 2 } : i.sira === 2 ? { ...i, kaynak: { tur: 'makine', id: 3 } } : i)) };
    const d = yersiz(fasonlu)!;
    assert.deepEqual(d.find((x) => x.dugum === '0.1')!.adimlar, [
      { opNo: 1010, kaynakOpNo: 10, durum: 'bekliyor' }, { opNo: 1020, kaynakOpNo: 20, durum: 'bekliyor', fasonId: '9', terminGun: 4 },
    ]);
    assert.deepEqual(d.find((x) => x.dugum === '0.1.1')!.adimlar, [{ opNo: 1030, kaynakOpNo: 10, durum: 'tamam' }], 'biten fason adım plana girmez');
    const terminsiz = { ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === 2 ? { ...i, kaynak: { tur: 'fason', id: 9 } } : i)) };
    assert.deepEqual(yersiz(terminsiz)!.find((x) => x.dugum === '0.1')!.adimlar[0], { opNo: 1010, kaynakOpNo: 10, durum: 'bekliyor', fasonId: '9', terminGun: null });
    // 2694: kimliği olmayan fason kaynak "null" firma yazmaz.
    const kimliksiz = { ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === 2 ? { ...i, kaynak: { tur: 'fason', id: null as unknown as number } } : i)) };
    assert.deepEqual(yersiz(kimliksiz)!.find((x) => x.dugum === '0.1')!.adimlar[0], { opNo: 1010, kaynakOpNo: 10, durum: 'bekliyor' });
    assert.deepEqual(Object.keys(emirleriCevir([fasonlu]).opYer ?? {}), ['7|root|2'], 'düğüm adımı kök anahtarına yazılmaz');
    assert.doesNotThrow(() => durumEmirlerSemasi.parse(emirleriCevir([fasonlu])));
  });

  test('4375 a: biten düğüm adımının kalan beklemesi taşınır; bitmemiş, sıfır ve sonsuz kalan taşınmaz; sözleşme pozitif ister', () => {
    const e = katmanliEmir();
    const kalanli = (kalan: number, sira = 1) => ({ ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === sira ? { ...i, beklemeKalanSaat: kalan } : i)) });
    const ilk = (x: EmirKaydi) => yersiz(x)!.find((d) => d.dugum === '0.1.1')!.adimlar[0];
    assert.deepEqual(ilk(kalanli(3.5)), { opNo: 1030, kaynakOpNo: 10, durum: 'tamam', beklemeKalanSaat: 3.5 });
    for (const k of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) assert.deepEqual(ilk(kalanli(k)), { opNo: 1030, kaynakOpNo: 10, durum: 'tamam' }, String(k));
    assert.deepEqual(yersiz(kalanli(2, 2))!.find((d) => d.dugum === '0.1')!.adimlar[0], { opNo: 1010, kaynakOpNo: 10, durum: 'bekliyor' }, 'bitmemiş adım');
    const d = emirleriCevir([kalanli(3.5)]);
    assert.doesNotThrow(() => durumEmirlerSemasi.parse(d));
    assert.equal(d.opBekleme, undefined, 'düğüm adımı kökün opBekleme anahtarına yazılmaz');
    const bozuk = { ...d, orders: d.orders.map((o) => ({ ...o, dugumler: o.dugumler?.map((x) => ({ ...x, adimlar: x.adimlar.map((a) => ({ ...a, beklemeKalanSaat: 0 })) })) })) };
    assert.throws(() => durumEmirlerSemasi.parse(bozuk));
  });

  test('1476-D reddedilen: tüketen adım bulunamazsa ustOpNo, okunamayan çarpanda adet null; tek katmanlı ve rotasız emirde alan yok', () => {
    const e = katmanliEmir();
    const bagsiz = { ...e, isEmirleri: e.isEmirleri.map((i) => (i.sira === 5 ? { ...i, onculler: [{ opNo: 10 }] } : i.sira === 1 ? { ...i, dugum: { ...i.dugum!, birimCarpani: 'x' } } : i)) };
    const d = dugumleriCevir(bagsiz)!;
    assert.equal(d.find((x) => x.dugum === '0.1')!.ustOpNo, null, 'öncül yoksa bağ uydurulmaz');
    assert.deepEqual([d[0]!.carpan, d[0]!.birim], [null, null]);
    const tek = { ...e, isEmirleri: e.isEmirleri.filter((i) => i.dugum!.ad === '0').map(({ dugum: _d, onculler: _o, ...i }) => i) };
    assert.equal(dugumleriCevir(tek), undefined);
    assert.equal('dugumler' in emirleriCevir([tek]).orders[0]!, false);
    assert.equal('dugumler' in emirleriCevir([{ ...e, kaynakRotaRevizyonId: null }]).orders[0]!, false);
  });
});

// 4481: emrin OP numarası rotanınkinden farklıyken adım operasyon kimliğiyle bulunur.
describe('emirAdiminiRotayaCevir (4481)', () => {
  const rota = [{ opNo: 10, operasyonId: 558 }, { opNo: 20, operasyonId: 560 }];
  const cevir = (emir: { opNo: number; operasyonId: number | null }[], opNo: number) =>
    emirAdiminiRotayaCevir(emir.map((e) => ({ ...e, revizyonId: 7 })), new Map([[7, rota]]), opNo);
  test('emrin OP 20 frezelemesi rotanın OP 10\'udur; numara aynı olsa da OP 30 tesviye rotanın OP 20\'sidir', () => {
    const emir = [{ opNo: 20, operasyonId: 558 }, { opNo: 30, operasyonId: 560 }];
    assert.deepEqual(cevir(emir, 20), { tur: 'rota', opNo: 10, revizyonId: 7 });
    assert.deepEqual(cevir(emir, 30), { tur: 'rota', opNo: 20, revizyonId: 7 });
  });
  test('kimliği olmayan eski iş emri aynı numaralı rota adımına düşer', () => {
    const emir = [{ opNo: 10, operasyonId: null }, { opNo: 20, operasyonId: null }];
    assert.deepEqual(cevir(emir, 20), { tur: 'rota', opNo: 20, revizyonId: 7 });
  });
  test('kimliksiz adımın numarası emirde kimlikli başka adımın rota numarasıysa o adım sayılmaz; önceki eşleşen adım döner', () => {
    const emir = [{ opNo: 20, operasyonId: 558 }, { opNo: 10, operasyonId: null }];
    assert.deepEqual(cevir(emir, 10), { tur: 'onceki', opNo: 10, revizyonId: 7 });
  });
  test('emre eklenen (rotada olmayan) adım emirde ondan önceki en yakın eşleşen adımın rota numarasını önceki olarak alır', () => {
    const emir = [{ opNo: 20, operasyonId: 558 }, { opNo: 25, operasyonId: null }, { opNo: 30, operasyonId: 560 }];
    assert.deepEqual(cevir(emir, 25), { tur: 'onceki', opNo: 10, revizyonId: 7 });
  });
  test('rotada olmayan adım en yakın önceki eşleşen adımı alır, ilkini değil', () => {
    const emir = [{ opNo: 10, operasyonId: 558 }, { opNo: 20, operasyonId: 560 }, { opNo: 30, operasyonId: null }];
    assert.deepEqual(cevir(emir, 30), { tur: 'onceki', opNo: 20, revizyonId: 7 });
  });
  test('rotadan kalkmış kimlikli adım: numarası rotada olsa da başka operasyonun numarasına düşmez', () => {
    const emir = [{ opNo: 10, operasyonId: 999 }, { opNo: 20, operasyonId: 558 }];
    assert.deepEqual(cevir(emir, 10), { tur: 'onceki', opNo: null, revizyonId: null });
  });
  test('emirde olmayan adım null döner: çağıran numarayla okur', () => {
    assert.equal(cevir([{ opNo: 20, operasyonId: 558 }], 40), null);
  });
  // 5540: rota uygulanmadan önce sayılmış adım eski revizyondadır; ondan sonra gelen, rotada olmayan adım da parçayı orada bulur.
  test('her adım kendi revizyonunda aranır ve o revizyon döner', () => {
    const yeni = [{ opNo: 10, operasyonId: 560 }, { opNo: 20, operasyonId: 561 }];
    const rotalar = new Map([[7, rota], [8, yeni]]);
    const emir = [
      { opNo: 10, operasyonId: 558, revizyonId: 7 }, { opNo: 15, operasyonId: null, revizyonId: 8 },
      { opNo: 20, operasyonId: 560, revizyonId: 8 }, { opNo: 30, operasyonId: 561, revizyonId: 8 },
    ];
    assert.deepEqual([10, 15, 20, 30].map((op) => emirAdiminiRotayaCevir(emir, rotalar, op)), [
      { tur: 'rota', opNo: 10, revizyonId: 7 }, { tur: 'onceki', opNo: 10, revizyonId: 7 },
      { tur: 'rota', opNo: 10, revizyonId: 8 }, { tur: 'rota', opNo: 20, revizyonId: 8 },
    ]);
    assert.deepEqual(oncekiRotaAdimi(emir, rotalar, 1), { tur: 'onceki', opNo: 10, revizyonId: 7 });
    assert.deepEqual(oncekiRotaAdimi(emir, rotalar, 0), { tur: 'onceki', opNo: null, revizyonId: null });
  });
});

// 4498 D2: 4309 alt emrinin tüketen adımı kökün patlatmasından. Kök emir 7 (ürün 1); patlatmada 0.1 (kök başına 2) kökün OP20'sinde, 0.1.1
// (kök başına 6) 0.1'in OP10'unda tüketilir. Seviye 0: ikisi de kesilip ayrı emir (8: 0.1, 9: 0.1.1) açıldı. Veriler uydurmadır.
describe('recete-rota ayrı açılan YM emrinin beslemesi (saf, 4498 D2)', () => {
  const emir = (id: number, malzemeNo: number, b: { emir: number | null; dugum: string | null } | null, durum: EmirKaydi['durum'] = 'planli'): EmirKaydi => ({
    id, emirNo: `E${String(id)}`, malzemeNo, adet: 10, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 8, durum,
    emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z', bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1,
    isEmirleri: [], besledigiEmirId: b?.emir ?? null, besledigiDugum: b?.dugum ?? null,
  });
  const PAT = [
    { dugum: '0', birimCarpani: '1.0000', tuketenDugum: null, tuketenOpNo: null },
    { dugum: '0.1', birimCarpani: '2.0000', tuketenDugum: '0', tuketenOpNo: 20 },
    { dugum: '0.1.1', birimCarpani: '6.0000', tuketenDugum: '0.1', tuketenOpNo: 10 },
  ];
  const kok = emir(7, 1, null);
  const alt = emir(8, 2, { emir: 7, dugum: '0.1' });
  const torun = emir(9, 3, { emir: 8, dugum: '0.1.1' });
  const bes = (l: EmirKaydi[], p: readonly typeof PAT[number][] | null = PAT) => beslemeleriCevir(l, p === null ? new Map() : new Map([[7, p]]));

  test('T14, T16: zincir: 0.1 kökün OP20\'sine (birim 2), 0.1.1 alt emrin OP10\'una (birim 6 / 2 = 3)', () => {
    assert.deepEqual(Object.fromEntries(bes([kok, alt, torun])), {
      8: { ust: '7', ustDugum: '0', ustOpNo: 20, birim: 2 },
      9: { ust: '8', ustDugum: '0', ustOpNo: 10, birim: 3 },
    });
  });

  test('T14: tüketen düğüm kökte kaldıysa (seviyedeki düğüm) kökün o düğüm siparişine bağlanır', () => {
    const k = { ...kok, isEmirleri: [{ sira: 1, opNo: 1010, durum: 'bekliyor' as const, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4,
      ayarSuresiDk: '5', birimSureDk: '2', tur: 'rota' as const, dugum: { ad: '0.1', malzemeNo: 2, kaynakOpNo: 10, birimCarpani: '2.0000' }, onculler: [] }] };
    assert.deepEqual(bes([k, emir(9, 3, { emir: 7, dugum: '0.1.1' })]).get(9), { ust: '7', ustDugum: '0.1', ustOpNo: 10, birim: 3 });
    const iptalAdim = { ...k, isEmirleri: k.isEmirleri.map((i) => ({ ...i, durum: 'iptal' as const })) };
    assert.equal(bes([iptalAdim, emir(9, 3, { emir: 7, dugum: '0.1.1' })]).has(9), false, 'kökteki düğüm adımı iptalse bağ yok');
  });

  test('T15: yalnız 0.1.1 ayrı emir, 0.1 stoktan (ne kökte ne emir): bağ yok', () => {
    assert.equal(bes([kok, emir(9, 3, { emir: 7, dugum: '0.1.1' })]).has(9), false);
  });

  test('T17, T18: patlatma yok, düğüm patlatmada yok, çarpan okunamaz, ana emir silinmiş (NULL) ya da listede yok: bağ yok', () => {
    assert.equal(bes([kok, alt], null).size, 0, 'kökün patlatması yok');
    assert.equal(bes([kok, emir(8, 2, { emir: 7, dugum: '0.7' })]).size, 0, 'düğüm patlatmada yok');
    assert.equal(bes([kok, alt], [PAT[0]!, { ...PAT[1]!, birimCarpani: 'x' }]).size, 0, 'çarpan okunamaz');
    assert.equal(bes([kok, alt, torun], [PAT[0]!, { ...PAT[1]!, birimCarpani: '0' }, PAT[2]!]).has(9), false, 'tüketen çarpanı sıfır');
    assert.equal(bes([kok, emir(8, 2, { emir: null, dugum: '0.1' })]).size, 0, 'ana emir silindi: besledigi_emir_id NULL');
    assert.equal(bes([alt]).size, 0, 'ana emir listede yok');
  });

  test('T22: iptal alt emir bağlanmaz, iptal emre bağlanılmaz', () => {
    assert.equal(bes([kok, emir(8, 2, { emir: 7, dugum: '0.1' }, 'iptal')]).size, 0);
    assert.equal(bes([emir(7, 1, null, 'iptal'), alt]).size, 0);
  });

  test('Test bakışı eksik 2: iki kök aynı düğüm adını taşır; torun kendi kökünün alt emrine bağlanır', () => {
    const kok2 = emir(17, 1, null);
    const alt2 = emir(18, 2, { emir: 17, dugum: '0.1' });
    const l = [kok2, alt2, kok, alt, torun];
    const b = beslemeleriCevir(l, new Map([[7, PAT], [17, PAT]]));
    assert.equal(b.get(9)?.ust, '8');
    assert.equal(b.get(18)?.ust, '17');
  });

  test('Risk U3: döngülü besleme zinciri bağ kurmaz ve biter', () => {
    assert.equal(bes([emir(8, 2, { emir: 9, dugum: '0.1' }), emir(9, 3, { emir: 8, dugum: '0.1.1' })]).size, 0);
  });

  test('T21: besleme emre yazılır; alanı olmayan ve olan emir sözleşmeden geçer, geçersiz birim geçmez', () => {
    const c = emirleriCevir([kok, { ...alt, besleme: { ust: '7', ustDugum: '0', ustOpNo: 20, birim: 2 } }]);
    assert.deepEqual(c.orders.map((o) => o.besleme), [undefined, { ust: '7', ustDugum: '0', ustOpNo: 20, birim: 2 }]);
    assert.equal(durumEmirlerSemasi.safeParse(c).success, true);
    assert.equal(durumEmirlerSemasi.safeParse(emirleriCevir([kok])).success, true);
    const bozuk = { ...c, orders: c.orders.map((o) => (o.besleme ? { ...o, besleme: { ...o.besleme, birim: 0 } } : o)) };
    assert.equal(durumEmirlerSemasi.safeParse(bozuk).success, false);
  });
});
