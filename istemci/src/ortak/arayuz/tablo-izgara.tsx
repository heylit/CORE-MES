import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { Siralama } from '../veri/liste-durumu.ts';
import type { SutunSabiti, TabloDuzeni } from '../veri/tablo-tercihi.ts';
import { Menu, type MenuOgesi } from './Menu.tsx';
import { Simge } from './Simge.tsx';
import { sadelestir } from '../veri/arama-metni.ts';

// 3881: veri ızgarası. Tabloya `izgara` verilince yana kayan (kaydir) tabloda sütun genişliği sürükleyerek, sütun sırası
// sürükleyerek ya da başlık menüsüyle, sabitleme başlık menüsüyle değişir; düzen tabloya göre tarayıcıda saklanır.
// Sütun süzgeci başlık menüsünün üstündeki girdidir (ayrı satır yok, 4133); denetimlidir: değerleri ekran tutar ve
// `sutunSuzgeciUygula` ile bütün listeye (sayfalamadan önce) uygular. Süzülen sütunun başlığında süzgeç işareti çıkar.
export interface TabloIzgarasi {
  // Düzenin saklandığı tablo adı (ekranlar arasında tekil).
  anahtar: string;
  // Başlık menüsünde "Sütunu gizle"; verilmezse tablonun Görünüm menüsündeki gizleme kullanılır (o da yoksa öğe çıkmaz).
  gizle?: (sutun: string) => void;
  // Sütun anahtarı -> menü metni ("Türe göre grupla"); seçilince ekran gruplamayı değiştirir.
  grupla?: { secenekler: Readonly<Record<string, string>>; sec: (sutun: string) => void };
  // Verilince süzülebilen her sütunun başlık menüsünde süzgeç girdisi çıkar. Yalnız bütün listeye (istemcide) ya da sunucuya
  // uygulanan süzgeç verilir; eldeki sayfaya uygulanacaksa ekran `suzgec` vermez (çip ve sayaç bütün kayıtlar diye okunur, 4284 r1).
  suzgec?: TabloSutunSuzgeci;
  // Sıralama bütün listeye uygulanıyor (useIzgaraListesi): değeri olan her sütun sıralanır, sütun başına `sirala: true` gerekmez.
  butunListe?: boolean;
}

// 4284: bütün listesi istemcide olan tabloda süzgeç girdisinin altında sütunun değer listesi (Excel gibi) de çıkar.
// `secim` sütunun işaretli değerleridir; sütunun anahtarı yoksa hepsi işaretlidir (süzülmez), boş dizi hiçbiri demektir.
// Sunucuda süzülen tablo yalnız metin verir (`secim`, `secimDegistir`, `secenekler` yok).
export interface TabloSutunSuzgeci {
  degerler: Readonly<Record<string, string>>;
  degistir: (sutun: string, deger: string) => void;
  secim?: Readonly<Record<string, readonly string[]>>;
  secimDegistir?: (sutun: string, secili: readonly string[] | null) => void;
  secenekler?: (sutun: string) => readonly SuzgecSecenegi[];
  // 4424: sütunun kendi süzgeç alanı (ör. sunucuda süzülen firma seçicisi); verilirse metin girdisi ve değer listesi yerine çizilir.
  ozel?: (sutun: string) => ReactNode | undefined;
  // 5361: değerleri sunucudan gelen sütun; verilirse `secim` ve `secenekler` o sütunda okunmaz. Öteki sütunda undefined.
  sunucu?: (sutun: string) => SunucuSuzgeci | undefined;
}

export interface SuzgecSecenegi { deger: string; sayi: number }

// Listenin yalnız bir sayfası tarayıcıdadır: değerler, adları ve sayıları sunucudan gelir. İlk değerler gönderildiği için seçim
// "bunların dışındakiler" (`haric`) de olabilir; bir işaret kalkınca gönderilmeyen değerlerin kayıtları elenmesin.
export interface SunucuSecimi { haric: boolean; degerler: readonly string[] }
export interface SunucuSuzgeci {
  // null: değerler geliyor.
  degerler: readonly SuzgecSecenegi[] | null;
  ad: (deger: string) => string;
  // Süzgeçsiz kayıt sayısı; kayıt birden çok değerde sayılabildiği için değer sayılarının toplamı değildir.
  toplam: number;
  // Gönderilmeyen değer sayısı.
  fazla: number;
  // null: süzülmez.
  secim: SunucuSecimi | null;
  sec: (secim: SunucuSecimi | null) => void;
  // Sütunda metin süzgeci yok; değerleri azdır, hepsi listededir.
  metinsiz?: boolean;
  // Liste görününce çağrılır, dönen işlev kapanınca: değerler yalnız bakılırken istenir.
  acildi?: () => () => void;
}

