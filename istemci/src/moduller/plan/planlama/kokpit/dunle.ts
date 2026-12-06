import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';

// 4236 K4: "Dünle karşılaştır"ın saf yardımcıları. Seçim kutusu (datetime-local) tesis saatiyle yazılır ve okunur; tarayıcının saat dilimi
// sonuca karışmaz. Sunucuya saat dilimli ISO an gider. Seçilen an şimdiden sonra olamaz (gelecekteki plan "dünkü plan" değildir).

// Tesis saatiyle "YYYY-MM-DDTHH:mm" (datetime-local değeri).
export const yerelGirdi = (ms: number): string => tesisSaati(ms).replace(' ', 'T');

// datetime-local değeri tesis saatidir; geçersizse null.
export function girdiAni(deger: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(deger);
  if (!m) return null;
  const [, yil, ay, gun, saat, dakika] = m.map(Number) as [number, number, number, number, number, number];
  const gunu = new Date(Date.UTC(yil, ay - 1, gun));
  if (gunu.getUTCMonth() !== ay - 1 || gunu.getUTCDate() !== gun || saat > 23 || dakika > 59) return null;
  return tesisGunBasi(`${m[1]!}-${m[2]!}-${m[3]!}`) + (saat * 60 + dakika) * 60_000;
}

// Varsayılan karşılaştırma anı: dün bu saat (dakika başına yuvarlanır; aynı dakikada açılan iki panel aynı okumayı yapar).
export const dunBuSaat = (simdi: number): number => Math.floor((simdi - 24 * 3600_000) / 60_000) * 60_000;

// Seçilebilir en geç an: şimdi (dakika başı).
export const enGec = (simdi: number): number => Math.floor(simdi / 60_000) * 60_000;
