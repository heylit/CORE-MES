import { useEffect, useRef, useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { YUZEN_BILDIRIM_MS, yuzenKimligi, yuzenler, yuzenSureliMi } from './kurallar.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';
import './yuzen-bildirimler.css';

// 4696: işin bildirimleri yerleşimi itmeyen yüzen kartlardır; tuşların üstüne gelmez, hiçbir tuş bildirimle yer değiştirmez. Engel
// kapatılana kadar durur, uyarı kendiliğinden çekilir; ikisi de Bildirimler listesinde ve sayısında kalır. Pencere bağlı kaldığı
// sürece kapatılan bildirim aynı işte yeniden açılmaz; durum kalkıp geri gelirse açılır.
const EN_COK = { ust: 1, alt: 2 } as const;

export function YuzenBildirimler({ liste, is, ac, yer, geriAlTusta, gizli = false }: {
  liste: readonly TerminalUyarisi[]; is: string; ac: () => void; yer: 'ust' | 'alt'; geriAlTusta: boolean;
  // Bildirimler sekmesi açıkken kart çizilmez; süre ve kapatılanlar işlemeye devam eder.
  gizli?: boolean;
}) {
  const [kapatilan, kapatilanYaz] = useState<ReadonlySet<string>>(new Set());
  const sayaclar = useRef(new Map<string, number>());
  const kapat = (kimlik: string) => kapatilanYaz((k) => new Set(k).add(kimlik));
  const duran = liste.map((u) => yuzenKimligi(is, u)).join('\n');
  const acik = yuzenler(liste, { is, kapatilan, geriAlTusta });
  const sureli = acik.filter(yuzenSureliMi).map((u) => yuzenKimligi(is, u)).join('\n');

  useEffect(() => {
    const k = new Set(duran.split('\n'));
    kapatilanYaz((x) => ([...x].every((y) => k.has(y)) ? x : new Set([...x].filter((y) => k.has(y)))));
  }, [duran]);
  // Her bildirimin süresi kendi açılışından sayılır; listeye yenisi girince ötekilerin süresi baştan başlamaz.
  useEffect(() => {
    const k = new Set(sureli === '' ? [] : sureli.split('\n'));
    for (const [y, z] of sayaclar.current) if (!k.has(y)) { window.clearTimeout(z); sayaclar.current.delete(y); }
    for (const y of k) if (!sayaclar.current.has(y)) sayaclar.current.set(y, window.setTimeout(() => { sayaclar.current.delete(y); kapat(y); }, YUZEN_BILDIRIM_MS));
  }, [sureli]);
  useEffect(() => {
    const s = sayaclar.current;
    return () => { for (const z of s.values()) window.clearTimeout(z); s.clear(); };
  }, []);

  if (gizli || acik.length === 0) return null;
  const gorunen = acik.slice(0, EN_COK[yer]);
  const kalan = acik.length - gorunen.length;
  return (
    <div className="tc-ay1-yuzen" data-yer={yer} role="region" aria-label="Yeni bildirimler">
      {gorunen.map((u) => {
        const kimlik = yuzenKimligi(is, u);
        const kapa = u.kapat ?? (() => kapat(kimlik));
        return (
          <div key={kimlik} className="tc-ay1-yuzen-kart" data-durum={u.ton} data-ileti={u.kapat ? '' : undefined} role={u.ton === 'durdu' ? 'alert' : 'status'} aria-label={u.aria ?? u.metin}>
            <button type="button" className="tc-ay1-yuzen-metin" title={u.metin} onClick={() => { if (!u.kapat) kapat(kimlik); (u.ac ?? ac)(); }}>
              <Simge ad={u.simge} boyut="k" /><span>{u.metin}</span>
            </button>
            {u.eylem ? <button type="button" className="tc-ay1-yuzen-eylem" onClick={() => { kapa(); u.eylem?.yap(); }}>{u.eylem.etiket}</button> : null}
            <button type="button" className="tc-ay1-yuzen-kapat" onClick={kapa} aria-label="Bildirimi kapat" title="Kapat"><Simge ad="x" boyut="k" /></button>
          </div>
        );
      })}
      {kalan > 0 ? <button type="button" className="tc-ay1-yuzen-kalan" onClick={ac}>+{kalan} bildirim daha</button> : null}
    </div>
  );
}
