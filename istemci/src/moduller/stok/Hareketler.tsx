import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GeriAlGovdesi, Hareket, HareketCevabi, HareketKaynagi, HareketlerCevabi, HareketTuru, YapilanGorunumu, YapilanIs } from '#paylasilan/sozlesme/stok.ts';
import type { EmirlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, Secim, Simge, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu, type SuzgecDegeri } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { stokCsvAlani } from './csv-alani.ts';
import { CIKIS_NEDENI, HAREKET_KAYNAKLARI, HAREKET_TONU, HAREKET_TURLERI, hareketEtiketi, hareketIsareti, hareketYeri, miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, useIslem, useStokKomutu } from './ortak.tsx';
import { hareketStatusu, useStatuAdi } from './statu.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const yer = (h: Hareket): string => hareketYeri(h);
const not = (h: Hareket): string => [
  // Başlangıç stoğunun açıklaması belge numarasıyla başlar ("Başlangıç stoğu MK-…"); ayrıca "Mal kabul" yazılmaz.
  h.girisKaynagi === 'uretim' ? 'Üretimden giriş' : h.girisKaynagi === 'mal_kabul' && !h.baslangicBelgeNo ? 'Mal kabul' : null,
  h.cikisNedeni ? CIKIS_NEDENI[h.cikisNedeni] : null,
  h.uretimEmriId !== null ? `Emir ${h.emirNo ?? `#${h.uretimEmriId}`}` : null,
  h.aciklama,
].filter(Boolean).join(' · ');
const SAAT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const GUN = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
const gunAnahtari = (iso: string): string => new Date(iso).toDateString();
function gunBasligi(iso: string): string {
  const g = new Date(iso), bugun = new Date(), dun = new Date(Date.now() - 86_400_000);
  if (g.toDateString() === bugun.toDateString()) return 'Bugün';
  if (g.toDateString() === dun.toDateString()) return 'Dün';
  return GUN.format(g);
}

function useHareketSutunlari(geriAl?: (h: Hareket) => void, saatle?: boolean): Sutun<Hareket>[] {
  const statuAdi = useStatuAdi();
  return [
    { anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, hucre: (h) => <strong>{h.malzemeAd ?? `Kart ${h.malzemeId}`}</strong>, csv: (h) => h.malzemeAd ?? `Kart ${h.malzemeId}` },
    { anahtar: 'zaman', baslik: saatle ? 'Saat' : 'Zaman', kirilmaz: true, hucre: (h) => (saatle ? SAAT.format(new Date(h.zaman)) : zamanMetni(h.zaman)) },
    { anahtar: 'tur', baslik: 'Tür', hucre: (h) => <>
      <Rozet ton={HAREKET_TONU[h.tur]}>{hareketEtiketi(h)}</Rozet>
      {h.onayliEksi && <Rozet ton="hata">Onaylı eksi</Rozet>}{h.geriAlindi && <Rozet ton="pasif">Geri alındı</Rozet>}
    </> },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (h) => { const y = hareketIsareti(h); return <strong className={y.eksi ? 'tc-stok-eksi' : ''}>{y.isaret === '⇄' ? '⇄ ' : y.isaret}{miktarMetni(h.miktar)}</strong>; } },
    { anahtar: 'yer', baslik: 'Yer', mono: true, hucre: yer },
    { anahtar: 'kisi', baslik: 'Kim', kes: true, hucre: (h) => h.kisiAd ?? '—' },
    { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (h) => h.partiEtiketi ?? '—' },
    { anahtar: 'statu', baslik: 'Statü', kes: true, hucre: (h) => hareketStatusu(h, statuAdi) ?? '—' },
    { anahtar: 'not', baslik: 'Not', kes: true, hucre: (h) => not(h) || '—' },
    { anahtar: 'fis', baslik: 'Belge', hucre: (h) => (h.fisId === null && h.hareketFisiNo == null ? '—' : <>
      {h.fisId !== null && <Link to={`/stok/fisler/${h.fisId}`}>Fiş {h.fisNo}</Link>}
      {h.fisId !== null && h.hareketFisiNo != null && ' · '}
      {h.hareketFisiNo != null && <Link to={`/stok?bolum=yapilanlar&metin=${encodeURIComponent(h.hareketFisiNo)}`}>{h.hareketFisiNo}</Link>}
    </>) },
    ...(geriAl ? [{ anahtar: 'eylem', baslik: '', sabit: 'sag' as const, hucre: (h: Hareket) => (h.tur !== 'geri_alma' && !h.geriAlindi && h.girisKaynagi !== 'mal_kabul' && h.otomatik !== true ? <Dugme onClick={() => geriAl(h)}>Geri al</Dugme> : <span />) }] : []),
  ];
}


