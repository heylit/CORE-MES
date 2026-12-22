import { describe, expect, it } from 'vitest';
import type { Emir, EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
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
    expect(durumGosterimi({ durum: 'iptal', canli: null, birlestigiEmir: null }).etiket).toBe('İptal');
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

describe('biten ürün (4710)', () => {
  const adim = (opNo: number, yapilan: number, ek: Partial<EmirIlerlemesi['adimlar'][number]> = {}) =>
    ({ opNo, ad: `Örnek iş ${String(opNo)}`, dal: null, durum: 'calisiyor' as const, hedef: 40, yapilan, yuzde: 0, ...ek });
  const il = (...adimlar: EmirIlerlemesi['adimlar']): EmirIlerlemesi => ({ esas: 'adim', rota: 0, adimlar });
  const canli = { saglam: 31, hurda: 1 } as Emir['canli'];
  const acik = { durum: 'basladi' as const, canli, saglamAdet: null };

  it('son adımın çıkışıdır; o anki adımın sayacı değildir', () => {
    expect(bitenUrun(acik, il(adim(10, 40), adim(20, 31), adim(30, 12)))).toEqual({ adet: 12, opNo: 30 });
    expect(bitenUrun(acik, il(adim(10, 31), adim(20, 0)))).toEqual({ adet: 0, opNo: 20 });
  });

  it('alt parçanın dal adımı ve iptal edilmiş adım son adım sayılmaz', () => {
    expect(bitenUrun(acik, il(adim(10, 40), adim(20, 9), adim(30, 25, { dal: 'K1' })))).toEqual({ adet: 9, opNo: 20 });
    expect(bitenUrun(acik, il(adim(10, 40), adim(20, 9), adim(30, 3, { durum: 'iptal' })))).toEqual({ adet: 9, opNo: 20 });
  });

  it('biten emirde kapanış adedi; iş emri olmayan emirde sayaç; hiç sayım yoksa bilinmez', () => {
    expect(bitenUrun({ durum: 'bitti', canli, saglamAdet: 38 }, il(adim(10, 40)))).toEqual({ adet: 38, opNo: null });
    expect(bitenUrun(acik, null)).toEqual({ adet: 31, opNo: null });
    expect(bitenUrun(acik, il())).toEqual({ adet: 31, opNo: null });
    expect(bitenUrun({ durum: 'planli', canli: null, saglamAdet: null }, null)).toEqual({ adet: null, opNo: null });
  });
});
