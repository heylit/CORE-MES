import type { Db } from '#cekirdek/db.ts';
import type { LogodakiDurum, LogodakiSatirlarCevabi, LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import { siparisDurumlari, siparisinLogoSatirBaglari, teklifLogoBeklenenleri } from '../siparisler/disari.ts';
import { satirinLogoOnayi, siparisinLogodakiHali, siparisLogodanFarkli, teklifinLogodakiHali, teklifLogodanFarkli } from './otomatik-alma/kurallar.ts';
import { logodakiKayitlar, type LogodakiKayit } from './otomatik-alma/sorgular.ts';

// 4635 D3-D4: satış belgesinin Logo'daki son okunan hali aynadan gelir; Logo'ya istek atılmaz ve hiçbir CORE durumu buna göre değişmez.
type Rozet = LogoRozetCevabi['durumlar'][number];

// Belgenin birden çok Logo fişi olabilir (teklif sürümleri); rozetin gösterdiği kaydın hali okunur. Kayıt no bilinmiyorsa ilk fiş.
const rozetinKaydi = (kayitlar: readonly LogodakiKayit[], kayitNo: string | null): LogodakiKayit | null =>
  kayitlar.find((k) => kayitNo === null || k.logoKayitNo === kayitNo) ?? null;

export async function logodakiDurumlar(db: Db, tur: 'satis-siparisi' | 'teklif', rozetler: readonly Rozet[]): Promise<Map<number, LogodakiDurum | null>> {
  const logoda = rozetler.filter((r) => r.durum === 'logoda');
  const idler = logoda.map((r) => r.id);
  const kayitlar = new Map<number, LogodakiKayit[]>();
  for (const k of await logodakiKayitlar(db, tur === 'teklif' ? 'satis-teklifi' : tur, idler)) kayitlar.set(k.coreId, [...(kayitlar.get(k.coreId) ?? []), k]);
  if (kayitlar.size === 0) return new Map(idler.map((id) => [id, null]));
  const secilen = logoda.map((r) => ({ id: r.id, k: rozetinKaydi(kayitlar.get(r.id) ?? [], r.kayitNo) }));
  if (tur === 'teklif') {
    const beklenenler = await teklifLogoBeklenenleri(db, idler);
    return new Map(secilen.map(({ id, k }) => {
      const hal = k === null ? null : teklifinLogodakiHali(k);
      const beklenen = k === null ? undefined : beklenenler.get(k.logoKayitNo);
      return [id, k === null || hal === null ? null
        : { hal, oneri: 0, sevkEdilemez: 0, farkli: beklenen !== undefined && teklifLogodanFarkli(beklenen, hal), okuma: k.okuma }];
    }));
  }
  const durumlar = await siparisDurumlari(db, idler);
  return new Map(secilen.map(({ id, k }) => {
    const ozet = k === null ? null : siparisinLogodakiHali(k);
    const core = durumlar.get(id);
    return [id, k === null || ozet === null ? null : { ...ozet, farkli: core !== undefined && siparisLogodanFarkli(core, ozet.hal), okuma: k.okuma }];
  }));
}

export async function siparisinLogodakiSatirlari(db: Db, siparisId: number, rozet: Rozet | null): Promise<LogodakiSatirlarCevabi> {
  if (rozet === null || rozet.durum !== 'logoda') return { logodaki: null, satirlar: [] };
  const k = rozetinKaydi(await logodakiKayitlar(db, 'satis-siparisi', [siparisId]), rozet.kayitNo);
  const baglar = await siparisinLogoSatirBaglari(db, siparisId);
  return {
    logodaki: rozet.logodaki ?? null,
    satirlar: (k?.satirlar ?? []).map((x) => ({
      satirId: baglar.get(x.ref) ?? null, kod: x.kod, miktar: x.miktar, sevkEdilen: x.sevkEdilen, kapali: x.kapali, iptal: x.iptal, onay: satirinLogoOnayi(x.onayDurumu),
    })),
  };
}
