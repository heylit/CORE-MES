import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';
import { tasimaSonucu } from './tasima-sonucu.ts';
import { TaslakSeridi, seritVarMi, type TaslakSeridiOzellikleri } from './TaslakSeridi.tsx';
import type { Hareket } from './yazma-sirasi.ts';

// 5518 hemen taşıma: şeridin yazdıkları. Veriler uydurmadır.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const is = (id: string, S: number, m = 'T1'): KokpitIsi => ({ id, job: id.split('.')[0]!, ad: '', m, S, C: S + 2, basladi: false, fason: false, kilitli: false, sira: 0 });
const model = (isler: KokpitIsi[], gec: Record<string, number | null> = {}): KokpitModeli => ({
  isler: Object.fromEntries(isler.map((x) => [x.id, x])), tezgahlar: [{ id: 'T1', kod: 'CNC-001', ad: '', fason: false }],
  emirler: [...new Set(isler.map((x) => x.job))].map((id): Partial<KokpitEmri> => ({ id, no: `ORN-${id}`, gecikme: gec[id] ?? null })),
}) as unknown as KokpitModeli;
const h = (id: string): Hareket => ({ komut: { tur: 'tasi', isId: id, tezgah: 'T1', baslangic: 5 }, ad: `ORN-${id.replace('.', ' OP ')}` });

describe('taşımanın sonucu iki modelden okunur', () => {
  const once = model([is('A.10', 8), is('B.10', 10), is('C.10', 12), is('D.10', 20)], { B: -3, C: 2, D: 4 });
  it('yeri, saati değişen öteki işler ve geç kalanlar; zaten geç kalıp kötüleşmeyen yazılmaz', () => {
    const sonra = model([is('A.10', 14), is('B.10', 11), is('C.10', 13), is('D.10', 20.001)], { B: 1, C: 5, D: 4 });
    expect(tasimaSonucu(once, sonra, [h('A.10')])).toEqual({
      isler: [{ isId: 'A.10', S: 14, tezgah: 'T1' }], degisen: 2, gecler: [{ no: 'ORN-C', once: 2, sonra: 5 }, { no: 'ORN-B', once: null, sonra: 1 }],
    });
  });
  it('yeni plana girmeyen işin yeri uydurulmaz', () => { expect(tasimaSonucu(once, model([is('B.10', 10)]), [h('A.10')]).isler).toEqual([]); });
});

