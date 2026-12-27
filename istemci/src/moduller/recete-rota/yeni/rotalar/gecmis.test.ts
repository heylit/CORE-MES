import { describe, expect, it } from 'vitest';
import { BOS_BEKLEYEN } from './bekleyen.ts';
import { GECMIS_SINIRI, gecmisiSil, islemYaz, siradaki, siradakiUrun, type Gecmisler } from './gecmis.ts';

const yaz = (g: Gecmisler, islem: number, ...urunler: string[]) => { islemYaz(g, islem, urunler.map((id) => ({ id, adimlar: [], bekleyen: BOS_BEKLEYEN }))); };
const u = (g: Gecmisler, id: string) => g.get(id)?.u.map((x) => x.islem) ?? [];
const geri = (g: Gecmisler, id: string) => { const s = siradaki(g, id, 'geri')!; for (const x of s.donen) { const y = g.get(x)!; g.set(x, { u: y.u.slice(0, -1), r: [...y.r, y.u.at(-1)!] }); } return s; };

describe('5358 parçalar arası geri alma', () => {
  it('ortak değişiklikten sonra yapılan önce döner, ortak olan hepsinde birlikte', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a', 'b');
    yaz(g, 2, 'a');
    expect(siradaki(g, 'b', 'geri')).toMatchObject({ islem: 1, donen: ['b'], once: ['a'] });
    expect(siradakiUrun(g, ['a', 'b'], 'geri')).toBe('a');
    expect(geri(g, 'a')).toMatchObject({ islem: 2, donen: ['a'] });
    expect(geri(g, siradakiUrun(g, ['a', 'b'], 'geri')!)).toMatchObject({ islem: 1, donen: ['a', 'b'], once: [] });
    expect(siradakiUrun(g, ['a', 'b'], 'geri')).toBeNull();
    expect(g.get(siradakiUrun(g, ['b', 'a'], 'ileri')!)!.r.at(-1)!.islem).toBe(1);
  });
  it('bir parçada sınırı aşıp düşen değişiklik ötekinde de düşer: yapıştırma yarım dönmez', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a');
    yaz(g, 2, 'a', 'b');
    yaz(g, 3, 'a');
    for (let i = 0; i < GECMIS_SINIRI; i++) yaz(g, 10 + i, 'b');
    expect(u(g, 'b')).toHaveLength(GECMIS_SINIRI);
    expect(u(g, 'a')).toEqual([3]);
  });
  it('sınırdan düşen değişikliğin altında duran ortak değişiklik üçüncü parçada da düşer', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a', 'c');
    yaz(g, 2, 'a', 'b');
    for (let i = 0; i < GECMIS_SINIRI; i++) yaz(g, 10 + i, 'b');
    expect([u(g, 'a'), u(g, 'c')]).toEqual([[], []]);
  });
  it('yinelemede en son geri alınan önce döner', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a');
    yaz(g, 2, 'b');
    geri(g, 'b');
    geri(g, 'a');
    expect(siradakiUrun(g, ['b', 'a'], 'ileri')).toBe('a');
  });
  it('yeni değişiklik yinelemeyi siler; ortak yineleme ötekinde de kalkar', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a', 'b');
    geri(g, 'a');
    yaz(g, 2, 'a');
    expect(g.get('b')!.r).toEqual([]);
  });
  it('çakışan parçanın geçmişi silinince öteki geri alınır ve dönmeyen adıyla bilinir', () => {
    const g: Gecmisler = new Map();
    yaz(g, 1, 'a', 'b');
    gecmisiSil(g, 'b');
    expect(siradaki(g, 'a', 'geri')).toMatchObject({ donen: ['a'], yok: ['b'] });
  });
});
