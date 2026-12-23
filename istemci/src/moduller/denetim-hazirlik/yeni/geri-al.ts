import { birlestirProfil } from './kurallar/birlestir.ts';
import { profilNormalize } from './normalize.ts';
import type { Profil } from './tipler.ts';

// Geri alma: işlemden önceki ve sonraki hâl saklanır, yalnız ikisinin farkı geri alınır; arada başkasının ya da kişinin yazdığı başka
// alanlar kalır. Oturum boyunca, en çok 40 adım, profil başına aranır.
export const GERI_AL_SINIRI = 40;

export interface GeriAlAdimi { etiket: string; pid: string; once: Profil; sonra: Profil }
interface Saklanan { etiket: string; pid: string; once: string; sonra: string }

export class GeriAlYigini {
  private adimlar: Saklanan[] = [];

  sakla(etiket: string, pid: string, once: Profil, sonra: Profil): void {
    this.adimlar.push({ etiket, pid, once: JSON.stringify(once), sonra: JSON.stringify(sonra) });
    if (this.adimlar.length > GERI_AL_SINIRI) this.adimlar.shift();
  }

  var(pid: string): boolean {
    return this.adimlar.some((a) => a.pid === pid);
  }

  // Bu profilin son adımı çıkarılır.
  al(pid: string): GeriAlAdimi | null {
    for (let i = this.adimlar.length - 1; i >= 0; i--) {
      const a = this.adimlar[i];
      if (a?.pid !== pid) continue;
      this.adimlar.splice(i, 1);
      return { etiket: a.etiket, pid, once: JSON.parse(a.once) as Profil, sonra: JSON.parse(a.sonra) as Profil };
    }
    return null;
  }

  // Profil silinince o profilin adımları anlamını yitirir.
  temizle(pid: string): void {
    this.adimlar = this.adimlar.filter((a) => a.pid !== pid);
  }
}

// tam: adımın hepsi geri alındı; kismen: bir bölümünü arada başkası değiştirdi, o bölüm kaldı; hic: adım geri alınamaz.
export type GeriAlSonucu = { durum: 'tam' | 'kismen'; profil: Profil } | { durum: 'hic' };

const icerik = (p: Profil): string => JSON.stringify({ ...p, updated: 0 });

export function adimiGeriAl(adim: Pick<GeriAlAdimi, 'once' | 'sonra'>, simdiki: Profil): GeriAlSonucu {
  const { sonuc, cakismalar } = birlestirProfil(adim.sonra, adim.once, simdiki);
  // Bu arada yeni tur başladıysa ya da kayıt bittiyse adımın yarısını almak cevapları sahipsiz bırakırdı.
  if (cakismalar.some((c) => c.tur === 'kapandi')) return { durum: 'hic' };
  // Başkasının sildiği kayıt geri almayla dirilmez.
  for (const c of cakismalar) {
    if (c.tur !== 'kaldi') continue;
    const [bolum, ...kalan] = c.parcalar[0]?.yol ?? [];
    const kimlik = kalan[kalan.length - 1]?.slice(1);
    const liste = bolum === 'audits' ? sonuc.audits : bolum === 'kys' ? sonuc.kys[kalan[0] as 'procs' | 'docs'] : bolum === 'ic' ? sonuc.ic[kalan[0] as 'runs' | 'saha'] : [];
    const i = Array.isArray(liste) ? liste.findIndex((x) => x.id === kimlik) : -1;
    if (i >= 0) liste.splice(i, 1);
  }
  const profil = profilNormalize(sonuc);
  if (cakismalar.length === 0) return { durum: 'tam', profil };
  return icerik(profil) === icerik(profilNormalize(simdiki)) ? { durum: 'hic' } : { durum: 'kismen', profil };
}
