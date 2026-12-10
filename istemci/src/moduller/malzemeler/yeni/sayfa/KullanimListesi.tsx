import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { Dugme, GitBaglantisi, Pencere } from '../../../../ortak/arayuz/index.ts';

// 4359: silinemeyen kartın kullanıldığı yerler. Tür başına sayı ve ilk örnekler; yolu olan örnek o kaydı açar. Yetkisiz türde
// örnek gelmez (sunucu göndermez), yalnız sayı. Adı verilmeyen kayıtlar "diğer" satırındadır.
export function KullanimListesi({ kullanim }: { kullanim: KartKullanimAyrintisi }) {
  const diger = kullanim.diger;
  return (
    <ul className="tc-ms-kullanim" aria-label="Kullanıldığı yerler">
      {kullanim.kullanim.map((k) => {
        const kalan = k.adet - k.ornekler.length;
        return (
          <li key={k.tur}>
            <strong>{`${String(k.adet)} ${k.tur}`}</strong>
            {k.yetkisiz && <span className="tc-ms-kullanim-not"> (yetkiniz dışında)</span>}
            {k.ornekler.length > 0 && (
              <span className="tc-ms-kullanim-ornekler">
                {k.ornekler.map((o) => (
                  <span key={o.etiket} className="tc-ms-kullanim-ornek">
                    {o.yol === null ? o.etiket : <GitBaglantisi to={o.yol}>{o.etiket}</GitBaglantisi>}
                  </span>
                ))}
                {kalan > 0 && <span className="tc-ms-kullanim-not">{`+${String(kalan)}`}</span>}
              </span>
            )}
          </li>
        );
      })}
      {diger !== null && (
        <li>
          <strong>{diger.adet === null ? 'Diğer kayıtlar' : `${String(diger.adet)} diğer kayıt`}</strong>
          {diger.moduller.length > 0 && <span className="tc-ms-kullanim-not">{` (${diger.moduller.join(', ')})`}</span>}
        </li>
      )}
    </ul>
  );
}

export function KullanimPenceresi({ kod, kullanim, kapat }: { kod: string; kullanim: KartKullanimAyrintisi | null; kapat: () => void }) {
  return (
    <Pencere
      acik={kullanim !== null}
      kapat={kapat}
      baslik={`${kod} silinemez`}
      alt={<Dugme onClick={kapat} data-ilk-odak>Tamam</Dugme>}
    >
      <p>Kart başka kayıtlarda kullanılıyor; silmek yerine pasife alın. Kullanıldığı yerler:</p>
      {kullanim !== null && <KullanimListesi kullanim={kullanim} />}
    </Pencere>
  );
}
