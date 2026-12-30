import { describe, expect, it } from 'vitest';
import { fasonSatiriHatalari } from './fason-satiri.ts';
import { BOS_TASLAK, taslakHatalari, type GirisTaslagi } from './uretim-akisi-giris.ts';
import { hurdaVar, uretimEkleOzeti, type UretimEkleOzetBilgisi } from './uretim-ekle-ozeti.ts';

const SIMDI = new Date(2026, 11, 6, 15, 0);
const DOLU: GirisTaslagi = { ...BOS_TASLAK, emir: '7', adim: '31', ureten: '2', saglam: '4' };
const bilgi = (d: Partial<GirisTaslagi>, ek: Partial<UretimEkleOzetBilgisi> = {}): UretimEkleOzetBilgisi => {
  const t = { ...DOLU, ...d };
  return {
    d: t, hatalar: ek.tur === 'fason' ? fasonSatiriHatalari(t, { gonderilebilir: 9, gonderilen: 0, donen: 0 }) : taslakHatalari(t, SIMDI), tur: 'uretim', liste: 'hazir', emirNo: t.emir === '' ? null : 'ORN-UE-7',
    adimlar: [{ deger: '31', baslik: 'OP 30 ORN Taşlama' }, { deger: '32', baslik: 'OP 40 ORN Çapak' }], uretenler: [{ deger: '2', baslik: 'ORN Operatör' }, { deger: '3', baslik: 'ORN İki' }],
    makineler: [{ deger: '4', baslik: 'ORN-M1' }], nedenler: [{ deger: '5', baslik: 'ORN Ölçü' }], atananMakine: '4', kalan: 32, gidisYazildi: false, fasonGidis: true, ekSatirlar: [], kapaliNedeni: null, simdi: SIMDI, ...ek,
  };
};
const satir = (x: UretimEkleOzetBilgisi, ad: string) => uretimEkleOzeti(x).satirlar.find((s) => s.ad === ad);
const eksikler = (x: UretimEkleOzetBilgisi) => uretimEkleOzeti(x).satirlar.filter((s) => s.zorunlu === true && s.deger === null).map((s) => s.ad);