// 4600: Yapılanlar tek tablo. Satır bir yapılan iştir (stok hareketi); "İş" sütunu ne olduğunu söyler, belgesi aynı satırda.
export const YAPILAN_IS: Record<YapilanIs, { ad: string; simge: SimgeAdi }> = {
  mal_kabul: { ad: 'Mal kabul', simge: 'truck' }, sevk: { ad: 'Sevk', simge: 'route' }, transfer: { ad: 'Transfer', simge: 'pallet' },
  sayim: { ad: 'Sayım', simge: 'check' }, akis: { ad: 'Malzeme akışı', simge: 'target' }, uretim: { ad: 'Üretimden giriş', simge: 'plus' },
  sarf: { ad: 'Sarf', simge: 'minus' }, fire: { ad: 'Fire', simge: 'fire' }, iade: { ad: 'İade', simge: 'back' }, fason: { ad: 'Fason', simge: 'building' },
  baslangic: { ad: 'Başlangıç stoğu', simge: 'box' }, geri_alma: { ad: 'Geri alma', simge: 'rotate' }, giris: { ad: 'Giriş', simge: 'plus' }, cikis: { ad: 'Çıkış', simge: 'minus' },
};
// Hazır görünümler sunucuda süzülür (kapsadığı işler stok kurallarında); sayfalama süzülen listeyle doğru kalır.
const GORUNUMLER: Record<YapilanGorunumu, string> = { mal_kabul: 'Mal kabul', sevk: 'Sevk', transfer: 'Transfer', akis: 'Malzeme akışı', sayim: 'Sayım' };
const GORUNUM_SIRASI = Object.keys(GORUNUMLER) as YapilanGorunumu[];
// Lot etiketinin numarası (parti etiketinin ilk parçası); Bekleyen tablodaki etiket düğmesiyle aynı yazı.
const lotNo = (h: Hareket): string => (h.partiEtiketi ?? 'Lot').split(' · ')[0] ?? 'Lot';
// Sunucu her satırda doldurur; alan isteğe bağlı olduğu için yoksa hareketin türünden en yakın ad.
const isAdi = (h: Hareket): YapilanIs => h.is ?? (h.tur === 'geri_alma' ? 'geri_alma' : h.tur === 'transfer' ? 'transfer' : h.tur === 'giris' ? 'giris' : h.tur === 'cikis' ? 'cikis' : 'sayim');
// Belge: mal kabul belgesi, teslim fişi; ikisi de yoksa hareket fişi (fişin bütün hareketlerine süzer).
function BelgeHucresi({ h }: { h: Hareket }) {
  if (h.malKabulId != null && h.malKabulNo) return <Link className="mono" to={`/stok/mal-kabul/${h.malKabulId}`}>{h.malKabulNo}</Link>;
  if (h.fisId !== null) return <Link className="mono" to={`/stok/fisler/${h.fisId}`}>{h.fisNo}</Link>;
  if (h.hareketFisiNo != null) return <Link className="mono" to={`/stok?bolum=yapilanlar&metin=${encodeURIComponent(h.hareketFisiNo)}`}>{h.hareketFisiNo}</Link>;
  return null;
}
function useYapilanSutunlari(geriAl?: (h: Hareket) => void): Sutun<Hareket>[] {
  const statuAdi = useStatuAdi();
  return [
    { anahtar: 'is', baslik: 'İş', kirilmaz: true, sabit: 'sol', kartta: true, csv: (h) => YAPILAN_IS[isAdi(h)].ad, hucre: (h) => <>
      <span className="tc-stok-is-tur"><Simge ad={YAPILAN_IS[isAdi(h)].simge} boyut="k" />{YAPILAN_IS[isAdi(h)].ad}</span>
      {h.geriAlindi && <> <Rozet ton="pasif">Geri alındı</Rozet></>}{h.onayliEksi && <> <Rozet ton="hata">Onaylı eksi</Rozet></>}
    </> },
    { anahtar: 'zaman', baslik: 'Saat', sirala: true, kirilmaz: true, csv: (h) => h.zaman, hucre: (h) => <time dateTime={h.zaman}>{SAAT.format(new Date(h.zaman))}</time> },
    { anahtar: 'belge', baslik: 'Belge', kirilmaz: true, kartta: true, csv: (h) => h.malKabulNo ?? h.fisNo ?? h.hareketFisiNo ?? null, hucre: (h) => <BelgeHucresi h={h} /> },
    { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true, csv: (h) => h.malzemeAd, hucre: (h) => <strong>{h.malzemeAd ?? `Kart ${h.malzemeId}`}</strong> },
    // 4615: hareketin projesi (emrin ya da mal kabuldeki siparişin projesi); listede projeli hareket yoksa sütun çizilmez.
    { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, kartta: true, bossaGizle: true, csv: (h) => h.proje?.kod ?? null, hucre: (h) => (h.proje ? <span title={h.proje.ad}>{h.proje.kod}</span> : null) },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, csv: (h) => h.miktar, hucre: (h) => { const y = hareketIsareti(h); return <strong className={y.eksi ? 'tc-stok-eksi' : ''}>{y.isaret === '⇄' ? '' : y.isaret}{miktarMetni(h.miktar)}{h.birim ? ` ${h.birim}` : ''}</strong>; } },
    { anahtar: 'yer', baslik: 'Nereden → nereye', mono: true, kirilmaz: true, kartta: true, csv: yer, hucre: yer },
    { anahtar: 'lot', baslik: 'Lot', mono: true, kes: true, csv: (h) => h.partiEtiketi, hucre: (h) => h.partiEtiketi },
    { anahtar: 'kisi', baslik: 'Kim', kes: true, csv: (h) => h.kisiAd, hucre: (h) => h.kisiAd },
    { anahtar: 'not', baslik: 'Not', kes: true, csv: (h) => [hareketStatusu(h, statuAdi), not(h)].filter(Boolean).join(' · ') || null, hucre: (h) => [hareketStatusu(h, statuAdi), not(h)].filter(Boolean).join(' · ') || null },
    { anahtar: 'etiket', baslik: 'Etiket', kirilmaz: true, sabit: 'sag', csv: false, hucre: (h) => (h.partiId === null ? null
      : <EtiketMerkeziDugmesi tur="lot" idler={[h.partiId]} ad={`${lotNo(h)} etiketi`}>{lotNo(h)}</EtiketMerkeziDugmesi>) },
    ...(geriAl ? [{ anahtar: 'eylem', baslik: 'İşlem', sabit: 'sag' as const, eylem: true, csv: false as const, hucre: (h: Hareket) => (h.tur !== 'geri_alma' && !h.geriAlindi && h.girisKaynagi !== 'mal_kabul' && h.otomatik !== true ? <Dugme simge="rotate" onClick={() => geriAl(h)}>Geri al</Dugme> : null) }] : []),
  ];
}

