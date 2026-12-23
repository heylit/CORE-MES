import { lazy } from 'react';
import type { KategoriAgaciTuru } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
// Başka modül ekranlarının ithal edebildiği tek dosya.
// 1480: yerleşik kalitenin yoğunluğu (g/cm³) yalnız bu modülün kalite tablosundadır; tablo büyük olduğu için ilk istekte ayrı parça
// olarak yüklenir. Aile ya da kod tabloda yoksa ya da yoğunluk yazılı değilse null.
export async function yerlesikKaliteYogunlugu(aile: string, kod: string): Promise<number | null> {
  const { FAMS } = await import('./yeni/sabitler/index.ts');
  const a = FAMS[aile];
  if (a === undefined) return null;
  for (const sinif of Object.values(a.classes)) {
    const ro = sinif.grades.find((g) => g.kod === kod)?.p?.ro;
    if (typeof ro === 'number' && Number.isFinite(ro) && ro > 0) return ro;
  }
  return null;
}

// 3321-2: 3D Atölyesi Ham kartının Malzeme seçimi. Yerleşik kaliteler aile ve sınıf sırasıyla; sinif "aile/sinif" anahtarıdır (sunucunun
// kesme katsayısı tablosu bu anahtarla bakar). Yoğunluk yazılı değilse null. Tablo ilk istekte ayrı parça olarak yüklenir.
export interface KaliteSecenegi { aile: string; aileAdi: string; sinif: string; sinifAdi: string; kod: string; ad: string; yogunluk: number | null }
export async function yerlesikKaliteSecenekleri(): Promise<KaliteSecenegi[]> {
  const { FAMS } = await import('./yeni/sabitler/index.ts');
  return Object.entries(FAMS).flatMap(([aile, a]) => Object.entries(a.classes).flatMap(([sinif, c]) => c.grades.map((g) => {
    const ro = g.p?.ro;
    return {
      aile, aileAdi: a.ad, sinif: `${aile}/${sinif}`, sinifAdi: c.ad, kod: g.kod, ad: g.ad,
      yogunluk: typeof ro === 'number' && Number.isFinite(ro) && ro > 0 ? ro : null,
    };
  })));
}

// 2465 (2459 a): kategori ağacının "Malzemeler'de düzenle" bağlantısı, türün Malzeme ayarları bölümü. Hizmet grupları yerleşiktir,
// ayarda düzenlenmez: null (bağlantı çizilmez). Yol sabit yazılır; ekran parçalarını yüklememek için sekmeler ithal edilmez (test denetler).
export function kategoriAgaciDuzenleYolu(tur: KategoriAgaciTuru): string | null {
  const bolum = KATEGORI_DUZENLEME_BOLUMU[tur];
  return bolum === null ? null : `/malzemeler/ayarlar?${new URLSearchParams({ bolum }).toString()}`;
}
const KATEGORI_DUZENLEME_BOLUMU: Readonly<Record<KategoriAgaciTuru, string | null>> = { hammadde: 'aile', sarf: 'sarf', demirbas: 'db', hizmet: null };

// 3215 c: hammaddenin biçim ve ölçüsünden ölçülü kesit çizimi (mal kabul); çizim parçası ilk kullanımda yüklenir, Suspense içinde kullanılır.
export const MalzemeKesiti = lazy(() => import('./yeni/olcu-modeli/KesitGorunumu.tsx').then((m) => ({ default: m.KesitGorunumu })));

