import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { OnRotaCevabi, OnRotaOzeti, OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OnRotaOperasyonlari } from './OnRotaOperasyonlari.tsx';
import { acikFormSinavi, baskaYerSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4208 A: operasyon sırası hücre içinde; yapıştırma önce kontrol penceresinden (2 a). Biçim sözleşmeden; örnek veri uydurmadır.
const OZET = {
  operasyon: 0, torna: 0, freze: 0, besEksen: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yuzeyKaplama: [], yeniAparat: 0, yeniTakim: 0, yeniNc: null,
  olcumAleti: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 0, makineler: [], standartlar: [],
} satisfies OnRotaOzeti;
const SECENEKLER: OnRotaSecenekleriCevabi = {
  istasyonlar: [{ id: 1, kod: 'ORN-TRN', ad: 'Torna' }],
  makineler: [{ id: 3, kod: 'ORN-T1', ad: 'ORN T1', istasyonId: 1 }],
  operasyonTipleri: [
    { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: null }, { id: 2, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: 1 },
    { id: 3, kod: 'MNT', ad: 'Montaj', grup: 'MON', varsayilanIstasyonId: null }, { id: 4, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL', varsayilanIstasyonId: 1 },
  ],
};
const ON_ROTA: OnRotaCevabi['onRota'] = {
  id: 10, tanim: 'ORN gövde', malzeme: null, hamMalzeme: 'ORN-C45', hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
  teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'onayli', surum: 4, guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'Örnek Mühendis',
  onay: '2026-11-30T05:10:00.000Z', onaylayan: 'Örnek Müdür', ozet: OZET,
  operasyonlar: [
    { opNo: 10, sinif: 'torna', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna' }, tanim: 'Kaba torna', disIslem: null, disTur: null, standart: null,
      istasyon: { id: 1, kod: 'ORN-TRN', ad: 'Torna' }, makineler: [{ id: 3, kod: 'ORN-T1' }], aparat: 'mevcut', takim: 'mevcut', takimNotu: null, olcumAleti: null,
      ayarDk: '30', birimDk: '8', ncGerekir: true, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null },
  ],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur() {
  const govdeler: { yol: string; govde: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') { govdeler.push({ yol, govde: JSON.parse(String(istek.body)) as Record<string, unknown> }); return json(200, { id: 10, surum: 5 }); }
    if (yol === '/proses/on-rota-secenekleri') return json(200, SECENEKLER);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return govdeler;
}
function cizdir() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnRotaOperasyonlari r={ON_ROTA} /></BildirimSaglayici></QueryClientProvider>);
}
const hucre = (ad: RegExp | string) => within(screen.getByRole('table', { name: 'Operasyon sırası' })).getByRole('button', { name: ad });
// Metin ve sayı hücresi (açılır liste değil).
function yaz(ad: RegExp | string, deger: string) {
  fireEvent.click(hucre(ad));
  const g = screen.getByRole('textbox');
  fireEvent.change(g, { target: { value: deger } });
  fireEvent.keyDown(g, { key: 'Enter' });
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ön rota operasyon sırası hücre içinde (4208)', () => {
  it('yeni satırda tip yazılınca sınıf ve yer tipten gelir; talaşlı olmayanda takım hücresi kapalı; Kaydet bütün kaydı sürümle yazar', async () => {
    const govdeler = sunucuKur();
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: /Yeni operasyon:/ }));
    const tip = screen.getByRole('combobox', { name: 'OP 20 Operasyon tipi' });
    fireEvent.change(tip, { target: { value: 'Sertleştirme' } });
    fireEvent.keyDown(tip, { key: 'Escape' });
    expect(hucre(/^OP 20 Operasyon tipi: boş, değişti/)).toBeTruthy();
    fireEvent.click(hucre(/^OP 20 Operasyon tipi: boş, değişti/));
    fireEvent.change(screen.getByRole('combobox', { name: 'OP 20 Operasyon tipi' }), { target: { value: 'srt' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'OP 20 Operasyon tipi' }), { key: 'Enter' });
    expect(hucre('OP 20 Operasyon tipi: Sertleştirme, değişti')).toBeTruthy();
    expect(hucre('OP 20 Yer: Dışarıda, değişti')).toBeTruthy();
    expect(hucre('OP 20 Dış işlem türü: Isıl işlem, değişti')).toBeTruthy();
    const tablo = screen.getByRole('table', { name: 'Operasyon sırası' });
    expect(within(tablo).queryByRole('button', { name: /^OP 20 Takım:/ })).toBeNull();
    expect(within(tablo).queryByRole('button', { name: /^OP 20 İstasyon:/ })).toBeNull();
    expect(within(tablo).getByRole('button', { name: /^OP 10 Takım: Mevcut/ })).toBeTruthy();
    expect(screen.getByText('Onaylı ön rota kaydedilince taslağa döner ve yeniden onay ister.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(1 değişiklik\)/ }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
    expect(govdeler[0]!.yol).toBe('/proses/on-rotalar/10/kaydet');
    expect(govdeler[0]!.govde).toMatchObject({
      surum: 4, tanim: 'ORN gövde', hamMalzeme: 'ORN-C45',
      operasyonlar: [
        { opNo: 10, operasyonTipiId: 1, sinif: 'torna', istasyonId: 1, makineIdleri: [3], ayarDk: 30, birimDk: 8 },
        { opNo: 20, operasyonTipiId: 2, sinif: 'dis', disTur: 'isil-islem', disIslem: 'Sertleştirme', istasyonId: null, makineIdleri: [] },
      ],
    });
  });

  it('sayı olmayan süre kırmızı; hata varken Kaydet istek atmaz; geri al taslağı siler', async () => {
    const govdeler = sunucuKur();
    cizdir();
    await screen.findByRole('table', { name: 'Operasyon sırası' });
    yaz('OP 10 Birim (dk/adet): 8', 'sekiz');
    expect(hucre('OP 10 Birim (dk/adet): sekiz, değişti. Sıfırdan büyük sayı.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('OP 10 · Sıfırdan büyük sayı.');
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(govdeler).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    expect(hucre('OP 10 Birim (dk/adet): 8')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Excel\'den yapıştırma önce kontrol penceresinde: başlıktan eşlenir, listede olmayan tip ve tekrar eden OP eklenmez', async () => {
    const govdeler = sunucuKur();
    cizdir();
    const giris = await screen.findByRole('button', { name: /Yeni operasyon:/ });
    const metin = 'OP\tOperasyon tipi\tTanım\tAyar\tBirim\n20\tTRN\tİnce torna\t15\t2,5\n30\tORN-YOK\tBilinmeyen\t\t\n10\tMontaj\tTekrar\t\t\n';
    fireEvent.paste(giris, { clipboardData: { getData: () => metin } });
    const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
    expect(within(pencere).getByText(/3 satır, 5 sütun tanındı \(başlıktan\) · 2 satır hatalı, eklenmez/)).toBeTruthy();
    expect(within(pencere).getByText(/Operasyon tipi listede yok: ORN-YOK/)).toBeTruthy();
    expect(within(pencere).getByText(/Bu OP numarası iki kez yazılmış\./)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '1 satırı ekle' }));
    expect(hucre('OP 20 Tanım: İnce torna, değişti')).toBeTruthy();
    expect(hucre('OP 20 Tezgâh sınıfı: Torna, değişti')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
    expect((govdeler[0]!.govde['operasyonlar'] as unknown[])[1]).toMatchObject({ opNo: 20, operasyonTipiId: 1, sinif: 'torna', ayarDk: 15, birimDk: 2.5 });
  });

  it('yapıştırma penceresi hatanın nedenini ayrı sütunda tam yazar; yapıştırılmayan sütundaki hata da görünür (Arayüz bakışı)', async () => {
    sunucuKur();
    cizdir();
    const giris = await screen.findByRole('button', { name: /Yeni operasyon:/ });
    const metin = 'OP\tOperasyon tipi\tTakım notu\n20\tTRN\tORN uç notu\n30\tTRN\t\n';
    fireEvent.paste(giris, { clipboardData: { getData: () => metin } });
    const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
    expect(within(pencere).getByText(/2 satır, 3 sütun tanındı \(başlıktan\) · 1 satır hatalı, eklenmez/)).toBeTruthy();
    expect(within(pencere).getByRole('columnheader', { name: 'Neden' })).toBeTruthy();
    expect(within(pencere).getByText(/Takım notu için takım durumu seçin\./).className).toBe('tc-dt-neden');
    expect(within(pencere).getByRole('button', { name: '1 satırı ekle' })).toBeTruthy();
  });

  it('hücrede tip seçilince boş istasyon tipin varsayılanıyla dolar; Excel yapıştırması istasyonu doldurmaz (4313-8 m4)', async () => {
    sunucuKur();
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: /Yeni operasyon:/ }));
    const tip = screen.getByRole('combobox', { name: 'OP 20 Operasyon tipi' });
    fireEvent.change(tip, { target: { value: 'frz' } });
    fireEvent.keyDown(tip, { key: 'Enter' });
    expect(hucre('OP 20 İstasyon: Torna, değişti')).toBeTruthy();
    const giris = screen.getByRole('button', { name: /Yeni operasyon:/ });
    fireEvent.paste(giris, { clipboardData: { getData: () => 'OP\tOperasyon tipi\n30\tFRZ\n' } });
    fireEvent.click(within(await screen.findByRole('dialog', { name: "Excel'den yapıştır" })).getByRole('button', { name: '1 satırı ekle' }));
    expect(hucre(/^OP 30 İstasyon: boş/)).toBeTruthy();
  });

  it('satır silinince değişiklik sayılır ve kayıtta o operasyon yok', async () => {
    const govdeler = sunucuKur();
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'OP 10 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
    expect(govdeler[0]!.govde['operasyonlar']).toEqual([]);
  });
});

