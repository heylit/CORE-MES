import type { Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import { OnayPenceresi, Simge } from '../../../../ortak/arayuz/index.ts';
import { calisiyorMu, geriCekilebilir } from './kurallar.ts';
import './hazirlik.css';

// Tek ve toplu geri çekme aynı pencereden geçer (ayrıntıdaki düğme dahil). Başlamış iş ayrıca söylenir.
export function GeriCekPenceresi({ paketler, sonuclar, mesgul, kapat, onayla }: {
  paketler: readonly Pkg[] | null; sonuclar: Readonly<Record<string, Result>>; mesgul: boolean; kapat: () => void; onayla: (l: readonly Pkg[]) => void;
}) {
  const l = (paketler ?? []).filter(geriCekilebilir);
  const calisan = l.filter((p) => calisiyorMu(sonuclar[p.id])).length;
  const ad = (p: Pkg) => `${p.no} · ${p.op || (p.tmi?.opNo !== undefined ? `Op ${String(p.tmi.opNo)}` : 'Operasyon girilmedi')}`;
  return (
    <OnayPenceresi
      acik={paketler !== null} baslik="Operatörden geri çek" tehlikeli yukleniyor={mesgul}
      onayMetni={l.length > 1 ? `${String(l.length)} işi geri çek` : 'Geri çek'}
      onayla={() => { if (l.length) onayla(l); else kapat(); }} vazgec={kapat}
    >
      {l.length === 1 ? <p><b>{ad(l[0]!)}</b> operatör ekranından kalkar.</p> : null}
      {l.length > 1 ? (
        <>
          <p>{l.length} iş operatör ekranından kalkar:</p>
          <ul className="tc-ay2-takip-liste">{l.map((p) => <li key={p.id}>{ad(p)}</li>)}</ul>
        </>
      ) : null}
      {calisan ? <p className="tc-ay2-kirmizi tc-ay2-takip-uyari"><Simge ad="alert" boyut="k" /><span>{l.length === 1 ? 'Bu iş' : `${String(calisan)} iş`} şu an operatörde başlamış durumda; operatörün ekranından düşer.</span></p> : null}
      {l.length ? <p>Sayım, ölçüm ve gönderim geçmişi silinmez. Yeniden terminale gönderene kadar operatör göremez.</p> : <p>Geri çekilecek iş yok.</p>}
    </OnayPenceresi>
  );
}
