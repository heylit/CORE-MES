import { useRef } from 'react';
import { Simge } from './Simge.tsx';
import './arama-kutusu.css';

// Sayfa içi arama: büyüteç, kutu ve dolu iken "temizle" düğmesi. Esc doluyken yalnız kutuyu temizler (pencere içindeyse
// pencere ikinci Esc'te kapanır). Etiket görünmez, ekran okuyucu okur.
// Temizle düğmesi odağı kutuya geri verir (odak sayfa başına düşmesin).
// Konum (sağa yaslama, tam genişlik) çağıranın className'iyle verilir.
export function AramaKutusu({ etiket, deger, degistir, yerTutucu, className }: {
  etiket: string; deger: string; degistir: (deger: string) => void; yerTutucu?: string; className?: string;
}) {
  const kutu = useRef<HTMLInputElement>(null);
  return (
    <div className={['tc-aramakutusu', className].filter(Boolean).join(' ')}>
      <Simge ad="search" boyut="k" />
      <input
        ref={kutu} type="search" aria-label={etiket} placeholder={yerTutucu ?? etiket} value={deger}
        onChange={(o) => { degistir(o.target.value); }}
        onKeyDown={(o) => { if (o.key === 'Escape' && deger !== '') { o.preventDefault(); o.stopPropagation(); degistir(''); } }}
      />
      {deger !== '' && (
        <button type="button" className="tc-aramakutusu-temizle" aria-label="Aramayı temizle" onClick={() => { degistir(''); kutu.current?.focus(); }}>
          <Simge ad="x" />
        </button>
      )}
    </div>
  );
}
