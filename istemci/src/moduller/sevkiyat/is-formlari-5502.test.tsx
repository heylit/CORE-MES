import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import type { FirmaAramaCevabi, Is, Nokta } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { kutuMetni, sayiHatasi } from './form-sayi.ts';
import { IsFormu, isinGovdesi, sabitAracUyarisi } from './IsFormu.tsx';
import { GUN_PLANI } from './test-verisi.ts';
import { YeniIsFormu } from './YeniIsFormu.tsx';

// 5502 D21a: Yeni iş ve iş düzenleme formları ortak özetli düzende.
interface Yazma { yol: string; kimlik: string | null; govde: Record<string, unknown> }
type Cevap = (y: Yazma, sira: number) => [number, unknown];
const BUGUN = '2099-01-05';
const FIRMA = { id: 9, ad: 'Örnek Firma B', kod: null, tur: 'musteri', fason: false, adres: null, ilce: null, il: null, noktaId: 3 } satisfies FirmaAramaCevabi['firmalar'][number];
const YAZILMIS: [number, unknown] = [400, { kod: 'GECERSIZ', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' }];

let yazmalar: Yazma[] = [];
function sunucu(cevap: Cevap = (_y, n) => [200, { kalemIdleri: [n], is: GUN_PLANI.isler[0] }]) {
  yazmalar = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    if (ayar?.method !== 'POST') return new Response(JSON.stringify(adres.includes('/firmalar') ? { firmalar: [FIRMA] } : { kullanici: null }), { status: 200 });
    const y = { yol: adres.replace('/api', ''), kimlik: new Headers(ayar.headers).get('istek-kimligi'), govde: JSON.parse(String(ayar.body)) as Record<string, unknown> };
    yazmalar.push(y);
    const [durum, govde] = cevap(y, yazmalar.length);
    return new Response(JSON.stringify(govde), { status: durum });
  }));
}
const ciz = (e: ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{e}</BildirimSaglayici></QueryClientProvider>);
const yaz = (alan: RegExp, value: string) => { fireEvent.change(screen.getByLabelText(alan), { target: { value } }); };
const bas = (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); };
const ozet = () => screen.getByRole('complementary', { name: 'Özet' });
const satir = (ad: string) => within(ozet()).getAllByRole('listitem').find((x) => x.querySelector('span')?.textContent === ad)?.querySelector('b')?.textContent;
const kapatmaSorusu = () => screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sayı kutuları', () => {
  it('iki anlamlı nokta, harf, eksi, sıfır ve sınır durur; boş kutu hata değildir', () => {
    const kg = { ornek: '40', enCok: 100_000 };
    expect(sayiHatasi('1.250', kg)).toBe('Nokta belirsiz: 1250 ya da 1,25 yazın.');
    expect(['12a', '5,', '2 5', '0', '-5', '100001'].map((x) => sayiHatasi(x, kg) !== undefined)).toEqual([true, true, true, true, true, true]);
    expect(['', '1250', '1 250', '1,25', '1.234,5', '100000'].map((x) => sayiHatasi(x, kg))).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(sayiHatasi('0', { ...kg, sifir: true })).toBeUndefined();
    expect(sayiHatasi('1,5', { ...kg, tam: true })).toBe('Tam sayı yazın.');
    expect([sayiHatasi('0,00001', { ...kg, ondalik: 4 }), sayiHatasi('0,0001', { ...kg, ondalik: 4 })]).toEqual(['Virgülden sonra en çok 4 basamak yazın.', undefined]);
  });
  it('kayıtlı ağırlık kutuya binlik noktasız gelir ve değişmeden geri gider', () => {
    expect([kutuMetni('1250.00'), kutuMetni('1250.50'), kutuMetni('1250.125'), kutuMetni(null)]).toEqual(['1250', '1250,5', '1250,125', '']);
    const is = { ...GUN_PLANI.isler[0], agirlikKilogram: '1250.50' } as Is;
    expect(isinGovdesi(is).agirlikKilogram).toBe(1250.5);
  });
  it('sabit araç uyarısı virgüllü ağırlığı da okur', () => {
    const arac = GUN_PLANI.araclar.find((a) => a.kapasiteKilogram === '1500.00')!;
    expect(sabitAracUyarisi({ sabitAracId: String(arac.id), agirlikKilogram: '1600,5', paletSayisi: '' }, [arac])).toContain('kapasitesini aşıyor (1.500 kg)');
  });
});

