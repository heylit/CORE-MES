import { describe, expect, it } from 'vitest';
import { IK_SABITLERI } from '#paylasilan/ik-motor/arayuz.ts';
import type { Izin } from '../tipler.ts';
import { bolunmeUyarisi, kanuniSure, onerilenBitis } from './izin-sureleri.ts';

const izin = (id: string, o: Partial<Izin>): Izin => ({ id, kind: 'leave', empId: 'emp_a', tur: 'Yıllık izin', durum: 'Onaylandı', baslangic: '2026-06-01', ...o });
const SONRAKI = '2027-03-15';

describe('kanuni izin süreleri', () => {
  it('süresi yazılı her tür izin türleri listesindedir', () => {
    const yazili = IK_SABITLERI.LEAVE_TYPES.filter((t) => kanuniSure(t) !== null);
    expect(yazili).toEqual(['Doğum izni', 'Babalık izni', 'Evlilik izni', 'Ölüm izni', 'Süt izni']);
  });

  it('bitiş ilk gün dahil kanuni süreyi doldurur; ay ve yıl sonunu geçer; süresi olmayan türde öneri yok', () => {
    expect(onerilenBitis('Babalık izni', '2026-12-24')).toBe('2027-01-02');
    expect(onerilenBitis('Evlilik izni', '2026-06-01')).toBe('2026-06-03');
    expect(onerilenBitis('Doğum izni', '2026-01-01')).toBe('2026-06-17');
    expect(onerilenBitis('Süt izni', '2026-06-01')).toBeNull();
    expect(onerilenBitis('Yıllık izin', '2026-06-01')).toBeNull();
    expect(onerilenBitis('Babalık izni', '')).toBeNull();
  });
});

describe('yıllık iznin bölünmesi', () => {
  const yeni = izin('leave_yeni', { gun: 5, durum: 'Beklemede' });
  it('kalan 10 günün altına ilk kez iniyorsa ve 10 günlük bölüm yoksa kalanı söyler', () => {
    expect(bolunmeUyarisi(yeni, [], 14, SONRAKI)).toBe(9);
    expect(bolunmeUyarisi(yeni, [], 15, SONRAKI)).toBeNull();
    expect(bolunmeUyarisi(yeni, [], 9, SONRAKI)).toBeNull();
  });
  it('bu izin ya da aynı izin yılındaki başka izin 10 gün ise uyarmaz; geçen yılınki sayılmaz', () => {
    expect(bolunmeUyarisi({ ...yeni, gun: 10 }, [], 14, SONRAKI)).toBeNull();
    expect(bolunmeUyarisi(yeni, [izin('leave_1', { gun: 10, baslangic: '2026-04-01' })], 12, SONRAKI)).toBeNull();
    expect(bolunmeUyarisi(yeni, [izin('leave_1', { gun: 10, baslangic: '2026-03-14' })], 12, SONRAKI)).toBe(7);
    expect(bolunmeUyarisi(yeni, [izin('leave_1', { gun: 10, empId: 'emp_b' })], 12, SONRAKI)).toBe(7);
  });
  it('bekleyen öteki izin kalandan düşülür; onaylı iznin düzeltilmesinde kendi günü iki kez düşmez', () => {
    expect(bolunmeUyarisi(yeni, [izin('leave_1', { gun: 4, durum: 'Beklemede' })], 18, SONRAKI)).toBe(9);
    expect(bolunmeUyarisi(izin('leave_1', { gun: 5 }), [izin('leave_1', { gun: 5 })], 9, SONRAKI)).toBe(9);
    expect(bolunmeUyarisi(izin('leave_1', { gun: 4 }), [izin('leave_1', { gun: 5 })], 9, SONRAKI)).toBeNull();
  });
  it('başka tür, reddedilen izin ve hak edişi olmayan kişi uyarı almaz', () => {
    expect(bolunmeUyarisi({ ...yeni, tur: 'Mazeret izni' }, [], 14, SONRAKI)).toBeNull();
    expect(bolunmeUyarisi({ ...yeni, durum: 'Reddedildi' }, [], 14, SONRAKI)).toBeNull();
    expect(bolunmeUyarisi(yeni, [], 14, null)).toBeNull();
  });
});
