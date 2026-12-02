import { Orb, Simge } from '../../../../ortak/arayuz/index.ts';
import { cubukDugmeleri, tonDurumu, type DurumDugmesi } from './kurallar.ts';
import type { SayimTusu } from './Parcalar.tsx';

// Telefonda işin ana eylemleri kaydırmadan erişilir (618): alt gezinmenin üstünde sabit durur.
export function EylemCubugu({ durum, pasif, eylem, erken, tuslar, beklemede = false, bilgi }: {
  durum: string; pasif: boolean; eylem: (d: DurumDugmesi) => void; erken: (etiket: string) => void; tuslar: readonly SayimTusu[]; beklemede?: boolean;
  // Verilmeyen sayım tuşunun yerine geçen bilgi: hiç çalışmayacak gri tuş yerine neden, bakılan yerde yazar (3173).
  bilgi?: string | undefined;
}) {
  const dugmeler = cubukDugmeleri(durum, beklemede);
  if (!dugmeler.length && !tuslar.length && bilgi === undefined) return null;
  return (
    <div className="tc-ay1-cubuk" role="group" aria-label="İş eylemleri">
      {dugmeler.map((d) => (d.tut ? (
        // 4160: Bitir basılı tutulur (1,2 sn, halka dolar); sayfadaki düğme grubuyla aynı Orb, çubuk boyunda çizilir.
        <Orb key={d.key} simge={d.simge} etiket={d.etiket} ton={tonDurumu(d.ton)} disabled={pasif || !!d.kapali} basiliTutMs={1200}
          tetikle={() => eylem(d)} erkenBirakinca={() => erken(d.etiket)} />
      ) : (
        <button key={d.key} type="button" className="tc-ay1-cubuk-dugme" data-durum={tonDurumu(d.ton)} data-ana={d.ana || undefined} disabled={pasif || !!d.kapali} onClick={() => eylem(d)}>
          <Simge ad={d.simge} />{d.etiket}
        </button>
      )))}
      {bilgi !== undefined && <span className="tc-ay1-cubuk-bilgi" role="status"><Simge ad="laptop" />{bilgi}</span>}
      {tuslar.map((t) => (
        <button key={t.etiket} type="button" className="tc-ay1-cubuk-dugme" data-tur={t.ton} disabled={t.kapali} onClick={t.bas} aria-label={t.aria}>
          <Simge ad={t.simge} />{t.etiket}
        </button>
      ))}
    </div>
  );
}
