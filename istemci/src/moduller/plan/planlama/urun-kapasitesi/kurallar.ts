import type { GizliKaynak, KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { aydanSonra, ayMi, aySirasi, urunKapasiteSonuclari, type HesapAyari, type HesapIstasyonu, type HesapUrunu, type UrunSonucu } from '#paylasilan/urun-kapasitesi.ts';

export const AY_SAYISI = 12;
export const KAYDIRMA_AYI = 3;
export const EN_GERI = 12;
export const EN_ILERI = 24;

export const sayi = (n: number): string => Math.round(n).toLocaleString('tr-TR');
export const kesirli = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
export const farkYaz = (n: number): string => (Math.round(n) > 0 ? `+${sayi(n)}` : Math.round(n) < 0 ? `−${sayi(-n)}` : '0');
export const topla = (l: readonly (number | null | undefined)[]): number => l.reduce<number>((a, b) => a + (b ?? 0), 0);

const ayTarihi = (ay: string): Date => new Date(`${ay}-15T12:00:00Z`);
const bicim = (secenek: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', ...secenek });
const KISA = bicim({ month: 'short' });
const UZUN = bicim({ month: 'long', year: 'numeric' });
export const ayKisa = (ay: string): string => KISA.format(ayTarihi(ay));
export const ayUzun = (ay: string): string => UZUN.format(ayTarihi(ay));

// Adresteki ay geçersizse ya da izinli aralığın dışındaysa bu ay açılır (sunucu reddederdi).
export function ilkAyOku(x: string | null, buAy: string): string {
  if (x === null || !ayMi(x)) return buAy;
  const k = aySirasi(x) - aySirasi(buAy);
  return k < -EN_GERI || k > EN_ILERI ? buAy : x;
}
export const kaydir = (ilkAy: string, buAy: string, n: number): string => {
  const k = Math.max(-EN_GERI, Math.min(EN_ILERI, aySirasi(ilkAy) - aySirasi(buAy) + n));
  return aydanSonra(buAy, k);
};

// Gösterilen on iki ay; `sira` hesabın ayıdır, geçmiş ayda null (kapasite ve sonuç yazılmaz).
export interface GosterilenAy { ay: string; sira: number | null }
export const gosterilenAylar = (ilkAy: string, buAy: string): GosterilenAy[] => Array.from({ length: AY_SAYISI }, (_, i) => {
  const ay = aydanSonra(ilkAy, i);
  const sira = aySirasi(ay) - aySirasi(buAy);
  return { ay, sira: sira < 0 ? null : sira };
});

export const talebi = (u: KapasiteUrunu): number[] => u.emirli.map((x, i) => x + (u.acilmamis[i] ?? 0));
// Sayısı bilinmeyen ya da hesaba giremeyen iş: açık çıkmasa da "yetişir" denemez.
export const bilinmeyenVar = (u: KapasiteUrunu, gizli: readonly GizliKaynak[]): boolean =>
  gizli.some((g) => g !== 'kisi') || u.terminsiz > 0 || u.rotasizEmir > 0 || u.altParcali > 0 || (u.rotaYok && topla(u.acilmamis) > 0);

export const hesapUrunleri = (c: UrunKapasitesiCevabi): HesapUrunu[] => c.urunler.map((u) => ({ id: u.id, talep: talebi(u), oplar: u.oplar, bilinmeyenVar: bilinmeyenVar(u, c.gizli) }));
export const hesapIstasyonlari = (c: UrunKapasitesiCevabi): HesapIstasyonu[] => c.istasyonlar.map((i) => ({ id: i.id, kapasiteDk: i.kapasiteDk, altSinir: i.takvimsiz > 0 }));
export const sonuclariHesapla = (c: UrunKapasitesiCevabi, ayar: HesapAyari): Map<number, UrunSonucu> => urunKapasiteSonuclari(hesapUrunleri(c), hesapIstasyonlari(c), c.aylar.length, ayar);

export const urunAdi = (u: Pick<KapasiteUrunu, 'id' | 'kod' | 'ad'>): string => u.kod ?? u.ad ?? `Ürün ${String(u.id)}`;

export type SonucTonu = 'hata' | 'uyari' | 'tamam';
export function ozet(r: UrunSonucu): { ton: SonucTonu; metin: string } {
  if (r.durum === 'eksik') return { ton: 'hata', metin: `${sayi(r.sonAcik)} eksik` };
  if (r.durum === 'gec') return { ton: 'uyari', metin: 'Geriden gelir' };
  if (r.durum === 'bilinmiyor') return { ton: 'uyari', metin: r.ilkAcik === null ? 'Sonuç eksik' : 'Geriden gelir, sonuç eksik' };
  return { ton: 'tamam', metin: r.durum === 'bos' ? 'İş yok' : r.fasonVar ? 'Fason hariç yetişir' : 'Yetişir' };
}

// Başlık yalnız ispatlanan kadarını söyler: bilinmeyen varken açık "en az"dır, açık yoksa "yetişir" yerine sonucun eksik olduğu yazılır.
export function sonucBasligi(r: UrunSonucu, aylar: readonly string[], eksik: boolean): string {
  const son = ayUzun(aylar.at(-1)!);
  const enAz = eksik ? 'en az ' : '';
  if (r.durum === 'eksik') return `Yetişmiyor: ${son} sonunda ${enAz}${sayi(r.sonAcik)} adet eksik kalır`;
  if (r.ilkAcik !== null) return `${ayUzun(aylar[r.ilkAcik]!)} ayında geri kalır (${eksik ? 'en az' : 'en çok'} ${sayi(r.enAcik)} adet)${eksik ? '; sonuç eksik' : `, ${son} sonunda yetişir`}`;
  if (r.durum === 'bilinmiyor') return 'Sonuç eksik: aşağıdakiler tamamlanmadan yetişip yetişmediği söylenemez';
  if (r.durum === 'bos') return 'Bu aylarda açık iş yok';
  return r.fasonVar ? 'Fason dışındaki işler her ay yetişir' : 'Her ay yetişir';
}

export interface Not { ton: 'uyari' | 'bilgi'; metin: string; rota?: boolean }
const GIZLI_ADI: Record<GizliKaynak, string> = { siparis: 'Siparişler', emir: 'Üretim emirleri', istasyon: 'İstasyonlar', rota: 'Rotalar', kisi: 'Kişilerin çalışma saatleri' };
const kaynakAdi = (i: KapasiteIstasyonu): string => (i.kaynak === 'insan' ? 'kişi' : 'tezgâh');
export const opAdi = (o: Pick<KapasiteOperasyonu, 'opNo' | 'ad'>): string => `OP ${String(o.opNo)} ${o.ad}`;

function istasyonNotu(i: KapasiteIstasyonu): Not | null {
  const k = kaynakAdi(i);
  if (i.neden === 'yetki') return { ton: 'uyari', metin: `${i.ad}: çalışma saatleri sizin yetkinizde görünmüyor.` };
  if (i.neden === 'kaynak-yok') return { ton: 'uyari', metin: `${i.ad}: bağlı ${k} yok, kapasitesi bilinmiyor.` };
  if (i.neden === 'vardiya-yok') return { ton: 'uyari', metin: `${i.ad}: vardiyası girilmemiş, kapasitesi bilinmiyor.` };
  if (i.takvimsiz > 0) return { ton: 'uyari', metin: `${i.ad}: ${String(i.kaynakSayisi)} ${k} içinde ${String(i.takvimsiz)} tanesinin vardiyası girilmemiş; gerçek kapasite daha çok olabilir.` };
  return null;
}

// Sonucu eksik bırakanlar (uyarı) önce, adedin nereden geldiğini açıklayanlar (bilgi) sonra.
export function notlar(u: KapasiteUrunu, c: UrunKapasitesiCevabi): Not[] {
  const l: Not[] = [];
  const ekle = (var_: boolean, metin: string, rota = false, ton: Not['ton'] = 'uyari'): void => { if (var_) l.push({ ton, metin, ...(rota ? { rota } : {}) }); };
  for (const g of c.gizli) if (g !== 'kisi') ekle(true, `${GIZLI_ADI[g]} sizin yetkinizde görünmüyor; ${g === 'siparis' ? 'yalnız üretim emirleri sayıldı' : 'o kısım sayılmadı'}.`);
  for (const o of u.oplar) {
    ekle(o.suresizAdet > 0, `${opAdi(o)}: süresi yok, ${sayi(o.suresizAdet)} adedin yükü sayılmadı.`, true);
    ekle(!o.fason && o.istasyonId === null, `${opAdi(o)}: istasyonu yok, yükü bir tezgâha yazılamadı.`, true);
  }
  for (const i of c.istasyonlar) if (u.oplar.some((o) => o.istasyonId === i.id)) { const n = istasyonNotu(i); if (n !== null) l.push(n); }
  ekle(u.rotaYok && topla(u.acilmamis) > 0, 'Yürürlükte rotası yok; emri açılmamış adedin yükü sayılmadı.', true);
  ekle(u.rotasizEmir > 0, `${sayi(u.rotasizEmir)} adetlik emrin rotası yok, sayılmadı.`);
  ekle(u.terminsiz > 0, `Termini yok: ${sayi(u.terminsiz)} adet hiçbir aya yazılmadı.`);
  ekle(u.altParcali > 0, `Alt parçaların yükü sayılmadı: ${sayi(u.altParcali)} adedin emri henüz açılmamış.`);
  ekle(u.gecikmis > 0, `${sayi(u.gecikmis)} adet geçmiş aylardan kaldı, ilk aya yazıldı.`, false, 'bilgi');
  ekle(u.taslak > 0, `${sayi(u.taslak)} adedin emri henüz taslak.`, false, 'bilgi');
  ekle(u.elleTaslak > 0, `Siparişe bağlı olmayan ${sayi(u.elleTaslak)} adetlik taslak emir sayılmadı.`, false, 'bilgi');
  ekle(u.sonraki > 0, `${sayi(u.sonraki)} adet ${ayUzun(c.aylar.at(-1)!)} sonrasında.`, false, 'bilgi');
  return l;
}

// İstasyonun o aydaki etkinliği: kullanılabilirlik x hız.
export const etkinlikOrani = (i: KapasiteIstasyonu, c: UrunKapasitesiCevabi): number => c.kullanilabilirlik * i.hizOrani;
export const OLCUM_ADI: Record<NonNullable<KapasiteIstasyonu['olcum']>, string> = { olculdu: 'ölçülen', yetersiz: 'ölçüm yetersiz, hedef kullanıldı', 'kapsam-disi': 'ölçümü yetkinizde görünmüyor, hedef kullanıldı' };
