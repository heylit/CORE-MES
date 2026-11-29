import { useMemo, useState, type FormEvent } from 'react';
import { csvHucresi, Dugme, Simge, sutunSuzgeciUygula, Tablo } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { duzenCoz, useKayitliGorunumler, useTabloDuzeni } from '../../ortak/veri/tablo-tercihi.ts';
import '../../ortak/arayuz/gorunum-sekmeleri.css';

// 3911 b: Stok Merkezi listeleri Malzeme Kataloğu'nun veri ızgarasıyla (3881) çizilir: her genişlikte tablo, sütun başı
// menüsü, genişlik ve sıra, üstte kayıtlı görünümler, araç çubuğunda Süzgeç satırı, Sütunlar ve CSV. Hazır görünümler
// ekranın kendi süzgecini kurar (istemcide ya da sunucuda); kayıtlı görünüm ayrıca sütun süzgecini ve düzeni saklar.

type TabloOzellikleri<S> = Parameters<typeof Tablo<S>>[0];

// Hazır görünüm ekranın süzgecidir: hangisinin etkin olduğunu ekran söyler (adresten gelen süzgeç de doğru vurgulanır),
// sayısı varsa yanında yazar. Ortak GorunumSekmeleri seçimi kendi tutar ve sayı göstermez; bu yüzden burada aynı sınıflarla çizilir.
export interface HazirGorunum { ad: string; deger: unknown; etkin: boolean; sayi?: number | null }
export interface StokGorunumleri {
  hazir: readonly HazirGorunum[];
  simdiki: () => unknown;
  uygula: (deger: unknown) => void;
}
const KAYIT_SINIRI = 12;

type Ozellikler<S> = Omit<TabloOzellikleri<S>, 'kip' | 'izgara'> & {
  // Düzenin ve kayıtlı görünümlerin saklandığı tablo adı (ekranlar arasında tekil, `stok:` önekli).
  anahtar: string;
  gorunumler?: StokGorunumleri;
  // Sunucuda sayfalanan listede sütun süzgeci yalnız görünen sayfayı süzerdi; bu listelerde süzgeç satırı yoktur.
  sayfali?: boolean;
  // Ekranın kendi sütun seçicisi varsa başlık menüsündeki "Gizle" onu kullanır; yoksa tablonun Görünüm menüsü.
  gizle?: (sutun: string) => void;
  // Ekran CSV'yi kendisi indiriyorsa (sunucudan bütün liste) araç çubuğunda ikinci CSV düğmesi çıkmaz.
  csvYok?: boolean;
};

type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS: SutunSuzgeci = {};
const TUMU: readonly HazirGorunum[] = [{ ad: 'Tümü', deger: null, etkin: true }];

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is SutunSuzgeci => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');

export function StokIzgarasi<S>({ anahtar, gorunumler, sayfali = false, gizle, csvYok = false, arac, sutunlar, satirlar, ...tablo }: Ozellikler<S>) {
  const [duzen, duzenYaz] = useTabloDuzeni(anahtar);
  const [suzgecAcik, suzgecAcikYaz] = useState(false);
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS);
  const suzulen = useMemo(
    () => (sayfali ? satirlar : sutunSuzgeciUygula(sutunlar.filter((s) => !s.suzgecsiz), satirlar, sutunSuzgeci, (s, r) => String(csvHucresi(s, r) ?? ''))),
    [sayfali, satirlar, sutunlar, sutunSuzgeci],
  );
  const suzgecSatiri = (acik: boolean) => { suzgecAcikYaz(acik); if (!acik) sutunSuzgeciYaz(BOS); };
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
      if (dolu) suzgecAcikYaz(true);
    }
    // Hazır görünüm düzene dokunmaz; kayıtlı görünüm kendi düzenini geri kurar.
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  const suzgecDugmesi = !sayfali && (
    <Dugme simge="search" title="Süzgeç satırı" aria-label="Süzgeç satırı" aria-pressed={suzgecAcik} onClick={() => { suzgecSatiri(!suzgecAcik); }}>
      <span className="tc-stok-dar-gizli">Süzgeç satırı</span>
    </Dugme>
  );
  return (
    <div className="tc-stok-izgara">
      <Sekmeler etiket={`${tablo.etiket} görünümleri`} tablo={anahtar} hazir={hazir} simdiki={simdiki} uygula={uygula} hazirSec={(g) => { uygula({ sayfa: g.deger, sutunSuzgeci: BOS }); }} />
      <Tablo
        {...tablo}
        sutunlar={sutunlar}
        satirlar={suzulen}
        {...(suzgecBosaltti ? {
          bosMesaj: 'Süzgeç satırına uyan kayıt yok.',
          bosEylem: <Dugme simge="x" onClick={() => { sutunSuzgeciYaz(BOS); }}>Süzgeci temizle</Dugme>,
        } : {})}
        kip="kaydir"
        izgara={{
          anahtar,
          ...(gizle ? { gizle } : {}),
          ...(suzgecAcik && !sayfali ? { suzgec: { degerler: sutunSuzgeci, degistir: (a: string, v: string) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: v })); } } } : {}),
        }}
        arac={{
          ...arac,
          ...(gizle || arac?.gorunum ? {} : { gorunum: { anahtar } }),
          ...(csvYok ? {} : { csv: arac?.csv ?? { ad: anahtar.replace(/[^a-z0-9-]+/giu, '-') } }),
          sag: <>{arac?.sag}{suzgecDugmesi}</>,
        }}
      />
    </div>
  );
}

