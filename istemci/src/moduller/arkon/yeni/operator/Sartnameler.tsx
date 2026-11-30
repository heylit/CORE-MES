import { useEffect, useState } from 'react';
import type { TerminalSartnameleriCevabi, TerminalSartnamesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import './sartname-karti.css';

// 3983: emre sabitlenen işlem şartnamesi Talimatlar'ın başında salt okunur kart olarak görünür; şartname sonradan yeni sürüme geçse de
// emir sabit sürümle çalışır. Şartnamesi olmayan işte (ya da okunamazsa) kart hiç çizilmez.
export function useSartnameler(emirId: number | null, isEmriId: number | null): TerminalSartnamesi[] {
  const [l, lYaz] = useState<TerminalSartnamesi[]>([]);
  useEffect(() => {
    lYaz([]);
    if (emirId === null || isEmriId === null) return;
    let canli = true;
    api.get<TerminalSartnameleriCevabi>(`/uretim-emirleri/${String(emirId)}/is-emirleri/${String(isEmriId)}/sartnameler`)
      .then((c) => { if (canli) lYaz(c.sartnameler); }).catch(() => undefined);
    return () => { canli = false; };
  }, [emirId, isEmriId]);
  return l;
}

const tarih = (iso: string) => new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function SartnameKartlari({ liste }: { liste: readonly TerminalSartnamesi[] }) {
  if (liste.length === 0) return null;
  return (
    <div className="tc-ay1-sart-liste">
      {liste.map((s) => (
        <section key={s.sira} className="tc-ay1-sart" aria-label={`Şartname ${s.kod}`}>
          <header className="tc-ay1-sart-bas">
            <b><Simge ad="file" boyut="k" />{s.kod} · {s.ad}</b>
            <span className="tc-ay1-sart-rozet">Sürüm {s.surumNo} · sabit</span>
          </header>
          {s.terminalNotu ? <p className="tc-ay1-sart-not" role="note"><Simge ad="alert" boyut="k" />{s.terminalNotu}</p> : null}
          {s.degerler.length > 0 ? (
            <dl className="tc-ay1-sart-degerler">
              {s.degerler.map((d) => (
                <div key={d.ad}><dt>{d.ad}</dt><dd>{d.deger === null ? '—' : `${d.deger}${d.birim ? ` ${d.birim}` : ''}`}</dd></div>
              ))}
            </dl>
          ) : null}
          {s.istenenBelgeler.length > 0 ? (
            <div className="tc-ay1-sart-belge"><b>İstenen belgeler</b><ul>{s.istenenBelgeler.map((b) => <li key={b}>{b}</li>)}</ul></div>
          ) : null}
          <small className="tc-ay1-sart-alt">Sabitleyen {s.sabitleyen ?? '—'} · {tarih(s.sabitlenme)}</small>
        </section>
      ))}
    </div>
  );
}
