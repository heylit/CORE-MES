import type { Db } from '#cekirdek/db.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { robotSonucu } from './robot-sonucu.ts';
import { stokUyusmazligiSayisi } from './sorun/stok-uyusmazligi.ts';
import { surecYazici } from './sorun/servis.ts';

// Dosya kurulum paketiyle gelir, sunucu yeniden açılmadan değişmez.
let robot: { calisan: string | null; sonuc: Promise<RobotSonucuCevabi> } | null = null;
function surecRobotSonucu(): Promise<RobotSonucuCevabi> {
  const calisan = surecYazici.calisan().commit;
  if (robot === null || robot.calisan !== calisan) robot = { calisan, sonuc: robotSonucu(calisan) };
  return robot.sonuc;
}

export const dusenKosuSayisi = (r: RobotSonucuCevabi): number => r.kosular.filter((k) => k.buSurum === true && k.karar === 'kaldi').length;

// Testler sekmesinin sayısı: bu sürümde başarısız robot denemeleri ve, yetkisi olana, tutmayan stok satırları.
export async function testSayisi(db: Db, islemler: readonly string[]): Promise<number> {
  const stok = islemler.includes('stok.eksi-onayla') ? await stokUyusmazligiSayisi(db) : null;
  return dusenKosuSayisi(await surecRobotSonucu()) + (stok ?? 0);
}
