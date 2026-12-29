// 4417: talebin o anki adımına göre tek iş tuşu (Teklif al, Teklifi onayla, Siparişe çevir) ve gittiği sayfa. Tuş kendi akışı yazmaz.
// 4443 (kullanıcı 13.12 12:32): Teklif al Teklifler sayfasına (talebin teklif toplama sayfası, 4418 D4), Siparişe çevir Siparişler sayfasına
// (talebin sipariş adımı) gider. Merkez adresteki ?talep=&bolum= ile talebi o sayfanın yolunda açar (bagla.ts acilisOku, hedefAdres).
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { verilecekOnay, type VerilecekOnay } from './onay-adimlari.ts';

export interface TalepEylemi { etiket: string; simge: SimgeAdi; adres: string }

const ONAY_TUSU: Record<VerilecekOnay, string> = { planlama: '1. onayı ver', onay: 'İncele ve onayla', beklemeden: 'Beklemeden onayla' };
const TEKLIF_ADIMI = ['taslak', 'teklif_isteniyor', 'degerlendirme'] as const;
const kimlik = (t: Pick<Talebim, 'id'>) => encodeURIComponent(t.id);

// 4665: talep onayı talebin sayfasında verilir; `donus` kararın ve geri tuşunun döneceği liste.
export const talepOnayiAdresi = (t: Pick<Talebim, 'id'>, donus: 'talepler' | 'onaylar'): string =>
  `/satin-alma/talepler?talep=${kimlik(t)}${donus === 'onaylar' ? '&donus=onaylar' : ''}`;

export function eylemAdresi(t: Pick<Talebim, 'id'>, tur: 'teklif' | 'onay' | 'siparis'): string {
  if (tur === 'onay') return `/satin-alma/onaylar?talep=${kimlik(t)}`;
  if (tur === 'teklif') return `/satin-alma/teklifler?talep=${kimlik(t)}&bolum=quotes`;
  return `/satin-alma/siparisler?talep=${kimlik(t)}&bolum=order`;
}

// Teklif ve sipariş adımı yazma (satin-alma.yaz), onay adımları onay işlemi (satin-alma.onayla) ister; işi olmayan tuş görmez.
// Talep 1. onayı (planlama) beklerken 2. onaycı yalnız gerekçeyle "Beklemeden onayla" görür.
// 4542 a: sıra 1. onayı ver > İncele ve onayla > Teklif al > Teklifi onayla > Siparişe çevir. Talep onayındaki talep (4416) teklife geçemez; onaycı
// "İncele ve onayla" ile talebin sayfasını açar, kararı oradaki bantta verir (4665). Reddedilen talep sahibindedir. 4577: dört göz açıkken talebi açan ya da talep eden kendi
// talebinde tuş görmez (sunucu da reddeder); kapalıyken görür, onayı dört gözsüz yazılır.
// Onayda ve karar onaysızken hem yazan hem onaylayan "Teklifi onayla" görür; yalnız yazan görmez (onay başkasında).
export function talepEylemi(t: Pick<Talebim, 'id' | 'durum' | 'kararOnayli' | 'talepOnayiReddi' | 'onayiKaldirildi' | 'benim' | 'kendiOnaylayamaz' | 'onayAdimlari'>, islemler: readonly string[]): TalepEylemi | null {
  const yaz = islemler.includes('satin-alma.yaz');
  if (t.durum === 'talep_onayda') {
    const onay = verilecekOnay(t, islemler);
    return onay !== null && (t.kendiOnaylayamaz ?? t.benim) !== true
      ? { etiket: ONAY_TUSU[onay], simge: 'check', adres: talepOnayiAdresi(t, 'talepler') } : null;
  }
  if ((TEKLIF_ADIMI as readonly string[]).includes(t.durum)) return yaz ? { etiket: 'Teklif al', simge: 'tag', adres: eylemAdresi(t, 'teklif') } : null;
  if (t.durum !== 'onayda') return null;
  if (t.kararOnayli === true) return yaz ? { etiket: 'Siparişe çevir', simge: 'cart', adres: eylemAdresi(t, 'siparis') } : null;
  return islemler.includes('satin-alma.onayla') ? { etiket: 'Teklifi onayla', simge: 'check', adres: eylemAdresi(t, 'onay') } : null;
}
