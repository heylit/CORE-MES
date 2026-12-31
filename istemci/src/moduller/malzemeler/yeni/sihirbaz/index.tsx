import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DurumKutusu, Dugme, OnayPenceresi, icerikBasinaKaydir, useBildirim } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import * as S from '../sabitler/index.ts';
import { useKuralBaglami, type KuralBaglami } from '../kurallar/index.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { sonaEkle, useBirimSistemi, useSonKullanilanlar, useYarimAlternatif, useYarimTaslak, type YarimTaslak } from '../tercihler.ts';
import type { OrtakAlternatifKarti } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BirimKilidiPenceresi } from '../sayfa/BirimKilidi.tsx';
import type { KatalogKarti, Sablon } from '../tipler.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useKartlar, useSablonlar } from '../veri.ts';
import { AdimCubugu, adimlariKur } from './AdimCubugu.tsx';
import { standartTercihi } from '../standart-adlari.ts';
import { SihirbazBaglami, type EkranSecimi, type Sihirbaz } from './baglam.ts';
import { aileDegisinceGenel, aileDegisinceTicari, kopyala, useSihirbazDurumu, type Degistirici, type Taslak } from './durum.ts';
import { CizimRafi, useCizimYukleme } from './CizimRafi.tsx';
import type { BekleyenCizim } from './cizim-rafi.ts';
import { AdimGovdesi } from './adimlar/AdimGovdesi.tsx';
import { SAHIP_EKSIGI, sahibiEksikMi } from '../ortak/musteri-mali.tsx';
import { kartEksikleri, onayEksikSatirlari, ticariAdimiNo } from './bolum-degeri.ts';
import { TEK_SAYFA } from './duzen.ts';
import { TekSayfa } from './TekSayfa.tsx';
import { EKSEN_ADIM_ADLARI, EksenAdimi, adimDegerleri } from './eksenler.tsx';
import { KategoriUyarisi } from './adimlar/KategoriUyarisi.tsx';
import { hizmetKartiIstegi, kartAcildiDuyur } from '../../../satin-alma/disari.ts';
import { baslangicTaslagi, duzenlemeTaslagi, hizmetOnDolgu, metindenAcilis, kopyalaAcilisi, revizyonTaslagi, type Acilis } from './acilis.ts';
import { odakla, eksikleTaslakMi, useKaydet } from './kaydet.ts';
import { donusAdresi, rotayaDonus, ymOnDolgu } from './rota-donusu.ts';
import {
  ALTERNATIF, ALT_ADIM_ADLARI, ALT_YARDIM, alternatifEksigi, alternatifKayitEksigi, AlternatifAdimi, AlternatifBandi, alternatifBag, alternatifDegerleri,
} from './alternatif.tsx';
import { ORTAK_YARDIM, ortakListesi, OrtakAdimi, ortakTaslagi, useOrtakKaydet } from './ortak.tsx';
import './sihirbaz.css';
import './tek-sayfa.css';

const ACILIS_SORGUSU = ['kopya', 'tur', 'metin', 'revizyon', 'ana'] as const;

const SECIM_BOS: EkranSecimi = {
  baslangicMetni: '', kaliteArama: '', tumFormlar: false, tumSecenekler: false, sonKayit: null, cokluKayit: null, katUyari: null, olcuOnay: null,
};

// Yeni kart sihirbazı (envanter 2.1). Adres sorgusu: kart (düzenle, K6 a), kopya, tur. Malzeme şablonu yoktur (4520 a); kayıtlı şablonlar
// veritabanında kalır, kural bağlamı okur.
export function YeniKart(o: EkranOzellikleri) {
  const kartlar = useKartlar();
  const sablonlar = useSablonlar();
  if (kartlar.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kartlar.isError) return <DurumKutusu durum="hata" mesaj="Katalog okunamadı." />;
  return <SihirbazKabugu {...o} kartlar={kartlar.data} sablonlar={sablonlar.data?.sablonlar ?? []} />;
}

