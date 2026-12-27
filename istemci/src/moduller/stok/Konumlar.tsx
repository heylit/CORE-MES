import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KonumAcGovdesi, KonumListeSatiri, KonumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Pencere, Rozet, Secim, kayitIziSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sayfaDegisirkenTut, sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ELLE_KONUM, ELLE_KONUM_TURLERI, KONUM_ETIKETI, KONUM_TURLERI, zamanMetni } from './gorunum.ts';
import { hataMetni, useIslem, useStokKomutu } from './ortak.tsx';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const SUTUNLAR: Sutun<KonumListeSatiri>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, sirala: true, sabit: 'sol', hucre: (k) => k.kod },
  { anahtar: 'tur', baslik: 'Tür', sirala: true, hucre: (k) => KONUM_ETIKETI[k.tur] },
  { anahtar: 'ad', kartta: true, baslik: 'Ad', sirala: true, kes: true, hucre: (k) => k.ad ?? '—' },
  { anahtar: 'depo', baslik: 'Depo', hucre: (k) => k.depoKod },
  { anahtar: 'harita', baslik: 'Haritada', hucre: (k) => (k.haritaGozId !== null || k.haritaAlanId !== null ? 'Bağlı' : 'Yok') },
  { anahtar: 'satir', baslik: 'Dolu satır', sirala: true, hizala: 'sag', hucre: (k) => k.satirSayisi },
  { anahtar: 'sayim', baslik: 'Son sayım', sirala: true, kirilmaz: true, hucre: (k) => zamanMetni(k.sonSayim) },
];

export function KonumAcPenceresi({ kapat, ilkTur = 'depo_zemini' }: { kapat: () => void; ilkTur?: (typeof ELLE_KONUM_TURLERI)[number] }) {
  const [tur, setTur] = useState<(typeof ELLE_KONUM_TURLERI)[number]>(ilkTur);
  const [kod, setKod] = useState('');
  const [ad, setAd] = useState('');
  const { komut } = useStokKomutu((g: KonumAcGovdesi) => api.post('/stok/konumlar', g), 'Konum açıldı.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik="Konum aç" tur="yan" alt={<Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => komut.mutate({ tur, kod, ad })}>Aç</Dugme>}>
      <div className="tc-stok-form">
        <Secim etiket="Tür" value={tur} onChange={(e) => setTur(e.target.value as typeof tur)} secenekler={ELLE_KONUM_TURLERI.map((t) => ({ deger: t, baslik: ELLE_KONUM[t] }))} />
        <Girdi etiket="Kod" value={kod} onChange={(e) => setKod(e.target.value.toUpperCase())} ipucu={tur === 'fason' ? 'Fason kutusu için FSN-01 biçimi önerilir.' : 'Depo zemini karesi için D-C4 biçimi önerilir.'} required />
        <Girdi etiket="Ad" value={ad} onChange={(e) => setAd(e.target.value)} ipucu={tur === 'fason' ? 'Fason firmasının adı; firma bağı rota adımıyla gelecek.' : undefined} />
        <p className="tc-stok-not">Raf gözleri raftan açılır. Fasona giden yarı mamul Depo işleri'nden gönderilir ve fason kutusunda durur; dönüşte mal kabul oradan düşer. Üretim alanı konumları atölye modülü gelince açılır.</p>
      </div>
    </Pencere>
  );
}

