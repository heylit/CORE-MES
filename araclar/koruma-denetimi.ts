import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gercekVeriBul, izinliMi, izinOku, korumaliMi, type IzinSatiri } from './koruma.ts';

// Çekme isteği koruma denetimi (3851 a; kontrol.yml). Kanca bulut oturumunda yüklenmediği için tek gerçek kapı budur.
// Denetim taban commit'in kendi koruma dosyalarıyla koşar (kontrol.yml): istek bu dosyaları değiştirip kendini kapatamaz.
// K3: korumalı yol değiştiyse istek gövdesinde "Korumali-onay: <kart> <cmsg_ kimliği>" ve değişen her yol (ya da "/" ile biten üst klasörü)
// yazılı olmalı. Gövde olay yükünden değil API'den okunur: gövde düzeltilince işi yeniden koşturmak yeter.
// K4: farkta eklenen satırlarda gerçek veri deseni; istisna yalnız araclar/koruma-izin.json satırıyla.

// Kart numarası ve onay kartının kimliği (cmsg_); araç kartı doğrulayamaz, Birleştirici KARARLAR'la karşılaştırır.
const ONAY = /Korumali-onay:\s*\d{4,5}(?:-\d+)?\s+cmsg_[A-Za-z0-9]+/i;

export function korumaliHatalari(degisenler: readonly string[], govde: string): string[] {
  const korunan = degisenler.filter(korumaliMi);
  if (korunan.length === 0) return [];
  if (!ONAY.test(govde)) return [`Korumalı dosya değişti, gövdede "Korumali-onay: <kart no> <cmsg_ kart kimliği>" yok: ${korunan.join(', ')}`];
  const anilmayan = korunan.filter((y) => !govde.includes(y) && !y.split('/').slice(0, -1).some((_, i, a) => govde.includes(`${a.slice(0, i + 1).join('/')}/`)));
  return anilmayan.map((y) => `Korumalı dosya gövdede anılmıyor (onay kartı dosyayı anmalı): ${y}`);
}

// `git diff -U0` çıktısından dosya başına eklenen satırlar. Aynı dosyada silinip aynen yeniden eklenen satır yeni veri değildir:
// git büyük silmelerde yerinde duran satırı da böyle gösterebilir. Eşleşme bire birdir, fazladan kopya eklenmiş sayılır.
// Değeri alt satırda olan başlık ("parola":) hep eklenmiş sayılır, yoksa altındaki yeni değer başlıksız kalıp yakalanmaz.
export function eklenenSatirlar(fark: string): Map<string, string[]> {
  const sonuc = new Map<string, string[]>();
  const silinen = new Map<string, Map<string, number>>();
  let dosya: string | null = null;
  for (const satir of fark.split('\n')) {
    if (satir.startsWith('+++ ')) {
      dosya = satir === '+++ /dev/null' ? null : satir.slice(4).replace(/^b\//, '');
      if (dosya !== null && !sonuc.has(dosya)) sonuc.set(dosya, []);
    } else if (dosya !== null && satir.startsWith('+')) {
      sonuc.get(dosya)!.push(satir.slice(1));
    } else if (dosya !== null && satir.startsWith('-') && !satir.startsWith('--- ')) {
      const adet = silinen.get(dosya) ?? new Map<string, number>();
      silinen.set(dosya, adet.set(satir.slice(1), (adet.get(satir.slice(1)) ?? 0) + 1));
    }
  }
  for (const [d, satirlar] of sonuc) {
    const adet = silinen.get(d);
    if (adet === undefined) continue;
    sonuc.set(d, satirlar.filter((s) => {
      if (/[:=]\s*$/.test(s)) return true;
      const kalan = adet.get(s) ?? 0;
      if (kalan > 0) adet.set(s, kalan - 1);
      return kalan === 0;
    }));
  }
  return sonuc;
}

export function veriHatalari(eklenen: ReadonlyMap<string, readonly string[]>, izinler: readonly IzinSatiri[]): string[] {
  const hatalar: string[] = [];
  for (const [dosya, satirlar] of eklenen) {
    if (izinliMi(dosya, izinler)) continue;
    for (const b of gercekVeriBul(satirlar.join('\n'))) hatalar.push(`Gerçek veri deseni (${b.tur}) ${dosya}`);
  }
  return hatalar;
}

function git(...arg: string[]): string {
  return execFileSync('git', arg, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const taban = process.argv[2] ?? 'HEAD^1';
  const degisenler = git('diff', '--name-only', '--no-renames', taban, 'HEAD').split('\n').filter((d) => d !== '');
  const fark = git('diff', '-U0', '--no-renames', '--no-color', '--text', taban, 'HEAD');
  const hatalar = [...korumaliHatalari(degisenler, process.env.GOVDE ?? ''), ...veriHatalari(eklenenSatirlar(fark), izinOku())];
  // Değer yazılmaz: depo herkese açık olabilir, bulunan veri günlüğe de girmemeli.
  for (const h of hatalar) console.error(`::error::${h}`);
  if (hatalar.length > 0) process.exit(1);
  console.log(`Koruma denetimi: ${degisenler.length} dosya, korumalı yol ve gerçek veri bulgusu yok.`);
}
