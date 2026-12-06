import { describe, expect, it } from 'vitest';
import { standartSureler, type KokpitIsi } from './kurallar.ts';
import { acikIlerlet, farkEsigi, gerideOzeti, isPlanGercegi, planGercekYazisi, planVeGercek } from './plan-gercek.ts';
import { ilerlemeOzeti } from './pano.ts';

// Saatler planın ekseninde (saat). Süren iş 8'de başladı; 50 adet, standart parça süresi 0,2 sa; motorun sayımdan kurduğu bitiş C ayrı.
const is = (o: Partial<KokpitIsi> = {}): KokpitIsi => ({ id: 'SP-1.10', job: 'SP-1', ad: 'Torna', m: 'ORN-T1', S: 8, C: 19, basladi: true, fason: false, kilitli: false, sira: 0, std: { A: 50, birim: 0.2 }, ...o });
// Tezgâh 8-12 ve 13-17 açık (öğle arası kapalı), ertesi gün 32-36 ve 37-41.
const W = [[8, 12], [13, 17], [32, 36], [37, 41]] as const;

describe('4236 K1 plan ve gerçek', () => {
  it('standart süre sunucunun kalanından: kalan saat / kalan adet', () => {
    const s = standartSureler({ gercek: { a: { A: 50, n: 10, kalan: 8 }, b: { A: 20, n: 20, kalan: 0 }, c: { n: 1 }, d: null } });
    expect(s.get('a')).toEqual({ A: 50, birim: 0.2, n: 10 });
    expect(s.get('b')).toEqual({ A: 20, birim: null, n: 20 });
    expect(s.has('c')).toBe(false);
    expect(standartSureler({}).size).toBe(0);
  });
  it('olması gereken adet açık saat / standart süre; C değişse de değişmez', () => {
    // 14:00: açık saat 5 (8-12, 13-14) → 25 adet olmalı.
    const g = planVeGercek(is(), 15, W, 14)!;
    expect(g.beklenen).toBe(25);
    expect(g.fark).toBe(10);
    expect(g.durum).toBe('geride');
    expect(planVeGercek(is({ C: 40 }), 15, W, 14)!.beklenen).toBe(25);
    expect(planGercekYazisi(g)).toBe('15/50 · 10 geride');
  });
  it('öğle arası geçen süreye girmez', () => {
    expect(planVeGercek(is(), 15, W, 12.5)!.beklenen).toBe(planVeGercek(is(), 15, W, 13)!.beklenen);
  });
  it('küçük fark sayım gecikmesi sayılır: planında', () => {
    expect(farkEsigi(50)).toBe(3);
    expect(planVeGercek(is(), 23, W, 14)!.durum).toBe('planinda');
    expect(planVeGercek(is(), 22, W, 14)!.durum).toBe('geride');
    expect(planVeGercek(is(), 28, W, 14)!.durum).toBe('onde');
    expect(planGercekYazisi(planVeGercek(is(), 28, W, 14)!)).toBe('28/50 · 3 önde');
  });
  it('bütün adet sayıldıysa olması gereken adedin kendisidir', () => {
    expect(planVeGercek(is({ std: { A: 50, birim: null } }), 50, W, 14)!.durum).toBe('planinda');
  });
  it('bu hızla bitiş açık saatle ileri sayılır; plandaki bitişten geçse kuyruk', () => {
    // 5 sa açık saatte 10 adet: adet başı 0,5 sa; kalan 40 adet 20 sa: 14-17 (3), 32-36 (4), 37-41 (4) = 11, kalan 9 pencere dışında.
    const g = planVeGercek(is(), 10, W, 14)!;
    expect(g.tahmin).toBeCloseTo(50, 6);
    expect(g.gecBiter).toBe(true);
    expect(planVeGercek(is({ C: 60 }), 10, W, 14)!.gecBiter).toBe(false);
    expect(acikIlerlet(W, 14, 2)).toBe(16);
    expect(acikIlerlet(W, 16, 2)).toBe(33);
    expect(acikIlerlet(undefined, 16, 2)).toBe(18);
  });
  it('sayım yoksa, iş başlamamışsa, bitmişse ya da standart süre yoksa yok', () => {
    expect(planVeGercek(is(), undefined, W, 14)).toBeNull();
    expect(planVeGercek(is({ basladi: false }), 10, W, 14)).toBeNull();
    expect(planVeGercek(is({ bitti: true }), 10, W, 14)).toBeNull();
    const { std: _, ...stdsiz } = is();
    expect(planVeGercek(stdsiz, 10, W, 14)).toBeNull();
    expect(planVeGercek(is(), 0, W, 14)!.tahmin).toBeNull();
  });
  it('bölünmüş payda payın sayımı, bölünmemişte canlı sayaç önce', () => {
    const m = { acik: { 'ORN-T1': W }, simdi: 14 };
    expect(isPlanGercegi(m, is({ sayilan: 3 }), { say: 10, bitti: false })!.sayilan).toBe(10);
    expect(isPlanGercegi(m, is({ sayilan: 3 }), undefined)!.sayilan).toBe(3);
    expect(isPlanGercegi(m, is({ std: { A: 50, birim: 0.2, n: 0 } }), undefined)!.sayilan).toBe(0);
    const pay = is({ pay: { no: 1, n: 2, asil: 'SP-1.10', adet: 20, sayilan: 4 }, std: { A: 20, birim: 0.2 } });
    const g = isPlanGercegi(m, pay, { say: 30, bitti: false })!;
    expect([g.sayilan, g.adet]).toEqual([4, 20]);
  });
  it('üst rozet geride işleri ve toplam adedi sayar', () => {
    const x = is(), y = is({ id: 'SP-2.10', job: 'SP-2', m: 'ORN-T2' });
    const o = gerideOzeti({ acik: { 'ORN-T1': W, 'ORN-T2': W }, simdi: 14, isler: { [x.id]: x, [y.id]: y } }, { [x.id]: { say: 15, bitti: false }, [y.id]: { say: 25, bitti: false } });
    expect(o.isler).toEqual(['SP-1.10']);
    expect(o.adet).toBe(10);
    expect([...o.emirler]).toEqual(['SP-1']);
  });
  it('pano aynı hesabı adetle yazar', () => {
    const p = ilerlemeOzeti(is(), 50, { say: 15, bitti: false }, 14, { pencere: W, zaman: (t) => t.toFixed(1) });
    expect(p.plan).toBe('şu an 25 adet olmalıydı · 10 adet geride · bu hızla bitiş 41.7');
    expect(p.planOran).toBe(0.5);
    expect(p.kisa).toBe('15/50 · 10 adet geride · bu hızla 41.7');
  });
});
