import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { BakiyeSatiri, ElleKonumTuru, HareketlerCevabi, Konum, KonumAyrintiCevabi, KonumDuzenleGovdesi, KonumPasifGovdesi, SayimCevabi, SayimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, KayitHatasi, OnayPenceresi, Pencere, Rozet, Secim, Sekmeler, Tablo, useBildirim, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi } from '../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { beklemeMetni, ELLE_KONUM, ELLE_KONUM_TURLERI, KONUM_ETIKETI, miktarMetni, zamanMetni } from './gorunum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { gozdekiStokAra } from './goz-stogu-arama.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { RafaYerlestirPenceresi } from './RafaYerlestir.tsx';
import { goturulenMetni, SayimTablosu, useSayilanGoz, useSayimGirisi } from './SayimTablosu.tsx';
import { useOnayaGidenFark, useSayimOnaylayani } from './SayimOnaylari.tsx';

// 4592: kabul alanında yalnız kullanılabilir (serbest, şartlı) lot rafa yerleşir; karar bekleyen ve red kalite akışındadır.
const RAFA_KALITELERI: readonly string[] = ['serbest', 'sartli'];
import { hataMetni, korumaliPost, SayfaBasi, useIslem, useStokKomutu } from './ortak.tsx';
import { kiminSutunu, useMalinSahibi } from './MusteriMali.tsx';
import './stok.css';

// DEP-62: yalnız elle açılan, haritaya bağlı olmayan konumun türü buradan değişir; haritadakinin türü Fabrika Haritası'nda seçilir.
const elleTurMu = (k: Konum): k is Konum & { tur: ElleKonumTuru } =>
  k.haritaGozId === null && k.haritaAlanId === null && (ELLE_KONUM_TURLERI as readonly string[]).includes(k.tur) && !['KABUL', 'URETIM'].includes(k.kod);

interface TurPenceresiOzellikleri { konum: Konum & { tur: ElleKonumTuru }; kapat: () => void }

export function TurPenceresi({ konum, kapat }: TurPenceresiOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(konum);
  return <TurAlani key={anahtar} konum={kayit} kapat={kapat} yenile={yenile} />;
}

function TurAlani({ konum, kapat, yenile }: TurPenceresiOzellikleri & { yenile: (() => void) | undefined }) {
  const [tur, setTur] = useState<ElleKonumTuru>(konum.tur);
  const { komut } = useStokKomutu((g: KonumDuzenleGovdesi) => api.post(`/stok/konumlar/${konum.id}/duzenle`, g), 'Konum türü değişti.', kapat, eskiSurumHatasiMi);
  return (
    <Pencere acik kapat={kapat} baslik="Konum türü" tur="yan" alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({ surum: konum.surum, kod: konum.kod, ad: konum.ad, tur })}>Kaydet</Dugme>}>
      <div className="tc-stok-form">
        <KayitHatasi ileti={eskiSurumHatasiMi(komut.error) ? hataMetni(komut.error) : null} yenile={yenile} />
        <Secim etiket="Tür" value={tur} onChange={(e) => setTur(e.target.value as ElleKonumTuru)} secenekler={ELLE_KONUM_TURLERI.map((t) => ({ deger: t, baslik: ELLE_KONUM[t] }))} />
        <p className="tc-stok-not">Hurda ve fason konumundaki stok kullanılabilir stoğa ve çıkış önerisine girmez. Stoklu konumun türü değişmez; önce stoğu taşıyın.</p>
      </div>
    </Pencere>
  );
}

// 139 a, 4684: hangi konumun kapanacağını, engelini ve uyarısını sunucu söyler (raf ve gözü Fabrika Haritası'ndan kalkar).
function PasifePencere({ konum, uyari, kapat }: { konum: Konum; uyari: string | null; kapat: () => void }) {
  const { komut } = useStokKomutu((g: KonumPasifGovdesi) => api.post(`/stok/konumlar/${konum.id}/pasif-yap`, g), 'Konum pasife alındı.', kapat);
  return (
    <OnayPenceresi acik tehlikeli baslik={`${konum.kod} pasife alınsın mı?`} onayMetni="Pasife al" yukleniyor={komut.isPending}
      onayla={() => komut.mutate({ surum: konum.surum, ...(uyari === null ? {} : { uyariOnay: true }) })} vazgec={kapat}>
      {uyari !== null && <p className="tc-stok-uyari-yazi">{uyari}</p>}
      <p>Pasif konuma mal kabul, transfer ve yerleştirme yapılamaz. Konum ekrandan yeniden açılamaz.</p>
    </OnayPenceresi>
  );
}

