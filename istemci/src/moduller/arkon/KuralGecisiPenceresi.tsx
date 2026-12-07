import { useEffect, useState } from 'react';
import { KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { Bant, CokSatir, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import type { KuralGecisiRedi } from './baglanti.ts';
import './arkon.css';

// 4213-2: "Sorarak geç" kipli engele takılan başlatma. Bütün sorulan engeller tek listede; operatör gerekçe yazarak işi başlatır ya da
// sürdürür (gerekçe, kişi ve saat iş geçmişine yazılır). Sunucu yine reddederse (kip arada Durdur'a döndü, yeni engel) pencere açık
// kalır, hata üstte durur.
const ENGEL_ADI: Record<KuralGecisiRedi['engeller'][number]['kural'], string> = {
  'makine-ayrimi': 'Makine başka işe ayrılmış',
  'atama-disi': 'İş başka yere atanmış',
  'cnc-kurulumu': 'CNC kurulumu eksik',
};

interface Ozellikler {
  red: KuralGecisiRedi | null;
  yukleniyor: boolean;
  hata: string | null;
  onayla: (gerekce: string) => void;
  vazgec: () => void;
}

export function KuralGecisiPenceresi({ red, yukleniyor, hata, onayla, vazgec }: Ozellikler) {
  const [gerekce, gerekceYaz] = useState('');
  useEffect(() => { gerekceYaz(''); }, [red?.cid]);
  const uzunluk = gerekce.trim().length;
  const yeterli = uzunluk >= KURAL_GECISI_GEREKCE_EN_AZ;
  const engeller = red?.engeller ?? [];
  const eylem = red?.eylem === 'devam' ? 'Gerekçeyle devam et' : 'Gerekçeyle başlat';
  return (
    <Pencere
      acik={red !== null}
      kapat={vazgec}
      baslik={engeller.length > 1 ? `Bu iş şu kurallara takıldı (${String(engeller.length)})` : 'Bu iş şu kurala takıldı'}
      alt={(
        <>
          <Dugme onClick={vazgec} disabled={yukleniyor} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" onClick={() => { if (yeterli) onayla(gerekce.trim()); }} disabled={!yeterli || hata !== null} yukleniyor={yukleniyor}>{eylem}</Dugme>
        </>
      )}
    >
      {red !== null && (
        <div className="tc-arkon-gecis">
          {hata !== null && <Bant ton="hata" baslik="Geçilemedi">{hata} Vazgeç ile dönün.</Bant>}
          <div className="tc-arkon-gecis-liste">
            {engeller.map((e) => <Bant key={`${e.kural}:${e.metin}`} ton="uyari" baslik={ENGEL_ADI[e.kural]} rol="note">{e.metin}</Bant>)}
          </div>
          <CokSatir etiket="Gerekçe" data-ilk-odak required rows={4} maxLength={KURAL_GECISI_GEREKCE_EN_COK} value={gerekce} disabled={hata !== null}
            onChange={(e) => gerekceYaz(e.target.value)}
            ipucu={yeterli ? `${String(uzunluk)} / ${String(KURAL_GECISI_GEREKCE_EN_COK)} · Gerekçe, adınız ve saat iş geçmişine yazılır.`
              : `${String(uzunluk)} / en az ${String(KURAL_GECISI_GEREKCE_EN_AZ)}`} />
        </div>
      )}
    </Pencere>
  );
}
