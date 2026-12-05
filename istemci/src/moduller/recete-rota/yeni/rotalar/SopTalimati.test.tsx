import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';

// 4209 A: Parça SOP'si Reçete ve Rota'nın rotalarından kaydedilir; talimat SOP'ta yerinde, rota uçlarıyla yazılır. Biçimler
// sözleşmeden (paylasilan/sozlesme/proses-sop.ts, rota.ts); örnek veri uydurmadır. Standart rotanın yürürlükteki revizyonu 31.

const islemler = vi.hoisted(() => ({ liste: ['proses.oku', 'rota.talimat-yaz'] as string[] }));
vi.mock('../../../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const adim = (baslik: string) => ({ sira: 1, baslik, metin: null, kontrol: 'yok', zorunlu: false, medyaSayisi: 0 });
const operasyon = (opNo: number, talimat: number | null) => ({
  opNo, ad: `ORN Op ${String(opNo)}`, fason: false, operasyonTipi: { id: 8, ad: 'CNC işleme' }, kaynak: talimat === null ? 'yok' : 'elle',
  varsayilan: null, talimat: talimat === null ? null : { surum: talimat, koken: null }, taslak: null, adimlar: talimat === null ? [] : [adim('Programı doğrula')],
});
const SOP = { malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' }, rota: { revizyon: 'A' }, operasyonlar: [operasyon(10, 1), operasyon(40, null)] };
const TALIMAT = {
  surumler: [{ surum: 1, metin: '', adimli: true, yazan: { id: 1, ad: 'ORN Yazan' }, yazma: '2026-01-02T08:00:00Z', koken: null,
    adimlar: [{ sira: 1, baslik: 'Programı doğrula', metin: 'ORN program', asama: 'uretim', kontrol: { tur: 'onay' }, zorunlu: true, medya: [], hedefSureDk: null }] }],
  taslak: null,
};
const URUN = {
  rotalar: [{ id: 3, standart: false }, { id: 4, standart: true }],
  revizyonlar: [{ id: 30, rotaId: 3, durum: 'yururlukte' }, { id: 31, rotaId: 4, durum: 'yururlukte' }, { id: 32, rotaId: 4, durum: 'taslak' }],
};
const SARTNAMELER = {
  adimlar: [{ opNo: 40, sartnameler: [{
    sira: 1, sartname: { id: 9, kod: 'ORN-SRT-04', ad: 'Delik toleransı' }, degerler: { derinlik: 12 }, eksikler: [], kapsamUyumsuz: false,
    yururlukte: { surumNo: 2, parametreler: [{ anahtar: 'derinlik', ad: 'Derinlik', tur: 'sayi', birim: 'mm', adimdaDegisir: true, varsayilan: null }] },
  }] }],
};

interface Istek { yol: string; govde: unknown }
function sunucuKur() {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') {
      istekler.push({ yol: `POST ${yol}`, govde: JSON.parse(String(istek.body)) });
      return json(200, yol.endsWith('talimat-taslak-kaydet') ? { ...TALIMAT, taslak: { ...TALIMAT.surumler[0], surum: 5, tabanSurum: 1 } } : TALIMAT);
    }
    istekler.push({ yol, govde: null });
    if (yol.startsWith('/proses/sop?')) return json(200, SOP);
    if (yol.startsWith('/rota/urunler/7/talimatlar/')) return json(200, yol.endsWith('/10') ? TALIMAT : { surumler: [], taslak: null });
    if (yol === '/rota/urunler/7') return json(200, URUN);
    if (yol === '/rota/revizyonlar/31/sartnameler') return json(200, SARTNAMELER);
    if (yol.startsWith('/rota/talimat-sablonlari')) return json(200, { sablonlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function cizdir(adres: string) {
  const sop = rotalar.find((r) => r.yol === '/proses/sop');
  if (sop === undefined) throw new Error('SOP rotası Reçete ve Rota rotalarında yok.');
  const Ekran = sop.ekran;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><Routes><Route path="*" element={<Ekran />} /></Routes></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const ayrinti = (op: number) => screen.getByRole('region', { name: `Op ${String(op)} talimatı` });

beforeEach(() => { islemler.liste = ['proses.oku', 'rota.talimat-yaz']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Parça SOP\'sinde yerinde talimat (4209 A)', () => {
  it('talimat SOP\'ta açılır; operasyonun yürürlükteki revizyondaki şartnameleri altında okunur', async () => {
    const istekler = sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=40');
    fireEvent.click(await within(await screen.findByRole('region', { name: 'Op 40 talimatı' })).findByRole('button', { name: 'Talimat yaz' }));
    expect(await within(ayrinti(40)).findByRole('button', { name: "Sürüm 1'i yayınla" })).toBeTruthy();
    const sartnameler = await within(ayrinti(40)).findByRole('region', { name: 'Şartnameler' });
    expect(await within(sartnameler).findByText('ORN-SRT-04 · Delik toleransı')).toBeTruthy();
    expect(within(sartnameler).getByText('Derinlik: 12 mm')).toBeTruthy();
    expect(within(sartnameler).getByText('Sürüm 2')).toBeTruthy();
    expect(istekler.map((i) => i.yol)).toContain('/rota/revizyonlar/31/sartnameler');
    expect(istekler.map((i) => i.yol)).toContain('/rota/urunler/7/talimatlar/40');
    fireEvent.click(within(ayrinti(40)).getByRole('button', { name: 'Vazgeç' }));
    expect(within(ayrinti(40)).getByRole('button', { name: 'Talimat yaz' })).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('POST'))).toBe(false);
  });

  it('yerinde yayınlama yeni sürümü yürürlükteki rotaya yazar (revizyon gönderilmez) ve SOP yeniden okunur', async () => {
    const istekler = sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=10');
    fireEvent.click(await within(await screen.findByRole('region', { name: 'Op 10 talimatı' })).findByRole('button', { name: 'Talimatı düzenle' }));
    fireEvent.click(await within(ayrinti(10)).findByRole('button', { name: "Sürüm 2'i yayınla" }));
    await screen.findByText(/2\. sürümü yayınlandı/);
    const yazilan = istekler.filter((i) => i.yol.startsWith('POST'));
    expect(yazilan.map((i) => i.yol)).toEqual(['POST /rota/urunler/7/talimat-taslak-kaydet', 'POST /rota/urunler/7/talimat-yayinla']);
    expect(yazilan[0]!.govde).toMatchObject({ opNo: 10, okunanSurum: 1, taslakSurum: null });
    expect(yazilan[1]!.govde).toEqual({ opNo: 10, taslakSurum: 5 });
    await vi.waitFor(() => { expect(istekler.filter((i) => i.yol.startsWith('/proses/sop?'))).toHaveLength(2); });
    expect(within(ayrinti(10)).getByRole('button', { name: 'Talimatı düzenle' })).toBeTruthy();
  });

  it('talimat yazamayan SOP\'u yalnız okur', async () => {
    islemler.liste = ['proses.oku'];
    sunucuKur();
    cizdir('/proses/sop?malzemeNo=7&op=10');
    await within(await screen.findByRole('region', { name: 'Op 10 talimatı' })).findByText('Programı doğrula');
    expect(within(ayrinti(10)).queryByRole('button', { name: 'Talimatı düzenle' })).toBeNull();
  });
});
