import { describe, expect, it } from 'vitest';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planlamaAkisi } from './akis.tsx';

const AN = Date.parse('2026-03-04T10:00:00+03:00');
const SA = 3_600_000;
const z = (sa: number) => new Date(AN + sa * SA).toISOString();
type Yer = PlanCevabi['yerlesimler'][number];
const yer = (n: number, bas: number, son: number, ek: Partial<Yer> = {}): Yer => ({
  isEmriId: n, uretimEmriId: n, emirNo: `ORN-UE-${String(n)}`, urunKodu: 'ORN-GIZLI', urunAdi: 'ORN Gizli parça', opNo: 10, ad: 'ORN Gizli işlem', adet: 5, teslim: null, durum: 'planli', ustEmirId: null, tur: 'rota',
  kaynak: { tur: 'makine', id: 1 }, baslangic: z(bas), bitis: z(son), kilitli: false, dondurulmus: false, elleSira: null, uyarilar: ['ORN Gizli uyarı'], ...ek,
});
const plan = (yerlesimler: Yer[], ek: { gec?: number[]; yerlesmemis?: number[] } = {}): PlanCevabi => ({
  simdi: z(0), yerlesimler,
  kaynaklar: [1, 2, 3].map((id) => ({ tur: 'makine', id, kod: `ORN-CNC-${String(id)}`, ad: 'ORN Gizli tezgâh', aktif: true, istasyon: null })).concat([{ tur: 'kisi', id: 1, kod: null as never, ad: 'ORN Gizli Kişi', aktif: true, istasyon: null }]),
  emirler: yerlesimler.map((y) => ({ uretimEmriId: y.uretimEmriId, tamponGun: ek.gec?.includes(y.uretimEmriId) === true ? -1 : 2 })),
  yerlesmemis: (ek.yerlesmemis ?? []).map((n) => ({ emirNo: `ORN-UE-${String(n)}`, neden: 'ORN Gizli neden' })),
}) as unknown as PlanCevabi;

