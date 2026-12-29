import { describe, expect, it } from 'vitest';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { emreGoreSirala, grupToplami, grupYolu } from './uretim-akisi-grup.ts';

const BOS: Omit<UretimAkisiSatiri, 'id' | 'zaman' | 'asama' | 'islem' | 'sonuc'> = {
  emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sahip: null, neden: null,
  giren: null, nereden: null, cikan: null, nereye: null,
};
const satir = (id: string, emir: string | null, op: number | null, saglam: number | null, hurda: number | null, sonuc: UretimAkisiSatiri['sonuc'] = 'yazildi'): UretimAkisiSatiri => ({
  ...BOS, id, zaman: '2026-12-06T08:00:00Z', asama: 'uretim', islem: 'Çalışma', sonuc, saglam, hurda,
  emir: emir === null ? null : { id: 1, no: emir }, adim: op === null ? null : { id: op, opNo: op, ad: `ORN Op${String(op)}` },
});

describe('Üretim akışı emre göre (4248 E2)', () => {
  const l = [
    satir('a', 'ORN-UE-10', 20, 5, 1, 'reddedildi'),
    satir('b', 'ORN-UE-10', 20, 18, 1),
    satir('c', null, null, null, null),
    satir('d', 'ORN-UE-9', 10, 30, 0),
    satir('e', 'ORN-UE-10', 10, 22, 1),
    satir('f', 'ORN-UE-10', 10, 20, 2, 'engel_asildi'),
    satir('g', 'ORN-UE-10', null, null, null),
    satir('h', 'ORN-UE-10', 10, 4, 0, 'geri_alindi'),
    satir('n', 'ORN-UE-10', 10, -4, 0),
  ];

  it('emir numarasına (sayısal), sonra operasyon sırasına dizer; emirsiz satır sonda, grup içinde gelen sıra korunur', () => {
    expect(emreGoreSirala(l).map((s) => s.id)).toEqual(['d', 'g', 'e', 'f', 'h', 'n', 'a', 'b', 'c']);
  });

  it('yol emir > operasyon; adımsız satır "Emir kaydı" altında', () => {
    expect(grupYolu(l[1]!)).toEqual(['ORN-UE-10', 'OP 20 ORN Op20']);
    expect(grupYolu(l[6]!)).toEqual(['ORN-UE-10', 'Emir kaydı']);
    expect(grupYolu(l[2]!)).toEqual(['Emirsiz', 'Emir kaydı']);
  });

  it('operasyonda yalnız yazılmış (ve engeli aşılmış) adetler toplanır; kayıt sayısı bütün satırlardır', () => {
    expect(grupToplami(l, ['ORN-UE-10', 'OP 10 ORN Op10'])).toEqual({ saglam: 42, hurda: 3, biten: null, kayit: 4 });
    expect(grupToplami(l, ['ORN-UE-10', 'OP 20 ORN Op20'])).toEqual({ saglam: 18, hurda: 1, biten: null, kayit: 2 });
  });

  it('bitirme satırı operasyonun toplamını taşır: sayımlarla bir daha toplanmaz; sayımı olmayan operasyonda ve geri alınan bitişte de doğru', () => {
    const bitis = (id: string, op: number, saglam: number, sonuc: UretimAkisiSatiri['sonuc'] = 'yazildi') => ({ ...satir(id, 'ORN-UE-1', op, saglam, null, sonuc), bitis: '2026-12-06T09:00:00Z' });
    const k = [satir('a', 'ORN-UE-1', 10, 4, null), satir('b', 'ORN-UE-1', 10, 5, null), bitis('c', 10, 9), bitis('d', 10, 7, 'geri_alindi'), bitis('e', 20, 8)];
    expect(grupToplami(k, ['ORN-UE-1', 'OP 10 ORN Op10'])).toMatchObject({ saglam: 9, kayit: 4 });
    expect(grupToplami(k, ['ORN-UE-1', 'OP 20 ORN Op20'])).toMatchObject({ saglam: 8 });
    expect(grupToplami(k, ['ORN-UE-1'])).toMatchObject({ biten: 8 });
  });

  it('emirde hurda toplanır, biten son operasyonun sağlamıdır', () => {
    expect(grupToplami(l, ['ORN-UE-10'])).toMatchObject({ hurda: 4, biten: 18, kayit: 7 });
    expect(grupToplami(l, ['Emirsiz'])).toMatchObject({ hurda: 0, biten: null, kayit: 1 });
  });
});
