import type { SahteKopru } from './sahte-kopru.ts';

// 4172-2 sahte köprü: seçim listeleri ve kurlar (ORN- veri). Testler `sozluk` nesnesini değiştirerek cevabı ayarlar; durum 200 dışıysa
// bütün sözlük uçları o durumla döner. Proje listesi `projeSayfasi` boyunda sayfalanır (since = son ref).
export interface SahteSozluk {
  durum: number;
  odemePlanlari: unknown[];
  masrafMerkezleri: unknown[];
  dovizler: unknown[];
  // tarih (YYYY-AA-GG) -> o güne kadarki son kurlar; yoksa boş liste.
  kurlar: (tarih: string | null) => unknown[];
  projeler: { ref: number; code: string; name: string; active: number; modified: string | null }[];
  projeSayfasi: number;
  istenenler: string[];
}

export function sahteSozlukKur(s: SahteKopru): SahteSozluk {
  const z: SahteSozluk = {
    durum: 200,
    odemePlanlari: [{ ref: 5, code: 'ORN-30G', name: 'ORN 30 gün', active: 0, workDays: 0, lines: [{ lineNo: 1, afterDays: 30, absDate: null }] }],
    masrafMerkezleri: [{ ref: 3, code: 'ORN-MM1', name: 'ORN Merkez', specode: null, active: 0 }],
    dovizler: [{ type: 1, code: 'USD', name: 'ORN dolar', symbol: '$', inUse: 1 }, { type: 20, code: 'EUR', name: 'ORN avro', symbol: null, inUse: 1 }],
    kurlar: (tarih) => [{ type: 1, date: tarih ?? '2026-12-03', rates: ['34.3', '34.4', null, '34.35'] }],
    projeler: [{ ref: 10, code: 'ORN-P1', name: 'ORN proje bir', active: 0, modified: '2026-12-01T08:00:00' }],
    projeSayfasi: 500,
    istenenler: [],
  };
  s.ekUclar.push((i, yanit) => {
    if (i.yontem !== 'GET') return false;
    const yollar: Record<string, () => unknown> = {
      '/api/Lookup/payplans': () => z.odemePlanlari,
      '/api/Lookup/costcenters': () => z.masrafMerkezleri,
      '/api/Lookup/currencies': () => z.dovizler,
      '/api/Lookup/exchangeRates': () => z.kurlar(i.sorgu.get('date')),
      '/api/Project/list': () => {
        const since = Number(i.sorgu.get('since') ?? '0');
        const sayfa = z.projeler.filter((p) => p.ref > since).sort((a, b) => a.ref - b.ref).slice(0, z.projeSayfasi);
        return { projects: sayfa, next: sayfa.length === z.projeSayfasi ? String(sayfa.at(-1)?.ref) : null };
      },
    };
    const f = yollar[i.yol];
    if (f === undefined) return false;
    z.istenenler.push(`${i.yol}${i.sorgu.size > 0 ? `?${i.sorgu.toString()}` : ''}`);
    if (z.durum !== 200) yanit(z.durum, { success: false, logicalRef: 0, error: 'ORN sahte hata', validate: null });
    else yanit(200, f());
    return true;
  });
  return z;
}