function SihirbazKabugu(o: EkranOzellikleri & { kartlar: readonly KatalogKarti[]; sablonlar: readonly Sablon[] }) {
  const { ortam, yetki, git, kartlar, sablonlar } = o;
  const oturum = useOturum();
  const [birim, birimYaz] = useBirimSistemi();
  const [cikis, cikisYaz] = useState(false);
  const kisiId = oturum.data?.id ?? 0;
  const kisiAd = oturum.data?.ad ?? '';
  const kisi = useMemo(() => ({ id: kisiId, ad: kisiAd }), [kisiId, kisiAd]);
  const b = useKuralBaglami({ ortam, kartlar, sablonlar, kisi, birim, yetki });
  const { bildir: bildirOrtak } = useBildirim();
  const bildir = useCallback((m: string, ton: 'tamam' | 'bilgi' | 'uyari' | 'hata' = 'bilgi') => bildirOrtak(ton, m), [bildirOrtak]);
  const [arama, aramaYaz] = useSearchParams();
  const konumBilgisi = useLocation();
  const konumDurumu: unknown = konumBilgisi.state;
  const [yarim, yarimYaz] = useYarimTaslak();
  const [yarimAlt, yarimAltYaz] = useYarimAlternatif();
  const [sonlar, sonlarYaz] = useSonKullanilanlar();
  const ilkMetin = useRef('');
  const [cizimler, cizimlerYaz] = useState<readonly BekleyenCizim[]>([]);
  const [cizimTazele, cizimTazeleYaz] = useState(0);
  const tazeleArttir = useCallback(() => { cizimTazeleYaz((n) => n + 1); }, []);

  // Açılışı adres belirler; adres yoksa yarım taslak sürer. Uygulanan sorgu (kart dışında) adresten silinir: sayfa
  // yenilenince yarım taslaktan devam edilir, aynı kopya ikinci kez kurulmaz. Sihirbaz açıkken gelen yeni sorgu
  // (katalogdan başka kartı düzenle, kopya, şablon) taslağı yeniden kurar.
  const acilisIletisi = useRef<string | null>(null);
  const durum = useSihirbazDurumu(() => {
    const a = acilisTaslagi(arama, kartlar, sablonlar, b, yarim, yarimAlt, konumDurumu);
    acilisIletisi.current = a.ileti;
    ilkMetin.current = a.baslangicMetni ?? '';
    return { taslak: K.standartlariDoldur(a.taslak, undefined, b), adim: a.adim };
  }, (t, adim) => { if (alternatifBag(t)) yarimAltYaz({ d: t, adim }); else yarimYaz({ d: t, adim }); });
  const [secim, secimYazHam] = useState<EkranSecimi>(() => ({ ...SECIM_BOS, baslangicMetni: ilkMetin.current }));
  const secimYaz = useCallback((s: Partial<EkranSecimi>) => { secimYazHam((e) => ({ ...e, ...s })); }, []);
  const { taslak: d, adim, degistir: hamDegistir, yenisiniKur: hamYenisiniKur, adimaGec } = durum;
  // Yeni kartta kimyasal ve mekanik standart her değişiklikten sonra sınıf, kalite ve forma göre tamamlanır (kurallar: standartlariDoldur).
  const bRef = useRef(b);
  bRef.current = b;
  const degistir = useCallback((fn: Degistirici) => {
    hamDegistir((t) => {
      const once = { cls: t.cls, form: t.form, grade: t.grade, standart: standartTercihi(t) };
      fn(t);
      t.opts = K.standartlariDoldur(t, once, bRef.current).opts;
    });
  }, [hamDegistir]);
  const yenisiniKur = useCallback((t: Taslak, a?: number) => { hamYenisiniKur(K.standartlariDoldur(t, undefined, bRef.current), a); }, [hamYenisiniKur]);

  // Sorgusuz adres yeni karttır: menüden ya da katalogdan "Yeni kart" yeniden istenince (adres aynı kalsa da) taslak
  // kayıtlı bir kartın kimliğini taşıyorsa bırakılır; yoksa yeni malzeme o karta değişiklik talebi olarak gider.
  const konum = konumBilgisi.key;
  const kimlik = useRef(d.id);
  kimlik.current = d.id;
  const oncekiKart = useRef<string | null | undefined>(undefined);
  const oncekiKonum = useRef(konum);
  // Uygulanan açılış sorgusu (adres girdisi + sorgu). Sorgunun adresten silinmesi bir geçiştir; o arada veri değişip etki yeniden
  // koşarsa aynı sorgu ikinci kez uygulanmaz (taslak yeniden kurulmaz, ileti tekrarlanmaz).
  const uygulananIstek = useRef<string | null>(null);
  useEffect(() => {
    // 4280: alternatif, kart gibi adreste kalır (yenilenince yarım alternatif sürer); değişince taslak yeniden kurulur.
    const kart = arama.get('kart') ?? (arama.has('alternatif') ? `alternatif:${arama.get('alternatif') ?? ''}:${arama.get('set') ?? ''}` : null)
      ?? (arama.has('ortak') ? `ortak:${arama.get('ortak') ?? ''}` : null);
    const uygulanan = ACILIS_SORGUSU.filter((k) => arama.has(k));
    const istek = uygulanan.length > 0 ? `${konum}?${uygulanan.map((k) => `${k}=${arama.get(k) ?? ''}`).join('&')}` : null;
    const ayniIstek = istek !== null && istek === uygulananIstek.current;
    uygulananIstek.current = istek;
    const yeniIstek = konum !== oncekiKonum.current && kart === null && uygulanan.length === 0 && !!kimlik.current;
    oncekiKonum.current = konum;
    if (oncekiKart.current === undefined) {
      if (acilisIletisi.current) bildir(acilisIletisi.current);
      acilisIletisi.current = null;
    } else if ((uygulanan.length > 0 && !ayniIstek) || (kart !== null && kart !== oncekiKart.current) || yeniIstek) {
      const a = acilisTaslagi(arama, kartlar, sablonlar, b, null, null, konumDurumu);
      yenisiniKur(a.taslak, a.adim);
      secimYazHam({ ...SECIM_BOS, baslangicMetni: a.baslangicMetni ?? '' });
      cizimlerYaz([]);
      if (a.ileti) bildir(a.ileti);
    }
    oncekiKart.current = kart;
    // `bolum` yalnız açılışta geçerlidir: adreste kalırsa sayfa yenilenince kişi sonradan geçtiği adımdan geri atılır.
    if (uygulanan.length > 0 || arama.has('bolum')) {
      const yeni = new URLSearchParams(arama);
      [...uygulanan, 'bolum'].forEach((k) => { yeni.delete(k); });
      aramaYaz(yeni, { replace: true });
    }
  }, [arama, konum, konumDurumu, aramaYaz, bildir, kartlar, sablonlar, b, yenisiniKur]);

  const kok = useRef<HTMLDivElement>(null);
  const sayi = useMemo(() => adimlariKur(d, b).length, [d, b]);
  const etkinAdim = Math.min(adim, sayi - 1);
  const eksenli = !K.isGen(d, b);
  const alternatif = alternatifBag(d);
  const adimlar = useMemo(() => {
    const degerler = alternatif ? alternatifDegerleri(d, b, alternatif, kartlar) : eksenli ? adimDegerleri(d, b) : [];
    const adlar = alternatif ? ALT_ADIM_ADLARI : EKSEN_ADIM_ADLARI;
    return adimlariKur(d, b, etkinAdim).map((x, i) => (eksenli ? { ...x, ad: adlar[i] ?? x.ad, deger: degerler[i] } : x));
  }, [d, b, etkinAdim, eksenli, alternatif, kartlar]);
  const son = adimlar.length - 1;

  const tek = TEK_SAYFA && !alternatif;
  // Tek sayfada açık bölüm taslağın adımıdır; başlığına yeniden basılan bölüm kapanır.
  const [kapali, kapaliYaz] = useState<number | null>(null);
  const acikBolum = kapali === etkinAdim ? null : etkinAdim;
  const adimaGit = (i: number) => {
    if (i < 0 || i > son || !K.canGo(d, i, b)) return;
    kapaliYaz(null);
    adimaGec(i);
    if (!tek) icerikBasinaKaydir(kok.current, 'smooth');
  };

  const sonaKoy = (fam: string, cls: string | null, grade: string) => {
    if (!grade || grade === '__ozel') return;
    const c = cls ?? K.clsOfGrade(fam, grade, b) ?? '';
    sonlarYaz(sonaEkle(sonlar, { fam, cls: c, grade }, Date.now()));
  };

  // Prototipte `selectGrade`: aile değişirse taslak yeniden kurulur (tedarikçi, tedarik tipi, not ve ERP kodu korunur); kalite değişirse
  // elle değiştirilen teknik değerler sıfırlanır.
  const kaliteSec = (fam: string, cls: string | null, kod: string, gidilen?: number) => {
    let y: Taslak = kopyala(d);
    if (fam !== y.fam) {
      const bos = K.newDraft(b);
      y = { ...bos, fam, id: d.id, standart: d.standart };
      y.com = aileDegisinceTicari(d.com, bos.com, !!d.id);
      y.g = aileDegisinceGenel(d.g, bos.g);
      bildir(`Aile ${b.t.FAMS[fam]?.ad ?? fam} olarak değişti.`);
    }
    const ovVardi = Object.keys(y.ov).length > 0 && y.grade !== kod;
    if (y.grade !== kod) y.stds = [];
    y.cls = kod === '__ozel' ? (y.cls ?? Object.keys(b.t.FAMS[fam]?.classes ?? {})[0] ?? null) : (cls ?? K.clsOfGrade(fam, kod, b));
    y.grade = kod;
    if (ovVardi) {
      y.ov = {};
      bildir('Kalite değişti; değiştirdiğin teknik değerler sıfırlandı.');
    }
    if (kod !== '__ozel') {
      secimYaz({ kaliteArama: '' });
      sonaKoy(fam, y.cls, kod);
      if (!y.id) y = K.varsayilanlariUygula(y, b);
      y = K.standartlariDoldur(y, { cls: d.cls, form: d.form, grade: d.grade, standart: standartTercihi(d) }, b);
    }
    yenisiniKur(y, gidilen);
    if (kod === '__ozel') odakla('tc-my-ozel-ad');
  };

  // Prototipte `resetDraft`: düzenlenen kartın adresi de bırakılır.
  const sifirla = () => {
    yenisiniKur(K.newDraft(b), 0);
    secimYazHam(SECIM_BOS);
    cizimlerYaz([]);
    if (arama.has('kart')) aramaYaz(new URLSearchParams(), { replace: true });
  };

  const s: Sihirbaz = {
    ...o, tekSayfa: tek, taslak: d, adim: etkinAdim, b, kartlar, degistir, yenisiniKur, adimaGec: adimaGit, secim, secimYaz, bildir,
    kartiAc: (k) => { git.katalog(k); },
    kurVeGit: (y, i) => { yenisiniKur(y, i); },
    kaliteSec, sifirla, sonKullanilanlar: sonlar, sonaKoy, cizimler, cizimlerYaz, cizimTazele,
  };
  useCizimYukleme({ taslak: d, kartlar, cizimler, cizimlerYaz, bildir, tazeleArttir });
  const rotaDonusu = rotayaDonus(arama.get('donus'));
  // Kayıt her bölümden yapılabilir; sonucu (bant, çizim ekleme) özet bölümündedir, kayıttan sonra o açılır.
  const kaydetSecimYaz = (x: Partial<EkranSecimi>) => {
    secimYaz(x);
    if (tek && (x.sonKayit || x.cokluKayit)) adimaGit(son);
  };
  const kaydet = useKaydet({ ...s, secimYaz: kaydetSecimYaz }, adimlar, rotaDonusu !== null);
  const yonlendir = useNavigate();
  const ortakKaydet = useOrtakKaydet(bildir, () => { yarimAltYaz(null); void yonlendir(ortakListesi()); }, () => {
    degistir((t) => { const a = alternatifBag(t); if (a?.ortak) t[ALTERNATIF] = { ...a, ortak: { ...a.ortak, genisSor: true } }; });
  });
  // 4352: rotadan açılan YM kaydedilince rotaya döner; adımın çıktısını rota bağlar ve bildirimi o verir.
  useEffect(() => {
    if (secim.sonKod && rotaDonusu !== null) void yonlendir(donusAdresi(rotaDonusu, secim.sonKod));
  }, [secim.sonKod, rotaDonusu, yonlendir]);
  // Talepten istenen hizmet kartı bir kez duyurulur: aynı sekmede sonra açılan başka kart o kaleme gitmez.
  const talepKalemi = arama.get('kalem');
  const duyurulan = useRef<string | null>(null);
  useEffect(() => {
    if (!secim.sonKod || talepKalemi === null || duyurulan.current === talepKalemi || d.tur !== 'hizmet') return;
    duyurulan.current = talepKalemi;
    kartAcildiDuyur({ kalem: talepKalemi, kod: secim.sonKod, ad: K.finalAd(d, b), birim: K.finalBirim(d, b) });
    bildir(`${secim.sonKod} talep formundaki kaleme gönderildi; talebe kendi sekmesinden devam edin.`, 'tamam');
  }, [secim.sonKod, talepKalemi, d, b, bildir]);
  const ortak = alternatif?.ortak !== undefined;
  // 4629: malzemenin alternatifi sihirbazda değil, Alternatifler sekmesindeki tek ekran formdadır; eski adres oraya gider.
  const altKimlik = arama.get('alternatif');
  useEffect(() => {
    if (altKimlik === null) return;
    const k = kartlar.find((x) => x.kimlik === altKimlik);
    if (k) { git.katalog(k.kimlik, 'teknik'); return; }
    bildir('Alternatif açılamadı: ana kart katalogda yok.', 'hata');
    git.katalog();
  }, [altKimlik, kartlar, bildir, git]);

  const ileri = () => {
    if (alternatif) {
      const ae = etkinAdim === son ? alternatifKayitEksigi(alternatif) : alternatifEksigi(alternatif);
      if (ae !== null) { bildir(ae); return; }
    }
    if (etkinAdim === son && alternatif) { if (ortak) ortakKaydet.calistir(d, alternatif); return; }
    if (etkinAdim === son) { void kaydet.calistir(); return; }
    const e = eksikMetni(etkinAdim, d, b);
    if (e !== null) {
      bildir(e);
      return;
    }
    adimaGit(etkinAdim + 1);
  };

  const varyantSayisi = K.variantList(d, b).filter((v) => !K.dimsErr(v, b)).length;
  const kayitli = d.id ? kartlar.find((x) => x.kimlik === d.id)?.kayit ?? null : null;
  const onaydaMi = kayitli !== null && K.onayDurum(kayitli, b) === 'onayda';
  const taslakKalir = eksikleTaslakMi(d, kayitli, b);
  const onayEksikleri = onayEksikSatirlari(d, b);
  const kaydetMetni = ortak ? 'Ortak kartı kaydet' : alternatif ? 'Alternatifi kaydet' : taslakKalir ? 'Taslak olarak kaydet' : d.id ? 'Değişiklikleri kaydet' : varyantSayisi ? `${Math.min(varyantSayisi, S.VMAX)} varyantı kataloğa kaydet` : 'Kataloğa kaydet';
  const eksik = alternatif ? (etkinAdim === son ? alternatifKayitEksigi(alternatif) : alternatifEksigi(alternatif)) : etkinAdim === son ? null : eksikMetni(etkinAdim, d, b);
  const eksikler = [...kartEksikleri(d, b, son, (i) => eksikMetni(i, d, b)), ...(onaydaMi ? onayEksikleri : []), ...(sahibiEksikMi(d, kartlar) ? [{ no: ticariAdimiNo(d, b, adimlar), metin: SAHIP_EKSIGI }] : [])]
    .sort((x, y) => x.no - y.no);
  const orta = ortak ? alternatif.ad.trim() || 'Yeni ortak kart' : alternatif ? `${alternatif.anaKod} alternatifi` : ortaSatir(d, b);
  const SD = adimlar[etkinAdim];

  const ustBaslik = ortak ? 'Ortak kart' : alternatif ? 'Alternatif' : d.id ? 'Kartı düzenle' : 'Yeni malzeme';

  // 4715: hammadde ve öteki türler tek sayfadır (TekSayfa). Adımlı düzen yalnız ortak kart kipinde çizilir:
  // 4520 a: üst satır başlık, ASTM / EN (tek yer), birim ve Vazgeç; genişte adımlar solda dikey liste (her adımın altında seçimi),
  // dar ekranda üstte "Adım n/N" seçici; en altta yapışık Geri | Özete geç | İleri. Seçimler satırı yoktur, seçim adım listesindedir.
  return (
    <SihirbazBaglami.Provider value={s}>
      <div className={tek ? 'tc-my tc-my-tek' : 'tc-my'} ref={kok}>
        <header className="tc-my-ust">
          <h1 className="tc-my-ust-baslik">{ustBaslik}</h1>
          <div className="tc-my-ust-sag">
            {!alternatif && (!K.isGen(d, b) || d.tur === 'hizmet') && (
              <div className="tc-myeni-araclar" role="group" aria-label="Bu kartta durum ve işlem adlarının standardı">
                <span className="tc-my-ust-etiket" data-uzun="" aria-hidden="true">Ad ve standart gösterimi</span>
                {(['astm', 'en'] as const).map((x) => (
                  <button
                    key={x} type="button" aria-pressed={standartTercihi(d) === x} onClick={() => { degistir((t) => { t.standart = x; }); }}
                    title={standartIpucu(x, standartTercihi(d))}
                  >{x === 'astm' ? 'ASTM' : 'EN'}
                  </button>
                ))}
              </div>
            )}
            <div className="tc-myeni-araclar" role="group" aria-label="Birim sistemi">
              {tek && <span className="tc-my-ust-etiket" aria-hidden="true">Birim</span>}
              <button type="button" aria-pressed={birim === 'met'} onClick={() => { birimYaz('met'); }}>mm, kg</button>
              <button type="button" aria-pressed={birim === 'imp'} onClick={() => { birimYaz('imp'); }}>in, lb</button>
            </div>
            <Dugme simge="x" onClick={() => { cikisYaz(true); }}>Vazgeç</Dugme>
          </div>
        </header>
        {tek ? (
          <TekSayfa
            adimlar={adimlar} acik={acikBolum} eksikler={eksikler} onayEksikleri={onaydaMi ? [] : onayEksikleri} taslakKalir={taslakKalir} baslik={orta}
            ac={adimaGit} basliga={(i) => { if (i === acikBolum) kapaliYaz(i); else adimaGit(i); }} sonraki={ileri}
            kaydet={() => { void kaydet.calistir(); }} kaydetMetni={kaydet.suruyor ? kaydet.ilerleme ?? 'Kaydediliyor' : kaydetMetni} suruyor={kaydet.suruyor}
          />
        ) : (
          <>
            <AdimCubugu adimlar={adimlar} etkin={etkinAdim} git={adimaGit} />
            <section className="tc-my-govde" aria-labelledby="tc-my-adim-baslik">
              <header className="tc-my-adim-ust">
                <h2 id="tc-my-adim-baslik">{SD?.ad}</h2>
                {alternatif ? <p className="tc-my-yardim">{(ortak ? ORTAK_YARDIM : ALT_YARDIM)[etkinAdim]}</p> : SD?.help && <p className="tc-my-yardim">{SD.help}</p>}
              </header>
              {alternatif && <AlternatifBandi />}
              <KategoriUyarisi />
              {ortak ? <OrtakAdimi /> : alternatif ? <AlternatifAdimi /> : eksenli ? <EksenAdimi /> : <AdimGovdesi />}
              {!alternatif && <CizimRafi serit />}
            </section>
            <nav className="tc-my-alt" aria-label="Sihirbaz">
              <Dugme simge="back" aria-label="Geri" onClick={() => { adimaGit(etkinAdim - 1); }} disabled={etkinAdim === 0}><span className="tc-my-alt-geri">Geri</span></Dugme>
              <span className="tc-my-alt-orta" aria-live="polite">
                {orta && <span className="tc-my-alt-kod">{orta}</span>}{orta && eksik && <span className="tc-my-alt-ayrac"> · </span>}{eksik && <b className="tc-my-alt-eksik">{eksik}</b>}
              </span>
              {/* Zorunlu adımlar tamamsa isteğe bağlı adımlar atlanıp Özet'e gidilir; kayıt yine Özet'te kontrolden sonra. */}
              {etkinAdim > 1 && etkinAdim < son && K.canGo(d, son, b) && <Dugme onClick={() => { adimaGit(son); }}>Özete geç</Dugme>}
              {etkinAdim === son
                ? (ortak ? yetki.tanimYaz : yetki.yaz) && <Dugme tur="birincil" simge="check" onClick={ileri} yukleniyor={kaydet.suruyor || ortakKaydet.suruyor}>{kaydet.suruyor ? kaydet.ilerleme ?? 'Kaydediliyor' : kaydetMetni}</Dugme>
                : <Dugme tur="birincil" onClick={ileri}>İleri</Dugme>}
            </nav>
          </>
        )}
        <OnayPenceresi
          acik={cikis} baslik={`${ustBaslik} kapatılsın mı?`} onayMetni="Kataloğa dön"
          onayla={() => { cikisYaz(false); git.katalog(); }} vazgec={() => { cikisYaz(false); }}
        >
          <p>Yarım kalan kart bu tarayıcıda saklanır; Yeni malzeme ile kaldığın yerden sürdürürsün. Kayıt yapılmaz.</p>
        </OnayPenceresi>
        <BirimKilidiPenceresi
          kilit={secim.birimKilidi ?? null} kapat={() => { secimYaz({ birimKilidi: null }); }}
          geriAl={() => {
            const eski = secim.birimKilidi?.eski;
            if (eski !== undefined) degistir((t) => { t.com.birim = eski; });
            secimYaz({ birimKilidi: null });
          }}
          {...(d.id ? { yeniKart: () => { secimYaz({ birimKilidi: null }); git.yeniKart({ kopya: d.id! }); } } : {})}
        />
      </div>
    </SihirbazBaglami.Provider>
  );
}

