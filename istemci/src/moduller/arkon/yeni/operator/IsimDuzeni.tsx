import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { useIsMalzemeDurumu, useIstasyonSepetiSayilari } from '../../../stok/disari.ts';
import { isAdimlari, type IsAdimi } from './kurallar.ts';
import './isim-duzeni.css';

type AdimGirdisi = Omit<Parameters<typeof isAdimlari>[0], 'emirli' | 'malzeme' | 'gelen' | 'cikan' | 'gonderildi'>;

// İşin adımları tek şeritte; içeriğini terminal gösterir (`ac`).
export function AdimSeridi({ istasyon, emirId, urunKodu, girdi, ac }: {
  istasyon: string; emirId: number | null; urunKodu: string | null; girdi: AdimGirdisi; ac: (id: IsAdimi['id']) => void;
}) {
  const { durum, istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const s = useIstasyonSepetiSayilari(istasyonId, emirId, urunKodu);
  const y = durum?.yetme ?? null;
  const adimlar = isAdimlari({
    ...girdi, emirli: emirId !== null && istasyonId !== null, malzeme: y === null ? null : y.adetlik >= y.kalanAdet ? 'tamam' : 'eksik',
    gelen: s?.gelen ?? null, cikan: s?.cikan ?? null, gonderildi: girdi.durum === 'done' && s !== null && s.cikan === 0 && (s.edilenAdet ?? 0) > 0,
  });
  return (
    <nav className="tc-ay1-is-adimlari" aria-label="İş adımları">
      {adimlar.map((a) => (
        <button key={a.id} type="button" data-hal={a.hal} aria-current={a.hal === 'simdi' ? 'step' : undefined}
          aria-label={[a.l, a.hal === 'bitti' ? 'bitti' : null, a.n ? String(a.n) : null].filter(Boolean).join(', ')} onClick={() => ac(a.id)}>
          <span className="tc-ay1-is-adimi-simge"><Simge ad={a.hal === 'bitti' ? 'check' : a.simge} boyut="k" />{a.n ? <em>{a.n}</em> : null}</span>{a.l}
        </button>
      ))}
    </nav>
  );
}

// İş yokken Malzeme görünümünü açar; istasyonda bekleyen varsa sayısını yazar. Okunamayan (null) sayı yazılmaz.
export function IssizMalzeme({ bekleyen, ac }: { bekleyen: number | null; ac: () => void }) {
  return <div className="tc-ay1-ust-dugmeler"><Dugme simge="layers" onClick={ac}>{bekleyen ? `Malzeme (${String(bekleyen)})` : 'Malzeme'}</Dugme></div>;
}

// `is`: görünüm ekranda bakılan değil çalışan işinse hangi iş olduğu.
export function GeriBasligi({ ad, is = null, geri }: { ad: string; is?: string | null; geri: () => void }) {
  return (
    <header className="tc-ay1-geri-basligi">
      <button type="button" onClick={geri}><Simge ad="back" /><span>İşim</span></button><h2>{ad}</h2>{is === null ? null : <span className="tc-ay1-mono">{is}</span>}
    </header>
  );
}
