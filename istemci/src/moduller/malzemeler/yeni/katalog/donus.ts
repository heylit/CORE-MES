import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import type { FiltreSecimi } from './liste.ts';

// Katalogdan malzeme sayfasına geçerken liste durumu (arama, süzgeç, sıra, sayfa) burada bekler; karttan doğrudan kataloga dönülünce
// (Katalog sekmesi, üst çubuktaki Geri) liste aynı yerde açılır. Yalnız bellektedir: başka sayfadan gelen katalog temiz açılır.
export interface KatalogDurumu {
  ara: string;
  sec: FiltreSecimi;
  sayfa: number;
  siralama: Siralama | null;
  // Basılan kart: dönüşte liste onun satırında açılır.
  acilan: string;
}

// Süzülmüş ve sıralı bütün liste (yalnız görünen sayfa değil): malzeme sayfasının önceki ve sonraki okları bu sırada gezer. Dönüşte
// silinen liste durumundan ayrıdır; kart başka yoldan açılsa da listedeyse oklar çalışır.
let gezilen: readonly string[] = [];

export interface KartKomsulari { onceki: string | null; sonraki: string | null; sira: number; toplam: number }
// Kart listede yoksa null. varMi: gezerken silinen kart atlanır.
export function kartKomsulari(kimlik: string, varMi: (kimlik: string) => boolean): KartKomsulari | null {
  const l = gezilen.filter((k) => k === kimlik || varMi(k));
  const i = l.indexOf(kimlik);
  return i < 0 ? null : { onceki: l[i - 1] ?? null, sonraki: l[i + 1] ?? null, sira: i + 1, toplam: l.length };
}

// Kart değişince ekran baştan kurulur; klavyeyle gezenin odağı bastığı okta kalsın diye son yön burada bekler, bir kez okunur.
export type OkYonu = 'onceki' | 'sonraki';
let basilanOk: OkYonu | null = null;
export const okaBasildi = (yon: OkYonu): void => { basilanOk = yon; };
export function basilanOkuAl(): OkYonu | null {
  const yon = basilanOk;
  basilanOk = null;
  return yon;
}

let bekleyen: KatalogDurumu | null = null;
let donusIstendi = false;
let kartAcik = false;

export function katalogDurumunuSakla(d: KatalogDurumu, liste: readonly string[]): void {
  gezilen = liste;
  bekleyen = d;
  donusIstendi = false;
}

// Saklanan durum, kart sayfasından geçmeden açılan katalogda da kullanılsın (toplu ekleme süzülmüş kataloğa gider).
export function katalogaDonuluyor(): void {
  donusIstendi = true;
}

// Malzeme sayfası açık olduğu sürece true. Yerine açılan katalog, sayfa kalkmadan önce çizildiği için onu hâlâ açık görür.
export const kartSayfasiAcik = (acik: boolean): void => { kartAcik = acik; };

// Bir kez okunur: ikinci açılış temizdir.
export function katalogDurumunuAl(): KatalogDurumu | null {
  const d = kartAcik || donusIstendi ? bekleyen : null;
  bekleyen = null;
  donusIstendi = false;
  return d;
}
