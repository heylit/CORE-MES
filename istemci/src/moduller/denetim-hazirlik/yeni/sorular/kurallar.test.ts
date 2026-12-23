import { describe, expect, it } from 'vitest';
import { AZAMI_SORU, bosSoru, formaCevir, govdeyeCevir, hatalari, maddeMetni, tasi, yapistirilaniOku } from './kurallar.ts';

describe('soru taslağı kuralları', () => {
  it('forma çevirip geri çevirmek soruyu değiştirmez; bütünüyle boş satır kaydedilmez', () => {
    const l = [{ metin: 'Örnek soru', maddeler: [{ belge: 'iso9001' as const, madde: '8.4' }, { belge: 'eydep' as const, madde: 'Altyapı' }] }, { metin: 'İkinci', maddeler: [] }];
    expect(govdeyeCevir([bosSoru('  '), ...formaCevir(l), bosSoru()])).toEqual(l);
    expect(maddeMetni(l[0]!.maddeler)).toBe('ISO 9001 8.4 · EYDEP Altyapı');
  });

  it('yalnız maddesi olan satır, uzun soru ve fazla soru hatadır; boş satır hata değildir', () => {
    expect(hatalari([bosSoru(), bosSoru('', { as9100: '8.1' }), bosSoru('x'.repeat(501)), bosSoru('Soru', { iso27001: '9'.repeat(21) })])).toEqual({
      'sorular.1.metin': 'Maddesi yazılan sorunun metni boş olamaz.', 'sorular.2.metin': 'Soru en çok 500 karakter olur.', 'sorular.3.iso27001': 'En çok 20 karakter olur.',
    });
    const cok = Array.from({ length: AZAMI_SORU + 1 }, (_, i) => bosSoru(`S${String(i)}`));
    expect(Object.keys(hatalari(cok))).toEqual(['sorular']);
    expect(hatalari([...cok.slice(1), bosSoru()])).toEqual({});
  });

  it('Excel satırı soru ve maddelere ayrılır; ilk sütunu boş satır sayılır, sessizce düşmez', () => {
    const r = yapistirilaniOku('Birinci soru\t8.4\t\t\tAltyapı\r\n\t8.5\r\n\r\n"İki satırlı\nsoru"\r\n');
    expect(govdeyeCevir(r.sorular)).toEqual([
      { metin: 'Birinci soru', maddeler: [{ belge: 'iso9001', madde: '8.4' }, { belge: 'eydep', madde: 'Altyapı' }] }, { metin: 'İki satırlı soru', maddeler: [] },
    ]);
    expect(r.atlanan).toBe(1);
    expect(yapistirilaniOku('')).toEqual({ sorular: [], atlanan: 0, baslik: false, taninmayan: [] });
  });

  it('Excel\'in başlık satırı soru olmaz; başlığa benzeyen soru cümlesi eklenir', () => {
    const r = yapistirilaniOku('SORU\tISO 9001\nSoru listesi güncel mi?\t8.4');
    expect([r.baslik, r.atlanan, r.sorular.map((x) => x.metin)]).toEqual([true, 0, ['Soru listesi güncel mi?']]);
  });

  it('başlıkta belge adı varsa sütun sırası önemsizdir; tanınmayan sütun söylenir, belge adı yoksa sıra geçerlidir', () => {
    const r = yapistirilaniOku('Soru\tAS 9100 D\tNot\tISO 9001:2015\nBir\t8.1.4\taçıklama\t8.4');
    expect(govdeyeCevir(r.sorular)).toEqual([{ metin: 'Bir', maddeler: [{ belge: 'iso9001', madde: '8.4' }, { belge: 'as9100', madde: '8.1.4' }] }]);
    expect(r.taninmayan).toEqual(['Not']);
    expect(govdeyeCevir(yapistirilaniOku('Soru\tMadde\nBir\t8.4').sorular)[0]?.maddeler).toEqual([{ belge: 'iso9001', madde: '8.4' }]);
  });

  it('taşıma komşuyla yer değiştirir, uçta bir şey yapmaz', () => {
    expect([tasi(['a', 'b', 'c'], 1, -1), tasi(['a', 'b', 'c'], 1, 1), tasi(['a', 'b'], 0, -1), tasi(['a', 'b'], 1, 1)]).toEqual([['b', 'a', 'c'], ['a', 'c', 'b'], ['a', 'b'], ['a', 'b']]);
  });
});
