import { useContext, useState, type ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { csvHucresi, GorunumSekmeleri, sutunaGoreSirala, suzgecSecenekleri, sutunSuzgeciUygula, type SiraDegeri, type Sutun, type TabloIzgarasi } from '../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { duzenCoz, useGizliSutunlar, useKayitliGorunumler, useTabloDuzeni } from '../../../ortak/veri/tablo-tercihi.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import './izgara.css';

// 3906 b: Satın Alma listeleri Malzeme Kataloğu'nun veri ızgarasıyla çizilir (3881): sütun başı menüsü, sütun genişliği,
// sütun süzgeci (başlık menüsünde) ve kayıtlı görünümler. Ekran yalnız tablo adını, sütunlarını ve kendi durumunu (sekme, arama, sıralama) verir.
export type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS: SutunSuzgeci = {};
const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is SutunSuzgeci => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');

export interface IzgaraDurumu<S> {
  // Tablo'nun `izgara` özelliği; `kip="kaydir"` ile verilir.
  izgara: TabloIzgarasi;
  // Sütun süzgecini satırlara uygular (metin, sütunun CSV değeridir).
  suz: (satirlar: readonly S[]) => S[];
  // Tablo'nun `arac` özelliğine yayılır; ayrı ayrı verilse biri unutulunca ilk görünüm kaydedilemez. 4547: `sag` kayıtlı görünümler
  // şerididir, yalnız kayıtlı görünüm varken ya da kaydetme istenince çizilir; şerit yokken "Görünümü kaydet" menüdedir (4424).
  arac: { sag: ReactNode; gorunumKaydet?: () => void };
}

// 4812: başlıktan sıralama. Sayı büyüklüğe, tarih zamana, metin Türkçe harf sırasına göre; `degerler`de olmayan sütun CSV değeriyle.
// Eşitlikte ve sıralama yokken satırlar verildiği sırada kalır.
export function saSirala<S>(satirlar: readonly S[], sutunlar: readonly Sutun<S>[], siralama: Siralama | null, degerler: Readonly<Record<string, (satir: S) => SiraDegeri>>): readonly S[] {
  const sutun = siralama === null ? undefined : sutunlar.find((s) => s.anahtar === siralama.alan && s.sirala);
  if (!sutun || siralama === null) return satirlar;
  return sutunaGoreSirala(satirlar, degerler[sutun.anahtar] ?? ((satir) => csvHucresi(sutun, satir)), siralama.yon);
}

export function useSaIzgara<S>(
  tablo: string,
  sutunlar: readonly Sutun<S>[],
  ekran: { simdiki: () => Record<string, unknown>; uygula: (d: Record<string, unknown>) => void },
): IzgaraDurumu<S> {
  const [suzgec, suzgecYaz] = useState<SutunSuzgeci>(BOS);
  const [secim, secimYaz] = useState<Readonly<Record<string, readonly string[]>>>({});
  const kullaniciNo = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(anahtarlar.oturum)?.id ?? null;
  const [kayitli] = useKayitliGorunumler(tablo, kullaniciNo);
  const [kaydetAcik, kaydetAcikYaz] = useState(false);
  const seritte = kaydetAcik || kayitli.length > 0;
  const metin = (s: Sutun<S>, r: S) => String((s.suzgecMetni ? s.suzgecMetni(r) : csvHucresi(s, r)) ?? '');
  const [duzen, duzenYaz] = useTabloDuzeni(tablo);
  const [gizli, gizle] = useGizliSutunlar(tablo);
  // Kayıtlı görünüm: ekranın durumu, sütun süzgeci, gizli sütunlar ve sütun düzeni.
  const simdiki = () => ({ ...ekran.simdiki(), sutunSuzgeci: suzgec, sutunSecimi: secim, gizli: [...gizli], duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    ekran.uygula(d);
    if (metinKaydi(d.sutunSuzgeci)) suzgecYaz(d.sutunSuzgeci);
    secimYaz(nesneMi(d.sutunSecimi) ? Object.fromEntries(Object.entries(d.sutunSecimi).filter((x): x is [string, string[]] => Array.isArray(x[1]) && x[1].every((v) => typeof v === 'string'))) : {});
    if (Array.isArray(d.gizli)) {
      const yeni = new Set(d.gizli.filter((a): a is string => typeof a === 'string'));
      for (const s of sutunlar) gizle(s.anahtar, yeni.has(s.anahtar));
    }
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  // Değer listesi ekranın süzdüğü (durum, arama) satırlardan kurulur; `suz` her çizimde çağrılır.
  let sonSatirlar: readonly S[] | null = null;
  return {
    izgara: {
      anahtar: tablo,
      suzgec: {
        degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); },
        // 4547: başlık menüsünde değer listesi (Talepler gibi); Tedarikçi gibi süzgeçler araç satırında değil burada.
        secim,
        secimDegistir: (a, x) => { secimYaz((o) => { const y = { ...o }; if (x === null) delete y[a]; else y[a] = x; return y; }); },
        secenekler: (a) => {
          const s = sutunlar.find((x) => x.anahtar === a);
          return s && sonSatirlar ? suzgecSecenekleri(sutunSuzgeciUygula(sutunlar, sonSatirlar, suzgec, metin, secim, a), (r) => metin(s, r)) : [];
        },
      },
    },
    suz: (satirlar) => { sonSatirlar = satirlar; return sutunSuzgeciUygula(sutunlar, satirlar, suzgec, metin, secim); },
    arac: {
      sag: seritte ? (
        <span className="sa-izgara-arac">
          <GorunumSekmeleri etiket="Kayıtlı görünümler" tablo={tablo} hazir={[]} simdiki={simdiki} uygula={uygula} />
        </span>
      ) : null,
      ...(!seritte && kullaniciNo !== null ? { gorunumKaydet: () => { kaydetAcikYaz(true); } } : {}),
    },
  };
}
