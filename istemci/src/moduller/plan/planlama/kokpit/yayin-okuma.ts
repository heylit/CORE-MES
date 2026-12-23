import { useEffect, useRef, useState } from 'react';
import type { SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { useCanliFarki, type OkunanFark } from '../motor/atolye/canli-farki.ts';
import type { TaslakYazici } from './taslak.ts';

// Kapı ve şerit aynı okumadan beslenir: planların listesi (canlı sürüm, onay bekleyenler) ve kişinin planının canlıya farkı.
export function useYayin(o: PlanlamaEkranOzellikleri, taslak: TaslakYazici | null, acik: boolean): {
  sen: SenaryolarCevabi | null; senYaz: (s: SenaryolarCevabi) => void; fark: OkunanFark; onayda: number;
} {
  const [sen, senYaz] = useState<SenaryolarCevabi | null>(o.depo.senaryolar);
  useEffect(() => { senYaz(o.depo.senaryolar); }, [o.depo.senaryolar]);
  const taslakSurumu = taslak?.cevap?.taslak?.surum ?? null;
  const fark = useCanliFarki({
    calisma: o.calisma, canliSurum: sen?.canliSurum ?? null, taslakSurumu,
    bekle: taslak !== null && ((taslak.cevap === null && taslak.hata === null) || taslak.mesgul || taslak.diziliyor),
  });
  const { yenile, cevap, guncel } = fark;
  // Şerit açılırken liste yeniden okunur: karar, ekranda bekleyen eski bir farka göre verilmez.
  const acikti = useRef(false);
  useEffect(() => { if (acik && !acikti.current) yenile(); acikti.current = acik; }, [acik, yenile]);
  // Sunucu başka canlı sürüm söylüyorsa (başkası canlıya aldı) planların listesi, başka taslak sürümü söylüyorsa (kişinin öteki sekmesi)
  // taslak yeniden okunur. Aynı sürüm için bir kez sorulur: okuma gecikirse istek döngüye girmez.
  const sorulan = useRef('');
  const canliSurum = sen?.canliSurum ?? null, planSurumu = cevap?.planSurumu ?? null, sunucuTaslagi = cevap?.gonderme?.taslakSurumu ?? null;
  const taslakYenile = taslak?.yenile;
  useEffect(() => {
    if (!guncel || cevap == null) return;
    const anahtar = `${String(planSurumu)}|${String(sunucuTaslagi)}`;
    if (sorulan.current === anahtar) return;
    if (canliSurum !== null && planSurumu !== null && planSurumu !== canliSurum) { sorulan.current = anahtar; api.get<SenaryolarCevabi>('/plan/senaryolar').then(senYaz, () => undefined); }
    if (taslakYenile !== undefined && sunucuTaslagi !== taslakSurumu) { sorulan.current = anahtar; void taslakYenile(); }
  }, [guncel, cevap, canliSurum, planSurumu, sunucuTaslagi, taslakSurumu, taslakYenile]);
  return { sen, senYaz, fark, onayda: sen?.senaryolar.filter((x) => x.durum === 'onayda').length ?? 0 };
}
