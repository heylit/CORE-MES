import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { SUREN_TASIMA, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import { MemoryRouter } from 'react-router-dom';
import { HazirlikBaglami } from './hazirlik.ts';
import { AdimNedenleriSaglayici, type AdimNedenleri } from './adim-nedenleri.ts';
import { PlanSirasi, TakvimCipi, type PlanSirasiOzellikleri } from './PlanSirasi.tsx';
import { kartTasi, siraliKartlar, type EmirBilgisi } from './plan-sirasi.ts';
import { sahteTaslak } from './taslak-test-yardim.ts';
import type { SiraKarti } from './yerlestirme.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';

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

function kur(ek: Partial<PlanSirasiOzellikleri> = {}, c = calisma(), nedenler: AdimNedenleri = new Map()) {
  const { t, yazilan } = sahteTaslak(1, { wT: 20, late: 0, n: 4 });
  const secimYaz = vi.fn(), yerlestir = vi.fn(), bastanKur = vi.fn(), bildir = vi.fn();
  const o: PlanSirasiOzellikleri = {
    c, m: { isler: ISLER, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: KARTLAR, zaman: (x) => `t${String(x)}`, taslak: t, yazabilir: true, mesgul: false,
    secim: new Set(), secimYaz, yerlestir, bastanKur, bildir, ...ek,
  };
  const r = render(<PlanSirasi {...o} />, { wrapper: ({ children }) => <AdimNedenleriSaglayici.Provider value={{ nedenler, acabilir: () => true }}>{children}</AdimNedenleriSaglayici.Provider> });
  return { t, yazilan, secimYaz, yerlestir, bastanKur, bildir, r, o };
}
const satir = (anahtar: string): HTMLElement => document.querySelector(`[data-ps-satir="${anahtar}"]`)!;

describe('PlanSirasi (4211)', () => {
  it('emir numarası yana kaydırınca yerinde kalır; malzeme sütunu kayar (4950 PL-9)', () => {
    kur();
    const sabit = (ad: RegExp): boolean => screen.getAllByRole('columnheader', { name: ad })[0]!.classList.contains('tc-tablo-sabit-sol');
    expect([sabit(/Sıra ve emir/), sabit(/Malzeme/)]).toEqual([true, false]);
  });

  it('malzemesi eksik emrin durumunun yanında işaret ve nedeni yazar; malzemesi stokta olanda yok (4950 PL-8)', () => {
    const sat = (durum: 'eksik' | 'stokta' | 'terminsiz') => [{ kod: 'ORN-M', ad: 'ORN çubuk', birim: 'kg', adimId: null, ihtiyac: 5, stoktan: 0, siparisten: 0, eksik: durum === 'eksik' ? 5 : 0, durum, an: null, siparisler: [] }];
    kur({ malzeme: { C1: sat('eksik'), B1: sat('stokta') } });
    expect(screen.getAllByRole('img', { name: 'Malzemesi eksik ve siparişi yok; plan zamanında gelmiş saydı' }).map((x) => x.textContent)).toEqual(['malzeme eksik']);
    cleanup();
    kur({ malzeme: { C1: sat('terminsiz') } });
    expect(screen.getAllByRole('img', { name: 'Malzemesi siparişte ama termini yok; plan zamanında gelmiş saydı' }).map((x) => x.textContent)).toEqual(['termini yok']);
  });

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
  it('satırlar plandaki sırayla (4361 b): sipariş satırı yok, siparişin emirleri art arda "n.m"; plansızın sırası yok', () => {
    kur();
    const satirlar = [...document.querySelectorAll('[data-ps-satir]')].map((x) => [x.getAttribute('data-ps-satir'), x.querySelector('.tc-pyq-ps-no')?.textContent]);
    expect(satirlar).toEqual([['k:C1', '1'], ['e:A2', '2.1'], ['e:A1', '2.2'], ['e:B1', '3.1'], ['k:D1', '—']]);
    expect(within(satir('e:B1')).getByText('5 sa geç')).toBeTruthy();
    expect(within(satir('k:D1')).queryByRole('button', { name: /sırasını değiştir/ })).toBeNull();
  });

  it('↑ ile sipariş bir öne geçer (4361 b: siparişin ilk emrinde ↑ bütün siparişi kaydırır): sıra komutu dizmesiz yazılır, etkisi hesaplanır; Uygula dizmeyi taslağa yazar', async () => {
    const { t, yazilan } = kur();
    fireEvent.click(within(satir('e:B1')).getByRole('button', { name: 'ORN-UE-B1 bir sıra yukarı' }));
    // [C1, ORN-SP-1, ORN-SP-2] -> ORN-SP-2 ikinci sıraya: önündeki C1 ile elle sıraya girer; dizilecekler yer değiştiren iki sipariş.
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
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

  it('sürükle-bırak (4361 b): emir başka siparişin satırına bırakılınca bütün siparişi taşır', async () => {
    const { yazilan } = kur();
    const tut = within(satir('e:B1')).getByRole('button', { name: /ORN-UE-B1 sırasını değiştir/ });
    const hedef = satir('k:C1');
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.dragStart(tut, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    // jsdom sürükleme olayına imleç yerini koymaz: satırın üst yarısı elle verilir.
    const ustYari = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 5 }); return ev; };
    fireEvent(hedef, ustYari(createEvent.dragOver(hedef)));
    expect(hedef.getAttribute('data-birak')).toBe('once');
    expect(screen.getByText('1. sıraya geçer')).toBeTruthy();
    fireEvent(hedef, ustYari(createEvent.drop(hedef)));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['B1', 'C1', 'A2', 'A1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
  });

  // 5518: C1, ORN-SP-1 (A2, A1), ORN-SP-2 (B1) sırasında ORN-SP-1 süzgeçte görünmez.
  it('süzgeç açıkken satır görünen komşusunun önüne ya da arkasına geçer; sıra no bütün plandaki yeri, görünmeyen sipariş yerinde', async () => {
    const gorunenKartlar = new Set(['C1', 'sp:2']);
    const { yazilan } = kur({ gorunenKartlar });
    expect([...document.querySelectorAll('[data-ps-satir]')].map((x) => x.getAttribute('data-ps-satir'))).toEqual(['k:C1', 'e:B1']);
    expect(satir('e:B1').textContent).toContain('3.1');
    fireEvent.keyDown(within(satir('e:B1')).getByRole('button', { name: /sırasını değiştir/ }), { key: 'ArrowUp' });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['B1', 'C1', 'A2', 'A1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
    cleanup();
    const ikinci = kur({ gorunenKartlar });
    fireEvent.keyDown(within(satir('k:C1')).getByRole('button', { name: /sırasını değiştir/ }), { key: 'ArrowDown' });
    await waitFor(() => { expect(ikinci.yazilan).toEqual([{ tur: 'sira', sira: ['A2', 'A1', 'B1', 'C1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
    cleanup();
    // Görünen tek kartta komşu yok: ok, görünmeyenlerin arasında gezdirmez.
    const tek = kur({ gorunenKartlar: new Set(['sp:2']) });
    fireEvent.keyDown(within(satir('e:B1')).getByRole('button', { name: /sırasını değiştir/ }), { key: 'ArrowUp' });
    expect(tek.yazilan).toEqual([]);
  });

  it('sütun sıralaması açıkken ya da yazamayan kişide sıra değişmez; sıralamanın nedeni yazar', () => {
    kur();
    fireEvent.click(screen.getAllByRole('button', { name: /^Termin/ })[0]!);
    expect(screen.getByText('Sütun sıralaması açıkken elle sıra değişmez; sıralamayı kaldırınca sürükleyebilirsiniz.')).toBeTruthy();
    expect(document.querySelector('.tc-pyq-ps-tut')).toBeNull();
    cleanup();
    kur({ yazabilir: false });
    expect(document.querySelector('.tc-pyq-ps-tut')).toBeNull();
    expect(document.querySelector('.tc-pyq-ps-kutu')).toBeNull();
  });

  it('elle sıradaki sipariş başta ve işaretli; Elle sırayı kaldır sırayı boşaltır', async () => {
    const { yazilan } = kur({}, calisma({ sira: ['B1'] }));
    expect(document.querySelector('[data-ps-satir]')?.getAttribute('data-ps-satir')).toBe('e:B1');
    expect(within(satir('e:B1')).getByTitle(/Elle sırada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Elle sırayı kaldır' }));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: [], isler: ['B1'] }]); });
  });

  it('satırın yönü emrine yazılır; terminsiz emre Geri verilmez', async () => {
    const { t, yazilan, bildir } = kur();
    const sec = within(satir('e:A1')).getByRole('combobox', { name: 'ORN-UE-A1 yönü' }) as HTMLSelectElement;
    expect(sec.value).toBe('plan');
    fireEvent.change(sec, { target: { value: 'geri' } });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'yon', emirId: 'A1', yon: 'geri' }]); });
    expect(t.yaz).toHaveBeenCalledWith(yazilan[0], true);
    await waitFor(() => { expect(bildir).toHaveBeenCalledWith('1 emrin yönü geri oldu. Geri al ile alınır.'); });
    // Termini olmayan emrin satırında Geri seçeneği kapalıdır.
    const a2 = within(satir('e:A2')).getByRole('combobox', { name: 'ORN-UE-A2 yönü' });
    expect((within(a2).getByRole('option', { name: 'Geri (termin yok)' }) as HTMLOptionElement).disabled).toBe(true);
  });

  it('emrin kendi yönü görünür', () => {
    kur({}, calisma({ yonEmir: { A1: 'geri' } }));
    expect((within(satir('e:A2')).getByRole('combobox', { name: 'ORN-UE-A2 yönü' }) as HTMLSelectElement).value).toBe('plan');
    expect((within(satir('e:A1')).getByRole('combobox', { name: 'ORN-UE-A1 yönü' }) as HTMLSelectElement).value).toBe('geri');
  });

  it('seçim: satır kutusu seçimi değiştirir; seçim çubuğu emir sayar ve eylemleri seçime yollar; Sırada başa al seçili satırların bütün siparişini alır', async () => {
    const { secimYaz } = kur();
    fireEvent.click(within(satir('e:A1')).getByRole('checkbox', { name: 'ORN-UE-A1 seç' }));
    expect([...(secimYaz.mock.calls[0]![0] as Set<string>)]).toEqual(['e:A1']);
    cleanup();
    const { yerlestir, bastanKur, yazilan } = kur({ secim: new Set(['e:B1', 'e:A1', 'k:D1']) });
    const cubuk = screen.getByRole('toolbar', { name: 'Seçilenler' });
    expect(cubuk.textContent).toContain('3 emir seçili');
    fireEvent.click(within(cubuk).getByRole('button', { name: /Yerleştir/ }));
    fireEvent.click(within(cubuk).getByRole('menuitem', { name: /İleri/ }));
    expect(yerlestir).toHaveBeenCalledWith(['D1'], 'ileri');
    fireEvent.click(within(cubuk).getByRole('button', { name: /Baştan kur/ }));
    expect(bastanKur).toHaveBeenCalledWith(['D1'], ['A1', 'B1']);
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Sırada başa al' }));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['A2', 'A1', 'B1', 'C1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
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
function kurAdim(ek: Partial<PlanSirasiOzellikleri> = {}, isler: Record<string, KokpitIsi> = ADIM_ISLERI, nedenler: AdimNedenleri = new Map()) {
  const tasi = vi.fn(), bolAc = vi.fn();
  const k = kur({ m: { isler, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null), kart('F1', [F1], null)], tasi, bolAc, ...ek }, calisma(), nedenler);
  ac('k:E1');
  return { ...k, tasi, bolAc };
}
const ac = (anahtar: string): void => { fireEvent.click(satir(anahtar).querySelector('.tc-tablo-ac-dugme')!); };
const adimlar = (): HTMLElement => screen.getByRole('table', { name: 'ORN-UE-E1 adımları' });
const secici = (ad: string): HTMLSelectElement => within(adimlar()).getByRole('combobox', { name: ad }) as HTMLSelectElement;
const adimSatiri = (id: string): HTMLElement => adimlar().querySelector(`tr[data-satir="${id}"]`)!;

describe('PlanSirasi adımları (4288)', () => {
  it('T10 açma oku adımlı her emir satırında (4361 b: sipariş satırı yok); adımsız emirde yok', () => {
    kur({ kartlar: [...KARTLAR, kart('Z1', [emir('Z1', { adimlar: [] })], null)] });
    const oklu = [...document.querySelectorAll('[data-ps-satir]')].filter((x) => x.querySelector('.tc-tablo-ac-dugme')).map((x) => x.getAttribute('data-ps-satir'));
    expect(oklu).toEqual(['k:C1', 'e:A2', 'e:A1', 'e:B1', 'k:D1']);
  });

  it('T16 (4361 karar a ile ters): Plan sırası ortak tablo ızgarasında, başlıklarda sütun menüsü var', () => {
    kurAdim();
    expect(document.querySelectorAll('button[aria-label$=" sütunu"]').length).toBeGreaterThan(0);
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

  it('5525: adayı olmayan adımda "Fason" değil "Uygun kaynak yok" yazar, seçici yok; gerçek fason "Fason" kalır', () => {
    const { 'E1.20': _iki, ...isler } = ADIM_ISLERI;
    kurAdim({ kartlar: [kart('E1', [{ ...E1, durum: 'plansiz', adimlar: E1.adimlar.map((a) => (a.id === 'E1.20' ? { ...a, adaylar: [] } : a)) }], null)] }, isler);
    const kaynak = (id: string) => adimSatiri(id).querySelector('[data-sutun="kaynak"]')?.textContent;
    expect([kaynak('E1.20'), kaynak('E1.30')]).toEqual(['Uygun kaynak yok', 'Fason']);
    expect(within(adimSatiri('E1.20')).queryAllByRole('combobox')).toEqual([]);
  });

  it('5525: sunucunun nedeni kaynak hücresinde cümlesiyle yazar; yeri olan adımda neden yazılmaz', () => {
    const { 'E1.20': _iki, ...isler } = ADIM_ISLERI;
    const n = { uretimEmriId: 1, emirNo: 'ORN-UE-E1', opNo: 20, motorOpNo: 20, kaynakTuru: 'kisi', neden: 'ORN istasyonundaki yetkin kişinin vardiyası seçilmedi.', nedenKodu: 'kisi-vardiyasiz', hedef: null } as const;
    const e = { ...E1, durum: 'plansiz' as const, adimlar: E1.adimlar.map((a) => (a.id === 'E1.20' ? { ...a, adaylar: [] } : a)) };
    kurAdim({ kartlar: [kart('E1', [e], null)] }, isler, new Map([['E1.20', n], ['E1.10', n]]));
    const kaynak = (id: string) => adimSatiri(id).querySelector('[data-sutun="kaynak"]')?.textContent;
    expect(kaynak('E1.20')).toBe(`Uygun kişi yok${n.neden}`);
    expect(kaynak('E1.10')).not.toContain(n.neden);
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

  it('T15 süzgeç açıkken adımın kaynağı da değişir', () => {
    const { tasi } = kurAdim({ gorunenKartlar: new Set(['E1']) });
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

// 4361 (karar a, 10.12): sipariş bir sütundur; sütun sırası 4385 a ile Sıra ve emir, Malzeme, Adet, Termin, Durum ...; ortak tablo ızgarası; satırda
// sıradaki adımın makine / kişi seçicisi. Uydurma örnek (ORN-).
const BILGI = (ek: Partial<EmirBilgisi> = {}): EmirBilgisi => ({ tur: 'seri', anaEmir: null, kod: 'ORN-MM-1', ad: 'ORN Mil', siparisAdedi: '20.000', proje: { kod: 'ORN-PR-1', ad: 'ORN proje' }, ...ek });
const basliklar = (): string[] => [...document.querySelectorAll('.tc-pyq-ps-liste > .tc-tablo-kap > table > thead th')].map((x) => x.textContent?.trim() ?? '').filter(Boolean);
const sutunMenusu = (ad: string): void => { fireEvent.click(within(document.querySelector<HTMLElement>('.tc-pyq-ps-liste')!).getAllByRole('button', { name: `${ad} sütunu` })[0]!); };
const gorunen = (): string[] => [...document.querySelectorAll('[data-ps-satir]')].map((x) => x.getAttribute('data-ps-satir') ?? '');

describe('PlanSirasi 4361', () => {
  // Tablo tercihi bellekte de tutulur; localStorage temizliği yetmez, sıra bağımsızlığı için ikisi de sıfırlanır.
  afterEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });

  it('sütun sırası (4385 a) Sıra ve emir, Malzeme, Adet, Termin, Durum, Plan bitiş, Makine / kişi, Sipariş, Proje, Sipariş adedi, Ana emir, Tür, Yön', () => {
    kur({ bilgiler: new Map([['A1', BILGI({ anaEmir: 'ORN-UE-X' })], ['A2', BILGI()], ['B1', BILGI()], ['C1', BILGI()], ['D1', BILGI()]]) });
    expect(basliklar().map((b) => b.replace(/\s+/g, ' ')).filter((b) => b !== 'Ayrıntı')).toEqual(['Sıra ve emir', 'Malzeme', 'Adet', 'Termin', 'Durum', 'Plan bitiş', 'Makine / kişi', 'Sipariş', 'Proje', 'Sipariş adedi', 'Ana emir', 'Tür', 'Yön']);
  });

  it('Sipariş sütunu no ve müşteriyi yazar; siparişsiz emirde boş; siparişi okuyamayanda boş ama emirler yine art arda ve "n.m" sıralı', () => {
    kur();
    expect(within(satir('e:A1')).getByText('ORN-SP-1')).toBeTruthy();
    expect(within(satir('e:A1')).getByText('ORN-Musteri')).toBeTruthy();
    expect(within(satir('k:C1')).queryByText('ORN-Musteri')).toBeNull();
    cleanup();
    const okunmaz = (kok: string, l: KokpitEmri[]): SiraKarti => ({ ...kart(kok, l, null), siparis: { no: null, musteri: null } } as SiraKarti);
    kur({ kartlar: [okunmaz('sp:1', [A1, A2]), okunmaz('sp:2', [B1]), kart('C1', [C1], null)] });
    expect(gorunen()).toEqual(['k:C1', 'e:A2', 'e:A1', 'e:B1']);
    expect(satir('e:A1').querySelector('.tc-pyq-ps-no')?.textContent).toBe('2.2');
    expect(satir('e:A1').textContent).not.toContain('ORN-Musteri');
  });

  it('elle sıra imi her emir satırında', () => {
    kur({}, calisma({ sira: ['A1', 'A2'] }));
    expect(within(satir('e:A1')).getByTitle(/Elle sırada/)).toBeTruthy();
    expect(within(satir('e:A2')).getByTitle(/Elle sırada/)).toBeTruthy();
  });

  it('çok emirli siparişin emri başka siparişin satırına bırakılınca bütün sipariş taşınır', async () => {
    const { yazilan } = kur();
    const hedef = satir('k:C1');
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.dragStart(within(satir('e:A1')).getByRole('button', { name: /ORN-UE-A1 sırasını değiştir/ }), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const ustYari = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 5 }); return ev; };
    fireEvent(hedef, ustYari(createEvent.dragOver(hedef)));
    fireEvent(hedef, ustYari(createEvent.drop(hedef)));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', ...kartTasi(siraliKartlar(KARTLAR, ISLER, []), ISLER, 'sp:1', 0) }]); });
  });

  it('siparişsiz emir başka siparişin satırına bırakılınca yalnız kendisi taşınır', async () => {
    const { yazilan } = kur();
    const hedef = satir('e:B1');
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.dragStart(within(satir('k:C1')).getByRole('button', { name: /ORN-UE-C1 sırasını değiştir/ }), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const altYari = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 35 }); return ev; };
    fireEvent(hedef, altYari(createEvent.dragOver(hedef)));
    fireEvent(hedef, altYari(createEvent.drop(hedef)));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', ...kartTasi(siraliKartlar(KARTLAR, ISLER, []), ISLER, 'C1', 2) }]); });
  });

  it('emir satırında sıra no yazılınca siparişi o sıraya geçer', async () => {
    const { yazilan } = kur();
    fireEvent.click(within(satir('e:A1')).getByRole('button', { name: /ORN-UE-A1 sıra no 2\.2/ }));
    const kutu = within(satir('e:A1')).getByRole('spinbutton', { name: 'ORN-UE-A1 sıra no' }) as HTMLInputElement;
    expect(kutu.value).toBe('2');
    fireEvent.change(kutu, { target: { value: '1' } });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', ...kartTasi(siraliKartlar(KARTLAR, ISLER, []), ISLER, 'sp:1', 0) }]); });
  });

  it('sütun süzgeci emir satırlarını süzer; açıkken de sürüklenir; eşleşen yoksa metin ve Süzgeci temizle', () => {
    kur();
    sutunMenusu('Sıra ve emir');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Sıra ve emir süzgeci' }), { target: { value: 'A1' } });
    expect(gorunen()).toEqual(['e:A1']);
    expect(document.querySelector('.tc-pyq-ps-tut')).not.toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Sıra ve emir süzgeci' }), { target: { value: 'ORN-YOK' } });
    expect(screen.getByText('Sütun süzgeciyle eşleşen emir yok')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(gorunen()).toEqual(['k:C1', 'e:A2', 'e:A1', 'e:B1', 'k:D1']);
    expect(document.querySelector('.tc-pyq-ps-tut')).not.toBeNull();
  });

  it('sıralama listeyi sıralar ve elle sırayı kapatır; Sıralamayı kaldır plan sırasını ve tutamakları geri getirir', () => {
    kur();
    sutunMenusu('Sıra ve emir');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Azalan sırala' }));
    expect(gorunen()).toEqual(['e:B1', 'e:A1', 'e:A2', 'k:C1', 'k:D1']);
    expect(document.querySelector('.tc-pyq-ps-tut')).toBeNull();
    sutunMenusu('Sıra ve emir');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sıralamayı kaldır' }));
    expect(gorunen()).toEqual(['k:C1', 'e:A2', 'e:A1', 'e:B1', 'k:D1']);
    expect(document.querySelector('.tc-pyq-ps-tut')).not.toBeNull();
  });

  it('Tablo seçeneklerinde gizlenen sütun yeniden çizimde de gizli', () => {
    kur();
    fireEvent.click(document.querySelector<HTMLElement>('.tc-pyq-ps-liste summary[aria-label="Tablo seçenekleri"]')!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tür' }));
    expect(basliklar()).not.toContain('Tür');
    cleanup();
    kur();
    expect(basliklar()).not.toContain('Tür');
    expect(basliklar()).toContain('Adet');
  });

  it('uzun emir no ortadan kısalır, son kısım ve tamamı ipucunda kalır', () => {
    const uzun = emir('U1', { no: 'ORN_2030_001-ORN-MM-00001-30-01-004/2' });
    kur({ kartlar: [kart('U1', [uzun], null)], m: { isler: { 'U1.10': isi('U1.10', 8) }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 } });
    const b = satir('k:U1').querySelector<HTMLElement>('.tc-pyq-ps-ad b')!;
    expect(b.title).toBe('ORN_2030_001-ORN-MM-00001-30-01-004/2');
    expect(b.textContent).toMatch(/…/);
    expect(b.textContent?.endsWith('-004/2')).toBe(true);
  });
});

describe('PlanSirasi 4361 satırda makine / kişi', () => {
  const satirSecici = (anahtar: string): HTMLSelectElement | null => satir(anahtar).querySelector('td .tc-pyq-ps-kaynak select');

  it('emir satırında sıradaki adımın seçicisi; seçim taşımayı o adımla çağırır; çok adımlıda "1. adım" yazar', () => {
    const tasi = vi.fn();
    kur({ m: { isler: ADIM_ISLERI, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi });
    const s = satirSecici('k:E1')!;
    expect(s.getAttribute('aria-label')).toBe('1. adım makine');
    expect(s.value).toBe('T1');
    expect(within(satir('k:E1')).getByText('1. adım')).toBeTruthy();
    fireEvent.change(s, { target: { value: 'T2' } });
    expect(tasi).toHaveBeenCalledWith('E1.10', 'T2', expect.any(Number));
  });

  it('biten adım atlanır, sıradaki kişi adımının kişi seçicisi gelir; başlamış adımda süren taşıma notu', () => {
    kur({ m: { isler: { ...ADIM_ISLERI, 'E1.10': { ...ADIM_ISLERI['E1.10']!, bitti: true }, 'E1.20': { ...ADIM_ISLERI['E1.20']!, basladi: true } }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi: vi.fn() });
    expect(satirSecici('k:E1')?.getAttribute('aria-label')).toBe('2. adım kişi');
    expect(within(satir('k:E1')).getByText(SUREN_TASIMA)).toBeTruthy();
  });

  it('bölünmüş adımda paylar yazı, seçici yok; yalnız fason kalan emirde hücre boş', () => {
    kur({ m: { isler: BOLUNMUS, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi: vi.fn() });
    expect(satirSecici('k:E1')).toBeNull();
    expect(satir('k:E1').textContent).toContain('+');
    cleanup();
    const bitmis = { ...ADIM_ISLERI, 'E1.10': { ...ADIM_ISLERI['E1.10']!, bitti: true }, 'E1.20': { ...ADIM_ISLERI['E1.20']!, bitti: true } };
    kur({ m: { isler: bitmis, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi: vi.fn() });
    expect(satir('k:E1').querySelector('.tc-pyq-ps-kaynak, .tc-pyq-ps-kaynak-yazi')).toBeNull();
  });

  it('taslak yokken ya da plana yazamayan kişide seçici pasif', () => {
    kur({ m: { isler: ADIM_ISLERI, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi: vi.fn(), taslak: null });
    expect(satirSecici('k:E1')?.disabled).toBe(true);
    cleanup();
    kur({ m: { isler: ADIM_ISLERI, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, kartlar: [kart('E1', [E1], null)], tasi: null, yazabilir: false });
    expect(satirSecici('k:E1')?.disabled).toBe(true);
  });
});

// 4371 D3: iki satırlı teslim takvimi partilere dağıtılmamış emrin satırında işaret; emir sayfası ve bölme yetkisi olana emrin Bölme paneline
// bağlantı, öteki kişide yalnız işaret. Uydurma örnek (ORN-).
describe('PlanSirasi 4371 takvim işareti', () => {
  const T = { ilkTermin: '2026-12-18', ilkAdet: 4, satirSayisi: 2 };
  const METIN = 'Teslim takvimi dağıtılmadı; ilk teslim 18.12.2026, 4 adet';
  afterEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });

  it('işaret yalnız takvimi dağıtılmamış emrin satırında; metin başlıkta', () => {
    kur({ bilgiler: new Map([['C1', { ...BILGI(), takvim: T }], ['D1', BILGI()]]) });
    const isaret = satir('k:C1').querySelector<HTMLElement>('[data-takvim-isareti]');
    expect(isaret?.textContent).toBe('Takvim dağıtılmadı');
    expect(isaret?.getAttribute('title')).toBe(METIN);
    expect(satir('k:D1').querySelector('[data-takvim-isareti]')).toBeNull();
  });

  it('eylem: emir sayfası ve bölme yetkisi varsa Bölme paneline bağlantı; biri eksikse ya da emir kimliği yoksa yalnız işaret', () => {
    const ciz = (islemler: readonly string[], emirId: number | null = 12) => render(
      <MemoryRouter><HazirlikBaglami.Provider value={{ harita: null, acabilir: (i) => islemler.includes(i) }}>
        <TakvimCipi t={T} no="ORN-UE-12" emirId={emirId} />
      </HazirlikBaglami.Provider></MemoryRouter>,
    );
    ciz(['sayfa.uretim-emirleri', 'uretim-emirleri.bol-birlestir']);
    const bag = screen.getByRole('link', { name: `ORN-UE-12: ${METIN}; Bölme'den dağıt` });
    expect(bag.getAttribute('href')).toBe('/uretim-emirleri/12?sekme=adimlar&islem=bol');
    for (const [islemler, id] of [[['sayfa.uretim-emirleri'], 12], [['uretim-emirleri.bol-birlestir'], 12], [['sayfa.uretim-emirleri', 'uretim-emirleri.bol-birlestir'], null]] as const) {
      cleanup();
      ciz(islemler, id);
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.getByRole('img', { name: `ORN-UE-12: ${METIN}` })).toBeTruthy();
    }
  });
});


// 4662 D2: Emirler ve Siparişler kanbanında aynı sütunda sürükleyerek, sipariş tablosunda tutamakla sıra değişir; kural emir tablosununki.
describe('PlanSirasi 4662 D2 kanban ve sipariş sıralaması', () => {
  const kutu = { top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) };
  const ustYari = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 5 }); return ev; };
  const kart = (anahtar: string): HTMLElement => document.querySelector(`[data-kanban-kart="${anahtar}"]`)!;
  const surukle = (kaynak: HTMLElement, hedef: HTMLElement): void => {
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue(kutu);
    fireEvent.dragStart(kaynak, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(hedef, ustYari(createEvent.dragOver(hedef)));
  };

  it('Emirler · Kanban: sipariş kartı aynı sütundaki kartın üstüne bırakılınca emir tablosundaki gibi taşınır; plansız kartın sırası yok', async () => {
    const { yazilan } = kur({ bakis: 'emir', kip: 'kanban' });
    fireEvent.keyDown(kart('k:D1'), { key: 'ArrowUp' });
    expect(yazilan).toEqual([]);
    expect(kart('e:B1').getAttribute('draggable')).toBe('true');
    surukle(kart('e:B1'), kart('k:C1'));
    expect(kart('k:C1').getAttribute('data-birak')).toBe('once');
    expect(screen.getByText('1. sıraya geçer')).toBeTruthy();
    fireEvent(kart('k:C1'), ustYari(createEvent.drop(kart('k:C1'))));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['B1', 'C1', 'A2', 'A1'], isler: ['C1', 'A2', 'A1', 'B1'] }]); });
  });

  // 5520: ipucu kartları kaydırmaz (listenin dışında yüzer); çizginin durduğu aralığa ya da başlığa bırakma da geçerlidir.
  it('Siparişler: yalnız siparişler; siparişsiz emrin sayısı yukarıda yazar ve "Emirler\'de aç" oraya götürür (5518)', () => {
    const emirlereGec = vi.fn();
    for (const kip of ['kanban', 'tablo'] as const) {
      kur({ bakis: 'siparis', kip, emirlereGec, kartlar: KARTLAR.map((k) => (k.kok === 'C1' ? { ...k, emirler: [...k.emirler, { ...k.emirler[0]!, id: 'C2', no: 'ORN-UE-C2' }] } : k)) });
      expect([...document.querySelectorAll('[data-kanban-kart], tr[data-satir]')].map((x) => x.getAttribute('data-kanban-kart') ?? x.getAttribute('data-satir')), kip).toEqual(['s:sp:1', 's:sp:2']);
      expect(screen.getByText(/^3 siparişsiz emir burada görünmez\.$/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: "Emirler'de aç" }));
      cleanup();
    }
    expect(emirlereGec).toHaveBeenCalledTimes(2);
    kur({ bakis: 'emir', kip: 'kanban', emirlereGec });
    expect(screen.queryByText(/siparişsiz emir burada/)).toBeNull();
  });

  it('Siparişler: ↑ ↓ görünen siparişe göre gider; en üstteki siparişin önünde yalnız siparişsiz emir varsa ↑ bir şey yapmaz (5518)', async () => {
    for (const kip of ['kanban', 'tablo'] as const) {
      const { yazilan } = kur({ bakis: 'siparis', kip });
      const tut = (kok: string, no: string): HTMLElement => (kip === 'kanban' ? kart(`s:${kok}`) : screen.getByRole('button', { name: `${no} sırasını değiştir (yukarı ve aşağı ok)` }));
      fireEvent.keyDown(tut('sp:1', 'ORN-SP-1'), { key: 'ArrowUp' });
      fireEvent.keyDown(tut('sp:2', 'ORN-SP-2'), { key: 'ArrowUp' });
      await waitFor(() => { expect(yazilan, kip).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
      cleanup();
    }
  });

  it('Siparişler · Kanban: sütunlar Başlamadı, Üretimde, Fasonda, Bitti; plansız emir kartta sayılır, sütun değiştirmez; noktalar emirleri okutur (5518)', () => {
    const e = KARTLAR.flatMap((k) => k.emirler).find((x) => x.id === 'D1')!;
    const kartlar = KARTLAR.filter((k) => k.kok !== 'D1').map((k) => (k.kok === 'sp:1' ? { ...k, emirler: [...k.emirler, e] } : k));
    kur({ bakis: 'siparis', kip: 'kanban', kartlar });
    expect([...document.querySelectorAll('[data-sutun] > header')].map((x) => /^[^\d]+/.exec(x.textContent)?.[0].trim())).toEqual(['Başlamadı', 'Üretimde', 'Fasonda', 'Bitti']);
    const k = kart('s:sp:1');
    expect(k.closest('[data-sutun]')?.getAttribute('data-sutun')).toBe('sirada');
    expect(within(k).getByText('1 plansız')).toBeTruthy();
    expect(within(k).getByRole('img', { name: /ORN-UE-D1 Plansız/ }).querySelectorAll('i')).toHaveLength(3);
    expect(within(kart('s:sp:2')).queryByText(/plansız/)).toBeNull();
  });

  it('Siparişler · Kanban: başka sütuna sürüklenince nedeni yazar ve bırakılmaz; çok emirli siparişte ilk sekiz nokta ve kalanın sayısı yazar', () => {
    const e = KARTLAR.flatMap((k) => k.emirler)[0]!, cok = Array.from({ length: 11 }, (_, i) => ({ ...e, id: `COK${String(i)}`, no: `ORN-UE-COK${String(i)}` }));
    const { yazilan } = kur({ bakis: 'siparis', kip: 'kanban', kartlar: KARTLAR.map((k) => (k.kok === 'sp:1' ? { ...k, emirler: [...k.emirler, ...cok] } : k)) });
    const kaynak = kart('s:sp:1'), noktalar = kaynak.querySelector('.tc-pyq-psb-noktalar')!;
    const toplam = noktalar.getAttribute('aria-label')!.split('\n').length;
    expect(noktalar.querySelectorAll('i')).toHaveLength(8);
    expect(noktalar.querySelector('b')?.textContent).toBe(`+${String(toplam - 8)}`);
    fireEvent.dragStart(kaynak, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const hedef = document.querySelector<HTMLElement>('[data-sutun="uretimde"]')!, ustunde = createEvent.dragOver(hedef);
    fireEvent(hedef, ustunde);
    expect(ustunde.defaultPrevented).toBe(false);
    expect(screen.getByText('Üretimde aşaması sahadan gelir; sürükleyerek geçilmez.')).toBeTruthy();
    fireEvent.drop(hedef);
    expect(yazilan).toEqual([]);
  });

  it('Siparişler · Tablo: Durum siparişin hemen yanındadır, gecikme dar ekranda da kaydırmadan okunur', () => {
    kur({ bakis: 'siparis', kip: 'tablo' });
    const basliklar = screen.getAllByRole('columnheader').map((x) => x.textContent);
    const i = basliklar.findIndex((x) => x.includes('Sıra ve sipariş'));
    expect(basliklar[i + 1]).toContain('Durum');
  });

  it('Siparişler · Kanban: kart aralığa ya da başlığa bırakılınca sütunun en yakın kartına bırakılmış sayılır; ipucu listenin içinde yer açmaz', async () => {
    const { yazilan } = kur({ bakis: 'siparis', kip: 'kanban' });
    const kaynak = kart('s:sp:2'), hedef = kart('s:sp:1'), sutun = hedef.closest<HTMLElement>('[data-sutun]')!, liste = sutun.querySelector('.tc-pyq-psb-kartlar')!;
    [...sutun.querySelectorAll('[data-kanban-kart]')].forEach((el) => { vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(el === hedef ? { ...kutu, top: 50, bottom: 90, y: 50 } : { ...kutu, top: 200, bottom: 240, y: 200 }); });
    const y = (ev: Event, v: number): Event => { Object.defineProperty(ev, 'clientY', { value: v }); return ev; };
    fireEvent.dragStart(kaynak, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const ustunde = y(createEvent.dragOver(liste), 47);
    fireEvent(liste, ustunde);
    expect(ustunde.defaultPrevented, 'tarayıcı bırakmayı kabul eder').toBe(true);
    expect(hedef.getAttribute('data-birak')).toBe('once');
    const ipucu = screen.getByText('2. sıraya geçer');
    expect(screen.getByRole('region', { name: 'Plan sırası' }).contains(ipucu)).toBe(false);
    fireEvent(sutun.querySelector('header')!, y(createEvent.drop(sutun.querySelector('header')!), 20));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
  });

  it('Kanban: kaydırılmış sütunda başlığa bırakılan kart görünen ilk kartın önüne gider, başlığın arkasında kalanın önüne değil', () => {
    kur({ bakis: 'emir', kip: 'kanban' });
    const kaynak = kart('e:B1'), gizli = kart('e:A2'), sutun = gizli.closest<HTMLElement>('[data-sutun]')!, baslik = sutun.querySelector('header')!;
    const yer = (el: Element, top: number, bottom: number) => { vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ ...kutu, top, bottom, y: top }); };
    yer(sutun.querySelector('.tc-pyq-psb-kartlar')!, 50, 300);
    const kartlar = [...sutun.querySelectorAll('[data-kanban-kart]')], gorunenIlk = kartlar.find((x) => x !== gizli && x !== kaynak)!;
    kartlar.forEach((el) => { if (el === gizli) yer(el, 5, 45); else if (el === gorunenIlk) yer(el, 55, 95); else yer(el, 200, 240); });
    fireEvent.dragStart(kaynak, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const ustunde = createEvent.dragOver(baslik);
    Object.defineProperty(ustunde, 'clientY', { value: 20 });
    fireEvent(baslik, ustunde);
    expect([gizli.getAttribute('data-birak'), gorunenIlk.getAttribute('data-birak')]).toEqual([null, 'once']);
  });

  it('başka siparişin emirleri arasına bırakırken çizgi o siparişin ilk emrinin üstünde ya da son emrinin altındadır; kanban ve tablo', () => {
    for (const kip of ['kanban', 'tablo'] as const) {
      kur({ bakis: 'emir', kip });
      const el = (a: string): HTMLElement => (kip === 'kanban' ? kart(a) : document.querySelector<HTMLElement>(`tr[data-satir="${a}"]`)!);
      const tut = (a: string): HTMLElement => (kip === 'kanban' ? kart(a) : within(satir(a)).getByRole('button', { name: /sırasını değiştir/ }));
      const cizgi = (): (string | null)[][] => [...document.querySelectorAll('[data-birak]')].map((x) => [x.getAttribute('data-kanban-kart') ?? x.getAttribute('data-satir'), x.getAttribute('data-birak')]);
      // ORN-SP-1'in ekrandaki sırası A2, A1'dir; dışarıdan gelen C1 ikisinin arasına giremez.
      fireEvent.dragStart(tut('k:C1'), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
      const ustunde = (a: string, ust: boolean): void => {
        const ev = createEvent.dragOver(el(a));
        vi.spyOn(el(a), 'getBoundingClientRect').mockReturnValue({ ...kutu, top: 100, bottom: 140, y: 100 });
        Object.defineProperty(ev, 'clientY', { value: ust ? 105 : 135 });
        fireEvent(el(a), ev);
      };
      ustunde('e:A2', false);
      expect(cizgi()).toEqual([['e:A1', 'sonra']]);
      ustunde('e:A1', true);
      expect(cizgi()).toEqual([['e:A2', 'once']]);
      cleanup();
    }
  });

  it('Emirler · Kanban: Plansız ile Sırada arasında bırakma plana alır ya da plandan çıkarır; öteki sütunlar nedenini yazar', () => {
    const yap = vi.fn();
    const { yazilan, yerlestir } = kur({ bakis: 'emir', kip: 'kanban', cikar: { emirler: new Set(['B1']), yap } });
    const kartlar = (a: string): HTMLElement => document.querySelector<HTMLElement>(`[data-sutun="${a}"] .tc-pyq-psb-kartlar`)!;
    const dene = (kaynak: string, sutun: string): boolean => {
      fireEvent.dragStart(kart(kaynak), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
      const ustunde = ustYari(createEvent.dragOver(kartlar(sutun)));
      fireEvent(kartlar(sutun), ustunde);
      return ustunde.defaultPrevented;
    };
    const birak = (kaynak: string, sutun: string): void => { fireEvent(kartlar(sutun), ustYari(createEvent.drop(kartlar(sutun)))); fireEvent.dragEnd(kart(kaynak)); };
    expect(dene('k:D1', 'sirada')).toBe(true);
    expect(screen.getByText('Plana girer, ilk boş yere yerleşir')).toBeTruthy();
    birak('k:D1', 'sirada');
    expect(yerlestir).toHaveBeenCalledWith(['D1'], 'ileri');
    expect(dene('e:B1', 'plansiz')).toBe(true);
    birak('e:B1', 'plansiz');
    expect(yap).toHaveBeenCalledWith(['B1']);
    yerlestir.mockClear(); yap.mockClear();
    for (const [kaynak, sutun, neden] of [['k:C1', 'plansiz', 'İşi başlamış emir plandan çıkmaz.'], ['e:B1', 'uretimde', /^Üretimde aşaması sahadan gelir/], ['k:D1', 'fason', /^Fasonda aşaması sahadan gelir/]] as const) {
      expect(dene(kaynak, sutun)).toBe(false);
      expect(screen.getByText(neden)).toBeTruthy();
      birak(kaynak, sutun);
    }
    expect([yazilan, yerlestir.mock.calls, yap.mock.calls]).toEqual([[], [], []]);
  });

  it('Emirler · Kanban: bir adımı başlamış emir, kalan adımı plandan çıkabilse de sürüklenerek Plansız\'a geçmez', () => {
    const yap = vi.fn();
    const surende = emir('C1', { adimlar: [{ id: 'C1.10', ad: 'Torna', adaylar: ['T1'] }, { id: 'C1.20', ad: 'Freze', adaylar: ['T1'] }] });
    const isler = { ...ISLER, 'C1.10': { ...isi('C1.10', 8), basladi: true }, 'C1.20': isi('C1.20', 30) };
    kur({ bakis: 'emir', kip: 'kanban', kartlar: KARTLAR.map((k) => (k.kok === 'C1' ? { ...k, emirler: [surende] } : k)), m: { isler, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, cikar: { emirler: new Set(['B1', 'C1']), yap } });
    const plansiz = document.querySelector<HTMLElement>('[data-sutun="plansiz"] .tc-pyq-psb-kartlar')!;
    expect(kart('k:C1').closest('[data-sutun]')?.getAttribute('data-sutun')).toBe('uretimde');
    fireEvent.dragStart(kart('k:C1'), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    const ustunde = ustYari(createEvent.dragOver(plansiz));
    fireEvent(plansiz, ustunde);
    expect(ustunde.defaultPrevented).toBe(false);
    expect(screen.getByText('İşi başlamış emir plandan çıkmaz.')).toBeTruthy();
    fireEvent(plansiz, ustYari(createEvent.drop(plansiz)));
    expect(yap).not.toHaveBeenCalled();
  });

  it('etki beklerken arama hiç emir bırakmasa da Uygula ve Vazgeç durur; boş listede neden ve temizleme düğmesi yazar', async () => {
    for (const kip of ['kanban', 'tablo'] as const) {
      const { r, o } = kur({ bakis: 'emir', kip });
      if (kip === 'kanban') fireEvent.keyDown(kart('e:A2'), { key: 'ArrowDown' });
      else fireEvent.keyDown(within(satir('e:A2')).getByRole('button', { name: /ORN-UE-A2 sırasını değiştir/ }), { key: 'ArrowDown' });
      await screen.findByRole('button', { name: 'Uygula' });
      const suzgeciTemizle = vi.fn();
      r.rerender(<PlanSirasi {...o} gorunenKartlar={new Set()} suzgeciTemizle={suzgeciTemizle} />);
      expect(screen.getByRole('button', { name: 'Uygula' })).toBeTruthy();
      expect(screen.getByText('Arama ya da süzgeçle eşleşen emir yok.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Aramayı ve süzgeci temizle' }));
      expect(suzgeciTemizle).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
      // Vazgeç'ten sonra da ekran bomboş kalmaz; süzgeç yokken ve emir yokken bölüm çizilmez.
      await waitFor(() => { expect(screen.queryByRole('button', { name: 'Uygula' })).toBeNull(); });
      expect(screen.getByText('Arama ya da süzgeçle eşleşen emir yok.')).toBeTruthy();
      r.rerender(<PlanSirasi {...o} kartlar={[]} />);
      expect(document.querySelector('.tc-pyq-ps')).toBeNull();
      cleanup();
    }
  });

  it('Emirler · Kanban: kısa kartta malzeme eksikse işareti var; tam no, kod ve operasyon ipucunda', () => {
    const l = [{ kod: 'ORN-M', ad: 'ORN çubuk', birim: 'kg', adimId: null, ihtiyac: 5, stoktan: 0, siparisten: 0, eksik: 5, durum: 'eksik' as const, an: null, siparisler: [] }];
    kur({ bakis: 'emir', kip: 'kanban', malzeme: { C1: l } });
    expect(within(kart('k:C1')).getByRole('img', { name: /^Malzemesi eksik/ })).toBeTruthy();
    expect(within(kart('e:B1')).queryByRole('img')).toBeNull();
    expect(kart('k:C1').title).toMatch(/^ORN-UE-C1\n[^]*Torna/);
  });

  it('Emirler · Kanban: emir kendi siparişinin kartları arasında yer değiştirir; odaktaki kartta ↓ bir sıra kaydırır', async () => {
    const { yazilan } = kur({ bakis: 'emir', kip: 'kanban' });
    fireEvent.keyDown(kart('e:A2'), { key: 'ArrowDown' });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'A1', 'A2'], isler: ['A2', 'A1'] }]); });
  });

  it('Siparişler · Kanban: sipariş kartı bırakılınca siparişin bütün emirleriyle taşınır', async () => {
    const { yazilan } = kur({ bakis: 'siparis', kip: 'kanban' });
    expect(kart('s:D1')).toBeNull();
    surukle(kart('s:sp:2'), kart('s:sp:1'));
    expect(screen.getByText('2. sıraya geçer')).toBeTruthy();
    fireEvent(kart('s:sp:1'), ustYari(createEvent.drop(kart('s:sp:1'))));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
  });

  it('Siparişler · Tablo: tutamakla sürükle ve ↑; yazamayan kişide tutamak yok', async () => {
    const { yazilan } = kur({ bakis: 'siparis', kip: 'tablo' });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: siparişler' });
    const tr = (a: string): HTMLElement => tablo.querySelector(`tr[data-satir="${a}"]`)!;
    surukle(within(tr('s:sp:2')).getByRole('button', { name: /ORN-SP-2 sırasını değiştir/ }), tr('s:sp:1'));
    expect(tr('s:sp:1').getAttribute('data-birak')).toBe('once');
    fireEvent(tr('s:sp:1'), ustYari(createEvent.drop(tr('s:sp:1'))));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
    cleanup();
    const ikinci = kur({ bakis: 'siparis', kip: 'tablo' });
    fireEvent.keyDown(screen.getByRole('button', { name: /ORN-SP-2 sırasını değiştir/ }), { key: 'ArrowUp' });
    await waitFor(() => { expect(ikinci.yazilan).toEqual([{ tur: 'sira', sira: ['C1', 'B1', 'A2', 'A1'], isler: ['A2', 'A1', 'B1'] }]); });
    cleanup();
    kur({ bakis: 'siparis', kip: 'tablo', yazabilir: false });
    expect(screen.queryByRole('button', { name: /sırasını değiştir/ })).toBeNull();
  });
});

// 4662 D3, 4818: İstasyonlar bakışında iş sürüklenince, ↑ ↓ ile ya da Taşı menüsüyle istasyon sırası komutu yazılır; saat kilitlenmez.
describe('PlanSirasi 4662 D3 istasyonda taşıma', () => {
  const kutu = { top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) };
  const yari = (ev: Event, y: number): Event => { Object.defineProperty(ev, 'clientY', { value: y }); return ev; };
  const kart = (anahtar: string): HTMLElement => document.querySelector(`[data-kanban-kart="${anahtar}"]`)!;
  // A1 her iki tornada yapılabilir; öteki adımlar yalnız T1'de.
  const ikiTorna = KARTLAR.map((k) => ({ ...k, emirler: k.emirler.map((e) => (e.id === 'A1' ? { ...e, adimlar: e.adimlar.map((a) => ({ ...a, adaylar: ['T1', 'T2'] })) } : e)) }));

  // Etki adımı kapanınca (Vazgeç) yeniden taşınır.
  const vazgec = async (): Promise<void> => { fireEvent.click(within(await screen.findByRole('region', { name: 'Sıranın etkisi' })).getByRole('button', { name: 'Vazgeç' })); await waitFor(() => { expect(screen.queryByRole('region', { name: 'Sıranın etkisi' })).toBeNull(); }); };
  const sira = (isId: string, l: string[], tezgah = 'T1') => ({ tur: 'istasyon-sira', tezgah, isId, sira: l });

  it('Kanban: iş aynı makinedeki işin önüne ya da arkasına bırakılır; komut etki için yazılır, Uygula dizmeyi taslağa yazar', async () => {
    const tasi = vi.fn();
    const { t, yazilan } = kur({ bakis: 'istasyon', kip: 'kanban', tasi });
    expect(kart('D1.10')).toBeNull();
    vi.spyOn(kart('C1.10'), 'getBoundingClientRect').mockReturnValue(kutu);
    fireEvent.dragStart(kart('A1.10'), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(kart('C1.10'), yari(createEvent.dragOver(kart('C1.10')), 5));
    expect(kart('C1.10').getAttribute('data-birak')).toBe('once');
    expect(screen.getByText('ORN-T1: …UE-C1 işinin önüne girer').hasAttribute('data-yerinde'), 'ikinci bir olay beklemeden yerinde çıkar').toBe(true);
    fireEvent(kart('C1.10'), yari(createEvent.drop(kart('C1.10')), 5));
    expect(document.querySelector('.tc-pyq-imlec-ipucu')).toBeNull();
    await waitFor(() => { expect(yazilan).toEqual([sira('A1.10', ['A1.10'])]); });
    expect(t.yaz).toHaveBeenCalledWith(yazilan[0], false);
    expect(screen.getByText('ORN-UE-A1 1. adımı, ORN-T1 sırasında 1. olur. Sırası kalır, saati plana göre kayar.')).toBeTruthy();
    await vazgec();
    expect(t.geriAl).toHaveBeenCalledTimes(1);
    expect(t.degerlendir).toHaveBeenLastCalledWith({ tur: 'plan-uygula', isler: ['A1', 'C1', 'A2', 'B1'] });
    fireEvent.dragStart(kart('A1.10'), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(kart('C1.10'), yari(createEvent.dragOver(kart('C1.10')), 35));
    fireEvent(kart('C1.10'), yari(createEvent.drop(kart('C1.10')), 35));
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(sira('A1.10', ['C1.10', 'A1.10'])); });
    fireEvent.click(within(await screen.findByRole('region', { name: 'Sıranın etkisi' })).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(t.dizmeyiYaz).toHaveBeenCalledWith('ORN-is'); });
    expect(tasi).not.toHaveBeenCalled();
  });

  it('↑ ↓ aynı makinede bir iş öne ya da arkaya alır; Taşı menüsü aday makineye taşır', async () => {
    const { yazilan } = kur({ bakis: 'istasyon', kip: 'kanban', kartlar: ikiTorna });
    fireEvent.keyDown(kart('B1.10'), { key: 'ArrowUp' });
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(sira('B1.10', ['C1.10', 'B1.10'])); });
    await vazgec();
    fireEvent.keyDown(kart('B1.10'), { key: 'ArrowDown' });
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(sira('B1.10', ['C1.10', 'A2.10', 'A1.10', 'B1.10'])); });
    await vazgec();
    // B1 yalnız T1'de yapılır: menüde başka makine yok.
    const bMenu = within(kart('B1.10')).getByRole('combobox', { name: 'ORN-UE-B1 1. adımı taşı' });
    expect(within(bMenu).queryByRole('option', { name: /makinesine/ })).toBeNull();
    const menu = within(kart('A1.10')).getByRole('combobox', { name: 'ORN-UE-A1 1. adımı taşı' });
    fireEvent.change(menu, { target: { value: 'm:T2' } });
    await waitFor(() => { expect(yazilan.at(-1)).toEqual(sira('A1.10', ['A1.10'], 'T2')); });
  });

  it('Tablo: tutamakla sürükle, işin arkasına bırakınca ardına girer; yazamayan kişide tutamak ve menü yok', async () => {
    const { yazilan } = kur({ bakis: 'istasyon', kip: 'tablo' });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: istasyonlar' });
    const tr = (a: string): HTMLElement => tablo.querySelector(`tr[data-satir="${a}"]`)!;
    vi.spyOn(tr('B1.10'), 'getBoundingClientRect').mockReturnValue(kutu);
    fireEvent.dragStart(within(tr('C1.10')).getByRole('button', { name: /ORN-UE-C1 1\. adımı taşı/ }), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(tr('B1.10'), yari(createEvent.dragOver(tr('B1.10')), 35));
    expect(tr('B1.10').getAttribute('data-birak')).toBe('sonra');
    fireEvent(tr('B1.10'), yari(createEvent.drop(tr('B1.10')), 35));
    await waitFor(() => { expect(yazilan).toEqual([sira('C1.10', ['A2.10', 'B1.10', 'C1.10'])]); });
    cleanup();
    kur({ bakis: 'istasyon', kip: 'tablo', yazabilir: false }, calisma({ istSira: { T1: ['C1.10'] } }));
    expect(screen.queryByRole('button', { name: /adımı taşı|kaldır/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /adımı taşı/ })).toBeNull();
    expect(screen.getByText('Elle sırada')).toBeTruthy();
  });

  it('4818: elle sıradaki iş işaretli; "Elle sırayı kaldır" yalnız o istasyonun makinelerini yazar; başka makinede duran iş işaretsiz', async () => {
    const m = { isler: { ...ISLER, 'A1.10': { ...isi('A1.10', 20), m: 'T2' } }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 };
    for (const kip of ['tablo', 'kanban'] as const) {
      const { yazilan } = kur({ bakis: 'istasyon', kip, m }, calisma({ istSira: { T1: ['C1.10', 'A1.10'], 'kisi-4': ['B1.10'] } }));
      expect([...screen.queryAllByText('Elle sırada'), ...screen.queryAllByRole('img', { name: 'Elle sırada' })]).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'ORN-Torna: elle sırayı kaldır' }));
      await waitFor(() => { expect(yazilan).toEqual([{ tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] }]); });
      cleanup();
    }
  });

  it('4818: aynı yere bırakınca yazılmaz; aynı emrin öncülünün önüne bırakma yeri gösterilmez, ↑ geçmez', () => {
    const iki = KARTLAR.map((k) => ({ ...k, emirler: k.emirler.map((e) => (e.id === 'C1' ? { ...e, adimlar: [...e.adimlar, { id: 'C1.20', ad: 'Torna 2', adaylar: ['T1'], onculler: [['C1.10', 'b'] as const] }] } : e)) }));
    const m = { isler: { 'C1.10': isi('C1.10', 8), 'C1.20': { ...isi('C1.20', 12), sira: 1 }, 'B1.10': isi('B1.10', 16) }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 };
    const { yazilan } = kur({ bakis: 'istasyon', kip: 'kanban', kartlar: iki, m });
    fireEvent.keyDown(kart('C1.20'), { key: 'ArrowUp' });
    vi.spyOn(kart('C1.10'), 'getBoundingClientRect').mockReturnValue(kutu);
    fireEvent.dragStart(kart('C1.20'), { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(kart('C1.10'), yari(createEvent.dragOver(kart('C1.10')), 5));
    expect(kart('C1.10').getAttribute('data-birak')).toBeNull();
    fireEvent(kart('C1.10'), yari(createEvent.dragOver(kart('C1.10')), 35));
    fireEvent(kart('C1.10'), yari(createEvent.drop(kart('C1.10')), 35));
    expect(yazilan).toEqual([]);
  });

  it('4818: etkide geç kalan emir adıyla yazar; kilitli işte neden yazar', async () => {
    const { t } = kur({ bakis: 'istasyon', kip: 'kanban', m: { isler: { ...ISLER, 'A2.10': { ...isi('A2.10', 12), kilitli: true } }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 } });
    expect(kart('A2.10')).toBeNull();
    expect(screen.getAllByText(/^Kilitli; taşımak için Baştan kur/)).toHaveLength(1);
    vi.mocked(t.degerlendir).mockResolvedValue({ is: 'ORN-is', cevap: { calismaSurumu: 9, dataVer: 1, baslangic: null, simdi: 0, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: { ozet: { wT: 20, late: 1, n: 4 }, ops: { 'C1.10': { job: 'C1', C: 103 }, 'B1.10': { job: 'B1', C: 12 } } } } } } as never);
    fireEvent.keyDown(kart('B1.10'), { key: 'ArrowUp' });
    expect(await screen.findByText('Bu sırayla geç kalır: ORN-UE-C1 (3 sa)')).toBeTruthy();
  });
});

