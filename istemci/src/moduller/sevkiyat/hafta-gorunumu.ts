// Hafta görünümünün gruplaması (saf): şerit (plana alınacak), gecikmiş ve her günün Gidecek / Gelecek listesi.
// Bir öğe tek yerde görünür: plana alınacak kalem şeritte, geçmiş günden kalmış açık öğe Gecikmiş'te, kalanı kendi gününde.
import type { HaftaGunu, HaftaOgesi, HaftaPlani, Is, IsGuncelleGovdesi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';

export interface HaftaGunGrubu { gun: HaftaGunu; gidis: HaftaOgesi[]; gelis: HaftaOgesi[] }
export interface HaftaGorunumu { serit: HaftaOgesi[]; gecikmis: HaftaOgesi[]; gunler: HaftaGunGrubu[] }

const istenen = (a: HaftaOgesi, b: HaftaOgesi): number => (a.istenenTarih ?? '9').localeCompare(b.istenenTarih ?? '9') || a.anahtar.localeCompare(b.anahtar);

export function haftaGorunumu(ogeler: readonly HaftaOgesi[], gunler: readonly HaftaGunu[], yonler: ReadonlySet<KalemYonu>): HaftaGorunumu {
  const gorunen = ogeler.filter((o) => yonler.has(o.yon));
  const serit = gorunen.filter((o) => o.durum === 'plana-alinacak').sort(istenen);
  const gecikmis = gorunen.filter((o) => o.durum !== 'plana-alinacak' && o.gecikti).sort(istenen);
  const kalan = gorunen.filter((o) => o.durum !== 'plana-alinacak' && !o.gecikti);
  return {
    serit, gecikmis,
    gunler: gunler.map((gun) => {
      const o = kalan.filter((x) => x.gun === gun.tarih).sort(istenen);
      return { gun, gidis: o.filter((x) => x.yon === 'gidis'), gelis: o.filter((x) => x.yon === 'gelis') };
    }),
  };
}

// Gün taşıma (4316 K4): yalnız havuzdaki iş (araca verilmemiş) başka güne geçer; onaylı günün işi taşınmaz. Kaynak günün planı
// haftanın dışındaysa (gecikmiş iş) bilinmez: sunucu karar verir.
export const tasinabilirMi = (o: HaftaOgesi, kaynakPlan: HaftaPlani | null): boolean =>
  o.isId !== null && o.gun !== null && o.durum === 'planda' && kaynakPlan !== 'onayli';

export function hedefPasifNedeni(o: HaftaOgesi, g: HaftaGunu, bugun: string): string | null {
  if (g.tarih === o.gun) return 'İşin şimdiki günü';
  if (g.tarih < bugun) return 'Geçmiş gün';
  if (g.plan === 'onayli') return 'Plan onaylı';
  return null;
}

// Var olan güncelleme ucunun gövdesi: işin bütün alanları aynı kalır, yalnız gün değişir; sürüm eşzamanlı değişikliği yakalar (409).
export function tasimaGovdesi(is: Is, tarih: string): IsGuncelleGovdesi {
  return {
    tarih, tur: is.tur, alisNoktasiId: is.alisNoktasiId, birakisNoktasiId: is.birakisNoktasiId,
    agirlikKilogram: is.agirlikKilogram === null ? null : Number(is.agirlikKilogram), paletSayisi: is.paletSayisi, durakSuresiDakika: is.durakSuresiDakika,
    alisEnErken: is.alisEnErken, alisEnGec: is.alisEnGec, birakisEnErken: is.birakisEnErken, birakisEnGec: is.birakisEnGec,
    belgeNo: is.belgeNo, aciklama: is.aciklama, sabitAracId: is.sabitAracId, surum: is.surum,
  };
}
