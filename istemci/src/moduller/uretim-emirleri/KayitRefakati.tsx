import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { bekleyenHataliMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiCsvCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Rozet, Tablo, Yenile, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { TARIHLER_TUTMUYOR, kisaAnMetni, saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { bitenUrun, gunAdliMetni } from './gorunum.ts';
import { useGenisKap } from './genis-kap.ts';
import { gunHatasi, kayitCipleri, kayitSorgusu } from './kayit-filtresi.ts';
import { asamaSayilari } from './KayitFiltresi.tsx';
import { gunluSure, kayitAsamalari, operasyonSureleri, topla, type KayitAsamasi, type OperasyonSuresi } from './kayit-refakat.ts';
import type { KayitAraclari } from './UretimAkisi.tsx';
import { BASTAN_BITISE, SONUC, girenMetni, yerYazisi } from './uretim-akisi-metin.ts';
import './kayit-refakat.css';

// 5425: emrin bütün kayıtları baştan sona, operasyon başına bir satır; hareketler satır açılınca. Satırlar Kayıtlar tablosuyla aynı uçtan ve
// hepsi birden gelir (yarım liste gösterilmez), süreler Akış Süresi'nin cevabından.
// 5658: arama ve Filtre öteki iki görünümle aynıdır ve aynı uçta süzülür: uyan hareketi olmayan operasyon listeden düşer, kalanlar uyan hareketleriyle
// açılır. Operasyonun süresi ve adedi süzgeçle değişmez, bütün kayıtlardandır.

const YOK = '—';
const ARAMA_BEKLEME_MS = 300;
// Ayrı süre ve adet sütunları bu genişlikten sonra yana kaymadan sığar; darda aynı değerler alt alta yazılır.
const GENIS_KAP = 1000;
export const COK_BUYUK = 'Bu emrin kayıtları tek seferde okunamayacak kadar çok. Tablo görünümünde sayfa sayfa bakın.';

type Ton = 'run' | 'stop' | 'bekle' | 'fason' | 'yol' | 'stok';
// Duran işin süresi devam satırında yazar: durduran satır turuncu, devam ettiren yeşildir.
const DURDURAN: ReadonlySet<string> = new Set(['Duraklatıldı', 'Durduruldu', 'Emir bekletildi', 'Hazırlık durdu']);
const hareketTonu = (s: UretimAkisiSatiri): Ton =>
  (s.sonuc === 'reddedildi' || s.sonuc === 'eslenemedi' || (s.hurda ?? 0) > 0 ? 'stop' : s.sonuc === 'bekliyor' || DURDURAN.has(s.islem) ? 'bekle'
    : s.asama === 'uretim' || s.sureTuru === 'duraklama' || s.sureTuru === 'bekletme' ? 'run' : s.asama === 'fason' ? 'fason' : s.asama === 'stok' || s.asama === 'malzeme' ? 'yol' : 'stok');
const SURE_ADI = { calisma: 'Süre', ayar: 'Ayar', duraklama: 'Durdu', bekletme: 'Bekledi', katilim: 'Çalıştı' } as const;
export const gunu = (s: UretimAkisiSatiri): string => tesisGunu(Date.parse(s.zaman));

function Cip({ ad, children }: { ad: string; children: ReactNode }) {
  return <span className="tc-kr-cip">{ad} <b>{children}</b></span>;
}
// satirinMakinesi: çevresinde zaten yazan makine; aynıysa yinelenmez.
export function Hareket({ s, onceki, gunYaz, satirinMakinesi = null }: { s: UretimAkisiSatiri; onceki: UretimAkisiSatiri | null; gunYaz: boolean; satirinMakinesi?: string | null }) {
  const fark = onceki === null || s.saatsiz === true || onceki.saatsiz === true ? null : Math.floor((Date.parse(s.zaman) - Date.parse(onceki.zaman)) / 60_000);
  const yer = [yerYazisi(s.nereden), yerYazisi(s.nereye)].filter((y) => y !== null).join(' → ');
  const makine = s.makine?.ad ?? s.istasyon?.ad ?? null;
  // Geri alınan kaydın adedi ve süresi toplama girmez; durduğu üstü çizili yazıyla belli olur.
  const deger = (d: ReactNode) => (s.sonuc === 'geri_alindi' ? <s>{d}</s> : d);
  return (
    <li className="tc-kr-an" data-ton={hareketTonu(s)}>
      {gunYaz && <div className="tc-kr-gun">{gunAdliMetni(gunu(s))}</div>}
      <div className="tc-kr-an-satir">
        <span className="tc-kr-an-zaman mono">
          {s.saatsiz === true ? 'saat yok' : saatMetni(s.zaman)}{fark !== null && fark > 0 && <small title="Önceki hareketten sonra">+{gunluSure(fark)}</small>}
        </span>
        <div className="tc-kr-an-govde">
          <span className="tc-kr-an-ad"><i aria-hidden="true" />{deger(s.islem)}{s.sonuc !== 'yazildi' && <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet>}</span>
          <span className="tc-kr-cipler">
            {s.saglam !== null && <Cip ad="Sağlam">{deger(s.saglam)}</Cip>}
            {s.hurda !== null && <Cip ad="Hurda">{deger(s.hurda)}</Cip>}
            {s.cikan !== null && s.saglam === null && <Cip ad="Adet">{deger(s.cikan)}</Cip>}
            {s.sureDk !== null && <Cip ad={SURE_ADI[s.sureTuru ?? 'calisma']}>{deger(gunluSure(s.sureDk))}{s.sureTuru === 'calisma' && ` ${BASTAN_BITISE}`}</Cip>}
            {s.giren !== null && <Cip ad="Malzeme">{girenMetni(s)}</Cip>}
            {yer !== '' && <Cip ad="Yer">{yer}</Cip>}
            {makine !== null && makine !== satirinMakinesi && <Cip ad="Makine">{makine}</Cip>}
            {s.kart !== undefined && <Cip ad="Kart"><span className="mono">{s.kart.no}</span></Cip>}
            {s.ureten !== null && <Cip ad="Kişi">{s.ureten.ad}</Cip>}
            {s.bagliEmir !== undefined && <Cip ad="Emir"><Link to={`/uretim-emirleri/${String(s.bagliEmir.id)}?sekme=kayitlar`} className="mono tc-ua-baglanti">{s.bagliEmir.no}</Link></Cip>}
            {s.neden !== null && <Cip ad="Not">{s.neden}</Cip>}
          </span>
        </div>
      </div>
    </li>
  );
}
// uyan: süzgece uyan hareketler; aradaki süre yine gerçek bir önceki hareketten yazılır.
function Hareketler({ a, uyan }: { a: KayitAsamasi; uyan: ReadonlySet<string> | null }) {
  const gorunen = a.satirlar.map((s, i) => ({ s, onceki: a.satirlar[i - 1] ?? null })).filter(({ s }) => uyan === null || uyan.has(s.id));
  return (
    <ol className="tc-kr-anlar" aria-label={`${a.kod} hareketleri`}>
      {gorunen.map((x, i) => <Hareket key={x.s.id} {...x} gunYaz={i === 0 || gunu(gorunen[i - 1]!.s) !== gunu(x.s)} />)}
    </ol>
  );
}

// Alt alta kısa etiketli değerler: tablo yana kaymadan sığar. Hepsi boşsa null döner ki tablo hücreyi boş saysın.
type Yigin = readonly (readonly [string, ReactNode])[];
function yigin(satirlar: Yigin): ReactNode {
  const dolu = satirlar.filter(([, d]) => d !== null && d !== undefined);
  return dolu.length === 0 ? null : <span className="tc-kr-yigin">{dolu.map(([ad, d]) => <span key={ad}><small>{ad}</small> <span className="mono">{d}</span></span>)}</span>;
}
const olculen = (dk: number | null | undefined): string | null => (dk === undefined || dk === 0 ? null : gunluSure(dk));
const anYaz = (z: string | null): string | null => (z === null ? null : kisaAnMetni(z));
// Yan yana sığmayan yerde (genis değilse) Yer aşamanın altına iner, süre ve adetler tek hücrede alt alta yazılır: ikisinde de aynı değerler vardır.
function sutunlariKur(sureler: ReadonlyMap<number, OperasyonSuresi> | null, genis: boolean, uyanSayisi: (a: KayitAsamasi) => number): readonly Sutun<KayitAsamasi>[] {
  const suresi = (a: KayitAsamasi) => (a.isEmriId === null ? undefined : sureler?.get(a.isEmriId));
  const bekleme = (a: KayitAsamasi): ReactNode => olculen(suresi(a)?.beklemeDk) ?? (a.birlikte ? <span title="Önceki operasyon sürerken başladı">birlikte</span> : null);
  const kenar = (a: KayitAsamasi) => a.tur === 'bas' || a.tur === 'son';
  const hareket = (a: KayitAsamasi) => (uyanSayisi(a) === a.satirlar.length ? `${String(a.satirlar.length)} hareket` : `${String(uyanSayisi(a))} / ${String(a.satirlar.length)} hareket`);
  const asama: Sutun<KayitAsamasi> = {
    anahtar: 'asama', baslik: 'Aşama', sabit: 'sol', sirala: false, csv: (a) => `${a.kod} ${a.baslik}`,
    hucre: (a) => (
      <span className="tc-kr-asama">
        <span><span className="mono">{a.kod}</span> {a.baslik}</span>
        {!genis && a.yer !== null && <small>{a.yer}</small>}
        {a.satirlar.length > 0 && <small>{hareket(a)}</small>}
      </span>
    ),
  };
  if (!genis) {
    const yiginSutunu = (anahtar: string, baslik: string, satirlar: (a: KayitAsamasi) => Yigin): Sutun<KayitAsamasi> =>
      ({ anahtar, baslik, kartta: true, kartTamSatir: true, kirilmaz: true, sirala: false, csv: false, suzgecsiz: true, hucre: (a) => yigin(satirlar(a)) });
    return [
      asama,
      yiginSutunu('zaman', 'Ne zaman', (a) => (kenar(a) ? [['İlk', anYaz(a.bas)], ['Son', anYaz(a.bit)]] : [['Başladı', anYaz(a.bas)], ['Bitti', a.suruyor ? 'sürüyor' : anYaz(a.bit)]])),
      ...(sureler === null ? [] : [yiginSutunu('sure', 'Süre', (a) => {
        const o = suresi(a);
        return [['Bekledi', bekleme(a)], ['Ayar', olculen(o?.ayarDk)], ['Üretim', olculen(o?.uretimDk)], ['Duruş', olculen(o?.durusDk)], ['Firmada', olculen(o?.fasonDk)]];
      })]),
      yiginSutunu('adet', 'Adet', (a) => [['Sağlam', a.saglam], ['Sonradan', a.sonradan], ['Hurda', a.hurda], ['Bekleyen', a.bekleyen]]),
    ];
  }
  const zaman = (anahtar: 'bas' | 'bit', baslik: string): Sutun<KayitAsamasi> => {
    const yaz = (a: KayitAsamasi) => (anahtar === 'bit' && a.suruyor ? 'sürüyor' : anYaz(a[anahtar]));
    return { anahtar, baslik, mono: true, kirilmaz: true, csv: yaz, siraDegeri: (a) => (a[anahtar] === null ? null : Date.parse(a[anahtar])), hucre: yaz };
  };
  const sure = (anahtar: keyof OperasyonSuresi, baslik: string, ek: Partial<Sutun<KayitAsamasi>> = {}): Sutun<KayitAsamasi> => ({
    anahtar, baslik, hizala: 'sag', mono: true, kirilmaz: true, csv: (a) => suresi(a)?.[anahtar] ?? null, suzgecMetni: (a) => olculen(suresi(a)?.[anahtar]), hucre: (a) => olculen(suresi(a)?.[anahtar]), ...ek,
  });
  const adet = (anahtar: 'saglam' | 'sonradan' | 'hurda' | 'bekleyen', baslik: string, bossaGizle = false): Sutun<KayitAsamasi> =>
    ({ anahtar, baslik, hizala: 'sag', mono: true, kirilmaz: true, bossaGizle, csv: (a) => a[anahtar], hucre: (a) => a[anahtar] });
  return [
    asama, { anahtar: 'yer', baslik: 'Yer', csv: (a) => a.yer, hucre: (a) => (a.yer === null ? null : <span className="tc-kr-yer">{a.yer}</span>) }, zaman('bas', 'Başladı'), zaman('bit', 'Bitti'),
    ...(sureler === null ? [] : [
      sure('beklemeDk', 'Önünde bekledi', { hucre: bekleme }), sure('ayarDk', 'Ayar'), sure('uretimDk', 'Üretim'), sure('durusDk', 'Duruş'), sure('fasonDk', 'Firmada', { bossaGizle: true }),
    ]),
    adet('saglam', 'Sağlam'), adet('sonradan', 'Sonradan', true), adet('hurda', 'Hurda'), adet('bekleyen', 'Bekleyen', true),
  ];
}

// Kutular Akış Süresi'nin sayılarıdır (refakat kartı da onları yazar); yetki yoksa uç çağrılmaz, yalnız adet kalır.
function Kutular({ akis, adet }: { akis: EmirAkisiCevabi; adet: string | null }) {
  const t = akis.toplam;
  const u = akis.olculer.uctanUca;
  const kutular: readonly (readonly [string, string | null, string | null])[] = [
    ['Baştan sona', u.ters === true ? TARIHLER_TUTMUYOR : gunluSure(u.dk), [u.acik ? 'sürüyor' : null, adet].filter((x) => x !== null).join(' · ') || null],
    ['Bekleme', gunluSure(t?.bekleme ?? null), akis.olculer.vardiyaSaatiyle === true ? 'operasyonlar arasında, vardiya saatiyle' : 'operasyonlar arasında'],
    ['Ayar', gunluSure(t?.hazirlik ?? null), 'operasyon başında'],
    ['Üretim', gunluSure(t?.isleme ?? null), 'ayar ve duruş düşülmüş'],
    ['Duruş', gunluSure(topla(t?.duraklama ?? null, t?.durus ?? null)), 'operasyon sürerken'],
    ['Fasonda', gunluSure(t?.fason ?? null), 'gidişten dönüşe'],
  ];
  return <dl className="tc-kr-toplam">{kutular.map(([ad, d, alt]) => <div key={ad}><dt>{ad}</dt><dd className="mono">{d ?? YOK}</dd>{alt !== null && <dd className="tc-kr-alt">{alt}</dd>}</div>)}</dl>;
}

export function KayitRefakati({ emirId, gorunumler, emirSecimi, arama, aramaYaz, filtre, suzgec, temizle }: KayitAraclari & { emirId: number | null; gorunumler: ReactNode; emirSecimi: ReactNode }) {
  const akisGorur = useYetki().var('sayfa.akis');
  const [kap, genis] = useGenisKap(GENIS_KAP);
  const [acik, setAcik] = useState<ReadonlySet<string>>(() => new Set());
  const [ara, setAra] = useState(arama.trim());
  useEffect(() => {
    const z = setTimeout(() => { setAra(arama.trim()); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [arama]);
  const secildi = emirId !== null;
  const emir = useQuery({ queryKey: anahtarlar.ayrinti(emirId ?? 0), queryFn: () => api.get<EmirAyrintiCevabi>(`/uretim-emirleri/${String(emirId)}`), enabled: secildi });
  const kayitAl = (q: string) => ({ queryKey: anahtarlar.uretimAkisi(`hepsi:${q}`), queryFn: () => api.get<UretimAkisiCsvCevabi>(`/akis/uretim-akisi/csv?${q}`) });
  const kayitlar = useQuery({ ...kayitAl(`emirId=${String(emirId)}&aralik=tumu`), enabled: secildi });
  const filtreVar = kayitCipleri(filtre).length > 0;
  const suzulur = filtreVar || ara !== '';
  const uyanlar = useQuery({ ...kayitAl(kayitSorgusu(filtre, emirId ?? undefined, ara).toString()), enabled: secildi && suzulur && gunHatasi(filtre) === null, placeholderData: (onceki) => onceki });
  const akis = useQuery({
    queryKey: anahtarlar.akis(emirId ?? 0), queryFn: () => api.get<EmirAkisiCevabi>(`/akis/emirler/${String(emirId)}`), enabled: akisGorur && secildi,
  });
  const asamalar = useMemo(() => kayitAsamalari(kayitlar.data?.satirlar ?? [], emir.data?.ilerleme?.adimlar ?? []), [kayitlar.data, emir.data]);
  const sayilar = useMemo(() => (kayitlar.data === undefined ? undefined : asamaSayilari(kayitlar.data.satirlar)), [kayitlar.data]);
  const uyan = useMemo(() => (suzulur && uyanlar.data !== undefined ? new Set(uyanlar.data.satirlar.map((s) => s.id)) : null), [suzulur, uyanlar.data]);
  // Kaydı olmayan operasyon da adıyla bulunur; adı uyan operasyonun bütün hareketleri durur.
  const adiUyar = (a: KayitAsamasi) => !filtreVar && ara !== '' && [`${a.kod} ${a.baslik}`, a.yer ?? ''].some((x) => sadelestir(x).includes(sadelestir(ara)));
  const uyanlari = (a: KayitAsamasi) => (uyan === null || adiUyar(a) ? null : uyan);
  const uyanSayisi = (a: KayitAsamasi) => { const u = uyanlari(a); return u === null ? a.satirlar.length : a.satirlar.filter((s) => u.has(s.id)).length; };
  const kalan = useMemo(() => (uyan === null ? asamalar : asamalar.filter((a) => adiUyar(a) || uyanSayisi(a) > 0)), [asamalar, uyan, filtreVar, ara]);
  // Süzülünce uyan hareketler tıklamadan görünür; süzgeç kalkınca liste kapalı haline döner.
  useEffect(() => { setAcik(new Set(uyan === null ? [] : kalan.filter((a) => a.satirlar.length > 0).map((a) => a.anahtar))); }, [uyan]);
  const sureler = useMemo(() => (!akisGorur || akis.isError ? null : akis.data === undefined ? new Map<number, OperasyonSuresi>() : operasyonSureleri(akis.data)), [akisGorur, akis.isError, akis.data]);
  const sutunlar = useMemo(() => sutunlariKur(sureler, genis, uyanSayisi), [sureler, genis, uyan, filtreVar, ara]);
  const izgara = useIzgaraListesi({ anahtar: genis ? 'kayit-refakati' : 'kayit-refakati-dar', sutunlar, satirlar: kalan });
  const sol = <>{gorunumler}{suzgec(sayilar)}{emirSecimi}</>;
  const hata = kayitlar.error ?? emir.error ?? (suzulur ? uyanlar.error : null);
  if (hata !== null && (emir.data === undefined || kayitlar.data === undefined || (suzulur && uyanlar.data === undefined))) {
    return (
      <>
        <div className="tc-tablo-arac">{sol}</div>
        <DurumKutusu durum="hata" mesaj={hata instanceof ApiHatasi && hata.durum === 413 ? COK_BUYUK : hataIletisi(hata, 'Emrin kayıtları alınamadı.')}
          yenile={() => { void emir.refetch(); void kayitlar.refetch(); if (suzulur) void uyanlar.refetch(); }} />
      </>
    );
  }
  const e = emir.data?.emir;
  const saglam = e === undefined ? null : bitenUrun(e).adet;
  const hurda = e?.canli?.hurda ?? null;
  const biten = e?.bekleyenHatali ? bekleyenHataliMetni(e.bekleyenHatali) : saglam === null ? null : `${String(saglam)} biten`;
  const adet = [biten, hurda === null ? null : `${String(hurda)} hurda`].filter((x) => x !== null).join(', ') || null;
  const acilir = izgara.satirlar.filter((a) => a.satirlar.length > 0).map((a) => a.anahtar);
  const hepsiAcik = acilir.length > 0 && acilir.every((k) => acik.has(k));
  const degistir = (k: string) => { setAcik((o) => { const y = new Set(o); if (!y.delete(k)) y.add(k); return y; }); };
  // Satır iki okumayla dolar; yarım satır gösterilirse ikincisi gelince ortak tablo onu değişmiş sanıp vurgular.
  const yukleniyor = secildi && (emir.isPending || kayitlar.isPending || (akisGorur && akis.isPending));
  const suzuluyor = suzulur || izgara.suzuluyor;
  return (
    <section ref={kap} className="tc-kr" aria-label={e === undefined ? 'Refakat görünümü' : `${e.emirNo} refakat görünümü`}>
      <Tablo etiket="Operasyon operasyon" kip="kayit" sikisik sutunlar={sutunlar} satirlar={yukleniyor ? [] : izgara.satirlar} satirAnahtari={(a) => a.anahtar} yukleniyor={yukleniyor}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        acikSatir={{ acik, degistir }} ayrinti={(a) => (a.satirlar.length === 0 ? null : <Hareketler a={a} uyan={uyanlari(a)} />)}
        satirTuru={(a) => (a.satirlar.length === 0 ? 'sirada' : undefined)} mesgul={(kayitlar.isFetching && !kayitlar.isPending) || uyanlar.isPlaceholderData}
        bosMesaj={!secildi ? 'Refakat görünümü tek emrindir; emri seçin.' : gunHatasi(filtre) ?? (suzuluyor ? 'Süzgece uyan kayıt yok' : 'Bu emirde henüz kayıt yok')}
        bosEylem={secildi && suzuluyor ? <Dugme simge="x" onClick={() => { izgara.suzgeciTemizle(); temizle(); }}>Süzgeci temizle</Dugme> : undefined}
        arac={{
          sol, gorunum: izgara.gorunum, siraDugmesi: { ad: 'Sütunda süz', simge: 'grid' }, csv: { ad: `refakat-${e?.emirNo ?? ''}`, satirlar: izgara.satirlar },
          arama: { deger: arama, degistir: aramaYaz, etiket: 'Kayıtlarda ara', yerTutucu: 'Operasyon, kişi, makine, neden' },
          alt: (
            <>
              {akis.data !== undefined && <Kutular akis={akis.data} adet={adet} />}
              {akis.data !== undefined && asamalar.some((a) => a.birlikte) && <p className="tc-ua-not">Operasyonlar üst üste bindi; kutuların toplamı baştan sona süresini aşabilir.</p>}
              {!akisGorur && e !== undefined && <p className="tc-ua-not">{adet !== null && <><b>{adet}</b> · </>}Süre toplamı Akış Süresi yetkisiyle görünür.</p>}
              {akis.isError && <p className="tc-ua-not" role="status">{adet !== null && <><b>{adet}</b> · </>}Süreler alınamadı. {hataIletisi(akis.error, '')}</p>}
              {uyan !== null && <p className="tc-ua-not">Süre ve adetler bütün kayıtlardandır; süzgeç yalnız hareketleri seçer.</p>}
            </>
          ),
          sag: secildi && (
            <>
              <Yenile sorgu={akisGorur ? [kayitlar, emir, akis] : [kayitlar, emir]} ad="Refakat görünümü" />
              {acilir.length > 0 && <Dugme simge={hepsiAcik ? 'up' : 'down'} onClick={() => { setAcik(new Set(hepsiAcik ? [] : acilir)); }}>{hepsiAcik ? 'Hepsini kapat' : 'Hepsini aç'}</Dugme>}
            </>
          ),
        }} />
    </section>
  );
}