// 4662 D3 (Test 1. tur): taşınmayan işler, aday olmayan makine ve tablo sıralaması.
describe('PlanSirasi 4662 D3 taşınmayan işler', () => {
  const kutu = { top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) };
  const ust = (ev: Event): Event => { Object.defineProperty(ev, 'clientY', { value: 5 }); return ev; };
  const kart = (anahtar: string): HTMLElement | null => document.querySelector(`[data-kanban-kart="${anahtar}"]`);
  const tutamakVar = (ad: string): boolean => screen.queryAllByRole('button', { name: new RegExp(`^${ad} 1\\. adımı taşı`) }).length > 0;
  const menuVar = (ad: string): boolean => screen.queryAllByRole('combobox', { name: `${ad} 1. adımı taşı` }).length > 0;

  it('başlamış, fason, kilitli ve bölünmüş işte tutamak, kart sürüklemesi ve Taşı menüsü yok; sıradaki işte var', () => {
    const pay = (no: number) => ({ no, n: 2, asil: 'A1.10', adet: 5 });
    const isler: Record<string, KokpitIsi> = {
      'C1.10': { ...isi('C1.10', 8), kilitli: true }, 'A2.10': { ...isi('A2.10', 12), basladi: true }, 'B1.10': { ...isi('B1.10', 16), fason: true },
      'A1.10': { ...isi('A1.10', 20), pay: pay(1) }, 'A1.10~2': { ...isi('A1.10~2', 30), job: 'A1', pay: pay(2) },
    };
    const sade = { ...ISLER, 'A1.10': isi('A1.10', 20) };
    for (const kip of ['tablo', 'kanban'] as const) {
      const { r } = kur({ bakis: 'istasyon', kip, tasi: vi.fn(), m: { isler, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 } });
      for (const ad of ['ORN-UE-C1', 'ORN-UE-A2', 'ORN-UE-B1', 'ORN-UE-A1']) {
        expect(tutamakVar(ad)).toBe(false);
        expect(menuVar(ad)).toBe(false);
      }
      for (const a of ['C1.10', 'A2.10', 'B1.10', 'A1.10']) expect(kart(a)).toBeNull();
      r.unmount();
      // Karşılaştırma: aynı işler sade hâlde taşınır.
      kur({ bakis: 'istasyon', kip, tasi: vi.fn(), m: { isler: sade, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 } });
      expect(menuVar('ORN-UE-C1')).toBe(true);
      if (kip === 'kanban') expect(kart('C1.10')).not.toBeNull();
      else expect(tutamakVar('ORN-UE-C1')).toBe(true);
      cleanup();
    }
  });

  it('adımın adayı olmayan makinedeki işe bırakma yeri gösterilmez, taşıma çağrılmaz', () => {
    // B1 T2'de; A1'in adayı yalnız T1.
    const { yazilan } = kur({ bakis: 'istasyon', kip: 'kanban', m: { isler: { ...ISLER, 'B1.10': { ...isi('B1.10', 16), m: 'T2' } }, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 } });
    const hedef = kart('B1.10')!;
    vi.spyOn(hedef, 'getBoundingClientRect').mockReturnValue(kutu);
    fireEvent.dragStart(kart('A1.10')!, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent(hedef, ust(createEvent.dragOver(hedef)));
    expect(hedef.getAttribute('data-birak')).toBeNull();
    fireEvent(hedef, ust(createEvent.drop(hedef)));
    expect(yazilan).toEqual([]);
  });

  it('İstasyonlar tablosu sıralıyken tutamak ve Taşı menüsü yok; sıralama kalkınca döner', () => {
    kur({ bakis: 'istasyon', kip: 'tablo', tasi: vi.fn() });
    expect(tutamakVar('ORN-UE-C1')).toBe(true);
    sutunMenusu('Kuyruk');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Azalan sırala' }));
    expect(tutamakVar('ORN-UE-C1')).toBe(false);
    expect(menuVar('ORN-UE-C1')).toBe(false);
    sutunMenusu('Kuyruk');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sıralamayı kaldır' }));
    expect(tutamakVar('ORN-UE-C1')).toBe(true);
  });
});

