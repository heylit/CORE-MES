import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';

// 4644: Kalite işleri tek tablodadır; her satır bir kategoriye düşer ve tablonun çipleri kategoriye göre süzer. Sıra çiplerin sırasıdır:
// önce üretimi ve girişi durduran kararlar, sonra cihaz, kayıt ve hazırlık işleri.
export const KATEGORILER = [
  { anahtar: 'kurul', ad: 'Kurul imzası', simge: 'users' },
  { anahtar: 'ilk-parca', ad: 'İlk parça', simge: 'check' },
  { anahtar: 'olcum', ad: 'Ölçüm', simge: 'eye' },
  { anahtar: 'ayrilan', ad: 'Ayrılan parça', simge: 'layers' },
  { anahtar: 'hatali', ad: 'Hatalı parça', simge: 'alert' },
  { anahtar: 'gkk', ad: 'GKK', simge: 'clipboard-check' },
  { anahtar: 'kalibrasyon', ad: 'Kalibrasyon', simge: 'ruler' },
  { anahtar: 'urun-karari', ad: 'Ürün kararı', simge: 'box' },
  { anahtar: 'dof', ad: 'DÖF', simge: 'wrench' },
  { anahtar: 'form', ad: 'Form onayı', simge: 'edit' },
  { anahtar: 'belge', ad: 'Belge', simge: 'tag' },
  { anahtar: 'lot-kabul', ad: 'Lot kabul', simge: 'scan' },
  { anahtar: 'hazirlik', ad: 'Hazırlık', simge: 'cube' },
] as const satisfies readonly { anahtar: string; ad: string; simge: SimgeAdi }[];

export type KategoriAnahtari = (typeof KATEGORILER)[number]['anahtar'];
export type Kategori = (typeof KATEGORILER)[number];

export const kategori = (a: KategoriAnahtari): Kategori => KATEGORILER.find((k) => k.anahtar === a)!;

export const TUMU = 'tumu';

// Çipler: Tümü ve yalnız satırı olan kategoriler, sayılarıyla (boş kategori çipi süzülünce boş tablo verirdi). Kaynağı gelmeyen kategorinin
// ve toplamın sayısı yazılmaz.
export function kategoriCipleri(satirlar: readonly { kategori: KategoriAnahtari }[], sayisiBilinmeyen: ReadonlySet<KategoriAnahtari> = new Set()): { deger: string; baslik: string; simge: SimgeAdi }[] {
  const sayi = new Map<KategoriAnahtari, number>();
  for (const s of satirlar) sayi.set(s.kategori, (sayi.get(s.kategori) ?? 0) + 1);
  return [
    { deger: TUMU, baslik: sayisiBilinmeyen.size > 0 ? 'Tümü' : `Tümü ${String(satirlar.length)}`, simge: 'list' },
    ...KATEGORILER.filter((k) => sayi.has(k.anahtar)).map((k) => ({ deger: k.anahtar, baslik: sayisiBilinmeyen.has(k.anahtar) ? k.ad : `${k.ad} ${String(sayi.get(k.anahtar))}`, simge: k.simge })),
  ];
}
