import { mesaideMi, saatCoz } from '#paylasilan/mesai-penceresi.ts';
import type { MesaiPenceresi } from '#paylasilan/mesai-penceresi.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';

// Mesai dışı giriş (4119 dilim 4c, karar B): giriş komutu parola doğrulandıktan sonra sorar. Kural, pencere ve muaf kişiler Güvenlik
// Merkezi taramasından gelir (çekirdek kişinin rolünü bilmez); giriş kaydı tamponda bekler, tarama Otomatik engeller listesine yazar.
// Yalnız giriş sayılır: açık oturum kesilmez (karar B).

export type MesaiDisiKipi = 'kapali' | 'kaydet' | 'engelle';

export interface MesaiDisiGirisi {
  kip: 'kaydet' | 'engelle';
  kisiId: number;
  zamanMs: number;
}

interface Durum {
  kip: MesaiDisiKipi;
  pencere: MesaiPenceresi | null;
  muafKisiler: ReadonlySet<number>;
  girisler: MesaiDisiGirisi[];
}

// Tampon taramalar arasında en çok bu kadar giriş tutar (bir dakikada); taşan en eskiyi düşürür.
const TAMPON_EN_COK = 1000;

const yeniDurum = (): Durum => ({ kip: 'kapali', pencere: null, muafKisiler: new Set(), girisler: [] });
let durum = yeniDurum();

export function mesaiDisiniKur(ayar: { kip: MesaiDisiKipi; pencere: MesaiPenceresi | null; muafKisiler: Iterable<number> }): void {
  durum.kip = ayar.kip;
  durum.pencere = ayar.pencere;
  durum.muafKisiler = new Set(ayar.muafKisiler);
  if (ayar.kip === 'kapali') durum.girisler = [];
}

export function mesaiDisiniSifirla(): void {
  durum = yeniDurum();
}

export function mesaiDisindaMi(simdiMs: number = Date.now()): boolean {
  if (durum.pencere === null) return false;
  const dakika = saatCoz(tesisSaati(simdiMs).slice(-5));
  return dakika !== null && !mesaideMi(durum.pencere, dakika);
}

// Kişi parolasıyla doğrulandıktan sonra çağrılır. Pencere dışındaki giriş kaydedilir; "engelle" kipinde true döner ve giriş reddedilir.
export function mesaiDisiGirisiniDenetle(kisiId: number, simdiMs: number = Date.now()): boolean {
  if (durum.kip === 'kapali' || durum.muafKisiler.has(kisiId) || !mesaiDisindaMi(simdiMs)) return false;
  if (durum.girisler.length >= TAMPON_EN_COK) durum.girisler.shift();
  durum.girisler.push({ kip: durum.kip, kisiId, zamanMs: simdiMs });
  return durum.kip === 'engelle';
}

export function mesaiDisiGirisleriniBosalt(): MesaiDisiGirisi[] {
  const girisler = durum.girisler;
  durum.girisler = [];
  return girisler;
}

// Tarama turu düşünce boşaltılan girişler tamponun başına döner.
export function mesaiDisiGirisleriniGeriKoy(girisler: readonly MesaiDisiGirisi[]): void {
  durum.girisler = [...girisler, ...durum.girisler].slice(-TAMPON_EN_COK);
}
