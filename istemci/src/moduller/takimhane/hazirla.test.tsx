import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { EmirHazirligi, EmirTakimListesi } from '#paylasilan/sozlesme/takimhane.ts';
import { EmirTakimlari } from './EmirTakimlari.tsx';

const liste = (l: Partial<EmirTakimListesi> = {}): EmirTakimListesi => ({
  emirNo: 'ORN-UE-118', parca: 'ORN Flanş', istasyon: 'ORN-CNC-02', hazir: true, hazirlik: null,
  satirlar: [
    { cep: 'T1', kod: 'SF-ORN-00001', ad: 'ORN Freze 10', adet: 3, durum: 'rafta', eksik: 0, gozler: [{ kod: 'ORN-TH-A1-03', adet: 2 }, { kod: 'ORN-TH-A1-04', adet: 1 }], baskaYerde: [] },
    { cep: 'T2', kod: 'SF-ORN-00002', ad: 'ORN Matkap 6', adet: 1, durum: 'tezgahta', eksik: 0, gozler: [], baskaYerde: [] },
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
    const gonderilmis = hazirlik({ teslimEden: 'ORN Depocu', teslimEdildi: '2026-12-01T08:40:00Z', surum: 2 });
    const yoldakiler = liste().satirlar.map((s) => ({ ...s, durum: 'yolda' as const, gozler: [] }));
    render(<EmirTakimlari liste={liste({ satirlar: yoldakiler, hazirlik: gonderilmis })} hazirla={vi.fn()} gonder={gonder} />);
    expect(screen.getByText('Tezgâha gönderildi')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Hazırlık' })).getByText(/Gönderen ORN Depocu/)).toBeTruthy();
    // Sütun başlığındaki sıralama düğmesi bir işlem değildir; başka düğme kalmaz.
    expect(screen.queryAllByRole('button').filter((d) => d.closest('th') === null)).toEqual([]);
    // Gönderilen çıkış iptal edilince takım rafa döner: set yeniden hazırlanabilir.
    cleanup();
    const hazirla = vi.fn();
    render(<EmirTakimlari liste={liste({ hazirlik: gonderilmis })} hazirla={hazirla} gonder={gonder} />);
    expect(screen.queryByText('Tezgâha gönderildi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hazırlandı' }));
    expect(hazirla).toHaveBeenCalledOnce();
  });

  it('4958: hepsi tezgâhta ya da yoldaysa hazırlanacak bir şey yoktur; eksik satır takımın başka nerede olduğunu yazar', () => {
    const satir = liste().satirlar[1]!;
    render(<EmirTakimlari liste={liste({ satirlar: [satir] })} hazirla={vi.fn()} gonder={vi.fn()} />);
    expect(screen.getByText('Takımlar tezgâhta')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hazırlandı' })).toBeNull();
    cleanup();
    render(<EmirTakimlari liste={liste({ satirlar: [satir, { ...satir, cep: 'T3', durum: 'yolda' }] })} hazirla={vi.fn()} gonder={vi.fn()} />);
    expect(screen.getByText('Takımlar yolda')).toBeTruthy();
    expect(screen.getAllByText('Yolda').length).toBeGreaterThan(0);
    cleanup();
    render(<EmirTakimlari liste={liste({ hazir: false, satirlar: [{ ...satir, durum: 'eksik', eksik: 1, baskaYerde: [{ yer: 'ORN-CNC-05', adet: 2 }] }] })} hazirla={vi.fn()} gonder={vi.fn()} />);
    expect(screen.getAllByText('Başka yerde: ORN-CNC-05: 2').length).toBeGreaterThan(0);
  });
});
