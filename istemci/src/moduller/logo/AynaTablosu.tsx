import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LogoAynaAlCevabi, LogoAynaIcerikCevabi, LogoAynaListesiCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { DurumKutusu, Dugme, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { AYNA_TURU, AynaAyrintisi, AynaEksik, AynaFirma, AynaKalemSayisi, AynaKalemTablosu, AynaNo, AynaTutar, DURDURMAYAN_EKSIK, kalemOzeti } from './AynaSatiri.tsx';

type Belge = LogoAynaListesiCevabi['satirlar'][number];
type Satir = Belge;
// Sunucunun varsayılan sayfa boyu (paylasilan LOGO_AYNA_SAYFA_BOYU); istemci zod taşıyan sözleşmeden değer almaz.
const SAYFA_BOYU = 25;

const aynaListesiAnahtari = (tur: LogoOtomatikAlmaTuru, sayfa: number) =>
  ['logo', 'ayna', tur, 'liste', sayfa] as const;

// Sunucu olası eşleşmede (4515 R1) adayın numarasını hata ayrıntısında verir; kişi o numarayı onaylayınca yeniden gönderilir.
export function olasiEslesme(hata: unknown): string | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'CAKISMA') return null;
  const a = hata.govde.ayrinti;
  return typeof a === 'object' && a !== null && 'olasiEslesme' in a && typeof a.olasiEslesme === 'string' ? a.olasiEslesme : null;
}

