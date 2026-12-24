import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import type { FormBandi, FormKagidi } from './satin-alma-form-pdf.ts';
import type { KmUygunlukIcerigi, KmUygunlukSevki } from './sozlesme/kalite-merkezi-belge-kaydi.ts';

// 4877 D4a: uygunluk belgesi (CoC). Beyan maddeleri Formlar'daki KF-20 ile aynıdır; sapma maddesi kayıttan yazılır. Saf: DOM, ağ ve saat yok.
export const UYGUNLUK_BASLIGI = 'UYGUNLUK BELGESİ';
const dolu = (v: string | null): string => (v === null || v.trim() === '' ? 'Yok' : v.trim());
export const uygunlukBeyani = (sapmalar: readonly string[]): string[] => [
  'Ürünler sipariş, resim ve spesifikasyon gereksinimlerine uygun üretilmiş ve muayene edilmiştir.',
  'Muayene, test ve ilk parça kayıtları saklanmaktadır, talep halinde sunulur.',
  sapmalar.length === 0 ? 'Onaylı sapma yoktur.' : `Onaylı sapma: ${sapmalar.join('; ')}.`,
  'Ürünler sahte parça içermez; elektronik komponentler yetkili kaynaktan temin edilmiştir.',
];
export const sevkAdedi = (s: Pick<KmUygunlukSevki, 'adet'>): string => (s.adet === null ? 'Yok' : s.adet.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ','));

export function uygunlukKagidi(f: KmUygunlukIcerigi & { kalemId: number }, belge: { no: string; tarih: string; kisi: string }, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi {
  const sevk = f.sevkler.find((s) => s.kalemId === f.kalemId)!;
  return {
    belgeAdi: `${UYGUNLUK_BASLIGI} ${belge.no}`, baslik: UYGUNLUK_BASLIGI, bant, logo,
    kunye: [['Belge no', belge.no], ['Üretim emri', f.emirNo], ['Tarih', belgeTarihi(belge.tarih)]],
    giris: [{ tur: 'kutular', kutular: [
      { baslik: 'Müşteri', ogeler: [{ tur: 'ad', metin: dolu(sevk.musteri) }, { tur: 'bilgi', satirlar: [['Sipariş no', dolu(sevk.siparisNo)]] }] },
      { baslik: 'Sevk', ogeler: [{ tur: 'bilgi', satirlar: [['İrsaliye no', dolu(sevk.irsaliyeNo)], ['Sevk tarihi', belgeTarihi(sevk.tarih)], ['Üretici', dolu(f.kurum)]] }] },
    ] }],
    sutunlar: [{ baslik: 'Parça no', genislik: 24 }, { baslik: 'Parça adı', genislik: 28 }, { baslik: 'Revizyon', genislik: 12, hiza: 'orta' }, { baslik: 'Miktar', genislik: 12, hiza: 'orta' }, { baslik: 'Emrin lotları', genislik: 24 }],
    satirlar: [{ hucreler: [f.parcaNo, f.parcaAd, dolu(f.revizyon), sevkAdedi(sevk), dolu(f.lotlar.join(', '))] }],
    toplamEtiketSutunu: 1, toplamlar: [],
    alt: [
      { tur: 'kutular', kutular: [{ baslik: 'Beyan', ogeler: [{ tur: 'liste', maddeler: uygunlukBeyani(f.sapmalar), numarali: true }] }] },
      { tur: 'kutular', kutular: [{ baslik: 'Dayanak raporlar', ogeler: [{ tur: 'satir', metin: dolu(f.raporlar.join(', ')) }] }] },
      { tur: 'kutular', kutular: [
        { baslik: 'Hazırlayan', ogeler: [{ tur: 'bilgi', satirlar: [['Ad', belge.kisi], ['Tarih', belgeTarihi(belge.tarih)]] }] },
        { baslik: 'Yetkili kalite temsilcisi', ogeler: [{ tur: 'cerceve', yukseklik: 12, etiket: 'Ad, imza' }] },
      ] },
    ],
    devamAlt: 'Devamı sonraki sayfada',
  };
}
