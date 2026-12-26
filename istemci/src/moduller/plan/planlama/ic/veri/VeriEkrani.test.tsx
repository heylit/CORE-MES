import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../../test-ortak.tsx';
import { PLANLAMA_ANAHTARI } from '../../veri.ts';
import { altEkranAdresi, eskiEkranAdresi } from '../../gorunumler.ts';
import { CALISMA_DEGERI } from './test-veri.tsx';

// Plan verisinin ekrana bağlanışı (5121): Ayarlar ve raporlar'ın yerleridir (`/plan/ayarlar?yer=`). Eski Veri sayfasının ve Motor'un eski iç
// ekranlarının adresleri yeni yerine yönlenir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KAYIT = [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json' as const, deger: CALISMA_DEGERI, surum: 4 }];
const veri = () => document.querySelector('[data-parca="veri"]');

async function veriyeGir(k: Kullanici, adres: string) {
  sunucuKur(k, KAYIT);
  ac(adres);
  await waitFor(() => { expect(veri()).not.toBeNull(); }, { timeout: 10000 });
}

describe('Plan verisi', () => {
  it('adres: bölümün yeri Ayarlar ve raporlar\'dadır; Siparişler bölümü satış siparişlerine, kalkan ekranlar Motor\'a gider', () => {
    expect(altEkranAdresi({ ekran: 'veri', bolum: 'kisitlar' })).toBe('/plan/ayarlar?yer=katalog');
    expect(altEkranAdresi({ ekran: 'veri', bolum: null })).toBe('/plan/siparisler?liste=hepsi');
    expect(altEkranAdresi({ ekran: 'tahta', bolum: 'x' })).toBe('/plan/plan');
    expect(eskiEkranAdresi(new URLSearchParams('ekran=veri&bolum=denetim'))).toBe('/plan/ayarlar?yer=denetim');
    expect(eskiEkranAdresi(new URLSearchParams('ekran=gecmis'))).toBe('/plan/ayarlar?yer=defter');
    expect(eskiEkranAdresi(new URLSearchParams('ekran=gecmis&bolum=iz'))).toBe('/plan/ayarlar?yer=iz');
    expect(eskiEkranAdresi(new URLSearchParams('ekran=bugun'))).toBe('/plan/plan');
    expect(eskiEkranAdresi(new URLSearchParams('ekran=yok&bolum=denetim'))).toBeNull();
    expect(eskiEkranAdresi(new URLSearchParams(''))).toBeNull();
  });

  it('eski Veri ve Motor adresleri aynı bölüme gelir; denetimin Düzelt düğmesi ilgili yeri açar', async () => {
    for (const a of ['/plan/ayarlar?yer=denetim', '/plan/veri?bolum=denetim', '/plan?ekran=veri&bolum=denetim']) {
      await veriyeGir(YONETICI, a);
      expect(veri()?.getAttribute('data-bolum'), a).toBe('denetim');
      expect(document.querySelector('[data-gorunum]')?.getAttribute('data-gorunum')).toBe('ayarlar');
      if (a.startsWith('/plan/ayarlar')) { fireEvent.click(screen.getAllByRole('button', { name: 'Düzelt' })[1]!); await waitFor(() => { expect(veri()?.getAttribute('data-bolum')).toBe('ayar'); }); }
      cleanup(); vi.unstubAllGlobals();
    }
  }, 30000);

  it('maliyet görmeyen kişide yalnız maliyet sütunları düşer', async () => {
    await veriyeGir(YONETICI, '/plan/ayarlar?yer=tezgahlar');
    expect(await screen.findByRole('columnheader', { name: /TL\/sa/ })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    await veriyeGir(MALIYETSIZ, '/plan/ayarlar?yer=tezgahlar');
    expect(screen.getAllByRole('columnheader').length).toBeGreaterThan(2);
    expect(screen.queryByRole('columnheader', { name: /TL\/sa/ })).toBeNull();
  }, 30000);
});
