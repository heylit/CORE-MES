import { describe, expect, it } from 'vitest';
import type { KmNumunePlani, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kontrolGovdesi, kontrolPlaniKur, kontrolTaslagiDegisti, kontrolTaslagiKur } from './kontrol-plani.ts';

// Uydurma deneme verisi: üç balon; grup A (1, 3) Op 10'a bağlı; Op 10 numune planı ilk parça kalite (hepsi) ve her 50 operatör (kritik).
const balon = (no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, surum: 1, ...o,
});
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 4,
  eklendi: '2026-10-20T08:00:00.000Z', kontrolTablosuSurum: 2, kontrolAsamasi: 'on_seri',
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- kumpas', yontem: 'elle', olusturanOperasyonId: 101, tepkiPlani: 'ORN- durdur' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null }),
    balon(3, { siklik: 'Her 10', alt: null, ust: '5' }),
  ],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1, 3], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const rota = [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }, { operasyonId: 102, opNo: 20, ad: 'Delme' }];
const planlar: KmNumunePlani[] = [{
  opNo: 10, surum: 1, kurallar: [
    { kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true },
    { kimlik: 'b', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' },
  ],
}];

describe('Kontrol planı satırları (3848-3)', () => {
  it('ölçü, sınıf, tolerans, operasyonlar, ölçüm, numune ve tepki var olan veriden kurulur; boş alan uydurulmaz', () => {
    const [s1, s2, s3] = kontrolPlaniKur(resim(), rota, planlar);
    expect(s1).toEqual({
      no: 1, olcu: 'Ø10', tur: null, sinif: 'CC', tolerans: '9.9 – 10.1', olusturan: 'Op 10 · Tornalama', kontrolEden: ['Op 10 · Tornalama'],
      olcum: 'ORN- kumpas · Elle', numune: ['Op 10: İlk parça · Kalite', 'Op 10: Her 50 parça · Operatör'], tepki: 'ORN- durdur',
    });
    expect([s2?.tolerans, s2?.kontrolEden, s2?.olcum, s2?.numune, s2?.sinif, s2?.tepki]).toEqual(['±0,05', [], null, [], null, null]);
    expect([s3?.tolerans, s3?.numune]).toEqual(['≤ 5', ['Her 10', 'Op 10: İlk parça · Kalite']]);
  });

  it('oluşturan op rotada yoksa açıkça yazılır; kritik ama sınıfsız balon Kritik görünür', () => {
    const r = resim({ balonlar: [balon(1, { kritik: true, olusturanOperasyonId: 999 })], gruplar: [] });
    expect(kontrolPlaniKur(r, rota, [])[0]).toMatchObject({ sinif: 'Kritik', olusturan: 'Rotada yok', kontrolEden: [] });
  });

  it('gövde aşama ve yalnız dolu tepkileri taşır; metin kırpılır; değişmeyen taslak kaydettirmez', () => {
    const r = resim();
    const t = kontrolTaslagiKur(r);
    expect(t).toEqual({ asama: 'on_seri', tepkiler: { 1: 'ORN- durdur', 2: '', 3: '' } });
    expect(kontrolTaslagiDegisti(r, t)).toBe(false);
    const yeni = { asama: 'seri' as const, tepkiler: { ...t.tepkiler, 1: '', 3: '  ORN- ayır  ' } };
    expect(kontrolTaslagiDegisti(r, yeni)).toBe(true);
    expect(kontrolGovdesi(r, yeni)).toEqual({ surum: 2, planSurum: 4, asama: 'seri', tepkiler: [{ no: 3, tepki: 'ORN- ayır' }] });
  });
});