// 4470 D6: konum içi bölümler. Malzemeler göz stoğudur; Hareketler ve Sayım uçtan konuma süzülmüş gelir. Kör sayım miktarın yazmadığı Sayım
// bölümünde açılır (4927); sayım sürerken Malzemeler miktar göstermez.
const KONUM_BOLUMLERI = ['malzemeler', 'hareketler', 'sayim'] as const;
type KonumBolumu = (typeof KONUM_BOLUMLERI)[number];

function KonumHareketleri({ id }: { id: number }) {
  const h = useQuery({ queryKey: [...anahtarlar.hepsi, 'konum-hareket', id], queryFn: () => api.get<HareketlerCevabi>(`/stok/hareketler?konumId=${id}&sayfaBoyu=50`) });
  return (
    <Kart baslik="Bu konumun hareketleri" sag={<Link to={`/stok?bolum=yapilanlar&konumId=${id}`}>CSV ve süzgeç</Link>}>
      {h.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(h.error)} yenile={() => void h.refetch()} /> : h.isPending ? <DurumKutusu durum="yukleniyor" /> : <HareketTablosu satirlar={h.data.satirlar} saatle />}
    </Kart>
  );
}

// Sayım fazlası ve eksiği iki ayrı hareket türüdür; konumun son 50'şeri birlikte, yeniden eskiye.
function KonumSayimlari({ id, sonSayim, saymayaBasla }: { id: number; sonSayim: string | null; saymayaBasla: (() => void) | null }) {
  const sayabilir = useIslem('stok.sayim');
  const onaylayan = useSayimOnaylayani(sayabilir);
  const onayaGiden = useOnayaGidenFark(sayabilir);
  const al = (tur: string) => api.get<HareketlerCevabi>(`/stok/hareketler?konumId=${id}&tur=${tur}&sayfaBoyu=50`);
  const h = useQuery({ queryKey: [...anahtarlar.hepsi, 'konum-sayim', id], queryFn: async () => {
    const [f, e] = await Promise.all([al('sayim_fazla'), al('sayim_eksik')]);
    return [...f.satirlar, ...e.satirlar].sort((a, b) => b.zaman.localeCompare(a.zaman) || b.id - a.id);
  } });
  return (
    <Kart baslik={`Sayımlar · son sayım ${zamanMetni(sonSayim)}`} sag={saymayaBasla && <Dugme tur="birincil" simge="list" onClick={saymayaBasla}>Kör sayım</Dugme>}>
      <p className="tc-stok-not">Kör sayımda sistem miktarı gizlenir; {onayaGiden} {onaylayan} onaylayınca stoğa yazılır.</p>
      {h.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(h.error)} yenile={() => void h.refetch()} />
        : h.isPending ? <DurumKutusu durum="yukleniyor" />
        : h.data.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu konumda sayım farkı kaydı yok." />
        : <HareketTablosu satirlar={h.data} saatle />}
    </Kart>
  );
}

