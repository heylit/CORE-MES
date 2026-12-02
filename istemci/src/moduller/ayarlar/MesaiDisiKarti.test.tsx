import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { MesaiDisiCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { MesaiDisiKarti } from './MesaiDisiKarti.tsx';

// 4119 dilim 4c (karar B "Tek kart"): kip, saat ve muaf roller tek kayıtla gider; özet ve şerit kaydetmeden sonucu gösterir.
const AYAR: MesaiDisiCevabi = {
  kip: 'kaydet', pencere: '07:00-19:00', muafRoller: [],
  roller: [{ kod: 'orn_vardiya', ad: 'ORN-Vardiya Şefi' }, { kod: 'orn_bakim', ad: 'ORN-Bakım' }, { kod: 'yonetici', ad: 'ORN-Sistem Yöneticisi' }],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(ayar: MesaiDisiCevabi = AYAR) {
  const istekler: { yontem: string; yol: string; govde?: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek.method ?? 'GET';
    const govde: unknown = secenek.body === undefined ? undefined : JSON.parse(secenek.body);
    istekler.push({ yontem, yol, ...(govde === undefined ? {} : { govde }) });
    if (yol === '/guvenlik/mesai-disi') return json(200, ayar);
    if (yol === '/guvenlik/mesai-disi/degistir') {
      const g = govde as { kip: MesaiDisiCevabi['kip']; pencere: string; muafRoller: string[] };
      return json(200, { ...ayar, kip: g.kip, pencere: g.pencere, muafRoller: g.muafRoller });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function ac(islemler: Islem[], roller: string[] = ['yonetici']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler, roller });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MesaiDisiKarti /></BildirimSaglayici></QueryClientProvider>);
}

const YONETICI: Islem[] = ['guvenlik.oku', 'guvenlik.yonet'];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('mesai dışı kullanım kartı', () => {
  it('okuma yetkisi yoksa kart yok ve istek gitmez (yetki reddi seriye sayılmasın)', () => {
    const istekler = sunucuKur();
    ac(['ayarlar.oku' as Islem]);
    expect(screen.queryByText('Otomatik engel: mesai dışı kullanım')).toBeNull();
    expect(istekler).toEqual([]);
  });

  it('üç ayar tek istekte gider; beklenen kartın okuduğudur; değişmeden Kaydet pasif', async () => {
    const istekler = sunucuKur();
    ac(YONETICI);
    const kaydet = await screen.findByRole('button', { name: 'Kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Engelle' }));
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '08:00' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-Bakım' }));
    fireEvent.click(kaydet);
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([{
      yontem: 'POST', yol: '/guvenlik/mesai-disi/degistir',
      govde: { kip: 'engelle', pencere: '08:00-19:00', muafRoller: ['orn_bakim'], beklenen: { kip: 'kaydet', pencere: '07:00-19:00', muafRoller: [] } },
    }]);
  });

  it('özet cümle ve şerit; gece yarısını geçen pencere "ertesi gün"; aynı saat ve bozuk saat Kaydet\'i kapatır', async () => {
    sunucuKur();
    ac(YONETICI);
    expect(await screen.findByText(/Mesai 07:00 ile 19:00 arası\. Bunun dışındaki giriş yalnız kaydedilir\. Muaf rol yok\. Açık oturumlar kesilmez\./)).toBeTruthy();
    const serit = screen.getByRole('list', { name: '24 saatte mesai ve mesai dışı' });
    expect(within(serit).getAllByRole('listitem').map((s) => s.getAttribute('aria-label')?.endsWith(' mesai'))).toEqual(
      Array.from({ length: 24 }, (_, s) => s >= 7 && s < 19),
    );
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '06:00' } });
    expect(screen.getByText(/Mesai 22:00 ile 06:00 \(ertesi gün\) arası/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '22:00' } });
    expect(screen.getByText('Başlangıç ve bitiş aynı olamaz.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '7:00' } });
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Engelle seçili ve kendi rolü muaf değilse uyarır; rolü muaf olunca uyarı kalkar; uyarı kaydı engellemez', async () => {
    sunucuKur();
    ac(YONETICI, ['yonetici']);
    fireEvent.click(await screen.findByRole('radio', { name: 'Engelle' }));
    expect(screen.getByText('Kendinizi kilitleyebilirsiniz')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-Sistem Yöneticisi' }));
    expect(screen.queryByText('Kendinizi kilitleyebilirsiniz')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Yalnız kaydet' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-Sistem Yöneticisi' }));
    expect(screen.queryByText('Kendinizi kilitleyebilirsiniz')).toBeNull();
  });

  it('Kapalı iken saat ve roller pasif; güvenlik yöneticisi olmayana salt okunur, Kaydet yok', async () => {
    sunucuKur({ ...AYAR, kip: 'kapali' });
    ac(['guvenlik.oku']);
    expect(await screen.findByText(/Değiştirmek için güvenlik yöneticisi yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect((screen.getByLabelText('Başlangıç') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: 'Engelle' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Kapalı iken yöneticide de saat ve roller pasif; kip açılınca düzenlenir', async () => {
    sunucuKur({ ...AYAR, kip: 'kapali' });
    ac(YONETICI);
    const baslangic = (await screen.findByLabelText('Başlangıç')) as HTMLInputElement;
    expect(baslangic.disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'ORN-Sistem Yöneticisi' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Yalnız kaydet' }));
    expect(baslangic.disabled).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'ORN-Sistem Yöneticisi' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('kip grubu Tab\'da tek durak; ok tuşları seçimi ve odağı gezdirir', async () => {
    sunucuKur();
    ac(YONETICI);
    const kaydetKipi = await screen.findByRole('radio', { name: 'Yalnız kaydet' });
    const engelle = screen.getByRole('radio', { name: 'Engelle' });
    const kapali = screen.getByRole('radio', { name: 'Kapalı' });
    expect([kapali.tabIndex, kaydetKipi.tabIndex, engelle.tabIndex]).toEqual([-1, 0, -1]);
    fireEvent.keyDown(kaydetKipi, { key: 'ArrowRight' });
    expect(engelle.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(engelle);
    fireEvent.keyDown(engelle, { key: 'ArrowRight' });
    expect(kapali.getAttribute('aria-checked')).toBe('true');
    expect(kapali.tabIndex).toBe(0);
  });

  it('sunucu rol vermezse muaf roller alanı boş durum yazar', async () => {
    sunucuKur({ ...AYAR, roller: [] });
    ac(YONETICI);
    expect(await screen.findByText('Tanımlı rol yok; muaf rol seçilemez.')).toBeTruthy();
  });
});
