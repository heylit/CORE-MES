import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { BitenEmirlerCevabi, Emir, EmirlerCevabi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4070: üretim emirleri listesi Malzeme kataloğu gibi ızgaradır; her değer kendi sütunundadır, sıralama ve sütun süzgeci bütün listeye uyar.
const TEMEL = {
  parcaAd: 'ORN mil', adet: 10, istasyon: { id: 3, ad: 'ORN Tezgah 1' }, acan: { id: 7, ad: 'ORN Planlamaci' },
  baslama: null, bitis: null, iptal: null, saglamAdet: null,
} as const;
// Açılma metni sıraya uymaz: "1 Kas" metinde "5 Eki"den önce gelir, zamanda sonradır.
const EKIM = { ...TEMEL, id: 1, emirNo: 'UE-1', parcaNo: 'ORN-200', durum: 'planli', acilma: '2026-10-05T08:00:00+00:00' } satisfies Emir;
const KASIM = {
  ...TEMEL, id: 2, emirNo: 'UE-2', parcaNo: 'ORN-100', durum: 'basladi', acilma: '2026-11-01T08:00:00+00:00', baslama: '2026-11-02T06:30:00+00:00',
  canli: { calisma: 'calisiyor', saglam: 4, hurda: 1, durusNedeni: null, durusBaslangic: null },
  planBaslangic: '2026-11-02T05:00:00+00:00', planBitis: '2026-11-04T14:00:00+00:00', termin: '2026-11-10', hataliAdet: 2,
} satisfies IzlemeEmri;
const BITMIS = {
  ...TEMEL, id: 3, emirNo: 'UE-3', parcaNo: 'ORN-300', durum: 'bitti', acilma: '2026-09-01T08:00:00+00:00',
  baslama: '2026-09-02T06:00:00+00:00', bitis: '2026-09-03T15:00:00+00:00', saglamAdet: 9,
} satisfies Emir;

const ekran = [{ yol: '/uretim-emirleri', ekran: UretimEmirleri }];
const emirSirasi = () => within(screen.getByRole('table', { name: 'Üretim emirleri' })).getAllByRole('row').slice(1)
  .map((r) => r.querySelector('td[data-baslik="Emir no"]')?.textContent).filter(Boolean);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); });

