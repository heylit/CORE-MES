import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { AdimStatusu, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  Dugme, DurumKutusu, FazlaRozeti, GidisFazlasi, Menu, Rozet, Simge, Tablo, useBildirim, useIzgaraListesi, useTelefon, type MenuOgesi, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { ADIM_DURUMU_YAZ, STATU } from './adim-durumu.ts';
import { ACIK, OBEK, OBEKLER, elleDegeri, gecerliStatu, gecmisMetni, hazirlikOzeti, isNedeni, isNedenleri, type Adim, type Obek } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { paketYolu, paketiAcilir } from './AdimAcilimi.tsx';
import { useAdimSatirEki, type AdimSatirBilgisi } from './AdimSatiri.tsx';
import type { EklemeYuvasi, TabloSatiri } from './AdimTablosu.tsx';
import { isAdi, kisaIsAdi, parcaGruplari } from './dal-gruplari.ts';
import { SonDurumHucresi, StatuHucresi } from './DurumHucreleri.tsx';
import { MADDE, halGorunumu } from './hazirlik-bilgisi.ts';
import { maddeGorunumu, useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';
import { HazirlikProjesiDugmesi, HazirlikProjesiPenceresi } from './HazirlikProjesi.tsx';
import { girenAsimiRozeti, kalitedeRozeti, kaynakMetni, planlananHucresi } from './is-emri-alt-satirlari.tsx';
import { adimBekleyeni, adimHatalisi, adimHurdasi, adimSaglami, sureOzeti } from './is-emri-sayimi.ts';
import { IsEmriDuzenle, isEmriKilitleri, isEmriYetkisi } from './IsEmriDuzenle.tsx';
import { IsEmriPenceresi, type IsKonusu, type OpGrubu, type PencereGirdisi } from './IsEmriPenceresi.tsx';
import { useMuayeneBelgeleri } from './MuayeneBelgeleri.tsx';
import { kaynakHucresi, zamanHucresi } from './plan-hucreleri.tsx';
import { ParcaBasligi, dalRozeti } from './ParcaBasligi.tsx';
import { SMARTES_DURUM_ADI, SmartesAdimRozeti } from './SmartesRozeti.tsx';
import { FasonGkkOzeti, OtomatikKontrolRozeti, fasonMu, yerMetni } from './UretimYerleri.tsx';
import { AdimYazilamayani } from './YazilamayanSayim.tsx';
import './uretim-emirleri.css';
import './adim-tablosu.css';
import './is-emri-tablosu.css';

// Emir sayfasının iş emirleri (5660, 5661, 5767): satıra basınca işin bütün bilgisi tek pencerede açılır; hazırlık ve kontrol hücreleri aynı pencereyi
// kendi konusunda açar, durum ve son durum kendi küçük penceresindedir. Seyrek işler satır menüsündedir. Satırları Reçete ve Rota verir (alt emir, ek adım, öneri saati); verilmezse adım durumundan türer.
// sira: alt parçalı emirde iş sırası, ötekinde operasyon numarası. parca: alt parçalı emirde işin parçası (dal adı, mamulde boş).
interface Satir { opNo: number; sira: number; parca: string | null; adMetni: string; yer: string | null; a: Adim | null; is: IsEmri | null; sm: AdimSatirBilgisi['smartes'] }
interface AcikPencere { konu: IsKonusu; opNo: number }
const IZGARA = 'uretim-emri-is-emirleri';
const YOK = '—';
const ETKILESIMLI = 'a, button, input, select, textarea, label, [role="menu"], [role="dialog"]';
const SIRA_DEGERLERI: Readonly<Record<string, (s: Satir) => number | null>> = { op: (s) => s.sira };
const statuAl = (s: Satir): AdimStatusu | null => (s.a === null ? null : gecerliStatu(s.a));
const kontrolSayisi = (a: Adim) => ({ tamam: a.liste.filter((m) => m.tamam).length, toplam: a.liste.length });
const op = (n: number): string => `OP ${String(n)}`;
const isi = (s: Pick<Satir, 'opNo' | 'is'>, ad?: string): string => isAdi(s.is ?? s, ad);

export function IsEmriTablosu({ emirId, malzemeNo, satirlar: dis, ekleme, ustKayit = false, degisti }: {
  emirId: number; malzemeNo: number | null; satirlar?: readonly TabloSatiri[]; ekleme?: EklemeYuvasi | undefined; ustKayit?: boolean | undefined;
  // Emri okuyan üst modülün önbelleği yenilensin.
  degisti?: (() => void) | undefined;
}) {
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const mg = maddeGorunumu(useHazirlikMaddeleri().data?.maddeler);
  const istemci = useQueryClient();
  const yonlendir = useNavigate();
  const { bildir } = useBildirim();
  const [adres, adresYaz] = useSearchParams();
  const [filtre, filtreYaz] = useState<Obek | null>(null);
  // Adres `op` ile o işin hazırlığı açık gelir (Arkon özeti ve bildirimler buraya gider).
  const [pencere, pencereYaz] = useState<AcikPencere | null>(() => {
    const n = Number(adres.get('op'));
    return !ustKayit && Number.isInteger(n) && n > 0 ? { konu: 'hazirlik', opNo: n } : null;
  });
  const eki = useAdimSatirEki(emirId, malzemeNo, pencere !== null);
  const [duzenOp, duzenOpYaz] = useState<number | null>(null);
  const [projeAcik, projeAcikYaz] = useState(false);
  const telefon = useTelefon();
  const v = eki.durum.data;
  const emir = eki.adimli.data?.emir;
  const emirAcik = v !== undefined && ACIK.has(v.durum);
  const yazilir = islemler.includes(ADIM_DURUMU_YAZ) && emirAcik;
  const okunuyor = eki.durumOkur && eki.durum.isPending;
  const adimlar = v?.adimlar ?? [];
  const basilan = useRef<EventTarget | null>(null);
  const satirBasildi = (s: Satir) => {
    const { current: e } = basilan;
    if (s.a === null || !(e instanceof Element) || e.closest('tr[data-satir]') === null || e.closest(ETKILESIMLI) !== null) return;
    pencereYaz({ konu: 'ozet', opNo: s.opNo });
  };

  const kapat = () => {
    pencereYaz(null);
    // Adreste kalırsa sekme değişince ya da sayfa yenilenince pencere kendiliğinden yeniden açılır.
    if (adres.has('op')) adresYaz((a) => { const y = new URLSearchParams(a); y.delete('op'); return y; }, { replace: true });
  };
  const acikAdim = pencere === null ? null : adimlar.find((a) => a.opNo === pencere.opNo) ?? null;
  // Pencere açıkken iş listeden düşerse (rota güncellendi, ek adım kaldırıldı) pencere kapanır ve nedeni söylenir; hiç görülmemiş OP sessizce geçilir.
  const gorulen = useRef<number | null>(null);
  useEffect(() => {
    if (pencere === null) { gorulen.current = null; return; }
    if (acikAdim !== null) { gorulen.current = pencere.opNo; return; }
    if (v === undefined) return;
    if (gorulen.current === pencere.opNo) bildir('uyari', `${op(pencere.opNo)} artık bu emirde yok; pencere kapandı.`);
    kapat();
  });

  const turetilen: TabloSatiri[] = adimlar.map((a) => {
    const is = eki.satir(a.opNo).isEmri;
    return {
      opNo: a.opNo, adMetni: a.ad, fason: a.fason, ekEtiketi: null, yedek: null, ekle: null, baslangic: null,
      yer: [is?.kaynak?.ad ?? null, is?.istasyon?.ad ?? null].filter((x) => x !== null).join(' · ') || null,
      ad: a.ad,
    };
  });
  const satirlar = dis ?? turetilen;
  const ekler = new Map(satirlar.map((s) => [s.opNo, s]));
  // 5765: parçalar iş emirlerinden okunur; iş emrini okuyamayan kişi düz listeyi görür.
  const gruplar = parcaGruplari(satirlar.flatMap((s) => eki.satir(s.opNo).isEmri ?? []));
  const parcasi = new Map(gruplar?.flatMap((g) => g.isler.map((i) => [i.opNo, g.dal ?? ''] as const)));
  const veri: Satir[] = satirlar.map((s): Satir => {
    const b = eki.satir(s.opNo);
    // Parçanın rotası okunamazsa ad yalnız numaradır; iş emrinin kendi adı yazılır.
    const adMetni = b.isEmri?.dal?.kaynakOpNo != null && s.adMetni === op(b.isEmri.dal.kaynakOpNo) ? b.isEmri.ad : s.adMetni;
    return { opNo: s.opNo, sira: gruplar === null ? s.opNo : b.isEmri?.sira ?? Number.MAX_SAFE_INTEGER, parca: parcasi.get(s.opNo) ?? null, adMetni, yer: s.yer, a: adimlar.find((x) => x.opNo === s.opNo) ?? null, is: b.isEmri, sm: b.smartes };
  });
  if (gruplar !== null) veri.sort((x, y) => x.sira - y.sira);
  const parcaBasligi = (dal: string | undefined): ReactNode => {
    const g = gruplar?.find((x) => (x.dal ?? '') === dal);
    // Parçanın adedi ilk işinin hedefidir: sonraki işlerin hedefi önceki kayıplar kadar düşer.
    return g === undefined ? null : <ParcaBasligi grup={g} urun={v?.urun ?? null} adet={g.dal === null ? v?.adet ?? null : adimlar.find((a) => a.opNo === g.isler[0]?.opNo)?.hedef ?? null} />;
  };
  const sayac = (o: Obek) => adimlar.filter((a) => OBEK[gecerliStatu(a)] === o).length;
  const gorunen = filtre === null ? veri : veri.filter((s) => { const x = statuAl(s); return x !== null && OBEK[x] === filtre; });
  // SmartES sütunu yalnız SmartES'e bağlı emirde vardır.
  const smartesli = eki.smartes.hata || veri.some((s) => s.sm !== null && (s.sm.durum !== null || s.sm.yazilamayan != null));

  const yetki = isEmriYetkisi(islemler);
  const duzenlenir = !ustKayit && emir !== undefined && (yetki.is || yetki.makine);
  const eklenebilir = ekleme !== undefined && satirlar.some((s) => s.ekle !== null);
  const menuAl = (s: Satir): MenuOgesi[] => {
    if (ustKayit) return [];
    const k = ekler.get(s.opNo);
    const { ekle, kaldir } = k ?? {};
    const kilit = duzenlenir && s.is !== null ? isEmriKilitleri(emir, s.opNo) : null;
    const kapali = kilit !== null && kilit.is !== null && kilit.adaylar !== null;
    return [
      ...(kilit === null ? [] : [{ anahtar: 'duzenle', baslik: kapali ? 'İş emri bilgileri' : 'İş emrini düzenle', simge: kapali ? 'lock' as const : 'edit' as const, sec: () => { duzenOpYaz(s.opNo); } }]),
      ...(s.a !== null && paketiAcilir(s.a, islemler)
        ? [{ anahtar: 'paket', baslik: 'İş paketini aç', simge: 'box' as const, sec: () => { void yonlendir(`/arkon/hazirlik/tmi-ie-${String(s.a?.isEmriId)}`); } }] : []),
      ...eki.satir(s.opNo).menu,
      ...(ekleme !== undefined && ekle != null ? [{ anahtar: 'ekle', baslik: 'Önüne adım ekle', simge: 'plus' as const, sec: () => { ekleme.ac(ekle.yer); } }] : []),
      ...(kaldir === undefined ? [] : [{ anahtar: 'kaldir', baslik: 'Ek adımı kaldır', simge: 'trash' as const, ton: 'tehlike' as const, sec: kaldir }]),
    ];
  };

  const partilerde = <Rozet ton="pasif" gorunum="cizgi"><Simge ad="layers" boyut="k" />Partilerde</Rozet>;
  const isHucresi = (s: Satir): ReactNode => {
    const k = ekler.get(s.opNo);
    const fason = s.is === null && (k?.fason === true || s.a?.fason === true);
    return (
      <span className="tc-iet-is">
        <b className="tc-emir-kod">{s.is?.dal?.kaynakOpNo ?? (s.parca ? kisaIsAdi(s) : s.opNo)}</b>
        <span className="tc-iet-ad">
          <span>{s.is?.dal?.kaynakOpNo == null ? k?.ad : s.adMetni}</span>
          {s.is?.dal?.kaynakOpNo != null && <small>iş {s.opNo}</small>}
          {s.is !== null && <OtomatikKontrolRozeti adim={s.is} />}
          {fason && <Rozet ton="pasif" gorunum="cizgi">Fason</Rozet>}
          {k?.ekEtiketi != null && <Rozet ton="bilgi" gorunum="cizgi">{k.ekEtiketi}</Rozet>}
        </span>
      </span>
    );
  };
  const durumHucresi = (s: Satir): ReactNode => {
    const { a, is } = s;
    if (ustKayit) return <span className="tc-iet-durum">{partilerde}</span>;
    if (a === null || v === undefined) return ekler.get(s.opNo)?.yedek ?? null;
    const neden = isNedeni(a);
    return (
      <span className="tc-ie-durum tc-iet-durum">
        <StatuHucresi emirId={emirId} emirNo={v.emirNo} emirDurumu={v.durum} adim={a} yazilir={yazilir} ayrinti={<DurumAyrintisi a={a} is={is} sureOzet={ekler.get(s.opNo)?.alt} />} />
        {neden !== null && <small className="tc-iet-neden" title={neden}>{neden}</small>}
        {is?.kararBekliyor ? <small className="tc-at-alt">Karar bekleyen {is.kararBekliyor}</small> : null}
        {is !== null && kalitedeRozeti(is)}
        {is?.karantinaGkk === true && (is.fason?.gonderilen ?? 0) > 0 && <FasonGkkOzeti isEmriId={is.id} yalnizBekleyen />}
        {is?.beklemeBitisi ? <Rozet ton="bilgi" gorunum="cizgi"><Simge ad="clock" boyut="k" />{`Bekleme bitişi ${zamanMetni(is.beklemeBitisi)}`}</Rozet> : null}
        {/* K21 a: eksik alt parça engel değil uyarıdır. İşin kendi parçası beklenen parça değildir: başlığı zaten söyler. */}
        {(is?.eksikAltParcalar ?? []).filter((p) => p.ad !== s.parca).map((p) => <Rozet key={p.ad} ton="uyari"><span>{`Alt parça bekleniyor: ${p.ad} `}<span className="tc-iet-kod">{p.malzeme.kod ?? p.malzeme.ad}</span></span></Rozet>)}
      </span>
    );
  };
  const notHucresi = (s: Satir): ReactNode => (ustKayit || s.a === null || v === undefined ? null : (
    <SonDurumHucresi emirId={emirId} emirNo={v.emirNo} isEmriId={s.a.isEmriId} baslik={`${v.emirNo} · ${isi(s, s.a.ad)}`} sonDurum={s.a.sonDurum} yazilir={yazilir} />
  ));
  const hazirlikHucresi = (s: Satir): ReactNode => {
    if (ustKayit) return null;
    if (s.a === null) return okunuyor ? <span className="tc-at-bekle" aria-busy="true" role="status">Okunuyor…</span> : null;
    const h = hazirlikOzeti(s.a, mg.acik);
    const [ilk] = h.sorunlu;
    // Durum "Terminale gönderilmedi" diyorsa aynı eksik adıyla yinelenmez; sayıda kalır.
    const adli = gecerliStatu(s.a) === 'yayin' ? h.sorunlu.find((m) => m.madde !== 'yayin') : ilk;
    const kalan = h.sorunlu.length - 1;
    const alt = !h.surer || adli === undefined ? null : `${mg.kisa(adli.madde, MADDE[adli.madde].kisa)}${kalan > 0 ? ` +${String(kalan)}` : ''}`;
    return <SayiDugmesi ad={`${isi(s)} hazırlık`} hazir={h.hazir} toplam={h.toplam} ton={h.ton} alt={alt} simge="alert"
      elle={s.a.maddeler.some((m) => elleDegeri(s.a!, m.madde) !== null)} ac={() => { pencereYaz({ konu: 'hazirlik', opNo: s.opNo }); }} />;
  };
  const kontrolHucresi = (s: Satir): ReactNode => {
    if (ustKayit || s.a === null) return null;
    const { tamam, toplam } = kontrolSayisi(s.a);
    return <SayiDugmesi ad={`${isi(s)} kontrol listesi`} hazir={tamam} toplam={toplam} ton={toplam > 0 && tamam === toplam ? 'tamam' : 'pasif'} simge="list"
      alt={s.a.muayene === true ? <EksikBelge emirId={emirId} isEmriId={s.a.isEmriId} /> : null} ac={() => { pencereYaz({ konu: 'kalite', opNo: s.opNo }); }} />;
  };
  const saglamHucresi = (s: Satir): ReactNode => {
    if (ustKayit) return null;
    const { is } = s;
    const saglam = is === null ? s.a?.yapilan ?? null : adimSaglami(is);
    const [hurda, hatali] = is === null ? [0, 0] : [adimHurdasi(is) ?? 0, adimHatalisi(is) ?? 0];
    return (
      <span className="tc-iet-sayi">
        <span><b>{saglam ?? YOK}</b> / {s.a?.hedef ?? YOK}</span>
        {hurda > 0 && <small>{hurda} hurda</small>}
        {hatali > 0 && <small>{hatali} hatalı</small>}
        {/* 4695 D5: sayım düzeltilince kendiliğinden kalkar. */}
        {is?.girenAsimi ? girenAsimiRozeti(is.girenAsimi) : null}
        {/* 4827: fasona gönderilebilenden fazla giden ve siparişten fazla dönen parça. */}
        {is?.fason?.gidisFazlasi ? <GidisFazlasi g={is.fason.gidisFazlasi} /> : null}
        {is?.fason?.donusFazlasi ? <FazlaRozeti ozet={is.fason.donusFazlasi} hedef={{ isEmriId: is.id, adim: 'evet' }} ad={isi(s)} degisti={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); }} /> : null}
      </span>
    );
  };
  const yerHucresi = (s: Satir): ReactNode => {
    const { is } = s;
    const not = ekler.get(s.opNo)?.planNotu ?? null;
    const dista = is !== null && (fasonMu(is) || is.kontrolDisi === true);
    return (
      <span className="tc-emir-yigin tc-iet-yer">
        {is === null || ustKayit ? <span>{s.yer ?? YOK}</span> : dista ? <span>{yerMetni(is)}</span> : is.kaynak !== null ? kaynakHucresi(is) : is.istasyon === null ? <span>{s.yer ?? YOK}</span>
          : <><span>{is.istasyon.ad} (istasyon)</span><small>Plan: {planlananHucresi(is)}</small></>}
        {dista && is.terminGun !== null && <small>{is.kontrolDisi === true ? 'bekleme' : 'termin'} {is.terminGun} gün</small>}
        {not !== null && <small className="tc-iet-uyari" title={not}>{not}</small>}
      </span>
    );
  };
  // Öneri başlamamış ve canlı planda olmayan iş içindir; başlamış işte gerçekleşen saat yeter.
  const oneriAl = (s: Satir): string | null => (s.is === null || (s.is.planBaslangic == null && s.is.baslama === null) ? ekler.get(s.opNo)?.oneri ?? null : null);

  // İş emrinin değerleri emri okuyana görünür; üst kayıt üretmez, sayısı partilerdedir.
  const ayrintili = eki.adimliOkur && !ustKayit;
  // Hücrede birleşik duran değerler: tabloda kapalı gelir, CSV'de ve süzgeçte ayrı sütundur; kişi "Tablo seçenekleri"nden açar.
  const tek = (anahtar: string, baslik: string, deger: (i: IsEmri) => string | number | null, ek: Partial<Sutun<Satir>> = {}): Sutun<Satir> => ({
    anahtar, baslik, ilkGizli: true, kartta: false, sirala: true, ...ek, csv: (s) => (s.is === null ? null : deger(s.is)), hucre: (s) => (s.is === null ? null : deger(s.is)),
  });
  const SAYI = { hizala: 'sag', mono: true, kirilmaz: true } as const;
  const zaman = (anahtar: 'baslama' | 'bitis' | 'planBaslangic' | 'planBitis', baslik: string): Sutun<Satir> => tek(anahtar, baslik, (i) => i[anahtar] ?? null, {
    kirilmaz: true, suzgecMetni: (s) => (s.is?.[anahtar] == null ? null : zamanMetni(s.is[anahtar])),
  });
  const zamanSutunu = (anahtar: 'baslama' | 'bitis' | 'planBaslangic' | 'planBitis', baslik: string): Sutun<Satir> => ({ ...zaman(anahtar, baslik), hucre: (s) => (s.is?.[anahtar] == null ? null : zamanMetni(s.is[anahtar])) });
  const planMetni = (i: IsEmri): string | null => (i.planPaylari !== undefined ? i.planPaylari.map((p) => `${p.kaynak.ad}: ${String(p.adet)}`).join(', ') : i.planlanan?.ad ?? null);
  const secilenMetni = (i: IsEmri): string | null => (fasonMu(i) || i.kontrolDisi === true ? yerMetni(i) : kaynakMetni(i));
  const degerler: Sutun<Satir>[] = ayrintili ? [
    { anahtar: 'zaman', baslik: 'Başlangıç – bitiş', kartta: true, kartTamSatir: true, kirilmaz: true, sirala: true, csv: false, siraDegeri: (s) => s.is?.baslama ?? s.is?.planBaslangic ?? null, suzgecsiz: true,
      hucre: (s) => (s.is === null ? null : <span className="tc-emir-yigin tc-iet-zaman">{zamanHucresi(s.is)}{oneriAl(s) !== null && <small>Öneri: {oneriAl(s)}</small>}</span>) },
    { anahtar: 'sure', baslik: 'Süre (ayar + adet)', kartta: true, kirilmaz: true, sirala: false, csv: (s) => (s.is === null ? null : sureOzeti(s.is)), hucre: (s) => (s.is === null ? null : sureOzeti(s.is)) },
    tek('secilen', 'Seçilen makine / kişi', secilenMetni), tek('planlanan', 'Planlanan makine / kişi', planMetni), tek('istasyon', 'İstasyon', (i) => i.istasyon?.ad ?? null),
    tek('hurda', 'Hurda', adimHurdasi, SAYI), tek('hatali', 'Hatalı', adimHatalisi, SAYI), tek('bekleyen', 'Bekleyen', adimBekleyeni, SAYI),
    zamanSutunu('baslama', 'Üretim başlangıcı'), zamanSutunu('bitis', 'Üretim bitişi'), zamanSutunu('planBaslangic', 'Planlanan başlangıç'), zamanSutunu('planBitis', 'Planlanan bitiş'),
  ] : [];
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'op', baslik: 'İş emri', sabit: 'sol', sirala: true, csv: (s) => `${s.is?.dal == null ? '' : `${s.is.dal.malzeme.kod ?? s.is.dal.malzeme.ad} `}${isi(s, s.adMetni)}`, hucre: isHucresi },
    { anahtar: 'durum', baslik: 'Durum', kartRozet: false, kartta: true, kartTamSatir: true, sirala: true, csv: (s) => { const x = statuAl(s); return ustKayit ? 'Partilerde' : x === null ? null : STATU[x].ad; }, hucre: durumHucresi },
    ...(ustKayit ? [] : [
      { anahtar: 'sonDurum', baslik: 'Son durum', kartta: true, kartTamSatir: true, csv: (s: Satir) => s.a?.sonDurum?.metin ?? null, hucre: notHucresi },
      { anahtar: 'hazirlik', baslik: 'Hazırlık', kartta: true, csv: (s: Satir) => { if (s.a === null) return null; const h = hazirlikOzeti(s.a, mg.acik); return `${String(h.hazir)}/${String(h.toplam)}`; }, hucre: hazirlikHucresi },
      { anahtar: 'kontrol', baslik: 'Kontrol', kartta: true, csv: (s: Satir) => { if (s.a === null) return null; const k = kontrolSayisi(s.a); return `${String(k.tamam)}/${String(k.toplam)}`; }, hucre: kontrolHucresi },
      { anahtar: 'saglam', baslik: 'Sağlam', hizala: 'sag' as const, kartta: true, kirilmaz: true, sirala: true, csv: (s: Satir) => (s.is === null ? s.a?.yapilan ?? null : adimSaglami(s.is)), hucre: saglamHucresi },
    ]),
    { anahtar: 'yer', baslik: 'Makine / kişi', kartta: true, kartTamSatir: true, sirala: true, csv: false, siraDegeri: (s) => (s.is === null ? s.yer : secilenMetni(s.is) ?? s.is.istasyon?.ad ?? null), suzgecsiz: ayrintili, hucre: yerHucresi },
    ...degerler,
    ...(smartesli ? [{ anahtar: 'smartes', baslik: 'SmartES', kartta: true, kartTamSatir: true, csv: (s: Satir) => (s.sm?.durum == null ? null : SMARTES_DURUM_ADI[s.sm.durum]),
      hucre: (s: Satir) => (eki.smartes.hata ? 'Okunamadı' : s.sm === null ? null : (
        <span className="tc-smartes-hucre tc-smartes-emir-liste">
          <SmartesAdimRozeti adim={s.sm} hata={false} emirId={emirId} />
          {s.sm.yazilamayan != null && <AdimYazilamayani yazilamayan={s.sm.yazilamayan} />}
        </span>
      )) }] : []),
    ...(veri.some((s) => menuAl(s).length > 0) ? [{ anahtar: 'islem', baslik: '', sabit: 'sag' as const, eylem: true, csv: false as const, hucre: (s: Satir) => {
      const m = menuAl(s);
      // Boş hücre çizgi yazmasın diye satırda işlem yoksa da kap çizilir.
      return <span className="tc-at-yuvalar">{m.length > 0 && <Menu etiket={`${isi(s, s.adMetni)} işlemleri`} ogeler={m} />}</span>;
    } }] : []),
  ];
  const izgara = useIzgaraListesi<Satir>({ anahtar: IZGARA, sutunlar, siraDegeri: SIRA_DEGERLERI, degerListesi: true, satirlar: gorunen });
  const genel = v === undefined ? [] : v.hazirlik.maddeler.filter((m) => !m.isEmriDuzeyi && mg.acik(m.madde) && ['tamam', 'eksik', 'muaf'].includes(m.durum));
  const duzenIs = duzenOp === null ? undefined : emir?.isEmirleri.find((x) => x.opNo === duzenOp);
  const acikSatir = acikAdim === null ? undefined : veri.find((s) => s.opNo === acikAdim.opNo) ?? { opNo: acikAdim.opNo, adMetni: acikAdim.ad, a: acikAdim, is: eki.satir(acikAdim.opNo).isEmri, sm: null };
  const pencereGirdisi = ((): PencereGirdisi | null => {
    if (acikSatir === undefined || acikAdim === null || v === undefined) return null;
    const { is, sm } = acikSatir;
    const a = acikAdim;
    const satir = veri.find((s) => s.opNo === a.opNo);
    const dalMalzemesi = is === null ? null : gruplar?.find((x) => x.isler.some((i) => i.id === is.id))?.malzeme ?? null;
    return {
      g: { emirId, a, is, isler: emir?.isEmirleri ?? [], adimlar, mg },
      hazirlik: {
        emirId, v, adim: a, bilgi: eki.satir(a.opNo), yer: null, baslangic: null, ek: null, odak: null, yazilir,
        muafVerir: islemler.includes('uretim-emirleri.hazirlik-muaf') && emirAcik, islemler, mg, smartesOkunamadi: eki.smartes.hata,
      },
      ad: isi({ opNo: a.opNo, is }, a.ad), emirNo: v.emirNo, parca: dalMalzemesi ?? v.urun, adet: v.adet, teslim: v.teslim,
      durum: (
        <>
          <StatuHucresi emirId={emirId} emirNo={v.emirNo} emirDurumu={v.durum} adim={a} yazilir={yazilir} ayrinti={<DurumAyrintisi a={a} is={is} sureOzet={null} />} />
          {(is?.eksikAltParcalar ?? []).map((p) => <Rozet key={p.ad} ton="uyari">{`Alt parça bekleniyor: ${p.ad} ${p.malzeme.kod ?? p.malzeme.ad}`}</Rozet>)}
        </>
      ),
      not: satir !== undefined && (a.sonDurum != null || yazilir) ? notHucresi(satir) : null,
      menu: satir === undefined ? [] : menuAl(satir).filter((m) => m.anahtar !== 'paket'), paket: paketYolu(a, islemler), smartes: sm?.durum == null ? null : SMARTES_DURUM_ADI[sm.durum],
      genelHazirlik: genel.length === 0 ? null : (
        <div className="tc-at-genel" role="group" aria-label="Emir geneli hazırlık">
          <b>Emir geneli</b>
          {genel.map((m) => {
            const x = halGorunumu(m.madde, m.durum);
            return <span key={m.madde} className="tc-at-genel-madde"><Rozet ton={x.ton}><Simge ad={x.simge} boyut="k" />{mg.kisa(m.madde, MADDE[m.madde].kisa)}</Rozet><small>{MADDE[m.madde].sahip}</small></span>;
          })}
        </div>
      ),
      isBekliyor: eki.adimli.isLoading,
    };
  })();
  const opSatiri = (s: Satir) => ({ opNo: s.opNo, no: s.is?.dal?.kaynakOpNo ?? s.opNo, ad: s.adMetni, a: s.a });
  const opGruplari: OpGrubu[] = gruplar === null ? [{ anahtar: '', baslik: null, isler: veri.map(opSatiri) }]
    : gruplar.map((x) => ({ anahtar: x.dal ?? '', baslik: <>{dalRozeti(x.dal)} <span>{(x.dal === null ? v?.urun : x.malzeme)?.ad}</span></>, isler: veri.filter((s) => s.parca === (x.dal ?? '')).map(opSatiri) }));
  const temizle = () => { filtreYaz(null); izgara.suzgeciTemizle(); };
  const sonOp = satirlar.at(-1)?.opNo ?? 0;
  const projeDagitir = islemler.includes('projeler.hazirlik-dagit') && emirAcik && !ustKayit;
  // Telefonda ayrı düğme satırı açmasın, iş emirleri ilk ekrana yaklaşsın diye ikisi de "Tablo seçenekleri" menüsündedir.
  const menudekiler = [
    ...(projeDagitir ? [{ anahtar: 'proje', baslik: 'Hazırlık projesi', simge: 'flag' as const, sec: () => { projeAcikYaz(true); } }] : []),
    ...(eklenebilir ? [{ anahtar: 'adim-ekle', baslik: 'Adım ekle', simge: 'plus' as const, sec: () => { ekleme.ac(sonOp); } }] : []),
  ];
  return (
    // Yakalama evresi: hücredeki düğmenin açtığı pencerelerin tıklaması da satıra kabarır; satırın kendi yerine basılıp basılmadığı buradan bilinir.
    <section className="tc-iet" aria-label="İş emirleri" onClickCapture={(o) => { basilan.current = o.target; }} onKeyDownCapture={(o) => { basilan.current = o.target; }}>
      {eki.durumOkur && eki.durum.isError && <DurumKutusu durum="hata" mesaj="Adım durumu alınamadı." yenile={eki.durum.refetch} />}
      {/* 3809: kontrol adımının tipi yoksa adım konamaz; sessiz atlanmaz. */}
      {(emir?.kontrolUyarilari ?? []).map((u) => <p key={u} className="tc-emir-not" role="status"><Simge ad="alert" boyut="k" /> {u}</p>)}
      {dis === undefined && okunuyor && <DurumKutusu durum="yukleniyor" />}
      {satirlar.length === 0 ? !okunuyor && <DurumKutusu durum="bos" mesaj="Bu emrin adımı yok." /> : (
        <Tablo<Satir>
          etiket="İş emirleri" sabitSira sikisik kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.opNo}
          {...(gruplar === null ? {} : { grup: { yol: (s: Satir) => (s.parca === null ? [] : [s.parca]), baslik: (yol: readonly string[]) => parcaBasligi(yol[0]) } })}
          {...(ustKayit ? {} : { satirSec: satirBasildi })}
          serit={(s) => { const x = statuAl(s); return x === null || ustKayit ? null : STATU[x].ton; }}
          satirTuru={(s) => { const x = statuAl(s); return x === null ? undefined : OBEK[x]; }}
          bosMesaj="Bu süzgece uyan iş emri yok." bosEylem={<Dugme simge="x" onClick={temizle}>Süzgeci temizle</Dugme>}
          siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
          arac={{
            sol: v === undefined || ustKayit ? undefined : (
              <ul className="tc-iet-suzgec" aria-label="Duruma göre süz">
                {OBEKLER.filter((o) => sayac(o.obek) > 0 || filtre === o.obek).map((o) => (
                  <li key={o.obek}><button type="button" aria-pressed={filtre === o.obek} onClick={() => { filtreYaz(filtre === o.obek ? null : o.obek); }}>{o.ad} <b>{sayac(o.obek)}</b></button></li>
                ))}
              </ul>
            ),
            ...(telefon ? { secenekler: menudekiler } : { sag: (
              <>
                {projeDagitir && <HazirlikProjesiDugmesi emirId={emirId} />}
                {eklenebilir && <Dugme simge="plus" onClick={() => { ekleme.ac(sonOp); }}>Adım ekle</Dugme>}
              </>
            ) }),
            gorunum: izgara.gorunum, csv: { ad: v === undefined ? 'is-emirleri' : `is-emirleri-${v.emirNo}` },
          }} />
      )}
      {pencereGirdisi !== null && pencere !== null && (
        <IsEmriPenceresi p={pencereGirdisi} gruplar={opGruplari} konu={pencere.konu} konuDegistir={(konu) => { pencereYaz({ ...pencere, konu }); }} sec={(opNo) => { pencereYaz({ ...pencere, opNo }); }} kapat={kapat} />
      )}
      {projeAcik && <HazirlikProjesiPenceresi emirId={emirId} kapat={() => { projeAcikYaz(false); }} />}
      {eki.pencere}
      {duzenlenir && duzenIs !== undefined && <IsEmriDuzenle emir={emir} isEmri={duzenIs} yetki={yetki} degisti={degisti} kapat={() => { duzenOpYaz(null); }} />}
    </section>
  );
}

