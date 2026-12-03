import { describe, expect, it } from 'vitest';
import { basliktanAlan, bosTaslak, govdeye, hatalar, kopyala, sayiCoz, sonrakiNo, tsvCoz, yapistir } from './on-rota-madde.ts';

let n = 0;
const anahtar = () => { n += 1; return `t${String(n)}`; };
const satir = (maddeNo: number, ek: Partial<ReturnType<typeof bosTaslak>> = {}) => ({ ...bosTaslak(anahtar(), maddeNo), aciklama: `ORN- madde ${String(maddeNo)}`, ...ek });

describe('eBOM madde listesi (4187 a)', () => {
  it('sayı: Türkçe virgül, binlik nokta, virgülsüz nokta ondalık; boş null; harf NaN', () => {
    expect(sayiCoz('12,5')).toBe(12.5);
    expect(sayiCoz('1.234,5')).toBe(1234.5);
    expect(sayiCoz('12.5')).toBe(12.5);
    expect(sayiCoz(' ')).toBeNull();
    expect(sayiCoz('iki')).toBeNaN();
  });

  it('hücre hataları: boş açıklama, sayı olmayan adet, sıfır adet, kritiklik 0 ve 100, eksi ayar, tekrar eden madde no', () => {
    const l = [
      satir(1, { aciklama: ' ' }), satir(2, { adet: 'iki' }), satir(3, { adet: '0' }), satir(4, { kritiklik: '0' }), satir(5, { kritiklik: '100' }),
      satir(6, { ayarDk: '-1' }), satir(7), satir(7), satir(8, { adet: '2,5', kritiklik: '99', ayarDk: '0' }),
    ];
    const h = hatalar(l);
    expect(h.get(l[0]!.anahtar)).toEqual({ aciklama: 'Açıklama boş olamaz.' });
    expect(h.get(l[1]!.anahtar)).toEqual({ adet: 'Adet sayı olmalı.' });
    expect(h.get(l[2]!.anahtar)).toEqual({ adet: 'Adet sıfırdan büyük olmalı.' });
    expect(h.get(l[3]!.anahtar)?.kritiklik).toBe('Kritiklik 1-99 arası tam sayı olmalı.');
    expect(h.get(l[4]!.anahtar)?.kritiklik).toBe('Kritiklik 1-99 arası tam sayı olmalı.');
    expect(h.get(l[5]!.anahtar)).toEqual({ ayarDk: 'Ayar (dk) eksi olamaz.' });
    expect(h.get(l[6]!.anahtar)).toEqual({ maddeNo: 'Madde 7 tekrar ediyor.' });
    expect(h.get(l[7]!.anahtar)).toEqual({ maddeNo: 'Madde 7 tekrar ediyor.' });
    expect(h.has(l[8]!.anahtar)).toBe(false);
  });

  it('gövde: boş hücre null, sayı virgülden, metin kırpılır', () => {
    expect(govdeye(satir(3, { tur: '  Malzeme ', adet: '2,5', ayarDk: '45', kritiklik: '1' }))).toEqual({
      maddeNo: 3, kritiklik: 1, tur: 'Malzeme', aciklama: 'ORN- madde 3', islemTuru: null, islem: null, adet: 2.5, stokOlculeri: null, operasyon: null,
      ayarDk: 45, islemDk: null, notlar: null, tezgah: null, standart: null, talimat: null,
    });
  });

  it('sıradaki no ve kopyala: kopyalar sona, sıradaki numaralarla; hücreleri aynı', () => {
    const l = [satir(1), satir(5, { islem: 'Freze' }), satir(3)];
    expect(sonrakiNo(l)).toBe(6);
    const k = kopyala(l, [l[1]!, l[2]!], anahtar);
    expect(k.map((t) => [t.maddeNo, t.aciklama])).toEqual([['1', 'ORN- madde 1'], ['5', 'ORN- madde 5'], ['3', 'ORN- madde 3'], ['6', 'ORN- madde 5'], ['7', 'ORN- madde 3']]);
    expect(k[3]!.islem).toBe('Freze');
    expect(new Set(k.map((t) => t.anahtar)).size).toBe(5);
  });

  it('Excel panosu: sekme, tırnaklı çok satırlı hücre, ikilenmiş tırnak, boş satır atlanır', () => {
    expect(tsvCoz('a\tb\r\n"çok\nsatır"\t"x ""y"""\n\n')).toEqual([['a', 'b'], ['çok\nsatır', 'x "y"']]);
  });

  it('başlık adları: Excel tablosundaki uzun adlar da tanınır', () => {
    expect(['KRİTİKLİK', 'TÜR', 'MADDE', 'AÇIKLAMA', 'İŞLEM TÜR', 'İŞLEM', 'ADET', 'STOK ÖLÇÜLERİ', 'OPERASYON', 'TAHMİNİ AYAR SÜRESİ(DK) ',
      'TAHMİNİ İŞLEM SÜRESİ/ADET', 'NOTLAR', 'TEZGAH', 'STANDART', 'TALİMAT'].map(basliktanAlan)).toEqual([
      'kritiklik', 'tur', 'maddeNo', 'aciklama', 'islemTuru', 'islem', 'adet', 'stokOlculeri', 'operasyon', 'ayarDk', 'islemDk', 'notlar', 'tezgah', 'standart', 'talimat']);
    expect(basliktanAlan('ORN-Gövde')).toBeNull();
  });

  it('yapıştır: başlıklı tablo adla eşlenir (sıra farklı olabilir); boş madde no sıradakini alır', () => {
    const y = yapistir('AÇIKLAMA\tMADDE\tADET\nORN- pah kırılacak\t\t1\nORN- kaplama\t9\t2', [satir(4)], anahtar);
    expect(y.baslikli).toBe(true);
    expect(y.satirlar.map((t) => [t.maddeNo, t.aciklama, t.adet])).toEqual([['5', 'ORN- pah kırılacak', '1'], ['9', 'ORN- kaplama', '2']]);
  });

  it('yapıştır: başlıksız tablo ızgaranın sırasıyla (Kritiklik, Tür, Madde, Açıklama, ...)', () => {
    const y = yapistir('1\tMalzeme\t2\tORN- ham malzeme\tÜretim\tFreze', [], anahtar);
    expect(y.baslikli).toBe(false);
    expect(y.satirlar[0]).toMatchObject({ kritiklik: '1', tur: 'Malzeme', maddeNo: '2', aciklama: 'ORN- ham malzeme', islemTuru: 'Üretim', islem: 'Freze' });
  });

  it('yapıştır: tek hücresi sütun adına benzeyen veri satırı başlık sayılmaz (en az iki ad gerekir)', () => {
    const y = yapistir('1\tOperasyon\t3\tORN- dış operasyon notu', [], anahtar);
    expect(y.baslikli).toBe(false);
    expect(y.satirlar.map((t) => [t.maddeNo, t.tur])).toEqual([['3', 'Operasyon']]);
  });
});
