import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ekranOlsun, kisaKayitFarki } from '../../../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { MUAYENECI, OKUYAN, YONETICI, kmAc, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';

// jsdom tuval çizmez; grafik kurulmaz, liste sınanır.
beforeAll(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const olcum = (ad: string, sonuc: string) => ({ ad, nominal: '10', olcum: '10', sonuc });
const KAYITLAR: TestKayitlari = {
  insp: [
    { _id: 'i1', no: 'ORN-MUA-1', tur: 'Proses', tarih: '2026-01-05', parcaNo: 'ORN-P-1', parcaAdi: 'ORN flanş', rev: 'A', lot: 'ORN-L1', numune: 5, muayeneci: 'ORN Kaliteci', sonuc: 'Ret', chars: [olcum('Çap', 'NOK'), olcum('Boy', 'OK')] },
    // Adı olmayan parça, ölçümü süren ilk parça muayenesi: nedeni var.
    { _id: 'i2', no: 'ORN-MUA-2', tur: 'FAI', faiNeden: 'Yeni parça', tarih: '2026-01-06', parcaNo: 'ORN-P-2', sonuc: 'Devam ediyor', adimli: true, cizimId: 'c1', chars: [] },
    { _id: 'i3', no: 'ORN-MUA-3', tur: 'FAI', tarih: '2026-01-07', parcaNo: 'ORN-P-3', parcaAdi: 'ORN mil', rev: '02', sonuc: 'Şartlı kabul', muayeneci: 'ORN Kaliteci', chars: [olcum('Çap', 'OK')] },
  ],
};
// Kabul ya da Ret alan kayıt (i1) bitenlerde, ötekiler (i2, i3) bekleyenlerdedir.
const sayfa = async (gorunum: 'muayeneler' | 'biten-muayeneler', kisi: TestKullanicisi = YONETICI) => {
  kmAc(gorunum, kisi, KAYITLAR);
  await screen.findByRole('table', { name: gorunum === 'muayeneler' ? 'Bekleyen muayeneler' : 'Biten muayeneler' });
};
const satir = (k: string) => document.querySelector<HTMLElement>(`tr[data-satir="${k}"]`)!;
const oku = (k: string) => {
  const y = (s: string) => [...satir(k).querySelectorAll(s)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
  return { baslik: y('.tc-kisa-baslik')[0], alt: y('.tc-kisa-alt')[0], satirlar: y('.tc-kisa-satir') };
};
const dugmeler = (k: string) => within(satir(k)).getAllByRole('button').map((d) => d.getAttribute('aria-label') ?? d.textContent);

describe('Muayeneler, telefonda kısa kayıt (5238)', () => {
  it('"Ayrıntı" açılınca geniş ekranda yazan her şey telefonda da yazar; ret ve şartlı kabul kapalıyken görünür', async () => {
    for (const g of ['muayeneler', 'biten-muayeneler'] as const) {
      expect(await kisaKayitFarki(() => sayfa(g)), g).toEqual({ yazmayan: [], gizliUyari: [], eksikEylem: [], kaybolan: [] });
      cleanup();
    }
  });

  it('kapalı kayıt: parça, sonuç, numara, tür, tarih, lot, ölçüm ve ret sayısı; numune ve muayeneci "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa('biten-muayeneler');
    expect(oku('i1')).toEqual({ baslik: 'ORN flanş', alt: 'ORN-MUA-1Ret · Proses · 05.01.2026', satirlar: ['ORN-P-1 rev A · Lot ORN-L1', '2 ölçüm · 1 ret'] });
    expect(dugmeler('i1')).toEqual(['Ayrıntı: ORN flanş ORN-MUA-1', 'Rapor']);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN flanş ORN-MUA-1' }));
    expect([...satir('i1').querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'))).toEqual(['numune', 'muayeneci', 'islem']);
    expect(dugmeler('i1')).toEqual(['Ayrıntıyı gizle: ORN flanş ORN-MUA-1', 'Rapor', 'Sil']);
  });

  it('adı olmayan parçada başlık numara; ölçümü süren kayıtta "Ölçüme devam" kapalıyken basılır, ilk parça nedeni "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa('muayeneler');
    expect(oku('i2')).toEqual({ baslik: 'ORN-P-2 rev —', alt: 'ORN-MUA-2Devam ediyor · FAI · 06.01.2026', satirlar: ['0 ölçüm'] });
    expect(dugmeler('i2')).toEqual(['Ayrıntı: ORN-P-2 rev — ORN-MUA-2', 'Ölçüme devam', 'Düzenle', 'Rapor']);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-P-2 rev — ORN-MUA-2' }));
    expect(satir('i2').querySelector('td[data-sutun="tur"]')?.textContent).toBe('FAIYeni parça');
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN mil ORN-MUA-3' }));
    expect(satir('i3').querySelector('td[data-sutun="tur"]')).toBeNull();
    expect(within(satir('i3')).getByRole('button', { name: 'FAI paketi' })).toBeTruthy();
  });

  it('düğmeler kaydı açmaz; okuyan yalnız Rapor\'u görür, muayeneci silemez', async () => {
    ekranOlsun(true);
    await sayfa('biten-muayeneler', OKUYAN);
    expect(dugmeler('i1')).toEqual(['Ayrıntı: ORN flanş ORN-MUA-1', 'Rapor']);
    cleanup();
    ekranOlsun(true);
    await sayfa('biten-muayeneler', MUAYENECI);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN flanş ORN-MUA-1' }));
    expect(dugmeler('i1')).not.toContain('Sil');
    cleanup();
    ekranOlsun(true);
    await sayfa('muayeneler', MUAYENECI);
    // Kayda basmak muayeneciye formu açar: düğme de kaydı açsaydı ikinci pencere gelirdi.
    fireEvent.click(within(satir('i3')).getByRole('button', { name: 'Rapor' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});
