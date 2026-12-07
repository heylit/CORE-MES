import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { GerekceliOnay, type GecisHedefi } from './GerekceliOnay.tsx';

// 4273 madde 6: Gerekçeyle geç iken terminalin sorduğu engel gerekçe ister; gerekçe CORE'a yazılmadan iş sürmez (Risk w).

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const HEDEF: GecisHedefi = { emirId: 7, isEmriId: 70, kural: 'eksik-bitirme', eylem: 'bitir', ayrinti: '5 / 20 adet · 15 adet eksik.' };

function kur(gecis: GecisHedefi | undefined, durum = 200) {
  const govdeler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    govdeler.push({ yol: String(adres).slice(String(adres).indexOf('/uretim-emirleri')), govde: JSON.parse(String(istek?.body)) });
    return durum === 200 ? new Response(JSON.stringify({ kayitId: 1 }), { status: 200 })
      : new Response(JSON.stringify({ kod: 'GEREKCE_ISTENMIYOR', mesaj: 'ORN ret' }), { status: durum });
  });
  const devam = vi.fn();
  render(<GerekceliOnay baslik="Hedefe ulaşılmadı" kapat={() => {}} onayEtiketi="Bitir" simge="flag" gecis={gecis} devam={devam}><p>ORN gövde</p></GerekceliOnay>);
  return { govdeler, devam, p: within(screen.getByRole('dialog', { name: 'Hedefe ulaşılmadı' })) };
}

describe('4273 Gerekçeyle geç penceresi', () => {
  it('gerekçe 10 karakterden kısayken düğme kapalı; yazılınca CORE\'a gider, sonra iş sürer', async () => {
    const { govdeler, devam, p } = kur(HEDEF);
    const dugme = p.getByRole('button', { name: 'Gerekçeyle bitir' }) as HTMLButtonElement;
    fireEvent.change(p.getByLabelText(/Gerekçe/), { target: { value: 'kısa' } });
    expect(dugme.disabled).toBe(true);
    fireEvent.change(p.getByLabelText(/Gerekçe/), { target: { value: '  ORN parti yarıda kesildi  ' } });
    fireEvent.click(dugme);
    await waitFor(() => { expect(devam).toHaveBeenCalledTimes(1); });
    expect(govdeler).toEqual([{ yol: '/uretim-emirleri/7/terminal-gecis', govde: { isEmriId: 70, kural: 'eksik-bitirme', eylem: 'bitir', gerekce: 'ORN parti yarıda kesildi', ayrinti: '5 / 20 adet · 15 adet eksik.' } }]);
  });

  it('gerekçe yazılamazsa pencere açık kalır, iş yapılmaz, neden görünür', async () => {
    const { devam, p } = kur(HEDEF, 409);
    fireEvent.change(p.getByLabelText(/Gerekçe/), { target: { value: 'ORN parti yarıda kesildi' } });
    fireEvent.click(p.getByRole('button', { name: 'Gerekçeyle bitir' }));
    expect(await p.findByText(/ORN ret/)).toBeTruthy();
    expect(devam).not.toHaveBeenCalled();
  });

  it('gerekçe istenmiyorsa (etki okunamadı ya da CORE emri yok) bugünkü "Yine de" düğmesi gerekçesiz sürer', () => {
    const { govdeler, devam, p } = kur(undefined);
    expect(p.queryByLabelText(/Gerekçe/)).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Yine de bitir' }));
    expect(devam).toHaveBeenCalledTimes(1);
    expect(govdeler).toEqual([]);
  });

  it('CORE emri ya da iş emri yoksa (K3) gerekçe alanı çıkmaz, "Yine de" ile sürer, istek gitmez', () => {
    for (const eksik of [{ emirId: null }, { isEmriId: null }]) {
      const { govdeler, devam, p } = kur({ ...HEDEF, ...eksik });
      expect(p.queryByLabelText(/Gerekçe/)).toBeNull();
      expect(p.queryByRole('button', { name: 'Gerekçeyle bitir' })).toBeNull();
      fireEvent.click(p.getByRole('button', { name: 'Yine de bitir' }));
      expect(devam).toHaveBeenCalledTimes(1);
      expect(govdeler).toEqual([]);
      cleanup();
    }
  });
});
