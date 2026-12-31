import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { BakiyeSatiri, CikisGovdesi, CikisOnerisiCevabi, HareketCevabi, MalzemeAyarGovdesi, MalzemeAyrintiCevabi, RezerveEtGovdesi, RezerveKaldirGovdesi, RezervelerCevabi, SonPartilerCevabi, StatuDegistirGovdesi, TasimaGovdesi, UretimGirisiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Kart, KayitHatasi, Pencere, Rozet, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar, DURUM_ETIKETI, MALZEME_TURU, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { useKonumSecenekleri } from './MalKabul.tsx';
import { EmirBagi, hataMetni, KaliteRozeti, korumaliPost, SayfaBasi, useIslem, useStokKomutu } from './ortak.tsx';
import { elleNedenler, MusteriMali, kiminSutunu, nedenGovdesi, sahiplikKirilimi, useMalinSahibi, type ElleNeden } from './MusteriMali.tsx';
import { SepeteEklePenceresi } from './SepeteEkle.tsx';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { AmbalajIkonu } from './AmbalajIkonu.tsx';
import { EmirSecici } from './EmirSecici.tsx';
import { PartiBelgeleri } from './PartiBelgeleri.tsx';
import { PartiIziPenceresi } from './PartiIzi.tsx';
import { paneliAc } from './panel-olayi.ts';
import { binde, bindenMetin } from './teslim-plani.ts';
import { useStatuAdi, useStatuParcalari } from './statu.ts';
import { MALZEME_BOLUMLERI, MalzemeBolumIcerigi, MalzemeBolumSecici, MalzemeOzetSeridi, malzemeSekmeleri, type MalzemeBolumu } from './MalzemeBolumleri.tsx';
import './stok.css';

type Rezerve = MalzemeAyrintiCevabi['rezerveler'][number];
type Islem = { tur: 'cikis' | 'tasima' | 'statu'; b: BakiyeSatiri } | { tur: 'uretim' } | { tur: 'ayar' } | { tur: 'sepet'; konumId?: number }
  | { tur: 'rezerve-et' } | { tur: 'rezerve-kaldir'; r: Rezerve };

type SonParti = SonPartilerCevabi['partiler'][number];
const PARTI_SUTUNLARI: Sutun<SonParti>[] = [
  { anahtar: 'lot', baslik: 'Lot no', mono: true, sabit: 'sol', hucre: (p) => <Link to={`/stok?bolum=yapilanlar&partiId=${p.partiId}`}>{p.lotNo}</Link>, csv: (p) => p.lotNo },
  { anahtar: 'parti', baslik: 'Tedarikçi parti', kes: true, hucre: (p) => p.tedarikciPartiNo ?? '—' },
  { anahtar: 'dokum', baslik: 'Döküm no', mono: true, hucre: (p) => p.dokumNo ?? '—' },
  { anahtar: 'sertifikaNo', baslik: 'Sertifika no', mono: true, hucre: (p) => p.sertifikaNo ?? '—' },
  { anahtar: 'zaman', baslik: 'Geliş', hucre: (p) => zamanMetni(p.kayitZamani) },
  { anahtar: 'belge', baslik: 'Sertifika', hucre: (p) => (p.belgeler.length === 0 ? '—' : <PartiBelgeleri partiId={p.partiId} belgeler={p.belgeler} />) },
];

const URETILEN_SUTUNLARI: Sutun<SonParti>[] = [
  PARTI_SUTUNLARI[0]!,
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (p) => (p.uretim ? <EmirBagi id={p.uretim.emirId} no={p.uretim.emirNo} /> : '—') },
  { anahtar: 'zaman', baslik: 'Üretim', hucre: (p) => zamanMetni(p.kayitZamani) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (p) => (p.uretim?.geriAlindi ? <Rozet ton="pasif">Girişi geri alındı</Rozet> : 'Üretildi') },
];
// 5812: bakiye tablosunun altında eksinin işleri. Başka işin orada duran malzemesi satırı işlerin eksisinden az gösteriyorsa nedeni de yazılır.
const EKSI_ISI = { bitti: 'bitti', iptal: 'iptal edildi', acik: 'sürüyor' } as const;
export function eksininIsleri({ miktar, eksiIsler = [] }: Pick<BakiyeSatiri, 'miktar' | 'eksiIsler'>, birim: string | null): string[] {
  const toplam = eksiIsler.reduce((t, x) => t + binde(x.miktar), 0), fark = toplam + binde(miktar);
  return [...eksiIsler.map((x) => `${x.emirNo} (${EKSI_ISI[x.durum]}): ${birimliMiktar(x.miktar, birim)} eksik`),
    ...(eksiIsler.length > 0 && fark > 0 ? [`Toplam eksik ${birimliMiktar(bindenMetin(toplam), birim)}. Burada başka işin ${birimliMiktar(bindenMetin(fark), birim)} malzemesi durduğu için ${birimliMiktar(miktar, birim)} görünüyor.`] : [])];
}
const PARTI_SINIRI = 50;

