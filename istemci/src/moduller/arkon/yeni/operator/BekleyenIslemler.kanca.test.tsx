import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ArkonBaglamiKaynagi, type ArkonBaglami } from '../veri/baglam.ts';
import { bekleyenSayilari, kayitDurumu, useBekleyenIslemler, type Bekleyen } from './BekleyenIslemler.tsx';

// 4049: kuyruktan düşen kayıt yalnız sunucunun sonuç olayıyla "Kesinleşti" ya da "Reddedildi" olur. Sahte depo; ORN- veri.
afterEach(() => { cleanup(); });

const sayim = (anahtar: number, cid: string): Bekleyen => ({
  anahtar, tur: 'counts', satir: { cid, kind: 'good', delta: 1, orderNo: 'ORN-UE-1' }, zaman: null, durum: 'gonderiliyor', neden: null, yenidenDenenir: false,
});

function kur(ilk: Bekleyen[]) {
  let kuyruk = ilk;
  const dene = vi.fn(async () => ({ yazildi: true, neden: null }));
  const depo = {
    status: () => ({ mode: 'server', online: true, pending: 0 }),
    onStatus: () => () => undefined,
    Log: { bekleyenler: async () => kuyruk, reddedilenSayimiDene: dene },
  };
  const baglam = { depo } as unknown as ArkonBaglami;
  let kanca: ReturnType<typeof useBekleyenIslemler> | null = null;
  function Ekran() {
    kanca = useBekleyenIslemler();
    return <><p role="status">{kayitDurumu(bekleyenSayilari(kanca.liste), false)}</p><ul>{kanca.liste.map((k) => <li key={String(k.anahtar)}>{`${String(k.satir['cid'])}:${k.durum}:${k.neden ?? ''}`}</li>)}</ul></>;
  }
  const sar = ({ children }: { children: ReactNode }) => <ArkonBaglamiKaynagi.Provider value={baglam}>{children}</ArkonBaglamiKaynagi.Provider>;
  render(<Ekran />, { wrapper: sar });
  return { bosalt: () => { kuyruk = []; }, kanca: () => kanca!, dene };
}
const olay = (ad: string, detail: unknown) => { act(() => { window.dispatchEvent(new CustomEvent(ad, { detail })); }); };

describe('useBekleyenIslemler sonuç olayları', () => {
  it('reddedilen sayım "Reddedildi" ve nedeniyle kalır, kayıt durumu ret sayısını yazar; kabul edilen "Kesinleşti" olur', async () => {
    const d = kur([sayim(1, 'r1'), sayim(2, 'r2'), sayim(3, 'k1')]);
    await screen.findByText('r1:gonderiliyor:');
    d.bosalt();
    olay('arkon-kayit-sonucu', { cid: 'r1', sonuc: 'reddedildi', neden: 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.' });
    olay('arkon-kayit-sonucu', { cid: 'r2', sonuc: 'reddedildi', neden: 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.' });
    olay('arkon-kayit-sonucu', { cid: 'k1', sonuc: 'kesin', neden: null });
    await waitFor(() => { expect(screen.getByText('k1:kesin:')).toBeTruthy(); });
    expect(screen.getByText('r1:reddedildi:Hammadde ORN-HM-1 bu istasyonda yetmiyor.')).toBeTruthy();
    expect(screen.getByText('r2:reddedildi:Hammadde ORN-HM-1 bu istasyonda yetmiyor.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('2 kayıt reddedildi');
    expect(screen.queryByText(/Kesinleşiyor/)).toBeNull();
  });

  it('sonucu gelmeyen düşen kayıt "Kesinleşti" yazılmaz; gecikmeli ret kesinleşmiş görüneni "Reddedildi" yapar', async () => {
    const d = kur([sayim(1, 'b1'), sayim(2, 'g1')]);
    await screen.findByText('b1:gonderiliyor:');
    d.bosalt();
    olay('arkon-kayit-sonucu', { cid: 'g1', sonuc: 'kesin', neden: null });
    await waitFor(() => { expect(screen.getByText('g1:kesin:')).toBeTruthy(); });
    expect(screen.getByText('b1:gonderiliyor:')).toBeTruthy();
    olay('arkon-rejected', { kind: 'counts', cid: 'g1', msg: 'Sonradan reddedildi.' });
    await waitFor(() => { expect(screen.getByText('g1:reddedildi:Sonradan reddedildi.')).toBeTruthy(); });
  });

  it('reddedilen sayım bir kez yeniden denenir; yazılınca "Kesinleşti" olur, ikinci deneme yapılmaz', async () => {
    const d = kur([sayim(1, 'r1')]);
    await screen.findByText('r1:gonderiliyor:');
    d.bosalt();
    olay('arkon-kayit-sonucu', { cid: 'r1', sonuc: 'reddedildi', neden: 'Hedef aşılıyor.' });
    await screen.findByText('r1:reddedildi:Hedef aşılıyor.');
    const satir = d.kanca().liste[0]!;
    expect(satir.yenidenDenenir).toBe(true);
    let sonuc = false;
    await act(async () => { sonuc = await d.kanca().reddedileniDene(satir); });
    expect(sonuc).toBe(true);
    expect(d.dene).toHaveBeenCalledWith(satir.satir);
    await screen.findByText('r1:kesin:');
    await act(async () => { sonuc = await d.kanca().reddedileniDene({ ...satir, yenidenDenenir: false }); });
    expect(sonuc).toBe(false);
    expect(d.dene).toHaveBeenCalledTimes(1);
  });
});
