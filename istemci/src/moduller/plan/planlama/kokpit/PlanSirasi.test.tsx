import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { KokpitEmri, KokpitIsi } from './kurallar.ts';
import { PlanSirasi, type PlanSirasiOzellikleri } from './PlanSirasi.tsx';
import { sahteTaslak } from './taslak-test-yardim.ts';
import type { SiraKarti } from './yerlestirme.ts';

// 4211 plan sırası listesi. Uydurma örnek (ORN-): ORN-SP-1 (A1, A2), ORN-SP-2 (B1), siparişsiz C1, plansız D1. Planda C1, A2, B1, A1 sırası.
const emir = (id: string, ek: Partial<KokpitEmri> = {}): KokpitEmri => ({ id, no: `ORN-UE-${id}`, urun: `ORN-Mil ${id}`, adet: 10, termin: 100, bitis: 50, durum: 'iyi', gecikme: null, adimlar: [{ id: `${id}.10`, ad: 'Torna', adaylar: ['T1'] }], ...ek });
const isi = (id: string, S: number): KokpitIsi => ({ id, job: id.split('.')[0] ?? '', ad: 'Torna', m: 'T1', S, C: S + 4, basladi: false, fason: false, kilitli: false, sira: 0 });
const A1 = emir('A1'), A2 = emir('A2', { termin: null }), B1 = emir('B1', { durum: 'gec', gecikme: 5 }), C1 = emir('C1'), D1 = emir('D1', { durum: 'plansiz', bitis: null, termin: null });
const kart = (kok: string, emirler: KokpitEmri[], siparis: string | null): SiraKarti => ({ kok, siparis: siparis ? { no: siparis, musteri: 'ORN-Musteri' } : null, emirler, termin: 100, adim: emirler.length, yerlesen: emirler.length, durum: 'iyi' } as SiraKarti);
const KARTLAR = [kart('sp:1', [A1, A2], 'ORN-SP-1'), kart('sp:2', [B1], 'ORN-SP-2'), kart('C1', [C1], null), kart('D1', [D1], null)];
const ISLER = { 'C1.10': isi('C1.10', 8), 'A2.10': isi('A2.10', 12), 'B1.10': isi('B1.10', 16), 'A1.10': isi('A1.10', 20) };
const calisma = (w: Record<string, unknown> = {}, plan: unknown = { ozet: { wT: 30, late: 1, n: 4 }, dataVer: 1 }) =>
  ({ w: { yon: 'ileri', ...w }, plan, dataVer: 1 }) as unknown as PlanlamaCalismasi;

// 4233 D2: liste varsayılan katlıdır; davranış testleri kişinin "açık" seçimiyle başlar (katlama ayrı testte).
beforeEach(() => { localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.removeItem('coremes.kokpit-plan-sirasi'); });

function kur(ek: Partial<PlanSirasiOzellikleri> = {}, c = calisma()) {
  const { t, yazilan } = sahteTaslak(1, { wT: 20, late: 0, n: 4 });
  const secimYaz = vi.fn(), yerlestir = vi.fn(), bastanKur = vi.fn(), bildir = vi.fn();
  const o: PlanSirasiOzellikleri = {
    c, m: { isler: ISLER }, kartlar: KARTLAR, suzgecli: false, zaman: (x) => `t${String(x)}`, taslak: t, yazabilir: true, mesgul: false,
    secim: new Set(), secimYaz, yerlestir, bastanKur, bildir, ...ek,
  };
  const r = render(<PlanSirasi {...o} />);
  return { t, yazilan, secimYaz, yerlestir, bastanKur, bildir, r, o };
}
const satir = (anahtar: string): HTMLElement => document.querySelector(`[data-ps-satir="${anahtar}"]`)!;