export function sunucuSecimiDegistir(secim: SunucuSecimi | null, deger: string, isaretli: boolean): SunucuSecimi | null {
  const s = secim ?? { haric: true, degerler: [] };
  const kalan = s.degerler.filter((d) => d !== deger);
  const degerler = isaretli === s.haric ? kalan : [...kalan, deger];
  return s.haric && degerler.length === 0 ? null : { haric: s.haric, degerler };
}

// Boş hücrenin değer listesindeki adı; süzgeç değeri boş metindir.
export const BOS_DEGER_ADI = '(Boş)';
// Değer listesinde en çok bu kadar satır çizilir; fazlası aramayla daraltılır.
export const DEGER_SINIRI = 100;

export interface IzgaraSutunu { anahtar: string; sabit?: 'sol' | 'sag' }

export const EN_DAR = 48;
export const EN_GENIS = 800;
const ADIM = 16;

const sinirla = (g: number) => Math.min(EN_GENIS, Math.max(EN_DAR, Math.round(g)));

// İlk sütun satırın kimliğidir, yeri değişmez. Ötekiler saklanan sıraya göre dizilir (sırada olmayan yeni sütun sona);
// sola sabitlenenler başa, sağa sabitlenenler sona toplanır.
export function izgaraSirasi<T extends IzgaraSutunu>(sutunlar: readonly T[], duzen: TabloDuzeni): T[] {
  const [ilk, ...kalan] = sutunlar;
  if (!ilk) return [];
  const yer = new Map(duzen.sira.map((a, i) => [a, i] as const));
  const sirali = kalan
    .map((s, i) => ({ s, i, y: yer.get(s.anahtar) }))
    .sort((a, z) => (a.y ?? Number.MAX_SAFE_INTEGER) - (z.y ?? Number.MAX_SAFE_INTEGER) || a.i - z.i)
    .map((o) => o.s);
  const etkin = (s: T): T => {
    const d: SutunSabiti | undefined = duzen.sabit[s.anahtar];
    if (d === undefined) return s;
    return { ...s, sabit: d === 'yok' ? undefined : d };
  };
  const hepsi = [ilk, ...sirali].map(etkin);
  return [...hepsi.filter((s) => s.sabit === 'sol'), ...hepsi.filter((s) => s.sabit === undefined), ...hepsi.filter((s) => s.sabit === 'sag')];
}

// Sütunu hedefin yerine taşır; sıra ilk sütun dışındaki bütün sütunları (gizliler dahil) tutar.
export function sutunTasi(sira: readonly string[], tasinan: string, hedef: string): string[] {
  if (tasinan === hedef) return [...sira];
  const kalan = sira.filter((a) => a !== tasinan);
  const i = kalan.indexOf(hedef);
  if (i < 0) return [...sira];
  const eski = sira.indexOf(tasinan);
  const yeni = sira.indexOf(hedef);
  kalan.splice(eski < yeni ? i + 1 : i, 0, tasinan);
  return kalan;
}

export function duzenGenislik(duzen: TabloDuzeni, sutun: string, genislik: number | null): TabloDuzeni {
  const g = { ...duzen.genislik };
  if (genislik === null) delete g[sutun]; else g[sutun] = sinirla(genislik);
  return { ...duzen, genislik: g };
}

export function duzenSabit(duzen: TabloDuzeni, sutun: string, sabit: SutunSabiti): TabloDuzeni {
  return { ...duzen, sabit: { ...duzen.sabit, [sutun]: sabit } };
}

// Süzgeç değeri hücrenin metninde (CSV değeri) geçen satırlar kalır; büyük-küçük harf ve Türkçe harf ayrımı gözetilmez.
// 4284: değer listesinde seçim varsa hücre metni seçili değerlerden biri olmalıdır (tam eşleşme, baş ve son boşluk sayılmaz).
// `haric` sütunun süzgeci uygulanmaz: değer listesi o sütunun dışındaki süzgeçlerden kalan satırlardan kurulur.
export function sutunSuzgeciUygula<S, T extends { anahtar: string }>(
  sutunlar: readonly T[], satirlar: readonly S[], degerler: Readonly<Record<string, string>>, metin: (sutun: T, satir: S) => string,
  secim: Readonly<Record<string, readonly string[]>> = {}, haric?: string,
): S[] {
  const etkin = sutunlar.flatMap((s) => {
    if (s.anahtar === haric) return [];
    const v = sadelestir(degerler[s.anahtar] ?? '');
    const sec = secim[s.anahtar];
    return v || sec ? [{ s, v, sec: sec ? new Set(sec) : null }] : [];
  });
  if (etkin.length === 0) return [...satirlar];
  return satirlar.filter((satir) => etkin.every(({ s, v, sec }) => {
    const m = metin(s, satir);
    return (!v || sadelestir(m).includes(v)) && (!sec || sec.has(m.trim()));
  }));
}

