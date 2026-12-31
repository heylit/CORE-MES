// Tutulan parçanın kaydı (5563): hangi parçayı neyin tuttuğu yazılır, her gece stokla karşılaştırılır. Yalnız sonuç gösterir; düzeltme düğmesi yoktur.
import type { TutanFarkTuru, TutanKaydiFarki, TutanKaydiKarti as Kayit } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { birimliMiktar, miktarMetni, zamanMetni } from './gorunum.ts';
import { type Satir, SayacSatiri } from './LotSayaclari.tsx';
import { kaliteAdi } from './ortak.tsx';
import './stok.css';

type Sonuc = NonNullable<Kayit['sonuc']>;
const DURUMLAR: Readonly<Record<Sonuc['durum'], readonly [ton: RozetTonu, metin: string]>> = {
  ilk: ['bilgi', 'İlk gece: karşılaştırma ertesi gece başlar'], temiz: ['tamam', 'Açıklanamayan fark yok'], bos: ['bilgi', 'Bakılacak parça yok'],
  yeniden: ['bilgi', 'Sunucu gün içinde yeniden başladı, bu gece sayılmadı'], yarim: ['uyari', 'Bazı malzemelere bakılamadı'], farkli: ['uyari', 'Açıklanamayan fark var'],
};
const TURLER: Readonly<Record<TutanFarkTuru, string>> = {
  kayitsiz: 'Stokta tutuluyor, kaydı yok', 'stokta-yok': 'Kaydı var, stokta o kadar yok', serbestte: 'Kayıtta tutuluyor, stokta serbest', bilinmeyen: 'Neyin tuttuğu bilinmiyor',
  'tutmayani-birakan': 'Tutmayan kayıt parça bırakmış', 'hatali-adedi': 'Hatalı kaydının adedi tutmuyor',
};

function Farklar({ sonuc: { farklar, farkSayisi } }: { sonuc: Sonuc }) {
  const yeri = (f: TutanKaydiFarki): string => [
    f.malzemeAd ?? f.malzemeKod ?? (f.malzemeId === null ? null : `Kart ${String(f.malzemeId)}`), f.konumKod, f.lotNo === null ? null : `lot ${f.lotNo}`, f.kaliteDurumu === null ? null : kaliteAdi(f.kaliteDurumu),
  ].filter((x) => x != null).join(' · ');
  return (
    <details className="tc-stok-kart-ayrinti tc-stok-is-hesapsiz">
      <summary>{farkSayisi > farklar.length ? `Farklar (${miktarMetni(String(farkSayisi))} farkın ilk ${String(farklar.length)} tanesi)` : `Farklar (${String(farkSayisi)})`}</summary>
      <ul className="tc-stok-sayac-neden">
        {farklar.map((f, sira) => (
          <li key={sira}>{TURLER[f.tur]}: {[yeri(f), `stokta ${birimliMiktar(f.stokta, f.birim)}, kayıtta ${birimliMiktar(f.kayitta, f.birim)}`].filter(Boolean).join(' · ')}
            {f.hareketler.length > 0 && <small className="tc-stok-karsi-alt">Son hareketler: {f.hareketler.join(', ')}</small>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function satirlar(s: Sonuc): Satir[] {
  const { kapanis: k } = s, bakilan = Object.values(k).reduce((t, x) => t + x, 0);
  const dolu = (l: readonly (readonly [string, number])[]): (readonly [string, number])[] => l.filter(([, sayi]) => sayi > 0);
  const ayrica = ([['Başka işin reddiyle yer değiştiren', s.takaslanan], ['Kaydı olmayan girdiden doğan', s.donusumden]] as const).filter(([, m]) => Number(m) > 0).map(([ad, m]) => [ad, miktarMetni(m)] as const);
  return [
    { ad: 'Art arda farksız gece', not: 'Bakılacak parçası olmayan gece sayılmaz.', sayac: null, parcalar: [['Gece', s.artArda], ['Bakılan gece', s.gece]] },
    {
      ad: 'Uygunsuzluk kapanınca bırakılan parça', not: 'Stokun bıraktığı ile kayda göre bırakılacak olan.', sayac: null,
      parcalar: [
        ['Kapanış', bakilan], ['İkisi aynı', k.esit], ['Farklı', k.fark],
        ...dolu([['Bir bölümü bırakılmış', k.kismi], ['Farkının nedeni bilinen', k.aciklanan], ['Kararını yeniden bekleyen', k.bekleyen], ['Karşılaştırılamayan', k.karsilastirilamadi], ['Parça bırakmayan', k.birakmayan], ['Ertesi geceye kalan', s.bekleyenKapanis]]),
      ],
    },
    { ad: 'Tutulan parça', sayac: null, parcalar: [['Stokta', miktarMetni(s.bakilanParca)], ['Kaydı olan', miktarMetni(s.kayitli)], ['Lotsuz', miktarMetni(s.partisiz)]] },
    { ad: 'Kaydı olmayan, nedeni bilinen', not: 'Hata değildir.', sayac: null, parcalar: [['Kayıttan önce tutulmuş', miktarMetni(s.onceden)], ['Sayımla ya da önceki kararla gelmiş', miktarMetni(s.olaysiz)]] },
    ...(ayrica.length === 0 ? [] : [{ ad: 'Ayrıca sayılan', not: 'Stok adedi doğrudur.', sayac: null, parcalar: ayrica }]),
    {
      ad: 'Açıklanamayan fark', sayac: null, parcalar: s.turler.length === 0 ? [['Fark', 0]] : s.turler.map((t) => [TURLER[t.tur], miktarMetni(t.miktar)] as const),
      ek: s.farklar.length > 0 && <Farklar sonuc={s} />,
    },
    { ad: 'Bakılamayan', sayac: null, parcalar: [['Malzeme', s.islenemeyen], ['Yazılamamış kayıt', s.yutulan]] },
  ];
}

export function TutanKaydiKarti({ kayit }: { kayit: Kayit | null }) {
  const BASLIK = 'Tutulan parçaların kaydı';
  if (kayit === null) return <Kart baslik={BASLIK}><DurumKutusu durum="bos" mesaj="Gece karşılaştırması kapalı, bakılmadı." /></Kart>;
  if (kayit.zaman === null || kayit.sonuc === null) return <Kart baslik={BASLIK}><DurumKutusu durum="bos" mesaj="Henüz bakılmadı. Her gece 02:00'den sonra bakılır." /></Kart>;
  const [ton, metin] = DURUMLAR[kayit.sonuc.durum];
  return (
    <Kart baslik={`${BASLIK} · ${zamanMetni(kayit.zaman)}`}>
      {!kayit.guncel && <Rozet ton="uyari">Son gece bakılamadı, sayılar eski</Rozet>}
      <Rozet ton={ton}>{metin}</Rozet>
      <p className="tc-stok-not tc-stok-karsi-aciklama">
        Karar bekleyen ya da reddedilen parçayı hangi kararın tuttuğu ayrıca yazılır ve her gece stokla karşılaştırılır. Yalnız bilgidir: bu kayıttan hiçbir parça tutulmaz ya da bırakılmaz.
      </p>
      <dl className="tc-bilgi">{satirlar(kayit.sonuc).map((s) => <SayacSatiri key={s.ad} satir={s} />)}</dl>
    </Kart>
  );
}
