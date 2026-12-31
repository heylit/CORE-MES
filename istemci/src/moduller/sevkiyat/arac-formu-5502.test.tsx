import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Arac, AraclarCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AracFormu } from './AracFormu.tsx';
import { ARACLAR } from './test-verisi.ts';

// 5502 D21b: araç penceresi ortak özetli düzende.
interface Yazma { yol: string; kimlik: string | null; govde: Record<string, unknown> }
const KAMYON: Arac = { ...ARACLAR.araclar[0]!, kapasiteKilogram: '1250.50', kilometreMaliyeti: '14.5000', surum: 4 };
const YAZILMIS: [number, unknown] = [400, { kod: 'GECERSIZ', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' }];
const kapat = vi.fn();
let yazmalar: Yazma[] = [];

function ac(arac: Arac | null, ek: Partial<AraclarCevabi> = {}, cevap: (y: Yazma) => [number, unknown] = () => [200, { arac: KAMYON }]) {
  yazmalar = []; kapat.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    if (ayar?.method !== 'POST') return new Response(JSON.stringify({ kullanici: null }), { status: 200 });
    const y = { yol: adres.replace('/api', ''), kimlik: new Headers(ayar.headers).get('istek-kimligi'), govde: JSON.parse(String(ayar.body)) as Record<string, unknown> };
    yazmalar.push(y);
    const [durum, govde] = cevap(y);
    return new Response(JSON.stringify(govde), { status: durum });
  }));
  const istemci = new QueryClient();
  const ekran = (e: Partial<AraclarCevabi>) => <QueryClientProvider client={istemci}><BildirimSaglayici><AracFormu arac={arac} liste={{ ...ARACLAR, ...e }} kapat={kapat} /></BildirimSaglayici></QueryClientProvider>;
  const { rerender } = render(ekran(ek));
  return { listeYenile: (e: Partial<AraclarCevabi>) => { rerender(ekran(e)); } };
}
const kutu = (ad: RegExp) => screen.getByLabelText<HTMLInputElement>(ad);
const yaz = (ad: RegExp, value: string) => { fireEvent.change(kutu(ad), { target: { value } }); };
const bas = (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); };
const doldur = (ad = 'ORN Kamyonet') => { yaz(/^Ad/, ad); yaz(/^Kapasite \(kg/, '1500'); yaz(/^Kapasite \(palet/, '0'); };

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Araç formu', () => {
  it('eksikler birlikte alanında yazar, istek gitmez', () => {
    ac(null);
    bas('Kaydet (3 eksik)');
    for (const x of ['Aracın adını yazın.', 'Taşıyabildiği ağırlığı yazın.', 'Palet sayısını yazın; almıyorsa 0.']) expect(screen.getByText(x)).toBeTruthy();
    expect(yazmalar).toEqual([]);
  });

  it('okunamayan ve sınır dışı sayı alanında durur; ters saat sunucuya gitmeden yazar', async () => {
    ac(null); doldur();
    for (const [alan, deger, ileti] of [
      [/^Kapasite \(kg/, '1.500', /^Nokta belirsiz/], [/^Kapasite \(kg/, '0', 'Sıfırdan büyük yazın.'], [/^Kapasite \(kg/, '100001', 'En çok 100.000 yazılır.'],
      [/^Kapasite \(palet/, '1,5', 'Tam sayı yazın.'], [/^Kapasite \(palet/, '101', 'En çok 100 yazılır.'], [/^TL\/km/, '12a', /^Sayı yazın/], [/^Günlük TL/, '-1', 'Eksi olamaz.'],
      [/^Müsait bitiş/, '08:00', 'Müsaitlik bitişi başlangıçtan sonra olmalı.'],
    ] as const) {
      const once = kutu(alan).value;
      yaz(alan, deger); bas('Kaydet (1 eksik)');
      expect(screen.getByText(ileti), `${String(alan)} ${deger}`).toBeTruthy();
      yaz(alan, once);
    }
    expect(yazmalar).toEqual([]);
    yaz(/^TL\/km/, '0'); bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ kapasiteKilogram: 1500, kapasitePalet: 0, kilometreMaliyeti: 0, saatMaliyeti: null, gunlukMaliyet: null });
  });

  it('kayıtlı araç değişmeden sormadan kapanır ve aynı değerlerle gider', async () => {
    ac(KAMYON);
    expect([kutu(/^Kapasite \(kg/).value, kutu(/^TL\/km/).value]).toEqual(['1250,5', '14,5']);
    bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]).toMatchObject({ yol: `/sevkiyat/araclar/${String(KAMYON.id)}/guncelle`, govde: { kapasiteKilogram: 1250.5, kilometreMaliyeti: 14.5, saatMaliyeti: null, surum: 4 } });
  });

  it('boş oranın örneği türle değişir; yetkisi olmayana oran çizilmez', () => {
    ac(null);
    expect(kutu(/^TL\/km/).placeholder).toBe('10');
    fireEvent.change(kutu(/^Tür/), { target: { value: 'kamyon' } });
    expect(kutu(/^TL\/km/).placeholder).toBe('21');
    // Örneği aynen yazan kişi durmaz: binlik noktası gösterilmez.
    for (const ad of [/^TL\/km/, /^Sürücü/, /^Günlük/]) expect(kutu(ad).placeholder).toMatch(/^\d+(,\d+)?$/);
    cleanup();
    ac(null, { ornekMaliyetler: null });
    expect(screen.queryByText(/Maliyet oranları|örnek değer/)).toBeNull();
  });

  it('pencere açıkken yenilenen liste kutuları yerinden oynatmaz', () => {
    const { listeYenile } = ac(null);
    yaz(/^TL\/km/, '14,5');
    listeYenile({ ornekMaliyetler: null, idariAraclar: [{ id: 41, plaka: '00 ORN 01', markaModel: null, pasif: false }] });
    expect(kutu(/^TL\/km/).value).toBe('14,5');
    expect(screen.queryByLabelText(/^İdari İşler/)).toBeNull();
  });

  it('yazılmış form sorarak kapanır', () => {
    ac(null); yaz(/^Ad/, 'ORN');
    bas('Vazgeç');
    expect(screen.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).toBeTruthy();
    expect(kapat).not.toHaveBeenCalled();
  });

  it('cevap gelmeden değiştirilen araç ikinci araç açmaz, nedeni yazar', async () => {
    let ilk: string | null = null;
    ac(null, {}, (y) => { ilk ??= y.kimlik; return y.govde['ad'] === 'ORN B' && y.kimlik === ilk ? YAZILMIS : [503, { kod: 'SUNUCU', mesaj: 'Yok' }]; });
    doldur('ORN A'); bas('Kaydet');
    expect(await screen.findByText(/^Cevap gelmedi; araç yazılmış olabilir/, undefined, { timeout: 20_000 })).toBeTruthy();
    yaz(/^Ad/, 'ORN B'); bas('Kaydet');
    expect(await screen.findByText(/yeni araç açılmadı\. Formu kapatın, aracı listeden denetleyin/)).toBeTruthy();
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
  });

  it('başkası değiştirdiyse yazılan kalır ve neden yazar', async () => {
    ac(KAMYON, {}, () => [409, { kod: 'CAKISMA', mesaj: 'Araç bu arada değişti.', ayrinti: { neden: 'eski-surum' } }]);
    yaz(/^Ad/, 'ORN Yeni Ad'); bas('Kaydet');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(kutu(/^Ad/).value).toBe('ORN Yeni Ad');
    expect(kapat).not.toHaveBeenCalled();
  });

  it('listeden düşmüş idari bağ kutuda görünür ve kaybolmaz', async () => {
    ac({ ...KAMYON, idariAracId: 77 }, { idariAraclar: [{ id: 41, plaka: '00 ORN 01', markaModel: null, pasif: false }] });
    const k = screen.getByLabelText<HTMLSelectElement>(/^İdari İşler/);
    expect(within(k).getByRole<HTMLOptionElement>('option', { selected: true }).textContent).toBe('Listede olmayan kayıt');
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ idariAracId: 77 });
  });
});
