import type { Islem } from '#paylasilan/islemler.ts';
import type { RolGorunumu } from '#paylasilan/rol-gorunumleri.ts';
import type { IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { gorunenKaynaklar, type AnaSayfaKaynagi, type Masaustu } from '../../rota/ana-sayfa.ts';
import type { Komut } from '../../rota/komutlar.ts';
import { gorunenMiniPanolar, type Akis, type MiniPano } from '../../rota/mini-pano.ts';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import type { KaynakVerisi } from '../pano-baglami.ts';

// Widget panelinin saf kuralları (kart 5371): kime hangi widget ve tuş, hangi sırayla.

// Kişinin iş kaynaklarını tek listede birleştiren widget; kaynağı yoktur, anahtarı kaynaklarla aynı ad alanındadır.
export const DIKKAT = 'bugun-dikkat';
const MINI_ONEK = 'mini-';
export const EN_COK_WIDGET = 5;
export const EN_COK_TUS = 4;
export const TUS_SINIRI = 6;
export const WIDGET_SINIRI = 50;

export interface WidgetTanimi {
  anahtar: string;
  ad: string;
  simge: SimgeAdi;
  // Widget'ın açtığı sayfa.
  yol: string;
  genis: boolean;
  // Verisini okuyan kaynaklar: "Bugün dikkat"ta birden çok, mini panoda hiç.
  kaynaklar: readonly AnaSayfaKaynagi[];
  mini?: MiniPano;
}

const DIKKAT_SIMGESI: SimgeAdi = 'bolt';
const MINI_ADI: Readonly<Record<string, { ad: string; yol: string }>> = {
  'satin-alma': { ad: 'Satın alma işleri', yol: '/satin-alma' }, stok: { ad: 'Stok işleri', yol: '/stok' },
  planlama: { ad: 'Planlama işleri', yol: '/plan' }, uretim: { ad: 'Üretim durumu', yol: '/uretim-emirleri' }, 'uretim-terminali': { ad: 'Çalışan işlerim', yol: '/uretim-terminali' },
};

// Kaynağın görünme işlemi ile okuduğu ucun işlemi ayrı olabilir (gerek): ikisi de yoksa istek ret alır.
export const gerekliIslemVarMi = (k: Pick<AnaSayfaKaynagi, 'gerek'>, islemler: readonly string[]): boolean =>
  (k.gerek ?? []).every((i: Islem) => islemler.includes(i));

// Kişiye açık bütün widget'lar. isler: rolün Ana sayfasındaki iş kaynakları (dikkat listesi yalnız onlardan kurulur).
export function acikWidgetlar({ kaynaklar, isler, panolar, islemler }: {
  kaynaklar: readonly AnaSayfaKaynagi[]; isler: readonly AnaSayfaKaynagi[]; panolar: readonly MiniPano[]; islemler: readonly string[];
}): WidgetTanimi[] {
  const izinli = (l: readonly AnaSayfaKaynagi[]) => gorunenKaynaklar(l, islemler).filter((k) => gerekliIslemVarMi(k, islemler));
  const isKaynaklari = izinli(isler).filter((k) => k.tur === 'is');
  return [
    ...(isKaynaklari.length > 0 ? [{ anahtar: DIKKAT, ad: 'Bugün dikkat', simge: DIKKAT_SIMGESI, yol: '/', genis: true, kaynaklar: isKaynaklari }] : []),
    ...izinli(kaynaklar).flatMap((k): WidgetTanimi[] => (k.tur === 'is' || k.widget === undefined ? [] : [
      { anahtar: k.anahtar, ad: k.widget.ad ?? k.baslik, simge: k.simge, yol: k.widget.yol, genis: k.widget.genis === true, kaynaklar: [k] },
    ])),
    ...gorunenMiniPanolar(panolar, islemler).map((mini): WidgetTanimi => ({
      anahtar: `${MINI_ONEK}${mini.anahtar}`, ad: MINI_ADI[mini.anahtar]?.ad ?? mini.baslik, simge: mini.simge, yol: MINI_ADI[mini.anahtar]?.yol ?? '/', genis: true, kaynaklar: [], mini,
    })),
  ];
}

// Programın bildiği bütün anahtarlar, yetkiden bağımsız: kayıttan yalnız kalkmış olan atılır, yetkisi o an olmayan kalır.
export const bilinenWidgetlar = (kaynaklar: readonly AnaSayfaKaynagi[], panolar: readonly MiniPano[]): ReadonlySet<string> =>
  new Set([DIKKAT, ...kaynaklar.filter((k) => k.widget !== undefined).map((k) => k.anahtar), ...panolar.map((p) => `${MINI_ONEK}${p.anahtar}`)]);

type RolListesi = 'widgetlar' | 'tuslar';

// Rollerin listesi sırayla, tekrarsız: ilk rolün dizilimi başta, ötekilerin eksikleri arkada. Listesi hiç olmayan rol yedek ister (null).
function birlestir(roller: readonly RolGorunumu[], alan: RolListesi): string[] | null {
  const listeler = roller.flatMap((r) => (r[alan] === undefined ? [] : [r[alan]]));
  return listeler.length === 0 ? null : [...new Set(listeler.flat())];
}

// Bütün rolleri dar olan kişi (operatör) yalnız rollerinin widget'larını görür ve seçer; kayıtta başkası dursa da çizilmez.
export function rolunWidgetlari(roller: readonly RolGorunumu[], widgetlar: readonly WidgetTanimi[]): readonly WidgetTanimi[] {
  if (roller.length === 0 || !roller.every((r) => r.yalnizHazirWidget === true)) return widgetlar;
  const izinli = new Set(birlestir(roller, 'widgetlar'));
  return widgetlar.filter((w) => izinli.has(w.anahtar));
}

export function rolunAkislari(roller: readonly RolGorunumu[], akislar: readonly Akis[], islemler: readonly string[]): Akis[] {
  const acik = gorunenMiniPanolar(akislar, islemler);
  if (roller.length === 0 || !roller.every((r) => r.yalnizHazirWidget === true)) return acik;
  const izinli = new Set(birlestir(roller, 'widgetlar'));
  return acik.filter((a) => a.widgetlar.some((w) => izinli.has(w)));
}

// Bütün rollerinde liste bilerek boşsa panel o kişide hiç çizilmez.
export const panelKapaliMi = (roller: readonly RolGorunumu[]): boolean => roller.length > 0 && roller.every((r) => r.widgetlar?.length === 0);

export function hazirWidgetlar(roller: readonly RolGorunumu[], acik: readonly WidgetTanimi[]): string[] {
  const anahtarlar = new Set(acik.map((w) => w.anahtar));
  const liste = birlestir(roller, 'widgetlar');
  if (liste !== null) return liste.filter((a) => anahtarlar.has(a)).slice(0, EN_COK_WIDGET);
  // Dizilimi yazılmamış rol: Ana sayfasındaki kaynakların ilk dördü; iş kaynakları tek widget'ta toplanır.
  const rolunki = roller.flatMap((r) => r.kaynaklar ?? []).filter((a) => anahtarlar.has(a));
  return [...(anahtarlar.has(DIKKAT) ? [DIKKAT] : []), ...new Set(rolunki)].slice(0, EN_COK_TUS);
}

// Tuş yalnız kısa adı olan komuttur. Rolün listesi hazır dördü ve sıradaki eklenebilirleri birlikte taşır: yetkisi olmayan tuşun yerine sıradaki gelir.
export function tusSecenekleri(roller: readonly RolGorunumu[], komutlar: readonly Komut[]): Komut[] {
  const kisalar = komutlar.filter((k) => k.kisa !== undefined);
  const liste = birlestir(roller, 'tuslar');
  return liste === null ? kisalar : liste.flatMap((a) => kisalar.find((k) => k.anahtar === a) ?? []);
}

// null: kişi hiç seçmedi, hazır dizilim çizilir. Boş liste: hepsini çıkardı. Açık olmayan anahtar sessizce atlanır.
export function cizilecekler<T extends { anahtar: string }>(secim: readonly string[] | null, hazir: readonly string[], acik: readonly T[]): T[] {
  return (secim ?? hazir).flatMap((a) => acik.find((x) => x.anahtar === a) ?? []);
}

// Kayda giden liste: ekrandaki yeni sıra, ardından kişinin şu an göremediği ama programda duran seçimleri. Kalkmış anahtar atılır.
export function kaydedilecek(eski: readonly string[] | null, gorunen: readonly string[], yeni: readonly string[], bilinen: ReadonlySet<string>, sinir: number): string[] {
  const gizli = (eski ?? []).filter((a) => bilinen.has(a) && !gorunen.includes(a) && !yeni.includes(a));
  return [...yeni, ...gizli].slice(0, sinir);
}

// Kişinin ekranı: seçimi, seçmediyse rollerinin hazır dizilimi. Panel ve masaüstü penceresi aynı dizilimi çizer.
export interface WidgetSecimi { secim: readonly string[] | null; tuslar: readonly string[] | null; genis: readonly string[] }
export interface Dizilim { cizilen: WidgetTanimi[]; akislar: readonly Akis[]; genisler: ReadonlySet<string>; tuslar: Komut[]; tusSecenekleri: Komut[] }
export function dizilimKur({ roller, widgetlar, akislar = [], komutlar, secim }: {
  roller: readonly RolGorunumu[]; widgetlar: readonly WidgetTanimi[]; akislar?: readonly Akis[]; komutlar: readonly Komut[]; secim: WidgetSecimi;
}): Dizilim {
  const secenekler = tusSecenekleri(roller, komutlar);
  return {
    akislar,
    cizilen: cizilecekler(secim.secim, hazirWidgetlar(roller, widgetlar), widgetlar),
    // null: kişi hiç seçmedi; o durumda genis okunmaz, genişliği kaynağın bildirimi verir.
    genisler: new Set(secim.secim === null ? widgetlar.filter((w) => w.genis).map((w) => w.anahtar) : secim.genis),
    tuslar: cizilecekler(secim.tuslar, secenekler.slice(0, EN_COK_TUS).map((k) => k.anahtar), komutlar.filter((k) => k.kisa !== undefined)).slice(0, TUS_SINIRI),
    tusSecenekleri: secenekler,
  };
}

// Şeritte ve küçük masaüstü penceresinde duran sayılar. Tek sayı vermeyen mini pano oraya çıkmaz.
const SERIT_SAYISI = 3;
export const seritWidgetlari = (cizilen: readonly WidgetTanimi[], enCok = SERIT_SAYISI): WidgetTanimi[] => cizilen.filter((w) => w.mini === undefined || w.mini.serit !== undefined).slice(0, enCok);

// Masaüstü penceresi herkesin göreceği yerdedir: yalnız kaynağı izin veren widget çıkar, dikkat listesi kaynak kaynak süzülür.
const masaustuneCikar = (k: { masaustu?: Masaustu }): boolean => k.masaustu === 'evet' || k.masaustu === 'sade';
export const masaustuWidgetlari = (cizilen: readonly WidgetTanimi[]): WidgetTanimi[] => cizilen.flatMap((w) => {
  if (w.mini !== undefined) return masaustuneCikar(w.mini) ? [w] : [];
  const kaynaklar = w.kaynaklar.filter(masaustuneCikar);
  return kaynaklar.length === 0 ? [] : [{ ...w, kaynaklar }];
});
// "sade" kaynağın kalemi yalnız adsız başlığıyla çıkar; adsız hâli bildirilmemişse hiç çıkmaz.
export const masaustuKalemleri = (kaynak: Pick<AnaSayfaKaynagi, 'masaustu'>, kalemler: readonly IsKalemi[]): readonly IsKalemi[] =>
  (kaynak.masaustu === 'evet' ? kalemler
    : kaynak.masaustu === 'sade' ? kalemler.flatMap((k) => (k.sade === undefined ? [] : [{ ...k, baslik: k.sade, ayrinti: null, neden: null }])) : []);

export function kaydir(liste: readonly string[], anahtar: string, yon: -1 | 1): string[] {
  const i = liste.indexOf(anahtar);
  const j = i + yon;
  if (i < 0 || j < 0 || j >= liste.length) return [...liste];
  const yeni = [...liste];
  yeni.splice(i, 1);
  yeni.splice(j, 0, anahtar);
  return yeni;
}

export function yerineBirak(liste: readonly string[], anahtar: string, hedef: string): string[] {
  const j = liste.indexOf(hedef);
  if (!liste.includes(anahtar) || j < 0 || anahtar === hedef) return [...liste];
  const yeni = liste.filter((a) => a !== anahtar);
  yeni.splice(j, 0, anahtar);
  return yeni;
}

// Tuşun köşesindeki sayı yalnız ekranda zaten okunan veriden gelir; kaynak ekranda değilse ya da sayı yoksa null, sıfır yazılmaz.
export function tusSayisi(sayac: Komut['sayac'], veriler: ReadonlyMap<string, KaynakVerisi>): number | null {
  const veri = sayac === undefined ? undefined : veriler.get(sayac.kaynak);
  if (veri === undefined || veri === null) return null;
  const kalemler = (veri as readonly IsKalemi[]).filter((k) => sayac?.kalem === undefined || k.anahtar === sayac.kalem);
  const toplam = kalemler.reduce((t, k) => t + (k.adet ?? 1), 0);
  return toplam > 0 ? toplam : null;
}

// Panelin hiç çizilmediği sayfalar: aynı bilgi ekrandadır (Ana sayfa) ya da ekran tek işe ayrılmıştır (terminal, eski ara pencere).
// Okut kendi penceresidir, panelin üstünde açılır.
const PANELSIZ = ['/uretim-terminali', '/profil/mini-pano'];
// Kokpit ve Motor tahtası bütün alanı kullanır: şerit çizilmez, panel menüden ve kısayolla açılır.
const SERITSIZ = ['/plan', '/plan/kokpit', '/plan/plan'];
const altinda = (yol: string, kok: string) => yol === kok || yol.startsWith(`${kok}/`);
export type PanelYeri = 'yok' | 'seritsiz' | 'tam';
export function panelYeri(yol: string): PanelYeri {
  if (yol === '/' || PANELSIZ.some((k) => altinda(yol, k))) return 'yok';
  return SERITSIZ.includes(yol) ? 'seritsiz' : 'tam';
}
// Tek işe ayrılmış ekranda masaüstü penceresi kendiliğinden geri açılmaz.
export const tekIsEkraniMi = (yol: string): boolean => PANELSIZ.some((k) => altinda(yol, k));
