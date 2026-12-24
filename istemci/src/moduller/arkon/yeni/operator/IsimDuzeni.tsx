import { useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { useIsMalzemeDurumu, useIstasyonSepetiSayilari } from '../../../stok/disari.ts';
import { isAdimlari, type IsAdimi } from './kurallar.ts';
import { SepetPenceresi } from './Sepetler.tsx';
import './isim-duzeni.css';

type AdimGirdisi = Omit<Parameters<typeof isAdimlari>[0], 'emirli' | 'malzeme' | 'gelen' | 'cikan' | 'gonderildi'>;

// İşin adımları tek şeritte. Malzeme ve Gönder teslim penceresini burada açar; ötekilerin içeriğini terminal gösterir (`ac`).
export function AdimSeridi({ istasyon, emirId, urunKodu, girdi, ac }: {
  istasyon: string; emirId: number | null; urunKodu: string | null; girdi: AdimGirdisi; ac: (id: Exclude<IsAdimi['id'], 'malzeme' | 'gonder'>) => void;
}) {
  const { durum, istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const s = useIstasyonSepetiSayilari(istasyonId, emirId, urunKodu);
  const [sepet, sepetYaz] = useState<'gelen' | 'cikan' | null>(null);
  const y = durum?.yetme ?? null;
  const adimlar = isAdimlari({
    ...girdi, emirli: emirId !== null && istasyonId !== null, malzeme: y === null ? null : y.adetlik >= y.kalanAdet ? 'tamam' : 'eksik',
    gelen: s?.gelen ?? null, cikan: s?.cikan ?? null, gonderildi: girdi.durum === 'done' && s !== null && s.cikan === 0 && (s.edilenAdet ?? 0) > 0,
  });
  return (
    <>
      <nav className="tc-ay1-is-adimlari" aria-label="İş adımları">
        {adimlar.map((a) => (
          <button key={a.id} type="button" data-hal={a.hal} aria-current={a.hal === 'simdi' ? 'step' : undefined}
            aria-label={[a.l, a.hal === 'bitti' ? 'bitti' : null, a.n ? String(a.n) : null].filter(Boolean).join(', ')}
            onClick={() => { if (a.id === 'malzeme') sepetYaz('gelen'); else if (a.id === 'gonder') sepetYaz('cikan'); else ac(a.id); }}>
            <span className="tc-ay1-is-adimi-simge"><Simge ad={a.hal === 'bitti' ? 'check' : a.simge} boyut="k" />{a.n ? <em>{a.n}</em> : null}</span>{a.l}
          </button>
        ))}
      </nav>
      {sepet !== null && istasyonId !== null && emirId !== null ? <SepetPenceresi yon={sepet} istasyonId={istasyonId} emirId={emirId} kapat={() => sepetYaz(null)} /> : null}
    </>
  );
}

export function GeriBasligi({ ad, geri }: { ad: string; geri: () => void }) {
  return (
    <header className="tc-ay1-geri-basligi">
      <button type="button" onClick={geri}><Simge ad="back" /><span>İşim</span></button><h2>{ad}</h2>
    </header>
  );
}
