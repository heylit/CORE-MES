import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { TezgahSeridi } from './TezgahSeridi.tsx';

const BOS = { durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null } as const;

function ac(cevap: MakineSeridiCevabi, makineKodu: string | null = 'ORN-M-1') {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => { istekler.push(a); return new Response(JSON.stringify(cevap), { status: 200 }); }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Kardeş öğe terminalin geri kalanını temsil eder: şerit çizimde hata atarsa ağaçla birlikte o da düşer.
  render(<QueryClientProvider client={istemci}><p>ORN kardeş</p><TezgahSeridi makineKodu={makineKodu} /></QueryClientProvider>);
  // Cevap işlenip bileşen yeniden çizildikten sonra bakılır (yalnız istek gitti diye değil).
  const cizildi = async () => {
    await waitFor(() => expect(istemci.getQueryState(['tezgah-seridi', makineKodu])?.status).toBe('success'));
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
  };
  return { istekler, cizildi };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Üretim Terminali tezgâh şeridi (kart 4399 D1 iskelet)', () => {
  it('eşlenmemiş makinede şerit yok; istek makine koduyla gider', async () => {
    const { istekler, cizildi } = ac({ esli: false, cihazAdi: null, ...BOS, durum: 'calisiyor' });
    await cizildi();
    expect(istekler.some((a) => a.endsWith('/tezgah-baglantisi/makine-seridi/ORN-M-1'))).toBe(true);
    expect(document.querySelector('.tc-tezgah-seridi')).toBeNull();
  });
  it('eşli ama durum bilinmiyorsa şerit yok (terminal bugünkü gibi)', async () => {
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { cizildi } = ac({ esli: true, cihazAdi: 'ORN-T01', ...BOS });
    await cizildi();
    expect(document.querySelector('.tc-tezgah-seridi')).toBeNull();
    expect(screen.getByText('ORN kardeş')).toBeTruthy();
    expect(hata).not.toHaveBeenCalled();
  });
  it('durum gelince şerit adıyla görünür', async () => {
    ac({ esli: true, cihazAdi: 'ORN-T01', ...BOS, durum: 'calisiyor' });
    await waitFor(() => expect(document.querySelector('section[aria-label="Tezgâh"]')?.getAttribute('data-durum')).toBe('calisiyor'));
  });
  it('makine kodu yoksa istek gitmez', async () => {
    const { istekler } = ac({ esli: true, cihazAdi: 'ORN-T01', ...BOS, durum: 'calisiyor' }, null);
    await new Promise((r) => { setTimeout(r, 20); });
    expect(istekler).toEqual([]);
  });
});