// 4662 D4: İstasyonlar tablosu operasyon başına satır, kullanıcının örnek tablosundaki sütunlarla (Kokpit verisinde olanlar).
describe('PlanSirasi 4662 D4 istasyon tablosu sütunları', () => {
  it('sütunlar sırasıyla; stok kodu ve proje emir bilgisinden; işlem tipi ve süre; bitiş terminden sonraysa gecikme rozeti', () => {
    const bilgi: EmirBilgisi = { tur: null, anaEmir: null, kod: 'ORN-STK-1', ad: 'ORN Mil', siparisAdedi: null, proje: { kod: 'ORN-PRJ-1', ad: 'Deneme projesi' } };
    const gecKart = KARTLAR.map((k) => ({ ...k, emirler: k.emirler.map((e) => (e.id === 'A1' ? { ...e, termin: 22 } : e)) }));
    kur({ bakis: 'istasyon', kip: 'tablo', kartlar: gecKart, bilgiler: new Map([['A1', bilgi]]) });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: istasyonlar' });
    const basliklar = [...tablo.querySelectorAll('thead th')].map((th) => th.textContent.trim()).filter(Boolean);
    expect(basliklar).toEqual(['Kuyruk', 'Sipariş', 'Proje', 'Stok kodu', 'Op.', 'Operasyon', 'Üretim emri', 'Adet', 'İşlem tipi', 'İş merkezi / Firma', 'Makine / kişi', 'İşlem süresi', 'Termin', 'Başlangıç', 'Bitiş', 'Durum']);
    const a1 = tablo.querySelector<HTMLElement>('tr[data-satir="A1.10"]')!;
    expect(a1.textContent).toContain('ORN-STK-1');
    expect(a1.textContent).toContain('ORN-PRJ-1');
    expect(a1.textContent).toContain('Dahili');
    expect(a1.textContent).toContain('ORN-Torna');
    expect(within(a1).getByTitle(/Terminden .* sonra/).textContent).toMatch(/geç$/);
    expect(within(tablo.querySelector<HTMLElement>('tr[data-satir="C1.10"]')!).queryByTitle(/Terminden/)).toBeNull();
  });

  // Test 1. tur: fason satırı, boş sütunların gizlenmesi, gecikme sınırı.
  const hucre = (tablo: HTMLElement, satir: string, baslik: string): string => {
    const i = [...tablo.querySelectorAll('thead th')].findIndex((th) => th.textContent.trim() === baslik);
    return tablo.querySelector(`tr[data-satir="${satir}"]`)!.querySelectorAll('td')[i]!.textContent.trim();
  };

  it('fason işte İşlem tipi Fason, İş merkezi / Firma firmanın adı, Makine / kişi boş', () => {
    const tezgahlar = [...TEZGAHLAR, { id: 'F1', kod: 'ORN-Kaplama', ad: 'ORN Kaplama Firmasi', fason: true, grup: 'gf', grupAdi: 'ORN-Fason grubu' }];
    const isler = { ...ISLER, 'B1.10': { ...isi('B1.10', 16), m: 'F1', fason: true } };
    kur({ bakis: 'istasyon', kip: 'tablo', m: { isler, tezgahlar, acik: {}, simdi: 8 } });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: istasyonlar' });
    expect(hucre(tablo, 'B1.10', 'İşlem tipi')).toBe('Fason');
    expect(hucre(tablo, 'B1.10', 'İş merkezi / Firma')).toMatch(/^ORN[- ]Kaplama/);
    expect(hucre(tablo, 'B1.10', 'İş merkezi / Firma')).not.toContain('Fason grubu');
    expect(hucre(tablo, 'B1.10', 'Makine / kişi')).not.toMatch(/ORN/);
    expect(hucre(tablo, 'C1.10', 'İşlem tipi')).toBe('Dahili');
    expect(hucre(tablo, 'C1.10', 'İş merkezi / Firma')).toBe('ORN-Torna');
    expect(hucre(tablo, 'C1.10', 'Makine / kişi')).not.toBe('');
  });

  it('siparişsiz ve projesiz veride Sipariş ve Proje sütunları yok', () => {
    kur({ bakis: 'istasyon', kip: 'tablo', kartlar: KARTLAR.map((k) => ({ ...k, siparis: null })) });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: istasyonlar' });
    const basliklar = [...tablo.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    expect(basliklar).not.toContain('Sipariş');
    expect(basliklar).not.toContain('Proje');
    expect(basliklar).toContain('Stok kodu');
  });

  it('bitiş tam terminde gecikme rozeti yok', () => {
    // C1: S 8, C 12; termin 12.
    const kartlar = KARTLAR.map((k) => ({ ...k, emirler: k.emirler.map((e) => (e.id === 'C1' ? { ...e, termin: 12 } : e)) }));
    kur({ bakis: 'istasyon', kip: 'tablo', kartlar });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: istasyonlar' });
    expect(within(tablo.querySelector<HTMLElement>('tr[data-satir="C1.10"]')!).queryByTitle(/Terminden/)).toBeNull();
  });
});

// 4766: Makine ve kişi bakışı. A1 kişi 4'te; adayı kişi 5 ve T2'dir, kişi 9 aday değildir.
describe('PlanSirasi 4766 makine ve kişi', () => {
  const ISLERI = { ...ISLER, 'A1.10': { ...isi('A1.10', 20), m: 'kisi-4' } };
  const adayli = KARTLAR.map((k) => ({ ...k, emirler: k.emirler.map((e) => (e.id === 'A1' ? { ...e, adimlar: e.adimlar.map((a) => ({ ...a, adaylar: ['kisi-4', 'kisi-5', 'T2'] })) } : e)) }));
  const kisiler = [{ id: '4', ad: 'ORN Operatör Bir', vardiya: '08:00–16:00', makineler: ['T1'], izinli: () => false }];
  const ac = (ek: Partial<PlanSirasiOzellikleri> = {}) => kur({ bakis: 'kaynak', kip: 'kanban', kartlar: adayli, kisiler, m: { isler: ISLERI, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8 }, ...ek });
  const grup = (ad: string): HTMLElement => screen.getByRole('region', { name: ad });
  const sutun = (ad: string): HTMLElement => document.querySelector(`.tc-pyq-psb-sutun[aria-label^="${ad}"]`)!;
  const tut = (): void => { fireEvent.dragStart(document.querySelector('[data-kanban-kart="A1.10"]')!, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } }); };

  it('Kanban istasyona göre gruplu; el işi kişinin, makine işi makinenin sütununda; bakan kişi ve baktığı makine yazar', () => {
    ac();
    expect(within(grup('ORN-Torna')).getByText('2 makine · 3 iş')).toBeTruthy();
    expect(within(grup('ORN-Son kontrol')).getByText('3 kişi · 1 iş')).toBeTruthy();
    expect(within(sutun('ORN Operatör Bir')).getByRole('article', { name: /ORN-UE-A1/ })).toBeTruthy();
    expect(sutun('ORN Operatör Bir').textContent).toContain('Baktığı: ORN-T1');
    expect(sutun('ORN-T1').textContent).toContain('ORN Operatör Bir');
    expect(within(sutun('ORN-T2')).getByText('İş yok')).toBeTruthy();
  });

  it('iş boş kişiye ve boş makineye bırakılınca taşınır; adayı olmayan kişiye bırakma yeri gösterilmez', async () => {
    let { yazilan } = ac();
    tut();
    fireEvent.dragOver(sutun('ORN Operatör Dokuz'));
    expect(sutun('ORN Operatör Dokuz').hasAttribute('data-uzerinde')).toBe(false);
    fireEvent.drop(sutun('ORN Operatör Dokuz'));
    expect(yazilan).toEqual([]);
    fireEvent.dragOver(sutun('ORN Operatör İki'));
    expect(sutun('ORN Operatör İki').hasAttribute('data-uzerinde')).toBe(true);
    fireEvent.drop(sutun('ORN Operatör İki'));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'istasyon-sira', tezgah: 'kisi-5', isId: 'A1.10', sira: ['A1.10'] }]); });
    cleanup();
    ({ yazilan } = ac());
    tut();
    fireEvent.dragOver(sutun('ORN-T2'));
    fireEvent.drop(sutun('ORN-T2'));
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'istasyon-sira', tezgah: 'T2', isId: 'A1.10', sira: ['A1.10'] }]); });
  });

  it('Kanban sütunu: uyarı kartta; yük yüzdesi, iki istasyonda çalışanda "toplam"; makinede durumu, kişide Boşta yok', () => {
    const ikinci = { id: 'kisi-4-9', kod: 'ORN Operatör Bir', ad: 'ORN Operatör Bir', fason: false, grup: 'g9', grupAdi: 'ORN-Çapak' };
    const acik: KokpitModeli['acik'] = Object.fromEntries([...TEZGAHLAR, ikinci].map((t) => [t.id, [[0, 1000] as const]]));
    ac({ m: { isler: { ...ISLERI, 'C1.10': { ...isi('C1.10', 7), basladi: true }, 'B1.10': isi('B1.10', 21) }, tezgahlar: [...TEZGAHLAR, ikinci], acik, simdi: 8, durus: { T2: [{ a: 0, b: 9 }] } as unknown as NonNullable<KokpitModeli['durus']> } });
    const bir = grup('ORN-Son kontrol').querySelector<HTMLElement>('.tc-pyq-psb-sutun[aria-label^="ORN Operatör Bir"]')!;
    expect(within(bir).getByText('Aynı saatte ORN-T1 işi de onda')).toBeTruthy();
    expect(within(bir).getByText('yük %2 toplam · 7 gün')).toBeTruthy();
    expect(within(sutun('ORN Operatör İki')).getByText('yük %0 · 7 gün')).toBeTruthy();
    expect(within(sutun('ORN-T1')).getByText('Çalışıyor')).toBeTruthy();
    expect(within(sutun('ORN-T2')).getByText('Duruş')).toBeTruthy();
    expect(within(grup('ORN-Son kontrol')).queryByText('Boşta')).toBeNull();
  });

  it('İstasyonlar Kanban\'ında sütunun boş yerine bırakma kapalı kalır', () => {
    const { yazilan } = ac({ bakis: 'istasyon' });
    tut();
    const torna = document.querySelector<HTMLElement>('.tc-pyq-psb-sutun[aria-label^="ORN-Torna"]')!;
    fireEvent.dragOver(torna);
    expect(torna.hasAttribute('data-uzerinde')).toBe(false);
    fireEvent.drop(torna);
    expect(yazilan).toEqual([]);
  });

  it('Taşı menüsünde kişi "yapsın", makine "makinesine"; yazamayan kişide menü yok', async () => {
    const { yazilan } = ac();
    const menu = screen.getByRole('combobox', { name: 'ORN-UE-A1 1. adımı taşı' });
    expect(within(menu).getByRole('option', { name: 'ORN-T2 makinesine' })).toBeTruthy();
    fireEvent.change(menu, { target: { value: 'm:kisi-5' } });
    await waitFor(() => { expect(yazilan).toEqual([{ tur: 'istasyon-sira', tezgah: 'kisi-5', isId: 'A1.10', sira: ['A1.10'] }]); });
    expect(within(menu).queryByRole('option', { name: /Dokuz/ })).toBeNull();
    cleanup();
    ac({ yazabilir: false });
    expect(screen.queryByRole('combobox', { name: /adımı taşı/ })).toBeNull();
  });

  it('Tablo iki kademeli gruplu: istasyon, altında makine ya da kişi; uyarı satırda yazar', () => {
    ac({ kip: 'tablo', m: { isler: { ...ISLERI, 'C1.10': isi('C1.10', 21) }, tezgahlar: TEZGAHLAR, acik: { 'kisi-4': [[0, 100]] }, simdi: 8 } });
    const tablo = screen.getByRole('table', { name: 'Plan sırası: makine ve kişi' });
    const yazi = tablo.textContent;
    expect(yazi.indexOf('ORN-Torna')).toBeLessThan(yazi.indexOf('ORN-T1'));
    expect(yazi).toContain('ORN-Son kontrol3 kişi');
    expect(within(tablo.querySelector<HTMLElement>('tr[data-satir="A1.10"]')!).getByText('Aynı saatte ORN-T1 işi de onda')).toBeTruthy();
    expect(within(tablo.querySelector<HTMLElement>('tr[data-satir="C1.10"]')!).queryByText(/Aynı saatte/)).toBeNull();
  });

  it('makine ataması okunamayınca üstte yazar', () => {
    ac({ atamaOkunamadi: true });
    expect(screen.getByText(/Makineye kimin baktığı okunamadı\./)).toBeTruthy();
    cleanup();
    ac();
    expect(screen.queryByText(/okunamadı/)).toBeNull();
  });
});

