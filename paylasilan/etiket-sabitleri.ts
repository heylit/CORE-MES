// Etiket Merkezi'nin zod taşımayan sabitleri: istemci değer olarak ithal eder (sözleşme dosyası yalnız tip olarak).
// 2929 a: refakat kartı varsayılan iki kopya basılır (biri lotla gider, biri kaynakta kalır); bekleyen sayacı, doğrudan basım ve
// Etiket bas aynı sayıyı kullanır.
export const REFAKAT_KOPYA_SAYISI = 2;

// Etiket Merkezi adresi en çok bu kadar kimlik kabul eder (sözleşmedeki EN_COK_KAYIT); fazlası parça parça açılır.
export const ETIKET_MERKEZI_SINIRI = 200;
export type EtiketKaynagi = 'konum' | 'lot' | 'mal-kabul' | 'malzeme' | 'hatali-parca' | 'kalite-durum' | 'teslim';
// Stok, atölye ve ortak arayüz Etiket Merkezi'ni aynı adresle açar: kayıtlar adresle gider, ekran kendi seçimini kurar.
export const etiketMerkeziAdresi = (tur: EtiketKaynagi, idler: readonly number[]): string =>
  `/etiket-merkezi?tur=${tur}&id=${[...new Set(idler)].slice(0, ETIKET_MERKEZI_SINIRI).join(',')}`;

// Hatalı parça etiketi isteyen kayıt: kararı bekleyen, rework, hurda ve red. Tamamı kabul edilen parça hattına döner, etiketi sökülür; bir kısmı
// kabul edildiyse eski etiketteki adet geçersizdir, ayrılan da etiket alır (4877).
const HATALI_ETIKETLI_KARAR: ReadonlySet<string> = new Set(['rework', 'hurda', 'red']);
export const etiketliHataliKarari = (karar: string | null, bolunenKayitId?: number | null): boolean => karar === null || bolunenKayitId != null || HATALI_ETIKETLI_KARAR.has(karar);

// 5678: kararla durumu değişen parçanın basılacak etiketi. tur ve id Etiket Merkezi'nin kayıt türü ve kimliğidir; ad ekranda parçayı ayırır.
export const KARAR_ETIKETI_TURLERI = ['hatali-parca', 'kalite-durum', 'teslim'] as const;
export interface KararEtiketi { tur: (typeof KARAR_ETIKETI_TURLERI)[number]; id: number; ad: string }

interface EtiketliHatali {
  id: number; karar: string | null; bolunenKayitId?: number | null | undefined; uretimEmri: { emirNo: string };
  lot?: { karantina: string | null } | undefined; sonraki?: { teslimId?: number | undefined; reddiBozuldu?: boolean | undefined } | null | undefined;
}
// Hatalı kaydın bugünkü kâğıdı. Tamamı kabul edilen parça lotuna döner: yoldaysa kâğıdı teslim etiketidir, ulaştıysa sağlamlarınkidir (null).
// Reddi sonradan bozulan kaydın kâğıdı stok satırının kalite etiketidir; yoldaysa yine teslim etiketi.
export function hataliKaydinEtiketi(k: EtiketliHatali): KararEtiketi | null {
  const ad = k.lot?.karantina ?? k.uretimEmri.emirNo;
  if (!k.sonraki?.reddiBozuldu && etiketliHataliKarari(k.karar, k.bolunenKayitId)) return { tur: 'hatali-parca', id: k.id, ad };
  const teslimId = k.sonraki?.teslimId;
  return teslimId === undefined ? null : { tur: 'teslim', id: teslimId, ad };
}

// 3011 a: standart dışı rulonun ölçü sınırı (mm). Ekran girişte, sözleşme sunucuda aynı sınırla denetler.
export const OZEL_OLCU_SINIRI = { enAz: 10, enCokEn: 110, enCokBoy: 300 } as const;

// PPLB komutunda kod sayfası seçen ilk satırdan (satır başında I8) sonrası tek baytla gider: yazıcı baytları tek tek okur. Komut
// dizesi ekranda okunur kalsın diye Türkçe harf dizide kendisi durur ve burada Windows-1254 baytına çevrilir; 0xFF'e kadar olan
// karakter olduğu gibi bayttır (yazıcı denemesinin başka kod sayfasıyla yazdığı satırlar). I8 taşımayan komut (ZPL) UTF-8 gider.
// Yazıcıya giden üç yol (ağ, USB, indirme) aynı baytları kullanır.
const CP1254: Readonly<Record<string, number>> = {
  Ğ: 0xd0, İ: 0xdd, Ş: 0xde, ğ: 0xf0, ı: 0xfd, ş: 0xfe, '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
};
export function komutBaytlari(komut: string): Uint8Array<ArrayBuffer> {
  const i = komut.search(/^I8,/m);
  const bas = new TextEncoder().encode(i < 0 ? komut : komut.slice(0, i));
  if (i < 0) return bas;
  const son = Uint8Array.from(komut.slice(i), (h) => { const k = h.charCodeAt(0); return k <= 0xff ? k : CP1254[h] ?? 0x3f; });
  const hepsi = new Uint8Array(bas.length + son.length);
  hepsi.set(bas);
  hepsi.set(son, bas.length);
  return hepsi;
}

export const YERLESIMLER = ['serit', 'kod-seridi', 'tam', 'buyuk', 'baslik', 'yalniz'] as const;
export type Yerlesim = (typeof YERLESIMLER)[number];
export const YERLESIM_ADLARI: Record<Yerlesim, string> = {
  serit: 'Şerit', 'kod-seridi': 'Kod şeridi', tam: 'Tam bilgi', buyuk: 'Büyük kod + az yazı', baslik: 'Kod + başlık', yalniz: 'Yalnız kod',
};

// 4871: her etiket türünün ölçü başına tek tasarımı vardır; basarken yerleşim seçilmez. Cihazda yazıcı türe değil ölçüye bağlıdır: rulo
// yazıcının içindedir. İlk sıradaki ölçü türün asıl ölçüsüdür. Anahtarların sunucuda bulunduğunu modül testi denetler.
export const ETIKET_OLCULERI = ['100x100', '100x50', '100x75', '50x25', '100x150'] as const;
export type EtiketOlcusu = (typeof ETIKET_OLCULERI)[number];
export const TUR_TASARIMLARI = {
  teslim: { '100x100': 'teslim-100x100', '100x50': 'teslim-100x50' },
  lot: { '100x100': 'malzeme-etiketi-100x100', '100x50': 'malzeme-etiketi-100x50' },
  'kalite-durum': { '100x100': 'malzeme-durum-100x100', '100x50': 'malzeme-durum-100x50' },
  'hatali-parca': { '100x100': 'hatali-parca-100x100', '100x50': 'hatali-parca-100x50' },
  'sevk-koli': { '100x100': 'sevk-koli-100x100', '100x75': 'sevk-koli-100x75' },
  malzeme: { '100x100': 'malzeme-100x100', '50x25': 'malzeme-50x25' },
  konum: { '100x100': 'konum-100x100', '100x50': 'konum-100x50', '50x25': 'konum-50x25' },
  istasyon: { '100x100': 'istasyon-100x100', '100x50': 'istasyon-100x50' },
  raf: { '100x100': 'raf-100x100', '100x50': 'raf-100x50', '50x25': 'raf-50x25' },
  refakat: { '100x150': 'refakat-100x150' },
  deneme: { '100x100': 'deneme-100x100', '100x50': 'deneme-100x50', '50x25': 'deneme-50x25' },
} as const satisfies Record<string, Partial<Record<EtiketOlcusu, string>>>;
