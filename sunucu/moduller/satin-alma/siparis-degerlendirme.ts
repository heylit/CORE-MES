import type { Kalite, TeslimDurumu } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { degerlendirmeBekliyorMu, kaliteOnerisi, terminOnerisi } from './siparis-degerlendirme-kurallar.ts';
import type { SiparisDegerlendirmesiOkuma } from './sorgular.ts';

// 4509: siparişin değerlendirme görünümü (bekliyor mu, kayıt, pencere önerisi). Saf; talep okumasında her sipariş için kurulur.
export function siparisDegerlendirmesiKur(
  x: {
    beklenir: boolean; iptal: boolean; gercekTeslim: TeslimDurumu; kapatildi: boolean; termin: string | null; kalite: Kalite | null;
    satirlar: readonly { sonTeslimTarihi: string | null; beklenenTeslim: string | null }[];
  },
  kayit: SiparisDegerlendirmesiOkuma | null,
  adlar: ReadonlyMap<number, string>,
): SiparisDegerlendirmesi {
  return {
    bekliyor: degerlendirmeBekliyorMu({ beklenir: x.beklenir, iptal: x.iptal, degerlendirildi: kayit !== null, teslimDurumu: x.gercekTeslim, kapatildi: x.kapatildi }),
    kayit: kayit === null ? null : {
      fiyat: kayit.fiyat, vade: kayit.vade, termin: kayit.termin, kalite: kayit.kalite, dfYok: kayit.dfYok,
      puan: kayit.puan, notlar: kayit.notlar, degerlendirenAdi: adlar.get(kayit.degerlendirenKisiId) ?? `#${kayit.degerlendirenKisiId}`,
      zaman: kayit.zaman, surum: kayit.surum,
    },
    oneri: { termin: siparisTerminOnerisi(x.satirlar, x.termin), kalite: kaliteOnerisi(x.kalite) },
  };
}

// Satırın kendi termini yoksa siparişin termini geçer. Karşılaştırılabilen satır yoksa öneri yok; biri geç kaldıysa Uygun değil önerilir.
export function siparisTerminOnerisi(satirlar: readonly { sonTeslimTarihi: string | null; beklenenTeslim: string | null }[], termin: string | null): boolean | null {
  const sonuclar = satirlar.map((r) => terminOnerisi(r.sonTeslimTarihi, r.beklenenTeslim ?? termin)).filter((v): v is boolean => v !== null);
  return sonuclar.length === 0 ? null : sonuclar.every(Boolean);
}
