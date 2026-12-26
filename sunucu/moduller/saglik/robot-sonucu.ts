import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { robotSonucuDosyasiSemasi, type RobotSonucuCevabi, type RobotSonucuDosyasi } from '#paylasilan/sozlesme/robot-sonucu.ts';

const KOK = fileURLToPath(new URL('../../../', import.meta.url));

export const ROBOT_SONUCU_DOSYASI = 'robot-sonucu.json';

// Tanınmayan alan, sayılarla çelişen karar ya da bozuk metin sonucu güvenilmez kılar: null, "okunamadı" sayılır.
export function robotSonucuCoz(metin: string): RobotSonucuDosyasi | null {
  try {
    const s = robotSonucuDosyasiSemasi.safeParse(JSON.parse(metin));
    return s.success ? s.data : null;
  } catch {
    return null;
  }
}

const buSurumMu = (kosu: string | null, calisan: string | null): boolean | null => (kosu === null || calisan === null ? null : calisan.startsWith(kosu));

export async function robotSonucu(calisan: string | null, kok: string = KOK): Promise<RobotSonucuCevabi> {
  let metin: string;
  try {
    metin = await readFile(path.join(kok, ROBOT_SONUCU_DOSYASI), 'utf8');
  } catch (hata) {
    return { hal: (hata as NodeJS.ErrnoException).code === 'ENOENT' ? 'yok' : 'okunamadi', calisan, kosular: [] };
  }
  const dosya = robotSonucuCoz(metin);
  if (dosya === null) return { hal: 'okunamadi', calisan, kosular: [] };
  return { hal: 'var', calisan, kosular: dosya.kosular.map((k) => ({ ...k, buSurum: buSurumMu(k.commit, calisan) })) };
}