// Adımı geçmek için eksik olan; tamamsa null. İleri'de bildirilir, alt çubukta yazar.
function eksikMetni(adim: number, d: Taslak, b: KuralBaglami): string | null {
  if (K.stepOk(adim, d, b)) return null;
  if (K.isGen(d, b)) return adim === 0 ? 'Bir kategori seç.' : `Zorunlu alanı doldur: ${K.gEksik(adim, d, b)}.`;
  if (adim === 0) return 'Bir malzeme ailesi seç.';
  if (adim === 1) return d.grade === '__ozel' ? 'Özel kaliteye bir ad ver.' : 'Bir kalite seç.';
  return K.dimsErr(d, b) || 'Zorunlu alanları doldur.';
}

// ASTM / EN düğmesinin ipucu: seçim durum ve işlem adlarını, kalite adını (ASTM karşılığı olan kalitelerde), norm sırasını, açıklamayı ve Logo adını belirler.
function standartIpucu(x: 'astm' | 'en', secili: 'astm' | 'en' | null): string {
  const ne = 'Durum ve işlem adları, kalite adı, norm sırası, açıklama ve Logo adı';
  const tek = `${ne} ${x === 'astm' ? 'ASTM' : 'EN'} adıyla yazılır.`;
  return secili === null ? `${tek} Bu kartta standart seçilmedi: seçilene kadar kart bugünkü adlarıyla kalır; seçince adlar değişir ve Logo adı güncellenebilir.` : tek;
}

