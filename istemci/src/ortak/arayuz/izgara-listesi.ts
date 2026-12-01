import { useMemo, useState } from 'react';
import type { CsvDegeri } from '../veri/csv.ts';
import type { Siralama } from '../veri/liste-durumu.ts';
import { csvHucresi, type Sutun, type TabloAraci } from './Tablo.tsx';
import { sutunSuzgeciUygula, type TabloIzgarasi } from './tablo-izgara.tsx';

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
}

export interface IzgaraListesi<S> {
  satirlar: S[];
  siralama: Siralama | null;
  siralamaDegistir: (s: Siralama | null) => void;
  izgara: TabloIzgarasi;
  gorunum: NonNullable<TabloAraci<S>['gorunum']>;
  suzgecAcik: boolean;
  suzgecAc: (acik: boolean) => void;
  // Süzgeç satırında değer var mı ("Süzgeci temizle" düğmesi için).
  suzuluyor: boolean;
  suzgeciTemizle: () => void;
}

const BOS: Readonly<Record<string, string>> = {};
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
  const [suzgec, suzgecYaz] = useState<Readonly<Record<string, string>>>(BOS);
  const [suzgecAcik, suzgecAcikYaz] = useState(false);
  const [siralama, siralamaDegistir] = useState<Siralama | null>(g.ilkSiralama ?? null);
  const { sutunlar, satirlar, siraDegeri } = g;
  const sonuc = useMemo(() => {
    const metin = (s: Sutun<S>, satir: S): string => String(csvHucresi(s, satir) ?? '');
    const suzulen = sutunSuzgeciUygula(sutunlar, satirlar, suzgecAcik ? suzgec : BOS, metin);
    const sutun = siralama === null ? undefined : sutunlar.find((s) => s.anahtar === siralama.alan);
    if (!sutun || siralama === null) return suzulen;
    const ozel = siraDegeri?.[sutun.anahtar];
    return sutunaGoreSirala(suzulen, ozel ?? ((satir: S): CsvDegeri => csvHucresi(sutun, satir)), siralama.yon);
  }, [sutunlar, satirlar, siraDegeri, suzgec, suzgecAcik, siralama]);
  const suzuluyor = suzgecAcik && Object.values(suzgec).some((v) => v.trim() !== '');
  return {
    satirlar: sonuc,
    siralama,
    siralamaDegistir,
    izgara: {
      anahtar: g.anahtar,
      suzgec: suzgecAcik ? { degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); } } : undefined,
    },
    gorunum: { anahtar: g.anahtar },
    suzgecAcik,
    suzgecAc: (acik) => { suzgecAcikYaz(acik); if (!acik) suzgecYaz(BOS); },
    suzuluyor,
    suzgeciTemizle: () => { suzgecYaz(BOS); },
  };
}