// Sütunun değer listesi: farklı değerler ve satır sayıları, Türkçe ve sayı sırasıyla; boş değer en sonda.
export function suzgecSecenekleri<S>(satirlar: readonly S[], metin: (satir: S) => string): SuzgecSecenegi[] {
  const sayilar = new Map<string, number>();
  for (const satir of satirlar) {
    const d = metin(satir).trim();
    sayilar.set(d, (sayilar.get(d) ?? 0) + 1);
  }
  return [...sayilar].map(([deger, sayi]) => ({ deger, sayi }))
    .sort((a, z) => (a.deger === '' ? 1 : z.deger === '' ? -1 : a.deger.localeCompare(z.deger, 'tr', { numeric: true })));
}

// Sütunda metin süzgeci ya da değer seçimi var mı.
export const suzgecEtkin = (sz: TabloSutunSuzgeci | undefined, sutun: string): boolean =>
  sz !== undefined && ((sz.degerler[sutun] ?? '').trim() !== '' || sz.secim?.[sutun] !== undefined || (sz.sunucu?.(sutun)?.secim ?? null) !== null);

export function suzgeciKaldir(sz: TabloSutunSuzgeci, sutun: string): void {
  sz.degistir(sutun, '');
  const s = sz.sunucu?.(sutun);
  if (s) s.sec(null); else sz.secimDegistir?.(sutun, null);
}

// Başlık menüsünün ve süzgeç penceresinin sütun süzgeci aynı kaynaktan kurulur.
export const sutunSuzgeciOzellikleri = (sz: TabloSutunSuzgeci, sutun: string): SutunSuzgeciOzellikleri => ({
  deger: sz.degerler[sutun] ?? '', degistir: (d) => { sz.degistir(sutun, d); },
  secili: sz.secim?.[sutun] ?? null, secimDegistir: sz.secimDegistir ? (x) => { sz.secimDegistir?.(sutun, x); } : undefined,
  secenekler: sz.secenekler ? () => sz.secenekler?.(sutun) ?? [] : undefined,
  sunucu: sz.sunucu?.(sutun),
});

// Genişlik verilmiş sütun varsa tablo sabit düzene geçer: önce doğal genişlikler ölçülür, saklananlar üstüne yazılır.
// Birden çok sabit sütunun yapışık kenarı öncekilerin genişliğinden hesaplanır.
export function useIzgaraOlcusu(kap: RefObject<HTMLDivElement | null>, etkin: boolean, duzen: TabloDuzeni, imza: string, satirlar: unknown): void {
  useLayoutEffect(() => {
    const el = kap.current;
    const tablo = el?.querySelector<HTMLTableElement>(':scope > table');
    if (!etkin || !el || !tablo) return;
    const basliklar = [...tablo.querySelectorAll<HTMLTableCellElement>(':scope > thead > tr:first-child > th')];
    const genislikli = Object.keys(duzen.genislik).length > 0;
    tablo.removeAttribute('data-genislikli');
    tablo.style.removeProperty('width');
    for (const th of basliklar) th.style.removeProperty('width');
    if (genislikli) {
      const enler = basliklar.map((th) => {
        const a = th.dataset.sutun;
        return a !== undefined && duzen.genislik[a] !== undefined ? duzen.genislik[a] : th.getBoundingClientRect().width;
      });
      basliklar.forEach((th, i) => { th.style.width = `${String(enler[i])}px`; });
      tablo.style.width = `${String(enler.reduce((t, g) => t + g, 0))}px`;
      tablo.setAttribute('data-genislikli', '');
    }
    let kurulan = yapisikKenarlar(el, tablo, basliklar);
    // Odaklanabilen ayırıcı aria-valuenow ister; değer düzen uygulandıktan sonraki genişliktir (sıfırlanınca da güncel kalır).
    for (const th of basliklar) {
      const a = th.dataset.sutun;
      const g = a === undefined ? undefined : duzen.genislik[a];
      th.querySelector(':scope > .tc-tablo-genislik')?.setAttribute('aria-valuenow', String(g ?? Math.round(th.getBoundingClientRect().width)));
    }
    const yeniden = () => { kurulan = yapisikKenarlar(el, tablo, basliklar); };
    window.addEventListener('resize', yeniden);
    // Yapışık sütunun eni sonradan da değişir (yazı tipi geç gelir, kap daralır); yanındaki yapışık sütun eski yerinde kalıp aradakini örtmesin.
    // Tek yapışık sütunun kenarı kimsenin enine bağlı değildir, izlenmez.
    const yapisik = (['tc-tablo-sabit-sol', 'tc-tablo-sabit-sag'] as const).map((s) => basliklar.filter((th) => th.classList.contains(s))).filter((l) => l.length > 1).flat();
    const gozcu = yapisik.length > 0 && typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { if (yapisik.some((th) => Math.abs((kurulan.get(th) ?? 0) - th.getBoundingClientRect().width) > 0.5)) yeniden(); }) : null;
    for (const th of yapisik) gozcu?.observe(th);
    return () => { gozcu?.disconnect(); window.removeEventListener('resize', yeniden); };
  }, [kap, etkin, duzen, imza, satirlar]);
}

