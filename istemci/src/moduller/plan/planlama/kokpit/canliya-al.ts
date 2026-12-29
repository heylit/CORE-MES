import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { FailNedeni } from '../motor/kurallar.ts';
import type { ItilenPay, SaatFarki } from '../motor/atolye/canli-onizleme.ts';
import { dizmeMi } from './taslak.ts';
import type { YayinSatiri } from './yayin.ts';

// Canlıya al penceresinin saf kuralları (5518): değişen işlerin grupları, düğmeyi kapatan engeller ve alındıktan sonra pencerenin ne zaman
// yeniden kontrole döndüğü.

// Payın eki (`~N`) adımın kimliği değildir.
const adimKimligi = (k: string): string => k.replace(/~\d+$/, '');

// Kişinin taslağında elle taşıdığı ya da istasyon sırasına koyduğu işler. Artık uygulanamayan komut taşıma sayılmaz.
export function tasinanIsler(t: TaslakCevabi['taslak'] | undefined): ReadonlySet<string> {
  return new Set((t?.satirlar ?? []).flatMap((s) => (s.hata === null && (s.komut.tur === 'tasi' || s.komut.tur === 'istasyon-sira') ? [adimKimligi(s.komut.isId)] : [])));
}
// Taşıma dışındaki kararları sunucunun yazdığı adlarıyla.
export const oburKararlar = (t: TaslakCevabi['taslak'] | undefined): string[] =>
  (t?.satirlar ?? []).filter((s) => !dizmeMi(s) && s.hata === null && s.komut.tur !== 'tasi' && s.komut.tur !== 'istasyon-sira').map((s) => s.ne);

export const GRUPLAR = ['gec', 'erken', 'yer', 'yeni', 'cikti'] as const;
export type Grup = (typeof GRUPLAR)[number];
export const GRUP_ADI: Readonly<Record<Grup, string>> = {
  gec: 'Daha geç başlayan', erken: 'Daha erken başlayan', yer: 'Yalnız yeri değişen', yeni: 'Yeni yerleşen', cikti: 'Plandan çıkan',
};
export interface YayinGruplari { tasidi: YayinSatiri[]; oteki: Record<Grup, YayinSatiri[]>; otekiSayisi: number }
export function grupla(l: readonly YayinSatiri[], tasinan: ReadonlySet<string>): YayinGruplari {
  const tasidi: YayinSatiri[] = [], oteki: Record<Grup, YayinSatiri[]> = { gec: [], erken: [], yer: [], yeni: [], cikti: [] };
  for (const x of l) {
    if (x.k !== null && tasinan.has(adimKimligi(x.k)) && x.tur !== 'cikti') { tasidi.push(x); continue; }
    const fark = x.eski === null || x.yeni === null ? 0 : Date.parse(x.yeni.baslangic) - Date.parse(x.eski.baslangic);
    oteki[x.tur === 'yeni' ? 'yeni' : x.tur === 'cikti' ? 'cikti' : fark > 0 ? 'gec' : fark < 0 ? 'erken' : 'yer'].push(x);
  }
  return { tasidi, oteki, otekiSayisi: l.length - tasidi.length };
}

// Sunucu bir işi Kokpit'tekinden başka saate yazacaksa satır canlıya yazılacak saati gösterir.
export function yazilacakSaatler(l: readonly YayinSatiri[], isler: SaatFarki['isler'], itilen: readonly ItilenPay[]): YayinSatiri[] {
  const saat = new Map<string, string>(), ad = (x: { emirNo: string; opNo: number }): string => `${x.emirNo}|${String(x.opNo)}`;
  // Bölünmüş işin itilen payları: işin başlangıcı en erken paydır.
  for (const x of itilen) { const o = saat.get(ad(x)); if (o === undefined || Date.parse(x.yeni) < Date.parse(o)) saat.set(ad(x), x.yeni); }
  for (const x of isler) saat.set(ad(x), x.canli.baslangic);
  if (saat.size === 0) return [...l];
  return l.map((x) => { const t = saat.get(ad(x)); return t === undefined || x.yeni === null ? x : { ...x, yeni: { ...x.yeni, baslangic: t } }; });
}
export const ayriSaatSayisi = (isler: SaatFarki['isler'], itilen: readonly ItilenPay[]): number =>
  new Set([...isler, ...itilen].map((x) => `${x.emirNo}|${String(x.opNo)}`)).size;

// Canlıya yazılamayan işler emir başına tek satırdır.
export function emireGore(anahtarlar: readonly string[]): { emirNo: string; oplar: string[] }[] {
  const m = new Map<string, string[]>();
  for (const a of new Set(anahtarlar)) { const i = a.lastIndexOf('|'), no = i < 0 ? a : a.slice(0, i); m.set(no, [...(m.get(no) ?? []), ...(i < 0 ? [] : [a.slice(i + 1)])]); }
  return [...m].map(([emirNo, oplar]) => ({ emirNo, oplar }));
}

// Yerleşmeyen işlerin kökleri: önceki adımı bekleyen iş kendi satırını açmaz, kökün satırında sayılır.
export function kokNedenler(fail: readonly string[], neden: Readonly<Record<string, FailNedeni>> | undefined): { id: string; bekleyen: string[] }[] {
  const kume = new Set(fail), kok = new Map<string, string[]>();
  const bul = (id: string): string => {
    const gorulen = new Set<string>();
    let x = id;
    for (;;) {
      const n = neden?.[x], once = n?.kod === 'oncul' ? n.oncul : undefined;
      if (once === undefined || !kume.has(once) || gorulen.has(x)) return x;
      gorulen.add(x); x = once;
    }
  };
  for (const id of fail) { const k = bul(id); const l = kok.get(k) ?? []; if (k !== id) l.push(id); kok.set(k, l); }
  return [...kok].map(([id, bekleyen]) => ({ id, bekleyen }));
}

