import { useEffect, useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { AdimPaylariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';

// 1979 (2003 c): planda bölünmüş adımın payları terminalde. Kişinin kendi payı önde, "Payın N, saydığın M" (aşan "+K fazla"); öteki
// paylar adlarıyla. Makine payında sayılan bilinmiyorsa (sayım makine tutana dek) yalnız adet. Bölünmemiş adımda çip çıkmaz.
export function PayCipi({ emirId, isEmriId }: { emirId: number | null; isEmriId: number | null }) {
  const benim = useOturum().data?.id ?? null;
  const [paylar, paylarYaz] = useState<AdimPaylariCevabi['paylar']>([]);
  useEffect(() => {
    paylarYaz([]);
    if (emirId === null || isEmriId === null) return;
    let canli = true;
    api.get<AdimPaylariCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/paylar`)
      .then((c) => { if (canli) paylarYaz(c.paylar); })
      .catch(() => undefined);
    return () => { canli = false; };
  }, [emirId, isEmriId]);
  if (paylar.length === 0) return null;
  const kendi = paylar.find((p) => p.kisi !== null && p.kisi.id === benim) ?? null;
  const oteki = paylar.filter((p) => p !== kendi).map((p) => `${(p.kisi ?? p.makine)?.ad ?? ''} ${p.sayilan === null ? String(p.adet) : `${String(p.sayilan)}/${String(p.adet)}`}`);
  return (
    <div className="tc-ay1-malzeme-cip" role="status" aria-label="Plandaki paylar">
      <Simge ad="users" boyut="k" />
      {kendi ? <b>{`Payın ${String(kendi.adet)}, saydığın ${String(kendi.sayilan ?? 0)}${(kendi.fazla ?? 0) > 0 ? ` (+${String(kendi.fazla)} fazla)` : ''}`}</b> : <span>Paylar</span>}
      {oteki.length > 0 ? <span>{oteki.join(' · ')}</span> : null}
    </div>
  );
}
