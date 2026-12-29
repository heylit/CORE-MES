import type { HTMLAttributes } from 'react';
import type { TakipEylemi } from '#paylasilan/sozlesme/is-takibi.ts';
import { sahaAtamasi, tmiPlani } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { parcaEtiketi } from '../../../../../../arkon/web/src/data/parca.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { EYLEM_SIMGELERI, type Yap } from './eylem.tsx';
import { eksikHazirlik, eylemAdi } from './kurallar.ts';
import { bittiMi, isNo, kartAdi, opNo, parcaAdi, terminYazisi, type DurumSozu, type TahtaIsi } from './tahta.ts';

export interface KartBilgisi {
  soz: DurumSozu;
  // Emir numarasının kısa yazımı ve sütundaki sırası (sıra sütunu değilse null).
  kisaNo: string; sira: number | null;
  gec: boolean;
  plan: { kisa: string; tam: string } | null;
  // "Planla karşılaştır" açıkken plandaki yer.
  planSatiri: string | null;
  // Sütunun söylemediği yer: makine ya da istasyon.
  yer: string | null;
}
interface Ozellikler {
  i: TahtaIsi; b: KartBilgisi; ac: () => void;
  // Durum sütununda kartın tek düğmesi; sıra sütunlarında yoktur, eylemler ayrıntıdadır.
  eylem?: { e: TakipEylemi; yap: Yap; sozlu: boolean } | undefined;
  kapsayici?: HTMLAttributes<HTMLElement> & { 'data-suruklenen'?: boolean | undefined; 'data-uzerinde'?: boolean | undefined; 'data-uzun'?: boolean | undefined };
}

// 5559: iki satırlı iş kartı. Tam numara, parça no, kişiler ve saatler ipucunda ve ayrıntıdadır; ipucunda yazan her şey ayrıntıda da vardır.
export function KisaKart({ i, b, ac, eylem, kapsayici }: Ozellikler) {
  const { s, p } = i;
  const ad = kartAdi(i), op = opNo(i), saha = sahaAtamasi(p), sabit = tmiPlani(p)?.sabit, pay = i.tur === 'pay' ? parcaEtiketi(p) : null;
  const eksik = s === null ? [] : eksikHazirlik(s);
  const verilecek = eylem === undefined ? 0 : s?.verilecek ?? 0;
  const acil = s?.acil ?? p?.priority === 'urgent';
  const biten = s !== null && i.tur !== 'pay' ? s.biten / Math.max(1, s.hedef) : (i.r?.good ?? 0) / Math.max(1, p?.target ?? 1);
  return (
    <article className="tc-ip-kart" data-ton={b.soz.ton} data-is={s?.isEmriId ?? p?.tmi?.isEmriId} data-kayma={i.anahtar} aria-label={ad} {...kapsayici}>
      <button type="button" className="tc-ip-kart-ac" onClick={ac} aria-label={`${ad} ayrıntısı: ${parcaAdi(i)}, ${b.soz.tam}${b.sira === null ? '' : `, sırada ${String(b.sira)}.`}${b.gec ? ', gecikecek' : ''}`}
        title={[isNo(i), [parcaAdi(i), s?.parcaNo ?? p?.partNo].filter(Boolean).join(' · '), b.soz.tam].join('\n')}>
        <span className="tc-ip-ust">
          {b.sira === null ? null : <i>{b.sira}</i>}
          <b className="tc-ip-mono">{b.kisaNo}</b>
          <span className="tc-ip-ad">{parcaAdi(i)}</span>
          {pay === null ? null : <span className="tc-ip-pay" title={pay}>{pay.split(' · ')[0]}</span>}
          {b.plan === null ? null : <span className="tc-ip-planda" title={b.plan.tam}><Simge ad="gantt" boyut="k" />{b.plan.kisa}</span>}
          {sabit === undefined ? null : <span title={sabit === 'kilitli' ? 'Planda kilitli' : 'Planda dondurulmuş'}><Simge ad="lock" boyut="k" /></span>}
          {saha === null ? null : <span title={`Hazırlık verdi: ${saha.hedef}`}><Simge ad="user" boyut="k" /></span>}
          {eksik.length === 0 ? null : <span className="tc-ip-uyari" title={`${eksik.join(', ')} yok`}><Simge ad="clipboard-check" boyut="k" /></span>}
          {acil ? <em>Acil</em> : null}
        </span>
        <span className="tc-ip-alt">
          <strong>{b.soz.simge === undefined ? null : <Simge ad={b.soz.simge} boyut="k" />}{b.soz.soz}</strong>
          {op === null ? null : <span>OP{op}</span>}
          <span className="tc-ip-yer">{verilecek > 0 && eylem?.sozlu !== true ? <b>· {sayi(verilecek)} verilecek </b> : null}{b.yer === null ? '' : `· ${b.yer}`}</span>
          <span className="tc-ip-termin" data-gec={b.gec || undefined}>{b.gec ? <Simge ad="alert" boyut="k" /> : null}{terminYazisi(i)}</span>
        </span>
        {verilecek > 0 && eylem?.sozlu === true ? <span className="tc-ip-verilecek">{sayi(verilecek)} adet teslim edilecek</span> : null}
        {b.planSatiri === null ? null : <span className="tc-ip-plan">{b.planSatiri}</span>}
        {b.soz.simge === undefined || bittiMi(i) ? null : <svg className="tc-ip-cubuk" aria-hidden="true" preserveAspectRatio="none"><rect width={`${String(Math.min(1, biten) * 100)}%`} height="100%" /></svg>}
      </button>
      {eylem === undefined || s === null ? null : (
        <button type="button" className="tc-ip-eylem" data-sozlu={eylem.sozlu || undefined} onClick={() => { eylem.yap(eylem.e, s); }} title={eylemAdi(eylem.e, s)} aria-label={`${ad} · ${eylemAdi(eylem.e, s)}`}>
          <Simge ad={EYLEM_SIMGELERI[eylem.e]} />{eylem.sozlu ? <span>{eylemAdi(eylem.e, s)}</span> : null}
        </button>
      )}
    </article>
  );
}
