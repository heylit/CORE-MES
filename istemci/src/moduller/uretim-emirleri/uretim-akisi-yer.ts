import type { UretimAkisiSatiri, UretimAkisiYeri, UretimAkisiYerleriCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiYerTuru, UretimAkisiYerYonu } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';

// 4248 D6 (4218 ek 1 A2, STK-UA1..5): Giren/Nereden/Çıkan/Nereye hücresinin saf kuralları. Seçilen yer onaylanınca var olan komut
// çağrılır: Nereden Malzeme iste, Nereye iç Bırakınca teslim (madde 10), Nereye dış Fasona gönder. Sunucu her kuralı yeniden denetler.

export type AkisYeri = UretimAkisiYerleriCevabi['yerler'][number];
export type AkisOnayi = NonNullable<UretimAkisiYerleriCevabi['onay']>;

const TUR_ADI: Readonly<Record<UretimAkisiYerTuru, string>> = {
  istasyon: 'İstasyon', depo: 'Depo', ara_alan: 'Ara alan', kabul: 'Kabul', fason: 'Dış', diger: 'Diğer',
};
export const yerMetni = (y: Pick<UretimAkisiYeri, 'tur' | 'ad' | 'rota'>): string => `${TUR_ADI[y.tur]} · ${y.ad}${y.rota ? ' (rota)' : ''}`;

// Hücre yalnız adımı olan üretim satırında seçilir; taslak ve emirsiz satır düz metindir.
export const yerSecilir = (s: UretimAkisiSatiri): boolean => s.asama === 'uretim' && s.adim !== null && s.emir !== null;

// Nereden'de yalnız depo (malzeme isteği depodan) ve başka istasyon (o istasyondan istenir) istenir. Adımın kendi istasyonundaki ve
// akış yerindeki (ara alan, rota giriş yeri) girdi sayımda oradan düşülür; istek açılmaz.
export function neredenPasifi(y: AkisYeri, onay: AkisOnayi | null): string | null {
  if (y.pasif !== null) return y.pasif;
  if (y.tur === 'depo') return null;
  if (y.tur === 'istasyon' && y.istasyonId !== null) return y.istasyonId === onay?.istasyonId ? 'Zaten bu istasyonda' : null;
  return 'Adım buradan kendisi tüketir';
}
export function nereyePasifi(y: AkisYeri, onay: AkisOnayi | null): string | null {
  if (y.pasif !== null) return y.pasif;
  if (y.tur === 'fason') return onay?.fasonIsEmriId == null ? 'Fason adımı bulunamadı' : null;
  return onay === null ? 'Adımın çıktısı yok' : null;
}

// Rota dışı iç hedef gerekçe ister (STK-UA4); fason hedefi rotanın kendisidir.
export const gerekceGerekir = (yon: UretimAkisiYerYonu, y: AkisYeri): boolean => yon === 'nereye' && y.tur !== 'fason' && !y.rota;

// Seçimden sonra Onayla'nın önce gösterdiği miktar: Nereye'de istasyondaki serbest çıktı, fasonda çıkan adet; Nereden'de boş (eksik
// sunucuda hesaplanmaz, kişi yazar).
export function ilkMiktar(yon: UretimAkisiYerYonu, y: AkisYeri, onay: AkisOnayi | null, cikan: number | null): string {
  if (yon === 'nereden') return '';
  if (y.tur === 'fason') return cikan === null ? '' : String(cikan);
  return onay?.serbest != null && Number(onay.serbest) > 0 ? onay.serbest : '';
}

export interface OnayGirdisi { yon: UretimAkisiYerYonu; satir: UretimAkisiSatiri; yer: AkisYeri; onay: AkisOnayi | null; miktar: string; gerekce: string; kimlik: string }
export type OnayIstegi = { yol: string; govde: Record<string, unknown> };
export type OnayHatasi = Partial<Record<'miktar' | 'gerekce' | 'genel', string>>;

const miktarCoz = (m: string): string | null => {
  const d = m.trim().replace(',', '.');
  return /^\d+(\.\d{1,3})?$/.test(d) && Number(d) > 0 ? d : null;
};

