import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import { gonderilemiyorMetni } from '#paylasilan/logo-baglanti-metni.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { gonderilemiyorDurumu } from './kurallar.ts';
import { gonderimNobeti } from './sorgular.ts';
import { BEKLEME_NEDENLERI } from './servis.ts';
import type { TxAcan } from './servis.ts';

// 4112: saatte bir, Logo'ya ulaşılamadan bekleyen belge var mı ve ne zamandır. Süren kesinti işin hatası olur: sistem sağlığı uyarısında
// ve Windows olay günlüğünde metniyle görünür; Bağlantı izleme aynı durumu ekranın üstünde gösterir. Bildirim gönderilmez (4112 b).
export const GONDERIM_NOBETI_ARALIGI_MS = 60 * 60_000;

// Köprü değişkeni yoksa ya da bağlantı kapalıysa gönderim beklenmez; iş öteki Logo işleriyle aynı nedenle bekler.
export async function gonderimNobetiIsi(vt: TxAcan, kopruTanimli: boolean, simdi: () => Date = () => new Date()): Promise<IsBekliyor | undefined> {
  if (!kopruTanimli) return isBekliyor(BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
  const d = await vt.tx(async (db) => {
    if ((await sistemAyariOku(db, 'logo.baglanti')) !== true) return 'kapali' as const;
    return gonderilemiyorDurumu(await gonderimNobeti(db), simdi());
  });
  if (d === 'kapali') return isBekliyor(BEKLEME_NEDENLERI.kapali);
  if (d !== null) throw new Error(gonderilemiyorMetni(d));
  return undefined;
}
