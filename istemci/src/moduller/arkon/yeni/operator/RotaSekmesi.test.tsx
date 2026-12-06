import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { RotaSekmesi, type RotaSekmesiBilgisi } from './RotaSekmesi.tsx';
import type { Is } from './tipler.ts';

// 4240 D3: İş ayrıntısı Rota sekmesi. Rotalar sahte verilir (uç okunmaz); adlar uydurmadır (ORN-).
afterEach(cleanup);

type Adim = AdimDurumuTerminalCevabi['adimlar'][number];
const adim = (isEmriId: number, opNo: number, ad: string, statu: Adim['statu'], yuzde = 0): Adim =>
  ({ isEmriId, opNo, ad, statu, elle: false, yuzde, nedenler: statu === 'durdu' ? ['ORN neden'] : [], tedarik: [] });
const is = (no: string, emirId: number | null, isEmriId: number, op: string, ek: Partial<Is> = {}): Is => ({
  no, part: `ORN parça ${no}`, op, state: 'queued', due: '', target: 10, good: 0, scrap: 0, pins: [],
  pkg: { id: `pk-${no}-${String(isEmriId)}`, no, part: 'ORN', op, rev: 'A', ...(emirId === null ? {} : { tmi: { emirId, isEmriId, opNo: 10 } }) },
  ...ek,
} as unknown as Is);
// Ekrandaki iş ve sıradaki iş aynı emrin iki adımı; üçüncü iş başka emir.
const ISLER = [is('UE-ORN-70', 9907, 99720, 'Op 20 · Torna'), is('UE-ORN-70', 9907, 99730, 'Op 30 · Freze'), is('UE-ORN-71', 9908, 99810, 'Op 10 · Testere')];
const ROTA_70: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: [adim(99710, 10, 'Testere', 'bitti', 100), adim(99720, 20, 'Torna', 'uretimde', 40), adim(99730, 30, 'Freze', 'onceki'), adim(99740, 40, 'Kontrol', 'durdu', 0)] };
const ROTA_71: AdimDurumuTerminalCevabi = { emirId: 9908, adimlar: [adim(99810, 10, 'Testere', 'baslayabilir')] };

function ciz(ek: Partial<RotaSekmesiBilgisi> = {}, rotalar: Record<number, AdimDurumuTerminalCevabi | null | undefined> = { 9907: ROTA_70, 9908: ROTA_71 }) {
  const secilen: number[] = [];
  render(<RotaSekmesi bilgi={{ isler: ISLER, ekranda: 0, secili: 0, sec: (i) => secilen.push(i), rotasi: (e) => (e === null ? undefined : rotalar[e]), ekranHatasi: false, ...ek }} />);
  return secilen;
}
const satir = (ad: string) => screen.getAllByRole('row').find((r) => r.textContent?.includes(ad))!;

describe('İş ayrıntısı · Rota (4240 D3)', () => {
  it('ekrandaki işin rotası: özet, tek etiket (Ekranda, Bu tezgâhta), durum ve ilerleme; Not sütunu yok', () => {
    // Testere adımı da bu tezgâhın listesinde ama bitti: "Bu tezgâhta" demez.
    ciz({ isler: [...ISLER, is('UE-ORN-70', 9907, 99710, 'Op 10 · Testere')] });
    expect(screen.getByText('1/4 adım tamamlandı')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['OP', 'Adım', 'Durum', 'İlerleme']);
    expect(within(satir('Torna')).getByText('Ekranda')).toBeTruthy();
    expect(within(satir('Torna')).queryByText('Bu adım')).toBeNull();
    expect(within(satir('Freze')).getByText('Bu tezgâhta')).toBeTruthy();
    expect(within(satir('Testere')).queryByText('Bu tezgâhta')).toBeNull();
    expect(within(satir('Torna')).getByText('%40')).toBeTruthy();
    expect(within(satir('Kontrol')).getByText('%0')).toBeTruthy();
    expect(satir('Kontrol').querySelector('[title="ORN neden"]')).not.toBeNull();
    expect(satir('Kontrol').querySelector('.tc-ilerleme')?.getAttribute('data-ton')).toBe('hata');
    expect(satir('Torna').querySelector('.tc-ilerleme')?.getAttribute('data-ton')).toBe('calisiyor');
    expect(screen.getByText('ORN parça UE-ORN-70 · Op 20 · Torna')).toBeTruthy();
  });

  it('seçici kısa yazar ve yalnız rotalı işleri listeler; başka iş seçilince onun sırası bildirilir', () => {
    const secilen = ciz({ isler: [...ISLER, is('UE-ORN-72', null, 1, 'Op 10 · Elle')] });
    const secici = screen.getByRole('combobox', { name: 'Rotası gösterilen iş' });
    expect(within(secici).getAllByRole('option').map((o) => o.textContent)).toEqual(['UE-ORN-70 · Op 20 · ekranda', 'UE-ORN-70 · Op 30', 'UE-ORN-71 · Op 10']);
    fireEvent.change(secici, { target: { value: (within(secici).getAllByRole('option')[2] as HTMLOptionElement).value } });
    expect(secilen).toEqual([2]);
  });

  it('başka iş seçiliyken onun adımı "Bu adım", ekrandaki adım yine "Ekranda"', () => {
    ciz({ secili: 1 });
    expect(within(satir('Freze')).getByText('Bu adım')).toBeTruthy();
    expect(within(satir('Freze')).queryByText('Bu tezgâhta')).toBeNull();
    expect(within(satir('Torna')).getByText('Ekranda')).toBeTruthy();
  });

  it('okunuyor, okunamadı ve adımsız rota ayrı yazılır; sıfır adım uydurulmaz', () => {
    ciz({ secili: 2 }, { 9907: ROTA_70, 9908: undefined });
    expect(screen.getByText('Rota okunuyor')).toBeTruthy();
    cleanup();
    ciz({ secili: 2 }, { 9907: ROTA_70, 9908: null });
    expect(screen.getByText('Rota adımları okunamadı')).toBeTruthy();
    cleanup();
    ciz({ ekranHatasi: true }, { 9907: undefined, 9908: ROTA_71 });
    expect(screen.getByText('Rota adımları okunamadı')).toBeTruthy();
    expect(screen.queryByText('Rota okunuyor')).toBeNull();
    cleanup();
    ciz({ secili: 2 }, { 9907: ROTA_70, 9908: { emirId: 9908, adimlar: [] } });
    expect(screen.getByText('Bu işin rota adımı yok')).toBeTruthy();
    expect(screen.queryByText(/adım tamamlandı/)).toBeNull();
  });

  it('istasyonda rotalı iş yoksa yalnız bunu söyler', () => {
    ciz({ isler: [is('UE-ORN-72', null, 1, 'Op 10 · Elle')] });
    expect(screen.getByText('Bu istasyonda rotalı iş yok')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('açılınca liste rotası gösterilen işin adımına kayar', () => {
    const kaydirilan: string[] = [];
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn(function (this: Element) { kaydirilan.push(this.textContent ?? ''); }) });
    try {
      ciz({ secili: 1 });
      expect(kaydirilan).toHaveLength(1);
      expect(kaydirilan[0]).toContain('Freze');
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});
