import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici, Dugme } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { OkutarakSayim } from './OkutarakSayim.tsx';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { goturulenMetni } from './SayimTablosu.tsx';
import { DEPOCU, json, sunucuKur, type Istek } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const CIKIS = '/stok/cikis', SAYIM = '/stok/sayim';
const metni = 'ORN istasyonundaki 2 adet sevkiyat alanına götürüldü, depo teslim almadı. Yazarsanız bu parçalar da azalır.';
const sorar = () => json(409, { kod: 'ONAY_GEREKLI', mesaj: metni, ayrinti: { goturulen: { adet: 2 } } });
const gidenler = (l: Istek[], yol: string) => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde);
const soru = () => screen.findByRole('dialog', { name: 'Parça götürüldü, teslim alınmadı' });
const bas = (kap: HTMLElement, ad: string) => fireEvent.click(within(kap).getByRole('button', { name: ad }));
function ciz(ekran: ReactElement, oturum = true) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  if (oturum) istemci.setQueryData(anahtarlar.oturum, { kullanici: DEPOCU });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
function Cikis() {
  const c = useStokKomutu((x: { miktar: string }) => korumaliPost(CIKIS, x), 'Çıkış yazıldı.');
  return <><Dugme onClick={() => c.komut.mutate({ miktar: '4' })}>Çık</Dugme>{c.onayPenceresi}</>;
}

describe('götürülmüş, teslim alınmamış parça (5415)', () => {
  it('sunucunun iletisiyle sorar; onaylanınca aynı gövde onayla gider', async () => {
    const cevaplar = [sorar(), json(200, {})];
    const istekler = sunucuKur(DEPOCU, { [`POST ${CIKIS}`]: () => cevaplar.shift()! });
    ciz(<Cikis />);
    fireEvent.click(screen.getByRole('button', { name: 'Çık' }));
    expect(within(await soru()).getByText(metni)).toBeTruthy();
    bas(await soru(), 'Yine de yaz');
    expect(await screen.findByText('Çıkış yazıldı.')).toBeTruthy();
    expect(gidenler(istekler, CIKIS)).toEqual([{ miktar: '4' }, { miktar: '4', goturulenOnayi: true }]);
  });

  it('vazgeçilince hiçbir şey yazılmaz', async () => {
    const istekler = sunucuKur(DEPOCU, { [`POST ${CIKIS}`]: sorar });
    ciz(<Cikis />);
    fireEvent.click(screen.getByRole('button', { name: 'Çık' }));
    bas(await soru(), 'Vazgeç');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gidenler(istekler, CIKIS)).toHaveLength(1);
  });

  it('okutarak sayımda da sorar; onaylanınca sayım onayla yinelenir', async () => {
    const istekler = sunucuKur(DEPOCU, {});
    const goz = { tur: 'konum', sonHareketId: 90, bakiyeler: [], konum: { id: 41, kod: 'A-01-1', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', aktif: true, satirSayisi: 0, surum: 1 } };
    const lot = { tur: 'lot', parti: { id: 7, lotNo: 'LT-7', etiket: 'LT-7' }, toplam: '10', bakiyeler: [],
      ozet: { id: 1, tur: 'hammadde', kod: 'HM-1', ad: 'Deneme 1', onayDurumu: 'onayli', kullanilabilir: true, birim: 'adet' } };
    const sayim = [sorar(), json(200, { hareketIdler: [], farkSayisi: 1, onayaGiden: 0 })];
    vi.mocked(fetch).mockImplementation(async (adres, secenek) => {
      const yol = String(adres).replace('/api', '');
      istekler.push({ yontem: secenek?.method ?? 'GET', yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined });
      if (yol === '/oturum') return json(200, { kullanici: DEPOCU });
      if (yol.startsWith('/stok/kod-coz')) return json(200, yol.includes('LOC') ? goz : lot);
      return yol === SAYIM ? sayim.shift()! : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    });
    ciz(<OkutarakSayim gomulu />, false);
    for (const kod of ['LOC:A-01-1', 'LOT:LT-7']) {
      const alan = await screen.findByLabelText('Kod');
      fireEvent.change(alan, { target: { value: kod } });
      fireEvent.submit(alan.closest('form')!);
      await waitFor(() => expect((alan as HTMLInputElement).value).toBe(''));
    }
    fireEvent.click(await screen.findByRole('button', { name: /Sayımı kaydet \(1 göz\)/ }));
    bas(await soru(), 'Yine de yaz');
    await waitFor(() => expect(gidenler(istekler, SAYIM)).toHaveLength(2));
    const [ilk, ikinci] = gidenler(istekler, SAYIM) as object[];
    expect(ikinci).toEqual({ ...ilk, goturulenOnayi: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sayım satırı götürülen miktarı ve ne yapılacağını yazar', () => {
    expect(goturulenMetni('2.000')).toBe('2 sevkiyat alanına götürüldü, depo teslim almadı. Önce depo teslim alsın.');
  });
});
