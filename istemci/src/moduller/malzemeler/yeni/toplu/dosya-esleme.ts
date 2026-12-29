// Dosya adından kartı bulma. Emin olunmayan dosya kartsız kalır ve nedenini yazar: yanlış karta giden resim atölyede yanlış parça işletir.
import type { CizimTuru } from '../sihirbaz/cizim-rafi.ts';

// yeni: kart henüz onaylanmadı.
export interface DosyaKarti { kimlik: string; no: number; kod: string; ad: string; resimNo: string | null; rev: string | null; yeni: boolean }
export interface Eslesme { kart: string | null; neden: string | null; oneri: string | null; rev: string | null }
export interface Hedef { resimNo: string | null; rev: string | null }

export const TUR_SOZU: Readonly<Record<CizimTuru, string>> = { 'teknik-resim': 'teknik resim', '3b-model': '3B model' };

// Büyük küçük harf ve Türkçe harf farkı önemsizdir; harf ve rakam dışındaki her şey ayraçtır.
const parcala = (s: string): string[] =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[ıİ]/g, 'I').toUpperCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x !== '');
const govde = (dosyaAdi: string): string => dosyaAdi.replace(/\.[^.]+$/, '');
const revSade = (r: string): string => parcala(r).join('').replace(/^0+(?=.)/, '');

function yeri(parcalar: readonly string[], aranan: readonly string[]): number {
  if (aranan.length === 0) return -1;
  return parcalar.findIndex((_p, i) => aranan.every((a, j) => parcalar[i + j] === a));
}

const ACIK_REV = /^(?:REV|REVIZYON|R|VER|VERSIYON|V)$/;
const BITISIK_REV = /^(?:(?:REV|VER)([A-Z]?\d{1,3}|[A-Z]{1,2})|[RV](\d{1,3}))$/;
const YON = /^(?:LH?|RH?|SOL|SAG)$/;
const REV_KODU = /^(?:[A-Z]{0,2}\d{1,3}|[A-Z]{1,2})$/;

// Adın resim no dışında kalan parçaları: "Rev B", "RevB", "R2", "V2" nerede yazarsa yazsın revizyondur; tek başına kısa kod
// ("_B", "-02") yalnız resim no'nun hemen arkasında.
function gerisiniOku(once: readonly string[], sonra: readonly string[]): { revler: string[]; kalan: string[]; ek: string | undefined } {
  const revler: string[] = [];
  const kalan: string[] = [];
  let ek: string | undefined;
  for (const [bolum, arkasi] of [[once, false], [sonra, true]] as const) {
    for (let i = 0; i < bolum.length; i += 1) {
      const p = bolum[i]!;
      const sonraki = bolum[i + 1];
      const bitisik = BITISIK_REV.exec(p);
      if (ACIK_REV.test(p) && sonraki !== undefined && REV_KODU.test(sonraki)) { revler.push(sonraki); i += 1; }
      else if (bitisik) revler.push(bitisik[1] ?? bitisik[2]!);
      else if (arkasi && i === 0 && /^([A-Z]|\d{1,2}|[A-Z]\d)$/.test(p)) revler.push(p);
      else {
        kalan.push(p);
        // Sol ve sağ parça ayrı karttır. Öndeki kısa söz çoğu kez firmanın her dosyaya koyduğu önektir; yalnız yön sözü durdurur.
        if (YON.test(p) || (arkasi && p.length <= 3)) ek ??= p;
      }
    }
  }
  return { revler, kalan, ek };
}

const YOK: Eslesme = { kart: null, neden: 'Adından kart bulunamadı', oneri: null, rev: null };

