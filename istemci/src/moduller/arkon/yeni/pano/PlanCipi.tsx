import { PLAN_ETIKETI, SIRA_ONAYI, planEtiketi, siraOnayi, tmiPlani } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import type { Pkg } from '../../../../../../arkon/shared/model.ts';
import { Cip } from './ortak.tsx';

// Rotalı işin plan durumu ve taslaktaki sıra (hazirlik.ts PlanChip).
export function PlanCipi({ p, sira = false }: { p: Pkg; sira?: boolean }) {
  const e = planEtiketi(p);
  const d = tmiPlani(p);
  const o = siraOnayi(p);
  return (
    <>
      {e && <Cip renk={e === 'planlanmadi' ? 'idle' : e === 'kaynak-farkli' ? 'stop' : 'hold'} simge={e === 'hazirlik-bekliyor' ? 'clock' : 'alert'}>{PLAN_ETIKETI[e]}</Cip>}
      {o && <Cip renk={o === 'taslakta' ? 'idle' : 'hold'} simge="clock" baslik="Sıra canlıya plan onaylanıp canlıya alınınca geçer">{SIRA_ONAYI[o]}</Cip>}
      {sira && d?.canli && d.sira ? <small className="tc-ay3-not">Plan sırası {d.sira}</small> : null}
    </>
  );
}
