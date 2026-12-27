import type { KM_CIDDIYETLER } from './kalite-merkezi.ts';
import type { HATALI_KARARLARI } from './uretim-emirleri.ts';

// Kurulun zod taşımayan sabitleri; istemci bunları değer olarak ithal eder.
// 4877: majör ve kritik hatalı parçanın kararını kurul imzalar. Sıra yalnız sondadır: değerlendirmeler bitmeden onay imzası açılmaz.
export const HATALI_KURUL_BIRIMLERI = ['kalite', 'uretim', 'satin-alma', 'cam', 'kalite-yonetim', 'genel-mudur'] as const;
export type HataliKurulBirimi = (typeof HATALI_KURUL_BIRIMLERI)[number];
export const HATALI_KURUL_BIRIM_ADLARI: Readonly<Record<HataliKurulBirimi, string>> = {
  kalite: 'Kalite kontrol', uretim: 'Üretim', 'satin-alma': 'Satın alma', cam: 'CAD/CAM', 'kalite-yonetim': 'Müdür', 'genel-mudur': 'Genel müdür',
};
export interface KurulTanimi { degerlendiren: readonly HataliKurulBirimi[]; onaylayan: HataliKurulBirimi }
export const HATALI_KURULLARI: Readonly<Record<(typeof KM_CIDDIYETLER)[number], KurulTanimi | null>> = {
  'Minör': null,
  'Majör': { degerlendiren: ['kalite', 'uretim'], onaylayan: 'kalite-yonetim' },
  'Kritik': { degerlendiren: ['kalite', 'uretim', 'satin-alma', 'cam', 'kalite-yonetim'], onaylayan: 'genel-mudur' },
};

// Karar türü başına ayar (kalite-merkezi.kurul-<karar>): Durdur ve Uyar'da karar son imzayla, Geç'te hemen uygulanır.
export const KURUL_KIPLERI = ['durdur', 'uyar', 'gec'] as const;
export type KurulKipi = (typeof KURUL_KIPLERI)[number];
export const KURUL_HALLERI = ['bekliyor', 'onaylandi', 'reddedildi', 'geri_cekildi'] as const;
export type KurulHali = (typeof KURUL_HALLERI)[number];
export const KURUL_SATIR_HALLERI = ['uygun', 'uygun-degil', 'bekliyor', 'sirada', 'yetkilisiz', 'imzacisiz', 'imzalanmadi'] as const;

export const HATALI_KURUL_ISLEMLERI = {
  kalite: 'kalite-merkezi.kurul-kalite', uretim: 'kalite-merkezi.kurul-uretim', 'satin-alma': 'kalite-merkezi.kurul-satin-alma', cam: 'kalite-merkezi.kurul-cam',
  'kalite-yonetim': 'kalite-merkezi.kurul-kalite-yonetim', 'genel-mudur': 'kalite-merkezi.kurul-genel-mudur',
} as const satisfies Record<HataliKurulBirimi, string>;
export const HATALI_KURUL_YERINE = 'kalite-merkezi.kurul-yerine';

type Karar = (typeof HATALI_KARARLARI)[number];
// 4871: kabul edilen parçaya yeni etiket basılmaz; üstünde kalan hatalı etiketi parçayı yeniden ayırtır. Karar uygulanınca söylenir:
// minörde karar yazılırken, kurulda son imzada.
export const sokmeUyarisi = (karar: Karar): string | null => (karar === 'kabul' || karar === 'sartli_kabul' ? 'Parçadaki hatalı etiketini sökün' : null);
// 4322 a: hurda ve red emirde eksik adet bırakır.
export const eksikBirakir = (karar: Karar): boolean => karar === 'hurda' || karar === 'red';
