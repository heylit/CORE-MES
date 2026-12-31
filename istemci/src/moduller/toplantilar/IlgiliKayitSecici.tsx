import type { ReactNode } from 'react';
import type { IlgiliKayitTuru } from '#paylasilan/sozlesme/toplantilar.ts';
import { ILGILI_KAYIT_TUR_ADLARI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { KayitSecici, Secim, type SecimKaydi, type SeciliKayit } from '../../ortak/arayuz/index.ts';
import { Alan, type AlanBaglantisi } from '../../ortak/arayuz/Alan.tsx';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

// 4142-1: toplantının ilgili kaydı için tür ve kayıt seçici. Toplantı formu, veri blokları (4137-3) ve kayda aktarma (4137-4)
// aynı parçayı kullanır; arama sunucuda `/toplantilar/konu-ara`dır, okuyamadığı türde kişi boş liste görür.
export const ILGILI_KAYIT_SIMGESI: Readonly<Record<IlgiliKayitTuru, SimgeAdi>> = {
  rfq: 'clipboard-check', siparis: 'cart', 'uretim-emri': 'file', proje: 'kanban', malzeme: 'box', firma: 'building',
};

// Sipariş ve malzeme genel aramayla bulunur; genel arama en az iki harf ister.
const IKI_HARFLI = new Set<IlgiliKayitTuru>(['siparis', 'malzeme']);

const ilgiliMi = (t: string): t is IlgiliKayitTuru => Object.hasOwn(ILGILI_KAYIT_TUR_ADLARI, t);

export function IlgiliKayitSecici<T extends string>({ etiket, turler, turAdi, tur, deger, turSec, sec, kayitsiz, etiketli = false, hata }: {
  etiket: string;
  // Seçilebilen türler, gösterilecek sırayla; ilgili kayıt türü olmayan (ör. serbest konu) kayıt seçici açmaz.
  turler: readonly T[];
  turAdi: (t: T) => string;
  tur: T;
  deger: SeciliKayit | null;
  turSec: (t: T) => void;
  sec: (k: SecimKaydi | null) => void;
  // Kayıt seçici açılmayan türde gösterilen açıklama.
  kayitsiz?: ReactNode;
  // Formda kayıt seçicinin de etiketi görünür; hatası altında yazar.
  etiketli?: boolean;
  hata?: string | undefined;
}) {
  const secenekler = turler.map((t) => ({ deger: t, baslik: turAdi(t) }));
  const secici = (t: IlgiliKayitTuru, baglanti?: AlanBaglantisi) => (
    <KayitSecici
      etiket={ILGILI_KAYIT_TUR_ADLARI[t]} deger={deger} yol="/toplantilar/konu-ara" suzgec={{ tur: t }} simge={ILGILI_KAYIT_SIMGESI[t]} sec={sec}
      yerTutucu={IKI_HARFLI.has(t) ? `${ILGILI_KAYIT_TUR_ADLARI[t]} ara (en az iki harf)` : `${ILGILI_KAYIT_TUR_ADLARI[t]} seçin`} baglanti={baglanti}
    />
  );
  return (
    <>
      <Secim etiket={etiket} value={tur} secenekler={secenekler} onChange={(e) => turSec(e.target.value as T)} />
      {ilgiliMi(tur) ? (
        etiketli ? <Alan etiket={ILGILI_KAYIT_TUR_ADLARI[tur]} zorunlu hata={hata}>{(b) => secici(tur, b)}</Alan> : secici(tur)
      ) : kayitsiz}
    </>
  );
}
