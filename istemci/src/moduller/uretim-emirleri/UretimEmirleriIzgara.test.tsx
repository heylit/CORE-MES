import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { BitenEmirlerCevabi, Emir, EmirlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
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
} satisfies Emir;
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
    expect(basliklar).toEqual(['Emir no', 'Malzeme no', 'Malzeme adı', 'Durum', 'Emir adedi', 'Sağlam', 'Hurda', 'Şu an', 'İstasyon', 'SmartES', 'Açan', 'Açılma', 'Üretim başlangıcı', 'Üretim bitişi']);
    const satir = screen.getByText('UE-2').closest('tr')!;
    const h = (b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect([h('Malzeme no'), h('Malzeme adı'), h('Emir adedi'), h('Sağlam'), h('Hurda'), h('Açan')]).toEqual(['ORN-100', 'ORN mil', '10', '4', '1', 'ORN Planlamaci']);
    expect(h('Üretim başlangıcı')).toBe(new Date(KASIM.baslama).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
    expect(h('Üretim bitişi')).toBe('—');
    // İptal edilmiş emir yoksa İptal sütunu çizilmez.
    expect(basliklar).not.toContain('İptal');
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

  it('sütun süzgeci bütün listeye uyar; kapatınca süzgeç düşer', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const dugme = screen.getByRole('button', { name: 'Süzgeç satırı' });
    fireEvent.click(dugme);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme no süzgeci' }), { target: { value: 'orn-1' } });
    expect(emirSirasi()).toEqual(['UE-2']);
    expect(screen.getByRole('status').textContent).toBe('1 / 2 açık emir');
    fireEvent.click(dugme);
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
