import { useContext, useMemo, useState } from 'react';
import { Dugme, Simge } from '../../../../../ortak/arayuz/index.ts';
import { planGuncel } from '../../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import { KOKPITTE_KUR_NOTU, KOKPITTE_PLANLA_NOTU, kokpitteGoster } from '../../kokpitte.ts';
import { SeritYuvasi } from '../../motor/ust/yuva.ts';
import { CanliOlaylar, DegisiklikListesi } from '../degisiklik-seridi/DegisiklikListesi.tsx';
import { canliBayatMetni, seritListesi, type CanliBayatlik } from '../degisiklik-seridi/kurallar.ts';

// Planın durumu yeni düzenin sayfa başlığında tek yazıdır; eskidiyse basınca neyin değiştiği ve Kokpit'e geçiş açılır.
export function usePlanDurumu(o: PlanlamaEkranOzellikleri): { yazi: string; ton: 'tamam' | 'uyari'; liste: ReturnType<typeof seritListesi>; canli: CanliBayatlik | null; canliMetin: string | null } | null {
  const dis = useContext(SeritYuvasi).dis ?? null; const c = o.calisma; const bayat = o.depo.planSurumu?.bayat;
  return useMemo(() => {
    if (c === null || c.plan === null) return null;
    const canli: CanliBayatlik | null = bayat?.sayilar && bayat.olaylar ? { ...bayat, sayilar: bayat.sayilar, olaylar: bayat.olaylar } : null;
    const canliMetin = canli === null ? null : canliBayatMetni(canli); const liste = seritListesi(c, dis);
    const eski = !planGuncel(c) || liste.length > 0;
    return {
      yazi: eski ? `Plan eskidi${liste.length > 0 ? `, ${String(liste.length)} değişiklik` : ''}` : canliMetin !== null ? 'Canlı plan eskidi' : 'Plan güncel',
      ton: eski || canliMetin !== null ? 'uyari' : 'tamam', liste, canli, canliMetin,
    };
  }, [c, dis, bayat]);
}

export function PlanDurumu({ o }: { o: PlanlamaEkranOzellikleri }) {
  const [acik, acikYaz] = useState(false); const d = usePlanDurumu(o); const duzenler = o.yetki.planYaz;
  if (o.calisma === null) return null;
  if (d === null) {
    return <button type="button" className="tc-yp-plan" data-ton="uyari" title={KOKPITTE_KUR_NOTU} onClick={() => { kokpitteGoster(o); }}><Simge ad="alert" boyut="k" />{duzenler ? "Plan yok, Kokpit'te kur" : 'Plan yok'}</button>;
  }
  if (d.ton === 'tamam') return <span className="tc-yp-plan" data-ton="tamam" role="status"><Simge ad="check" boyut="k" />{d.yazi}</span>;
  return (
    <>
      <button type="button" className="tc-yp-plan" data-ton="uyari" aria-expanded={acik} onClick={() => { acikYaz((x) => !x); }}>
        <Simge ad="alert" boyut="k" />{d.yazi}<Simge ad={acik ? 'up' : 'down'} boyut="k" />
      </button>
      {acik && (
        <section className="tc-yp-degisen" aria-label="Planı eskiten değişiklikler">
          {d.liste.length > 0 && <DegisiklikListesi liste={d.liste} />}
          {d.canli !== null && d.canliMetin !== null && <><p>{d.canliMetin}</p><CanliOlaylar canli={d.canli} /></>}
          <Dugme simge="target" title={KOKPITTE_PLANLA_NOTU} onClick={() => { kokpitteGoster(o); }}>{duzenler ? "Kokpit'te güncelle" : "Kokpit'te aç"}</Dugme>
        </section>
      )}
    </>
  );
}
