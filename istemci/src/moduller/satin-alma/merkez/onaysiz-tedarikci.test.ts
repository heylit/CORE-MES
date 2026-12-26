import { describe, expect, it } from 'vitest';
import { TD_DURUMLARI } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { onaysizMetni, siparisIzni, siparisUyarisi } from './onaysiz-tedarikci.ts';

describe('4921 onaylı olmayan tedarikçi (sunucu kuralının aynası)', () => {
  it('durumun sipariş izni: Onaylı ve Kapsam dışı serbest; Aday, Onay bekliyor, Şartlı onaylı ve değerlendirmesiz gerekçeli; kalanı yasak', () => {
    const ile = (izin: string) => TD_DURUMLARI.filter((d) => siparisIzni(d) === izin);
    expect(ile('serbest')).toEqual(['onayli', 'kapsam_disi']);
    expect(ile('gerekce')).toEqual(['aday', 'onay_bekliyor', 'sartli_onayli']);
    expect(ile('yasak')).toEqual(['uygun_degil', 'askida', 'listeden_cikarildi']);
    expect([siparisIzni(null), siparisIzni(undefined)]).toEqual(['gerekce', 'bilinmiyor']);
    expect(siparisUyarisi('onayli')).toBeNull();
  });
  it('dışa aktarılan hücre durum, gerekçe, yazan ve zamanı taşır; gerekçe gizliyse yalnız durum ve yazan', () => {
    const zaman = new Date(2026, 11, 24, 9, 5).toISOString();
    expect(onaysizMetni({ durum: null, gerekce: 'ORN tek kaynak', kisiAdi: 'ORN Alıcı', zaman })).toBe('Değerlendirme yok: ORN tek kaynak (ORN Alıcı, 24.12.2026 09:05)');
    expect(onaysizMetni({ durum: 'aday', gerekce: null, kisiAdi: null, zaman })).toBe('Aday (Bilinmeyen kişi, 24.12.2026 09:05)');
  });
});
