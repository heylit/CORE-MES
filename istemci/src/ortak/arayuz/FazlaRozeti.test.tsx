import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { FazlaAyrintisiCevabi, FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { anahtarlar } from '../veri/anahtarlar.ts';
import { BildirimSaglayici } from './Bildirim.tsx';
import { FazlaRozeti, type FazlaHedefi } from './FazlaRozeti.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const OZET: FazlaOzeti = { istenen: '7', gerceklesen: '14', birim: 'adet', fazla: '7', bildirilen: 0, durum: 'acik', kabul: null };
const AYRINTI: FazlaAyrintisiCevabi = {
  belgeNo: 'ORN-SA-1', kalemAdi: 'ORN mil', firmaAd: 'ORN Tedarik', ozet: OZET, bildirimIdler: [],
  hareketler: [
    { anahtar: 'teslim:2', tur: 'teslim', belgeNo: 'ORN-MK-2', malKabulId: 82, miktar: '7', birim: 'adet', zaman: '2026-12-23T08:00:00.000Z', kisiAd: 'ORN Depocu', engel: null },
    { anahtar: 'teslim:1', tur: 'teslim', belgeNo: 'ORN-MK-1', malKabulId: 81, miktar: '7', birim: 'adet', zaman: '2026-12-22T08:00:00.000Z', kisiAd: 'ORN Depocu', engel: 'ORN engel nedeni.' },
  ],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
function goster({ islemler = ['stok.giris', 'stok.geri-al', 'sayfa.stok'], ozet = OZET as FazlaOzeti | null, ayrinti = AYRINTI, hedef = { siparisSatirId: 41 } as FazlaHedefi, dogru = () => json(200, { ...AYRINTI, ozet: { ...OZET, durum: 'kabul' } }) } = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  const oku = vi.fn(() => json(200, ayrinti));
  vi.stubGlobal('fetch', vi.fn(async (yol: string, ayar?: RequestInit) => {
    istekler.push({ yontem: ayar?.method ?? 'GET', yol: String(yol), govde: ayar?.body === undefined ? null : JSON.parse(String(ayar.body)) });
    return ayar?.method === 'POST' ? dogru() : oku();
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(anahtarlar.oturum, { islemler });
  const satir = vi.fn(), degisti = vi.fn();
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
    <div onClick={satir}><FazlaRozeti ozet={ozet} hedef={hedef} ad="ORN mil" degisti={degisti} /></div>
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { istemci, istekler, oku, satir, degisti };
}
const ac = async () => { fireEvent.click(screen.getByRole('button', { name: 'ORN mil: Fazla +7 adet. Ayrıntı' })); return within(await screen.findByRole('dialog', { name: 'ORN-SA-1: fazla' })); };

const SEVK: FazlaAyrintisiCevabi = {
  belgeNo: 'ORN-SS-1', kalemAdi: 'ORN mil', firmaAd: 'ORN Alıcı', ozet: OZET, bildirimIdler: [31, 32],
  teslimler: [{ teslim: '2/3', istenen: '4', gerceklesen: '7', fazla: '3' }],
  hareketler: [
    { anahtar: 'sevk:32', tur: 'sevk', belgeNo: null, malKabulId: null, miktar: '4', birim: 'adet', zaman: '2026-12-23T08:00:00.000Z', kisiAd: 'ORN Sevkiyatçı', engel: null, sevk: { is: { id: 9, tarih: '2026-12-24', durum: 'planlandi' }, cikti: false, emirNo: 'ORN-UE-5/1', teslim: '2/3' } },
    { anahtar: 'sevk:31', tur: 'sevk', belgeNo: null, malKabulId: null, miktar: '10', birim: 'adet', zaman: '2026-12-22T08:00:00.000Z', kisiAd: null, engel: 'ORN çıkış yapıldı.', sevk: { is: null, cikti: true, emirNo: null, teslim: null } },
  ],
};
describe('satış ve sevkiyat tarafı (4827)', () => {
  it('sevk hareketini gün, durum, teslim ve emriyle yazar; bağ sevk işini emir ya da sipariş no ile açar', async () => {
    const { istekler } = goster({ hedef: { satisSatirId: 7 }, ayrinti: SEVK, islemler: ['sevkiyat.oku', 'sevkiyat.is-yaz', 'sayfa.sevkiyat'] });
    fireEvent.click(screen.getByRole('button', { name: 'ORN mil: Fazla +7 adet. Ayrıntı' }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-SS-1: fazla' }));
    expect(istekler[0]!.yol).toMatch(/\/sevkiyat\/fazla\?satisSatirId=7$/);
    expect(p.getByText('Sevke alınan')).toBeTruthy();
    expect(p.getByText('Teslim 2/3: 4 istendi, 7 sevke alındı, 3 fazla.')).toBeTruthy();
    const [bir, iki] = within(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' })).getAllByRole('listitem');
    expect(bir!.textContent).toContain('24.12.2026 sevki, araca verildi');
    expect(bir!.textContent).toContain('Teslim 2/3 · Emir ORN-UE-5/1');
    expect(iki!.textContent).toContain('Firma alır, depodan çıktı');
    expect(iki!.textContent).toContain('ORN çıkış yapıldı.');
    expect([bir!, iki!].map((x) => within(x).getByRole('link').getAttribute('href'))).toEqual([
      '/sevkiyat/tum-isler?ara=ORN-UE-5%2F1&gorunum=sevkiyat', '/sevkiyat/tum-isler?ara=ORN-SS-1&gorunum=sevkiyat',
    ]);
    expect(p.getByText(/sevk işini iptal edip doğru adetle yeniden açın/)).toBeTruthy();
  });

  it('"Fazla doğru" görülen fazlayı ve sevk kalemlerini gönderir; sipariş ve sevkiyat ekranları yeniden okunur', async () => {
    const { istekler, istemci } = goster({ hedef: { satisSatirId: 7 }, ayrinti: SEVK, islemler: ['sevkiyat.oku', 'sevkiyat.is-yaz'] });
    const yenile = vi.spyOn(istemci, 'invalidateQueries');
    fireEvent.click(screen.getByRole('button', { name: /Ayrıntı/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fazla doğru' }));
    await waitFor(() => expect(yenile.mock.calls.map(([x]) => x?.queryKey)).toEqual([['sevkiyat'], ['siparisler', 'siparis']]));
    expect(istekler.find((x) => x.yontem === 'POST')).toMatchObject({ yol: expect.stringMatching(/\/sevkiyat\/fazla\/dogru$/) as string, govde: { satisSatirId: 7, fazla: '7', bildirimIdler: [31, 32] } });
  });

  it('satışçı görür, kabul edemez ve sevkiyat bağı görmez; mal kabul yetkisi satış fazlasını açmaz', async () => {
    goster({ hedef: { satisSatirId: 7 }, ayrinti: SEVK, islemler: ['siparisler.oku', 'stok.geri-al'] });
    fireEvent.click(screen.getByRole('button', { name: /Ayrıntı/ }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-SS-1: fazla' }));
    expect(p.getByText(/sevk işi yazma yetkisi olan kişi yapar/)).toBeTruthy();
    expect([p.queryByRole('button', { name: 'Fazla doğru' }), p.queryByRole('link')]).toEqual([null, null]);
    cleanup();
    goster({ hedef: { satisSatirId: 7 }, ayrinti: SEVK, islemler: ['stok.giris', 'stok.geri-al'] });
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('fazla rozeti ve penceresi (4827)', () => {
  it('fazla yoksa çizilmez; okuma yetkisi olmayana yalnız yazıdır', () => {
    goster({ ozet: null });
    expect(screen.queryByText(/Fazla/)).toBeNull();
    cleanup();
    goster({ islemler: ['sayfa.stok'] });
    expect(screen.getByText('Fazla +7 adet')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pencere fazlayı oluşturan kayıtları, belge bağını ve düzeltme engelini gösterir; satırın tıklaması çalışmaz', async () => {
    const { satir, istekler } = goster();
    const p = await ac();
    expect(satir).not.toHaveBeenCalled();
    expect(istekler[0]!.yol).toMatch(/\/stok\/fazla\?siparisSatirId=41$/);
    const [bir, iki] = within(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' })).getAllByRole('listitem');
    expect(within(bir!).getByRole('link').getAttribute('href')).toBe('/stok/mal-kabul/82');
    expect(bir!.textContent).toContain('ORN Depocu');
    expect(iki!.textContent).toContain('ORN engel nedeni.');
    fireEvent.click(p.getByText('ORN Tedarik'));
    expect(satir).not.toHaveBeenCalled();
  });

  it('4829: tedarikçiye iade eksi satırla yazılır ve "düzeltin" yolu sayılmaz', async () => {
    const iade = { ...AYRINTI.hareketler[1]!, anahtar: 'iade:1', tur: 'iade' as const, miktar: '3', engel: null };
    goster({ ayrinti: { ...AYRINTI, hareketler: [iade, { ...AYRINTI.hareketler[1]! }] } });
    const p = await ac();
    const [bir] = within(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' })).getAllByRole('listitem');
    expect(bir!.textContent).toContain('-3 adet');
    expect(bir!.textContent).toContain('tedarikçiye iade');
    expect(p.queryByText(/düzelt/i)).toBeNull();
  });

  it('"Fazla doğru" kişinin gördüğü sayıyı ve notu gönderir; ekran verisini yeniden okur', async () => {
    const { istekler, degisti } = goster();
    const p = await ac();
    fireEvent.change(p.getByRole('textbox', { name: /Not/ }), { target: { value: ' ORN yedek gönderdi ' } });
    fireEvent.click(p.getByRole('button', { name: 'Fazla doğru' }));
    await waitFor(() => expect(degisti).toHaveBeenCalledTimes(1));
    expect(istekler.find((x) => x.yontem === 'POST')!.govde).toEqual({ siparisSatirId: 41, fazla: '7', bildirimIdler: [], aciklama: 'ORN yedek gönderdi' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('fazla arada değiştiyse pencere açık kalır ve yeni sayı okunur', async () => {
    const { oku, degisti } = goster({ dogru: () => json(409, { hata: { kod: 'CAKISMA', ileti: 'Fazla bu arada değişti.' } }) });
    const p = await ac();
    oku.mockImplementation(() => json(200, { ...AYRINTI, ozet: { ...OZET, gerceklesen: '15', fazla: '8' } }));
    fireEvent.click(p.getByRole('button', { name: 'Fazla doğru' }));
    expect(await p.findByText('8 adet')).toBeTruthy();
    expect(degisti).not.toHaveBeenCalled();
  });

  it('düzeltme yetkisi olmayan görür ama kabul edemez; stok sayfasına giremeyen belgeye bağ görmez', async () => {
    goster({ islemler: ['satin-alma.oku'] });
    const p = await ac();
    expect(p.queryByRole('button', { name: 'Fazla doğru' })).toBeNull();
    expect(p.queryByRole('textbox')).toBeNull();
    expect(p.queryByRole('link')).toBeNull();
    expect(p.getByText('ORN-MK-2')).toBeTruthy();
    expect(p.queryByText(/Fazla doğru/)).toBeNull();
    expect(p.getByText(/yetkisi olan kişi yapar/)).toBeTruthy();
  });
});
