// Depo sevk listesi (944, 957 a, 966 b, 5416): bırakılmış gidiş araç planını beklemeden buradan çıkar; geliş sevkiyat "Al" deyince (firma
// getiriyorsa serbest bırakılınca) düşer, mal kabulle biter. Stok hareketi burada yazılır.
import { useNavigate } from 'react-router-dom';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { KalemKaynagi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoSevkSatiri } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Rozet, useBildirim, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { useDepoCikisi } from '../sevkiyat/disari.ts';
import { kabulYolu, useDepoSevk } from './depo-sevk.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, nedenHucresi, SayfaBasi, useIslem } from './ortak.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import { sevkSatirindanGonderim, useFasonGonder } from './FasonGonder.tsx';
import './stok.css';

const KAYNAK_ADI: Record<KalemKaynagi, string> = { urun: 'Ürün', fason: 'Fason gidişi', 'fason-donus': 'Fason dönüşü', alim: 'Alım', elle: 'Elle iş', siparis: 'Satış kalemi' };
// Çıkışta stoğun gittiği yer; kabulde yazılan fişler.
const CIKIS_YERI: Record<KalemKaynagi, string> = {
  urun: 'Stoktan sevk çıkışıyla düşer', fason: 'Yarı parça firmanın fason konumuna geçer', 'fason-donus': '', alim: '', elle: 'Stok değişmez',
  siparis: 'Stoktan sevk çıkışıyla düşer; ayrılan stok çıkan kadar teslim olur',
};
const KABUL_FISI: Record<KalemKaynagi, string> = {
  urun: '', fason: '', 'fason-donus': 'Karantinaya giriş; kararı GKK verir', alim: 'Sipariş satırına giriş fişi', elle: 'Giriş fişi', siparis: '',
};

// 4731: üretim emri olmayan fason gönderimi elle açılmış kalemdir ama stoğu taşır.
const EMIRSIZ_GIDIS = 'Parça firmanın fason konumuna geçer';
const EMIRSIZ_DONUS = 'Firmadaki stoktan giriş fişi';
const kaynakAdi = (s: DepoSevkSatiri): string => (s.emirsizGidis ? KAYNAK_ADI.fason : s.emirsizDonus ? KAYNAK_ADI['fason-donus'] : KAYNAK_ADI[s.kaynak]);
const cikisYeri = (s: DepoSevkSatiri): string => (s.emirsizGidis ? EMIRSIZ_GIDIS : CIKIS_YERI[s.kaynak]);
const kabulFisi = (s: DepoSevkSatiri): string => (s.emirsizDonus ? EMIRSIZ_DONUS : KABUL_FISI[s.kaynak]);

// Stok taşıyan gidiş gönderim penceresini açar; elle açılmış iş (kalibrasyon, iade, numune) tek düğmeyle çıkar.
const stokTasir = (s: DepoSevkSatiri): boolean => s.kaynak !== 'elle' || s.emirsizGidis !== undefined;
const cikisAdi = (s: DepoSevkSatiri): string => (!stokTasir(s) ? 'Çıkışı yap' : s.kaynak === 'urun' || s.kaynak === 'siparis' ? 'Sevk et' : 'Gönder');
const kalemAdi = (s: DepoSevkSatiri): string => s.malzemeAd ?? (s.malzemeId === null ? 'Malzeme' : `#${s.malzemeId}`);
const emirMetni = (s: DepoSevkSatiri): string => [s.emirNo, s.opNo === null ? null : `OP ${s.opNo}`].filter(Boolean).join(' · ');