const HAZIR: readonly (readonly [string, '' | (typeof KONUM_TURLERI)[number]])[] = [['Tümü', ''], ['Raf gözü', 'raf_gozu'], ['Mal kabul', 'kabul'], ['Karantina', 'karantina'], ['Depo zemini', 'depo_zemini'], ['İstasyon', 'istasyon'], ['Fason kutusu', 'fason']];
// 4604: Depo ve konumlar > Konumlar tek tablodur (eski Bütün konumlar, Konumdaki malzemeler ve Fason kutuları görünümleri tür cipi
// olarak burada). Yer sütunu konumun Fabrika Haritası'ndaki bölümü ve kare aralığıdır; konum açma yoktur, konum haritadan gelir.
// Yalnız firmadaki fason kutusu haritada çizilmez: tür Fason kutusu seçiliyken açılır.
export function Konumlar() {
  const yonlendir = useNavigate();
  const tanimlar = useIslem('stok.konum-yaz');
  const [ac, setAc] = useState(false);
  const liste = useListeDurumu({ suzgecler: { tur: '' as '' | (typeof KONUM_TURLERI)[number], metin: '' }, suzgecDegerleri: { tur: KONUM_TURLERI }, siralamaAlanlari: ['kod', 'tur', 'ad', 'satir', 'sayim'], adres: true });
  const [arama, setArama] = useState(liste.suzgecler.metin);
  useEffect(() => { const t = setTimeout(() => { if (arama !== liste.suzgecler.metin) liste.suzgecDegistir({ metin: arama }); }, 300); return () => clearTimeout(t); }, [arama]);
  const l = useQuery({ queryKey: anahtarlar.liste('konumlar', liste.sorgu), placeholderData: sayfaDegisirkenTut(anahtarlar.liste('konumlar', liste.sorgu)), queryFn: () => api.get<KonumlarCevabi>(`/stok/konumlar${sorguMetni(liste.sorgu)}`) });
  const sutunlar: Sutun<KonumListeSatiri>[] = [
    ...SUTUNLAR.filter((x) => x.anahtar === 'kod' || x.anahtar === 'tur' || x.anahtar === 'ad'),
    { anahtar: 'yer', kartta: true, baslik: 'Yer', kirilmaz: true, hucre: (k) => k.yer ?? (k.tur === 'fason' ? 'Firma kutusu' : <Rozet ton="uyari">Haritada yok</Rozet>) },
    { anahtar: 'malzeme', kartta: true, baslik: 'Malzeme', kes: true, hucre: (k) => (k.ilkMalzemeAd === null ? '—' : `${k.ilkMalzemeAd}${k.malzemeSayisi > 1 ? ` +${k.malzemeSayisi - 1}` : ''}`) },
    ...SUTUNLAR.filter((x) => x.anahtar === 'satir' || x.anahtar === 'sayim'),
    kayitIziSutunu<KonumListeSatiri>((k) => k.iz),
    { anahtar: 'etiket', baslik: '', sabit: 'sag', hucre: (k) => <EtiketMerkeziDugmesi tur="konum" simge="scan" ad={`${k.kod} etiketi`} idler={[k.id]}>Etiket</EtiketMerkeziDugmesi> },
  ];
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  return (
    <>
      <Kart>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /> : (
          <StokIzgarasi anahtar="stok:konumlar" kip="kayit" sayfali etiket="Konumlar" sutunlar={sutunlar} satirlar={l.data?.satirlar ?? []} satirAnahtari={(k) => k.id} yukleniyor={l.isPending} mesgul={l.isPlaceholderData}
            satirSec={(k) => { void yonlendir(`/stok/konumlar/${k.id}`); }} siralama={liste.siralama} siralamaDegistir={liste.siralamaDegistir} bosMesaj="Bu görünümde konum yok."
            arac={{ arama: { deger: arama, degistir: setArama, etiket: 'Konum ara', yerTutucu: 'Konum kodu ya da adı' }, sag: <>{tanimlar && liste.suzgecler.tur === 'fason' && <Dugme simge="plus" onClick={() => setAc(true)}>Fason kutusu aç</Dugme>}{liste.suzgecler.tur === 'raf_gozu'
              ? <EtiketMerkeziDugmesi tur="konum" simge="scan" idler={async () => (await api.get<KonumlarCevabi>('/stok/konumlar?tur=raf_gozu&sayfaBoyu=200')).satirlar.map((g) => g.id)}>Bütün raf gözü etiketleri</EtiketMerkeziDugmesi>
              : <EtiketMerkeziDugmesi tur="konum" simge="scan" idler={(l.data?.satirlar ?? []).map((k) => k.id)}>Sayfanın etiketleri</EtiketMerkeziDugmesi>}</> }}
            gorunumler={{ hazir: HAZIR.map(([ad, deger]) => ({ ad, deger, etkin: liste.suzgecler.tur === deger })), simdiki: () => liste.suzgecler.tur, uygula: (d) => { if (d === '' || KONUM_TURLERI.includes(d as (typeof KONUM_TURLERI)[number])) liste.suzgecDegistir({ tur: d as '' }); } }}
            sayfalama={liste.sayfalama(l.data)} />
        )}
      </Kart>
      {ac && <KonumAcPenceresi kapat={() => setAc(false)} ilkTur="fason" />}
    </>
  );
}
