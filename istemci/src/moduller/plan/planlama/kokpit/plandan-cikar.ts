import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import type { TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { HazirlikHaritasi } from './hazirlik.ts';
import { uretimEmriKimligi } from './hazirlik.ts';
import type { KokpitEmri, KokpitModeli } from './kurallar.ts';

// 5388: Kokpit'te emri plandan çıkarmanın saf kuralları: hangi emir çıkarılabilir, sonuç kişiye nasıl söylenir. Hangi emrin gerçekten
// çıktığı sunucunun yazdığı çalışmadan okunur (kilitli emri yetkisiz kişi çıkaramaz); burada varsayılmaz.
type Model = Pick<KokpitModeli, 'isler' | 'emirler'>;

export const CIKARILAMAZ = 'Seçimde plandan çıkacak başlamamış iş yok';
export const CIKAR_NOTU = 'Başlamamış işleri plandan çıkar; siz yeniden yerleştirene kadar geri gelmez. Geri al ile alınır.';
const AD_EN_COK = 3;
export const adlar = (l: readonly string[]): string => (l.length > AD_EN_COK ? `${l.slice(0, AD_EN_COK).join(', ')} ve ${String(l.length - AD_EN_COK)} emir daha` : l.join(', '));

// Çıkarılabilen emir: içeride olan ve kendisinin ya da altındaki emirlerin başlamamış adımı olan.
export function cikarilabilirler(c: unknown, m: Model): ReadonlySet<string> {
  const o = cikarmaOku(c), basladi = (id: string): boolean => o.yerinde(id) || m.isler[id]?.basladi === true || m.isler[id]?.bitti === true;
  const acik = new Set(m.emirler.filter((e) => !o.disarida(e.id) && e.adimlar.some((a) => !basladi(a.id))).map((e) => e.id));
  if (acik.size === 0) return acik;
  return new Set(m.emirler.filter((e) => !o.disarida(e.id) && (acik.has(e.id) || [...o.aile([e.id])].some((x) => acik.has(x)))).map((e) => e.id));
}

// Terminale gönderilmiş, bitmemiş işi olan emir. Hazırlık okunamadıysa ya da madde şablonda kapalıysa bilinmez, false.
const terminalde = (h: HazirlikHaritasi | null, id: string): boolean => {
  const no = uretimEmriKimligi(id);
  return no !== null && h?.get(no)?.isEmirleri.some((i) => !i.bitti && i.maddeler.some((x) => x.madde === 'yayin' && x.durum === 'tamam')) === true;
};

type Yazilan = Pick<TaslakCevabi, 'calisma' | 'taslak'>;
const sonUyari = (r: Yazilan): string[] => { const u = r.taslak?.satirlar.at(-1)?.uyari; return u === undefined ? [] : [u]; };

// Çıkarmanın sonucu: kaç emir çıktı, neyin neden kaldığı, onu bekleyen emir ve terminaldeki iş.
export function cikarmaIletisi(once: unknown, r: Yazilan, m: Model, hazirlik: HazirlikHaritasi | null, secilen: readonly string[]): string {
  const o = cikarmaOku(once), s = cikarmaOku(r.calisma), emir = new Map(m.emirler.map((e) => [e.id, e]));
  const no = (id: string): string => emir.get(id)?.no ?? id;
  const cikan = secilen.filter((id) => !o.disarida(id) && s.disarida(id));
  const aile = m.emirler.filter((e) => !o.disarida(e.id) && s.disarida(e.id));
  const kalan = aile.filter((e) => e.adimlar.some((a) => s.yerinde(a.id) && m.isler[a.id]?.bitti !== true)).map((e) => e.no);
  const bekleyen = [...s.bekleyenler(cikan)].filter((id) => emir.has(id) && !s.disarida(id)).map(no);
  return [
    `${cikan.length === 1 ? no(cikan[0]!) : `${String(cikan.length)} emir`} plandan çıktı${aile.length > cikan.length ? ` (alt emirleriyle ${String(aile.length)} emir)` : ''}.`,
    ...sonUyari(r),
    ...(kalan.length > 0 ? [`Başlamış işi yerinde kaldı: ${adlar(kalan)}.`] : []),
    ...(bekleyen.length > 0 ? [`Çıkan emri bekleyen adımları yer bulamaz: ${adlar(bekleyen)}.`] : []),
    ...(aile.some((e) => terminalde(hazirlik, e.id)) ? ['Terminale gönderilmiş işi var; plandan çıkarmak üretimi durdurmaz, durdurmak için emirde Beklet\'i kullanın.'] : []),
  ].join(' ');
}

// Geri koymadan sonra dışarıda kalanlar: ana emir döner, ayrıca elle çıkarılmış alt emir dönmez.
export function disaridaKalanlar(r: Yazilan, m: Pick<Model, 'emirler'>, isler: readonly string[]): string | null {
  const s = cikarmaOku(r.calisma), l = [...s.aile(isler)].filter((id) => s.disarida(id)).map((id) => m.emirler.find((e) => e.id === id)?.no ?? id);
  return l.length === 0 ? null : `Ayrıca çıkarılmıştı, dışarıda kaldı: ${adlar(l)}.`;
}

export const cikarilanSayisi = (emirler: readonly Pick<KokpitEmri, 'cikarildi'>[]): number => emirler.filter((e) => e.cikarildi !== undefined).length;
export const DISARIDA_NOTU = (n: number): string => `Plandan çıkarılan ${String(n)} emir dışarıda kalır; geri koymak için seçip Yerleştir'e basın.`;
