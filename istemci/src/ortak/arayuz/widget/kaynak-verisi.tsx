import { useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { QueryClientContext, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AnaSayfaKaynagi } from '../../rota/ana-sayfa.ts';
import type { Akis, AkisVerisi } from '../../rota/mini-pano.ts';
import { GrafikKipiBaglami, MasaustuBaglami, type GrafikKipi } from '../grafik/kucuk.tsx';
import { PanoKaynakBaglami, type KaynakVerisi } from '../pano-baglami.ts';
import type { WidgetTanimi } from './dizilim.ts';
import { ARALIK_MS, SEYREK_ARALIK_MS, WidgetIstemcisi, widgetSorgulari } from './yenileme.ts';

function useWidgetIstemcisi(ana: QueryClient, anahtar: string, seyrek: boolean): WidgetIstemcisi {
  const masaustu = useContext(MasaustuBaglami);
  return useMemo(() => new WidgetIstemcisi(ana, anahtar, seyrek ? SEYREK_ARALIK_MS : ARALIK_MS, masaustu), [ana, anahtar, seyrek, masaustu]);
}

type Bildir = (anahtar: string, veri: KaynakVerisi) => void;

// İş ve ölçü kaynağı görünmez çizilir, verisini bildirir; grafik kaynağı kendi küçük çizimini burada yapar.
export function KaynakYeri({ kaynak, kip, bildir }: { kaynak: AnaSayfaKaynagi; kip: GrafikKipi; bildir: Bildir }) {
  const { anahtar } = kaynak;
  const istemci = useWidgetIstemcisi(useQueryClient(), anahtar, kaynak.seyrek === true);
  const kendi = useCallback((veri: KaynakVerisi) => { bildir(anahtar, veri); }, [bildir, anahtar]);
  return (
    <QueryClientContext.Provider value={istemci}>
      <PanoKaynakBaglami.Provider value={kendi}>
        <GrafikKipiBaglami.Provider value={kip}><kaynak.kaynak /></GrafikKipiBaglami.Provider>
      </PanoKaynakBaglami.Provider>
    </QueryClientContext.Provider>
  );
}

export const akisAnahtari = (a: Pick<Akis, 'anahtar'>): string => `akis-${a.anahtar}`;
// Yalnız açık bölüm okunur; öteki bölümün geç gelen cevabı kendi anahtarıyla bildirilir, açık olanın üstüne yazılmaz.
export function AkisYeri({ akis, saat, bildir }: { akis: Akis; saat: number; bildir: (anahtar: string, veri: AkisVerisi | null | undefined) => void }) {
  const { anahtar } = akis;
  const istemci = useWidgetIstemcisi(useQueryClient(), akisAnahtari(akis), akis.seyrek === true);
  const kendi = useCallback((veri: AkisVerisi | null | undefined) => { bildir(anahtar, veri); }, [bildir, anahtar]);
  return <QueryClientContext.Provider value={istemci}><akis.ekran saat={saat} bildir={kendi} /></QueryClientContext.Provider>;
}

export function MiniPanoYeri({ tanim, kip }: { tanim: WidgetTanimi; kip: GrafikKipi }) {
  const istemci = useWidgetIstemcisi(useQueryClient(), tanim.anahtar, tanim.mini?.seyrek === true);
  const Ekran = kip === 'serit' ? tanim.mini?.serit : tanim.mini?.ekran;
  return Ekran === undefined ? null : <QueryClientContext.Provider value={istemci}><Ekran /></QueryClientContext.Provider>;
}

export interface KaynakVerileri { veriler: ReadonlyMap<string, KaynakVerisi>; bildir: Bildir }

// Okuma düşünce kaynak null bildirir; ekrandaki son iyi değer silinmez, yanında "Yenilenemedi" ve saati yazılır.
export function useKaynakVerileri(): KaynakVerileri {
  const [veriler, verilerYaz] = useState<ReadonlyMap<string, KaynakVerisi>>(() => new Map());
  const bildir = useCallback<Bildir>((anahtar, veri) => {
    verilerYaz((onceki) => {
      const eski = onceki.get(anahtar);
      if (eski !== undefined && eski !== null && (veri === null || veri === undefined)) return onceki;
      if (onceki.has(anahtar) && JSON.stringify(eski) === JSON.stringify(veri)) return onceki;
      return new Map(onceki).set(anahtar, veri);
    });
  }, []);
  return { veriler, bildir };
}

// saat: kaynağın en eski sorgusunun son iyi okuması; hiç okunmadıysa 0.
export interface KaynakDurumu { saat: number; hata: boolean }

export function useKaynakDurumlari(): ReadonlyMap<string, KaynakDurumu> {
  const ana = useQueryClient();
  const son = useRef<{ iz: string; harita: ReadonlyMap<string, KaynakDurumu> }>({ iz: '', harita: new Map() });
  const oku = useCallback(() => {
    const harita = new Map<string, KaynakDurumu>();
    for (const { sorgu, metalar } of widgetSorgulari(ana)) {
      for (const { widget } of metalar) {
        const once = harita.get(widget);
        const { dataUpdatedAt: saat, status } = sorgu.state;
        harita.set(widget, { saat: once === undefined ? saat : Math.min(once.saat, saat), hata: status === 'error' || once?.hata === true });
      }
    }
    const iz = [...harita].map(([a, d]) => `${a}:${String(d.saat)}:${String(d.hata)}`).join('|');
    if (iz !== son.current.iz) son.current = { iz, harita };
    return son.current.harita;
  }, [ana]);
  const abone = useCallback((d: () => void) => ana.getQueryCache().subscribe(d), [ana]);
  return useSyncExternalStore(abone, oku);
}

export const enYeni = (durumlar: ReadonlyMap<string, KaynakDurumu>): number => Math.max(0, ...[...durumlar.values()].map((d) => d.saat));
const kaynakDurumlari = (tanim: WidgetTanimi, durumlar: ReadonlyMap<string, KaynakDurumu>): KaynakDurumu[] =>
  (tanim.mini === undefined ? tanim.kaynaklar.map((k) => k.anahtar) : [tanim.anahtar]).flatMap((a) => durumlar.get(a) ?? []);
// Okunabilen kaynakların en eskisi; düşen kaynağın eskiliğini kendi kutusu yazar.
export const enEski = (widgetlar: readonly WidgetTanimi[], durumlar: ReadonlyMap<string, KaynakDurumu>, akis?: string): number => {
  const okunan = akis === undefined ? undefined : durumlar.get(akis);
  const saatler = [...widgetlar.flatMap((w) => kaynakDurumlari(w, durumlar)), ...(okunan === undefined ? [] : [okunan])].filter((d) => !d.hata && d.saat > 0).map((d) => d.saat);
  return saatler.length === 0 ? 0 : Math.min(...saatler);
};
export function widgetDurumu(tanim: WidgetTanimi, durumlar: ReadonlyMap<string, KaynakDurumu>): KaynakDurumu | undefined {
  const hatali = kaynakDurumlari(tanim, durumlar).filter((d) => d.hata);
  return hatali.length === 0 ? undefined : { hata: true, saat: Math.min(...hatali.map((d) => d.saat)) };
}

// İş ve ölçü kaynaklarının görünmez çizimi; aynı kaynağı iki widget okursa bir kez.
export function GizliKaynaklar({ widgetlar, bildir }: { widgetlar: readonly WidgetTanimi[]; bildir: Bildir }) {
  const kaynaklar = [...new Map(widgetlar.flatMap((w) => w.kaynaklar).filter((k) => k.tur !== 'grafik').map((k) => [k.anahtar, k])).values()];
  return <div hidden>{kaynaklar.map((k) => <KaynakYeri key={k.anahtar} kaynak={k} kip="widget" bildir={bildir} />)}</div>;
}
