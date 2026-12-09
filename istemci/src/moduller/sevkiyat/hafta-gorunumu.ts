// Hafta görünümünün gruplaması (saf): şerit (plana alınacak), gecikmiş ve her günün Gidecek / Gelecek listesi.
// Bir öğe tek yerde görünür: plana alınacak kalem şeritte, geçmiş günden kalmış açık öğe Gecikmiş'te, kalanı kendi gününde.
import type { HaftaGunu, HaftaOgesi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';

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
