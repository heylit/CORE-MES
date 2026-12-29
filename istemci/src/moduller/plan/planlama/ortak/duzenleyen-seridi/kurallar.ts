import type { DuzenleyenCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';

// 2311 S1, 2311-1 b: birden çok planlayıcı aynı çalışmayı yazar; canlıya almadan önce sözlü haber kuralı. Şerit, çalışmayı son DUZENLIYOR_DK
// dakikada başka biri yazdıysa onu gösterir. Bu, açık oturum değil son yazmadır: kişi sayfayı açıp yazmıyorsa görünmez.
export const DUZENLIYOR_DK = 10;
// Sayfanın sorma aralığı: yazıcının bekleme süresinin (2 sn) çok üstünde, sunucuya yük olmayacak kadar seyrek.
export const SORMA_MS = 30_000;

export interface Duzenleyen { kisi: string; zaman: number; eski: boolean }

// benimSurum: sayfanın elindeki çalışma sürümü. Sunucudaki farklıysa (başkası yazdı) sayfanın sonraki yazması reddedilir; şerit yenilemeyi önerir.
export function duzenleyen(c: DuzenleyenCevabi | null, benId: number, benimSurum: number | null, simdi: number): Duzenleyen | null {
  if (c === null || c.kisiId === null || c.zaman === null || c.kisiId === benId) return null;
  const zaman = Date.parse(c.zaman);
  if (!Number.isFinite(zaman) || simdi - zaman > DUZENLIYOR_DK * 60_000) return null;
  return { kisi: c.kisi ?? 'Başka bir kişi', zaman, eski: benimSurum !== null && c.surum !== null && c.surum !== benimSurum };
}

// Kayıt çakışınca kimin yazdığını söyler: kişinin kendi öteki sekmesi "başka bir kişi" diye anılmaz.
export function cakismaMetni(c: DuzenleyenCevabi | null, benId: number): string | null {
  if (c === null || c.kisiId === null) return null;
  const kim = c.kisiId === benId ? 'sizin başka bir işleminizle (öteki sekme ya da cihaz)' : `${c.kisi ?? 'başka bir kişi'} tarafından`;
  return `Planlama çalışması ${kim} değiştirildi; bu sayfada son kayıttan sonra yaptığınız değişiklikler kaydedilmedi. Sayfayı yenileyin.`;
}

// Tesis saati (4379): tarayıcının saat dilimi başka olsa da son değişiklik atölyenin saatiyle yazılır.
const saat = (t: number): string => tesisSaati(t).slice(11);
export function duzenleyenMetni(d: Duzenleyen): string {
  const bas = `Şu an ${d.kisi} bu planı düzenliyor (son değişiklik ${saat(d.zaman)}).`;
  return d.eski
    ? `${bas} Sayfanızdaki çalışma eski; yenilemeden yaptığınız değişiklik kaydedilmez.`
    : `${bas} Canlıya almadan önce ona haber verin.`;
}