export function onayHatalari(g: Pick<OnayGirdisi, 'yon' | 'yer' | 'onay' | 'miktar' | 'gerekce'>): OnayHatasi {
  const h: OnayHatasi = {};
  const fason = g.yon === 'nereye' && g.yer.tur === 'fason';
  const m = miktarCoz(g.miktar);
  if (m === null) h.miktar = 'Sıfırdan büyük miktar yazın.';
  else if (fason && !/^\d+$/.test(m)) h.miktar = 'Fasona tam adet gönderilir.';
  if (gerekceGerekir(g.yon, g.yer) && g.gerekce.trim().length < 3) h.gerekce = 'Rota dışı: gerekçe yazın (en az 3 karakter).';
  const pasif = g.yon === 'nereden' ? neredenPasifi(g.yer, g.onay) : nereyePasifi(g.yer, g.onay);
  if (pasif !== null) h.genel = pasif;
  return h;
}

// Hatasız girdiden komutun yolu ve gövdesi; hata varsa null.
export function onayIstegi(g: OnayGirdisi): OnayIstegi | null {
  const { satir, yer, onay } = g;
  if (Object.keys(onayHatalari(g)).length > 0 || onay === null || satir.emir === null || satir.adim === null) return null;
  const miktar = miktarCoz(g.miktar)!;
  if (g.yon === 'nereden') {
    const kaynak = yer.tur === 'istasyon' && yer.istasyonId !== null ? { kaynakIstasyonId: yer.istasyonId } : {};
    return {
      yol: '/stok/malzeme-istekleri/ac',
      govde: { malzemeId: onay.malzemeId, miktar, istasyonId: onay.istasyonId, uretimEmriId: satir.emir.id, not: null, kaynakKimligi: g.kimlik, ...kaynak },
    };
  }
  if (yer.tur === 'fason') {
    return { yol: `/adimli-emirler/${String(satir.emir.id)}/is-emirleri/${String(onay.fasonIsEmriId)}/fason-gidis`, govde: { adet: Number(miktar) } };
  }
  if (onay.kaynakKonumId === null) return null;
  return {
    yol: '/stok/teslimler/gonder',
    govde: {
      malzemeId: onay.malzemeId, miktar, statuId: onay.statuId, kaynak: { konumId: onay.kaynakKonumId },
      hedef: yer.konumId !== null ? { konumId: yer.konumId } : { istasyonId: yer.istasyonId },
      uretimEmriId: satir.emir.id, birak: true, not: null, kaynakKimligi: g.kimlik,
      akis: { isEmriId: satir.adim.id, gerekce: gerekceGerekir('nereye', yer) ? g.gerekce.trim() : null },
    },
  };
}

// Onaylanan son işlemin hali (hücrede küçük yazı) ve Geri al'ı. Teslim hareketi Stok'un geri alma ucuyla, açık istek iptalle geri alınır;
// fasonun geri alma ucu yoktur (D4).
export function islemMetni(yon: UretimAkisiYerYonu, i: NonNullable<UretimAkisiSatiri['nereden']>['islem']): string | null {
  if (i === null) return null;
  if (i.tur === 'istek') return i.durum === 'istendi' ? 'İstendi' : 'Teslim alındı';
  return yon === 'nereye' && i.durum === 'alindi' ? 'Taşındı' : i.durum === 'yolda' ? 'Yolda' : 'Teslim alındı';
}
export type GeriAlma = { tur: 'hareket'; id: number } | { tur: 'istek'; id: number };
export function geriAlma(i: NonNullable<UretimAkisiSatiri['nereden']>['islem'], yetki: { geriAl: boolean; istekIptal: boolean }): GeriAlma | null {
  if (i === null) return null;
  if (i.tur === 'teslim') return i.hareketId !== null && yetki.geriAl ? { tur: 'hareket', id: i.hareketId } : null;
  if (i.tur === 'istek') return i.durum === 'istendi' && yetki.istekIptal ? { tur: 'istek', id: i.id } : null;
  return null;
}
