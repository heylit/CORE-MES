import type { Db } from '#cekirdek/db.ts';
import { type OperatorUyarisi, operatorUyariAyari } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';

// 4672 (karar 21.12 madde 3 a): uyarı kaynakta süzülür; kapalı uyarının metni hiç dönmez. Yalnız metni süzer, davranışa dokunmaz.
export const operatorUyarisiAcik = async (db: Db, u: OperatorUyarisi): Promise<boolean> => (await sistemAyariOku(db, operatorUyariAyari(u))) === true;
export const gorunurUyari = async (db: Db, u: OperatorUyarisi, metin: string | null): Promise<string | null> =>
  (metin === null || !(await operatorUyarisiAcik(db, u)) ? null : metin);
