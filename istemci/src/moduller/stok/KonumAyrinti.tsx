import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { BakiyeSatiri, ElleKonumTuru, HareketlerCevabi, Konum, KonumAyrintiCevabi, KonumDuzenleGovdesi, KonumPasifGovdesi, SayimCevabi, SayimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Pencere, Rozet, Secim, Sekmeler, Tablo, useBildirim, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { beklemeMetni, ELLE_KONUM, ELLE_KONUM_TURLERI, KONUM_ETIKETI, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { gozdekiStokAra } from './goz-stogu-arama.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { serbestSatirMi } from './okutarak-sayim.ts';
import { RafaYerlestirPenceresi } from './RafaYerlestir.tsx';
import { useOnayaGidenFark, useSayimOnaylayani } from './SayimOnaylari.tsx';

// 4592: kabul alanında yalnız kullanılabilir (serbest, şartlı) lot rafa yerleşir; karar bekleyen ve red kalite akışındadır.
const RAFA_KALITELERI: readonly string[] = ['serbest', 'sartli'];
import { hataMetni, korumaliPost, SayfaBasi, useIslem, useStokKomutu } from './ortak.tsx';
import './stok.css';

// DEP-62: yalnız elle açılan, haritaya bağlı olmayan konumun türü buradan değişir; haritadakinin türü Fabrika Haritası'nda seçilir.
const elleTurMu = (k: Konum): k is Konum & { tur: ElleKonumTuru } =>
  k.haritaGozId === null && k.haritaAlanId === null && (ELLE_KONUM_TURLERI as readonly string[]).includes(k.tur) && !['KABUL', 'URETIM'].includes(k.kod);

function TurPenceresi({ konum, kapat }: { konum: Konum & { tur: ElleKonumTuru }; kapat: () => void }) {
  const [tur, setTur] = useState<ElleKonumTuru>(konum.tur);
  const { komut } = useStokKomutu((g: KonumDuzenleGovdesi) => api.post(`/stok/konumlar/${konum.id}/duzenle`, g), 'Konum türü değişti.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik="Konum türü" tur="yan" alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({ surum: konum.surum, kod: konum.kod, ad: konum.ad, tur })}>Kaydet</Dugme>}>
      <div className="tc-stok-form">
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

// Kör sayım (1279 a): sayım kipinde sistem miktarı gizlenir ve sunucuya gitmez; sunucu kendisi okur. Onaya giden fark stoğa
// yazılmaz, Sayım onaylarında onay bekler.
export function KonumAyrinti() {
  const id = Number(useParams().id);
  const sayabilir = useIslem('stok.sayim');
  const onaylayan = useSayimOnaylayani(sayabilir);
  const [sayilan, setSayilan] = useState<Record<number, string>>({});
  const [sayiyor, setSayiyor] = useState(false);
  const { bildir } = useBildirim();
  const [yerlestir, setYerlestir] = useState<number | null>(null);
  const [ara, setAra] = useState('');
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
  }, 'Sayım kaydedildi.', () => { setSayilan({}); setSayiyor(false); });
  if (k.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (k.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(k.error)} yenile={() => void k.refetch()} />;
  const { konum, bakiyeler, haritaYeri, zemin } = k.data;
  const pasif = tanimlar ? k.data.pasif : null;
  const malzemeBagi = (b: BakiyeSatiri) => <Link to={`/stok/malzemeler/${b.malzemeId}`}>{b.malzemeAd ?? `Kart ${b.malzemeId}`}</Link>;
  // Statü ya da kalite yazmadan sayılan parça serbest stoğa ikinci kez yazılır (5003): sayımda yalnız serbest satırlar durur.
  const sayilacak = bakiyeler.filter(serbestSatirMi);
  const satirlar = bolum === 'sayim' ? sayilacak : bakiyeler;
  const sutunlar: Sutun<BakiyeSatiri>[] = [
    // Sayarken dar ekranda malzeme ve sayı kutusu yan yana görünsün: lot adın altındadır, tarih sütunları yoktur.
    ...(bolum === 'sayim' ? [{ anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol' as const, hucre: (b: BakiyeSatiri) => (
      <span className="tc-stok-yigin">{malzemeBagi(b)}<small>{b.partiEtiketi ?? 'Parti bilinmiyor'}</small></span>
    ) }] : [
      { anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol' as const, kes: true, hucre: malzemeBagi, csv: (b: BakiyeSatiri) => b.malzemeAd ?? `Kart ${b.malzemeId}` },
      { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (b: BakiyeSatiri) => b.partiEtiketi ?? 'Parti bilinmiyor' },
      // 2224: "Bu konumda" konuma gelişten sayılır; "Depoya ilk giriş" transferde taşınan FIFO zamanıdır, konuma geliş değildir.
      { anahtar: 'bekleme', baslik: 'Bu konumda', kirilmaz: true, hucre: (b: BakiyeSatiri) => <span title={zamanMetni(b.konumaGelis ?? null)}>{beklemeMetni(b.konumaGelis)}</span> },
      { anahtar: 'giris', baslik: 'Depoya ilk giriş', kirilmaz: true, hucre: (b: BakiyeSatiri) => zamanMetni(b.ilkGiris) },
    ]),
    ...(sayiyor ? [] : [{ anahtar: 'miktar', baslik: 'Sistemde', hizala: 'sag' as const, hucre: (b: BakiyeSatiri) => <strong>{miktarMetni(b.miktar)}</strong> }]),
    ...(tasiyabilir && konum.tur === 'kabul' ? [{ anahtar: 'yerlestir', baslik: '', sabit: 'sag' as const, hucre: (b: BakiyeSatiri) => (b.miktar.startsWith('-') || !RAFA_KALITELERI.includes(b.kaliteDurumu ?? 'serbest') ? <span /> : <Dugme onClick={() => setYerlestir(b.id)}>Rafa yerleştir</Dugme>) }] : []),
    ...(bolum === 'sayim' ? [{ anahtar: 'sayilan', baslik: 'Sayılan', hucre: (b: BakiyeSatiri) => (
      <input className="tc-alan-kutu" aria-label={`Sayılan ${b.malzemeAd ?? b.malzemeId}`} size={8} inputMode="decimal" value={sayilan[b.id] ?? ''} onChange={(e) => setSayilan((s) => ({ ...s, [b.id]: e.target.value }))} />
    ) }] : []),
  ];
  const gonder = () => komut.mutate({
    konumId: id,
    satirlar: sayilacak.filter((b) => (sayilan[b.id] ?? '') !== '').map((b) => ({ malzemeId: b.malzemeId, partiId: b.partiId, sayilanMiktar: miktarGirdisi(sayilan[b.id] ?? '') })),
  });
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
      {bolum === 'sayim' && !sayiyor && <KonumSayimlari id={id} sonSayim={konum.sonSayim} saymayaBasla={sayilacak.length > 0 ? () => setSayiyor(true) : null} />}
      {(bolum === 'malzemeler' || (bolum === 'sayim' && sayiyor)) && <Kart baslik={bolum === 'sayim' ? 'Kör sayım' : 'Gözdeki stok'} sag={bolum === 'sayim'
        ? <><Dugme simge="x" onClick={() => { setSayilan({}); setSayiyor(false); }}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" yukleniyor={komut.isPending} onClick={gonder}>Sayımı kaydet</Dugme></>
        : sayiyor && <Dugme simge="list" onClick={() => bolumSec('sayim')}>Sayıma dön</Dugme>}>
        {bolum === 'malzemeler' && sayiyor && <p className="tc-stok-not">Sayım sürüyor; sistem miktarı sayım bitince görünür.</p>}
        {bolum === 'sayim' && sayilacak.length < bakiyeler.length && <p className="tc-stok-not">Yalnız serbest parçaları sayın. İşlem görmüş ve kalite kararı bekleyen parça bu sayıma girmez.</p>}
        <Tablo etiket="Gözdeki stok" kip="kaydir" sutunlar={sutunlar} satirlar={gozdekiStokAra(satirlar, ara)} satirAnahtari={(b) => b.id} bosMesaj={satirlar.length > 0 ? 'Aramaya uyan stok yok.' : 'Bu konum boş.'}
          {...(satirlar.length > 1 || ara !== '' ? { arac: { arama: { deger: ara, degistir: setAra, etiket: 'Gözdeki stokta ara', yerTutucu: 'Malzeme ya da lot' } } } : {})} />
      </Kart>}
      </div>
      {turAc && elleTurMu(konum) && <TurPenceresi konum={konum} kapat={() => setTurAc(false)} />}
      {pasifAc && pasif !== null && <PasifePencere konum={konum} uyari={pasif.uyari} kapat={() => setPasifAc(false)} />}
      {yerlestir !== null && <RafaYerlestirPenceresi bakiyeId={yerlestir} kapat={() => setYerlestir(null)} />}
    </section>
  );
}
