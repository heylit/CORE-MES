import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { FirmaListesiCevabi, FirmaSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet, Secim, Simge, Tablo, kayitIziSutunu, useGenisEkran, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FirmaAyrinti } from './FirmaAyrinti.tsx';
import { FirmaFormu } from './FirmaFormu.tsx';
import { useFirmaEkSutunlari } from './firma-yuvasi.ts';
import { LogoAramaPenceresi, LogoBaglaPenceresi } from './LogoBaglaPenceresi.tsx';
import type { LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { TUR_ETIKETI, menuSuzgeci } from './gorunum.ts';
import { CrmRozeti, crmSorulur, useLogoCrm } from './logo-crm.tsx';
import { useYazabilir } from './yazma.ts';
import { TUR_KISA, TUR_SIRASI, anahtar, kategoriAdi, useSiniflandirmaSecenekleri } from './siniflandirma.ts';
import './musteri-tedarikci.css';

const DURUM_SECENEKLERI = [
  { deger: 'true', baslik: 'Aktif' },
  { deger: 'false', baslik: 'Pasif' },
] as const;

const SIRALAMA_ALANLARI = ['kod', 'ad', 'il', 'adres'] as const;

// Logo bağı: firma Logo kaydına bağlıysa (kayıt no var) cari koduyla "Bağlı"; değilse yazabilene satırda "Logo'ya bağla" (3065).
// Ayrıntıdaki düğmeyle aynı pencere açılır; bağlama davranışı değişmez. Düğme satırı seçmez.
// 3359 a: bağlı müşteride yanında CRM satış müşterisi durumu.
function logoSutunu(bagla: ((f: FirmaSatiri) => void) | null, crm: ReturnType<typeof useLogoCrm>): Sutun<FirmaSatiri> {
  return {
    anahtar: 'logo',
    baslik: 'Logo',
    csv: (f) => (f.logoKayitNo === null ? null : f.logoCariKodu),
    hucre: (f) => {
      if (f.logoKayitNo !== null) {
        return (
          <span className="tc-mt-logo-bag">
            <Rozet ton="tamam">Bağlı</Rozet>
            {f.logoCariKodu && <span className="mono">{f.logoCariKodu}</span>}
            {crmSorulur(f) && <CrmRozeti bilgi={crm.durum(f.id)} />}
          </span>
        );
      }
      if (bagla === null) return <span className="tc-mt-yok">Bağlı değil</span>;
      return (
        <Dugme simge="search" aria-label={`${f.ad} firmasını Logo'ya bağla`} onClick={(o) => { o.stopPropagation(); bagla(f); }}>
          Logo&apos;ya bağla
        </Dugme>
      );
    },
  };
}

const SUTUNLAR: Sutun<FirmaSatiri>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, sirala: true, hucre: (f) => f.kod },
  {
    anahtar: 'ad',
    baslik: 'Ad',
    sirala: true,
    hucre: (f) => (
      <span className="tc-mt-ad">
        <strong>{f.ad}</strong>
        {!f.aktif && <Rozet ton="pasif">Pasif</Rozet>}
      </span>
    ),
  },
  { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, hucre: (f) => TUR_ETIKETI[f.tur] },
  { anahtar: 'fason', baslik: 'Fason', hucre: (f) => (f.fason ? <Rozet ton="uyari">Fason</Rozet> : <span className="tc-mt-yok">Hayır</span>) },
  {
    // 4466: ilk iki kategori ve kalan sayısı; tamamı firma kartında.
    anahtar: 'kategori',
    baslik: 'Ne yapar, ne satar',
    // Dar kartta uzun başlık değeri harf harf ezmesin: değer başlığın altında.
    kartTamSatir: true,
    hucre: (f) => {
      const o = f.kategoriOzeti;
      if (o === undefined || o.toplam === 0) return <span className="tc-mt-yok">yok</span>;
      return (
        <span className="tc-mt-rozetler">
          {o.ilkler.map((k) => <Rozet key={anahtar(k.tur, k.kod)} gorunum="cizgi" ton={k.ad === null ? 'pasif' : k.tur === 'hizmet' ? 'uyari' : 'bilgi'}>{kategoriAdi(k)}</Rozet>)}
          {o.toplam > o.ilkler.length && <span className="tc-mt-yok">{`+${String(o.toplam - o.ilkler.length)}`}</span>}
        </span>
      );
    },
  },
  { anahtar: 'il', baslik: 'İl', sirala: true, hucre: (f) => f.il },
  { anahtar: 'adres', baslik: 'Adres sayısı', sirala: true, hizala: 'sag', hucre: (f) => String(f.adresSayisi) },
  {
    anahtar: 'konum',
    baslik: 'Koordinat',
    hucre: (f) => (f.koordinatli
      ? <span className="tc-mt-konum" title="Koordinatı var"><Simge ad="target" boyut="k" /><span className="tc-mt-gizli">Koordinatı var</span></span>
      : null),
  },
];

