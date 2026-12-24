import { useState } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { sayiGirisi, type Istasyon, type TopluDegisim } from './kurallar.ts';
import { sayiAlaniHatasi, SURE_EN_COK } from './ortak.tsx';

// Tabloda işaretlenen adımların birlikte değişmesi. Boş bırakılan alan adımlarda aynı kalır. Süreler düğmeye basılınca okunur: alandan
// çıkmayı bekleyen bir alan ilk basışta düğmeyi kapalı gösterirdi.
export function TopluCubuk({ sayi, istasyonlar, uygula, tasi, ilkte, sonda, sil, birak }: {
  sayi: number; istasyonlar: readonly Istasyon[]; uygula: (d: TopluDegisim) => boolean; tasi: (yon: -1 | 1) => void; ilkte: boolean; sonda: boolean; sil: () => void; birak: () => void;
}) {
  const [istasyon, setIstasyon] = useState('');
  const [hazirlik, setHazirlik] = useState('');
  const [islem, setIslem] = useState('');
  const [acik, setAcik] = useState(false);
  const hata = [['Hazırlık', hazirlik], ['İşlem', islem]].flatMap(([ad, v]) => { const x = sayiAlaniHatasi(v ?? '', SURE_EN_COK); return x === null ? [] : [`${ad ?? ''}: ${x}`]; }).join(' ');
  const bos = istasyon === '' && hazirlik.trim() === '' && islem.trim() === '';
  const yap = () => {
    if (bos || hata) return;
    const setup = sayiGirisi(hazirlik); const proc = sayiGirisi(islem);
    if (!uygula({ ...(istasyon ? { istasyonId: istasyon } : {}), ...(setup === null ? {} : { setup }), ...(proc === null ? {} : { proc }) })) return;
    setIstasyon(''); setHazirlik(''); setIslem('');
  };
  const sureAlani = (ad: string, deger: string, yaz: (v: string) => void) => (
    <input className="tc-rr1-sayi" inputMode="decimal" aria-label={`Toplu ${ad} dk`} placeholder={`${ad} dk`} value={deger} onChange={(e) => { yaz(e.target.value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); yap(); } }} />
  );
  return (
    <div className="tc-rr1-toplu" role="group" aria-label="İşaretli adımlar" data-acik={acik || undefined}>
      <b>{sayi} adım işaretli</b>
      <Dugme className="tc-rr1-toplu-ac" tur="ikincil" aria-expanded={acik} onClick={() => { setAcik(!acik); }}>Değiştir</Dugme>
      <span className="tc-rr1-toplu-alan">
        <select className="tc-rr1-secim" aria-label="Toplu istasyon" value={istasyon} onChange={(e) => { setIstasyon(e.target.value); }}>
          <option value="">İstasyon aynı kalsın</option>
          {istasyonlar.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
        </select>
        {sureAlani('Hazırlık', hazirlik, setHazirlik)}
        {sureAlani('İşlem', islem, setIslem)}
        <Dugme tur="birincil" disabled={bos || hata !== ''} onClick={yap}>Uygula</Dugme>
      </span>
      <span className="tc-rr1-toplu-is">
        <Dugme tur="ikincil" simge="up" disabled={ilkte} aria-label="İşaretli adımları yukarı taşı" title="Yukarı taşı" onClick={() => { tasi(-1); }} />
        <Dugme tur="ikincil" simge="down" disabled={sonda} aria-label="İşaretli adımları aşağı taşı" title="Aşağı taşı" onClick={() => { tasi(1); }} />
        <Dugme tur="ikincil" simge="trash" onClick={sil}>Sil</Dugme>
        <Dugme tur="ikincil" onClick={birak}>İşareti kaldır</Dugme>
      </span>
      {hata && <small className="tc-rr1-hata" role="alert">{hata}</small>}
    </div>
  );
}