describe('Yeni iş formu', () => {
  const acildi = vi.fn(), kapat = vi.fn();
  const ac = () => { acildi.mockClear(); kapat.mockClear(); ciz(<YeniIsFormu bugun={BUGUN} yerIsaretler aracSecer kapat={kapat} acildi={acildi} />); };
  const adresli = (ne = 'ORN lama') => { bas('Kayıtlı değil, adres yazacağım'); yaz(/yer ya da adres/, 'ORN Sanayi 12'); yaz(/^Ne \*/, ne); };
  const gonderilen = () => yazmalar.map((y) => y.govde);

  it('eksikler birlikte alanında yazar, istek gitmez; özet eksiği ve sonucu gösterir', () => {
    sunucu(); ac();
    expect(within(ozet()).getByRole('status').textContent).toContain('Malzeme alma, 05.01.2099');
    expect([satir('Nereden'), satir('Ne')]).toEqual(['eksik', 'eksik']);
    bas('Kaydet ve araç seç (2 eksik)');
    expect(screen.getByText('Listeden firma seçin.')).toBeTruthy();
    expect(screen.getByText('Ne taşınacağını yazın.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
  });

  it('iki anlamlı miktar ve ağırlık durur; yazıyla karışık miktar açıklamaya girer', async () => {
    sunucu(); ac(); adresli();
    yaz(/^Miktar/, '1.000'); yaz(/^Ağırlık/, '1.250');
    expect([satir('Miktar'), satir('Ağırlık')]).toEqual(['eksik', 'eksik']);
    bas(/^Kaydet ve yerini işaretle/);
    expect(screen.getByText('Nokta belirsiz: 1000 ya da 1 yazın.')).toBeTruthy();
    expect(screen.getByText('Nokta belirsiz: 1250 ya da 1,25 yazın.')).toBeTruthy();
    for (const m of ['0', '-5', '5,']) { yaz(/^Miktar/, m); expect(satir('Miktar'), m).toBe('eksik'); }
    yaz(/^Miktar/, '3 4'); yaz(/^Ağırlık/, '1250');
    bas('Kaydet ve yerini işaretle');
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]).toMatchObject({ adet: null, kilogram: 1250, aciklama: 'ORN lama · 3 4' });
  });

  it.each([['kırk', '1.000'], ['40', '3'], ['40', '2 boy']])('gizlenen ağırlık (%s) ve miktar (%s) kaydı durdurmaz, gitmez', async (kg, miktar) => {
    sunucu(); ac(); adresli('ORN sözleşme');
    yaz(/^Ağırlık/, kg); yaz(/^Miktar/, miktar);
    bas('Evrak');
    bas('Kaydet ve yerini işaretle');
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]).toMatchObject({ kilogram: null, adet: null, aciklama: 'ORN sözleşme' });
  });

  it('dönüş günü boşsa ve iş günü ileri alınınca durur; tür İade olunca dönüş gitmez', async () => {
    sunucu(); ac(); bas('Tamir'); adresli();
    fireEvent.click(screen.getByLabelText('Dönüşlü (geri gelecek)'));
    bas(/^Kaydet ve yerini işaretle/);
    expect(screen.getByText('Dönüş gününü seçin.')).toBeTruthy();
    yaz(/^Dönüş günü/, '2099-01-08'); yaz(/^Gün/, '2099-01-09');
    bas(/^Kaydet ve yerini işaretle/);
    expect(screen.getByText('Dönüş günü iş gününden önce olamaz.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    bas('İade');
    bas('Kaydet ve yerini işaretle');
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]).toMatchObject({ tur: 'iade', donusTarihi: null });
  });

  it('cevap gelmezse söyler; aynısı aynı kimlikle gider ve listeye girer; sonraki malzeme yeni kimlik alır', async () => {
    sunucu((_y, n) => (n <= 3 ? [500, { kod: 'SUNUCU', mesaj: 'x' }] : [200, { kalemIdleri: [n] }]));
    ac(); adresli();
    bas('Kaydet, bir malzeme daha');
    expect(await screen.findByText(/^Cevap gelmedi; iş yazılmış olabilir/, undefined, { timeout: 6000 })).toBeTruthy();
    bas('Kaydet, bir malzeme daha');
    await screen.findByRole('button', { name: 'Kaydedilen 1 işle devam et' });
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
    yaz(/^Ne \*/, 'ORN lama');
    bas('Kaydet ve yerini işaretle');
    await waitFor(() => { expect(acildi).toHaveBeenCalledWith([4, 5]); });
    expect(yazmalar[4]!.kimlik).not.toBe(yazmalar[3]!.kimlik);
  });

  it('cevap gelmeden değiştirilen iş ikinci iş açmaz, nedeni yazar', async () => {
    sunucu((_y, n) => (n <= 3 ? [500, { kod: 'SUNUCU', mesaj: 'x' }] : YAZILMIS));
    ac(); adresli();
    bas('Kaydet ve yerini işaretle');
    await screen.findByText(/^Cevap gelmedi/, undefined, { timeout: 6000 });
    yaz(/^Ne \*/, 'ORN kare');
    bas('Kaydet ve yerini işaretle');
    expect(await screen.findByText(/ilk deneme yazılmış; yeni iş açılmadı/)).toBeTruthy();
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
    expect(acildi).not.toHaveBeenCalled();
  });

  it('100.000 kg geçer, üstü durur; miktar en çok dört ondalıktır', async () => {
    sunucu(); ac(); adresli();
    yaz(/^Ağırlık/, '100001'); yaz(/^Miktar/, '1,23456');
    bas('Kaydet ve yerini işaretle (2 eksik)');
    expect(screen.getByText('En çok 100.000 yazılır.')).toBeTruthy();
    expect(screen.getByText('Virgülden sonra en çok 4 basamak yazın.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    yaz(/^Ağırlık/, '100000'); yaz(/^Miktar/, '1,2345');
    bas('Kaydet ve yerini işaretle');
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]).toMatchObject({ kilogram: 100000, adet: '1.2345' });
  });

  it('iki ayrı düğmeye art arda basış tek kayıttır ve ilk düğmenin işini yapar', async () => {
    sunucu(); ac(); adresli();
    bas('Kaydet, bir malzeme daha');
    bas('Kaydet ve yerini işaretle');
    await screen.findByRole('button', { name: 'Kaydedilen 1 işle devam et' });
    expect(yazmalar).toHaveLength(1);
    expect(acildi).not.toHaveBeenCalled();
  });

  it('Enter kaydetmez, Ctrl+Enter birincil düğmedir', async () => {
    sunucu(); ac(); adresli();
    fireEvent.keyDown(screen.getByLabelText(/^Ne \*/), { key: 'Enter' });
    expect(yazmalar).toHaveLength(0);
    fireEvent.keyDown(screen.getByLabelText(/^Ne \*/), { key: 'Enter', ctrlKey: true });
    await waitFor(() => { expect(acildi).toHaveBeenCalledWith([1]); });
  });

  it('dokunulmamış form sormadan kapanır; seçim ve yazı sorulur, kaydedilenden sonra yalnız yeni yazılan sorulur', async () => {
    sunucu(); ac();
    bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    cleanup(); ac();
    bas('Tamir'); bas('Vazgeç');
    expect(kapatmaSorusu()).toBeTruthy();
    expect(kapat).not.toHaveBeenCalled();
    fireEvent.click(within(kapatmaSorusu()!).getByRole('button', { name: 'Vazgeç' }));
    bas('Malzeme alma'); adresli();
    bas('Kaydet, bir malzeme daha');
    const devam = await screen.findByRole('button', { name: 'Kaydedilen 1 işle devam et' });
    yaz(/^Ne \*/, 'ORN kare');
    fireEvent.click(devam);
    expect(kapatmaSorusu()?.textContent).toContain('Daha önce kaydettikleriniz durur.');
    expect(acildi).not.toHaveBeenCalled();
    fireEvent.click(within(kapatmaSorusu()!).getByRole('button', { name: 'Vazgeç' }));
    yaz(/^Ne \*/, '');
    fireEvent.click(devam);
    expect(acildi).toHaveBeenCalledWith([1]);
  });
});

