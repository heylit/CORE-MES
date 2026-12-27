import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bant, csvHucresi, Dugme, Tablo, useBildirim, useHucreDuzeni, useIzgaraListesi, useTelefon,
  type DuzenSutunu, type KisaTarif, type Sutun, type TabloAraci, type TabloGrubu, type TabloGrupSecenegi,
} from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';

// `sayi` null: sayılan veri okunamadı; çip gizlenmez, sıfır da yazmaz.
export interface TabloCipi<S> { deger: string; baslik: string; uyar: (s: S) => boolean; sayi: number | null }
export interface HucredeYazma<S> {
  sutunlar: readonly DuzenSutunu[];
  oku: (s: S, sutun: string) => string;
  // `gorulen`: hücre açılırken okunan değer. Hücre açıkken kaydı başkası değiştirdiyse yazma bununla anlaşılır.
  yaz: (s: S, sutun: string, deger: string, gorulen: string | undefined) => void;
  etiket: (s: S) => string;
  kapali: (s: S, sutun: string) => boolean;
  hata: (s: S, sutun: string) => string | undefined;
  // Hücrenin kendi yazısının yanında kalması gereken işaret (süresi doldu gibi) ya da kapalı hücrenin nedeni; düzenlerken de görünür.
  ek?: (s: S, sutun: string) => ReactNode;
}
export interface TabloIletisi { anahtar: string; metin: string; kapat: () => void }

// Seçili süzgeç adreste durur: Geri, yenileme ve paylaşılan bağlantı onu geri getirir.
export function useAdresSuzgeci(): [string, (deger: string) => void] {
  const [adres, adresYaz] = useSearchParams();
  return [adres.get('suzgec') ?? '', (d) => { adresYaz((p) => { if (d === '') p.delete('suzgec'); else p.set('suzgec', d); return p; }, { replace: true }); }];
}

// Bölümün iç sekmesi de adrestedir. Arama ve süzgeç sekmenindir; sekme değişince kalkar.
export function useAdresSekmesi<A extends string>(sekmeler: readonly [A, ...A[]]): [A, (sekme: A) => void] {
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('sekme');
  return [sekmeler.find((x) => x === istenen) ?? sekmeler[0], (s) => { adresYaz(s === sekmeler[0] ? {} : { sekme: s }, { replace: true }); }];
}

const HUCRE_YOK: readonly DuzenSutunu[] = [];
const EKRAN_GRUBU = 'ekran';
const YOK: ReadonlySet<string> = new Set();
const cevir = (kume: ReadonlySet<string>, k: string, icinde: boolean): Set<string> => { const y = new Set(kume); if (icinde) y.add(k); else y.delete(k); return y; };

// Açılan alt satırlar. Arama alt satıra uyduysa üst satır açık gelir ki kişi aradığını görsün; arama değişince elle açılıp kapananlar döner.
function useAcikSatirlar(ara: string, eslesen: ReadonlySet<string>) {
  const [elle, elleYaz] = useState<ReadonlySet<string>>(YOK);
  const [kapatilan, kapatilanYaz] = useState<{ ara: string; kume: ReadonlySet<string> }>({ ara: '', kume: YOK });
  const kapali = kapatilan.ara === ara ? kapatilan.kume : YOK;
  const acik = useMemo(() => new Set([...elle, ...[...eslesen].filter((k) => !kapali.has(k))]), [elle, eslesen, kapali]);
  return {
    acik,
    degistir: (k: string) => {
      const ac = !acik.has(k);
      elleYaz((o) => cevir(o, k, ac && !eslesen.has(k)));
      if (eslesen.has(k)) kapatilanYaz({ ara, kume: cevir(kapali, k, !ac) });
    },
  };
}