describe('4070 Üretim emirleri ızgarası', () => {
  it('her değer kendi sütunundadır: malzeme no, adı, adetler, açan, açılma ve gerçekleşen üretim zamanları', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    const basliklar = within(tablo).getAllByRole('columnheader').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(basliklar).toEqual(['Emir no', 'Malzeme no', 'Malzeme adı', 'Durum', 'Termin', 'Planlanan başlangıç', 'Planlanan bitiş', 'Emir adedi', 'Sağlam', 'Hurda', 'Hatalı', 'Şu an', 'İstasyon', 'SmartES', 'Açan', 'Açılma', 'Üretim başlangıcı', 'Üretim bitişi']);
    const satir = screen.getByText('UE-2').closest('tr')!;
    const h = (b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect([h('Malzeme no'), h('Malzeme adı'), h('Emir adedi'), h('Sağlam'), h('Hurda'), h('Açan')]).toEqual(['ORN-100', 'ORN mil', '10', '4', '1', 'ORN Planlamaci']);
    expect(h('Üretim başlangıcı')).toBe(new Date(KASIM.baslama).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
    expect(h('Üretim bitişi')).toBe('—');
    // 4081: termin gündür (saat dilimine çevrilmez); planlanan zamanlar ve hatalı adet sunucudan, yoksa çizgi.
    const zaman = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    expect([h('Termin'), h('Hatalı'), h('Planlanan başlangıç'), h('Planlanan bitiş')]).toEqual(['10.11.2026', '2', zaman(KASIM.planBaslangic), zaman(KASIM.planBitis)]);
    const ekim = screen.getByText('UE-1').closest('tr')!;
    expect(['Termin', 'Hatalı', 'Planlanan başlangıç'].map((b) => ekim.querySelector(`td[data-baslik="${b}"]`)?.textContent)).toEqual(['—', '—', '—']);
    // İptal edilmiş ya da kapanışı tamamlanmış emir yoksa o sütunlar çizilmez.
    expect(basliklar).not.toContain('İptal');
    expect(basliklar).not.toContain('Kapanış');
  });

  it('4081: kapanışı tamamlanmış emir varsa Kapanış sütunu çizilir', async () => {
    const KAPANAN = { ...BITMIS, kapanis: '2026-09-04T10:00:00+00:00' } satisfies IzlemeEmri;
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [KAPANAN], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    });
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await screen.findByText('UE-3');
    expect(screen.getByText('UE-3').closest('tr')!.querySelector('td[data-baslik="Kapanış"]')?.textContent)
      .toBe(new Date(KAPANAN.kapanis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
  });

  it('tarih sütunu zamana göre sıralanır, ekrandaki metne göre değil; ikinci basış ters çevirir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [KASIM, EKIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    const acilma = within(tablo).getByRole('columnheader', { name: 'Açılma' });
    fireEvent.click(acilma.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-1', 'UE-2']);
    fireEvent.click(acilma.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-2', 'UE-1']);
  });

  it('4081: termin ve planlanan başlangıç zamana göre sıralanır (metin sırası tersidir)', async () => {
    // Metinde "01.12.2026" "20.11.2026"den, "5 Kas" "20 Eki"den önce gelir; zamanda sonradır.
    const A = { ...EKIM, id: 11, emirNo: 'UE-A', termin: '2026-12-01', planBaslangic: '2026-11-05T08:00:00+00:00' } satisfies IzlemeEmri;
    const B = { ...EKIM, id: 12, emirNo: 'UE-B', termin: '2026-11-20', planBaslangic: '2026-10-20T08:00:00+00:00' } satisfies IzlemeEmri;
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [A, B] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-A');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    for (const ad of ['Termin', 'Planlanan başlangıç']) {
      const baslik = within(tablo).getByRole('columnheader', { name: ad });
      fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
      expect(emirSirasi(), ad).toEqual(['UE-B', 'UE-A']);
      fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
      expect(emirSirasi(), ad).toEqual(['UE-A', 'UE-B']);
    }
  });

  it('4081-2: telefon kartında termin görünür; hurda ve açan kartta yoktur', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-2');
    const satir = screen.getByText('UE-2').closest('tr')!;
    const gizli = (b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.hasAttribute('data-kart-gizli');
    expect(satir.closest('[data-kip]')?.getAttribute('data-kip')).toBe('kart');
    expect([gizli('Termin'), gizli('Emir adedi'), gizli('Hurda'), gizli('Açan')]).toEqual([false, false, true, true]);
    expect(satir.querySelector('td[data-baslik="Termin"]')?.textContent).toBe('10.11.2026');
  });

  it('sütun süzgeci başlık menüsünden bütün listeye uyar; Süzgeci temizle hepsini geri getirir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    // 4133: ayrı "Süzgeç satırı" düğmesi yoktur; süzgeç sütunun 3 nokta menüsündedir.
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    // 4133 B: durum çipleri ve açık emir sayısı tablonun araç çubuğundadır; tablo üstünde ayrı satır kalmaz.
    const arac = document.querySelector('.tc-tablo-arac');
    expect(arac?.contains(screen.getByRole('group', { name: 'Duruma göre süz' }))).toBe(true);
    expect(arac?.contains(screen.getByRole('status'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme no sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme no süzgeci' }), { target: { value: 'orn-1' } });
    expect(emirSirasi()).toEqual(['UE-2']);
    expect(screen.getByRole('status').textContent).toBe('1 / 2 açık emir');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(emirSirasi()).toEqual(['UE-1', 'UE-2']);
  });

  it('Bitenler sunucuda sayfalıdır: sıralama ve süzgeç yoktur, sütunlar aynı düzendedir', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [BITMIS], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    });
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await screen.findByText('UE-3');
    const tablo = screen.getByRole('table', { name: 'Biten üretim emirleri' });
    expect(tablo.querySelectorAll('.tc-tablo-sirala')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    const satir = screen.getByText('UE-3').closest('tr')!;
    expect(satir.querySelector('td[data-baslik="Sağlam"]')?.textContent).toBe('9');
    expect(satir.querySelector('td[data-baslik="Üretim bitişi"]')?.textContent).toBe(new Date(BITMIS.bitis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
    expect(satir.querySelector('td[data-baslik="Şu an"]')).toBeNull();
  });
});
