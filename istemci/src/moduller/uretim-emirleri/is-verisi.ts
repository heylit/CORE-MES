import { useQuery } from '@tanstack/react-query';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { KmEmirKalitesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { IsMalzemeleriCevabi, RefakatPartileriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { EmirAyrintiCevabi, IsEmri, SureOzetiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiCsvCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { ApiHatasi, api } from '../../ortak/veri/api.ts';
import { isMalzemeleriAnahtari, isteMiktari, malzemeYetiyor, malzemeYetmesi, parcaSayisi } from '../../ortak/veri/is-malzemesi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { hazirlikOzeti, tedarikMetni, type Adim } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kisaIsAdi, parcaGruplari } from './dal-gruplari.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from './gorunum.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import type { maddeGorunumu } from './hazirlik-maddeleri.ts';
import { adimHurdasi, adimSaglami } from './is-emri-sayimi.ts';
import type { SimdiGirdisi } from './is-simdi.ts';
import { gunluSure, kayitAsamalari } from './kayit-refakat.ts';
import { stokOkur } from './refakat.ts';

// 5767: iş emri penceresinin okudukları ve onlardan çıkan sayılar. Yetkisi olmayan okumaya istek gitmez; okunamayan değer null kalır.
export type IsMalzemesi = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
export type MalzemeIsi = IsMalzemeleriCevabi['isler'][number];
export interface IsGirdisi {
  emirId: number; a: Adim; is: IsEmri | null;
  // Emrin bütün işleri ve adımları; önceki iş buradan bulunur.
  isler: readonly IsEmri[]; adimlar: readonly Adim[];
  mg: ReturnType<typeof maddeGorunumu>;
}
const YENILEME_MS = 60_000;
export const sayi = (x: string | number): string => Number(x).toLocaleString('tr-TR', { maximumFractionDigits: 3 });
export const miktar = (x: string | number, birim: string | null): string => (birim === null ? sayi(x) : `${sayi(x)}\u00a0${birim}`);
export const sureYaz = (dk: number | null | undefined): string => (dk == null ? '' : gunluSure(dk) ?? '');
// Adet başı süre: bir dakikadan kısa çevrim saniyeyle yazılır.
export const birimYaz = (dk: number): string => (dk < 1 ? `${sayi(Math.round(dk * 60))} sn` : `${sayi(Math.round(dk * 10) / 10)} dk`);
// Aynı anda başlatılıp bitirilen işin süresi ölçülmemiştir; sıfır yazılmaz.
export const olculenBirim = (dk: number | null | undefined): number | null => (dk == null || Math.round(dk * 60) <= 0 ? null : dk);

const ESIT_DK = 15;
export interface Fark { metin: string; ton: 'uyari' | 'tamam' }
export function planFarki(gercek: string | null, plan: string | null | undefined): Fark | null {
  if (gercek === null || plan == null) return null;
  const f = Math.round((Date.parse(gercek) - Date.parse(plan)) / 60_000);
  return Math.abs(f) <= ESIT_DK ? { metin: 'plana uygun', ton: 'tamam' } : { metin: `${sureYaz(Math.abs(f))} ${f > 0 ? 'geç' : 'erken'}`, ton: f > 0 ? 'uyari' : 'tamam' };
}
export function yuzdeFarki(gercek: number, plan: string | null): Fark | null {
  if (plan === null || Number(plan) === 0) return null;
  const y = Math.round(((gercek - Number(plan)) / Number(plan)) * 100);
  return y === 0 ? { metin: 'plana uygun', ton: 'tamam' } : { metin: `%${String(Math.abs(y))} ${y > 0 ? 'uzun' : 'kısa'}`, ton: y > 10 ? 'uyari' : 'tamam' };
}

// Başlama ve bitiş. Geçmiş girişte iş emrinin saati emrin genel aralığından dolmuştur: yalnız kişinin yazdığı gün gösterilir, planla karşılaştırılmaz.
export interface IsAnlari { baslama: string | null; bitis: string | null; baslamaMetni: string | null; bitisMetni: string | null }
export function isAnlari(is: IsEmri): IsAnlari {
  const g = is.gecmisGiris;
  if (g != null) return { baslama: null, bitis: null, baslamaMetni: g.baslama === null ? null : tarihMetni(g.baslama), bitisMetni: g.bitis === null ? null : tarihMetni(g.bitis) };
  const bitis = is.durum === 'tamam' ? is.bitis : null;
  return { baslama: is.baslama, bitis, baslamaMetni: is.baslama === null ? null : zamanMetni(is.baslama), bitisMetni: bitis === null ? null : zamanMetni(bitis) };
}

// Bu işe parça veren önceki işler. Rotanın öncülleri cevapta yoktur; `kismiKatilimOpNo` işin parçasının hangi işe geçtiğini söyler. Alt parçanın son
// işi burada yoktur, `eksikAltParcalar` adıyla yazılır (K21 a). belirsiz: önde bitmemiş iş var ama parça verip vermediği bilinmiyor.
export interface OncekiIs { ad: string; a: Adim | null; bitti: boolean }
export function oncekiIsler(is: IsEmri | null, isler: readonly IsEmri[], adimlar: readonly Adim[]): { verenler: OncekiIs[]; bitmeyen: OncekiIs[]; belirsiz: boolean } {
  if (is === null) return { verenler: [], bitmeyen: [], belirsiz: true };
  const grup = parcaGruplari(isler)?.find((g) => g.isler.some((i) => i.id === is.id))?.isler ?? isler;
  const ondeki = grup.filter((i) => i.sira < is.sira && i.durum !== 'iptal');
  const verenler = ondeki.filter((i) => i.kismiKatilimOpNo === is.opNo)
    .map((i): OncekiIs => ({ ad: `${i.dal == null ? kisaIsAdi(i) : `OP ${String(i.dal.kaynakOpNo)}`} ${i.ad}`, a: adimlar.find((x) => x.isEmriId === i.id) ?? null, bitti: i.durum === 'tamam' }));
  const bitmeyen = verenler.filter((v) => !v.bitti);
  return { verenler, bitmeyen, belirsiz: bitmeyen.length === 0 && ondeki.some((i) => i.durum !== 'tamam') };
}
export const verdigi = (o: OncekiIs): string => (o.a === null || o.a.yapilan === 0 ? 'henüz parça vermedi' : `${sayi(o.a.yapilan)} / ${sayi(o.a.hedef)} adet verdi`);

export interface IsSayilari { hedef: number; saglam: number; hurda: number; bekleyen: number; kalan: number | null; fazla: number | null }
// Kalan ekranda uydurulmaz: terminalin iş listesindeki sayıdır. Başlamamış işte hedefin tamamı, fasonda dönmeyen adettir; okunamadıysa null.
export function isSayilari(a: Adim, is: IsEmri | null, bu: MalzemeIsi | undefined): IsSayilari {
  const saglam = is === null ? a.yapilan : adimSaglami(is) ?? 0;
  const hurda = is === null ? 0 : adimHurdasi(is) ?? 0;
  const kalan = a.durum === 'iptal' ? null : a.durum === 'tamam' ? 0 : a.fason ? Math.max(0, a.hedef - saglam - hurda) : a.durum === 'bekliyor' ? a.hedef : bu?.kalanAdet ?? null;
  return {
    hedef: a.hedef, saglam, hurda, kalan,
    // Kararı verilmemiş hatalı ve ilk parça kararı bekleyen sayım; kararı verilmiş hatalı buraya girmez.
    bekleyen: (is?.sayim?.kalitede ?? 0) + (is?.kararBekliyor ?? 0),
    fazla: is?.girenAsimi == null ? null : is.girenAsimi.sayilan - is.girenAsimi.giren,
  };
}

const DURUSLAR: ReadonlySet<string> = new Set(['Duraklatıldı', 'Durduruldu']);
const KAPANAN = / ?·? ?Duraklama (.+) sürdü$/;
export interface Durus { s: UretimAkisiSatiri; neden: string | null; sure: string | null; suruyor: boolean }
const nedeni = (s: UretimAkisiSatiri): string | null => s.neden?.replace(KAPANAN, '') || null;
// Duruşun süresi aynı istasyonun devam satırında, devam etmeden bittiyse ya da nedeni değiştiyse kapatan satırın açıklamasındadır.
export function duruslar(satirlar: readonly UretimAkisiSatiri[], duruyor: boolean): Durus[] {
  return satirlar.flatMap((s, i) => {
    if (!DURUSLAR.has(s.islem)) return [];
    const sonrasi = satirlar.slice(i + 1).filter((x) => s.istasyon === null || x.istasyon === null || x.istasyon.id === s.istasyon.id);
    let sure: string | null = null; let kapandi = false;
    for (const x of sonrasi) {
      if (x.sureTuru === 'duraklama' && x.sureDk !== null) { sure = sureYaz(x.sureDk); kapandi = true; break; }
      const not = x.neden?.match(KAPANAN)?.[1];
      if (not !== undefined) { sure = not; kapandi = true; break; }
      if (DURUSLAR.has(x.islem)) { kapandi = true; break; }
    }
    return [{ s, neden: nedeni(s), sure, suruyor: duruyor && !kapandi }];
  });
}

// Taşınan parça stokta hammaddesinin birimindedir; ekranda adet yazar.
export const parcaMetni = (m: IsMalzemesi, x: string | number): string => {
  const bir = Number(m.birAdet);
  return m.tasinan && Number.isFinite(bir) && bir > 0 ? `${sayi(parcaSayisi(x, bir))}\u00a0adet` : miktar(x, m.birim);
};
export const eksikGirdiler = (bu: MalzemeIsi | undefined): IsMalzemesi[] => (bu?.malzemeler ?? []).filter((m) => !m.tasinan && !malzemeYetiyor(m));
export const yettigiAdet = (bu: MalzemeIsi, m: IsMalzemesi): number | null => malzemeYetmesi([{ ...bu, malzemeler: [m] }])?.adetlik ?? null;

export const duruyorMu = (a: Adim): boolean => a.durum === 'calisiyor' && (a.sistemStatusu === 'duraklatildi' || a.sistemStatusu === 'durdu');

export const useKayitlar = (emirId: number, acik: boolean) => useQuery({
  queryKey: anahtarlar.uretimAkisi(`hepsi:emirId=${String(emirId)}&aralik=tumu`), queryFn: () => api.get<UretimAkisiCsvCevabi>(`/akis/uretim-akisi/csv?emirId=${String(emirId)}&aralik=tumu`),
  enabled: acik, retry: false, refetchInterval: YENILEME_MS,
});
export const kayitCokMu = (hata: unknown): boolean => hata instanceof ApiHatasi && hata.durum === 413;

// 403: kişinin kapsamı dışındaki iş merkezi. Hata değildir, yeniden denemek işe yaramaz; bölüm yetkisi hiç olmayandaki gibi çizilmez.
interface Okuma<T> { data: T | undefined; error: unknown; isError: boolean }
const yetkisizMi = (o: Pick<Okuma<unknown>, 'error'>): boolean => o.error instanceof ApiHatasi && o.error.durum === 403;
export const okunamadi = (o: Pick<Okuma<unknown>, 'error' | 'isError'>): boolean => o.isError && !yetkisizMi(o);
const verisi = <T,>(o: Okuma<T>): T | undefined => (yetkisizMi(o) ? undefined : o.data);

const RECETE_OKUMA = ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz'] as const;

export function useIsVerisi(g: IsGirdisi) {
  const { a, is, emirId } = g;
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const okur = (l: readonly string[]) => l.some((i) => islemler.includes(i));
  const emirYetkisi = okur(ADIMLI_OKUMA_ISLEMLERI);
  const ortak = { retry: false, refetchInterval: YENILEME_MS } as const;
  const sure = useQuery({
    queryKey: ['uretim-emirleri', 'is-suresi', a.isEmriId], queryFn: () => api.get<SureOzetiCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(a.isEmriId)}/sure-ozeti`),
    enabled: is !== null && is.baslama !== null && is.gecmisGiris == null && !a.fason, ...ortak,
  });
  const akis = useQuery({ queryKey: anahtarlar.akis(emirId), queryFn: () => api.get<EmirAkisiCevabi>(`/akis/emirler/${String(emirId)}`), enabled: islemler.includes('sayfa.akis'), ...ortak });
  const kalite = useQuery({
    queryKey: ['uretim-emirleri', 'is-kalitesi', emirId], queryFn: () => api.get<KmEmirKalitesi>(`/kalite-merkezi/uretim-emirleri/${String(emirId)}`), enabled: islemler.includes('kalite-merkezi.oku'), ...ortak,
  });
  const kayit = useKayitlar(emirId, emirYetkisi);
  const emriOkur = emirYetkisi && !yetkisizMi(kayit);
  const emir = useQuery({ queryKey: anahtarlar.ayrinti(emirId), queryFn: () => api.get<EmirAyrintiCevabi>(`/uretim-emirleri/${String(emirId)}`), enabled: emirYetkisi });
  // Biten işin ve fasonun istasyonda malzemesi yoktur.
  const istasyonId = a.durum === 'tamam' || a.durum === 'iptal' || a.fason ? null : is?.istasyon?.id ?? null;
  const malzeme = useQuery({
    queryKey: isMalzemeleriAnahtari(istasyonId ?? 0), queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`),
    enabled: istasyonId !== null && islemler.includes('stok.istek'), ...ortak,
  });
  const bu = istasyonId === null ? undefined : verisi(malzeme)?.isler.find((x) => x.uretimEmriId === emirId && x.opNo === a.opNo);
  const kartlar = useQuery({ queryKey: anahtarlar.refakatKartlari(emirId), queryFn: () => api.get<RefakatPartileriCevabi>(`/stok/uretim-emirleri/${String(emirId)}/refakat-partileri`), enabled: stokOkur(islemler), ...ortak });
  const eksik = eksikGirdiler(bu);
  const ihtiyac = useQuery({
    queryKey: ['uretim-emirleri', 'is-ihtiyaci', emirId], queryFn: () => api.get<MalzemeIhtiyaciCevabi>(`/recete-rota/malzeme-ihtiyaci?emir=${String(emirId)}`), enabled: eksik.length > 0 && okur(RECETE_OKUMA), ...ortak,
  });
  const kayitlar = verisi(kayit);
  const satirlar = kayitlar === undefined ? [] : kayitAsamalari(kayitlar.satirlar, emir.data?.ilerleme?.adimlar ?? []).find((x) => x.isEmriId === a.isEmriId)?.satirlar ?? [];
  const suruyor = a.durum === 'calisiyor';
  return {
    emriOkur, kayit, kayitBekliyor: emriOkur && (kayit.isPending || emir.isPending), satirlar, sure: sure.data, malzeme, bu, eksik, kartlar: kartlar.data?.partiler ?? null,
    // null: satın almayı göremiyor.
    alimlar: ihtiyac.data?.satinAlmaGorunur === true ? ihtiyac.data.emirler.flatMap((e) => [...e.hammadde, ...e.eksikler]) : null,
    akis, olcu: verisi(akis)?.adimlar.find((x) => x.isEmriId === a.isEmriId), kaliteSorgusu: kalite, kalite: verisi(kalite)?.adimlar.find((x) => x.isEmriId === a.isEmriId),
    ...isSayilari(a, is, bu), birimDk: is?.gecmisGiris != null ? null : olculenBirim(sure.data?.netBirimDk ?? sure.data?.brutBirimDk), onceki: oncekiIsler(is, g.isler, g.adimlar),
    // Cümleyi değiştirebilecek okuma bitmeden cümle kurulmaz; hata veren okuma beklenmez.
    cumleBekliyor: malzeme.isLoading || (suruyor && sure.isLoading) || (duruyorMu(a) && emriOkur && (kayit.isLoading || emir.isLoading)),
  };
}
export type IsVerisi = ReturnType<typeof useIsVerisi>;

export function simdiGirdisi(g: IsGirdisi, v: Pick<IsVerisi, 'bu' | 'eksik' | 'onceki' | 'satirlar' | 'hedef' | 'kalan' | 'bekleyen' | 'hurda' | 'saglam' | 'birimDk'>): SimdiGirdisi {
  const { a, is } = g;
  const duran = hazirlikOzeti(a, g.mg.acik).sorunlu.filter((m) => !MADDE[m.madde].uyarir && m.madde !== 'yayin');
  const f = is === null ? null : planFarki(isAnlari(is).bitis, is.planBitis);
  const gelen = v.bu?.malzemeler.find((m) => m.tasinan);
  const bir = Number(gelen?.birAdet);
  const istasyonda = gelen === undefined || !(bir > 0) ? null : parcaSayisi(gelen.istasyonda, bir);
  const adetler = v.bu === undefined ? [] : v.eksik.map((m) => yettigiAdet(v.bu!, m)).filter((x) => x !== null);
  return {
    durum: a.sistemStatusu, basladi: a.durum === 'calisiyor' || a.durum === 'tamam', is, nedenler: a.nedenler, tedarik: a.tedarik[0] === undefined ? null : tedarikMetni(a.tedarik[0]), hedef: v.hedef,
    oncekiler: v.onceki.bitmeyen.map((o) => o.ad), oncekiBelirsiz: v.onceki.belirsiz, eksikAltParcalar: (is?.eksikAltParcalar ?? []).map((x) => `${x.ad} ${x.malzeme.kod ?? x.malzeme.ad}`),
    kalan: v.kalan, kararBekleyen: v.bekleyen, hurda: v.hurda, sayildi: v.saglam > 0, birimDk: v.birimDk, durusNedeni: duruslar(v.satirlar, true).at(-1)?.neden ?? null,
    gecikme: f === null ? null : { metin: f.metin === 'plana uygun' ? 'Planlanan saatte bitti' : `Plandan ${f.metin} bitti`, gec: f.ton === 'uyari' },
    durduran: duran.map((m) => g.mg.kisa(m.madde, MADDE[m.madde].ad)),
    malzeme: v.bu === undefined ? null : {
      eksikler: v.eksik.map((m) => ({ ad: m.ad ?? m.kod ?? 'Malzeme', eksik: Number(isteMiktari(m)) > 0 ? `${miktar(isteMiktari(m), m.birim)} eksik` : null })),
      adetlik: adetler.length === 0 ? null : Math.min(...adetler), istasyonda, gelecek: istasyonda === null || v.kalan === null ? 0 : Math.max(0, v.kalan - istasyonda),
    },
    yaz: { sayi, sure: sureYaz },
  };
}
