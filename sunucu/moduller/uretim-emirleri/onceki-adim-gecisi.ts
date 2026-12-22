import type { Db } from '#cekirdek/db.ts';
import type { OncekiAdimKurali } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { TerminalKuraliAyari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { adimOnculleri, TESLIMSIZ_BASLATMA_UYARISI } from './kurallar.ts';
import { isEmirleriGetir, kuralGecisiEkle } from './sorgular.ts';

// 4697 (kullanıcı 22.12): sonraki adım, önceki adımın hatalı/rework'teki ya da teslim alınmamış parçası varken başlar mı. Uyarıyla geç ile
// Direkt geç aynı izi yazar; fark yalnız operatöre dönen uyarıdır.
const AYAR = {
  'onceki-hatali': 'uretim-emirleri.onceki-hatali-gecisi',
  'onceki-teslim': 'uretim-emirleri.onceki-teslim-gecisi',
} as const satisfies Record<OncekiAdimKurali, TerminalKuraliAyari>;
type Kip = 'durdur' | 'uyar' | 'direkt';

// Tanıma uymayan saklı değer okunmaz (ayarlar atar), başlatma yazılmaz: satır kendiliğinden gevşemez.
export async function oncekiAdimKipi(db: Db, kural: OncekiAdimKurali): Promise<Kip> {
  const d = await sistemAyariOku(db, AYAR[kural]);
  return d === 'uyar' || d === 'direkt' ? d : 'durdur';
}

export interface OncekiAdimIzi { uretimEmriId: number; isEmriId: number; kisiId: number }

// gecti false: ayar Durdur, çağıran reddeder ve iz yazılmaz. Geçişte iz başlatmayla aynı işlemdedir.
export async function oncekiAdimGec(db: Db, kural: OncekiAdimKurali, metin: string, iz: OncekiAdimIzi): Promise<{ gecti: boolean; uyari: string | null }> {
  const kip = await oncekiAdimKipi(db, kural);
  if (kip === 'durdur') return { gecti: false, uyari: null };
  await kuralGecisiEkle(db, { ...iz, kural, kip: 'gec', eylem: 'baslat', gerekce: null, ayrinti: metin.slice(0, 1000), makineIdleri: [] });
  return { gecti: true, uyari: kip === 'uyar' ? metin : null };
}

// Stok, kartsız başlatmayı reddetmeden önce sorar. Yalnız öncülü olan adımda geçer: ilk adımın hammaddesi kartsız başlatma kuralında kalır.
export async function teslimsizBaslatmaGec(db: Db, iz: OncekiAdimIzi): Promise<{ gecti: boolean; uyari: string | null }> {
  const hepsi = await isEmirleriGetir(db, [iz.uretimEmriId]);
  const adim = hepsi.find((i) => i.id === iz.isEmriId);
  if (adim === undefined || adimOnculleri(hepsi, adim).length === 0) return { gecti: false, uyari: null };
  return oncekiAdimGec(db, 'onceki-teslim', TESLIMSIZ_BASLATMA_UYARISI, iz);
}