// 4515: Logo'dan gelip CORE'a alınamayan fişler listenin "Logo'da eksik" sekmesinde salt okunur satırlardır; sayfalı uçtan okunur, sayı
// kartlarına ve toplama girmez. Satıra basınca neden ve Logo kalemleri yan pencerede açılır. Senkron açılmadan önceki tarihli fiş (geçmiş)
// kendiliğinden alınmaz; alabilen kişi "CORE'a al" ile alır (sunucu aynı kuralı ve çift sayım korumasını uygular).
export function LogoAynaTablosu({ tur, alabilir = false }: { tur: LogoOtomatikAlmaTuru; alabilir?: boolean }) {
  const [sayfa, sayfaYaz] = useState(1);
  const [seciliKayit, seciliYaz] = useState<Belge | null>(null);
  const [onay, onayYaz] = useState<{ a: Belge; aday: string } | null>(null);
  // 4540 (4): "CORE'a al" önce ne açılacağını gösterir; kişi onaylamadan kayıt açılmaz.
  const [alinacak, alinacakYaz] = useState<Belge | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({
    queryKey: aynaListesiAnahtari(tur, sayfa),
    queryFn: () => api.get<LogoAynaListesiCevabi>(`/logo/ayna/liste?tur=${tur}&sayfa=${String(sayfa)}&sayfaBoyu=${String(SAYFA_BOYU)}`),
  });
  const t = AYNA_TURU[tur];
  const al = useMutation({
    mutationFn: (g: { a: Belge; onay: string | null }) => api.post<LogoAynaAlCevabi>(
      `/logo/ayna/${tur}/${String(g.a.logoKayitNo)}/al`, { onay: g.onay }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (r) => {
      onayYaz(null);
      alinacakYaz(null);
      bildir('tamam', `CORE ${t.belge} açıldı: ${r.coreNo}.`);
    },
    onError: (h, g) => {
      const aday = olasiEslesme(h);
      alinacakYaz(null);
      if (aday !== null && g.onay === null) { onayYaz({ a: g.a, aday }); return; }
      onayYaz(null);
      bildir('hata', hataIletisi(h, 'CORE\'a alınamadı'));
    },
    // Ret de satırın nedenini değiştirir (sunucu yazıları bırakır): her sonuçta liste ve sayılar tazelenir.
    onSettled: () => Promise.all([
      istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur] }),
      istemci.invalidateQueries({ queryKey: tur.startsWith('satin-alma') ? ['satin-alma'] : ['siparisler'] }),
    ]),
  });
  // 4540 (1): kalemleri okunmamış geçmiş fişler (turda içerik okunmaz) görünen sayfa için bir kez Logo'dan okunur; sonra liste tazelenir.
  const icerikIstenen = useRef(new Set<number>());
  const icerikOku = useMutation({
    mutationFn: (nolar: number[]) => api.post<LogoAynaIcerikCevabi>(`/logo/ayna/${tur}/icerik-oku`, { logoKayitNolari: nolar }),
    onSettled: () => istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur, 'liste'] }),
  });
  const { mutate: icerikOkuYap } = icerikOku;
  const okunacak = (liste.data?.satirlar ?? []).filter((a) => a.gecmis && a.icerikVar === false && !icerikIstenen.current.has(a.logoKayitNo))
    .map((a) => a.logoKayitNo);
  const okunacakAnahtari = okunacak.join(',');
  useEffect(() => {
    if (okunacakAnahtari === '') return;
    const nolar = okunacakAnahtari.split(',').map(Number);
    for (const n of nolar) icerikIstenen.current.add(n);
    icerikOkuYap(nolar);
  }, [okunacakAnahtari, icerikOkuYap]);
  // Kalemde CORE'a al ya da Eşleştir bitince satırın kalem eksikleri yeniden hesaplanır (Logo'ya gidilmez).
  const kalemDegisti = (a: Belge) => { icerikOkuYap([a.logoKayitNo]); };
  const talepte = t.firma === null;
  const firmaTuru = t.firma === 'Müşteri' ? 'musteri' as const : 'tedarikci' as const;
  const firmaDegisti = () => istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur] });
  const sutunlar: Sutun<Satir>[] = [
    // 4552: tarih numaranın altında (1280'de sütunlar sığsın).
    {
      anahtar: 'no', baslik: talepte ? 'Logo no ve talep tarihi' : 'Logo no ve tarih', kirilmaz: true, mono: true, sabit: 'sol', csv: (a) => `${a.logoNo} ${a.tarih}`,
      hucre: (a) => <span className="tc-ayna-govde"><AynaNo a={a} /><small>{tarihMetni(a.tarih)}</small></span>,
    },
    ...(t.firma === null ? [
      { anahtar: 'eden', baslik: 'Talep eden', kes: true, hucre: (a: Satir) => a.talepEden ?? null },
      { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, mono: true, bossaGizle: true, hucre: (a: Satir) => a.projeKodu ?? null },
    ] : [
      {
        // 4552: Logo'daki ad ve cari kodu; CORE'da karşılığı yoksa yanında CORE'a al ve Eşleştir.
        anahtar: 'firma', baslik: t.firma, csv: (a: Satir) => a.firmaAdi ?? a.cariKodu ?? '',
        hucre: (a: Satir) => <Yutucu><AynaFirma a={a} tur={firmaTuru} bitti={() => { void firmaDegisti(); }} /></Yutucu>,
      },
      { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag' as const, kirilmaz: true, hucre: (a: Satir) => <AynaTutar a={a} /> },
    ]),
    {
      anahtar: 'kalem', baslik: 'Kalemler', kirilmaz: true, csv: (a) => kalemOzeti(a),
      hucre: (a) => <AynaKalemSayisi a={a} okunuyor={icerikOku.isPending} />,
    },
    // Firma eksiği firma hücresinde rozet ve düğmelerle görünür; Neden sütunu onu tekrar etmez (yan pencere hepsini yazar).
    {
      anahtar: 'eksik', baslik: 'Neden', kes: true, csv: (a) => a.nedenler.join('; '),
      hucre: (a) => {
        const n = firmaEksigiHaric(a);
        return n.length === 0 ? null : <AynaEksik a={{ ...a, nedenler: n }} />;
      },
    },
    {
      anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false,
      hucre: (a) => (alabilir && a.gecmis ? (
        <Dugme simge="download" yukleniyor={al.isPending && al.variables.a.logoKayitNo === a.logoKayitNo} disabled={al.isPending}
          onClick={(o) => { o.stopPropagation(); alinacakYaz(a); }}>{`${t.belgeyi} CORE'a al`}</Dugme>
      ) : null),
    },
  ];
  // 4552: satırın açma okuyla altında kalem tablosu; kartı CORE'da olmayan kalemde CORE'a al ve Eşleştir orada.
  const ayrinti = (a: Satir): ReactNode => (a.satirlar.length === 0 ? null
    : <Yutucu><AynaKalemTablosu a={a} kalemDegisti={() => { kalemDegisti(a); }} /></Yutucu>);
  const veri = liste.data;
  // Yan pencere listenin taze satırını gösterir: kalem alınınca ya da eşlenince eksik orada da düşer.
  const secili = seciliKayit === null ? null : (veri?.satirlar.find((a) => a.logoKayitNo === seciliKayit.logoKayitNo) ?? seciliKayit);
  return (
    <>
      <p className="tc-ayna-not">{`Logo'dan gelen ama CORE'a alınamayan ${t.cogul}ler; sayılara ve toplama girmez. Eksik giderilince sonraki turda (ya da Yenile ile) kendiliğinden alınır. Senkrondan önceki fişler yalnız "CORE'a al" ile alınır.`}</p>
      {liste.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Logo satırları alınamadı')} yenile={() => { void liste.refetch(); }} />
        : (
          <Tablo
            kip="kayit"
            etiket={`Logo'dan gelen, CORE'a alınamayan ${t.cogul}ler`}
            sutunlar={sutunlar}
            satirlar={veri?.satirlar ?? []}
            satirAnahtari={(a) => a.logoKayitNo}
            ayrinti={ayrinti}
            satirSec={seciliYaz}
            mesgul={liste.isPending}
            bosMesaj={liste.isPending ? 'Yükleniyor' : `Logo'da eksikli ${t.belge} yok.`}
            {...(veri !== undefined && veri.toplam > veri.sayfaBoyu
              ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
          />
        )}
      <Pencere acik={secili !== null} kapat={() => seciliYaz(null)} baslik={secili === null ? 'Logo' : `Logo · ${secili.logoNo}`} tur="yan">
        {secili !== null && <AynaAyrintisi tur={tur} a={secili} kalemDegisti={() => kalemDegisti(secili)} />}
      </Pencere>
      {/* Engelleyen kalem eksiği varken açma düğmesi kapalıdır; sunucu da almaz (aynı kural). */}
      <Pencere
        acik={alinacak !== null}
        kapat={() => alinacakYaz(null)}
        baslik={`CORE'a al: Logo ${alinacak?.logoNo ?? ''}`}
        alt={(
          <>
            <Dugme onClick={() => alinacakYaz(null)} disabled={al.isPending} data-ilk-odak>Vazgeç</Dugme>
            <Dugme tur="birincil" yukleniyor={al.isPending} disabled={alinacak === null || engelliKalemler(alinacak) > 0}
              onClick={() => { if (alinacak !== null) al.mutate({ a: alinacak, onay: null }); }}>
              {`${t.belge.charAt(0).toLocaleUpperCase('tr')}${t.belge.slice(1)} aç`}
            </Dugme>
          </>
        )}
      >
        {alinacak !== null && <AlmaOzeti tur={tur} a={alinacak} />}
      </Pencere>
      <OnayPenceresi
        acik={onay !== null}
        baslik="CORE'a al"
        onayMetni="Yine de al"
        yukleniyor={al.isPending}
        vazgec={() => onayYaz(null)}
        onayla={() => { if (onay !== null) al.mutate({ a: onay.a, onay: onay.aday }); }}
      >
        <p>{`Logo ${onay?.a.logoNo ?? ''}: CORE'da aynı ${t.firma === null ? '' : `${t.firma.toLocaleLowerCase('tr')} için `}${onay?.aday ?? ''} kaydında aynı kart ve miktar var.`}</p>
        <p>{`Bu Logo fişi o kayıt değilse yeni ${t.belge} olarak alın; aynıysa vazgeçin (çift sayılır).`}</p>
      </OnayPenceresi>
    </>
  );
}

const engelliKalemler = (a: Belge): number => a.satirlar.filter((s) => s.eksik !== null && !DURDURMAYAN_EKSIK.has(s.eksik)).length;

// 4540 (4): alma onayının içi: açılacak kayıt, Logo künyesi ve kalemler; eksikli kalem ayrıca yazılır.
function AlmaOzeti({ tur, a }: { tur: LogoOtomatikAlmaTuru; a: Belge }) {
  const t = AYNA_TURU[tur];
  const kartsiz = engelliKalemler(a);
  return (
    <>
      <p>{`CORE'da ${tur === 'satin-alma-talebi' ? 'taslak ' : ''}${t.belge} açılır. Logo'daki fişe yazılmaz; aynı fiş bir daha alınmaz.`}</p>
      <dl className="tc-ayna-kunye tc-ayna-alma-kunye">
        <div><dt>Logo no</dt><dd>{a.logoNo}</dd></div>
        <div><dt>Tarih</dt><dd>{tarihMetni(a.tarih)}</dd></div>
        {t.firma !== null && <div><dt>{t.firma}</dt><dd>{a.firmaAdi ?? a.cariKodu ?? '—'}</dd></div>}
        <div><dt>Kalem</dt><dd>{String(a.satirlar.length)}</dd></div>
      </dl>
      {a.satirlar.length > 0 && (
        <ul className="tc-ayna-alma-kalemleri">
          {a.satirlar.map((s, i) => (
            <li key={`${s.kod ?? ''}-${String(i)}`}>
              <span>{s.kod ?? '—'}</span> {s.ad ?? ''}{s.miktar === null ? '' : ` · ${s.miktar}${s.birim === null ? '' : ` ${s.birim}`}`}
              {s.eksik !== null && <> <Rozet ton={DURDURMAYAN_EKSIK.has(s.eksik) ? 'bilgi' : 'uyari'}>{DURDURMAYAN_EKSIK.has(s.eksik) ? `${s.eksik}, alınmaz` : s.eksik}</Rozet></>}
            </li>
          ))}
        </ul>
      )}
      {kartsiz > 0 && <p role="alert">{`${String(kartsiz)} kalemde eksik var; eksik giderilmeden alınmaz. Kartı olmayan kalemi önce yan pencerede CORE'a alın ya da eşleştirin.`}</p>}
    </>
  );
}

const firmaEksigiHaric = (a: Belge): string[] => (a.coreFirma !== null || a.cariKodu === null ? a.nedenler
  : a.nedenler.filter((n) => !n.includes(`CORE'da yok (Logo cari ${a.cariKodu ?? ''})`)));

// Satır içi eylemler ve açtıkları pencereler (React'te portal tıklaması da satıra kabarır) satır seçimini (yan pencere) tetiklemesin.
function Yutucu({ children }: { children: ReactNode }) {
  return <span className="tc-ayna-eylem" onClick={(o) => { o.stopPropagation(); }}>{children}</span>;
}

// Sekmedeki sayı: senkron açıkken alınamayanların toplamı; kapalıyken ya da yetki yokken sekme gösterilmez (null).
export function logoEksikSayisi(d: { durum: string; alinamayanSayisi?: number | undefined; alinamayanlar: readonly unknown[] } | undefined): number | null {
  if (d === undefined || d.durum === 'kapali') return null;
  return d.alinamayanSayisi ?? d.alinamayanlar.length;
}
