import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, OnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { listedenSec } from './secim-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';
import { TEK_KATEGORI } from './kategori-test-ortak.ts';

// 4680: emre bağlı kalemde "Emre rezerve et" işaretli gelir ve kaldırılabilir. Veri uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const EMIRLER = { emirler: [31, 32].map((id) => ({ id, emirNo: `ORN-UE-00${String(id)}`, parcaNo: `ORN-P-${String(id)}`, parcaAd: 'ORN parça', proje: null })) } satisfies AcikEmirlerCevabi;
const plan = (miktar: number): OnTalep => ({
  kaynak: 'plan', malzeme: { no: 7, kod: 'ORN-MLZ-0007', ad: 'ORN rulman' }, miktar, birim: 'adet', gerekenTarih: '2026-12-28',
  emirler: [], stokBilinmiyor: false, hesap: { eksik: miktar, siparis: 0, talep: 0, yoksayilan: 0 },
});
const kalem = (n: number, ek: Partial<Talebim['kalemler'][number]> = {}): Talebim['kalemler'][number] => ({
  id: `00000000-0000-4000-8000-0000000000a${String(n)}`, ad: `ORN kalem ${String(n)}`, miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, aciklama: '', malzemeNo: 7, ...ek,
});
const talep = (kalemler: Talebim['kalemler'], uretimEmriNo: string | null): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: '2026-12-28', olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo, kaynak: 'elle', surum: 1, duzenlenebilir: true, kalemler,
});

interface Kalem { id?: string | null; emreRezerve?: boolean; uretimEmriId?: number | null }
function kur(ozellik: Parameters<typeof TalepAc>[0]): { kalemler: Kalem[] }[] {
  const gonderilen: { kalemler: Kalem[] }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol.endsWith('/hizli-ac') || yol.endsWith('/talebimi-duzenle')) { gonderilen.push(JSON.parse(String(istek?.body)) as { kalemler: Kalem[] }); return json(200, talep([], null)); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc {...ozellik} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return gonderilen;
}
const kutu = (n = 1) => within(screen.getByRole('listitem', { name: `Kalem ${String(n)}` })).getByLabelText('Emre rezerve et') as HTMLInputElement;
const gonder = async (gonderilen: { kalemler: Kalem[] }[], dugme: string) => {
  fireEvent.click(screen.getByRole('button', { name: dugme }));
  await waitFor(() => expect(gonderilen).toHaveLength(1));
  return gonderilen[0]!.kalemler;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4680: talepte Emre rezerve et', () => {
  it('üretim emrinden açılan talepte işaretli gelir; kaldırılınca yalnız o kalem işaretsiz gider', async () => {
    const taslak = [plan(4), plan(6)];
    const g = kur({ taslak, taslakEmri: 31 });
    await waitFor(() => expect([kutu(1).checked, kutu(1).disabled]).toEqual([true, false]));
    fireEvent.click(kutu(2));
    expect([kutu(1).checked, kutu(2).checked]).toEqual([true, false]);
    expect((await gonder(g, 'Talebi gönder')).map((k) => k.emreRezerve)).toEqual([undefined, false]);
  });

  it('doğrudan açılan talepte emir seçilene kadar kapalı ve boş; emir seçilince işaretli olur, emir kalkınca gönderilmez', async () => {
    const taslak = [plan(4)];
    const g = kur({ taslak });
    expect([kutu().checked, kutu().disabled]).toEqual([false, true]);
    await listedenSec(screen.getByLabelText('Kalemin üretim emri'), /^ORN-UE-0032/);
    expect([kutu().checked, kutu().disabled]).toEqual([true, false]);
    await listedenSec(screen.getByLabelText('Kalemin üretim emri'), 'Bağlı değil');
    expect([kutu().checked, kutu().disabled]).toEqual([false, true]);
    expect((await gonder(g, 'Talebi gönder'))[0]).not.toHaveProperty('emreRezerve');
  });

  it('hizmet talebinde işaret yoktur', async () => {
    kur({});
    expect(screen.getByLabelText('Emre rezerve et')).toBeTruthy();
    fireEvent.click((await screen.findByRole('button', { name: 'Hizmet' })));
    expect(screen.queryByLabelText('Emre rezerve et')).toBeNull();
  });

  it('emre bağlı hizmet talebi düzenlenirken işaret gönderilmez', async () => {
    const emir = { uretimEmriId: 31, uretimEmriNo: 'ORN-UE-0031' };
    const g = kur({ duzenlenen: talep([kalem(1, { ...emir, uygulanan: 'ORN parça' })], 'ORN-UE-0031') });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Değişiklikleri kaydet/ })).toBeTruthy());
    expect(screen.queryByLabelText('Emre rezerve et')).toBeNull();
    expect((await gonder(g, 'Değişiklikleri kaydet'))[0]).not.toHaveProperty('emreRezerve');
  });

  it('düzenlemede kayıtlı işaret gelir ve değiştirilebilir; eklenen kalem talebin emrini işaretli alır', async () => {
    const emir = { uretimEmriId: 31, uretimEmriNo: 'ORN-UE-0031' };
    const duzenlenen = talep([kalem(1, { ...emir, emreRezerve: false }), kalem(2, emir)], 'ORN-UE-0031');
    const g = kur({ duzenlenen });
    await waitFor(() => expect([kutu(1).checked, kutu(2).checked]).toEqual([false, true]));
    expect([kutu(1).disabled, (screen.getAllByLabelText('Kalemin üretim emri')[0] as HTMLButtonElement).disabled]).toEqual([false, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect([kutu(3).checked, kutu(3).disabled]).toEqual([true, false]);
    fireEvent.click(screen.getByRole('button', { name: /Kalem 3.*(sil|çıkar)/i }));
    fireEvent.click(kutu(1));
    fireEvent.click(kutu(2));
    expect((await gonder(g, 'Değişiklikleri kaydet')).map((k) => k.emreRezerve)).toEqual([true, false]);
  });
});
