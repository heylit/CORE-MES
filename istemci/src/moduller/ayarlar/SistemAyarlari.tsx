import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parsePath, useLocation, useNavigate, type To } from 'react-router-dom';
import { AramaKutusu, Bant, Dugme, DurumKutusu, MerkezBaglantisi, Simge } from '../../ortak/arayuz/index.ts';
import { ayarEkranlari, type AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ayarAra, dizinKur } from './ayar-arama.ts';
import { degistirilmisMi } from './ayar-yazisi.ts';
import { AyarSatiri } from './AyarSatiri.tsx';
import { panelYazdiMi } from './AyarPanelleri.tsx';
import { KaydedilmemisKorumasi, useAyrilma } from './kaydedilmemis.tsx';
import { KonuKarti, type Vurgu } from './KonuKarti.tsx';
import { AYAR_YAZMA, useAyarKaydi, type AyarKaydi } from './useAyarKaydi.tsx';
import {
  BOLUMLER, KUMELER, adrestekiSecim, ayarlariGorur, gorunenBolumler, paneldeMi, panelGorunur, secimSorgusu, yerlestir, type Bolum, type Konu, type Yer, type Yerlesim,
} from './yerlesim.ts';
import './ayarlar.css';
import './ayar-duzeni.css';

const BAGLANTI_ADI = { logo: 'Logo', smartes: 'SmartES' } as const;
const baglantiBolumuMu = (b: string): b is keyof typeof BAGLANTI_ADI => b in BAGLANTI_ADI;

// Bölüm açılınca hangi konular açık gelir: tek konu ya da ayar satırı olan ilk konu; kısa bölümde satırlı konuların hepsi.
function ilkAcik(konu: Konu, konular: readonly Konu[]): boolean {
  if (konular.length === 1) return true;
  if ((konu.ayarlar?.length ?? 0) === 0) return false;
  return konular[0] === konu || konular.filter((k) => k.panel === undefined && k.ekran === undefined).length <= 3;
}

function KapaliBaglantiBandi({ bolum, kayit }: { bolum: string; kayit: AyarKaydi }) {
  if (!baglantiBolumuMu(bolum) || kayit.ayarlar.get(`${bolum}.baglanti`)?.deger !== false) return null;
  return <Bant ton="bilgi">{BAGLANTI_ADI[bolum]} bağlantısı kapalı. Aşağıdakiler hazırlanabilir, bağlantı açılınca çalışır.</Bant>;
}

interface Bulunan { anahtar: string; yer: Yer }
const SONUC_SINIRI = 25;

// Arama ve "Değiştirilenler" listesi: ayar yerinde değişir; kendi ekranında değişen ayar oraya götürür.
function Sonuclar({ bulunanlar, kayit, islemler, ekranlar, git }: {
  bulunanlar: readonly Bulunan[]; kayit: AyarKaydi; islemler: readonly string[]; ekranlar: readonly AyarEkrani[]; git: (yer: Yer, ayar: string | null) => void;
}) {
  const [hepsi, hepsiYaz] = useState(false);
  const gruplar = new Map<string, { yer: Yer; ayarlar: string[] }>();
  for (const { anahtar, yer } of hepsi ? bulunanlar : bulunanlar.slice(0, SONUC_SINIRI)) {
    const g = gruplar.get(yer.konu.anahtar);
    if (g) g.ayarlar.push(anahtar); else gruplar.set(yer.konu.anahtar, { yer, ayarlar: [anahtar] });
  }
  return (
    <>
      {[...gruplar.values()].map(({ yer, ayarlar }) => (
        <section key={yer.konu.anahtar} className="tc-ayd-konu" data-acik="true">
          <p className="tc-ayd-kirinti"><button type="button" className="tc-ayd-baglanti" onClick={() => { git(yer, null); }}>{yer.bolum.ad} › {yer.konu.ad}</button></p>
          <ul className="tc-ayd-liste" aria-label={`${yer.bolum.ad}, ${yer.konu.ad}`}>
            {ayarlar.map((a) => {
              const ayar = kayit.ayarlar.get(a);
              const kendiEkraninda = ayar !== undefined && paneldeMi(yer.konu, ayar) && panelGorunur(yer.konu, islemler, ekranlar);
              return <AyarSatiri key={a} anahtar={a} kayit={kayit} tamAd ekraninaGit={kendiEkraninda ? () => { git(yer, a); } : undefined} />;
            })}
          </ul>
        </section>
      ))}
      {!hepsi && bulunanlar.length > SONUC_SINIRI && <Dugme onClick={() => { hepsiYaz(true); }}>Kalan {bulunanlar.length - SONUC_SINIRI} ayarı göster</Dugme>}
    </>
  );
}

