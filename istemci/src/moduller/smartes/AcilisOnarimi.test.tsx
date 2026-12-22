import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcilisOnarimiCevabi, AcilisOnarimiSatiri } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AcilisOnarimi } from './AcilisOnarimi.tsx';
import { BaglantiDurumu } from './BaglantiDurumu.tsx';

const SATIR: AcilisOnarimiSatiri = {
  isEmriId: 31, uretimEmriId: 7, emirNo: 'ORN-00007', smartesNo: 'ORN-S7', opNo: 30, ad: 'Isıl işlem', oncekiOpNo: 20, sonrakiOpNo: 40, onculTabani: 399, fasonTabani: 93,
  adet: 306, miktar: '306', birim: 'adet', malzemeKod: 'ORN-HM-1', malzemeAd: 'ORN çubuk', statuAd: 'OP 20 Freze sonrası', konumAd: 'ORN Freze', elle: 0, emirsiz: null, gidisEksigi: 0, engel: null,
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// Sunucu: yazılan satır sonraki okumada düşer; yaz cevabı 409 verilirse satır kalır.
function sunucu(ilk: AcilisOnarimiCevabi, g: { yaz?: Response; islemler?: string[] } = {}) {
  let cevap = ilk;
  const cagrilar: { yol: string; yontem: string; govde: unknown; kimlik: string | undefined }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, kimlik: (secenek?.headers as Record<string, string> | undefined)?.['istek-kimligi'] });
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN', islemler: g.islemler ?? ['ayarlar.yaz'] } });
    if (yol === '/smartes/acilis-onarimi') return json(200, cevap);
    if (yol === '/smartes/acilis-onarimi/yaz') {
      if (g.yaz !== undefined) return g.yaz;
      cevap = { gorebilir: true, satirlar: [] };
      return json(200, { yazilan: 306 });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}
const ac = (ekran = <AcilisOnarimi />) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BildirimSaglayici>{ekran}</BildirimSaglayici></MemoryRouter></QueryClientProvider>);
const okundu = (cagrilar: { yol: string }[]) => waitFor(() => { expect(cagrilar.some((x) => x.yol === '/smartes/acilis-onarimi')).toBe(true); });
const yazmalar = (cagrilar: { yol: string }[]) => cagrilar.filter((x) => x.yol.endsWith('/yaz'));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Açılış devri onarımı (4679)', () => {
  it('satır emir, fason adım, adet, statü ve konumla görünür; onay penceresi sonraki işleri söyler; onayda görülen adet bir kez gider, satır düşer', async () => {
    const cagrilar = sunucu({ gorebilir: true, satirlar: [SATIR] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Açılış devri onarımı' });
    for (const m of ['ORN-00007', 'OP 30 Isıl işlem', '306', 'OP 20 Freze sonrası', 'ORN Freze']) expect(within(tablo).getByText(m)).toBeTruthy();
    expect(within(tablo).getByRole('link', { name: 'ORN-00007' }).getAttribute('href')).toBe('/uretim-emirleri/7');
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN-00007 OP 30: stoğa yaz' }));
    expect(yazmalar(cagrilar)).toHaveLength(0);
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toContain('OP 20 açılışta 399, fason sonrası 93 parça saymıştı.');
    expect(pencere.textContent).toContain('OP 40 sayımları bununla yazılmaz: OP 30 fasonunun gidişini, dönüşünü ve kalite kabulünü yazın, parçayı OP 40 istasyonuna teslim edin.');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Stoğa yaz' }));
    expect(await screen.findByText(/306 parça stoğa yazıldı/)).toBeTruthy();
    expect(yazmalar(cagrilar)).toEqual([{ yol: '/smartes/acilis-onarimi/yaz', yontem: 'POST', govde: { isEmriId: 31, adet: 306 }, kimlik: expect.any(String) }]);
    await waitFor(() => { expect(screen.queryByRole('table')).toBeNull(); });
  });

  it('vazgeçince yazılmaz; sunucu reddederse nedeni görünür ve liste yenilenir', async () => {
    const cagrilar = sunucu({ gorebilir: true, satirlar: [SATIR] }, { yaz: json(409, { kod: 'CAKISMA', mesaj: 'Yazılacak adet değişti; listeyi yenileyip yeniden bakın.' }) });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /stoğa yaz/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    expect(yazmalar(cagrilar)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /stoğa yaz/ }));
    const once = cagrilar.filter((x) => x.yol === '/smartes/acilis-onarimi').length;
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stoğa yaz' }));
    expect(await screen.findByText(/Yazılacak adet değişti/)).toBeTruthy();
    await waitFor(() => { expect(cagrilar.filter((x) => x.yol === '/smartes/acilis-onarimi').length).toBe(once + 1); });
  });

  it('elle yazılan, emre bağlı olmayan ve stoktan düşmemiş gidiş uyarısı satırda ve pencerede; engelli satırda düğme yok', async () => {
    sunucu({ gorebilir: true, satirlar: [
      { ...SATIR, adet: 226, elle: 80, emirsiz: '40', gidisEksigi: 100, sonrakiOpNo: null },
      { ...SATIR, isEmriId: 32, emirNo: 'ORN-00008', adet: null, miktar: null, statuAd: null, konumAd: null, engel: 'OP 20 açılışta 30, fason sonrası 45: sayılar tutarsız, stoğa yazılmaz.' },
    ] });
    ac();
    const UYARI = [/80 parça elle yazılmış, düşüldü/, /Emre bağlı olmayan 40 adet .* düşülmedi/, /100 parçası stoktan düşmemiş/];
    for (const u of UYARI) expect(await screen.findByText(u)).toBeTruthy();
    expect(screen.getByText(/sayılar tutarsız/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /stoğa yaz/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /stoğa yaz/ }));
    const pencere = await screen.findByRole('dialog');
    for (const u of UYARI) expect(within(pencere).getByText(u)).toBeTruthy();
    expect(pencere.textContent).toContain('Bekleyen sayımlar bununla yazılmaz: OP 30');
  });

  it('yönetici olmayana ve boş listede bölüm görünmez', async () => {
    for (const cevap of [{ gorebilir: false, satirlar: [] }, { gorebilir: true, satirlar: [] }]) {
      const cagrilar = sunucu(cevap);
      ac();
      await okundu(cagrilar);
      await waitFor(() => { expect(screen.queryByText('Açılış devri onarımı')).toBeNull(); });
      cleanup();
    }
  });

  it('SmartES yönetim sayfasında durur; ayar yazamayan kişi için uç hiç çağrılmaz', async () => {
    sunucu({ gorebilir: true, satirlar: [SATIR] });
    ac(<BaglantiDurumu />);
    expect(await screen.findByRole('table', { name: 'Açılış devri onarımı' })).toBeTruthy();
    cleanup();
    const cagrilar = sunucu({ gorebilir: true, satirlar: [SATIR] }, { islemler: ['sayfa.smartes'] });
    ac(<BaglantiDurumu />);
    await waitFor(() => { expect(cagrilar.some((x) => x.yol === '/smartes/gelenler')).toBe(true); });
    await waitFor(() => { expect(cagrilar.some((x) => x.yol === '/oturum')).toBe(true); });
    expect(cagrilar.some((x) => x.yol === '/smartes/acilis-onarimi')).toBe(false);
  });
});
