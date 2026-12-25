import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import type { FormBandi, FormKagidi, KalemSatiri } from './satin-alma-form-pdf.ts';
import type { KmOlcumRaporu, KmRaporSatiri } from './sozlesme/kalite-merkezi-belge-kaydi.ts';

// 4877 D4a: Ölçüm Raporu. Müşteriye giden kâğıttır: karar bekleyenler ve çıkarma nedeni kâğıda girmez, kayıtta durur. Saf: DOM, ağ ve saat yok.
export const OLCUM_RAPORU_BASLIGI = 'ÖLÇÜM RAPORU';

const NITEL = { gecer: 'Geçer', gecmez: 'Geçmez' } as const;
const virgullu = (v: string | null): string | null => (v === null ? null : v.replace('.', ','));
export const raporDegeri = (s: Pick<KmRaporSatiri, 'son'>): string => (s.son === null ? 'Ölçülmedi' : s.son.nitel !== null ? NITEL[s.son.nitel] : virgullu(s.son.deger) ?? '');
export function raporSiniri(s: Pick<KmRaporSatiri, 'alt' | 'ust'>): string {
  const alt = virgullu(s.alt), ust = virgullu(s.ust);
  return alt !== null && ust !== null ? `${alt} – ${ust}` : alt !== null ? `en az ${alt}` : ust !== null ? `en çok ${ust}` : 'Geçer / geçmez';
}
// Birden çok ölçümde hepsinin aralığı: son değer uygunken öncekilerden biri sınır dışıysa kâğıtta görünür.
export const raporAraligi = (s: Pick<KmRaporSatiri, 'adet' | 'enAz' | 'enCok'>): string =>
  (s.adet < 2 ? '' : s.enAz === null || s.enCok === null ? `${String(s.adet)} ölçüm` : `${virgullu(s.enAz)!} – ${virgullu(s.enCok)!}`);
export const raporSonucu = (s: Pick<KmRaporSatiri, 'son'>): string => (s.son === null ? '—' : s.son.uygun ? 'Uygun' : 'Uygun değil');
// Sonuç son ölçümdendir; önceki ölçümlerden biri sınır dışıysa sonucun yanında yazar.
const kagitSonucu = (s: KmRaporSatiri): string => [raporSonucu(s), s.oncekiDisi === 0 ? '' : `önceki ${String(s.oncekiDisi)} ölçüm sınır dışı`].filter(Boolean).join(', ');

export function olcumRaporuKagidi(r: KmOlcumRaporu, belge: { no: string; tarih: string; kisi: string }, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi {
  const resimler = new Map(r.satirlar.map((s) => [`${s.resim}|${s.revizyon ?? ''}`, `${s.resim}${s.revizyon === null ? '' : `, Rev ${s.revizyon}`}`]));
  const cokResim = resimler.size > 1;
  const satirlar: KalemSatiri[] = r.satirlar.map((s) => ({
    hucreler: [String(s.no), s.nominal, raporSiniri(s), raporDegeri(s), raporAraligi(s), s.son?.alet ?? '', kagitSonucu(s)],
    altlar: [
      null,
      [s.kritik ? 'Kritik' : '', s.kaldirildi ? 'Resimden kaldırıldı' : '', cokResim ? resimler.get(`${s.resim}|${s.revizyon ?? ''}`)! : ''].filter(Boolean).join(' · ') || null,
      null,
      s.son === null ? null : belgeTarihi(s.son.zaman),
      s.adet > 1 && s.enAz !== null ? `${String(s.adet)} ölçüm` : null,
      s.son?.kisi ?? null,
      null,
    ],
  }));
  const ozet: [string, string][] = [
    ['Ölçü sayısı', String(r.satirlar.length)], ['Ölçülmedi', String(r.olculmemis)], ['Uygun değil', String(r.sinirDisi)],
    ...(r.oncekiDisi === 0 ? [] : [['Önceki ölçümü sınır dışı', `${String(r.oncekiDisi)} ölçü`] as [string, string]]),
    ...(r.yanlisYazim === 0 ? [] : [['Yanlış yazılıp düşürülen', `${String(r.yanlisYazim)} ölçüm`] as [string, string]]),
  ];
  return {
    belgeAdi: `${OLCUM_RAPORU_BASLIGI} ${belge.no}`, baslik: OLCUM_RAPORU_BASLIGI, bant, logo,
    kunye: [['Rapor no', belge.no], ['Üretim emri', r.emirNo], ['Tarih', belgeTarihi(belge.tarih)]],
    giris: [{ tur: 'kutular', kutular: [
      { baslik: 'Parça', ogeler: [{ tur: 'ad', metin: `${r.parcaNo} ${r.parcaAd}`.trim() }, { tur: 'bilgi', satirlar: [['Emir adedi', String(r.emirAdedi)], ['Teknik resim', [...resimler.values()].join('; ')]] }] },
      { baslik: 'Özet', ogeler: [{ tur: 'bilgi', satirlar: ozet }] },
    ] }],
    sutunlar: [
      { baslik: 'No', genislik: 6, hiza: 'orta' }, { baslik: 'Ölçü', genislik: 20 }, { baslik: 'Sınır', genislik: 15 }, { baslik: 'Ölçülen', genislik: 11, hiza: 'orta' },
      { baslik: 'Aralık', genislik: 14, hiza: 'orta' }, { baslik: 'Alet ve ölçen', genislik: 18 }, { baslik: 'Sonuç', genislik: 16, hiza: 'orta' },
    ],
    satirlar, toplamEtiketSutunu: 2, toplamlar: [],
    alt: [{ tur: 'kutular', kutular: [
      { baslik: 'Raporu çıkaran', ogeler: [{ tur: 'bilgi', satirlar: [['Ad', belge.kisi], ['Tarih', belgeTarihi(belge.tarih)]] }] },
      { baslik: 'Kalite onayı', ogeler: [{ tur: 'cerceve', yukseklik: 12, etiket: 'Ad, imza' }] },
    ] }],
    devamAlt: 'İmza sonraki sayfada',
  };
}
