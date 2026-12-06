import { Simge } from './Simge.tsx';
import './arama-kutusu.css';

// Sayfa içi arama: büyüteç, kutu ve dolu iken "temizle" düğmesi. Esc doluyken yalnız kutuyu temizler (pencere içindeyse
// pencere ikinci Esc'te kapanır). Etiket görünmez, ekran okuyucu okur.
// Konum (sağa yaslama, tam genişlik) çağıranın className'iyle verilir.
export function AramaKutusu({ etiket, deger, degistir, yerTutucu, className }: {
  etiket: string; deger: string; degistir: (deger: string) => void; yerTutucu?: string; className?: string;
}) {
  return (
    <div className={['tc-aramakutusu', className].filter(Boolean).join(' ')}>
      <Simge ad="search" boyut="k" />
      <input
        type="search" aria-label={etiket} placeholder={yerTutucu ?? etiket} value={deger}
        onChange={(o) => { degistir(o.target.value); }}
        onKeyDown={(o) => { if (o.key === 'Escape' && deger !== '') { o.preventDefault(); o.stopPropagation(); degistir(''); } }}
      />
      {deger !== '' && (
        <button type="button" className="tc-aramakutusu-temizle" aria-label="Aramayı temizle" onClick={() => { degistir(''); }}>
          <Simge ad="x" />
        </button>
      )}
    </div>
  );
}
