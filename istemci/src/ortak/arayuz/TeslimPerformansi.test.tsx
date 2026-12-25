import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TeslimPerformansiCevabi, TeslimPerformansiSatiri } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { TeslimPerformansiGorunumu, donemAraligi, oranMetni, sapmaMetni } from './TeslimPerformansi.tsx';

// 4324 D1: ortak teslim performansı parçası. Sonuçlar sunucudandır; burada yalnız gösterim ve dönem aralığı ölçülür. Veri ORN-.
afterEach(cleanup);

const satir = (x: Partial<TeslimPerformansiSatiri>): TeslimPerformansiSatiri => ({
  anahtar: 's1', belgeId: 9, belgeNo: 'ORN-SIP-1', kalemSira: 1, takvimSira: null, firma: { id: 4, ad: 'ORN-Müşteri A' },
  malzeme: { no: 3, kod: 'ORN-GOVDE', ad: null }, miktar: '100', termin: '2026-12-01', fiiliGun: '2026-11-29', teslimEdilen: '100',
  sapmaGun: -2, otd: 'evet', inFull: 'evet', otif: 'evet', suruyor: false, kokNeden: null, ...x,
});
const oran = (evet: number, payda: number) => ({ evet, payda, oran: payda === 0 ? null : evet / payda });
const CEVAP: TeslimPerformansiCevabi = {
  rapor: '2026-12-10',
  satirlar: [
    satir({}),
    satir({ anahtar: 's2', belgeNo: 'ORN-SIP-2', kalemSira: 2, takvimSira: 3, teslimEdilen: '60.5', fiiliGun: '2026-12-04', sapmaGun: 3, otd: 'hayir', inFull: 'hayir', otif: 'hayir' }),
    satir({ anahtar: 's3', belgeNo: 'ORN-SIP-3', termin: '2026-12-20', fiiliGun: null, teslimEdilen: '0', sapmaGun: null, otd: 'beklemede', inFull: 'beklemede', otif: 'beklemede' }),
  ],
  ozet: { otd: oran(2, 3), inFull: oran(1, 2), otif: oran(1, 2), degerlendirilen: 2, beklemede: 1 }, pareto: { nedenler: [], secilmedi: 0 },
};

describe('Teslim performansı dönemi', () => {
  it('ay ve çeyrek rapor gününden; geçen ay ve geçen çeyrek yıl başında önceki yıla geçer', () => {
    expect(donemAraligi('bu-ay', '2026-02-14')).toEqual({ baslangic: '2026-02-01', bitis: '2026-02-28' });
    expect(donemAraligi('gecen-ay', '2027-01-05')).toEqual({ baslangic: '2026-12-01', bitis: '2026-12-31' });
    expect(donemAraligi('bu-ceyrek', '2026-12-09')).toEqual({ baslangic: '2026-10-01', bitis: '2026-12-31' });
    expect(donemAraligi('bu-ceyrek', '2026-04-01')).toEqual({ baslangic: '2026-04-01', bitis: '2026-06-30' });
    expect(donemAraligi('gecen-ceyrek', '2027-02-20')).toEqual({ baslangic: '2026-10-01', bitis: '2026-12-31' });
  });

  it('oran yüzde, bir ondalık; değerlendirilen yoksa tire (sıfır uydurulmaz); sapma işaretli', () => {
    expect(oranMetni(2 / 3)).toBe('%66,7');
    expect(oranMetni(1)).toBe('%100');
    expect(oranMetni(null)).toBe('—');
    expect(sapmaMetni(3)).toBe('+3 gün');
    expect(sapmaMetni(-2)).toBe('-2 gün');
    expect(sapmaMetni(null)).toBe('—');
  });
});

describe('Teslim performansı görünümü', () => {
  it('özet sunucunun oranını yazar; Beklemede paydaya girmez, sayısı ayrı kartta', () => {
    render(<TeslimPerformansiGorunumu cevap={CEVAP} yukleniyor={false} hata={null} firmaBasligi="Müşteri" />);
    const ozet = screen.getByRole('group', { name: 'Teslim performansı özeti' });
    expect(within(ozet).getByText('%66,7')).toBeTruthy();
    expect(within(ozet).getAllByText('%50')).toHaveLength(2);
    expect(within(ozet).getAllByText('2 satır değerlendirildi')).toHaveLength(3);
    expect(within(ozet).getByText('1')).toBeTruthy();
  });

  it('satırda iki tarih ayrı etiketli, OTIF rozeti ölçüsünü söyler; takvim satırı kalem.sıra ile yazılır', () => {
    render(<TeslimPerformansiGorunumu cevap={CEVAP} yukleniyor={false} hata={null} firmaBasligi="Müşteri" />);
    expect(screen.getAllByText('Termin 01.12.2026').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Son sevk 29.11.2026').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Son sevk —').length).toBeGreaterThan(0);
    expect(screen.getAllByText('OTIF: Evet').length).toBeGreaterThan(0);
    expect(screen.getAllByText('OTIF: Hayır').length).toBeGreaterThan(0);
    expect(screen.getAllByText('OTIF: Beklemede').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ORN-SIP-2 / 2.3').length).toBeGreaterThan(0);
    expect(screen.getAllByText('60,5 / 100').length).toBeGreaterThan(0);
    expect(screen.getAllByText('+3 gün').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Müşteri').length).toBeGreaterThan(0);
  });

  it('4935: termini gelmemiş kısmi sevk üç ölçüde "Sürüyor" yazar, "Beklemede" yazmaz; kök neden istenmez', () => {
    const cevap = { ...CEVAP, satirlar: [satir({ teslimEdilen: '40', termin: '2026-12-20', sapmaGun: null, otd: 'beklemede', inFull: 'beklemede', otif: 'beklemede', suruyor: true })] };
    render(<TeslimPerformansiGorunumu cevap={cevap} yukleniyor={false} hata={null} firmaBasligi="Müşteri" />);
    expect(screen.getAllByText('OTIF: Sürüyor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sürüyor')).toHaveLength(2);
    expect(screen.queryByText(/: Beklemede/)).toBeNull();
    expect(screen.queryByText('Seçilmedi')).toBeNull();
    expect(screen.getAllByText('40 / 100').length).toBeGreaterThan(0);
  });

  it('satıra basınca satır verilir; boş dönemde ileti, değerlendirilen yoksa oranlar tire', () => {
    const sec = vi.fn();
    render(<TeslimPerformansiGorunumu cevap={CEVAP} yukleniyor={false} hata={null} firmaBasligi="Tedarikçi" satirSec={sec} />);
    fireEvent.click(screen.getAllByText('ORN-SIP-3 / 1')[0]!);
    expect(sec).toHaveBeenCalledWith(expect.objectContaining({ belgeId: 9, anahtar: 's3' }));
    cleanup();
    const bos: TeslimPerformansiCevabi = { rapor: '2026-12-10', satirlar: [], ozet: { otd: oran(0, 0), inFull: oran(0, 0), otif: oran(0, 0), degerlendirilen: 0, beklemede: 0 }, pareto: { nedenler: [], secilmedi: 0 } };
    render(<TeslimPerformansiGorunumu cevap={bos} yukleniyor={false} hata={null} firmaBasligi="Müşteri" />);
    expect(screen.getByText('Bu dönemde termini olan sipariş satırı yok.')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Teslim performansı özeti' })).getAllByText('—')).toHaveLength(3);
  });
});
