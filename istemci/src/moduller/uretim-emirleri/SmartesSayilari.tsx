import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SmartesSayilarCevabi, SmartesSayilariAlCevabi, SmartesSayilariAlGovdesi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { Bant, Dugme, DurumKutusu, Pencere, Rozet, Tablo, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';

// 5099: emrin SmartES üretim sayıları CORE ile yan yana; alma yetkisi olan kişi eksik sayımı buradan alır.
type Adim = SmartesSayilarCevabi['adimlar'][number];
const ALMA_YETKISI = 'smartes.adet-onayla';
const YOK = '—';
const sayi = (n: number | null | undefined): string => (n == null ? YOK : n.toLocaleString('tr-TR'));

// Bilinmeyen adetle fark hesaplanmaz.
const farkOku = (a: Adim): { saglam: number; hatali: number } | null =>
  (a.smartes === null || a.smartes.saglam === null ? null : { saglam: a.smartes.saglam - a.core.saglam, hatali: a.smartes.hatali === null ? 0 : a.smartes.hatali - a.core.hatali });
const isaretli = (n: number): string => `${n > 0 ? '+' : ''}${sayi(n)}`;
function Fark({ adim }: { adim: Adim }) {
  const f = farkOku(adim);
  if (f === null) return <>{YOK}</>;
  if (f.saglam === 0 && adim.smartes?.hatali == null) return <>Sağlam aynı</>;
  if (f.saglam === 0 && f.hatali === 0) return <>{adim.smartes?.saglam === 0 && adim.smartes.hatali === 0 ? 'Üretim kaydı yok' : 'Aynı'}</>;
  return <Rozet ton="uyari">{[...(f.saglam === 0 ? [] : [isaretli(f.saglam)]), ...(f.hatali === 0 ? [] : [`${isaretli(f.hatali)} hatalı`])].join(', ')}</Rozet>;
}

const notu = (a: Adim): string => [a.neden, ...a.bekleyenNedenleri].filter((x) => x !== null).join(' ');
const SUTUNLAR: readonly Sutun<Adim>[] = [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: (a) => `OP ${String(a.opNo)} ${a.ad}` },
  { anahtar: 'sm', baslik: 'SmartES sağlam', hizala: 'sag', mono: true, hucre: (a) => sayi(a.smartes?.saglam) },
  { anahtar: 'core', baslik: 'CORE sağlam', hizala: 'sag', mono: true, hucre: (a) => sayi(a.core.saglam) },
  { anahtar: 'smh', baslik: 'SmartES hatalı', hizala: 'sag', mono: true, hucre: (a) => sayi(a.smartes?.hatali) },
  { anahtar: 'coreh', baslik: 'CORE hatalı', hizala: 'sag', mono: true, hucre: (a) => sayi(a.core.hatali) },
  { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', hucre: (a) => <Fark adim={a} /> },
];
const NOT_SUTUNU: Sutun<Adim> = { anahtar: 'not', baslik: 'Not', kartTamSatir: true, hucre: (a) => notu(a) || YOK };

// Kişinin bakması gereken adım: iki sistem farklı ya da adımın notu var.
const oneCikar = (a: Adim): boolean => { const f = farkOku(a); return notu(a) !== '' || (f !== null && (f.saglam !== 0 || f.hatali !== 0)); };

// Uç istek başına sınırlı süre okur; bitene kadar kaldığı yerden sürdürülür. Yazılanlar toplanır, bekleyenler son hâldir.
async function hepsiniAl(emirId: number, ilerle: (okunan: string) => void): Promise<SmartesSayilariAlCevabi> {
  let toplam = 0;
  let son: SmartesSayilariAlCevabi | null = null;
  for (;;) {
    const devam: string | null = son?.devam ?? null;
    let c: SmartesSayilariAlCevabi;
    try {
      c = await api.post<SmartesSayilariAlCevabi>('/smartes/sayilari-al', { emirId, devam } satisfies SmartesSayilariAlGovdesi, { istekKimligi: yeniIstekKimligi() });
    } catch (e) {
      // Önceki parçalar yazılmıştır; kişi ne kadarının girdiğini görür.
      if (son === null) throw e;
      return { ...son, yazilan: toplam, hata: hataIletisi(e, 'Sayılar alınamadı.') };
    }
    toplam += c.yazilan;
    if (c.devam === null || c.devam === devam) return { ...c, yazilan: toplam };
    son = c;
    ilerle(c.okunan);
  }
}

function SonucBandi({ sonuc }: { sonuc: SmartesSayilariAlCevabi }) {
  const satirlar = [
    sonuc.yazilan === 0 ? 'Yeni adet yazılmadı.' : sonuc.yazilan < 0 ? `SmartES adedi azalmış: CORE'dan ${sayi(-sonuc.yazilan)} adet düşüldü.` : `${sayi(sonuc.yazilan)} adet CORE'a yazıldı.`,
    ...(sonuc.onayda === 0 ? [] : [`${sayi(sonuc.onayda)} adet onay bekliyor (SmartES > Adet onayları).`]),
    ...(sonuc.bekleyen === 0 ? [] : [`${sayi(sonuc.bekleyen)} adet bekliyor; nedeni adımın notunda.`]),
    ...(sonuc.yazilamayan === 0 ? [] : [`${sayi(sonuc.yazilamayan)} adet yazılamadı; nedeni adımın notunda.`]),
    ...(sonuc.hataliOkundu ? [] : ['Hatalı adet okuması kapalı; hatalılar alınmadı.']),
    ...(sonuc.hata === null ? [] : [`${tarihSaatMetni(sonuc.okunan)} anına kadar okundu, sonrası okunamadı: ${sonuc.hata}`]),
  ];
  const ton = sonuc.hata !== null || sonuc.yazilamayan > 0 ? 'uyari' : sonuc.onayda + sonuc.bekleyen > 0 ? 'bilgi' : 'tamam';
  return <Bant ton={ton} rol="status"><ul className="tc-smartes-sonuc">{satirlar.map((m) => <li key={m}>{m}</li>)}</ul></Bant>;
}

export function SayilarPenceresi({ emirId, kapat }: { emirId: number; kapat: () => void }) {
  const alir = (useOturum().data?.islemler as readonly string[] | undefined)?.includes(ALMA_YETKISI) === true;
  const telefon = useTelefon();
  const istemci = useQueryClient();
  const [okunan, okunanYaz] = useState<string | null>(null);
  // Pencere açıkken SmartES yalnız kişi isteyince yeniden okunur.
  const sorgu = useQuery({
    queryKey: ['smartes-sayilari', emirId], queryFn: () => api.get<SmartesSayilarCevabi>(`/smartes/sayilar/${String(emirId)}`), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, retry: false,
  });
  const al = useMutation({
    mutationFn: () => hepsiniAl(emirId, okunanYaz),
    onMutate: () => { okunanYaz(null); },
    onSettled: () => {
      void sorgu.refetch();
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void istemci.invalidateQueries({ queryKey: ['smartes'] });
    },
  });
  const c = sorgu.data;
  // Alma emrin bütün adımlarını yazar; pencere adım rozetinden açılsa da hepsini gösterir. Telefonda bakılacak adım kaydırmadan görünür.
  const bagli = (c?.adimlar ?? []).filter((a) => a.smartesNo !== null);
  const adimlar = telefon ? [...bagli.filter(oneCikar), ...bagli.filter((a) => !oneCikar(a))] : bagli;
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${c?.emirNo ?? 'Emir'}: SmartES üretim sayıları`} alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>Kapat</Dugme>
        <Dugme simge="rotate" yukleniyor={sorgu.isFetching && !al.isPending} disabled={al.isPending} onClick={() => { void sorgu.refetch(); }}>Yeniden oku</Dugme>
        {alir && <Dugme tur="birincil" simge="download" yukleniyor={al.isPending} disabled={c === undefined || c.alinmaz !== null} onClick={() => { al.mutate(); }}>Sayıları CORE'a al</Dugme>}
      </>
    )}>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : c === undefined ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'SmartES sayıları okunamadı.')} yenile={() => { void sorgu.refetch(); }} />
          : (
            <div className="tc-smartes-ic">
              {c.okunamadi !== null && <Bant ton="uyari" rol="note">SmartES okunamadı: {c.okunamadi}</Bant>}
              {alir && c.alinmaz !== null && c.alinmaz !== c.okunamadi && <Bant ton="bilgi" rol="note">Sayılar alınamaz: {c.alinmaz}.</Bant>}
              {al.isPending && okunan !== null && <Bant ton="bilgi" rol="status">{tarihSaatMetni(okunan)} anına kadar okundu, sürüyor.</Bant>}
              {al.isError && <Bant ton="hata">{hataIletisi(al.error, 'Sayılar alınamadı.')}</Bant>}
              {al.data !== undefined && !al.isPending && <SonucBandi sonuc={al.data} />}
              {c.okunamadi === null && <p className="tc-smartes-not">SmartES'ten {tarihSaatMetni(new Date(sorgu.dataUpdatedAt).toISOString())} okundu.{alir && c.alinmaz === null && ' Emrin bütün adımlarının yalnız CORE\'a yazılmamış adedi alınır; yeniden almak iki kez yazmaz.'}</p>}
              <Tablo etiket="SmartES üretim sayıları" sutunlar={adimlar.some((a) => notu(a) !== '') ? [...SUTUNLAR, NOT_SUTUNU] : SUTUNLAR} satirlar={adimlar} satirAnahtari={(a) => a.isEmriId} />
            </div>
          )}
    </Pencere>
  );
}
