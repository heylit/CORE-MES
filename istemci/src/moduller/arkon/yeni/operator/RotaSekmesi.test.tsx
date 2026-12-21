import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
// 4646: adımın tüpü stok okumasıdır; burada yalnız hangi istasyon ve OP ile çizildiği ölçülür.
vi.mock('./Sepetler.tsx', () => ({
  AdimTupu: ({ yon, istasyonId, opNo, hedef }: { yon: string; istasyonId: number | null; opNo: number; hedef: number }) => <i>{`tup ${yon} ${String(istasyonId)} ${String(opNo)} ${String(hedef)}`}</i>,
  AdimMalzemeIste: ({ istasyonId, opNo, bitti, etiket }: { istasyonId: number | null; opNo: number; bitti: boolean; etiket: string }) => <b>{`iste ${String(istasyonId)} ${String(opNo)} ${String(bitti)} ${etiket}`}</b>,
}));
const { RotaSekmesi } = await import('./RotaSekmesi.tsx');
import type { RotaSekmesiBilgisi } from './RotaSekmesi.tsx';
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
// D4 alanları: Freze'de yer atanmamış ve hedef bilinmiyor; Kontrol fason (firma gelmez). ROTA_71 alanları bilmeyen eski cevap.
const ROTA_70: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: [
  { ...adim(99710, 10, 'Testere', 'bitti', 100), istasyon: 'ORN-TESTERE', makine: 'ORN-T1', fason: false, hedef: 40, yapilan: 40 },
  { ...adim(99720, 20, 'Torna', 'uretimde', 40), istasyon: 'ORN-TORNA-1', makine: 'ORN-CNC-2', fason: false, hedef: 40, yapilan: 16 },
  { ...adim(99730, 30, 'Freze', 'onceki'), istasyon: null, makine: null, fason: false, hedef: 0, yapilan: 0 },
  { ...adim(99740, 40, 'Kontrol', 'durdu', 0), istasyon: 'ORN-DIS', makine: 'ORN-M9', fason: true, hedef: 38, yapilan: 0 },
] };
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
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['OP', 'Adım', 'İstasyon', 'Makine', 'Adet', 'Durum', 'İlerleme']);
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

  it('D4: adımın istasyonu, makinesi ve sağlam/hedef adedi; fasonda yalnız "Fason", yer ya da hedef yoksa "—"', () => {
    ciz();
    const hucre = (ad: string, sutun: string) => satir(ad).querySelector(`td[data-sutun="${sutun}"]`)?.textContent;
    expect([hucre('Torna', 'istasyon'), hucre('Torna', 'makine'), hucre('Torna', 'adet')]).toEqual(['ORN-TORNA-1', 'ORN-CNC-2', '16 / 40']);
    expect([hucre('Testere', 'adet')]).toEqual(['40 / 40']);
    expect([hucre('Freze', 'istasyon'), hucre('Freze', 'makine'), hucre('Freze', 'adet')]).toEqual(['—', '—', '—']);
    expect([hucre('Kontrol', 'istasyon'), hucre('Kontrol', 'makine'), hucre('Kontrol', 'adet')]).toEqual(['ORN-DIS', 'Fason', '0 / 38']);
    expect(satir('Kontrol').querySelector('td[data-sutun="makine"] .tc-ay1-rs-fason')).not.toBeNull();
    expect(satir('Torna').querySelector('td[data-sutun="makine"] .tc-ay1-rs-fason')).toBeNull();
    cleanup();
    ciz({ secili: 2 });
    expect([hucre('Testere', 'istasyon'), hucre('Testere', 'makine'), hucre('Testere', 'adet')]).toEqual(['—', '—', '—']);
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

  it('4366: önceki adımın beklemesi sürüyorsa adımın altında bekleme bitişi; alan yoksa ya da null ise yazı yok', () => {
    const rota: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: ROTA_70.adimlar.map((a) => (a.isEmriId === 99730 ? { ...a, beklemeBitisi: '2026-12-09T13:30:00.000Z' } : { ...a, beklemeBitisi: null })) };
    ciz({}, { 9907: rota, 9908: ROTA_71 });
    expect(within(satir('Freze')).getByText(/Bekleme bitişi 09\.12 16:30/)).toBeTruthy();
    expect(within(satir('Torna')).queryByText(/Bekleme bitişi/)).toBeNull();
    cleanup();
    ciz();
    expect(screen.queryByText(/Bekleme bitişi/)).toBeNull();
  });

  it('4372: beklemesi süren adım yeşil "Başlayabilir" değil, uyarı tonunda "Bekleme sürüyor"', () => {
    const rota: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: ROTA_70.adimlar.map((a) => (a.isEmriId === 99730 ? { ...a, statu: 'bekleme' as const } : a)) };
    ciz({}, { 9907: rota, 9908: ROTA_71 });
    const cip = within(satir('Freze')).getByText('Bekleme sürüyor').closest('.tc-ay1-hz-cip')!;
    expect(cip.getAttribute('data-ton')).toBe('uyari');
    expect(within(satir('Freze')).queryByText('Başlayabilir')).toBeNull();
  });
});

describe('4646: Rota satırında giren ve çıkan malzeme', () => {
  it('her adımda Giren ve Çıkan tüpü adımın istasyonu ve hedefiyle; fasonda ve istasyonsuz adımda istasyon yok', () => {
    const rota: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: ROTA_70.adimlar.map((a, i) => ({ ...a, istasyonId: a.istasyon ? 50 + i : null })) };
    ciz({ malzeme: true }, { 9907: rota, 9908: ROTA_71 });
    expect(screen.getByRole('columnheader', { name: 'Giren' })).toBeTruthy();
    expect(within(satir('Torna')).getByText('tup gelen 51 20 40')).toBeTruthy();
    expect(within(satir('Torna')).getByText('tup cikan 51 20 40')).toBeTruthy();
    expect(within(satir('Freze')).getByText('tup gelen null 30 0')).toBeTruthy();
    expect(within(satir('Kontrol')).getByText('tup gelen null 40 38'), 'fason: istasyon okunmaz').toBeTruthy();
  });
  // 4646 D2 (kart a, madde 3): satırın Malzeme iste'si adımın istasyonuna ister; bitmiş adımda kapalı (bileşen nedenini yazar).
  it('her adımda Malzeme iste adımın istasyonu, OP ve emir no ile; bitmiş adım bitti işaretli, fasonda istasyon yok', () => {
    const rota: AdimDurumuTerminalCevabi = { emirId: 9907, adimlar: ROTA_70.adimlar.map((a, i) => ({ ...a, istasyonId: a.istasyon ? 50 + i : null })) };
    ciz({ malzeme: true }, { 9907: rota, 9908: ROTA_71 });
    expect(screen.getByRole('columnheader', { name: 'Malzeme' })).toBeTruthy();
    expect(within(satir('Testere')).getByText(/^iste 50 10 true .* · OP 10$/)).toBeTruthy();
    expect(within(satir('Torna')).getByText(/^iste 51 20 false .* · OP 20$/)).toBeTruthy();
    expect(within(satir('Kontrol')).getByText(/^iste null 40 false/), 'fason: istasyona istenmez').toBeTruthy();
  });
  it('malzeme verilmezse (önizleme) sütun yok', () => {
    ciz();
    expect(screen.queryByRole('columnheader', { name: 'Giren' })).toBeNull();
    expect(screen.queryByText(/^tup /)).toBeNull();
    expect(screen.queryByText(/^iste /)).toBeNull();
  });
});
