import { describe, expect, it } from 'vitest';
import type { Ayrinti, MetrikDakikasi } from '#paylasilan/sozlesme/saglik.ts';
import { bakimSatirlari } from './bakim.ts';
import { hizHukmu, saglikKararlari } from './saglik-ozeti.ts';
import { isSirasi } from './TeknikAyrintilar.tsx';

const GB = 1024 ** 3;
const T = '2026-12-20T00:30:00.000Z';
const ayrinti = (y: Partial<Ayrinti> = {}): Ayrinti => ({
  veritabaniGecikmeMs: 5, sonGoc: null, commit: null, calismaSuresiSn: 7500, ortam: 'test', isler: [], uyarilar: [], ...y,
});
const dakika = (p95Ms: number | null) => ({ istek: { p95Ms } }) as MetrikDakikasi;
const satir = (a: Ayrinti, anahtar: string) => bakimSatirlari(a).find((x) => x.anahtar === anahtar);
const yedek = (ileti: string): Ayrinti => ayrinti({ uyarilar: [{ tur: 'yedek', ileti }] });

describe('sağlık hükümleri (2231, 5110)', () => {
  it('hız: sınırın altı "Hızlı", üstü "Yavaş"; ölçü yok ile okunamadı ayrı yazılır, ikisi de iyi sayılmaz', () => {
    expect(hizHukmu(dakika(120))).toMatchObject({ ton: 'tamam', hukum: 'Hızlı' });
    expect(hizHukmu(dakika(1500))).toMatchObject({ ton: 'uyari', hukum: 'Yavaş' });
    expect(hizHukmu(null)).toMatchObject({ ton: 'pasif', hukum: 'Ölçü yok' });
    expect(hizHukmu(undefined)).toMatchObject({ ton: 'pasif', hukum: 'Bilinmiyor' });
  });

  it('gece yedeği: kapalı "Alınmıyor", eski "Eskidi", okunamayan "Bilinmiyor" (K9); son yedek yalnız başarılı turdan', () => {
    const gece = (sonSonuc: 'tamam' | 'hata') => [{ ad: 'ayarlar-gece-yedegi', sonBaslama: T, sonBitis: T, sonSonuc, sonHata: null, sonNeden: null }];
    expect(satir(ayrinti({ isler: gece('tamam') }), 'yedek')).toMatchObject({ ton: 'tamam', durum: 'Alınıyor', son: T, okunamadi: false });
    expect(satir(ayrinti({ isler: gece('hata') }), 'yedek')?.son).toBeNull();
    expect(satir(yedek('Yedek kapalı: yedek klasörü seçilmemiş ya da erişilemiyor.'), 'yedek')).toMatchObject({ ton: 'hata', durum: 'Alınmıyor' });
    expect(satir(yedek('Son yedek 30 saat önce alındı.'), 'yedek')).toMatchObject({ ton: 'hata', durum: 'Eskidi' });
    expect(satir(yedek('Yedek durumu okunamadı.'), 'yedek')).toMatchObject({ ton: 'pasif', durum: 'Bilinmiyor', okunamadi: true });
    expect(satir(yedek('Yedek kapalı: Veritabanı sunucusunun sürümü okunamadı; sürüm denetlenemediği için yedek alınmadı.'), 'yedek')).toMatchObject({ ton: 'hata', durum: 'Alınmıyor' });
  });

  it('dış kopya, arşiv ve geri dönme uyarısı kendi satırına düşer; gece yedeği "Alınmıyor" olmaz', () => {
    for (const [ileti, anahtar, baslik] of [
      ['Son şifreli dış kopya 12 gün önce alındı; diski değiştirip yeni kopya alın.', 'dis-kopya', 'Şifreli dış kopya alınmalı'],
      ['WAL arşivinin şifreli dış kopyası hiç alınmamış (npm run yedek -- dis-kopya).', 'dis-kopya', 'Şifreli dış kopya alınmalı'],
      ['WAL arşivi 90 dakikadır yazılmadı.', 'arsiv', 'Gün içi koruma çalışmıyor'],
      ['Son geri yükleme denemesi 40 gün önce yapıldı.', 'deneme', 'Yedekten geri dönme denenmeli'],
    ] as const) {
      const a = yedek(ileti);
      expect(bakimSatirlari(a).filter((x) => x.ayrinti === ileti).map((x) => x.anahtar), ileti).toEqual([anahtar]);
      expect(satir(a, 'yedek')?.ton, ileti).toBe('tamam');
      expect(satir(a, anahtar)?.yap, ileti).toBeTruthy();
      expect(saglikKararlari(a)[0], ileti).toMatchObject({ baslik, ton: 'uyari' });
    }
  });

  it('okunamayan disk "Bilinmiyor"dur; az yerde ne yapılacağı yazar', () => {
    const a = ayrinti({ veritabaniDiski: { bosBayt: 2 * GB, toplamBayt: 100 * GB, az: true }, uyarilar: [{ tur: 'disk', ileti: 'Veritabanı diskinde 2,0 GB boş yer kaldı.' }] });
    expect(satir(a, 'vt-disk')).toMatchObject({ ton: 'uyari', durum: 'Yer azaldı', ayrinti: '2 GB boş / 100 GB' });
    expect(satir(a, 'vt-disk')?.yap).toContain('eski dosyaları');
    expect(satir(a, 'yedek-disk')).toMatchObject({ ton: 'pasif', okunamadi: true });
  });

  it('otomatik işler: hatalı iş sayılır; bağlantısı kapalı bekleyen iş sorun değildir', () => {
    const is = (ad: string, sonSonuc: 'hata' | 'bekliyor') => ({ ad, sonBaslama: null, sonBitis: null, sonSonuc, sonHata: null, sonNeden: null });
    expect(satir(ayrinti({ isler: [is('x', 'hata'), is('z', 'bekliyor')] }), 'isler')).toMatchObject({ ton: 'hata', durum: '1 iş hata verdi' });
    expect(satir(ayrinti({ isler: [is('z', 'bekliyor')] }), 'isler')).toMatchObject({ ton: 'tamam', durum: 'Sorunsuz' });
  });

  it('yedek PostgreSQL sürümü uyuşmadığı için duruyorsa karar sürümü söyler', () => {
    const ileti = 'Yedek kapalı: pg_dump ana sürümü 16, veritabanı sunucusu 18: uyuşmuyor, yedek alınmadı.';
    expect(saglikKararlari(yedek(ileti))[0]).toMatchObject({ ton: 'hata', baslik: 'Yedek aracı veritabanıyla uyuşmuyor', ne: ileti });
  });

  it('karar: sunucunun iletisi "ne oldu" olarak kalır, iş kod adı okunur ada döner; geri yükleme ayrı karardır', () => {
    const a = ayrinti({
      isler: [{ ad: 'saglik-metrik', sonBaslama: null, sonBitis: null, sonSonuc: 'hata', sonHata: 'x', sonNeden: null }],
      uyarilar: [
        { tur: 'is', ileti: 'saglik-metrik işi son turda hata verdi (x).' },
        { tur: 'yedek', ileti: 'Yedek hiç geri yüklenerek denenmemiş (npm run geri-yukle-deneme).' },
      ],
    });
    const [is, deneme] = saglikKararlari(a);
    expect(is?.ne).toBe('"Sistem ölçümleri" işi son turda hata verdi (x).');
    expect(deneme).toMatchObject({ baslik: 'Yedekten geri dönme denenmeli', ton: 'uyari' });
  });

  it('iş listesi: bakılması gereken üstte', () => {
    const is = (ad: string, sonSonuc: Ayrinti['isler'][number]['sonSonuc']) => ({ ad, sonBaslama: null, sonBitis: null, sonSonuc, sonHata: null, sonNeden: null });
    expect(isSirasi([is('a', 'tamam'), is('b', null), is('c', 'hata'), is('d', 'bekliyor')]).map((i) => i.ad)).toEqual(['c', 'd', 'b', 'a']);
  });
});
