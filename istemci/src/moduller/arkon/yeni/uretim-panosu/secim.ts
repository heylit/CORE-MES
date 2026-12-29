import { AZAMI_TOPLU_IS, KAYNAK_BEKLIYOR } from '../hazirlik/toplu.ts';
import { baslamadi, type Satir } from './kurallar.ts';

// 4714: tablodan toplu seçim. Seçim işi kendisi yapmaz, iş emirlerini paket sayfasına verir; sayılar o pencerenin listeleyeceği işlerdir.
type Is = Pick<Satir, 'is' | 'hazirlik'>;
export interface SecimYetkisi { gonder: boolean; duzenle: boolean }
const terminalsiz = (s: Is): boolean => s.hazirlik!.terminaleGitmez === true;
const bittiMi = (s: Is): boolean => s.is!.durum === 'tamam' || s.hazirlik!.paket === 'done';

// Kaydedilmemiş paket taslaktır (Hazırlık listesinde de taslak görünür).
export const taslakMi = (s: Is): boolean => s.is !== null && s.hazirlik !== null && !bittiMi(s) && (s.hazirlik.paket === null || s.hazirlik.paket === 'draft');
export const gonderilir = (s: Is): boolean => s.is !== null && s.hazirlik !== null && !bittiMi(s) && !terminalsiz(s) && s.is.istasyonId !== null && (taslakMi(s) || s.hazirlik.gonderilecek !== null);
// Başlamış iş toplu çekilmez: fark edilmeden operatörün elinden alınmasın.
export const cekilir = (s: Is): boolean => s.is !== null && baslamadi(s.is) && s.hazirlik?.paket === 'published';

// İş seçildiği andaki amacıyla tutulur: gönderilmek için seçileni bu arada başkası gönderdiyse (ya da çekilmek için seçileni çektiyse) seçim
// düşer; yoksa çubuktaki "gönder" aynı yerde "geri çek"e dönerdi.
export type SecimAmaci = 'gonder' | 'cek';
export const secimAmaci = (s: Is): SecimAmaci => (gonderilir(s) || taslakMi(s) ? 'gonder' : 'cek');
export const seciliKalanlar = (isaretli: ReadonlyMap<number, SecimAmaci>, l: ReadonlyMap<number, Satir>): Map<number, SecimAmaci> =>
  new Map([...isaretli].filter(([id, amac]) => { const s = l.get(id); return s !== undefined && (amac === 'cek' ? cekilir(s) : gonderilir(s) || taslakMi(s)); }));

// null: seçilebilir. Seçilemeyen işin kutusuna basınca nedeni yazılır.
export function secilemezNedeni(s: Is, y: SecimYetkisi): string | null {
  if (s.is === null || s.hazirlik === null) return 'Bu işin hazırlık kaydı yok';
  if ((y.gonder && (gonderilir(s) || cekilir(s))) || (y.duzenle && taslakMi(s))) return null;
  if (bittiMi(s)) return 'İş bitti';
  if (taslakMi(s)) return s.is.istasyonId === null ? KAYNAK_BEKLIYOR : terminalsiz(s) ? 'Bu iş terminale gönderilmez' : 'Paketi henüz gönderilmedi';
  return baslamadi(s.is) ? 'İş terminalde; geri çekme yetkiniz yok' : 'Başlamış iş toplu çekilmez; işin Hazırlık sayfasından geri çekilir';
}

// Bölünmüş ya da iki kişide görünen iş bir kez sayılır.
export const secilebilirler = (l: readonly Satir[], y: SecimYetkisi): Map<number, Satir> =>
  new Map(l.flatMap((s) => (s.is !== null && secilemezNedeni(s, y) === null ? [[s.is.isEmriId, s] as const] : [])));

export interface SecimOzeti { sayi: number; gonder: number[]; cek: number[]; taslak: number[]; fazla: number }
// Çekilmek için seçilen işin planı bu arada değişirse iş gönderilecek sayılmaz: "geri çek" aynı yerde "gönder"e dönmesin.
export function secimOzeti(secili: ReadonlyMap<number, SecimAmaci>, l: ReadonlyMap<number, Satir>, y: SecimYetkisi): SecimOzeti {
  const isler = [...secili.keys()].flatMap((id) => l.get(id) ?? []);
  const al = (uyan: boolean, f: (s: Satir) => boolean): number[] => (uyan ? isler.filter(f).map((s) => s.is!.isEmriId) : []);
  return { sayi: isler.length, gonder: al(y.gonder, gonderilir).filter((id) => secili.get(id) === 'gonder'), cek: al(y.gonder, cekilir), taslak: al(y.duzenle, taslakMi), fazla: Math.max(0, isler.length - AZAMI_TOPLU_IS) };
}
export type KutuHali = 'bos' | 'kismi' | 'dolu' | 'kapali';
export function dalKutusu(isler: readonly number[], secili: ReadonlySet<number>): { hal: KutuHali; sayi: number } {
  const sayi = isler.filter((id) => secili.has(id)).length;
  return { hal: isler.length === 0 ? 'kapali' : sayi === 0 ? 'bos' : sayi === isler.length ? 'dolu' : 'kismi', sayi };
}
