import { describe, expect, it } from 'vitest';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { aracindaKalir, gonderimEngeli, gonderimUyarilari, ilkSecim, planaBirakilir, secilenArac, type GonderimSecimi } from './gonderim.ts';

type Is = NonNullable<DepoGonderimBilgisi['is']>;
const A = { id: 1, ad: 'ORN Kamyonet', plaka: null }, SOFOR = { id: 7, ad: 'ORN Şoför' };
const bilgi = (is: Partial<Is> | null, tasima: DepoGonderimBilgisi['tasima'] = 'biz') => ({
  tasima, is: is === null ? null : { id: 5, tarih: '2026-12-28', belgeNo: null, arac: A, sofor: null, onayli: false, firmaEngeli: null, bizdeKalir: true, ...is },
});
const s = (tasima: GonderimSecimi['tasima'], aracId: number | null = null, soforKisiId: number | null = null): GonderimSecimi => ({ tasima, aracId, soforKisiId });

describe('5416 gönderim kararları', () => {
  it('ilk seçim: önceki taşıma ve plandaki araç, şoför dolu gelir; seçilmemişse boştur ve göndermez', () => {
    expect(ilkSecim(bilgi(null, null))).toEqual(s(null));
    expect(ilkSecim(bilgi({ sofor: SOFOR }))).toEqual(s('biz', 1, 7));
    expect(ilkSecim(bilgi({ arac: null }))).toEqual(s('biz'));
    expect(gonderimEngeli(bilgi(null, null), s(null))).toBe('Önce kimin götürdüğünü seçin.');
  });

  it('engel yalnız kalem işinden ayrılacaksa durdurur', () => {
    const b = bilgi({ firmaEngeli: 'Faturası kesilmiş.' });
    expect(gonderimEngeli(b, s('firma', 1))).toBe('Faturası kesilmiş.');
    expect(gonderimEngeli(b, s('biz', 2))).toBe('Faturası kesilmiş.');
    expect(gonderimEngeli(b, s('biz', 1))).toBeNull();
    expect(gonderimEngeli(bilgi({ arac: null, firmaEngeli: 'Faturası kesilmiş.' }), s('biz'))).toBeNull();
    expect(gonderimUyarilari(b, s('firma', 1), null)).toEqual([]);
  });

  it('uyarılar: araçtan düşme, kalanın da düşmesi, irsaliye numarası, planda kalma', () => {
    const duser = 'ORN Kamyonet aracının 28.12.2026 planından düşer.';
    expect(gonderimUyarilari(bilgi({}), s('firma', 1), null)).toEqual([duser]);
    expect(gonderimUyarilari(bilgi({ belgeNo: 'ORN-I-1' }), s('firma', 1), '3 adet')).toEqual([duser, 'Kalan 3 adet de araçtan düşer; yeniden planlanır.', 'Bu işin irsaliye numarası (ORN-I-1) işle birlikte kapanır.']);
    expect(gonderimUyarilari(bilgi({}), s('biz', 2), '3 adet')).toEqual([duser, 'Kalan 3 adet de araçtan düşer; yeniden planlanır.']);
    expect(gonderimUyarilari(bilgi({}), s('biz', 1), '3 adet')).toEqual(['Araç onayı beklenmeden gider. ORN Kamyonet aracının 28.12.2026 planında yüklenmiş sayılır.']);
    expect(gonderimUyarilari(bilgi({ onayli: true }), s('biz', 1), null)).toEqual(['ORN Kamyonet aracının 28.12.2026 planında yüklenmiş sayılır.']);
    expect(gonderimUyarilari(bilgi({ arac: null, bizdeKalir: false }), s('biz'), '3 adet')).toEqual(['Araca verilmemiş sevkiyat işi kapanır.']);
    expect(gonderimUyarilari(bilgi({ arac: null, bizdeKalir: true }), s('biz'), null)).toEqual([]);
    expect(gonderimUyarilari(bilgi(null), s('biz'), null)).toEqual([]);
  });

  it('plandaki araç ve şoför yeniden yazılmaz; değiştirilen yazılır, firma alırsa ikisi de gitmez', () => {
    expect(secilenArac(bilgi({ sofor: SOFOR }), s('biz', 1, 7))).toEqual({});
    expect(secilenArac(bilgi({}), s('biz', 1, 8))).toEqual({ soforKisiId: 8 });
    expect(secilenArac(bilgi({ sofor: SOFOR }), s('biz', 2, 7))).toEqual({ aracId: 2, soforKisiId: 7 });
    expect(secilenArac(bilgi(null), s('biz', 2))).toEqual({ aracId: 2 });
    expect(secilenArac(bilgi({}), s('firma', 2, 8))).toEqual({});
    expect([aracindaKalir(bilgi({}), s('biz', 1)), aracindaKalir(bilgi({}), s('biz', 2)), aracindaKalir(bilgi({}), s('firma', 1)), aracindaKalir(bilgi({ arac: null }), s('biz'))]).toEqual([true, false, false, false]);
  });

  it('araç bekleyen kalem yeniden plana bırakılmaz', () => {
    expect([planaBirakilir(bilgi(null, null), s('biz')), planaBirakilir(bilgi(null, 'firma'), s('biz')), planaBirakilir(bilgi(null, 'biz'), s('biz')), planaBirakilir(bilgi(null, null), s('firma'))]).toEqual([true, true, false, false]);
  });
});
