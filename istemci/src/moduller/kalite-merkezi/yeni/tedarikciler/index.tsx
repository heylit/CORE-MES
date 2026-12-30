import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { tedarikciRiski } from '../kurallar.ts';
import { TedarikciKarnesi } from './Karne.tsx';

export const Tedarikciler = (ozellikler: EkranOzellikleri) => <TedarikciKarnesi {...ozellikler} />;

export const TedarikcilerSayaci: KmSayaci = (v) => ({ n: v.sup.filter((s) => tedarikciRiski(s, v.ncr).length > 0).length, kotu: false });
