import { describe, expect, it } from 'vitest';
import type { AdimStatusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { isSimdi, type SimdiGirdisi } from './is-simdi.ts';

// 5767: pencerenin "şimdi ne gerekiyor" cümlesi. Veriler uydurmadır.
const IS = { fason: null, bagimlilik: 'bekleyen', beklemeBitisi: null, gecmisGiris: null } as unknown as NonNullable<SimdiGirdisi['is']>;
const fason = (gonderilen: number, donenSaglam = 0, donenHurda = 0) => ({ is: { ...IS, fason: { gonderilen, donenSaglam, donenHurda, hareketler: [] } } });
const G = (durum: AdimStatusu, ek: Partial<SimdiGirdisi> = {}): SimdiGirdisi => ({
  durum, basladi: ['uretimde', 'duraklatildi', 'durdu', 'bitti'].includes(durum), nedenler: [], tedarik: null, hedef: 48, is: IS, oncekiler: [], oncekiBelirsiz: false, eksikAltParcalar: [], kalan: 48, kararBekleyen: 0, hurda: 0,
  sayildi: false, birimDk: null, gecikme: null, durusNedeni: null, durduran: [], malzeme: null, yaz: { sayi: String, sure: (dk) => `${String(Math.round(dk))} dk` }, ...ek,
});
const cumle = (durum: AdimStatusu, ek: Partial<SimdiGirdisi> = {}) => { const s = isSimdi(G(durum, ek)); return [s.baslik, s.ek, s.ton, s.git]; };
const EKSIK = [{ ad: 'ORN çubuk', eksik: '40 kg eksik' }];
const malzeme = (ek: Partial<NonNullable<SimdiGirdisi['malzeme']>> = {}) => ({ malzeme: { eksikler: [], adetlik: null, istasyonda: null, gelecek: 0, ...ek } });

describe('5767 şimdi cümlesi', () => {
  // Record: sözleşmeye yeni hâl eklenirse tip denetimi burada düşer.
  const HALLER: Record<AdimStatusu, [Partial<SimdiGirdisi>, ReturnType<typeof cumle>]> = {
    bitti: [{ kalan: 0, hurda: 2, gecikme: { metin: 'Plandan 3 sa 10 dk geç bitti', gec: true } }, ['Plandan 3 sa 10 dk geç bitti', '2 parça hurda oldu.', 'notr', null]],
    iptal: [{ kalan: null }, ['İş iptal edildi', null, 'notr', null]],
    uretimde: [{ kalan: 29, sayildi: true, birimDk: 5 }, ['29 adet kaldı, yaklaşık 145 dk çalışma', null, 'bilgi', null]],
    duraklatildi: [{ kalan: 29, durusNedeni: 'ORN uç kırıldı' }, ['Duraklatıldı: ORN uç kırıldı, 29 adet kaldı', null, 'uyari', null]],
    durdu: [{ kalan: 29 }, ['Durdu, 29 adet kaldı', null, 'uyari', null]],
    fasonda: [{ is: null, tedarik: 'Sipariş ORN-7 bekleniyor' }, ['Fasonda', 'Sipariş ORN-7 bekleniyor', 'bilgi', null]],
    beklemede: [{ nedenler: ['Emir beklemede: ORN müşteri', 'Aparat eksik'] }, ['Emir beklemede: ORN müşteri', null, 'uyari', null]],
    program: [{ durduran: ['NC program'], nedenler: ['NC program eksik'] }, ['Başlamaz, eksik: NC program', null, 'hata', 'hazirlik']],
    cizim: [{ durduran: ['Çizim'], nedenler: ['Çizim eksik', 'Önceki adım bitmedi'], oncekiler: ['OP 20 Freze'] }, ['Başlamaz, eksik: Çizim', 'Önce OP 20 Freze bitecek.', 'hata', 'hazirlik']],
    yayin: [{ nedenler: ['Aparat eksik', 'Terminale gönderilmedi'] }, ['Terminale gönderilmeden başlamaz', null, 'hata', 'hazirlik']],
    makine: [{ durduran: ['Makine'] }, ['Başlamaz, eksik: Makine', null, 'hata', 'hazirlik']],
    talep: [{ tedarik: 'Talep ORN-3 onay bekliyor' }, ['Talep ORN-3 onay bekliyor', null, 'uyari', null]],
    siparis: [{ tedarik: 'Sipariş ORN-7 bekleniyor' }, ['Sipariş ORN-7 bekleniyor', null, 'uyari', null]],
    malzeme: [malzeme({ eksikler: EKSIK, adetlik: 20 }), ['Malzeme 20 adede yetiyor', 'ORN çubuk: 40 kg eksik', 'uyari', 'malzeme']],
    firma: [fason(0), ['Fason firması seçilmedi', null, 'uyari', null]],
    bekleme: [{ is: { ...IS, beklemeBitisi: null } }, ['Bekleme sürüyor', null, 'bilgi', null]],
    baslayabilir: [malzeme({ istasyonda: 12, gelecek: 36 }), ['12 adet istasyonda, işlenmeyi bekliyor', null, 'tamam', null]],
    onceki: [{ oncekiler: ['OP 20 Freze'], nedenler: ['Aparat eksik', 'Önceki adım bitmedi'] }, ['OP 20 Freze bitince başlar', null, 'bilgi', null]],
    diger: [{ nedenler: [] }, ['Bekliyor', null, 'uyari', null]],
  };
  it.each(Object.keys(HALLER) as AdimStatusu[])('%s', (d) => { expect(cumle(d, HALLER[d][0])).toEqual(HALLER[d][1]); });

  it('fasonda gitmeyen adet yazar; "Hepsi döndü" yalnız hepsi gidip döndüyse', () => {
    expect(cumle('fasonda', fason(48))).toEqual(['48 adet firmada', null, 'bilgi', null]);
    expect(cumle('fasonda', fason(20))).toEqual(['20 adet firmada', '28 adet gönderilmedi.', 'bilgi', null]);
    expect(cumle('fasonda', fason(48, 19, 1))).toEqual(['20 adet döndü, 28 adet firmada', null, 'bilgi', null]);
    expect(cumle('fasonda', fason(20, 20))).toEqual(['Giden 20 adet döndü, 28 adet gönderilmedi', null, 'uyari', null]);
    expect(cumle('fasonda', { ...fason(48, 48), kararBekleyen: 3 })).toEqual(['Hepsi döndü, iş açık', '3 parça kalite kararı bekliyor.', 'uyari', 'kalite']);
  });

  it('hazırlıkta duran iş sistemin nedenini yazar; duruş hareketinin nedeni yalnız başlamış iştedir', () => {
    expect(cumle('durdu', { basladi: false, nedenler: ['Hazırlık durdu: Aparat yok', 'Önceki adım bitmedi'], durusNedeni: 'ORN eski duruş' })[0]).toBe('Hazırlık durdu: Aparat yok');
  });

  it('kalan yokken: önceki iş sürüyorsa bitirilebilir denmez, karar bekleyen de yazar; önceki bilinmiyorsa hüküm yok', () => {
    const O = { kalan: 0, oncekiler: ['OP 20 Freze'] };
    expect(cumle('uretimde', O)).toEqual(['Gelen parçaların hepsi işlendi', 'OP 20 Freze sürüyor.', 'bilgi', null]);
    expect(cumle('uretimde', { ...O, kararBekleyen: 3 })).toEqual(['Gelen parçaların hepsi işlendi', '3 parça kalite kararı bekliyor. OP 20 Freze sürüyor.', 'uyari', 'kalite']);
    expect(cumle('uretimde', { kalan: 0, kararBekleyen: 3 })).toEqual(['Kalan parça yok', '3 parça kalite kararı bekliyor.', 'uyari', 'kalite']);
    expect(cumle('uretimde', { kalan: 0, oncekiBelirsiz: true })).toEqual(['Kalan parça yok', null, 'bilgi', null]);
    expect(cumle('uretimde', { kalan: 0 })).toEqual(['Kalan parça yok, bitirilebilir', null, 'tamam', null]);
  });

  it('sıfır ve bilinmeyen adet yazılmaz', () => {
    expect(cumle('duraklatildi', { kalan: 0, durusNedeni: 'Mola' })[0]).toBe('Duraklatıldı: Mola');
    expect(cumle('uretimde', { kalan: null })[0]).toBe('Üretim sürüyor');
    expect(cumle('baslayabilir', malzeme({ istasyonda: 0, gelecek: 48 }))[0]).toBe('Başlayabilir');
    expect(cumle('uretimde', { kalan: 29, birimDk: 5 })[0], 'sayım yokken süre yazılmaz').toBe('29 adet kaldı');
    expect(cumle('uretimde', { kalan: 29, birimDk: 5, sayildi: true, is: { ...IS, planPaylari: [] } })[0], 'bölünmüş işte tek hızdan hesap yok').toBe('29 adet kaldı');
  });

  it('başlamış işte malzeme eksiği cümleye girmez; başlamamışta durdurmaz, önceki iş de yazar', () => {
    const M = malzeme({ eksikler: EKSIK, adetlik: 0 });
    expect(cumle('uretimde', { ...M, kalan: 29 })[0]).toBe('29 adet kaldı');
    expect(cumle('malzeme', { ...M, nedenler: ['Malzeme eksik', 'Önceki adım bitmedi'], oncekiler: ['OP 20 Freze'] })).toEqual(['Malzeme eksik, hiçbir adede yetmiyor', 'ORN çubuk: 40 kg eksik · Önce OP 20 Freze bitecek.', 'uyari', 'malzeme']);
    expect(cumle('program', { ...M, durduran: ['NC program'] })).toEqual(['Başlamaz, eksik: NC program', 'Malzeme de eksik. ORN çubuk: 40 kg eksik', 'hata', 'hazirlik']);
    expect(cumle('baslayabilir', malzeme({ eksikler: [{ ad: 'ORN çubuk', eksik: null }], adetlik: 20 }))[1]).toBe('ORN çubuk: yolda ya da istendi');
  });

  it('önceki işin adı bilinmiyorsa yalnız önceki adımın bitmediği yazar; akışlıda parça verince', () => {
    const N = { nedenler: ['Aparat eksik', 'Önceki adım bitmedi'] };
    const akisli = { is: { ...IS, bagimlilik: 'akisli' as const }, oncekiler: ['OP 20 Freze'] };
    expect(cumle('onceki', N)[0]).toBe('Önceki adım bitmedi');
    expect(cumle('onceki', { ...N, ...akisli })[0]).toBe('OP 20 Freze parça verince başlar');
    expect(cumle('baslayabilir', { ...akisli, ...malzeme({ istasyonda: 12, gelecek: 36 }) })[1]).toBe('Kalan 36 adet OP 20 Freze bitirdikçe gelir.');
  });

  it('fasona gidecek işte yalnız gidebilen "gönderilecek" der', () => {
    const f = fason(0);
    expect(cumle('baslayabilir', f)[0]).toBe('Fasona gönderilecek');
    expect(cumle('onceki', { ...f, nedenler: ['Önceki adım bitmedi'] })[0]).toBe('Önceki adım bitmedi');
    expect(cumle('onceki', { ...f, oncekiler: ['OP 20 Freze'] })[0]).toBe('OP 20 Freze bitince fasona gider');
    expect(cumle('onceki', { is: { ...f.is, bagimlilik: 'akisli' }, oncekiler: ['OP 20 Freze'] })[0]).toBe('OP 20 Freze parça verince fasona gider');
    expect(cumle('cizim', { ...f, durduran: ['Çizim'] })).toEqual(['Gönderilmeden önce tamamlanacak: Çizim', null, 'hata', 'hazirlik']);
    expect(cumle('talep', { ...f, tedarik: 'Talep ORN-3 onay bekliyor' })[0]).toBe('Talep ORN-3 onay bekliyor');
  });

  it('kalite kararı bekleyen dış iş "adet kaldı" demez; bitmemiş alt parça adıyla uyarıdır; geçmiş girişte saat yorumu yoktur', () => {
    expect(cumle('beklemede', { nedenler: ['Kalite kararı bekleniyor (Kalite Merkezi)'] })).toEqual(['Kalite kararı bekleniyor (Kalite Merkezi)', null, 'uyari', 'kalite']);
    expect(cumle('baslayabilir', { eksikAltParcalar: ['K1 ORN-020'] })).toEqual(['Başlayabilir', 'Alt parça bitmedi: K1 ORN-020.', 'uyari', null]);
    expect(cumle('bitti', { is: { ...IS, gecmisGiris: {} as never }, gecikme: { metin: 'Plandan 3 sa geç bitti', gec: true } })[0]).toBe('Geçmiş girişle bitirildi');
  });
});
