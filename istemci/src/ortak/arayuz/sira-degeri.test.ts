import { describe, expect, it } from 'vitest';
import { paraBirimi, sutunaGoreSirala, sutunOkuyucu } from './sira-degeri.ts';

const dizi = (l: readonly (string | number | null)[], yon: 'artan' | 'azalan' = 'artan') => sutunaGoreSirala(l, (x) => x, yon);

describe('4814 sütun değerine göre sıralama', () => {
  it('biçimli sayı büyüklüğüne göre dizilir: 9, 10\'dan önce; binlik nokta ve ondalık virgül okunur', () => {
    expect(dizi(['10', '9', '100'])).toEqual(['9', '10', '100']);
    expect(dizi(['1.250,5', '980', '51.000', '7,25'])).toEqual(['7,25', '980', '1.250,5', '51.000']);
    expect(dizi(['1250.5', '980.25', '7.125'])).toEqual(['7.125', '980.25', '1250.5']);
    expect(dizi(['₺1.250', '₺90', '-₺5'])).toEqual(['-₺5', '₺90', '₺1.250']);
    expect(dizi(['-%2', '%1', '-%12'])).toEqual(['-%12', '-%2', '%1']);
    expect(dizi(['1,25 Mn ₺', '900 B ₺', '750 ₺'])).toEqual(['750 ₺', '900 B ₺', '1,25 Mn ₺']);
    expect(dizi(['%100', '%9', '%12,5'], 'azalan')).toEqual(['%100', '%12,5', '%9']);
  });

  it('birimli miktar sayısına, süre dakikaya çevrilerek dizilir', () => {
    expect(dizi(['12 adet', '3 adet', '1.200 adet'])).toEqual(['3 adet', '12 adet', '1.200 adet']);
    expect(dizi(['2 gün', '44 dk', '3 sa', '1 sa 20 dk'])).toEqual(['44 dk', '1 sa 20 dk', '3 sa', '2 gün']);
  });

  it('birim ya da para karışıksa önce birim, sonra sayı; simge ile kısaltma aynı paradır', () => {
    expect(dizi(['90 TL', '50 USD', '₺100', '$7'])).toEqual(['90 TL', '₺100', '$7', '50 USD']);
    expect(dizi(['12 kg', '3 adet', '2 kg', '40 adet'])).toEqual(['3 adet', '40 adet', '2 kg', '12 kg']);
    expect(dizi(['12 kg', '3 adet', '2 kg', '40 adet'], 'azalan')).toEqual(['12 kg', '2 kg', '40 adet', '3 adet']);
    expect(dizi(['16A', '3B', '3A'])).toEqual(['3A', '3B', '16A']);
    expect([paraBirimi('1.250,00 USD'), paraBirimi('₺90'), paraBirimi('12 adet'), paraBirimi('90 TL · 50 USD')]).toEqual(['usd', 'tl', null, null]);
  });

  it('birkaç bilgi taşıyan hücre baştaki değere göre dizilir', () => {
    expect(dizi(['1.200 kg · 2 palet', '900 kg · 4 palet', '3.500 kg'])).toEqual(['900 kg · 4 palet', '1.200 kg · 2 palet', '3.500 kg']);
    expect(dizi(['12.500 TL (3 kalem)', '980 TL (12 kalem)'])).toEqual(['980 TL (12 kalem)', '12.500 TL (3 kalem)']);
    expect(dizi(['10 / 12', '9 / 40'])).toEqual(['9 / 40', '10 / 12']);
    expect(dizi(['02.01.2027 · 3 gün kaldı', '15.12.2026 · geçti', '15.12.2026 · 09:30'])).toEqual(['15.12.2026 · geçti', '15.12.2026 · 09:30', '02.01.2027 · 3 gün kaldı']);
  });

  it('tarih zamana göre dizilir; yılsız zaman yılbaşını doğru geçer', () => {
    expect(dizi(['15.12.2026', '02.01.2027', '30.11.2026'])).toEqual(['30.11.2026', '15.12.2026', '02.01.2027']);
    expect(dizi(['15.12.2026 14:05', '15.12.2026 09:30'])).toEqual(['15.12.2026 09:30', '15.12.2026 14:05']);
    expect(dizi(['2026-12-15T10:00:00+03:00', '2026-12-15T08:00:00Z', '2026-12-14'])).toEqual(['2026-12-14', '2026-12-15T10:00:00+03:00', '2026-12-15T08:00:00Z']);
    expect(dizi(['3 Şub 2027', '23 Ara 2026 14:30', '9 Aralık 2026'])).toEqual(['9 Aralık 2026', '23 Ara 2026 14:30', '3 Şub 2027']);
    expect(dizi(['Şubat 2027', 'Aralık 2026', 'Ocak 2027'])).toEqual(['Aralık 2026', 'Ocak 2027', 'Şubat 2027']);
    expect(dizi(['01.2027', '12.2026', '02.2027'])).toEqual(['12.2026', '01.2027', '02.2027']);
    const oku = sutunOkuyucu(['28.12 10:00', '02.01 09:00'], Date.UTC(2026, 11, 30));
    expect(oku('02.01 09:00')?.deger).toBeGreaterThan(Number(oku('28.12 10:00')?.deger));
    expect(oku('2 Oca')?.deger).toBeGreaterThan(Number(oku('31 Ara')?.deger));
  });

  it('tarayıcının yılsız biçimi ("23/12 12:00", "23/12") zamana göre dizilir; "3/10" ilerleme kalır', () => {
    const anlar = [Date.UTC(2026, 8, 30, 12), Date.UTC(2026, 10, 28, 12), Date.UTC(2026, 11, 1, 12), Date.UTC(2026, 11, 23, 12), Date.UTC(2027, 0, 2, 12)];
    const saat = { hour: '2-digit', minute: '2-digit' } as const;
    for (const ek of [saat, { ...saat, second: '2-digit' }, {}] as const) {
      const bicim = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', timeZone: 'UTC', ...ek });
      const metinler = anlar.map((t) => bicim.format(t));
      const oku = sutunOkuyucu(metinler, Date.UTC(2026, 11, 24));
      const degerler = metinler.map((m) => Number(oku(m)?.deger));
      expect(degerler, metinler.join(' ')).toEqual([...degerler].sort((a, b) => a - b));
      expect(new Set(degerler).size).toBe(anlar.length);
    }
    expect(dizi(['10/10', '3/10', '7/10'])).toEqual(['3/10', '7/10', '10/10']);
  });

  it('metin Türkçe harf sırasıyla; kod içindeki sayı sayı gibi; büyük küçük harf ayrı küme olmaz', () => {
    expect(dizi(['şube', 'Zemin', 'ığdır', 'çelik', 'cam', 'izmir', 'Sac'])).toEqual(['cam', 'çelik', 'ığdır', 'izmir', 'Sac', 'şube', 'Zemin']);
    expect(dizi(['UE-10', 'UE-9', 'UE-100'])).toEqual(['UE-9', 'UE-10', 'UE-100']);
    expect(dizi(['Ø50×3000 mm', 'Ø8×100 mm'])).toEqual(['Ø8×100 mm', 'Ø50×3000 mm']);
  });

  it('boş değer ve çizgi iki yönde de sonda; aynı sütunda sayı metinden önce', () => {
    expect(dizi(['—', '10', null, '9', ''])).toEqual(['9', '10', '—', null, '']);
    expect(dizi(['—', '10', null, '9', ''], 'azalan')).toEqual(['10', '9', '—', null, '']);
    expect(dizi(['ölçülmedi', '10', '9'])).toEqual(['9', '10', 'ölçülmedi']);
  });

  it('uzun rakam dizisi yuvarlanmaz', () => {
    expect(dizi(['12345678901234567892', '12345678901234567891'])).toEqual(['12345678901234567891', '12345678901234567892']);
  });
});
