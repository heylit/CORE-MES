// 4417: talebin o anki adımına göre tek iş tuşu (Teklif al, Teklifi onayla, Siparişe çevir) ve gittiği sayfa. Tuş kendi akışı yazmaz.
// 4443 (kullanıcı 13.12 12:32): Teklif al Teklifler sayfasına (talebin teklif toplama sayfası, 4418 D4), Siparişe çevir Siparişler sayfasına
// (talebin sipariş adımı) gider. Merkez adresteki ?talep=&bolum= ile talebi o sayfanın yolunda açar (bagla.ts acilisOku, hedefAdres).
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';

// pencere: tuş sayfaya gitmez, adımın penceresini açar (4542 a: talep onayı); adres yine Onaylar'daki karşılığıdır.
export interface TalepEylemi { etiket: string; simge: SimgeAdi; adres: string; pencere?: 'talep-onayi' }

const TEKLIF_ADIMI = ['taslak', 'teklif_isteniyor', 'degerlendirme'] as const;
const kimlik = (t: Pick<Talebim, 'id'>) => encodeURIComponent(t.id);

export function eylemAdresi(t: Pick<Talebim, 'id'>, tur: 'teklif' | 'onay' | 'siparis'): string {
  if (tur === 'onay') return `/satin-alma/onaylar?talep=${kimlik(t)}`;
  if (tur === 'teklif') return `/satin-alma/teklifler?talep=${kimlik(t)}&bolum=quotes`;
  return `/satin-alma/siparisler?talep=${kimlik(t)}&bolum=order`;
}

// Teklif ve sipariş adımı yazma (satin-alma.yaz), onay adımları onay işlemi (satin-alma.onayla) ister; işi olmayan tuş görmez.
// 4542 a: sıra Talebi onayla > Teklif al > Teklifi onayla > Siparişe çevir. Talep onayındaki talep (4416) teklife geçemez; onaycı
// "Talebi onayla" ile pencerede karar verir. Reddedilen talep sahibindedir. 4577: dört göz açıkken talebi açan ya da talep eden kendi
// talebinde tuş görmez (sunucu da reddeder); kapalıyken görür, onayı dört gözsüz yazılır.
// Onayda ve karar onaysızken hem yazan hem onaylayan "Teklifi onayla" görür; yalnız yazan görmez (onay başkasında).
export function talepEylemi(t: Pick<Talebim, 'id' | 'durum' | 'kararOnayli' | 'talepOnayiReddi' | 'benim' | 'kendiOnaylayamaz'>, islemler: readonly string[]): TalepEylemi | null {
  const yaz = islemler.includes('satin-alma.yaz');
  if (t.durum === 'talep_onayda') {
    const bekliyor = t.talepOnayiReddi === null || t.talepOnayiReddi === undefined;
    return bekliyor && (t.kendiOnaylayamaz ?? t.benim) !== true && islemler.includes('satin-alma.onayla')
      ? { etiket: 'Talebi onayla', simge: 'check', adres: eylemAdresi(t, 'onay'), pencere: 'talep-onayi' } : null;
  }
  if ((TEKLIF_ADIMI as readonly string[]).includes(t.durum)) return yaz ? { etiket: 'Teklif al', simge: 'tag', adres: eylemAdresi(t, 'teklif') } : null;
  if (t.durum !== 'onayda') return null;
  if (t.kararOnayli === true) return yaz ? { etiket: 'Siparişe çevir', simge: 'cart', adres: eylemAdresi(t, 'siparis') } : null;
  return islemler.includes('satin-alma.onayla') ? { etiket: 'Teklifi onayla', simge: 'check', adres: eylemAdresi(t, 'onay') } : null;
}
