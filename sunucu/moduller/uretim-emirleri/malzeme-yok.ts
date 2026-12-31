import type { Db } from '#cekirdek/db.ts';
import type { TerminalEtkiAyari } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { elleKanalindaMi, elleMalzemeYokGec, elleMalzemeYokGecer } from './kural-gecisi.ts';
import { operatorTerminalSayimiMi } from './servis.ts';
import { type KuralGecisiEylemi, kuralGecisiEkle } from './sorgular.ts';

// 4390 (kullanıcı 11.12): sayımda istasyonda yetmeyen girdinin (hammadde ya da önceki adımın parçası) geçişi. Elle girişte elle
// satırı (4275 D2c), Üretim Terminali'nde terminal satırı okunur; iki satır birbirini okumaz. Öteki yollar (SmartES, tezgâh, kaynaksız)
// geçmez: karar 3340 reddi sürer. 4719: tek istisna, eksiğin istasyonda duran başka emrin parçası olmasıdır.
const TERMINAL_MALZEME_YOK = 'uretim-emirleri.terminal-malzeme-yok' satisfies TerminalEtkiAyari;

// Yalnız Uyarır geçer. Satır yoksa kurulum varsayılanı Uyarır'dır (kullanıcı 11.12); tanıma uymayan saklı değer ('sor' gibi) okunamaz,
// sayım yazılmaz (ayar ilkesi).
export const terminalMalzemeYokGecer = async (db: Db): Promise<boolean> => (await sistemAyariOku(db, TERMINAL_MALZEME_YOK)) === 'gec';

// Uyarı metni için: sayım, malzeme istasyonda yokken bu kanalda yazılır mı? Elle girişte elle satırı, öteki yolda terminal satırı söyler.
export const malzemeYokkenYazilir = async (db: Db): Promise<boolean> => (elleKanalindaMi(db) ? elleMalzemeYokGecer(db) : terminalMalzemeYokGecer(db));

export interface MalzemeYokIzi { uretimEmriId: number; isEmriId: number | null; kisiId: number; eylem: Extract<KuralGecisiEylemi, 'sayim' | 'hurda'> }

// 'elle': engel elle girişin listesine girdi (iz giriş sonunda yazılır). 'terminal': iz aynı işlemde 'gec' kipiyle yazıldı (izsiz geçiş
// yok); çağıran operatöre uyarı döner. 'makine': makineden gelen sayım (4719), iz yine yazılır. null: geçilmez, çağıran reddeder.
// kaliteKarari (4694): hatalı parçanın kabul ya da hurda kararı operatörün saydığı aynı parçayı yazar; onun geçtiği yerde karar durmaz.
export async function malzemeYokGec(
  db: Db, metin: string, iz: MalzemeYokIzi, g: { kaliteKarari?: boolean; baskaEmrinParcasi: () => Promise<boolean> },
): Promise<'elle' | 'terminal' | 'makine' | null> {
  if (elleKanalindaMi(db)) return elleMalzemeYokGec(db, metin) ? 'elle' : null;
  const terminal = g.kaliteKarari === true || operatorTerminalSayimiMi(db);
  if (!(terminal ? await terminalMalzemeYokGecer(db) : await g.baskaEmrinParcasi())) return null;
  await kuralGecisiEkle(db, { ...iz, kural: 'malzeme-yok', kip: 'gec', gerekce: null, ayrinti: metin.slice(0, 1000), makineIdleri: [] });
  return terminal ? 'terminal' : 'makine';
}
