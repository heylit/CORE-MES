import { describe, expect, it } from 'vitest';
import { farkMetni } from './gorunum.ts';

describe('farkMetni', () => {
  it('eksik, fazla ve esit sagliam adedi ayri soyler', () => {
    expect(farkMetni(10, 8)).toBe('Emir adedinden 2 eksik');
    expect(farkMetni(10, 13)).toBe('Emir adedinden 3 fazla');
    expect(farkMetni(10, 10)).toBe('Emir adedine eşit');
  });

  it('sifir saglam adet "eksik"tir; bitmemis emirde fark yoktur', () => {
    expect(farkMetni(10, 0)).toBe('Emir adedinden 10 eksik');
    expect(farkMetni(10, null)).toBeNull();
  });
});

import { bitenUrun, durumGosterimi, kayitAdedi, saglamSayisi, seritTonu } from './gorunum.ts';

describe('canlı gösterim', () => {
  const canli = { calisma: 'durakli', saglam: 4, hurda: 1, durusNedeni: null, durusBaslangic: null } as const;

  it('1389 a: başlamış emirde canlı durum ikinci parçadır; canlı yoksa yalnız "Başladı"', () => {
    expect(durumGosterimi({ durum: 'basladi', canli }).etiket).toBe('Başladı · Duraklı');
    expect(durumGosterimi({ durum: 'basladi', canli: null }).etiket).toBe('Başladı');
    expect(durumGosterimi({ durum: 'bitti', canli: { ...canli, calisma: null } }).etiket).toBe('Üretimi bitti');
  });

  it('1082 a: bitmiş emir kapanış sonucu gelmedikçe "Üretimi bitti", iki onaydan sonra "Tamamlandı" ya da "Kapandı (sağlamsız)"', () => {
    expect(durumGosterimi({ durum: 'bitti', canli: null, kapanisSonucu: null }).etiket).toBe('Üretimi bitti');
    expect(durumGosterimi({ durum: 'bitti', canli: null, kapanisSonucu: 'tamamlandi' }).etiket).toBe('Tamamlandı');
    expect(durumGosterimi({ durum: 'bitti', canli: null, kapanisSonucu: 'saglamsiz' }).etiket).toBe('Kapandı (sağlamsız)');
    expect(durumGosterimi({ durum: 'iptal', canli: null, kapanisSonucu: 'tamamlandi' }).etiket).toBe('İptal');
  });

  it('birleşen parti iptal görünmez; birleştiği emri gösterir', () => {
    expect(durumGosterimi({ durum: 'iptal', canli: null, birlestigiEmir: { id: 3, emirNo: 'EM-3' } })).toEqual({ etiket: 'Birleşti: EM-3', ton: 'pasif' });
    expect(durumGosterimi({ durum: 'iptal', canli: null, birlestigiEmir: { id: 3, emirNo: 'EM-3', hurda: 1, ayrilan: null } }).etiket).toBe('Birleşti: EM-3');
    expect(durumGosterimi({ durum: 'iptal', canli: null, birlestigiEmir: null }).etiket).toBe('İptal');
  });

  it('4924: bütün adedi ayrılan kol "Birleşti" değil, kararın adıyla görünür', () => {
    const kol = (ayrilan: 'hurda' | 'red') => durumGosterimi({ durum: 'iptal', canli: null, birlestigiEmir: { id: 3, emirNo: 'EM-3', hurda: 1, ayrilan } });
    expect(kol('hurda')).toEqual({ etiket: 'Hurda', ton: 'hata' });
    expect(kol('red')).toEqual({ etiket: 'Reddedildi', ton: 'hata' });
  });

  it('sağlam sayı: başlamışta sayaç, bitmişte kapanış, planlıda yok', () => {
    expect(saglamSayisi({ durum: 'basladi', canli, saglamAdet: null })).toBe(4);
    expect(saglamSayisi({ durum: 'bitti', canli: null, saglamAdet: 0 })).toBe(0);
    expect(saglamSayisi({ durum: 'planli', canli: null, saglamAdet: null })).toBeNull();
  });

  it('defter adedi: hurda +N, düzeltme işaretli, bitişte sağlam adet', () => {
    expect(kayitAdedi({ olay: 'hurda', adet: 2, saglamAdet: null })).toBe('+2');
    expect(kayitAdedi({ olay: 'duzeltme', adet: -2, saglamAdet: null })).toBe('-2');
    expect(kayitAdedi({ olay: 'bitir', adet: null, saglamAdet: 0 })).toBe(0);
    expect(kayitAdedi({ olay: 'baslat', adet: undefined, saglamAdet: null })).toBeNull();
  });
});

describe('kart şeridi (kart 3676)', () => {
  const canli = { calisma: 'calisiyor', saglam: 4, hurda: 0, durusNedeni: null, durusBaslangic: null } as const;
  it('yeşil yalnız tamam: planlı gri, çalışan mavi; rozet rengi sözlükten değişmez', () => {
    expect(seritTonu({ durum: 'planli', canli: null })).toBe('pasif');
    expect(seritTonu({ durum: 'basladi', canli })).toBe('bilgi');
    expect(seritTonu({ durum: 'basladi', canli: { ...canli, calisma: 'durakli' } })).toBe('uyari');
    expect(seritTonu({ durum: 'bitti', canli: null, kapanisSonucu: 'tamamlandi' })).toBe('tamam');
    expect(durumGosterimi({ durum: 'basladi', canli }).ton).toBe('tamam');
    expect(durumGosterimi({ durum: 'planli', canli: null }).ton).toBe('bilgi');
  });
});

describe('biten ürün (4710, 4922)', () => {
  it('sunucunun hesabıdır; o anki adımın sayacından türetilmez, yoksa bilinmez', () => {
    expect(bitenUrun({ bitenUrun: { adet: 0, opNo: 30 } })).toEqual({ adet: 0, opNo: 30 });
    expect(bitenUrun({})).toEqual({ adet: null, opNo: null });
  });
});
