import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Gorev, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { GorevFormu, type ApqpSatirOnerisi } from './GorevFormu.tsx';

// 5502 D22: görev penceresi ortak özetli düzende.
const GOREV: Gorev = {
  id: 7, kilometreTasiId: null, ad: 'ORN Ölçüm', aciklama: 'ORN not', sorumluKisiId: 99, sorumluAd: 'Örnek Ayrılan', planBaslangic: '2026-12-01', planBitis: '2026-12-05', gercekBaslangic: '2026-12-01',
  gercekBitis: null, ilerleme: 40, durum: 'suruyor', oncekiGorevId: null, asama: 'ORN hazırlık', yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: 8, kontrolRolAd: 'Kalite',
  yedekKontrolKisiId: 3, yedekKontrolKisiAd: 'Örnek Kişi', yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false, hazirlikMaddesi: null, pfmeaMalzemeNo: null, kanitZorunlu: true, kabulSon: null,
  apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null, adimToplam: 0, adimYapilan: 0, surum: 4,
};
const YONETIM = { kilometreTaslari: [], gorevler: [GOREV, { ...GOREV, id: 8, ad: 'ORN Önceki' }] } as unknown as ProjeYonetimiCevabi;
const YAZILMIS: [number, unknown] = [400, { kod: 'GECERSIZ', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' }];
interface Yazma { yol: string; kimlik: string | null; govde: Record<string, unknown> }
const kapat = vi.fn();
let yazmalar: Yazma[] = [];

function ac(gorev: Gorev | null, { apqp = null, cevap = () => [200, YONETIM], listeler = true }: { apqp?: ApqpSatirOnerisi | null; cevap?: (y: Yazma) => [number, unknown]; listeler?: boolean } = {}) {
  yazmalar = []; kapat.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (ayar?.method !== 'POST') {
      const g = !listeler ? { kod: 'SUNUCU', mesaj: 'Yok' } : yol.endsWith('sorumlu-secenekleri') ? { kisiler: [{ id: 3, ad: 'Örnek Kişi' }] } : yol.endsWith('rol-secenekleri') ? { roller: [{ id: 8, ad: 'Kalite' }] } : { kullanici: null };
      return new Response(JSON.stringify(g), { status: listeler ? 200 : 403 });
    }
    const y = { yol, kimlik: new Headers(ayar.headers).get('istek-kimligi'), govde: JSON.parse(String(ayar.body)) as Record<string, unknown> };
    yazmalar.push(y);
    const [durum, govde] = cevap(y);
    return new Response(JSON.stringify(govde), { status: durum });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ekran = (g: Gorev | null) => <QueryClientProvider client={istemci}><BildirimSaglayici><GorevFormu projeId={1} yonetim={YONETIM} gorev={g} apqp={apqp} kapat={kapat} /></BildirimSaglayici></QueryClientProvider>;
  const { rerender } = render(ekran(gorev));
  return { yenilenir: (g: Gorev) => { rerender(ekran(g)); } };
}
const kutu = (ad: RegExp) => screen.getByLabelText<HTMLInputElement>(ad);
const yaz = (ad: RegExp, value: string) => { fireEvent.change(kutu(ad), { target: { value } }); };
const bas = (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); };
const bolme = () => screen.getByText('Diğer').closest('details')!;
const doldur = (ad = 'ORN Görev') => { yaz(/^Görev adı/, ad); yaz(/^Plan başlangıç/, '2027-01-04'); yaz(/^Plan bitiş/, '2027-01-08'); };
const BOS_PLAN = { kilometreTasiId: null, aciklama: null, sorumluKisiId: null, oncekiGorevId: null, asama: null, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, yedekKontrolKisiId: null, yedekKontrolRolId: null, kanitZorunlu: false };

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Görev formu', () => {
  it('eksikler ve ters plan alanında yazar, istek gitmez; boşluk ad sayılmaz', async () => {
    ac(null);
    yaz(/^Görev adı/, '   '); bas('Kaydet (3 eksik)');
    for (const x of ['Görev adı zorunlu.', 'Plan başlangıcını seçin.', 'Plan bitişini seçin.']) expect(screen.getByText(x)).toBeTruthy();
    doldur(); yaz(/^Plan bitiş/, '2027-01-03'); bas('Kaydet (1 eksik)');
    expect(screen.getByText('Plan bitişi başlangıçtan önce olamaz.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    yaz(/^Plan bitiş/, '2027-01-08'); bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]).toMatchObject({ yol: '/projeler/1/gorevler' });
    expect(yazmalar[0]!.govde).toEqual({ ...BOS_PLAN, ad: 'ORN Görev', planBaslangic: '2027-01-04', planBitis: '2027-01-08' });
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
  });

  it('düzenleme bütün alanları kayıttaki gibi gönderir; listeden düşmüş kişi kalır', async () => {
    ac(GOREV);
    expect(screen.getByLabelText<HTMLSelectElement>(/^Yapan/).selectedOptions[0]?.textContent).toBe('Örnek Ayrılan');
    expect(within(bolme()).getByText('ORN hazırlık · kanıt zorunlu · açıklama var')).toBeTruthy();
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.yol).toBe('/projeler/gorevler/7/guncelle');
    expect(yazmalar[0]!.govde).toEqual({
      ...BOS_PLAN, ad: 'ORN Ölçüm', aciklama: 'ORN not', sorumluKisiId: 99, asama: 'ORN hazırlık', kontrolRolId: 8, yedekKontrolKisiId: 3, kanitZorunlu: true,
      planBaslangic: '2026-12-01', planBitis: '2026-12-05', gercekBaslangic: '2026-12-01', gercekBitis: null, ilerleme: 40, durum: 'suruyor', surum: 4,
    });
  });

  it('boş ya da okunamayan ilerleme durur, eski ilerlemeyi silmez', () => {
    ac(GOREV);
    for (const x of ['', '4a', '12,5', '101', '-1']) {
      yaz(/^İlerleme/, x); bas('Kaydet (1 eksik)');
      expect(screen.getByText('0 ile 100 arasında tam sayı yazın.'), x).toBeTruthy();
    }
    expect(yazmalar).toEqual([]);
  });

  it('adımı olan görevde ilerleme kilitlidir ve kaydı durdurmaz', async () => {
    ac({ ...GOREV, adimToplam: 4, adimYapilan: 1, ilerleme: 25 });
    expect(kutu(/^İlerleme/).disabled).toBe(true);
    expect(screen.getByText('Görevin adımlarından hesaplanır.')).toBeTruthy();
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ ilerleme: 25 });
  });

  it('"Bitti" gerçek tarihleri birlikte ister, %100 gider; geri çevrilince yazılan ilerleme döner', async () => {
    ac({ ...GOREV, gercekBaslangic: null });
    yaz(/^İlerleme/, '4a'); yaz(/^Durum/, 'bitti');
    expect(kutu(/^İlerleme/).value).toBe('100');
    bas('Kaydet (2 eksik)');
    expect(screen.getByText('Biten görevin gerçek bitiş tarihi zorunlu.')).toBeTruthy();
    expect(screen.getByText('Biten görevin gerçek başlangıç tarihi zorunlu.')).toBeTruthy();
    yaz(/^Durum/, 'suruyor');
    expect(kutu(/^İlerleme/).value).toBe('4a');
    yaz(/^Durum/, 'bitti'); yaz(/^Gerçek başlangıç/, '2026-12-04'); yaz(/^Gerçek bitiş/, '2026-12-03'); bas('Kaydet (1 eksik)');
    expect(screen.getByText('Gerçek bitiş başlangıçtan önce olamaz.')).toBeTruthy();
    yaz(/^Gerçek bitiş/, '2026-12-04'); bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ ilerleme: 100, durum: 'bitti', gercekBaslangic: '2026-12-04', gercekBitis: '2026-12-04' });
  });

  it('kontroldeki görevde kontrol eden ve yedek kilitlidir; "Kontrolde" yalnız o görevde seçenektir', () => {
    const secenekler = () => Array.from((kutu(/^Durum/) as unknown as HTMLSelectElement).options, (o) => o.value);
    ac({ ...GOREV, durum: 'kontrolde' });
    expect([kutu(/^Kontrol eden/).disabled, kutu(/^Yedek kontrol eden/).disabled]).toEqual([true, true]);
    expect(secenekler()).toContain('kontrolde');
    cleanup();
    ac(GOREV);
    expect([kutu(/^Kontrol eden/).disabled, kutu(/^Yedek kontrol eden/).disabled]).toEqual([false, false]);
    expect(secenekler()).not.toContain('kontrolde');
  });

  it('kontrol eden boşalınca yedek gitmez, yeniden seçilince geri gelir', async () => {
    ac(GOREV);
    await screen.findAllByRole('option', { name: 'Rol: Kalite' });
    yaz(/^Kontrol eden/, '');
    expect(screen.queryByLabelText(/^Yedek/)).toBeNull();
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ kontrolRolId: null, yedekKontrolKisiId: null });
    cleanup(); ac(GOREV);
    await screen.findAllByRole('option', { name: 'Rol: Kalite' });
    yaz(/^Kontrol eden/, ''); yaz(/^Kontrol eden/, 'r:8');
    expect(kutu(/^Yedek/).value).toBe('k:3');
  });

  it('adsız "Başka aşama" fazsız kaydedilmez', () => {
    ac(null); doldur();
    yaz(/^Faz/, '__baska'); bas('Kaydet (1 eksik)');
    expect(screen.getByText('Aşama adını yazın.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
  });

  it('sunucunun reddi kendi kutusunda yazar, kapalı bölmeyi açar', async () => {
    let alan = 'oncekiGorevId';
    ac(GOREV, { cevap: () => [400, { kod: 'GECERSIZ', mesaj: `ORN ret ${alan}`, alan }] });
    bas('Kaydet');
    await waitFor(() => { expect(bolme().open).toBe(true); });
    expect(kutu(/^Önceki görev/).getAttribute('aria-invalid')).toBe('true');
    for (const [a, etiket] of [['kontrolKisiId', /^Kontrol eden/], ['durum', /^Durum/], ['sorumluKisiId', /^Yapan/], ['yedekKontrolRolId', /^Yedek/]] as const) {
      alan = a; bas('Kaydet');
      expect(await screen.findByText(`ORN ret ${a}`)).toBeTruthy();
      expect(kutu(etiket).getAttribute('aria-invalid'), a).toBe('true');
    }
  });

  it('APQP satırından dolu gelir, bağ gider; faza verilen görevde bağ gitmez', async () => {
    ac(null, { apqp: { teslimat: 'olcum-plani', ad: 'ORN Ölçüm planı', faz: 3, hedef: '2027-02-01' } });
    bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    yaz(/^Plan başlangıç/, '2027-01-04'); bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    const asama = String(yazmalar[0]!.govde['asama']);
    expect(asama).toMatch(/^Faz 3 · /);
    expect(yazmalar[0]!.govde).toEqual({ ...BOS_PLAN, ad: 'ORN Ölçüm planı', asama, planBaslangic: '2027-01-04', planBitis: '2027-02-01', kanitZorunlu: true, apqpTeslimat: 'olcum-plani' });
    cleanup();
    ac(null, { apqp: { teslimat: null, ad: '', faz: 1, hedef: '' } });
    doldur(); bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ asama: expect.stringMatching(/^Faz 1 · /) as string, kanitZorunlu: false });
    expect(yazmalar[0]!.govde).not.toHaveProperty('apqpTeslimat');
  });

  it('cevabı kaybolan görev değiştirilip basılınca ikinci görev açmaz, nedeni yazar', async () => {
    let ilk: string | null = null;
    ac(null, { cevap: (y) => { ilk ??= y.kimlik; return y.govde['ad'] === 'ORN B' && y.kimlik === ilk ? YAZILMIS : [503, { kod: 'SUNUCU', mesaj: 'Yok' }]; } });
    doldur('ORN A'); bas('Kaydet');
    expect(await screen.findByText(/^Cevap gelmedi; görev yazılmış olabilir/, undefined, { timeout: 20_000 })).toBeTruthy();
    yaz(/^Görev adı/, 'ORN B');
    for (let i = 0; i < 2; i += 1) { bas('Kaydet'); expect(await screen.findByText(/yeni görev açılmadı\. Formu kapatın/)).toBeTruthy(); }
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
  });

  // Reddedilen istek sunucuda saklanmaz; aynı kimlik düzeltilmiş görevi de yazar.
  it('reddedilen görev düzeltilince gider', async () => {
    ac(null, { cevap: (y) => (y.govde['ad'] === 'ORN A' ? [400, { kod: 'GECERSIZ', mesaj: 'ORN ret', alan: 'ad' }] : [200, YONETIM]) });
    doldur('ORN A'); bas('Kaydet');
    expect(await screen.findByText('ORN ret')).toBeTruthy();
    yaz(/^Görev adı/, 'ORN B'); bas('Kaydet');
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(yazmalar.map((y) => y.govde['ad'])).toEqual(['ORN A', 'ORN B']);
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
  });

  it('başkası değiştirdiyse yazılan kalır, "Kaydı yenile" yeni kaydı getirir', async () => {
    const { yenilenir } = ac(GOREV, { cevap: () => [409, { kod: 'CAKISMA', mesaj: 'Görev bu arada değişti.', ayrinti: { neden: 'eski-surum' } }] });
    yaz(/^Görev adı/, 'ORN Benim');
    yenilenir({ ...GOREV, ad: 'ORN Başkası', surum: 5 });
    expect(kutu(/^Görev adı/).value).toBe('ORN Benim');
    bas('Kaydet');
    const yenile = await screen.findByRole('button', { name: 'Kaydı yenile' });
    expect(yazmalar[0]!.govde).toMatchObject({ surum: 4 });
    fireEvent.click(yenile);
    expect(kutu(/^Görev adı/).value).toBe('ORN Başkası');
  });

  it('kişi listesi alınamazsa neden görünür, seçili kişi kalır ve kayıt gider', async () => {
    ac(GOREV, { listeler: false });
    expect((await screen.findAllByText('Yok', { selector: ':not(option)' })).length).toBeGreaterThan(0);
    bas('Kaydet');
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ sorumluKisiId: 99, kontrolRolId: 8 });
  });

  it('takvim, kanıt ve kişi seçimi de yazılmış sayılır; ay değiştirmek sayılmaz', async () => {
    ac(GOREV);
    await screen.findAllByRole('option', { name: 'Rol: Kalite' });
    bas('Sonraki ay'); bas('Vazgeç');
    expect(kapat).toHaveBeenCalledTimes(1);
    for (const degistir of [() => { bas('8 Aralık 2026'); }, () => { fireEvent.click(kutu(/^Bitirmek için kanıt/)); }, () => { yaz(/^Yapan/, 'k:3'); }]) {
      cleanup(); ac(GOREV);
      await screen.findAllByRole('option', { name: 'Rol: Kalite' });
      degistir(); bas('Vazgeç');
      expect(screen.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).toBeTruthy();
      expect(kapat).not.toHaveBeenCalled();
    }
  });

  it('aynı anda iki basış tek görev açar', async () => {
    ac(null); doldur();
    const k = screen.getByRole('button', { name: 'Kaydet' });
    fireEvent.click(k); fireEvent.click(k);
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(yazmalar).toHaveLength(1);
  });
});