// Sütundaki sayı: "7/9" ve ilk eksiğin kısa adı. Basılan alan hücrenin tamamıdır, basınca yalnız o konunun penceresi açılır.
function SayiDugmesi({ ad, hazir, toplam, ton, alt, simge, elle = false, ac }: {
  ad: string; hazir: number; toplam: number; ton: 'tamam' | 'uyari' | 'hata' | 'pasif'; alt: ReactNode; simge: 'alert' | 'list'; elle?: boolean; ac: () => void;
}) {
  const bos = toplam === 0;
  return (
    <button type="button" className="tc-iet-konu" data-ton={bos ? 'pasif' : ton} aria-haspopup="dialog" aria-label={`${ad}: ${bos ? 'madde yok' : `${String(hazir)} / ${String(toplam)}`}`} onClick={ac}>
      <span className="tc-iet-konu-sayi">
        {!bos && ton !== 'pasif' && <Simge ad={hazir === toplam ? 'check' : simge} boyut="k" />}
        <b>{bos ? YOK : `${String(hazir)}/${String(toplam)}`}</b>
        {elle && <small className="tc-dh-elle">elle</small>}
        <Simge ad="chev-down" boyut="k" />
      </span>
      {alt !== null && <small className="tc-iet-konu-alt">{alt}</small>}
    </button>
  );
}

