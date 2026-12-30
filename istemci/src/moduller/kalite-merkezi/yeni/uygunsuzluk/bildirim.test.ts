import { describe, expect, it } from 'vitest';
import { baslangicKaynagi, kaynaklariKur, kaynaktanDoldur } from './bildirim.ts';

const L = kaynaklariKur({
  emir: [{ _id: 'e1', no: 'ORN-E1', parcaNo: 'ORN-P1', parcaAdi: 'ORN mil', proje: 'ORN-PR' }, { _id: 'e2' }],
  lot: [{ _id: 'l1', lotNo: 'ORN-L1', parcaNo: 'ORN-P1' }, { _id: 'l2', lotNo: 'ORN-L9', parcaNo: 'ORN-P1', tip: 'reset' }],
  insp: [{ _id: 'i1', lot: 'ORN-L1', parcaNo: 'ORN-P2' }, { _id: 'i2', lot: 'ORN-L1', parcaNo: 'ORN-P1' }], ncr: [],
}, [{ no: 'ORN-P1', ad: 'ORN mil' }, { no: 'ORN-P3', ad: 'ORN flanş' }]);
const bul = (deger: string) => L.find((k) => k.deger === deger)!;

describe('bildirimin kaynağı (5365 KM8)', () => {
  it('emir, lot ve parça tek listededir; aynı lot numarası iki parçada iki seçenektir, tekrar ve numarasız kayıt girmez', () => {
    expect(L.map((k) => k.baslik)).toEqual(['ORN-E1 · ORN-P1 · ORN mil', 'Lot ORN-L1', 'Lot ORN-L1', 'ORN-P1 · ORN mil', 'ORN-P3 · ORN flanş']);
    expect(L.filter((k) => k.baslik === 'Lot ORN-L1').map((k) => k.alanlar.parcaNo)).toEqual(['ORN-P1', 'ORN-P2']);
  });

  it('seçilen boş alanları doldurur, kişinin yazdığı projeyi ezmez; parça kimliği her zaman seçilenindir', () => {
    const s = kaynaktanDoldur({ proje: 'ORN elle', parcaNo: 'ORN-ESKI' }, bul('e:ORN-E1'), new Set(['proje', 'parcaNo']));
    expect(s.degisen).toEqual({ emir: 'ORN-E1', parcaNo: 'ORN-P1', parcaAdi: 'ORN mil' });
  });

  it('başka parça seçilince önceki seçimden dolan emir ve proje boşalır, elle yazılan durur', () => {
    const elle = new Set(['tedarikci']);
    const ilk = kaynaktanDoldur({ tedarikci: 'ORN-T' }, bul('e:ORN-E1'), elle);
    const d = { tedarikci: 'ORN-T', ...ilk.degisen };
    const son = { ...d, ...kaynaktanDoldur(d, bul('p:ORN-P3'), ilk.elle).degisen };
    expect(son).toEqual({ tedarikci: 'ORN-T', emir: '', proje: '', parcaNo: 'ORN-P3', parcaAdi: 'ORN flanş' });
  });

  it('ön değerle gelen lot, revizyon ve emir başka parça seçilince boşalır; elle yazılıp seçilenin ezdiği alan artık elle sayılmaz', () => {
    const gelen = { lot: 'ORN-L1', rev: 'B', emir: 'ORN-E1', parcaNo: 'ORN-P1', tanim: 'ORN' };
    const s = kaynaktanDoldur(gelen, bul('p:ORN-P3'), new Set(['parcaNo', 'tanim']));
    expect({ ...gelen, ...s.degisen }).toEqual({ lot: '', rev: '', emir: '', parcaNo: 'ORN-P3', parcaAdi: 'ORN flanş', tanim: 'ORN' });
    expect([...s.elle]).toEqual(['tanim']);
  });

  it('açılışta gelen emir, yoksa lot, yoksa parça seçilidir; tanınmayan seçilmez', () => {
    expect(baslangicKaynagi({ emir: 'ORN-E1', parcaNo: 'ORN-P3' }, L)?.deger).toBe('e:ORN-E1');
    expect(baslangicKaynagi({ lot: 'ORN-L1', parcaNo: 'ORN-P2' }, L)?.alanlar.parcaNo).toBe('ORN-P2');
    expect(baslangicKaynagi({ parcaNo: 'ORN-P3' }, L)?.deger).toBe('p:ORN-P3');
    expect(baslangicKaynagi({ parcaNo: 'ORN-YOK' }, L)).toBeUndefined();
  });
});
