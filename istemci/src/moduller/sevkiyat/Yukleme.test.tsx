import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { GunPlaniCevabi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { IKINCI_MENU_TANIMLARI, ikinciMenuyuSuz, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { GUN_PLANI } from './test-verisi.ts';
import { Yukleme } from './Yukleme.tsx';

const DEPOCU: Kullanici = { id: 5, ad: 'Deneme Depocu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'stok.cikis'] };
const OKUYAN: Kullanici = { id: 6, ad: 'Deneme Okuyan', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kalem = (k: Partial<TumIsSatiri>): TumIsSatiri => ({
  anahtar: 'kalem:31', kalemId: 31, kaynak: 'urun', yon: 'gidis', asama: 'depoda', hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: 'Deneme mamul', adet: '3.0000', firmaId: null, firmaAd: null,
  noktaId: null, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: 1, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: '2026-10-08T08:00:00+03:00' },
  depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...k,
}) as TumIsSatiri;

function kur(kullanici: Kullanici, onayli: boolean) {
  const istekler: { yontem: string; yol: string }[] = [];
  const plan = { ...GUN_PLANI, onaylandi: onayli ? '2026-10-08T07:00:00+03:00' : null } as GunPlaniCevabi;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push({ yontem: ayar?.method ?? 'GET', yol });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/sevkiyat/planlar/')) return json(200, plan);
    if (yol.startsWith('/sevkiyat/tum-isler')) return json(200, { satirlar: [kalem({})] });
    if (yol === '/stok/depo-sevk/31/cikis') return json(200, { uyarilar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><Yukleme /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Yükleme sayfası (4085 a)', () => {
  it('depo çıkış yetkisi olmayana yükleme açılmaz, plan istenmez', async () => {
    const istekler = kur(OKUYAN, true);
    expect(await screen.findByText('Yükleme için depo çıkış yetkisi gerekir.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/sevkiyat/planlar/'))).toBe(false);
  });

  it('onaysız planda yükleme başlamaz', async () => {
    kur(DEPOCU, false);
    expect(await screen.findByText(/yükleme plan onaylanınca başlar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yüklendi +1' })).toBeNull();
  });

  it('onaylı planda duraklar araç sırasıyla; planlama düğmesi yok; Yüklendi +1 çıkışı onayla yazar', async () => {
    const istekler = kur(DEPOCU, true);
    const arac = await screen.findByRole('region', { name: 'Kamyonet 1' });
    const duraklar = within(arac).getAllByRole('listitem');
    // Rota sırası: iş 3'ün alışı (irsaliyesi bırakışta), iş 2 (alım, irsaliye gerekmez), iş 1 ile iş 3'ün bırakışı (aynı adres, tek durak; iş 3'ün no'su yok).
    expect(duraklar).toHaveLength(3);
    expect(within(duraklar[0]!).getByText('Alım: irsaliye bırakışta')).toBeTruthy();
    expect(within(duraklar[2]!).getByText('İrsaliye no: DENEME-1, 1 eksik')).toBeTruthy();
    expect(within(duraklar[1]!).getByText('Yola hazır')).toBeTruthy();
    expect(within(duraklar[1]!).queryByRole('button', { name: /Yüklendi|Durağı bitir/ })).toBeNull();
    expect(within(duraklar[2]!).getByText('0 / 1 kalem')).toBeTruthy();
    const ozet = screen.getByLabelText('Yükleme özeti');
    expect(within(ozet).getByText('yüklenecek durak').previousSibling?.textContent).toBe('1');
    expect(within(ozet).getByText('irsaliye no eksik').previousSibling?.textContent).toBe('1');
    for (const ad of [/Planı onayla/, /Otomatik dağıt/, /Yeni iş/, /Serbest bırak|Sevke gönder/]) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(within(duraklar[2]!).getByRole('button', { name: 'Yüklendi +1' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Çıkışı yaz' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/depo-sevk/31/cikis']));
  });
});

describe('Sevkiyat ikinci menüsü (4085 a)', () => {
  const SEVKIYAT_IKINCI_MENU = IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/sevkiyat')!;
  const gorunen = (islemler: readonly string[]) =>
    menuMaddeleri(ikinciMenuyuSuz(SEVKIYAT_IKINCI_MENU, islemler) ?? { ...SEVKIYAT_IKINCI_MENU, gruplar: [] }).map((m) => m.anahtar);
  it('planlama ve tanımlar sayfayı görene açık; Yükleme yalnız depo çıkışı olana', () => {
    expect(gorunen(['sayfa.sevkiyat', 'sevkiyat.oku'])).toEqual(['tum-isler', 'gunluk', 'tek-rota', 'noktalar', 'araclar', 'kontrol-listesi']);
    expect(gorunen(['sayfa.sevkiyat', 'sevkiyat.oku', 'stok.cikis'])).toEqual(['tum-isler', 'gunluk', 'tek-rota', 'yukleme', 'noktalar', 'araclar', 'kontrol-listesi']);
  });
  it('gruplar satın almadaki gibi ayrı: Planlama, Depo, Tanımlar', () => {
    expect(SEVKIYAT_IKINCI_MENU.gruplar.map((g) => g.baslik)).toEqual(['Planlama', 'Depo', 'Tanımlar']);
  });
});
