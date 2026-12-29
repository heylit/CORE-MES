import { describe, expect, it } from 'vitest';
import { BILINMEYEN_EKRAN } from '#paylasilan/ekran-yollari.ts';
import type { SorunAyrintisi } from '#paylasilan/sozlesme/sorun.ts';
import { durumAciklamasi, duzeltmeKodu, gidisatEtiketi, kisiMetni, sorunMetni } from './sorun-yorumu.ts';

const AN = '2026-03-04T07:00:00.000Z';
const sorun = (ek: Partial<SorunAyrintisi> = {}): SorunAyrintisi => ({
  id: 1, tur: 'ekran', neden: 'bos-deger', baslik: 'b', sayfa: '/siparisler/:id', uc: null, durum: 'yeni', surumSorusu: false, kez: 3, kisiSayisi: 2,
  ilkAn: AN, ilkSurum: null, sonAn: AN, sonSurum: null, gunler: Array.from({ length: 14 }, () => 0),
  not: null, duzeltmeAn: null, duzeltmeCommit: null, izlenenGun: 0, yokEsik: null, kullanim: null, eylemler: [], ornekler: [], surum: 1, ...ek,
});

describe('sorun metinleri', () => {
  it('tanınan neden cümleye girer; tanınmayan hatada neden yazılmaz, tanınmadığı söylenir', () => {
    expect(sorunMetni(sorun()).ne).toBe('Satış siparişleri ekranı, beklediği bir bilgi boş geldiği için hata verdi.');
    expect(sorunMetni(sorun({ tur: 'sunucu', sayfa: null, uc: 'GET /siparisler' })).ne).toBe('Sunucu bu isteğe, beklediği bir bilgi boş geldiği için hata döndü.');
    expect(sorunMetni(sorun({ neden: 'beklenmeyen' })).ne).toBe('Satış siparişleri ekranı beklenmeyen bir hata verdi. Nedeni tanınmadı; hata metni aşağıda.');
    expect(sorunMetni(sorun({ sayfa: BILINMEYEN_EKRAN })).ne).toMatch(/^Bilinmeyen bir ekran, /);
    // Sunucunun sonradan ekleyeceği neden kodu da uydurma metin almaz.
    expect(sorunMetni(sorun({ neden: 'yeni-bir-kod' })).ne).toContain('Nedeni tanınmadı');
  });

  it('takılmada uç bilinmiyorsa suçlu gösterilmez', () => {
    expect(sorunMetni(sorun({ tur: 'takilma', neden: 'takilma', sayfa: null })).ne).toContain('bilinmiyor');
    expect(sorunMetni(sorun({ tur: 'takilma', neden: 'takilma', sayfa: null, uc: 'POST /plan' })).ne).toContain('yalnız bu istek');
  });

  it('kişi sayısı: 50 üstü "50+", kişiye bağlı değilse sıfır yazılmaz', () => {
    expect(kisiMetni({ kisiSayisi: 50 })).toBe('50 kişi');
    expect(kisiMetni({ kisiSayisi: 51 })).toBe('50+ kişi');
    expect(kisiMetni({ kisiSayisi: 0 })).toBeNull();
    expect(sorunMetni(sorun({ kisiSayisi: 0 })).etki).toBe('Hangi kişilerin etkilendiği bilinmiyor.');
  });

  it('7 gün görülmeyen sorun kendiliğinden çözülmüş sayılmaz: ekranın açılmadığı da olabilir', () => {
    expect(durumAciklamasi(sorun({ durum: 'izleniyor', izlenenGun: 7 }))).toContain('ekranın açılıp açılmadığı bilinmiyor');
    expect(durumAciklamasi(sorun({ durum: 'izleniyor', izlenenGun: 7, kullanim: 0 }))).toBe('7 gündür görülmedi, ama ekran bu sürede hiç açılmadı. Düzeldiği söylenemez.');
    expect(durumAciklamasi(sorun({ durum: 'izleniyor', izlenenGun: 7, kullanim: 40 }))).toBe('7 gündür görülmedi; ekran bu sürede 40 kez açıldı. "Çözüldü" diyebilirsiniz.');
    expect(durumAciklamasi(sorun({ durum: 'izleniyor', izlenenGun: 6 }))).toContain('6 gündür görülmedi. 7 gün görülmezse');
    expect(durumAciklamasi(sorun({ durum: 'kurulum', duzeltmeCommit: 'abcdef1234' }))).toContain('(abcdef1)');
    expect(durumAciklamasi(sorun({ durum: 'yok', yokEsik: 20 }))).toContain('20 kez');
  });

  it('düzeltmenin kodu: boş geçerli, biçimsiz kod açıklamayla döner', () => {
    expect(duzeltmeKodu('  ')).toEqual({ commit: null });
    expect(duzeltmeKodu(' ABCDEF1 ')).toEqual({ commit: 'abcdef1' });
    expect(duzeltmeKodu('düzelttim')).toHaveProperty('hata');
  });

  it('gidişat ekran okuyucuya toplamı ve bugünü söyler', () => {
    expect(gidisatEtiketi([0, 2, 3])).toBe('Son 3 günde 5 kez, bugün 3 kez');
  });
});