// Yapışık sütunlar kabın en çok bu payını tutar; aşan sabit sütun yerinde durmaz, satırla kayar (aradaki sütunlara erişilsin).
const SABIT_PAYI = 0.6;

// Hesapta kullandığı enleri döner.
function yapisikKenarlar(kap: HTMLElement, tablo: HTMLTableElement, basliklar: readonly HTMLTableCellElement[]): Map<HTMLTableCellElement, number> {
  const enler = new Map<HTMLTableCellElement, number>();
  const hucreler = (a: string) => tablo.querySelectorAll<HTMLElement>(`:scope > * > tr > [data-sutun="${CSS.escape(a)}"]`);
  // Yalnız önceki hesabın yazdığı hücreler temizlenir; büyük tabloda her hücreye dokunmak gereksiz stil hesabı doğurur (4387).
  for (const h of tablo.querySelectorAll<HTMLElement>('[data-sutun][style*="left"], [data-sutun][style*="right"], [data-sutun][data-serbest]')) {
    h.style.removeProperty('left'); h.style.removeProperty('right'); h.removeAttribute('data-serbest');
  }
  let butce = kap.clientWidth * SABIT_PAYI;
  const yan = (liste: readonly HTMLTableCellElement[], kenar: 'left' | 'right') => {
    let onceki = null as { kenar: number; en: number } | null;
    for (const th of liste) {
      const a = th.dataset.sutun;
      const en = th.getBoundingClientRect().width;
      enler.set(th, en);
      const st = getComputedStyle(th);
      if (st.position !== 'sticky' || a === undefined) { onceki = null; continue; }
      const ilk = th === basliklar.find((b) => b.dataset.sutun !== undefined);
      if (!ilk && kap.clientWidth > 0 && en > butce) {
        for (const h of hucreler(a)) h.setAttribute('data-serbest', '');
        continue;
      }
      butce -= en;
      const k: number = onceki ? onceki.kenar + onceki.en : Number.parseFloat(st.getPropertyValue(kenar)) || 0;
      // Önce hepsi okunur, sonra yazılır: okuma ve yazma iç içe olunca tarayıcı her hücrede stili yeniden hesaplar (4387).
      if (onceki) for (const h of [...hucreler(a)].filter((x) => getComputedStyle(x).position === 'sticky')) h.style.setProperty(kenar, `${String(k)}px`);
      onceki = { kenar: k, en };
    }
  };
  yan(basliklar.filter((th) => th.classList.contains('tc-tablo-sabit-sol')), 'left');
  yan(basliklar.filter((th) => th.classList.contains('tc-tablo-sabit-sag')).reverse(), 'right');
  return enler;
}