// 5518: Canlıya al penceresindeki "Planda göster" Tablo ve Kanban'da da işi görünür yere getirir ve çerçeveler.
describe('PlanSirasi gösterilen iş (5518)', () => {
  const kaydir = vi.fn();
  beforeEach(() => { kaydir.mockClear(); vi.stubGlobal('CSS', { escape: (x: string) => x }); vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { f(0); return 1; }); Element.prototype.scrollIntoView = function (this: Element) { kaydir(this.getAttribute('data-satir') ?? this.getAttribute('data-kart')); }; });
  afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });
  const isaretli = (): (string | null)[] => [...document.querySelectorAll('[data-gosterilen]')].map((x) => x.getAttribute('data-satir') ?? x.getAttribute('data-kart'));
  const A = { emir: 'A2', no: 'ORN-UE-A2', isId: 'A2.10' };

  it.each([
    ['emir', 'tablo', 'e:A2'], ['emir', 'kanban', 'e:A2'], ['siparis', 'tablo', 's:sp:1'], ['siparis', 'kanban', 's:sp:1'],
    ['istasyon', 'tablo', 'A2.10'], ['istasyon', 'kanban', 'A2.10'], ['kaynak', 'tablo', 'A2.10'], ['kaynak', 'kanban', 'A2.10'],
  ] as const)('%s %s: satır ya da kart kaydırılır ve işaretlenir; başka işe geçince işaret taşınır, bırakınca kalkar', (bakis, kip, anahtar) => {
    const { r, o, bildir } = kur({ bakis, kip });
    expect(isaretli()).toEqual([]);
    r.rerender(<PlanSirasi {...o} gosterilen={A} />);
    expect(isaretli()).toEqual([anahtar]);
    expect(kaydir.mock.calls).toEqual([[anahtar]]);
    // Aynı iş gösterilirken sayfa yeniden çizilince kaydırma yinelenmez.
    r.rerender(<PlanSirasi {...o} gosterilen={A} mesgul />);
    expect(kaydir).toHaveBeenCalledTimes(1);
    r.rerender(<PlanSirasi {...o} gosterilen={{ emir: 'B1', no: 'ORN-UE-B1', isId: null }} />);
    expect(isaretli()).toHaveLength(1);
    expect(isaretli()).not.toEqual([anahtar]);
    r.rerender(<PlanSirasi {...o} gosterilen={null} />);
    expect(isaretli()).toEqual([]);
    expect(bildir).not.toHaveBeenCalled();
  });

  it('süzgeçte görünmeyen iş kaydırılmaz, nedeni yazar', () => {
    const { r, o, bildir } = kur({ bakis: 'emir', kip: 'tablo', gorunenKartlar: new Set(['C1']) });
    r.rerender(<PlanSirasi {...o} gosterilen={A} />);
    expect(isaretli()).toEqual([]);
    expect(kaydir).not.toHaveBeenCalled();
    expect(bildir).toHaveBeenCalledWith('ORN-UE-A2 bu listede görünmüyor; aramayı ve süzgeci temizleyin ya da Gantt\'a geçin.');
    cleanup();
    const b = kur({ bakis: 'siparis', kip: 'kanban' });
    b.r.rerender(<PlanSirasi {...b.o} gosterilen={{ emir: 'C1', no: 'ORN-UE-C1', isId: null }} />);
    expect(b.bildir).toHaveBeenCalledWith('ORN-UE-C1 siparişe bağlı değil; Emirler görünümünde durur.');
  });
});
