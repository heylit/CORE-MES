import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import {
  ON_ROTA_SINIF_ADLARI, type OnRotaAparati, type OnRotaDisTuru, type OnRotaDurumu, type OnRotaOlcumAleti, type OnRotaSertifikasi, type OnRotaSinifi,
  type OnRotaTakimi, type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { OnRotaOzeti } from '#paylasilan/sozlesme/proses-on-rota.ts';

// Ön rota (3958) görünen adları; değerler sözleşmedendir.
export const ON_ROTA_DURUM: Record<OnRotaDurumu, { metin: string; ton: RozetTonu }> = {
  taslak: { metin: 'Taslak', ton: 'uyari' },
  onayli: { metin: 'Onaylı', ton: 'tamam' },
  aktarildi: { metin: 'Rotaya aktarıldı', ton: 'bilgi' },
};
export const SINIF_ADI: Readonly<Record<OnRotaSinifi, string>> = ON_ROTA_SINIF_ADLARI;
export const APARAT_ADI: Readonly<Record<OnRotaAparati, string>> = { mevcut: 'Mevcut', yeni: 'Yeni gerekli', gerekmez: 'Gerekmez', bilinmiyor: 'Bilinmiyor' };
export const TAKIM_ADI: Readonly<Record<OnRotaTakimi, string>> = { mevcut: 'Mevcut', yeni: 'Yeni gerekli', bilinmiyor: 'Bilinmiyor' };
export const TEMIN_ADI: Readonly<Record<OnRotaTeminTipi, string>> = { uretim: 'Üretim', alim: 'Alım', fason: 'Fason' };
export const DIS_TUR_ADI: Readonly<Record<OnRotaDisTuru, string>> = { 'isil-islem': 'Isıl işlem', 'yuzey-kaplama': 'Yüzey / kaplama', diger: 'Diğer' };
export const SERTIFIKA_ADI: Readonly<Record<OnRotaSertifikasi, string>> = {
  'en10204-3.1': 'EN 10204 3.1', 'en10204-3.2': 'EN 10204 3.2', fai: 'FAI (AS9102)', ppap: 'PPAP', 'rohs-reach': 'RoHS / REACH',
};
export const OLCUM_ADI: Readonly<Record<OnRotaOlcumAleti, string>> = { gerekli: 'Gerekli', gerekmez: 'Gerekmez', bilinmiyor: 'Bilinmiyor' };

// Makine birleşimi kısa: ilk iki kod ve kalan sayısı ("3 makine: M-01, M-04 +1").
export function makineOzeti(m: OnRotaOzeti['makineler']): string {
  if (m.length === 0) return '—';
  const ilk = m.slice(0, 2).map((x) => x.kod).join(', ');
  return `${String(m.length)} makine: ${ilk}${m.length > 2 ? ` +${String(m.length - 2)}` : ''}`;
}

const dk = (x: string): string => String(Number(x)).replace('.', ',');
// Süre özeti: ayar ve birim toplamı; girilmemiş operasyon varsa yanında sayısı (sıfır uydurulmaz).
export function sureOzeti(o: OnRotaOzeti): string {
  if (o.ayarDk === null && o.birimDk === null) return '—';
  const metin = `${o.ayarDk === null ? '—' : dk(o.ayarDk)} + ${o.birimDk === null ? '—' : dk(o.birimDk)}/adet dk`;
  return o.sureEksik > 0 ? `${metin} (${String(o.sureEksik)} op eksik)` : metin;
}