describe('"Üretim ekle" özeti (5502)', () => {
  it('yalnız boş zorunlu alan eksiktir; sağlam ya da hurdadan biri yeter, ikisi boş ya da 0 tek eksiktir', () => {
    expect(eksikler(bilgi({ ...BOS_TASLAK }))).toEqual(['Emir', 'Operasyon', 'Adet', 'Üreten']);
    expect(eksikler(bilgi({}))).toEqual([]);
    expect(eksikler(bilgi({ saglam: '', hurda: '2', neden: '5' }))).toEqual([]);
    for (const [saglam, hurda] of [['', ''], ['0', '0'], ['0', '']] as const) expect(eksikler(bilgi({ saglam, hurda })), `${saglam}/${hurda}`).toEqual(['Adet']);
  });
  it('hurda nedeni hurdayla gelir ve gider; okunamayan hurdada sorulmaz', () => {
    expect(eksikler(bilgi({ hurda: '5' }))).toEqual(['Hurda nedeni']);
    for (const hurda of ['0', '', 'abc', '1e3', '-2']) expect(satir(bilgi({ hurda }), 'Hurda nedeni'), hurda).toBeUndefined();
    expect([hurdaVar('5'), hurdaVar(' 5 '), hurdaVar('1e3')]).toEqual([true, true, false]);
  });
  it('yazılmış ama hatalı alan eksik sayılmaz, tik almaz', () => {
    const x = bilgi({ saglam: 'abc', baslangic: '08.12.2026' });
    expect(eksikler(x)).toEqual([]);
    expect(satir(x, 'Sağlam')).toMatchObject({ deger: 'abc', varsayilan: 'hatalı' });
    expect(satir(x, 'Başlangıç')).toMatchObject({ varsayilan: 'hatalı' });
  });
  it('eksik varsa gönderimi durduran bir hata da vardır', () => {
    for (const emir of ['', '7']) for (const saglam of ['', '0', '4', 'abc']) for (const hurda of ['', '0', '3', 'abc']) for (const ureten of ['', '2']) for (const tur of ['uretim', 'fason'] as const) {
      const x = bilgi({ emir: tur === 'fason' ? '7' : emir, saglam, hurda, ureten }, { tur });
      if (eksikler(x).length > 0) expect(Object.keys(x.hatalar).length, JSON.stringify(x.d)).toBeGreaterThan(0);
    }
  });
  it('seçenekler okunmadan ad uydurulmaz; listeden düşen kayıt söylenir', () => {
    for (const [liste, deger] of [['okunuyor', 'okunuyor'], ['okunamadi', 'okunamadı']] as const) {
      expect(satir(bilgi({}, { liste, emirNo: null, adimlar: [] }), 'Emir'), liste).toMatchObject({ deger });
      expect(satir(bilgi({}, { liste, emirNo: null, adimlar: [] }), 'Operasyon')?.varsayilan, liste).toBeTruthy();
    }
    expect(satir(bilgi({}, { emirNo: null, adimlar: [] }), 'Emir')).toMatchObject({ deger: 'listede yok', varsayilan: 'yeniden seçin' });
    expect(satir(bilgi({ adim: '99' }), 'Operasyon')).toMatchObject({ deger: 'listede yok', varsayilan: 'yeniden seçin' });
  });
  it('kendiliğinden gelen seçim kişinin seçimi gibi görünmez; atanmış makine yoksa makine adı yazılmaz', () => {
    expect(satir(bilgi({}, { adimlar: [{ deger: '31', baslik: 'OP 30' }] }), 'Operasyon')?.varsayilan).toBe('tek operasyon');
    expect(satir(bilgi({}, { uretenler: [{ deger: '2', baslik: 'ORN Operatör' }] }), 'Üreten')?.varsayilan).toBe('tek uygun kişi');
    expect(satir(bilgi({}), 'Üreten')?.varsayilan).toBeUndefined();
    expect(satir(bilgi({}), 'Makine')).toMatchObject({ deger: 'ORN-M1', varsayilan: 'operasyonun makinesi' });
    expect(satir(bilgi({ makine: '4' }), 'Makine')?.varsayilan).toBeUndefined();
    const yok = satir(bilgi({}, { atananMakine: '' }), 'Makine');
    expect([yok?.deger, yok?.varsayilan, yok?.zorunlu]).toEqual([null, undefined, undefined]);
  });
  it('zaman: boş, yalnız tarih, bugün saatli ve yalnız bitiş ayrı söylenir; saat uydurulmaz', () => {
    expect(satir(bilgi({}), 'Zaman')).toMatchObject({ deger: 'kayıt anı', varsayilan: 'yazılmadı' });
    expect(satir(bilgi({ baslangic: '05.12.2026' }), 'Başlangıç')?.deger).toBe('05.12.2026, saatsiz');
    expect(satir(bilgi({ baslangic: '06.12.2026 08:30' }), 'Başlangıç')?.deger).toBe('bugün 08:30');
    const x = bilgi({ bitis: '05.12.2026 09:00' });
    expect([satir(x, 'Başlangıç')?.deger, satir(x, 'Bitiş')?.deger, satir(x, 'Zaman')]).toEqual(['yazılmadı', '05.12.2026 09:00', undefined]);
  });
  it('fason: hiç adet yoksa tek eksik, açık kutuya götürür; yazılmış gidiş yeniden gidecek gibi görünmez; üretim alanları sayılmaz', () => {
    const bos = { saglam: '', ureten: '' };
    expect(eksikler(bilgi(bos, { tur: 'fason' }))).toEqual(['Adet']);
    expect(satir(bilgi(bos, { tur: 'fason' }), 'Adet')?.git).toBe('giden');
    expect(satir(bilgi(bos, { tur: 'fason', fasonGidis: false }), 'Adet')?.git).toBe('saglam');
    const x = bilgi({ giden: '7', saglam: '7', hurda: '1', neden: '' }, { tur: 'fason', gidisYazildi: true, kalan: null });
    expect(satir(x, 'Giden')?.varsayilan).toBe('gidiş yazıldı');
    expect([uretimEkleOzeti(x).sonuc, uretimEkleOzeti(x).not]).toEqual(['7 giden, 7 dönen, 1 hasarlı', 'Gidiş yazıldı; yalnız dönüş gidecek.']);
    for (const ad of ['Üreten', 'Makine', 'Zaman', 'Hurda nedeni']) expect(satir(x, ad), ad).toBeUndefined();
  });
  it('kaydetme kapalıysa nedeni, değilse kalan yazar; sayılmayan operasyonda adet eksik değildir', () => {
    expect(uretimEkleOzeti(bilgi({})).not).toBe('Kalan 32');
    expect(uretimEkleOzeti(bilgi({}, { kapaliNedeni: 'Onay bekliyor.' })).not).toBe('Onay bekliyor.');
    expect(eksikler(bilgi({ saglam: '' }, { tur: 'sayilmaz' }))).toEqual([]);
  });
});
