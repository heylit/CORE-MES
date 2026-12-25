import type { HataliKokNedeni, KmFormOlcumu, KmHataliIncelemeCevabi, KmHataliIncelemeGovdesi, KmHataliKararGovdesi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { olcumSonucu, type OlcumSatiri } from '../giris/KontrolBolumleri.tsx';

export type HataliKarari = KmHataliKararGovdesi['karar'];
export type Ciddiyet = KmHataliKararGovdesi['ciddiyet'];
type Kayit = KmHataliIncelemeCevabi['kayit'];

export const HATALI_KOKU = ['kalite-merkezi', 'hatali'] as const;
export const HATALI_ANAHTARI = [...HATALI_KOKU, 'bekleyenler'] as const;
export const HATALI_KARARLI_ANAHTARI = [...HATALI_KOKU, 'kararlilar'] as const;
export const hataliKayitAnahtari = (id: number) => [...HATALI_KOKU, 'kayit', id] as const;

// Sözleşmedeki KM_CIDDIYETLER ile aynı sıra; istemci paylaşılan sözleşmeyi yalnız tip olarak ithal eder (zod istemci paketine girmesin).
export const KOK_NEDEN_ADI: Record<HataliKokNedeni, string> = {
  takim: 'Takım', tezgah: 'Tezgah', program: 'Program', baglama: 'Bağlama', malzeme: 'Malzeme', operasyon: 'Operasyon hatası', olcum: 'Ölçüm hatası',
  belirlenemedi: 'Belirlenemedi',
};
export const hataliPdfAdresi = (id: number): string => `/api/kalite-merkezi/hatali/${String(id)}/pdf`;

export const CIDDIYETLER: readonly Ciddiyet[] = ['Kritik', 'Majör', 'Minör'];
const KARAR_SECENEKLERI: { deger: HataliKarari; baslik: string; alt: string; simge: SimgeAdi }[] = [
  { deger: 'rework', baslik: 'Rework', alt: 'Yeniden işlenir', simge: 'wrench' },
  { deger: 'kabul', baslik: 'Kabul', alt: 'Olduğu gibi', simge: 'check' },
  { deger: 'sartli_kabul', baslik: 'Şartlı kabul', alt: 'Şartla kullanılır', simge: 'alert' },
  { deger: 'hurda', baslik: 'Hurda', alt: 'Kullanılmaz', simge: 'trash' },
  { deger: 'red', baslik: 'Red', alt: 'MRB sonra', simge: 'x' },
];
// 2731 b: arşivdeki (iptal, kapanışı açık) emrin hatalı kaydında rework verilmez; sunucu da reddeder (HATALI_ARSIVDE_REWORK).
export const kararSecenekleri = (arsivde: boolean) => (arsivde ? KARAR_SECENEKLERI.filter((x) => x.deger !== 'rework') : KARAR_SECENEKLERI);
export const KARAR_ADI: Record<HataliKarari, string> = { rework: 'Rework', kabul: 'Kabul', sartli_kabul: 'Şartlı kabul', hurda: 'Hurda', red: 'Red' };
export const KARAR_TONU = { rework: 'bilgi', kabul: 'tamam', sartli_kabul: 'uyari', hurda: 'hata', red: 'hata' } as const;
export const KARAR_SONUCU: Record<HataliKarari, string> = {
  rework: 'reworke gönderildi', kabul: 'kabul edildi', sartli_kabul: 'şartlı kabul edildi', hurda: 'hurdaya ayrıldı', red: 'reddedildi',
};
// 4871: kabul edilen parçaya yeni etiket basılmaz; üstünde kalan hatalı etiketi parçayı yeniden ayırtır.
export const sokmeUyarisi = (karar: HataliKarari): string | null => (karar === 'kabul' || karar === 'sartli_kabul' ? 'Parçadaki hatalı etiketini sökün' : null);
export const eksikBirakir = (karar: HataliKarari): boolean => karar === 'hurda' || karar === 'red';
// 4019: parçanın çıktığı makine; 4019 öncesi kayıtta ya da makinesi bilinmeyen adımda yoktur, uydurulmaz.
export const makineMetni = (k: Pick<KmHataliSatiri, 'makine'>): string => (k.makine ? `${k.makine.kod} ${k.makine.ad}` : '—');

// 4988: önceki operasyonda hâlâ sayılmamış parça; kararı durdurmaz, karar veren görür.
export const sayilmayanNedeni = (s: NonNullable<Kayit['sayilmayan']>): string =>
  (s.neden !== null ? `Neden: ${s.neden}` : s.nedenYok === 'smartes' ? "SmartES'ten geldi, neden yazılmadı" : 'Neden yazılmamış');

// Karar yazılmadan önce ne olacağı.
export function kararEtkisi(karar: HataliKarari, adet: number): string {
  const a = `${String(adet)} adet`;
  return {
    rework: `${a} yeniden işlemeye döner; rework adımını planlama belirler.`,
    kabul: `${a} sağlamlara katılır, sonraki adımın beklediği adet artar.`,
    sartli_kabul: `${a} yazacağınız şartla sağlamlara katılır, stokta şartlı görünür.`,
    hurda: `${a} emirden eksilir; eksik için telafi emri açılabilir.`,
    red: `${a} emirden eksilir; malzeme kurulunun (MRB) kararını bekler.`,
  }[karar];
}

// Boş bırakılmış alan sıfır sayılmaz; kayıttaki adetten fazlası ve küsurat yazılamaz. null: geçersiz.
export function kararAdedi(yazilan: string, kayitta: number): number | null {
  const n = /^\d+$/.test(yazilan.trim()) ? Number(yazilan) : 0;
  return n >= 1 && n <= kayitta ? n : null;
}

const satir = (o: KmFormOlcumu, anahtar: string, kart: boolean): OlcumSatiri => ({
  anahtar, ad: o.ad, istenen: o.istenen ?? '', alt: o.alt ?? '', ust: o.ust ?? '', olculen: o.olculen ?? '', sonuc: o.sonuc ?? null, kart,
});
const virgullu = (d: string | null): string => d?.replace('.', ',') ?? '';
// Açık formda hazır gelen bütün ölçüler görünür, kaydedilmiş olan değeriyle gelir; kapalı formda yalnız kaydedilenler okunur.
export function olcumSatirlari(hazir: KmHataliIncelemeCevabi['hazirOlculer'], kayitli: readonly KmFormOlcumu[], acik: boolean): OlcumSatiri[] {
  if (!acik) return kayitli.map((o, i) => satir(o, String(i), false));
  const kalan = [...kayitli];
  const hazirlar = hazir.map((o): OlcumSatiri => {
    const i = kalan.findIndex((x) => x.ad === o.ad);
    const [k] = i < 0 ? [] : kalan.splice(i, 1);
    return k ? satir(k, `k:${o.ad}`, true) : { anahtar: `k:${o.ad}`, ad: o.ad, istenen: o.deger, alt: virgullu(o.alt), ust: virgullu(o.ust), olculen: '', sonuc: 'bakilmadi', kart: true };
  });
  return [...hazirlar, ...kalan.map((o, i) => satir(o, `s:${String(i)}`, false))];
}
const dolu = (o: OlcumSatiri): boolean => (o.kart ? [o.olculen] : [o.alt, o.ust, o.olculen]).some((x) => x.trim() !== '') || (o.sonuc !== null && o.sonuc !== 'bakilmadi');
const metinYa = (m: string): string | null => m.trim() || null;
export const adsizOlcumVar = (l: readonly OlcumSatiri[]): boolean => l.some((o) => !o.kart && o.ad.trim() === '' && (dolu(o) || o.istenen.trim() !== ''));

export interface IncelemeGirdisi { olcumler: readonly OlcumSatiri[]; kokNeden: KmHataliIncelemeGovdesi['kokNeden']; bulgu: string }
// Kayda ölçülen hazır satırlar ve adı yazılmış ek satırlar gider; ölçülmemiş hazır satır sınırı dolu diye ölçülmüş gibi saklanmaz.
export const incelemeGovdesi = (g: IncelemeGirdisi): Omit<KmHataliIncelemeGovdesi, 'beklenenSira'> => ({
  kokNeden: g.kokNeden, bulgu: metinYa(g.bulgu),
  olcumler: g.olcumler.filter((o) => (o.kart ? dolu(o) : o.ad.trim() !== '')).map((o) => ({
    ad: o.ad.trim(), istenen: metinYa(o.istenen), olculen: metinYa(o.olculen), alt: metinYa(o.alt), ust: metinYa(o.ust), sonuc: olcumSonucu(o) ?? 'bakilmadi',
  })),
});
export const incelemeBos = (g: Omit<KmHataliIncelemeGovdesi, 'beklenenSira'>): boolean => g.kokNeden === null && !g.bulgu && g.olcumler.length === 0;

export interface GecmisSatiri { zaman: string; kisi: string | null; ne: string }
export function gecmis(k: Kayit, incelemeler: KmHataliIncelemeCevabi['incelemeler'], ncrNo: string | null): GecmisSatiri[] {
  return [
    { zaman: k.zaman, kisi: k.kisi.ad, ne: `${String(k.adet)} adet hatalı ayırdı: ${k.hurdaNedeni.ad}` },
    ...incelemeler.map((x) => ({ zaman: x.zaman, kisi: x.kisiAd, ne: 'incelemeyi kaydetti' })),
    ...(k.karar !== null && k.kararZamani !== null
      ? [{ zaman: k.kararZamani, kisi: k.kararKisi?.ad ?? null, ne: `${KARAR_ADI[k.karar].toLocaleLowerCase('tr')} kararı verdi${ncrNo === null ? '' : `, ${ncrNo} açıldı`}` }]
      : []),
  ].sort((a, b) => a.zaman.localeCompare(b.zaman));
}