export function dosyayiEsle(dosyaAdi: string, kartlar: readonly DosyaKarti[]): Eslesme {
  const parcalar = parcala(govde(dosyaAdi));
  for (const anahtar of [(k: DosyaKarti) => k.resimNo, (k: DosyaKarti) => k.kod]) {
    const uyan = kartlar.flatMap((kart) => {
      const aranan = parcala(anahtar(kart) ?? '');
      const yer = yeri(parcalar, aranan);
      return yer < 0 ? [] : [{ kart, yer, son: yer + aranan.length, boy: aranan.join('').length }];
    });
    const enUzun = Math.max(...uyan.map((u) => u.boy));
    const l = uyan.filter((u) => u.boy === enUzun);
    const [u] = l;
    if (u === undefined) continue;
    const { revler, kalan, ek } = gerisiniOku(parcalar.slice(0, u.yer), parcalar.slice(u.son));
    const kartRevi = u.kart.rev === null ? null : revSade(u.kart.rev);
    const rev = revler.find((r) => revSade(r) !== kartRevi) ?? revler[0] ?? null;
    if (l.length > 1) return { kart: null, neden: `${String(l.length)} karta uyuyor`, oneri: null, rev };
    const oneri = u.kart.kimlik;
    // "ORN-10-200" ve "20-ORN-10" ORN-10'un kendi resmi olmayabilir.
    if (kalan.some((p) => /\d/.test(p))) return { kart: null, neden: 'Adında başka bir numara daha var', oneri, rev };
    if (new Set(revler.map(revSade)).size > 1) return { kart: null, neden: `Adında iki ayrı revizyon var: ${revler.join(', ')}`, oneri, rev };
    if (rev !== null && revSade(rev) !== kartRevi) {
      return { kart: null, neden: `Dosyada Rev ${rev}, kartta ${u.kart.rev === null ? 'revizyon yok' : `Rev ${u.kart.rev}`}`, oneri, rev };
    }
    if (ek !== undefined) return { kart: null, neden: `Adında "${ek}" eki var`, oneri, rev };
    return { kart: oneri, neden: null, oneri: null, rev };
  }
  // Yalnız ayracı farklı yazılmış ad ("ORN-1-00" ile "ORN100") bağlanmaz, önerilir.
  const bitisik = parcalar.join('');
  const benzer = kartlar.filter((k) => [k.resimNo, k.kod].some((x) => x !== null && x !== '' && parcala(x).join('') === bitisik));
  return benzer.length === 1 ? { kart: null, neden: 'Adı benziyor, ayraçları farklı', oneri: benzer[0]!.kimlik, rev: null } : YOK;
}

// Dosyanın gideceği no ve revizyon: elle yazılan; yoksa resim no karttan, revizyon dosya adından, orada da yoksa karttan.
export function dosyaninHedefi(kart: DosyaKarti, dosyaRevi: string | null, elle: { resimNo: string; rev: string } | null): Hedef {
  if (elle) return { resimNo: elle.resimNo.trim() || null, rev: elle.rev.trim() || null };
  const ayni = dosyaRevi === null || (kart.rev !== null && revSade(dosyaRevi) === revSade(kart.rev));
  return { resimNo: kart.resimNo, rev: ayni ? kart.rev : dosyaRevi };
}

export interface EklenenDosya {
  anahtar: string;
  dosya: File;
  tur: CizimTuru;
  kart: string | null;
  neden: string | null;
  oneri: string | null;
  rev: string | null;
  elle: { resimNo: string; rev: string } | null;
  durum: 'bekler' | 'gidiyor' | 'yayinda' | 'taslak' | 'eski' | 'hata';
  oran: number;
  ileti: string | null;
}

// Aynı karta aynı türden ikinci dosya kendiliğinden bağlanmaz; kişi isterse seçer.
export function esleyerekEkle(liste: readonly EklenenDosya[], yeni: readonly { anahtar: string; dosya: File; tur: CizimTuru }[], kartlar: readonly DosyaKarti[]): EklenenDosya[] {
  const l = [...liste];
  for (const y of yeni) {
    if (l.some((x) => x.anahtar === y.anahtar)) continue;
    const e = dosyayiEsle(y.dosya.name, kartlar);
    const dolu = e.kart !== null && l.some((x) => x.kart === e.kart && x.tur === y.tur);
    l.push({ ...y, ...(dolu ? { ...e, kart: null, oneri: e.kart, neden: `Bu karta zaten bir ${TUR_SOZU[y.tur]} seçili` } : e), elle: null, durum: 'bekler', oran: 0, ileti: null });
  }
  return l;
}

const ONCELIK = (x: EklenenDosya): number => (x.durum === 'hata' ? 0 : x.durum === 'bekler' && x.kart === null ? 1 : x.durum === 'gidiyor' ? 2 : x.durum === 'bekler' ? 3 : 4);
// Kişinin karar vereceği dosyalar önce, gidenler sonda; içinde bırakılma sırası korunur.
export const siraliDosyalar = (l: readonly EklenenDosya[]): EklenenDosya[] => [...l].sort((a, z) => ONCELIK(a) - ONCELIK(z));
export const gonderilir = (x: EklenenDosya): boolean => x.kart !== null && (x.durum === 'bekler' || x.durum === 'hata');
// Dosya kartta: yeniden gönderilmez, seçimi değişmez.
export const gitti = (x: EklenenDosya): boolean => x.durum === 'yayinda' || x.durum === 'taslak' || x.durum === 'eski';
