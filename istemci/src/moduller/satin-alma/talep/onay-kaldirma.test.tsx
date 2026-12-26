import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepSayfasi } from './TalepSayfasi.tsx';
import { statuMetni } from './TalepOnayiBandi.tsx';
import { talepEylemi } from './eylem-adresi.ts';
import { kalemNerede } from './nerede.ts';

// 5124: talebin sayfasında "Onayı kaldır" ve onayı kaldırılmış talebin görünümü. Kişi ve kalemler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const talep = (ek: Partial<Talebim> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'teklif_isteniyor', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 4, benim: true, talepEdenAdi: 'ORN Kişi', onayKaldirma: { neden: null, fiyatOnayi: false },
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', ad: 'ORN kalem', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const KALDIRILDI: Partial<Talebim> = {
  durum: 'talep_onayda', duzenlenebilir: true, onayKaldirma: undefined, teklifOzeti: { soruldu: 2, fiyatVeren: 1 },
  onayiKaldirildi: { kisiAdi: 'ORN Alıcı', zaman: '2026-12-02T09:00:00Z', gerekce: 'ORN ölçü değişti', kaydedildi: false, surdur: false },
};
function ac(t: Talebim, islemler: string[] = ['satin-alma.oku'], cevap: Response = json(200, {})) {
  const cagrilar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (i?.method === 'POST' && !yol.endsWith('/incele')) {
      cagrilar.push({ yol, govde: JSON.parse(String(i.body)) });
      // Sunucu bu komutu istek kimliği olmadan reddeder.
      return yol.endsWith('/onayi-kaldir') && new Headers(i.headers).get('istek-kimligi') === null ? json(400, { kod: 'GECERSIZ', mesaj: 'Bu komut istek kimliği ister.' }) : cevap;
    }
    if (yol.endsWith('/surec')) return json(200, { talepId: t.id, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [{ olay: 'onay_kaldirildi', zaman: '2026-12-02T09:00:00Z', kisiAdi: 'ORN Alıcı', ayrinti: 'ORN ölçü değişti' }] });
    return json(404, {});
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 7, ad: 'ORN Alıcı', islemler });
  render(<MemoryRouter><QueryClientProvider client={q}><BildirimSaglayici><TalepSayfasi t={t} geri={() => undefined} duzenle={() => undefined} /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return cagrilar;
}
const menu = async () => { fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/ })); return screen.findByRole('menuitem', { name: /^Onayı kaldır/ }); };
const pencere = () => screen.getByRole('dialog', { name: 'ORN-ST-001 onayı kaldırılsın mı?' });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5124 Onayı kaldır', () => {
  it('gerekçe zorunludur; gerekçe ve görülen sürümle gider', async () => {
    const cagrilar = ac(talep());
    fireEvent.click(await menu());
    expect(within(pencere()).queryByText(/Fiyat onayı da/)).toBeNull();
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Onayı kaldır' }));
    expect(within(pencere()).getByText(/Gerekçe yazın/)).toBeTruthy();
    expect(cagrilar).toEqual([]);
    fireEvent.change(within(pencere()).getByLabelText(/^Gerekçe/), { target: { value: ' ORN ölçü değişti ' } });
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Onayı kaldır' }));
    await waitFor(() => expect(cagrilar).toEqual([{ yol: `/satin-alma-talepleri/${talep().id}/onayi-kaldir`, govde: { gerekce: 'ORN ölçü değişti', surum: 4 } }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('fiyat onayı da düşecekse pencere söyler; sunucunun reddi pencerede yazar, pencere kapanmaz', async () => {
    ac(talep({ onayKaldirma: { neden: null, fiyatOnayi: true } }), undefined, json(409, { kod: 'CAKISMA', mesaj: 'ORN talep değişti.' }));
    fireEvent.click(await menu());
    expect(within(pencere()).getByText(/Fiyat onayı da yeniden alınır/)).toBeTruthy();
    fireEvent.change(within(pencere()).getByLabelText(/^Gerekçe/), { target: { value: 'ORN' } });
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Onayı kaldır' }));
    expect(await within(pencere()).findByText(/ORN talep değişti/)).toBeTruthy();
  });

  it('sunucu neden verdiyse tuş kapalıdır ve nedeni okunur; alan gelmezse menüde yoktur', async () => {
    ac(talep({ onayKaldirma: { neden: 'Önce siparişi "Düzenlemeye aç".', fiyatOnayi: false } }));
    const oge = await menu();
    expect(oge.getAttribute('aria-disabled') === 'true' || (oge as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Önce siparişi/)).toBeTruthy();
    fireEvent.click(oge);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    ac(talep({ onayKaldirma: undefined }));
    await screen.findByText('ORN-ST-001 · ORN talep');
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
  });
});

describe('5124 onayı kaldırılmış talep', () => {
  it('bant kaldıranı ve gerekçeyi yazar, Düzenle açılır, onay kararı sorulmaz; adımlar durdu yazar', async () => {
    ac(talep(KALDIRILDI), ['satin-alma.oku', 'satin-alma.onayla']);
    expect(await screen.findByText('Talebin onayı kaldırıldı')).toBeTruthy();
    expect(screen.getByText(/ORN Alıcı.*Gerekçe: ORN ölçü değişti/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'ORN-ST-001 adımları' })).getByText('2 firma · 1 fiyat · durdu')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Geçmiş/ }));
    expect(within(await screen.findByRole('table', { name: 'ORN-ST-001 geçmişi' })).getByText('Onayı kaldırıldı')).toBeTruthy();
  });

  it('kaydedilmişse "onaya gönderilmedi" yazar; düğme sürümle onaya gönderir', async () => {
    const cagrilar = ac(talep({ ...KALDIRILDI, onayiKaldirildi: { ...KALDIRILDI.onayiKaldirildi!, kaydedildi: true } }));
    expect(await screen.findByText('Kaydedildi, onaya gönderilmedi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden onaya gönder' }));
    await waitFor(() => expect(cagrilar).toEqual([{ yol: `/satin-alma-talepleri/${talep().id}/onaya-gonder`, govde: { surum: 4 } }]));
  });

  it('ayar kapanmışsa düğme "Talebi sürdür"; düzenleyemeyen okuyucuda düğme yok', async () => {
    const surdur = { ...KALDIRILDI, onayiKaldirildi: { ...KALDIRILDI.onayiKaldirildi!, surdur: true } };
    ac(talep(surdur));
    expect(await screen.findByRole('button', { name: 'Talebi sürdür' })).toBeTruthy();
    cleanup();
    ac(talep({ ...surdur, duzenlenebilir: false }));
    await screen.findByText('Talebin onayı kaldırıldı');
    expect(screen.queryByRole('button', { name: 'Talebi sürdür' })).toBeNull();
  });

  it('listede durum ve kalem "Onayı kaldırıldı"; onaylayana iş düşmez', () => {
    const t = talep({ ...KALDIRILDI, benim: false });
    expect(statuMetni(t)).toBe('Onayı kaldırıldı');
    expect(kalemNerede(t, t.kalemler[0]!).metin).toBe('Onayı kaldırıldı');
    expect(talepEylemi(t, ['satin-alma.onayla'])).toBeNull();
    expect(talepEylemi({ ...t, onayiKaldirildi: undefined }, ['satin-alma.onayla'])?.etiket).toBe('İncele ve onayla');
  });
});
