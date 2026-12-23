import { useEffect } from 'react';
import { bildirimiKapat, useBaglanti, type KuyrukSilinmesi } from '../veri/baglanti.ts';
import { Simge } from './Simge.tsx';
import './baglanti-seridi.css';

export const GERI_GELDI_SURESI_MS = 4000;

const sayiMetni = (n: number): string => `${String(n)} kaydın`;

const SILINME_METNI: Record<KuyrukSilinmesi, string> = {
  yok: '',
  belge: ' Sayfayı yenilemeyin: sayım kalır, ölçüm ve notlar silinir.',
  hepsi: ' Sayfayı yenilemeyin: bekleyenler silinir.',
};

// Kullanıcı iki şeyi bilmeli: şu an sunucuya ulaşılıyor mu ve kopukken gönderdiği kayıt sunucuya vardı mı. Şerit kabuğun en
// üstünde, sayfanın akışındadır: menüyü aşağı iter, üstüne binmez; ekranı kapatmaz. Belirsiz kayıt varken kendiliğinden
// kapanmaz: okunmadan kaybolan uyarı aynı kaydın ikinci kez girilmesine yol açar.
export function BaglantiSeridi() {
  const { kopuk, bilinmeyenYazma, kuyrukta, kuyrukSilinir, ulasan, geriGeldi } = useBaglanti();
  const bekleyenVar = bilinmeyenYazma > 0 || kuyrukta > 0;

  useEffect(() => {
    if (kopuk || bekleyenVar || (!geriGeldi && ulasan === 0)) return undefined;
    const zamanlayici = setTimeout(bildirimiKapat, GERI_GELDI_SURESI_MS);
    return () => { clearTimeout(zamanlayici); };
  }, [kopuk, bekleyenVar, geriGeldi, ulasan]);

  if (!kopuk && !geriGeldi && !bekleyenVar && ulasan === 0) return null;

  // Kuyruktaki işlem sonucu bilinmeyen değildir: kendiliğinden gider ve sunucu kuralıyla kesinleşir. Kullanıcıya söylenen, çalışmayı
  // sürdürmesi ve yeniden girmemesidir; kaç işlemin beklediğini işlemin yapıldığı ekran gösterir.
  const silinme = SILINME_METNI[kuyrukSilinir];
  const kuyrukMetni = kuyrukta > 0 ? ` Yaptıklarınız bu cihazda bekliyor; bağlantı gelince kesinleşir, yeniden girmeyin.${silinme}` : '';
  let mesaj: string;
  if (kopuk) {
    mesaj = bilinmeyenYazma > 0
      ? `Sunucuya ulaşılamıyor, yeniden deneniyor. ${sayiMetni(bilinmeyenYazma)} sunucuya ulaşıp ulaşmadığı bilinmiyor.${kuyrukMetni}`
      : kuyrukta > 0
        ? silinme === ''
          ? 'Bağlantı yok. Çalışmaya devam edin; yaptıklarınız bu cihazda bekliyor, bağlantı gelince kesinleşir.'
          : `Bağlantı yok. Yaptıklarınız bu cihazda bekliyor.${silinme}`
        : 'Sunucuya ulaşılamıyor (güncelleme ya da bağlantı kesintisi). Yeniden deneniyor; çalışmaya devam edebilirsiniz.';
  } else if (bilinmeyenYazma > 0) {
    mesaj = `Bağlantı geri geldi. Kopukken gönderilen ${sayiMetni(bilinmeyenYazma)} durumunu yeniden girmeden önce ekranda denetleyin.${kuyrukMetni}`;
  } else if (kuyrukta > 0) {
    mesaj = `Bağlantı geldi. Bekleyen işlemler kesinleşiyor; yeniden girmeyin.${silinme}`;
  } else if (ulasan > 0) {
    mesaj = 'Bağlantı geldi. Bekleyen işlemler sonuçlandı.';
  } else {
    mesaj = 'Bağlantı geri geldi. Ekrandaki bilgiler yenilendi.';
  }
  const ton = kopuk ? 'kopuk' : bekleyenVar ? 'belirsiz' : 'tamam';

  return (
    <div className={`tc-baglanti-seridi tc-baglanti-seridi-${ton}`} role={kopuk ? 'alert' : 'status'}>
      <Simge ad={ton === 'tamam' ? 'check' : 'alert'} />
      <p className="tc-baglanti-seridi-mesaj">{mesaj}</p>
      {!kopuk && kuyrukta === 0 && (
        <button type="button" className="tc-baglanti-seridi-kapat" onClick={bildirimiKapat} aria-label="Bağlantı uyarısını kapat">
          <Simge ad="x" boyut="k" />
        </button>
      )}
    </div>
  );
}