// Malzemenin son partileri: satın alınanlar bağlı sertifikalarıyla (#1013), üretilenler emriyle (4927). İkisi ayrı okunur; üretilen partiler
// satın alınanı listenin sınırından düşürmez.
export function SonPartiler({ malzemeId }: { malzemeId: number }) {
  const oku = (uretilen: boolean) => ({
    queryKey: [...anahtarlar.hepsi, 'son-partiler', malzemeId, uretilen],
    queryFn: () => api.get<SonPartilerCevabi>(`/stok/malzemeler/${malzemeId}/son-partiler?sinir=${PARTI_SINIRI}${uretilen ? '&uretilen=1' : ''}`),
  });
  const alinan = useQuery(oku(false)), uretilen = useQuery(oku(true));
  const [iz, setIz] = useState<SonParti | null>(null);
  // Başka modül lotun izini adresle açar (?bolum=partiler&iz=<parti>).
  const [adres, setAdres] = useSearchParams();
  const adresIzi = Number(adres.get('iz'));
  // Kaybolan ya da yıpranan etiket buradan yeniden basılır (#1060).
  const eylem: Sutun<SonParti> = { anahtar: 'etiket', baslik: '', sabit: 'sag', hucre: (x) => <>
    <Dugme tur="ikincil" simge="truck" onClick={() => setIz(x)}>İz</Dugme>
    <EtiketMerkeziDugmesi tur="lot" idler={[x.partiId]}>Lot etiketi</EtiketMerkeziDugmesi>
  </> };
  const liste = (baslik: string, l: typeof alinan, sutunlar: Sutun<SonParti>[]) => {
    if (l.isError) return <Kart baslik={baslik}><DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /></Kart>;
    if (!l.data || l.data.partiler.length === 0) return null;
    return (
      <Kart baslik={baslik}>
        <Tablo etiket={baslik} kip="kaydir" sutunlar={[...sutunlar, eylem]} satirlar={l.data.partiler} satirAnahtari={(x) => x.partiId} />
        {l.data.partiler.length === PARTI_SINIRI && <p className="tc-stok-not">En yeni {PARTI_SINIRI} parti gösteriliyor.</p>}
      </Kart>
    );
  };
  return (
    <>
      {alinan.data?.partiler.length === 0 && uretilen.data?.partiler.length === 0 && <DurumKutusu durum="bos" mesaj="Bu malzemenin partisi yok." />}
      {(alinan.isPending || uretilen.isPending) && <DurumKutusu durum="yukleniyor" />}
      {liste('Üretilen partiler', uretilen, URETILEN_SUTUNLARI)}
      {liste('Partiler ve sertifikalar', alinan, PARTI_SUTUNLARI)}
      {iz && <PartiIziPenceresi partiId={iz.partiId} lotNo={iz.lotNo} kapat={() => setIz(null)} />}
      {!iz && Number.isSafeInteger(adresIzi) && adresIzi > 0 && <PartiIziPenceresi partiId={adresIzi} lotNo={null} kapat={() => { const y = new URLSearchParams(adres); y.delete('iz'); setAdres(y, { replace: true }); }} />}
    </>
  );
}

const rezerveToplami = (rezerveler: readonly Rezerve[], statuId: number | null): number =>
  rezerveler.filter((r) => r.statuId === statuId).reduce((t, r) => t + Number(r.miktar), 0);

function RezerveEtFormu({ malzemeId, statuler, kapat }: { malzemeId: number; statuler: number[]; kapat: () => void }) {
  const statuAdi = useStatuAdi();
  const [statu, setStatu] = useState(statuler.length === 1 ? String(statuler[0]) : '');
  const [emir, setEmir] = useState('');
  const [miktar, setMiktar] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: RezerveEtGovdesi) => korumaliPost<RezervelerCevabi>('/stok/rezerve-et', g), 'Emre ayrıldı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik="Rezerve et" tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({ malzemeId, statuId: Number(statu), uretimEmriId: Number(emir), miktar: miktarGirdisi(miktar) })}>Rezerve et</Dugme>}>
      <div className="tc-stok-form">
        <Secim etiket="Statü" value={statu} onChange={(e) => setStatu(e.target.value)} bosSecenek="Seçin" required secenekler={statuler.map((x) => ({ deger: String(x), baslik: statuAdi(x) }))} />
        <EmirSecici deger={emir} degistir={setEmir} zorunlu ipucu="Statü bu emrin rotasında olmalı (aynı ürün ve OP)." />
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} required ipucu="En çok statüde kimseye ayrılmamış kadar." />
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

