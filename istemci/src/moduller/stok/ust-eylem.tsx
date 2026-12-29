import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  GelecekSepetCevabi, IsMalzemeleriCevabi, IsMalzemesiIsteGovdesi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, IstekAcGovdesi, IstekMalzemeleriCevabi, KisiKoduCevabi, MalzemeYerleriCevabi, OkutCozCevabi, SonAdimYeri, Teslim, TeslimCevabi, TeslimGonderGovdesi, TeslimKutusuCevabi, TeslimYeri, YerdekiStokCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { gorunumRolKodlari } from '#paylasilan/rol-gorunumleri.ts';
import { AcilirBolum, DurumKutusu, Dugme, Girdi, KodOkuyucu, Pencere, Rozet, Simge, useBildirim, type KomutIsleyici, type Secenek } from '../../ortak/arayuz/index.ts';
import type { UstEylem } from '../../ortak/rota/ust-eylemler.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { gelecekSepetAnahtari, istasyonSepetiAnahtari, acikIstek, durumMetni, eldekiMalzeme, isMalzemeDurumu, isMalzemeleriAnahtari, isteMiktari, TESLIM_KUTUSU, yerdenAlinacak } from './is-malzeme-durumu.ts';
import { banaCikan, teslimAlIstasyonu, terminalIstasyonKodu } from './teslim-yeri.ts';
import { BilgiOkut, OkutAlani } from './OkutPaneli.tsx';
import { OkutarakSayim } from './OkutarakSayim.tsx';
import { AcilisOkut } from './AcilisOkut.tsx';
import { ToplaModu } from './Hazirlik.tsx';
import { SeriOkut } from './SeriOkut.tsx';
import { YerlestirModu } from './YerlestirModu.tsx';
import { acilisModu, izinliModlar, kayitliMod, komuttanMod, modTanimi, moduKaydet, type ModTanimi, type OkutModu } from './okutma-modlari.ts';
import { ELDEN_NOTU, okutulanHedef, type OkutulanHedef } from './okut-akisi.ts';
import { Qr } from './Qr.tsx';
import { MALZEME_TESLIM_AC, type MalzemeTeslimOdagi } from './disari.ts';
import { birimliMiktar, istekDurumu, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { DepoIsleri, useGoturulecekler } from './Depocu.tsx';
import { AlinanSatir, IstasyonIstekleri } from './IstasyonIstekleri.tsx';
import { OkutarakAl } from './OkutarakAl.tsx';
import type { DepoAkisi } from './DepoKarti.tsx';
import { OkutmaSonucu, type Okunan, type SonucEylemi } from './OkutmaSonucu.tsx';
import { hataliAdi, hataMetni, kaliteAdi, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { depodanIsteIsi, isKalemi, isteYolla } from './iste-isi.ts';
import { isMetni, type KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { bekleyenPanelIstegi, MALZEME_PANELI_AC, paneliAc, type PanelIstegi, type PanelIstemi, type PanelTeslimi } from './panel-olayi.ts';
import { baglantiylaGidildi, OkutPenceresiniKapat } from './panelden-git.ts';
import { adetMiktari } from './adet-miktari.ts';
import { adetMetni, adetSayisi, girdiOlcusu, stokMiktari, type Olcu } from './parca-adedi.ts';
import { PanelMalKabul } from './PanelMalKabul.tsx';
import { PanelSevk } from './PanelSevk.tsx';
import { SepetBolmesi, SepetIkonu, useTasimaSepeti } from './TasimaSepeti.tsx';
import { OkutSecici, type OkutSecenegi } from './OkutSecici.tsx';
import { KonumSatiri, SesDugmesi, SonYaptiklarim, useSonIslemlerim } from './OkutDuzeni.tsx';
import { DepoSepeti } from './Sepet.tsx';
import { kaliteGovdesi, satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { cekGovdesi, cekIsi, GelenTeslim, kaliteliAd, kapaliIsHali, kapaliIsNotu, oncekiAnahtari, OncekiSepetSatiri, rotadaGidenler, RotayaGoreGonder, rotayaGonderIsi, SepetSatiri, sepetSatiriAnahtari, teslimAlIsi, useIstasyonAdi } from './sepet-satirlari.tsx';
import { gonderParcasi } from './isim-kurallar.ts';
import { birakilir, birakmaGeriAlinir, degerinYeri, satirinYerleri, sonAdimSecenekleri, sonAdimYeriAdi } from './son-adim-yeri.ts';
import { BURADA, EKSIK, GELDI, gelenBolumleri, girdiHali, HAZIR, iseGore, ISTENDI, yereGore, YOLDA } from './malzeme-isleri.ts';
import { MalzemeIsleri, type MalzemeKartiCizimi } from './MalzemeIsleri.tsx';
import { binde, bindenMetin } from './teslim-plani.ts';
import { teslimRozeti, TeslimSatiri } from './TeslimSatiri.tsx';
import { urunSatiri, useAraStok } from './statu.ts';
import { TasimaYolu, tasimaYolu } from './TasimaYolu.tsx';
import { sutunAdi } from './yerlesim.ts';
import { depoKartiMi } from './depo-karti-kurallar.ts';
import { kartEkraniMi } from './kart-ekrani-kurallar.ts';
import './stok.css';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { AdimSecici, EtiketOzeti, onerilenAdim, useEmrinAdimlari, type Adim } from './adima-teslim.tsx';
import { EmirOkutSecici } from './EmirSecici.tsx';

// Okut (kart #1208; ad 1912): her sayfanın üst çubuğunda; teslim et, teslim al, malzeme iste. 372 a: ayrı QR tuşu yok; okuyucu bu
// pencerenin üstündedir. Okuma yalnız stok.istek ister; tam stok okuması (sayfa.stok) açılmaz.
const KUTU = TESLIM_KUTUSU;

// Kamera önce (809): panel kamerayla açılır; altında iki büyük kutucuk (Bana gelen, Elimdekiler), depoya istek varsa İstenenler, en altta
// Malzeme iste. Kutucuk kendi ekranını açar, Geri kameraya döner. Terminalden ya da bir bölüm isteğiyle açılınca o ekran açılır;
// `okut` ve depo sepeti isteği kamerayla açılır (okutulan kodun sonucundan iş seçilir).
// goturulecek ve gelecek depocunun iki listesidir (4868).
type Gorunum = 'ana' | 'goturulecek' | 'gelecek' | 'al' | 'et' | 'iste' | 'istenen' | 'yolda';
const ilkGorunum = (odak: MalzemeTeslimOdagi | null, istek: PanelIstegi | null): Gorunum =>
  (odak ? 'al' : istek === null || istek.sekme === 'okut' || istek.sekme === 'sepet' ? 'ana' : istek.sekme);
const GORUNUM_BASLIGI: Record<Exclude<Gorunum, 'ana'>, string> = { goturulecek: 'Götürülecek', gelecek: 'Gelecek', al: 'Bana gelen', et: 'Elimdekiler', iste: 'Malzeme iste', istenen: 'Benden istenenler', yolda: 'Gönderdiklerim' };

// Seçim değeri "i:<id>" istasyon, "k:<id>" stok konumu.
const yerDegeri = (y: TeslimYeri): string => ('istasyonId' in y ? `i:${y.istasyonId}` : `k:${y.konumId}`);
function yerCoz(deger: string): TeslimYeri | null {
  const [tur, id] = deger.split(':');
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  return tur === 'i' ? { istasyonId: n } : tur === 'k' ? { konumId: n } : null;
}
const yerSorgusu = (y: TeslimYeri | null): Record<string, string> =>
  (y === null ? {} : 'istasyonId' in y ? { istasyonId: String(y.istasyonId) } : { konumId: String(y.konumId) });
function yerAdi(kutu: TeslimKutusuCevabi, y: TeslimYeri, sonYerler: readonly SonAdimYeri[] = []): string {
  if ('istasyonId' in y) return [...kutu.istasyonlar, ...kutu.hedefIstasyonlar].find((i) => i.id === y.istasyonId)?.ad ?? `İstasyon #${y.istasyonId}`;
  const sonYer = sonYerler.find((x) => x.konumId === y.konumId);
  if (sonYer) return sonAdimYeriAdi(sonYer);
  const k = [...kutu.depoKonumlari, ...kutu.araAlanlar].find((x) => x.id === y.konumId);
  return k ? k.ad ?? k.kod : `Konum #${y.konumId}`;
}

function TeslimDugmesi() {
  const [acik, setAcik] = useState(false);
  const [odak, setOdak] = useState<MalzemeTeslimOdagi | null>(null);
  const [istek, setIstek] = useState<PanelIstegi | null>(null);
  // Terminal başlatırken girdi eksikse panel Bana gelen'de o malzemeyle açılır (kart #1289).
  useEffect(() => {
    const ac = (o: Event) => { setOdak((o as CustomEvent<MalzemeTeslimOdagi>).detail); setIstek(null); setAcik(true); };
    // Eski Okut adresleri ve Stok Merkezi düğmeleri (soru 90 a): bekleyen istek kurulurken de alınır.
    const sekmeyle = () => { const b = bekleyenPanelIstegi(); if (b) { setOdak(null); setIstek(b); setAcik(true); } };
    sekmeyle();
    window.addEventListener(MALZEME_TESLIM_AC, ac);
    window.addEventListener(MALZEME_PANELI_AC, sekmeyle);
    return () => { window.removeEventListener(MALZEME_TESLIM_AC, ac); window.removeEventListener(MALZEME_PANELI_AC, sekmeyle); };
  }, []);
  const sayac = useQuery({
    queryKey: [...KUTU, 'sayac'],
    queryFn: () => api.get<{ gelen: number }>('/stok/teslim-kutusu/sayac'),
    refetchInterval: 60_000,
    retry: false,
  });
  const gelen = sayac.data?.gelen ?? 0;
  const etiket = gelen > 0 ? `Okut, ${gelen} gelen teslim` : 'Okut';
  return (
    <>
      <button type="button" className="tc-kabuk-tema tc-stok-teslim-dugme" onClick={() => setAcik(true)} aria-haspopup="dialog" aria-label={etiket} title={etiket}>
        <Simge ad="scan" />
        {gelen > 0 && <span className="tc-stok-teslim-sayac" aria-hidden="true">{gelen > 99 ? '99+' : gelen}</span>}
      </button>
      {acik && <TeslimPaneli key={istek ? `${istek.sekme}-${istek.depoSepeti ?? false}-${istek.teslim ? `${istek.teslim.konumId}-${istek.teslim.malzemeId}-${istek.teslim.partiId ?? 0}` : ''}-${istek.iste ? `${istek.iste.istasyonId}-${istek.iste.malzemeId}` : ''}` : 'olagan'} odak={odak} istek={istek} kapat={() => { setAcik(false); setOdak(null); setIstek(null); }} />}
    </>
  );
}

const SONUC_GORUNUMU: Record<SonucEylemi, Gorunum> = { kabul: 'al', sevk: 'et', 'okutarak-al': 'iste' };

// Mod seçimi (1912; 4345): seçili mod tek büyük düğmede yazar ki yanlış modda okutulmasın; dokununca izinli bütün modlar büyük
// kutucuklarda (eldivenle seçilir, kaydırmada mod gizlenmez). Mod komut kartından da seçilir.
function ModSeridi({ modlar, mod, sec }: { modlar: readonly ModTanimi[]; mod: OkutModu; sec: (m: OkutModu) => void }) {
  const t = modTanimi(mod);
  const [acik, setAcik] = useState(false);
  const kimlik = useId();
  // Seçimden sonra el okuyucu yine kod alanına yazsın (fareli cihazda odak alandadır; dokunmatikte pencere düzeyinde dinlenir).
  const kapat = () => { setAcik(false); requestAnimationFrame(() => document.querySelector<HTMLElement>('.tc-stok-teslim-panel input[data-ilk-odak]')?.focus()); };
  return (
    <section className="tc-stok-mod" aria-label="Okut modu">
      <button type="button" className="tc-stok-mod-dugme" aria-label={`Mod: ${t.ad}`} aria-expanded={acik} onClick={() => (acik ? kapat() : setAcik(true))}>
        <Simge ad={t.simge} boyut="b" />
        <span><small>Mod</small><strong>{t.ad}</strong></span>
        <Simge ad={acik ? 'up' : 'down'} />
      </button>
      {acik && (
        <div className="tc-stok-mod-izgara" role="radiogroup" aria-label="Mod">
          {modlar.map((m) => (
            <button key={m.mod} type="button" role="radio" aria-checked={m.mod === mod} aria-label={m.ad} aria-describedby={`${kimlik}-${m.mod}`} title={m.aciklama} className="tc-stok-mod-kutu" onClick={() => { kapat(); sec(m.mod); }}>
              <Simge ad={m.simge} boyut="b" />
              <strong>{m.ad}</strong>
              <span id={`${kimlik}-${m.mod}`}>{m.adimlar.join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function TeslimPaneli({ odak, istek, kapat }: { odak: MalzemeTeslimOdagi | null; istek: PanelIstegi | null; kapat: () => void }) {
  const [secilenGorunum, setGorunum] = useState<Gorunum | null>(() => (odak === null && istek === null ? null : ilkGorunum(odak, istek)));
  // Okuyucuda ilk okutulan kişi kodu Elimdekiler'i o kişiye hedefli açar; her okutma formu yeniden kurar.
  const [kisiHedefi, setKisiHedefi] = useState<{ hedef: OkutulanHedef; sira: number } | null>(null);
  // Soru 89: okutulan malzeme ya da yer; sonuç kartı ve ekranların ilgili bölümleri bunu okur.
  const [okunan, setOkunan] = useState<(Okunan & { sira: number }) | null>(null);
  const [sifir, setSifir] = useState(0);
  const kutu = useQuery({ queryKey: KUTU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu') });
  const tasimaSepeti = useTasimaSepeti();
  // 3339 a: dar ekranda sepet çekmecesi; üst çubuktaki sepet ikonuyla açılınca açık gelir.
  const [cekmece, setCekmece] = useState(istek?.sekme === 'sepet');
  const [birakmaYeri, setBirakmaYeri] = useState<HTMLDivElement | null>(null);
  // 4562: Sepet karosu çekmeceyi açar; genişte sepet hep açık sütundur, karo onu görünür alana getirir.
  const sepetiAc = () => { setCekmece(true); requestAnimationFrame(() => document.querySelector('.tc-stok-teslim-panel .tc-stok-sepet-bolme')?.scrollIntoView?.({ block: 'nearest' })); };
  // Bulunduğum istasyon (1338 a, madde 1): panelde tek seçim; Bana gelen, sepet, Malzeme iste ve Teslim et bunu kullanır.
  const oturum = useOturum().data;
  const kisiId = oturum?.id ?? null;
  const islemler: readonly string[] = oturum?.islemler ?? [];
  const modlar = izinliModlar((i) => islemler.includes(i));
  // Terminalden ya da bir bölüm isteğiyle açılış o işin ekranıdır: Otomatik açılır, kayıtlı mod değişmez.
  const [modSecimi, setModSecimi] = useState<OkutModu>(() => istek?.mod ?? (odak || istek ? 'otomatik' : kayitliMod()));
  const mod = acilisModu(modSecimi, modlar);
  // 0: depocu "Depo"yu seçti (istasyon yok); null: bu açılışta seçilmedi.
  // 4646 D2 (kart a, madde 3): rotadaki adımdan istenen malzemenin teslim yeri o adımın istasyonudur.
  const [istasyonSecimi, setIstasyonSecimi] = useState<number | null>(istek?.iste?.istasyonId ?? null);
  const son = kisiId === null ? null : sonKonum(kisiId);
  const secim = istasyonSecimi ?? (son === 0 && odak === null ? 0 : null);
  const istasyonId = secim === 0 ? null : secim ?? (kutu.data ? teslimAlIstasyonu(kutu.data, odak?.istasyonId ?? null, son, terminalIstasyonKodu()) : null);
  const istasyonSec = (id: number | null) => { setIstasyonSecimi(id ?? 0); if (kisiId !== null) sonKonumYaz(kisiId, id ?? 0); };
  const depocu = islemler.includes('stok.transfer');
  // Depocu bir istasyon seçmediyse ekranlar depo düzenindedir; istasyon seçince operatörünkiyle aynıdır.
  const depoda = depocu && istasyonId === null;
  // 4868: depocu paneli açınca işi görür, ekran seçmez; kayıtlı modu ya da istenen bölümü varsa o açılır. Transfer yetkisi müdür ve
  // yöneticide de vardır; onların işi depo değildir, panel onlara okuyucuyla açılır ve listeler alttaki düğmelerden bir dokunuştadır.
  // Kutu okunurken okuyucu gösterilmez: bir an çizilip kaybolan alana okutulan etiket yarım kalırdı.
  const isiDepo = oturum != null && gorunumRolKodlari(oturum)?.includes('depo') === true;
  const gorunum: Gorunum = secilenGorunum === null ? (depoda && isiDepo && mod === 'otomatik' && (kutu.isLoading || kutu.data) ? 'goturulecek' : 'ana')
    : !depoda && (secilenGorunum === 'goturulecek' || secilenGorunum === 'gelecek') ? 'ana' : secilenGorunum;
  const sonIslemler = useSonIslemlerim();
  const okundu = (kod: string, cevap: OkutCozCevabi) => {
    if (cevap.tur === 'kisi') return;
    setOkunan((o) => (cevap.tur === 'bilinmiyor' ? null : { kod, cevap, sira: (o?.sira ?? 0) + 1 }));
  };
  const git = (g: Gorunum) => { setGorunum(g); setKisiHedefi(null); };
  // 4593: okutmanın bağlamı (sevk, mal kabul, iste araması) yalnız sonuç kartından açılan ekrana gider; alt çubukla gezince ekran temiz açılır.
  const [baglamli, setBaglamli] = useState(false);
  const gezin = (g: Gorunum) => { setBaglamli(false); git(g); };
  const baglam = baglamli ? okunan : null;
  // 4593: görünüm değişince pencere başa döner; önceki ekranın kaydırması yeni ekranı ortasından açıyordu (Gelen'de başlık görünmüyordu).
  const panelKoku = useRef<HTMLDivElement>(null);
  useEffect(() => { panelKoku.current?.closest('.tc-pencere-govde')?.scrollTo?.(0, 0); }, [gorunum]);
  const modSec = (m: OkutModu) => { setModSecimi(m); moduKaydet(m); setOkunan(null); setSifir((n) => n + 1); git('ana'); };
  const panelKomutu: KomutIsleyici = (k) => {
    if (k.ad !== 'MOD') return null;
    const t = komuttanMod(k.mod);
    if (!t) return { ton: 'hata', metin: 'Böyle bir mod yok' };
    if (!modlar.includes(t)) return { ton: 'hata', metin: `${t.ad} modu için yetkin yok` };
    modSec(t.mod);
    return { ton: 'tamam', metin: `Mod: ${t.ad}` };
  };
  const sonucSecildi = (e: SonucEylemi) => { setSifir((n) => n + 1); setBaglamli(true); git(SONUC_GORUNUMU[e]); };
  const sonuc = okunan ? (ust: ReactNode, sepette: boolean, teslimEt: (() => void) | null, depo: DepoAkisi | null) => <OkutmaSonucu key={okunan.sira} okunan={okunan} sec={sonucSecildi} kapat={() => setOkunan(null)} ust={ust} sepette={sepette} teslimEt={teslimEt} depo={depo} /> : null;
  const icerik = kutu.isPending ? <DurumKutusu durum="yukleniyor" />
    : kutu.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(kutu.error)} yenile={() => { void kutu.refetch(); }} />
    : gorunum === 'ana' ? null
    : gorunum === 'goturulecek' || gorunum === 'gelecek' ? <DepoIsleri key="depo" gorunum={gorunum} kutu={kutu.data} komut={panelKomutu} alt={gorunum === 'gelecek' ? <EldenAlinanlar kutu={kutu.data} /> : null} />
    : gorunum === 'al' ? <TeslimAl kutu={kutu.data} odak={odak} okunan={baglam} istasyonId={istasyonId ?? 0} sepeteGec={() => git('et')} />
    : gorunum === 'et' ? <TeslimEt key={`${kisiHedefi?.sira ?? 0}-${istasyonId ?? 0}`} kutu={kutu.data} baslangic={kisiHedefi?.hedef ?? null} okunan={baglam} buradaki={istasyonId} depoSepeti={istek?.depoSepeti ?? false} teslim={istek?.teslim ?? null} />
    : gorunum === 'yolda' ? <Gonderdiklerim gonderilen={kutu.data.gonderdiklerim} />
    : gorunum === 'istenen' ? <IstasyonIstekleri depo={depoda} istenenler={kutu.data.bendenIstenenler ?? []} alinanlar={(kutu.data.okutarakAlinanlar ?? []).filter((t) => !hedefTarafi(kutu.data, t))} />
    : <MalzemeIste key={baglam?.sira ?? 0} kutu={kutu.data} okunan={baglam} istasyonId={istasyonId} istem={baglam ? null : istek?.iste ?? null} />;
  const yer = kutu.data ? <KonumSatiri kutu={kutu.data} istasyonId={istasyonId} sec={istasyonSec} depocu={depocu} /> : null;
  const sepetBolmesi = <SepetBolmesi satirlar={tasimaSepeti.data?.satirlar} acik={cekmece} degistir={setCekmece} birakmaYeri={setBirakmaYeri} />;
  // 3339 a: okuyucu ve sepet ayrı bölmeler. Genişte sol sütun okuyucu, sağ sütun gelen teslim ve hep açık sepet, altta kutucuklar ve
  // Son yaptıklarım; dar ekranda sepet panelin altında sabit çubuk (Aç ile çekmece), okuyucu dinlemeyi sürdürür.
  const gelenler = (kutu.data?.gelenler ?? []).filter((t) => banaCikan(t, istasyonId));
  // 4704: kart ekranı açıkken okuyucu kutusu çizilmez (CSS kartın varlığına bakar); yeni kod bu düğmeyle ya da el okuyucuyla gelir.
  const kartAcik = gorunum === 'ana' && mod === 'otomatik' && okunan !== null && (kartEkraniMi(okunan.cevap) || depoKartiMi(okunan.cevap));
  const yeniOkut = () => { setOkunan(null); setSifir((n) => n + 1); };
  return (
    <OkutPenceresiniKapat.Provider value={kapat}><Pencere acik kapat={kapat} baslik={gorunum === 'ana' ? 'Okut' : gorunum === 'et' ? elimdekilerBasligi(kutu.data, istasyonId) : GORUNUM_BASLIGI[gorunum]} tur="yan" genis>
      <div ref={panelKoku} className="tc-stok-form tc-stok-teslim-panel" data-terminal="" onClick={(e) => { if (baglantiylaGidildi(e)) kapat(); }}>
        <div className="tc-stok-terminal-ust">
          {gorunum === 'ana' || mod !== 'al' ? yer : null}
          {gorunum === 'ana' && <ModSeridi modlar={modlar} mod={mod} sec={modSec} />}
          <SesDugmesi />
          {kartAcik && <Dugme className="tc-ke-yeni" simge="scan" onClick={yeniOkut}>Yeni okut</Dugme>}
        </div>
        {gorunum === 'ana' ? (
          <>
            {mod === 'bilgi' ? <BilgiOkut komut={panelKomutu} />
              : mod === 'seri' ? <SeriOkut komut={panelKomutu} />
              : mod === 'yerlestir' ? <YerlestirModu komut={panelKomutu} />
              : mod === 'al' ? (kutu.data ? <>{yer}<OkutarakAl gomulu kutu={kutu.data} baslangic={{}} komut={panelKomutu} /></> : <DurumKutusu durum="yukleniyor" />)
              : mod === 'say' ? <OkutarakSayim gomulu ustKomut={panelKomutu} />
              : mod === 'acilis' ? <AcilisOkut komut={panelKomutu} />
              : mod === 'topla' ? <ToplaModu ustKomut={panelKomutu} />
              : (
                <div className="tc-stok-okut-duzen" data-terminal="">
                  {gelenler.length > 0 && (
                    <div className="tc-stok-okut-yan">
                      <GelenlerKarti gelenler={gelenler} ac={() => gezin('al')} />
                    </div>
                  )}
                  <div className="tc-stok-okut-ana">
                    <OkutAlani key={mod} kamerali sepetli terminal komut={panelKomutu} teslimEteGec={(hedef) => { setGorunum('et'); setKisiHedefi((k) => ({ hedef, sira: (k?.sira ?? 0) + 1 })); }}
                      {...(mod === 'otomatik' ? { okundu, sonuc, yeniOkut } : {})} sifir={sifir} {...(kutu.data ? { kutu: kutu.data } : {})} kayitlar={sonIslemler.data?.islemler ?? []} birakmaYeri={birakmaYeri}>
                      {mod === 'otomatik' ? null : <p className="tc-stok-not">Malzeme ya da lot okut, sepete düşer; sonra bırakacağın yeri ya da alacak kişiyi okut.</p>}
                    </OkutAlani>
                  </div>
                  <div className="tc-stok-okut-alt">
                    {icerik}
                    {depoda && (
                      <div className="tc-mi-gecisler">
                        <Dugme tur="ikincil" simge="plus" onClick={() => gezin('iste')}>Malzeme iste</Dugme>
                        <Dugme tur="ikincil" simge="upload" onClick={() => gezin('et')}>Başka yere teslim et</Dugme>
                        <Dugme tur="ikincil" simge="truck" onClick={() => gezin('yolda')}>{`Gönderdiklerim (${String(kutu.data?.gonderdiklerim.length ?? 0)})`}</Dugme>
                        <Dugme tur="ikincil" simge="list" onClick={() => gezin('istenen')}>Benden istenenler</Dugme>
                      </div>
                    )}
                    <SonYaptiklarim sorgu={sonIslemler} katli />
                  </div>
                  {sepetBolmesi}
                </div>
              )}
          </>
        ) : (
          icerik
        )}
        {/* 4562: Üretim Terminali gibi altta sabit görünüm çubuğu; her ekranda aynı yerde, tek dokunuşla geçilir. */}
        {kutu.data && <Kutucuklar kutu={kutu.data} gorunum={gorunum} sayimda={mod === 'acilis'} git={gezin} istasyonId={istasyonId} sec={istasyonSec} sepetSayi={tasimaSepeti.data?.satirlar.length ?? null} sepetAc={() => { gezin('ana'); sepetiAc(); }} />}
      </div>
    </Pencere></OkutPenceresiniKapat.Provider>
  );
}

// 4481 D3: Elimdekiler paneldeki istasyonun sepetidir (seçim, yoksa açık iş ya da son seçilen konum; teslimAlIstasyonu). Hiçbiri yoksa
// listenin ilk istasyonu sessizce seçilmez: "İstasyon seçin" denir. Başlık hangi istasyonun gösterildiğini yazar.
const istasyonAdi = (kutu: TeslimKutusuCevabi | undefined, id: number | null): string | null =>
  id === null ? null : kutu?.istasyonlar.find((i) => i.id === id)?.ad ?? null;
const elimdekilerBasligi = (kutu: TeslimKutusuCevabi | undefined, id: number | null): string => {
  const ad = istasyonAdi(kutu, id);
  return ad === null ? GORUNUM_BASLIGI.et : `${GORUNUM_BASLIGI.et} · ${ad}`;
};
// Kişinin öteki istasyonlarındaki sepet; kalabalık kapsamda (depo, yönetici) her istasyon ayrı okunmasın diye en çok bu kadar istasyon sorulur.
const DIGER_SEPET_SINIRI = 6;

// Açılış ekranının kutucukları: sayı okunamadıysa yazılmaz (sıfır uydurulmaz). Bana gelen, onay bekleyen teslimler ile önceki
// istasyonun sepetinde bu istasyonu bekleyen parçadır; Elimdekiler paneldeki istasyonun sepetidir.
function Kutucuklar({ kutu, gorunum, sayimda, git, istasyonId, sec, sepetSayi, sepetAc }: {
  kutu: TeslimKutusuCevabi; gorunum: Gorunum; sayimda: boolean; git: (g: Gorunum) => void; istasyonId: number | null; sec: (id: number) => void; sepetSayi: number | null; sepetAc: () => void;
}) {
  const depocu = useIslem('stok.transfer');
  // 4653: Gelen, Elimde, İste ve Teslim et paneldeki tek istasyonu kullanır.
  const alIstasyonu = istasyonId;
  const sepetIstasyonu = istasyonId;
  const digerleri = kutu.istasyonlar.length > DIGER_SEPET_SINIRI ? [] : kutu.istasyonlar.filter((i) => i.id !== sepetIstasyonu);
  const digerSepetler = useQueries({
    queries: digerleri.map((i) => ({
      queryKey: istasyonSepetiAnahtari(i.id),
      queryFn: () => api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${i.id}`),
    })),
  });
  const dolular = digerleri.flatMap((i, n) => {
    const sayi = digerSepetler[n]?.data?.satirlar.length ?? 0;
    return sayi > 0 ? [{ ...i, sayi }] : [];
  });
  const gelecek = useQuery({
    queryKey: gelecekSepetAnahtari(alIstasyonu ?? 0),
    queryFn: () => api.get<GelecekSepetCevabi>(`/stok/teslim-kutusu/sepet/gelecek?istasyonId=${alIstasyonu}`),
    enabled: alIstasyonu !== null,
  });
  const sepet = useQuery({
    queryKey: istasyonSepetiAnahtari(sepetIstasyonu ?? 0),
    queryFn: () => api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${sepetIstasyonu}`),
    enabled: sepetIstasyonu !== null,
  });
  const teslimSayisi = kutu.gelenler.filter((t) => banaCikan(t, alIstasyonu)).length;
  const gelen = alIstasyonu === null ? teslimSayisi : gelecek.data ? teslimSayisi + gelecek.data.satirlar.length : null;
  const elimde = sepetIstasyonu === null ? null : sepet.data?.satirlar.length ?? null;
  const depoda = depocu && istasyonId === null;
  const goturulecekler = useGoturulecekler(depoda).data;
  const benden = kutu.bendenIstenenler ?? [];
  // Benden okutarak alınanlara itiraz da bu ekrandadır; liste boş değilse kutucuk görünür.
  const alinanVar = (kutu.okutarakAlinanlar ?? []).some((t) => !hedefTarafi(kutu, t));
  return (
    <>
      {gorunum === 'ana' && istasyonId === null && !depocu && kutu.istasyonlar.length > 1 && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">Önce konumu seçin.</p>}
      {gorunum === 'ana' && !sayimda && dolular.length > 0 && (
        <div className="tc-stok-bilgi" role="status">
          <span>Öteki istasyonlarınız:</span>
          <div className="tc-stok-dugmeler tc-stok-eylem-sar">
            {dolular.map((i) => <Dugme key={i.id} tur="ikincil" simge="upload" onClick={() => sec(i.id)}>{`${i.ad} (${i.sayi})`}</Dugme>)}
          </div>
        </div>
      )}
      <nav className="tc-stok-terminal-gezinme" aria-label="Okut görünümleri">
{(() => {
          const gelenKutusu = <Kutucuk simge="download" baslik="Bana gelen" kisa="Gelen" sayi={gelen} vurgu={gelen !== null && gelen > 0} secili={gorunum === 'al'} ac={() => git('al')} />;
          const sepetKutusu = <Kutucuk simge="cart" baslik="Sepet" sayi={sepetSayi} ac={sepetAc} />;
          const istenenKutusu = <Kutucuk simge="list" baslik="Benden istenenler" kisa="İstenen" sayi={benden.length} vurgu={benden.length > 0} secili={gorunum === 'istenen'} ac={() => git('istenen')} />;
          if (depoda) {
            const goturulecek = goturulecekler ? goturulecekler.istekler.length + goturulecekler.gizli : null;
            return (
              <>
                <Kutucuk simge="truck" baslik="Götürülecek" sayi={goturulecek} vurgu={goturulecek !== null && goturulecek > 0} secili={gorunum === 'goturulecek'} ac={() => git('goturulecek')} />
                <Kutucuk simge="download" baslik="Gelecek" sayi={kutu.gelenler.length} vurgu={kutu.gelenler.length > 0} secili={gorunum === 'gelecek'} ac={() => git('gelecek')} />
                <Kutucuk simge="list" baslik="Diğer" sayi={null} secili={gorunum !== 'goturulecek' && gorunum !== 'gelecek'} ac={() => git('ana')} />
              </>
            );
          }
          return (
            <>
              <Kutucuk simge="scan" baslik="Okut" sayi={null} secili={gorunum === 'ana'} ac={() => git('ana')} />
              {gelenKutusu}
              <Kutucuk simge="upload" baslik="Elimdekiler" kisa="Elimde" alt={sepetIstasyonu === null && kutu.istasyonlar.length > 0 ? 'İstasyon seçin' : null} gizliAlt={istasyonAdi(kutu, sepetIstasyonu)} sayi={elimde} secili={gorunum === 'et'} ac={() => git('et')} />
              {sepetKutusu}
              <Kutucuk simge="plus" baslik="Malzeme iste" kisa="İste" sayi={null} secili={gorunum === 'iste'} ac={() => git('iste')} />
              {(benden.length > 0 || alinanVar) && istenenKutusu}
            </>
          );
        })()}
      </nav>
    </>
  );
}

// 2920 a: yolda bana gelen teslimler Okut'un ilk ekranında tek kart; gönderilen miktarla hepsi tek dokunuşla alınır (Bana gelen'deki
// Hepsini al ile aynı). Eksik gelen ya da reddedilecek olan için ayrıntı Bana gelen'dedir.
function GelenlerKarti({ gelenler, ac }: { gelenler: Teslim[]; ac: () => void }) {
  const adlar = gelenler.slice(0, 3).map((t) => `${hataliAdi(t) ?? t.malzemeAd ?? t.no} · ${adetMetni(t.miktar, t)}`);
  const fazla = gelenler.length - adlar.length;
  return (
    <div className="tc-stok-is" role="group" aria-label="Yoldaki teslimler">
      <div>
        <strong>{gelenler.length} teslim yolda</strong>
        <span>{adlar.join(', ')}{fazla > 0 ? ` ve ${fazla} teslim daha` : ''}</span>
      </div>
      <div className="tc-stok-dugmeler">
        <HepsiniAl gelenler={gelenler} ozetle />
        <Dugme simge="list" aria-label="Tek tek bak" title="Tek tek bak" onClick={ac} />
      </div>
    </div>
  );
}

// gizliAlt (4562): istasyon adı konum satırında yazılıdır; düğmede görünmez, ekran okuyucu adında kalır. kisa: çubukta görünen kısa ad;
// erişilebilir ad tam adı ve sayıyı taşır. Sayı okunamadıysa rozet yoktur (sıfır uydurulmaz).
function Kutucuk({ simge, baslik, kisa, alt = null, gizliAlt = null, sayi, vurgu = false, secili = false, ac }: {
  simge: 'download' | 'upload' | 'list' | 'cart' | 'plus' | 'scan' | 'truck'; baslik: string; kisa?: string; alt?: string | null; gizliAlt?: string | null; sayi: number | null;
  vurgu?: boolean; secili?: boolean; ac: () => void;
}) {
  const ek = alt ?? gizliAlt;
  const ad = ek === null ? baslik : `${baslik} · ${ek}`;
  return (
    <button type="button" className="tc-stok-kutucuk" data-vurgu={vurgu ? '' : undefined} aria-current={secili ? 'page' : undefined} onClick={ac} aria-label={sayi === null ? ad : `${ad}, ${sayi}`}>
      <span className="tc-stok-kutucuk-simge" aria-hidden="true">
        <Simge ad={simge} boyut="b" />
        {sayi !== null && sayi > 0 && <strong>{sayi > 99 ? '99+' : sayi}</strong>}
      </span>
      <span aria-hidden="true">{kisa ?? baslik}</span>
    </button>
  );
}

// Bu arada alınmışsa geri çekilemez: neden söylenir, liste yenilenir.
function GonderilenTeslim({ t }: { t: Teslim }) {
  const iptal = useStokKomutu((g: { surum: number }) => api.post(`/stok/teslimler/${t.id}/iptal-et`, g), `${t.no} geri çekildi.`);
  const geriAl = useStokKomutu((g: { surum: number }) => korumaliPost(`/stok/teslimler/${t.id}/geri-al`, g), `${t.no} geri alındı.`);
  const istemci = useQueryClient();
  return (
    <TeslimSatiri t={t} sade>
      {birakmaGeriAlinir(t, Date.now()) && (
        <div className="tc-stok-kart-eylem"><Dugme tur="ikincil" simge="back" yukleniyor={geriAl.komut.isPending} onClick={() => geriAl.komut.mutate({ surum: t.surum })}>Geri al</Dugme></div>
      )}
      {t.durum === 'yolda' && (
        <div className="tc-stok-kart-eylem">
          <Dugme tur="ikincil" simge="back" yukleniyor={iptal.komut.isPending} onClick={() => iptal.komut.mutate({ surum: t.surum }, { onError: () => { void istemci.invalidateQueries({ queryKey: KUTU }); } })}>Geri çek</Dugme>
        </div>
      )}
    </TeslimSatiri>
  );
}

// Kişinin bulunduğu istasyon bilinmiyorsa panel ilk istasyonu değil, aynı kişinin son seçtiğini ya da gelen teslimin istasyonunu açar.
// 3085 (B7): son seçilen cihazda kişiye göre hatırlanır; depolama kapalıysa yalnız bu açılışta kalır.
const KONUM_ANAHTARI = 'coremes.okut.konum';
function sonKonum(kisiId: number): number | null {
  try { const d = JSON.parse(localStorage.getItem(KONUM_ANAHTARI) ?? '{}') as Record<string, number>; return d[String(kisiId)] ?? null; } catch { return null; }
}
function sonKonumYaz(kisiId: number, istasyonId: number): void {
  try { const d = JSON.parse(localStorage.getItem(KONUM_ANAHTARI) ?? '{}') as Record<string, number>; d[String(kisiId)] = istasyonId; localStorage.setItem(KONUM_ANAHTARI, JSON.stringify(d)); } catch { /* depolama kapalı */ }
}
function TeslimAl({ kutu, odak, okunan, istasyonId, sepeteGec }: { kutu: TeslimKutusuCevabi; odak: MalzemeTeslimOdagi | null; okunan: Okunan | null; istasyonId: number; sepeteGec: () => void }) {
  const giris = useIslem('stok.giris');
  // 618 (615-1 b): terminalden gelince önce o işin malzemesi; işin gelenleri aşağıda yinelenmez.
  const buIs = odak !== null && odak.istasyonId === istasyonId ? odak : null;
  const buIsinGelenleri = buIs === null ? [] : kutu.gelenler.filter((t) => t.uretimEmriId === buIs.uretimEmriId && t.hedef.istasyonId === buIs.istasyonId);
  const gelenler = kutu.gelenler.filter((t) => !buIsinGelenleri.includes(t) && banaCikan(t, istasyonId === 0 ? null : istasyonId));
  const depocu = useIslem('stok.transfer');
  // 545 T3, 618: önce bekleyen iş (gelenler, itiraz edilebilecekler), sonra istasyonun işlerinin malzemesi; kişi kodu en altta, kapalı.
  return (
    <>
      {giris && okunan?.cevap.tur === 'malzeme' && <PanelMalKabul key={okunan.kod} kod={okunan.kod} />}
      {buIs && <BuIs odak={buIs} gelenler={buIsinGelenleri} sepeteGec={sepeteGec} />}
      <GelenIsleri gelenler={gelenler} istasyonId={istasyonId} buIs={buIs?.uretimEmriId ?? null} />
      {!depocu && <AlinmayiBekleyenler gonderilen={kutu.gonderdiklerim} />}
      <EldenAlinanlar kutu={kutu} />
    </>
  );
}

// 5350: gönderenin işi beklemektir; "Teslim al" yerine neyin nereye gittiğini ve geri çekmeyi görür. Depocununki "Gönderdiklerim"dedir.
function AlinmayiBekleyenler({ gonderilen }: { gonderilen: readonly Teslim[] }) {
  const yolda = gonderilen.filter((t) => t.durum === 'yolda');
  if (yolda.length === 0) return null;
  // Çoksa kapalı gelir: asıl iş üstteki "Teslim al"dır.
  return (
    <AcilirBolum baslik="Gönderdin, alınmayı bekliyor" sayi={yolda.length} simge="truck" ilkAcik={yolda.length <= 3} className="tc-stok-elimde-bolum">
      <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Gönderdin, alınmayı bekliyor">{yolda.map((t) => <GonderilenTeslim key={t.id} t={t} />)}</ul>
    </AcilirBolum>
  );
}

// Bana elden verilenler (itiraz edilebilir) ve elden almak için kişi kodum.
function EldenAlinanlar({ kutu }: { kutu: TeslimKutusuCevabi }) {
  const eldenAlinanlar = (kutu.okutarakAlinanlar ?? []).filter((t) => hedefTarafi(kutu, t));
  return (
    <>
      {eldenAlinanlar.length > 0 && (
        <>
          <div className="tc-stok-bolum-bas">
            <h3 className="tc-stok-teslim-baslik">Elden alınanlar</h3>
            <span className="tc-stok-not">Vardiya sonuna kadar itiraz</span>
          </div>
          <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Elden alınanlar">{eldenAlinanlar.map((t) => <AlinanSatir key={t.id} t={t} />)}</ul>
        </>
      )}
      <KisiKodum buradakiIstasyonId={kutu.buradakiIstasyonId} istasyonAdi={kutu.istasyonlar.find((i) => i.id === kutu.buradakiIstasyonId)?.ad ?? null} />
    </>
  );
}

// "Bu iş" (618, karar 615-1 b): terminalin malzeme çipinden açılır. Al: bu işe gelenler; İste: bu işin eksik girdisi (tek dokunuş);
// Gönder: üretilen parça sepette rotadaki sonraki istasyona gider. Uçlar ve yetkiler panelin öteki bölümleriyle aynıdır.
function BuIs({ odak, gelenler, sepeteGec }: { odak: MalzemeTeslimOdagi; gelenler: Teslim[]; sepeteGec: () => void }) {
  const liste = useQuery({
    queryKey: isMalzemeleriAnahtari(odak.istasyonId),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${odak.istasyonId}`),
  });
  const isler = liste.data?.isler.filter((x) => x.uretimEmriId === odak.uretimEmriId) ?? [];
  const durum = liste.data ? isMalzemeDurumu(liste.data, gelenler, odak.istasyonId, odak.uretimEmriId) : null;
  const ozet = durum && durum.girdi > 0 ? durumMetni(durum) : null;
  return (
    <section className="tc-stok-bu-is" aria-label="Bu iş">
      <div className="tc-stok-bolum-bas">
        <h3 className="tc-stok-teslim-baslik">Bu iş{isler[0] ? ` · ${isler[0].emirNo}` : ''}</h3>
        {ozet && <Rozet ton={ozet.ton}>{ozet.metin}</Rozet>}
      </div>
      {gelenler.length > 0 && (
        <>
          {gelenler.length > 1 && <div className="tc-stok-eylem"><HepsiniAl gelenler={gelenler} /></div>}
          <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Bu işe gelenler">{gelenler.map((t) => <GelenTeslim key={t.id} t={t} />)}</ul>
        </>
      )}
      {liste.isPending ? <DurumKutusu durum="yukleniyor" />
        : liste.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => { void liste.refetch(); }} />
        : isler.length === 0 ? <p className="tc-stok-not">Bu işin bu istasyonda stoklanan girdisi yok.</p>
        : <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Bu işin malzemeleri">{isler.flatMap((is) => is.malzemeler.map((m) => <IsMalzemesiSatiri key={`${is.opNo}-${m.malzemeId}`} istasyonId={odak.istasyonId} is={is} m={m} secili={odak.malzemeId === m.malzemeId} />))}</ul>}
      <div className="tc-stok-eylem">
        <Dugme simge="upload" onClick={sepeteGec}>Parçayı gönder</Dugme>
      </div>
    </section>
  );
}

// 545 T5: elden ve bırakılarak gelen (hedefi kapsamımdaki istasyon) Bana gelen'de itiraz edilir; okutarak alınana kaynak taraf Gönder'de itiraz eder.
const hedefTarafi = (kutu: TeslimKutusuCevabi, t: Teslim): boolean => t.hedef.istasyonId !== null && kutu.istasyonlar.some((i) => i.id === t.hedef.istasyonId);

// 545 T4: bekleyen her teslim gönderilen miktarla, sırayla ve ayrı kayıt olarak alınır; biri reddedilirse ötekiler alınmış kalır ve söylenir.
// Toplu kabul saymadan yapılır, eksik gelen tam alınmış görünür; bu yüzden önce hepsinin miktarı gösterilir.
function HepsiniAl({ gelenler, ozetle = false }: { gelenler: Teslim[]; ozetle?: boolean }) {
  const { bildir } = useBildirim();
  const kontrol = useKontrol({ baslik: 'Hepsini alıyor musun?', dugme: 'Hepsini al', isler: gelenler.map((t) => teslimAlIsi(t, t.miktar)), bitti: (n) => bildir('tamam', `${n} teslim alındı.`) });
  return (
    <>
      <Dugme tur={ozetle ? 'birincil' : 'ikincil'} simge="check" yukleniyor={kontrol.suruyor} onClick={() => kontrol.sor()}>{ozetle ? `Hepsini al (${String(gelenler.length)})` : 'Hepsini al'}</Dugme>
      {kontrol.pencere}
    </>
  );
}

// Kişiye teslim (299 b): teslim edecek kişi bu kodu okutur. Kod sunucuda imzalanır ve kısa sürelidir; ekran süresi dolmadan yenisini alır.
// Kod kişinin bulunduğu istasyona çözülür; istasyonda değilken okutulsa reddedilir, bu yüzden QR yerine yol gösterilir (537 a).
// 618: kod en altta ve kapalı durur; açılınca alınır (dar ekranda işin malzemesini aşağı itmesin).
function KisiKodum({ buradakiIstasyonId, istasyonAdi }: { buradakiIstasyonId: number | null; istasyonAdi: string | null }) {
  const [acik, setAcik] = useState(false);
  const [buyuk, setBuyuk] = useState(false);
  const kod = useQuery({
    queryKey: [...KUTU, 'kisi-kodu'],
    queryFn: () => api.get<KisiKoduCevabi>('/stok/teslim-kutusu/kisi-kodu'),
    refetchInterval: 30_000,
    gcTime: 0,
    enabled: buradakiIstasyonId !== null && acik,
  });
  if (buradakiIstasyonId === null) {
    return <p className="tc-stok-not">İstasyonda açık oturumunuz yok; kişi kodunuz yalnız istasyondayken çalışır. Teslim edecek kişi istasyon, raf ya da alan etiketini okutsun.</p>;
  }
  if (!acik) {
    return <div className="tc-stok-eylem"><Dugme simge="scan" aria-label="Elden teslim için kodumu göster" aria-expanded={false} onClick={() => setAcik(true)}>Kodum</Dugme></div>;
  }
  const yer = istasyonAdi ? `${istasyonAdi} istasyonuna` : 'istasyonunuza';
  // 545 T6: küçük kart; kalan süre çubuğu ve tam ekran gösterim (uzaktan ya da telefonla okutmak için).
  return (
    <section className="tc-stok-kisi-kodu" aria-label="Elden teslim için kodum">
      {kod.isPending ? <DurumKutusu durum="yukleniyor" />
        : kod.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(kod.error)} yenile={() => { void kod.refetch(); }} />
        : <Qr metin={kod.data.kod} boyut={112} />}
      <div className="tc-stok-kisi-kodu-ic">
        <strong>Elden teslim için kodum</strong>
        <p className="tc-stok-not">Teslim eden bu kodu okutunca malzeme hemen {yer} geçer. Yanlışsa vardiya sonuna kadar buradan itiraz edin.</p>
        {kod.data && <KalanSure son={kod.data.gecerlilikSonu} />}
        {kod.data && <Dugme simge="expand" onClick={() => setBuyuk(true)}>Büyük göster</Dugme>}
      </div>
      {buyuk && kod.data && (
        <Pencere acik kapat={() => setBuyuk(false)} baslik="Elden teslim için kodum">
          <div className="tc-stok-kisi-kodu-buyuk"><Qr metin={kod.data.kod} boyut={320} /><p className="tc-stok-not">Teslim {yer} gider. Kod kendiliğinden yenilenir.</p></div>
        </Pencere>
      )}
    </section>
  );
}

const KOD_SURESI_SN = 120;
const kalanSaniye = (son: string): number => Math.max(0, Math.round((Date.parse(son) - Date.now()) / 1000));
function KalanSure({ son }: { son: string }) {
  const [kalan, setKalan] = useState(() => kalanSaniye(son));
  useEffect(() => {
    setKalan(kalanSaniye(son));
    const z = window.setInterval(() => setKalan(kalanSaniye(son)), 1000);
    return () => window.clearInterval(z);
  }, [son]);
  return <progress className="tc-stok-geri-sayim" max={KOD_SURESI_SN} value={Math.min(kalan, KOD_SURESI_SN)} aria-label={`Kod ${kalan} saniye daha geçerli`} />;
}

type IsSatiri = IsMalzemeleriCevabi['isler'][number];
// Terminalden gelinince eksik malzeme işaretlenir ve görünür alana kaydırılır.
function IsMalzemesiSatiri({ istasyonId, is, m, secili }: { istasyonId: number; is: IsSatiri; m: IsSatiri['malzemeler'][number]; secili: boolean }) {
  const satir = useRef<HTMLLIElement | null>(null);
  useEffect(() => { if (secili) satir.current?.scrollIntoView?.({ block: 'center' }); }, [secili]);
  const olcu = girdiOlcusu(m);
  // 4562: terminal kartı. Ad solda, istasyondaki / gereken sağda büyük; tek durum satırı (emir, OP, yer); tek eylem.
  const yer = m.yerler.slice(0, 4).map((y) => `${y.konum} · ${adetSayisi(y.miktar, olcu)}`).join(', ');
  const verilen = m.emreVerilen === undefined ? '' : `, emre verilen ${adetMetni(m.emreVerilen, olcu)}`;
  const eldeki = m.emreVerilen === undefined ? m.istasyonda : eldekiMalzeme(m).toFixed(3);
  const yolda = m.eksik && Number(isteMiktari(m)) === 0;
  return (
    <li className="tc-stok-kart tc-stok-is-kart" data-eksik={m.eksik && !yolda ? '' : undefined} data-yolda={yolda ? '' : undefined} aria-current={secili ? 'true' : undefined} ref={satir}>
      <span className="tc-stok-kart-ust">
        <strong className="tc-stok-kart-ad">{m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`}</strong>
        <span className="tc-stok-kart-adet" aria-label={`İstasyonda ${adetMetni(m.istasyonda, olcu)}${verilen}, gereken ${adetMetni(m.gereken, olcu)}`}>
          {adetSayisi(eldeki, olcu)}<small>/{adetSayisi(m.gereken, olcu)}</small>
        </span>
      </span>
      <span className="tc-stok-kart-durum">
        {yolda ? <Rozet ton="bilgi">Yolda</Rozet> : m.eksik ? <Rozet ton="hata">Eksik</Rozet> : (m.emreVerilen === undefined || Number(m.istasyonda) > 0) && <Rozet ton="tamam">İstasyonda</Rozet>}
        {m.emreVerilen !== undefined && <Rozet ton="tamam">{Number(m.emreVerilen) < Number(m.gereken) ? `Emre verilen ${adetSayisi(m.emreVerilen, olcu)}` : 'Emre verildi'}</Rozet>}
        {/* 3987: önceki adımın parçası rotada hammaddenin adım statülü hâlidir; kart adı tek başına "hammadde istiyor" diye okunuyordu. */}
        {m.tasinan && <Rozet ton="bilgi" gorunum="cizgi">Önceki adımın parçası</Rozet>}
        <span className="tc-stok-mono">{is.emirNo} · OP {is.opNo}</span>
        {is.calisiyor && <span className="tc-stok-calisiyor" role="img" aria-label="Çalışıyor" title="Çalışıyor"><Simge ad="play" boyut="k" /></span>}
      </span>
      {m.tasinan && yer === '' && <span className="tc-stok-kart-durum">Önceki adımdan gelir; önceki istasyon bitirince Bana gelen'de görünür</span>}
      {(yer !== '' || m.istek || m.yolda !== undefined) && (
        <span className="tc-stok-kart-durum">
          {yer !== '' && <span><Simge ad="pin" boyut="k" /> {yer}</span>}
          {m.yolda !== undefined && <span>Yolda {adetMetni(m.yolda, olcu)}</span>}
          {m.istek && <span>İstek {m.istek.no} · {istekDurumu(m.istek).etiket}</span>}
        </span>
      )}
      <IsMalzemesiIste istasyonId={istasyonId} is={is} m={m} />
    </li>
  );
}

// Eksik malzemeyi iste (kart #1418): depodaysa eksik miktarla istek açılır, emrin rotasındaki başka istasyondaysa oradan alınır.
// Önceki adımın parçası depodan istenmez (sunucu reddeder): onda bulunduğu istasyondan, fason dönüşüyse mal kabulden alma düğmeleri çizilir.
function IsMalzemesiIste({ istasyonId, is, m }: { istasyonId: number; is: IsMalzemeleriCevabi['isler'][number]; m: IsMalzemeleriCevabi['isler'][number]['malzemeler'][number] }) {
  const kartiSoyle = useAcilanKartBildirimi('geliyor');
  const buradaki = useIstasyonAdi(istasyonId);
  // Başka istasyondan alma teslim kaydıdır ve emrin kartını açabilir (2931 a); açılan kart cevapta gelir.
  const yolla = async (g: IsMalzemesiIsteGovdesi) => {
    const c = await isteYolla(g);
    kartiSoyle(c.acilanKartlar);
    return c;
  };
  const iste = useStokKomutu(yolla, 'Malzeme istendi.');
  const al = useStokKomutu(yolla, 'Malzeme teslim alındı.');
  // Yolda gelen eksiği kapatıyorsa istenecek ya da başka yerden alınacak bir şey yoktur (sunucu da reddeder).
  const yeter = Number(isteMiktari(m)) === 0;
  const istekAcik = m.istek !== null && acikIstek(m.istek.durum);
  // 3941: önceki adımın parçası depo tarafında yalnız mal kabulden (fason dönüşü) alınır; raf ya da üretim çıkışı sunucuda reddedilir.
  const kabul = m.yerler.find((y) => y.tur === 'kabul') ?? null;
  const istasyonlar = m.yerler.filter((y) => y.istasyonId !== null).slice(0, 4);
  const depodan = yeter || istekAcik || m.tasinan ? [] : [depodanIsteIsi(istasyonId, buradaki, is, m, (g) => iste.komut.mutateAsync(g))];
  const alma = (konumId: number, konum: string, buEmrin: boolean | null): KontrolIsi => {
    const miktar = yerdenAlinacak(m, konumId, buEmrin);
    return { ...isKalemi(is, m), anahtar: `y${konumId}-${String(buEmrin)}`, miktar: adetMetni(miktar, girdiOlcusu(m)), nereden: konum, nereye: buradaki,
      yaz: (kaynakKimligi) => al.komut.mutateAsync({ istasyonId, uretimEmriId: is.uretimEmriId, opNo: is.opNo, malzemeId: m.malzemeId, kaynakKonumId: konumId, buEmrin, beklenenMiktar: miktar, kaynakKimligi }) };
  };
  // 3919: fasondan dönen önceki adım parçası GKK'dan sonra mal kabuldedir; oradan statüsüyle alınır (sunucu yalnız mal kabulü kabul eder).
  const kabulden = !yeter && m.tasinan && kabul !== null ? alma(kabul.konumId, kabul.konum, null) : null;
  const istasyondan = yeter ? [] : istasyonlar.map((y) => ({ y, isi: alma(y.konumId, y.konum, y.buEmrin) }));
  const istekKontrolu = useKontrol({ baslik: 'Depodan istiyor musun?', dugme: 'İste', isler: depodan });
  const almaKontrolu = useKontrol({ baslik: 'Teslim alıyor musun?', dugme: 'Teslim al', isler: [...(kabulden ? [kabulden] : []), ...istasyondan.map((x) => x.isi)] });
  if (yeter && !istekKontrolu.pencere && !almaKontrolu.pencere) return null;
  const bekliyor = iste.komut.isPending || al.komut.isPending;
  return (
    <span className="tc-stok-eylem" role="group" aria-label="Malzemeyi iste">
      {depodan.length > 0 && <Dugme tur="birincil" simge="download" yukleniyor={bekliyor} onClick={() => istekKontrolu.sor()}>Depodan iste</Dugme>}
      {kabulden && <Dugme tur="birincil" simge="download" yukleniyor={bekliyor} onClick={() => almaKontrolu.sor([kabulden])}>{kabulden.nereden} yerinden al</Dugme>}
      {istasyondan.map(({ y, isi }) => (
        <Dugme key={isi.anahtar} tur="ikincil" simge="download" yukleniyor={bekliyor} onClick={() => almaKontrolu.sor([isi])}>
          {y.konum} istasyonundan al · {y.buEmrin ? 'bu emrin' : 'emirsiz'}
        </Dugme>
      ))}
      {istekKontrolu.pencere}
      {almaKontrolu.pencere}
      {iste.onayPenceresi}
      {al.onayPenceresi}
    </span>
  );
}

// Bana gelen (4843): gelen teslimler, önceki istasyonun sepetinde bekleyen parça (kart #1289; "Teslim al" çeker, hemen geçer) ve işlerin eksik
// girdisi iş iş tek listededir. Depocuda satır malzemenin geldiği yerdir.
function GelenIsleri({ gelenler, istasyonId, buIs }: { gelenler: Teslim[]; istasyonId: number; buIs: number | null }) {
  const buradaki = useIstasyonAdi(istasyonId);
  const gelecek = useQuery({
    queryKey: gelecekSepetAnahtari(istasyonId),
    queryFn: () => api.get<GelecekSepetCevabi>(`/stok/teslim-kutusu/sepet/gelecek?istasyonId=${istasyonId}`),
    enabled: istasyonId > 0,
  });
  const liste = useQuery({
    queryKey: isMalzemeleriAnahtari(istasyonId),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`),
    enabled: istasyonId > 0,
  });
  const onceki = istasyonId > 0 ? gelecek.data?.satirlar ?? [] : [];
  const isler = istasyonId > 0 ? (liste.data?.isler ?? []).filter((is) => is.uretimEmriId !== buIs) : [];
  const kartlar: MalzemeKartiCizimi[] = [
    ...gelenler.map((t): MalzemeKartiCizimi => ({
      anahtar: `t${t.id}`, ...isBilgisi(t.uretimEmriId, t), yer: t.kaynak.ad ?? t.kaynak.kod, ad: hataliAdi(t) ?? [t.malzemeAd ?? `Malzeme #${t.malzemeId}`, kaliteAdi(t.kaliteDurumu)].filter(Boolean).join(' · '), miktar: adetMetni(t.miktar, t), durum: GELDI, ton: 'bilgi',
      eylem: 'al', isi: teslimAlIsi(t, t.miktar), ciz: () => <GelenTeslim key={t.id} t={t} sade />,
    })),
    ...onceki.map((x): MalzemeKartiCizimi => ({
      anahtar: oncekiAnahtari(x), ...isBilgisi(x.uretimEmriId, x), yer: x.kaynak.ad, ad: kaliteliAd(x), miktar: adetMetni(x.miktar, x), durum: HAZIR, ton: 'bilgi',
      eylem: 'al', isi: cekIsi(x, x.miktar, buradaki, (k) => korumaliPost('/stok/teslim-kutusu/sepet/cek', cekGovdesi(istasyonId, x, x.miktar, k))),
      ciz: () => <OncekiSepetSatiri key={oncekiAnahtari(x)} istasyonId={istasyonId} x={x} sade />,
    })),
    ...girdiKartlari(isler, istasyonId, buradaki, gelenler, onceki),
  ];
  const simdi = new Set(isler.filter((x) => x.calisiyor).map((x) => x.uretimEmriId));
  const depoda = istasyonId === 0;
  return (
    <>
      {gelenler.length > 1 && <div className="tc-stok-dugmeler"><HepsiniAl gelenler={gelenler} /></div>}
      {!depoda && (liste.isPending || gelecek.isPending) && <DurumKutusu durum="yukleniyor" />}
      {[liste, gelecek].map((q, n) => q.isError && <DurumKutusu key={n} durum="hata" mesaj={hataMetni(q.error)} yenile={() => { void q.refetch(); }} />)}
      {(kartlar.length > 0 || depoda || (liste.isSuccess && gelecek.isSuccess)) && (
        <MalzemeIsleri ad="Bana gelenler" satir={depoda ? 'yer' : 'is'} kartlar={kartlar} bos={buIs === null ? 'Teslim almanızı bekleyen malzeme yok' : 'Başka teslim almanızı bekleyen malzeme yok'}
          kur={(k) => (depoda ? [{ anahtar: 'yer', baslik: 'Nereden geldi', gruplar: yereGore(k) }].filter((b) => b.gruplar.length > 0) : gelenBolumleri(iseGore(k, simdi)))} />
      )}
    </>
  );
}

// Üretim lotunun etiketi emrini taşır ("LT-1 · Emir X"); aynı emir satırda ikinci kez yazılmaz, başka emrin parçasıysa ikisi de görünür.
const lottaYazili = (s: { partiEtiketi: string | null; emirNo?: string | null | undefined }): boolean =>
  s.emirNo != null && (s.partiEtiketi ?? '').split(' · ').includes(`Emir ${s.emirNo}`);
const isBilgisi = (id: number | null, x: { urunAd?: string | null | undefined; emirNo?: string | null | undefined }) => ({ isId: id, isAd: x.urunAd ?? null, isNo: x.emirNo ?? null });
const GIRDI_ROZETI = {
  tamam: { durum: BURADA, ton: 'tamam' }, istendi: { durum: ISTENDI, ton: 'uyari' }, yolda: { durum: YOLDA, ton: 'bilgi' }, eksik: { durum: EKSIK, ton: 'hata' },
} as const;
// İşlerin girdileri (kart #1289): bitmemiş her adımın girdisi adım bitene kadar durur. Gelen teslimin karşıladığı girdi ayrıca çizilmez.
function girdiKartlari(isler: IsMalzemeleriCevabi['isler'], istasyonId: number, buradaki: string, gelenler: readonly Teslim[], bekleyenler: GelecekSepetCevabi['satirlar']): MalzemeKartiCizimi[] {
  return isler.flatMap((is) => is.malzemeler.flatMap((m): MalzemeKartiCizimi[] => {
    const { hal } = girdiHali(m, is.uretimEmriId, gelenler, bekleyenler);
    if (hal === 'gelende') return [];
    const isi = hal === 'eksik' && !m.tasinan ? depodanIsteIsi(istasyonId, buradaki, is, m) : null;
    return [{
      anahtar: `g${is.uretimEmriId}-${is.opNo}-${m.malzemeId}`, ...isBilgisi(is.uretimEmriId, is), yer: m.yerler[0]?.konum ?? '', ad: m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`,
      miktar: adetMetni(m.gereken, girdiOlcusu(m)), ...GIRDI_ROZETI[hal],
      eylem: isi === null ? null : 'iste', isi: isi === null || m.yolda === undefined ? isi : { ...isi, not: `Yolda ${birimliMiktar(m.yolda, m.birim)} daha var; bu sayıya katılmadı` },
      ciz: () => <IsMalzemesiSatiri istasyonId={istasyonId} is={is} m={m} secili={false} />,
    }];
  }));
}

// Elimdekiler (751 b, 809): istasyon sepeti ("Sonraki istasyona" burada, 752 b), sonra serbest teslim formu. İstenenler kendi ekranındadır.
// Terminalden açılınca istasyon terminalinkidir (#24).
function TeslimEt(o: { kutu: TeslimKutusuCevabi; baslangic: OkutulanHedef | null; okunan: Okunan | null; buradaki: number | null; depoSepeti: boolean; teslim: PanelTeslimi | null }) {
  const depocu = useIslem('stok.transfer');
  return (
    <>
      {o.okunan?.cevap.tur === 'malzeme' && <PanelSevk key={o.okunan.kod} okunan={o.okunan} />}
      <Sepet kutu={o.kutu} depoSepeti={o.depoSepeti} buradaki={o.buradaki} />
      {/* Depocunun ana işi buradan emre/adıma teslimdir (4475): bölüm ona açık gelir. */}
      <AcilirBolum baslik="Başka yere teslim et" simge="pin" ilkAcik={o.baslangic !== null || o.teslim !== null || depocu} className="tc-stok-elimde-bolum">
        <MalzemeTeslimEt kutu={o.kutu} baslangic={o.baslangic} buradaki={o.buradaki} teslim={o.teslim} />
      </AcilirBolum>
    </>
  );
}

// Gönderdiklerim gideceği yere göredir; reddedilen ne yapacağını bekler, önce o gelir.
function Gonderdiklerim({ gonderilen }: { gonderilen: readonly Teslim[] }) {
  const kartlar = gonderilen.map((t): MalzemeKartiCizimi => {
    const d = birakmaGeriAlinir(t, Date.now()) ? { etiket: 'Bırakıldı', ton: 'bilgi' as const } : teslimRozeti(t);
    return { anahtar: `y${t.id}`, ...isBilgisi(t.uretimEmriId, t), yer: t.hedef.ad ?? t.hedef.kod, ad: hataliAdi(t) ?? t.malzemeAd ?? `Malzeme #${t.malzemeId}`, miktar: adetMetni(t.miktar, t), durum: d.etiket, ton: d.ton, eylem: null, isi: null, ciz: () => <GonderilenTeslim t={t} /> };
  });
  const redler = new Set(gonderilen.filter((t) => t.durum === 'red').map((t) => `y${t.id}`));
  const birakilan = new Set(gonderilen.filter((t) => birakmaGeriAlinir(t, Date.now())).map((t) => `y${t.id}`));
  return (
    <MalzemeIsleri ad="Gönderdiklerim" satir="yer" kartlar={kartlar} bos="Yolda malzemeniz yok"
      kur={(k) => [
        { anahtar: 'red', baslik: 'Geri dönen', gruplar: yereGore(k.filter((x) => redler.has(x.anahtar)), 'red') },
        { anahtar: 'yolda', baslik: 'Yolda, alınmadı', gruplar: yereGore(k.filter((x) => !redler.has(x.anahtar) && !birakilan.has(x.anahtar))) },
        { anahtar: 'birakilan', baslik: 'Bırakıldı', gruplar: yereGore(k.filter((x) => birakilan.has(x.anahtar))) },
      ].filter((b) => b.gruplar.length > 0)} />
  );
}

const hataliNotu = (h: { ad: string; miktar: string }, x: Olcu): string => `${adetSayisi(h.miktar, { birAdet: x.birAdet })} hatalı: yalnız ${h.ad}`;
function MalzemeTeslimEt({ kutu, baslangic, buradaki, teslim }: { kutu: TeslimKutusuCevabi; baslangic: OkutulanHedef | null; buradaki: number | null; teslim: PanelTeslimi | null }) {
  const araStok = useAraStok();
  // Depodan gönderim depo işlemidir (stok.transfer); sunucu da denetler.
  const depocu = useIslem('stok.transfer');
  // 4475 D3b: malzeme sayfasından gelince kaynak o konumdur, satır yüklenince o malzeme ve parti seçilir.
  // Konum bu panelin kaynakları arasında değilse (ör. istasyon konumu) yer boş açılır, kişi seçer.
  const [kaynak, setKaynak] = useState(() => (teslim
    ? ([...kutu.depoKonumlari, ...kutu.araAlanlar].some((k) => k.id === teslim.konumId) ? yerDegeri({ konumId: teslim.konumId }) : '')
    : buradaki === null ? '' : yerDegeri({ istasyonId: buradaki })));
  const [hedef, setHedef] = useState(() => (baslangic === null ? '' : yerDegeri(baslangic.yer)));
  const [satir, setSatir] = useState('');
  const [miktar, setMiktar] = useState('');
  const [not, setNot] = useState('');
  const [haritaAcik, setHaritaAcik] = useState(false);
  const [okutAcik, setOkutAcik] = useState(false);
  // 4475: depodan emre teslimde emir ve adım seçilir; hedef adımın istasyonudur, etiket "SONRAKİ OP n" yazar.
  const [emreMi, setEmreMi] = useState(depocu);
  const [emir, setEmir] = useState('');
  const [adim, setAdim] = useState<Adim | null>(null);
  const emirAdimlari = useEmrinAdimlari(emreMi && emir !== '' ? Number(emir) : null);
  // Okutulan kişi kodu (299 b): hedef elle değişince düşer; gönderimde sunucu kodu yeniden doğrular.
  const [alici, setAlici] = useState<OkutulanHedef['alici']>(() => baslangic?.alici ?? null);
  const hedefSec = (deger: string) => { setHedef(deger); setAlici(null); };
  // Son gönderimin yeri ve sırası: aynı yere yeni gönderim taşıma yolunu yeniden oynatır.
  const [gonderilen, setGonderilen] = useState<{ yer: string; sira: number } | null>(null);
  const kaynakYeri = yerCoz(kaynak);
  // İstasyondan gönderimde sepet okunur: satır, emrin rotasındaki sonraki istasyonu da taşır.
  const istasyondan = kaynakYeri !== null && 'istasyonId' in kaynakYeri;
  const yerdeki = useQuery<{ satirlar: (YerdekiStokCevabi['satirlar'][number] & Partial<Pick<IstasyonSepetiSatiri, 'sonraki' | 'sonrakiYok' | 'koken' | 'depoda'>>)[] }>({
    queryKey: istasyondan ? istasyonSepetiAnahtari(kaynakYeri.istasyonId) : [...KUTU, 'yerdeki', kaynak],
    queryFn: () => (istasyondan
      ? api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${kaynakYeri.istasyonId}`)
      : api.get<YerdekiStokCevabi>(`/stok/teslim-kutusu/yerdeki-stok?${new URLSearchParams(yerSorgusu(kaynakYeri))}`)),
    enabled: kaynakYeri !== null,
  });
  const araAlanaMi = kutu.araAlanlar.some((a) => yerDegeri({ konumId: a.id }) === hedef);
  const etiketle = useTeslimEtiketi();
  // 4404: açılan teslimin malzeme etiketi bu cihazda basılır; ara alana bırakma ve elden teslim kendi iletisini önde söyler.
  const gonder = useStokKomutu((g: TeslimGonderGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g).then((c) => {
    const on = araAlanaMi ? 'Ara alana bırakıldı; stok oraya taşındı.' : alici ? `${alici.ad ?? 'Alıcıya'} elden teslim edildi; stok istasyonuna geçti.` : '';
    etiketle(cevaptakiTeslimler(c), on === '' ? {} : { on });
    return c;
  }), null, () => {
    setSatir(''); setMiktar(''); setNot(''); setAlici(null); kapaliyiBirak();
    setGonderilen((g) => ({ yer: `${kaynak}>${hedef}`, sira: (g?.sira ?? 0) + 1 }));
    // Satır boşalınca bu yer listede kendi adıyla (mal kabul alanı) görünürdü.
    if (degerinYeri(sonYerler, hedef)?.tur === 'raf') setHedef('');
  });
  // Karar bekleyen ve red parça gönderilmez; satırı seçilirse aynı lotun serbest parçası giderdi.
  const satirlar = (yerdeki.data?.satirlar ?? []).filter(teslimeUygun);
  const [onSecimBitti, setOnSecimBitti] = useState(teslim === null);
  useEffect(() => {
    if (onSecimBitti || teslim === null || yerdeki.data === undefined || kaynak !== yerDegeri({ konumId: teslim.konumId })) return;
    const i = yerdeki.data.satirlar.filter(teslimeUygun).findIndex((s) => s.malzemeId === teslim.malzemeId && s.partiId === teslim.partiId && s.statuId === teslim.statuId && (s.kaliteDurumu ?? 'serbest') === 'serbest');
    if (i >= 0) setSatir(String(i));
    setOnSecimBitti(true);
  }, [onSecimBitti, teslim, yerdeki.data, kaynak]);
  const secili = satirlar.find((s, i) => String(i) === satir);
  // Başka istasyonda ayrılmış hatalı yalnız oraya gider; hedef o istasyonsa sağlamın yanında o da gönderilir.
  const hatalilar = secili?.hatali ?? [];
  const enCokGiden = secili === undefined ? null : bindenMetin([secili, ...hatalilar.filter((h) => yerDegeri({ istasyonId: h.istasyonId }) === hedef)].reduce((t, x) => t + binde(x.miktar), 0));
  // 5000: bitmiş iş yalnız seçili yerde eksiğini kapatacak parçası varken seçilir; satırı ile işi birlikte seçilir ve bırakılır.
  const kapaliIsler = satirlar.flatMap((s, i) => (s.kapaliIs && s.uretimEmriId != null ? [{ satir: String(i), id: s.uretimEmriId, sonraki: s.sonraki ?? null, emirNo: s.emirNo ?? `#${String(s.uretimEmriId)}`, neden: kapaliIsHali(s)! }] : []));
  const emirSec = (v: string) => { setEmir(v); setAdim(null); };
  const [kapaliSecili, setKapaliSecili] = useState(false);
  const kapaliyiBirak = () => { if (kapaliSecili) { emirSec(''); setKapaliSecili(false); } };
  const listedenEmir = (v: string) => {
    const k = kapaliIsler.find((x) => String(x.id) === v);
    emirSec(v);
    setKapaliSecili(k !== undefined);
    if (k ? String(secili?.uretimEmriId) !== v : secili?.kapaliIs) { setSatir(k?.satir ?? ''); setMiktar(''); if (k?.sonraki) hedefSec(yerDegeri({ istasyonId: k.sonraki.istasyonId })); }
  };
  // Hatalı bir operasyona değil istasyonuna döner: iş ve adım seçilmez.
  const hataliHedefi = (istasyonId: number) => { setEmreMi(false); emirSec(''); setKapaliSecili(false); hedefSec(yerDegeri({ istasyonId })); };
  const depoSecenekleri: OkutSecenegi[] = kutu.depoKonumlari.map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Depo', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const araAlanSecenekleri: OkutSecenegi[] = kutu.araAlanlar.map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Ara alan', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const kaynaklar: OkutSecenegi[] = [
    ...kutu.istasyonlar.map((i) => ({ deger: yerDegeri({ istasyonId: i.id }), grup: 'İstasyon', baslik: i.ad, alt: i.kod })),
    ...araAlanSecenekleri,
    ...(depocu ? depoSecenekleri : []),
  ];
  // Rotası biten parçada depo ve alanlar son adımın yerleridir; mal kabul alanı seçenek değildir (5440).
  const biten = secili?.sonrakiYok === 'son-adim' && secili.koken === 'uretim';
  const sonYerler = biten ? satirinYerleri(kutu, { sonraki: null, sonrakiYok: 'son-adim', koken: 'uretim', ...(secili.kaliteDurumu ? { kaliteDurumu: secili.kaliteDurumu } : {}), ...(secili.depoda ? { depoda: secili.depoda } : {}) }) : [];
  const hedefler: OkutSecenegi[] = [
    ...sonAdimSecenekleri(sonYerler),
    ...kutu.hedefIstasyonlar.map((i) => ({ deger: yerDegeri({ istasyonId: i.id }), grup: 'İstasyon', baslik: i.ad, alt: i.kod })),
    ...(biten ? [] : [...araAlanSecenekleri, ...depoSecenekleri]),
  ].filter((s) => s.deger !== kaynak);
  const hedefYeri = yerCoz(hedef);
  const yol = tasimaYolu(kutu.zemin, kaynakYeri, hedefYeri);
  const gitti = gonderilen?.yer === `${kaynak}>${hedef}`;
  // Okutulan kişinin istasyonu buradan gönderilebilecek yerlerde değilse hedef boş sayılır; gerisini sunucu yine denetler.
  const hedefGecerli = hedefler.some((h) => h.deger === hedef);
  const gonderilebilir = kaynakYeri !== null && hedefYeri !== null && hedefGecerli && secili !== undefined && miktar.trim() !== '';
  // Emre teslimde adım seçilmeden gönderilmez; rotası olmayan emirde adım yoktur, yer elle seçilir.
  const adimEksik = emreMi && adim === null && (emir === '' || (emirAdimlari.data?.adimlar.length ?? 1) > 0);
  const sonrakiOpNo = secili?.kapaliIs ? secili.sonraki?.opNo ?? null : null;
  const oneri = emirAdimlari.data ? onerilenAdim(emirAdimlari.data.adimlar, sonrakiOpNo) : null;
  const olcu: Olcu = { birAdet: secili?.birAdet };
  const giden = secili && stokMiktari(miktar, enCokGiden!, olcu);
  const kontrol = useKontrol({ baslik: 'Gönderiyor musun?', dugme: emreMi ? 'Etiket bas ve teslim et' : 'Teslim et', isler: !gonderilebilir || adimEksik ? [] : [{
    anahtar: `f${satirAnahtari(secili)}`, ad: kaliteliAd(secili), imza: secili.miktar,
    is: emreMi && emir !== '' ? isMetni({ emirNo: emirAdimlari.data?.emirNo, urunAd: adim ? `OP ${adim.opNo}` : null }) : secili.emirNo ?? null,
    engel: hatalilar.length > 0 && Number(giden) > Number(enCokGiden) ? `En çok ${adetSayisi(enCokGiden!, olcu)} gönderilir. ${hatalilar.map((h) => hataliNotu(h, olcu)).join(', ')}.` : null,
    miktar: adetSayisi(giden!, olcu), nereden: yerAdi(kutu, kaynakYeri), nereye: yerAdi(kutu, hedefYeri, sonYerler), not: alici ? ELDEN_NOTU(alici.ad) : null,
    yaz: (kaynakKimligi) => gonder.komut.mutateAsync({
      malzemeId: secili.malzemeId, miktar: giden!, partiId: secili.partiId, statuId: secili.statuId,
      // 4494 D1: satır emirliyse (partinin emri ya da 4481 D2 rezerv payı) gönderim o emirle; sepet ekranıyla aynı kural.
      ...(secili.uretimEmriId != null ? { uretimEmriId: secili.uretimEmriId } : {}), ...kaliteGovdesi(secili),
      kaynak: kaynakYeri, hedef: hedefYeri, not: not.trim() === '' ? null : not, kaynakKimligi, aliciKodu: alici?.kod ?? null,
      ...(emreMi && emir !== '' ? { uretimEmriId: Number(emir), isEmriId: adim?.isEmriId ?? null } : {}),
      ...(birakilir(degerinYeri(sonYerler, hedef)) ? { birak: true } : {}),
    }),
  }] });
  const gonderiliyor = (o: FormEvent) => {
    o.preventDefault();
    if (!gonderilebilir || adimEksik) return;
    kontrol.sor();
  };
  if (kaynaklar.length === 0) {
    return <DurumKutusu durum="bos" mesaj="Gönderebileceğiniz istasyon yok. Depodan malzeme için İste'yi kullanın." />;
  }
  return (
    <form className="tc-stok-form" onSubmit={gonderiliyor}>
      <OkutSecici etiket="Nereden" bos="Yer seçin" secenekler={kaynaklar} deger={kaynak} sec={(v) => { setKaynak(v); setSatir(''); kapaliyiBirak(); }} />
      {kaynakYeri !== null && (
        yerdeki.isPending ? <DurumKutusu durum="yukleniyor" />
          : yerdeki.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(yerdeki.error)} />
          : satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu yerde stok görünmüyor" />
          : (
            <OkutSecici
              etiket="Malzeme"
              bos="Malzeme seçin"
              secenekler={satirlar.map((s, i) => ({
                deger: String(i),
                // 4660 (kart 2, b): başlık malzeme; altta biten adım ve hangi ürün için.
                baslik: s.ad ?? s.kod ?? `#${s.malzemeId}`,
                alt: [araStok(s.statuId)?.rozet ?? (s.hatali !== undefined && Number(s.miktar) === 0 ? null : 'Serbest'), ...(araStok(s.statuId) ? [urunSatiri(araStok(s.statuId)!)] : []), kaliteAdi(s.kaliteDurumu), s.partiEtiketi, lottaYazili(s) ? null : s.emirNo, ...(s.hatali ?? []).map((h) => hataliNotu(h, s))].filter(Boolean).join(' · ') || null,
                sag: adetSayisi(s.miktar, { birAdet: s.birAdet }),
              }))}
              deger={satir}
              sec={(v) => {
                setSatir(v); setMiktar('');
                // Emirli satırda (4494) emre teslim aynı emirle açılır; depocu başka emir seçebilir.
                const x = satirlar[Number(v)];
                if (emreMi && x?.uretimEmriId != null && (emir === '' || kapaliSecili || x.kapaliIs)) { emirSec(String(x.uretimEmriId)); setKapaliSecili(x.kapaliIs !== undefined); } else if (emreMi) kapaliyiBirak();
                // En kolay yol: rotadaki sonraki istasyon hedefe kendiliğinden yazılır; kişi isterse değiştirir.
                const s = x?.sonraki;
                if (s) hedefSec(yerDegeri({ istasyonId: s.istasyonId }));
                // Satırda yalnız hatalı varsa gideceği tek yer ayrıldığı istasyondur.
                if (x?.hatali?.length === 1 && Number(x.miktar) === 0) hataliHedefi(x.hatali[0]!.istasyonId);
              }}
            />
          )
      )}
      {secili?.kapaliIs && <p className="tc-stok-bilgi" role="status">{kapaliIsNotu(secili)}</p>}
      {hatalilar.map((h) => (
        <p key={h.istasyonId} className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">
          <Simge ad="alert" /> {hataliNotu(h, olcu)}; kaliteye oradan teslim edilir.
          {hedef !== yerDegeri({ istasyonId: h.istasyonId }) && <Dugme onClick={() => hataliHedefi(h.istasyonId)}>Hedef yap</Dugme>}
        </p>
      ))}
      {secili?.sonraki && (
        <p className="tc-stok-bilgi" role="status">
          <Simge ad="route" /> Rotada sonraki: {secili.sonraki.ad} (OP {secili.sonraki.opNo})
          {hedef !== yerDegeri({ istasyonId: secili.sonraki.istasyonId }) && (
            <Dugme onClick={() => hedefSec(yerDegeri({ istasyonId: secili.sonraki!.istasyonId }))}>Hedef yap</Dugme>
          )}
        </p>
      )}
      {depocu && (
        <div className="tc-stok-eylem" role="group" aria-label="Teslim türü">
          <Dugme tur={emreMi ? 'birincil' : 'ikincil'} aria-pressed={emreMi} simge="route" onClick={() => { setEmreMi(true); if (secili?.kapaliIs) { emirSec(String(secili.uretimEmriId)); setKapaliSecili(true); } }}>Emre / adıma</Dugme>
          <Dugme tur={emreMi ? 'ikincil' : 'birincil'} aria-pressed={!emreMi} simge="pin" onClick={() => { setEmreMi(false); emirSec(''); setKapaliSecili(false); }}>Bir yere</Dugme>
        </div>
      )}
      {emreMi && (
        <>
          <EmirOkutSecici okut deger={emir} degistir={listedenEmir} ekler={kapaliIsler} />
          {emir !== '' && <AdimSecici emirId={Number(emir)} sonrakiOpNo={sonrakiOpNo} deger={adim?.isEmriId ?? null} degistir={(a) => { setAdim(a); if (a.istasyonId !== null) hedefSec(yerDegeri({ istasyonId: a.istasyonId })); }} />}
          {adim?.durum === 'tamam' && !secili?.kapaliIs && (
            <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">OP {adim.opNo} bitmiş; teslim yine yapılır, adımın doğru olduğuna bakın.</p>
          )}
          {emir !== '' && adim === null && oneri && (
            <Dugme simge="check" onClick={() => { const a = oneri; setAdim(a); if (a.istasyonId !== null) hedefSec(yerDegeri({ istasyonId: a.istasyonId })); }}>
              Önerilen adımı seç (OP {oneri.opNo})
            </Dugme>
          )}
        </>
      )}
      <div className="tc-stok-iki">
        <Girdi etiket={olcu.birAdet === undefined ? 'Miktar' : 'Miktar (adet)'} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} required
          ipucu={secili ? hatalilar.length > 0 ? `Buradan ${hedefYeri === null ? '' : 'bu yere '}en çok ${adetSayisi(enCokGiden!, olcu)} gönderilir; statü değişmez.` : `Burada ${adetSayisi(secili.miktar, olcu)} var; statü değişmez.` : undefined} />
        <OkutSecici etiket="Nereye" bos="Hedef seçin" secenekler={hedefler} deger={hedef} sec={hedefSec} />
      </div>
      {alici && hedefGecerli && <p className="tc-stok-bilgi" role="status">{ELDEN_NOTU(alici.ad)}</p>}
      {alici && hedef !== '' && !hedefGecerli && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{alici.ad ?? 'Okutulan kişi'} buradan teslim edilebilecek bir istasyonda değil; listeden bir hedef seçin.</p>
      )}
      {yol && kaynakYeri && hedefYeri && (
        <TasimaYolu key={`${kaynak}>${hedef}>${gitti ? gonderilen?.sira : 0}`} yol={yol} kaynakAd={yerAdi(kutu, kaynakYeri)} hedefAd={yerAdi(kutu, hedefYeri, sonYerler)}
          etiket={!gitti ? 'taşıma yolu' : araAlanaMi ? 'bırakıldı' : 'gönderildi; teslim alınınca sepette görünür'} />
      )}
      <div className="tc-stok-eylem">
        <Dugme simge="scan" onClick={() => setOkutAcik(true)}>Nereye: QR okut</Dugme>
        {kutu.harita && <Dugme simge="grid" onClick={() => setHaritaAcik(true)}>Haritadan seç</Dugme>}
      </div>
      {okutAcik && <HedefOkutucu hedefler={hedefler} kapat={() => setOkutAcik(false)} sec={(d, a) => { setHedef(d); setAlici(a); setOkutAcik(false); }} />}
      {haritaAcik && kutu.harita && (
        <HaritaSecici kutu={kutu} haritasi={kutu.harita} kapat={() => setHaritaAcik(false)} sec={(konumId) => { hedefSec(yerDegeri({ konumId })); setHaritaAcik(false); }} />
      )}
      <Girdi etiket="Not" maxLength={200} value={not} onChange={(o) => setNot(o.target.value)} />
      {emreMi && (
        <EtiketOzeti emirNo={emirAdimlari.data?.emirNo ?? null} adim={adim} adet={miktarGirdisi(miktar)} malzeme={secili ? (secili.ad ?? secili.kod ?? null) : null}
          kaynak={kaynakYeri ? `DEPO · ${yerAdi(kutu, kaynakYeri)}` : '—'} />
      )}
      <div className="tc-stok-sag">
        <Dugme tur="birincil" simge={emreMi ? 'tag' : 'upload'} type="submit" disabled={!gonderilebilir || adimEksik} yukleniyor={gonder.komut.isPending}>
          {emreMi ? 'Etiket bas ve teslim et' : 'Teslim et'}
        </Dugme>
      </div>
      {kontrol.pencere}
      {gonder.onayPenceresi}
    </form>
  );
}

// İstasyon sepeti (kart #1353): istasyona teslim alınan ve orada üretilen malzeme, getiren ya da üreten kişiyle. Kapsamdaki
// herkes görür ve gönderebilir; sayımla statü dönüşümü de burada görünür (stok aynı istasyon konumundadır).
// Süzgeç operatörün sorusudur (4843): ne göndereceğim, ne işleyeceğim, gönderdiğim alındı mı. Sepetim herkesin kendi sepetidir (Soru 133).
type SepetSuzgeci = 'gonder' | 'isle' | 'yolda' | 'depo';
function Sepet({ kutu, depoSepeti, buradaki }: { kutu: TeslimKutusuCevabi; depoSepeti: boolean; buradaki: number | null }) {
  const [secilen, setSecilen] = useState<SepetSuzgeci | null>(depoSepeti ? 'depo' : null);
  const [topluSuruyor, setTopluSuruyor] = useState(false);
  // 4481 D3: paneldeki istasyon; yoksa ilk istasyon sessizce seçilmez.
  const istasyonId = buradaki ?? 0;
  const buradakiAd = useIstasyonAdi(istasyonId);
  const etiketle = useTeslimEtiketi();
  const teslimler = useRef<Teslim[]>([]);
  const sepet = useQuery({
    queryKey: istasyonSepetiAnahtari(istasyonId),
    queryFn: () => api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${istasyonId}`),
    enabled: istasyonId > 0,
  });
  const hepsi = sepet.data?.satirlar ?? [];
  const islenecek = hepsi.filter((x) => x.koken === 'teslim' && x.sonrakiYok !== 'rota-disi');
  const gonderilecek = hepsi.filter((x) => !islenecek.includes(x));
  // Boş süzgeçle açılıp dolu olanı gizlemesin.
  const suzgec = secilen ?? (gonderilecek.length === 0 && islenecek.length > 0 ? 'isle' : gonderilecek.length === 0 && kutu.gonderdiklerim.length > 0 ? 'yolda' : 'gonder');
  const cip = (anahtar: SepetSuzgeci, baslik: string, sayi: number | null) => (
    <button key={anahtar} type="button" className="tc-stok-cip" aria-pressed={suzgec === anahtar} onClick={() => setSecilen(anahtar)}>{baslik}{sayi !== null && <> <b>{sayi}</b></>}</button>
  );
  const sayili = sepet.isSuccess;
  const satirlar = suzgec === 'isle' ? islenecek : gonderilecek;
  const kartlar = satirlar.map((x): MalzemeKartiCizimi => {
    const gider = rotadaGidenler([x]).length > 0;
    const isi = gider ? rotayaGonderIsi(istasyonId, x, buradakiAd, (t) => { teslimler.current.push(...t); }) : null;
    return {
      anahtar: `s${sepetSatiriAnahtari(x)}`, ...isBilgisi(x.uretimEmriId, x), yer: x.sonraki?.ad ?? '', ad: kaliteliAd(x), miktar: adetMetni(x.miktar, x),
      ...(!teslimeUygun(x) ? { durum: kaliteAdi(x.kaliteDurumu)!, ton: 'uyari' as const } : suzgec === 'isle' ? { durum: 'İşlenecek', ton: 'pasif' as const } : gider ? { durum: [`→ ${x.sonraki!.ad}`, kapaliIsHali(x)].filter(Boolean).join(' · '), ton: 'tamam' as const } : x.depoda ? { durum: 'Depoda', ton: 'tamam' as const } : x.sonrakiYok === 'fason' ? { durum: gonderParcasi(x).durum, ton: 'bilgi' as const } : Number(x.miktar) <= 0 ? { durum: 'Yolda', ton: 'uyari' as const } : { durum: 'Yer seçilecek', ton: 'uyari' as const }),
      eylem: gider ? 'gonder' : null, isi, ciz: () => <SepetSatiri istasyonId={istasyonId} x={x} emirler={sepet.data!.emirler} kilitli={topluSuruyor} sade />,
    };
  });
  return (
    <>
      <div className="tc-stok-cipler" role="group" aria-label="Sepet süzgeci">
        {cip('gonder', 'Gönderilecek', sayili ? gonderilecek.length : null)}
        {cip('isle', 'İşlenecek', sayili ? islenecek.length : null)}
        {cip('yolda', 'Gönderdiklerim', kutu.gonderdiklerim.length)}
        {cip('depo', 'Depo sepetim', null)}
      </div>
      {suzgec === 'depo' ? <DepoSepeti />
        : suzgec === 'yolda' ? <Gonderdiklerim gonderilen={kutu.gonderdiklerim} />
        : kutu.istasyonlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Kapsamınızda istasyon yok; istasyon sepeti istasyona bağlıdır." />
        : istasyonId === 0 ? <DurumKutusu durum="bos" mesaj="İstasyon seçin: Elimdekiler seçili istasyonun sepetidir." />
        : sepet.isPending ? <DurumKutusu durum="yukleniyor" />
        : sepet.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(sepet.error)} yenile={() => { void sepet.refetch(); }} />
        : (
          <>
            {suzgec === 'gonder' && <RotayaGoreGonder istasyonId={istasyonId} satirlar={satirlar} suruyor={setTopluSuruyor} />}
            <MalzemeIsleri key={suzgec} ad={`${sepet.data.istasyon.ad} sepeti`} satir="is" kartlar={kartlar}
              bos={suzgec === 'isle' ? 'Burada işlenecek malzeme yok' : hepsi.length === 0 ? `${sepet.data.istasyon.ad} istasyon sepeti boş` : 'Gönderilecek malzeme yok'}
              kur={(k) => [{ anahtar: suzgec, baslik: suzgec === 'isle' ? 'Burada işlenecek' : satirlar.every((x) => x.depoda !== undefined) ? 'Biten, depoda' : 'Biten, gönderilecek', gruplar: iseGore(k) }].filter((b) => b.gruplar.length > 0)}
              bitti={(_, n) => { etiketle(teslimler.current, { on: `${n} malzeme gönderildi.` }); teslimler.current = []; }} />
          </>
        )}
    </>
  );
}

// Teslim et'te hedef seçimi için depo zemini dama tahtası: konum olarak açılmış kare seçilir.
// Teslim yerinin etiketi okutulur; yalnız buradan gönderilebilecek hedeflerden biri seçilir, gerisini sunucu yine denetler.
function HedefOkutucu({ hedefler, kapat, sec }: { hedefler: Secenek[]; kapat: () => void; sec: (deger: string, alici: OkutulanHedef['alici']) => void }) {
  const [ileti, setIleti] = useState<string | null>(null);
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`),
    onSuccess: (c) => {
      const y = okutulanHedef(c);
      if (typeof y === 'string') { setIleti(y); return; }
      const deger = yerDegeri(y.yer);
      if (hedefler.some((h) => h.deger === deger)) { sec(deger, y.alici); return; }
      setIleti(`${c.tur === 'yer' ? c.yer.ad ?? c.yer.kod : c.tur === 'kisi' ? c.istasyon.ad : 'Bu yer'} buradan teslim edilebilecek yerlerde yok; listeden bir hedef seçin.`);
    },
  });
  return (
    <Pencere acik kapat={kapat} baslik="Nereye: QR okut">
      <div className="tc-stok-form">
        <KodOkuyucu okundu={(kod) => { setIleti(null); coz.mutate(kod); }} bekliyor={coz.isPending} ipucu="Teslim yerinin etiketi (istasyon, raf, alan) ya da alacak kişinin ekrandaki kodu." />
        {coz.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(coz.error)}</p>}
        {ileti && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{ileti}</p>}
      </div>
    </Pencere>
  );
}

function HaritaSecici({ kutu, haritasi, kapat, sec }: { kutu: TeslimKutusuCevabi; haritasi: NonNullable<TeslimKutusuCevabi['harita']>; kapat: () => void; sec: (konumId: number) => void }) {
  const { bina, kareBoyu } = haritasi;
  const nSut = Math.ceil((bina.x1 - bina.x0) / kareBoyu - 0.01), nSat = Math.ceil((bina.z1 - bina.z0) / kareBoyu - 0.01);
  const konumlar = new Map(kutu.depoKonumlari.map((k) => [k.kod, k]));
  return (
    <Pencere acik kapat={kapat} baslik="Haritadan seç">
      <div className="tc-stok-kaydir">
        <table className="tc-stok-dama">
          <tbody>
            {Array.from({ length: nSat }, (_, jj) => nSat - 1 - jj).map((j) => (
              <tr key={j}>
                <th scope="row">{j + 1}</th>
                {Array.from({ length: nSut }, (_, i) => {
                  const kare = `${sutunAdi(i)}${j + 1}`, kn = konumlar.get(`D-${kare}`);
                  return (
                    <td key={i}>
                      <button type="button" className={`tc-stok-kare ${kn ? 'tc-stok-kare-konum' : ''}`} disabled={!kn} onClick={() => kn && sec(kn.id)}
                        aria-label={`Kare ${kare}${kn ? '' : ', konum değil'}`}>
                        <span className="tc-stok-mono">{kare}</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr><th />{Array.from({ length: nSut }, (_, i) => <th key={i} scope="col">{sutunAdi(i)}</th>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="tc-stok-not">Harfler giriş kenarı boyunca, numaralar içeri. Yalnız konum olarak açılmış kare seçilir.</p>
    </Pencere>
  );
}

// Malzeme iste (soru 89, 96): depodan ya da malzemenin bulunduğu istasyondan istenir; istasyondan istenen o istasyonun yetkilisine düşer.
// Malzeme başka birindeyse Okutarak al bölümü onay beklemeden alır.
// 1338 a (madde 2): okutulan malzeme seçili gelir, teslim yeri paneldeki istasyondur (yoksa Bana), kaynak dokunulan karttır.
// 4646 D2 (kart a): terminal rotasındaki adımdan açılınca (istem) adımın girdisi seçili gelir ve Adet alanı çıkar: adet parça sayısı,
// miktar = adet x bir adetlik; hesaplanan miktar görünür ve elle değiştirilebilir. İstek notuna "N adet için" yazılır (uç değişmez).
function MalzemeIste({ kutu, okunan, istasyonId, istem = null }: { kutu: TeslimKutusuCevabi; okunan: Okunan | null; istasyonId: number | null; istem?: PanelIstemi | null }) {
  const araStok = useAraStok();
  const statuMetni = (id: number): string => { const a = araStok(id); return a === null ? `Statü #${id}` : [a.rozet, urunSatiri(a)].filter(Boolean).join(' · '); };
  const okunanMalzeme = okunan?.cevap.tur === 'malzeme' ? okunan.cevap.malzeme : null;
  const [kaynak, setKaynak] = useState('');
  const [ara, setAra] = useState(() => istem?.kod ?? okunanMalzeme?.kod ?? '');
  const [malzemeId, setMalzemeId] = useState<number | null>(() => istem?.malzemeId ?? okunanMalzeme?.id ?? null);
  const [adet, setAdet] = useState(() => (istem?.adet ? String(istem.adet) : ''));
  const [miktar, setMiktar] = useState(() => (istem?.adet ? adetMiktari(String(istem.adet), istem.birAdet) ?? '' : ''));
  const adetDegisti = (a: string) => { setAdet(a); const m = istem ? adetMiktari(a, istem.birAdet) : null; if (m !== null) setMiktar(m); };
  const istasyon = istasyonId === null ? '' : String(istasyonId);
  const [notAcik, setNotAcik] = useState(false);
  const [not, setNot] = useState('');
  const aranan = ara.trim();
  const malzemeler = useQuery({
    queryKey: [...KUTU, 'malzemeler', aranan],
    queryFn: () => api.get<IstekMalzemeleriCevabi>(`/stok/istek-malzemeleri?${new URLSearchParams({ ara: aranan })}`),
    enabled: aranan.length >= 2,
  });
  const yerler = useQuery({
    queryKey: [...KUTU, 'malzeme-yerleri', malzemeId ?? 0],
    queryFn: () => api.get<MalzemeYerleriCevabi>(`/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${malzemeId}`),
    enabled: malzemeId !== null,
  });
  // Aynı istasyon birden çok statüyle gelebilir; kaynak seçimi istasyon başınadır, statüyü kabul eden seçer.
  const kaynakIstasyonlar = [...new Map((yerler.data?.istasyonlar ?? []).filter((y) => String(y.istasyonId) !== istasyon).map((y) => [y.istasyonId, y])).values()];
  const kaynakAd = kaynakIstasyonlar.find((y) => String(y.istasyonId) === kaynak)?.ad;
  const iste = useStokKomutu((g: IstekAcGovdesi) => korumaliPost('/stok/malzeme-istekleri/ac', g), kaynakAd ? `İstek ${kaynakAd} istasyonuna gönderildi.` : 'İstek depoya gönderildi.', () => {
    setMalzemeId(null); setMiktar(''); setAdet(''); setNot(''); setNotAcik(false); setKaynak('');
  });
  const secili = malzemeler.data?.malzemeler.find((m) => m.id === malzemeId);
  // Adet yalnız adımın girdisi seçiliyken anlamlıdır; elle değişen miktar adetle tutmuyorsa nota adet yazılmaz.
  const adetli = istem !== null && secili?.id === istem.malzemeId && adetMiktari('1', istem.birAdet) !== null;
  const adetNotu = adetli && adet !== '' && adetMiktari(adet, istem.birAdet) === miktar.trim() ? `${adet} adet için (${istem.etiket})` : null;
  // İstasyondan istenen istek bir istasyona teslim edilir; sunucu da denetler.
  const istasyondan = kaynak !== '' && kaynakAd !== undefined;
  const istenen = miktarGirdisi(miktar);
  const kontrol = useKontrol({ baslik: 'İstiyor musun?', dugme: 'İste', isler: secili === undefined || miktar.trim() === '' ? [] : [{
    anahtar: `m${secili.id}`, ad: secili.ad ?? secili.kod, is: istem?.etiket ?? null, miktar: birimliMiktar(istenen, secili.birim), nereden: istasyondan ? kaynakAd : 'Depo',
    nereye: istasyonAdi(kutu, istasyonId) ?? 'Bana (istasyonsuz)', not: not.trim() || null,
    yaz: (kaynakKimligi) => iste.komut.mutateAsync({
      malzemeId: secili.id, miktar: istenen, istasyonId: istasyon === '' ? null : Number(istasyon),
      not: [adetNotu, not.trim()].filter((x) => x !== null && x !== '').join(' · ') || null, kaynakKimligi, ...(istasyondan ? { kaynakIstasyonId: Number(kaynak) } : {}),
    }),
  }] });
  const gonder = (o: FormEvent) => {
    o.preventDefault();
    if (secili === undefined || miktar.trim() === '' || (istasyondan && istasyon === '')) return;
    kontrol.sor();
  };
  const okutulan = okunan?.cevap.tur === 'malzeme' ? { kod: okunan.kod } : okunan?.cevap.tur === 'yer' ? { yerKodu: okunan.kod } : {};
  const eksikler = useEksikIsler(kutu, istasyonId);
  // Eksiği olan iş varken serbest istek kapalı bölümdedir; okutulan ya da rotadan gelen malzeme onu açar.
  const formAcik = eksikler.sayi === 0 || okunan !== null || istem !== null;
  const form = (
    <form className="tc-stok-form" onSubmit={gonder}>
        <Girdi etiket="Malzeme ara" type="search" placeholder="Kod ya da ad (en az 2 harf)" value={ara} onChange={(o) => { setAra(o.target.value); setMalzemeId(null); }} />
        {aranan.length >= 2 && (
          malzemeler.isPending ? <DurumKutusu durum="yukleniyor" />
            : malzemeler.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(malzemeler.error)} />
            : malzemeler.data.malzemeler.length === 0 ? <DurumKutusu durum="bos" mesaj="Katalogda eşleşen malzeme yok" />
            : (
              <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Malzemeler">
                {/* Seçilince yalnız seçilen kalır; "Değiştir" listeyi geri açar. */}
                {malzemeler.data.malzemeler.filter((m) => malzemeId === null || m.id === malzemeId).map((m) => {
                  const yok = Number(m.kullanilabilir) <= 0;
                  return (
                    <li key={m.id}>
                      <button type="button" className="tc-stok-is tc-stok-teslim-secim" aria-pressed={m.id === malzemeId} onClick={() => { setMalzemeId(m.id); setKaynak(''); }}>
                        <div>
                          <strong>{m.ad ?? m.kod}</strong>
                          <span className="tc-stok-mono">{m.kod}</span>
                          {m.statuler.map((s) => <span key={s.statuId}>{statuMetni(s.statuId)}: {birimliMiktar(s.miktar, m.birim)}</span>)}
                        </div>
                        {yok ? <Rozet ton="hata">Stokta yok</Rozet> : <Rozet ton="tamam">{birimliMiktar(m.kullanilabilir, m.birim)}</Rozet>}
                      </button>
                      {m.id === malzemeId && <Dugme simge="edit" onClick={() => setMalzemeId(null)}>Değiştir</Dugme>}
                    </li>
                  );
                })}
              </ul>
            )
        )}
        {secili !== undefined && (
          <>
            {Number(secili.kullanilabilir) <= 0 && kaynakIstasyonlar.length === 0 && <p className="tc-stok-not">Stokta yok: istek açılır, depo ve satın alma görür.</p>}
            <div className="tc-stok-secenekler" role="group" aria-label="Nereden">
              <button type="button" className="tc-stok-is tc-stok-teslim-secim tc-stok-kaynak-kart" aria-pressed={kaynak === ''} onClick={() => setKaynak('')}>
                <strong>Depo</strong><span>{birimliMiktar(yerler.data?.depo ?? secili.kullanilabilir, secili.birim)}</span>
              </button>
              {kaynakIstasyonlar.map((y) => (
                <button key={y.istasyonId} type="button" className="tc-stok-is tc-stok-teslim-secim tc-stok-kaynak-kart" aria-pressed={kaynak === String(y.istasyonId)} onClick={() => setKaynak(String(y.istasyonId))}>
                  <strong>{y.ad}</strong><span>{birimliMiktar(y.miktar, secili.birim)}</span>
                </button>
              ))}
            </div>
            {istasyondan && <p className="tc-stok-not">İstek o istasyonun yetkilisine düşer; kabul edince teslim gelir.</p>}
            {istasyondan && istasyon === '' && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">İstasyondan istemek için üstten bulunduğun istasyonu seç.</p>}
            {adetli && (
              <Girdi etiket="Adet" inputMode="numeric" value={adet} onChange={(o) => adetDegisti(o.target.value)}
                ipucu={`Kaç parça için · 1 parça = ${birimliMiktar(String(Math.round(Number(istem.birAdet) * 1e4) / 1e4), secili.birim)}`} />
            )}
            <Girdi etiket={`Miktar${secili.birim ? ` (${secili.birim})` : ''}`} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} required
              ipucu={`Teslim yeri: ${kutu.istasyonlar.find((i) => String(i.id) === istasyon)?.ad ?? 'Bana (istasyonsuz)'}`} />
            {notAcik || not !== ''
              ? <Girdi etiket="Not" maxLength={200} value={not} onChange={(o) => setNot(o.target.value)} />
              : <Dugme simge="plus" onClick={() => setNotAcik(true)}>Not ekle</Dugme>}
            <div className="tc-stok-sag">
              <Dugme tur="birincil" simge="plus" type="submit" disabled={miktar.trim() === '' || (istasyondan && istasyon === '')} yukleniyor={iste.komut.isPending}>İste</Dugme>
            </div>
          </>
        )}
    </form>
  );
  return (
    <>
      {eksikler.icerik}
      {!eksikler.bekliyor && (formAcik ? form : <AcilirBolum baslik="Başka malzeme iste" simge="plus" className="tc-stok-elimde-bolum">{form}</AcilirBolum>)}
      {kontrol.pencere}
      <OkutarakAl kutu={kutu} baslangic={okutulan} />
      <h3 className="tc-stok-teslim-baslik">İsteklerim</h3>
      {kutu.isteklerim.length === 0 ? <p className="tc-stok-not">Açık isteğiniz yok.</p> : (
        <ul className="tc-stok-isler tc-stok-teslim-liste tc-stok-isteklerim">
          {kutu.isteklerim.map((i) => (
            <li key={i.id} className="tc-stok-is">
              <div>
                <strong>{i.malzemeAd ?? `Malzeme #${i.malzemeId}`} · {i.durum === 'teslim' && i.karsilanan !== null ? `${miktarMetni(i.karsilanan)} / ${miktarMetni(i.miktar)} teslim` : miktarMetni(i.miktar)}</strong>
                <span>{i.kaynakIstasyonAd ? `${i.kaynakIstasyonAd} → ` : ''}{i.istasyonAd ?? 'Bana'} · {zamanMetni(i.acilis)}</span>
                {i.redNedeni && <span>Red: {i.redNedeni}</span>}
                <span className="tc-stok-mono">{i.no}</span>
              </div>
              <Rozet ton={istekDurumu(i).ton}>{istekDurumu(i).etiket}</Rozet>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Bu istasyonda malzemesi eksik işler (4843): istenmemiş ve yolda olmayan girdi iş iş durur, miktar kalan işin eksiğidir.
function useEksikIsler(kutu: TeslimKutusuCevabi, istasyonId: number | null): { sayi: number; bekliyor: boolean; icerik: ReactNode } {
  const id = istasyonId ?? 0;
  const buradaki = useIstasyonAdi(id);
  const liste = useQuery({
    queryKey: isMalzemeleriAnahtari(id),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${id}`),
    enabled: id > 0,
  });
  const gelecek = useQuery({
    queryKey: gelecekSepetAnahtari(id),
    queryFn: () => api.get<GelecekSepetCevabi>(`/stok/teslim-kutusu/sepet/gelecek?istasyonId=${id}`),
    enabled: id > 0,
  });
  if (id === 0) return { sayi: 0, bekliyor: false, icerik: null };
  const isler = liste.data?.isler ?? [];
  const kartlar = girdiKartlari(isler, id, buradaki, kutu.gelenler.filter((t) => banaCikan(t, id)), gelecek.data?.satirlar ?? []).filter((k) => k.durum === EKSIK);
  const simdi = new Set(isler.filter((x) => x.calisiyor).map((x) => x.uretimEmriId));
  const bekliyor = liste.isPending || gelecek.isPending;
  return {
    sayi: kartlar.length, bekliyor,
    icerik: bekliyor ? <DurumKutusu durum="yukleniyor" />
      : liste.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => { void liste.refetch(); }} />
      : kartlar.length === 0 ? null
      : <MalzemeIsleri ad="Malzemesi eksik işler" satir="is" kartlar={kartlar} bos="Eksik malzeme yok" kur={(k) => [{ anahtar: 'eksik', baslik: 'Eksiği olan işler', gruplar: iseGore(k, simdi) }].filter((b) => b.gruplar.length > 0)} />,
  };
}

// Sepet ikonu (3339 a): sepet doluyken üst çubukta kalem sayısıyla durur; basınca Okut paneli sepet açık gelir. Boşken yer tutmaz.
function SepetDugmesi() {
  const sepet = useTasimaSepeti(true, 60_000);
  const sayi = sepet.data?.satirlar.length ?? 0;
  if (sayi === 0) return null;
  const etiket = `Sepetim, ${sayi} kalem`;
  return (
    <button type="button" className="tc-kabuk-tema tc-stok-teslim-dugme" onClick={() => paneliAc({ sekme: 'sepet' })} aria-haspopup="dialog" aria-label={etiket} title={etiket}>
      <SepetIkonu sayi={sayi} />
    </button>
  );
}

export const ustEylemler: readonly UstEylem[] = [
  // Terminalde de görünür (2137-1 a): operatör teslim ve malzeme isteğine terminalden ulaşır.
  { anahtar: 'malzeme-teslim', sira: 100, islem: 'stok.istek', seritte: true, dugme: TeslimDugmesi },
  // Sepet ikonu Okut'un solunda durur (sira küçük önce).
  { anahtar: 'tasima-sepeti', sira: 99, islem: 'stok.istek', seritte: true, dugme: SepetDugmesi },
];
