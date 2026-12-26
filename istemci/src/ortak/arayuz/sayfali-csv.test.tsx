import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as CsvModulu from '../veri/csv.ts';
import { ApiHatasi } from '../veri/api.ts';
import type { ListeSayfasi } from '../veri/butun-sayfalar.ts';
import { BildirimSaglayici } from './Bildirim.tsx';
import { useSayfaliCsv } from './sayfali-csv.ts';
import type { Sutun } from './Tablo.tsx';

const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('../veri/csv.ts', async (asil) => ({ ...await asil<typeof CsvModulu>(), csvIndir }));

const SUTUNLAR: Sutun<number>[] = [
  { anahtar: 'no', baslik: 'No', hucre: (n) => n, csv: (n) => n },
  { anahtar: 'islem', baslik: 'İşlem', hucre: () => null, csv: false },
];
function Sonda({ oku }: { oku: (sayfa: number) => Promise<ListeSayfasi<number>> }) {
  const csv = useSayfaliCsv();
  return <button type="button" onClick={() => { csv({ ad: 'liste', sutunlar: SUTUNLAR, oku }).indir?.(); }}>İndir</button>;
}
const ac = (oku: (sayfa: number) => Promise<ListeSayfasi<number>>) => {
  render(<BildirimSaglayici><Sonda oku={oku} /></BildirimSaglayici>);
  return () => { fireEvent.click(screen.getByRole('button', { name: 'İndir' })); };
};
const sayfala = (n: number, boy: number) => vi.fn(async (sayfa: number): Promise<ListeSayfasi<number>> => ({
  satirlar: Array.from({ length: Math.max(0, Math.min(boy, n - (sayfa - 1) * boy)) }, (_, i) => (sayfa - 1) * boy + i + 1), toplam: n, sayfa, sayfaBoyu: boy,
}));

afterEach(() => { cleanup(); csvIndir.mockReset(); });

describe('useSayfaliCsv (kart 5237)', () => {
  it('bütün sayfaları sırayla okur, tek dosya indirir; işlem sütunu yazılmaz', async () => {
    const oku = sayfala(120, 50);
    ac(oku)();
    await waitFor(() => { expect(csvIndir).toHaveBeenCalledOnce(); });
    expect(oku.mock.calls.map(([s]) => s)).toEqual([1, 2, 3]);
    const [ad, basliklar, satirlar] = csvIndir.mock.calls[0] as [string, string[], number[][]];
    expect([ad, basliklar]).toEqual(['liste', ['No']]);
    expect(satirlar.map(([n]) => n)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
    expect(screen.getByText('CSV hazırlanıyor: 120 kayıt.')).toBeTruthy();
  });

  it('tek sayfalık listede ek istek ve ileti yok', async () => {
    const oku = sayfala(50, 50);
    ac(oku)();
    await waitFor(() => { expect(csvIndir).toHaveBeenCalledOnce(); });
    expect(oku).toHaveBeenCalledOnce();
    expect(screen.queryByText(/CSV hazırlanıyor/)).toBeNull();
  });

  it('bir sayfa okunamazsa eksik dosya inmez, neden yazılır; sonra yeniden denenebilir', async () => {
    const saglam = sayfala(120, 50);
    let bozuk = true;
    const indir = ac(async (s) => { if (bozuk && s === 2) throw new ApiHatasi(429, { kod: 'COK_ISTEK', mesaj: 'Çok sık istek.' }); return await saglam(s); });
    indir();
    expect(await screen.findByText('Çok sık istek.')).toBeTruthy();
    expect(csvIndir).not.toHaveBeenCalled();
    bozuk = false;
    indir();
    await waitFor(() => { expect(csvIndir).toHaveBeenCalledOnce(); });
  });

  it('indirme sürerken ikinci basış ikinci dosya üretmez', async () => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((c) => { birak = c; });
    const saglam = sayfala(3, 50);
    const oku = vi.fn(async (s: number) => { await bekle; return await saglam(s); });
    const indir = ac(oku);
    indir();
    indir();
    await act(async () => { birak(); await bekle; });
    await waitFor(() => { expect(csvIndir).toHaveBeenCalledOnce(); });
    expect(oku).toHaveBeenCalledOnce();
  });

  it('20.000 satırda durur ve dosyanın eksik olduğunu söyler', async () => {
    ac(sayfala(20_400, 200))();
    expect(await screen.findByText('CSV ilk 20.000 kayıtla sınırlandı; süzgeci daraltın.')).toBeTruthy();
    expect((csvIndir.mock.calls[0]?.[2] as unknown[]).length).toBe(20_000);
  });
});