export function HareketTablosu({ satirlar, geriAl, saatle }: { satirlar: Hareket[]; geriAl?: (h: Hareket) => void; saatle?: boolean }) {
  const sutunlar = useHareketSutunlari(geriAl, saatle);
  return <Tablo etiket="Hareketler" kip="kaydir" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(h) => h.id} bosMesaj="Hareket yok." />;
}

// CSV süzgece uyan bütün satırları alır, yalnız ekrandaki sayfayı değil: sayfalar sunucunun üst sınır boyuyla (200) sırayla
// çekilir. Sunucu taşan sayfayı son sayfaya çektiği için uygulanan sayfa istenenden farklıysa liste bitmiştir. Üst sınır tarayıcıyı korur.
export const CSV_AZAMI_SATIR = 20_000;
export async function tumSatirlar<T>(yol: string, sorgu: Record<string, SuzgecDegeri | undefined>): Promise<{ satirlar: T[]; kesik: boolean }> {
  const satirlar: T[] = [];
  for (let sayfa = 1; ; sayfa += 1) {
    const c = await api.get<{ satirlar: T[]; toplam: number | null; sayfa: number; sayfaBoyu: number }>(`${yol}${sorguMetni({ ...sorgu, sayfa, sayfaBoyu: 200 })}`);
    if (c.sayfa !== sayfa) return { satirlar, kesik: false };
    satirlar.push(...c.satirlar);
    if (c.satirlar.length < c.sayfaBoyu || (c.toplam !== null && satirlar.length >= c.toplam)) return { satirlar, kesik: false };
    if (satirlar.length >= CSV_AZAMI_SATIR) return { satirlar, kesik: true };
  }
}