function RezerveKaldirFormu({ malzemeId, r, kapat }: { malzemeId: number; r: Rezerve; kapat: () => void }) {
  const statuAdi = useStatuAdi();
  const [miktar, setMiktar] = useState('');
  const [neden, setNeden] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: RezerveKaldirGovdesi) => korumaliPost<RezervelerCevabi>('/stok/rezerve-kaldir', g), 'Rezerve kaldırıldı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik={`Rezerveyi kaldır: ${r.emirNo ?? `#${r.uretimEmriId}`}`} tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({
        malzemeId, statuId: r.statuId, uretimEmriId: r.uretimEmriId, neden, ...(miktar ? { miktar: miktarGirdisi(miktar) } : {}),
      })}>Rezerveyi kaldır</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">{statuAdi(r.statuId)} · ayrılan {miktarMetni(r.miktar)}. Malzeme statüsünü korur; aynı ürün ve OP'nin başka emri kullanabilir.</p>
        {r.statuId !== null && (
          <p className="tc-stok-not" role="note">
            Kaldırılan kısım statüde sahipsiz kalır: plan bu emre yeniden ihtiyaç gösterir. <Link to="/stok/malzemeler?gorunum=sahipsiz">Sahipsiz statülü stok</Link> listesinde görünür.
          </p>
        )}
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} ipucu="Boşsa ayrılanın tamamı kalkar." />
        <Girdi etiket="Neden" value={neden} onChange={(e) => setNeden(e.target.value)} required maxLength={200} />
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

export function CikisFormu({ b, kapat }: { b: BakiyeSatiri; kapat: () => void }) {
  const [miktar, setMiktar] = useState('');
  const kalite = b.kaliteDurumu ?? 'serbest';
  const iade = useMalinSahibi()(b) !== null;
  // Reddedilen parça stoktan yalnız fire ile düşer; hâlli olanın başka çıkışı yoktur.
  const nedenler = kalite === 'red' ? elleNedenler(false).filter((n) => n.deger === 'fire') : elleNedenler(iade);
  const [neden, setNeden] = useState<ElleNeden>(kalite === 'red' ? 'fire' : 'uretime_sarf');
  const [emir, setEmir] = useState('');
  const [not, setNot] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: CikisGovdesi) => korumaliPost<HareketCevabi>('/stok/cikis', g), 'Çıkış yazıldı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik={`Çıkış: ${b.konumKod}`} tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({
        malzemeId: b.malzemeId, konumId: b.konumId, partiId: b.partiId, miktar: miktarGirdisi(miktar), ...nedenGovdesi(neden, not.trim()), ...(neden === 'uretime_sarf' && emir ? { uretimEmriId: Number(emir) } : {}),
        ...(kalite === 'serbest' ? {} : { kaliteDurumu: kalite, statuId: b.statuId }),
      })}>Stoktan düş</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">Gözde {miktarMetni(b.miktar)}{b.partiEtiketi ? ` · parti ${b.partiEtiketi}` : ''}.{kalite === 'red' ? ' Red parça, yalnız fire ile çıkar.' : ''} <MusteriMali {...b} /></p>
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} required />
        <Secim etiket="Neden" value={neden} onChange={(e) => setNeden(e.target.value as typeof neden)} secenekler={nedenler} />
        {neden === 'uretime_sarf' && <EmirSecici deger={emir} degistir={setEmir} ipucu="Sarf emre bağlanır; otomatik düşüm üretim kaydı gelince açılır." />}
        <Girdi etiket="Açıklama" value={not} onChange={(e) => setNot(e.target.value)} maxLength={150} ipucu="İsteğe bağlı; hangi iş için çıktığını yazın. Stok hareketinin Not sütununda görünür." />
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

export function TasimaFormu({ b, kapat }: { b: BakiyeSatiri; kapat: () => void }) {
  const konumlar = useKonumSecenekleri(['fason']).filter((k) => k.deger !== String(b.konumId));
  const [miktar, setMiktar] = useState(miktarMetni(b.miktar).replace(/\./g, ''));
  const [hedef, setHedef] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: TasimaGovdesi) => korumaliPost<HareketCevabi>('/stok/tasima', g), 'Taşındı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik={`Taşı: ${b.konumKod}`} tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} disabled={hedef === ''} onClick={() => komut.mutate({ malzemeId: b.malzemeId, kaynakKonumId: b.konumId, partiId: b.partiId, hedefKonumId: Number(hedef), miktar: miktarGirdisi(miktar) })}>Taşı</Dugme>}>
      <div className="tc-stok-form">
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} required />
        <Secim etiket="Hedef konum" value={hedef} onChange={(e) => setHedef(e.target.value)} secenekler={konumlar} bosSecenek="Seçin" required />
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

