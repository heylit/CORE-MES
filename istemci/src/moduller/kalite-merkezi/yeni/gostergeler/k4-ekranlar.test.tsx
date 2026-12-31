import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ayEkle, bugun } from '../kurallar.ts';
import { kayitYazmalari, kmAc, kmAdresi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI } from '../test-ortak.tsx';

// K4 ekranları: görünüm ve yetkiye göre gizleme (229 a, 260 a, 261 a). Veri uydurmadır.
// jsdom tuval çizmez; grafik kurulmaz, ekranın kendisi sınanır.
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const BUGUN = bugun();
const TED = { _id: 's1', kod: 'TED-001', ad: 'Deneme Tedarik', kaliteSkor: 90, teslimatSkor: 80, onay: 'Onaylı' };
const CIHAZ = { _id: 'd1', kod: 'CHZ-001', ad: 'Deneme Kumpas', sonKal: ayEkle(BUGUN, -13), periyot: 12, gecmis: [{ tarih: ayEkle(BUGUN, -13), sonuc: 'Uygun', sertifika: 'S-1' }] };
const BELGE = { _id: 'b1', ad: 'sertifika.pdf', tur: 'Malzeme sertifikası', mime: 'application/pdf', assetId: 'fabc', tarih: BUGUN, bagli: { col: 'sup', id: 's1', no: 'TED-001' } };

describe('Ölçü aletleri: kaydı görmeyen kişi', () => {
  it('salt okunur: düzenleme yok; satır ve düğme geçmişi açar', async () => {
    kmAc('cihazlar', YONETICI, { dev: [CIHAZ] });
    expect(await screen.findByText('CHZ-001')).toBeTruthy();
    expect(screen.getAllByText('Süresi doldu').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Düzenle|Sil|Cihaz ekle/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Geçmiş/ }));
    const p = await screen.findByRole('dialog');
    expect(within(p).getByText('S-1')).toBeTruthy();
    fireEvent.click(within(p).getAllByRole('button').at(0)!);
    fireEvent.click(screen.getByText('CHZ-001'));
    expect(within(await screen.findByRole('dialog')).getByText('S-1')).toBeTruthy();
  });
});

describe('Tedarikçiler', () => {
  it('yönetici ekler, düzenler ve siler', async () => {
    const { yazmalar } = kmAc('tedarikciler', YONETICI, { sup: [TED] });
    expect(await screen.findByText('TED-001')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tedarikçi ekle/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sil$/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(yazmalar.some((y) => y.yol === '/kalite-merkezi/kayitlar/sup/s1/sil')).toBe(true));
  });

  it('mühendis yazar ama silemez; muayeneci ve okuyan yalnız görür', async () => {
    kmAc('tedarikciler', MUHENDIS, { sup: [TED] });
    expect(await screen.findByRole('button', { name: /Düzenle/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Sil$/ })).toBeNull();
    cleanup();
    for (const k of [MUAYENECI, OKUYAN]) {
      kmAc('tedarikciler', k, { sup: [TED] });
      await screen.findByText('TED-001');
      expect(screen.queryByRole('button', { name: /Tedarikçi ekle|Düzenle|^Sil$/ })).toBeNull();
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('yeni tedarikçi formu kaydeder', async () => {
    const { yazmalar } = kmAc('tedarikciler', MUHENDIS, {});
    fireEvent.click(await screen.findByRole('button', { name: /Tedarikçi ekle/ }));
    fireEvent.change(await screen.findByLabelText(/Firma adı/), { target: { value: 'Deneme Yeni' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'sup')).toHaveLength(1));
    expect(kayitYazmalari(yazmalar, 'sup')[0]?.govde).toMatchObject({ govde: { kod: 'TED-001', ad: 'Deneme Yeni' } });
  });
});

describe('Belgeler', () => {
  it('yazan yükler; okuyan yükleyemez', async () => {
    kmAc('belgeler', MUAYENECI, { belge: [BELGE], sup: [TED] });
    expect((await screen.findAllByText('sertifika.pdf')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Belge yükle/ })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('belgeler', OKUYAN, { belge: [BELGE], sup: [TED] });
    await screen.findAllByText('sertifika.pdf');
    expect(screen.queryByRole('button', { name: /Belge yükle/ })).toBeNull();
  });

  it('belge silme mühendiste var, muayenecide yok (260 a)', async () => {
    kmAc('belgeler', MUHENDIS, { belge: [BELGE], sup: [TED] });
    fireEvent.click((await screen.findAllByText('sertifika.pdf'))[0]!);
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /Sil/ })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('belgeler', MUAYENECI, { belge: [BELGE], sup: [TED] });
    fireEvent.click((await screen.findAllByText('sertifika.pdf'))[0]!);
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: /Sil/ })).toBeNull();
  });
});

describe('Kalite göstergeleri', () => {
  it('göstergeleri çizer; okuyana kayıt düğmesi çıkmaz', async () => {
    kmAc('gostergeler', OKUYAN, { ncr: [{ _id: 'n', tarih: BUGUN, durum: 'Açık', ciddiyet: 'Kritik', hataTipi: 'Boyutsal' }] });
    // Terim işaretlenince başlık metni bölünür; metin bütün olarak aranır.
    expect(await screen.findByText((_, el) => !!el?.matches('.tc-km4-kpi-baslik') && el.textContent === 'İlk geçiş oranı')).toBeTruthy();
    expect(screen.getByText('Açık uygunsuzluk')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Muayene kaydet/ })).toBeNull();
  });

  it('yazana Muayene kaydet muayene ekranına gider', async () => {
    kmAc('gostergeler', MUAYENECI, {});
    fireEvent.click(await screen.findByRole('button', { name: /Muayene kaydet/ }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/muayeneler'); });
  });
});
