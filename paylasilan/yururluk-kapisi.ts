import type { FarkSatiri } from './icerik-farki.ts';

// 4952: NC programı, PFMEA, kontrol planı ve markalama tanımı yürürlüğe girerken Değişiklik Yönetimi'ne sorulur. Sahibi modüller o modülü
// ithal edemez (o onları ithal eder); sözleşme burada durur, bağı sunucu/kablolama kurar. Bağ yoksa kapı açıktır.
export interface BelgeKapisiGirdisi {
  tur: 'nc-programi' | 'pfmea' | 'kontrol-plani' | 'markalama-tanimi';
  malzemeId: number;
  // NC programı ve markalamada kaydın kimliği, PFMEA ve kontrol planında parçanın yayın numarası.
  revizyonId: number;
  // Kimliği değişmeden sürümlenen türde yeni sürüm; ötekilerde null.
  surum: number | null;
  // Bununla yürürlükten inen kayıtlar. Sürümlenen türde kaydın kendisi: öteki sürümleri iner.
  inenIdler: readonly number[];
  etiket: string;
  eskiEtiket: string | null;
  kisiId: number;
  // Kişi uyarıyı gördü ve sürdürdü.
  emirsizOnay: boolean;
  // Yalnız kayıt gerekince hesaplanır.
  degisenler: () => Promise<readonly FarkSatiri[]>;
}
// Yazımdan sonra, aynı işlemde sorulur; geçmezse fırlatır ve yazım geri alınır, iletisi kullanıcıya gider.
export type BelgeKapisi<Db> = (db: Db, g: BelgeKapisiGirdisi) => Promise<void>;