// Tarih süzgeci tesis günüyle seçilir; sunucuya günün tesisteki başlangıç anı gider, bitiş günü dahildir (sunucu bitişi hariç tutar).
const gunBasiIso = (gun: string): string => new Date(tesisGunBasi(gun)).toISOString();
const ertesiGun = (gun: string): string => {
  const [yil, ay, gn] = gun.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(yil, ay - 1, gn + 1)).toISOString().slice(0, 10);
};

// CSV: süzgece uyan bütün hareketler (Excel Türkçe için noktalı virgül ve BOM).
function csvIndir(satirlar: Hareket[], statuAdi: (id: number | null) => string) {
  const alan = stokCsvAlani;
  const basliklar = ['Zaman', 'Tür', 'Malzeme', 'Kart no', 'Parti', 'Kaynak', 'Hedef', 'Statü', 'Miktar', 'Onaylı eksi', 'Açıklama', 'Kim'];
  const govde = satirlar.map((h) => [h.zaman, hareketEtiketi(h), h.malzemeAd, h.malzemeId, h.partiEtiketi, h.kaynakKonumKod, h.hedefKonumKod, hareketStatusu(h, statuAdi), h.miktar.replace('.', ','), h.onayliEksi ? 'evet' : '', not(h), h.kisiAd].map(alan).join(';'));
  const blob = new Blob(['\ufeff' + [basliklar.map(alan).join(';'), ...govde].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `stok-hareketleri-${tesisGunu(Date.now())}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Emir süzgeci kapanmış emirleri de listeler: geçmiş hareket kapalı emre de bağlıdır.
function EmirSuzgeci({ deger, degistir }: { deger: number | ''; degistir: (v: number | '') => void }) {
  const e = useQuery({ queryKey: [...anahtarlar.hepsi, 'emirler-suzgec'], queryFn: () => api.get<EmirlerCevabi>('/uretim-emirleri') });
  const not = e.isError ? 'Emirler alınamadı.' : e.isPending ? 'Emirler yükleniyor…' : undefined;
  return (
    <Secim etiket="Üretim emri" value={deger === '' ? '' : String(deger)} onChange={(x) => degistir(x.target.value === '' ? '' : Number(x.target.value))} bosSecenek="Tüm emirler"
      secenekler={(e.data?.emirler ?? []).map((x) => ({ deger: String(x.id), baslik: `${x.emirNo} · ${x.parcaNo} ${x.parcaAd}` }))} {...(not ? { ipucu: not } : {})} />
  );
}

// 4470 D8c: Depo işleri > Yapılanlar > Hareketler listesi (eski /stok/hareketler buraya yönlenir).
export function Hareketler() {
  const geriAlabilir = useIslem('stok.geri-al');
  const statuAdi = useStatuAdi();
  const { bildir } = useBildirim();
  const liste = useListeDurumu({
    suzgecler: {
      tur: '' as '' | HareketTuru, kaynak: '' as '' | HareketKaynagi, gorunum: '' as '' | YapilanGorunumu, metin: '', malzemeId: '' as number | '', partiId: '' as number | '', konumId: '' as number | '',
      uretimEmriId: '' as number | '', gunBaslangic: '', gunBitis: '',
    },
    suzgecDegerleri: { tur: HAREKET_TURLERI, kaynak: HAREKET_KAYNAKLARI, gorunum: GORUNUM_SIRASI }, suzgecTurleri: { malzemeId: 'sayi', partiId: 'sayi', konumId: 'sayi', uretimEmriId: 'sayi' }, siralamaAlanlari: ['zaman'], adres: true,
  });
  const [arama, setArama] = useState(liste.suzgecler.metin);
  useEffect(() => { const t = setTimeout(() => { if (arama !== liste.suzgecler.metin) liste.suzgecDegistir({ metin: arama }); }, 300); return () => clearTimeout(t); }, [arama]);
  // Gün süzgeci adreste gün olarak durur; sunucuya an olarak gider. Geçersiz gün (elle yazılmış adres) gönderilmez.
  const { gunBaslangic, gunBitis, ...geri } = liste.sorgu;
  const gecerliGun = (g: string | undefined): g is string => g !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(g);
  const istek = {
    ...geri,
    baslangic: gecerliGun(gunBaslangic) ? gunBasiIso(gunBaslangic) : undefined,
    bitis: gecerliGun(gunBitis) ? gunBasiIso(ertesiGun(gunBitis)) : undefined,
  };
  const l = useQuery({ queryKey: anahtarlar.liste('hareketler', istek), queryFn: () => api.get<HareketlerCevabi>(`/stok/hareketler${sorguMetni(istek)}`) });
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  const [indiriliyor, setIndiriliyor] = useState(false);
  const indir = async () => {
    setIndiriliyor(true);
    try {
      const { sayfa: _sayfa, sayfaBoyu: _boy, ...suzgec } = istek;
      const t = await tumSatirlar<Hareket>('/stok/hareketler', suzgec);
      csvIndir(t.satirlar, statuAdi);
      if (t.kesik) bildir('bilgi', `CSV ilk ${CSV_AZAMI_SATIR.toLocaleString('tr-TR')} hareketle sınırlandı; süzgeci daraltın.`);
    } catch (e) {
      bildir('hata', hataMetni(e));
    } finally {
      setIndiriliyor(false);
    }
  };
  // Geri alma nedeni denetim kaydına yazılır: açıklama zorunludur (sunucu boş da kabul eder, ekran sorar).
  const [geriAlinan, setGeriAlinan] = useState<Hareket | null>(null);
  const [neden, setNeden] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: GeriAlGovdesi & { id: number }) => {
    const { id, ...govde } = g;
    return api.post<HareketCevabi>(`/stok/hareketler/${id}/geri-al`, govde);
  }, 'Hareket geri alındı.');
  const sutunlar = useYapilanSutunlari(geriAlabilir ? (h: Hareket) => { setNeden(''); setGeriAlinan(h); } : undefined);
  const gorunenler = l.data?.satirlar ?? [];
  const gunBasliklari = new Map((l.data?.satirlar ?? []).map((h) => [gunAnahtari(h.zaman), gunBasligi(h.zaman)] as const));
  return (
    <section className="tc-stok">
      <div className="tc-stok-bas">
        <p className="tc-stok-not">Mal kabul, sevk, transfer, malzeme akışı ve sayım: yapılan her iş tek satırda, belgesi ve etiketiyle. Kayıt silinmez; düzeltme ters harekettir.</p>
        <Dugme simge="sort" disabled={!l.data?.satirlar.length} yukleniyor={indiriliyor} onClick={() => void indir()}>CSV indir</Dugme>
      </div>
      {/* 3911 b: tür sekmeleri görünüm sekmesidir, günler tek tablonun grup başlığıdır; arama ve kaynak tablonun araç çubuğunda. */}
      <Kart>
        <div className="tc-stok-iki tc-stok-hareket-suzgec">
          <EmirSuzgeci deger={liste.suzgecler.uretimEmriId} degistir={(v) => liste.suzgecDegistir({ uretimEmriId: v })} />
          <Girdi etiket="Başlangıç" type="date" value={liste.suzgecler.gunBaslangic} max={liste.suzgecler.gunBitis || undefined} onChange={(e) => liste.suzgecDegistir({ gunBaslangic: e.target.value })} />
          <Girdi etiket="Bitiş" type="date" value={liste.suzgecler.gunBitis} min={liste.suzgecler.gunBaslangic || undefined} onChange={(e) => liste.suzgecDegistir({ gunBitis: e.target.value })} />
        </div>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /> : (
          <StokIzgarasi anahtar="stok:yapilanlar" kip="kayit" sayfali csvYok etiket="Yapılan depo işleri" sutunlar={sutunlar} satirlar={gorunenler}
            arac={{
              arama: { deger: arama, degistir: setArama, etiket: 'Ara', yerTutucu: 'Malzeme, belge no, lot, konum' },
            }}
            satirAnahtari={(h) => h.id} yukleniyor={l.isPending} bosMesaj="Bu süzgece uyan iş yok."
            siralama={liste.siralama} siralamaDegistir={liste.siralamaDegistir}
            grup={{ yol: (h) => [gunAnahtari(h.zaman)], baslik: (yol) => gunBasliklari.get(yol[0] ?? '') ?? yol[0] }}
            gorunumler={{
              hazir: [{ ad: 'Tümü', deger: '', etkin: liste.suzgecler.gorunum === '' }, ...GORUNUM_SIRASI.map((g) => ({ ad: GORUNUMLER[g], deger: g, etkin: liste.suzgecler.gorunum === g }))],
              simdiki: () => liste.suzgecler.gorunum,
              uygula: (d) => { if (d === '' || GORUNUM_SIRASI.includes(d as YapilanGorunumu)) liste.suzgecDegistir({ gorunum: d as '' | YapilanGorunumu }); },
            }}
            {...(l.data ? { sayfalama: { sayfa: l.data.sayfa, sayfaBoyu: l.data.sayfaBoyu, toplam: l.data.toplam, degistir: liste.sayfaDegistir } } : {})} />
        )}
      </Kart>
      <OnayPenceresi acik={geriAlinan !== null} baslik="Hareketi geri al" onayMetni="Geri al" tehlikeli yukleniyor={komut.isPending}
        onayla={() => { if (geriAlinan && neden.trim()) { komut.mutate({ id: geriAlinan.id, aciklama: neden.trim() }); setGeriAlinan(null); } }} vazgec={() => setGeriAlinan(null)}>
        <p>{geriAlinan ? `${hareketEtiketi(geriAlinan)} · ${geriAlinan.malzemeAd ?? `Kart ${geriAlinan.malzemeId}`} · ${miktarMetni(geriAlinan.miktar)}` : ''}. Ters hareket yazılır; neden denetim kaydında görünür.</p>
        <Girdi etiket="Neden" value={neden} maxLength={200} required onChange={(e) => setNeden(e.target.value)} {...(neden.trim() ? {} : { ipucu: 'Neden yazılmadan geri alınmaz.' })} />
      </OnayPenceresi>
      {onayPenceresi}
    </section>
  );
}
