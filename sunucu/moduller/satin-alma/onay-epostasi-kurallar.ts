import type { EpostaEki } from '../bildirim/disari.ts';
import type { TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';

// SAT-EP-1 (4686): onay e-postasının ayrıntısı. Tutar, birim fiyat, gerekçe ve talep başlığı verilmez; birden çok tedarikçi firma alanında
// yan yana yazılır, kalem satırına girmez (firmayı göremeyen alıcıda yalnız firma alanı süzülür).
export type OnayVaryanti = 'talep' | 'teklif' | 'siparis' | 'siparis-degisikligi';
export interface OnayEpostasiGirdisi {
  varyant: OnayVaryanti;
  talep: Pick<TalepYazimi, 'ihtiyacTarihi' | 'oncelik'> & { kalemler: readonly { katalogId: string | null; ad: string; miktar: string | null; birim: string }[] };
  yapan: string | null;
  firmalar?: readonly string[];
  bagliKayit?: string | null;
  // Katalog kimliğinden malzeme kodu; kartsız kalemin kodu yoktur.
  kodlar: ReadonlyMap<string, string>;
}

const ONCELIK_ADI: Record<TalepYazimi['oncelik'], string> = { dusuk: 'Düşük', normal: 'Normal', acil: 'Acil' };
const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });

export function onayEpostasi(g: OnayEpostasiGirdisi): NonNullable<EpostaEki['ayrinti']> {
  return {
    varyant: g.varyant, firma: [...new Set(g.firmalar ?? [])].join(', ') || null, bagliKayit: g.bagliKayit ?? null,
    sonTarih: g.talep.ihtiyacTarihi, oncelik: ONCELIK_ADI[g.talep.oncelik], islemYapan: g.yapan,
    kalemler: {
      basliklar: ['Malzeme', 'Miktar'],
      satirlar: g.talep.kalemler.map((k) => ({
        kod: k.katalogId === null ? null : g.kodlar.get(k.katalogId) ?? null, ad: k.ad,
        hucreler: [k.miktar === null ? '-' : `${SAYI.format(Number(k.miktar))} ${k.birim}`],
      })),
    },
  };
}

// Siparişin satırları: ad talep kaleminden, miktar (değişiklikte birim de) siparişten; aynı kalemin payları ayrı satırdır.
export function siparisKalemleri<T extends { id: string; birim: string }>(
  kalemler: readonly T[], satirlar: readonly { kalemId: string; miktar: string; birim?: string }[],
): (T & { miktar: string })[] {
  const harita = new Map(kalemler.map((x) => [x.id, x]));
  return satirlar.flatMap((r) => { const kalem = harita.get(r.kalemId); return kalem === undefined ? [] : [{ ...kalem, miktar: r.miktar, birim: r.birim ?? kalem.birim }]; });
}
