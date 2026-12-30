import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { BitenEmirlerCevabi, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type * as CsvModulu from '../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, ac, filtrePaneli, json, sunucuKur } from './test-ortak.tsx';

const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<typeof CsvModulu>(), csvIndir }));

// 5368: açık emirler listesi sayfa başına 50 satır çizer; arama, süzgeç, sıralama, sayaç ve CSV bütün emirlere uyar.
const emir = (n: number, ek: Partial<IzlemeEmri> = {}): IzlemeEmri => ({
  id: n, emirNo: `UE-${String(n).padStart(3, '0')}`, parcaNo: 'ORN-100', parcaAd: 'ORN mil', adet: 10, durum: 'planli',
  istasyon: null, acan: { id: 7, ad: 'ORN Planlamaci' }, acilma: '2026-10-05T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, ...ek,
});
const emirler = (n: number, ek: (i: number) => Partial<IzlemeEmri> = () => ({})) => Array.from({ length: n }, (_, i) => emir(i + 1, ek(i + 1)));

function Adres() {
  const k = useLocation();
  const git = useNavigate();
  return <><output data-testid="adres">{k.pathname + k.search}</output><button type="button" onClick={() => { void git(-1); }}>geri</button></>;
}
const Liste = () => <><Adres /><Link to="/uretim-emirleri/60">emre git</Link><UretimEmirleri /></>;
const EMIR_YOK = { 'GET /uretim-emirleri/51': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Üretim emri bulunamadı.' }) };
const Emir = () => { const git = useNavigate(); return <><Adres /><button type="button" onClick={() => { void git('?sekme=bilgi', { replace: true }); }}>sekme</button><EmirAyrintisi /></>; };
const EKRANLAR = [{ yol: '/uretim-emirleri', ekran: Liste }, { yol: '/uretim-emirleri/:id', ekran: Emir }];
const adres = () => screen.getByTestId('adres').textContent;
const tablo = () => screen.getByRole('table', { name: 'Üretim emirleri' });
const nolar = () => [...tablo().querySelectorAll('.tc-emir-no')].map((e) => e.textContent);
const ozet = () => document.querySelector('.tc-sayfalama-ozet')?.textContent ?? null;
const dugme = (ad: string) => screen.queryByRole('button', { name: ad });

function kur(liste: IzlemeEmri[], yol = '/uretim-emirleri', kisi = OKUYUCU, ek: Parameters<typeof sunucuKur>[1] = {}) {
  const veri = { emirler: liste };
  sunucuKur(kisi, {
    'GET /uretim-emirleri': () => json(200, { emirler: veri.emirler } satisfies IzlemeListeCevabi),
    'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    ...ek,
  });
  return { veri, istemci: ac(EKRANLAR, yol) };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); csvIndir.mockReset(); tabloTercihleriniSifirla(); });

