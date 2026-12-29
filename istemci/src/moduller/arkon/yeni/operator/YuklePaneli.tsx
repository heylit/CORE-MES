import { YuklemeTerminali } from './YuklemeTerminali.tsx';
import { useDarEkran, useYanPanelSigar } from './kancalar.ts';

// Sevkiyat çalışanı terminalde yalnız yüklemeyi görür (Arkon rolü yok, /arkon/ben istenmez). Çıkış kaydı Sevkiyat'ın ve Stok'undur, iş kaydına (sr) yazmaz.
export function YuklePaneli() {
  const dar = useDarEkran(), yan = useYanPanelSigar();
  return (
    <div className={`tc-ay1 ${dar ? 'tc-ay1-dar' : 'tc-ay1-genis'}`} data-dokunmatik="" {...(dar ? { 'data-cubuk': '', 'data-uygulama': '' } : { 'data-ust-sekme': '', ...(yan ? { 'data-yan': '' } : {}) })}>
      <YuklemeTerminali dar={dar} yan={yan} />
    </div>
  );
}
