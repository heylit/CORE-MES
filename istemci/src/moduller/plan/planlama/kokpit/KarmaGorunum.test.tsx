import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HazirlikCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { HazirlikBaglami, type HazirlikHaritasi } from './hazirlik.ts';
import { KarmaGorunum, SERIT_KARTI, type KarmaOzellikleri } from './KarmaGorunum.tsx';
import { modelKur, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import { siraKartlari } from './yerlestirme.ts';

vi.mock('../../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); vi.mocked(csvIndir).mockClear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Örnek çalışma uydurmadır: ORN-2 (geç; 2.20 süren iş tezgâh 3'te, 2.30 fason, 2.40 tezgâh 5) ve ORN-3 (riskli; 3.10 tezgâh 1, 3.20 tezgâh 4).
function kur(): KokpitModeli {
  const c = ornekCalisma(), p = planOku(c);
  return modelKur(c, p, derle(girdiKur(c, plandanBitenler(c, p))), (id) => `ORN-${id}`);
}
const zaman = (t: number): string => `01.01.2026 ${String(Math.floor(t)).padStart(2, '0')}:00`;
function ciz(m: KokpitModeli, ek: Partial<KarmaOzellikleri> = {}, harita: HazirlikHaritasi | null = null) {
  const sec = vi.fn();
  render(
    <HazirlikBaglami.Provider value={{ harita, acabilir: () => false }}>
      <KarmaGorunum tur="tezgah" serit="kart" m={m} kartlar={siraKartlari(m)} zaman={zaman} secIs={null} sec={sec} {...ek} />
    </HazirlikBaglami.Provider>,
  );
  return { sec };
}
const satirAdlari = (): string[] => within(screen.getByRole('table', { name: 'Tezgâhlar' })).getAllByRole('row').slice(1)
  .map((r) => within(r).queryAllByRole('cell')[0]?.querySelector('b')?.textContent ?? '').filter(Boolean);
const serit = (ad: string): HTMLElement => screen.getByRole('list', { name: `${ad} işleri` });

describe('Kokpit Tezgâhlar Tablo · Kanban (4395 D2)', () => {
  it('her tezgâh bir satır, şeridinde plan sırasıyla kartlar; fason işler sonda "Fason" satırında', () => {
    ciz(kur());
    const adlar = satirAdlari();
    expect(adlar.at(-1)).toBe('Fason');
    expect(adlar).not.toContain('Plansız');
    expect(within(serit('Örnek CNC Torna 1')).getAllByRole('listitem')).toHaveLength(1);
    expect(within(serit('Örnek CNC Torna 2')).getByText('İş yok')).toBeTruthy();
    expect(within(serit('Fason')).getByText(/Fasonda/)).toBeTruthy();
  });

  it('plansız adım varsa en üstte "Plansız" satırı', () => {
    const m = kur();
    const { ['2.40']: _c, ...kalan } = m.isler;
    ciz({ ...m, isler: kalan });
    expect(satirAdlari()[0]).toBe('Plansız');
    expect(within(serit('Plansız')).getByText('3. ' + m.isler['2.40']!.ad)).toBeTruthy();
  });

  it('kart: emir no, adım, aşama, geç/riskli rozeti, kilit; karta basınca adım panosu açılır', () => {
    const m = kur();
    const { sec } = ciz({ ...m, isler: { ...m.isler, '3.10': { ...m.isler['3.10']!, kilitli: true } } });
    const kart = within(serit('Örnek CNC Torna 1')).getByRole('listitem');
    expect(kart.textContent).toContain('ORN-3');
    expect(kart.textContent).toContain('Sırada');
    expect(kart.textContent).toContain('Riskli');
    expect(kart.querySelector('[data-simge="lock"], .tc-simge')).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: /ORN-3 1\. adım/ }));
    expect(sec).toHaveBeenCalledWith('3', '3.10');
  });

  it('kart sürüklenmez ve taşı düğmesi yok (D2 salt okunur)', () => {
    ciz(kur());
    expect(document.querySelector('.tc-pyq-km-serit [draggable="true"]')).toBeNull();
    expect(document.querySelectorAll('.tc-pyq-km-kart').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /başka tezgâha taşı/ })).toBeNull();
  });

  it('hazırlık çipi yalnız 24 saatte başlayacak kartta', () => {
    const m = kur();
    const t = { ...m, isler: { ...m.isler, '3.10': { ...m.isler['3.10']!, S: m.simdi + 2, C: m.simdi + 4 } } };
    const cevap: HazirlikCevabi = { maddeler: [{ madde: 'malzeme', durum: 'eksik', muafTutulur: false, isEmriDuzeyi: false }], muafiyetler: [], isEmirleri: [] };
    ciz(t, {}, new Map([[3, cevap]]));
    expect(within(serit('Örnek CNC Torna 1')).getByRole('img', { name: /Hazırlık/ })).toBeTruthy();
    expect(within(serit('Örnek Dik İşlem 2')).queryByRole('img', { name: /Hazırlık/ })).toBeNull();
    expect(within(serit('Örnek CNC Torna 1')).getByText('24 saatte başlar')).toBeTruthy();
  });

  it(`şeritte en çok ${String(SERIT_KARTI)} kart, kalanı "+N iş daha"`, () => {
    const m = kur();
    const ilk = m.emirler.find((e) => e.id === '3')!;
    const emirler: KokpitEmri[] = [...m.emirler], isler: Record<string, KokpitIsi> = { ...m.isler };
    for (let i = 0; i < SERIT_KARTI + 5; i++) {
      const id = `9${String(i)}`, adim = `${id}.10`;
      emirler.push({ ...ilk, id, no: `ORN-${id}`, adimlar: [{ ...ilk.adimlar[0]!, id: adim }] });
      isler[adim] = { ...m.isler['3.10']!, id: adim, job: id, S: 200 + i, C: 200.5 + i };
    }
    ciz({ ...m, emirler, isler });
    expect(within(serit('Örnek CNC Torna 1')).getAllByRole('listitem')).toHaveLength(SERIT_KARTI);
    expect(within(serit('Örnek CNC Torna 1')).getByText('+6 iş daha')).toBeTruthy();
  });

  it('Kokpit araması ve süzgeci şeritleri daraltır (gelen kartlar)', () => {
    const m = kur();
    ciz(m, { kartlar: siraKartlari(m).filter((k) => k.emirler.some((e) => e.id === '3')) });
    expect(screen.queryByText('ORN-2')).toBeNull();
    expect(within(serit('Örnek CNC Torna 1')).getAllByRole('listitem')).toHaveLength(1);
  });

  it('tezgâh grubu başlığı boşta sayısı ve ortalama yük yazar; duruştaki tezgâh satırı kırmızı şeritli', () => {
    const m = kur();
    const t = { ...m, tezgahlar: m.tezgahlar.map((x) => (x.id === '1' || x.id === '2' ? { ...x, grupAdi: 'ORN Torna' } : x)), durus: { ...m.durus, '5': [{ a: m.simdi - 1, b: m.simdi + 1 } as never] } };
    ciz(t);
    expect(screen.getByText('ORN Torna').parentElement?.textContent).toMatch(/2 boşta · ort\. yük %\d+/);
    expect(serit('Örnek Koordinat Ölçüm').closest('tr')?.textContent).toContain('Duruş');
  });

  it('üstte aşama sayıları', () => {
    ciz(kur());
    const ozet = screen.getByLabelText('Aşamalar');
    expect(ozet.querySelector('[data-asama="sirada"] b')?.textContent).toBe('3');
    expect(ozet.querySelector('[data-asama="uretimde"] b')?.textContent).toBe('1');
    expect(ozet.querySelector('[data-asama="fason"] b')?.textContent).toBe('1');
  });

  it('plan yoksa "Plan kurulmamış"', () => {
    const m = kur();
    ciz({ ...m, tezgahlar: [], isler: {}, emirler: [] });
    expect(screen.getByRole('status').textContent).toContain('Plan kurulmamış');
  });

  it('İş sütununa göre sıralanır; şerit CSV ve süzgeç dışı', () => {
    ciz(kur());
    fireEvent.click(screen.getByRole('button', { name: 'İş sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Azalan sırala' }));
    expect(screen.getByRole('columnheader', { name: 'İş' }).getAttribute('aria-sort')).toBe('descending');
    expect(satirAdlari().at(-1)).toBe('Örnek CNC Torna 2');
    fireEvent.click(screen.getByRole('button', { name: 'İşler (plan sırasıyla) sütunu' }));
    expect(screen.queryByRole('menuitem', { name: /süz/i })).toBeNull();
  });

  it('7 gün yük sütununa göre sıralanır: en dolu tezgâh başta, yükü bilinmeyen sonda', () => {
    const m = kur();
    // Tezgâh 5'in açık saati yok: yükü bilinmez (null).
    ciz({ ...m, acik: { ...m.acik, '5': [] } });
    fireEvent.click(screen.getByRole('button', { name: '7 gün yük sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Azalan sırala' }));
    const adlar = satirAdlari();
    expect(adlar[0]).toBe('Örnek CNC Torna 1');
    expect(adlar.indexOf('Örnek Koordinat Ölçüm')).toBeGreaterThan(adlar.indexOf('Örnek Dik İşlem 2'));
  });

  it('CSV tablo sütunlarını aktarır; iş şeridi girmez', () => {
    ciz(kur());
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    const [ad, basliklar, satirlar] = vi.mocked(csvIndir).mock.calls[0]!;
    expect(ad).toBe('kokpit-karma-tezgah');
    expect(basliklar).toEqual(['Tezgâh', 'Şu an', '7 gün yük', 'İş']);
    expect(satirlar.find((r) => r[0] === 'Örnek CNC Torna 1')).toEqual(['Örnek CNC Torna 1', 'Boşta', '%2', 1]);
  });
});