describe('şerit', () => {
  const m = model([is('A.10', 14), is('B.10', 11)]);
  const bos: TaslakSeridiOzellikleri['sira'] = { hareketler: [], bekletilen: [], gonderilmemis: 0, geriAliniyor: 0, ileriAliniyor: 0, hesapBasi: null, hesapHatasi: null, son: null };
  const oz = (ek: Partial<TaslakSeridiOzellikleri> & { s?: Partial<TaslakSeridiOzellikleri['sira']> } = {}): TaslakSeridiOzellikleri => {
    const { s, ...kalan } = ek;
    return { sira: { ...bos, ...s }, m, zaman: (t) => `S${String(t)}`, sonuc: null, yer: null, uyarilar: [], kapali: null, geriAl: vi.fn(), yenidenHesapla: vi.fn(), yenile: vi.fn(), kapat: vi.fn(), ...kalan };
  };
  const yazi = (): string => document.querySelector('[data-tasima]')?.textContent ?? '';
  it('söyleyecek şey yoksa çizilmez', () => { expect(seritVarMi(oz())).toBe(false); render(<TaslakSeridi {...oz()} />); expect(yazi()).toBe(''); });
  it('beklerken adı yazar, 3 saniyeden sonra süreyi, 15 saniyede uzun sürdüğünü; Geri al açıktır', () => {
    const o = oz({ s: { hareketler: [h('A.10')], hesapBasi: 1 } });
    render(<TaslakSeridi {...o} />);
    expect(yazi()).toContain('ORN-A OP 10: Saatler hesaplanıyor'); expect(yazi()).not.toContain(' sn');
    act(() => { vi.advanceTimersByTime(4000); }); expect(yazi()).toContain('4 sn');
    act(() => { vi.advanceTimersByTime(12_000); }); expect(yazi()).toContain('Hesap uzun sürüyor. Taşımanız taslakta kayıtlı.');
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' })); expect(o.geriAl).toHaveBeenCalledTimes(1);
  });
  it('Geri al ve İleri cevabı beklenirken yazar, düğme yoktur', () => {
    const { rerender } = render(<TaslakSeridi {...oz({ s: { geriAliniyor: 1 } })} />);
    expect(seritVarMi(oz({ s: { geriAliniyor: 1 } }))).toBe(true); expect(yazi()).toBe('Geri alınıyor'); expect(screen.queryByRole('button')).toBeNull();
    rerender(<TaslakSeridi {...oz({ s: { geriAliniyor: 2 } })} />); expect(yazi()).toBe('2 değişiklik geri alınıyor');
    rerender(<TaslakSeridi {...oz({ s: { ileriAliniyor: 1 } })} />); expect(yazi()).toBe('Yeniden yazılıyor');
  });
  it('birden çok taşıma sayıyla yazılır', () => { render(<TaslakSeridi {...oz({ s: { hareketler: [h('A.10')], bekletilen: [h('B.10')] } })} />); expect(yazi()).toContain('2 taşıma: Saatler'); });
  it('sonuç: yeri ve saati, tutmayan yerin nedeni, geç kalan', () => {
    const son = { tur: 'tamam' as const, no: 1, hareketler: [h('A.10')] };
    const sonuc = { isler: [{ isId: 'A.10', S: 14, tezgah: 'T1' }], degisen: 2, gecler: [{ no: 'ORN-B', once: null, sonra: 1 }] };
    render(<TaslakSeridi {...oz({ s: { son }, sonuc, yer: { isId: 'A.10', komsu: 'B.10', once: true, S: 14, tezgah: 'T1', tuttu: false, neden: 'emrin 1. adımını bekliyor' } })} />);
    expect(yazi()).toContain('ORN-A OP 10: CNC-001, S14.');
    expect(yazi()).toContain('İstenen yer (ORN-B OP 10 işinin önü) tutmadı: emrin 1. adımını bekliyor.');
    expect(yazi()).toContain('2 işin saati değişti.'); expect(yazi()).toMatch(/Geç kalan: ORN-B \(/);
  });
  it('elle sırayı kaldırma iş taşımaz: sonucu ve reddi öyle yazılır', () => {
    const kaldir: Hareket = { komut: { tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] }, ad: 'CNC-001 elle sırası' };
    const { rerender } = render(<TaslakSeridi {...oz({ s: { son: { tur: 'tamam', no: 1, hareketler: [kaldir] } }, sonuc: { isler: [], degisen: 0, gecler: [] } })} />);
    expect(yazi()).toContain('CNC-001 elle sırası kaldırıldı.');
    rerender(<TaslakSeridi {...oz({ s: { son: { tur: 'red', no: 2, ad: kaldir.ad, tasima: false, neden: 'Olmaz.', dusen: 0 } } })} />);
    expect(yazi()).toContain('CNC-001 elle sırası kaldırılmadı. Olmaz.');
  });
  it('ret: eski yerine döndü, neden ve ardından düşenler; Tamam kapatır', () => {
    const o = oz({ s: { son: { tur: 'red', no: 1, ad: 'ORN-A OP 10', tasima: true, neden: 'Makine uygun değil.', dusen: 2 } } });
    render(<TaslakSeridi {...o} />);
    expect(screen.getByRole('alert').textContent).toBe('ORN-A OP 10 eski yerine döndü. Makine uygun değil. Ardından yaptığınız 2 değişiklik de yazılmadı.');
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' })); expect(o.kapat).toHaveBeenCalledTimes(1);
  });
  it('hesap düşerse taşıma durur, Yeniden hesapla ve Geri al vardır', () => {
    const o = oz({ s: { hareketler: [h('A.10')], hesapHatasi: 'Sunucuya ulaşılamadı.' } });
    render(<TaslakSeridi {...o} />);
    expect(yazi()).toContain('Sıra kaydedildi, saatler hesaplanamadı. Sunucuya ulaşılamadı.');
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden hesapla' })); expect(o.yenidenHesapla).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Geri al' })).toBeTruthy();
  });
  it('seçim bekliyorsa nedeni, taslağın uyarısı en çok iki satır', () => {
    const { rerender } = render(<TaslakSeridi {...oz({ kapali: 'Önce seçin' })} />); expect(yazi()).toBe('Önce seçin');
    rerender(<TaslakSeridi {...oz({ uyarilar: ['Bir.', 'İki.', 'Üç.'] })} />); expect(yazi()).toBe('Bir. İki. ve 1 uyarı daha; Canlıya al penceresinde');
  });
});