// Canlıda zamanında, bu planda termininden sonra biten emirler. canli null: canlı plan yok ya da okunmadı.
export interface GecikenEmir { emirNo: string; canliBitis: string | null; bitis: number; gec: number }
export function yeniGecikenler(emirler: readonly { emirNo: string; bitis: number | null; gec: number | null }[], canli: Pick<PlanCevabi, 'emirler'> | null, canliGec: (bitis: string | null, teslim: string | null) => number | null): GecikenEmir[] {
  if (canli === null) return [];
  const eski = new Map(canli.emirler.map((e) => [e.emirNo, e]));
  return emirler.flatMap((x) => {
    const e = eski.get(x.emirNo);
    if (x.bitis === null || x.gec === null || x.gec <= 0 || e === undefined || (canliGec(e.bitis, e.teslim) ?? 0) > 0) return [];
    return [{ emirNo: x.emirNo, canliBitis: e.bitis, bitis: x.bitis, gec: x.gec }];
  }).sort((a, b) => b.gec - a.gec);
}

export const KONTROL_SURUYOR = 'Kontrol ediliyor.';
// Düğmeyi kapatan her durum. neden düğmenin yanında yazar; bekler: kişinin yapacağı iş yoktur, kontrol sürüyordur.
export type EngelKodu = 'plan-yok' | 'baska-islem' | 'diziliyor' | 'bozuk' | 'bekleyen' | 'bayat' | 'fark-okunamadi' | 'liste' | 'secim' | 'eskidi' | 'ek-mesai' | 'denetim' | 'gerekce' | 'acilis';
export interface Engel { kod: EngelKodu; neden: string; bekler: boolean }
export interface EngelGirdisi {
  planVar: boolean; kilit: string | null; diziliyor: boolean; bozuk: boolean; bekleyen: boolean; bayat: boolean; farkHata: boolean; farkGuncel: boolean;
  secim: boolean; eskidi: boolean; ekMesaiAsildi: boolean; denetim: string | null; denetimSuruyor: boolean; gerekceEksik: boolean; acilis: boolean;
}
export function engeller(a: EngelGirdisi): Engel[] {
  const e = (kod: EngelKodu, neden: string, bekler = false): Engel => ({ kod, neden, bekler });
  // Pencere açılır açılmaz gelen basış, onu açan çift tıklamanın ikincisidir: acilis kısa süre sayılmaz.
  // İlk üçü varken ötekilerin sonucu geçerli değildir.
  if (!a.planVar) return [e('plan-yok', 'Plan kurulmadı; önce planı kurun.')];
  if (a.kilit !== null) return [e('baska-islem', a.kilit)];
  if (a.diziliyor) return [e('diziliyor', 'Plan yeniden diziliyor.', true)];
  return [
    ...(a.bozuk ? [e('bozuk', 'Artık geçerli olmayan değişikliği geri alınca açılır.')] : []),
    ...(a.bekleyen ? [e('bekleyen', 'Bekleyen değişiklikleri uygulayın ya da reddedin.')] : a.bayat ? [e('bayat', 'Plan güncellenince açılır.')] : []),
    ...(a.farkHata ? [e('fark-okunamadi', 'Değişenler okunamadığı için kapalı.')] : !a.farkGuncel ? [e('liste', KONTROL_SURUYOR, true)] : []),
    ...(a.secim ? [e('secim', 'Seçimi uygulayınca açılır.')] : []),
    ...(a.eskidi ? [e('eskidi', 'Plan güncellenince açılır.')] : []),
    ...(a.ekMesaiAsildi ? [e('ek-mesai', 'Haftalık ek mesai bütçesi aşılıyor.')] : []),
    ...(a.denetim !== null && !a.secim ? [e('denetim', a.denetimSuruyor ? KONTROL_SURUYOR : a.denetim, a.denetimSuruyor)] : []),
    ...(a.acilis ? [e('acilis', KONTROL_SURUYOR, true)] : []),
    ...(a.gerekceEksik ? [e('gerekce', 'Gerekçe yazınca açılır.')] : []),
  ];
}
// Düğmenin yanında ilk engel ve kalanın sayısı; kişinin işi olan engel bekleyen kontrolden önce söylenir.
export function engelYazisi(l: readonly Engel[]): string | null {
  const is = l.filter((x) => !x.bekler), ilk = is[0] ?? l[0];
  return ilk === undefined ? null : `${ilk.neden}${is.length > 1 ? ` +${String(is.length - 1)} engel` : ''}`;
}

// Alındıktan sonra pencere sonuçta kalır. Yeni kontrol yalnız sonuçtan sonra gerçekten bir şey değiştiyse açılır: ilk taze okuma tabandır,
// gönderimden önceki sürümü taşıyan geç cevap sayılmaz.
export interface Okuma { calismaSurumu: number; taslakSurumu: number | null; planSurumu: number; yayinda: boolean }
const okumaImzasi = (x: Okuma): string => `${String(x.calismaSurumu)}|${String(x.taslakSurumu)}|${String(x.planSurumu)}`;
export function kontroleDonus(taban: string | null, x: Okuma, alinan: number | null): { taban: string | null; don: boolean } {
  if (alinan !== null && x.planSurumu < alinan) return { taban, don: false };
  if (alinan !== null && x.planSurumu > alinan) return { taban, don: true };
  const imza = okumaImzasi(x);
  if (taban === null) return { taban: imza, don: false };
  return { taban, don: imza !== taban && !x.yayinda };
}
