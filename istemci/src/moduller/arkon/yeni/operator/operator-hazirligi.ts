import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { operatorHazirlikListesi } from '#paylasilan/operator-hazirligi.ts';
import type { OperatorHazirligiCevabi, OperatorHazirlikIsaretleCevabi, OperatorHazirlikIsareti, OperatorHazirlikMaddesi } from '#paylasilan/sozlesme/arkon.ts';
import { ApiHatasi, api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import type { Is } from './tipler.ts';

// 4272 (karar 07.12 madde 1, 2): "Sıradaki işe hazırlan" listesi ve işaretleri sunucudadır. Liste paketin türüne göre seçilir (türde açık
// madde yoksa genel). İşaret gönderilene kadar "gönderiliyor" görünür; bağlantı yoksa kuyrukta bekler ve bağlantı dönünce yeniden gider
// (aynı hedef hâl; sunucu yeniden gönderimi yazmaz). 409/404/400 kalıcıdır: yeniden denenmez, ileti çıkar ve hâl yenilenir (Risk 4).
const ANAHTAR = ['arkon', 'operator-hazirligi'] as const;
const YENIDEN_DENE_MS = 15_000;
// Ağ ya da sunucu hatasında bekleme her denemede iki katına çıkar (15 sn ... 5 dk); bağlantı dönünce hemen denenir.
const EN_UZUN_BEKLEME_MS = 300_000;

export interface HazirlikMaddesiHali { madde: OperatorHazirlikMaddesi; isaretli: boolean; gonderiliyor: boolean; kisi: string | null; zaman: string | null }
export interface IsHazirligi { maddeler: HazirlikMaddesiHali[]; x: number; y: number }
interface Bekleyen { isEmriId: number; maddeId: number; isaretli: boolean; beklenen: number | null }

export const tmiIsEmriKimligi = (is: Pick<Is, 'pkg'>): number | null => {
  const t = is.pkg && typeof is.pkg === 'object' ? (is.pkg as { tmi?: { isEmriId?: unknown } | null }).tmi : null;
  const id = t && typeof t === 'object' ? t.isEmriId : undefined;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
};
const anahtar = (isEmriId: number, maddeId: number) => `${String(isEmriId)}:${String(maddeId)}`;
const kalici = (h: unknown) => h instanceof ApiHatasi && (h.durum === 409 || h.durum === 404 || h.durum === 400 || h.durum === 403);

export function isHazirligi(cevap: OperatorHazirligiCevabi | undefined, is: Pick<Is, 'pkg'>, bekleyenler: ReadonlyMap<string, Bekleyen>): IsHazirligi | null {
  const isEmriId = tmiIsEmriKimligi(is);
  if (cevap === undefined || isEmriId === null) return null;
  const tur = typeof is.pkg?.opType === 'string' ? is.pkg.opType : null;
  const isaretler = new Map((cevap.isler.find((x) => x.isEmriId === isEmriId)?.isaretler ?? []).map((x) => [x.maddeId, x]));
  const maddeler = operatorHazirlikListesi(cevap.maddeler, tur).map((madde) => {
    const s: OperatorHazirlikIsareti | undefined = isaretler.get(madde.id);
    const b = bekleyenler.get(anahtar(isEmriId, madde.id));
    return { madde, isaretli: b?.isaretli ?? s?.isaretli ?? false, gonderiliyor: b !== undefined, kisi: b ? null : s?.kisi ?? null, zaman: b ? null : s?.zaman ?? null };
  });
  return { maddeler, x: maddeler.filter((m) => m.isaretli).length, y: maddeler.length };
}

export function useOperatorHazirligi(isler: readonly Pick<Is, 'pkg'>[], bildir: (ileti: string) => void) {
  const istemci = useQueryClient();
  const idler = useMemo(() => [...new Set(isler.map(tmiIsEmriKimligi).filter((x): x is number => x !== null))].sort((a, b) => a - b).slice(0, 50), [isler]);
  const sorgu = useQuery({
    queryKey: [...ANAHTAR, idler.join(',')],
    queryFn: () => api.get<OperatorHazirligiCevabi>(`/arkon/operator-hazirligi?isEmriIdleri=${idler.join(',')}`),
    enabled: idler.length > 0, staleTime: 30_000,
  });
  const [bekleyenler, bekleyenYaz] = useState<ReadonlyMap<string, Bekleyen>>(new Map());
  const yolda = useRef(new Set<string>());
  const sonraki = useRef(new Map<string, { zaman: number; bekleme: number }>());
  const bildirRef = useRef(bildir);
  bildirRef.current = bildir;

  const gonder = useCallback((b: Bekleyen) => {
    const k = anahtar(b.isEmriId, b.maddeId);
    if (yolda.current.has(k)) return;
    yolda.current.add(k);
    void tekrarKorumaliGonder((d) => api.post<OperatorHazirlikIsaretleCevabi>(`/arkon/operator-hazirligi/${String(b.isEmriId)}/isaretle`,
      { maddeId: b.maddeId, isaretli: b.isaretli, beklenen: b.beklenen }, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs }))
      .then((c) => {
        istemci.setQueriesData<OperatorHazirligiCevabi>({ queryKey: ANAHTAR }, (eski) => eski && {
          ...eski, isler: eski.isler.map((x) => (x.isEmriId === c.isEmriId ? { isEmriId: c.isEmriId, isaretler: c.isaretler } : x)),
        });
        sonraki.current.delete(k);
        bekleyenYaz((m) => { const y = new Map(m); y.delete(k); return y; });
      }, (h: unknown) => {
        if (!kalici(h)) {
          const bekleme = Math.min(EN_UZUN_BEKLEME_MS, (sonraki.current.get(k)?.bekleme ?? YENIDEN_DENE_MS / 2) * 2);
          sonraki.current.set(k, { zaman: Date.now() + bekleme, bekleme });
          return;
        }
        sonraki.current.delete(k);
        bekleyenYaz((m) => { const y = new Map(m); y.delete(k); return y; });
        bildirRef.current(hataIletisi(h, 'Hazırlık işareti yazılamadı.'));
        void istemci.invalidateQueries({ queryKey: ANAHTAR });
      })
      .finally(() => { yolda.current.delete(k); });
  }, [istemci]);

  // Bağlantı yokken kalan işaretler aralıkla ve bağlantı dönünce yeniden gider.
  useEffect(() => {
    if (bekleyenler.size === 0) return undefined;
    const dene = (hemen: boolean) => {
      for (const b of bekleyenler.values()) {
        const z = sonraki.current.get(anahtar(b.isEmriId, b.maddeId));
        if (hemen || z === undefined || z.zaman <= Date.now()) gonder(b);
      }
    };
    const aralik = () => { dene(false); };
    const baglandi = () => { dene(true); };
    const sayac = setInterval(aralik, YENIDEN_DENE_MS);
    window.addEventListener('online', baglandi);
    return () => { clearInterval(sayac); window.removeEventListener('online', baglandi); };
  }, [bekleyenler, gonder]);

  const degistir = useCallback((is: Pick<Is, 'pkg'>, maddeId: number) => {
    const h = isHazirligi(sorgu.data, is, bekleyenler);
    const isEmriId = tmiIsEmriKimligi(is);
    const m = h?.maddeler.find((x) => x.madde.id === maddeId);
    if (isEmriId === null || m === undefined || m.gonderiliyor) return;
    const sonOlay = sorgu.data?.isler.find((x) => x.isEmriId === isEmriId)?.isaretler.find((x) => x.maddeId === maddeId)?.sonOlay ?? null;
    const b: Bekleyen = { isEmriId, maddeId, isaretli: !m.isaretli, beklenen: sonOlay };
    bekleyenYaz((eski) => new Map(eski).set(anahtar(isEmriId, maddeId), b));
    gonder(b);
  }, [sorgu.data, bekleyenler, gonder]);

  const hali = useCallback((is: Pick<Is, 'pkg'>) => isHazirligi(sorgu.data, is, bekleyenler), [sorgu.data, bekleyenler]);
  return { hali, degistir, bekleyenSayisi: bekleyenler.size };
}
