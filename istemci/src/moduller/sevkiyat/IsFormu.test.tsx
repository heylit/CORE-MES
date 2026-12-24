import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Arac, Bekleyen, Is, Nokta, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { bekleyenTaslagi, IsFormu, sabitAracUyarisi } from './IsFormu.tsx';
import { GUN_PLANI } from './test-verisi.ts';

const ARAC: Arac = {
  id: 7, ad: 'Deneme Kamyonet', tur: 'kamyonet', plaka: null, kapasiteKilogram: '1500.00', kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00',
  kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null, aktif: true, surum: 1,
};
const taslak = (agirlikKilogram: string, paletSayisi: string, sabitAracId = '7') => ({ sabitAracId, agirlikKilogram, paletSayisi });

describe('sabitAracUyarisi (sabit aracın kapasitesini aşan yük formda uyarılır)', () => {
  it('sığan yükte ve sabit araç yokken uyarı yok', () => {
    expect(sabitAracUyarisi(taslak('1500', '4'), [ARAC])).toBeUndefined();
    expect(sabitAracUyarisi(taslak('3000', '6', ''), [ARAC])).toBeUndefined();
  });
  it('4935: boş ağırlık ve palet "sığıyor" demek değildir; bilinen kısım aşıyorsa yine uyarır', () => {
    expect(sabitAracUyarisi(taslak('', ''), [ARAC])).toBeUndefined();
    expect(sabitAracUyarisi(taslak('', '6'), [ARAC])).toContain('(4 palet)');
  });
  it('kg ya da palet aşınca aşılan sınırı yazar', () => {
    expect(sabitAracUyarisi(taslak('3000', '1'), [ARAC])).toBe('Deneme Kamyonet kapasitesini aşıyor (1.500 kg); bu araçla dağıtılamaz, iş havuzda kalır.');
    expect(sabitAracUyarisi(taslak('3000', '6'), [ARAC])).toBe('Deneme Kamyonet kapasitesini aşıyor (1.500 kg, 4 palet); bu araçla dağıtılamaz, iş havuzda kalır.');
  });
});

describe('İşe çevir ilk hâli (3925)', () => {
  const b: Bekleyen = {
    id: 8, kaynak: 'siparis', yon: 'gidis', uretimEmriId: null, emirNo: null, talepId: null, talepNo: null, malzemeNo: 5, malzemeAd: 'Deneme hizmet',
    firmaId: 9, firmaAd: 'Örnek Firma B', noktaId: null, adet: '30.0000', birim: 'kg', istenenTarih: null, hazirZamani: '2026-10-08T09:00:00+03:00', aciklama: null,
  };
  const nokta = (id: number, k: Partial<Nokta> = {}): Nokta => ({
    id, ad: `Örnek nokta ${String(id)}`, tur: 'musteri', enlem: 39.9, boylam: 32.7, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: 9, surum: 1, ...k,
  }) as Nokta;

  it('kaydın noktası boşsa firmaya sonradan açılan aktif nokta seçili gelir; pasif ve fabrika seçilmez; açıklama birimle yazılır', () => {
    expect(bekleyenTaslagi(b, '2026-10-08', [nokta(4, { aktif: false }), nokta(1, { tur: 'fabrika' }), nokta(6)]).birakisNoktasiId).toBe('6');
    expect(bekleyenTaslagi(b, '2026-10-08', [nokta(6, { firmaId: 10 })]).birakisNoktasiId).toBe('');
    expect(bekleyenTaslagi({ ...b, noktaId: 3 }, '2026-10-08', [nokta(6)]).birakisNoktasiId).toBe('3');
    expect(bekleyenTaslagi(b, '2026-10-08', []).aciklama).toBe('Deneme hizmet · 30 kg');
  });
});

describe('4819: iş formu onaylanmış fazla sevki gösterir', () => {
  afterEach(cleanup);
  const ac = (kalemler: TumIsSatiri[]) => render(
    <QueryClientProvider client={new QueryClient()}><BildirimSaglayici>
      <IsFormu is={GUN_PLANI.isler[0] as Is} kalemler={kalemler} tarih="2026-10-08" noktalar={[]} araclar={[]} kapat={() => undefined} />
    </BildirimSaglayici></QueryClientProvider>);
  const kalem = (fazlaOnaylari?: TumIsSatiri['fazlaOnaylari']) => ({ birim: 'kg', ...(fazlaOnaylari ? { fazlaOnaylari } : {}) }) as TumIsSatiri;

  it('adet, sipariş, onaylayan ve zaman; onay yoksa satır yok', () => {
    ac([kalem(), kalem([{ fazla: '3.0000', siparisAdedi: '10.0000', kisiAd: 'Deneme Onaylayan', zaman: '2026-12-23T07:05:00Z' }])]);
    expect(screen.getByText(/Fazla sevk onayı/).textContent).toBe('Fazla sevk onayı: 3 kg (sipariş 10) · Deneme Onaylayan · 23.12.2026 10:05');
    cleanup();
    ac([kalem()]);
    expect(screen.queryByText(/Fazla sevk onayı/)).toBeNull();
  });
});
