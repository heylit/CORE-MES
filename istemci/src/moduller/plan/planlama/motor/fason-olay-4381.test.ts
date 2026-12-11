import { describe, expect, it } from 'vitest';
import { girdiKur } from './kurallar.ts';
import { ornekCalisma } from './ornek.ts';

// 4381 a: fasonun dönüş süresi adımındır; "fason teslim süresi +N gün" olayı firmanın her dönüşüne gecikme ekler (ekGun), firmanın
// kaydındaki süreyi değiştirmez. Sunucu motoru (engine.js applyEvent) ile aynı. Veriler örnek çalışmadandır.
describe('fason olayı (4381)', () => {
  it('olay firmaya ekGun yazar, süre alanı ve çalışmanın kaydı değişmez; iki olay toplanır', () => {
    const c = ornekCalisma();
    c.olaylar.push({ tip: 'fason', f: '5', gun: 2 }, { tip: 'fason', f: '5', gun: 1 });
    const f = girdiKur(c).D.fasoncular?.find((x) => x.id === '5');
    expect([f?.ekGun, f?.sureGun]).toEqual([3, 1]);
    expect(c.D.fasoncular?.find((x) => x.id === '5')?.ekGun).toBeUndefined();
    expect(girdiKur(c).D.fasoncular?.find((x) => x.id === '5')?.ekGun).toBe(3);
  });
});
