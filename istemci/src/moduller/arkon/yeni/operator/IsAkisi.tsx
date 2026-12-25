import { Simge } from '../../../../ortak/arayuz/index.ts';
import { useIsinMalzemesi } from '../../../stok/disari.ts';
import { akisKarari, type AkisAdimKimligi, type AkisGirdisi } from './is-akisi.ts';
import './is-akisi.css';

export interface IsAkisiOzellikleri extends Omit<AkisGirdisi, 'malzeme'> {
  istasyon: string; emirId: number | null; opNo: number | null; urunKodu: string | null; isNo: string;
  // Görünümü açık olan adım.
  acik: AkisAdimKimligi | null;
  // Yalnız görünüm değiştirir ya da onay penceresini açar; şerit elin dayandığı kenardadır, kayıt yazmaz ve iş başlatmaz.
  bas: (id: AkisAdimKimligi) => void;
}

export function IsAkisi({ istasyon, emirId, opNo, urunKodu, isNo, acik, bas, ...g }: IsAkisiOzellikleri) {
  const malzeme = useIsinMalzemesi(istasyon, emirId, opNo, urunKodu);
  return (
    <nav className="tc-akis" aria-label={`İşin adımları: ${isNo}`}>
      {akisKarari({ ...g, malzeme }).map((a, i) => (
        <button key={a.id} type="button" data-adim={a.id} data-hal={a.hal} data-acik={acik === a.id ? '' : undefined} disabled={a.hal === 'kapali'}
          aria-expanded={a.id === 'uretim' ? undefined : acik === a.id} aria-current={a.hal === 'simdi' ? 'step' : undefined}
          aria-label={[a.ad, a.yazi, a.ayrinti].filter(Boolean).join(', ')} onClick={() => bas(a.id)}>
          <span className="tc-akis-no" aria-hidden="true">{a.hal === 'bitti' ? <Simge ad="check" boyut="k" /> : a.hal === 'uyari' ? <Simge ad="alert" boyut="k" /> : i + 1}</span>
          <b>{a.ad}</b><small>{a.yazi}</small>
        </button>
      ))}
    </nav>
  );
}

// İş listesi ilk okunurken yeri tutulur; şerit sonradan gelip tuşları yukarı itmez.
export function IsAkisiYeri() {
  return <div className="tc-akis" data-bos="" aria-hidden="true" />;
}
