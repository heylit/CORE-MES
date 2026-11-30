import { useState, type ReactNode } from 'react';
import { Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import './talimat-tam-sayfa.css';

// 3968 a: talimat tam sayfa. Talimatlar sekmesinden her zaman açılır (yalnız okuma); "Talimat okundu" ayarı açıksa ve bu iş emrinin talimatı
// okunmamışsa Başlat önce bunu açar: büyük "Okudum, anladım" alınmadan iş başlamaz. Onay iş emri başına bir kezdir (duraklat ve devamda
// sorulmaz); kaydı Reçete ve Rota'nın okuma defteri tutar, sunucu başlatmada yeniden denetler.
export interface TalimatOnayi { onayla: () => Promise<void> }

export function TalimatTamSayfa({ baslik, alt, onay, kapat, children }: {
  baslik: string; alt: string | null; onay: TalimatOnayi | null; kapat: () => void; children: ReactNode;
}) {
  const [yaziyor, yaziyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const onayla = () => {
    if (!onay || yaziyor) return;
    yaziyorYaz(true);
    hataYaz(null);
    onay.onayla().catch((h: unknown) => { hataYaz(h instanceof Error && h.message ? h.message : 'Onay yazılamadı; yeniden deneyin.'); }).finally(() => { yaziyorYaz(false); });
  };
  const altBolum = onay ? (
    <div className="tc-ay1-tts-alt">
      {hata ? <p className="tc-ay1-hata" role="alert">{hata}</p> : null}
      <Dugme onClick={kapat}>Geri</Dugme>
      <button type="button" className="tc-ay1-tts-okudum" onClick={onayla} disabled={yaziyor} aria-busy={yaziyor}>
        <Simge ad="check" />Okudum, anladım · İşi başlat
      </button>
    </div>
  ) : null;
  return (
    <Pencere acik tur="tam" kapat={kapat} baslik={baslik} alt={altBolum}>
      <div className="tc-ay1-tts" data-onay={onay ? '' : undefined}>
        {alt ? <p className="tc-ay1-tts-ust">{alt}</p> : null}
        {onay ? <p className="tc-ay1-tts-not" role="note"><Simge ad="flag" boyut="k" />Başlamadan önce talimatı baştan sona okuyun. Onay alınmadan iş başlamaz.</p> : null}
        {children}
      </div>
    </Pencere>
  );
}
