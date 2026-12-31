import { describe, expect, it } from 'vitest';
import { isAdi, kisaIsAdi, parcaGruplari, parcaOzeti } from './dal-gruplari.ts';

const dal = (ad: string, kaynakOpNo: number | null) => ({ ad, malzeme: { id: 1, kod: `ORN-${ad}`, ad }, kaynakOpNo });
type Is = { opNo: number; dal: ReturnType<typeof dal> | null } & { sira: number; tur: 'rota' | 'rework' | 'tamir' | 'ek'; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal' };
const is = (sira: number, opNo: number, d: ReturnType<typeof dal> | null = null, tur: Is['tur'] = 'rota'): Is => ({ sira, opNo, tur, dal: d, durum: 'bekliyor' });
const dizi = (l: Is[]) => parcaGruplari(l)?.map((g) => [g.dal, g.isler.map((i) => i.opNo)]) ?? null;

describe('5765 parça grupları', () => {
  it('alt parçası olmayan emir gruplanmaz', () => {
    expect(dizi([is(1, 10), is(2, 20), is(3, 25, null, 'ek')])).toBeNull();
  });
  it('gruplar iş sırasındadır; alt parçanın alt parçası ayrı gruptur; mamul kendi grubundadır', () => {
    expect(dizi([is(4, 10), is(1, 1010, dal('K1.1', 10)), is(2, 1020, dal('K1', 10)), is(3, 1030, dal('K2', 10))])).toEqual([['K1.1', [1010]], ['K1', [1020]], ['K2', [1030]], [null, [10]]]);
  });
  it('dalı yazılmamış ek adım önündeki işin, başta ise ilk işin parçasındadır; dalı yazılı yeniden işleme kendi parçasındadır', () => {
    expect(dizi([is(1, 1005, null, 'ek'), is(2, 1010, dal('K1', 10)), is(3, 1015, null, 'ek'), is(4, 1020, dal('K2', 10)), is(5, 1025, dal('K1', 10), 'rework'), is(6, 10), is(7, 15, null, 'ek')]))
      .toEqual([['K1', [1005, 1010, 1015, 1025]], ['K2', [1020]], [null, [10, 15]]]);
  });
  it('iptal edilen iş özete girmez', () => {
    const o = (...d: Is['durum'][]) => parcaOzeti(d.map((durum) => ({ durum })));
    expect([o('tamam', 'iptal'), o('tamam', 'bekliyor'), o('bekliyor', 'iptal'), o('iptal')]).toEqual([
      { durum: 'tamam', biten: 1, toplam: 1 }, { durum: 'calisiyor', biten: 1, toplam: 2 }, { durum: 'bekliyor', biten: 0, toplam: 1 }, { durum: 'iptal', biten: 0, toplam: 0 },
    ]);
  });
  it('işin adı alt parçada dalı ve rotadaki numarayı söyler, uzun adda iş numarası da; parçası bilinmeyen alt parça işine OP denmez', () => {
    const l = [is(1, 1030, dal('K2', 10)), is(2, 1035), is(3, 20)];
    expect(l.map((i) => kisaIsAdi(i))).toEqual(['K2 OP 10', 'iş 1035', 'OP 20']);
    expect(l.map((i) => isAdi(i, 'Freze'))).toEqual(['K2 OP 10 Freze (iş 1030)', 'iş 1035 Freze', 'OP 20 Freze']);
    expect(isAdi(l[0]!)).toBe('K2 OP 10 (iş 1030)');
  });
  it('5773: alt parçaya elle eklenen iş, önündeki işin rota numarasını taşımaz', () => {
    const ek = is(2, 1015, dal('K1', null), 'ek');
    expect([kisaIsAdi(ek), isAdi(ek, 'Çapak alma')]).toEqual(['K1 iş 1015', 'K1 iş 1015 Çapak alma']);
    expect(dizi([is(1, 1010, dal('K1', 10)), ek, is(3, 10)])).toEqual([['K1', [1010, 1015]], [null, [10]]]);
  });
});
