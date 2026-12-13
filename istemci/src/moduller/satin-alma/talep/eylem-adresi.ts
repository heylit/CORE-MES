// 4417: talebin o anki adımına göre tek iş tuşu (Teklif al, Teklifi onayla, Siparişe çevir) ve gittiği sayfa. Tuş kendi akışı yazmaz.
// Hedef adresler yalnız bu dosyadadır: 4418'in teklif toplama sayfası (D4) ve Siparişler'in talep satırı (D6) birleşince YENI_SAYFALAR
// açılır; o güne kadar tuş merkezin talep adımına gider.
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';

export interface TalepEylemi { etiket: string; simge: SimgeAdi; adres: string }
export interface YeniSayfalar { teklifToplama: boolean; siparisSatiri: boolean }
export const YENI_SAYFALAR: YeniSayfalar = { teklifToplama: false, siparisSatiri: false };

const TEKLIF_ADIMI = ['taslak', 'teklif_isteniyor', 'degerlendirme'] as const;
const kimlik = (t: Pick<Talebim, 'id'>) => encodeURIComponent(t.id);
const merkez = (t: Pick<Talebim, 'id'>, bolum: 'rfq' | 'order') => `/satin-alma/talepler?talep=${kimlik(t)}&bolum=${bolum}`;

export function eylemAdresi(t: Pick<Talebim, 'id'>, tur: 'teklif' | 'onay' | 'siparis', yeni: YeniSayfalar = YENI_SAYFALAR): string {
  if (tur === 'onay') return `/satin-alma/onaylar?talep=${kimlik(t)}`;
  if (tur === 'teklif') return yeni.teklifToplama ? `/satin-alma/teklifler?talep=${kimlik(t)}&bolum=tedarikci-ekle` : merkez(t, 'rfq');
  return yeni.siparisSatiri ? `/satin-alma/siparisler?talep=${kimlik(t)}` : merkez(t, 'order');
}

// Talep onayındaki talep (4416, 4421) teklife geçemez; onayı Onaylar'dadır, burada tuş yoktur.
// Teklif ve sipariş adımı yazma (satin-alma.yaz), onay adımı onay işlemi (satin-alma.onayla) ister; işi olmayan tuş görmez.
// Onayda ve karar onaysızken hem yazan hem onaylayan "Teklifi onayla" görür; yalnız yazan görmez (onay başkasında).
export function talepEylemi(t: Pick<Talebim, 'id' | 'durum' | 'kararOnayli'>, islemler: readonly string[], yeni: YeniSayfalar = YENI_SAYFALAR): TalepEylemi | null {
  const yaz = islemler.includes('satin-alma.yaz');
  if ((TEKLIF_ADIMI as readonly string[]).includes(t.durum)) return yaz ? { etiket: 'Teklif al', simge: 'tag', adres: eylemAdresi(t, 'teklif', yeni) } : null;
  if (t.durum !== 'onayda') return null;
  if (t.kararOnayli === true) return yaz ? { etiket: 'Siparişe çevir', simge: 'cart', adres: eylemAdresi(t, 'siparis', yeni) } : null;
  return islemler.includes('satin-alma.onayla') ? { etiket: 'Teklifi onayla', simge: 'check', adres: eylemAdresi(t, 'onay', yeni) } : null;
}