type AlanFasonu = NonNullable<KonumAyrintiCevabi['fasonlar']>[number];
// 5031: aynı satırda bitmiş ürün ve fasona gidecek parça birlikte durabilir; parça iki bölümde birden görünmez, toplamları satırınkidir.
export function fasonsuzKalan(bakiyeler: readonly BakiyeSatiri[], fasonlar: readonly AlanFasonu[]): BakiyeSatiri[] {
  return bakiyeler.flatMap((b) => {
    const kendi = fasonlar.filter((f) => f.bakiyeId === b.id);
    if (kendi.length === 0) return [b];
    const kalan = Math.round((Number(b.miktar) - kendi.reduce((t, f) => t + Number(f.miktar), 0)) * 1000) / 1000;
    return kalan > 0 ? [{ ...b, miktar: String(kalan) }] : [];
  });
}
// Sayılırken de görünür ki sayan kişi yerdeki parçayı kayıt dışı sanmasın; kör sayımda miktar yazmaz.
function FasonaGidecekler({ fasonlar, sayiyor, bakiyeler, malzemeBagi }: { fasonlar: readonly AlanFasonu[]; sayiyor: boolean; bakiyeler: readonly BakiyeSatiri[]; malzemeBagi: (b: BakiyeSatiri) => ReactNode }) {
  const satiri = (f: AlanFasonu) => bakiyeler.find((b) => b.id === f.bakiyeId);
  const sutunlar: Sutun<AlanFasonu>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, hucre: (f) => { const b = satiri(f); return b === undefined ? '—' : malzemeBagi(b); } },
    ...(sayiyor ? [] : [{ anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag' as const, hucre: (f: AlanFasonu) => <strong>{miktarMetni(f.miktar)}</strong> }]),
    { anahtar: 'lot', baslik: 'Lot', kes: true, hucre: (f) => satiri(f)?.partiEtiketi ?? 'Parti bilinmiyor' },
    { anahtar: 'emir', baslik: 'Üretim emri', kirilmaz: true, hucre: (f) => f.emirNo ?? '—' },
    { anahtar: 'fason', baslik: 'Fason', kes: true, hucre: (f) => (f.kapali ? <Rozet ton="uyari">Fasonu kalktı</Rozet> : `OP ${String(f.opNo)}${f.adim === null ? '' : ` ${f.adim}`}`) },
    { anahtar: 'firma', baslik: 'Firma', kes: true, hucre: (f) => (f.kapali ? '—' : f.firmaAd ?? 'Seçilmedi') },
  ];
  return (
    <Kart baslik="Fasona gidecek">
      {sayiyor && <p className="tc-stok-not">Bu parçalar da sayılır; yerde gördüğünüz miktarı sayım satırına yazın.</p>}
      <Tablo etiket="Fasona gidecek" kip="kaydir" sutunlar={sutunlar} satirlar={fasonlar} satirAnahtari={(f) => `${String(f.bakiyeId)}:${f.emirNo ?? ''}:${String(f.opNo)}`} />
      {!sayiyor && fasonlar.some((f) => f.kapali) && <p className="tc-stok-not">Fasonu kalkan parça müşteriye gitmez; Okut ile lotu, sonra istasyonu okutup geri verin.</p>}
    </Kart>
  );
}

// Kör sayım (1279 a): sayım kipinde sistem miktarı gizlenir ve sunucuya gitmez; sunucu kendisi okur. Onaya giden fark stoğa
// yazılmaz, Sayım onaylarında onay bekler.
export function KonumAyrinti() {
  const id = Number(useParams().id);
  // Geri ile bir konumdan ötekine rota değişmeden dönülür: yeniden kurulmazsa yarım sayım öteki konuma geçer.
  return <KonumEkrani key={id} id={id} />;
}

function KonumEkrani({ id }: { id: number }) {
  const sayabilir = useIslem('stok.sayim');
  const onaylayan = useSayimOnaylayani(sayabilir);
  const [sayiyor, setSayiyor] = useState(false);
  const { bildir } = useBildirim();
  const [yerlestir, setYerlestir] = useState<number | null>(null);
  const [ara, setAra] = useAdresAramasi();
  const tasiyabilir = useIslem('stok.transfer');
  const tanimlar = useIslem('stok.konum-yaz');
  const [turAc, setTurAc] = useState(false);
  const [pasifAc, setPasifAc] = useState(false);
  const [adres, setAdres] = useSearchParams();
  const istenen = (KONUM_BOLUMLERI as readonly string[]).includes(adres.get('bolum') ?? '') ? adres.get('bolum') as KonumBolumu : 'malzemeler';
  const bolum: KonumBolumu = istenen === 'sayim' && !sayabilir ? 'malzemeler' : istenen;
  const bolumSec = (b: KonumBolumu) => { const y = new URLSearchParams(adres); if (b === 'malzemeler') y.delete('bolum'); else y.set('bolum', b); setAdres(y, { replace: true }); };
  const k = useQuery({ queryKey: anahtarlar.ayrinti('konum', id), queryFn: () => api.get<KonumAyrintiCevabi>(`/stok/konumlar/${id}`) });
  const { komut } = useStokKomutu(async (g: SayimGovdesi) => {
    const c = await korumaliPost<SayimCevabi>('/stok/sayim', g);
    if (c.onayaGiden > 0) bildir('bilgi', `${c.onayaGiden} fark onaya gitti; ${onaylayan} onaylayınca stoğa yazılır.`);
    return c;
  }, 'Sayım kaydedildi.', () => sayimiBitir());
  const { q: sayilanGoz, yenidenOku } = useSayilanGoz(sayiyor && sayabilir ? id : null);
  const giris = useSayimGirisi(sayilanGoz.data);
  useAyrilmaUyarisi(`${k.data?.konum.kod ?? 'Konum'} sayımı`, sayiyor && giris.girilen.length > 0);
  const gozuAc = () => { komut.reset(); giris.temizle(); yenidenOku(); };
  const sayimiBitir = () => { giris.temizle(); yenidenOku(); setSayiyor(false); };
  const sahibi = useMalinSahibi();
  if (k.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (k.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(k.error)} yenile={() => void k.refetch()} />;
  const { konum, bakiyeler, haritaYeri, zemin } = k.data;
  const pasif = tanimlar ? k.data.pasif : null;
  const fasonlar = k.data.fasonlar ?? [];
  const oteki = sayiyor ? bakiyeler : fasonsuzKalan(bakiyeler, fasonlar);
  const malzemeBagi = (b: BakiyeSatiri) => <Link to={`/stok/malzemeler/${b.malzemeId}`}>{b.malzemeAd ?? `Kart ${b.malzemeId}`}</Link>;
  const sutunlar: Sutun<BakiyeSatiri>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, hucre: malzemeBagi, csv: (b) => b.malzemeAd ?? `Kart ${b.malzemeId}` },
    { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (b) => (b.goturulen === undefined ? b.partiEtiketi ?? 'Parti bilinmiyor'
      : <span className="tc-stok-yigin">{b.partiEtiketi ?? 'Parti bilinmiyor'}<small title={goturulenMetni(b.goturulen)}>{goturulenMetni(b.goturulen)}</small></span>) },
    ...kiminSutunu(bakiyeler, sahibi),
    // 2224: "Bu konumda" konuma gelişten sayılır; "Depoya ilk giriş" transferde taşınan FIFO zamanıdır, konuma geliş değildir.
    { anahtar: 'bekleme', baslik: 'Bu konumda', kirilmaz: true, hucre: (b) => <span title={zamanMetni(b.konumaGelis ?? null)}>{beklemeMetni(b.konumaGelis)}</span> },
    { anahtar: 'giris', baslik: 'Depoya ilk giriş', kirilmaz: true, hucre: (b) => zamanMetni(b.ilkGiris) },
    ...(sayiyor ? [] : [{ anahtar: 'miktar', baslik: 'Sistemde', hizala: 'sag' as const, hucre: (b: BakiyeSatiri) => <strong>{miktarMetni(b.miktar)}</strong> }]),
    ...(tasiyabilir && konum.tur === 'kabul' ? [{ anahtar: 'yerlestir', baslik: '', sabit: 'sag' as const, hucre: (b: BakiyeSatiri) => (b.miktar.startsWith('-') || !RAFA_KALITELERI.includes(b.kaliteDurumu ?? 'serbest') ? <span /> : <Dugme onClick={() => setYerlestir(b.id)}>Rafa yerleştir</Dugme>) }] : []),
  ];
  const arac = (n: number) => (n > 1 || ara !== '' ? { arac: { arama: { deger: ara, degistir: setAra, etiket: 'Gözdeki stokta ara', yerTutucu: 'Malzeme ya da lot' } } } : {});
  return (
    <section className="tc-stok">
      <SayfaBasi baslik={konum.kod} alt={`${KONUM_ETIKETI[konum.tur]}${konum.ad ? ` · ${konum.ad}` : ''} · ${konum.depoKod} · son sayım ${zamanMetni(konum.sonSayim)} · ${haritaYeri ? `haritada ${haritaYeri}` : 'haritada yok'}${zemin ? ` · zemin ${zemin}` : ''}`}
        sag={<>{!konum.aktif && <Rozet ton="pasif">Pasif</Rozet>}{tanimlar && elleTurMu(konum) && <Dugme simge="tool" onClick={() => setTurAc(true)}>Türü değiştir</Dugme>}{pasif !== null && <Dugme simge="x" disabled={pasif.engel !== null} aria-describedby={pasif.engel === null ? undefined : 'konum-pasif-engeli'} onClick={() => setPasifAc(true)}>Pasife al</Dugme>}<EtiketMerkeziDugmesi tur="konum" simge="scan" idler={[konum.id]}>Etiket</EtiketMerkeziDugmesi><GecmisDugmesi kayitlar={[{ tablo: 'stok_konum', anahtar: { id: konum.id } }]} />{konum.rafId !== null && <Link to={`/stok/raflar/${konum.rafId}`}><Dugme simge="grid">Raf matrisi</Dugme></Link>}{haritaYeri !== null && <Link to="/atolye"><Dugme simge="layers">Haritada gör</Dugme></Link>}</>} />
      {pasif !== null && pasif.engel !== null && <p id="konum-pasif-engeli" className="tc-stok-not">Pasife alınamaz: {pasif.engel}</p>}
      <div className="tc-stok-bolum-sar">
      <Sekmeler etiket={`${konum.kod} bölümleri`} secili={bolum} sec={bolumSec} sekmeler={[
        { anahtar: 'malzemeler' as const, baslik: 'Malzemeler', sayi: new Set(bakiyeler.map((b) => b.malzemeId)).size },
        { anahtar: 'hareketler' as const, baslik: 'Hareketler' },
        ...(sayabilir ? [{ anahtar: 'sayim' as const, baslik: 'Sayım' }] : []),
      ] satisfies Sekme<KonumBolumu>[]} />
      {bolum === 'hareketler' && <KonumHareketleri id={id} />}
      {bolum === 'sayim' && !sayiyor && <KonumSayimlari id={id} sonSayim={konum.sonSayim} saymayaBasla={bakiyeler.length > 0 ? () => setSayiyor(true) : null} />}
      {(bolum === 'malzemeler' || (bolum === 'sayim' && sayiyor)) && fasonlar.length > 0 && <FasonaGidecekler fasonlar={fasonlar} sayiyor={sayiyor} bakiyeler={bakiyeler} malzemeBagi={malzemeBagi} />}
      {bolum === 'malzemeler' && <Kart baslik={!sayiyor && fasonlar.length > 0 ? 'Müşteriye gidecek' : 'Gözdeki stok'} sag={sayiyor && <Dugme simge="list" onClick={() => bolumSec('sayim')}>Sayıma dön</Dugme>}>
        {sayiyor && <p className="tc-stok-not">Sayım sürüyor; sistem miktarı sayım bitince görünür.</p>}
        <Tablo etiket="Gözdeki stok" kip="kaydir" sutunlar={sutunlar} satirlar={gozdekiStokAra(oteki, ara)} satirAnahtari={(b) => b.id} bosMesaj={oteki.length > 0 ? 'Aramaya uyan stok yok.' : fasonlar.length > 0 ? 'Müşteriye gidecek parça yok.' : 'Bu konum boş.'} {...arac(bakiyeler.length)} />
      </Kart>}
      {bolum === 'sayim' && sayiyor && <Kart baslik="Kör sayım" sag={<>
        <Dugme simge="x" onClick={() => { komut.reset(); sayimiBitir(); }}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={giris.girilen.length === 0 || giris.eksikler.length > 0} yukleniyor={komut.isPending} onClick={() => { if (sayilanGoz.data) komut.mutate(giris.govde(sayilanGoz.data)); }}>Sayımı kaydet</Dugme>
      </>}>
        {sayilanGoz.isPending && <DurumKutusu durum="yukleniyor" />}
        {sayilanGoz.isError && <DurumKutusu durum="hata" mesaj={hataMetni(sayilanGoz.error)} yenile={() => void sayilanGoz.refetch()} />}
        {sayilanGoz.data && <SayimTablosu goz={sayilanGoz.data} giris={giris} yenidenAc={gozuAc} hata={komut.error} suz={(l) => gozdekiStokAra(l, ara)}
          bosMesaj={ara !== '' ? 'Aramaya uyan stok yok.' : 'Bu gözde sayılacak satır yok.'} {...arac(giris.satirlar.length)} />}
      </Kart>}
      </div>
      {turAc && elleTurMu(konum) && <TurPenceresi konum={konum} kapat={() => setTurAc(false)} />}
      {pasifAc && pasif !== null && <PasifePencere konum={konum} uyari={pasif.uyari} kapat={() => setPasifAc(false)} />}
      {yerlestir !== null && <RafaYerlestirPenceresi bakiyeId={yerlestir} kapat={() => setYerlestir(null)} />}
    </section>
  );
}
