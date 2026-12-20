import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  AlternatifListesiCevabi, AlternatifTanimlariCevabi, KartAlternatifleriCevabi, SetOnizlemeCevabi,
} from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { KatalogKarti } from '../tipler.ts';
import { ORNEK_KARTLAR } from '../ornek-veri.ts';
import { YONETICI, json, sunucuKur, yeniEkranAc, type Istek } from '../test-ortak.tsx';
import { anaDigerleri, formEksigi, formNitelikleri, nedenMetni, setFormDegeri, yeniFormDegeri } from './AlternatifFormu.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4629 D2: tek ekran alternatif formu (ORN- örnek veri). Ana kart örnek veri 1: C45, Ø50, boy 1000, durumsuz.
const ADRES = '/malzemeler/alternatifler';
const ANA = ORNEK_KARTLAR.satirlar[0] as unknown as KatalogKarti;
const s = (nitelik: string, ek: Record<string, unknown> = {}) =>
  ({ nitelik, kip: null, degerler: null, alt: null, ust: null, payAlt: null, payUst: null, ...ek }) as KartAlternatifleriCevabi['setler'][number]['nitelikler'][number];
const TANIMLAR: AlternatifTanimlariCevabi = {
  kurallar: [], durumMuadilleri: [], kaliteMuadilleri: [{ kalite: 'C45', muadil: '42CrMo4', tur: 'ust', notu: null, surum: 1 }],
};
const SET: KartAlternatifleriCevabi['setler'][number] = {
  id: 7, ad: 'ORN Kalın çubuk', tur: 'tam', sira: 0, kullanimYerleri: ['talep', 'satin_alma'], notu: 'ORN not', genisOnay: false,
  kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null }, onaylar: [], onaySayisi: 0, ortakKart: null,
  nitelikler: [s('form', { degerler: ['cubuk'] }), s('kalite', { kip: 'birebir' }), s('d', { kip: 'aralik', alt: 50, ust: 56 })],
  uyanSayisi: 2, uyanlar: [], surum: 2, guncelleme: '2026-12-19T18:00:00Z',
};
const KART = (setler: KartAlternatifleriCevabi['setler'] = []): KartAlternatifleriCevabi =>
  ({ siniri: [], esdegerler: [], setler, secili: [], genisEsik: 50, hesap: '2026-12-19T18:00:00Z' });
