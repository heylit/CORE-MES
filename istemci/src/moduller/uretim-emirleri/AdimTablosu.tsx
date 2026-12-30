import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { HazirlikMaddesi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, FazlaRozeti, GidisFazlasi, Menu, Rozet, Simge, Tablo, useIzgaraListesi, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { ADIM_DURUMU_YAZ, STATU } from './adim-durumu.ts';
import {
  OBEK, OBEKLER, ACIK, elleDegeri, erisilebilirAd, gecerliStatu, maddeGorunumu as cipGorunumu, type Adim, type Obek,
} from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AdimAcilimi } from './AdimAcilimi.tsx';
import { useAdimSatirEki, type AdimSatirBilgisi } from './AdimSatiri.tsx';
import { MADDE, halGorunumu } from './hazirlik-bilgisi.ts';
import { maddeGorunumu, useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';
import { HazirlikProjesiDugmesi } from './HazirlikProjesi.tsx';
import { bekleyenHucresi, girenAsimiRozeti, hataliHucresi, hurdaHucresi, kalitedeRozeti, kaynakMetni, planlananHucresi, saglamHucresi, secilenHucresi } from './is-emri-alt-satirlari.tsx';
import { adimBekleyeni, adimHatalisi, adimHurdasi, adimSaglami, sureOzeti } from './is-emri-sayimi.ts';
import { IsEmriDuzenle, isEmriKilitleri, isEmriYetkisi } from './IsEmriDuzenle.tsx';
import { SmartesAdimRozeti, SMARTES_DURUM_ADI, SMARTES_DURUM_TONU } from './SmartesRozeti.tsx';
import { FasonGkkOzeti, OtomatikKontrolRozeti, dalMetni, fasonMu, yerMetni } from './UretimYerleri.tsx';
import { AdimYazilamayani } from './YazilamayanSayim.tsx';
import './uretim-emirleri.css';
import './adim-tablosu.css';

// Adımlar ve hazırlık, tek tablo (3581): her adım tek satır, ayrıntı satırın hemen altında açılır. 4678: ortak tablodur (sütun genişliği, sırası,
// gizleme, sıralama, sütun süzgeci, CSV); hazırlıktan sonra iş emrinin değerleri (planlanan, seçilen, sayılar, süre, başlama ve bitiş) gelir. Emir sayfası (Reçete ve Rota'nın adım listesiyle) ve Adım Durumu sayfası aynı bileşeni çizer:
// satırları ilki verir (alt emir, ek adım, plan saati onda), ikincisi vermezse adım durumundan türer.
export interface TabloSatiri {
  opNo: number;
  ad: ReactNode;
  // Erişilebilir ad ve satırın düz yazısı (dal etiketi ve rozet olmadan).
  adMetni: string;
  fason: boolean;
  // Ek adımın türü ("Rework" gibi); rotadaki adımda null.
  ekEtiketi: string | null;
  // "Makine · istasyon" ve başlangıç; planı yoksa null ("–" yazılır).
  yer: string | null;
  baslangic: string | null;
  // Adım durumu okunamayan satırın kendi durum rozeti.
  yedek: ReactNode;
  // Bu satırın önüne ek adım girebilir mi (başlamamış adım); yer önceki adımın op numarasıdır (emrin başı 0).
  ekle: { yer: number; baslik: string } | null;
  // Başlamamış ek adımı kaldırır (sorusu sahibindedir); öteki adımda yoktur. `alt`: ayrıntıya eklenecek süre özeti.
  kaldir?: (() => void) | undefined;
  // Adımın plana yerleşmeme nedeni ve canlı planda olmayan adımın önerilen saati; yoksa null.
  planNotu?: string | null;
  oneri?: string | null;
  alt?: ReactNode;
}
// Ek adım kipi: "Adım ekle" ile etiketli yerler belirir; seçilen yer iş açma penceresini o yerle açar.
export interface EklemeYuvasi { ac: (yer: number) => void }
// ustKayit (4282): partilere dağıtılmış ana emir; adımları partilerde yürür, satırlar hazırlık ve durum yerine "Partilerde" yazar.
export type AdimTablosuYuvasi = (girdi: { satirlar: readonly TabloSatiri[]; ekleme?: EklemeYuvasi; ustKayit?: boolean }) => ReactNode;

// Tablonun satırı düz veridir (ortak tablo değişen satırı içeriğinden bulur); çizilecek parçalar (ad, düğmeler) op numarasıyla ayrıca okunur.
interface AdimSatiri { opNo: number; adMetni: string; yer: string | null; baslangic: string | null; a: Adim | null; is: AdimSatirBilgisi['isEmri']; sm: AdimSatirBilgisi['smartes'] }
const IZGARA = 'uretim-emri-adimlari';
const statuAl = (s: AdimSatiri) => (s.a === null ? null : gecerliStatu(s.a));
const SIRA_DEGERLERI: Readonly<Record<string, (s: AdimSatiri) => number | null>> = { op: (s) => s.opNo };
const kisaZaman = (iso: string): string => new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function AdimTablosu({ emirId, malzemeNo, satirlar: dis, ekleme, ustKayit = false, duzenleme }: {
  emirId: number; malzemeNo?: number | null; satirlar?: readonly TabloSatiri[]; ekleme?: EklemeYuvasi; ustKayit?: boolean;
  // 4710: emir sayfası verir; satırda iş emrini düzenleme kalemi çizilir. Adım Durumu sayfası vermez.
  duzenleme?: { degisti?: () => void };
}) {
  const eki = useAdimSatirEki(emirId, malzemeNo);
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const [adres] = useSearchParams();
  const kimlik = useId();
  const mg = maddeGorunumu(useHazirlikMaddeleri().data?.maddeler);
  const istemci = useQueryClient();
  const [filtre, filtreYaz] = useState<Obek | null>(null);
  const [kip, kipYaz] = useState(false);
  // Açık satırlar op numarasıyla; değer çipe basılan madde (odak). Adres `op` ile bir satır açık gelir (Arkon özeti buraya gider).
  const [acik, acikYaz] = useState<ReadonlyMap<number, HazirlikMaddesi | null>>(() => {
    const op = Number(adres.get('op'));
    return Number.isInteger(op) && op > 0 ? new Map([[op, null]]) : new Map();
  });
  const v = eki.durum.data;
  const yazilir = islemler.includes(ADIM_DURUMU_YAZ) && v !== undefined && ACIK.has(v.durum);
  const emirAcik = v !== undefined && ACIK.has(v.durum);
  const muafVerir = islemler.includes('uretim-emirleri.hazirlik-muaf') && emirAcik;
  const dagitir = islemler.includes('projeler.hazirlik-dagit') && emirAcik;
  const telefon = useTelefon();
  const okunuyor = eki.durumOkur && eki.durum.isPending;
  const hata = eki.durumOkur && eki.durum.isError;

  const adimlar = v?.adimlar ?? [];
  const turetilen: TabloSatiri[] = adimlar.map((a) => {
    const is = eki.satir(a.opNo).isEmri;
    return {
      opNo: a.opNo, adMetni: a.ad, fason: a.fason, ekEtiketi: null,
      // Çok katmanlı emirde alt parçanın adımı dal etiketiyle (1787c); fasonun arkasına sunucunun koyduğu GKK adımı etiketiyle (1208).
      ad: (
        <>
          {a.ad}
          {is !== null && <OtomatikKontrolRozeti adim={is} />}
          {is?.dal != null && <> <Rozet ton="bilgi">{is.dal.ad}</Rozet> <small>{dalMetni(is.dal)}</small></>}
        </>
      ),
      yer: [is?.kaynak?.ad ?? null, is?.istasyon?.ad ?? null].filter((x) => x !== null).join(' · ') || null,
      baslangic: is?.baslama != null ? kisaZaman(is.baslama) : null, yedek: null, ekle: null,
    };
  });
  const satirlar = dis ?? turetilen;
  const adimBul = (opNo: number): Adim | null => adimlar.find((x) => x.opNo === opNo) ?? null;
  const sayac = (o: Obek) => adimlar.filter((a) => OBEK[gecerliStatu(a)] === o).length;
  const gorunen = filtre === null ? satirlar : satirlar.filter((s) => { const a = adimBul(s.opNo); return a !== null && OBEK[gecerliStatu(a)] === filtre; });
  const eklenebilir = ekleme !== undefined && satirlar.some((s) => s.ekle !== null);
  const ekler = new Map(satirlar.map((s) => [s.opNo, s]));
  const acimId = (opNo: number) => `${kimlik}-acilim-${String(opNo)}`;
  // Panel açılınca görünür olsun ve odak oraya geçsin (dar ekranda panel satırın altında kalır).
  const odakIste = useRef<number | null>(null);
  useEffect(() => {
    const op = odakIste.current; if (op === null) return;
    odakIste.current = null;
    const kok = document.getElementById(`${kimlik}-acilim-${String(op)}`); const bolge = kok?.querySelector<HTMLElement>('[role="region"]');
    bolge?.scrollIntoView?.({ block: 'nearest' }); bolge?.focus({ preventScroll: true });
  }, [acik, kimlik]);
  // Çip satırı o maddeye odaklı açar, aynı çip kapatır; satırın oku açık satırı hangi maddede olursa olsun kapatır.
  const ac = (opNo: number, madde: HazirlikMaddesi | null) => acikYaz((o) => {
    const y = new Map(o);
    if (y.has(opNo) && (madde === null || y.get(opNo) === madde)) y.delete(opNo); else { odakIste.current = opNo; y.set(opNo, madde); }
    return y;
  });
  const genel = v === undefined ? [] : v.hazirlik.maddeler.filter((m) => !m.isEmriDuzeyi && mg.acik(m.madde) && ['tamam', 'eksik', 'muaf'].includes(m.durum));

  // 4285: satırda yalnız o adımda gereken maddeler sayılır; "gerekmez" maddeler satırda yer tutmaz (adım başına 28 maddeden çoğu gerekmez).
  // Sorunlu madde adıyla çip olur ve ayrıntıyı o maddeye odaklı açar; bitmiş adımın hazırlığı artık iş bekletmez, satırda sorun sayılmaz.
  const matris = (a: Adim, opNo: number, statu: ReturnType<typeof gecerliStatu> | null) => {
    const l = a.maddeler.filter((m) => mg.acik(m.madde) && (m.hal !== 'gerekmez' || elleDegeri(a, m.madde) !== null));
    const sorunlu = l.filter((m) => m.hal === 'eksik' || elleDegeri(a, m.madde) !== null && cipGorunumu(a, m).ton !== 'tamam');
    const hazir = l.length - sorunlu.length;
    // Durum sütunu "Terminale gönderilmedi" diyorsa aynı eksik çip olarak yinelenmez; sayıda kalır.
    const cipler = statu === 'yayin' ? sorunlu.filter((m) => m.madde !== 'yayin') : sorunlu;
    if (statu === 'bitti') return <span className="tc-at-hz-bitti"><Simge ad="check" boyut="k" />Adım bitti</span>;
    // 4479 D3: iptal edilen adımın eksik hazırlığı artık iş bekletmez; çip gürültü olur.
    if (statu === 'iptal') return <span className="tc-at-hz-bitti"><Simge ad="x" boyut="k" />Adım iptal edildi</span>;
    if (l.length === 0) return <span className="tc-at-hz-bitti">Bu adımda madde yok</span>;
    return (
      <span className="tc-at-hz">
        <span className="tc-at-hz-sayi" data-ton={sorunlu.length === 0 ? 'tamam' : 'hata'}>
          <Simge ad={sorunlu.length === 0 ? 'check' : 'alert'} boyut="k" />{String(hazir)}/{String(l.length)} hazır
        </span>
        {cipler.length > 0 && (
          <span className="tc-at-cipler" role="group" aria-label={`OP ${String(opNo)} eksik hazırlık`}>
            {cipler.map((m) => {
              const g = cipGorunumu(a, m);
              return (
                <button key={m.madde} type="button" className="tc-at-cip" data-ton={g.ton} data-elle={g.elle === null ? undefined : ''}
                  aria-expanded={acik.get(opNo) === m.madde} aria-controls={acimId(opNo)} title={`${MADDE[m.madde].ad}: ${g.ad}`}
                  aria-label={`OP ${String(opNo)} ${erisilebilirAd(a, m)}. Ayrıntıyı aç`} onClick={() => ac(opNo, m.madde)}>
                  <Simge ad={g.simge} boyut="k" />{mg.kisa(m.madde, MADDE[m.madde].kisa)}
                </button>
              );
            })}
          </span>
        )}
      </span>
    );
  };

  const adHucresi = (s: AdimSatiri): ReactNode => {
    const k = ekler.get(s.opNo);
    return (
      <>
        <span className="tc-at-adim-ad">{k?.ad}</span>
        {/* 4298: köprünün satırı rotadan gelir; dış kontrol adımının türü emrin adımından okunur. */}
        {dis !== undefined && s.is !== null && <OtomatikKontrolRozeti adim={s.is} />}
        {(k?.fason === true || s.a?.fason === true) && <Rozet ton="pasif" gorunum="cizgi">Fason</Rozet>}
        {k?.ekEtiketi != null && <Rozet ton="bilgi" gorunum="cizgi">{k.ekEtiketi}</Rozet>}
      </>
    );
  };
  const durumHucresi = ({ opNo, a, is, sm }: AdimSatiri): ReactNode => {
    const statu = a === null ? null : gecerliStatu(a);
    const smartesDar = sm !== null && (sm.durum === 'yeniden-denenecek' || sm.durum === 'guncelleme-bekliyor');
    return (
      <span className="tc-at-durum">
        {ustKayit ? <Rozet ton="pasif" gorunum="cizgi"><Simge ad="layers" boyut="k" />Partilerde</Rozet> : a !== null && statu !== null ? (
          <span className="tc-at-durum-bas">
            <Rozet ton={STATU[statu].ton}><Simge ad={STATU[statu].simge} boyut="k" />{STATU[statu].ad}</Rozet>
            {a.elle !== null && <b className="tc-at-elle-e" role="img" aria-label={`Elle yazıldı: ${a.elle.kisiAdi ?? 'kişi'}`} title={`Elle: ${a.elle.kisiAdi ?? 'kişi'}`}>E</b>}
            {/* Telefon kartında SmartES satırı yoktur; yalnız sorunlu gönderim durumun yanında söylenir. */}
            {telefon && sm !== null && (sm.durum === 'durdu' || sm.durum === 'degisti' || sm.durum === 'pasif' || sm.durum === 'gonderilmedi' || sm.durum === 'kopuk' || sm.durum === 'acik-kaldi') && <SmartesAdimRozeti adim={sm} hata={false} emirId={emirId} />}
            {telefon && smartesDar && sm?.durum != null && <Rozet ton={SMARTES_DURUM_TONU[sm.durum]}>SmartES: Yeniden denenecek</Rozet>}
          </span>
        ) : ekler.get(opNo)?.yedek}
        {telefon && sm?.yazilamayan != null && <AdimYazilamayani yazilamayan={sm.yazilamayan} />}
        {/* 4694: Hatalı sütunu telefon kartında yoktur; kararı bekleyen hatalı parça durumun yanında söylenir. */}
        {telefon && is !== null && kalitedeRozeti(is)}
        {is !== null && (fasonMu(is) || is.kontrolDisi === true) && (
          <small className="tc-at-alt">{yerMetni(is)}{is.kontrolDisi === true && is.terminGun !== null ? ` · bekleme ${String(is.terminGun)} gün` : ''}</small>
        )}
        {/* 4477: GKK'ya dönen fasonda karar bekleyen ve karar özeti. */}
        {is?.karantinaGkk === true && (is.fason?.gonderilen ?? 0) > 0 && <FasonGkkOzeti isEmriId={is.id} />}
        {/* 1787c ve K21 a: ilk parça kararı bekleyen sayım ve eksik alt parça adımın yanında görünür; alt parça engel değil uyarıdır. */}
        {/* 4695 D5: uyarı adımın yanında da yazar; Bekleyen sütunu geniş tabloda kaydırınca görünür. */}
        {is?.girenAsimi ? girenAsimiRozeti(is.girenAsimi) : null}
        {/* 4827: fasona gönderilebilenden fazla giden ve siparişten fazla dönen parça adımın kendisinde de görünür. */}
        {is?.fason?.gidisFazlasi ? <GidisFazlasi g={is.fason.gidisFazlasi} /> : null}
        {is?.fason?.donusFazlasi ? <FazlaRozeti ozet={is.fason.donusFazlasi} hedef={{ isEmriId: is.id, adim: 'evet' }} ad={`OP ${String(opNo)}`} degisti={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); }} /> : null}
        {is?.kararBekliyor ? <small className="tc-at-alt">Karar bekleyen {is.kararBekliyor}</small> : null}
        {/* 4366 a: önceki adımın beklemesi sürüyorsa bitişi; adım bitmeden başlatma terminal kuralıyla sorulur. */}
        {is?.beklemeBitisi ? <Rozet ton="bilgi" gorunum="cizgi"><Simge ad="clock" boyut="k" />{`Bekleme bitişi ${zamanMetni(is.beklemeBitisi)}`}</Rozet> : null}
        {(is?.eksikAltParcalar ?? []).map((p) => (
          <Rozet key={p.ad} ton="uyari">{`Alt parça bekleniyor: ${p.ad} ${p.malzeme.kod ?? p.malzeme.ad}`}</Rozet>
        ))}
      </span>
    );
  };
  const hazirlikHucresi = (s: AdimSatiri): ReactNode => (ustKayit ? <span className="tc-at-hz-bitti">Hazırlık partilerde</span> : s.a !== null ? matris(s.a, s.opNo, statuAl(s))
    : okunuyor ? <span className="tc-at-bekle" aria-busy="true" role="status">Okunuyor…</span>
      : hata ? <span className="tc-at-bekle">Okunamadı</span> : null);
  // Üretim yerini değiştirme emrin ana yerinde (Reçete ve Rota köprüsü) açılır (3003 a); Adım Durumu sayfasında ve köprüsüz emir sayfasında yoktur.
  // Üst kayıt üretmez: adımının yeri ya da fasonu partilerde değişir.
  const menuAl = (opNo: number) => (dis === undefined || ustKayit ? [] : eki.satir(opNo).menu);
  const emir = eki.adimli.data?.emir;
  const yetki = isEmriYetkisi(islemler);
  const duzenlenir = duzenleme !== undefined && !ustKayit && emir !== undefined && (yetki.is || yetki.makine);
  const [duzenOp, duzenOpYaz] = useState<number | null>(null);
  const duzenIs = duzenOp === null ? undefined : emir?.isEmirleri.find((x) => x.opNo === duzenOp);
  // Kapalı iş emrinde kilit durur: aynı pencere bilgileri ve nedeni salt okunur gösterir.
  const kalem = (s: AdimSatiri): ReactNode => {
    if (!duzenlenir || s.is === null) return null;
    const k = isEmriKilitleri(emir, s.opNo);
    const kapali = k.is !== null && k.adaylar !== null;
    return (
      <Dugme className="tc-at-kalem" simge={kapali ? 'lock' : 'edit'} aria-label={`OP ${String(s.opNo)} ${s.adMetni} ${kapali ? 'bilgileri' : 'düzenle'}`}
        title={kapali ? k.is ?? undefined : 'İş emrini düzenle'} onClick={() => { duzenOpYaz(s.opNo); }} />
    );
  };
  const islemVar = duzenlenir || satirlar.some((s) => s.kaldir !== undefined || menuAl(s.opNo).length > 0);
  // İş emrinin değerleri emri okuyana görünür; üst kayıt üretmez, sayısı partilerdedir.
  const ayrintili = eki.adimliOkur && !ustKayit;
  const isSutunu = (anahtar: string, baslik: string, hucre: (i: IsEmri) => ReactNode, csv: (i: IsEmri) => string | number | null, ek: Partial<Sutun<AdimSatiri>> = {}): Sutun<AdimSatiri> => ({
    anahtar, baslik, sirala: true, ...ek, hucre: (s) => (s.is === null ? null : hucre(s.is)), csv: (s) => (s.is === null ? null : csv(s.is)),
  });
  const SAYI = { hizala: 'sag', mono: true, kirilmaz: true } as const;
  const zamanSutunu = (anahtar: 'baslama' | 'bitis', baslik: string) => isSutunu(anahtar, baslik, (i) => (i[anahtar] === null ? null : zamanMetni(i[anahtar])), (i) => i[anahtar], {
    kirilmaz: true, suzgecMetni: (s) => (s.is?.[anahtar] == null ? null : zamanMetni(s.is[anahtar])),
  });
  const degerler: Sutun<AdimSatiri>[] = ayrintili ? [
    isSutunu('planlanan', 'Planlanan makine / kişi', planlananHucresi, (i) => (i.planPaylari !== undefined ? i.planPaylari.map((p) => `${p.kaynak.ad}: ${String(p.adet)}`).join(', ') : i.planlanan?.ad ?? null)),
    isSutunu('secilen', 'Seçilen makine / kişi', (i) => secilenHucresi(i), kaynakMetni),
    isSutunu('saglam', 'Sağlam', saglamHucresi, adimSaglami, SAYI),
    isSutunu('hurda', 'Hurda', hurdaHucresi, adimHurdasi, SAYI),
    isSutunu('hatali', 'Hatalı', hataliHucresi, adimHatalisi, SAYI),
    isSutunu('bekleyen', 'Bekleyen', bekleyenHucresi, adimBekleyeni, SAYI),
    isSutunu('sure', 'Süre (ayar + adet)', sureOzeti, sureOzeti, { kirilmaz: true, sirala: false }),
    zamanSutunu('baslama', 'Üretim başlangıcı'),
    zamanSutunu('bitis', 'Üretim bitişi'),
  ] : [];
  const sutunlar: Sutun<AdimSatiri>[] = [
    // Telefonda kartın başlığı OP ve adım adıdır; geniş tabloda ad kendi sütunundadır.
    { anahtar: 'op', baslik: 'OP', sabit: 'sol', kirilmaz: !telefon, sirala: true, csv: (s) => `OP ${String(s.opNo)}`,
      hucre: (s) => (telefon ? <span className="tc-at-adim"><span className="tc-emir-kod">{s.opNo}</span>{adHucresi(s)}</span> : <span className="tc-emir-kod">{s.opNo}</span>) },
    { anahtar: 'adim', baslik: 'Adım', kartta: false, sirala: true, csv: (s) => s.adMetni, hucre: (s) => <span className="tc-at-adim">{adHucresi(s)}</span> },
    // Durum ve hazırlık adımın ana bilgisidir: 1280 genişlikte ilk ekranda kaydırmadan okunsun diye yerden önce gelir.
    { anahtar: 'durum', baslik: 'Durum', sirala: true, csv: (s) => { const x = statuAl(s); return ustKayit ? 'Partilerde' : x === null ? null : STATU[x].ad; }, hucre: durumHucresi },
    { anahtar: 'hazirlik', baslik: 'Hazırlık', kartta: true, kartTamSatir: true, csv: false, hucre: hazirlikHucresi },
    { anahtar: 'yer', baslik: 'Makine · istasyon', kartta: true, kartTamSatir: true, kirilmaz: !telefon, sirala: true, csv: (s) => s.yer, hucre: (s) => s.yer },
    { anahtar: 'baslangic', baslik: 'Başlangıç', kartta: true, kirilmaz: true, csv: (s) => s.baslangic, hucre: (s) => s.baslangic },
    ...(eki.adimliOkur ? [{ anahtar: 'smartes', baslik: 'SmartES', csv: (s: AdimSatiri) => (s.sm?.durum == null ? null : SMARTES_DURUM_ADI[s.sm.durum]),
      hucre: (s: AdimSatiri) => (s.sm === null || eki.smartes.hata ? null : (
        <span className="tc-smartes-hucre tc-smartes-emir-liste">
          <SmartesAdimRozeti adim={s.sm} hata={false} emirId={emirId} />
          {s.sm.yazilamayan != null && <AdimYazilamayani yazilamayan={s.sm.yazilamayan} />}
        </span>
      )) }] : []),
    ...degerler,
    ...(islemVar ? [{ anahtar: 'islem', baslik: '', sabit: 'sag' as const, eylem: true, csv: false as const, hucre: (s: AdimSatiri) => {
      const menu = menuAl(s.opNo);
      const kaldir = ekler.get(s.opNo)?.kaldir;
      // Boş hücre çizgi yazmasın diye satırda işlem yoksa da kap çizilir.
      return <span className="tc-at-yuvalar">{kaldir !== undefined && <Dugme simge="trash" aria-label={`OP ${String(s.opNo)} ek adımını kaldır`} onClick={kaldir} />}{kalem(s)}{menu.length > 0 && <Menu etiket={`OP ${String(s.opNo)} ${s.adMetni} işlemleri`} ogeler={menu} />}</span>;
    } }] : []),
  ];
  const izgara = useIzgaraListesi<AdimSatiri>({
    anahtar: IZGARA, sutunlar, siraDegeri: SIRA_DEGERLERI, degerListesi: true,
    satirlar: gorunen.map((s) => { const b = eki.satir(s.opNo); return { opNo: s.opNo, adMetni: s.adMetni, yer: s.yer, baslangic: s.baslangic, a: adimBul(s.opNo), is: b.isEmri, sm: b.smartes }; }),
  });
  // Araya ekleme yeri komşu adımla anlamlıdır: süzülmüş ya da başka sırada tabloda çizilmez, kipi açmak süzgeci ve sırayı kaldırır.
  const eklemeAcik = ekleme !== undefined && kip && filtre === null && izgara.siralama === null && !izgara.suzuluyor;
  const kipDegistir = () => {
    if (!kip) { filtreYaz(null); izgara.siralamaDegistir(null); izgara.suzgeciTemizle(); }
    kipYaz(!kip);
  };
  const ekleYeri = (s: AdimSatiri): ReactNode => {
    const e = ekler.get(s.opNo)?.ekle ?? null;
    if (!ekleme || e === null || !eklemeAcik) return null;
    return <div><Dugme className="tc-at-ekle-dugme" simge="plus" aria-label={`Buraya ekle: ${e.baslik}`} onClick={() => ekleme.ac(e.yer)}>Buraya ekle · {e.baslik}</Dugme></div>;
  };
  const acilim = (s: AdimSatiri): ReactNode => (ustKayit || s.a === null || v === undefined ? null : (
    <div className="tc-at-acilim" id={acimId(s.opNo)}>
      <div role="region" tabIndex={-1} aria-label={`OP ${String(s.opNo)} ${s.adMetni} ayrıntısı`}>
        {/* Kart kısa kalsın diye iş emrinin değerleri telefonda kartta değil burada okunur. */}
        {telefon && s.is !== null && degerler.length > 0 && (
          <section className="tc-at-kutu tc-at-degerler" aria-label={`OP ${String(s.opNo)} iş emri`}>
            <div className="tc-at-kutu-bas"><h4><Simge ad="list" boyut="k" />İş emri</h4></div>
            <dl className="tc-at-bilgi">{degerler.map((d) => <Fragment key={d.anahtar}><dt>{d.baslik}</dt><dd>{d.hucre(s) ?? '—'}</dd></Fragment>)}</dl>
          </section>
        )}
        <AdimAcilimi emirId={emirId} v={v} adim={s.a} bilgi={eki.satir(s.opNo)} yer={s.yer} baslangic={s.baslangic} ek={ekler.get(s.opNo)?.alt} odak={acik.get(s.opNo) ?? null}
          yazilir={yazilir} muafVerir={muafVerir} islemler={islemler} mg={mg} smartesOkunamadi={eki.smartes.hata} />
      </div>
    </div>
  ));
  const sayaclar = v !== undefined && !ustKayit && (
    <ul className="tc-at-sayaclar" aria-label="Adım özeti">
      {OBEKLER.filter((o) => sayac(o.obek) > 0 || filtre === o.obek).map((o) => (
        <li key={o.obek}>
          <button type="button" className="tc-at-sayac" aria-pressed={filtre === o.obek} disabled={sayac(o.obek) === 0 && filtre !== o.obek}
            onClick={() => filtreYaz(filtre === o.obek ? null : o.obek)}>
            <Rozet ton={sayac(o.obek) === 0 ? 'pasif' : o.ton} gorunum={o.cizgi ? 'cizgi' : 'dolu'}><Simge ad={o.simge} boyut="k" />{o.ad}</Rozet><b>{sayac(o.obek)}</b>
          </button>
        </li>
      ))}
      {filtre !== null && <li><Dugme simge="x" onClick={() => filtreYaz(null)}>Süzgeci kaldır</Dugme></li>}
    </ul>
  );

  return (
    <section className="tc-at" aria-label="Adımlar ve hazırlık">
      {hata && <DurumKutusu durum="hata" mesaj="Adım durumu alınamadı." yenile={eki.durum.refetch} />}
      {v !== undefined && !ustKayit && (genel.length > 0 || dagitir) && (
        <div className="tc-at-genel" role="group" aria-label="Emir geneli hazırlık">
          <b>Emir geneli</b>
          {genel.map((m) => {
            const g = halGorunumu(m.madde, m.durum);
            return (
              <span key={m.madde} className="tc-at-genel-madde">
                <Rozet ton={g.ton}><Simge ad={g.simge} boyut="k" />{mg.kisa(m.madde, MADDE[m.madde].kisa)}</Rozet>
                <small>{MADDE[m.madde].sahip}</small>
              </span>
            );
          })}
          {dagitir && <span className="tc-at-genel-sag"><HazirlikProjesiDugmesi emirId={emirId} /></span>}
        </div>
      )}
      {dis === undefined && okunuyor && <DurumKutusu durum="yukleniyor" />}
      {satirlar.length === 0 ? !okunuyor && <DurumKutusu durum="bos" mesaj="Bu emrin adımı yok." /> : (
        <Tablo<AdimSatiri>
          etiket="Adımlar ve hazırlık" sabitSira kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.opNo}
          serit={(s) => { const x = statuAl(s); return x === null || ustKayit ? null : STATU[x].ton; }}
          satirTuru={(s) => { const x = statuAl(s); return x === null ? undefined : OBEK[x]; }}
          ayrinti={acilim} satirOncesi={ekleYeri}
          acikSatir={{ acik: new Set([...acik.keys()].map(String)), degistir: (k) => ac(Number(k), null) }}
          bosMesaj="Bu süzgece uyan adım yok."
          bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
          siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
          arac={{
            sol: sayaclar || undefined,
            sag: eklenebilir ? <Dugme simge={kip ? 'check' : 'plus'} aria-pressed={kip} onClick={kipDegistir}>{kip ? 'Eklemeyi bitir' : 'Adım ekle'}</Dugme> : undefined,
            gorunum: izgara.gorunum, csv: { ad: v === undefined ? 'is-emirleri' : `is-emirleri-${v.emirNo}` },
          }} />
      )}
      {eki.pencere}
      {duzenlenir && duzenIs !== undefined && <IsEmriDuzenle emir={emir} isEmri={duzenIs} yetki={yetki} degisti={duzenleme.degisti} kapat={() => { duzenOpYaz(null); }} />}
    </section>
  );
}
