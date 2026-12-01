import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { PlanSurumCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Dugme, Simge } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { seritDurumu, seritOzeti } from './plan-seridi.ts';
import { anahtarlar, RR_ANAHTARI, type RrDurumu } from './veri.ts';

// Her sekmenin üstündeki plan şeridi: canlı plan durumu ve son canlıya alma. Bu ekran planı yazmaz: bekleyen değişiklik
// varken eski "Onaya gönder" yerine planın yazıldığı Planlama'ya bağ verilir (2496 b; bu şerit için 357 b'nin pasif düğmesi kalktı).
// Canlı plan sürümü eski ekrandaki aralıkla sorulur; değişmişse "plan değişti", kim ve ne zaman, ve Yenile (yalnız okuma).
const SURUM_ARALIGI_MS = 20_000;
export const PLANLAMA_YOLU = '/plan';

export function PlanSeridi({ durum, yerlesimOkunamadi }: { durum: RrDurumu; yerlesimOkunamadi: boolean }) {
  const istemci = useQueryClient();
  const [acik, acikYaz] = useState(false);
  const canli = durum.planCanli;
  const surum = useQuery({
    queryKey: [...RR_ANAHTARI, 'plan-surum'],
    queryFn: () => api.get<PlanSurumCevabi>('/plan/surum'),
    refetchInterval: SURUM_ARALIGI_MS,
    refetchIntervalInBackground: false,
    enabled: canli !== undefined,
  });
  if (canli === undefined) return null;

  const s = seritDurumu(canli, yerlesimOkunamadi ? null : durum.planYerlesim, surum.data ?? null, durum.planMotoru);
  const o = seritOzeti(s, canli, new Date());
  const yenile = () => { void istemci.invalidateQueries({ queryKey: anahtarlar.veri }); void surum.refetch(); };
  const yersiz = canli.yersizBolmeler ?? [];
  const maddeler = [
    ...o.maddeler,
    ...(yersiz.length > 0 && o.ton !== 'degisti'
      ? [{
        baslik: null, uyari: true,
        metin: `${String(yersiz.length)} bölünmüş iş canlı planda yerleştirilemedi (${yersiz.slice(0, 3).map((y) => y.anahtar.replace('|', ' OP ')).join(', ')}${yersiz.length > 3 ? '…' : ''}): bölme duruyor; kaldırmak için iş kartında "Parçaları birleştir" ve canlıya al.`,
      }]
      : []),
  ];

  // 4101-3 (1 a): kapalıyken tek satır (durum, canlı planın zamanı, motor farkı); "Ayrıntı" ne anlama geldiğini ve uyarıları açar.
  return (
    <div className="tc-rry-plan" data-tur={s.tur} data-ton={o.ton} data-acik={acik ? '' : undefined} role="status" aria-label="Plan durumu">
      <span className="tc-rry-plan-rozet"><Simge ad="gantt" boyut="k" />{o.rozet}</span>
      <span className="tc-rry-plan-ana"><b>{o.ana}</b>{o.ek !== null && <small>{` (${o.ek})`}</small>}</span>
      {o.motor !== null && <span className="tc-rry-plan-uyari">{o.motor}</span>}
      <span className="tc-rry-plan-bosluk" />
      {s.tur === 'degisti' && <Dugme tur="birincil" simge="rotate" onClick={yenile}>Yenile</Dugme>}
      {o.planlamaBagi && (
        <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={PLANLAMA_YOLU}><Simge ad="gantt" />Planlama'da aç</Link>
      )}
      {maddeler.length > 0 && (
        <button type="button" className="tc-rry-plan-ac" aria-expanded={acik} onClick={() => { acikYaz((a) => !a); }}>
          <Simge ad={acik ? 'up' : 'down'} boyut="k" />{acik ? 'Gizle' : `Ayrıntı (${String(maddeler.length)})`}
        </button>
      )}
      {acik && (
        <ol className="tc-rry-plan-liste">
          {maddeler.map((m) => (
            <li key={m.metin} data-uyari={m.uyari ? '' : undefined}>{m.baslik !== null && <b>{m.baslik} </b>}{m.metin}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
