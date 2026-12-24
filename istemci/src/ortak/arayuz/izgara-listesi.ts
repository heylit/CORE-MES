import { useMemo, useState } from 'react';
import { sadelestir } from '../veri/arama-metni.ts';
import type { CsvDegeri } from '../veri/csv.ts';
import type { Siralama } from '../veri/liste-durumu.ts';
import { csvHucresi, type Sutun, type TabloAraci } from './Tablo.tsx';
import { sutunSuzgeciUygula, suzgecSecenekleri, type TabloIzgarasi } from './tablo-izgara.tsx';

// 4070: istemcide süzülen ve sıralanan liste sayfasının ızgara düzeni tek yerde. Ekran sütunları ve satırları verir; kanca sütun
// süzgecini ve sıralamayı bütün listeye (sayfalamadan önce) uygular, Tablo'ya verilecek `siralama`, `izgara` ve Görünüm menüsünü döner.
// Sütun düzeni (genişlik, sıra, sabitleme) ve gizlenen sütunlar Tablo'nun kendi tercihidir (`anahtar` ile tarayıcıda saklanır).
export type SiraDegeri = string | number | null | undefined;

export interface IzgaraListesiSecenegi<S> {
  // Düzenin ve gizlenen sütunların saklandığı tablo adı (ekranlar arasında tekil).
  anahtar: string;
  sutunlar: readonly Sutun<S>[];
  satirlar: readonly S[];
  // Ekranda gösterilen metin sıraya uymuyorsa (tarih, "12 / 40" gibi) sütunun sıra değeri; verilmezse CSV değeri.
  siraDegeri?: Readonly<Record<string, (satir: S) => SiraDegeri>>;
  // Sıralama yokken satırların sırası verildiği gibidir.
  ilkSiralama?: Siralama | null;
  // Ekran, ayrılırken sakladığı süzgeci ve aramayı dönüşte buradan geri verir.
  ilkSuzgec?: Readonly<Record<string, string>>;
  ilkArama?: string;
  // 4284: başlık menüsünde süzgeç girdisinin altında değer listesi (Excel gibi). Modül açar; varsayılan kapalı.
  degerListesi?: boolean;
  // 4284: araç satırında tablo araması; CSV'ye giren başlıklı her sütunun metninde (gizlenmiş sütunlar dahil) arar. Değer verilmezse
  // kanca tutar (adreste tutmak isteyen ekran `deger` ve `degistir` verir). Yalnız `sutunlar` dizisi aranır: yetkiye bağlı sütun,
  // görmeyen kullanıcıda diziye girmez; satır nesnesinin öbür alanları aranmaz.
  arama?: { etiket?: string; yerTutucu?: string; deger?: string; degistir?: (deger: string) => void };
}

export interface IzgaraListesi<S> {
  satirlar: S[];
  siralama: Siralama | null;
  siralamaDegistir: (s: Siralama | null) => void;
  izgara: TabloIzgarasi;
  gorunum: NonNullable<TabloAraci<S>['gorunum']>;
  // Sütun süzgecinde ya da tablo aramasında değer var mı (boş liste metni ve "Süzgeci temizle" için).
  suzuluyor: boolean;
  // Tablo araması istenmişse araç satırına verilecek alan.
  arama?: NonNullable<TabloAraci<S>['arama']>;
  suzgeciTemizle: () => void;
}

const BOS: Readonly<Record<string, string>> = {};
const BOS_SECIM: Readonly<Record<string, readonly string[]>> = {};
const bosMu = (d: SiraDegeri): boolean => d === null || d === undefined || d === '';

// Boş değer yöne bakılmaksızın sonda kalır; sayılar sayı, metinler Türkçe sırayla karşılaştırılır. Eşitlikte ilk sıra korunur.
export function sutunaGoreSirala<S>(satirlar: readonly S[], deger: (satir: S) => SiraDegeri, yon: Siralama['yon']): S[] {
  const c = yon === 'artan' ? 1 : -1;
  return satirlar
    .map((satir, i) => ({ satir, i, d: deger(satir) }))
    .sort((x, y) => {
      if (bosMu(x.d) || bosMu(y.d)) return bosMu(x.d) === bosMu(y.d) ? x.i - y.i : bosMu(x.d) ? 1 : -1;
      const f = typeof x.d === 'number' && typeof y.d === 'number' ? x.d - y.d : String(x.d).localeCompare(String(y.d), 'tr', { numeric: true });
      return f === 0 ? x.i - y.i : f * c;
    })
    .map((o) => o.satir);
}

