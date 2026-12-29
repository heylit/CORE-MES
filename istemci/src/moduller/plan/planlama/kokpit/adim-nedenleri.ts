import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { AdimNedenleriCevabi } from '#paylasilan/sozlesme/plan.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { KaynakEmirleri, KaynakRotalari } from '../satis/nedenler.ts';
import type { PlanVerisi } from '../tipler.ts';
import { KAYNAKSIZ, type KokpitModeli } from './kurallar.ts';

// 5525: yerleşmeyen adımın kendi eksiği (süre, kaynak, vardiya). Sunucu ölçer; Kokpit yalnız adımına bağlar ve cümlesini gösterir.
export type AdimNedeniKaydi = AdimNedenleriCevabi['adimlar'][number];
export type AdimNedenleri = ReadonlyMap<string, AdimNedeniKaydi>;

export const ADIM_NEDENLERI_YOLU = '/plan/adim-nedenleri';
// Uçun yetkisiyle aynı: planlama çalışmasını okuyan.
export const ADIM_NEDENLERI_ISLEMI = 'plan.planlama-oku';

// Kaynağı bulunan adımın başlığı kaynak eksiği söylemez; eksik altındaki cümlededir.
const YERLESMEDI = 'Yerleşmedi';
const BASLIK: Partial<Record<AdimNedeniKaydi['nedenKodu'], string>> = { 'sure-bos': 'Süresi girilmemiş', 'yetki-disi': YERLESMEDI, 'rotada-yok': YERLESMEDI, 'emir-beklemede': YERLESMEDI };
export const kaynaksizYazisi = (n: AdimNedeniKaydi | undefined): string => (n === undefined ? KAYNAKSIZ : BASLIK[n.nedenKodu] ?? (n.kaynakTuru === 'kisi' ? 'Uygun kişi yok' : 'Uygun makine yok'));

// Kokpit adımı "<sipariş>.<rota sırası>" kimliğiyle, sunucu emrin motordaki op numarasıyla bilir. Kökte numara ürünün rotasındaki, alt düğümde
// emirdeki numaradır; eski rotalı kayıtta (asil) numara adımın kendisindedir. Karşılığı bulunmayan neden atlanır.
export function kokpitNedenleri(
  l: AdimNedenleriCevabi['adimlar'], D: Pick<PlanVerisi, 'siparisler' | 'urunler'>, emirler: KaynakEmirleri | null, rotalar: KaynakRotalari | null,
): AdimNedenleri {
  const h = new Map<string, AdimNedeniKaydi>();
  const emrin = new Map<string, AdimNedeniKaydi[]>();
  for (const n of l) emrin.set(String(n.uretimEmriId), [...(emrin.get(String(n.uretimEmriId)) ?? []), n]);
  const urun = new Map(D.urunler.map((u) => [u.id, u]));
  const emir = new Map((emirler?.orders ?? []).map((o) => [o.id, o]));
  for (const s of D.siparisler) {
    const kok = s.id.split('-Y')[0] ?? '', nedenler = emrin.get(kok);
    if (nedenler === undefined) continue;
    const u = urun.get(s.urun), rota = u?.rota ?? [], eski = u?.asil !== undefined;
    const d = typeof s['dugum'] === 'string' ? emir.get(kok)?.dugumler?.find((x) => x.dugum === s['dugum']) : undefined;
    if (typeof s['dugum'] === 'string' && d === undefined) continue;
    const adimlar = [...(rotalar?.[d?.itemId ?? emir.get(kok)?.itemId ?? s.urun]?.steps ?? [])].sort((p, q) => p.seq - q.seq);
    const k = (no: number): string | undefined => (eski ? rota.find((a) => a.opNo === no) : rota[adimlar.findIndex((t) => ((t.opNo ?? 0) > 0 ? t.opNo : t.seq) === no)])?.k;
    for (const n of nedenler) {
      const no = d === undefined ? n.motorOpNo : d.adimlar.find((x) => x.opNo === n.opNo)?.kaynakOpNo;
      const adim = no == null ? undefined : k(no);
      if (adim !== undefined) h.set(`${s.id}.${adim}`, n);
    }
  }
  return h;
}

export interface AdimNedenleriBaglami { nedenler: AdimNedenleri; acabilir: (islem: string) => boolean }
const BOS: AdimNedenleri = new Map();
export const AdimNedenleriSaglayici = createContext<AdimNedenleriBaglami>({ nedenler: BOS, acabilir: () => false });
export const useAdimNedenleri = (): AdimNedenleriBaglami => useContext(AdimNedenleriSaglayici);

// Yalnız yeri olmayan adım varken okunur; okunana kadar ve okunamazsa ekranda motorun nedeni kalır. Kişi eksiği başka sekmede düzeltip
// dönünce ve plan verisi yenilenince yeniden okunur.
export function useAdimNedeniOkumasi(
  m: Pick<KokpitModeli, 'emirler' | 'isler'>, D: Pick<PlanVerisi, 'siparisler' | 'urunler'>, durum: { emirler?: KaynakEmirleri | null; routes?: KaynakRotalari | null } | null, okur: boolean,
): AdimNedenleri {
  const yersiz = useMemo(() => (okur ? m.emirler.flatMap((e) => e.adimlar.filter((a) => m.isler[a.id] === undefined).map((a) => a.id)).join(',') : ''), [m.emirler, m.isler, okur]);
  const [liste, setListe] = useState<AdimNedenleriCevabi['adimlar'] | null>(null);
  useEffect(() => {
    if (yersiz === '') { setListe(null); return undefined; }
    let canli = true, sira = 0;
    const oku = (): void => {
      const benim = ++sira;
      void api.get<AdimNedenleriCevabi>(ADIM_NEDENLERI_YOLU).then((c) => c.adimlar).catch(() => null).then((l) => { if (canli && benim === sira) setListe(l); });
    };
    const donunce = (): void => { if (document.visibilityState === 'visible') oku(); };
    oku();
    document.addEventListener('visibilitychange', donunce);
    return () => { canli = false; document.removeEventListener('visibilitychange', donunce); };
  }, [yersiz, durum]);
  const emirler = durum?.emirler ?? null, rotalar = durum?.routes ?? null;
  return useMemo(() => (liste === null ? BOS : kokpitNedenleri(liste, D, emirler, rotalar)), [liste, D, emirler, rotalar]);
}
