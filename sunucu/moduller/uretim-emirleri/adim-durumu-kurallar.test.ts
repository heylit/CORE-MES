import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { elleStatuGovdesi, type HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  BEKLETME_DURUMU, BEKLETME_VAR, BEKLETME_YOK, EMIR_BEKLEMEDE, GEREKCE_GEREK, ONAY_GEREKSIZ, acikElleStatu, bekletmeBaslatmaIhlali, bekletmeIhlali,
  bekletmeKaldirmaIhlali, acikOnaylar, adimSistemStatusu, hazirlikOnayiReddi, onayGecerliMi, oncekiBekleniyor, KALITE_KARARI_BEKLENIYOR,
} from './kurallar.ts';
import type { AdimStatuGirdisi, HazirlikHali } from './kurallar.ts';

const g = (ek: Partial<AdimStatuGirdisi> = {}, hal: [HazirlikMaddesi, HazirlikHali][] = []): AdimStatuGirdisi => ({
  durum: 'bekliyor', calisma: null, fasonda: false, hal: new Map(hal), oncekiBekleniyor: false, tedarik: [], ...ek,
});

describe('uretim-emirleri adım durumu kuralları (2893)', () => {
  test('5374: "Terminale gönderilmedi" yalnız "Başlayabilir"in yerine geçer; öteki her hâl aynı kalır', () => {
    const talep = { asama: 'talep', fason: true, talepNo: 'ORN-T1', siparisNo: null, termin: null } as unknown as AdimStatuGirdisi['tedarik'][number];
    const haller: AdimStatuGirdisi[] = [
      g({ durum: 'tamam' }), g({ durum: 'iptal' }), g({ durum: 'calisiyor', calisma: 'calisiyor' }), g({ durum: 'calisiyor', calisma: 'durakli' }), g({ durum: 'calisiyor', calisma: 'durdu' }),
      g({ fasonda: true }), g({ bekletme: 'ORN neden' }), g({ kaliteKarari: true }), g({ tedarik: [talep] }), g({ oncekiBekleniyor: true }), g({ beklemeBitisi: 1764500000000 }),
      ...(['cnc', 'cizim', 'yayin', 'makine', 'malzeme'] as const).map((m) => g({}, [[m, 'eksik']])),
      g({ oncekiBekleniyor: true }, [['yayin', 'eksik']]), g({ durum: 'calisiyor', calisma: 'calisiyor' }, [['yayin', 'eksik']]), g({ kaliteKarari: true, oncekiBekleniyor: true }),
    ];
    assert.equal(haller.length, 19);
    for (const h of haller) {
      const bugun = adimSistemStatusu(h);
      assert.notEqual(bugun.statu, 'baslayabilir');
      assert.deepEqual(adimSistemStatusu({ ...h, gonderilmedi: true }), bugun);
    }
    assert.deepEqual(adimSistemStatusu(g()), { statu: 'baslayabilir', nedenler: [] });
    assert.deepEqual(adimSistemStatusu(g({ gonderilmedi: true })), { statu: 'yayin', nedenler: ['Terminale gönderilmedi'], elleTemeli: 'baslayabilir' });
  });
  test('5344: hazırlıkta duran adım "Durdu" olur, nedeni öne yazılır; elle statü duruşsuz hâline bağlı kalır, başlamış ve kapanmış adımı değiştirmez', () => {
    assert.deepEqual(adimSistemStatusu(g({ hazirlikDurusu: 'ORN takım bekleme' })), { statu: 'durdu', nedenler: ['Hazırlık durdu: ORN takım bekleme'], elleTemeli: 'baslayabilir' });
    assert.deepEqual(adimSistemStatusu(g({ hazirlikDurusu: 'ORN takım bekleme', gonderilmedi: true })),
      { statu: 'durdu', nedenler: ['Hazırlık durdu: ORN takım bekleme', 'Terminale gönderilmedi'], elleTemeli: 'baslayabilir' });
    assert.deepEqual(adimSistemStatusu(g({ hazirlikDurusu: 'ORN takım bekleme' }, [['cizim', 'eksik']])).elleTemeli, 'cizim');
    assert.deepEqual(adimSistemStatusu(g({ hazirlikDurusu: 'ORN takım bekleme', bekletme: 'ORN neden' })),
      { statu: 'beklemede', nedenler: ['Emir beklemede: ORN neden', 'Hazırlık durdu: ORN takım bekleme'] });
    for (const h of [g({ durum: 'tamam' }), g({ durum: 'iptal' }), g({ durum: 'calisiyor', calisma: 'calisiyor' })]) {
      assert.deepEqual(adimSistemStatusu({ ...h, hazirlikDurusu: 'ORN takım bekleme' }), adimSistemStatusu(h));
    }
  });
  test('3299 a: "Terminale gönderilmedi" elle yazılmaz, sistemden gelir; öteki durduran statü elle yazılır', () => {
    assert.equal(elleStatuGovdesi.safeParse({ statu: 'yayin', not: null, sistemStatusu: 'yayin' }).success, false);
    assert.equal(elleStatuGovdesi.safeParse({ statu: 'cizim', not: null, sistemStatusu: 'yayin' }).success, true);
  });
  test('4479 D3: iptal edilen adım İptal statüsündedir; eksik hazırlık, fason ve önceki adım onu Bekliyor yapmaz', () => {
    assert.deepEqual(adimSistemStatusu(g({ durum: 'iptal', fasonda: true, oncekiBekleniyor: true }, [['cnc', 'eksik']])), { statu: 'iptal', nedenler: [] });
  });
  test('sistem statüsü öncelik sırasıyla: bitti, çalışma, fason, durduran eksik, uyaran eksik, önceki adım', () => {
    assert.deepEqual(adimSistemStatusu(g({ durum: 'tamam' }, [['cnc', 'eksik']])), { statu: 'bitti', nedenler: [] });
    assert.equal(adimSistemStatusu(g({ durum: 'calisiyor', calisma: 'calisiyor' })).statu, 'uretimde');
    assert.equal(adimSistemStatusu(g({ durum: 'calisiyor', calisma: 'durakli' })).statu, 'duraklatildi');
    assert.equal(adimSistemStatusu(g({ durum: 'calisiyor', calisma: 'durdu' })).statu, 'durdu');
    assert.equal(adimSistemStatusu(g({ fasonda: true }, [['cnc', 'eksik']])).statu, 'fasonda');
    assert.equal(adimSistemStatusu(g({ durum: 'calisiyor', calisma: 'calisiyor', fasonda: true })).statu, 'uretimde', 'çalışma fasondan önce gelir');
    assert.equal(adimSistemStatusu(g({ durum: 'calisiyor', calisma: 'durakli', fasonda: true })).statu, 'duraklatildi');
    assert.equal(adimSistemStatusu(g({ durum: 'tamam', fasonda: true })).statu, 'bitti');
    assert.deepEqual(adimSistemStatusu(g({ oncekiBekleniyor: true }, [['malzeme', 'eksik'], ['cnc', 'eksik']])),
      { statu: 'program', nedenler: ['NC program eksik', 'Malzeme eksik', 'Önceki adım bitmedi'] });
    assert.equal(adimSistemStatusu(g({}, [['cizim', 'eksik'], ['makine', 'eksik']])).statu, 'cizim');
    assert.equal(adimSistemStatusu(g({}, [['malzeme', 'eksik']])).statu, 'malzeme');
    assert.equal(adimSistemStatusu(g({}, [['cnc', 'muaf'], ['rota', 'eksik']])).statu, 'baslayabilir', 'muaf ve elle onaylı madde eksik değil; rota statü vermez');
    assert.equal(adimSistemStatusu(g({ oncekiBekleniyor: true })).statu, 'onceki');
  });

  test('4372: öncülün beklemesi sürerken "Bekleme sürüyor" ve bitiş nedende; eksik madde, önceki adım ve emir bekletmesi önce gelir', () => {
    const an = Date.UTC(2026, 11, 9, 13, 30);
    assert.deepEqual(adimSistemStatusu(g({ beklemeBitisi: an })), { statu: 'bekleme', nedenler: ['Bekleme sürüyor (bitiş 2026-12-09 16:30)'] });
    assert.equal(adimSistemStatusu(g({ beklemeBitisi: null })).statu, 'baslayabilir');
    assert.equal(adimSistemStatusu(g({ beklemeBitisi: an, oncekiBekleniyor: true })).statu, 'onceki', 'paralel öncül bitmediyse önce o beklenir');
    assert.deepEqual(adimSistemStatusu(g({ beklemeBitisi: an }, [['cnc', 'eksik']])), { statu: 'program', nedenler: ['NC program eksik'] });
    assert.equal(adimSistemStatusu(g({ beklemeBitisi: an, bekletme: 'Kalite' })).statu, 'beklemede');
    assert.equal(adimSistemStatusu(g({ beklemeBitisi: an, durum: 'calisiyor', calisma: 'calisiyor' })).statu, 'uretimde', 'erken başlatılan adım kendi hâlini söyler');
  });

  test('D2: malzeme eksiğinde açık talep "talep", yalnız sipariş "siparis"; fason talebi siparişe dönmediyse "talep"', () => {
    const talep = { asama: 'talep' as const, fason: false, talepNo: 'ST-2026-001', siparisNo: null, termin: null };
    const siparis = { asama: 'siparis' as const, fason: false, talepNo: 'ST-2026-002', siparisNo: 'SP-2026-007', termin: '2026-11-20' };
    const fasonTalep = { asama: 'talep' as const, fason: true, talepNo: 'ST-2026-003', siparisNo: null, termin: null };
    assert.deepEqual(adimSistemStatusu(g({ tedarik: [talep, siparis] }, [['malzeme', 'eksik']])),
      { statu: 'talep', nedenler: ['Malzeme eksik', 'Talep ST-2026-001 siparişe dönmedi', 'Sipariş SP-2026-007 bekleniyor (termin 2026-11-20)'] });
    assert.equal(adimSistemStatusu(g({ tedarik: [siparis] }, [['malzeme', 'eksik']])).statu, 'siparis');
    assert.equal(adimSistemStatusu(g({ tedarik: [] }, [['malzeme', 'eksik']])).statu, 'malzeme');
    assert.deepEqual(adimSistemStatusu(g({ tedarik: [siparis] }, [['malzeme', 'tamam']])), { statu: 'baslayabilir', nedenler: [] }, 'malzeme varsa sipariş beklenmez');
    assert.equal(adimSistemStatusu(g({ tedarik: [talep] }, [['makine', 'eksik'], ['malzeme', 'eksik']])).statu, 'makine', 'makine önce gelir');
    assert.equal(adimSistemStatusu(g({ tedarik: [talep] }, [['cnc', 'eksik'], ['malzeme', 'eksik']])).statu, 'program');
    assert.deepEqual(adimSistemStatusu(g({ tedarik: [fasonTalep], oncekiBekleniyor: true })),
      { statu: 'talep', nedenler: ['Fason talebi ST-2026-003 siparişe dönmedi', 'Önceki adım bitmedi'] });
    assert.equal(adimSistemStatusu(g({ tedarik: [{ ...fasonTalep, asama: 'siparis', siparisNo: 'SP-1', termin: null }] })).statu, 'baslayabilir', 'fason siparişi verildi: gönderilebilir');
    assert.equal(adimSistemStatusu(g({ fasonda: true, tedarik: [fasonTalep] })).statu, 'fasonda');
    assert.equal(adimSistemStatusu(g({ durum: 'tamam', tedarik: [talep] }, [['malzeme', 'eksik']])).statu, 'bitti');
  });

  test('3050 a: beklemedeki emirde başlamamış adım "Beklemede"; çalışan, fasondaki ve biten adım kendi hâlinde', () => {
    assert.deepEqual(adimSistemStatusu(g({ bekletme: 'Malzeme bekleniyor' }, [['cnc', 'eksik']])),
      { statu: 'beklemede', nedenler: ['Emir beklemede: Malzeme bekleniyor', 'NC program eksik'] });
    assert.equal(adimSistemStatusu(g({ bekletme: 'Kalite', oncekiBekleniyor: true })).statu, 'beklemede');
    assert.equal(adimSistemStatusu(g({ bekletme: 'Kalite', durum: 'calisiyor', calisma: 'durakli' })).statu, 'duraklatildi');
    assert.equal(adimSistemStatusu(g({ bekletme: 'Kalite', fasonda: true })).statu, 'fasonda');
    assert.equal(adimSistemStatusu(g({ bekletme: 'Kalite', durum: 'tamam' })).statu, 'bitti');
    // 4694: kararı bekleyen kalite adımı hazırlık eksiğini ya da "Başlayabilir"i göstermez; kapanınca bitti.
    assert.deepEqual(adimSistemStatusu(g({ kaliteKarari: true }, [['cnc', 'eksik']])), { statu: 'beklemede', nedenler: [KALITE_KARARI_BEKLENIYOR] });
    assert.equal(adimSistemStatusu(g({ kaliteKarari: true, durum: 'tamam' })).statu, 'bitti');
    assert.equal(adimSistemStatusu(g({ bekletme: null })).statu, 'baslayabilir');
  });

  test('3050 a: yalnız açık emir bekletilir; başlatma bekletmeden önceki kayıt anında kabul', () => {
    assert.equal(bekletmeIhlali('planli', false), null);
    assert.equal(bekletmeIhlali('basladi', false), null);
    assert.equal(bekletmeIhlali('basladi', true), BEKLETME_VAR);
    for (const d of ['taslak', 'bitti', 'iptal'] as const) assert.equal(bekletmeIhlali(d, false), BEKLETME_DURUMU);
    assert.equal(bekletmeKaldirmaIhlali(false), BEKLETME_YOK);
    assert.equal(bekletmeKaldirmaIhlali(true), null);
    const t = '2026-01-01T10:00:00.000Z';
    assert.equal(bekletmeBaslatmaIhlali(null, null), null);
    assert.equal(bekletmeBaslatmaIhlali(t, null), EMIR_BEKLEMEDE);
    assert.equal(bekletmeBaslatmaIhlali(t, '2026-01-01T09:59:00.000Z'), null);
    assert.equal(bekletmeBaslatmaIhlali(t, t), EMIR_BEKLEMEDE);
  });

  test('önceki adım: bekleyen bağımlılıkta öncül bitmeli, akışlıda başlamış olmalı, bağımsız beklemez; dal öncülleri sıradan önce gelir', () => {
    const hepsi = [{ id: 1, sira: 1, durum: 'calisiyor' as const }, { id: 2, sira: 2, durum: 'bekliyor' as const }, { id: 3, sira: 3, durum: 'bekliyor' as const }];
    assert.equal(oncekiBekleniyor({ sira: 2, bagimlilik: 'bekleyen', oncul: null }, hepsi), true);
    assert.equal(oncekiBekleniyor({ sira: 2, bagimlilik: 'akisli', oncul: null }, hepsi), false);
    assert.equal(oncekiBekleniyor({ sira: 3, bagimlilik: 'akisli', oncul: null }, hepsi), true, 'sıradaki ikinci adım başlamadı');
    assert.equal(oncekiBekleniyor({ sira: 3, bagimlilik: 'bagimsiz', oncul: null }, hepsi), false);
    assert.equal(oncekiBekleniyor({ sira: 3, bagimlilik: 'akisli', oncul: [1] }, hepsi), false, 'dal öncülü başlamış');
    assert.equal(oncekiBekleniyor({ sira: 1, bagimlilik: 'bekleyen', oncul: [] }, hepsi), false, 'dal başı');
  });

  test('elle statü sistem statüsü değişince düşer; kaldırma son satırdır', () => {
    const yaz = { olay: 'yaz' as const, sistemStatusu: 'program' };
    assert.equal(acikElleStatu([yaz], 'program'), yaz);
    assert.equal(acikElleStatu([yaz], 'baslayabilir'), null, 'sistem statüsü değişti');
    assert.equal(acikElleStatu([yaz, { olay: 'kaldir' as const, sistemStatusu: null }], 'program'), null);
    assert.equal(acikElleStatu([], 'program'), null);
  });

  test('açık onay madde başına son satırdır; onaylanan sürüm değişince geçmez, sürüm bilinmiyorsa geçer', () => {
    const d = [
      { madde: 'cnc', olay: 'onay' as const }, { madde: 'cizim', olay: 'onay' as const }, { madde: 'cnc', olay: 'kaldir' as const },
    ];
    assert.deepEqual([...acikOnaylar(d).keys()], ['cizim']);
    assert.equal(onayGecerliMi(null, 'r2'), true);
    assert.equal(onayGecerliMi('r1', null), false, 'onaylanan revizyon yayından kalktı');
    assert.equal(onayGecerliMi('r1', undefined), false, 'çizim çıkarıldı, sürüm okunmuyor');
    assert.equal(onayGecerliMi(null, null), true);
    assert.equal(onayGecerliMi('r1', 'r1'), true);
    assert.equal(onayGecerliMi('r1', 'r2'), false);
  });

  test('2893-2 b: durduran maddede gerekçe zorunlu, uyaranda değil; tamam, muaf ve gerekmeyen madde onaylanmaz', () => {
    assert.equal(hazirlikOnayiReddi('cnc', 'eksik', null), GEREKCE_GEREK);
    assert.equal(hazirlikOnayiReddi('yayin', 'eksik', ''), GEREKCE_GEREK);
    assert.equal(hazirlikOnayiReddi('cizim', 'eksik', ' ok  '), GEREKCE_GEREK, 'beş karakterden kısa');
    assert.equal(hazirlikOnayiReddi('cizim', 'eksik', 'Rev onaylı'), null);
    assert.equal(hazirlikOnayiReddi('cizim', 'eksik', 'Müşteri onayı geldi'), null);
    assert.equal(hazirlikOnayiReddi('malzeme', 'eksik', null), null);
    assert.equal(hazirlikOnayiReddi('malzeme', 'bilinmiyor', null), null);
    for (const h of ['tamam', 'muaf', 'gerekmez'] as const) assert.equal(hazirlikOnayiReddi('cnc', h, 'x'), ONAY_GEREKSIZ, h);
  });
});
