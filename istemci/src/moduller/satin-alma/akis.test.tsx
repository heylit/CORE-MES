import { describe, expect, it } from 'vitest';
import type { SatinAlmaOzetiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { akislar, tedarikAkisi } from './akis.tsx';

const AN = Date.parse('2026-03-04T00:30:00+03:00');
const ozet = (ek: Partial<SatinAlmaOzetiCevabi>) => ({ gecikenTeslim: 0, buHaftaGelecekTeslim: 0, ...ek }) as SatinAlmaOzetiCevabi;

describe('satın alma akışı (5699 D3)', () => {
  it('geciken, bugün ve bu hafta gelecek sipariş; gün tesis gününden sayılır (K30)', () => {
    const v = tedarikAkisi(ozet({ gecikenTeslim: 1, buHaftaGelecekTeslim: 2, teslimler: [{ id: 11, no: 'SP-1', termin: '2026-02-27' }, { id: 12, no: 'SP-2', termin: '2026-03-04' }, { id: 13, no: 'SP-3', termin: '2026-03-10' }] }), AN);
    expect(v.satirlar.map((s) => [s.ad, s.alt, s.ton, s.not, s.yol])).toEqual([
      ['SP-1', '5 gün geçti', 'dikkat', 'Termin 27.02.2026', '/satin-alma/siparisler?siparis=11'],
      ['SP-2', 'Bugün', 'uyari', 'Termin 04.03.2026', '/satin-alma/siparisler?siparis=12'],
      ['SP-3', '6 gün kaldı', 'olagan', 'Termin 10.03.2026', '/satin-alma/siparisler?siparis=13'],
    ]);
    expect(v.satirlar.every((s) => s.cubuklar[0]!.son > s.cubuklar[0]!.bas)).toBe(true);
    expect(v.satirlar[2]!.cubuklar[0]!.son).toBeLessThanOrEqual(v.son);
  });

  it('kesilen listede kaç siparişin yazılmadığı son satırdadır (T19)', () => {
    const teslimler = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, no: `SP-${String(i)}`, termin: '2026-02-01' }));
    const v = tedarikAkisi(ozet({ gecikenTeslim: 23, buHaftaGelecekTeslim: 4, teslimler }), AN);
    expect(v.satirlar).toHaveLength(21);
    expect(v.satirlar.at(-1)).toMatchObject({ alt: '7 sipariş daha', not: '23 geciken, 4 bu hafta gelecek', yol: '/satin-alma/siparisler?durum=geciken', dugme: 'Listeyi aç' });
    // Gecikenlerin hepsi yazılmışsa kalan yalnız bu haftanındır.
    expect(tedarikAkisi(ozet({ gecikenTeslim: 20, buHaftaGelecekTeslim: 4, teslimler }), AN).satirlar.at(-1)).toMatchObject({ alt: '4 sipariş daha', yol: '/satin-alma/siparisler?durum=hafta' });
  });

  it('listeyi göndermeyen eski sunucuda "yok" denmez; boş listede denir', () => {
    expect(tedarikAkisi(ozet({ gecikenTeslim: 3 }), AN)).toMatchObject({ satirlar: [], bos: 'Teslim listesi okunamadı.' });
    expect(tedarikAkisi(ozet({ teslimler: [] }), AN)).toMatchObject({ satirlar: [], bos: 'Geciken ya da bu hafta gelecek sipariş yok.' });
  });

  it('bölümü okuyan, yazan ve onaylayan görür (sunucunun listeyi verdiği üç yetki)', () => {
    expect(akislar.map(({ islem, veya }) => [islem, ...(veya ?? [])].sort())).toEqual([['satin-alma.oku', 'satin-alma.onayla', 'satin-alma.yaz']]);
  });
});
