import { useEffect, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { BelgeListesiCevabi, BelgeListesiSorgusu, BelgeSatiri, BelgeTuru, KucukResim, Kullanim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet, Secim, Sekmeler, Simge, Tablo, kayitIziSutunu, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { revKoduMetni } from './revizyon-kodu.ts';
import { useYetki } from './komut.ts';
import { useMenuSayaclari } from './menu-sayaclari.ts';
import { YeniBelge } from './formlar.tsx';
import { BAG_ADI, DIGER_TURLER, KULLANIMLAR, KULLANIM_ADLARI, TUR_ADI, TUR_SIMGESI, zamanMetni } from './gosterim.ts';
import { KaynakEskiRozeti, KullanimRozeti } from './Turev.tsx';
import { useKucukResimler } from './KucukResim.tsx';
import { OnizlemeAlani, ResimHucresi } from './SatirOnizlemesi.tsx';
import './belge-merkezi.css';

// Kendi malzeme bağı ya da türevde kaynağınınki; başka kayda bağlı belgede parça yoktur.
const malzemeNo = (b: BelgeSatiri): number | null => (b.bag?.hedefModul === 'malzemeler' ? b.bag.hedefId : null);
const bagMetni = (b: BelgeSatiri): string | null => {
  if (!b.bag) return null;
  const ad = [b.bag.kod, b.bag.ad].filter((m) => m !== null).join(' ');
  return b.bag.hedefModul === 'malzemeler' && ad !== '' ? ad : [BAG_ADI[b.bag.hedefModul], ad].filter((m) => m !== '').join(' ');
};

// Malzemede stok kodu ve adı, makinede makine adı; adı bilinmeyen kayıtta yalnız türü yazılır.
function BagHucresi({ b }: { b: BelgeSatiri }) {
  if (!b.bag) return <span className="tc-cz-ipucu">Bağlı değil</span>;
  const digerleri = b.bag.kaynaktan ? 0 : b.bagSayisi - 1;
  return (
    <span className="tc-cz-bag">
      {b.bag.kod !== null ? <span className="tc-cz-bag-kod mono">{b.bag.kod}</span> : <span className="tc-cz-ipucu">{BAG_ADI[b.bag.hedefModul]}</span>}
      {b.bag.ad !== null && <span className="tc-cz-bag-ad">{b.bag.ad}</span>}
      {digerleri > 0 && <span className="tc-cz-ipucu">ve {digerleri} kayıt daha</span>}
      {b.bag.kaynaktan && <span className="tc-cz-ipucu">Kaynak çizimden</span>}
    </span>
  );
}

const sutunlar = (resimler: ReadonlyMap<number, KucukResim>): Sutun<BelgeSatiri>[] => {
  const parca = (b: BelgeSatiri) => { const no = malzemeNo(b); return no === null ? undefined : resimler.get(no); };
  return [
  {
    anahtar: 'ad', baslik: 'Belge', sirala: true,
    // 3468-2 (D): türev orijinalinin altında girintili; kullanımı, kaynağı ve "Kaynağı eski" durumu satırda.
    csv: (b) => b.ad,
    hucre: (b) => <OnizlemeAlani b={b} parca={parca(b)}>{b.kullanim && b.kaynak
      ? (
        <span className="tc-cz-liste-turev">
          <span className="tc-cz-ad"><Simge ad="layers" />{b.ad}</span>
          <span className="tc-cz-liste-turev-alt">
            <KullanimRozeti kullanim={b.kullanim} />
            <span>Kaynak {b.kaynak.ad} · <span className="mono">Rev {revKoduMetni(b.kaynak.revKodu)}</span></span>
            {b.kaynak.eski && <KaynakEskiRozeti />}
          </span>
        </span>
      )
      : (
        <span className="tc-cz-ad">
          <Simge ad={TUR_SIMGESI[b.tur]} />
          <span className="tc-cz-bag"><span>{b.ad}</span>{(b.turevSayisi ?? 0) > 0 && <span className="tc-cz-ipucu tc-cz-turev-sayisi">{b.turevSayisi} türev</span>}</span>
        </span>
      )}</OnizlemeAlani>,
  },
  { anahtar: 'resim', baslik: 'Parça resmi', csv: false, kartta: true, hucre: (b) => <ResimHucresi b={b} parca={parca(b)} /> },
  { anahtar: 'malzeme', baslik: 'Bağlı malzeme', sirala: true, kartta: true, kartTamSatir: true, csv: bagMetni, hucre: (b) => <BagHucresi b={b} /> },
  {
    anahtar: 'yuklendi', baslik: 'Yüklendi', sirala: true, kartta: true, csv: (b) => b.yuklendi ?? null,
    hucre: (b) => (b.yuklendi === undefined ? null : (
      <span className="tc-cz-bag"><span className="tc-cz-zaman mono" title={zamanMetni(b.yuklendi)}>{zamanMetni(b.yuklendi).split(' ')[0]}</span>{b.yukleyenAd && <span className="tc-cz-ipucu">{b.yukleyenAd}</span>}</span>
    )),
  },
  { anahtar: 'tur', baslik: 'Tür', sirala: true, kartta: true, hucre: (b) => TUR_ADI[b.tur] },
  { anahtar: 'dosya', baslik: 'Dosya', sirala: true, kartta: true, mono: true, hucre: (b) => b.dosyaTuru.toUpperCase() },
  {
    anahtar: 'revizyon', baslik: 'Revizyon', sirala: true, kartta: true, kirilmaz: true,
    hucre: (b) => (b.yayindakiHarf === null
      ? <Rozet ton="uyari">Taslak {revKoduMetni(b.sonRevKodu)}</Rozet>
      : <span className="tc-cz-rev"><Rozet ton="tamam">{revKoduMetni(b.yayindakiRevKodu)}</Rozet>{b.sonHarf !== b.yayindakiHarf && <Rozet ton="uyari">Taslak {revKoduMetni(b.sonRevKodu)}</Rozet>}</span>),
  },
  { anahtar: 'guncellendi', baslik: 'Güncellendi', sirala: true, kartta: true, mono: true, hucre: (b) => zamanMetni(b.guncellendi) },
  kayitIziSutunu((b) => b.iz),
  ];
};

// 3B modeller iki sekmede: bir makineye (istasyona) eşleşmiş model makinenindir, geri kalanı (bağsız dahil) malzemenin. Veri aynıdır.
type UcBSekmesi = 'makine' | 'malzeme';
type KullanimSuzgeci = '' | 'orijinal' | Kullanim;
const KULLANIM_SECENEKLERI = [
  { deger: '', baslik: 'Tümü (türevler orijinalin altında)' },
  { deger: 'orijinal', baslik: 'Yalnız orijinaller' },
  ...KULLANIMLAR.map((k) => ({ deger: k, baslik: `${KULLANIM_ADLARI[k]} türevleri` })),
];

const UC_B_SEKMELERI: Sekme<UcBSekmesi>[] = [
  { anahtar: 'malzeme', baslik: 'Malzemeler 3B', simge: 'box' },
  { anahtar: 'makine', baslik: 'Makineler 3B', simge: 'gear' },
];

// Bölümü kabuğun ikinci menüsü seçer (paylasilan/sayfalar/belge-merkezi.ts): tür, bütün belgeler ya da arşiv.
export function Belgeler({ tur, arsiv = false, ust }: { tur?: BelgeTuru; arsiv?: boolean; ust?: ReactNode }) {
  const yonlendir = useNavigate();
  const { yazar } = useYetki();
  useMenuSayaclari();
  const [yeni, yeniYaz] = useState(false);
  // Ctrl K komutu (komutlar.ts) `?yeni=1` ile gelir: pencere yalnız yazara ve arşiv dışında açılır. Kapatınca parametre
  // adresten düşer ki geri tuşu ve yenileme pencereyi yeniden açmasın.
  const [adres, adresYaz] = useSearchParams();
  const komutla = adres.get('yeni') === '1';
  // İrsaliye mal kabulden eklenir (3063): bölümünde yeni belge düğmesi yok.
  const acabilir = yazar && !arsiv && tur !== 'irsaliye';
  const pencereAcik = (yeni || komutla) && acabilir;
  const pencereyiKapat = () => {
    yeniYaz(false);
    if (komutla) { const p = new URLSearchParams(adres); p.delete('yeni'); adresYaz(p, { replace: true }); }
  };
  const [ucB, ucBYaz] = useState<UcBSekmesi>('malzeme');
  const ucBGorunumu = tur === '3b-model' && !arsiv;
  const liste = useListeDurumu({
    suzgecler: { ara: '', kullanim: '' as KullanimSuzgeci },
    suzgecDegerleri: { kullanim: ['orijinal', ...KULLANIMLAR] },
    siralamaAlanlari: ['ad', 'malzeme', 'tur', 'dosya', 'revizyon', 'yuklendi', 'guncellendi'],
    sayfaBoyu: 50,
    adres: true,
  });
  const sorgu: BelgeListesiSorgusu = {
    ...liste.sorgu, ...(tur ? { tur } : {}), ...(ucBGorunumu ? { makine: ucB === 'makine' ? 'evet' : 'hayir' } : {}), arsiv: arsiv ? 'evet' : 'hayir',
  };
  const l = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<BelgeListesiCevabi>(`/cizimler${sorguMetni(sorgu)}`),
    placeholderData: keepPreviousData,
  });
  // Parça resimleri görünen sayfa için tek istekle okunur (Malzemeler ve Üretim emirleri gibi).
  const resimler = useKucukResimler('malzemeler', (l.data?.satirlar ?? []).flatMap((b) => malzemeNo(b) ?? []));
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  const baslik = arsiv ? 'Arşiv' : tur ? TUR_ADI[tur] : 'Tüm belgeler';
  const aranan = liste.suzgecler.ara.trim() !== '';

  return (
    <Kart
      baslik={baslik}
      sag={acabilir && <Dugme tur="birincil" simge="upload" onClick={() => { yeniYaz(true); }}>Yeni belge</Dugme>}
    >
      <div className="tc-cz-icerik">
        {ust}
        {ucBGorunumu && <Sekmeler etiket="3B modeller" sekmeler={UC_B_SEKMELERI} secili={ucB} sec={(s) => { ucBYaz(s); liste.sayfaDegistir(1); }} />}
        <div className="tc-cz-suzgecler">
          <Girdi etiket="Ara" type="search" placeholder="Belge adı ya da resim no" value={liste.suzgecler.ara} onChange={(e) => { liste.suzgecDegistir({ ara: e.target.value }); }} />
          <Secim etiket="Kullanım" value={liste.suzgecler.kullanim} secenekler={KULLANIM_SECENEKLERI} onChange={(e) => { liste.suzgecDegistir({ kullanim: e.target.value as KullanimSuzgeci }); }} />
        </div>
        {l.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(l.error, 'Belgeler alınamadı')} yenile={() => { void l.refetch(); }} />
          : (
            <Tablo
              etiket={baslik}
              kip="kayit"
              sutunlar={sutunlar(resimler)}
              satirlar={l.data?.satirlar ?? []}
              satirAnahtari={(b) => b.id}
              mesgul={l.isPending}
              satirSec={(b) => { void yonlendir(`/cizimler/belge/${b.id}`); }}
              siralama={liste.siralama}
              siralamaDegistir={liste.siralamaDegistir}
              bosMesaj={aranan ? 'Aramaya uyan belge yok' : arsiv ? 'Arşivde belge yok'
                : ucBGorunumu ? (ucB === 'makine' ? 'Makineyle eşleşmiş 3B model yok' : 'Makineye bağlı olmayan 3B model yok') : 'Henüz belge yok'}
              {...(l.data ? { sayfalama: { sayfa: l.data.sayfa, sayfaBoyu: l.data.sayfaBoyu, toplam: l.data.toplam, degistir: liste.sayfaDegistir } } : {})}
            />
          )}
      </div>
      {pencereAcik && <YeniBelge ilkTur={tur ?? 'teknik-resim'} kapat={pencereyiKapat} />}
    </Kart>
  );
}

// Az kullanılan türler tek menü maddesindedir; seçili tür adrestedir (`?tur=`), tür değişince arama ve sayfa sıfırlanır.
const DIGER_SEKMELERI: Sekme<BelgeTuru>[] = DIGER_TURLER.map((t) => ({ anahtar: t, baslik: TUR_ADI[t], simge: TUR_SIMGESI[t] }));
export function DigerBelgeler() {
  const [adres, adresYaz] = useSearchParams();
  const tur = DIGER_TURLER.find((t) => t === adres.get('tur')) ?? 'makine';
  return <Belgeler key={tur} tur={tur} ust={<Sekmeler etiket="Belge türü" sekmeler={DIGER_SEKMELERI} secili={tur} sec={(t) => { adresYaz({ tur: t }); }} />} />;
}
