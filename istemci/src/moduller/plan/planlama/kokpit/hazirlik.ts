import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { AZAMI_HAZIRLIK_EMRI as SINIR, HazirlikCevabi, HazirlikMaddesi, HazirlikOzetiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { acikSure, type KokpitIsi, type KokpitModeli } from './kurallar.ts';

// 4236 K2: başlamamış işin hazırlığı. Kaynak Üretim Hazırlık listesinin okuduğu uçtur (emir ayrıntısındaki hazırlıkla aynı); burada
// yalnız görünür, başlatma kuralı sunucuda değişmez. Rozet emir düzeyindedir: cevabın `maddeler` alanı bitmemiş iş emirlerinin en kötüsüdür.
// Okunamazsa (yetki, ağ) ya da yüklenirken hiçbir rozet çizilmez.

// Uç tek okumada en çok bu kadar emir alır; sözleşmedeki sınır değişirse tip uyuşmaz.
const AZAMI: typeof SINIR = 100;
// Üst rozet yalnız bu kadar açık saat içinde başlayacak işleri sayar (VARSAYIM, 4236 K2 planı).
export const HAZIRLIK_UFKU = 24;
// Kartta en çok bu kadar madde; kalanı "+N daha".
export const KART_MADDE = 5;

export type HazirlikHaritasi = ReadonlyMap<number, HazirlikCevabi>;
// Kokpit bir kez okur; tahta, liste ve kart aynı haritayı bağlamdan alır (okunamadıysa null). acabilir: kişinin açabildiği sayfa (oturumun
// işlemleri); açamadığı sahip sayfasına bağlantı çizilmez, sayfanın adı yazılır.
export interface HazirlikBaglamDegeri { harita: HazirlikHaritasi | null; acabilir: (islem: string) => boolean }
export const HazirlikBaglami = createContext<HazirlikBaglamDegeri>({ harita: null, acabilir: () => false });
export const useHazirlik = (): HazirlikBaglamDegeri => useContext(HazirlikBaglami);
// Emir ayrıntısı (Üretim Emirleri); açma yetkisi bu işlemdir.
export const EMIR_SAYFASI = { yol: (id: number): string => `/uretim-emirleri/${String(id)}`, islem: 'sayfa.uretim-emirleri' } as const;
export interface HazirlikEksigi { madde: HazirlikMaddesi; ad: string; sahip: string; durdurur: boolean; git: { yol: string; islem: string; ad: string } | null }
export interface HazirlikRozeti { tur: 'durduran' | 'uyaran'; durduran: number; uyari: number; eksikler: HazirlikEksigi[] }

// Plan siparişinin kimliği üretim emrinin kimliğidir; bölünmüş emrin eki ("-Y1", "/2") atılır.
export function uretimEmriKimligi(job: string): number | null {
  const m = /^(\d{1,10})(?:\D|$)/.exec(job);
  const n = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Eksik maddeler sözleşme sırasıyla (durduranlar önce); "muaf", "gerekmez" ve "bilinmiyor" eksik sayılmaz (Üretim Hazırlık'taki gibi).
export function hazirlikRozeti(h: HazirlikCevabi | undefined): HazirlikRozeti | null {
  if (!h) return null;
  const eksikler = h.maddeler.filter((x) => x.durum === 'eksik').map((x): HazirlikEksigi => {
    const b = HAZIRLIK_MADDE_BILGISI[x.madde];
    return { madde: x.madde, ad: b.ad, sahip: b.sahip, durdurur: !b.uyarir, git: b.git };
  }).sort((a, b) => Number(b.durdurur) - Number(a.durdurur));
  if (eksikler.length === 0) return null;
  const durduran = eksikler.filter((x) => x.durdurur).length;
  return { tur: durduran > 0 ? 'durduran' : 'uyaran', durduran, uyari: eksikler.length - durduran, eksikler };
}

export function rozetYazisi(r: HazirlikRozeti): string {
  return r.durduran > 0 ? `${String(r.durduran)} durduran eksik${r.uyari > 0 ? `, ${String(r.uyari)} uyarı` : ''}` : `${String(r.uyari)} uyarı (iş uyarıyla başlar)`;
}

// Rozet yalnız başlamamış ve bitmemiş işte (başlamış işin başlatma hazırlığı geçmiştir).
export function isHazirligi(harita: HazirlikHaritasi | null, x: KokpitIsi): HazirlikRozeti | null {
  if (!harita || x.basladi || x.bitti === true) return null;
  const id = uretimEmriKimligi(x.job);
  return id === null ? null : hazirlikRozeti(harita.get(id));
}

// Emir kartı (telefon listesi): emrin başlamamış adımı varsa emrin hazırlığı.
export function emirHazirligi(harita: HazirlikHaritasi | null, m: Pick<KokpitModeli, 'isler'>, emir: string): HazirlikRozeti | null {
  const x = Object.values(m.isler).find((y) => y.job === emir && !y.basladi && y.bitti !== true);
  return x ? isHazirligi(harita, x) : null;
}

// Çubuktaki rozetin eni: görünen çubuk yeterse simge ve sayı, daha darsa yalnız simge, çok darsa rozet yok (bilgi ipucunda ve kartta).
// Çubuk yazısının alanı bu kadar daralır (4233 D1 kuralı rozetten sonra kalan yere uygulanır).
// Değişiklik işaretinin eni (--b-4 + --pay-ince) ve 2 px aralık.
export const GELEN_YERI = 20;
export const HZ_SAYILI = 34, HZ_TEK = 22;
export const hazirlikRozetEni = (gorunen: number): number => (gorunen >= 2 * HZ_SAYILI ? HZ_SAYILI : gorunen >= HZ_TEK + 8 ? HZ_TEK : 0);

// Üst rozet: başlatmayı durduran eksiği olan ve tezgâhının önümüzdeki HAZIRLIK_UFKU açık saatinde başlayacak işler ve emirleri.
export interface HazirliksizOzeti { isler: string[]; emirler: ReadonlySet<string> }
export function hazirliksizOzeti(m: Pick<KokpitModeli, 'acik' | 'simdi' | 'isler'>, harita: HazirlikHaritasi | null): HazirliksizOzeti {
  const isler = new Set<string>(), emirler = new Set<string>();
  for (const x of Object.values(m.isler)) {
    if (isHazirligi(harita, x)?.tur !== 'durduran') continue;
    if (acikSure(m.acik[x.m], m.simdi, x.S) > HAZIRLIK_UFKU) continue;
    isler.add(x.adim ?? x.id); emirler.add(x.job);
  }
  return { isler: [...isler], emirler };
}

// Bitmemiş adımı olan emirlerin özeti; kimlik listesi değişince yeniden okunur. Okunamayan parça haritada yoktur.
export function useHazirlikOzeti(m: Pick<KokpitModeli, 'isler'>): HazirlikHaritasi | null {
  const anahtar = useMemo(() => {
    const l = new Set<number>();
    for (const x of Object.values(m.isler)) {
      const id = x.basladi || x.bitti === true ? null : uretimEmriKimligi(x.job);
      if (id !== null) l.add(id);
    }
    return [...l].sort((a, b) => a - b).join(',');
  }, [m.isler]);
  const [harita, setHarita] = useState<HazirlikHaritasi | null>(null);
  useEffect(() => {
    if (anahtar === '') { setHarita(null); return; }
    let canli = true;
    const idler = anahtar.split(','), parcalar: string[][] = [];
    for (let i = 0; i < idler.length; i += AZAMI) parcalar.push(idler.slice(i, i + AZAMI));
    void Promise.all(parcalar.map((p) => api.get<HazirlikOzetiCevabi>(`/adimli-emirler/hazirlik-ozeti?emirler=${p.join(',')}`).catch(() => null)))
      .then((l) => {
        if (!canli) return;
        const okunan = l.filter((c): c is HazirlikOzetiCevabi => c !== null);
        setHarita(okunan.length ? new Map(okunan.flatMap((c) => c.emirler.map((e) => [e.emirId, e.hazirlik] as const))) : null);
      });
    return () => { canli = false; };
  }, [anahtar]);
  return harita;
}
