import { useQuery } from '@tanstack/react-query';
import type { IsMalzemeleriCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { parcaSayisi } from './parca-adedi.ts';

// Terminaldeki işin malzeme çipi ile panelin "Bu iş" bölümü (618, karar 615-1 b) aynı sayımı kullanır; ikisi farklı şey söylemesin.
// Anahtarlar panelinkilerle aynıdır: panelde alınan ya da istenen malzeme çipi de yeniler.
export const TESLIM_KUTUSU = ['stok', 'teslim-kutusu'] as const;
export const istasyonSepetiAnahtari = (istasyonId: number) => [...TESLIM_KUTUSU, 'sepet', istasyonId] as const;
export const gelecekSepetAnahtari = (istasyonId: number) => [...TESLIM_KUTUSU, 'gelecek', istasyonId] as const;
export const isMalzemeleriAnahtari = (istasyonId: number) => [...TESLIM_KUTUSU, 'is-malzemeleri', istasyonId] as const;

export interface IsMalzemeDurumu {
  // İşin bu istasyondaki stoklanan girdi sayısı; 0 ise rotada girdi yok, çip gösterilmez.
  girdi: number;
  // Kalan iş için yetmeyen, açık isteği olmayan ve yoldakinin de karşılamadığı girdiler.
  eksik: number;
  // İstenmiş ya da eksiği yolda olan, henüz teslim alınmamış girdiler.
  istendi: number;
  // Bu emir için bu istasyona yolda olan, teslim alınmayı bekleyen teslimler.
  gelen: number;
  // İstasyondaki ve emre verilmiş malzemenin kaç adete yettiği: en kısıtlı girdi (bir adetlik miktarı bilinen). Terminalin malzeme göstergesi
  // bunu kalan adetle oranlar. Hesaplanacak girdi yoksa null; sıfır uydurulmaz.
  yetme: MalzemeYetmesi | null;
}
// malzemeId ve birAdet (4646): rotadaki Malzeme iste en kısıtlı girdiyi adetle ister.
export interface MalzemeYetmesi {
  adetlik: number; kalanAdet: number; miktar: string; birim: string | null; kod: string | null; ad: string | null; malzemeId: number; birAdet: string;
}

type IsMalzemesi = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
// Emre elle verilen malzeme istasyondan çıkmıştır, bakiyede görünmez; kalan işi istasyondakiyle birlikte karşılar (4675).
export const eldekiMalzeme = (m: Pick<IsMalzemesi, 'istasyonda' | 'emreVerilen'>): number => Number(m.istasyonda) + Number(m.emreVerilen ?? '0');
export const malzemeYetiyor = (m: Pick<IsMalzemesi, 'gereken' | 'istasyonda' | 'emreVerilen'>): boolean => Number(m.gereken) <= eldekiMalzeme(m) + 1e-9;

// Sunucunun yazacağı miktarlar (isMalzemesiIste): istek, eldekiyle yoldakinin ve başkasının istediğinin (5250) karşılamadığı kadardır; başka yerden alma oradaki kadarla sınırlıdır.
export const isteMiktari = (m: Pick<IsMalzemesi, 'gereken' | 'istasyonda' | 'emreVerilen' | 'yolda' | 'istenen'>): string =>
  (Math.max(0, Math.round((Number(m.gereken) - eldekiMalzeme(m) - Number(m.yolda ?? '0') - Number(m.istenen ?? '0')) * 1000)) / 1000).toFixed(3);
export function yerdenAlinacak(m: Pick<IsMalzemesi, 'gereken' | 'istasyonda' | 'emreVerilen' | 'yolda' | 'istenen' | 'yerler'>, konumId: number, buEmrin: boolean | null): string {
  const orada = m.yerler.filter((y) => y.konumId === konumId && (buEmrin === null || y.buEmrin === buEmrin)).reduce((t, y) => t + Number(y.miktar), 0);
  return Math.min(Number(isteMiktari(m)), Math.round(orada * 1000) / 1000).toFixed(3);
}

export const acikIstek = (d: string): boolean => d !== 'teslim' && d !== 'iptal';

// Aynı istasyonda emrin birden çok adımı olabilir: opNo verilince girdi yalnız o adımındır; bilinmiyorsa (null) emrin buradaki bütün adımlarının.
export function isMalzemeDurumu(c: IsMalzemeleriCevabi, gelenler: readonly Teslim[], istasyonId: number, uretimEmriId: number, opNo: number | null = null): IsMalzemeDurumu {
  const isler = c.isler.filter((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo));
  const malzemeler = isler.flatMap((x) => x.malzemeler);
  let eksik = 0;
  let istendi = 0;
  for (const m of malzemeler) {
    if (malzemeYetiyor(m)) continue;
    if ((m.istek !== null && acikIstek(m.istek.durum)) || Number(isteMiktari(m)) === 0) istendi++;
    else eksik++;
  }
  const gelen = gelenler.filter((t) => t.durum === 'yolda' && t.uretimEmriId === uretimEmriId && t.hedef.istasyonId === istasyonId).length;
  return { girdi: malzemeler.length, eksik, istendi, gelen, yetme: malzemeYetmesi(isler) };
}

// Çalışan adım önce; yoksa ilk adım. Girdinin bir adetlik miktarı sıfır ya da okunamıyorsa o girdi hesaba girmez.
export function malzemeYetmesi(isler: IsMalzemeleriCevabi['isler']): MalzemeYetmesi | null {
  const is = isler.find((x) => x.calisiyor) ?? isler[0];
  if (!is) return null;
  let en: MalzemeYetmesi | null = null;
  for (const m of is.malzemeler) {
    const bir = Number(m.birAdet);
    const var_ = eldekiMalzeme(m);
    if (!Number.isFinite(bir) || bir <= 0 || !Number.isFinite(var_)) continue;
    // Kalan işin miktarı toplamdan bir kez yuvarlanır; bir adetliğe bölmek hepsi burada olan malzemeyi birkaç parça eksik gösterir.
    const yeter = Math.max(0, Math.floor((m.tasinan ? parcaSayisi(var_, bir) : var_ / bir) + 1e-9));
    const adetlik = malzemeYetiyor(m) ? Math.max(is.kalanAdet, yeter) : yeter;
    if (en === null || adetlik < en.adetlik) en = { adetlik, kalanAdet: is.kalanAdet, miktar: m.emreVerilen === undefined ? m.istasyonda : var_.toFixed(3), birim: m.birim, kod: m.kod, ad: m.ad, malzemeId: m.malzemeId, birAdet: m.birAdet };
  }
  return en;
}

// Çipin tek satırı: önce operatörün yapacağı iş (al, iste), sonra beklenen.
export function durumMetni(d: Omit<IsMalzemeDurumu, 'yetme'>): { metin: string; ton: 'hata' | 'uyari' | 'bilgi' | 'tamam' } {
  if (d.gelen > 0) return { metin: `Gelen ${d.gelen}`, ton: 'bilgi' };
  if (d.eksik > 0) return { metin: `${d.eksik} eksik`, ton: 'hata' };
  if (d.istendi > 0) return { metin: `İstendi ${d.istendi}`, ton: 'uyari' };
  return { metin: 'Girdi tamam', ton: 'tamam' };
}

// Başlat'a basınca sunucunun sayacağı eksikler (uretimHazirligi), basmadan önce: yalnız emrin sıradaki adımında, istasyonda bir adetlik
// yoksa. Önceki adımın parçası hiçbir yerde yoksa eksik sayılmaz, sıra kuralı bekletir. İstenmiş ya da yolda olan ayrı sayılır.
export type BaslatmaMalzemesi = { hal: 'okunamadi' } | { hal: 'tamam' } | { hal: 'eksik'; eksik: number; istendi: number };
export function baslatmaMalzemesi(c: IsMalzemeleriCevabi | null | undefined, uretimEmriId: number): BaslatmaMalzemesi {
  if (!c) return { hal: 'okunamadi' };
  const eksikler = c.isler.filter((x) => x.uretimEmriId === uretimEmriId && x.siradaki === true)
    .flatMap((x) => x.malzemeler).filter((m) => m.eksik && !(m.tasinan && m.yerler.length === 0));
  if (eksikler.length === 0) return { hal: 'tamam' };
  const istendi = eksikler.filter((m) => (m.istek !== null && (acikIstek(m.istek.durum) || m.istek.yoldaTeslim != null)) || Number(isteMiktari(m)) === 0).length;
  return { hal: 'eksik', eksik: eksikler.length - istendi, istendi };
}
export function baslatmaMalzemesiMetni(d: BaslatmaMalzemesi): string | null {
  if (d.hal !== 'eksik') return null;
  if (d.eksik === 0) return `Malzeme istendi · ${String(d.istendi)} girdi gelmedi · başlatmayı engellemez`;
  if (d.istendi > 0) return `Malzeme: ${String(d.eksik)} eksik, ${String(d.istendi)} istendi · başlatmayı engellemez`;
  return `Malzeme eksik · ${String(d.eksik)} girdi · başlatmayı engellemez`;
}

// İstasyonun işlerinin girdileri; çip, tüpler ve panel aynı önbelleği okur.
export const useIsMalzemeleri = (istasyonId: number | null, uretimEmriId: number | null) => useQuery({
  queryKey: isMalzemeleriAnahtari(istasyonId ?? 0),
  queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`),
  enabled: istasyonId !== null && uretimEmriId !== null,
  refetchInterval: 60_000,
  retry: false,
});

// İş listesinin kartları: bütün işler istasyonun tek okumasından. İşin sırası gelmemişse ya da okunamadıysa null.
export function useKartMalzemeleri(istasyonKodu: string | null): (uretimEmriId: number | null) => BaslatmaMalzemesi | null {
  const { kutu } = useTeslimKutusu(istasyonKodu !== null);
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const { data, isError } = useIsMalzemeleri(istasyonId, istasyonId);
  return (emir) => (isError || !data || emir === null || !data.isler.some((x) => x.uretimEmriId === emir && x.siradaki === true) ? null : baslatmaMalzemesi(data, emir));
}
export function kartMalzemeMetni(d: BaslatmaMalzemesi): { metin: string; ton: 'uyari' | 'tamam' } | null {
  if (d.hal === 'okunamadi') return null;
  if (d.hal === 'tamam') return { metin: 'Malzeme hazır', ton: 'tamam' };
  return { metin: d.eksik === 0 ? 'Malzeme istendi' : `${String(d.eksik)} girdi eksik`, ton: 'uyari' };
}

// Kişinin kapsamındaki istasyonlar ve bekleyen teslimler; malzeme yetkisi yoksa okunmaz.
export function useTeslimKutusu(gerekli: boolean) {
  const yetkili = (useOturum().data?.islemler ?? []).includes('stok.istek');
  const kutu = useQuery({
    queryKey: TESLIM_KUTUSU,
    queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'),
    enabled: yetkili && gerekli,
    refetchInterval: 60_000,
    retry: false,
  });
  return { kutu, yetkili };
}

// İstasyon kodla gelir (terminal istasyonu koduyla bilir); kişinin kapsamındaki istasyonlardan kimliğe çevrilir. Kapsamda değilse null.
export function useIsMalzemeDurumu(istasyonKodu: string | null, uretimEmriId: number | null, opNo: number | null = null): { durum: IsMalzemeDurumu | null; istasyonId: number | null } {
  const { kutu } = useTeslimKutusu(istasyonKodu !== null && uretimEmriId !== null);
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const liste = useIsMalzemeleri(istasyonId, uretimEmriId);
  if (istasyonId === null || uretimEmriId === null || !kutu.data || !liste.data) return { durum: null, istasyonId };
  return { durum: isMalzemeDurumu(liste.data, kutu.data.gelenler, istasyonId, uretimEmriId, opNo), istasyonId };
}

export function useBaslatmaMalzemesi(istasyonKodu: string | null, uretimEmriId: number | null): { durum: BaslatmaMalzemesi; istasyonId: number | null } {
  const { istasyonId } = useIsMalzemeDurumu(istasyonKodu, uretimEmriId);
  const liste = useIsMalzemeleri(istasyonId, uretimEmriId);
  return { durum: uretimEmriId === null || istasyonId === null || liste.isError ? { hal: 'okunamadi' } : baslatmaMalzemesi(liste.data, uretimEmriId), istasyonId };
}
