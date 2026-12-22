import type { EpostaEki } from '../bildirim/disari.ts';
import type { TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';

// SAT-EP-1, SAT-EP-2 (4686): satın alma e-postasının ayrıntısı. Tutar, birim fiyat, gerekçe ve talep başlığı verilmez; birden çok tedarikçi firma alanında
// yan yana yazılır, kalem satırına girmez (firmayı göremeyen alıcıda yalnız firma alanı süzülür).
export type SatinAlmaVaryanti = 'talep' | 'teklif' | 'siparis' | 'siparis-degisikligi';
export interface OnayEpostasiGirdisi {
  varyant: SatinAlmaVaryanti | null;
  talep: Pick<TalepYazimi, 'ihtiyacTarihi' | 'oncelik'> & { kalemler: readonly { katalogId: string | null; ad: string; miktar: string | null; birim: string }[] };
  yapan: string | null;
  firmalar?: readonly string[];
  bagliKayit?: string | null;
  // Katalog kimliğinden malzeme kodu; kartsız kalemin kodu yoktur.
  kodlar: ReadonlyMap<string, string>;
}

const ONCELIK_ADI: Record<TalepYazimi['oncelik'], string> = { dusuk: 'Düşük', normal: 'Normal', acil: 'Acil' };
const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });

const kalemKodu = (k: { katalogId: string | null }, kodlar: ReadonlyMap<string, string>) => (k.katalogId === null ? null : kodlar.get(k.katalogId) ?? null);

export function onayEpostasi(g: OnayEpostasiGirdisi): NonNullable<EpostaEki['ayrinti']> {
  return {
    varyant: g.varyant, firma: [...new Set(g.firmalar ?? [])].join(', ') || null, bagliKayit: g.bagliKayit ?? null,
    sonTarih: g.talep.ihtiyacTarihi, oncelik: ONCELIK_ADI[g.talep.oncelik], islemYapan: g.yapan,
    kalemler: {
      basliklar: ['Malzeme', 'Miktar'],
      satirlar: g.talep.kalemler.map((k) => ({
        kod: kalemKodu(k, g.kodlar), ad: k.ad,
        hucreler: [k.miktar === null ? '-' : `${SAYI.format(Number(k.miktar))} ${k.birim}`],
      })),
    },
  };
}

// SAT-EP-2: talebi açana giden sipariş haberi. Satırın kendi termini yoksa siparişin beklenen teslimi geçer; satırlar tek güne geliyorsa
// tarih ayrıca yazılır.
export interface VerilenSiparis {
  no?: string | null | undefined; siparisNo: string; beklenenTeslim: string | null;
  satirlar: readonly { kalemId: string; miktar: string; birim: string; beklenenTeslim?: string | null | undefined }[];
}
export function siparisEpostasi(g: {
  siparisler: readonly VerilenSiparis[]; kalemler: readonly { id: string; katalogId: string | null; ad: string }[];
  firmalar: readonly string[]; yapan: string | null; kodlar: ReadonlyMap<string, string>;
}): NonNullable<EpostaEki['ayrinti']> {
  const satirlar = g.siparisler.flatMap((x) => x.satirlar.map((r) => ({ ...r, teslim: r.beklenenTeslim ?? x.beklenenTeslim })));
  const gunler = [...new Set(satirlar.map((x) => x.teslim))];
  const harita = new Map(g.kalemler.map((x) => [x.id, x]));
  return {
    firma: [...new Set(g.firmalar)].join(', ') || null, bagliKayit: g.siparisler.map((x) => x.no ?? x.siparisNo).filter(Boolean).join(', ') || null,
    sonTarih: gunler.length === 1 ? gunler[0]! : null, islemYapan: g.yapan,
    kalemler: {
      basliklar: ['Malzeme', 'Miktar', 'Beklenen teslim'],
      satirlar: satirlar.flatMap((r) => {
        const k = harita.get(r.kalemId);
        return k === undefined ? [] : [{ kod: kalemKodu(k, g.kodlar), ad: k.ad, hucreler: [`${SAYI.format(Number(r.miktar))} ${r.birim}`, r.teslim === null ? '-' : r.teslim.split('-').reverse().join('.')] }];
      }),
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