// Başlığın sağ kenarındaki tutamak: sürükleyince genişlik canlı değişir, bırakınca saklanır; çift tık içeriğe sığdırır.
// Klavyede sol ve sağ ok 16 px değiştirir, Home içeriğe sığdırır.
export function GenislikTutamagi({ baslik, sutun, genislik, degistir }: {
  baslik: string; sutun: string; genislik: number | undefined; degistir: (g: number | null) => void;
}) {
  const suren = useRef<{ x0: number; en0: number; tablo0: number; kimlik: number } | null>(null);
  const th = (o: { currentTarget: HTMLElement }) => o.currentTarget.closest('th');
  const dondur = (hucre: HTMLTableCellElement) => {
    // Sürükleme başlarken bütün sütunlar o anki genişliğinde sabitlenir; yalnız tutulan sütun değişir.
    const tablo = hucre.closest('table');
    if (!tablo) return 0;
    const satir = [...(hucre.parentElement?.children ?? [])] as HTMLElement[];
    const enler = satir.map((h) => h.getBoundingClientRect().width);
    satir.forEach((h, i) => { h.style.width = `${String(enler[i])}px`; });
    const toplam = enler.reduce((t, g) => t + g, 0);
    tablo.style.width = `${String(toplam)}px`;
    tablo.setAttribute('data-genislikli', '');
    return toplam;
  };
  return (
    <span
      className="tc-tablo-genislik" role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={`${baslik} sütun genişliği`} aria-valuemin={EN_DAR} aria-valuemax={EN_GENIS}
      title="Sürükle: genişlik · Çift tık: içeriğe sığdır"
      data-sutun-tutamak={sutun}
      draggable={false}
      onClick={(o) => { o.stopPropagation(); }}
      onDoubleClick={(o) => { o.stopPropagation(); degistir(null); }}
      onPointerDown={(o: PointerEvent<HTMLSpanElement>) => {
        if (o.button !== 0) return;
        const hucre = th(o);
        if (!hucre) return;
        o.preventDefault();
        o.stopPropagation();
        o.currentTarget.setPointerCapture?.(o.pointerId);
        const en0 = hucre.getBoundingClientRect().width;
        suren.current = { x0: o.clientX, en0, tablo0: dondur(hucre), kimlik: o.pointerId };
        hucre.setAttribute('data-boyutlaniyor', '');
      }}
      onPointerMove={(o: PointerEvent<HTMLSpanElement>) => {
        const s = suren.current;
        const hucre = th(o);
        if (s?.kimlik !== o.pointerId || !hucre) return;
        const en = sinirla(s.en0 + (o.clientX - s.x0));
        hucre.style.width = `${String(en)}px`;
        o.currentTarget.setAttribute('aria-valuenow', String(en));
        const tablo = hucre.closest('table');
        if (tablo) tablo.style.width = `${String(s.tablo0 + en - s.en0)}px`;
      }}
      onPointerUp={(o: PointerEvent<HTMLSpanElement>) => {
        const s = suren.current;
        const hucre = th(o);
        if (s?.kimlik !== o.pointerId) return;
        suren.current = null;
        hucre?.removeAttribute('data-boyutlaniyor');
        const en = sinirla(s.en0 + (o.clientX - s.x0));
        if (en !== Math.round(s.en0)) degistir(en);
      }}
      onPointerCancel={(o) => { suren.current = null; th(o)?.removeAttribute('data-boyutlaniyor'); }}
      onKeyDown={(o: KeyboardEvent<HTMLSpanElement>) => {
        const hucre = th(o);
        if (!hucre) return;
        const en = genislik ?? hucre.getBoundingClientRect().width;
        if (o.key === 'ArrowLeft' || o.key === 'ArrowRight') {
          o.preventDefault();
          o.stopPropagation();
          degistir(sinirla(en + (o.key === 'ArrowRight' ? ADIM : -ADIM)));
        } else if (o.key === 'Home') {
          o.preventDefault();
          degistir(null);
        }
      }}
    />
  );
}

export interface BaslikMenusuSecenekleri {
  baslik: string;
  sutun: string;
  ilk: boolean;
  sabit: 'sol' | 'sag' | undefined;
  genislikli: boolean;
  siralanir: boolean;
  siralama: Siralama | null;
  siralamaDegistir?: (s: Siralama | null) => void;
  sola: boolean;
  saga: boolean;
  tasi: (yon: -1 | 1) => void;
  sabitle: (y: SutunSabiti) => void;
  sigdir: () => void;
  gizle?: () => void;
  grupla?: { metin: string; sec: () => void };
  // Sütun süzgeci: menünün üstünde girdi (ve varsa değer listesi); dolu süzgeç menüde "Süzgeci temizle" öğesi de verir.
  suzgec?: SutunSuzgeciOzellikleri;
  // Sabitlenince yerinde durmayacak taraf (yapışık pay dolu ya da dar ekranda sağ sütun yapışmaz): öğe pasif görünür.
  sigmaz?: { sol: boolean; sag: boolean };
}