function Sekmeler({ etiket, tablo, hazir, simdiki, uygula, hazirSec }: {
  etiket: string; tablo: string; hazir: readonly HazirGorunum[]; simdiki: () => unknown; uygula: (d: unknown) => void; hazirSec: (g: HazirGorunum) => void;
}) {
  // Kayıtlar oturumdaki kullanıcıya göredir; oturum bilinmiyorsa yalnız hazır görünümler çıkar, kaydetme yoktur.
  const kullaniciNo = useOturum().data?.id ?? null;
  const [kayitli, kayitliYaz] = useKayitliGorunumler(tablo, kullaniciNo);
  const [secili, seciliYaz] = useState<string | null>(null);
  const [yeniAd, yeniAdYaz] = useState<string | null>(null);
  const hazirAdlar = new Set(hazir.map((g) => g.ad));
  const kullanici = kayitli.filter((g) => !hazirAdlar.has(g.ad));
  const adHatali = yeniAd !== null && hazirAdlar.has(yeniAd.trim());
  const kaydet = (o: FormEvent) => {
    o.preventDefault();
    const ad = (yeniAd ?? '').trim();
    if (!ad || hazirAdlar.has(ad)) return;
    kayitliYaz([...kullanici.filter((g) => g.ad !== ad), { ad, deger: simdiki() }].slice(-KAYIT_SINIRI));
    seciliYaz(ad);
    yeniAdYaz(null);
  };
  return (
    <div className="tc-gorunumler" role="group" aria-label={etiket}>
      <div className="tc-gorunumler-liste">
        {hazir.map((g) => (
          <button key={`h:${g.ad}`} type="button" className="tc-gorunum" aria-pressed={secili === null && g.etkin} onClick={() => { seciliYaz(null); hazirSec(g); }}>
            {g.ad}{g.sayi != null && <span className="tc-stok-gorunum-sayi">{g.sayi}</span>}
          </button>
        ))}
        {kullanici.map((g) => (
          <span key={`k:${g.ad}`} className="tc-gorunum-kayitli">
            <button type="button" className="tc-gorunum" aria-pressed={secili === g.ad} onClick={() => { seciliYaz(g.ad); uygula(g.deger); }}>{g.ad}</button>
            <button
              type="button" className="tc-gorunum-sil" aria-label={`Görünümü sil: ${g.ad}`} title="Görünümü sil"
              onClick={() => { kayitliYaz(kullanici.filter((k) => k.ad !== g.ad)); if (secili === g.ad) seciliYaz(null); }}
            >
              <Simge ad="x" boyut="k" />
            </button>
          </span>
        ))}
        {yeniAd === null && kullaniciNo !== null && (
          <button type="button" className="tc-gorunum tc-gorunum-ekle" onClick={() => { yeniAdYaz(''); }}>
            <Simge ad="plus" boyut="k" /> Görünümü kaydet
          </button>
        )}
      </div>
      {yeniAd !== null && (
        <form className="tc-gorunum-form" onSubmit={kaydet}>
          <input
            className="tc-alan-kutu" aria-label="Görünüm adı" placeholder="Görünüm adı" maxLength={40} autoFocus value={yeniAd}
            aria-invalid={adHatali || undefined} onChange={(o) => { yeniAdYaz(o.target.value); }}
            onKeyDown={(o) => { if (o.key === 'Escape') { o.stopPropagation(); yeniAdYaz(null); } }}
          />
          <Dugme type="submit" tur="birincil" disabled={!yeniAd.trim() || adHatali}>Kaydet</Dugme>
          <Dugme type="button" onClick={() => { yeniAdYaz(null); }}>Vazgeç</Dugme>
          {adHatali && <span className="tc-gorunum-uyari" role="status">Bu ad hazır görünümde var.</span>}
        </form>
      )}
    </div>
  );
}