// Örnekte şimdi 8. saat; 3.10 128-130, 3.20 130-131.6, 2.20 138.6-181 (süren), 2.30 fason 184-208, 2.40 208-210.
describe('Kokpit Tezgâhlar Tablo · Gantt (4395 D3)', () => {
  const zamanCiz = (m: KokpitModeli = kur(), harita: HazirlikHaritasi | null = null) => ciz(m, { serit: 'zaman' }, harita);
  const cubuk = (ad: RegExp): HTMLElement => screen.getByRole('listitem', { name: ad });
  const zamanSeridi = (ad: string): HTMLElement => screen.getByRole('list', { name: `${ad} zaman çizelgesi` });
  const css = (el: HTMLElement, ad: string): number => Number(el.style.getPropertyValue(ad));

  it('açılış 3 gün, gün başından; pencere dışındaki işler "N iş sonra" ile sayılır', () => {
    zamanCiz();
    expect(screen.getByRole('button', { name: '3 gün' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('columnheader', { name: /Zaman çizelgesi \(01\.01 – 01\.01\)/ })).toBeTruthy();
    expect(within(zamanSeridi('Örnek CNC Torna 1')).getByText('1 iş sonra ›')).toBeTruthy();
    expect(within(zamanSeridi('Örnek CNC Torna 2')).getByText('İş yok')).toBeTruthy();
  });

  it('› aralık kadar kaydırır, çubuk konumu ve eni pencereye oranlı; Bugün başa döner', () => {
    zamanCiz();
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    const c = cubuk(/^ORN-3 1\./);
    expect(css(c, '--x')).toBeCloseTo((128 - 72) / 72);
    expect(css(c, '--w')).toBeCloseTo((kur().isler['3.10']!.C - 128) / 72);
    expect(within(zamanSeridi('Örnek CNC Torna 1')).queryByText(/iş sonra/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Bugün' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Bugün' }));
    expect(screen.queryByRole('listitem', { name: /^ORN-3 1\./ })).toBeNull();
  });

  it('pencereden önce kalan bitmemiş iş "‹ N"; aralık seçimi tarayıcıda saklanır', () => {
    zamanCiz();
    fireEvent.click(screen.getByRole('button', { name: 'Hafta' }));
    expect(localStorage.getItem('coremes.kokpit-zaman-aralik')).toBe('168');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    expect(within(zamanSeridi('Örnek CNC Torna 1')).getByText('‹ 1')).toBeTruthy();
    cleanup();
    zamanCiz();
    expect(screen.getByRole('button', { name: 'Hafta' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('çubuk işaretleri: geç/riskli sol kenar, üretimde, fason, hazırlık eksik, kilit; basınca adım panosu', () => {
    const m = kur();
    const t = { ...m, isler: { ...m.isler, '3.10': { ...m.isler['3.10']!, S: m.simdi + 2, C: m.simdi + 4, kilitli: true } } };
    const cevap: HazirlikCevabi = { maddeler: [{ madde: 'malzeme', durum: 'eksik', muafTutulur: false, isEmriDuzeyi: false }], muafiyetler: [], isEmirleri: [] };
    const { sec } = zamanCiz(t, new Map([[3, cevap]]));
    const c = cubuk(/^ORN-3 1\./);
    expect(c.dataset['d']).toBe('risk');
    expect(c.dataset['asama']).toBe('yakin');
    expect(c.hasAttribute('data-hz')).toBe(true);
    expect(c.getAttribute('title')).toContain('hazırlık eksik');
    expect(c.querySelector('.tc-simge')).toBeTruthy();
    fireEvent.click(cubuk(/^ORN-3 1\./));
    expect(sec).toHaveBeenCalledWith('3', '3.10');
    fireEvent.click(screen.getByRole('button', { name: 'Hafta' }));
    expect(cubuk(/^ORN-2 1\./).dataset['asama']).toBe('uretimde');
    expect(cubuk(/^ORN-2 1\./).dataset['d']).toBe('gec');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    expect(cubuk(/^ORN-2 2\./).dataset['asama']).toBe('fason');
  });

  it('çubuk sürüklenmez (D3 salt okunur); şimdi çizgisi pencerede', () => {
    zamanCiz();
    expect(document.querySelector('.tc-pyq-km-zaman [draggable="true"]')).toBeNull();
    expect(document.querySelector('.tc-pyq-km-simdi')).toBeTruthy();
  });
});

describe('Kokpit Siparişler Tablo · Kanban ve Tablo · Gantt (4395 D4)', () => {
  const sipCiz = (serit: 'kart' | 'zaman', m: KokpitModeli = kur()) => {
    const kartlar = siraKartlari(m).map((k) => (k.emirler.some((e) => e.id === '2') ? { ...k, siparis: { no: 'ORN-SP-1', musteri: 'ORN Müşteri' } } : k));
    return ciz(m, { tur: 'siparis', serit, kartlar });
  };
  const emirSatiri = (no: string): HTMLElement => screen.getByRole('list', { name: `${no} işleri` }).closest('tr')!;

  it('her emir bir satır, sipariş grubu başlığında no ve müşteri; durum, "N/M adım bitti", adet, termin ve plan bitişi', () => {
    const m = { ...kur(), bugun: 0 };
    sipCiz('kart', { ...m, isler: { ...m.isler, '2.20': { ...m.isler['2.20']!, bitti: true, C: 4 } } });
    expect(screen.getByRole('table', { name: 'Emirler' })).toBeTruthy();
    expect(screen.getByText('ORN-SP-1').parentElement?.textContent).toContain('ORN Müşteri');
    const r = emirSatiri('ORN-2');
    expect(r.textContent).toContain('Geç');
    expect(r.textContent).toContain('1/3 adım bitti');
    expect(r.textContent).toMatch(/Plan \d\d\.\d\d/);
    expect(emirSatiri('ORN-3').textContent).toContain('Riskli');
  });

  it('şeritte adımlar rota sırasıyla, kartta aşama ve makine; emir no kartta tekrar yazılmaz', () => {
    const { sec } = sipCiz('kart');
    const kartlar = within(screen.getByRole('list', { name: 'ORN-2 işleri' })).getAllByRole('listitem');
    expect(kartlar.map((k) => k.querySelector('.tc-pyq-ig-adim')?.textContent?.slice(0, 2))).toEqual(['1.', '2.', '3.']);
    expect(kartlar[0]!.textContent).toContain('Örnek Dik İşlem 1');
    expect(kartlar[1]!.textContent).toContain('Fasonda');
    expect(kartlar[0]!.querySelector('.tc-pyq-ig-no')).toBeNull();
    fireEvent.click(within(kartlar[2]!).getByRole('button'));
    expect(sec).toHaveBeenCalledWith('2', '2.40');
  });

  it('Tablo · Gantt: çubukta adım ve makine; sürüklenmez', () => {
    sipCiz('zaman');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    const c = within(screen.getByRole('list', { name: 'ORN-3 zaman çizelgesi' })).getAllByRole('listitem')[0]!;
    expect(c.querySelector('b')?.textContent).toMatch(/^1\. /);
    expect(c.querySelector('small')?.textContent).toBe('Örnek CNC Torna 1');
    expect(document.querySelector('.tc-pyq-km-zaman [draggable="true"]')).toBeNull();
  });

  it('Durum sütunu geç önce sıralanır', () => {
    sipCiz('kart');
    fireEvent.click(screen.getByRole('button', { name: 'Durum sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    const adlar = within(screen.getByRole('table', { name: 'Emirler' })).getAllByRole('row').map((r) => r.querySelector('td b')?.getAttribute('title')).filter(Boolean);
    expect(adlar[0]).toBe('ORN-2');
  });
});

// Sürükle-bırak jsdom'da sentetik olaylarla: dataTransfer yalnız getData/setData taşır.
function veri(d: Record<string, string> = {}) {
  return { getData: (t: string) => d[t] ?? '', setData: (t: string, v: string) => { d[t] = v; }, effectAllowed: '' };
}
// jsdom'da DragEvent yok: konumlu olay fare olayı olarak gönderilir, dataTransfer üstüne eklenir.
function konumlu(el: HTMLElement, tur: 'dragstart' | 'drop', d: ReturnType<typeof veri>, clientX: number): void {
  const ev = new MouseEvent(tur, { bubbles: true, cancelable: true, clientX });
  Object.defineProperty(ev, 'dataTransfer', { value: d });
  fireEvent(el, ev);
}
describe('Kokpit karma modda taşıma (4395 D5)', () => {
  const tasiCiz = (ek: Partial<KarmaOzellikleri> = {}, m: KokpitModeli = kur()) => { const tasi = vi.fn(); const r = ciz(m, { tasi, ...ek }); return { ...r, tasi }; };
  const kart = (serit_: string, i = 0): HTMLElement => within(serit(serit_)).getAllByRole('listitem')[i]!.querySelector('article')!;

  it('kanban: kart başka tezgâhın şeridine bırakılınca tasi(isId, tezgâh, önceki işin bitişi); hedefsiz bırakmada şeridin sonu', () => {
    const m = kur();
    const { tasi } = tasiCiz({}, m);
    const d = veri();
    fireEvent.dragStart(kart('Örnek CNC Torna 1'), { dataTransfer: d });
    const hedef = serit('Örnek Dik İşlem 2');
    fireEvent.dragOver(within(hedef).getAllByRole('listitem')[0]!, { dataTransfer: d });
    fireEvent.drop(hedef, { dataTransfer: d });
    expect(tasi).toHaveBeenLastCalledWith('3.10', '4', m.isler['3.20']!.S);
    fireEvent.drop(serit('Örnek Koordinat Ölçüm'), { dataTransfer: veri({ 'text/x-kokpit-is': '3.10' }) });
    expect(tasi).toHaveBeenLastCalledWith('3.10', '5', m.isler['2.40']!.C);
  });

  it('kanban: boş şeride bırakınca şimdi; Fason ve Plansız satırına bırakılmaz', () => {
    const m0 = kur();
    const { ['2.40']: _c, ...kalan } = m0.isler;
    const m = { ...m0, isler: kalan };
    const { tasi } = tasiCiz({}, m);
    expect(within(serit('Örnek CNC Torna 2')).getByText('İş yok; kartı buraya bırakın')).toBeTruthy();
    fireEvent.drop(serit('Örnek CNC Torna 2'), { dataTransfer: veri({ 'text/x-kokpit-is': '2.40' }) });
    expect(tasi).toHaveBeenLastCalledWith('2.40', '2', m.simdi);
    tasi.mockClear();
    fireEvent.drop(serit('Fason'), { dataTransfer: veri({ 'text/x-kokpit-is': '3.10' }) });
    fireEvent.drop(serit('Plansız'), { dataTransfer: veri({ 'text/x-kokpit-is': '3.10' }) });
    expect(tasi).not.toHaveBeenCalled();
  });

  it('başlamış, fason ve kilitli kart sürüklenmez; plansız kart sürüklenir', () => {
    const m0 = kur();
    const { ['2.40']: _c, ...kalan } = m0.isler;
    tasiCiz({}, { ...m0, isler: { ...kalan, '3.20': { ...kalan['3.20']!, kilitli: true } } });
    expect(kart('Örnek Dik İşlem 1').getAttribute('draggable')).toBe('false');
    expect(kart('Fason').getAttribute('draggable')).toBe('false');
    expect(kart('Örnek Dik İşlem 2').getAttribute('draggable')).toBe('false');
    expect(kart('Plansız').getAttribute('draggable')).toBe('true');
    expect(kart('Örnek CNC Torna 1').getAttribute('draggable')).toBe('true');
  });

  it('bölünmüş adımın pay kartı bırakılınca payın kimliğiyle taşınır', () => {
    const m0 = kur();
    const ilk = m0.isler['3.10']!;
    const m = { ...m0, isler: { ...m0.isler, '3.10': { ...ilk, pay: { no: 1, n: 2, asil: '3.10', adet: 5 } }, '3.10~2': { ...ilk, id: '3.10~2', adim: '3.10', S: ilk.C, C: ilk.C + 2, pay: { no: 2, n: 2, asil: '3.10', adet: 5 } } } };
    const { tasi } = tasiCiz({}, m);
    const d = veri();
    fireEvent.dragStart(kart('Örnek CNC Torna 1', 1), { dataTransfer: d });
    fireEvent.drop(serit('Örnek CNC Torna 2'), { dataTransfer: d });
    expect(tasi).toHaveBeenLastCalledWith('3.10~2', '2', m.simdi);
  });

  it('Taşı menüsü uygun tezgâhları listeler; seçince öncüllerden sonraki ilk boşlukla tasi; Esc kapatır', () => {
    const m = kur();
    const { tasi } = tasiCiz({}, m);
    const dugme = screen.getByRole('button', { name: 'ORN-3 1. adımı başka tezgâha taşı' });
    fireEvent.click(dugme);
    const liste = screen.getByRole('group', { name: 'Taşınacak tezgâh' });
    const adaylar = m.emirler.find((e) => e.id === '3')!.adimlar[0]!.adaylar.filter((t) => t !== '1' && !t.startsWith('@'));
    expect(within(liste).queryAllByRole('button')).toHaveLength(adaylar.length);
    if (adaylar.length > 0) {
      fireEvent.click(within(liste).getAllByRole('button')[0]!);
      expect(tasi).toHaveBeenCalledWith('3.10', adaylar[0], expect.any(Number));
      expect(tasi.mock.calls[0]![2]).toBeGreaterThanOrEqual(m.simdi);
    } else {
      expect(liste.textContent).toContain('başka uygun tezgâh yok');
    }
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Taşınacak tezgâh' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Taşınacak tezgâh' })).toBeNull();
  });

  it('taşınan kart yerinde kalır: yerini plan verir (iyimser taşıma yok)', () => {
    const { tasi } = tasiCiz();
    const d = veri();
    fireEvent.dragStart(kart('Örnek CNC Torna 1'), { dataTransfer: d });
    fireEvent.drop(serit('Örnek CNC Torna 2'), { dataTransfer: d });
    expect(tasi).toHaveBeenCalled();
    expect(within(serit('Örnek CNC Torna 1')).getAllByRole('listitem')).toHaveLength(1);
    expect(within(serit('Örnek CNC Torna 2')).getByText(/İş yok/)).toBeTruthy();
  });

  it('planı yazamayan kişide sürükleme ve Taşı yok, not yazar', () => {
    ciz(kur(), { tasi: null });
    expect(document.querySelector('.tc-pyq-km-serit [draggable="true"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /başka tezgâha taşı/ })).toBeNull();
    expect(screen.getByText('Planı yalnız yazabilen kişi taşır.')).toBeTruthy();
    expect(within(serit('Örnek CNC Torna 2')).getByText('İş yok')).toBeTruthy();
  });

  it('Siparişler Tablo · Kanban\'da taşıma yok', () => {
    const { tasi } = tasiCiz({ tur: 'siparis' });
    expect(document.querySelector('.tc-pyq-km-serit [draggable="true"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /başka tezgâha taşı/ })).toBeNull();
    fireEvent.drop(screen.getByRole('list', { name: 'ORN-3 işleri' }), { dataTransfer: veri({ 'text/x-kokpit-is': '3.10' }) });
    expect(tasi).not.toHaveBeenCalled();
  });

  it('dar ekranda sürükleme yok; Taşı kalır ve not "Taşı\'ya basın" der', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 760px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    try {
      tasiCiz();
      expect(document.querySelector('.tc-pyq-km-serit [draggable="true"]')).toBeNull();
      expect(screen.getByRole('button', { name: 'ORN-3 1. adımı başka tezgâha taşı' })).toBeTruthy();
      expect(screen.getByText(/Taşı'ya basın/)).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
  });

  describe('Tablo · Gantt', () => {
    // Sonraki aralık: pencere 72-144; jsdom'da şerit eni 0 (1 sayılır), clientX 0 pencerenin başıdır.
    const zamanTasi = (ek: Partial<KarmaOzellikleri> = {}, m: KokpitModeli = kur()) => {
      const r = tasiCiz({ serit: 'zaman', ...ek }, m);
      fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
      return r;
    };
    const cubuk = (ad: RegExp): HTMLElement => screen.getByRole('listitem', { name: ad });

    it('aynı satıra bırakınca saat değişir, tezgâh aynı; başka tezgâhın satırına tezgâh da değişir; tutulan nokta düşülür', () => {
      const { tasi } = zamanTasi();
      const d = veri();
      konumlu(cubuk(/^ORN-3 1\./), 'dragstart', d, 0);
      konumlu(screen.getByRole('list', { name: 'Örnek CNC Torna 1 zaman çizelgesi' }), 'drop', d, 0);
      expect(tasi).toHaveBeenLastCalledWith('3.10', '1', 72);
      konumlu(screen.getByRole('list', { name: 'Örnek CNC Torna 2 zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10', 'text/x-kokpit-tut': '0' }), 0);
      expect(tasi).toHaveBeenLastCalledWith('3.10', '2', 72);
      konumlu(screen.getByRole('list', { name: 'Örnek CNC Torna 2 zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10', 'text/x-kokpit-tut': '1' }), 0);
      expect(tasi).toHaveBeenLastCalledWith('3.10', '2', 71);
    });

    it('çubuk bırakılan saate değil planın verdiği yere oturur', () => {
      zamanTasi();
      const once = cubuk(/^ORN-3 1\./).style.getPropertyValue('--x');
      konumlu(screen.getByRole('list', { name: 'Örnek CNC Torna 1 zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10' }), 0);
      expect(cubuk(/^ORN-3 1\./).style.getPropertyValue('--x')).toBe(once);
    });

    it('başlamış, fason ve kilitli çubuk sürüklenmez; Fason satırına bırakılmaz', () => {
      const m = kur();
      const { tasi } = zamanTasi({}, { ...m, isler: { ...m.isler, '3.20': { ...m.isler['3.20']!, kilitli: true } } });
      expect(cubuk(/^ORN-3 1\./).getAttribute('draggable')).toBe('true');
      expect(cubuk(/^ORN-3 2\./).getAttribute('draggable')).toBe('false');
      expect(cubuk(/^ORN-2 1\./).getAttribute('draggable')).toBe('false');
      fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
      expect(cubuk(/^ORN-2 2\./).getAttribute('draggable')).toBe('false');
      konumlu(screen.getByRole('list', { name: 'Fason zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10' }), 0);
      expect(tasi).not.toHaveBeenCalled();
    });

    it('Siparişler: kendi satırında saat değişir (tezgâh aynı); başka emrin satırına bırakmak bir şey yapmaz', () => {
      const { tasi } = zamanTasi({ tur: 'siparis' });
      konumlu(screen.getByRole('list', { name: 'ORN-3 zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10', 'text/x-kokpit-tut': '0' }), 0);
      expect(tasi).toHaveBeenLastCalledWith('3.10', '1', 72);
      tasi.mockClear();
      konumlu(screen.getByRole('list', { name: 'ORN-2 zaman çizelgesi' }), 'drop', veri({ 'text/x-kokpit-is': '3.10' }), 0);
      expect(tasi).not.toHaveBeenCalled();
    });

    it('yazamayan kişide çubuk sürüklenmez, not yazar; dar ekranda not "çubuğa basın"', () => {
      ciz(kur(), { serit: 'zaman', tasi: null });
      expect(document.querySelector('.tc-pyq-km-zaman [draggable="true"]')).toBeNull();
      expect(screen.getByText('Planı yalnız yazabilen kişi taşır.')).toBeTruthy();
      cleanup();
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 760px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
      try {
        tasiCiz({ serit: 'zaman' });
        expect(document.querySelector('.tc-pyq-km-zaman [draggable="true"]')).toBeNull();
        expect(screen.getByText(/çubuğa basın/)).toBeTruthy();
      } finally { vi.unstubAllGlobals(); }
    });
  });
});

describe('Makine ve kişi Gantt satırları (4766)', () => {
  it('hazır satırlar çizilir; uyarı çubuğun adında, "toplam" yükün yanında yazar', () => {
    const m = kur();
    ciz(m, { serit: 'zaman', satirYap: (isler) => [
      { anahtar: 'k1', baslik: 'ORN Bir', alt: '08:00–16:00', isler: isler.filter((x) => x.isId === '3.10').map((x) => ({ ...x, uyari: 'İzinli gününe düşüyor' })), yuk: 0.15, yukToplam: true, grup: 'ORN-Kontrol' },
      { anahtar: 'k2', baslik: 'ORN İki', alt: null, isler: [], yuk: 0.1, yukToplam: false, grup: 'ORN-Kontrol' },
    ] });
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki aralık' }));
    const tablo = screen.getByRole('table', { name: 'Makine ve kişi' });
    expect(within(tablo).getByRole('listitem', { name: /^İzinli gününe düşüyor · ORN-3/ }).hasAttribute('data-uyari')).toBe(true);
    const yuk = [...tablo.querySelectorAll('td[data-sutun="yuk"]')].map((x) => x.textContent);
    expect(yuk).toEqual(['%15toplam', '%10']);
  });
});
