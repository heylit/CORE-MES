import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MUAYENECI, MUHENDIS, OKUYAN, YONETICI, kayitYazmalari, kmAc, type TestKayitlari } from '../test-ortak.tsx';

// jsdom tuval çizmez; grafik kurulmaz, ekranın geri kalanı sınanır.
beforeAll(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// Sentetik kayıtlar: biri kilitli (sonuçlu), biri ölçümü süren.
const KAYITLAR: TestKayitlari = {
  insp: [
    { _id: 'i1', no: 'MUA-2026-0001', tur: 'Final', tarih: '2026-01-05', parcaNo: 'P-1', sonuc: 'Kabul', chars: [{ ad: 'Çap', nominal: '10', olcum: '10', sonuc: 'OK' }] },
    { _id: 'i2', no: 'MUA-2026-0002', tur: 'FAI', tarih: '2026-01-06', parcaNo: 'P-2', sonuc: 'Devam ediyor', chars: [] },
  ],
  dev: [{ _id: 'd1', kod: 'KMP-1', ad: 'Kumpas', sonKal: '2026-01-01', periyot: 120 }],
};

describe('Muayeneler', () => {
  it('listeyi ve ilk geçiş grafiğini gösterir', async () => {
    kmAc('biten-muayeneler', YONETICI, KAYITLAR);
    expect(await screen.findByText('MUA-2026-0001')).toBeTruthy();
    expect(screen.getByText('Kapı bazında ilk geçiş oranı')).toBeTruthy();
  });

  it('silme yalnız yöneticide görünür', async () => {
    kmAc('biten-muayeneler', YONETICI, KAYITLAR);
    await screen.findByText('MUA-2026-0001');
    expect(screen.getAllByRole('button', { name: /Sil/ }).length).toBeGreaterThan(0);
    cleanup();
    kmAc('biten-muayeneler', MUHENDIS, KAYITLAR);
    await screen.findByText('MUA-2026-0001');
    expect(screen.queryByRole('button', { name: /^Sil$/ })).toBeNull();
  });

  it('muayeneci kaydeder ama silemez; okuyan kayıt düğmelerini görmez', async () => {
    kmAc('muayeneler', MUAYENECI, KAYITLAR);
    expect(await screen.findByRole('button', { name: /Muayene kaydet/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Sil$/ })).toBeNull();
    cleanup();
    kmAc('biten-muayeneler', OKUYAN, KAYITLAR);
    await screen.findByText('MUA-2026-0001');
    expect(screen.queryByRole('button', { name: /Muayene kaydet/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  // 1835: sunucu kapanmış kaydı kimse için değiştirmez; ekran kilit açtırmaz, yeni kayıt ister.
  it('kilitli kaydı muayeneci de mühendis de düzenleyemez; satır raporunu açar', async () => {
    for (const kisi of [MUAYENECI, MUHENDIS]) {
      kmAc('biten-muayeneler', kisi, KAYITLAR);
      const no = await screen.findByText('MUA-2026-0001');
      expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
      expect(screen.getByText(/düzeltme yeni muayeneyle yapılır/)).toBeTruthy();
      fireEvent.click(no);
      expect(await screen.findByRole('dialog', { name: /MUA-2026-0001 raporu/ })).toBeTruthy();
      cleanup();
    }
  });

  it('yeni muayeneyi ölçümle kaydeder (tüm alanlar kipi)', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('muayeneler', YONETICI, KAYITLAR, {
      emirler: [{ kimlik: 'ue-1', no: 'UE-1', tip: 'İş emri', acik: true, malzemeNo: 9, parcaNo: 'P-9', parcaAdi: null, miktar: 5, termin: null, firmaId: null, firmaAd: null }],
    });
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    fireEvent.change(await screen.findByLabelText(/Parça no/), { target: { value: 'P-9' } });
    fireEvent.change(screen.getByLabelText(/Muayeneci/), { target: { value: 'Deneme Kişi' } });
    fireEvent.change(screen.getByLabelText(/Revizyon/), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: /Ölçümler/ }));
    fireEvent.change(screen.getAllByLabelText(/Karakteristik/)[0]!, { target: { value: 'Boy' } });
    fireEvent.change(screen.getAllByLabelText(/Nominal/)[0]!, { target: { value: '20' } });
    fireEvent.change(screen.getAllByLabelText(/Ölçülen/)[0]!, { target: { value: '20' } });
    fireEvent.change(screen.getAllByLabelText(/Cihaz/)[0]!, { target: { value: 'd1' } });
    const emir = screen.getByLabelText(/İş emri/);
    fireEvent.change(emir, { target: { value: 'UE-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.getAllByText(/Üretim emirleri sayfasında emri açıp girin/).length).toBeGreaterThan(2));
    expect(kayitYazmalari(yazmalar, 'insp')).toHaveLength(0);
    fireEvent.change(emir, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Parça no/), { target: { value: 'P-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'insp')).toHaveLength(1));
    const govde = (kayitYazmalari(yazmalar, 'insp')[0]!.govde as { govde: Record<string, unknown> }).govde;
    expect(govde).toMatchObject({ parcaNo: 'P-9', tur: 'Giriş', chars: [{ ad: 'Boy', sonuc: 'OK' }] });
    expect(govde.satirlar).toBeUndefined();
  });
  it('4877 D4a: üretim emrine önceden bağlanmış yarım muayene açılır ve emriyle kaydedilir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('muayeneler', MUAYENECI, {
      ...KAYITLAR,
      insp: [{ _id: 'i2', no: 'MUA-2026-0002', tur: 'Final', tarih: '2026-01-06', emir: 'UE-1', parcaNo: 'P-9', rev: 'A', muayeneci: 'Deneme Kişi', sonuc: 'Devam ediyor', chars: [{ ad: 'Boy', nominal: '20' }] }],
    }, { emirler: [{ kimlik: 'ue-1', no: 'UE-1', tip: 'İş emri', acik: true, malzemeNo: 9, parcaNo: 'P-9', parcaAdi: null, miktar: 5, termin: null, firmaId: null, firmaAd: null }] });
    await screen.findByText('MUA-2026-0002');
    fireEvent.click(screen.getByRole('button', { name: /Düzenle/ }));
    fireEvent.change((await screen.findAllByLabelText(/Ölçülen/))[0]!, { target: { value: '20' } });
    fireEvent.change(screen.getAllByLabelText(/Cihaz/)[0]!, { target: { value: 'd1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'insp')).toHaveLength(1));
    expect((kayitYazmalari(yazmalar, 'insp')[0]!.govde as { govde: unknown }).govde).toMatchObject({ emir: 'UE-1', chars: [{ ad: 'Boy', olcum: '20', sonuc: 'OK' }] });
    expect(screen.queryByText(/Üretim emirleri sayfasında emri açıp girin/)).toBeNull();
  });
  it('tek tek sor kipinde FAI nedeni ve kapsamı ayrı sorulur, yalnız FAI türünde', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    kmAc('muayeneler', YONETICI, KAYITLAR);
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Özet' }));
    expect(screen.queryByRole('button', { name: /FAI nedeni/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Muayene türü/ }));
    fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: /FAI$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Özet' }));
    expect(await screen.findByRole('button', { name: /FAI nedeni/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Kapsam/ })).toBeTruthy();
  });
  it('tüm alanlar kipinde FAI nedeni ve kapsamı yalnız FAI türünde görünür', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    kmAc('muayeneler', YONETICI, KAYITLAR);
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    fireEvent.change(await screen.findByLabelText(/Muayene türü/), { target: { value: 'Giriş' } });
    expect(screen.queryByLabelText(/FAI nedeni/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Muayene türü/), { target: { value: 'FAI' } });
    expect(await screen.findByLabelText(/FAI nedeni/)).toBeTruthy();
    expect(screen.getByLabelText(/^Kapsam/)).toBeTruthy();
  });
});