// Sayfanın görünürlüğü `sayfa.ayarlar`dır; her konu eski yerindeki işlemiyle görünür. Bölüm ve konu yalnız düzendir: her parça kendi
// ucunu okur ve yazar. Seçili yer adrestedir; yenileme, geri ve ileri tuşu aynı yere getirir.
export function SistemAyarlari({ ekranlar = ayarEkranlari }: { ekranlar?: readonly AyarEkrani[] }) {
  // Bölüm değişince ve arama kapanınca kutular kalkar; aynı bölümün içindeki adres değişimi onları yerinde bırakır.
  const kaldirir = useRef<(hedef: To) => boolean>(() => true);
  return <KaydedilmemisKorumasi adreseBagli={(hedef) => kaldirir.current(hedef)}><AyarSayfasi ekranlar={ekranlar} kaldirir={kaldirir} /></KaydedilmemisKorumasi>;
}

function AyarSayfasi({ ekranlar, kaldirir }: { ekranlar: readonly AyarEkrani[]; kaldirir: { current: (hedef: To) => boolean } }) {
  const istemci = useQueryClient();
  const ayril = useAyrilma();
  const konum = useLocation();
  const gezin = useNavigate();
  const islemler = useOturum().data?.islemler;
  const { kayit, liste, pencere } = useAyarKaydi();
  const [ara, araYaz] = useState('');
  const [yalnizDegisen, yalnizDegisenYaz] = useState(false);
  const [acikKonular, acikKonularYaz] = useState<Readonly<Record<string, boolean>>>({});
  const kok = useRef<HTMLDivElement>(null);

  const yerlesim: Yerlesim = useMemo(() => yerlestir(liste.data?.ayarlar ?? [], ekranlar), [liste.data, ekranlar]);
  const bolumler = useMemo(() => gorunenBolumler(yerlesim.bolumler, islemler ?? [], ekranlar), [yerlesim, islemler, ekranlar]);
  const dizin = useMemo(() => dizinKur(liste.data?.ayarlar ?? [], yerlesim.yer, bolumler), [liste.data, yerlesim, bolumler]);
  const secim = useMemo(() => adrestekiSecim(new URLSearchParams(konum.search), yerlesim), [konum.search, yerlesim]);

  const istenen = bolumler.find((b) => b.anahtar === secim.bolum);
  const secili = istenen ?? bolumler[0];
  const konu = istenen?.konular.find((k) => k.anahtar === secim.konu);
  const listeBekleniyor = liste.isPending && liste.fetchStatus !== 'idle';
  // Eski ya da elle yazılmış adres görülemeyen bir yeri gösteriyorsa kişi neden başka yere geldiğini okur.
  const bulunamadi = !listeBekleniyor && ((secim.bolum !== null && istenen === undefined) || (secim.konu !== null && konu === undefined) || (secim.ayar !== null && konu === undefined) || (secim.eski && secim.bolum === null));

  // Yeni gidiş (bağlantı, Ctrl K, geri tuşu) aramayı kapatır ve gösterdiği konuyu açar. Panelin kendi adres yazımı gidiş değildir.
  // Ayarın konusu liste gelince bilinir; konu o zaman açılır.
  // Kendiliğinden açık gelen konular bölüme girişte belirlenir: aynı bölümde adrese konu yazılınca (modül ekranı açılınca yazar) kapanmazlar,
  // yoksa orada yazılıp kaydedilmeyen değer sorulmadan silinirdi.
  const [gorulen, gorulenYaz] = useState<{ gidis: string | null; konu: string | null; bolum: string | null; ilkler: boolean }>({ gidis: null, konu: null, bolum: null, ilkler: true });
  const gidis = panelYazdiMi(konum.state) ? gorulen.gidis ?? konum.key : konum.key;
  const girilen = listeBekleniyor ? null : secili?.anahtar ?? null;
  if (gidis !== gorulen.gidis || secim.konu !== gorulen.konu || girilen !== gorulen.bolum) {
    gorulenYaz({ gidis, konu: secim.konu, bolum: girilen, ilkler: secim.konu === null || (girilen !== null && girilen === gorulen.bolum && gorulen.ilkler) });
    if (gidis !== gorulen.gidis) { araYaz(''); yalnizDegisenYaz(false); }
    if (secim.konu !== null) { const acilan = secim.konu; acikKonularYaz((o) => ({ ...o, [acilan]: true })); }
  }
  const vurgu: Vurgu | null = konu === undefined ? null : { gidis, ayar: secim.ayar };

  // Eski adres yenisine çevrilir ki yer imi, paylaşılan bağlantı ve modül ekranının kendi sorgusu karışmasın.
  const { eski, bolum: eskiBolum, konu: eskiKonu } = secim;
  useEffect(() => {
    if (eski && eskiBolum !== null) void gezin({ search: new URLSearchParams(secimSorgusu({ bolum: eskiBolum, konu: eskiKonu })).toString() }, { replace: true, state: { ayarPaneli: true } });
  }, [eski, eskiBolum, eskiKonu, gezin]);

  const aramada = ara.trim() !== '' || yalnizDegisen;
  useEffect(() => {
    kaldirir.current = (hedef) => {
      const h = typeof hedef === 'string' ? parsePath(hedef) : hedef;
      const yeni = adrestekiSecim(new URLSearchParams(h.search), yerlesim).bolum;
      return aramada || (bolumler.find((b) => b.anahtar === yeni) ?? bolumler[0])?.anahtar !== secili?.anahtar;
    };
  }, [kaldirir, aramada, yerlesim, bolumler, secili]);

  // Satırdan yazılan ayarın yeni değeri zaten gelir. Kendi ekranında kaydedilen ayar (üretim kuralları, raf kodlama, mesai) aramada ve sayılarda da yeni değeriyle görünsün.
  const panelliBolum = secili?.konular.some((k) => (k.paneldeki?.length ?? 0) > 0) === true;
  useEffect(() => {
    if (!panelliBolum || islemler?.includes('ayarlar.yaz') !== true) return undefined;
    return istemci.getMutationCache().subscribe((olay) => {
      if (olay.type === 'updated' && olay.action.type === 'success' && olay.mutation.options.mutationKey !== AYAR_YAZMA) void istemci.invalidateQueries({ queryKey: anahtarlar.liste });
    });
  }, [istemci, panelliBolum, islemler]);

  const seciliAnahtar = secili?.anahtar;
  const ilkCizim = useRef(true);
  const konuGosteriliyor = vurgu !== null;
  useEffect(() => {
    if (ilkCizim.current) { ilkCizim.current = false; return; }
    if (!konuGosteriliyor) kok.current?.scrollIntoView?.({ block: 'start' });
  }, [seciliAnahtar, konuGosteriliyor]);

  if (islemler === undefined || listeBekleniyor) return <DurumKutusu durum="yukleniyor" />;
  if (secili === undefined) return <DurumKutusu durum="bos" mesaj="Bu sayfada görebileceğiniz ayar yok." />;

  const git = (bolum: string | null, hedefKonu: string | null = null, ayar: string | null = null) => {
    const uygula = () => {
      araYaz(''); yalnizDegisenYaz(false);
      void gezin({ search: new URLSearchParams(secimSorgusu({ bolum, konu: hedefKonu, ayar })).toString() });
    };
    if (aramada) ayril(uygula); else uygula();
  };
  const yereGit = (yer: Yer, ayar: string | null) => { git(yer.bolum.anahtar, yer.konu.anahtar, ayar); };
  const konuAcik = (k: Konu): boolean => acikKonular[k.anahtar] ?? (gorulen.ilkler && ilkAcik(k, secili.konular));

  const degisenler: Bulunan[] = [...kayit.ayarlar.values()].filter(degistirilmisMi).flatMap((a) => {
    const yer = yerlesim.yer.get(a.anahtar);
    const gorunur = yer !== undefined && ayarlariGorur(yer.konu, islemler) && bolumler.some((b) => b.konular.some((k) => k.anahtar === yer.konu.anahtar));
    return gorunur ? [{ anahtar: a.anahtar, yer }] : [];
  });
  const sonuc = ayarAra(ara, dizin);
  const bulunanlar = ara.trim() === '' ? degisenler : yalnizDegisen ? sonuc.ayarlar.filter((x) => degisenler.some((d) => d.anahtar === x.anahtar)) : sonuc.ayarlar;
  const bulunanKonular = yalnizDegisen ? [] : sonuc.konular;
  const ozet = bulunanlar.length + bulunanKonular.length > 0
    ? [`${String(bulunanlar.length)} ayar`, ...(bulunanKonular.length > 0 ? [`${String(bulunanKonular.length)} konu`] : [])].join(', ')
    : !yalnizDegisen ? `“${ara.trim()}” için ayar bulunamadı. Başka bir sözcük deneyin.`
      : ara.trim() === '' ? 'Varsayılanından farklı ayar yok.' : `“${ara.trim()}” değiştirilenler içinde yok.`;

  return (
    <div className="tc-ayd" ref={kok} data-icerde={istenen !== undefined || aramada || undefined}>
      <div className="tc-ayd-cubuk">
        <AramaKutusu
          className="tc-ayd-ara" etiket="Ayar ara" yerTutucu="Ayar ara: yedek, dört göz, kdv, sessiz saat" deger={ara}
          degistir={(yeni) => { ayril(() => { araYaz(yeni); }); }}
        />
        {(degisenler.length > 0 || yalnizDegisen) && (
          <Dugme simge="suzgec" aria-pressed={yalnizDegisen} onClick={() => { ayril(() => { yalnizDegisenYaz(!yalnizDegisen); }); }}>Değiştirilenler ({degisenler.length})</Dugme>
        )}
      </div>
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Ayarlar alınamadı.')} yenile={() => { void liste.refetch(); }} />}
      {bulunamadi && !aramada && <Bant ton="bilgi">Adresteki ayar yeri bulunamadı ya da onu görme yetkiniz yok. Görebildiğiniz bölümler aşağıda.</Bant>}
      {aramada ? (
        <div className="tc-ayd-icerik" role="region" aria-label="Arama sonuçları">
          <p className="tc-ayd-not" role="status">{ozet}</p>
          {yalnizDegisen && ara.trim() !== '' && bulunanlar.length === 0 && <div><Dugme simge="search" onClick={() => { yalnizDegisenYaz(false); }}>Bütün ayarlarda ara</Dugme></div>}
          {bulunanKonular.length > 0 && (
            <ul className="tc-ayd-yerler" aria-label="Konular">
              {bulunanKonular.slice(0, 6).map((yer) => (
                <li key={yer.konu.anahtar}>
                  <button type="button" onClick={() => { yereGit(yer, null); }}><Simge ad={yer.bolum.simge} boyut="k" /><span><b>{yer.konu.ad}</b><small>{yer.bolum.ad}</small></span><Simge ad="chev-right" boyut="k" /></button>
                </li>
              ))}
            </ul>
          )}
          <Sonuclar key={`${ara}|${String(yalnizDegisen)}`} bulunanlar={bulunanlar} kayit={kayit} islemler={islemler} ekranlar={ekranlar} git={yereGit} />
        </div>
      ) : (
        <div className="tc-ayd-govde">
          <nav className="tc-ayd-sol" aria-label="Ayar bölümleri">
            {KUMELER.map((kume) => ({ kume, icinde: bolumler.filter((b) => b.grup === kume) })).filter((k) => k.icinde.length > 0).map(({ kume, icinde }) => (
              <div key={kume} role="group" aria-label={kume}>
                <p className="tc-ayd-kume">{kume}</p>
                {icinde.map((b) => (
                  <button key={b.anahtar} type="button" className="tc-ayd-sol-dugme" aria-current={b === secili ? 'page' : undefined} onClick={() => { git(b.anahtar); }}>
                    <Simge ad={b.simge} boyut="k" /><span>{b.ad}</span><Simge ad="chev-right" boyut="k" />
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="tc-ayd-icerik" role="region" aria-label={secili.ad}>
            <header className="tc-ayd-ust">
              <Dugme className="tc-ayd-geri" simge="back" onClick={() => { git(null); }}>Bütün bölümler</Dugme>
              <h2><Simge ad={secili.simge} />{secili.ad}</h2>
              <p>{secili.aciklama}</p>
            </header>
            {baglantiBolumuMu(secili.anahtar) && <MerkezBaglantisi sistem={secili.anahtar} />}
            <KapaliBaglantiBandi bolum={secili.anahtar} kayit={kayit} />
            <Konular bolum={secili} yerlesim={yerlesim} kayit={kayit} islemler={islemler} ekranlar={ekranlar} vurgulanan={konu} vurgu={vurgu} acikMi={konuAcik} degistir={(k, a) => { acikKonularYaz((o) => ({ ...o, [k]: a })); }} />
          </div>
        </div>
      )}
      {pencere}
    </div>
  );
}

function Konular({ bolum, yerlesim, kayit, islemler, ekranlar, vurgulanan, vurgu, acikMi, degistir }: {
  bolum: Bolum; yerlesim: Yerlesim; kayit: AyarKaydi; islemler: readonly string[]; ekranlar: readonly AyarEkrani[];
  vurgulanan?: Konu; vurgu: Vurgu | null; acikMi: (k: Konu) => boolean; degistir: (konu: string, acik: boolean) => void;
}) {
  return bolum.konular.map((k) => (
    <KonuKarti
      key={k.anahtar} bolum={bolum.anahtar} konu={k} kayit={kayit} ayarlari={yerlesim.konununAyarlari.get(k.anahtar) ?? []} islemler={islemler} ekranlar={ekranlar}
      vurgu={k === vurgulanan ? vurgu : null} acik={acikMi(k)} degistir={(a) => { degistir(k.anahtar, a); }}
    />
  ));
}

// 3737 a: Logo ve SmartES sayfasının "Tüm ayarlar" maddesi. Sistem Ayarları'ndaki bölümün ayar konularıdır: aynı satır, aynı uç, aynı
// eşzamanlılık denetimi; iki yerde açık kalan ekran birbirinin değerini ezmez. O sayfada kendi maddesi olan ekranlar burada yinelenmez.
export function BaglantiAyarlari({ sistem }: { sistem: 'logo' | 'smartes' }) {
  const islemler = useOturum().data?.islemler ?? [];
  const { kayit, liste, pencere } = useAyarKaydi();
  const yerlesim = useMemo(() => yerlestir(liste.data?.ayarlar ?? [], []), [liste.data]);
  const [acikKonular, acikKonularYaz] = useState<Readonly<Record<string, boolean>>>({});
  const bolum = useMemo(() => {
    const b = BOLUMLER.find((x) => x.anahtar === sistem);
    return b && { ...b, konular: b.konular.filter((k) => k.ekran === undefined) };
  }, [sistem]);
  if (bolum === undefined) return null;
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Ayarlar alınamadı.')} yenile={() => { void liste.refetch(); }} />;
  return (
    <KaydedilmemisKorumasi>
      <div className="tc-ayd" data-icerde>
        <div className="tc-ayd-icerik" role="region" aria-label={`${bolum.ad} ayarları`}>
          <KapaliBaglantiBandi bolum={sistem} kayit={kayit} />
          <Konular bolum={bolum} yerlesim={yerlesim} kayit={kayit} islemler={islemler} ekranlar={[]} vurgu={null} acikMi={(k) => acikKonular[k.anahtar] ?? true} degistir={(k, a) => { acikKonularYaz((o) => ({ ...o, [k]: a })); }} />
        </div>
        {pencere}
      </div>
    </KaydedilmemisKorumasi>
  );
}