const LISTE: AlternatifListesiCevabi = {
  alternatifler: [{
    anahtar: 'set-7', setId: 7, ortakKartId: null, ad: SET.ad, tur: 'tam', kullanimYerleri: SET.kullanimYerleri, uyanSayisi: 2, nitelikler: SET.nitelikler,
    malzemeler: [{ no: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk C45 Ø50', aktif: true }],
  }],
};
const onizleme = (uyanSayisi: number): SetOnizlemeCevabi => ({
  uyanSayisi, sartli: false, hesap: '2026-12-19T18:00:00Z',
  uyanlar: uyanSayisi === 0 ? [] : [{ no: 4, kod: 'ORN-HM-0400', ad: 'ORN aday', neden: 'd 52', yeni: false, durum: 'gecer' }],
  yakinlar: [{ no: 5, kod: 'ORN-HM-0500', ad: 'ORN yakın', neden: 'd 40' }],
});
const yollar = (ek: Record<string, (g: unknown) => Response> = {}, uyan = 3) => ({
  'GET /malzeme-alternatifleri': () => json(200, TANIMLAR),
  'GET /malzeme-alternatifleri/liste': () => json(200, LISTE),
  'GET /malzeme-alternatifleri/kart/1': () => json(200, KART([SET])),
  'GET /malzeme-alternatifleri/kart/1/set-onizleme': () => json(200, onizleme(uyan)),
  'POST /malzeme-alternatifleri/setler/kaydet': () => json(200, { id: 8, tur: 'tam', uyanSayisi: uyan }),
  ...ek,
});
const kayitlar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST' && i.yol === '/malzeme-alternatifleri/setler/kaydet');
const onizlemeler = (l: Istek[]) => l.filter((i) => i.yol.includes('/set-onizleme'));

async function ekleAc() {
  fireEvent.click(await screen.findByRole('button', { name: 'Alternatif ekle' }));
  const pencere = await screen.findByRole('dialog', { name: 'Alternatif ekle' });
  fireEvent.click(within(pencere).getByRole('button', { name: 'Malzeme' }));
  fireEvent.click(await screen.findByRole('option', { name: /HM-MET-C45-0001/ }));
  await within(pencere).findByRole('group', { name: 'Kalite' });
  return pencere;
}

describe('Alternatif formu kuralları (4629 D2)', () => {
  test('yeni: kalite ana ve muadil işaretli, çap Aynı, boy Fark etmez; yalnız ana kalite kalırsa "aynı" yazılır', () => {
    const f = yeniFormDegeri(ANA, ['42CrMo4'], []);
    expect(formNitelikleri(ANA, f)).toEqual([s('kalite', { degerler: ['C45', '42CrMo4'] }), s('d', { kip: 'birebir' })]);
    expect(formNitelikleri(ANA, { ...f, kalite: ['C45'] })[0]).toEqual(s('kalite', { kip: 'birebir' }));
  });

  test('var olan set forma dolar ve aynen geri yazılır; formun göstermediği şart korunur, pay kipi korunur', () => {
    const f = setFormDegeri(ANA, SET);
    expect(f.kalite).toEqual(['C45']);
    expect(f.olcu['d']).toEqual({ kip: 'aralik', alt: '50', ust: '56' });
    expect(f.olcu['l']?.kip).toBe('serbest');
    expect(formNitelikleri(ANA, f)).toEqual([s('kalite', { kip: 'birebir' }), s('d', { kip: 'aralik', alt: 50, ust: 56 }), s('form', { degerler: ['cubuk'] })]);
    const pay = setFormDegeri(ANA, { nitelikler: [s('d', { kip: 'pay', payAlt: 0, payUst: 5 })] });
    expect(formNitelikleri(ANA, pay)).toEqual([s('d', { kip: 'pay', payAlt: 0, payUst: 5 })]);
  });

  test('kayıt engeli: hepsi Fark etmez, ters aralık, eksi değer, boş aralık, yer yok', () => {
    const f = yeniFormDegeri(ANA, [], []);
    const serbest = { ...f, kalite: [], olcu: { d: { kip: 'serbest' as const, alt: '', ust: '' }, l: { kip: 'serbest' as const, alt: '', ust: '' } } };
    expect(formEksigi(ANA, serbest, ['talep'])?.ileti).toMatch(/Fark etmez/);
    const aralik = (alt: string, ust: string) => ({ ...f, olcu: { ...f.olcu, d: { kip: 'aralik' as const, alt, ust } } });
    expect(formEksigi(ANA, aralik('60', '50', ), ['talep'])).toEqual({ ileti: 'Çap: en az, en çoktan büyük olamaz.', olcu: 'd' });
    expect(formEksigi(ANA, aralik('-1', '50'), ['talep'])?.olcu).toBe('d');
    expect(formEksigi(ANA, aralik('', ''), ['talep'])?.olcu).toBe('d');
    expect(formEksigi(ANA, aralik('48', '52'), [])?.ileti).toMatch(/Nerede/);
    expect(formEksigi(ANA, aralik('48', '52'), ['talep'])).toBeNull();
  });

  test('diğer şartlar: ana kartta değeri olan standart ve tolerans Aynı ya da Fark etmez; Aynı birebir yazılır, değerli eski satır korunur, Aynı seçilirse yerini bırakır', () => {
    const ana = { ...ANA, kayit: { ...ANA.kayit, stds: ['EN 10083-2'], tol: 'h9' } } as unknown as KatalogKarti;
    expect(anaDigerleri(ana)).toEqual([['standart', 'EN 10083-2'], ['tolerans', 'h9']]);
    const f = setFormDegeri(ana, { nitelikler: [s('standart', { kip: 'birebir' }), s('tolerans', { degerler: ['h9', 'h10'] })] });
    expect(f.diger).toEqual({ standart: true });
    expect(f.korunan).toEqual([s('tolerans', { degerler: ['h9', 'h10'] })]);
    expect(formNitelikleri(ana, { ...f, olcu: {} })).toEqual([s('standart', { kip: 'birebir' }), s('tolerans', { degerler: ['h9', 'h10'] })]);
    expect(formNitelikleri(ana, { ...f, olcu: {}, diger: { standart: false, tolerans: true } })).toEqual([s('tolerans', { kip: 'birebir' })]);
  });

  test('uymayan nedeni okunur yazılır', () => {
    expect(nedenMetni('d 40 · kalite S235')).toBe('Çap 40 · kalite S235');
  });
});

describe('Alternatif formu ekranı (4629 D2)', () => {
  test('ekle: çap Aralık yazılır, uyan kartlar yeniden sorulur, Kaydet doğru gövdeyle gider', async () => {
    const istekler = sunucuKur(YONETICI, yollar());
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    expect(within(p).getByText('Ana kart: 50 mm')).toBeTruthy();
    expect(await within(p).findByText(/uymayan: Çap 40/)).toBeTruthy();
    const once = onizlemeler(istekler).length;
    fireEvent.click(within(within(p).getByRole('group', { name: 'Çap kabulü' })).getByRole('button', { name: 'Aralık' }));
    fireEvent.change(within(p).getByLabelText('En az (mm)'), { target: { value: '48' } });
    fireEvent.change(within(p).getByLabelText('En çok (mm)'), { target: { value: '52' } });
    await waitFor(() => expect(onizlemeler(istekler).length).toBeGreaterThan(once));
    expect(await within(p).findByText('3 kart uyuyor')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitlar(istekler)).toHaveLength(1));
    const g = kayitlar(istekler)[0]!.govde as Record<string, unknown>;
    expect(g).toMatchObject({ anaNo: 1, tur: 'tam', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], genisOnay: false });
    expect(g['id']).toBeUndefined();
    expect(g['nitelikler']).toEqual([s('kalite', { degerler: ['C45', '42CrMo4'] }), s('d', { kip: 'aralik', alt: 48, ust: 52 })]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('hepsi Fark etmez ve ters aralıkta Kaydet kapalı, neden yazılı', async () => {
    sunucuKur(YONETICI, yollar());
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    const kaydet = within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    const cap = within(p).getByRole('group', { name: 'Çap kabulü' });
    fireEvent.click(within(cap).getByRole('button', { name: 'Aralık' }));
    fireEvent.change(within(p).getByLabelText('En az (mm)'), { target: { value: '60' } });
    expect(within(p).getAllByText('Çap: en az, en çoktan büyük olamaz.').length).toBeGreaterThan(0);
    expect(within(p).getByText('Ölçü düzelince uyan kartlar yeniden hesaplanır.')).toBeTruthy();
    expect(within(within(p).getByRole('region', { name: 'Uyan kartlar' })).queryByText('ORN-HM-0400')).toBeNull();
    // Başlıkta yalnız bölüm numarası 3 kalır; eski uyan sayısı (3) rozeti görünmez.
    expect(within(within(p).getByRole('region', { name: 'Uyan kartlar' }).querySelector('h4')!).getAllByText('3')).toHaveLength(1);
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(within(cap).getByRole('button', { name: 'Fark etmez' }));
    const kalite = within(p).getByRole('group', { name: 'Kalite' });
    fireEvent.click(within(kalite).getByRole('button', { name: /C45/ }));
    fireEvent.click(within(kalite).getByRole('button', { name: /42CrMo4/ }));
    expect(within(p).getByText(/Her şey Fark etmez seçili/)).toBeTruthy();
    expect(kaydet.disabled).toBe(true);
  });

  test('kalite çipleri ana kartın aile ve sınıfından gelir; hepsi Aynı kalınca uyarı görünür', async () => {
    const baska = { ...ANA, kimlik: 'mornek8', no: 8, kayit: { ...ANA.kayit, cls: 'yapi', grade: 'S235', com: { ...ANA.kayit.com, kod: 'ORN-HM-0008' } } };
    const ayni = { ...ANA, kimlik: 'mornek9', no: 9, kayit: { ...ANA.kayit, grade: '42CrMo4', com: { ...ANA.kayit.com, kod: 'ORN-HM-0009' } } };
    const kartlar = { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, baska, ayni] };
    sunucuKur(YONETICI, { ...yollar(), 'GET /malzeme-katalogu-kartlari': () => json(200, kartlar),
      'GET /malzeme-alternatifleri': () => json(200, { ...TANIMLAR, kaliteMuadilleri: [] }) });
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    const kalite = within(p).getByRole('group', { name: 'Kalite' });
    expect(within(kalite).getAllByRole('button').map((b) => b.textContent)).toEqual(['C45ana', '42CrMo4']);
    expect(within(p).getByText('Bütün şartlar Aynı')).toBeTruthy();
    fireEvent.click(within(kalite).getByRole('button', { name: /42CrMo4/ }));
    expect(within(p).queryByText('Bütün şartlar Aynı')).toBeNull();
  });

  test('4629 D4: başka malzeme seçilince tek istekte ortak kart olarak bağlanacak malzemelerle kaydedilir; müşteri onayı şartı engeller', async () => {
    const komsu = { ...ANA, kimlik: 'mornek7', no: 7, surum: 3, kayit: { ...ANA.kayit, com: { ...ANA.kayit.com, kod: 'ORN-HM-0007', ad: 'ORN çubuk Ø55' } } };
    const kartlar = { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, komsu] };
    const istekler = sunucuKur(YONETICI, { ...yollar(), 'GET /malzeme-katalogu-kartlari': () => json(200, kartlar),
      'POST /malzeme-alternatifleri/ortak-kartlar/kaydet': () => json(200, { id: 3, bagli: [{ setId: 9, anaNo: 1, kod: null, ad: null, uyanSayisi: 1, tur: 'tam' }, { setId: 10, anaNo: 7, kod: null, ad: null, uyanSayisi: 0, tur: 'tam' }] }) });
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    fireEvent.click([...p.querySelectorAll('summary')].find((x) => x.textContent?.startsWith('Başka malzemelere de'))!);
    expect(within(p).getByLabelText('Malzeme ara').getAttribute('placeholder')).toBe('Kod ya da ad');
    expect(within(p).queryByText(/\(ana kart için\)/)).toBeNull();
    fireEvent.click(within(within(p).getByRole('group', { name: 'Başka malzemeler' })).getByLabelText(/ORN-HM-0007/));
    expect(await within(p).findByText(/(kart uyuyor|Uyan kart yok) \(ana kart için\)$/)).toBeTruthy();
    fireEvent.click([...p.querySelectorAll('summary')].find((x) => x.textContent?.startsWith('Koşullar'))!);
    fireEvent.click(within(p).getByLabelText('Müşteri onayı gerekir'));
    expect(within(p).getByText(/müşteri onayı şartı yok/)).toBeTruthy();
    const dugme = within(p).getByRole('button', { name: '2 malzemeye kaydet' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(within(p).getByLabelText('Müşteri onayı gerekir'));
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/kaydet')).toHaveLength(1));
    expect(kayitlar(istekler)).toHaveLength(0);
    const g = istekler.find((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/kaydet')!.govde as Record<string, unknown>;
    expect(g['hedefler']).toEqual([{ no: 1, surum: 4 }, { no: 7, surum: 3 }]);
    expect(g['id']).toBeUndefined();
    expect(g['nitelikler']).toEqual([s('kalite', { degerler: ['C45', '42CrMo4'] }), s('d', { kip: 'birebir' })]);
  });

  test('uyan kart yoksa uyarı görünür ama kayıt olur', async () => {
    const istekler = sunucuKur(YONETICI, yollar({}, 0));
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    expect(await within(p).findByText(/şimdilik bu tanıma uyan kart yok/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitlar(istekler)).toHaveLength(1));
  });

  test('eşikten geniş tanımda "geniş olduğunu biliyorum" işaretlenmeden Kaydet gitmez', async () => {
    const istekler = sunucuKur(YONETICI, yollar({}, 60));
    yeniEkranAc(ADRES);
    const p = await ekleAc();
    const kaydet = within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    const onay = await within(p).findByRole('checkbox', { name: 'Bu kadar geniş olduğunu biliyorum' });
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(onay);
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => expect(kayitlar(istekler)).toHaveLength(1));
    expect(kayitlar(istekler)[0]!.govde).toMatchObject({ genisOnay: true });
  });

  test('düzenleme: satır formu dolu açar; başkası değiştirdiyse "Kaydı yenile" yeni sürümü okur', async () => {
    let surum = 2;
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, KART([{ ...SET, surum, ...(surum > 2 ? { nitelikler: [s('d', { kip: 'aralik', alt: 50, ust: 60 })] } : {}) }])),
      'POST /malzeme-alternatifleri/setler/kaydet': () => json(409, { kod: 'SURUM_CATISMASI', mesaj: 'Kayıt başkası tarafından değiştirildi.' }),
    }));
    yeniEkranAc(ADRES);
    fireEvent.click(await screen.findByText('HM-MET-C45-0001'));
    const p = await screen.findByRole('dialog', { name: 'Alternatifi değiştir' });
    expect(((await within(p).findByLabelText('En çok (mm)')) as HTMLInputElement).value).toBe('56');
    expect(within(p).queryByRole('button', { name: 'Malzeme' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitlar(istekler)).toHaveLength(1));
    expect(kayitlar(istekler)[0]!.govde).toMatchObject({ id: 7, surum: 2, notu: 'ORN not', ad: 'ORN Kalın çubuk' });
    surum = 3;
    fireEvent.click(await within(p).findByRole('button', { name: 'Kaydı yenile' }));
    await waitFor(() => expect((within(p).getByLabelText('En çok (mm)') as HTMLInputElement).value).toBe('60'));
    expect(within(p).queryByRole('button', { name: 'Kaydı yenile' })).toBeNull();
  });
});