// Alt çubuğun ortası: kod ve varyant; henüz seçim yoksa null (yerine eksik yazar).
function ortaSatir(d: Taslak, b: KuralBaglami): string | null {
  if (K.isGen(d, b)) return K.stepOk(0, d, b) ? `${K.finalKod(d, b)}  ${K.finalAd(d, b) || ''}` : null;
  if (!d.fam) return null;
  const vn = K.variantList(d, b).length;
  return vn ? `${vn} varyant: ${K.variantSummary(d, b)}` : K.finalKod(d, b);
}

function acilisTaslagi(
  arama: URLSearchParams, kartlar: readonly KatalogKarti[], sablonlar: readonly Sablon[], b: KuralBaglami, yarimHam: YarimTaslak | null,
  yarimAltHam: YarimTaslak | null, durum: unknown,
): Acilis {
  const yarim = yarimHam && !alternatifBag(yarimHam.d as Taslak) ? { taslak: yarimHam.d as Taslak, adim: yarimHam.adim } : null;
  // Ana kart yoksa ya da hammadde değilse sihirbaz kataloğa döner (kabuk); yeni kartın yarım taslağı bozulmasın diye o açık tutulur.
  const bozukAlternatif = (): Acilis => (yarim && !yarim.taslak.id ? { taslak: kopyala(yarim.taslak), adim: yarim.adim, ileti: null } : baslangicTaslagi(b, null));
  const bul = (k: string | null) => (k === null ? undefined : kartlar.find((x) => x.kimlik === k));
  const kart = bul(arama.get('kart'));
  if (kart) {
    // Aynı kartın yarım düzenlemesi sürüyorsa o açılır (sayfa yenilendi); yoksa kayıtlı kart.
    const a = yarim && yarim.taslak.id === kart.kimlik ? { ...yarim, ileti: null } : duzenlemeTaslagi(kart, b);
    const bolum = Number.parseInt(arama.get('bolum') ?? '', 10);
    // Hammaddede ileri adım önceki seçimlerle çizilir; öteki türlerde eksik zorunlu alan başka bölümü düzenlemeye engel değildir.
    const acilir = bolum >= 0 && bolum < adimlariKur(a.taslak, b).length && (K.isGen(a.taslak, b) || K.canGo(a.taslak, bolum, b));
    return acilir ? { ...a, adim: bolum } : a;
  }
  const revizyon = bul(arama.get('revizyon'));
  const ana = bul(arama.get('ana'));
  if (revizyon && ana) return revizyonTaslagi(revizyon, ana, b);
  // Eski alternatif adresi karta yönlenir (yukarıdaki etki); o ana kadar yeni kartın yarımı bozulmaz.
  if (arama.get('alternatif') !== null) return bozukAlternatif();
  const ortakNo = arama.get('ortak');
  if (ortakNo !== null) {
    // 4280 D6b: ortak kart. Aynı kartın yarımı sürüyorsa o açılır; düzenlenecek kart Ortak kartlar listesinden adres durumuyla gelir.
    const yb = yarimAltHam ? alternatifBag(yarimAltHam.d as Taslak) : null;
    if (yarimAltHam && yb?.ortak && String(yb.ortak.id ?? 'yeni') === ortakNo) return { taslak: yarimAltHam.d as Taslak, adim: yarimAltHam.adim, ileti: null };
    if (ortakNo === 'yeni') return ortakTaslagi(b, kartlar, null);
    const kayit = (durum as { ortakKart?: OrtakAlternatifKarti } | null)?.ortakKart;
    if (kayit && String(kayit.id) === ortakNo) return ortakTaslagi(b, kartlar, kayit);
    return { ...ortakTaslagi(b, kartlar, null), ileti: 'Düzenlenecek ortak kart bulunamadı; yeni ortak kart açıldı. Ortak kartlar listesinden Düzenle ile açın.' };
  }
  const kopya = bul(arama.get('kopya'));
  if (kopya) return kopyalaAcilisi(kopya, b);
  const tur = arama.get('tur');
  const metin = arama.get('metin')?.trim() ?? '';
  if (tur !== null || metin !== '') {
    const a = baslangicTaslagi(b, tur);
    ymOnDolgu(a.taslak, arama, kartlar, K.turAlanlari('yarimamul', b).find((x) => x.k === 'tip')?.opts ?? []);
    hizmetOnDolgu(a, hizmetKartiIstegi(arama));
    return metin === '' ? a : metindenAcilis(a, metin, b);
  }
  // Düzenlenecek kart listede yoksa (iptal edildi ya da kimlik yanlış) yarım taslak kullanılmaz; boş kart açılır.
  if (arama.get('kart') !== null) return { ...baslangicTaslagi(b, null), ileti: 'Kart katalogda bulunamadı; yeni kart açıldı.' };
  // Kayıtlı kartın yarım düzenlemesi yalnız kendi adresinde (`kart`) sürer; sorgusuz adreste yalnız yeni kartın taslağı sürer.
  if (yarim && !yarim.taslak.id) return { taslak: kopyala(yarim.taslak), adim: yarim.adim, ileti: null };
  return baslangicTaslagi(b, null);
}
