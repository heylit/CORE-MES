import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { IslerimCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { miniPanolar } from '../../ortak/rota/mini-pano.ts';

const pano = miniPanolar.find((p) => p.anahtar === 'uretim-terminali')!;
const Ekran = pano.ekran; const Serit = pano.serit!;
type Is = IslerimCevabi['isler'][number];
const AN = Date.parse('2026-03-04T10:00:00+03:00');
const is = (ek: Partial<Is> = {}): Is => ({
  emirId: 1, emirNo: 'ORN-UE-1', isEmriId: 11, opNo: 10, istasyon: 'ORN-IST', istasyonAd: 'ORN Gizli İstasyon', mc: 'ORN-CNC-1', makineAd: 'ORN Gizli Kişi tezgâhı',
  giris: new Date(AN - 80 * 60_000).toISOString(), hedef: 50, yapilan: 12, ...ek,
});
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(AN); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

let cevap: () => Response;
function ac(isler: Is[] | null) {
  const ver = (l: Is[] | null) => () => (l === null ? new Response(JSON.stringify({ kod: 'IC_HATA', mesaj: 'Hata' }), { status: 500 }) : new Response(JSON.stringify({ isler: l })));
  cevap = ver(isler);
  vi.stubGlobal('fetch', async () => cevap());
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MemoryRouter><div data-testid="pano"><Ekran /></div><div data-testid="serit"><Serit /></div></MemoryRouter></QueryClientProvider>);
  return async (l: Is[] | null) => { cevap = ver(l); await act(() => istemci.invalidateQueries()); };
}
const satirlar = () => screen.getAllByRole('listitem').map((s) => [...s.querySelectorAll('b, small')].map((x) => x.textContent));
const serit = () => screen.getByTestId('serit').textContent;

describe('Üretim Terminali widget\'ı (5645 T6)', () => {
  it('tek iş: makine, emir ve operasyon no, süre, yapılan ve hedef; küçük biçimde sayaç', async () => {
    ac([is()]);
    await screen.findByRole('list');
    expect(satirlar()).toEqual([['ORN-CNC-1', '12 / 50', 'ORN-UE-1 · OP 10', '1 sa 20 dk']]);
    expect(serit()).toBe('12 / 50');
    expect(screen.getByRole('link').getAttribute('href')).toBe('/uretim-terminali');
  });

  it('üç iş ayrı satırdadır; iki makinede çalışan iş tek satır olur, adedi iki kez okunmaz', async () => {
    ac([is(), is({ mc: 'ORN-CNC-2' }), is({ isEmriId: 12, opNo: 20, mc: null, yapilan: 0, hedef: 48 }), is({ emirId: 2, emirNo: 'ORN-UE-2', isEmriId: 21, mc: 'ORN-CNC-3' })]);
    await screen.findByRole('list');
    expect(satirlar().map((s) => s.slice(0, 3))).toEqual([
      ['ORN-CNC-1, ORN-CNC-2', '12 / 50', 'ORN-UE-1 · OP 10'], ['ORN-IST', '0 / 48', 'ORN-UE-1 · OP 20'], ['ORN-CNC-3', '12 / 50', 'ORN-UE-2 · OP 10'],
    ]);
    expect(serit()).toBe('3iş');
  });

  it('küçük biçimde iki işin sayacı makinesiyle durur, dar yer için iş adedi de vardır', async () => {
    ac([is(), is({ emirId: 2, emirNo: 'ORN-UE-2', isEmriId: 21, mc: 'ORN-CNC-3', yapilan: 7, hedef: 9 })]);
    await screen.findByRole('list');
    expect(document.querySelector('.tc-tmp-ikili')?.textContent).toBe('12 / 50ORN-CNC-17 / 9ORN-CNC-3');
    expect(document.querySelector('.tc-tmp-dar')?.textContent).toBe('2iş');
  });

  it('makinelere bölünmüş işte sayının işin toplamı olduğu yazar (V4)', async () => {
    ac([is({ bolunmus: true, yapilan: 60, hedef: 100 })]);
    await screen.findByRole('list');
    expect(satirlar()).toEqual([['ORN-CNC-1', '60 / 100', 'ORN-UE-1 · OP 10 · işin toplamı', '1 sa 20 dk']]);
    expect(serit()).toBe('60 / 100toplam');
    cleanup();
    ac([is({ bolunmus: true }), is({ emirId: 2, isEmriId: 21, mc: 'ORN-CNC-3' })]);
    await screen.findByRole('list');
    expect(serit()).toBe('2iş');
  });

  it('aynı iş emri iki istasyonda çalışıyorsa iki satır kalır; hedefi sıfır olanın çubuğu yoktur', async () => {
    ac([is(), is({ istasyon: 'ORN-IST-2', mc: 'ORN-CNC-9' }), is({ emirId: 2, isEmriId: 21, hedef: 0, yapilan: 0 })]);
    await screen.findByRole('list');
    expect(satirlar().map((s) => [s[0], s[1]])).toEqual([['ORN-CNC-1', '12 / 50'], ['ORN-CNC-9', '12 / 50'], ['ORN-CNC-1', '0 / 0']]);
    expect(document.querySelectorAll('.tc-tmp-oran')).toHaveLength(2);
  });

  it('bilinmeyen hedef ve sayı tiredir, eski sunucunun göndermediği alan da; sıfır uydurulmaz', async () => {
    const { hedef: _h, yapilan: _y, ...eski } = is({ emirId: 3, isEmriId: null, opNo: null });
    ac([is({ hedef: null }), eski]);
    await screen.findByRole('list');
    expect(satirlar().map((s) => s[1])).toEqual(['12 / —', '— / —']);
    expect(document.querySelector('.tc-tmp-oran')).toBeNull();
  });

  it('iş yoksa bunu söyler; okunamazsa "çalışan iş yok" demez', async () => {
    ac([]);
    expect(await screen.findByText('Çalışan işiniz yok.')).toBeTruthy();
    expect(serit()).toBe('0iş');
    cleanup();
    ac(null);
    expect(await screen.findByText('Alınamadı')).toBeTruthy();
    expect(serit()).toBe('—');
  });

  it('pencere açıkken biten ya da duraklatılan iş sonraki okumada düşer; okuma düşerse son hâl kalır (T22)', async () => {
    const oku = ac([is(), is({ emirId: 2, emirNo: 'ORN-UE-2', isEmriId: 21 })]);
    await screen.findByRole('list');
    await oku([is({ yapilan: 13 })]);
    await waitFor(() => { expect(satirlar().map((s) => s[1])).toEqual(['13 / 50']); });
    await oku(null);
    // Hata ekrana bir sonraki turda iner.
    await act(() => new Promise<void>((r) => { setTimeout(r, 30); }));
    expect(satirlar()).toHaveLength(1);
  });

  it('makine ve istasyon adı yazılmaz, yalnız kodları (T10)', async () => {
    ac([is()]);
    await screen.findByRole('list');
    expect(document.body.innerHTML).not.toMatch(/Gizli/);
  });

  it('yalnız Arkon rolü olan terminal kullanıcısına açılır: rolsüz kişi uçta ret alırdı (T4)', () => {
    expect([pano.islem, pano.gerekBiri?.includes('arkon.operator'), pano.gerekBiri?.includes('arkon.yansima-oku' as never)]).toEqual(['sayfa.uretim-terminali', true, false]);
  });
});
