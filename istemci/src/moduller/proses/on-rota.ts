import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import {
  ON_ROTA_SINIF_ADLARI, type OnRotaAparati, type OnRotaDisTuru, type OnRotaDurumu, type OnRotaOlcumAleti, type OnRotaSertifikasi, type OnRotaSinifi,
  type OnRotaTakimi, type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { OnRotaOzeti } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { OperasyonGrubu } from '#paylasilan/sozlesme/istasyonlar.ts';
import { KONTROL_TIPI_KODU } from '#paylasilan/fason-kontrol.ts';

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
export const DIS_TUR_ADI: Readonly<Record<OnRotaDisTuru, string>> = {
  'isil-islem': 'Isıl işlem', 'yuzey-kaplama': 'Yüzey / kaplama', diger: 'Diğer', gkk: 'GKK (dış kontrol)', 'kaynaginda-muayene': 'Kaynağında muayene',
};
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

// Ön rota bütün operasyon türlerini taşır (4183): satırı operasyon tipi belirler. Sınıf, tezgâh ve takım yalnız talaşlı imalatta
// sorulur; diğer tiplerde sınıf tipten çıkar (sunucunun NC kuralı da tip grubuna bakar).
export const TALASLI_SINIFLAR: readonly OnRotaSinifi[] = ['torna', 'freze', 'bes-eksen', 'taslama', 'diger'];
const TEZGAH_SINIFI: Readonly<Record<string, OnRotaSinifi>> = {
  TRN: 'torna', KTR: 'torna', FRZ: 'freze', KFR: 'freze', DLM: 'freze', KLV: 'freze', IMM: 'bes-eksen', TSL: 'taslama', HON: 'taslama',
};
export interface TipOzeti { kod: string; grup: OperasyonGrubu }

// Sıra ve adlar sözleşmedeki OPERASYON_GRUP_ADLARI ile aynıdır; istemci sözleşmeyi değer olarak ithal etmez (zod), anahtarları tip denetler.
export const OPERASYON_GRUP_ADI: Readonly<Record<OperasyonGrubu, string>> = {
  KES: 'Kesim', SKL: 'Şekillendirme', TAL: 'Talaşlı imalat', KYN: 'Kaynak', ISL: 'Isıl işlem', YZY: 'Yüzey hazırlık', KAP: 'Kaplama',
  BOY: 'Boya', MRK: 'Markalama', MON: 'Montaj', KAL: 'Kalite kontrol', PAK: 'Paketleme ve sevk', FAS: 'Fason',
};
export const OPERASYON_GRUPLARI = Object.keys(OPERASYON_GRUP_ADI) as OperasyonGrubu[];

// Tipsiz eski satırda talaşlılık sınıftan okunur.
export function talasliMi(tip: TipOzeti | undefined, sinif: OnRotaSinifi): boolean {
  if (tip !== undefined) return tip.grup === 'TAL';
  return sinif === 'torna' || sinif === 'freze' || sinif === 'bes-eksen' || sinif === 'taslama';
}

// Isıl işlem, kaplama ve fason genelde dışarıda yapılır; kullanıcı Yer alanından değiştirir.
export const disariVarsayilan = (tip: TipOzeti): boolean => tip.grup === 'ISL' || tip.grup === 'KAP' || tip.grup === 'FAS';

export function tiptenSinif(tip: TipOzeti | undefined, disarida: boolean): OnRotaSinifi {
  if (disarida) return 'dis';
  if (tip === undefined) return 'diger';
  if (tip.grup === 'TAL') return TEZGAH_SINIFI[tip.kod] ?? 'diger';
  if (tip.grup === 'KAL') return 'olcum';
  if (tip.kod === 'CPK' || tip.kod === 'VBR') return 'capak';
  return 'diger';
}

export function tiptenDisTur(tip: TipOzeti | undefined): OnRotaDisTuru {
  if (tip?.grup === 'ISL') return 'isil-islem';
  // 4298: dışarıda seçilen GKK ve kaynağında muayene rotaya dış kontrol adımı olarak geçer.
  if (tip?.grup === 'KAL' && tip.kod === KONTROL_TIPI_KODU.gkk) return 'gkk';
  if (tip?.grup === 'KAL' && tip.kod === KONTROL_TIPI_KODU.kaynakta) return 'kaynaginda-muayene';
  if (tip?.grup === 'KAP' || tip?.grup === 'BOY' || tip?.grup === 'YZY') return 'yuzey-kaplama';
  return 'diger';
}

// Kart seçilince parçanın adı karttan gelir; ad ayrıca sorulmaz (4183).
export const karttanTanim = (k: { kod: string; ad: string }): string => (k.ad.trim() === '' ? k.kod : k.ad.trim()).slice(0, 200);
