import type { Islem } from './islemler.ts';

export interface TurDegerleri {
  boolean: boolean;
  // null "boş" demektir: değer girilmemiştir, sıfır uydurulmaz. Okuyan modül boşken ne yapacağını kendisi söyler.
  sayi: number | null;
  // Boş metin değer değildir: okuyan modül her zaman gösterecek bir metin bulur. Yalnız `bosOlabilir` tanımda boş metin
  // "girilmemiş" demektir; okuyan modül boşken ne yapacağını kendisi söyler.
  metin: string;
  // Belge numarası kalıbı (paylasilan/numara.ts); boş olamaz.
  numara: string;
  // Tanımdaki seçeneklerden birinin değeri; boş olamaz.
  secim: string;
}

export type AyarTuru = keyof TurDegerleri;

export const METIN_BICIMLERI = ['ag-araligi', 'tarih-araligi', 'lsv2-makineleri', 'mesai-penceresi', 'rol-kodlari'] as const;
export type MetinBicimi = (typeof METIN_BICIMLERI)[number];

export interface AyarSecenegi {
  deger: string;
  etiket: string;
}

interface OrtakAlanlar {
  // Ayarı okuyan modül; anahtar onun adıyla başlar.
  modul: string;
  baslik: string;
  aciklama: string;
  // Değişikliği başka kayıtlarla aynı işlemde yapılması gereken ayar (3168, raf kodlama): genel ayar ucu yazmaz, yalnız sahibi
  // modülün komutu (modulAyariDegistir) yazar. Değer, ekranda ayarın değiştirildiği yerin adıdır; Sistem Ayarları salt okunur gösterir.
  degistirenEkran?: string;
  // Genel uçtan yazmak için "ayar yazma"nın üstüne ayrıca istenen işlem (4119 yetki sertleştirmesi: güvenlik ayarlarını yalnız
  // güvenlik yöneticisi değiştirir; ayar yazma yetkisi korumayı kapatmaya yetmez).
  yazmaIslemi?: Islem;
}

export type AyarTanimi =
  | (OrtakAlanlar & { tur: 'boolean'; varsayilan: boolean })
  | (OrtakAlanlar & {
    tur: 'sayi';
    varsayilan: number | null;
    // Sınırlar dahildir. Ondalık, izin verilen en çok kesir basamağıdır (0: tam sayı).
    enAz: number;
    enCok: number;
    ondalik: number;
    // Değer bir kişinin numarasıdır: ekran sayı kutusu yerine kişi listesi gösterir, etkin kişi denetimi sahibi modüldedir.
    bicim?: 'kisi';
  })
  | (OrtakAlanlar & {
    tur: 'metin';
    varsayilan: string;
    enUzun: number;
    bosOlabilir?: true;
    // Biçimli metin sunucuda ve ekranda aynı kuralla doğrulanır (ag-araligi: paylasilan/ag-araligi.ts, tarih-araligi: paylasilan/tarih-araligi.ts,
    // mesai-penceresi ve rol-kodlari: paylasilan/mesai-penceresi.ts).
    bicim?: MetinBicimi;
  })
  // Sabit listeden tek seçim; listede olmayan değer yazılamaz. Etiket ekranda görünür, değer saklanır.
  | (OrtakAlanlar & { tur: 'secim'; varsayilan: string; secenekler: readonly AyarSecenegi[] })
  | (OrtakAlanlar & {
    tur: 'numara';
    varsayilan: string;
    // Zaman alanları ve sayaç dışında kalıpta kullanılabilen, değerini numarayı isteyen modülün verdiği alanlar.
    alanlar: readonly string[];
    // Numaranın en çok uzunluğu (ör. Logo fiş numarası 16); kalıp en uzun örneğiyle denetlenir (3399 a).
    enUzun?: number;
    // Yalnız yeni yazılan kalıba uygulanan sınır: daha uzun kalıbı saklı olan kurulum numara vermeyi sürdürür.
    yazimdaEnUzun?: number;
    // 4612 a: kalıpta bu alan varsa sayaç alanın her değeri için ayrı yürür ({FIRMA} gibi; değer 2-5 büyük harf ya da rakam).
    ayriSayacAlani?: string;
  });
