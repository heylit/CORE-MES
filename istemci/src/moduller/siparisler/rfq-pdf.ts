import type { FormSablonIcerigi, FormSorusu, RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BelgeBolumu, BelgeModeli } from '../../ortak/pdf/index.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { EVET_HAYIR, ONERI, RFQ_DURUMU, RFQ_FORMU, SORU_DURUMU, agirlikliPuan, bolumBasligi } from './rfq-gorunum.ts';

// Kaydedilmiş RFQ formunun kağıdı: kaydın kendi soruları ve cevapları (şablon sonra değişse de belge aynı kalır).

const IMZALAR: Record<RfqFormTuru, string[]> = { rfq: ['Hazırlayan'], 'on-teknik': ['Değerlendiren', 'Onaylayan'], 'go-no-go': ['Karar veren'] };
const puanMetni = (p: number): string => p.toFixed(2).replace('.', ',');

function cevapDuz(q: FormSorusu, deger: string | null): string {
  if (deger === null) return 'Cevaplanmadı';
  if (q.tip === 'durum') return SORU_DURUMU[deger as keyof typeof SORU_DURUMU]?.etiket ?? deger;
  if (q.tip === 'evet-hayir') return EVET_HAYIR[deger as keyof typeof EVET_HAYIR] ?? deger;
  if (q.tip === 'puan') return `${deger} / 5 (ağırlık ${String(q.agirlik ?? '—')})`;
  return deger;
}

export function rfqFormBelgesi(
  rfq: RfqAyrintisi,
  tur: RfqFormTuru,
  kayit: { icerik: FormSablonIcerigi; cevaplar: Readonly<Record<string, { deger: string | null; not: string | null } | undefined>>; yazan: string | null; zaman: string; sablonSurum: number },
): BelgeModeli {
  const bolumler: BelgeBolumu[] = [];
  if (tur === 'rfq' && rfq.kalemler.length > 0) {
    bolumler.push({ tur: 'baslik', metin: 'Kalemler' }, {
      tur: 'tablo',
      sutunlar: [{ baslik: '#', oran: 0.4 }, { baslik: 'Kalem', oran: 3 }, { baslik: 'Miktar', oran: 1.2, hiza: 'sag' }, { baslik: 'Yıllık adet', oran: 1.1, hiza: 'sag' }, { baslik: 'Parti', oran: 1, hiza: 'sag' }],
      satirlar: rfq.kalemler.map((k) => [
        String(k.sira), k.malzemeKodu === null ? k.tanim : `${k.malzemeKodu} · ${k.tanim}`, `${miktarMetni(k.miktar)}${k.birim === null ? '' : ` ${k.birim}`}`,
        k.yillikAdet === null ? '—' : miktarMetni(k.yillikAdet), k.partiMiktari === null ? '—' : miktarMetni(k.partiMiktari),
      ]),
    });
  }
  for (const b of kayit.icerik.bolumler) {
    if (b.sorular.length === 0) continue;
    bolumler.push({ tur: 'baslik', metin: bolumBasligi(tur, b.anahtar) }, {
      tur: 'liste',
      satirlar: b.sorular.map((q) => ({ etiket: q.metin, deger: cevapDuz(q, kayit.cevaplar[q.anahtar]?.deger ?? null), not: kayit.cevaplar[q.anahtar]?.not ?? null })),
    });
  }
  if (tur === 'go-no-go') {
    const { puan, oneri } = agirlikliPuan(kayit.icerik, kayit.cevaplar);
    bolumler.push({ tur: 'baslik', metin: 'Öneri' }, {
      tur: 'paragraf',
      metin: puan === null
        ? 'Puan verilen kriter yok; öneri hesaplanmadı.'
        : `Ağırlıklı puan ${puanMetni(puan)} / 5 · eşik ${kayit.icerik.esik === null ? '—' : puanMetni(Number(kayit.icerik.esik))}${oneri === null ? '' : ` · öneri ${ONERI[oneri]}`}. Öneri bağlamaz; kararı yetkili verir.`,
    });
  }
  return {
    baslik: RFQ_FORMU[tur].baslik,
    altBaslik: `${rfq.no} · ${rfq.firmaAd ?? `Firma ${String(rfq.firmaId)}`} · ${rfq.konu}`,
    bilgiler: [
      { etiket: 'Müşteri RFQ no', deger: rfq.musteriRfqNo ?? '—' },
      { etiket: 'RFQ durumu', deger: RFQ_DURUMU[rfq.durum].etiket },
      { etiket: 'Son yazan', deger: kayit.yazan ?? '—' },
      { etiket: 'Kayıt zamanı', deger: zamanMetni(kayit.zaman) },
      { etiket: 'Şablon sürümü', deger: String(kayit.sablonSurum) },
    ],
    bolumler,
    imzalar: IMZALAR[tur],
    altBilgi: `CORE MES · ${rfq.no} · ${RFQ_FORMU[tur].baslik}`,
  };
}

export const rfqFormDosyaAdi = (rfq: RfqAyrintisi, tur: RfqFormTuru): string => `${rfq.no} ${RFQ_FORMU[tur].baslik}`;
