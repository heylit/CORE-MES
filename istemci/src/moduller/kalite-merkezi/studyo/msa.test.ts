import { describe, expect, it } from 'vitest';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { hucreMetni, hucreOku, msaGovdesi, tabloKur, yeniTaslak } from './msa.ts';

describe('MSA ekran kuralları (3848-4)', () => {
  it('boyut değişince var olan değer kalır, yeni hücre boş açılır', () => {
    const t = tabloKur([[[1, 2]], [[3, 4]]], 3, 2, 3);
    expect(t).toEqual([[[1, 2, null], [null, null, null]], [[3, 4, null], [null, null, null]], [[null, null, null], [null, null, null]]]);
    expect(tabloKur(t, 2, 1, 1)).toEqual([[[1]], [[3]]]);
  });
  it('hücre virgüllü ondalığı okur; boş hücre null; sayı olmayan metin hatalı', () => {
    expect(hucreOku('10,025')).toEqual({ deger: 10.025, hatali: false });
    expect(hucreOku(' -0.5 ')).toEqual({ deger: -0.5, hatali: false });
    expect(hucreOku('')).toEqual({ deger: null, hatali: false });
    expect(hucreOku('1e3')).toEqual({ deger: null, hatali: true });
    expect(hucreOku('abc')).toEqual({ deger: null, hatali: true });
    expect(hucreMetni(10.5)).toBe('10,5');
  });
  it('yeni çalışma ilk balonla 10 × 3 × 2 açılır; gövde etiketleri kırpar, boş aleti null yazar', () => {
    const resim = { id: 4, balonlar: [{ no: 3, nominal: 'Ø30' }, { no: 2, nominal: 'Ø20' }] } as unknown as KmResim;
    const t = yeniTaslak(resim);
    expect([t.balonNo, t.parca, t.operatorler, t.tekrar, t.olcumler.length, t.olcumler[0]?.length]).toEqual([2, 10, ['A', 'B', 'C'], 2, 3, 10]);
    expect(msaGovdesi(4, { ...t, alet: '  ', operatorler: [' A ', 'B', 'C'], parca: 2 })).toMatchObject({
      resimId: 4, balonNo: 2, alet: null, parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B', 'C'], surum: null,
    });
  });
});
