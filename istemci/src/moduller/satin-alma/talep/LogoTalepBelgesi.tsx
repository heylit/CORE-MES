import { useEffect, useRef } from 'react';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Bant, BilgiListesi, DurumKutusu, Dugme, Kart, LogodanIsareti, Rozet, SayfaBasligi } from '../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import { BEKLEYEN_HALI, LogoBelgeEksikleri, eksikOzeti, useLogoBelgesi } from '../../logo/disari.ts';
import { logoBelgeNo } from '../ekran/logo-satiri.tsx';

// 4763: eksiği yüzünden henüz talep olmamış Logo belgesinin sayfası (?logo=<Logo kayıt no>). Talep açılınca aynı adres talebe gider: önce
// talep listesi tazelenir, talep orada görününce açılır.
export function LogoTalepBelgesi({ logoKayitNo, talepler, okunuyor, tazele, talebeGit, listeye }: {
  logoKayitNo: number; talepler: readonly Talebim[]; okunuyor: boolean; tazele: () => void; talebeGit: (id: string) => void; listeye: () => void;
}) {
  const sorgu = useLogoBelgesi('satin-alma-talebi', logoKayitNo);
  const sayi = sorgu.data?.siparisId ?? null;
  const talep = sayi === null ? undefined : talepler.find((t) => t.sayi === sayi)?.id;
  const tazelendi = useRef(false);
  useEffect(() => {
    if (sayi === null) return;
    if (talep !== undefined) talebeGit(talep);
    else if (!tazelendi.current) { tazelendi.current = true; tazele(); }
  }, [sayi, talep, talebeGit, tazele]);

  const don = <Dugme simge="chev-left" onClick={listeye}>Taleplere dön</Dugme>;
  if (sorgu.isPending || (sayi !== null && (talep !== undefined || okunuyor))) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Logo belgesi alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  if (sayi !== null) return <Bant ton="tamam" eylem={don}>Bu belge artık CORE talebi.</Bant>;
  const b = sorgu.data.belge;
  if (b === null) return <DurumKutusu durum="bos" mesaj="Bu Logo belgesi artık beklemiyor.">{don}</DurumKutusu>;

  const hal = BEKLEYEN_HALI[b.hal];
  const eksik = eksikOzeti(b.eksik);
  return (
    <div className="sa-ts">
      <SayfaBasligi
        baslik={logoBelgeNo(b)}
        geri={{ etiket: 'Taleplere dön', yap: listeye }}
        alt={(
          <span className="sa-tl-durum">
            <LogodanIsareti />
            <Rozet ton={hal.ton}>{hal.metin}</Rozet>
            {eksik !== null && <Rozet ton="uyari" gorunum="cizgi">{`Eksik: ${eksik}`}</Rozet>}
          </span>
        )}
      />
      <div className="sa-ts-bilgi">
        <BilgiListesi satirlar={[['Logo no', <span key="l" className="mono">{b.logoNo}</span>], ['Talep tarihi', tarihMetni(b.tarih)]]} />
        <BilgiListesi satirlar={[['Kalemler', `${String(b.kalemler.length)} kalem`], ['İhtiyaç tarihi', b.termin === null ? null : tarihMetni(b.termin)]]} />
      </div>
      <Kart baslik="Eksikler ve kalemler" simge="alert">
        <LogoBelgeEksikleri tur="satin-alma-talebi" belge={b} />
      </Kart>
    </div>
  );
}
