import { describe, expect, it } from 'vitest';
import type { OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { bosTaslak } from './on-rota-madde.ts';
import { bosOp } from './on-rota-taslak.ts';
import { excelSatiri, SATIR_TURU_BASLIGI, TEK_TABLO_SUTUNLARI, tekTabloYapistir } from './tek-tablo.ts';

// Örnek veri uydurmadır.
const S: OnRotaSecenekleriCevabi = {
  istasyonlar: [{ id: 1, kod: 'ORN-TRN', ad: 'Torna' }], makineler: [],
  operasyonTipleri: [{ id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 }, { id: 2, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: null }],
};
let n = 0;
const yeniAnahtar = () => { n += 1; return `x${String(n)}`; };
const d = { ops: [{ ...bosOp(10), operasyonTipiId: '1' }], maddeler: [{ ...bosTaslak('s1', 1), aciklama: 'ORN- var' }], s: S, yeniAnahtar };

describe('ön rota tek tablo Excel (4313 madde 7)', () => {
  it('"Satır türü" sütunu: operasyon ve madde satırları birlikte; tip adla ya da kodla, kritiklik adla; madde OP\'si "OP 20" yazısından', () => {
    const y = tekTabloYapistir([
      `${SATIR_TURU_BASLIGI}\tNo\tOP\tKritiklik\tTip / tür\tTanım / açıklama\tAyar (dk)`,
      'Operasyon\t20\t\t\tCNC torna\tORN ince torna\t15',
      'Madde\t5\tOP 20\t2 · Önemli\tÖlçü\tORN- çap\t',
      'Operasyon\t\t\t\tSRT\tORN ısıl\t',
    ].join('\n'), d);
    expect(y.baslikli).toBe(true);
    expect(y.satirlar.map((x) => x.tur)).toEqual(['op', 'madde', 'op']);
    const [o1, m, o2] = y.satirlar;
    expect(o1?.tur === 'op' && [o1.o.opNo, o1.o.operasyonTipiId, o1.o.tanim, o1.o.ayarDk, o1.o.istasyonId]).toEqual(['20', '1', 'ORN ince torna', '15', '']);
    expect(m?.tur === 'madde' && [m.t.maddeNo, m.t.kritiklik, m.t.operasyon, m.t.tur, m.t.aciklama]).toEqual(['5', '2', '20', 'Ölçü', 'ORN- çap']);
    expect(o2?.tur === 'op' && [o2.o.opNo, o2.o.sinif]).toEqual(['20', 'dis']);
    expect(y.satirlar.every((x) => x.neden === null)).toBe(true);
  });

  it('ayrı "Madde" sütunu satır türünü söyler; ikisi de yoksa madde alanı dolu satır maddedir; numarasız madde sıradaki no', () => {
    const a = tekTabloYapistir('OP\tMadde\tAçıklama\n30\t\tORN freze\n30\t7\tORN- bağlı madde', d);
    expect(a.satirlar.map((x) => (x.tur === 'op' ? `op ${x.o.opNo}` : `madde ${x.t.maddeNo} -> ${x.t.operasyon}`))).toEqual(['op 30', 'madde 7 -> 30']);
    const b = tekTabloYapistir('OP\tKritiklik\tAçıklama\n40\t\tORN op tanım\n40\tKritik\tORN- kritik madde', d);
    expect(b.satirlar.map((x) => (x.tur === 'op' ? `op ${x.o.opNo}` : `madde ${x.t.maddeNo} ${x.t.kritiklik} -> ${x.t.operasyon}`))).toEqual(['op 40', 'madde 2 1 -> 40']);
  });

  it('listede olmayan tip ve tanınmayan satır türü satırın nedenidir; liste dışı kritiklik ham kalır (ekran hatası)', () => {
    const y = tekTabloYapistir(`${SATIR_TURU_BASLIGI}\tNo\tTip / tür\tKritiklik\tAçıklama\nOperasyon\t50\tORN-YOK\t\t\nParça\t60\t\t\t\nMadde\t8\t\t37\tORN- eski`, d);
    expect(y.satirlar.map((x) => x.neden)).toEqual(['Operasyon tipi listede yok: ORN-YOK', 'Satır türü tanınmadı: Parça (Operasyon ya da Madde).', null]);
    expect(y.satirlar[2]?.tur === 'madde' && y.satirlar[2].t.kritiklik).toBe('37');
  });

  it('Excel satırı: satır türü önde, sayı sayı olarak, sorulmayan hücre boş; indirilen dosya geri yapıştırılınca aynı satırlar çıkar', () => {
    const deger: Partial<Record<string, string>> = { no: '20', tip: 'CNC torna', tanim: 'ORN ince torna', ayar: '15,5', istasyon: 'Torna' };
    const op = excelSatiri('op', (x) => deger[x] ?? null);
    expect(op.slice(0, 3)).toEqual(['Operasyon', 20, null]);
    expect(op[1 + TEK_TABLO_SUTUNLARI.findIndex((x) => x.anahtar === 'ayar')]).toBe(15.5);
    const madde = excelSatiri('madde', (x) => ({ no: '5', opBag: 'OP 20', kritiklik: '2 · Önemli', tanim: 'ORN- çap', istasyon: 'Torna' } as Partial<Record<string, string>>)[x] ?? null);
    const tsv = [[SATIR_TURU_BASLIGI, ...TEK_TABLO_SUTUNLARI.map((x) => x.baslik)], op, madde].map((r) => r.map((v) => (v === null ? '' : String(v).replace('.', ','))).join('\t')).join('\n');
    const y = tekTabloYapistir(tsv, d);
    expect(y.satirlar.map((x) => x.neden)).toEqual([null, null]);
    expect(y.satirlar[0]?.tur === 'op' && [y.satirlar[0].o.opNo, y.satirlar[0].o.operasyonTipiId, y.satirlar[0].o.ayarDk, y.satirlar[0].o.istasyonId]).toEqual(['20', '1', '15,5', '1']);
    expect(y.satirlar[1]?.tur === 'madde' && [y.satirlar[1].t.maddeNo, y.satirlar[1].t.operasyon, y.satirlar[1].t.kritiklik, y.satirlar[1].t.tezgah]).toEqual(['5', '20', '2', 'ORN-TRN']);
  });
});
