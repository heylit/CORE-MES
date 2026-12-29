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

// Resim no'dan sonra gelen revizyon: "Rev B", "RevB", "R2" ya da tek başına kısa bir kod ("_B", "-02"). `kalan` revizyondan sonrasıdır.
function revizyonOku(sonrasi: readonly string[]): { rev: string | null; kalan: readonly string[] } {
  const [ilk, ikinci] = sonrasi;
  if (ilk === undefined) return { rev: null, kalan: [] };
  if (/^(REV|REVIZYON|R)$/.test(ilk) && ikinci !== undefined) return { rev: ikinci, kalan: sonrasi.slice(2) };
  const bitisik = /^(?:REV(.{1,4})|R(\d{1,3}))$/.exec(ilk);
  if (bitisik) return { rev: bitisik[1] ?? bitisik[2]!, kalan: sonrasi.slice(1) };
  return /^([A-Z]|\d{1,2}|[A-Z]\d)$/.test(ilk) ? { rev: ilk, kalan: sonrasi.slice(1) } : { rev: null, kalan: sonrasi };
}

const YOK: Eslesme = { kart: null, neden: 'Adından kart bulunamadı', oneri: null, rev: null };

export function dosyayiEsle(dosyaAdi: string, kartlar: readonly DosyaKarti[]): Eslesme {
  const parcalar = parcala(govde(dosyaAdi));
  for (const anahtar of [(k: DosyaKarti) => k.resimNo, (k: DosyaKarti) => k.kod]) {
    const uyan = kartlar.flatMap((kart) => {
      const aranan = parcala(anahtar(kart) ?? '');
      const yer = yeri(parcalar, aranan);
      return yer < 0 ? [] : [{ kart, son: yer + aranan.length, boy: aranan.join('').length }];
    });
    const enUzun = Math.max(...uyan.map((u) => u.boy));
    const l = uyan.filter((u) => u.boy === enUzun);
    const [u] = l;
    if (u === undefined) continue;
    const { rev, kalan } = revizyonOku(parcalar.slice(u.son));
    if (l.length > 1) return { kart: null, neden: `${String(l.length)} karta uyuyor`, oneri: null, rev };
    const oneri = u.kart.kimlik;
    // "ORN-10-200" ORN-10'un kendi resmi olmayabilir.
    if (kalan.some((p) => /\d/.test(p))) return { kart: null, neden: 'Adında başka bir numara daha var', oneri, rev };
    if (rev !== null && (u.kart.rev === null || revSade(rev) !== revSade(u.kart.rev))) {
      return { kart: null, neden: `Dosyada Rev ${rev}, kartta ${u.kart.rev === null ? 'revizyon yok' : `Rev ${u.kart.rev}`}`, oneri, rev };
    }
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
  durum: 'bekler' | 'gidiyor' | 'yayinda' | 'taslak' | 'hata';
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
