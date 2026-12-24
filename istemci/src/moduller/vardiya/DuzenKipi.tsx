import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { OnayPenceresi, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { Icerik } from './DuzenTaslagi.tsx';
import { GecmisDuzeltme } from './GecmisDuzeltme.tsx';
import { tarihEkle } from './gosterim.ts';
import { BekleyenDegisiklikler, IleriDegisiklik } from './IleriDegisiklik.tsx';
import type { Komut, Yazici } from './komut.ts';
import { bekleyenleriBul, gunleriYaz, komutunSatirlari, sonrakiPazartesi } from './taslak.ts';
import { taslakOku, taslakYaz, useTaslak, type DuzenTaslagi } from './taslak-deposu.ts';
import { useIleriListesi } from './veri.ts';

type Kip = 'bugun' | DuzenTaslagi['kip'];

// Bekleyen değişikliği olan kayıt bugün değişirse, değişiklik bekleyenin ilk gününe kadar sürer; ekran bunu yazar.
function useBekleyeniSoyleyen(t: TakvimCevabi, y: Yazici): Yazici {
  const { bildir } = useBildirim();
  const liste = useIleriListesi().data;
  if (!liste || liste.degisiklikler.length === 0) return y;
  const yaz = async (k: Komut) => {
    const { sonraki } = bekleyenleriBul(liste, komutunSatirlari(t, k), t.bugun);
    const cevap = await y.mutateAsync(k);
    if (sonraki.length > 0) bildir('bilgi', `Bu kaydın bekleyen değişikliği var (${gunleriYaz(sonraki)}); o günden itibaren onun değeri geçerli olur.`);
    return cevap;
  };
  return { isPending: y.isPending, mutateAsync: yaz, mutate: (k, sonuc) => { yaz(k).then(() => sonuc?.onSuccess?.(), (e: Error) => sonuc?.onError?.(e)); } };
}

// 4931: düzenin yazıldığı ekranın üstündeki seçim. "Bugünden" ekranın bugünkü hâlidir; "İleri tarihten" düzeni yazabilene, "Geçmişi düzelt"
// ayrıca `vardiya.gecmis-yaz` yetkisi olana görünür. İkisi aynı ekranı seçilen günün düzeniyle açar.
export function DuzenKipi({ t, y, yazabilir, children }: { t: TakvimCevabi; y: Yazici; yazabilir: boolean; children: Icerik }) {
  const oturum = useOturum().data;
  const { pathname } = useLocation();
  const anahtar = `${String(oturum?.id)} ${pathname}`;
  const acik = useTaslak(anahtar);
  const [sorulan, sorulanYaz] = useState<Kip | null>(null);
  const bugunku = useBekleyeniSoyleyen(t, y);
  // Değişiklik yapılmadan bırakılan kip kalıcı değildir: ekran sonraki açılışta bugünden başlar.
  useEffect(() => () => { if (taslakOku(anahtar)?.komutlar.length === 0) taslakYaz(anahtar, null); }, [anahtar]);
  const bekleyen = <BekleyenDegisiklikler vardiyalar={t.vardiyalar} ozet />;
  if (!yazabilir) return <div className="tc-vr-sayfa">{bekleyen}{children(t, y)}</div>;
  const kip: Kip = acik?.kip ?? 'bugun';
  const dun = tarihEkle(t.bugun, -1);
  const degistir = (yeni: (t: DuzenTaslagi) => Partial<DuzenTaslagi>) => {
    const simdiki = taslakOku(anahtar);
    if (simdiki) taslakYaz(anahtar, { ...simdiki, ...yeni(simdiki) });
  };
  const gec = (yeni: Kip) => {
    sorulanYaz(null);
    taslakYaz(anahtar, yeni === 'bugun' ? null : { kip: yeni, komutlar: [], ilkGun: yeni === 'ileri' ? sonrakiPazartesi(t.bugun) : dun, sonGun: dun, bundanSonra: false });
  };
  const sec = (yeni: Kip) => { if (yeni === kip) return; if (acik && acik.komutlar.length > 0) sorulanYaz(yeni); else gec(yeni); };
  return (
    <div className="tc-vr-sayfa">
      <div className="tc-gorunumler" role="group" aria-label="Değişiklik zamanı">
        <div className="tc-gorunumler-liste">
          <button type="button" className="tc-gorunum" aria-pressed={kip === 'bugun'} onClick={() => sec('bugun')}>Bugünden</button>
          <button type="button" className="tc-gorunum" aria-pressed={kip === 'ileri'} onClick={() => sec('ileri')}><Simge ad="calendar" boyut="k" /> İleri tarihten</button>
          {oturum?.islemler.includes('vardiya.gecmis-yaz') && (
            <button type="button" className="tc-gorunum" aria-pressed={kip === 'gecmis'} onClick={() => sec('gecmis')}><Simge ad="clock" boyut="k" /> Geçmişi düzelt</button>
          )}
        </div>
      </div>
      {acik === null ? <>{bekleyen}{children(t, bugunku)}</>
        : acik.kip === 'gecmis' ? <GecmisDuzeltme bugunku={t} acik={acik} degistir={degistir} icerik={children} />
          : <IleriDegisiklik bugunku={t} acik={acik} degistir={degistir} icerik={children} />}
      <OnayPenceresi acik={sorulan !== null} baslik="Kaydedilmemiş değişiklik" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { if (sorulan) gec(sorulan); }} vazgec={() => sorulanYaz(null)}>
        <p>Yaptığın değişiklikler kaydedilmedi. Çıkarsan silinir.</p>
      </OnayPenceresi>
    </div>
  );
}