export function baslikMenusuOgeleri(m: BaslikMenusuSecenekleri): MenuOgesi[] {
  const o: MenuOgesi[] = [];
  const sz = m.suzgec;
  if (sz && (sz.deger !== '' || (sz.sunucu ? sz.sunucu.secim : sz.secili ?? null) !== null)) {
    o.push({ anahtar: 'suzgec-temizle', baslik: 'Süzgeci temizle', simge: 'x', sec: () => { sz.degistir(''); if (sz.sunucu) sz.sunucu.sec(null); else sz.secimDegistir?.(null); } });
  }
  if (m.siralanir && m.siralamaDegistir) {
    const d = m.siralamaDegistir;
    o.push({ anahtar: 'artan', baslik: 'Artan sırala', simge: 'up', sec: () => { d({ alan: m.sutun, yon: 'artan' }); } });
    o.push({ anahtar: 'azalan', baslik: 'Azalan sırala', simge: 'down', sec: () => { d({ alan: m.sutun, yon: 'azalan' }); } });
    if (m.siralama?.alan === m.sutun) o.push({ anahtar: 'sirasiz', baslik: 'Sıralamayı kaldır', simge: 'sort', sec: () => { d(null); } });
  }
  const sigmaz = { pasifNedeni: 'Bu genişlikte ekrana sığmıyor' };
  if (m.sabit !== 'sol') o.push({ anahtar: 'sol', baslik: 'Sola sabitle', simge: 'first', sec: () => { m.sabitle('sol'); }, ...(m.sigmaz?.sol ? { pasif: true, ...sigmaz } : {}) });
  if (m.sabit !== 'sag') o.push({ anahtar: 'sag', baslik: 'Sağa sabitle', simge: 'last', sec: () => { m.sabitle('sag'); }, ...(m.sigmaz?.sag ? { pasif: true, ...sigmaz } : {}) });
  if (m.sabit) o.push({ anahtar: 'yok', baslik: 'Sabitlemeyi kaldır', simge: 'x', sec: () => { m.sabitle('yok'); } });
  if (m.genislikli) o.push({ anahtar: 'sigdir', baslik: 'İçeriğe sığdır', simge: 'fit', sec: m.sigdir });
  if (!m.ilk && m.sola) o.push({ anahtar: 'sola', baslik: 'Sola taşı', simge: 'chev-left', sec: () => { m.tasi(-1); } });
  if (!m.ilk && m.saga) o.push({ anahtar: 'saga', baslik: 'Sağa taşı', simge: 'chev-right', sec: () => { m.tasi(1); } });
  if (m.grupla) o.push({ anahtar: 'grupla', baslik: m.grupla.metin, simge: 'layers', sec: m.grupla.sec });
  if (!m.ilk && m.gizle) o.push({ anahtar: 'gizle', baslik: 'Sütunu gizle', simge: 'eye', sec: m.gizle });
  return o;
}

// Sütun yapışık paya sığar mı: menü açılmadan önce o anki genişliklerle ölçülür.
// Sütunun kendisi sayılmaz: zaten sabit olan (ilk sütun gibi) öbür yana alınırken de aynı pay geçerlidir.
export function sabitSigmaz(oge: HTMLElement): { sol: boolean; sag: boolean } | undefined {
  const th = oge.closest('th');
  const kap = oge.closest<HTMLElement>('.tc-tablo-kap');
  if (!th || !kap || kap.clientWidth === 0) return undefined;
  const yapisik = [...(th.parentElement?.children ?? [])]
    .filter((h) => h !== th && /tc-tablo-sabit-(sol|sag)/.test(h.className) && !h.hasAttribute('data-serbest'))
    .reduce((t, h) => t + h.getBoundingClientRect().width, 0);
  const sigmaz = yapisik + th.getBoundingClientRect().width > kap.clientWidth * SABIT_PAYI;
  // Dar ekranda sağa sabit hücre satırla akar (tablo.css, 1023 px altı).
  const darSag = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches;
  return { sol: sigmaz, sag: sigmaz || darSag };
}

// Menü düğmesinin ipucu menüdeki komutları sayar (sabitle her sütunda vardır); süzülmeyen sütunda nedeni de yazar.
export function baslikMenusuIpucu(m: Pick<BaslikMenusuSecenekleri, 'ilk' | 'siralanir' | 'siralamaDegistir' | 'sola' | 'saga' | 'gizle' | 'suzgec'>): string {
  const sirala = m.siralanir && m.siralamaDegistir !== undefined;
  if (m.suzgec) return sirala ? 'Süz, sırala' : 'Süz';
  const isler = [sirala && 'sırala', 'sabitle', !m.ilk && (m.sola || m.saga) && 'taşı', !m.ilk && m.gizle && 'gizle'].filter((x): x is string => typeof x === 'string');
  const metin = isler.join(', ');
  return `${metin.charAt(0).toLocaleUpperCase('tr-TR')}${metin.slice(1)} (bu sütun süzülmez)`;
}

