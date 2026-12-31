import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmAletEtkileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import type { KmAyirmalarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import type { KmKurullarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import type { KmCevapBekleyenlerCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import type { KmOlcumIsleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import type { KmGirisBekleyenCevabi, KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { satirIsMi } from '#paylasilan/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { useCerceveSayacYazici } from '../../../../ortak/rota/cerceve-sayaclari.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { HATALI_ANAHTARI, kararBekler } from '../hatali/ortak.ts';
import { useKurullar } from '../kurul/KurulPaneli.tsx';
import { KOK_YOL } from '../sekmeler.ts';
import { acikOlaySayisi, olaylariKur } from '../uygunsuzluk/asama.ts';
import type { KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { useAletEtkileri } from './AletEtkisi.tsx';
import { useAyirmalar } from './AyirmaKarari.tsx';
import { GIRIS_ANAHTARI } from './GirisKarari.tsx';
import { bugunGorevleri } from './gorevler.ts';
import { useIlkParcaBekleyenler } from './IlkParcaKarari.tsx';
import { gosterilenOlcumIsleri } from './olcum-kurallari.ts';
import { useCevapBekleyenler } from './OlcumCevabi.tsx';
import { useOlcumIsleri } from './OlcumIsi.tsx';

const YOKLAMA_MS = 15_000;
// Liste açık değilken sayı daha seyrek tazelenir; liste açılınca onun aralığı geçerlidir (aynı sorgu).
const SAYI_YOKLAMA_MS = 60_000;

export const useHataliBekleyenler = (etkin: boolean, aralik = YOKLAMA_MS) => useQuery({
  queryKey: HATALI_ANAHTARI, queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/bekleyenler'), refetchInterval: aralik, enabled: etkin,
});
export const useGirisBekleyenler = (etkin: boolean, aralik = YOKLAMA_MS) => useQuery({
  queryKey: GIRIS_ANAHTARI, queryFn: () => api.get<KmGirisBekleyenCevabi>('/kalite-merkezi/giris/bekleyenler'), refetchInterval: aralik, enabled: etkin,
});

export interface IsKaynaklari {
  kurullar: KmKurullarCevabi | undefined;
  ilkParca: KmIlkParcaBekleyenCevabi | undefined;
  olcumler: KmOlcumIsleriCevabi | undefined;
  hatali: KmHataliBekleyenCevabi | undefined;
  giris: KmGirisBekleyenCevabi | undefined;
  aletler: KmAletEtkileriCevabi | undefined;
  cevaplar: KmCevapBekleyenlerCevabi | undefined;
  ayirmalar: KmAyirmalarCevabi | undefined;
}

// Kalite işleri tablosu ile şeritteki sayı aynı süzgeçten geçer; ayrı yazılırsa iki yerde iki sayı çıkar.
export const isKalemleri = (k: IsKaynaklari) => ({
  kurullar: (k.kurullar?.kurullar ?? []).filter((x) => x.hakkim !== null || x.redKabulEdebilir),
  ilkParcalar: k.ilkParca?.emirler ?? [],
  // 4877: ölçüm bekleyen numune, onu ölçecek kişinin de işidir; satır okuma yetkisiyle gelir.
  olcumler: gosterilenOlcumIsleri(k.olcumler?.isler ?? [], k.ilkParca?.emirler ?? []),
  hatalilar: (k.hatali?.kayitlar ?? []).filter(kararBekler),
  gkk: k.giris?.kayitlar ?? [],
  fason: k.giris?.fason ?? [],
  kaynakta: k.giris?.kaynakta ?? [],
  // 5526: haftalar sonraki muayene iş değildir; haber günü ya da randevusu gelen ve kararımızı bekleyen satır sayılır.
  muayeneler: (k.giris?.muayeneler ?? []).filter((m) => satirIsMi(m, tesisGunu(Date.now()))),
  aletler: k.aletler?.etkiler ?? [],
  // Başkasının cevaplayacağı ölçü iş listesinde yer tutmaz.
  cevaplar: (k.cevaplar?.olcumler ?? []).filter((x) => x.cevaplayabilir),
  ayirmalar: k.ayirmalar?.ayirmalar ?? [],
});

// Şeritte İşler ve Uygunsuzluk'un (menü anahtarları `today` ve `ncr`) yanındaki sayı; bölümün bütün sayfalarında yazılır. Bir kaynak gelmediyse sayı bilinmez: eksik
// toplam yazılmaz.
export function MenuSayilari({ veri, yetki }: { veri: KmVerisi; yetki: KmYetkisi }): null {
  const yaz = useCerceveSayacYazici(KOK_YOL);
  const s = SAYI_YOKLAMA_MS;
  const ilkParca = useIlkParcaBekleyenler(yetki.onayla, s);
  const hatali = useHataliBekleyenler(yetki.onayla, s);
  const giris = useGirisBekleyenler(yetki.onayla, s);
  const ayirmalar = useAyirmalar(yetki.onayla, s);
  const olcumler = useOlcumIsleri(s);
  const aletler = useAletEtkileri(s);
  const cevaplar = useCevapBekleyenler(s);
  const kurullar = useKurullar(s);
  const gerekli = [olcumler, aletler, cevaplar, kurullar, ...(yetki.onayla ? [ilkParca, hatali, giris, ayirmalar] : [])];
  const kalemler = isKalemleri({
    kurullar: kurullar.data, ilkParca: ilkParca.data, olcumler: olcumler.data, hatali: hatali.data, giris: giris.data, aletler: aletler.data, cevaplar: cevaplar.data,
    ayirmalar: ayirmalar.data,
  });
  const isler = gerekli.some((x) => x.data === undefined) ? null
    : Object.values(kalemler).reduce((t, l) => t + l.length, 0) + bugunGorevleri(veri, yetki.kapat, yetki.yaz, kurullar.data?.kurullar).length;
  // Listenin Açık çipiyle aynı sayı: uygunsuzluğu kapanıp DÖF'ü ya da müşteri onayı süren satır da sayılır.
  const uygunsuzluk = acikOlaySayisi(olaylariKur(veri, kurullar.data?.kurullar ?? [])).n;
  useEffect(() => { yaz({ today: isler, ncr: uygunsuzluk }); }, [yaz, isler, uygunsuzluk]);
  return null;
}
