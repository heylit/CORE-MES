import type { Islem } from '#paylasilan/islemler.ts';
import { telefondaKapaliMi, type IkinciMenuMaddesi, type IkinciMenuTanimi } from '#paylasilan/sayfa-tanimi.ts';
import { IKINCI_MENULER, SAYFALAR, TUM_IKINCI_MENULER, kokIslemleri, maddeGorunurMu, yolKapaliMi } from '#paylasilan/sayfalar.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';

// Kabuğun çizdiği menü: simgesi setten. İşlem burada yalın metindir; kayıtlı olduğu aşağıdaki atamada denetlenir.
export type IkinciMenu = IkinciMenuTanimi<SimgeAdi>;
export type MenuMaddesi = IkinciMenuMaddesi<SimgeAdi>;

// Modülün bildirdiği simge sette, işlem kayıtlı değilse bu atama derlenmez.
// Kapalı modülün menüsü de denetlenir: modül açıldığında derlenmeyen menüyle gelmesin.
const DENETLENMIS: readonly IkinciMenuTanimi<SimgeAdi, Islem>[] = TUM_IKINCI_MENULER;
export const TUM_IKINCI_MENU_TANIMLARI: readonly IkinciMenu[] = DENETLENMIS;
export const IKINCI_MENU_TANIMLARI: readonly IkinciMenu[] = IKINCI_MENULER;

// Menü yalnız maddenin kendi işlemlerinden (işlemi ya da veya listesinden biri) süzülür (ana menüdeki sayfa süzgeciyle aynı kaynak: kullanıcının işlem
// listesi; bayraklı yöneticinin listesi bütün işlemleri taşır). Maddesi kalmayan grup düşer; grubu kalmayan menü yoktur.
// Kökü yalnız `veya` işlemiyle görülen sayfada maddeler yalnız o işlemle süzülür (4082, `kokIslemleri`).
export function menuIslemleri(kok: string, islemler: readonly string[]): readonly string[] {
  const sayfa = SAYFALAR.find((s) => s.yol === kok);
  return sayfa === undefined ? islemler : kokIslemleri(sayfa, islemler);
}

const bolumleriSuz = (m: MenuMaddesi, islemler: readonly string[]): MenuMaddesi =>
  m.bolumler?.some((b) => b.islem !== undefined && !islemler.includes(b.islem)) === true
    ? { ...m, bolumler: m.bolumler.filter((b) => b.islem === undefined || islemler.includes(b.islem)) } : m;

export function ikinciMenuyuSuz(tanim: IkinciMenu, islemler: readonly string[]): IkinciMenu | null {
  const gecerli = menuIslemleri(tanim.kok, islemler);
  const gruplar = tanim.gruplar
    .map((g) => ({ ...g, maddeler: g.maddeler.filter((m) => maddeGorunurMu(m, gecerli)).map((m) => bolumleriSuz(m, gecerli)) }))
    .filter((g) => g.maddeler.length > 0);
  return gruplar.length === 0 ? null : { ...tanim, gruplar };
}

// Kapalı maddeler düşer; maddesi kalmayan grup da düşer (menünün kendisi sayfayla birlikte kalkar).
export function kapaliMaddeleriSuz(menuler: readonly IkinciMenu[], kapali: readonly string[]): readonly IkinciMenu[] {
  if (kapali.length === 0) return menuler;
  return menuler.map((m) => ({
    ...m,
    gruplar: m.gruplar
      .map((g) => ({ ...g, maddeler: g.maddeler.filter((md) => !yolKapaliMi(md.yol, kapali)) }))
      .filter((g) => g.maddeler.length > 0),
  }));
}

// Telefon profilinde açılmayan maddeler (`telefondaAcik`) menüde de yoktur.
export const TELEFON_MENU_TANIMLARI: readonly IkinciMenu[] = IKINCI_MENU_TANIMLARI
  .map((t) => ({ ...t, gruplar: t.gruplar.map((g) => ({ ...g, maddeler: g.maddeler.filter((m) => !telefondaKapaliMi(SAYFALAR, m.yol)) })).filter((g) => g.maddeler.length > 0) }));

// Sayfanın menüsü: kullanıcı sayfayı görmüyorsa ya da hiçbir maddesini göremiyorsa menü açılmaz.
export function acikIkinciMenu(
  tanimlar: readonly IkinciMenu[],
  sayfaYolu: string | null,
  islemler: readonly string[],
): IkinciMenu | null {
  const tanim = sayfaYolu === null ? undefined : tanimlar.find((t) => t.kok === sayfaYolu);
  return tanim === undefined ? null : ikinciMenuyuSuz(tanim, islemler);
}

export const menuMaddeleri = (tanim: IkinciMenu): readonly MenuMaddesi[] => tanim.gruplar.flatMap((g) => g.maddeler);

// Etkin madde adresten bulunur: adresi kapsayan en uzun yol. Kök yoldaki madde, başka maddeye düşmeyen alt
// adreslerde de etkindir; '/a/b' maddesi '/a/bc' adresini kapsamaz.
export function etkinMadde<M extends { yol: string }>(maddeler: readonly M[], adres: string): M | null {
  let secilen: M | null = null;
  for (const m of maddeler) {
    const kapsar = adres === m.yol || adres.startsWith(`${m.yol}/`);
    if (kapsar && (secilen === null || m.yol.length > secilen.yol.length)) secilen = m;
  }
  return secilen;
}

// Şeritte etkin görünen madde. Adresin maddesi gizliyse kendi grubu temsil eder: gruptaki görünür maddelerden adresi kapsayan, yoksa ilki.
// Grubunda görünür madde kalmamışsa adresi kapsayan en uzun görünür yol.
export function seritteEtkin(tanim: IkinciMenu, adres: string): MenuMaddesi | null {
  const tumu = menuMaddeleri(tanim);
  const madde = etkinMadde(tumu, adres);
  if (madde === null || !madde.gizli) return madde;
  const komsular = (tanim.gruplar.find((g) => g.maddeler.includes(madde))?.maddeler ?? []).filter((m) => !m.gizli);
  return etkinMadde(komsular, adres) ?? komsular[0] ?? etkinMadde(tumu.filter((m) => !m.gizli), adres);
}

// Adresle açılış menüyle aynı kuralı izler (195 a): adresin düştüğü alt maddeyi göremeyen kişi o bölümü adresle de açamaz. Madde
// sayfanın menüsünden, süzülmeden bulunur. Kök madde kapatmaz: sayfa kendi işlemiyle açılır (talep açan herkes İdari İşler'i görür,
// kök maddesi ise idari-isler.oku ister). Menüsü olmayan ya da hiçbir maddeye düşmeyen adres de burada kapanmaz.
export function adresMaddesiKapaliMi(tanimlar: readonly IkinciMenu[], adres: string, islemler: readonly string[]): boolean {
  let tanim: IkinciMenu | null = null;
  for (const t of tanimlar) {
    const kapsar = adres === t.kok || adres.startsWith(`${t.kok}/`);
    if (kapsar && (tanim === null || t.kok.length > tanim.kok.length)) tanim = t;
  }
  if (tanim === null) return false;
  const madde = etkinMadde(menuMaddeleri(tanim), adres);
  const gecerli = menuIslemleri(tanim.kok, islemler);
  return madde !== null && madde.yol !== tanim.kok && !maddeGorunurMu(madde, gecerli) && !(madde.adresiAcar ?? []).some((i) => gecerli.includes(i));
}
