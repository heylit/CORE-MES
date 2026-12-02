import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

// 4148: yeni sürüm açılınca Logo yardımcısının açılış yenilemesini (logo-yardimci-acilis.ts) arka planda başlatır. Yalnız Windows'ta,
// güncelleyicinin kurduğu sürüm klasöründen açılan sunucuda (ana.ts); TMIV2_ORTAM'a bakılmaz (4148 B a). Her açılışta başlar: özet
// aynıysa adım bir şey yapmaz; başarısız denemenin gün sınırı ve tek koşu kilidi adımın içindedir. Kerelik ilk geçiş
// (logo-yardimci-ilk-gecis.ts) artık kendiliğinden başlamaz, elle koşulur; işaret adı o araç için burada kalır.
export const ILK_GECIS_ISARETI = 'logo-yardimci-ilk-gecis.json';
// Bu dosya her açılışta ön yüklemeyle (ortam-yukle.ts) .env okunmadan önce yüklenir: sunucu modülü ithal etmez, günlük adı burada durur.
export const YENILEME_GUNLUGU = 'logo-yardimci-yenileme.log';

type Ortamlar = Readonly<Record<string, string | undefined>>;

// Saf: açılış adımı başlamalı mı; başlamalıysa güncelleme klasörü.
export function acilisKlasoru(o: { platform: string; env: Ortamlar; kok: string; betik: string | undefined }): string | null {
  if (o.platform !== 'win32') return null;
  const dizin = o.env['TMIV2_GUNCELLEME_DIZINI']?.trim() ?? '';
  if (dizin === '' || o.betik === undefined || basename(o.betik).toLowerCase() !== 'ana.ts') return null;
  const kok = resolve(o.kok);
  if (resolve(dirname(kok)).toLowerCase() !== resolve(dizin, 'surumler').toLowerCase()) return null;
  return resolve(dizin);
}

// Sunucu açılışını hiçbir durumda bozmaz: her hata yutulur, adım yalnız güncelleme klasöründeki günlüğe yazar.
export function acilisAdiminiBaslat(kok: string): void {
  try {
    const dizin = acilisKlasoru({ platform: process.platform, env: process.env, kok, betik: process.argv[1] });
    if (dizin === null) return;
    const gunluk = openSync(join(dizin, YENILEME_GUNLUGU), 'a');
    const s = spawn(process.execPath, [join(kok, 'araclar', 'logo-yardimci-acilis.ts')], {
      cwd: kok, detached: true, stdio: ['ignore', gunluk, gunluk], windowsHide: true,
    });
    s.unref();
    closeSync(gunluk);
  } catch {
    // Klasör yazılamıyor ya da süreç açılamadı: sunucu açılışı sürer; ekrandaki yenileme kaydı eski kalır.
  }
}
