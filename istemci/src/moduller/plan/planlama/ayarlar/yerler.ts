import { ONERILEN_IKINCI_MENU } from '../../planlama-menusu.ts';
import type { AyarYeri } from '../gorunumler.ts';

// Ayarlar ve raporlar'ın yerleri: ad ve yetki menü verisindedir (genel arama da oradan okur), grup ve açıklama buradadır.
export interface Yer { k: AyarYeri; ad: string; ne: string; islem: string | undefined }

const GRUPLAR: readonly (readonly [string, readonly (readonly [AyarYeri, string])[]])[] = [
  ['Kontrol', [['eksik', 'Planı bozan eksik kayıtlar'], ['denetim', 'Tutarsız rota, tezgâh, personel'], ['saglik', 'Planlanan ve gerçekleşen, son 8 hafta'], ['analiz', 'Darboğaz ve tezgâh doluluğu']]],
  ['Plan nasıl kurulsun', [
    ['zaman', 'İleri ya da geri, taşıma ve hazırlık süresi'], ['tampon', 'Güvenlik payı ve mesai sınırı'], ['kisit', 'Tatil, vardiya, yetkinlik, aparat'], ['oncelik', 'Hangi iş önce'],
    ['fason', 'Geliş günü girilmemişse kaç gün sayılsın'], ['motor', 'Sıralama kuralı ve bölme'], ['sistem', 'Planın ufku, dört göz kuralı'], ['kontrol', 'Tek listede: değeri, kim değiştirdi']]],
  ['Plan verisi', [
    ['tezgahlar', 'Grup, vardiya, arıza'], ['rotalar', 'Adımlar ve süreler'], ['takvim', 'Çalışma günleri, tatil, bakım'], ['personel', 'Yetkinlik ve vardiya'], ['malzeme', 'Stok, tedarik süresi'],
    ['aparat', 'Kapasite ve süre'], ['matris', 'İşten işe geçiş süresi'], ['katalog', 'Hangi kural neye bakıyor']]],
  ['Para', [['maliyet', 'Saat ücreti, fason, malzeme, fire'], ['plan-maliyeti', 'Toplam, amaç, bekleme bedeli'], ['gider', 'Kira, enerji, amortisman']]],
  ['Geçmiş', [['defter', 'Onaylanan, reddedilen, geri alınan'], ['iz', 'Çalışmadaki her değişiklik']]],
];

const MENU: ReadonlyMap<string, { baslik: string; yol: string; islem?: string }> = new Map(
  ONERILEN_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.flatMap((m) => (m.anahtar === 'ayarlar' ? m.bolumler : []))).map((b) => [b.yol.split('?yer=')[1] ?? '', b]),
);
export const YER_GRUPLARI: readonly { ad: string; yerler: readonly Yer[] }[] = GRUPLAR.map(([ad, l]) => ({
  ad, yerler: l.map(([k, ne]) => ({ k, ne, ad: MENU.get(k)?.baslik ?? k, islem: MENU.get(k)?.islem })),
}));
export const yerOku = (x: string | null): Yer | null => YER_GRUPLARI.flatMap((g) => g.yerler).find((y) => y.k === x) ?? null;

const kucuk = (s: string): string => s.toLocaleLowerCase('tr-TR');
// Kişinin gördüğü yerler; arama ad, açıklama ve grup adında geçen her sözcüğü arar.
export function yerListesi(islemVar: (i: string) => boolean, ara: string): typeof YER_GRUPLARI {
  const sozler = kucuk(ara).split(/\s+/).filter((x) => x !== '');
  return YER_GRUPLARI.map((g) => ({
    ad: g.ad, yerler: g.yerler.filter((y) => (y.islem === undefined || islemVar(y.islem)) && sozler.every((s) => kucuk(`${g.ad} ${y.ad} ${y.ne}`).includes(s))),
  })).filter((g) => g.yerler.length > 0);
}
