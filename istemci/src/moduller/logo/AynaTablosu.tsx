import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { DurumKutusu, Pencere, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { AYNA_TURU, AynaAyrintisi, AynaEksik, AynaFirma, AynaNo, AynaTutar } from './AynaSatiri.tsx';

type Satir = LogoAynaListesiCevabi['satirlar'][number];
// Sunucunun varsayılan sayfa boyu (paylasilan LOGO_AYNA_SAYFA_BOYU); istemci zod taşıyan sözleşmeden değer almaz.
const SAYFA_BOYU = 25;

const aynaListesiAnahtari = (tur: LogoOtomatikAlmaTuru, sayfa: number) =>
  ['logo', 'ayna', tur, 'liste', sayfa] as const;

// 4515: Logo'dan gelip CORE'a alınamayan fişler listenin "Logo'da eksik" sekmesinde salt okunur satırlardır; sayfalı uçtan okunur, sayı
// kartlarına ve toplama girmez. Satıra basınca neden ve Logo kalemleri yan pencerede açılır.
export function LogoAynaTablosu({ tur }: { tur: LogoOtomatikAlmaTuru }) {
  const [sayfa, sayfaYaz] = useState(1);
  const [secili, seciliYaz] = useState<Satir | null>(null);
  const liste = useQuery({
    queryKey: aynaListesiAnahtari(tur, sayfa),
    queryFn: () => api.get<LogoAynaListesiCevabi>(`/logo/ayna/liste?tur=${tur}&sayfa=${String(sayfa)}&sayfaBoyu=${String(SAYFA_BOYU)}`),
  });
  const t = AYNA_TURU[tur];
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'Logo no', kirilmaz: true, hucre: (a) => <span className="tc-ayna-no"><AynaNo a={a} /></span> },
    { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, hucre: (a) => tarihMetni(a.tarih) },
    ...(t.firma === null ? [] : [
      { anahtar: 'firma', baslik: t.firma, hucre: (a: Satir) => <AynaFirma a={a} /> },
      { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag' as const, kirilmaz: true, hucre: (a: Satir) => <AynaTutar a={a} /> },
    ]),
    { anahtar: 'eksik', baslik: 'Neden', hucre: (a) => <AynaEksik a={a} /> },
  ];
  const veri = liste.data;
  return (
    <>
      <p className="tc-ayna-not">{`Logo'dan gelen ama CORE'a alınamayan ${t.cogul}ler. Eksik giderilince sonraki turda (ya da Yenile ile) kendiliğinden CORE ${t.belge} olur; sayılara ve toplama girmez.`}</p>
      {liste.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Logo satırları alınamadı')} yenile={() => { void liste.refetch(); }} />
        : (
          <Tablo
            etiket={`Logo'dan gelen, CORE'a alınamayan ${t.cogul}ler`}
            sutunlar={sutunlar}
            satirlar={veri?.satirlar ?? []}
            satirAnahtari={(a) => a.logoKayitNo}
            satirSec={seciliYaz}
            mesgul={liste.isPending}
            bosMesaj={liste.isPending ? 'Yükleniyor' : `Logo'da eksikli ${t.belge} yok.`}
            {...(veri !== undefined && veri.toplam > veri.sayfaBoyu
              ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
          />
        )}
      <Pencere acik={secili !== null} kapat={() => seciliYaz(null)} baslik={secili === null ? 'Logo' : `Logo · ${secili.logoNo}`} tur="yan">
        {secili !== null && <AynaAyrintisi tur={tur} a={secili} />}
      </Pencere>
    </>
  );
}

// Sekmedeki sayı: senkron açıkken alınamayanların toplamı; kapalıyken ya da yetki yokken sekme gösterilmez (null).
export function logoEksikSayisi(d: { durum: string; alinamayanSayisi?: number | undefined; alinamayanlar: readonly unknown[] } | undefined): number | null {
  if (d === undefined || d.durum === 'kapali') return null;
  return d.alinamayanSayisi ?? d.alinamayanlar.length;
}
