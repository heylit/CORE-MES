import { useState } from 'react';
import { Dugme, Pencere, Secim } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';
import { AYLAR, kalemAdi, kullanilaninAltinda, tutarMetni, uzunAy, type ButceFarki } from './yil-butcesi.ts';

// Onaylı bütçe geçerli kalırken üstüne açılan sürüm: açma penceresi ve onaylı bütçeden farkı.
export function DegisiklikPenceresi({ yil, enErken, bekliyor, kapat, ac }: { yil: number; enErken: number; bekliyor: boolean; kapat: () => void; ac: (baslangicAyi: number) => void }) {
  const [ay, ayYaz] = useState(enErken);
  return (
    <Pencere acik kapat={kapat} baslik={`${yil} bütçesi değiştirilsin mi?`} alt={<><Dugme onClick={kapat} disabled={bekliyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bekliyor} onClick={() => ac(ay)}>Yeni sürüm aç</Dugme></>}>
      <div className="tc-fc">
        <Secim etiket="Hangi aydan itibaren" value={String(ay)} ipucu="Önceki ayların tutarı değişmez." onChange={(e) => ayYaz(Number(e.target.value))} secenekler={AYLAR.filter((a) => a >= enErken).map((a) => ({ deger: String(a), baslik: uzunAy(a) }))} />
        <p>Onaylı tutarlar yeni sürüme kopyalanır. Yeni sürüm onaylanana kadar bugünkü bütçe geçerli kalır.</p>
      </div>
    </Pencere>
  );
}

// Kuruşlu fark yuvarlanıp sıfır görünmesin.
const para = (t: number | null): string => (t === null ? YOK : `₺${tutarMetni(t)}`);
const farkMetni = (f: ButceFarki): string => {
  const fark = Math.round(((f.yeni ?? 0) - (f.eski ?? 0)) * 100) / 100;
  return fark === 0 ? 'yıl toplamı aynı, aylar değişti' : `${fark > 0 ? '+' : '-'}${para(Math.abs(fark))}`;
};
export function NeDegisiyor({ farklar, birimAdi, oncekiNo }: { farklar: readonly ButceFarki[]; birimAdi: (no: number | null) => string; oncekiNo: number }) {
  return (
    <section className="tc-fc-yb-fark" aria-label="Ne değişiyor">
      <h4>Ne değişiyor</h4>
      {farklar.length === 0 ? <p className="tc-fy-not">Tutarlar sürüm {oncekiNo} ile aynı.</p> : (
        <ul className="tc-fc-satirlar">
          {farklar.map((f) => (
            <li key={`${f.birimNo ?? ''}:${f.kalem}`} className="tc-fc-satir">
              <span>
                {birimAdi(f.birimNo)}, {kalemAdi(f.kalem)}
                {kullanilaninAltinda(f) && <span className="tc-fc-yb-altinda">Kullanılan tutarın altında: {para(f.kullanilan!)} kullanıldı</span>}
              </span>
              <span className="tc-fc-iki-satir"><b className="tc-fc-tutar">{para(f.yeni)}</b><span className="tc-fc-yb-onceki">önce {para(f.eski)}; {farkMetni(f)}</span></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
