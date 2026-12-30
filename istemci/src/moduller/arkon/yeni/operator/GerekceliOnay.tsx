import { type ReactNode, useState } from 'react';
import { KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK, type IstemciGecisKurali } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { Bant, CokSatir, Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { terminalGecisYaz } from '../../../uretim-emirleri/disari.ts';

// 4273 madde 6 (FARK 3): terminalin kendi sorduğu engel (hedef aşımı, eksik bitirme, talimat eksiği) "Gerekçeyle geç" iken gerekçe ister;
// gerekçe, kişi ve an CORE'a yazılınca iş sürer. Yazılamazsa pencere açık kalır, iş yapılmaz (Risk w). İşin CORE emri yoksa gerekçe
// yazılacak yer olmadığından bugünkü onay düğmesi kalır.
export interface GecisHedefi { emirId: number | null; isEmriId: number | null; kural: IstemciGecisKurali; eylem: 'baslat' | 'sayim' | 'bitir'; ayrinti: string; girenAsimi?: boolean; eklenmedi?: boolean }

interface Ozellikler {
  baslik: string;
  kapat: () => void;
  onayEtiketi: string;
  simge: SimgeAdi;
  // undefined: etki Gerekçeyle geç değil, düğme gerekçesiz çalışır (Durdurur'da çağıran düğmeyi hiç çizmez).
  gecis?: GecisHedefi | undefined;
  // 4988: gerekçeyi terminal değil, onu isteyen sunucu komutu yazar. Dolu olan metin alanın altındaki açıklamadır.
  komutYazar?: string | undefined;
  // Aynı işte önceki aşımda yazılan gerekçe hazır gelir; değiştirilebilir.
  ilkGerekce?: string | undefined;
  devam: (gerekce: string) => void;
  ikincil?: ReactNode;
  children: ReactNode;
}

export function GerekceliOnay({ baslik, kapat, onayEtiketi, simge, gecis, komutYazar, ilkGerekce, devam, ikincil, children }: Ozellikler) {
  const [gerekce, gerekceYaz] = useState(ilkGerekce ?? '');
  const [hata, hataYaz] = useState<string | null>(null);
  const [yaziliyor, yaziliyorYaz] = useState(false);
  const yazilir = gecis !== undefined && gecis.emirId !== null && gecis.isEmriId !== null;
  const istenir = yazilir || komutYazar !== undefined;
  const uzunluk = gerekce.trim().length;
  const yeterli = !istenir || uzunluk >= KURAL_GECISI_GEREKCE_EN_AZ;
  const onayla = () => {
    if (!yeterli || yaziliyor) return;
    if (!yazilir) { devam(istenir ? gerekce.trim() : ''); return; }
    yaziliyorYaz(true);
    hataYaz(null);
    terminalGecisYaz(gecis.emirId!, { isEmriId: gecis.isEmriId!, kural: gecis.kural, eylem: gecis.eylem, gerekce: gerekce.trim(), ayrinti: gecis.ayrinti.slice(0, 1000), ...(gecis.girenAsimi === true ? { girenAsimi: true } : {}), ...(gecis.eklenmedi === true ? { eklenmedi: true } : {}) })
      .then(() => { yaziliyorYaz(false); devam(gerekce.trim()); }, (h: unknown) => { yaziliyorYaz(false); hataYaz(hataIletisi(h, 'Gerekçe CORE\'a yazılamadı.')); });
  };
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={<>
      {ikincil ?? <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>}
      <Dugme simge={simge} onClick={onayla} disabled={!yeterli} yukleniyor={yaziliyor}>{istenir ? `Gerekçeyle ${onayEtiketi.toLocaleLowerCase('tr')}` : `Yine de ${onayEtiketi.toLocaleLowerCase('tr')}`}</Dugme>
    </>}>
      {children}
      {hata === null ? null : <Bant ton="hata" baslik="Geçilemedi">{hata} İş yapılmadı.</Bant>}
      {istenir ? (
        <CokSatir etiket={komutYazar === undefined ? 'Gerekçe' : 'Neden'} required rows={3} maxLength={KURAL_GECISI_GEREKCE_EN_COK} value={gerekce} onChange={(e) => { gerekceYaz(e.target.value); }}
          ipucu={uzunluk >= KURAL_GECISI_GEREKCE_EN_AZ ? `${String(uzunluk)} / ${String(KURAL_GECISI_GEREKCE_EN_COK)} · ${komutYazar ?? 'Gerekçe, adınız ve saat geçilen kurallar listesine yazılır.'}`
            : `${String(uzunluk)} / en az ${String(KURAL_GECISI_GEREKCE_EN_AZ)}`} />
      ) : null}
    </Pencere>
  );
}
