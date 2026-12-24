import type { GorevIslemi, YururlukKaydiHali, YururlukKipi, YururlukTuru } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { YURURLUK_KIPLERI, YURURLUK_TURU_ADLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';

// 4952: değişiklik emri olmadan yürürlüğe giren revizyonun kuralları.

// Seçim ayarının değeri düz metin okunur; tanınmayan değer engellemez, kurulum değerine düşer.
export const yururlukKipi = (deger: string): YururlukKipi => YURURLUK_KIPLERI.find((k) => k === deger) ?? 'gec';

// DY-39: sürdürme onayı yalnız Uyarır'da geçerlidir. Durdurur'da onaya bakılmaz: soru açıkken ayar değişmiş olabilir.
export const sorulurMu = (kip: Exclude<YururlukKipi, 'durdur'>, emirsizOnay: boolean): boolean => kip === 'uyar' && !emirsizOnay;

export const ilkHal = (kip: Exclude<YururlukKipi, 'durdur'>): YururlukKaydiHali => (kip === 'uyar' ? 'bekliyor' : 'onay_istenmedi');

// DY-40: reddedilen revizyon yürürlükte kalır. Parçalarının hepsinde yerine yenisi girdiyse iş kalmamıştır; yenisi inip reddedilen
// yeniden yürürlüğe alınırsa iş geri gelir.
export const retHali = (yururlukteParca: number): YururlukKaydiHali => (yururlukteParca === 0 ? 'yerine_gecti' : 'reddedildi');

export const KABUL_ISLEMI = 'degisiklik-yonetimi.yayinla' satisfies GorevIslemi;

// DY-41: reddedilmiş revizyonu yürürlüğe alan ya da reddeden kişi kabul edemez. Hakkı olan kişide null.
export function kabulEngeli(k: { hal: YururlukKaydiHali; alanKisiId: number; reddedenKisiId: number | null }, kisiId: number): { tur: 'cakisma' | 'yetki'; ileti: string } | null {
  if (k.hal !== 'reddedildi') return { tur: 'cakisma', ileti: 'Yalnız kurulun reddettiği ve hâlâ yürürlükte olan revizyon gerekçeyle kabul edilir.' };
  if (k.alanKisiId === kisiId) return { tur: 'yetki', ileti: 'Görevler ayrılığı: revizyonu yürürlüğe alan kişi reddini kabule çeviremez. Yeni bir revizyonla düzeltin ya da başka bir yönetici kabul etsin.' };
  if (k.reddedenKisiId === kisiId) return { tur: 'yetki', ileti: 'Reddeden kişi kendi reddini kabule çeviremez. Yeni bir revizyonla düzeltin ya da başka bir yönetici kabul etsin.' };
  return null;
}

// Reddedilen revizyonun işi yayınlama yetkisi verilmiş kişilerindir; hiçbiri kabul edemiyorsa sistem yöneticisinindir.
export function kabulGorevlisiMi(
  k: { hal: YururlukKaydiHali; alanKisiId: number; reddedenKisiId: number | null }, kisi: { id: number; sistemYoneticisi: boolean }, yetkiler: ReadonlyMap<number, readonly string[]>,
): boolean {
  if (kabulEngeli(k, kisi.id) !== null) return false;
  const yetkililer = [...yetkiler].filter(([id, islemler]) => islemler.includes(KABUL_ISLEMI) && kabulEngeli(k, id) === null).map(([id]) => id);
  return yetkililer.length === 0 ? kisi.sistemYoneticisi : yetkililer.includes(kisi.id);
}

export const kayitNo = (id: number): string => `YK-${String(id)}`;
export const revizyonAdi = (k: { tur: YururlukTuru; etiket: string }): string => `${k.tur.startsWith('rota') ? 'Rota' : YURURLUK_TURU_ADLARI[k.tur]} ${k.etiket}`;
