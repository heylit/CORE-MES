import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { GrupSayilariCevabi } from '#paylasilan/sozlesme/belge-listesi.ts';
import { BELGE_GRUPLARI, DIGER_BELGE_TURLERI, type BelgeGrubu } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { BelgeListesiCevabi, BelgeSatiri } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { Dugme, DurumKutusu, Kart, Secim, Tablo, tabloCsvSatirlari, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { butunSayfalar, listeSayfasi } from '../../ortak/veri/butun-sayfalar.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { sorguMetni, useListeDurumu, type SuzgecDegeri } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IZ_ANAHTARI, belgeKisaTarifi, belgeSutunlari, csvSutunlari, malzemeNo } from './belge-sutunlari.tsx';
import { BOS_SUZGEC, useBelgeSuzgeci } from './belge-suzgeci.ts';
import { YeniBelge } from './formlar.tsx';
import { TUR_ADI } from './gosterim.ts';
import { useYetki } from './komut.ts';
import { useKucukResimler } from './KucukResim.tsx';
import { altSecimi, yeniBelgeTuru } from './liste-adresi.ts';
import { useMenuSayaclari } from './menu-sayaclari.ts';
import './belge-merkezi.css';

const GRUP_ADI: Record<BelgeGrubu, string> = {
  tumu: 'Tümü', 'teknik-resim': 'Teknik resim', '3b-model': '3B model', fotograf: 'Fotoğraf', diger: 'Diğer', arsiv: 'Arşiv',
};
const BOYLAR = [50, 100, 200] as const;
const sayili = (ad: string, n: number | undefined): string => (n === undefined ? ad : `${ad} ${String(n)}`);

function altSecenekleri(grup: BelgeGrubu, s: GrupSayilariCevabi | undefined): { etiket: string; secenekler: { deger: string; baslik: string }[] } | null {
  if (grup === 'diger') {
    return { etiket: 'Belge türü', secenekler: [{ deger: '', baslik: 'Bütün türler' }, ...DIGER_BELGE_TURLERI.map((t) => ({ deger: t, baslik: sayili(TUR_ADI[t], s?.digerler[t]) }))] };
  }
  if (grup !== '3b-model') return null;
  return {
    etiket: 'Modelin bağı',
    secenekler: [
      { deger: '', baslik: 'Malzeme ve makine' }, { deger: 'malzeme', baslik: sayili('Malzeme modelleri', s?.modeller.malzeme) },
      { deger: 'makine', baslik: sayili('Makine modelleri', s?.modeller.makine) },
    ],
  };
}

// Sayfalar okunurken eklenen ya da değişen belge ötekileri kaydırır: satır iki kez gelir ya da atlanır. Kimlikle tekilleşen sayı toplamı
// tutmazsa liste baştan okunur.
const CSV_DENEMESI = 3;
export async function butunBelgeler(sorgu: Record<string, SuzgecDegeri | undefined>): Promise<{ satirlar: BelgeSatiri[]; kesik: boolean }> {
  const oku = listeSayfasi<BelgeSatiri>('/cizimler', sorgu);
  for (let deneme = 0; deneme < CSV_DENEMESI; deneme += 1) {
    let toplam = 0;
    const t = await butunSayfalar(async (sayfa) => { const c = await oku(sayfa); toplam = c.toplam ?? 0; return c; });
    const satirlar = [...new Map(t.satirlar.map((b) => [b.id, b])).values()];
    if (t.kesik || satirlar.length === toplam) return { satirlar, kesik: t.kesik };
  }
  throw new Error('Liste okunurken değişti; biraz sonra yeniden deneyin.');
}

export function Belgeler() {
  const yonlendir = useNavigate();
  const { yazar } = useYetki();
  const { bildir } = useBildirim();
  useMenuSayaclari();
  const [yeni, yeniYaz] = useState(false);
  const [adres, adresYaz] = useSearchParams();
  const grup = BELGE_GRUPLARI.find((g) => g === adres.get('grup')) ?? 'tumu';
  const alt = altSecimi(grup, adres.get('alt') ?? '');
  // Çip değişince arama ve sütun süzgeçleri kalır (etkin süzgeç satırında görünür). Geçmişe eklenir: geri tuşu önceki çipe döner.
  const grupSec = (g: string, a = '') => {
    const p = new URLSearchParams(adres);
    for (const ad of ['grup', 'alt', 'sayfa', 'yeni']) p.delete(ad);
    if (g !== 'tumu') p.set('grup', g);
    if (a !== '') p.set('alt', a);
    adresYaz(p);
  };

  // Ctrl K komutu (komutlar.ts) `?yeni=1` ile gelir: pencere yalnız yazara ve arşiv dışında açılır. Kapatınca parametre
  // adresten düşer ki geri tuşu ve yenileme pencereyi yeniden açmasın.
  const komutla = adres.get('yeni') === '1';
  // İrsaliye mal kabulden eklenir (3063): seçiliyken yeni belge düğmesi yok.
  const acabilir = yazar && grup !== 'arsiv' && alt !== 'irsaliye';
  const pencereAcik = (yeni || komutla) && acabilir;
  const pencereyiKapat = () => {
    yeniYaz(false);
    if (komutla) { const p = new URLSearchParams(adres); p.delete('yeni'); adresYaz(p, { replace: true }); }
  };

  const liste = useListeDurumu({
    suzgecler: BOS_SUZGEC, siralamaAlanlari: ['ad', 'malzeme', 'tur', 'revizyon', 'guncellendi'], sayfaBoyu: 50, sayfaBoyuSecenekleri: BOYLAR, adres: true,
  });
  const { sayfa: _sayfa, sayfaBoyu: _boy, sirala: _sirala, yon: _yon, ...suzgec } = liste.sorgu;
  const kapsam = { ...suzgec, grup, ...(alt === '' ? {} : { alt }) };
  const sorgu = { ...liste.sorgu, ...kapsam };
  const l = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<BelgeListesiCevabi>(`/cizimler${sorguMetni(sorgu)}`),
    placeholderData: keepPreviousData,
  });
  const sayilar = useQuery({
    queryKey: anahtarlar.grupSayilari(suzgec),
    queryFn: () => api.get<GrupSayilariCevabi>(`/cizimler/grup-sayilari${sorguMetni(suzgec)}`),
    placeholderData: keepPreviousData,
  }).data;
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  const satirlar = l.data?.satirlar ?? [];
  // Parça resimleri görünen sayfa için tek istekle okunur (Malzemeler ve Üretim emirleri gibi).
  const resimler = useKucukResimler('malzemeler', satirlar.flatMap((b) => malzemeNo(b) ?? []));
  const sutunlar = useMemo(() => belgeSutunlari(resimler), [resimler]);
  const sutunSuzgeci = useBelgeSuzgeci(kapsam, liste.suzgecler, liste.suzgecDegistir);
  const temizle = <Dugme simge="x" onClick={liste.suzgecleriTemizle}>Süzgeci temizle</Dugme>;

  const [indiriliyor, indiriliyorYaz] = useState(false);
  const indir = async () => {
    if (indiriliyor) return;
    indiriliyorYaz(true);
    try {
      const t = await butunBelgeler(sorgu);
      const c = tabloCsvSatirlari(csvSutunlari(), t.satirlar);
      csvIndir('belgeler', c.basliklar, c.satirlar);
      if (t.kesik) bildir('bilgi', `CSV ilk ${t.satirlar.length.toLocaleString('tr-TR')} belgeyle sınırlandı; süzgeci daraltın.`);
    } catch (e) {
      bildir('hata', e instanceof Error ? hataIletisi(e, e.message) : 'CSV hazırlanamadı');
    } finally {
      indiriliyorYaz(false);
    }
  };

  const altlar = altSecenekleri(grup, sayilar);
  return (
    <Kart
      baslik="Belgeler"
      sag={acabilir && <Dugme tur="birincil" simge="upload" onClick={() => { yeniYaz(true); }}>Yeni belge</Dugme>}
    >
      <div className="tc-cz-icerik">
        {l.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(l.error, 'Belgeler alınamadı')} yenile={() => { void l.refetch(); }}>{liste.suzulu && temizle}</DurumKutusu>
          : (
            <Tablo
              etiket="Belgeler"
              kip="kayit"
              kisa={belgeKisaTarifi}
              sutunlar={sutunlar}
              satirlar={satirlar}
              satirAnahtari={(b) => b.id}
              mesgul={l.isPlaceholderData}
              yukleniyor={l.isPending}
              satirSec={(b) => { void yonlendir(`/cizimler/belge/${String(b.id)}`); }}
              // "Açan / düzenleyen" başlığı son değişikliğe göre sıralar; adresteki ve sunucudaki alan adı `guncellendi`dir.
              siralama={liste.siralama?.alan === 'guncellendi' ? { alan: IZ_ANAHTARI, yon: liste.siralama.yon } : liste.siralama}
              siralamaDegistir={(s) => { liste.siralamaDegistir(s?.alan === IZ_ANAHTARI ? { alan: 'guncellendi', yon: s.yon } : s); }}
              izgara={{ anahtar: 'belgeler', suzgec: sutunSuzgeci }}
              arac={{
                arama: { deger: liste.suzgecler.ara, degistir: (ara) => { liste.suzgecDegistir({ ara }); }, etiket: 'Belgelerde ara', yerTutucu: 'Belge, resim no, stok kodu' },
                suzgec: { etiket: 'Belge grubu', secenekler: BELGE_GRUPLARI.map((g) => ({ deger: g, baslik: sayili(GRUP_ADI[g], sayilar?.gruplar[g]) })), secili: grup, sec: (g) => { if (g !== grup) grupSec(g); } },
                sag: altlar && <div className="tc-cz-alt-secim"><Secim etiket={altlar.etiket} value={alt} secenekler={altlar.secenekler} onChange={(e) => { grupSec(grup, e.target.value); }} /></div>,
                gorunum: { anahtar: 'belgeler' },
                csv: { ad: 'belgeler', indir: () => { void indir(); } },
              }}
              bosMesaj={liste.suzulu ? 'Aramaya ya da süzgece uyan belge yok' : grup === 'arsiv' ? 'Arşivde belge yok' : grup === 'tumu' ? 'Henüz belge yok' : 'Bu grupta belge yok'}
              bosEylem={liste.suzulu ? temizle : undefined}
              {...(l.data ? { sayfalama: { sayfa: l.data.sayfa, sayfaBoyu: l.data.sayfaBoyu, toplam: l.data.toplam, degistir: liste.sayfaDegistir, boy: { secenekler: BOYLAR, degistir: liste.sayfaBoyuDegistir } } } : {})}
            />
          )}
      </div>
      {pencereAcik && <YeniBelge ilkTur={yeniBelgeTuru(grup, alt)} kapat={pencereyiKapat} />}
    </Kart>
  );
}