// 4470: Isler'den pencerede acilinca kendi basligi cizilmez.
export function DepoSevk({ gomulu = false }: { gomulu?: boolean } = {}) {
  const cikisYapar = useIslem('stok.cikis');
  const kabulYapar = useIslem('stok.giris');
  const liste = useDepoSevk();
  const cikis = useDepoCikisi();
  const fason = useFasonGonder();
  const { bildir } = useBildirim();
  const yonlendir = useNavigate();
  const telefon = useTelefon();
  const cikisYap = (s: DepoSevkSatiri) => {
    if (stokTasir(s)) { fason.ac(sevkSatirindanGonderim(s)); return; }
    cikis.mutate(s.kalemId, {
      onSuccess: (c) => {
        if (c === null) return;
        bildir('tamam', `Son çıkış yapıldı${s.firmaAd ? ` · ${s.firmaAd}` : ''}.`);
        for (const u of c.uyarilar ?? []) bildir('bilgi', u);
      },
      onError: (h) => { bildir('hata', hataMetni(h)); },
    });
  };
  const dugme = (tur: 'cikis' | 'kabul', s: DepoSevkSatiri) => (tur === 'cikis'
    ? cikisYapar && <Dugme tur="birincil" simge="upload" yukleniyor={cikis.isPending && cikis.variables === s.kalemId} onClick={() => cikisYap(s)}>{cikisAdi(s)}</Dugme>
    : kabulYapar && <Dugme tur="birincil" simge="download" onClick={() => { void yonlendir(kabulYolu(s.kalemId)); }}>Kabul et</Dugme>);
  const eylemSutunu = (tur: 'cikis' | 'kabul'): Sutun<DepoSevkSatiri> => ({
    anahtar: 'eylem', baslik: 'İşlem', eylem: true, csv: false, ...(telefon ? { sabit: 'sag' as const } : {}),
    hucre: (s) => { const d = dugme(tur, s), neden = telefon ? null : nedenHucresi(s.neden); return neden === null ? d : <>{d}{neden}</>; },
  });
  // Düğme kalemin yanındadır: pencere 768'de dardır, sağa sabit sütun orada sabit kalmaz. Telefonda kartın altındadır.
  const sutunlar = (tur: 'cikis' | 'kabul'): Sutun<DepoSevkSatiri>[] => [
    { anahtar: 'is', baslik: 'Kalem', sabit: 'sol', kes: true, csv: (s) => [kalemAdi(s), s.parcaHali && parcaStatusuMetni(s.parcaHali)].filter(Boolean).join(' · '),
      hucre: (s) => (s.parcaHali === undefined ? <strong>{kalemAdi(s)}</strong> : <span className="tc-stok-islenen-hucre"><strong>{kalemAdi(s)}</strong><small className="tc-stok-parca-statusu">{parcaStatusuMetni(s.parcaHali)}</small></span>) },
    ...(telefon ? [] : [eylemSutunu(tur)]),
    { anahtar: 'kaynak', baslik: 'Kaynak', kartta: true, hucre: (s) => kaynakAdi(s) || '—' },
    { anahtar: 'emir', baslik: 'Emir', mono: true, kartta: true, hucre: (s) => emirMetni(s) || '—' },
    {
      anahtar: 'adet', baslik: 'Adet', hizala: 'sag', kirilmaz: true, kartta: true,
      hucre: (s) => (s.adet === null ? '—' : s.kabulAdet === null ? miktarMetni(s.adet) : `${miktarMetni(s.kabulAdet)} / ${miktarMetni(s.adet)}`),
    },
    { anahtar: 'firma', baslik: 'Firma', kes: true, kartta: true, hucre: (s) => s.firmaAd ?? '—' },
    {
      anahtar: 'tasima', baslik: 'Taşıma', kartta: true,
      hucre: (s) => (s.tasima === 'firma' ? <Rozet ton="pasif">{tur === 'cikis' ? 'Firma alır' : 'Firma getirir'}</Rozet> : <Rozet ton="bilgi">Sevkiyat aracı</Rozet>),
    },
    {
      anahtar: 'tetik', baslik: 'Düştü', kirilmaz: true,
      hucre: (s) => zamanMetni(s.tetiklendi),
    },
    { anahtar: 'neden', baslik: 'Neyi bekliyor', kartta: true, kartTamSatir: true, bossaGizle: true, csv: (s) => s.neden ?? null, hucre: (s) => (telefon ? nedenHucresi(s.neden) : null) },
    { anahtar: 'erken', baslik: 'Erken', kartta: true, bossaGizle: true, csv: (s) => (s.erken ? 'Erken çıkış' : ''), hucre: (s) => (s.erken ? <Rozet ton="uyari">Erken çıkış</Rozet> : null) },
    { anahtar: 'ne', baslik: tur === 'cikis' ? 'Stok' : 'Fiş', kes: true, hucre: (s) => (tur === 'cikis' ? cikisYeri(s) : kabulFisi(s)) || '—' },
    ...(telefon ? [eylemSutunu(tur)] : []),
  ];
  if (liste.isError) return <section className="tc-stok"><DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => void liste.refetch()} /></section>;
  const satirlar = liste.data ?? [];
  const cikacak = satirlar.filter((s) => s.is === 'cikis');
  const girecek = satirlar.filter((s) => s.is === 'kabul');
  return (
    <section className="tc-stok">
      {!gomulu && <SayfaBasi baslik="Depo sevk" aciklama="Hazır gidişler araç planını beklemeden gönderilir; gelişler kabul bekler." />}
      <Kart baslik={`Gönderilmeyi bekleyen · ${cikacak.length}`}>
        <StokIzgarasi anahtar="stok:sevk-cikis" kip="kayit" etiket="Gönderilmeyi bekleyen" sutunlar={sutunlar('cikis')} satirlar={cikacak} satirAnahtari={(s) => s.kalemId} mesgul={liste.isPending} bosMesaj="Gönderilmeyi bekleyen kalem yok." />
      </Kart>
      <Kart baslik={`Kabul bekleyen · ${girecek.length}`}>
        <StokIzgarasi anahtar="stok:sevk-kabul" kip="kayit" etiket="Kabul bekleyen" sutunlar={sutunlar('kabul')} satirlar={girecek} satirAnahtari={(s) => s.kalemId} mesgul={liste.isPending} bosMesaj="Kabul bekleyen kalem yok." />
      </Kart>
      {fason.pencere}
      {cikis.pencere}
    </section>
  );
}
