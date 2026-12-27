import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { IstasyonSecimi, TANIMSIZ_ISTASYON } from './IstasyonSecimi.tsx';
import { Istasyonlar } from './Istasyonlar.tsx';
import { adres, goster, OKUYUCU, POSTLAR, sunucuKur, YONETICI } from './test-ortak.tsx';
import { kodDizisi } from './tesis.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('istasyon seçimi', () => {
  it('istasyonlar iş merkezine göre gruplu gelir; seçim kimliği döner', async () => {
    sunucuKur(OKUYUCU);
    const secilen: (number | null)[] = [];
    goster(<IstasyonSecimi deger={null} degistir={(id) => secilen.push(id)} />);
    const kutu = await screen.findByLabelText('İstasyon');
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(document.querySelector('optgroup')?.getAttribute('label')).toBe('TORNA - Torna Hattı');
    fireEvent.change(kutu, { target: { value: '10' } });
    expect(secilen).toEqual([10]);
  });

  it('işte istasyon tanımsızsa "Tanımsız istasyon" gösterilir', async () => {
    sunucuKur(OKUYUCU);
    goster(<IstasyonSecimi deger={null} degistir={() => undefined} tanimsizGoster />);
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(screen.getByRole('option', { name: TANIMSIZ_ISTASYON })).toBeTruthy();
  });
});

describe('bölüm adresleri (#1109)', () => {
  it('bilinmeyen ya da yinelenen bölüm adresi açılmaz, iletiyle reddedilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    for (const bolum of ['/istasyonlar/olmayan', '/istasyonlar/istasyonlar', '/istasyonlar/constructor', '/istasyonlar/genel']) {
      goster(<Istasyonlar />, bolum);
      expect((await screen.findByRole('alert')).textContent).toBe('İstasyonlarda böyle bir bölüm yok.');
      cleanup();
    }
    expect(cagrilar.filter((c) => c.yol !== '/oturum' && !c.yol.startsWith('/is-merkezleri') && !c.yol.startsWith('/istasyon')
      && !c.yol.startsWith('/makine') && !c.yol.startsWith('/ekip') && !c.yol.startsWith('/kisi') && c.yol !== '/vardiya-takvimi')).toEqual([]);
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('eski ekipler adresi Personel\'in Ekipler sekmesini, kişi kısıtları Personel\'i açar', async () => {
    sunucuKur(YONETICI);
    for (const [eski, yeni, tablo] of [['ekipler', 'personel?sekme=ekipler', 'Ekipler'], ['kisi-kisitlari', 'personel', 'Kişiler']] as const) {
      goster(<Istasyonlar />, `/istasyonlar/${eski}`);
      expect(await screen.findByRole('table', { name: tablo })).toBeTruthy();
      expect(adres()).toBe(`/istasyonlar/${yeni}`);
      cleanup();
    }
  });
});

describe('kod dizisi (#1296)', () => {
  it('kodDizisi son sayıyı basamağını koruyarak artırır; sayısız koda sıra ekler; 24 karakteri aşan ya da geçersiz adet üretmez', () => {
    expect(kodDizisi('cnc-08', 3)).toEqual(['CNC-08', 'CNC-09', 'CNC-10']);
    expect(kodDizisi('TORNA', 2)).toEqual(['TORNA-1', 'TORNA-2']);
    expect(kodDizisi('A'.repeat(23) + '9', 2)).toBeNull();
    expect(kodDizisi('CNC-01', 0)).toBeNull();
    expect(kodDizisi(' ', 2)).toBeNull();
  });
});

describe('vardiyalar bölümü (#1109)', () => {
  const TAKVIM = {
    vardiyalar: [
      { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 1, molalar: [], netDakika: 450 },
      { id: 2, ad: 'Eski Gece', baslangic: '00:00', bitis: '08:00', aktif: false, surum: 1, molalar: [], netDakika: 480 },
    ],
    matris: [],
    gunler: [],
    isMerkezleri: [{ id: 1, kod: 'TORNA', ad: 'Torna Hattı', aktif: true, haftalikDakika: 2250 }],
    kadro: [], kisiVardiyalari: [{ kisiId: 5, vardiyaId: 1 }],
    bugun: '2026-10-13',
  } satisfies TakvimCevabi;

  it('takvim özeti ve Vardiya sayfasına bağlantı; okunamazsa ileti, sıfır uydurulmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.vardiya'] }, { '/vardiya-takvimi': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    const vardiyalar = await screen.findByRole('region', { name: 'Vardiya tanımları' });
    expect(vardiyalar.textContent).toContain('Gündüz 08:00-16:00, net 7,5 sa');
    expect(screen.getByRole('region', { name: 'Haftalık çalışma' }).textContent).toContain('TORNA Torna Hattı: 37,5 sa');
    expect(screen.getByRole('link', { name: 'Vardiya düzenini aç' }).getAttribute('href')).toBe('/vardiya');
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    expect(await screen.findByText('Vardiya bilgisi alınamadı; Vardiya sayfasını görme yetkiniz olmayabilir.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Vardiya düzenini aç' })).toBeNull();
  });
});
