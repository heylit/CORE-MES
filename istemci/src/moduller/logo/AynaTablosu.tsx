import { useEffect, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LogoAynaAlCevabi, LogoAynaIcerikCevabi, LogoAynaListesiCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { DurumKutusu, Dugme, OnayPenceresi, Pencere, Rozet, Tablo, tabloCsvSatirlari, useBildirim, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AYNA_DURUMU, AYNA_TURU, AynaAyrintisi, AynaCoreFirma, AynaEksik, AynaKalemSayisi, AynaKalemTablosu, AynaMalzeme, AynaTutar, DURDURMAYAN_EKSIK, aynaParaMetni, kalemOzeti, malzemelerMetni } from './AynaSatiri.tsx';
import { alinanMetni } from './LogoKarari.tsx';
import { TopluAlmaPenceresi, TopluMalzemePenceresi, olasiEslesme } from './TopluAlma.tsx';

type Belge = LogoAynaListesiCevabi['satirlar'][number];
type Satir = Belge;
const durumMetni = (a: Satir): string => [AYNA_DURUMU[a.durum].metin, a.gecmis ? 'Senkron öncesi' : null].filter(Boolean).join(', ');
const SIRA_DEGERLERI = {
  tarih: (a: Satir) => a.tarih, kalem: (a: Satir) => a.satirlar.length, tutar: (a: Satir) => (a.net === null ? null : Number(a.net)),
};
// Sunucunun varsayılan sayfa boyu (paylasilan LOGO_AYNA_SAYFA_BOYU); istemci zod taşıyan sözleşmeden değer almaz.
const SAYFA_BOYU = 25;

// 4605: arama ve küme süzgeci sunucuda bütün listeye uygulanır (sayfa boyu kadar fiş gelir); CSV sayfaları sırayla toplar.
const aynaListesiAnahtari = (tur: LogoOtomatikAlmaTuru, sayfa: number, ara: string, kume: string) =>
  ['logo', 'ayna', tur, 'liste', sayfa, ara, kume] as const;
const aynaListesiYolu = (tur: LogoOtomatikAlmaTuru, sayfa: number, ara: string, kume: string, sayfaBoyu = SAYFA_BOYU): string => {
  const q = new URLSearchParams({ tur, sayfa: String(sayfa), sayfaBoyu: String(sayfaBoyu) });
  if (ara !== '') q.set('ara', ara);
  if (kume !== '') q.set('kume', kume);
  return `/logo/ayna/liste?${q.toString()}`;
};
// Sunucunun en büyük sayfa boyu 100; CSV en çok 50 sayfa (5000 fiş) toplar.
const CSV_SAYFA_BOYU = 100;
const CSV_SAYFA_SINIRI = 50;
const IZGARA = (tur: LogoOtomatikAlmaTuru) => `logo-eksik-${tur}`;
// Küme sayısını sunucu verir; burada başlıklar. Firma kümesi carisi olan belgelerde (talepte cari yok).
const KUMELER: readonly { deger: string; baslik: string; firmali?: true }[] = [
  { deger: '', baslik: 'Hepsi' }, { deger: 'firma', baslik: 'Firma eksik', firmali: true }, { deger: 'kalem', baslik: 'Kalem eksik' },
  { deger: 'bekliyor', baslik: 'Çift sayım şüphesi' }, { deger: 'hata', baslik: 'Okunamadı' }, { deger: 'gecmis', baslik: 'Senkron öncesi' },
];
const ARAMA_ARALIGI_MS = 300;
function useGecikmeli(deger: string, ms: number): string {
  const [g, gYaz] = useState(deger);
  useEffect(() => {
    const t = setTimeout(() => { gYaz(deger); }, ms);
    return () => { clearTimeout(t); };
  }, [deger, ms]);
  return g;
}

// 4515: Logo'dan gelip CORE'a alınamayan fişler listenin "Logo'da eksik" sekmesinde salt okunur satırlardır; sayfalı uçtan okunur, sayı
// kartlarına ve toplama girmez. Satıra basınca neden ve Logo kalemleri yan pencerede açılır. Senkron açılmadan önceki tarihli fiş (geçmiş)
// kendiliğinden alınmaz; alabilen kişi "CORE'a al" ile alır (sunucu aynı kuralı ve çift sayım korumasını uygular).
// 4605: tam ortak tablo: her bilgi ayrı sütun (Logo no, tarih, cari kodu ve adı, CORE firması...), arama, küme çipleri, sayaç ve CSV bütün
// listede (sunucu); sütun süzgeci ve sıralama açık sayfadadır, birden çok sayfa varken ekranda söylenir.
// 4763: `sabitKume` verilirse tablo yalnız o kümeyi gösterir, küme çipleri çizilmez (siparişlerde eksikliler asıl listededir, burada
// yalnız senkron öncesi durur).
export function LogoAynaTablosu({ tur, alabilir = false, sabitKume }: { tur: LogoOtomatikAlmaTuru; alabilir?: boolean; sabitKume?: 'gecmis' }) {
  const [sayfa, sayfaYaz] = useState(1);
  const [ara, araYaz] = useState('');
  const [secilenKume, kumeYaz] = useState('');
  const kume = sabitKume ?? secilenKume;
  const araGecikmeli = useGecikmeli(ara.trim(), ARAMA_ARALIGI_MS);
  const araDegistir = (d: string) => { sayfaYaz(1); araYaz(d); };
  const [csvYukleniyor, csvYukleniyorYaz] = useState(false);
  const [seciliKayit, seciliYaz] = useState<Belge | null>(null);
  const [onay, onayYaz] = useState<{ a: Belge; aday: string } | null>(null);
  // 4540 (4): "CORE'a al" önce ne açılacağını gösterir; kişi onaylamadan kayıt açılmaz.
  const [alinacak, alinacakYaz] = useState<Belge | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({
    queryKey: aynaListesiAnahtari(tur, sayfa, araGecikmeli, kume),
    queryFn: () => api.get<LogoAynaListesiCevabi>(aynaListesiYolu(tur, sayfa, araGecikmeli, kume)),
    // Arama ve çip değişirken tablo boşalıp titremesin: yeni cevap gelene kadar önceki satırlar kalır.
    placeholderData: keepPreviousData,
  });
  const t = AYNA_TURU[tur];
  const tazele = () => Promise.all([
    istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur] }),
    istemci.invalidateQueries({ queryKey: tur.startsWith('satin-alma') ? ['satin-alma'] : ['siparisler'] }),
  ]);
  const al = useMutation({
    mutationFn: (g: { a: Belge; onay: string | null }) => api.post<LogoAynaAlCevabi>(
      `/logo/ayna/${tur}/${String(g.a.logoKayitNo)}/al`, { onay: g.onay }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (r) => {
      onayYaz(null);
      alinacakYaz(null);
      bildir('tamam', alinanMetni(tur, r));
    },
    onError: (h, g) => {
      const aday = olasiEslesme(h);
      alinacakYaz(null);
      if (aday !== null && g.onay === null) { onayYaz({ a: g.a, aday }); return; }
      onayYaz(null);
      bildir('hata', hataIletisi(h, 'CORE\'a alınamadı'));
    },
    // Ret de satırın nedenini değiştirir (sunucu yazıları bırakır): her sonuçta liste ve sayılar tazelenir.
    onSettled: () => tazele(),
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
  // 4763: siparişte eksiği olan fiş de alınır; eksiği giderilince aynı numarayla sipariş olur.
  const eksikliAlinir = tur === 'satis-siparisi' || tur === 'satin-alma-siparisi';
  const malzemeYazar = useYetki().var('malzemeler.yaz');
  const [toplu, topluYaz] = useState<{ is: 'al' | 'malzeme'; secili: readonly Belge[] } | null>(null);
  const topluEylemler: TopluEylem<Satir>[] = eksikliAlinir && sabitKume === 'gecmis' ? [
    ...(alabilir ? [{ anahtar: 'al', baslik: 'CORE\'a al', simge: 'download' as const, ton: 'birincil' as const, yap: (l: readonly Satir[]) => { topluYaz({ is: 'al', secili: l }); } }] : []),
    ...(malzemeYazar ? [{ anahtar: 'malzeme', baslik: 'Malzemeleri ekle', simge: 'box' as const, yap: (l: readonly Satir[]) => { topluYaz({ is: 'malzeme', secili: l }); } }] : []),
  ] : [];
  const firmaDegisti = () => istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur] });
  const firmaBasligi = t.firma ?? '';
  // 4605 d2: malzeme kod ve adı ayrı sütunda, Neden'den önce (1280'de ilk ekranda); CSV bütün kalemler, sütun süzgeci CSV metninde arar.
  const malzemeSutunu: Sutun<Satir> = {
    anahtar: 'malzeme', baslik: 'Malzeme', bossaGizle: true, csv: (a) => malzemelerMetni(a),
    hucre: (a) => <AynaMalzeme a={a} />,
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'Logo no', kirilmaz: true, mono: true, sabit: 'sol', hucre: (a) => a.logoNo },
    { anahtar: 'tarih', baslik: talepte ? 'Talep tarihi' : 'Logo tarihi', kirilmaz: true, kartta: true, csv: (a) => a.tarih, hucre: (a) => tarihMetni(a.tarih) },
    ...(talepte ? [
      { anahtar: 'eden', baslik: 'Talep eden', kes: true, kartta: true, hucre: (a: Satir) => a.talepEden ?? null },
    // 4605: Neden önde (neyin eksik olduğu ilk ekranda okunur); firma eksiği de burada yazılır (CORE firması sütunu sağda kalır).
    malzemeSutunu,
    {
      anahtar: 'eksik', baslik: 'Neden', kartta: true, csv: (a: Satir) => a.nedenler.join('; '),
      hucre: (a: Satir) => (a.nedenler.length === 0 ? null : <AynaEksik a={a} />),
    },
    ] : [
      { anahtar: 'cariKodu', baslik: `${firmaBasligi} kodu`, kirilmaz: true, mono: true, hucre: (a: Satir) => a.cariKodu },
      { anahtar: 'cariAdi', baslik: `${firmaBasligi} adı`, kes: true, kartta: true, hucre: (a: Satir) => a.firmaAdi },
    // 4605: Neden önde (neyin eksik olduğu ilk ekranda okunur); firma eksiği de burada yazılır (CORE firması sütunu sağda kalır).
    malzemeSutunu,
    {
      anahtar: 'eksik', baslik: 'Neden', kartta: true, csv: (a: Satir) => a.nedenler.join('; '),
      hucre: (a: Satir) => (a.nedenler.length === 0 ? null : <AynaEksik a={a} />),
    },
      {
        // 4552: CORE'daki karşılık; yoksa "CORE'da yok" (CORE'a al ve Eşleştir İşlem sütununda).
        anahtar: 'coreFirma', baslik: 'CORE firması', kes: true, kartta: true, csv: (a: Satir) => a.coreFirma?.ad ?? '', suzgecMetni: (a: Satir) => a.coreFirma?.ad ?? 'CORE\'da yok',
        hucre: (a: Satir) => <AynaCoreFirma a={a} />,
      },
    ]),
    { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, mono: true, bossaGizle: true, hucre: (a: Satir) => a.projeKodu ?? null },
    ...(talepte ? [] : [
      {
        anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag' as const, kirilmaz: true, bossaGizle: true,
        csv: (a: Satir) => (a.net === null ? '' : aynaParaMetni(a.net, a.paraBirimi)), hucre: (a: Satir) => (a.net === null ? null : <AynaTutar a={a} />),
      },
    ]),
    {
      anahtar: 'kalem', baslik: 'Kalemler', kirilmaz: true, csv: (a) => kalemOzeti(a),
      hucre: (a) => <AynaKalemSayisi a={a} okunuyor={icerikOku.isPending} />,
    },
    {
      // Olağan durum (salt okunur, senkron sonrası) yazılmaz; yalnız ayrık durum rozetlenir, hiçbiri yoksa sütun gizlenir. CSV hepsini yazar.
      anahtar: 'durum', baslik: 'Durum', kirilmaz: true, bossaGizle: true, csv: (a) => durumMetni(a), suzgecMetni: (a) => durumMetni(a),
      hucre: (a) => (a.durum === 'salt' && !a.gecmis ? null : (
        <span className="tc-ayna-rozet">
          {a.durum !== 'salt' && <Rozet ton={AYNA_DURUMU[a.durum].ton}>{AYNA_DURUMU[a.durum].metin}</Rozet>}
          {a.gecmis && <Rozet ton="bilgi" gorunum="cizgi">Senkron öncesi</Rozet>}
        </span>
      )),
    },
    {
      anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, bossaGizle: true,
      // 4605: tek kısa düğme (sütun dar kalsın, öbür sütunlar 1280'de görünsün). Firma eksikse "Firma" yan pencereyi açar (Firmayı CORE'a al,
      // Eşleştir orada); değilse geçmiş fişi alabilene "CORE'a al".
      hucre: (a) => {
        const alinir = alabilir && a.gecmis;
        if (!talepte && a.coreFirma === null && a.cariKodu !== null && !(alinir && eksikliAlinir)) {
          return <Dugme simge="wrench" aria-label={`${firmaBasligi} ${a.cariKodu}: CORE'a al ya da eşleştir`} onClick={(o) => { o.stopPropagation(); seciliYaz(a); }}>Firma</Dugme>;
        }
        return alinir ? (
          <Dugme simge="download" aria-label={`${t.belgeyi} CORE'a al`} yukleniyor={al.isPending && al.variables.a.logoKayitNo === a.logoKayitNo} disabled={al.isPending}
            onClick={(o) => { o.stopPropagation(); alinacakYaz(a); }}>CORE'a al</Dugme>
        ) : null;
      },
    },
  ];
  // 4552: satırın açma okuyla altında kalem tablosu; kartı CORE'da olmayan kalemde CORE'a al ve Eşleştir orada.
  const ayrinti = (a: Satir): ReactNode => (a.satirlar.length === 0 ? null
    : <Yutucu><AynaKalemTablosu a={a} kalemDegisti={() => { kalemDegisti(a); }} /></Yutucu>);
  const veri = liste.data;
  const izgara = useIzgaraListesi({ anahtar: IZGARA(tur), sutunlar, satirlar: veri?.satirlar ?? [], siraDegeri: SIRA_DEGERLERI, degerListesi: true });
  const taban = veri?.toplam ?? 0;
  const cokSayfa = veri !== undefined && veri.toplam > veri.sayfaBoyu;
  const suzuluyor = izgara.suzuluyor || ara.trim() !== '' || secilenKume !== '';
  const hepsiniTemizle = () => { izgara.suzgeciTemizle(); araDegistir(''); kumeYaz(''); };
  const cipler = sabitKume === undefined && (
    <div className="tc-tablo-cipler" role="group" aria-label="Nedene göre süz">
      {KUMELER.filter((c) => !(talepte && c.firmali === true)).map((c) => {
        const n = veri?.kumeler?.find((k) => k.deger === c.deger)?.sayi ?? 0;
        return (c.deger === '' || n > 0 || kume === c.deger) && (
          <Dugme key={c.deger} aria-pressed={kume === c.deger} onClick={() => { kumeYaz(c.deger); sayfaYaz(1); }}>{`${c.baslik} ${String(n)}`}</Dugme>
        );
      })}
    </div>
  );
  // CSV bütün süzülmüş listedir (arama ve çip); sayfalar sunucudan sırayla toplanır, sütun süzgeci uygulanmaz.
  const csvAl = async () => {
    csvYukleniyorYaz(true);
    try {
      const hepsi: Satir[] = [];
      for (let s = 1; s <= CSV_SAYFA_SINIRI; s += 1) {
        const c = await api.get<LogoAynaListesiCevabi>(aynaListesiYolu(tur, s, araGecikmeli, kume, CSV_SAYFA_BOYU));
        hepsi.push(...c.satirlar);
        if (c.satirlar.length === 0 || hepsi.length >= c.toplam) break;
      }
      const { basliklar, satirlar } = tabloCsvSatirlari(sutunlar, hepsi);
      csvIndir(`logo-eksik-${tur}`, basliklar, satirlar);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'CSV alınamadı'));
    } finally {
      csvYukleniyorYaz(false);
    }
  };
  // Yan pencere listenin taze satırını gösterir: kalem alınınca ya da eşlenince eksik orada da düşer.
  const secili = seciliKayit === null ? null : (veri?.satirlar.find((a) => a.logoKayitNo === seciliKayit.logoKayitNo) ?? seciliKayit);
  const sayac = `${t.cogul.charAt(0).toLocaleUpperCase('tr')}${t.cogul.slice(1)}`;
  return (
    <>
      <p className="tc-ayna-not">{sabitKume === 'gecmis'
        ? `Logo senkronu açılmadan önceki tarihli ${t.cogul}ler; kendiliğinden alınmaz, sayılara ve toplama girmez. İstediğinizi "CORE'a al" ile alın.`
        : `Logo'dan gelen ama CORE'a alınamayan ${t.cogul}ler; sayılara ve toplama girmez. Eksik giderilince sonraki turda (ya da Yenile ile) kendiliğinden alınır. Senkrondan önceki fişler yalnız "CORE'a al" ile alınır.`}</p>
      {liste.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Logo satırları alınamadı')} yenile={() => { void liste.refetch(); }} />
        : (
          // tc-ayna-liste: orta ekranda (768-1023) tarih, cari kodu ve CORE firması gizlenir ki Neden ve İşlem kaydırmadan görünsün
          // (ortak tabloda sağa sabit sütun bu genişlikte satırla akar); hepsi yan pencerede ve CSV'de.
          <div className="tc-ayna-liste">
          <Tablo
            kip="kayit"
            etiket={sabitKume === 'gecmis' ? `Senkron öncesi Logo ${t.cogul}leri` : `Logo'dan gelen, CORE'a alınamayan ${t.cogul}ler`}
            sutunlar={sutunlar}
            satirlar={izgara.satirlar}
            satirAnahtari={(a) => a.logoKayitNo}
            ayrinti={ayrinti}
            satirSec={seciliYaz}
            {...(topluEylemler.length > 0 ? { toplu: { eylemler: topluEylemler, buyukSecim: true } } : {})}
            mesgul={liste.isFetching}
            bosMesaj={liste.isPending ? 'Yükleniyor' : suzuluyor ? `Süzgeçle eşleşen ${t.belge} yok` : sabitKume === 'gecmis' ? `Senkron öncesi ${t.belge} yok.` : `Logo'da eksikli ${t.belge} yok.`}
            bosEylem={suzuluyor ? <Dugme simge="x" onClick={hepsiniTemizle}>Süzgeci temizle</Dugme> : undefined}
            siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
            arac={{
              sol: (
                <>
                  {cipler}
                  <span className="tc-emir-sayac" role="status">{izgara.suzuluyor ? `${String(izgara.satirlar.length)} / ${String(taban)} ${t.cogul}` : `${String(taban)} ${t.cogul}`}</span>
                  {cokSayfa && <span className="tc-ayna-not">Sütun süzgeci ve sıralama yalnız bu sayfada; arama ve çipler bütün listede.</span>}
                </>
              ),
              sag: <Dugme simge="download" yukleniyor={csvYukleniyor} disabled={csvYukleniyor || taban === 0} onClick={() => { void csvAl(); }}>CSV</Dugme>,
              gorunum: izgara.gorunum,
              arama: {
                deger: ara, degistir: araDegistir, etiket: `${sayac} içinde ara`,
                yerTutucu: talepte ? 'Logo no, talep eden, proje, malzeme' : `Logo no, ${firmaBasligi.toLocaleLowerCase('tr')} kodu ya da adı, malzeme`,
              },
            }}
            {...(veri !== undefined && cokSayfa
              ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
          />
          </div>
        )}
      <Pencere acik={secili !== null} kapat={() => seciliYaz(null)} baslik={secili === null ? 'Logo' : `Logo · ${secili.logoNo}`} tur="yan">
        {secili !== null && <AynaAyrintisi tur={tur} a={secili} kalemDegisti={() => kalemDegisti(secili)} firmaDegisti={() => { void firmaDegisti(); }} />}
      </Pencere>
      {/* Siparişte eksik belge de alınır (4763); teklif ve talepte engelleyen kalem eksiği varken açma düğmesi kapalıdır, sunucu da almaz. */}
      <Pencere
        acik={alinacak !== null}
        kapat={() => alinacakYaz(null)}
        baslik={`CORE'a al: Logo ${alinacak?.logoNo ?? ''}`}
        alt={(
          <>
            <Dugme onClick={() => alinacakYaz(null)} disabled={al.isPending} data-ilk-odak>Vazgeç</Dugme>
            <Dugme tur="birincil" yukleniyor={al.isPending} disabled={alinacak === null || (!eksikliAlinir && engelliKalemler(alinacak) > 0)}
              onClick={() => { if (alinacak !== null) al.mutate({ a: alinacak, onay: null }); }}>
              {`${t.belge.charAt(0).toLocaleUpperCase('tr')}${t.belge.slice(1)} aç`}
            </Dugme>
          </>
        )}
      >
        {alinacak !== null && <AlmaOzeti tur={tur} a={alinacak} eksikliAlinir={eksikliAlinir} />}
      </Pencere>
      {toplu?.is === 'al' && <TopluAlmaPenceresi tur={tur} secili={toplu.secili} kapat={() => { topluYaz(null); }} bitti={() => { void tazele(); }} />}
      {toplu?.is === 'malzeme' && (
        <TopluMalzemePenceresi tur={tur} secili={toplu.secili} kapat={() => { topluYaz(null); }}
          bitti={() => { icerikOkuYap(toplu.secili.map((a) => a.logoKayitNo)); }} />
      )}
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
function AlmaOzeti({ tur, a, eksikliAlinir }: { tur: LogoOtomatikAlmaTuru; a: Belge; eksikliAlinir: boolean }) {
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
      {eksikliAlinir && (kartsiz > 0 || a.coreFirma === null) && <p role="alert">{`${[a.coreFirma === null ? 'Firma CORE\'da yok' : null, kartsiz > 0 ? `${String(kartsiz)} kalemde eksik var` : null].filter(Boolean).join(', ')}. Belge yine de alınır; eksiği giderilince tamamlanır.`}</p>}
      {!eksikliAlinir && kartsiz > 0 && <p role="alert">{`${String(kartsiz)} kalemde eksik var; eksik giderilmeden alınmaz. Kartı olmayan kalemi önce yan pencerede CORE'a alın ya da eşleştirin.`}</p>}
    </>
  );
}

// Satır içi eylemler ve açtıkları pencereler (React'te portal tıklaması da satıra kabarır) satır seçimini (yan pencere) tetiklemesin.
function Yutucu({ children }: { children: ReactNode }) {
  return <span className="tc-ayna-eylem" onClick={(o) => { o.stopPropagation(); }}>{children}</span>;
}

// Sekmedeki sayı: senkron açıkken alınamayanların toplamı; kapalıyken ya da yetki yokken sekme gösterilmez (null).
export function logoEksikSayisi(d: { durum: string; alinamayanSayisi?: number | undefined; alinamayanlar: readonly unknown[] } | undefined): number | null {
  if (d === undefined || d.durum === 'kapali') return null;
  return d.alinamayanSayisi ?? d.alinamayanlar.length;
}