export function useIzgaraListesi<S>(g: IzgaraListesiSecenegi<S>): IzgaraListesi<S> {
  const [suzgec, suzgecYaz] = useState<Readonly<Record<string, string>>>(g.ilkSuzgec ?? BOS);
  const [secim, secimYaz] = useState<Readonly<Record<string, readonly string[]>>>(BOS_SECIM);
  const [icArama, icAramaYaz] = useState(g.ilkArama ?? '');
  const [siralama, siralamaDegistir] = useState<Siralama | null>(g.ilkSiralama ?? null);
  const { sutunlar, satirlar, siraDegeri } = g;
  const aramaDegeri = g.arama ? (g.arama.deger ?? icArama) : '';
  const metin = (s: Sutun<S>, satir: S): string => String((s.suzgecMetni ? s.suzgecMetni(satir) : csvHucresi(s, satir)) ?? '');
  // Arama her süzülebilir sütunun metninde geçen satırı bırakır; süzgeçler aramadan kalan satırlara uygulanır.
  const aranan = useMemo(() => {
    const v = sadelestir(aramaDegeri);
    if (!v) return satirlar;
    const alanlar = sutunlar.filter((s) => s.csv !== false && s.baslik !== '');
    return satirlar.filter((satir) => alanlar.some((s) => sadelestir(metin(s, satir)).includes(v)));
  }, [sutunlar, satirlar, aramaDegeri]);
  const sonuc = useMemo(() => {
    const suzulen = sutunSuzgeciUygula(sutunlar, aranan, suzgec, metin, secim);
    const sutun = siralama === null ? undefined : sutunlar.find((s) => s.anahtar === siralama.alan);
    if (!sutun || siralama === null) return suzulen;
    const ozel = siraDegeri?.[sutun.anahtar];
    return sutunaGoreSirala(suzulen, ozel ?? ((satir: S): CsvDegeri => csvHucresi(sutun, satir)), siralama.yon);
  }, [sutunlar, aranan, siraDegeri, suzgec, secim, siralama]);
  const suzuluyor = Object.values(suzgec).some((v) => v.trim() !== '') || Object.keys(secim).length > 0 || aramaDegeri.trim() !== '';
  const aramaDegistir = g.arama?.degistir ?? icAramaYaz;
  return {
    satirlar: sonuc,
    siralama,
    siralamaDegistir,
    izgara: {
      anahtar: g.anahtar,
      suzgec: {
        degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); },
        ...(g.degerListesi ? {
          secim,
          secimDegistir: (a: string, x: readonly string[] | null) => {
            secimYaz((o) => { const y = { ...o }; if (x === null) delete y[a]; else y[a] = x; return y; });
          },
          // Değer listesi öbür sütunların süzgecinden (ve aramadan) kalan satırlardan kurulur.
          secenekler: (a: string) => {
            const s = sutunlar.find((x) => x.anahtar === a);
            if (!s) return [];
            return suzgecSecenekleri(sutunSuzgeciUygula(sutunlar, aranan, suzgec, metin, secim, a), (satir) => metin(s, satir));
          },
        } : {}),
      },
    },
    gorunum: { anahtar: g.anahtar },
    suzuluyor,
    ...(g.arama ? { arama: { deger: aramaDegeri, degistir: aramaDegistir, etiket: g.arama.etiket ?? 'Tabloda ara', yerTutucu: g.arama.yerTutucu ?? 'Ara' } } : {}),
    suzgeciTemizle: () => { suzgecYaz(BOS); secimYaz(BOS_SECIM); aramaDegistir(''); },
  };
}