describe('İş formu', () => {
  const kapat = vi.fn();
  const is = (ek: Partial<Is> = {}) => ({ ...GUN_PLANI.isler[0], ...ek }) as Is;
  const ac = (i: Is | null, noktalar: readonly Nokta[] = GUN_PLANI.noktalar) => { kapat.mockClear(); ciz(<IsFormu is={i} tarih={BUGUN} noktalar={noktalar} araclar={GUN_PLANI.araclar} kapat={kapat} />); };

  it('değişmeden kaydedilen işin gövdesi aynıdır ve kapatırken sorulmaz', async () => {
    const i = is({ agirlikKilogram: '1250.00' });
    sunucu(); ac(i);
    expect(screen.getByLabelText<HTMLInputElement>(/^Ağırlık/).value).toBe('1250');
    expect([satir('Ağırlık'), satir('Teslim')]).toEqual(['1.250 kg', 'Örnek Müşteri A']);
    bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toEqual({ ...isinGovdesi(i), surum: 1 });
  });

  it('okunamayan ağırlık "bilinmiyor" diye gitmez; boş ve sıfır ağırlık bilinmiyor, sıfır palet bilinen sayıdır', () => {
    sunucu(); ac(is());
    yaz(/^Ağırlık/, '12a'); yaz(/^Palet/, '1,5');
    bas('Kaydet (2 eksik)');
    expect(screen.getByText('Sayı yazın, ör. 40 ya da 40,5.')).toBeTruthy();
    expect(screen.getByText('Tam sayı yazın.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    yaz(/^Ağırlık/, '0'); yaz(/^Palet/, '0');
    expect([satir('Ağırlık'), satir('Palet')]).toEqual(['bilinmiyor', '0 palet']);
    yaz(/^Ağırlık/, ''); yaz(/^Palet/, '');
    expect([satir('Ağırlık'), satir('Palet')]).toEqual(['bilinmiyor', 'bilinmiyor']);
  });

  it('kullanılmayan nokta adıyla görünür ve iş onunla kaydedilmez', () => {
    sunucu(); ac(is(), GUN_PLANI.noktalar.map((n) => (n.id === 2 ? { ...n, aktif: false } : n)));
    const kutu = screen.getByLabelText<HTMLSelectElement>(/^Teslim noktası/);
    expect(kutu.selectedOptions[0]!.text).toBe('Kullanılmıyor: Örnek Müşteri A');
    bas('Kaydet (1 eksik)');
    expect(screen.getByText('Bu nokta artık kullanılmıyor; başka nokta seçin.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
  });

  it('tür değişince öteki noktanın yeri ve saati gitmez, özette de kalmaz', async () => {
    sunucu(); ac(is({ tur: 'aktarma', alisNoktasiId: 3, alisEnErken: '08:00' }));
    expect(satir('Alış')).toBe('Örnek Fason B');
    fireEvent.change(screen.getByLabelText(/^İş türü/), { target: { value: 'teslimat' } });
    expect(satir('Alış')).toBeUndefined();
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ tur: 'teslimat', alisNoktasiId: null, alisEnErken: null, birakisNoktasiId: 2 });
  });

  it('"Havuza ekle"den sonra form boş ve gün korunmuş kalır, sormadan kapanır; ikinci iş yeni kimlik alır', async () => {
    sunucu(); ac(null);
    const doldur = () => { fireEvent.change(screen.getByLabelText(/^Teslim noktası/), { target: { value: '2' } }); };
    doldur(); yaz(/^İstenen gün/, '2099-01-07'); yaz(/^Ağırlık/, '40,5');
    bas('Havuza ekle');
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>(/^Ağırlık/).value).toBe(''); });
    expect(screen.getByLabelText<HTMLInputElement>(/^İstenen gün/).value).toBe('2099-01-07');
    bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    doldur(); bas('Havuza ekle');
    await waitFor(() => { expect(yazmalar).toHaveLength(2); });
    expect(yazmalar[0]!.kimlik).not.toBe(yazmalar[1]!.kimlik);
  });

  it('"Havuza ekle" cevapsız kalıp değiştirilince ikinci iş açılmaz, nedeni yazar', async () => {
    let ilk: string | null = null;
    sunucu((y) => { if (ilk === null) ilk = y.kimlik; return y.govde['belgeNo'] === 'ORN-2' && y.kimlik === ilk ? YAZILMIS : [503, { kod: 'SUNUCU', mesaj: 'Yok' }]; });
    ac(null);
    yaz(/^Teslim noktası/, String(GUN_PLANI.noktalar.find((n) => n.aktif && n.tur !== 'fabrika')!.id)); yaz(/^Belge no/, 'ORN-1');
    bas('Havuza ekle');
    expect(await screen.findByText(/^Cevap gelmedi; iş yazılmış olabilir/, undefined, { timeout: 20_000 })).toBeTruthy();
    yaz(/^Belge no/, 'ORN-2');
    bas('Havuza ekle');
    expect(await screen.findByText(/ilk deneme yazılmış; yeni iş açılmadı/)).toBeTruthy();
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
  });

  it('kullanılmayan sabit araç kutuda ve özette görünür, iş onunla kaydedilir', async () => {
    sunucu(); ac({ ...(GUN_PLANI.isler[0] as Is), sabitAracId: 9999 });
    const kutu = screen.getByLabelText<HTMLSelectElement>(/^Sabit araç/);
    expect([kutu.value, kutu.selectedOptions[0]?.textContent, satir('Sabit araç')]).toEqual(['9999', 'Kullanılmayan araç', 'kullanılmayan araç']);
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ sabitAracId: 9999 });
  });

  it('başkası değiştirdiyse yazılan kalır ve neden yazar', async () => {
    sunucu(() => [409, { kod: 'CAKISMA', mesaj: 'Kayıt başkasınca değiştirilmiş.', ayrinti: { neden: 'eski-surum' } }]); ac(is());
    yaz(/^Belge no/, 'ORN-7'); bas('Kaydet');
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(screen.getByLabelText<HTMLInputElement>(/^Belge no/).value).toBe('ORN-7');
    expect(kapat).not.toHaveBeenCalled();
  });

  it('kapasiteyi aşan sabit araç uyarır, kaydı durdurmaz', async () => {
    sunucu(); ac(is());
    const arac = GUN_PLANI.araclar.find((a) => a.kapasiteKilogram === '1500.00')!;
    yaz(/^Ağırlık/, '1600,5'); fireEvent.change(screen.getByLabelText(/^Sabit araç/), { target: { value: String(arac.id) } });
    expect(screen.getByText(/kapasitesini aşıyor \(1\.500 kg\)/)).toBeTruthy();
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ sabitAracId: arac.id, agirlikKilogram: 1600.5 });
  });
});