// 3706-2: hizmet, sarf ve demirbaş kartının türe özel alanları föyün satırlarıyla (grup, çeşit, yön, standart, çeşit alanları ...). Satın alma
// kartın kaydını sunucudan kısaltılmış alır; adlar ve görünür alanlar bu modülün tanımlarındandır. Parça ilk kullanımda yüklenir. Yerleşik
// tanımlarla kurulur (hizmet grupları zaten yerleşiktir); Ayarlar'da değiştirilmiş sarf ve demirbaş kategori adları bu satırlara yansımaz.
export interface KartKaydiKisaltmasi {
  tur: string; g: Record<string, unknown>; com: { ad: string | null; kod: string | null; birim: string | null; sertifika: string[] };
}
export async function kartAyrintiSatirlari(kart: KartKaydiKisaltmasi): Promise<{ ad: string; deger: string }[]> {
  const [{ kuralBaglami, foyVerisi }, { ortamKur }, { malzemeYetkisi }] = await Promise.all([
    import('./yeni/kurallar/index.ts'), import('./yeni/veri.ts'), import('./yeni/yetki.ts'),
  ]);
  const ortam = ortamKur({ surumler: { malzeme: null, operasyonlar: null, genel: null }, malzeme: null, operasyonlar: null, operasyonTipleri: [], genel: null, dortGoz: false, rol: '', ayarYazabilir: false } as never);
  const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 0, ad: '' }, birim: 'met', yetki: malzemeYetkisi(() => false, ortam) });
  const kayit = { tur: kart.tur, g: kart.g, bom: [], ops: [], opts: {}, ov: {}, extra: [], stds: [], com: { kod: kart.com.kod ?? '', ad: kart.com.ad ?? '', std: '', ted: '', birim: kart.com.birim ?? '', sertifika: kart.com.sertifika, not: '' }, onay: { durum: 'aktif' } };
  const kod = kart.com.kod ?? '';
  // Tedarikçiye giden formda yalnız teknik tanım görünür: alış, garanti, bakım, kalibrasyon, depo ve tedarik tipi ile serbest açıklama satırları atılır.
  const KAPALI_BOLUM = new Set(['Satın alma ve garanti', 'Bakım ve kalibrasyon', 'Belgeler ve notlar', 'Özet ve kayıt', 'Kod ve açıklamalar']);
  const KAPALI_SATIR = new Set(['Kod', 'Ad', 'Tedarik tipi', 'Depo yeri', 'Sipariş noktası', 'Tedarikçi', 'Notlar', 'ERP kodu', 'Bakım (sonraki)', 'Kalibrasyon (sonraki)', 'Garanti bitiş']);
  // Seçim değerleri Türkçe adıyla gösterilir, standart kodu parantezde kalır ("Hidrojen gevrekliği giderme (ISO 9588)").
  const { standartAdlari, standartEtiketi } = await import('./yeni/standart-adlari.ts');
  const adlar = standartAdlari(null);
  const trAd = new Map<string, string>();
  for (const v of Object.values(kart.g).flatMap((x) => (Array.isArray(x) ? x : [x]))) {
    const a = typeof v === 'string' ? adlar[v] : undefined;
    const standartKodu = a?.en ?? a?.astm;
    if (typeof v === 'string' && standartKodu !== undefined && standartKodu !== v) trAd.set(standartEtiketi(v, adlar, null), `${v} (${standartKodu})`);
  }
  const turkce = (deger: string): string => trAd.get(deger) ?? deger.split(', ').map((x) => trAd.get(x) ?? x).join(', ');
  return foyVerisi(kayit as never, b).bolumler.filter((bolum) => !KAPALI_BOLUM.has(bolum.baslik)).flatMap((bolum) => bolum.satirlar)
    .filter((s) => s.deger.trim() !== '' && s.deger !== '—' && !KAPALI_SATIR.has(s.ad) && !/^Açıklama \d/.test(s.ad) && s.deger !== kod)
    .map((s) => ({ ad: s.ad, deger: turkce(s.deger) }));
}

// 4463: malzeme seçicilerinin "Logo'da" bölümü ve alma penceresi; ilk kullanımda ayrı parça olarak yüklenir, Suspense içinde kullanılır.
export const LogoSecimBolumu = lazy(() => import('./LogoSecimBolumu.tsx').then((m) => ({ default: m.LogoSecimBolumu })));
export const LogoAlmaPenceresi = lazy(() => import('./LogoSecimBolumu.tsx').then((m) => ({ default: m.LogoAlmaPenceresi })));
export type { AlinacakLogoKarti } from './LogoMalzemeGecisi.tsx';
// main.tsx bunu ortak seçici yuvasına kurar (malzemeLogoParcalariniKur); testler de aynı nesneyi kurar.
// 4540: Logo'dan gelen belgenin CORE'da kartı olmayan kalemi için CORE'a al ve Eşleştir.
export const LogoKalemEylemleri = lazy(() => import('./LogoKalemEylemleri.tsx').then((m) => ({ default: m.LogoKalemEylemleri })));
// 4763: Logo'dan gelen belgelerin CORE'da olmayan malzemelerini birlikte ekle.
export const LogoTopluKalemler = lazy(() => import('./LogoTopluKalemler.tsx').then((m) => ({ default: m.LogoTopluKalemler })));
export const MALZEME_LOGO_PARCALARI = { Bolum: LogoSecimBolumu, AlmaPenceresi: LogoAlmaPenceresi, KalemEylemleri: LogoKalemEylemleri, TopluKalemler: LogoTopluKalemler };