// Ana liste ve üç menü maddesi (müşteriler, tedarikçiler, fason) aynı ekrandır; madde yolu sunucuya giden sabit süzgeci verir.
export function Firmalar() {
  const yol = useLocation().pathname;
  const menu = menuSuzgeci(yol);
  const yazabilir = useYazabilir();
  const liste = useListeDurumu({
    suzgecler: { ara: '', aktif: true as boolean | '', kategori: '', sektor: '' },
    suzgecTurleri: { aktif: 'mantik' },
    siralamaAlanlari: SIRALAMA_ALANLARI,
    adres: true,
  });
  const [arama, aramaYaz] = useState(liste.suzgecler.ara);
  const [secili, seciliYaz] = useState<number | null>(null);
  const [yeniAcilan, yeniAcilanYaz] = useState<number | null>(null);
  const [yeni, yeniYaz] = useState(false);
  const [baglanan, baglananYaz] = useState<number | null>(null);
  const [logoArama, logoAramaYaz] = useState<string | null>(null);
  const [logodan, logodanYaz] = useState<LogoCariSatiri | null>(null);

  useEffect(() => {
    const sayac = setTimeout(() => { if (arama !== liste.suzgecler.ara) liste.suzgecDegistir({ ara: arama }); }, 300);
    return () => clearTimeout(sayac);
  }, [arama]);
  useEffect(() => { seciliYaz(null); baglananYaz(null); }, [yol]);

  // Ctrl K buraya `yeni=1` (komut: form açılır) ya da `firma=<id>` (kayıt sonucu: kart açılır) ile gelir. İstek bir kez
  // karşılanır ve adresten düşer: geri ya da yenileme formu yeniden açmaz. Yetki oturum gelince bilinir; o zamana kadar beklenir.
  const [adres, adresYaz] = useSearchParams();
  const genis = useGenisEkran();
  const oturumHazir = useOturum().data !== undefined;
  useEffect(() => {
    const yeniIstegi = adres.get('yeni') === '1';
    const firma = Number(adres.get('firma'));
    const firmaIstegi = Number.isSafeInteger(firma) && firma > 0;
    if (!adres.has('yeni') && !adres.has('firma')) return;
    if (yeniIstegi && !oturumHazir) return;
    if (yeniIstegi && yazabilir) yeniYaz(true);
    if (firmaIstegi) seciliYaz(firma);
    const kalan = new URLSearchParams(adres);
    kalan.delete('yeni');
    kalan.delete('firma');
    adresYaz(kalan, { replace: true });
  }, [adres, oturumHazir, yazabilir]);

  const sorgu = { ...liste.sorgu, ...(menu.tur ? { tur: menu.tur } : {}), ...(menu.fason ? { fason: true } : {}) };
  const firmalar = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<FirmaListesiCevabi>(`/musteri-tedarikci/firmalar${sorguMetni(sorgu)}`),
  });
  useEffect(() => { if (firmalar.data) liste.sayfaEsitle(firmalar.data.sayfa, liste.sorgu.sayfa); }, [firmalar.data]);

  const crmIdleri = (firmalar.data?.satirlar ?? []).filter((f) => f.logoKayitNo !== null && crmSorulur(f)).map((f) => f.id);
  const crm = useLogoCrm(crmIdleri);
  // Telefonda kart bütün alanları göstermeyi sürdürür; öteki ekranda tablo karta dönmez, yana kayar.
  const logo = logoSutunu(yazabilir ? (f) => baglananYaz(f.id) : null, crm);
  // 4524 D0: başka modülün tedarikçi sütunları (firma-yuvasi.ts) yalnız müşteri olmayan satırları alır; Müşteriler listesinde çizilmez.
  const islemler = useOturum().data?.islemler ?? [];
  const tedarikciSatirlari = (firmalar.data?.satirlar ?? []).filter((f) => f.tur !== 'musteri');
  const ekSutunlar = useFirmaEkSutunlari(menu.tur === 'musteri' ? [] : tedarikciSatirlari, islemler);
  // Tedarikçi sütunları gelince liste 1280'de tabloda kalsın (4524 D1 Arayüz B): adres sayısı ve koordinat firma kartında durur, listeden düşer;
  // Tedarikçiler görünümünde tür de düşer (hepsi tedarikçi).
  const ekVar = ekSutunlar.length > 0 && menu.tur !== 'musteri';
  const dusen = new Set(ekVar ? ['adres', 'konum', ...(menu.tur === 'tedarikci' ? ['tur'] : [])] : []);
  const tabanSutunlar = SUTUNLAR.filter((s) => !dusen.has(s.anahtar));
  const sutunlar = [...tabanSutunlar.slice(0, 4), logo, ...tabanSutunlar.slice(4), ...(menu.tur === 'musteri' ? [] : ekSutunlar), kayitIziSutunu((f: FirmaSatiri) => f.iz)];
  // Pasif kategori ve sektör süzgeçte sunulmaz; adresten gelen seçili değer listede kalır (seçim kaybolmasın).
  const secenek = useSiniflandirmaSecenekleri();
  const kategoriSecenekleri = TUR_SIRASI.flatMap((t) => (secenek.data?.kategoriler ?? [])
    .filter((d) => d.tur === t && (d.aktif || anahtar(d.tur, d.kod) === liste.suzgecler.kategori))
    .map((d) => ({ deger: anahtar(d.tur, d.kod), baslik: `${TUR_KISA[d.tur]} › ${d.ad}` })));
  const sektorSecenekleri = (secenek.data?.sektorler ?? []).filter((x) => x.aktif || x.kod === liste.suzgecler.sektor).map((x) => ({ deger: x.kod, baslik: x.ad }));

  return (
    <section className="tc-mt">
      <Kart
        baslik={menu.baslik}
        sag={(
          <span className="tc-mt-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => yeniYaz(true)}>Yeni firma</Dugme>}
            <Dugme simge="rotate" aria-label="Yenile" onClick={() => { void firmalar.refetch(); }} yukleniyor={firmalar.isFetching} />
          </span>
        )}
      >
        <div className="tc-mt-arac tc-mt-arac-snf">
          <Girdi
            etiket="Ara"
            type="search"
            placeholder="Kod, ad ya da vergi no"
            value={arama}
            onChange={(o) => aramaYaz(o.target.value)}
            autoComplete="off"
          />
          {yazabilir && (
            <span className="tc-mt-logo-dugme">
              <Dugme simge="search" onClick={() => logoAramaYaz(arama)}>Logo'da ara</Dugme>
            </span>
          )}
          <Secim
            etiket="Durum"
            bosSecenek="Tümü"
            secenekler={DURUM_SECENEKLERI}
            value={liste.suzgecler.aktif === '' ? '' : String(liste.suzgecler.aktif)}
            onChange={(o) => liste.suzgecDegistir({ aktif: o.target.value === '' ? '' : o.target.value === 'true' })}
          />
          <Secim etiket="Kategori" bosSecenek="Tümü" secenekler={kategoriSecenekleri} value={liste.suzgecler.kategori}
            onChange={(o) => liste.suzgecDegistir({ kategori: o.target.value })} />
          <Secim etiket="Sektör" bosSecenek="Tümü" secenekler={sektorSecenekleri} value={liste.suzgecler.sektor}
            onChange={(o) => liste.suzgecDegistir({ sektor: o.target.value })} />
        </div>
        {firmalar.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(firmalar.error, 'Firmalar alınamadı')} yenile={() => { void firmalar.refetch(); }} />
        ) : (
          <div className={ekVar ? 'tc-mt-ek-sutunlu' : undefined}>
            <Tablo
              etiket="Firmalar"
              sutunlar={sutunlar}
              satirlar={firmalar.data?.satirlar ?? []}
              satirAnahtari={(f) => f.id}
              satirSec={(f) => seciliYaz(f.id)}
              {...(genis ? { kip: 'kayit' as const } : {})}
              arac={{ gorunum: { anahtar: 'musteri-tedarikci-firmalar' } }}
              mesgul={firmalar.isPending}
              bosMesaj={firmalar.isPending ? 'Yükleniyor' : 'Bu süzgece uyan firma yok.'}
              siralama={liste.siralama}
              siralamaDegistir={liste.siralamaDegistir}
              {...(firmalar.data
                ? { sayfalama: { sayfa: firmalar.data.sayfa, sayfaBoyu: firmalar.data.sayfaBoyu, toplam: firmalar.data.toplam, degistir: liste.sayfaDegistir } }
                : {})}
            />
          </div>
        )}
      </Kart>
      {secili !== null && <FirmaAyrinti key={secili} id={secili} yeniAcildi={secili === yeniAcilan} kapat={() => { yeniAcilanYaz(null); seciliYaz(null); }} />}
      {yazabilir && baglanan !== null && <LogoBaglaPenceresi id={baglanan} kapat={() => baglananYaz(null)} />}
      {yazabilir && logoArama !== null && (
        <LogoAramaPenceresi
          metin={logoArama}
          kapat={() => logoAramaYaz(null)}
          formaAl={(c) => { logoAramaYaz(null); logodanYaz(c); yeniYaz(true); }}
          baglandi={(f) => { logoAramaYaz(null); seciliYaz(f.id); }}
        />
      )}
      {yazabilir && yeni && (
        <FirmaFormu
          firma={null}
          {...(logodan ? { logodan } : {})}
          varsayilanTur={menu.tur ?? (menu.fason ? 'tedarikci' : 'musteri')}
          varsayilanFason={menu.fason === true}
          kapat={() => { yeniYaz(false); logodanYaz(null); }}
          kaydedildi={(f) => { yeniYaz(false); logodanYaz(null); yeniAcilanYaz(f.id); seciliYaz(f.id); }}
          varOlan={{ etiket: 'Kartı aç', yap: (f) => { yeniYaz(false); logodanYaz(null); seciliYaz(f.id); } }}
        />
      )}
    </section>
  );
}
