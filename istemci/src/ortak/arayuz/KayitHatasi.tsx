import { useEffect, useRef } from 'react';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { hareketliEtki } from '../veri/etki.ts';
import { Dugme } from './Dugme.tsx';
import './kayit-hatasi.css';

// Düğme görünürken yol tarif edilen düğmedir, sayfa değil: sayfayı yenileyen kişi öteki alanlara yazdığını da kaybederdi.
export const YENILE_ILETISI = 'Bu kayıt siz açtıktan sonra değiştirildi. Kaydı yenileyip değişikliğinizi yeniden yapın.';
export const YAZILAN_DURUR_ILETISI = 'Bu kaydın başka bir yeri siz açtıktan sonra değiştirildi. Yazdıklarınız duruyor; yeniden kaydedin.';

interface Ozellikler {
  ileti: string | null;
  // Yalnız kayıt başkasınca değiştiyse vardır: form güncel kayıttan yeniden kurulur.
  yenile?: (() => void) | undefined;
  // Çakışan değişiklik formun yazdığı yerde değilse: yazılan geçerlidir, yeniden Kaydet yeter.
  yazilanDurur?: boolean;
}

// Formun kayıt hatası. Üst bildirim yerine formun içindedir: telefonda bildirim düğmeyi örter ve kaybolur. Kaydet sabit alttayken
// uzun form kaydırılmış olabilir; kutu her kayıt denemesinde yeniden çizilir ve görünür yere kayar, yoksa kişi kaydedilmediğini anlamaz.
export function KayitHatasi({ ileti, yenile, yazilanDurur = false }: Ozellikler) {
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ileti !== null) kutu.current?.scrollIntoView?.({ block: 'center', behavior: hareketliEtki('hata-odagi') ? 'smooth' : 'auto' });
  }, [ileti]);
  if (ileti === null) return null;
  return (
    <div ref={kutu} className="tc-kayit-hatasi" role="alert">
      <p>{ileti !== ESKI_SURUM_ILETISI ? ileti : yenile ? YENILE_ILETISI : yazilanDurur ? YAZILAN_DURUR_ILETISI : ileti}</p>
      {yenile && <Dugme simge="rotate" onClick={yenile}>Kaydı yenile</Dugme>}
    </div>
  );
}
