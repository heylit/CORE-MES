import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { SUREN_TASIMA, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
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
const TEZGAHLAR: KokpitModeli['tezgahlar'] = [
  { id: 'T1', kod: 'ORN-T1', ad: 'Torna bir', fason: false, grup: 'g1', grupAdi: 'ORN-Torna' },
  { id: 'T2', kod: 'ORN-T2', ad: 'Torna iki', fason: false, grup: 'g1', grupAdi: 'ORN-Torna' },
  { id: 'kisi-4', kod: 'ORN Operatör Bir', ad: 'ORN Operatör Bir', fason: false, grup: 'g2', grupAdi: 'ORN-Son kontrol' },
  { id: 'kisi-5', kod: 'ORN Operatör İki', ad: 'ORN Operatör İki', fason: false, grup: 'g2', grupAdi: 'ORN-Son kontrol' },
  // Adımın adayı olmayan kişi (yetkinliği ya da vardiyası yok): seçicide çıkmamalı.
  { id: 'kisi-9', kod: 'ORN Operatör Dokuz', ad: 'ORN Operatör Dokuz', fason: false, grup: 'g2', grupAdi: 'ORN-Son kontrol' },
];
const calisma = (w: Record<string, unknown> = {}, plan: unknown = { ozet: { wT: 30, late: 1, n: 4 }, dataVer: 1 }) =>
  ({ w: { yon: 'ileri', ...w }, plan, dataVer: 1 }) as unknown as PlanlamaCalismasi;

// 4233 D2: liste varsayılan katlıdır; davranış testleri kişinin "açık" seçimiyle başlar (katlama ayrı testte).
beforeEach(() => { localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.removeItem('coremes.kokpit-plan-sirasi'); });

function kur(ek: Partial<PlanSirasiOzellikleri> = {}, c = calisma()) {
  const { t, yazilan } = sahteTaslak(1, { wT: 20, late: 0, n: 4 });
  const secimYaz = vi.fn(), yerlestir = vi.fn(), bastanKur = vi.fn(), bildir = vi.fn();
  const o: PlanSirasiOzellikleri = {
    c, m: { isler: ISLER, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: KARTLAR, suzgecli: false, zaman: (x) => `t${String(x)}`, taslak: t, yazabilir: true, mesgul: false,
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

// 4288: emir satırı açılınca adımları; her adımda makine / kişi ve parça seçimi. E1 makineli Torna, insanlı Son kontrol, fason Kaplama.
const E1 = emir('E1', { adet: 44, adimlar: [
  { id: 'E1.10', ad: 'Torna', adaylar: ['T1', 'T2'] },
  { id: 'E1.20', ad: 'Son kontrol', adaylar: ['kisi-4', 'kisi-5'] },
  { id: 'E1.30', ad: 'Kaplama', adaylar: ['@F1'] },
] });
const F1 = emir('F1');
const isAdimi = (id: string, m: string, S: number, C: number, ek: Partial<KokpitIsi> = {}): KokpitIsi =>
  ({ id, job: id.split('.')[0] ?? '', ad: 'ORN-adim', m, S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const ADIM_ISLERI = {
  'E1.10': isAdimi('E1.10', 'T1', 8, 12), 'E1.20': isAdimi('E1.20', 'kisi-4', 12, 14, { sira: 1 }), 'E1.30': isAdimi('E1.30', '@F1', 14, 30, { fason: true, sira: 2 }),
  'F1.10': isAdimi('F1.10', 'T2', 10, 12),
};
const BOLUNMUS = {
  ...ADIM_ISLERI,
  'E1.10': isAdimi('E1.10', 'T1', 8, 11, { pay: { no: 1, n: 2, asil: 'E1.10', adet: 22 } }),
  'E1.10~2': isAdimi('E1.10~2', 'T2', 12, 15, { adim: 'E1.10', pay: { no: 2, n: 2, asil: 'E1.10', adet: 22 } }),
};
function kurAdim(ek: Partial<PlanSirasiOzellikleri> = {}, isler: Record<string, KokpitIsi> = ADIM_ISLERI) {
  const tasi = vi.fn(), bolAc = vi.fn();
  const k = kur({ m: { isler, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null), kart('F1', [F1], null)], tasi, bolAc, ...ek });
  ac('k:E1');
  return { ...k, tasi, bolAc };
}
const ac = (anahtar: string): void => { fireEvent.click(satir(anahtar).querySelector('.tc-tablo-ac-dugme')!); };
const adimlar = (): HTMLElement => screen.getByRole('table', { name: 'ORN-UE-E1 adımları' });
const secici = (ad: string): HTMLSelectElement => within(adimlar()).getByRole('combobox', { name: ad }) as HTMLSelectElement;
const adimSatiri = (id: string): HTMLElement => adimlar().querySelector(`tr[data-satir="${id}"]`)!;

describe('PlanSirasi adımları (4288)', () => {
  it('T10 açma oku yalnız adımlı tek emir satırında: çok emirli siparişin kart satırında yok, emir satırlarında var; adımsız emirde yok', () => {
    kur({ kartlar: [...KARTLAR, kart('Z1', [emir('Z1', { adimlar: [] })], null)] });
    const oklu = [...document.querySelectorAll('[data-ps-satir]')].filter((x) => x.querySelector('.tc-tablo-ac-dugme')).map((x) => x.getAttribute('data-ps-satir'));
    expect(oklu).toEqual(['k:C1', 'e:A2', 'e:A1', 'k:sp:2', 'k:D1']);
  });

  it('T16 Plan sırasında sütun süzgeci yok', () => {
    kurAdim();
    expect(document.querySelectorAll('button[aria-label$=" sütunu"]').length).toBe(0);
  });

  it('T3 adım satırları istasyonu, kaynağı, planı ve durumu yazar', () => {
    kurAdim();
    expect(within(adimSatiri('E1.10')).getByText('ORN-Torna')).toBeTruthy();
    expect(secici('1. adım makine').value).toBe('T1');
    expect(secici('2. adım kişi').value).toBe('kisi-4');
    expect(adimSatiri('E1.10').querySelector('[data-sutun="plan"]')?.textContent).toBe('t8 – t12');
    expect(adimSatiri('E1.10').querySelector('[data-sutun="durum"]')?.textContent).toBe('Planlı');
  });

  it('T4 kişi seçicisi yalnız adımın adaylarını listeler', () => {
    kurAdim();
    expect([...secici('2. adım kişi').options].map((o) => o.value)).toEqual(['kisi-4', 'kisi-5']);
    expect([...secici('1. adım makine').options].map((o) => o.textContent)).toEqual(['ORN-T1 · Torna bir', 'ORN-T2 · Torna iki']);
  });

  it('T5 makine seçimi taşımayı o kaynaktaki ilk boşlukla çağırır; aynı kaynak çağırmaz', () => {
    const { tasi } = kurAdim();
    fireEvent.change(secici('1. adım makine'), { target: { value: 'T2' } });
    // T2'de F1 10-12 dolu: Torna 4 saat sürer, şimdi 8'den sonra yeten ilk boşluk 12.
    expect(tasi).toHaveBeenCalledWith('E1.10', 'T2', 12);
    fireEvent.change(secici('2. adım kişi'), { target: { value: 'kisi-5' } });
    expect(tasi).toHaveBeenLastCalledWith('E1.20', 'kisi-5', 12);
    expect(tasi).toHaveBeenCalledTimes(2);
  });

  it('T6 süren adımda seçici açık, altında taşımanın işi durduracağı yazar', () => {
    kurAdim({}, { ...ADIM_ISLERI, 'E1.10': isAdimi('E1.10', 'T1', 6, 12, { basladi: true }) });
    expect(secici('1. adım makine').disabled).toBe(false);
    expect(within(adimSatiri('E1.10')).getByText(SUREN_TASIMA)).toBeTruthy();
    expect(within(adimSatiri('E1.20')).queryByText(SUREN_TASIMA)).toBeNull();
  });

  it('T7 biten adımda seçiciler kapalı ve nedeni yazar; fason adımda seçici yok', () => {
    kurAdim({}, { ...ADIM_ISLERI, 'E1.10': isAdimi('E1.10', 'T1', 4, 7, { basladi: true, bitti: true }) });
    expect(secici('1. adım makine').disabled).toBe(true);
    expect(secici('1. adım makine').title).toBe('Biten adım');
    expect(secici('1. adım kaç parça').disabled).toBe(true);
    const fason = adimSatiri('E1.30');
    expect(fason.querySelector('[data-sutun="kaynak"]')?.textContent).toBe('Fason');
    expect(within(fason).queryAllByRole('combobox')).toEqual([]);
  });

  it('T9 plansız emirde adımlar görünür, seçiciler kapalı', () => {
    kur();
    ac('k:D1');
    const t = screen.getByRole('table', { name: 'ORN-UE-D1 adımları' });
    expect(t.querySelectorAll('tbody tr[data-satir]').length).toBe(1);
    const l = within(t).getAllByRole('combobox') as HTMLSelectElement[];
    expect(l.map((x) => [x.disabled, x.title])).toEqual([[true, 'Önce emri yerleştirin'], [true, 'Önce emri yerleştirin']]);
  });

  it('T11 T12 parça seçimi Planda böl panelini o parça sayısıyla açar', () => {
    const { bolAc } = kurAdim();
    expect([...secici('1. adım kaç parça').options].map((o) => o.textContent)).toEqual(['Bölünmez', '2 parça']);
    fireEvent.change(secici('1. adım kaç parça'), { target: { value: '2' } });
    expect(bolAc).toHaveBeenCalledWith('E1.10', 2);
    cleanup();
    const b = kurAdim({}, BOLUNMUS);
    expect(secici('1. adım kaç parça').value).toBe('2');
    fireEvent.change(secici('1. adım kaç parça'), { target: { value: '1' } });
    expect(b.bolAc).toHaveBeenCalledWith('E1.10', 1);
  });

  it('T13 bölünmüş adımda kaynak hücresi payları yazar, seçici yok', () => {
    kurAdim({}, BOLUNMUS);
    expect(adimSatiri('E1.10').querySelector('[data-sutun="kaynak"]')?.textContent).toBe('22 · ORN-T1 · Torna bir + 22 · ORN-T2 · Torna iki');
    expect(within(adimlar()).queryByRole('combobox', { name: '1. adım makine' })).toBeNull();
    expect(adimSatiri('E1.10').querySelector('[data-sutun="plan"]')?.textContent).toBe('t8 – t15');
  });

  it('T14 yazamayan kişide seçiciler kapalı ve nedeni yazar', () => {
    kurAdim({ yazabilir: false });
    for (const ad of ['1. adım makine', '1. adım kaç parça', '2. adım kişi']) {
      expect([secici(ad).disabled, secici(ad).title]).toEqual([true, 'Planı yalnız yazabilen kişi değiştirir']);
    }
  });

  it('T15 süzgeç açıkken sıra değişmez ama adımın kaynağı değişir', () => {
    const { tasi } = kurAdim({ suzgecli: true });
    expect(document.querySelectorAll('.tc-pyq-ps-tut').length).toBe(0);
    expect(screen.queryAllByRole('button', { name: /bir sıra (yukarı|aşağı)/ })).toEqual([]);
    fireEvent.change(secici('1. adım makine'), { target: { value: 'T2' } });
    expect(tasi).toHaveBeenCalledTimes(1);
  });

  it('T19 kaynak değişince sırası değişen emir, taslak durulunca bir kez bildirilir', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { tasi, bildir, r, o } = kurAdim();
      fireEvent.change(secici('1. adım makine'), { target: { value: 'T2' } });
      expect(tasi).toHaveBeenCalledTimes(1);
      // Taşıma taslağa yazılırken (meşgul) sıra değişse de bildirilmez; dizme bitince son sıra bildirilir.
      const yeni = { ...ADIM_ISLERI, 'E1.10': isAdimi('E1.10', 'T2', 12, 16), 'E1.20': isAdimi('E1.20', 'kisi-4', 16, 18, { sira: 1 }) };
      r.rerender(<PlanSirasi {...o} mesgul m={{ ...o.m, isler: yeni }} />);
      act(() => { vi.advanceTimersByTime(2000); });
      expect(bildir).not.toHaveBeenCalled();
      r.rerender(<PlanSirasi {...o} m={{ ...o.m, isler: yeni }} />);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(bildir.mock.calls).toEqual([['ORN-UE-E1 1. sıradan 2. sıraya geçti.']]);
    } finally { vi.useRealTimers(); }
  });

  it('adet aday sayısından azsa parça seçeneği adetle sınırlı', () => {
    kurAdim({ kartlar: [kart('E1', [{ ...E1, adet: 1 }], null), kart('F1', [F1], null)] });
    expect([...secici('1. adım kaç parça').options].map((o) => o.textContent)).toEqual(['Bölünmez']);
    expect(secici('1. adım kaç parça').disabled).toBe(true);
  });

  it('taslak yazılırken ya da taslak yokken kaynak ve parça seçicisi kapalı', () => {
    kurAdim({ mesgul: true });
    expect([secici('1. adım makine').disabled, secici('1. adım kaç parça').disabled, secici('2. adım kişi').disabled]).toEqual([true, true, true]);
    cleanup();
    kurAdim({ taslak: null });
    expect([secici('1. adım makine').disabled, secici('1. adım kaç parça').disabled]).toEqual([true, true]);
  });

  it('bildirilen satır vurgulanır ve vurgu 2,4 sn sonra kalkar; 60 sn sonra gelen sıra değişikliği bildirilmez', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const yeni = { ...ADIM_ISLERI, 'E1.10': isAdimi('E1.10', 'T2', 12, 16), 'E1.20': isAdimi('E1.20', 'kisi-4', 16, 18, { sira: 1 }) };
      const a = kurAdim();
      fireEvent.change(secici('1. adım makine'), { target: { value: 'T2' } });
      a.r.rerender(<PlanSirasi {...a.o} m={{ ...a.o.m, isler: yeni }} />);
      act(() => { vi.advanceTimersByTime(400); });
      expect(a.bildir).toHaveBeenCalledTimes(1);
      expect(satir('k:E1').hasAttribute('data-vurgu')).toBe(true);
      act(() => { vi.advanceTimersByTime(2400); });
      expect(satir('k:E1').hasAttribute('data-vurgu')).toBe(false);
      cleanup();
      const b = kurAdim();
      fireEvent.change(secici('1. adım makine'), { target: { value: 'T2' } });
      act(() => { vi.advanceTimersByTime(61_000); });
      b.r.rerender(<PlanSirasi {...b.o} m={{ ...b.o.m, isler: yeni }} />);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(b.bildir).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('T20 Planda böl açıkken parça seçici paneldeki sayıyı taslak diye gösterir', () => {
    kurAdim({ bolAcik: { isId: 'E1.10', parca: 2 } });
    const s = secici('1. adım kaç parça');
    expect(s.value).toBe('2');
    expect(s.selectedOptions[0]?.textContent).toBe('2 parça (taslak)');
    expect(s.hasAttribute('data-taslak')).toBe(true);
    expect(secici('2. adım kaç parça').hasAttribute('data-taslak')).toBe(false);
  });
});
