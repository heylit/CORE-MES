import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Bildirim } from '#paylasilan/sozlesme/bildirim.ts';
import { Rozet, Simge } from '../../../ortak/arayuz/index.ts';
import { gecenZaman, ONEM_ADI, satirSimgesi, YAYIN_TURU } from '../gorunum.ts';
import { SecimKutusu } from '../ortak.tsx';
import { Bos, Kalan } from './parcalar.tsx';
import { okunmamislar, SECIM_KAPALI, secimDurumu, useIslem, type SecimKipi } from './veri.ts';

export function BilgiSatiri({ b, secim = SECIM_KAPALI, acildi, arsivle = true, etiket }: {
  b: Bildirim; secim?: SecimKipi; acildi?: () => void; arsivle?: boolean; etiket?: 'Yapıldı' | 'İş bitmedi';
}) {
  const git = useNavigate();
  const islem = useIslem();
  const geri = b.yayin?.geriCekildi != null;
  const ac = () => {
    if (secim.acik) { secim.degistir([b.id], !secim.secili.has(b.id)); return; }
    if (b.okundu === null) islem.mutate({ idler: [b.id], islem: 'okundu' });
    if (b.yol !== null) { void git(b.yol); acildi?.(); }
  };
  const kunye = b.yayin === null ? null : `${YAYIN_TURU[b.yayin.tur].ad}, ${b.yayin.gonderen ?? 'Bildirim merkezi'}`;
  return (
    <li className="bm-is" data-yeni={b.okundu === null ? '' : undefined} data-yapildi={etiket === 'Yapıldı' ? '' : undefined}>
      <div className="bm-satir">
        {secim.acik && <SecimKutusu etiket={`Seç: ${b.baslik}`} durum={secimDurumu(secim, [b.id])} degistir={(a) => secim.degistir([b.id], a)} />}
        <button type="button" className="bm-ac" onClick={ac} aria-label={`${b.baslik}${b.okundu === null ? ', okunmamış' : ''}`}>
          <span className="bm-simge" data-onem={b.onem} title={ONEM_ADI[b.onem]}><Simge ad={satirSimgesi(b)} /></span>
          <span className="bm-govde">
            <span className={`bm-baslik${geri ? ' bm-geri' : ''}`}>{b.baslik}{b.tekrarSayisi > 1 && ` ×${String(b.tekrarSayisi)}`}</span>
            <span className="bm-alt">{[kunye, b.metin, geri ? 'geri çekildi' : null].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="bm-durum">
            {etiket !== undefined && <Rozet ton={etiket === 'Yapıldı' ? 'tamam' : 'uyari'}>{etiket}</Rozet>}
            <span className="bm-gun">{gecenZaman(b.olusturuldu, new Date())}</span>
          </span>
        </button>
        {arsivle && !secim.acik && (
          <button type="button" className="bm-ok" disabled={islem.isPending} onClick={() => islem.mutate({ idler: [b.id], islem: 'arsivle' })} aria-label={`Arşive kaldır: ${b.baslik}`} title="Arşive kaldır">
            <Simge ad="layers" boyut="k" />
          </button>
        )}
      </div>
    </li>
  );
}

function BilgiGrubu({ l, secim, acildi }: { l: readonly [Bildirim, ...Bildirim[]]; secim: SecimKipi; acildi?: () => void }) {
  const [acik, acikYaz] = useState(false);
  const islem = useIslem();
  const ilk = l[0];
  const yeni = okunmamislar(l);
  const idler = l.map((b) => b.id);
  return (
    <li className="bm-is bm-grup" data-yeni={yeni.length > 0 ? '' : undefined}>
      <div className="bm-satir">
        {secim.acik && <SecimKutusu etiket={`Seç: ${ilk.baslik}, ${String(l.length)} kayıt`} durum={secimDurumu(secim, idler)} degistir={(a) => secim.degistir(idler, a)} />}
        <button type="button" className="bm-ac" aria-expanded={acik} onClick={() => acikYaz(!acik)}>
          <span className="bm-simge" data-onem={ilk.onem} title={ONEM_ADI[ilk.onem]}><Simge ad={satirSimgesi(ilk)} /></span>
          <span className="bm-govde">
            <span className="bm-baslik">{ilk.baslik}<b className="bm-adet">{`${String(l.length)} kayıt`}</b></span>
            {ilk.metin !== null && <span className="bm-alt">{`Son: ${ilk.metin}`}</span>}
          </span>
          <span className="bm-durum"><span className="bm-gun">{gecenZaman(ilk.olusturuldu, new Date())}</span><Simge ad="chev-right" boyut="k" /></span>
        </button>
        {yeni.length > 0 && !secim.acik && (
          <button type="button" className="bm-ok" disabled={islem.isPending} onClick={() => islem.mutate({ idler: yeni, islem: 'okundu' })} aria-label={`Okundu yap: ${ilk.baslik}, ${String(yeni.length)} yeni`} title="Hepsini okundu yap">
            <Simge ad="check" boyut="k" />
          </button>
        )}
      </div>
      {acik && <ul className="bm-ic">{l.map((b) => <BilgiSatiri key={b.id} b={b} secim={secim} acildi={acildi} />)}</ul>}
    </li>
  );
}

const GUNLER = ['Bugün', 'Dün', 'Son 7 gün', 'Daha önce'] as const;
// Gün yerel takvime göredir.
export function gunBolumu(iso: string, simdi: Date): (typeof GUNLER)[number] {
  const gun = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const fark = Math.round((gun(simdi) - gun(new Date(iso))) / 86_400_000);
  return fark <= 0 ? 'Bugün' : fark === 1 ? 'Dün' : fark < 7 ? 'Son 7 gün' : 'Daha önce';
}

// Aynı gün aynı türden üç ve daha çok bilgi tek satırda durur; duyuru toplanmaz.
const TOPLAMA_SINIRI = 3;
type Parca = [Bildirim, ...Bildirim[]];
function parcala(l: readonly Bildirim[]): Parca[] {
  const turler = new Map<string, Parca>();
  for (const b of l) {
    const a = b.yayin === null ? b.tur : `yayin:${String(b.id)}`;
    const onceki = turler.get(a);
    if (onceki === undefined) turler.set(a, [b]); else onceki.push(b);
  }
  return [...turler.values()].flatMap((x): Parca[] => (x.length >= TOPLAMA_SINIRI ? [x] : x.map((b): Parca => [b])))
    .sort((a, b) => b[0].olusturuldu.localeCompare(a[0].olusturuldu));
}

export function Bilgiler({ bilgiler, ilk = 10, secim = SECIM_KAPALI, acildi, bosMetin = 'Yeni bilgi yok.' }: {
  bilgiler: readonly Bildirim[]; ilk?: number; secim?: SecimKipi; acildi?: () => void; bosMetin?: string;
}) {
  const [acik, acikYaz] = useState<ReadonlySet<string>>(new Set());
  if (bilgiler.length === 0) return <Bos metin={bosMetin} />;
  const simdi = new Date();
  return GUNLER.map((g) => {
    const l = bilgiler.filter((b) => gunBolumu(b.olusturuldu, simdi) === g);
    if (l.length === 0) return null;
    const parcalar = parcala(l);
    const gorunen = acik.has(g) ? parcalar : parcalar.slice(0, ilk);
    return (
      <section key={g} className="bm-bolum" aria-label={g}>
        <h3>{g}<span>{l.length}</span></h3>
        <ul>
          {gorunen.map((x) => (x.length > 1 ? <BilgiGrubu key={`tur:${x[0].tur}`} l={x} secim={secim} acildi={acildi} /> : <BilgiSatiri key={x[0].id} b={x[0]} secim={secim} acildi={acildi} />))}
        </ul>
        <Kalan n={parcalar.slice(gorunen.length).reduce((t, x) => t + x.length, 0)} ac={() => acikYaz(new Set([...acik, g]))} />
      </section>
    );
  });
}
