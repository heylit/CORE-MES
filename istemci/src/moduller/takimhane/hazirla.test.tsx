import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { EmirHazirligi, EmirTakimListesi } from '#paylasilan/sozlesme/takimhane.ts';
import { EmirTakimlari } from './EmirTakimlari.tsx';

const liste = (l: Partial<EmirTakimListesi> = {}): EmirTakimListesi => ({
  emirNo: 'ORN-UE-118', parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', hazir: true, hazirlik: null,
  satirlar: [
    { cep: 'T1', kod: 'SF-ORN-00001', ad: 'ORN Freze 10', adet: 3, durum: 'rafta', eksik: 0, gozler: [{ kod: 'ORN-TH-A1-03', adet: 2 }, { kod: 'ORN-TH-A1-04', adet: 1 }] },
    { cep: 'T2', kod: 'SF-ORN-00002', ad: 'ORN Matkap 6', adet: 1, durum: 'tezgahta', eksik: 0, gozler: [] },
  ],
  ...l,
});
const hazirlik = (h: Partial<EmirHazirligi> = {}): EmirHazirligi => ({
  hazirlayan: 'ORN Depocu', hazirlandi: '2026-12-01T08:15:00Z', teslimEden: null, teslimEdildi: null, surum: 1, ...h,
});
afterEach(() => { cleanup(); });

describe('Hazırla (4090-5)', () => {
  it('toplama listesi her satırda raftan alınacak gözü ve adedi yazar; tezgâhta duran satır toplanmaz', () => {
    render(<EmirTakimlari liste={liste()} />);
    const tablo = screen.getByRole('table', { name: 'Emrin takımları' });
    expect(within(tablo).getAllByText('ORN Freze 10')[0]!.closest('tr')!.textContent).toContain('ORN-TH-A1-03 × 2, ORN-TH-A1-04 × 1');
    expect(within(tablo).getAllByText('ORN Matkap 6')[0]!.closest('tr')!.textContent).toContain('—');
  });

  it('set tamamsa Hazırlandı işaretlenir; eksikte ya da yetkisizde düğme yok', () => {
    const hazirla = vi.fn();
    render(<EmirTakimlari liste={liste()} hazirla={hazirla} gonder={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hazırlandı' }));
    expect(hazirla).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /tezgâhına gönder/ })).toBeNull();
    cleanup();
    render(<EmirTakimlari liste={liste({ hazir: false, satirlar: [{ ...liste().satirlar[0]!, durum: 'eksik', eksik: 1 }] })} hazirla={hazirla} gonder={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Hazırlandı' })).toBeNull();
    cleanup();
    render(<EmirTakimlari liste={liste()} />);
    expect(screen.queryByRole('button', { name: 'Hazırlandı' })).toBeNull();
  });

  it('hazırlanan set kim ve ne zaman yazar; tezgâha gönder sürümle gider; gönderilince düğme kalkar', () => {
    const gonder = vi.fn();
    render(<EmirTakimlari liste={liste({ hazirlik: hazirlik({ surum: 3 }) })} hazirla={vi.fn()} gonder={gonder} />);
    expect(screen.getAllByText('Hazırlandı').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('list', { name: 'Hazırlık' })).getByText(/Hazırlayan ORN Depocu/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hazırlandı' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-CNC-02 tezgâhına gönder' }));
    expect(gonder).toHaveBeenCalledWith(3);
    cleanup();
    render(<EmirTakimlari liste={liste({ hazirlik: hazirlik({ teslimEden: 'ORN Depocu', teslimEdildi: '2026-12-01T08:40:00Z', surum: 2 }) })} hazirla={vi.fn()} gonder={gonder} />);
    expect(screen.getByText('Tezgâha gönderildi')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Hazırlık' })).getByText(/Gönderen ORN Depocu/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /tezgâhına gönder/ })).toBeNull();
  });
});
