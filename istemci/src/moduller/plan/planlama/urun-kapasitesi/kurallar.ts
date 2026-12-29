import type { GizliKaynak, KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import {
  aydanSonra, ayMi, aySirasi, denemeUygula, planiYerlestir, urunKapasiteSonuclari, urunSirasi, type Deneme, type DenemeIstasyonu, type HesapAyari, type HesapUrunu, type UrunSonucu,
} from '#paylasilan/urun-kapasitesi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';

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

// Geçerli plan adedi, hesabın aylarında: elle yazıldıysa o, değilse sipariş ve emirlerden gelen.
export const talebi = (u: KapasiteUrunu, aylar: readonly string[]): number[] => { const m = new Map(u.aylik.map((a) => [a.ay, a.adet])); return aylar.map((a) => m.get(a) ?? 0); };
export const gelenler = (u: KapasiteUrunu, aylar: readonly string[]): number[] => { const m = new Map(u.aylik.map((a) => [a.ay, a.gelen])); return aylar.map((a) => m.get(a) ?? 0); };
const rotasizIs = (u: KapasiteUrunu): boolean => u.rotaYok && (topla(u.acilmamis) > 0 || (u.plan?.tahmin ?? 0) > 0);
// Sayısı bilinmeyen ya da hesaba giremeyen iş: açık çıkmasa da "yetişir" denemez.
export const bilinmeyenVar = (u: KapasiteUrunu, gizli: readonly GizliKaynak[]): boolean =>
  gizli.some((g) => g !== 'kisi') || u.terminsiz > 0 || u.rotasizEmir > 0 || u.altParcali > 0 || rotasizIs(u);

export const hesapUrunleri = (c: UrunKapasitesiCevabi): HesapUrunu[] => c.urunler.map((u) => ({ id: u.id, talep: talebi(u, c.aylar), oplar: u.oplar, bilinmeyenVar: bilinmeyenVar(u, c.gizli) }));
export const hesapIstasyonlari = (c: UrunKapasitesiCevabi): DenemeIstasyonu[] => c.istasyonlar.map((i) => ({
  id: i.id, kapasiteDk: i.kapasiteDk, altSinir: i.takvimsiz > 0, takvimDk: i.takvimDk, tezgahGun: i.tezgahGun, bosCumartesi: i.bosCumartesi, bilinenKaynak: Math.max(0, (i.kaynakSayisi ?? 0) - i.takvimsiz),
}));
export const sonuclariHesapla = (c: UrunKapasitesiCevabi, ayar: HesapAyari): Map<number, UrunSonucu> => urunKapasiteSonuclari(hesapUrunleri(c), hesapIstasyonlari(c), c.aylar.length, ayar);

// ---------- denemeler: yalnız ekranda ----------
export type Denemeler = ReadonlyMap<number, Deneme>;
export const DENEME_TURLERI = ['vardiya', 'cumartesi', 'tezgah', 'fason'] as const satisfies readonly (keyof Deneme)[];
export const denendiMi = (d: Deneme | undefined): boolean => d !== undefined && DENEME_TURLERI.some((t) => d[t] === true);
export function denemeDegistir(l: Denemeler, istasyonId: number, tur: keyof Deneme, acik: boolean): Denemeler {
  const y = new Map(l), yeni = { ...y.get(istasyonId), [tur]: acik };
  if (denendiMi(yeni)) y.set(istasyonId, yeni); else y.delete(istasyonId);
  return y;
}
// Cevabın denemeler uygulanmış hâli: ekranın bütün sayıları aynı hesaptan geçer, ikinci yol yoktur.
export function denenmisCevap(c: UrunKapasitesiCevabi, urunId: number, denemeler: Denemeler): UrunKapasitesiCevabi {
  if (denemeler.size === 0) return c;
  const h = denemeUygula(hesapUrunleri(c), hesapIstasyonlari(c), urunId, denemeler);
  return {
    ...c,
    istasyonlar: c.istasyonlar.map((i, x) => {
      const d = denemeler.get(i.id), n = h.istasyonlar[x]!;
      if (d === undefined) return i;
      const cumartesi = (t: number): number => (d.cumartesi === true && n.bilinenKaynak > 0 ? Math.round((i.bosCumartesi[t] ?? 0) / n.bilinenKaynak) : 0);
      return { ...i, kapasiteDk: [...n.kapasiteDk], gun: i.gun.map((g, t) => (g === null ? null : g + cumartesi(t))), kaynakSayisi: i.kaynakSayisi === null ? null : i.kaynakSayisi + (d.tezgah === true ? 1 : 0) };
    }),
    urunler: c.urunler.map((u, x) => (u.id !== urunId ? u : { ...u, oplar: u.oplar.map((o, y) => ({ ...o, adet: [...h.urunler[x]!.oplar[y]!.adet], yukDk: [...h.urunler[x]!.oplar[y]!.yukDk] })) })),
  };
}
// Fasona verilen payı firmanın yetiştireceği bilinmez: sonuç fasonu ayrıca söyler.
export function denenmisSonuclar(c: UrunKapasitesiCevabi, ayar: HesapAyari, urunId: number, denemeler: Denemeler): Map<number, UrunSonucu> {
  const s = sonuclariHesapla(denenmisCevap(c, urunId, denemeler), ayar), r = s.get(urunId);
  if (r !== undefined && [...denemeler.values()].some((d) => d.fason === true)) s.set(urunId, { ...r, fasonVar: true });
  return s;
}

// ---------- elle yazılan plan ----------
export type PlanAyi = KapasiteUrunu['aylik'][number];
// Bir ayın adedi değişince öteki aylar bugünkü geçerli adetleriyle yazılır: plan bütündür.
export function ayiYaz(aylik: readonly PlanAyi[], yeni: ReadonlyMap<string, number>): PlanAyi[] {
  const m = new Map(aylik.map((a) => [a.ay, a]));
  for (const [ay, adet] of yeni) m.set(ay, { ay, adet, gelen: m.get(ay)?.gelen ?? 0 });
  return [...m.values()].filter((a) => a.adet > 0 || a.gelen > 0).sort((a, b) => a.ay.localeCompare(b.ay));
}
// Açık siparişi aşan yazılmış adet çıkarılmış plan.
export function fazlasiz(u: KapasiteUrunu, buAy: string): PlanAyi[] {
  if (u.plan === null) return u.aylik;
  const sira = (l: readonly PlanAyi[], f: (a: PlanAyi) => number) => new Map(l.map((a) => [aySirasi(a.ay) - aySirasi(buAy), f(a)]));
  const { tahmin } = planiYerlestir(sira(u.plan.aylar, (a) => a.adet), sira(u.plan.aylar, (a) => a.gelen), sira(u.aylik, (a) => a.gelen));
  return ayiYaz(u.aylik, new Map([...tahmin].map(([t, n]) => { const ay = aydanSonra(buAy, t); return [ay, Math.max(0, (u.aylik.find((a) => a.ay === ay)?.adet ?? 0) - n)]; })));
}
// Tam sayı; binlik nokta kabul edilir. Geçersizse null.
export const adetOku = (metin: string): number | null => { const x = metin.trim(); return /^(\d+|\d{1,3}(\.\d{3})+)$/.test(x) ? Number(x.replaceAll('.', '')) : null; };

// Dağıtımın ağırlığı: darboğaz istasyonun çalışma günleri; o bilinmiyorsa ürünün günü bilinen ilk istasyonu.
export function dagitimIstasyonu(u: KapasiteUrunu, r: UrunSonucu, c: UrunKapasitesiCevabi): KapasiteIstasyonu | null {
  for (const id of [...r.darbogazlar, ...u.oplar.map((o) => o.istasyonId)]) {
    const i = c.istasyonlar.find((x) => x.id === id);
    if (i !== undefined && topla(i.gun) > 0 && i.gun.every((g) => g !== null)) return i;
  }
  return null;
}

export const urunAdi = (u: Pick<KapasiteUrunu, 'id' | 'kod' | 'ad'>): string => u.kod ?? u.ad ?? `Ürün ${String(u.id)}`;

export type SonucTonu = 'hata' | 'uyari' | 'tamam';
// Yazılan plan siparişin gerisinde: tesliminden sonraya kalan ya da hiçbir aya yazılmayan sipariş var.
type Gerilik = Pick<KapasiteUrunu, 'plan'>;
export const gerideMi = (u: Gerilik): boolean => u.plan !== null && (Math.round(u.plan.gecToplam) > 0 || Math.round(u.plan.plansiz) > 0);
export const urunleriSirala = (a: UrunSonucu, ua: Gerilik, b: UrunSonucu, ub: Gerilik): number => {
  const ile = (r: UrunSonucu, u: Gerilik): UrunSonucu => (gerideMi(u) && (r.durum === 'yetisir' || r.durum === 'bos') ? { ...r, durum: 'gec' } : r);
  return urunSirasi(ile(a, ua), ile(b, ub));
};
export function ozet(r: UrunSonucu, u: Gerilik): { ton: SonucTonu; metin: string } {
  const p = u.plan, gec = Math.round(p?.gecToplam ?? 0), plansiz = Math.round(p?.plansiz ?? 0);
  const ek = gec > 0 ? `${sayi(gec)} adet geç planlandı` : plansiz > 0 ? `${sayi(plansiz)} adet planlanmadı` : null;
  if (r.durum === 'eksik') return { ton: 'hata', metin: `${sayi(r.sonAcik)} eksik` };
  if (r.durum === 'gec') return { ton: 'uyari', metin: 'Geriden gelir' };
  if (r.durum === 'bilinmiyor') return { ton: 'uyari', metin: r.ilkAcik === null ? 'Sonuç eksik' : 'Geriden gelir, sonuç eksik' };
  if (ek !== null) return { ton: 'uyari', metin: ek };
  return { ton: 'tamam', metin: r.durum === 'bos' ? 'İş yok' : r.fasonVar ? 'Fason hariç yetişir' : 'Yetişir' };
}

// Siparişe göre gerilik cümlesi; başlık başka bir şey söylüyorsa altında yazar.
export function gerilikMetni(u: Gerilik): string | null {
  if (u.plan === null || !gerideMi(u)) return null;
  const { gecToplam, plansiz } = u.plan;
  return [Math.round(gecToplam) > 0 ? `${sayi(gecToplam)} adet siparişin tesliminden sonraya kalıyor` : null, Math.round(plansiz) > 0 ? `${sayi(plansiz)} adet sipariş hiçbir aya yazılmadı` : null].filter((x) => x !== null).join(', ');
}
// Başlık yalnız ispatlanan kadarını söyler: bilinmeyen varken açık "en az"dır, açık yoksa "yetişir" yerine sonucun eksik olduğu yazılır.
export function sonucBasligi(r: UrunSonucu, aylar: readonly string[], eksik: boolean, u: Gerilik): string {
  const son = ayUzun(aylar.at(-1)!);
  const enAz = eksik ? 'en az ' : '', geri = gerilikMetni(u);
  if (r.durum === 'eksik') return `Yetişmiyor: ${son} sonunda ${enAz}${sayi(r.sonAcik)} adet eksik kalır`;
  if (r.ilkAcik !== null) return `${ayUzun(aylar[r.ilkAcik]!)} ayında geri kalır (${eksik ? 'en az' : 'en çok'} ${sayi(r.enAcik)} adet)${eksik ? '; sonuç eksik' : `, ${son} sonunda yetişir`}`;
  if (r.durum === 'bilinmiyor') return 'Sonuç eksik: aşağıdakiler tamamlanmadan yetişip yetişmediği söylenemez';
  if (r.durum === 'bos') return geri === null ? 'Bu aylarda açık iş yok' : `Bu aylara plan yazılmadı; ${geri}`;
  if (geri !== null) return `Yazılan plana göre ${r.fasonVar ? 'fason dışındaki işler ' : ''}her ay yetişir; ${geri}`;
  return r.fasonVar ? 'Fason dışındaki işler her ay yetişir' : 'Her ay yetişir';
}
export const gerilikBasliktaMi = (r: UrunSonucu): boolean => r.durum === 'yetisir' || r.durum === 'bos';

export interface Not { ton: 'uyari' | 'bilgi'; metin: string; rota?: boolean; fazla?: boolean }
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
  ekle(c.planGizli, 'Elle yazılan plan adedi uygulanmadı: siparişleri ya da üretim emirlerini görme yetkiniz yok.');
  for (const o of u.oplar) {
    ekle(o.suresizAdet > 0, `${opAdi(o)}: süresi yok, ${sayi(o.suresizAdet)} adedin yükü sayılmadı.`, true);
    ekle(!o.fason && o.istasyonId === null, `${opAdi(o)}: istasyonu yok, yükü bir tezgâha yazılamadı.`, true);
  }
  for (const i of c.istasyonlar) if (u.oplar.some((o) => o.istasyonId === i.id)) { const n = istasyonNotu(i); if (n !== null) l.push(n); }
  ekle(rotasizIs(u), 'Yürürlükte rotası yok; emri açılmamış adedin yükü sayılmadı.', true);
  ekle(u.rotasizEmir > 0, `${sayi(u.rotasizEmir)} adetlik emrin rotası yok, sayılmadı.`);
  ekle(u.terminsiz > 0, `Termini yok: ${sayi(u.terminsiz)} adet hiçbir aya yazılmadı.`);
  ekle(u.altParcali > 0, `Alt parçaların yükü sayılmadı: ${sayi(u.altParcali)} adedin emri henüz açılmamış.`);
  if (u.plan !== null && Math.round(u.plan.tahmin) > 0) l.push({ ton: 'bilgi', fazla: true, metin: `${sayi(u.plan.tahmin)} adet açık siparişten fazla (${tarihSaatMetni(u.plan.yazildi)}, elle yazıldı).` });
  if (u.plan !== null) {
    const l2 = u.plan.eklenen.filter((e) => Math.round(e.adet) > 0).map((e) => `${ayUzun(e.ay)} ${sayi(e.adet)}`);
    ekle(l2.length > 0, `Plan yazıldıktan sonra teslim ayına eklenen sipariş (yeni sipariş ya da değişen termin): ${l2.join(', ')} adet.`, false, 'bilgi');
  }
  ekle(u.gecikmis > 0, `${sayi(u.gecikmis)} adet geçmiş aylardan kaldı, ilk aya yazıldı.`, false, 'bilgi');
  ekle(u.taslak > 0, `${sayi(u.taslak)} adedin emri henüz taslak.`, false, 'bilgi');
  ekle(u.elleTaslak > 0, `Siparişe bağlı olmayan ${sayi(u.elleTaslak)} adetlik taslak emir sayılmadı.`, false, 'bilgi');
  ekle(u.sonraki > 0, `${String(c.aylar.length)} aydan sonra ${sayi(u.sonraki)} adet (${ayUzun(c.aylar.at(-1)!)} sonrası).`, false, 'bilgi');
  return l;
}

// İstasyonun o aydaki etkinliği: kullanılabilirlik x hız.
export const etkinlikOrani = (i: KapasiteIstasyonu, c: UrunKapasitesiCevabi): number => c.kullanilabilirlik * i.hizOrani;
const OLCUM_ADI: Record<NonNullable<KapasiteIstasyonu['olcum']>, string> = { olculdu: 'ölçülen', yetersiz: 'ölçüm yetersiz, hedef kullanıldı', 'kapsam-disi': 'ölçümü yetkinizde görünmüyor, hedef kullanıldı' };
export const olcumMetni = (i: KapasiteIstasyonu): string | null => {
  if (i.olcum === null) return null;
  const saat = i.olcumSaat === null ? null : sayi(i.olcumSaat);
  if (i.olcum === 'olculdu') return saat === null ? OLCUM_ADI.olculdu : `${saat} saatlik ölçümden`;
  return i.olcum === 'yetersiz' && saat !== null ? `${OLCUM_ADI.yetersiz}: ${saat} saat` : OLCUM_ADI[i.olcum];
};
