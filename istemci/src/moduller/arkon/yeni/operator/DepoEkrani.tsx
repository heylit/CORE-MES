import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { GecenSure } from './DurumSuresi.tsx';
import { uzunSayi } from './is-ekrani.ts';
import './is-ekrani.css';
import './depo-ekrani.css';

// Depo işinin durum bandı ve sayacı; biçimi ortak iş ekranınındır (is-ekrani.css).
export function DepoBandi({ durum, simge, kelime, since, ad, no, tur, kimlik, rozet, ac }: {
  durum: string; simge: SimgeAdi; kelime: string; since: number | null; ad: string; no: string | null; tur: string | null; kimlik: readonly string[]; rozet: { metin: string; simge: SimgeAdi } | null; ac: (() => void) | null;
}) {
  return (
    <section className="tc-ie-bant" data-depo="" data-durum={durum} aria-label="Aktif iş">
      <div className="tc-ie-hal" role="status"><Simge ad={simge} /><span><b>{kelime}</b>{since === null ? null : <small><GecenSure since={since} /></small>}</span></div>
      <div className="tc-ie-is">
        {ac === null ? <b>{ad}</b> : <button type="button" className="tc-ie-ad" onClick={ac} title={ad} aria-label={`Aktif iş: ${ad} · bilgileri aç`}><b>{ad}</b>{tur ? <small>{tur}</small> : null}</button>}
        {no === null ? null : <div className="tc-ie-kimlik"><h2>{no}</h2>{kimlik.map((x) => <span key={x} title={x}>{x}</span>)}
          {rozet ? <strong className="tc-ay1-etiket tc-ay1-ds-rozet"><Simge ad={rozet.simge} boyut="k" />{rozet.metin}</strong> : null}</div>}
      </div>
    </section>
  );
}

export function DepoSayaci({ etiket, deger, birim = null, adetler, oran, olculer, not, geriAl }: {
  etiket: string; deger: string; birim?: string | null; adetler: readonly { ad: string; deger: string; uyari?: boolean }[]; oran: { iyi: number; yan: number } | null; olculer: readonly { ad: string; deger: string }[];
  not: { metin: string; uyari: boolean } | null; geriAl: { metin: string; yap: () => void } | null;
}) {
  return (
    <section className="tc-ie-sayac" aria-label="Sayım"><div className="tc-ie-sayac-ic" data-adet={String(adetler.length)} data-miktar={birim === null ? undefined : ''}
      data-uzun={(birim === null && uzunSayi([deger, ...adetler.map((x) => x.deger)])) || undefined}>
      <div className="tc-ie-sayi"><small>{etiket}</small><b>{deger}{birim === null ? null : <small>{birim}</small>}</b></div>
      {geriAl ? <button type="button" className="tc-ie-geri" onClick={geriAl.yap} aria-label={`Geri al: ${geriAl.metin}`}><b><Simge ad="rotate" boyut="k" />Geri al</b><small>{geriAl.metin}</small></button> : null}
      <dl className="tc-ie-adetler" aria-label="Adetler">{adetler.map((x) => <div key={x.ad} data-var={x.uyari ? '' : undefined}><dt>{x.ad}</dt><dd>{x.deger}</dd></div>)}</dl>
      <div className="tc-ie-notlar">{not === null ? null : <p className="tc-ie-not" role={not.uyari ? 'alert' : 'status'} data-uyari={not.uyari || undefined}><Simge ad={not.uyari ? 'alert' : 'flag'} boyut="k" /><span>{not.metin}</span></p>}</div>
      {oran === null ? null : <span className="tc-ie-cubuk" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(oran.iyi)} aria-label={`${etiket} ilerlemesi`}>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width={oran.iyi} height="10" /><rect data-tur="hatali" x={oran.iyi} width={Math.min(100 - oran.iyi, oran.yan)} height="10" /></svg></span>}
      <dl className="tc-ie-olculer">{olculer.map((x) => <div key={x.ad}><dt>{x.ad}</dt><dd>{x.deger}</dd></div>)}</dl>
    </div></section>
  );
}
