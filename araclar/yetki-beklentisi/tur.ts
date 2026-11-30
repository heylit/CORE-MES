import type { Islem } from '#paylasilan/islemler.ts';
import type { ROL_ADLARI } from './roller.ts';

// Bir modülün parçası: rol kodu -> o modülden rolün aldığı sayfa ve işlemler. Rolü olmayan modül rolü yazmaz.
export type RolParcasi = Readonly<Partial<Record<keyof typeof ROL_ADLARI, readonly Islem[]>>>;
