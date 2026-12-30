import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { maddeGorunurMu, type IkinciMenuTanimi } from '#paylasilan/sayfa-tanimi.ts';
import { TUM_IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import type { HaftalikHedef, HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { HaftalikRapor } from './HaftalikRapor.tsx';

// 4318: haftalık rapor sayfası. Veriler uydurmadır.
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const BOS: HaftalikRaporCevabi = {
  hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06', suruyor: false, hedef: null, oncekiOzet: null, onceki: '2026-W48', sonraki: null,
  ozet: { tamamlanan: 0, zamaninda: null, terminiYok: 0, saglam: null, hurda: { hurda: 0, sayilan: 0, oran: null }, bitenAdim: 0, geciken: null, nedensiz: null },
  tamamlananlar: [], gecikenGruplari: [], gecikenler: [], gelecek: [], istasyonlar: [],
};
type Hucre = HaftalikHedef['kaynaklar'][number]['gunler'][number];
const h = (hedef: number | null, yapilan = 0, hedefsiz = 0, neden: string | null = null): Hucre => ({ hedef, yapilan, hedefsiz, neden });
const GUNLER = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const PLANSIZ = h(null, 0, 0, 'Planda iş yok');
const M1 = [h(40, 38), h(40, 50), h(null, 0, 12, 'Planda iş yok'), h(null, 0, 0, 'Çevrim süresi yok'), h(20, -4), PLANSIZ, PLANSIZ];
const HEDEF: HaftalikHedef = {
  ilkKayit: '2026-11-30', hedef: 90, yapilan: 84, hedefsiz: 12, devreden: 10,
  gunler: M1.map((c, i) => ({ ...c, tarih: GUNLER[i] ?? '', hal: c.hedef === null ? 'plansiz' : 'kayit' })),
  kaynaklar: [
    { tur: 'makine', id: 1, kod: 'ORN-M1', ad: 'ORN-Torna', istasyon: 'ORN-İst', makineler: [], hedef: 90, yapilan: 84, hedefsiz: 12, devreden: 10, gunler: M1 },
    { tur: 'kisi', id: 7, kod: 'ORN-7', ad: 'ORN Kişi', istasyon: null, makineler: ['ORN-M1'], hedef: null, yapilan: 0, hedefsiz: 5, devreden: 0, gunler: [h(null, 0, 5, 'Planda iş yok'), ...Array.from({ length: 6 }, () => PLANSIZ)] },
  ],
  eksikler: [{ isEmriId: 3, emirId: 9, emirNo: 'ORN-UE-9', parca: 'ORN-Parça', opNo: 20, opAd: 'Freze', kaynak: 'ORN-M1', hedef: 30, yapilan: 8 }],
};
function kur(cevap: (yol: string) => HaftalikRaporCevabi, adres = '/uretim-emirleri/haftalik-rapor') {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => { const yol = a.replace('/api', ''); yollar.push(yol); return json(cevap(yol)); }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><HaftalikRapor /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yollar;
}
const kartin = (baslik: string): HTMLElement => { const k = screen.getByText(baslik).closest<HTMLElement>('.tc-sayi-govde'); if (k === null) throw new Error(`${baslik} kartı yok`); return k; };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('haftalık rapor (4318)', () => {
  it('boş hafta: bölümler boş metinle, sonraki hafta kapalı; önceki hafta adresle istenir', async () => {
    const yollar = kur((yol) => (yol.includes('W48') ? { ...BOS, hafta: '2026-W48', baslangic: '2026-11-23', bitis: '2026-11-29', onceki: '2026-W47', sonraki: '2026-W49' } : BOS));
    expect((await screen.findAllByText('Bu hafta tamamlanan emir yok.')).length).toBe(2);
    expect(screen.getAllByText('Gecikme verisi yok.').length, 'gecikme sayısı null iken "yok" denmez').toBe(2);
    expect(screen.getAllByText('Gelecek hafta termini olan açık emir yok.').length).toBe(2);
    expect((screen.getByRole('button', { name: 'Sonraki hafta' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    expect(await screen.findByText('2026-W48')).toBeTruthy();
    expect(yollar).toContain('/uretim-emirleri/haftalik-rapor?hafta=2026-W48');
  });

  it('dolu hafta: zamanında yüzdesi, geç biten emir sapma rozeti, termin sonrası plan uyarısı', async () => {
    kur(() => ({
      ...BOS,
      ozet: { ...BOS.ozet, tamamlanan: 2, zamaninda: 0.5, saglam: 90, hurda: { hurda: 3, sayilan: 15, oran: 0.2 }, bitenAdim: 7, geciken: 3, nedensiz: 1 },
      tamamlananlar: [{ emirId: 1, emirNo: 'ORN-UE-1', parca: 'ORN-Parça', adet: 100, saglam: 90, hurda: 10, termin: '2026-12-01', bitis: '2026-12-03', sapma: 2 }],
      gelecek: [{ emirId: 2, emirNo: 'ORN-UE-2', parca: 'ORN-Parça 2', termin: '2026-12-10', kalanAdim: 3, planBitis: '2026-12-12', risk: true }],
    }));
    expect(await screen.findByText('%50')).toBeTruthy();
    // 4924: oran biten emirlerden (90 sağlam, 10 hurda) değil, o hafta sayılandan.
    expect(within(kartin('Hurda oranı')).getByText('%20')).toBeTruthy();
    expect(kartin('Hurda oranı').textContent).toContain('3 hurda / 15 sayılan, fason dahil');
    expect(screen.getByRole('link', { name: 'ORN-UE-1, 2 gün geç' }).textContent).toBe('+2');
    expect(screen.getAllByText('+2 gün').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12.12.2026 · termin sonrası/).length).toBeGreaterThan(0);
    // 4924: uyarı kapalı ayrıntı tablosunu açmadan, karttaki emirde de görünür.
    expect(screen.getByText('1 emir · 1 emrin planı termin sonrası')).toBeTruthy();
    expect(within(screen.getByRole('link', { name: /ORN-UE-2.*3 adım kaldı/ })).getByText('Plan 12.12.2026')).toBeTruthy();
    expect(screen.getByText(/1 işin nedeni girilmedi/)).toBeTruthy();
  });

  it('5657: bitişi bilinmeyen emirde neden yazar, termin uyarısı kalır; partisi geç emirde tarih geç sayılmaz', async () => {
    const e = { parca: null, termin: '2026-12-10', kalanAdim: 1 };
    kur(() => ({ ...BOS, gelecek: [
      { ...e, emirId: 2, emirNo: 'ORN-UE-2', planBitis: null, planEksikAdim: 1, risk: true }, { ...e, emirId: 3, emirNo: 'ORN-UE-3', planBitis: null, planEksikAdim: 2, risk: false },
      { ...e, emirId: 4, emirNo: 'ORN-UE-4', planBitis: '2026-12-09', planEksikAdim: 0, risk: true },
    ] }));
    expect((await screen.findAllByText('1 adım planda değil · termin sonrası')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('2 adım planda değil').length).toBeGreaterThan(0);
    expect(screen.getAllByText('09.12.2026 · partisi termin sonrası').length).toBeGreaterThan(0);
    for (const no of [2, 4]) expect(within(screen.getByRole('link', { name: new RegExp(`ORN-UE-${String(no)}.*kaldı`) })).getByText('Planı termin sonrası')).toBeTruthy();
  });

  it('4924 hurda oranı: geçen haftayla fark aynı hesaptan; sayım yoksa boş, geçen hafta satırı yok', async () => {
    const once = { hafta: '2026-W48', tamamlanan: 3, zamaninda: null, saglam: 99, hurda: { hurda: 1, sayilan: 10, oran: 0.1 }, geciken: null, hedef: null, yapilan: null };
    kur((yol) => ({ ...BOS, hafta: yol.includes('W48') ? '2026-W48' : '2026-W49', oncekiOzet: once, ozet: { ...BOS.ozet, hurda: yol.includes('W48') ? BOS.ozet.hurda : { hurda: 1, sayilan: 8, oran: 0.125 } } }));
    await screen.findByText('%12,5');
    expect(kartin('Hurda oranı').textContent).toContain('1 hurda / 8 sayılan, fason dahil, geçen hafta %10 (+2,5\u00a0puan)');
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    await vi.waitFor(() => { expect(kartin('Hurda oranı').textContent).toContain('—'); });
    expect(kartin('Hurda oranı').textContent).not.toMatch(/sayılan|geçen hafta|%\d|Düzeltme/);
  });

  it('4924 hurda oranı: geçmiş haftanın düzeltmesi adedi eksiye düşürdüyse nedeni yazar', async () => {
    kur(() => ({ ...BOS, ozet: { ...BOS.ozet, hurda: { hurda: -3, sayilan: 5, oran: null } } }));
    expect(await screen.findByText('Düzeltme nedeniyle hesaplanamadı')).toBeTruthy();
    expect(kartin('Hurda oranı').textContent).toContain('—');
  });

  it('gecikenler: grup rozeti, kayda bağlantı, bugünkü gecikme günü, nedeni girilmemiş iş; sıfır gecikmede "yok" metni', async () => {
    kur((yol) => (yol.includes('W48')
      ? { ...BOS, hafta: '2026-W48', ozet: { ...BOS.ozet, geciken: 0, nedensiz: 0 } }
      : {
        ...BOS,
        ozet: { ...BOS.ozet, geciken: 2, nedensiz: 1 },
        gecikenGruplari: [{ ad: 'Kalibrasyon', sayi: 2 }],
        gecikenler: [
          { kaynakAdi: 'Kalibrasyon vadesi', no: 'ORN-K1', baslik: 'ORN-Cihaz', yol: '/kalibrasyon', gecikmeGun: 4, neden: 'Kalite' },
          { kaynakAdi: 'Kalibrasyon vadesi', no: 'ORN-K2', baslik: 'ORN-Cihaz 2', yol: '/bildirim-merkezi/acik-takipler', gecikmeGun: null, neden: null },
        ],
      }));
    expect(await screen.findByText('Kalibrasyon 2')).toBeTruthy();
    expect(screen.getByText('Gecikme (bugün)')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'ORN-K1' }).map((a) => a.getAttribute('href'))).toEqual(['/kalibrasyon', '/kalibrasyon']);
    expect(screen.getAllByText('4 iş günü').length).toBe(2);
    expect(screen.getByText('Girilmedi')).toBeTruthy();
    expect(screen.getByText(/gecikme günü bugünkü değerdir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    expect((await screen.findAllByText('Gecikmede iş yok.')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/gecikme günü bugünkü değerdir/), 'gün yokken açıklama yok').toBeNull();
  });

  it('üretim hedefi: hafta oranı ve gün gün hücreler; hedefi olmayan gün çizgi ve neden, %0 ya da %100 değil; eksiye düşen gün çizimi bozmaz', async () => {
    kur(() => ({ ...BOS, hedef: HEDEF, oncekiOzet: { hafta: '2026-W48', tamamlanan: 3, zamaninda: null, saglam: null, hurda: BOS.ozet.hurda, geciken: null, hedef: 100, yapilan: 75 } }));
    const karne = await screen.findByRole('region', { name: 'Haftanın üretim hedefi' });
    expect(within(karne).getByText('%93')).toBeTruthy();
    expect(within(karne).getByText('Geçen hafta %75')).toBeTruthy();
    expect(within(karne).getByText('Hedefi olmayan işlerde 12 adet, orana girmez')).toBeTruthy();
    expect(within(karne).getByText('Ertesi güne kalan 10 adet bir kez sayıldı')).toBeTruthy();
    expect([...karne.querySelectorAll('.tc-hr-gun-oran')].map((x) => x.textContent)).toEqual(['%95', '%125', '—', '—', '%-20', '—', '—']);
    for (const r of document.querySelectorAll('.tc-haftalik rect')) expect(`${r.getAttribute('width') ?? ''} ${r.getAttribute('height') ?? ''}`, 'geri alınan sayım çizimi bozmaz').not.toContain('-');
    const satir = screen.getByRole('row', { name: /ORN-M1/ });
    expect([...satir.querySelectorAll('.tc-hr-hucre-yazi b')].map((x) => x.textContent)).toEqual(['%95', '%125', '—', '—', '%-20', '—', '—']);
    expect(within(satir).getByText('12 ad.')).toBeTruthy();
    expect(screen.getByText(/Çevrim süresi yok: ORN-M1/)).toBeTruthy();
    expect(screen.getByText('22 eksik')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kişiler/ }));
    const kisi = screen.getByRole('row', { name: /ORN Kişi/ });
    expect(kisi.querySelector('.tc-hr-toplam')?.textContent).toBe('—Hedef yok');
    expect(screen.getByText(/Kişi satırına atandığı makinelerin işleri de girer/)).toBeTruthy();
  });

  it('hedefli haftada kaydı olmayan gün sayılır; önceki hafta, eksik ve devreden yokken satırları da yok; hedefi 0 olan gün "Hedef 0" yazar', async () => {
    const m = [h(40, 40), h(null, 0, 0, 'Kayıt yok'), h(0), ...Array.from({ length: 4 }, () => PLANSIZ)];
    const hedef: HaftalikHedef = {
      ...HEDEF, hedef: 40, yapilan: 40, hedefsiz: 0, devreden: 0, eksikler: [],
      gunler: m.map((c, i) => ({ ...c, tarih: GUNLER[i] ?? '', hal: i === 1 ? 'kayit-yok' : c.hedef === null ? 'plansiz' : 'kayit' })),
      kaynaklar: [{ tur: 'makine', id: 1, kod: 'ORN-M1', ad: 'ORN-Torna', istasyon: null, makineler: [], hedef: 40, yapilan: 40, hedefsiz: 0, devreden: 0, gunler: m }],
    };
    const once = { hafta: '2026-W48', tamamlanan: 3, zamaninda: null, saglam: 0, hurda: { hurda: 1, sayilan: 10, oran: 0.1 }, geciken: null, hedef: null, yapilan: null };
    const ozet = { ...BOS.ozet, tamamlanan: 3, saglam: 0 };
    kur((yol) => ({ ...BOS, ozet, hedef, oncekiOzet: yol.includes('W48') ? null : once }));
    const olc = async (): Promise<void> => {
      const karne = await screen.findByRole('region', { name: 'Haftanın üretim hedefi' });
      expect(karne.querySelector('.tc-hr-ozet-sayi')?.textContent).toBe('%100');
      expect(within(karne).getByText('1 günün hedef kaydı yok, orana girmez')).toBeTruthy();
      expect(within(karne).queryByText(/Geçen hafta/), 'önceki hafta için oran uydurulmaz').toBeNull();
      expect(within(karne).queryByText(/Ertesi güne kalan|Hedefi olmayan işlerde/)).toBeNull();
      expect(karne.querySelector('.tc-hr-ozet-cumle')?.textContent).toBe('40 yapıldı, hedef 40');
    };
    await olc();
    expect(screen.getByText('geçen hafta 3 (aynı)')).toBeTruthy();
    expect(document.body.textContent, 'sağlam ve hurda 0 iken hurda oranı yok').not.toContain('NaN');
    const satir = screen.getByRole('row', { name: /ORN-M1/ });
    expect([...satir.querySelectorAll('.tc-hr-okunan')].map((x) => x.textContent).slice(0, 2)).toEqual(['Kayıt yok', 'Hedef 0']);
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    await vi.waitFor(() => { expect(screen.queryByText(/geçen hafta 3/)).toBeNull(); });
    await olc();
  });

  it('kaydı olmayan hafta: oran yerine ne zamandan beri kaydedildiği, yapılan adet görünür', async () => {
    const gunler = GUNLER.map((tarih, i) => ({ ...h(null, 0, i === 0 ? 30 : i === 1 ? -5 : 0, 'Kayıt yok'), tarih, hal: 'kayit-yok' as const }));
    kur(() => ({ ...BOS, hedef: { ...HEDEF, ilkKayit: '2026-12-21', hedef: null, yapilan: 0, hedefsiz: 25, devreden: 0, gunler, kaynaklar: [], eksikler: [] } }));
    const karne = await screen.findByRole('region', { name: 'Haftanın üretim hedefi' });
    expect(within(karne).getByText('Bu haftanın hedefi yok')).toBeTruthy();
    expect(within(karne).getByText(/gününden beri kaydediliyor/)).toBeTruthy();
    expect(karne.querySelector('.tc-hr-ozet-cumle')?.textContent).toBe('25 operasyon adedi yapıldı');
    expect(karne.textContent).not.toContain('%');
  });

  it('hedefi okuyamayana bölüm gelmez, rapor yine açılır; süren hafta işaretli', async () => {
    kur(() => ({ ...BOS, hafta: '2026-W50', suruyor: true }));
    expect(await screen.findByText('Sürüyor')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Haftanın üretim hedefi' })).toBeNull();
    expect(screen.queryByText('Hedefin en çok altında kalan işler')).toBeNull();
    expect(screen.getByText('Biten emirler termine göre')).toBeTruthy();
  });

  it('yazdırma: ayrıntı tabloları açılır ve açık renge geçilir, sonra eski hâline döner', async () => {
    document.documentElement.dataset['theme'] = 'dark';
    kur(() => BOS);
    const ozet = await screen.findByText('Ayrıntı tabloları');
    const bolum = ozet.closest('details')!;
    expect(bolum.open).toBe(false);
    fireEvent(window, new Event('beforeprint'));
    expect([bolum.open, document.documentElement.dataset['theme']]).toEqual([true, 'light']);
    fireEvent(window, new Event('afterprint'));
    expect([bolum.open, document.documentElement.dataset['theme']]).toEqual([false, 'dark']);
    delete document.documentElement.dataset['theme'];
  });

  it('ikinci menü maddesi yalnız yönetici ya da planlamaya görünür', () => {
    const madde = (TUM_IKINCI_MENULER as readonly IkinciMenuTanimi[]).flatMap((m) => m.gruplar.flatMap((g) => g.maddeler)).find((m) => m.yol === '/uretim-emirleri/haftalik-rapor');
    expect(madde).toBeTruthy();
    expect(maddeGorunurMu(madde!, ['arkon.yonetici'])).toBe(true);
    expect(maddeGorunurMu(madde!, ['uretim-emirleri.plana-al'])).toBe(true);
    expect(maddeGorunurMu(madde!, ['sayfa.uretim-emirleri'])).toBe(false);
  });
});