// 3708: eksik zorunlu belgeyle muayene adımı bitmez; kontrol sütununda belli olur.
function EksikBelge({ emirId, isEmriId }: { emirId: number; isEmriId: number }) {
  const eksik = useMuayeneBelgeleri(emirId, isEmriId).data?.eksik.length ?? 0;
  return eksik > 0 ? <span className="tc-iet-uyari">{eksik} belge eksik</span> : null;
}

// Durum penceresinin başı; hücreyi okuyan herkes açar. Yalnız ipucunda duran bilgi kalmasın diye neden, süre ve üretim yeri burada düz yazılır.
function DurumAyrintisi({ a, is, sureOzet }: { a: Adim; is: IsEmri | null; sureOzet: ReactNode }) {
  const nedenler = isNedenleri(a);
  const sure = is === null ? null : sureOzeti(is);
  const degisim = is?.uretimYeriDegisimi ?? null;
  return (
    <>
      {nedenler.length > 0 && <ul className="tc-iet-nedenler" aria-label="Neden bekliyor">{nedenler.map((n) => <li key={n}>{n}</li>)}</ul>}
      {(sure !== null || degisim !== null) && (
        <dl className="tc-at-bilgi">
          {sure !== null && <><dt>Süre (ayar + adet)</dt><dd>{sure}</dd></>}
          {is !== null && degisim !== null && <><dt>Üretim yeri</dt><dd>{yerMetni(is)} · {degisim.kisi.ad} · {zamanMetni(degisim.zaman)}</dd></>}
        </dl>
      )}
      {sureOzet}
      {is?.karantinaGkk === true && (is.fason?.gonderilen ?? 0) > 0 && <FasonGkkOzeti isEmriId={is.id} />}
      {a.gecmis.length > 0 && (
        <details className="tc-at-katli">
          <summary>Elle değişiklik geçmişi ({a.gecmis.length})</summary>
          <ol className="tc-kapanis-defter">
            {a.gecmis.map((x, i) => (
              <li key={`${x.zaman}-${String(i)}`}><time dateTime={x.zaman}>{zamanMetni(x.zaman)}</time> {gecmisMetni(x)} · {x.kisiAdi ?? 'Kişi'}{x.not === null ? '' : ` · ${x.not}`}</li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