// 3999 b: statülü stok taşımaya ve çıkışa kapalıdır (STK-S3); kapanışta istasyonda kalan adım parçası önce serbeste çevrilir.
// 4105 a: serbest stok bir statüye alınır, statülü stok başka statüye ya da serbeste geçer; konum ve parti satırdandır. Hedefler bu
// malzemenin statüleridir (stoğu olan ve rotada tanımlı olan); başka malzemenin statüsünü sunucu da reddeder.
export function StatuDegistirFormu({ b, birim, hedefler, kapat }: { b: BakiyeSatiri; birim: string | null; hedefler: (number | null)[]; kapat: () => void }) {
  const statuAdi = useStatuAdi();
  const secenekler = hedefler.filter((x) => x !== b.statuId);
  const [miktar, setMiktar] = useState(miktarMetni(b.miktar).replace(/\./g, ''));
  const [hedef, setHedef] = useState(secenekler[0] === undefined ? '' : String(secenekler[0]));
  const [not, setNot] = useState('');
  const hedefStatuId = hedef === 'serbest' || hedef === 'null' ? null : hedef === '' ? undefined : Number(hedef);
  const { komut } = useStokKomutu((g: StatuDegistirGovdesi) => korumaliPost<HareketCevabi>('/stok/statu-degistir', g), `${statuAdi(hedefStatuId ?? null)} statüsüne geçti.`, kapat);
  const baslik = b.statuId === null ? 'Statüye al' : 'Statü değiştir';
  return (
    <Pencere acik kapat={kapat} baslik={`${baslik}: ${b.konumKod}`} tur="yan"
      alt={<Dugme tur="birincil" simge="rotate" yukleniyor={komut.isPending} disabled={hedefStatuId === undefined} onClick={() => {
        if (hedefStatuId === undefined) return;
        komut.mutate({ malzemeId: b.malzemeId, konumId: b.konumId, partiId: b.partiId, kaynakStatuId: b.statuId, hedefStatuId, miktar: miktarGirdisi(miktar), aciklama: not.trim() || null });
      }}>{baslik}</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">{statuAdi(b.statuId)}{b.statuId === null ? ' stokta' : ' statüsünde'} {birimliMiktar(b.miktar, birim)}{b.partiEtiketi ? ` · parti ${b.partiEtiketi}` : ''}. Serbest stok taşınabilir ya da fire çıkışıyla düşülebilir; statülü stok yalnız statü değiştirir.</p>
        <Secim etiket="Nereye" value={hedef} onChange={(e) => setHedef(e.target.value)} required
          secenekler={secenekler.map((x) => ({ deger: String(x), baslik: statuAdi(x) }))} />
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} required />
        <Girdi etiket="Açıklama" value={not} onChange={(e) => setNot(e.target.value)} ipucu="İsteğe bağlı; harekette görünür." />
      </div>
    </Pencere>
  );
}

// Mamul yalnız kendi emrine girer (sunucu `uretimGirisiKartEngeli`); listede başka mamulün emri çıkmaz. Ürünü tanımsız emirde sunucu
// kart denetlemez, o emir kalır. Yarı mamul emrin ağacındaki her emre girebilir; ağaç istemcide yok, liste süzülmez.
function UretimGirisiFormu({ malzemeId, mamul, kapat }: { malzemeId: number; mamul: boolean; kapat: () => void }) {
  const [miktar, setMiktar] = useState('');
  const [emir, setEmir] = useState('');
  const { komut } = useStokKomutu((g: UretimGirisiGovdesi) => korumaliPost<HareketCevabi>('/stok/uretim-girisi', g), 'Üretim girişi yazıldı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik="Üretimden giriş" tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} disabled={emir === ''} onClick={() => komut.mutate({ malzemeId, uretimEmriId: Number(emir), miktar: miktarGirdisi(miktar) })}>Girişi yaz</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">Biten mamul üretim çıkış alanına (URETIM) girer; partisi üretim emridir. Üretim sayımı CORE'a yazılana kadar giriş elle yapılır.</p>
        <EmirSecici deger={emir} degistir={setEmir} zorunlu {...(mamul ? { suzgec: (e: { malzemeNo?: number | null }) => e.malzemeNo == null || e.malzemeNo === malzemeId, bosMetni: 'Bu mamulün açık üretim emri yok.' } : {})} />
        <Girdi etiket="Miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} required />
      </div>
    </Pencere>
  );
}

interface AyarFormuOzellikleri { id: number; ayar: MalzemeAyrintiCevabi['ayar']; kapat: () => void }

export function AyarFormu({ ayar, ...z }: AyarFormuOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(ayar);
  return <AyarAlanlari key={anahtar} ayar={kayit} yenile={yenile} {...z} />;
}

