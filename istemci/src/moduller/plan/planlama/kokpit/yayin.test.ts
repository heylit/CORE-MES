import { describe, expect, it } from 'vitest';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planFarki } from '../motor/atolye/kurallar.ts';
import { degisenOzeti, farkSatirlari, planSatirlari } from './yayin.ts';

// Uydurma örnek (ORN-). 4949: sıra değişikliği ile saat kayması ayrı yazılır; gönderilen planın sayısı şeridinkiyle aynıdır.
const an = (s: number, dk = 0): string => new Date(Date.UTC(2026, 9, 21, s, dk)).toISOString();
const y = (isEmriId: number, makine: number, baslangic: string, ek: Record<string, unknown> = {}) =>
  ({ isEmriId, emirNo: `ORN-${String(isEmriId)}`, opNo: 10, kaynak: { tur: 'makine', id: makine }, baslangic, bitis: baslangic, kilitli: false, dondurulmus: false, durum: 'planli', ...ek });
const plan = (...yerlesimler: unknown[]) => ({ kaynaklar: [{ tur: 'makine', id: 1, kod: 'M1', ad: 'M1' }, { tur: 'makine', id: 2, kod: 'M2', ad: 'M2' }], yerlesimler, emirler: [] }) as unknown as PlanCevabi;

describe('canlıya göre değişenler (4949)', () => {
  const canli = plan(y(1, 1, an(8)), y(2, 1, an(9)), y(3, 1, an(10)), y(4, 2, an(8)), y(6, 2, an(9)), y(7, 2, an(12), { durum: 'bitti' }));
  // 3 öne alındı, 1 ve 2 birer saat itildi, 4 tezgâh değiştirdi, 5 yeni, 6 çıktı.
  const gonderilen = plan(y(3, 1, an(8)), y(1, 1, an(9)), y(2, 1, an(10)), y(4, 1, an(11)), y(5, 2, an(8)));

  it('öne alınan işin arkasına itilenler yalnız saat değişikliği diye ayrı yazılır', () => {
    const l = planSatirlari(gonderilen, canli);
    expect(l.map((x) => [x.emirNo, x.tur])).toEqual([['ORN-1', 'saat'], ['ORN-2', 'saat'], ['ORN-3', 'degisti'], ['ORN-4', 'degisti'], ['ORN-5', 'yeni'], ['ORN-6', 'cikti']]);
    expect(degisenOzeti(l)).toBe('2 tezgâh ya da sıra değişti, 2 yalnız saat değişti, 1 yeni yerleşti, 1 plandan çıktı');
    const f = planFarki(gonderilen, canli);
    expect([f.tezgah, f.sira, f.saat, f.yeni, f.tasinan]).toEqual([1, 1, 2, 1, 4]);
  });

  it('kişinin planındaki sunucu farkı aynı işleri aynı yazıyla sayar; bölünmüş iş bir kez yazılır', () => {
    const satir = (anahtar: string, tur: string) => ({ k: null, anahtar, tur, eski: null, yeni: null });
    const fark = { isler: [satir('ORN-1|10', 'saat'), satir('ORN-2|10', 'saat'), satir('ORN-3|10', 'sira'), satir('ORN-3|10', 'sira'), satir('ORN-4|10', 'tezgah'), satir('ORN-5|10', 'yeni'), satir('ORN-6|10', 'eksik')] };
    const l = farkSatirlari(fark as unknown as Parameters<typeof farkSatirlari>[0], canli);
    expect(l).toHaveLength(6);
    expect(degisenOzeti(l)).toBe(degisenOzeti(planSatirlari(gonderilen, canli)));
  });

  it('yarım saatten az kayma sayılmaz, elle kilitli işte sayılır; geçmişteki saat fark değildir', () => {
    const yeni = plan(y(1, 1, an(8, 20)), y(2, 1, an(9, 20), { kilitli: true }), y(3, 1, an(10, 30)));
    const once = plan(y(1, 1, an(8)), y(2, 1, an(9)), y(3, 1, an(10)));
    expect(planSatirlari(yeni, once).map((x) => x.emirNo)).toEqual(['ORN-2', 'ORN-3']);
    expect(planSatirlari(yeni, once, Date.parse(an(11)))).toEqual([]);
  });

  it('önceki plan yoksa hepsi yeni yerleşmiştir; fark yoksa özet boştur', () => {
    expect(degisenOzeti(planSatirlari(gonderilen, null))).toBe('5 yeni yerleşti');
    expect(degisenOzeti(planSatirlari(canli, canli))).toBe('');
  });
});
