import { useMemo, useState } from 'react';
import { csvHucresi, Dugme, GorunumSeridi, sutunSuzgeciUygula, Tablo } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { duzenCoz, useTabloDuzeni } from '../../ortak/veri/tablo-tercihi.ts';

// 3911 b: Stok Merkezi listeleri Malzeme Kataloğu'nun veri ızgarasıyla (3881) çizilir: her genişlikte tablo, sütun başı
// menüsü (sütun süzgeci dahil), genişlik ve sıra, üstte kayıtlı görünümler, araç çubuğunda Sütunlar ve CSV. Hazır görünümler
// ekranın kendi süzgecini kurar (istemcide ya da sunucuda); kayıtlı görünüm ayrıca sütun süzgecini ve düzeni saklar.

type TabloOzellikleri<S> = Parameters<typeof Tablo<S>>[0];

// Hazır görünüm ekranın süzgecidir: hangisinin etkin olduğunu ekran söyler (adresten gelen süzgeç de doğru vurgulanır),
// sayısı varsa yanında yazar. Ortak GorunumSekmeleri seçimi kendi tutar ve sayı göstermez; bu yüzden düğmeleri burada çizilir.
export interface HazirGorunum { ad: string; deger: unknown; etkin: boolean; sayi?: number | null }
export interface StokGorunumleri {
  hazir: readonly HazirGorunum[];
  simdiki: () => unknown;
  uygula: (deger: unknown) => void;
}

type Ozellikler<S> = Omit<TabloOzellikleri<S>, 'kip' | 'izgara'> & {
  // Düzenin ve kayıtlı görünümlerin saklandığı tablo adı (ekranlar arasında tekil, `stok:` önekli).
  anahtar: string;
  gorunumler?: StokGorunumleri;
  // Sunucuda sayfalanan listede sütun süzgeci yalnız görünen sayfayı süzerdi; bu listelerde başlık menüsünde süzgeç yoktur.
  sayfali?: boolean;
  // Ekranın kendi sütun seçicisi varsa başlık menüsündeki "Gizle" onu kullanır; yoksa tablonun Görünüm menüsü.
  gizle?: (sutun: string) => void;
  // Ekran CSV'yi kendisi indiriyorsa (sunucudan bütün liste) araç çubuğunda ikinci CSV düğmesi çıkmaz.
  csvYok?: boolean;
  // Ekranın kendi sıralaması bütün listeye uygulanıyorsa değeri olan her sütun sıralanır.
  butunListe?: boolean;
  // Kayıt listesi telefonda kart olur (Tablo 'kayit'); varsayılan her genişlikte yana kayan tablo.
  kip?: 'kaydir' | 'kayit';
};

type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS: SutunSuzgeci = {};
const TUMU: readonly HazirGorunum[] = [{ ad: 'Tümü', deger: null, etkin: true }];

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is SutunSuzgeci => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');

export function StokIzgarasi<S>({ anahtar, gorunumler, sayfali = false, gizle, csvYok = false, butunListe = false, kip = 'kaydir', arac, sutunlar, satirlar, ...tablo }: Ozellikler<S>) {
  const [duzen, duzenYaz] = useTabloDuzeni(anahtar);
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS);
  const suzulen = useMemo(
    () => (sayfali ? satirlar : sutunSuzgeciUygula(sutunlar.filter((s) => !s.suzgecsiz), satirlar, sutunSuzgeci, (s, r) => String(csvHucresi(s, r) ?? ''))),
    [sayfali, satirlar, sutunlar, sutunSuzgeci],
  );
  // Süzgeç hiçbir satıra uymazsa tablo boş durumunu (ve süzgeç kutularını) gösterir; ekranın "kayıt yok" iletisi yanıltır.
  const suzgecBosaltti = !sayfali && satirlar.length > 0 && suzulen.length === 0;
  const hazir = gorunumler?.hazir ?? TUMU;
  const simdiki = () => ({ sayfa: gorunumler?.simdiki() ?? null, sutunSuzgeci, duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    gorunumler?.uygula(d.sayfa);
    if (metinKaydi(d.sutunSuzgeci)) {
      const dolu = Object.values(d.sutunSuzgeci).some((v) => v.trim());
      sutunSuzgeciYaz(dolu ? d.sutunSuzgeci : BOS);
    }
    // Hazır görünüm düzene dokunmaz; kayıtlı görünüm kendi düzenini geri kurar.
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  return (
    <div className="tc-stok-izgara">
      <Sekmeler etiket={`${tablo.etiket} görünümleri`} tablo={anahtar} hazir={hazir} simdiki={simdiki} uygula={uygula} hazirSec={(g) => { uygula({ sayfa: g.deger, sutunSuzgeci: BOS }); }} />
      <Tablo
        {...tablo}
        sutunlar={sutunlar}
        satirlar={suzulen}
        {...(suzgecBosaltti ? {
          bosMesaj: 'Sütun süzgecine uyan kayıt yok.',
          bosEylem: <Dugme simge="x" onClick={() => { sutunSuzgeciYaz(BOS); }}>Süzgeci temizle</Dugme>,
        } : {})}
        kip={kip}
        izgara={{
          anahtar,
          butunListe,
          ...(gizle ? { gizle } : {}),
          ...(!sayfali ? { suzgec: { degerler: sutunSuzgeci, degistir: (a: string, v: string) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: v })); } } } : {}),
        }}
        arac={{
          ...arac,
          ...(gizle || arac?.gorunum ? {} : { gorunum: { anahtar } }),
          ...(csvYok ? {} : { csv: arac?.csv ?? { ad: anahtar.replace(/[^a-z0-9-]+/giu, '-') } }),
        }}
      />
    </div>
  );
}

function Sekmeler({ hazir, hazirSec, ...serit }: {
  etiket: string; tablo: string; hazir: readonly HazirGorunum[]; simdiki: () => unknown; uygula: (d: unknown) => void; hazirSec: (g: HazirGorunum) => void;
}) {
  const kullaniciNo = useOturum().data?.id ?? null;
  // Seçili kayıtlı görünüm; yoksa hangi hazır görünümün etkin olduğunu ekran söyler.
  const [secili, seciliYaz] = useState<string | null>(null);
  return (
    <GorunumSeridi {...serit} kullaniciNo={kullaniciNo} hazirAdlar={hazir.map((g) => g.ad)} secili={secili} seciliYaz={seciliYaz}>
      {hazir.map((g) => (
        <button key={g.ad} type="button" className="tc-gorunum" aria-pressed={secili === null && g.etkin} onClick={() => { seciliYaz(null); hazirSec(g); }}>
          {g.ad}{g.sayi != null && <span className="tc-stok-gorunum-sayi">{g.sayi}</span>}
        </button>
      ))}
    </GorunumSeridi>
  );
}
