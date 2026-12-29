import { useEffect, useRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useYaziIzi } from '../../ortak/arayuz/index.ts';
import { useKaydedilmemis, usePanelDuyurusu } from './kaydedilmemis.tsx';

// Konunun içinde açılan modül ekranı yazılanı sayfaya duyurmaz; pencerelerdeki ortak yazı izi burada ekranın yerine duyurur.
// Kendi duyurusu olan ekranda susar, aynı değer iki kez sorulmaz.
export function PanelKorumasi({ ad, ekran, children }: { ad: string; ekran?: string | undefined; children: ReactNode }) {
  const kutu = useRef<HTMLDivElement>(null);
  const { kendiDuyuruyor, kapsa } = usePanelDuyurusu();
  const { yazildi, bak } = useYaziIzi(kutu, true, true, true);
  useKaydedilmemis(ad, yazildi && !kendiDuyuruyor());

  // Ekran yazılanı kendisi de değiştirir (Vazgeç, yeniden okuma) ve bu sarmalayıcı yeniden çizilmez: her basıştan önce ve sonra bakılır.
  useEffect(() => {
    const once = () => { bak(); };
    const tiklandi = () => { flushSync(() => { bak(); }); };
    const sonra = () => { setTimeout(() => { if (kutu.current !== null) bak(); }, 0); };
    document.addEventListener('pointerdown', once, true);
    document.addEventListener('keydown', once, true);
    // Çıkılınca kaydedip kapanan hücre basış ile tıklama arasında kalkar; tıklanan yer ondan sonraki hâle göre sorar.
    document.addEventListener('click', tiklandi, true);
    document.addEventListener('click', sonra);
    return () => {
      document.removeEventListener('pointerdown', once, true);
      document.removeEventListener('keydown', once, true);
      document.removeEventListener('click', tiklandi, true);
      document.removeEventListener('click', sonra);
    };
  }, [bak]);

  return kapsa(<div ref={kutu} className="tc-ayd-panel" data-ayar-ekrani={ekran}>{children}</div>);
}