describe('5368 açık emirler 50 satırlık sayfalarda', () => {
  it.each([[1, 1, null, false], [50, 50, null, false], [51, 50, '51 kayıttan 1–50', true]])(
    '%i emirde ilk sayfada %i satır', async (n, satir, yazi, sayfali) => {
      kur(emirler(n));
      await screen.findByText('UE-001');
      expect(nolar()).toHaveLength(satir);
      expect(ozet()).toBe(yazi);
      expect(dugme('Sonraki sayfa') !== null).toBe(sayfali);
    });

  it('emir yokken boş ileti yazar, sayfa çubuğu çizilmez', async () => {
    kur([]);
    await screen.findByText('Açık emir yok');
    expect(ozet()).toBeNull();
  });

  it('sayfa adrese yazılır, ilk sayfada adresten düşer; sayaç bütün emirleri sayar', async () => {
    kur(emirler(120));
    await screen.findByText('UE-001');
    fireEvent.click(dugme('Son sayfa')!);
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?sayfa=3'); });
    expect([nolar()[0], nolar().length]).toEqual(['UE-101', 20]);
    expect(document.querySelector('.tc-emir-sayac')?.textContent).toBe('120 açık emir');
    fireEvent.click(dugme('İlk sayfa')!);
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri'); });
  });

  // Yönlendirici adresi düşük öncelikle çizer; ikinci basış adres yetişmeden gelir. Test kütüphanesinin tıklaması bunu gizler: her tıklamadan sonra bütün çizimi bitirir.
  it.each([
    ['Sonraki sayfaya iki basış iki sayfa ilerletir', ['Sonraki sayfa', 'Sonraki sayfa'], '?sayfa=3', 'UE-101'],
    ['çipten hemen sonra sayfa değişince çip düşmez', ['Planlı 120', 'Sonraki sayfa'], '?cip=planli&sayfa=2', 'UE-051'],
  ])('hızlı basış: %s', async (_, basilanlar, arama, ilk) => {
    kur(emirler(120));
    await screen.findByText('UE-001');
    filtrePaneli();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    for (const ad of basilanlar) { dugme(ad)!.click(); await Promise.resolve(); }
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await waitFor(() => { expect(adres()).toBe(`/uretim-emirleri${arama}`); });
    expect(nolar()[0]).toBe(ilk);
    fireEvent.click(dugme('Önceki sayfa')!);
    await waitFor(() => { expect(adres()).not.toBe(`/uretim-emirleri${arama}`); });
    expect(nolar()[0]).toBe(arama === '?sayfa=3' ? 'UE-051' : 'UE-001');
  });

  it('arama ikinci sayfadaki emri bulur ve ilk sayfaya döner', async () => {
    kur(emirler(120), '/uretim-emirleri?sayfa=2');
    await screen.findByText('UE-051');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emirlerde ara' }), { target: { value: 'UE-11' } });
    await waitFor(() => { expect(nolar()).toEqual(['UE-110', 'UE-111', 'UE-112', 'UE-113', 'UE-114', 'UE-115', 'UE-116', 'UE-117', 'UE-118', 'UE-119']); });
    expect(adres()).toBe('/uretim-emirleri?ara=UE-11');
  });

  it('sıralama bütün emirleri dizer ve ilk sayfaya döner', async () => {
    kur(emirler(120), '/uretim-emirleri?sayfa=2');
    await screen.findByText('UE-051');
    const baslik = within(tablo()).getAllByRole('button', { name: /^Emir \/ iş emri no/ })[0]!;
    fireEvent.click(baslik);
    await waitFor(() => { expect(nolar()[0]).toBe('UE-001'); });
    fireEvent.click(baslik);
    await waitFor(() => { expect(nolar()[0]).toBe('UE-120'); });
    expect(adres()).toBe('/uretim-emirleri');
  });

  it('CSV süzülen bütün emirleri alır, yalnız sayfayı değil', async () => {
    kur(emirler(120));
    await screen.findByText('UE-001');
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    expect(csvIndir.mock.calls[0]?.[2]).toHaveLength(120);
  });

  it('5656: elle durum CSV\'de kendi sütunundadır, Durum sütunu otomatik durumu yazar', async () => {
    const emirElle = { id: 1, statu: 'malzeme', not: null, kisiAdi: 'ORN Kişi', zaman: '2026-10-05T08:00:00.000Z' } as const;
    kur(emirler(2, (i) => (i === 2 ? { emirElle } : {})));
    await screen.findByText('UE-001');
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    const [, basliklar, satirlar] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
    const al = (ad: string) => satirlar.map((x) => x[basliklar.indexOf(ad)]);
    expect([al('Durum'), al('Elle durum')]).toEqual([['Planlı', 'Planlı'], [null, 'Malzeme bekliyor']]);
  });

  it.each([['emir no', (satir: HTMLElement) => within(satir).getByRole('link')], ['satır', (satir: HTMLElement) => satir]] as const)(
    '%s ile açılan emirden tek Geri de sayfadaki düğme de aynı sayfaya döner', async (_, hedef) => {
      kur(emirler(130), '/uretim-emirleri?sayfa=2', OKUYUCU, EMIR_YOK);
      await screen.findByText('UE-051');
      fireEvent.click(hedef(screen.getByText('UE-051').closest('tr')!));
      await waitFor(() => { expect(adres()).toBe('/uretim-emirleri/51'); });
      fireEvent.click(screen.getByRole('button', { name: 'geri' }));
      await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?sayfa=2'); });
      fireEvent.click(hedef((await screen.findByText('UE-051')).closest('tr')!));
      fireEvent.click(await screen.findByRole('button', { name: 'Üretim emirleri' }));
      await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?sayfa=2'); });
    });

  it('emir sayfasındaki "Üretim emirleri" düğmesi, sekme değişse de listenin aynı sayfasını açar; doğrudan açılan emirde listenin başını', async () => {
    kur(emirler(130), '/uretim-emirleri?sayfa=2&ara=UE', OKUYUCU, EMIR_YOK);
    fireEvent.click(await screen.findByText('UE-051'));
    fireEvent.click(await screen.findByRole('button', { name: 'sekme' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri/51?sekme=bilgi'); });
    fireEvent.click(screen.getByRole('button', { name: 'Üretim emirleri' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?sayfa=2&ara=UE'); });
    cleanup();
    kur(emirler(130), '/uretim-emirleri/51', OKUYUCU, EMIR_YOK);
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim emirleri' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri'); });
  });

  it('çip adrestedir: Geri aynı çipin aynı sayfasını açar', async () => {
    kur(emirler(130, (i) => ({ durum: i % 2 === 0 ? 'basladi' : 'planli' })));
    await screen.findByText('UE-001');
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: 'Üretimde 65' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?cip=basladi'); });
    fireEvent.click(dugme('Sonraki sayfa')!);
    await waitFor(() => { expect(nolar()).toHaveLength(15); });
    const once = nolar();
    fireEvent.click(screen.getByRole('link', { name: 'emre git' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri/60'); });
    fireEvent.click(screen.getByRole('button', { name: 'geri' }));
    await screen.findByText(once[0]!);
    expect(nolar()).toEqual(once);
    expect(within(filtrePaneli()).getByRole('button', { name: 'Üretimde 65' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('süzgeç değişince ilk sayfaya döner; bitenlere geçince süzgeç ve sayfa adresten düşer, arama kalır', async () => {
    kur(emirler(130), '/uretim-emirleri?sayfa=2&ara=UE');
    await screen.findByText('UE-051');
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: 'Planlı 130' }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?ara=UE&cip=planli'); });
    fireEvent.click(dugme('Sonraki sayfa')!);
    await waitFor(() => { expect(adres()).toContain('sayfa=2'); });
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: /^Biten/ }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?ara=UE&gorunum=bitenler'); });
  });

  it.each([['99', 'UE-101', '?sayfa=3'], ['x', 'UE-001', ''], ['0', 'UE-001', ''], ['-1', 'UE-001', ''], ['2.5', 'UE-001', '']])(
    'adreste sayfa=%s yazılıysa var olan sayfa açılır ve adres düzelir', async (yazilan, ilk, kalan) => {
      kur(emirler(120), `/uretim-emirleri?sayfa=${yazilan}`);
      await screen.findByText(ilk);
      await waitFor(() => { expect(adres()).toBe(`/uretim-emirleri${kalan}`); });
      expect(nolar()[0]).toBe(ilk);
    });

  it('adresteki tanınmayan çip Tümü sayılır', async () => {
    kur(emirler(2), '/uretim-emirleri?cip=yok-boyle');
    await screen.findByText('UE-001');
    expect(within(filtrePaneli()).getByRole('button', { name: 'Tümü 2' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('son sayfadaki tek emir kapanınca önceki sayfa görünür, adres düzelir', async () => {
    const { veri, istemci } = kur(emirler(101), '/uretim-emirleri?sayfa=3');
    await screen.findByText('UE-101');
    veri.emirler = emirler(100);
    await act(async () => { await istemci.invalidateQueries(); });
    await screen.findByText('UE-051');
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?sayfa=2'); });
    expect(nolar()).toHaveLength(50);
  });

  it('değeri yalnız ikinci sayfada olan sütun birinci sayfada da durur; hiçbir emirde yoksa çizilmez', async () => {
    const basliklar = () => within(tablo()).getAllByRole('columnheader').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    kur(emirler(60, (i) => (i === 55 ? { istasyon: { id: 3, ad: 'ORN Tezgah 1' } } : {})));
    await screen.findByText('UE-001');
    expect(basliklar()).toContain('İstasyon');
    expect(basliklar()).not.toContain('İptal');
    fireEvent.click(dugme('Sonraki sayfa')!);
    await screen.findByText('UE-055');
    expect(basliklar()).toContain('İstasyon');
  });

  it('değeri yalnız ikinci sayfada olan sütun birinci sayfada da sıralanır', async () => {
    const takili = { saglam: 1, hatali: 0, duzeltme: 0, satir: 1, nedenler: [{ kisa: 'ORN neden', metin: 'ORN neden' }] };
    kur(emirler(60), '/uretim-emirleri', OKUYUCU, {
      'GET /smartes/emir-durumlari': () => json(200, { emirler: [{
        emirId: 55, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 1, toplam: 1, opNo: null, neden: null },
        adimlar: [{ isEmriId: 455, opNo: 10, ad: 'Torna', durum: 'smartesten', gonderilmez: null, smartesNo: null, neden: null, yazilamayan: takili }],
      }] } satisfies SmartesEmirDurumlariCevabi),
    });
    const baslik = await screen.findByRole('columnheader', { name: /Yazılamayan sayım/ });
    fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
    await waitFor(() => { expect(nolar()[0]).toBe('UE-055'); });
  });

  it("SmartES'e gitmeyen çipi ve toplu gönderim penceresi bütün emirlerden kurulur, sayfadan değil", async () => {
    const adim = { opNo: 10, ad: 'Torna', durum: 'gonderilmedi' as const, gonderilmez: null, smartesNo: null, neden: null, yazilamayan: null };
    const durumlar = emirler(51).map((e) => ({
      emirId: e.id, devreye: null, adimlar: [{ ...adim, isEmriId: e.id + 1000 }],
      toplam: { durum: 'gonderilmedi' as const, gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null },
    }));
    kur(emirler(51), '/uretim-emirleri', { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.emir-ac'] }, {
      'GET /smartes/emir-durumlari': () => json(200, { emirler: durumlar } satisfies SmartesEmirDurumlariCevabi),
    });
    await screen.findByText('UE-001');
    fireEvent.click(await within(filtrePaneli()).findByRole('button', { name: "SmartES'e gitmeyen 51" }));
    await waitFor(() => { expect(adres()).toBe('/uretim-emirleri?cip=smartes-gitmeyen'); });
    expect(nolar()).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: "SmartES'e gönder" }));
    const pencere = await screen.findByRole('dialog', { name: "SmartES'e gitmeyen emirler" });
    expect(within(pencere).getAllByRole('checkbox', { name: /^UE-/ })).toHaveLength(51);
  });
});
