import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { miniPanolar } from '../../ortak/rota/mini-pano.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const pano = miniPanolar.find((p) => p.anahtar === 'uretim')!;
const Ekran = pano.ekran; const Serit = pano.serit!;
const OZET = { planlanacak: 1, acik: 14, kuyrugum: 0, bugunSaglam: 99, asamalar: { planlanacak: 1, planda: 6, uretimde: 5, duraklatilmis: 3, kaliteBekleyen: null, buHaftaBiten: 8 } };
const GUNLER = { gunler: [{ gun: '2026-03-03', biten: 40, islenen: 90, hurda: 1 }, { gun: '2026-03-04', biten: 25, islenen: 60, hurda: 0 }] };
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-03-04T23:59:00+03:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const Adres = () => <output>{useLocation().pathname + useLocation().search}</output>;
const ekran = [{ yol: '*', ekran: () => <><Ekran /><div data-testid="serit"><Serit /></div><Adres /></> }];
const kutu = (ad: string) => screen.getByText(ad).closest<HTMLElement>('.tc-mp-kutu')!;
const sayi = (ad: string) => kutu(ad).querySelector('.tc-mp-kutu-sayi')?.textContent;
const kur = (ozet: unknown = OZET, kisi = OKUYUCU) => sunucuKur(kisi, { 'GET /uretim-emirleri/ozet': () => json(200, ozet), 'GET /uretim-emirleri/gunluk-uretim': () => json(200, GUNLER) });

describe('üretim widget\'ı (5645)', () => {
  it('üretimdeki duranları da sayar; bugünkü adet tesisindir, kişinin kendi sayımı değil', async () => {
    kur(); ac(ekran, '/');
    await waitFor(() => { expect(sayi('Bugün sağlam')).toBe('25'); });
    expect(['Üretimde', 'Duran', 'Planlı', 'Bu hafta biten'].map(sayi)).toEqual(['8', '3', '6', '8']);
    expect(screen.getByTestId('serit').textContent).toBe('8üretimde');
  });

  it('kutucuk sayısını veren çipi açar; listesi olmayan sayı basılmaz (T20)', async () => {
    kur(); ac(ekran, '/');
    await waitFor(() => { expect(screen.getAllByRole('button')).toHaveLength(3); });
    for (const [ad, cip] of [['Üretimde', 'basladi'], ['Duran', 'duran'], ['Planlı', 'planli']] as const) {
      fireEvent.click(kutu(ad));
      expect(screen.getByRole('status').textContent).toBe(`/uretim-emirleri?cip=${cip}`);
    }
    expect(kutu('Bugün sağlam').tagName).toBe('DIV');
  });

  it('gece yarısından sonra dünün adedi bugün diye yazılmaz (T21)', async () => {
    vi.setSystemTime(Date.parse('2026-03-05T00:01:00+03:00'));
    kur(); ac(ekran, '/');
    await waitFor(() => { expect(sayi('Üretimde')).toBe('8'); });
    await waitFor(() => { expect(sayi('Bugün sağlam')).toBe('—'); });
  });

  it('aşama sayısı gelmeyen kişide tire yazar, sayfayı göremeyende hiçbiri basılmaz', async () => {
    kur({ ...OZET, asamalar: null }, { ...OKUYUCU, islemler: ['plan.yaz'] }); ac(ekran, '/');
    await waitFor(() => { expect(['Üretimde', 'Duran', 'Planlı', 'Bu hafta biten'].map(sayi)).toEqual(['—', '—', '—', '—']); });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