describe('planlama akışı', () => {
  it('makine başına satır; geç biten emir üstte ve adıyla yazılır, sonra yerleşmeyenler, en altta kişiler', () => {
    const v = planlamaAkisi(plan([
      yer(1, -2, 5, { durum: 'basladi' }), yer(2, 5, 9), yer(3, 1, 30, { kaynak: { tur: 'makine', id: 2 } }), yer(4, 1, 4, { kaynak: { tur: 'kisi', id: 1 } }), yer(5, 3, 6, { kaynak: { tur: 'kisi', id: 2 } }), yer(6, 8, 9, { kaynak: { tur: 'kisi', id: 1 } }),
    ], { gec: [3], yerlesmemis: [7, 7, 8] }), AN);
    expect(v.satirlar.map((s) => [s.ad, s.alt, s.baslik, s.not])).toEqual([
      ['ORN-CNC-2', '1 iş, geç biten var', '1 emir teslimden sonra bitiyor', 'ORN-UE-3, son iş 05.03 16:00'],
      ['Yerleşmeyen', '3 iş', '3 iş plana yerleşmedi', 'ORN-UE-7, ORN-UE-8'],
      ['ORN-CNC-1', '2 iş', 'Yedi günde 2 iş', '1 iş sürüyor, son iş 04.03 19:00'],
      ['Kişiler', '3 iş', 'Yedi günde 3 iş', '2 kişide, son iş 04.03 19:00'],
    ]);
    expect(v.satirlar.map((s) => s.cubuklar.map((c) => [c.tur, c.yazi]))).toEqual([[['gec', 'ORN-UE-3']], [], [['suren', 'ORN-UE-1'], ['sirada', 'ORN-UE-2']], [['sirada', '2 iş'], ['sirada', '1 iş']]]);
    expect(JSON.stringify(v)).not.toMatch(/gizli/i);
  });

  it('bölünmüş işin her parçası kendi makinesindedir (5699 K22)', () => {
    const parca = (no: number, id: number) => ({ no, adet: 2, kaynak: { tur: 'makine' as const, id }, baslangic: z(no), bitis: z(no + 1), elleKaynak: false });
    const v = planlamaAkisi(plan([yer(1, 1, 3, { parcalar: [parca(1, 1), parca(2, 3)] })]), AN);
    expect(v.satirlar.map((s) => [s.ad, (s.cubuklar[0]!.bas - AN) / SA])).toEqual([['ORN-CNC-1', 1], ['ORN-CNC-3', 2]]);
  });

  it('biten, iptal ve yedi günden sonraki iş çizilmez; pencere tesis gününde başlar (5699 K23)', () => {
    const gece = Date.parse('2026-03-05T00:30:00+03:00');
    const v = planlamaAkisi(plan([yer(1, 1, 2, { durum: 'bitti' }), yer(2, 20, 30, { durum: 'bitti' }), yer(3, 20, 30, { durum: 'iptal' }), yer(4, 200, 210)]), gece);
    expect(v.satirlar).toEqual([]);
    expect([v.bas, v.son]).toEqual([Date.parse('2026-03-05T00:00:00+03:00'), Date.parse('2026-03-12T00:00:00+03:00')]);
    expect(v.isaretler.map((i) => i.yazi)).toEqual(['Per', 'Cum', 'Cmt', 'Paz', 'Pzt', 'Sal', 'Çar']);
  });

  it('planlanan bitişi geçmiş iş kaybolmaz: süren şimdiye kadar çizilir, başlamayan yazılır (Test G1)', () => {
    const v = planlamaAkisi(plan([yer(1, -4, -0.5, { durum: 'basladi' }), yer(2, -2, -0.3), yer(3, 1, 2, { kaynak: { tur: 'makine', id: 2 } })], { gec: [1] }), AN);
    expect(v.satirlar.map((s) => [s.ad, s.alt, s.ton, s.baslik, s.not])).toEqual([
      ['ORN-CNC-1', '2 iş, geç biten var', 'uyari', '1 emir teslimden sonra bitiyor', 'ORN-UE-1, 2 işin planlanan bitişi geçti, 1 iş sürüyor, 1 iş başlamadı'],
      ['ORN-CNC-2', '1 iş', 'olagan', 'Yedi günde 1 iş', 'son iş 04.03 12:00'],
    ]);
    expect(v.satirlar[0]!.cubuklar.map((c) => [c.yazi, (c.son - AN) / SA])).toEqual([['ORN-UE-1', 0]]);
    expect(planlamaAkisi(plan([yer(2, -2, -0.3)]), AN).satirlar[0]).toMatchObject({ alt: '1 iş, planı geçen var', ton: 'uyari', baslik: '1 işin planlanan bitişi geçti', not: '1 iş başlamadı', cubuklar: [] });
  });

  it('bölünmüş işin bitmiş payı geride sayılmaz; iki payı aynı makinedeki iş birdir (Test N2)', () => {
    const parca = (no: number, bas: number, son: number) => ({ no, adet: 2, kaynak: { tur: 'makine' as const, id: 1 }, baslangic: z(bas), bitis: z(son), elleKaynak: false });
    const satir = (son: number) => planlamaAkisi(plan([yer(1, -3, son, { durum: 'basladi', parcalar: [parca(1, -3, -1), parca(2, 1, son), parca(3, 1, son)] })]), AN).satirlar[0]!;
    expect(satir(4)).toMatchObject({ alt: '1 iş', ton: 'olagan' });
    expect(satir(4).cubuklar).toHaveLength(2);
  });

  it('teslim payı bilinmeyen emir geç sayılmaz (5699 K21)', () => {
    const p = plan([yer(1, 1, 2)]);
    p.emirler[0]!.tamponGun = null;
    expect(planlamaAkisi(p, AN).satirlar[0]!.alt).toBe('1 iş');
  });
});
