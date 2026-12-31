import { describe, expect, it } from 'vitest';
import { SIKI } from '../aql.ts';
import type { Lot } from '../tipler.ts';
import { lotEksikleri, lotKayitEngeli, lotSikiligi, lotTopla, planHucreleri, retAciklamasi } from './hesap.ts';

const temel = { no: 'LOT-1', N: 500, seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5', parcaNo: 'P-1', tedarikci: 's1' };
const kayit: Lot = { _id: 'k', siddet: 'Normal' };

describe('yarım kalmış lotun planı ve kararı', () => {
  it('sınıf başına planı K0 tablolarından çıkarır', () => {
    const r = planHucreleri(500, 'II', temel, 'Normal');
    expect(r.map((x) => [x.c, x.p?.n, x.p?.ac, x.p?.re])).toEqual([['Kritik', 500, 0, 1], ['Majör', 50, 1, 2], ['Minör', 50, 3, 4]]);
  });

  it('sayılar girilmeden bekliyor, Ac içinde kabul, aşınca ret', () => {
    expect(lotTopla(temel, kayit).karar).toBe('Bekliyor');
    expect(lotTopla({ ...temel, bKr: 0, bMj: 1, bMn: 3 }, kayit)).toMatchObject({ karar: 'Kabul', siddet: 'Normal' });
    const ret = lotTopla({ ...temel, bKr: 0, bMj: 2, bMn: 0 }, kayit);
    expect(ret.karar).toBe('Ret');
    expect(ret.plan?.['Majör']).toEqual({ kod: 'H', n: 50, ac: 1, re: 2, aql: '1.0' });
    expect(retAciklamasi(ret)).toBe('Majör: 2 bulundu (Ac 1)');
  });

  it('sıkılık kayıttan gelir ve plana işler', () => {
    const siki: Lot = { _id: 'k', siddet: SIKI };
    expect([lotSikiligi(siki), lotSikiligi({ _id: 'k' })]).toEqual([SIKI, 'Normal']);
    expect(lotTopla({ ...temel, bKr: 0, bMj: 2, bMn: 3 }, siki)).toMatchObject({ siddet: SIKI, karar: 'Ret' });
  });

  it('eksik parti ve bulunan sayılarla kayıt gitmez', () => {
    expect(lotEksikleri({ N: 1 }).map((e) => e.adim)).toEqual([0, 2]);
    expect(lotEksikleri({ ...temel, bKr: 0, bMj: 0, bMn: 0 })).toEqual([]);
    expect(lotKayitEngeli({ ...temel, N: 1, bKr: 0, bMj: 0, bMn: 0 }, kayit)).toContain('parti büyüklüğü');
    expect(lotKayitEngeli(temel, kayit)).toContain('uygunsuz sayısını');
    expect(lotKayitEngeli({ ...temel, bKr: 0, bMj: 0, bMn: 0 }, kayit)).toBeNull();
  });
});