export function BaslikMenusu(m: BaslikMenusuSecenekleri) {
  const [sigmaz, sigmazYaz] = useState<{ sol: boolean; sag: boolean } | undefined>(undefined);
  const olc = (o: { currentTarget: HTMLElement }) => { sigmazYaz(sabitSigmaz(o.currentTarget)); };
  const sz = m.suzgec;
  // 4284: süzülebilen sütunun menü düğmesi süzgeç simgesidir (süzgeç başlıkta görünsün); süzülmeyende üç nokta ve nedeni ipucunda.
  // Menünün adı değişmez ("X sütunu"): modül ve ekran testleri onu arar.
  return (
    <span className="tc-tablo-sutun-menu" onPointerDownCapture={olc} onKeyDownCapture={olc}>
      <Menu
        etiket={`${m.baslik} sütunu`} simge={sz ? 'suzgec' : 'more'} ipucu={baslikMenusuIpucu(m)}
        ogeler={baslikMenusuOgeleri({ ...m, sigmaz })}
        ust={sz ? () => <SutunSuzgeci baslik={m.baslik} {...sz} /> : undefined}
      />
    </span>
  );
}

export interface SutunSuzgeciOzellikleri {
  deger: string;
  degistir: (deger: string) => void;
  // 4284: değer listesi; verilmezse yalnız metin girdisi çıkar. `secili` null: hepsi işaretli.
  secili?: readonly string[] | null;
  secimDegistir?: (secili: readonly string[] | null) => void;
  secenekler?: () => readonly SuzgecSecenegi[];
  ozel?: ReactNode;
  sunucu?: SunucuSuzgeci;
}

interface DegerListesiOzellikleri {
  baslik: string;
  // `bir`: Tümü'nün işareti yarım (bazı değerler seçili).
  tumu: { isaretli: boolean; bir: boolean; sayi: number; degistir: (isaretli: boolean) => void };
  degerler: readonly { deger: string; ad: string; sayi: number; isaretli: boolean }[];
  degistir: (deger: string, isaretli: boolean) => void;
  // Sığmayan değer sayısı.
  fazla: number;
}
function DegerListesi({ baslik, tumu, degerler, degistir, fazla }: DegerListesiOzellikleri) {
  const kimlik = useId();
  return (
    <fieldset className="tc-tablo-suzgec-liste" aria-describedby={fazla > 0 ? kimlik : undefined}>
      <legend className="tc-gizli-etiket">{baslik} değerleri</legend>
      <label className="tc-tablo-suzgec-deger tc-tablo-suzgec-tumu">
        <input type="checkbox" checked={tumu.isaretli} ref={(el) => { if (el) el.indeterminate = tumu.bir; }} onChange={(o) => { tumu.degistir(o.target.checked); }} />
        <span>Tümü</span>
        <span className="tc-tablo-suzgec-sayi">{tumu.sayi}</span>
      </label>
      {degerler.map((o) => (
        <label key={o.deger} className="tc-tablo-suzgec-deger">
          <input type="checkbox" checked={o.isaretli} onChange={(e) => { degistir(o.deger, e.target.checked); }} />
          <span className={o.deger === '' ? 'tc-tablo-suzgec-bos' : undefined}>{o.ad}</span>
          <span className="tc-tablo-suzgec-sayi">{o.sayi}</span>
        </label>
      ))}
      {degerler.length === 0 && <p className="tc-tablo-suzgec-not">Eşleşen değer yok</p>}
      {fazla > 0 && <p id={kimlik} className="tc-tablo-suzgec-not">{fazla} değer daha; aramayla daraltın</p>}
    </fieldset>
  );
}

function SunucuDegerleri({ baslik, s }: { baslik: string; s: SunucuSuzgeci }) {
  const acildi = useRef(s.acildi);
  useEffect(() => acildi.current?.(), []);
  if (s.degerler === null) return <p className="tc-tablo-suzgec-not" role="status">Değerler geliyor</p>;
  const { secim } = s;
  return (
    <DegerListesi
      baslik={baslik} fazla={s.fazla}
      tumu={{
        isaretli: secim === null, bir: secim !== null && (secim.haric || secim.degerler.length > 0), sayi: s.toplam,
        degistir: (x) => { s.sec(x ? null : { haric: false, degerler: [] }); },
      }}
      degerler={s.degerler.map((o) => ({ ...o, ad: s.ad(o.deger), isaretli: secim === null || secim.degerler.includes(o.deger) !== secim.haric }))}
      degistir={(d, x) => { s.sec(sunucuSecimiDegistir(secim, d, x)); }}
    />
  );
}

