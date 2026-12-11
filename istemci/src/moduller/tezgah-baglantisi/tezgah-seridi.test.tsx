import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { cevrimMetni, sureMetni, TezgahSeridi } from './TezgahSeridi.tsx';

const BOS = {
  durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false, sonCevrimSn: null, isEmriId: null,
  yazilabilir: false,
} as const;
const CALISAN: MakineSeridiCevabi = {
  esli: true, cihazAdi: 'ORN-T01', durum: 'calisiyor', program: 'ORN-P-1-OP10.H', alarm: null, tezgah: 12, terminal: 12, fark: 0, durumSn: 754, okunduSn: 2,
  eski: false, sonCevrimSn: 92, isEmriId: 7, yazilabilir: false,
};

function ac(cevap: MakineSeridiCevabi | (() => MakineSeridiCevabi), ek: { makineKodu?: string | null; isEmriId?: number | null; iyiYaz?: (n: number) => boolean } = {}) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    istekler.push(a);
    return new Response(JSON.stringify(typeof cevap === 'function' ? cevap() : cevap), { status: 200 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const g = render(
    <QueryClientProvider client={istemci}>
      <TezgahSeridi makineKodu={ek.makineKodu === undefined ? 'ORN-M-1' : ek.makineKodu} isEmriId={ek.isEmriId ?? null} iyiYaz={ek.iyiYaz} />
    </QueryClientProvider>,
  );
  return { istekler, istemci, g };
}
const serit = () => document.querySelector('section[aria-label="Tezgâh"]');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Üretim Terminali tezgâh şeridi (kart 4399)', () => {
  it('eşlenmemiş makinede şerit yok; istek makine koduyla gider', async () => {
    const { istekler } = ac({ esli: false, cihazAdi: null, ...BOS });
    await waitFor(() => expect(istekler.some((a) => a.endsWith('/tezgah-baglantisi/makine-seridi/ORN-M-1'))).toBe(true));
    expect(serit()).toBeNull();
  });
  it('eşli ama okuması yoksa şerit yok (terminal bugünkü gibi)', async () => {
    const { istekler } = ac({ esli: true, cihazAdi: 'ORN-T01', ...BOS });
    await waitFor(() => expect(istekler.length).toBeGreaterThan(0));
    expect(serit()).toBeNull();
  });
  it('makine kodu yoksa istek gitmez', async () => {
    const { istekler } = ac(CALISAN, { makineKodu: null });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(istekler).toEqual([]);
  });
  it('çalışan tezgâh: durum ve süresi, program, tezgâh sayısı, fark, son çevrim', async () => {
    ac(CALISAN);
    await waitFor(() => expect(serit()?.getAttribute('data-durum')).toBe('calisiyor'));
    const m = serit()!.textContent!;
    for (const p of ['Çalışıyor', '12 dk', 'ORN-P-1-OP10.H', 'Tezgâh12', 'Fark0', 'Son çevrim1:32']) expect(m).toContain(p);
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('alarm metni şeritte (4397: çalışırken gelen ileti de); eksi fark yazılamaz, düğme yok', async () => {
    ac({ ...CALISAN, alarm: 'ORN-ILETI 1', fark: -2 });
    await waitFor(() => expect(serit()?.textContent).toContain('ORN-ILETI 1'));
    expect(serit()?.getAttribute('data-ton')).toBe('run');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('okuma eskidiyse ya da bağlantı yoksa son okuma ve "sayım terminalden sürer"; düğme yok', async () => {
    ac({ ...CALISAN, eski: true, okunduSn: 125, fark: 3, yazilabilir: true }, { isEmriId: 7, iyiYaz: () => true });
    await waitFor(() => expect(serit()?.textContent).toContain('Son okuma 2 dk önce'));
    expect(serit()?.textContent).toContain('Sayım terminalden sürer');
    expect(serit()?.getAttribute('data-ton')).toBe('idle');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('"N iyi yaz" terminalin toplu girişini N ile çağırır; sayı sunucuya ulaşana kadar düğme gizli', async () => {
    let cevap: MakineSeridiCevabi = { ...CALISAN, tezgah: 15, fark: 3, yazilabilir: true };
    const iyiYaz = vi.fn(() => true);
    const { istemci } = ac(() => cevap, { isEmriId: 7, iyiYaz });
    fireEvent.click(await screen.findByRole('button', { name: '3 iyi yaz' }));
    expect(iyiYaz).toHaveBeenCalledWith(3);
    expect(screen.queryByRole('button')).toBeNull();
    await istemci.refetchQueries();
    expect(screen.queryByRole('button')).toBeNull();
    cevap = { ...cevap, tezgah: 16, terminal: 15, fark: 1 };
    await istemci.refetchQueries();
    expect(await screen.findByRole('button', { name: '1 iyi yaz' })).toBeTruthy();
  });
  it('toplu giriş reddederse (izin, ilk parça) düğme kalır', async () => {
    const iyiYaz = vi.fn(() => false);
    ac({ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 7, iyiYaz });
    fireEvent.click(await screen.findByRole('button', { name: '2 iyi yaz' }));
    expect(iyiYaz).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '2 iyi yaz' })).toBeTruthy();
  });
  it('terminalin ekranındaki iş makinede süren iş değilse, sunucu yazılamaz derse ya da yazma işlevi yoksa düğme yok', async () => {
    for (const [cevap, ek] of [
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 8, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: null, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: false }, { isEmriId: 7, iyiYaz: () => true }],
      [{ ...CALISAN, fark: 2, yazilabilir: true }, { isEmriId: 7 }],
    ] as const) {
      ac(cevap, ek);
      await waitFor(() => expect(serit()?.textContent).toContain('Fark+2'));
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
  it('süre ve çevrim biçimi', () => {
    expect([sureMetni(45), sureMetni(754), sureMetni(3720)]).toEqual(['45 sn', '12 dk', '1 sa 2 dk']);
    expect([cevrimMetni(null), cevrimMetni(92), cevrimMetni(3720)]).toEqual(['—', '1:32', '1 sa 2 dk']);
  });
});