function AyarAlanlari({ id, ayar, kapat, yenile }: AyarFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const [kritik, setKritik] = useState(ayar.kritikSeviye === null ? '' : miktarMetni(ayar.kritikSeviye).replace(/\./g, ''));
  const [konum, setKonum] = useState(ayar.varsayilanKonum === null ? '' : String(ayar.varsayilanKonum.id));
  const konumlar = useKonumSecenekleri();
  const { komut } = useStokKomutu((g: MalzemeAyarGovdesi) => api.post('/stok/malzemeler/' + id + '/ayar-duzenle', g), 'Stok ayarı kaydedildi.', kapat, eskiSurumHatasiMi);
  return (
    <Pencere acik kapat={kapat} baslik="Stok ayarı" tur="yan"
      alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({
        surum: ayar.surum, kritikSeviye: kritik === '' ? null : miktarGirdisi(kritik), varsayilanAmbalaj: ayar.varsayilanAmbalaj, varsayilanKonumId: konum === '' ? null : Number(konum),
        ambalajlar: ayar.ambalajlar.map((a) => ({ tur: a.tur, olcu: a.olcu, iciMiktar: a.iciMiktar })),
      })}>Kaydet</Dugme>}>
      <div className="tc-stok-form">
        <KayitHatasi ileti={eskiSurumHatasiMi(komut.error) ? hataMetni(komut.error) : null} yenile={yenile} />
        <Girdi etiket="Kritik seviye" inputMode="decimal" value={kritik} onChange={(e) => setKritik(e.target.value)} ipucu="Boş bırakılırsa kritik durum hesaplanmaz. Malzeme kartında sipariş noktası olarak görünür." />
        <Secim etiket="Varsayılan konum" value={konum} onChange={(e) => setKonum(e.target.value)} secenekler={konumlar} bosSecenek="Yok" ipucu="Malzeme kartında depo yeri olarak görünür." />
      </div>
    </Pencere>
  );
}