// Menü açılınca odak girdidedir; yazdıkça liste süzülür, Enter ya da Esc menüyü kapatır, süzgeç kalır.
// 4284: değer listesi girdideki yazıyla daralır; işareti kaldırılan değerin satırları gizlenir, "Tümü" seçimi kaldırır.
// Bütün değerler yeniden işaretlenince seçim kendiliğinden kalkar (süzgeç etkin görünmez).
export function SutunSuzgeci({ baslik, deger, degistir, secili = null, secimDegistir, secenekler, ozel, sunucu }: SutunSuzgeciOzellikleri & { baslik: string }) {
  if (ozel !== undefined && ozel !== null) return <div className="tc-tablo-suzgec-kutu tc-tablo-suzgec-ozel">{ozel}</div>;
  const liste = !sunucu && secenekler && secimDegistir ? secenekler() : null;
  const v = sadelestir(deger);
  const gorunen = liste ? liste.filter((o) => !v || sadelestir(o.deger).includes(v)) : [];
  const isaretli = (d: string) => secili === null || secili.includes(d);
  const hepsi = liste?.map((o) => o.deger) ?? [];
  const degis = (d: string, acik: boolean) => {
    const simdi = secili ?? hepsi;
    const yeni = acik ? [...simdi.filter((x) => x !== d), d] : simdi.filter((x) => x !== d);
    secimDegistir?.(hepsi.every((x) => yeni.includes(x)) ? null : yeni);
  };
  return (
    <div className="tc-tablo-suzgec-kutu">
      {!sunucu?.metinsiz && (
        <label className="tc-tablo-menu-suzgec">
          <Simge ad="search" boyut="k" />
          <input
            type="search" className="tc-tablo-suzgec-girdi" aria-label={`${baslik} süzgeci`} placeholder="Bu sütunda süz" data-ilk-odak
            value={deger} onChange={(o) => { degistir(o.target.value); }}
          />
        </label>
      )}
      {sunucu && <SunucuDegerleri baslik={baslik} s={sunucu} />}
      {liste && (
        <DegerListesi
          baslik={baslik} fazla={gorunen.length - DEGER_SINIRI} degistir={degis}
          tumu={{ isaretli: secili === null, bir: secili !== null && secili.length > 0, sayi: liste.reduce((t, o) => t + o.sayi, 0), degistir: (x) => { secimDegistir?.(x ? null : []); } }}
          degerler={gorunen.slice(0, DEGER_SINIRI).map((o) => ({ ...o, ad: o.deger === '' ? BOS_DEGER_ADI : o.deger, isaretli: isaretli(o.deger) }))}
        />
      )}
    </div>
  );
}

// Başlık sürüklenip başka başlığın üstüne bırakılınca sütun oraya taşınır (fare). Dokunmatikte ve klavyede başlık menüsü taşır.
export function useSutunSuruklemesi(tasi: (tasinan: string, hedef: string) => void) {
  const suruklenen = useRef<string | null>(null);
  return (sutun: string, tasinir: boolean) => (tasinir ? {
    draggable: true,
    onDragStart: (o: DragEvent<HTMLTableCellElement>) => {
      if ((o.target as Element).closest('.tc-tablo-genislik, .tc-tablo-sutun-menu')) { o.preventDefault(); return; }
      suruklenen.current = sutun;
      o.dataTransfer.effectAllowed = 'move';
      o.dataTransfer.setData('text/plain', sutun);
      o.currentTarget.setAttribute('data-suruklenen', '');
    },
    onDragEnd: (o: DragEvent<HTMLTableCellElement>) => { suruklenen.current = null; o.currentTarget.removeAttribute('data-suruklenen'); },
    onDragOver: (o: DragEvent<HTMLTableCellElement>) => {
      if (suruklenen.current === null || suruklenen.current === sutun) return;
      o.preventDefault();
      o.dataTransfer.dropEffect = 'move';
      o.currentTarget.setAttribute('data-birak', '');
    },
    onDragLeave: (o: DragEvent<HTMLTableCellElement>) => { o.currentTarget.removeAttribute('data-birak'); },
    onDrop: (o: DragEvent<HTMLTableCellElement>) => {
      o.preventDefault();
      o.currentTarget.removeAttribute('data-birak');
      const t = suruklenen.current;
      suruklenen.current = null;
      if (t !== null && t !== sutun) tasi(t, sutun);
    },
  } : {});
}
