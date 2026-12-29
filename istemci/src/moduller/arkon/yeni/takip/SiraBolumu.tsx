import { sahaAtamasi, tmiPlani } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { parcaEtiketi } from '../../../../../../arkon/web/src/data/parca.ts';
import type { Pkg } from '../../../../../../arkon/shared/model.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { dakikaMetni, gunAySaat, sayi } from '../cekirdek/bicim.ts';
import { kalanMs, tmiIsi, type Tahmin } from '../pano/kurallar.ts';
import { PlanCipi } from '../pano/PlanCipi.tsx';
import { SahaRozeti } from '../pano/SahaAtamasi.tsx';
import type { SiraIslemleri } from '../pano/useSiraIslemleri.tsx';
import { planSatiri, terminYazisi, type TahtaIsi } from './tahta.ts';

const SABIT_SOZLERI = { kilitli: 'Plan bu işi kilitli tutuyor; sırası değişmez.', dondurulmus: 'Plan bu işi dondurulmuş tutuyor; sırası değişmez.' } as const;

// Ayrıntıda işin istasyon sırası ve yeri: kartın sürüklemesiyle aynı işlemler düğmeyle (5559).
export function SiraBolumu({ i, p, islem, sira, gorunen, tahmin, istasyonlar }: {
  i: TahtaIsi; p: Pkg; islem: SiraIslemleri; sira: number | null; gorunen: readonly Pkg[]; tahmin: Tahmin | undefined; istasyonlar: readonly string[];
}) {
  const plan = tmiPlani(p), saha = sahaAtamasi(p), pay = parcaEtiketi(p);
  const adim = (ad: string, yon: -1 | 1 | 'bas', simge?: 'up' | 'down') => {
    // `disabled` odağı düşürür, pencere Escape'i duymaz olurdu: düğme açık kalır, kapalı olduğunu söyler.
    const yok = !islem.adimVar(p, gorunen, yon), kapali = yok || islem.yaziliyor;
    return <Dugme {...(simge ? { simge } : {})} aria-disabled={kapali} title={yok && yon === 'bas' ? 'Zaten başta ya da üstündeki işi plan yerinde tutuyor' : undefined}
      onClick={() => { if (!kapali) islem.adim(p, gorunen, yon, true); }}>{ad}</Dugme>;
  };
  const tasinir = islem.planDuzenle && !tmiIsi(p);
  return (
    <section className="tc-ip-sira" aria-label="Sıra">
      <h3 role="status">{sira === null ? p.machine || 'İstasyonu yok' : `${p.machine} sırasında ${String(sira)}.`}{p.mc ? <small> · {p.mc}</small> : null}</h3>
      {pay === null ? null : <p>{pay}. Aşağıdaki durum ve malzeme işin bütünü içindir.</p>}
      {i.tur === 'butun' ? <p>Bu iş paylara bölündü. Buradaki sıra plan taslağına yazılır; istasyon sırasını paylar tutar.</p> : null}
      {islem.siralanir(p) || islem.verilir(p) || tasinir ? (
        <div className="tc-ip-sira-dugmeler">
          {islem.siralanir(p) ? <>{adim('En başa', 'bas')}{adim('Yukarı', -1, 'up')}{adim('Aşağı', 1, 'down')}</> : null}
          {islem.verilir(p) ? <Dugme simge="cpu" onClick={() => { islem.ver(p); }}>Başka yere ver</Dugme> : null}
          {tasinir ? (
            <select className="tc-ay3-secim" aria-label="İstasyona taşı" value={istasyonlar.includes(p.machine) ? p.machine : ''} onChange={(o) => { if (o.target.value) islem.istasyonaTasi(p, o.target.value); }}>
              <option value="">İstasyona taşı…</option>
              {istasyonlar.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          ) : null}
        </div>
      ) : null}
      <p>{plan === null ? null : `${planSatiri(p)}. `}{tahmin === undefined ? null : tahmin.start && tahmin.end ? `Sıraya göre ${gunAySaat(tahmin.start)} başlar, ${gunAySaat(tahmin.end)} biter.` : 'Sıraya göre takvime sığmıyor.'}{plan?.sabit === undefined ? null : ` ${SABIT_SOZLERI[plan.sabit]}`}</p>
      <PlanCipi p={p} />
      {saha === null ? null : <SahaRozeti s={saha} planaDon={islem.ataDuzenle ? () => { islem.sahaPlanaDon(p); } : null} />}
      {i.s === null ? (
        <p>{[p.part, p.partNo, p.op, p.rev ? `Rev ${p.rev}` : ''].filter(Boolean).join(' · ')}. {sayi(i.r?.good ?? 0)} / {sayi(p.target || 0)} adet, kalan {dakikaMetni(kalanMs(p, i.r))}. Termin {terminYazisi(i)}.</p>
      ) : null}
    </section>
  );
}