export function MalzemeAyrinti() {
  const id = Number(useParams().id);
  const cikabilir = useIslem('stok.cikis');
  const tasiyabilir = useIslem('stok.transfer');
  // Okut paneli (teslim formu) yalnız stok.istek ile kurulur; yetkisi olmayana düğme açılmayan panel vaat etmesin.
  const panelli = useIslem('stok.istek');
  const girebilir = useIslem('stok.giris');
  const tanimlar = useIslem('stok.malzeme-ayari');
  const sepetYetkisi = useIslem('stok.transfer');
  const ayirabilir = useIslem('stok.statu-degistir');
  const sayabilir = useIslem('stok.sayim');
  const sayimGorur = useIslem('stok.sayim-onayla') || sayabilir;
  const kartAcar = useIslem('sayfa.malzemeler');
  const [islem, setIslem] = useState<Islem | null>(null);
  const [adres, setAdres] = useSearchParams();
  const istenenBolum: MalzemeBolumu = (MALZEME_BOLUMLERI as readonly string[]).includes(adres.get('bolum') ?? '') ? (adres.get('bolum') as MalzemeBolumu) : 'ozet';
  // Sayım sekmesi düzeltme ucunu okumayana yoktur; adreste gelse de Özet açılır.
  const bolum: MalzemeBolumu = istenenBolum === 'sayim' && !sayimGorur ? 'ozet' : istenenBolum;
  const bolumSec = (b: MalzemeBolumu) => { const y = new URLSearchParams(adres); if (b === 'ozet') y.delete('bolum'); else y.set('bolum', b); setAdres(y, { replace: true }); };
  const [oneriMiktari, setOneriMiktari] = useState('');
  const statuAdi = useStatuAdi();
  const statuParcalari = useStatuParcalari();
  // Statü yapışık sütunda rozet yerine iki satırdır: uzun ad dar sütunda rozet içinde okunmaz.
  const statuHucresi = (statuId: number) => {
    const p = statuParcalari(statuId);
    return <span className="tc-stok-statu"><strong>{p.ana}</strong>{p.alt !== null && <small>{p.alt}</small>}</span>;
  };
  const sahibi = useMalinSahibi();
  const m = useQuery({ queryKey: anahtarlar.ayrinti('malzeme', id), queryFn: () => api.get<MalzemeAyrintiCevabi>(`/stok/malzemeler/${id}`) });
  const oneriMetni = miktarGirdisi(oneriMiktari);
  const oneri = useQuery({
    queryKey: anahtarlar.cikisOnerisi(id, oneriMetni), enabled: /^\d+(\.\d{1,3})?$/.test(oneriMetni) && Number(oneriMetni) > 0,
    queryFn: () => api.get<CikisOnerisiCevabi>(`/stok/malzemeler/${id}/cikis-onerisi?miktar=${oneriMetni}`),
  });
  if (m.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (m.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(m.error)} yenile={() => void m.refetch()} />;
  const s = m.data.satir;
  // 3877: toplam kalite kararı bekleyen ve statülü stoğu da sayar; kullanılabilir (serbest) farklıysa yanında yazılır.
  const kartMusterinin = sahibi({ malzemeId: s.malzemeId }) !== null;
  const kirilimMetni = kartMusterinin ? null : sahiplikKirilimi(m.data.bakiyeler, sahibi, (x) => birimliMiktar(x, s.birim));
  // Statülü stok çıkışa, taşımaya ve sepete kapalıdır (STK-S3); statülü satırda yalnız "Statü değiştir" vardır (3999 b, 4105 a).
  const eksiler = m.data.bakiyeler.filter((b) => (b.eksiIsler ?? []).length > 0);
  const serbestBakiyeler = m.data.bakiyeler.filter((b) => b.statuId === null);
  // Rota tanımında açılmış ama stoğu olmayan statü salt okunur satırdır: miktar uydurulmaz, işlem yoktur.
  // Hurdadaki ve karantinadaki de içindedir; "serbest" yalnız başlıktaki sayının adıdır (4889).
  const STATUSUZ = 'Statüsüz';
  type Kirilim = { statuId: number | null; miktar: string | null; ilkGiris: string | null };
  const kirilim: Kirilim[] = [...m.data.statuKirilimi, ...m.data.tanimliStatuler.map((t) => ({ statuId: t.statuId, miktar: null, ilkGiris: null }))];
  const statuluVar = kirilim.some((k) => k.statuId !== null);
  const statuHedefleri: (number | null)[] = [null, ...new Set(kirilim.flatMap((k) => (k.statuId === null ? [] : [k.statuId])))];
  const kirilimSutunlari: Sutun<Kirilim>[] = [
    { anahtar: 'statu', baslik: 'Statü', sabit: 'sol', csv: (k) => (k.statuId === null ? STATUSUZ : statuAdi(k.statuId)), hucre: (k) => (k.statuId === null ? STATUSUZ : statuHucresi(k.statuId)) },
    { anahtar: 'giris', baslik: 'Statüye giriş', kirilmaz: true, hucre: (k) => (k.ilkGiris === null ? '—' : zamanMetni(k.ilkGiris)) },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (k) => (k.miktar === null ? <span className="tc-stok-alt">Tanımlı, stok yok</span> : <strong>{miktarMetni(k.miktar)}</strong>) },
    { anahtar: 'rezerve', baslik: 'Rezerve', hizala: 'sag', hucre: (k) => (k.miktar === null ? '—' : miktarMetni(String(rezerveToplami(m.data.rezerveler, k.statuId)))) },
  ];
  const rezerveSutunlari: Sutun<Rezerve>[] = [
    { anahtar: 'statu', baslik: 'Statü', sabit: 'sol', hucre: (r) => (r.statuId === null ? STATUSUZ : statuHucresi(r.statuId)), csv: (r) => (r.statuId === null ? STATUSUZ : statuAdi(r.statuId)) },
    { anahtar: 'emir', baslik: 'Üretim emri', mono: true, hucre: (r) => r.emirNo ?? `#${r.uretimEmriId}` },
    { anahtar: 'miktar', baslik: 'Ayrılan', hizala: 'sag', hucre: (r) => <strong>{miktarMetni(r.miktar)}</strong> },
    ...(ayirabilir ? [{ anahtar: 'eylem', baslik: '', sabit: 'sag' as const, hucre: (r: Rezerve) => <Dugme simge="x" onClick={() => setIslem({ tur: 'rezerve-kaldir', r })}>Rezerveyi kaldır</Dugme> }] : []),
  ];
  const bekleyenSutunlari: Sutun<MalzemeAyrintiCevabi['bekleyenler'][number]>[] = [
    { anahtar: 'emir', baslik: 'Üretim emri', mono: true, sabit: 'sol', hucre: (e) => e.emirNo },
    { anahtar: 'sira', baslik: 'Sıra', hizala: 'sag', hucre: (e) => String(m.data.bekleyenler.indexOf(e) + 1) },
    { anahtar: 'miktar', baslik: 'Bekliyor', hizala: 'sag', hucre: (e) => <strong>{miktarMetni(e.miktar)}</strong> },
  ];
  const rezerveVar = statuluVar || m.data.rezerveler.length > 0 || m.data.bekleyenler.length > 0;
  const sutunlar: Sutun<BakiyeSatiri>[] = [
    { anahtar: 'konum', baslik: 'Konum', mono: true, sabit: 'sol', hucre: (b) => <Link to={`/stok/konumlar/${b.konumId}`}>{b.konumKod}</Link>, csv: (b) => b.konumKod },
    // Miktar ve sahibi Konum'un yanında: uzun statü adı ve sağdaki sabit eylem sütunu 1280'de sondaki sütunu örtüyordu (4105 Arayüz 2).
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (b) => <strong className={b.miktar.startsWith('-') ? 'tc-stok-eksi' : ''}>{miktarMetni(b.miktar)}</strong> },
    ...(kartMusterinin ? [] : kiminSutunu(m.data.bakiyeler, sahibi)),
    { anahtar: 'zemin', baslik: 'Zemin', mono: true, hucre: (b) => b.zemin ?? '—' },
    // 3877: kalite kararı bekleyen ya da reddedilen statüsüz satırın durumunu Kalite sütunu söyler.
    ...(statuluVar ? [{ anahtar: 'statu', baslik: 'Statü', hucre: (b: BakiyeSatiri) => (b.statuId !== null ? <Rozet>{statuAdi(b.statuId)}</Rozet> : (b.kaliteDurumu ?? 'serbest') === 'serbest' ? STATUSUZ : '—') }] : []),
    { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (b) => (b.partiId === null ? 'Parti bilinmiyor' : <Link to={`/stok?bolum=yapilanlar&partiId=${b.partiId}`}>{b.partiEtiketi}</Link>), csv: (b) => (b.partiId === null ? 'Parti bilinmiyor' : b.partiEtiketi) },
    { anahtar: 'kalite', baslik: 'Kalite', hucre: (b) => <KaliteRozeti durum={b.kaliteDurumu} />, csv: false },
    { anahtar: 'giris', baslik: 'İlk giriş', kirilmaz: true, hucre: (b) => zamanMetni(b.ilkGiris) },
    { anahtar: 'ambalaj', baslik: 'Ambalaj', hucre: (b) => (b.ambalaj ? <span className="tc-stok-ambalaj-hucre"><AmbalajIkonu tur={b.ambalaj.tur} />{`${b.ambalaj.olcu}${b.ambalaj.adet ? ` × ${b.ambalaj.adet}` : ''}`}</span> : '—') },
    { anahtar: 'eylem', baslik: '', sabit: 'sag', hucre: (b) => ((b.kaliteDurumu ?? 'serbest') !== 'serbest' ? (
      b.kaliteDurumu === 'red' && cikabilir && !b.miktar.startsWith('-') ? <span className="tc-stok-eylem"><Dugme onClick={() => setIslem({ tur: 'cikis', b })}>Çıkış</Dugme></span> : <span />
    ) : b.statuId !== null ? (
      ayirabilir && !b.miktar.startsWith('-') ? <span className="tc-stok-eylem"><Dugme simge="rotate" onClick={() => setIslem({ tur: 'statu', b })}>Statü değiştir</Dugme></span> : <span />
    ) :
      <span className="tc-stok-eylem">
        {tasiyabilir && <Dugme onClick={() => setIslem({ tur: 'tasima', b })}>Taşı</Dugme>}
        {/* 4475 D3b: depodan emrin adımına teslim; Okut paneli Elimdekiler bu konum ve satırla açılır, etiket adımı yazar. */}
        {tasiyabilir && panelli && !b.miktar.startsWith('-') && <Dugme simge="upload" onClick={() => paneliAc({ sekme: 'et', teslim: { konumId: b.konumId, malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId } })}>Teslim et</Dugme>}
        {cikabilir && <Dugme onClick={() => setIslem({ tur: 'cikis', b })}>Çıkış</Dugme>}
        {sepetYetkisi && !b.miktar.startsWith('-') && <Dugme onClick={() => setIslem({ tur: 'sepet', konumId: b.konumId })}>Sepete</Dugme>}
        {ayirabilir && statuHedefleri.length > 1 && !b.miktar.startsWith('-') && <Dugme simge="rotate" aria-label="Statüye al" title="Statüye al" onClick={() => setIslem({ tur: 'statu', b })} />}
      </span>
    ) },
  ];
  return (
    <section className="tc-stok">
      <SayfaBasi baslik={s.ad ?? `Kart ${s.malzemeId}`}
        alt={<>{s.stokKodu ?? `no ${s.malzemeId}`} · {s.tur ? MALZEME_TURU[s.tur] : '—'} · <strong>{birimliMiktar(s.toplam, s.birim)}</strong>{Number(s.serbest) !== Number(s.toplam) && <> · serbest {birimliMiktar(s.serbest, s.birim)}</>} <Rozet ton={DURUM_ETIKETI[s.durum].ton}>{DURUM_ETIKETI[s.durum].etiket}</Rozet> <MusteriMali malzemeId={s.malzemeId} />{kirilimMetni !== null && <span className="tc-stok-musteri-mali"> · {kirilimMetni}</span>}</>}
        sag={<>
          {girebilir && (s.tur === 'mamul' || s.tur === 'yarimamul') && <Dugme tur="birincil" onClick={() => setIslem({ tur: 'uretim' })}>Üretimden giriş</Dugme>}
          {sepetYetkisi && <Dugme simge="box" onClick={() => setIslem({ tur: 'sepet' })}>Sepete ekle</Dugme>}
          <EtiketMerkeziDugmesi tur="malzeme" simge="scan" idler={[id]}>QR etiketi</EtiketMerkeziDugmesi>
          {tanimlar && <Dugme simge="tool" onClick={() => setIslem({ tur: 'ayar' })}>Stok ayarı</Dugme>}
          {sayabilir && <Link to={`/stok?pencere=sayim&sekme=sifirla&malzeme=${s.malzemeId}`}><Dugme simge="x">Stoğu sıfırla</Dugme></Link>}
          <GecmisDugmesi kayitlar={[{ tablo: 'stok_malzeme_ayari', anahtar: { malzeme_id: s.malzemeId } }]} />
          {kartAcar && <Link to={`/malzemeler?no=${s.malzemeId}&sekme=stok`}><Dugme simge="tag">Malzeme kartı</Dugme></Link>}
        </>} />
      <MalzemeOzetSeridi m={m.data} />
      <div className="tc-stok-bolum-sar">
        <MalzemeBolumSecici ad={s.ad ?? `Kart ${s.malzemeId}`} sekmeler={malzemeSekmeleri(m.data, sayimGorur)} secili={bolum} sec={bolumSec} />
        <div className="tc-stok-bolum">
      {bolum !== 'ozet' ? <MalzemeBolumIcerigi bolum={bolum} id={id} m={m.data} /> : <>
      <Kart baslik="Bakiye satırları"><Tablo etiket="Bakiye satırları" kip="kaydir" sutunlar={sutunlar} satirlar={m.data.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Bu malzemenin stoğu yok." />
        {eksiler.map((b) => (
          <div key={b.id} className="tc-stok-eksi-isleri">
            <strong>{b.konumKod}: eksinin işleri</strong>
            <ul className="tc-stok-liste">{eksininIsleri(b, s.birim).map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        ))}
      </Kart>
      {statuluVar && <Kart baslik="Statü kırılımı"><Tablo etiket="Statü kırılımı" kip="kaydir" sutunlar={kirilimSutunlari} satirlar={kirilim} satirAnahtari={(k) => k.statuId ?? 0} /></Kart>}
      {rezerveVar && (
        <Kart baslik="Rezerve" sag={ayirabilir ? <Dugme simge="lock" onClick={() => setIslem({ tur: 'rezerve-et' })}>Rezerve et</Dugme> : undefined}>
          <p className="tc-stok-not">Emir açılırken ya da statüye geçerken ayrılan malzeme yalnız o emirde kullanılır. Emir kapanınca ya da iptal edilince ayrılan kalkar.</p>
          <Tablo etiket="Rezerve" kip="kaydir" sutunlar={rezerveSutunlari} satirlar={m.data.rezerveler} satirAnahtari={(r) => `${r.statuId}-${r.uretimEmriId}`} bosMesaj="Bu malzemede emre ayrılmış stok yok." />
          {m.data.bekleyenler.length > 0 && <Tablo etiket="Malzeme bekleyen emirler" kip="kaydir" sutunlar={bekleyenSutunlari} satirlar={m.data.bekleyenler} satirAnahtari={(e) => e.uretimEmriId} />}
        </Kart>
      )}
      <Kart baslik="Çıkış önerisi">
        <div className="tc-stok-iki"><Girdi etiket="Ne kadar çıkacak?" inputMode="decimal" value={oneriMiktari} onChange={(e) => setOneriMiktari(e.target.value)} ipucu="Sistem en eski girişi önerir; başka göz seçebilirsiniz." /></div>
        {oneri.data?.veriYetersiz && <p className="tc-stok-not">Veri yetersiz: kullanılabilir bakiye yok.</p>}
        {oneri.data && !oneri.data.veriYetersiz && (
          <ul className="tc-stok-oneri">
            {oneri.data.oneriler.map((o) => <li key={o.bakiyeId}><span className="tc-stok-mono">{o.konumKod}</span> {o.partiEtiketi ?? ''} <strong>{miktarMetni(o.miktar)}</strong> <MusteriMali malzemeId={id} partiId={o.partiId} /></li>)}
            {!oneri.data.yeterli && <li className="tc-stok-eksi">Yetmiyor: mevcut {miktarMetni(oneri.data.mevcut)}</li>}
          </ul>
        )}
      </Kart>
      <Kart baslik="Son hareketler" sag={<Dugme onClick={() => bolumSec('hareketler')}>Tümü</Dugme>}><HareketTablosu satirlar={m.data.sonHareketler} /></Kart>
      </>}
        </div>
      </div>
      {islem?.tur === 'rezerve-et' && <RezerveEtFormu malzemeId={id} statuler={m.data.statuKirilimi.flatMap((k) => (k.statuId === null ? [] : [k.statuId]))} kapat={() => setIslem(null)} />}
      {islem?.tur === 'rezerve-kaldir' && <RezerveKaldirFormu malzemeId={id} r={islem.r} kapat={() => setIslem(null)} />}
      {islem?.tur === 'cikis' && <CikisFormu b={islem.b} kapat={() => setIslem(null)} />}
      {islem?.tur === 'tasima' && <TasimaFormu b={islem.b} kapat={() => setIslem(null)} />}
      {islem?.tur === 'statu' && <StatuDegistirFormu b={islem.b} birim={s.birim} hedefler={statuHedefleri} kapat={() => setIslem(null)} />}
      {islem?.tur === 'uretim' && <UretimGirisiFormu malzemeId={id} mamul={s.tur === 'mamul'} kapat={() => setIslem(null)} />}
      {islem?.tur === 'ayar' && <AyarFormu id={id} ayar={m.data.ayar} kapat={() => setIslem(null)} />}
      {islem?.tur === 'sepet' && <SepeteEklePenceresi malzemeId={id} ad={s.ad ?? `Kart ${id}`} bakiyeler={serbestBakiyeler} {...(islem.konumId ? { kaynakKonumId: islem.konumId } : {})} kapat={() => setIslem(null)} />}
    </section>
  );
}