// Sayfanın yaptığı gibi: ön rota sorgudan okunur, tabloya verilir.
function Okuyan() {
  const c = useQuery({ queryKey: anahtarlar.onRota(10), queryFn: () => api.get<OnRotaCevabi>('/proses/on-rotalar/10') });
  return c.data ? <OnRotaOperasyonlari r={c.data.onRota} /> : null;
}
const opAc = async (ek: Partial<OnRotaCevabi['onRota']>) => {
  sunucuKur();
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => (adres === '/api/proses/on-rotalar/10' ? json(200, { onRota: ON_ROTA }) : asil(adres, istek))));
  const d = cakismaSunucusu({ oku: (y) => y === '/proses/on-rotalar/10', yeni: { onRota: { ...ON_ROTA, surum: 5, ...ek } }, yaz: /on-rotalar\/10\/kaydet$/, yeniSurum: 5, cevap: () => ({ id: 10, surum: 6 }) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Okuyan /></BildirimSaglayici></QueryClientProvider>);
  await screen.findByRole('table', { name: 'Operasyon sırası' });
  return d;
};
const opYazilan = { yaz: () => { yaz(/^OP 10 Ayar/, '45'); }, kaydet: () => { fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(/ })); } };
acikFormSinavi('Ön rota operasyonları', {
  ac: () => opAc({ operasyonlar: [{ ...ON_ROTA.operasyonlar[0]!, tanim: 'ORN başkasının tanımı' }] }), ...opYazilan,
  gorur: () => { expect(hucre(/^OP 10 Tanım/).textContent).toContain('ORN başkasının tanımı'); },
});
baskaYerSinavi('Ön rota operasyonları', { ac: () => opAc({ guncelleyen: 'Başka Mühendis' }), ...opYazilan });
