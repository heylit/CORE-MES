import { lazy, Suspense, useEffect, useState } from 'react';
import { DurumKutusu, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { ALET_ZORUNLU_ILETISI, aletSecimAnahtari, olcumAletDamgasi, seciliAlet, type OlcumAleti } from '../../../../ortak/cizim/cekirdek/olcum-aleti.ts';
import { ondalikYazi, sinirYazisi } from '../../../../ortak/cizim/kurallar.ts';
import { OlcuGirisi } from '../../../../ortak/cizim/OlcuGirisi.tsx';
import type { CizimTaslagi } from '../../../../ortak/cizim/TeknikResim.tsx';
import { yerel } from '../cekirdek/yerel.ts';
import { olcuSatirlari } from './kurallar.ts';
import type { Meas, PlanItem } from './tipler.ts';
import './olcu-listesi.css';

const AletSecimi = lazy(async () => ({ default: (await import('../kalite/index.tsx')).AletSecimi }));

// 1354 a (kart #1358): Telefon profilinde sunucu PDF ve 3B vermez; Resim sekmesinin yerinde kontrol planının ölçüleri çizimsiz listelenir.
// Ölçüm kuralı teknik resimdekinin aynısıdır (tolerans, virgül kayması önerisi, ölçü aleti zorunlu); kayıt aynı yoldan (olcumYaz) gider.
export interface OlcuListesiOzellikleri {
  plan: readonly PlanItem[];
  operatorOlcer: readonly number[];
  siradaki: readonly number[];
  olcumler: Readonly<Record<string, Meas>>;
  aletler: readonly OlcumAleti[];
  odak: { id: number; n: number } | null;
  saltOkunur: boolean;
  yaz: (m: Record<number, Meas>) => void;
  bildir: (mesaj: string, uygun: boolean) => void;
  parcayiAyir?: ((metin: string, id: number) => void) | undefined;
  duzeltildi?: ((id: number, ilk: number | string) => void) | undefined;
  taslak?: CizimTaslagi | undefined;
  // null: bu cihaz resmi açabilir, işin resmi yoktur.
  not?: null | undefined;
}

export function OlcuListesi(p: OlcuListesiOzellikleri) {
  const satirlar = olcuSatirlari(p.plan, p.operatorOlcer, p.siradaki, p.olcumler);
  const [secili, seciliYaz] = useState<number | null>(null);
  useEffect(() => { if (p.odak) seciliYaz(p.odak.id); }, [p.odak?.n]);
  // Uygun ölçüden sonra operatörün ölçmediği sıradaki noktaya geçilir; sınır dışında durulur.
  const sonra = (b: PlanItem, ok: boolean) => {
    const yer = satirlar.findIndex((s) => s.b.id === b.id);
    const bos = [...satirlar.slice(yer + 1), ...satirlar.slice(0, yer)].find((s) => s.operator && !s.olcum);
    seciliYaz(ok && bos ? bos.b.id : null);
  };
  if (!satirlar.length) return <DurumKutusu durum="bos" mesaj="Bu işin kontrol planında ölçü yok." />;
  return (
    <div className="tc-ay1-olculer">
      <p className="tc-ay1-olculer-not"><Simge ad={p.not === null ? 'ruler' : 'lock'} boyut="k" />{p.not === null ? 'Bu işin resmi yok; ölçüler listeden girilir.' : 'Bu cihazda teknik resim açılmaz; ölçüler listeden girilir.'}</p>
      <ul>
        {satirlar.map((s) => (
          <li key={s.b.id} className={secili === s.b.id ? 'tc-ay1-olculer-acik' : undefined}>
            <button type="button" className="tc-ay1-olculer-satir" aria-expanded={secili === s.b.id} onClick={() => seciliYaz(secili === s.b.id ? null : s.b.id)}>
              <span className="tc-ay1-olculer-no">{s.b.id}</span>
              <span className="tc-ay1-olculer-metin"><b>{s.b.nom}</b><small>{olcuAlti(s.b)}</small></span>
              {s.olcum ? <Rozet ton={s.olcum.ok ? 'tamam' : 'hata'}>{ondalikYazi(s.olcum.v)}</Rozet>
                : s.sirada ? <Rozet ton="uyari">Sırada</Rozet>
                  : s.operator ? null : <Rozet ton="pasif">Kalite</Rozet>}
            </button>
            {secili === s.b.id ? <OlcuGovdesi b={s.b} operator={s.operator} {...p} sonra={(ok) => sonra(s.b, ok)} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

const olcuAlti = (b: PlanItem): string => [b.tol, b.gauge ? null : ondalikYazi(sinirYazisi(b)), b.tool, b.crit ? 'KRİTİK' : null].filter(Boolean).join(' · ');

function OlcuGovdesi({ b, operator, olcumler, aletler, saltOkunur, yaz, bildir, parcayiAyir, duzeltildi, taslak, sonra }: OlcuListesiOzellikleri & { b: PlanItem; operator: boolean; sonra: (ok: boolean) => void }) {
  if (!operator) return <p className="tc-ay1-olculer-govde">Bu ölçü <b>kalite istasyonunda</b> yapılır{b.freq ? ` · ${b.freq}` : ''}.</p>;
  if (saltOkunur) return null;
  const aletiAl = () => seciliAlet(aletler, b.tool, yerel.oku(aletSecimAnahtari(b.tool)), Date.now());
  const kaydet = (k: { v: number | string; ok: boolean }) => {
    const alet = aletiAl();
    if (!alet) return;
    yaz({ ...olcumler, [b.id]: { v: k.v, ok: k.ok, at: Date.now(), ...olcumAletDamgasi(alet) } } as Record<number, Meas>);
    bildir(`${k.ok ? 'Uygun · ' : 'Tolerans dışı! '}${b.nom} = ${ondalikYazi(k.v)}`, k.ok);
    sonra(k.ok);
  };
  return (
    <div className="tc-ay1-olculer-govde">
      <Suspense fallback={null}><AletSecimi aletler={aletler} tool={b.tool} onSec={() => undefined} /></Suspense>
      <OlcuGirisi key={taslak?.anahtar ?? ''} taslak={taslak?.olcu(b.id)} olcu={b} engel={() => (aletiAl() ? null : ALET_ZORUNLU_ILETISI + (b.tool ? ` · ${b.tool}` : ''))} kaydet={kaydet} parcayiAyir={parcayiAyir ? (m) => parcayiAyir(m, b.id) : undefined} duzeltildi={(v) => duzeltildi?.(b.id, v)} odaklan />
    </div>
  );
}