// Modülün bölümleri bu tek kalıptan çizilir: arama, süzgeç çipleri, "Düzenle", yeni kayıt ve tablo seçenekleri her sayfada aynı yerdedir.
// Tablo okuma kipinde açılır, satıra basınca kaydın penceresi gelir; "Düzenle" hücreleri açar, "Bitti" kapatır.
export function ModulTablosu<S>({
  ad, anahtar, satirlar, sutunlar, satirAnahtari, yerTutucu, cipler, cip, cipDegistir, tutulan, tutulaniBirak, grup, gruplar = [], varsayilanGrup,
  eylemler = [], secilmez, yeni, duzenle, secenekler, kisa, ayrinti, altSatirlar, altMetni, satirSec, hedef, baslikIpuclari, bosMesaj, iletiler = [], sol, sabitSira = false, yukleniyor = false,
}: {
  ad: string; anahtar: string; satirlar: readonly S[]; sutunlar: readonly Sutun<S>[]; satirAnahtari: (s: S) => string; yerTutucu: string;
  // İlk çip varsayılandır ve hep görünür; ötekiler sayısı sıfırken gizlenir, seçiliyken sıfıra düşen kaldırılabilsin diye kalır.
  cipler: readonly [TabloCipi<S>, ...TabloCipi<S>[]]; cip: string; cipDegistir: (deger: string) => void;
  // Toplu işlemden sonra süzgece artık uymayan satırlar: kişi ne yaptığını görsün diye süzgeç değişene kadar yerinde durur.
  tutulan?: ReadonlySet<string>; tutulaniBirak?: () => void;
  grup?: TabloGrubu<S> | undefined; gruplar?: readonly TabloGrupSecenegi<S>[]; varsayilanGrup?: string;
  eylemler?: readonly TopluEylem<S>[]; secilmez?: (s: S) => string | null;
  // Ekrandaki satırları alır: yeni kayıt, durulan iş merkezi ya da istasyonla açılabilsin.
  yeni?: { metin: string; ac: (gorunen: readonly S[]) => void } | undefined;
  duzenle?: HucredeYazma<S> | undefined; secenekler?: ((gorunen: readonly S[]) => NonNullable<TabloAraci<S>['secenekler']>) | undefined;
  kisa?: KisaTarif<S>; ayrinti?: (s: S) => ReactNode; altSatirlar?: (s: S) => readonly S[] | null; satirSec?: ((s: S) => void) | undefined;
  // Aramada alt satırın metni; uyan alt satır işaretlenir ve üstü açık gelir.
  altMetni?: (s: S) => string;
  // Adresle gelinen satırın anahtarı: işaretlenir ve bir kez görünüme kaydırılır.
  hedef?: string | undefined;
  // Sütun başlığının ipucu; ortak tablonun başlığı yalnız adını taşır.
  baslikIpuclari?: ReadonlyMap<string, string>;
  bosMesaj?: string;
  // Hücresinin ya da penceresinin dışında kalan ret iletileri tablonun üstünde yazar; hiçbir ret sessiz kalmaz.
  iletiler?: readonly TabloIletisi[];
  // Tablonun ne gösterdiğini belirleyen seçim (kapsam gibi); satırları süzmez, başka veri getirir.
  sol?: ReactNode;
  // Satırların sırası bilgidir; başlıktan sıralama çıkmaz.
  sabitSira?: boolean; yukleniyor?: boolean;
}) {
  const [ara, araYaz] = useAdresAramasi();
  const { bildir } = useBildirim();
  const telefon = useTelefon();
  const [yazma, yazmaYaz] = useState(false);
  const [topluSecim, topluSecimYaz] = useState(false);
  const kap = useRef<HTMLDivElement>(null);
  const secili = cipler.find((c) => c.deger === cip) ?? cipler[0];
  const { uyar } = secili;
  const suzulen = useMemo(() => satirlar.filter((s) => uyar(s) || tutulan?.has(satirAnahtari(s))), [satirlar, uyar, tutulan, satirAnahtari]);
  const l = useIzgaraListesi({
    anahtar, sutunlar, satirlar: suzulen, degerListesi: true, arama: { deger: ara, degistir: araYaz, etiket: `${ad} içinde ara`, yerTutucu },
  });
  // Düzenlerken satırların yeri dondurulur: yazılan değer satırı süzgeçten, sıradan ya da grubundan çıkarsa bile kişi yazdığını görür ve
  // odak hücrede kalır. "Bitti", süzgeç, arama ya da sıralama yeni düzeni kurar; arada eklenen satır sona gelir.
  const [donuk, donukYaz] = useState<{ duzen: string; sira: ReadonlyMap<string, number>; yollar: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> } | null>(null);
  const duzen = JSON.stringify([secili.deger, ara, l.siralama, l.izgara.suzgec?.degerler, l.izgara.suzgec?.secim, grup === undefined]);
  const gruplamalar = grup ? [{ ...grup, anahtar: EKRAN_GRUBU }, ...gruplar] : gruplar;
  if (yazma && donuk?.duzen !== duzen) {
    donukYaz({ duzen, sira: new Map(l.satirlar.map((s, i) => [satirAnahtari(s), i])), yollar: new Map(gruplamalar.map((g) => [g.anahtar, new Map(l.satirlar.map((s) => [satirAnahtari(s), g.yol(s)]))])) });
  }
  if (!yazma && donuk !== null) donukYaz(null);
  const gorunen = useMemo(() => {
    if (donuk === null) return l.satirlar;
    const sira = (s: S) => donuk.sira.get(satirAnahtari(s)) ?? Number.MAX_SAFE_INTEGER;
    return [...satirlar.filter((s) => donuk.sira.has(satirAnahtari(s))).sort((a, b) => sira(a) - sira(b)), ...l.satirlar.filter((s) => !donuk.sira.has(satirAnahtari(s)))];
  }, [donuk, l.satirlar, satirlar, satirAnahtari]);
  const yeriDonuk = <G extends { yol: (s: S) => readonly string[] }>(g: G, ad_: string): G => {
    const yollar = donuk?.yollar.get(ad_);
    return yollar ? { ...g, yol: (s: S) => yollar.get(satirAnahtari(s)) ?? g.yol(s) } : g;
  };
  const cizilenGrup = grup && yeriDonuk(grup, EKRAN_GRUBU);

  const aranan = sadelestir(ara);
  const altUyar = (s: S) => aranan !== '' && altMetni !== undefined && sadelestir(altMetni(s)).includes(aranan);
  const eslesen = new Set(aranan === '' || !altSatirlar ? [] : gorunen.filter((s) => (altSatirlar(s) ?? []).some(altUyar)).map(satirAnahtari));
  const acikSatir = useAcikSatirlar(aranan, eslesen);
  // Klavye sırası ekrandaki sıradır: alt satır üst satırının hemen ardından gelir.
  const gezilen = useMemo(() => (altSatirlar ? gorunen.flatMap((s) => [s, ...(altSatirlar(s) ?? [])]) : gorunen), [gorunen, altSatirlar]);
  // Açık hücre, açılırken görülen değerle karşılaştırılır: liste arada yenilenirse hiçbir şey yazmadan geçen kişi eski değeri geri yazmasın.
  const [gorulen, gorulenYaz] = useState<{ anahtar: string; sutun: string; deger: string } | null>(null);
  const oku = (s: S, sutun: string) => (gorulen !== null && gorulen.sutun === sutun && gorulen.anahtar === satirAnahtari(s) ? gorulen.deger : duzenle?.oku(s, sutun) ?? '');
  const h = useHucreDuzeni<S>({
    satirlar: gezilen, sutunlar: duzenle?.sutunlar ?? HUCRE_YOK, satirAnahtari, yazabilir: yazma,
    oku, etiket: duzenle?.etiket ?? (() => ''), kapali: duzenle?.kapali ?? (() => true),
    yaz: (a, sutun, deger) => { const s = gezilen.find((x) => satirAnahtari(x) === a); if (s !== undefined) duzenle?.yaz(s, sutun, deger, gorulen?.anahtar === a && gorulen.sutun === sutun ? gorulen.deger : undefined); },
  });
  if (h.acik?.anahtar !== gorulen?.anahtar || h.acik?.sutun !== gorulen?.sutun) {
    const s = h.acik === null ? undefined : gezilen.find((x) => satirAnahtari(x) === h.acik?.anahtar);
    gorulenYaz(h.acik === null ? null : { ...h.acik, deger: s === undefined ? '' : duzenle?.oku(s, h.acik.sutun) ?? '' });
  }
  // Telefon kartı işaretsiz tabloda yalnız ilk üç sütunu çizer; düzenlerken yazılan her alan kartta durur, yoksa o alana ulaşılamaz.
  const cizilen = !yazma || !duzenle ? sutunlar : sutunlar.map((s, sira): Sutun<S> => {
    const d = duzenle.sutunlar.find((x) => x.anahtar === s.anahtar);
    if (d === undefined) return sira < 3 ? { ...s, kartta: s.kartta ?? true } : s;
    const { kes: _kes, kirilmaz: _kirilmaz, ...kalan } = s;
    return { ...kalan, kartta: true, csv: s.csv ?? ((x) => csvHucresi(s, x)), hucre: (x) => {
      const icerik = duzenle.kapali(x, s.anahtar) ? s.hucre(x) : h.hucre(x, d, { hata: duzenle.hata(x, s.anahtar) });
      const ek = duzenle.ek?.(x, s.anahtar) ?? null;
      return ek === null ? icerik : <span className="tc-ist-ekli">{icerik}{ek}</span>;
    } };
  });
  const yazmaDegistir = () => { h.kapat(); tutulaniBirak?.(); yazmaYaz(!yazma); };
  const cipSec = (deger: string) => { h.kapat(); tutulaniBirak?.(); cipDegistir(deger); };

  // Telefonda çipler tek satırda yana kayar; seçili olan ekran dışında kalırsa liste sebepsiz eksik görünür. Sayfa kaymasın diye
  // yalnız şerit kaydırılır.
  useEffect(() => {
    const serit = kap.current?.querySelector<HTMLElement>('.tc-tablo-cipler');
    const basili = serit?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!serit || !basili) return;
    const s = serit.getBoundingClientRect();
    const b = basili.getBoundingClientRect();
    if (b.left < s.left || b.right > s.right) serit.scrollLeft += b.left - s.left - (s.width - b.width) / 2;
  }, [secili.deger, telefon]);
  useEffect(() => {
    if (hedef === undefined) return;
    const tr = [...(kap.current?.querySelectorAll<HTMLElement>('tr[data-satir]') ?? [])].find((x) => x.dataset['satir'] === hedef);
    tr?.scrollIntoView?.({ block: 'center' });
  }, [hedef]);

  useEffect(() => {
    if (baslikIpuclari === undefined) return;
    for (const th of kap.current?.querySelectorAll<HTMLElement>('thead th[data-sutun]') ?? []) {
      const ipucu = baslikIpuclari.get(th.dataset['sutun'] ?? '');
      if (ipucu !== undefined) th.title = ipucu;
    }
  });

  // Telefonda "Düzenle" menüdedir (bir satır kazanılır); açıkken "Bitti" ekranda durur.
  const duzenleMenude = telefon && duzenle !== undefined && !yazma;
  const topluVar = eylemler.length > 0 && !yazma && (!telefon || topluSecim);
  const menu = secenekler?.(gorunen) ?? [];
  const gorunenCipler = cipler.filter((c, i) => i === 0 || c === secili || c.sayi === null || c.sayi > 0);
  const suzgeciTemizle = () => { l.suzgeciTemizle(); if (secili !== cipler[0]) cipSec(cipler[0].deger); };
  return (
    <div ref={kap} className="tc-ist-modul-tablo" data-grup-bilgisi={grup ? '' : undefined}>
      {iletiler.length > 0 && !yazma && (
        <Bant ton="hata" eylem={<Dugme onClick={() => { for (const i of iletiler) i.kapat(); }}>Kapat</Dugme>}>
          {iletiler.map((i) => <p key={i.anahtar} className="tc-ist-ileti">{i.metin}</p>)}
        </Bant>
      )}
      <Tablo<S>
        etiket={ad} kip="kayit" sutunlar={cizilen} satirlar={gorunen} satirAnahtari={satirAnahtari} izgara={l.izgara} yukleniyor={yukleniyor}
        {...(sabitSira ? { sabitSira } : { siralama: l.siralama, siralamaDegistir: l.siralamaDegistir })}
        arac={{
          sol, ...(l.arama ? { arama: l.arama } : {}),
          suzgec: { etiket: 'Süzgeç', secenekler: gorunenCipler.map((c) => ({ deger: c.deger, baslik: c.sayi === null ? `${c.baslik} (alınamadı)` : `${c.baslik} ${String(c.sayi)}` })), secili: secili.deger, sec: cipSec },
          gorunum: { ...l.gorunum, gruplar: gruplar.map((g) => yeriDonuk(g, g.anahtar)), ...(varsayilanGrup ? { varsayilanGrup } : {}) },
          csv: { ad: anahtar },
          secenekler: duzenleMenude ? [{ anahtar: 'hucre-duzenle', baslik: 'Hücrelerde düzenle', simge: 'edit', sec: yazmaDegistir }, ...menu] : menu,
          ...(telefon && eylemler.length > 0 && !yazma ? { topluSec: () => { topluSecimYaz((x) => !x); } } : {}),
          sag: (
            <>
              {duzenle && !duzenleMenude && <Dugme simge={yazma ? 'check' : 'edit'} aria-pressed={yazma} onClick={yazmaDegistir}>{yazma ? 'Bitti' : 'Düzenle'}</Dugme>}
              {yeni && <Dugme tur="birincil" simge="plus" aria-label={`Yeni ${yeni.metin.toLocaleLowerCase('tr-TR')}`} onClick={() => { yeni.ac(gorunen); }}>{yeni.metin}</Dugme>}
            </>
          ),
        }}
        {...(topluVar ? { toplu: {
          eylemler, buyukSecim: true, tumunuSec: true,
          ...(secilmez ? { secilmez: { neden: secilmez, bildir: (_s: S, neden: string) => { bildir('bilgi', neden); } } } : {}),
        } } : {})}
        {...(satirSec && !yazma ? { satirSec } : {})} {...(kisa && !yazma ? { kisa } : {})} {...(ayrinti ? { ayrinti } : {})}
        {...(altSatirlar ? { altSatirlar, acikSatir } : {})} {...(cizilenGrup ? { grup: cizilenGrup } : {})}
        satirTuru={(s) => (satirAnahtari(s) === hedef ? 'tc-ist-hedef' : altUyar(s) ? 'tc-ist-uyan' : undefined)}
        bosMesaj={satirlar.length === 0 ? (bosMesaj ?? 'Kayıt yok.') : secili.sayi === null ? 'Bu süzgecin verisi alınamadı.' : 'Aramaya ve süzgece uyan kayıt yok.'}
        {...(l.suzuluyor || secili !== cipler[0] ? { bosEylem: <Dugme onClick={suzgeciTemizle}>Süzgeci temizle</Dugme> } : {})}
      />
    </div>
  );
}