describe('PlanSirasi (4211)', () => {
  it('4233 D2: varsayılan katlı; başlık emir sayısını yazar, basınca açılır ve seçim saklanır; seçim varken katlanmaz', () => {
    localStorage.removeItem('coremes.kokpit-plan-sirasi');
    const { r, o } = kur();
    const dugme = screen.getByRole('button', { name: /Plan sırası/ });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(dugme.textContent).toMatch(/\d+ emir/);
    expect(document.querySelector('[data-ps-satir]')).toBeNull();
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('[data-ps-satir]').length).toBeGreaterThan(0);
    expect(localStorage.getItem('coremes.kokpit-plan-sirasi')).toBe('acik');
    fireEvent.click(dugme);
    expect(localStorage.getItem('coremes.kokpit-plan-sirasi')).toBe('kapali');
    r.rerender(<PlanSirasi {...o} secim={new Set(['k:C1'])} />);
    expect(screen.getByRole('button', { name: /Plan sırası/ }).getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('[data-ps-satir]').length).toBeGreaterThan(0);
  });
  it('satırlar plandaki sırayla; çok emirli siparişin emirleri altında; plansızın sırası yok', () => {
    kur();
    const satirlar = [...document.querySelectorAll('[data-ps-satir]')].map((x) => [x.getAttribute('data-ps-satir'), x.querySelector('.tc-pyq-ps-no')?.textContent]);
    expect(satirlar).toEqual([['k:C1', '1'], ['k:sp:1', '2'], ['e:A2', '2.1'], ['e:A1', '2.2'], ['k:sp:2', '3'], ['k:D1', '—']]);
    expect(within(satir('k:sp:2')).getByText('5 sa geç')).toBeTruthy();
    expect(within(satir('k:D1')).queryByRole('button', { name: /sırasını değiştir/ })).toBeNull();
  });

  it('↑ ile sipariş bir öne geçer: sıra komutu dizmesiz yazılır, etkisi hesaplanır; Uygula dizmeyi taslağa yazar', async () => {
    const { t, yazilan } = kur();
    fireEvent.click(within(satir('k:sp:2')).getByRole('button', { name: 'ORN-SP-2 bir sıra yukarı' }));
    // [C1, ORN-SP-1, ORN-SP-2] -> ORN-SP-2 ikinci sıraya: önündeki C1 ile elle sıraya girer; dizilecekler yer değiştiren iki sipariş.
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1'], isler: ['A2', 'A1', 'B1'] }]); });
    expect(t.yaz).toHaveBeenCalledWith(yazilan[0], false);
    const etki = await screen.findByRole('region', { name: 'Sıranın etkisi' });
    expect(screen.getByText('ORN-SP-2 2. sıraya geçer; aradaki 1 sipariş yeniden dizilir. Başlamış ve kilitli iş yerinde kalır.')).toBeTruthy();
    expect(t.degerlendir).toHaveBeenCalledWith({ tur: 'plan-uygula', isler: ['A2', 'A1', 'B1'] });
    fireEvent.click(within(etki).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(t.dizmeyiYaz).toHaveBeenCalledWith('ORN-is'); });
  });

  it('klavyede tutamakla ↓; emir yalnız kendi siparişinde taşınır', async () => {
    const { yazilan } = kur();
    fireEvent.keyDown(within(satir('e:A2')).getByRole('button', { name: /ORN-UE-A2 sırasını değiştir/ }), { key: 'ArrowDown' });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'A1', 'A2'], isler: ['A2', 'A1'] }]); });
  });

  it('sıra no yazılınca sipariş o sıraya geçer', async () => {
    const { yazilan } = kur();
    fireEvent.click(within(satir('k:C1')).getByRole('button', { name: /ORN-UE-C1 sıra no 1/ }));
    const kutu = within(satir('k:C1')).getByRole('spinbutton', { name: 'ORN-UE-C1 sıra no' });
    fireEvent.change(kutu, { target: { value: '3' } });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['A2', 'A1', 'B1', 'C1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
  });

  it('sürükle-bırak: sipariş başka siparişin önüne bırakılır', async () => {
    const { yazilan } = kur();
    const tut = within(satir('k:sp:2')).getByRole('button', { name: /ORN-SP-2 sırasını değiştir/ });
    const hedef = satir('k:C1');
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.dragStart(tut, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    // jsdom sürükleme olayına imleç yerini koymaz: satırın üst yarısı elle verilir.
    const ustYari = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 5 }); return ev; };
    fireEvent(hedef, ustYari(createEvent.dragOver(hedef)));
    expect(hedef.getAttribute('data-birak')).toBe('once');
    expect(screen.getByText(/Bırakınca: ORN-SP-2 1\. sıraya geçer/)).toBeTruthy();
    fireEvent(hedef, ustYari(createEvent.drop(hedef)));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['B1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
  });

  it('süzgeç açıkken ya da yazamayan kişide sıra değişmez; nedeni yazar', () => {
    kur({ suzgecli: true });
    expect(screen.getByText('Sırayı değiştirmek için süzgeci ve aramayı kaldırın.')).toBeTruthy();
    expect(document.querySelector('.tc-pyq-ps-tut')).toBeNull();
    cleanup();
    kur({ yazabilir: false });
    expect(document.querySelector('.tc-pyq-ps-tut')).toBeNull();
    expect(document.querySelector('.tc-pyq-ps-kutu')).toBeNull();
  });

  it('elle sıradaki sipariş başta ve işaretli; Elle sırayı kaldır sırayı boşaltır', async () => {
    const { yazilan } = kur({}, calisma({ sira: ['B1'] }));
    expect(document.querySelector('[data-ps-satir]')?.getAttribute('data-ps-satir')).toBe('k:sp:2');
    expect(within(satir('k:sp:2')).getByTitle(/Elle sırada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Elle sırayı kaldır' }));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: [], isler: ['B1'] }]); });
  });

  it('satırın yönü: siparişe verilen yön emirlerine yazılır; terminsiz emre Geri verilmez ve söylenir', async () => {
    const { t, yazilan, bildir } = kur();
    const sec = within(satir('k:sp:1')).getByRole('combobox', { name: 'ORN-SP-1 yönü' }) as HTMLSelectElement;
    expect(sec.value).toBe('plan');
    fireEvent.change(sec, { target: { value: 'geri' } });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'yon', emirId: 'A1', yon: 'geri' }]); });
    expect(t.yaz).toHaveBeenCalledWith(yazilan[0], true);
    await waitFor(() => { expect(bildir).toHaveBeenCalledWith('1 emrin yönü geri oldu; termini olmayan 1 emir ileri kaldı. Geri al ile alınır.'); });
    // Termini olmayan emrin satırında Geri seçeneği kapalıdır.
    const a2 = within(satir('e:A2')).getByRole('combobox', { name: 'ORN-UE-A2 yönü' });
    expect((within(a2).getByRole('option', { name: 'Geri (termin yok)' }) as HTMLOptionElement).disabled).toBe(true);
  });

  it('emirleri ayrı yönlü sipariş Karışık görünür', () => {
    kur({}, calisma({ yonEmir: { A1: 'geri' } }));
    expect((within(satir('k:sp:1')).getByRole('combobox', { name: 'ORN-SP-1 yönü' }) as HTMLSelectElement).value).toBe('karisik');
    expect((within(satir('e:A1')).getByRole('combobox', { name: 'ORN-UE-A1 yönü' }) as HTMLSelectElement).value).toBe('geri');
  });

  it('seçim: satır kutusu seçimi değiştirir; seçim çubuğu sipariş ve emri ayrı sayar ve eylemleri seçime yollar', async () => {
    const { secimYaz } = kur();
    fireEvent.click(within(satir('e:A1')).getByRole('checkbox', { name: 'ORN-UE-A1 seç' }));
    expect([...(secimYaz.mock.calls[0]![0] as Set<string>)]).toEqual(['e:A1']);
    cleanup();
    const { yerlestir, bastanKur, yazilan } = kur({ secim: new Set(['k:sp:2', 'e:A1', 'k:D1']) });
    const cubuk = screen.getByRole('toolbar', { name: 'Seçilenler' });
    expect(cubuk.textContent).toContain('3 seçili: 1 sipariş, 2 emir');
    fireEvent.click(within(cubuk).getByRole('button', { name: /Yerleştir/ }));
    fireEvent.click(within(cubuk).getByRole('menuitem', { name: /İleri/ }));
    expect(yerlestir).toHaveBeenCalledWith(['D1'], 'ileri');
    fireEvent.click(within(cubuk).getByRole('button', { name: /Baştan kur/ }));
    expect(bastanKur).toHaveBeenCalledWith(['sp:2', 'D1'], ['A1']);
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Sırada başa al' }));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['A2', 'A1', 'B1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
  });

  it('kartı seçili siparişin emir kutuları işaretli ve pasif', () => {
    kur({ secim: new Set(['k:sp:1']) });
    const k = within(satir('e:A1')).getByRole('checkbox', { name: 'ORN-UE-A1 seç' }) as HTMLInputElement;
    expect(k.checked && k.disabled).toBe(true);
  });
});
