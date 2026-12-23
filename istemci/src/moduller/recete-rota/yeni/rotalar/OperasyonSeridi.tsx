import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { Adim, Operasyon } from './kurallar.ts';
import { EkleListesi, type EkleYeri } from './EkleListesi.tsx';
import { HizliEkle } from './HizliEkle.tsx';
import type { RotaEkrani } from './ortak.tsx';

// 4688: yatay hattın üstündeki operasyon seçimi açılır listedir ("+" ile aynı liste): alt alta satırlar, yazınca süzülür. Satır dokununca
// seçili adımın ardına (seçim yoksa ana hattın sonuna) eklenir ya da hatta sürüklenir. Eklenecek yer düğmenin yanında yazar.
export function OperasyonSeridi({ r, yer, hedef, ekle, hizliEkle }: {
  r: RotaEkrani; yer: EkleYeri; hedef: string; ekle: (op: Operasyon) => void; hizliEkle: (yeni: Adim, op: Operasyon) => boolean;
}) {
  const [acik, setAcik] = useState(false);
  const dugme = useRef<HTMLButtonElement>(null);
  const kapat = useCallback(() => {
    // Odak listedeyken kapanınca açan düğmeye döner; yoksa sayfanın başına düşer.
    if (document.activeElement?.closest('.tc-rr1-ekle-liste')) dugme.current?.focus();
    setAcik(false);
  }, []);
  return (
    <div className="tc-rr1-opserit" role="group" aria-label="Operasyonlar">
      <span className="tc-rr1-opserit-bas"><Simge ad="layers" boyut="k" /><b className="tc-rr1-genis-ad">Operasyonlar</b></span>
      <button ref={dugme} type="button" className="tc-rr1-opserit-sec" aria-haspopup="dialog" aria-expanded={acik} onClick={() => { setAcik(!acik); }}>
        <span>Operasyon ekle</span><Simge ad="down" boyut="k" />
      </button>
      <HizliEkle operasyonlar={[...r.duzen.h.op.values()]} hedef={hedef} ekle={hizliEkle} />
      {/* Liste body'dedir: şeridin katmanında kalsa telefonda altındaki düzenleme paneli onu örter. */}
      {acik && createPortal(<EkleListesi r={r} yer={yer} yerMetni={`Eklenecek yer: ${hedef}`} ekle={ekle} kapat={kapat} capa={dugme} />, document.body)}
    </div>
  );
}
