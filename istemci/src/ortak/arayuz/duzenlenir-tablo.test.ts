import { describe, expect, it } from 'vitest';
import { basliktanSutun, belirsizSayi, degisenHucreler, hucreMetni, sayiCoz, secenekEsle, sonrakiKonum, tsvCoz, yapistirmaEsle, type DuzenSutunu } from './duzenlenir-tablo.ts';

const SUTUNLAR: DuzenSutunu[] = [
  { anahtar: 'no', baslik: 'Balon No', kilitli: true },
  { anahtar: 'nominal', baslik: 'Nominal', tur: 'sayi' },
  { anahtar: 'alt', baslik: 'Alt Limit', esAdlar: ['LSL'], tur: 'sayi' },
  { anahtar: 'sinif', baslik: 'Kritiklik Sınıfı', tur: 'secim', secenekler: [{ deger: 'CC', baslik: 'CC Kritik' }, { deger: 'SC', baslik: 'SC Önemli' }] },
  { anahtar: 'alet', baslik: 'Ölçüm Ekipmanı', esAdlar: ['Alet'] },
];

describe('düzenlenir tablo kuralları (4207 dilim 1)', () => {
  it('sayı: Türkçe virgül, binlik nokta, işaret; boş null; harf NaN', () => {
    expect(sayiCoz('12,5')).toBe(12.5);
    expect(sayiCoz('-0,02')).toBe(-0.02);
    expect(sayiCoz('1.234,5')).toBe(1234.5);
    expect(sayiCoz('1.234.567')).toBe(1234567);
    expect(sayiCoz('12.5')).toBe(12.5);
    expect(sayiCoz('0,125')).toBe(0.125);
    expect(sayiCoz('39,85')).toBe(39.85);
    expect(sayiCoz('')).toBeNull();
    expect(sayiCoz('on')).toBeNaN();
  });

  it('sayı: noktadan sonra üç hane (virgülsüz) belirsizdir; virgül her zaman ondalık; onaltılı ve bilimsel sayı değildir', () => {
    for (const x of ['1.234', '1.000', '12.500', '-1.234']) { expect(belirsizSayi(x)).toBe(true); expect(sayiCoz(x)).toBeNaN(); }
    expect(sayiCoz('25,005')).toBe(25.005);
    expect(sayiCoz('12,500')).toBe(12.5);
    expect(sayiCoz('1,234')).toBe(1.234);
    expect(belirsizSayi('0.125')).toBe(false);
    expect(belirsizSayi('0,125')).toBe(false);
    expect(belirsizSayi('1.234,5')).toBe(false);
    expect(sayiCoz('0x10')).toBeNaN();
    expect(sayiCoz('1e3')).toBeNaN();
    expect(sayiCoz('1,2,3')).toBeNaN();
  });

  it('Excel panosu: sekme, CRLF, tırnaklı çok satırlı hücre, boş satır atılır', () => {
    expect(tsvCoz('a\tb\r\n"x\ny"\t"c ""d"""\r\n\t\r\n')).toEqual([['a', 'b'], ['x\ny', 'c "d"']]);
  });

  it('başlıktan sütun: başlık, eş ad, Türkçe harf ve noktalama farkı, ön ek', () => {
    expect(basliktanSutun('ÖLÇÜM EKİPMANI', SUTUNLAR)).toBe('alet');
    expect(basliktanSutun('alet', SUTUNLAR)).toBe('alet');
    expect(basliktanSutun('LSL (mm)', SUTUNLAR)).toBe('alt');
    expect(basliktanSutun('Kritiklik sinifi', SUTUNLAR)).toBe('sinif');
    expect(basliktanSutun('Bilinmeyen', SUTUNLAR)).toBeNull();
  });

  it('yapıştırma: başlıklı satırda adla eşler, tanınmayan sütunu atar', () => {
    const e = yapistirmaEsle('Nominal\tNe\tAlet\n10,5\tx\tKumpas\n', SUTUNLAR);
    expect(e.baslikli).toBe(true);
    expect(e.sutunlar).toEqual(['nominal', 'alet']);
    expect(e.satirlar).toEqual([{ nominal: '10,5', alet: 'Kumpas' }]);
  });

  it('yapıştırma: başlıksızda kilitli olmayan sütun sırası; aynı sütun iki kez tanınırsa başlık sayılmaz', () => {
    const e = yapistirmaEsle('10\t9,9\tCC\n', SUTUNLAR);
    expect(e.baslikli).toBe(false);
    expect(e.satirlar[0]).toEqual({ nominal: '10', alt: '9,9', sinif: 'CC', alet: '' });
    const t = yapistirmaEsle('Alet\tÖlçüm ekipmanı\n1\t2', SUTUNLAR);
    expect(t.baslikli).toBe(false);
    expect(t.tekrarlanan).toEqual(['Ölçüm Ekipmanı']);
    expect(e.tekrarlanan).toEqual([]);
  });

  it('seçenek: kod ya da başlıkla eşler, boş boş kalır, listede olmayan null; hücrede başlık görünür', () => {
    const s = SUTUNLAR[3]!;
    expect(secenekEsle('cc', s.secenekler!)).toBe('CC');
    expect(secenekEsle('SC önemli', s.secenekler!)).toBe('SC');
    expect(secenekEsle(' ', s.secenekler!)).toBe('');
    expect(secenekEsle('KK', s.secenekler!)).toBeNull();
    expect(hucreMetni(s, 'CC')).toBe('CC Kritik');
    expect(hucreMetni(s, 'XX')).toBe('XX');
    expect(hucreMetni(SUTUNLAR[1]!, '5')).toBe('5');
  });

  it('gezinme: Tab kilitliyi atlar ve satır sonunda alt satıra iner; Shift+Tab geri; Enter/yukarı tablo sınırında null', () => {
    expect(sonrakiKonum({ satir: 0, sutun: 1 }, 'sag', 2, SUTUNLAR)).toEqual({ satir: 0, sutun: 2 });
    expect(sonrakiKonum({ satir: 0, sutun: 4 }, 'sag', 2, SUTUNLAR)).toEqual({ satir: 1, sutun: 1 });
    expect(sonrakiKonum({ satir: 1, sutun: 4 }, 'sag', 2, SUTUNLAR)).toBeNull();
    expect(sonrakiKonum({ satir: 1, sutun: 1 }, 'sol', 2, SUTUNLAR)).toEqual({ satir: 0, sutun: 4 });
    expect(sonrakiKonum({ satir: 0, sutun: 1 }, 'sol', 2, SUTUNLAR)).toBeNull();
    expect(sonrakiKonum({ satir: 0, sutun: 3 }, 'alt', 2, SUTUNLAR)).toEqual({ satir: 1, sutun: 3 });
    expect(sonrakiKonum({ satir: 1, sutun: 3 }, 'alt', 2, SUTUNLAR)).toBeNull();
    expect(sonrakiKonum({ satir: 0, sutun: 3 }, 'ust', 2, SUTUNLAR)).toBeNull();
  });

  it('değişen hücreler: yalnız farklı sütunlar; yeni satırın bütün sütunları', () => {
    type S = { k: string; a: string; b: string };
    const sunucu: S[] = [{ k: '1', a: 'x', b: 'y' }];
    const taslak: S[] = [{ k: '1', a: 'x', b: 'z' }, { k: '2', a: '', b: '' }];
    const d = degisenHucreler(taslak, sunucu, (t) => t.k, ['a', 'b'], (t, s) => t[s as 'a' | 'b']);
    expect([...d.get('1')!]).toEqual(['b']);
    expect([...d.get('2')!]).toEqual(['a', 'b']);
  });
});
