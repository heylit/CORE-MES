import { useContext, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useYetki } from '../veri/yetki.ts';
import { DurumKutusu } from './DurumKutusu.tsx';
import { Dugme } from './Dugme.tsx';
import { IsAkisiDuzenleyici } from './IsAkisiDuzenleyici.tsx';
import { rozetMetni, useGorunenAkislar } from './Kabuk.tsx';
import { Simge } from './Simge.tsx';
import './is-akisi-haritasi.css';

// Akış haritası (3831 b): kişinin gördüğü akışlar yan yana adımlarla. Menüdeki akışlarla aynı süzülmüş liste ve aynı
// sayılar okunur; yeni yetki ya da istek yoktur. Sayı yalnız sayacı olan adımda yazılır, öbür adımda boş kalır.
// Yönetici (ayarlar.yaz) haritayı yerinde düzenler (3874 a). Sorgu sağlayıcısı olmadan (bileşen testleri) düğme çizilmez.
export function IsAkisiHaritasi() {
  const { akislar, sayilar } = useGorunenAkislar();
  const sorguVar = useContext(QueryClientContext) !== undefined;
  const [duzen, duzenYaz] = useState(false);
  const [kaydedildi, kaydedildiYaz] = useState(false);
  if (duzen) return <IsAkisiDuzenleyici kapat={(k) => { duzenYaz(false); kaydedildiYaz(k); }} />;
  return (
    <div className="tc-akis-haritasi">
      {sorguVar && <DuzenleDugmesi ac={() => { kaydedildiYaz(false); duzenYaz(true); }} />}
      {kaydedildi && <p className="tc-akis-duzen-tamam" role="status">Akışlar kaydedildi. Herkesin haritası değişti.</p>}
      {akislar.length === 0
        ? <DurumKutusu durum="bos" mesaj="Size açık bir iş akışı yok." />
        : akislar.map((g) => (
          <section key={g.akis.anahtar} className="tc-akis-harita-akis" aria-labelledby={`akis-${g.akis.anahtar}`}>
            <h2 id={`akis-${g.akis.anahtar}`} className="tc-akis-harita-ad"><Simge ad={g.akis.simge} />{g.akis.ad}</h2>
            <ol className="tc-akis-harita-adimlar">
              {g.adimlar.map((a) => {
                const sayi = sayilar.get(a.yol) ?? 0;
                return (
                  <li key={`${String(a.sira)}-${a.yol}`} className="tc-akis-harita-adim">
                    <Link to={a.yol} aria-label={sayi > 0 ? `${String(a.sira)}. ${a.ad}, ${String(sayi)} bekleyen` : `${String(a.sira)}. ${a.ad}`}>
                      <span className="tc-akis-harita-ust" aria-hidden="true">
                        <span className="mono">{a.sira}</span>
                        <Simge ad={a.simge} />
                        {sayi > 0 && <span className="tc-kabuk-bag-sayi mono">{rozetMetni(sayi)}</span>}
                      </span>
                      <span className="tc-akis-harita-adim-ad" aria-hidden="true">{a.ad}</span>
                      {sayi > 0 && <span className="tc-akis-harita-bilgi" aria-hidden="true">{sayi} bekleyen</span>}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
    </div>
  );
}

function DuzenleDugmesi({ ac }: { ac: () => void }) {
  const yetki = useYetki();
  if (!yetki.var('ayarlar.yaz')) return null;
  return <div className="tc-akis-duzen-giris"><Dugme simge="edit" onClick={ac}>Akışları düzenle</Dugme></div>;
}
