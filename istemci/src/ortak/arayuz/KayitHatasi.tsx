import { useEffect, useRef } from 'react';
import { hareketliEtki } from '../veri/etki.ts';
import { Dugme } from './Dugme.tsx';
import './kayit-hatasi.css';

interface Ozellikler {
  ileti: string | null;
  // Yalnız kayıt başkasınca değiştiyse vardır: form güncel kayıttan yeniden kurulur.
  yenile?: (() => void) | undefined;
}

// Formun kayıt hatası. Üst bildirim yerine formun içindedir: telefonda bildirim düğmeyi örter ve kaybolur. Kaydet sabit alttayken
// uzun form kaydırılmış olabilir; kutu her kayıt denemesinde yeniden çizilir ve görünür yere kayar, yoksa kişi kaydedilmediğini anlamaz.
export function KayitHatasi({ ileti, yenile }: Ozellikler) {
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ileti !== null) kutu.current?.scrollIntoView?.({ block: 'center', behavior: hareketliEtki('hata-odagi') ? 'smooth' : 'auto' });
  }, [ileti]);
  if (ileti === null) return null;
  return (
    <div ref={kutu} className="tc-kayit-hatasi" role="alert">
      <p>{ileti}</p>
      {yenile && <Dugme simge="rotate" onClick={yenile}>Kaydı yenile</Dugme>}
    </div>
  );
}
