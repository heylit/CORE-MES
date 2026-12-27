import type { DenetciKademesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import type { BulguSeviyesi, CevapGovdesi, CevapSonucu, IcDenetimlerCevabi, IcDenetimSatiri, IcDenetimSorusu } from '#paylasilan/sozlesme/ic-denetimler.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';

export const UC = '/denetim-hazirlik/ic-denetimler';

export const SONUCLAR: readonly { anahtar: CevapSonucu; ad: string; ton: RozetTonu }[] = [
  { anahtar: 'uygun', ad: 'Uygun', ton: 'tamam' }, { anahtar: 'uygun_degil', ad: 'Uygun değil', ton: 'hata' },
  { anahtar: 'gozlem', ad: 'Gözlem', ton: 'uyari' }, { anahtar: 'bakilmadi', ad: 'Bakılmadı', ton: 'pasif' },
];
export const sonucBilgisi = (s: CevapSonucu) => SONUCLAR.find((x) => x.anahtar === s) ?? SONUCLAR[0]!;
export const SEVIYELER: readonly { deger: BulguSeviyesi; baslik: string }[] = [{ deger: 'minor', baslik: 'Minör' }, { deger: 'major', baslik: 'Majör' }];
export const gunMetni = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('.');

export const TAKIP_GUNU = 30;
export function gunEkle(iso: string, gun: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
}

// surum: cevabın yazmaya başlandığı andaki sürümü; araya giren cevap onunla anlaşılır (cevap yokken 0).
export interface CevapFormu { surum: number; sonuc: CevapSonucu; gorulen: string; bakilmamaNedeni: string; sorumluId: string; takipTarihi: string; seviye: BulguSeviyesi }
export const bosForm = (sonuc: CevapSonucu, bugun: string): CevapFormu =>
  ({ surum: 0, sonuc, gorulen: '', bakilmamaNedeni: '', sorumluId: '', takipTarihi: gunEkle(bugun, TAKIP_GUNU), seviye: 'minor' });
export const cevaptanForm = (c: NonNullable<IcDenetimSorusu['cevap']>, bugun: string): CevapFormu => ({
  ...bosForm(c.sonuc, bugun), surum: c.surum, gorulen: c.gorulen ?? '', bakilmamaNedeni: c.bakilmamaNedeni ?? '',
  ...(c.sonuc === 'uygun_degil' ? { sorumluId: String(c.sorumlu?.id ?? ''), takipTarihi: c.takipTarihi ?? '', seviye: c.seviye ?? 'minor' } : {}),
});

// Sonucun istemediği alan gönderilmez: "uygun değil" kalkınca sorumlu, tarih ve seviye de kalkar.
export function govde(soruId: number, f: CevapFormu): CevapGovdesi {
  const bulgu = f.sonuc === 'uygun_degil';
  return {
    soruId, sonuc: f.sonuc, surum: f.surum, gorulen: f.gorulen.trim() === '' ? null : f.gorulen.trim(), bakilmamaNedeni: f.sonuc === 'bakilmadi' ? f.bakilmamaNedeni.trim() : null,
    sorumluId: bulgu ? Number(f.sorumluId) : null, takipTarihi: bulgu ? f.takipTarihi : null, seviye: bulgu ? f.seviye : null,
  };
}
export function hatalari(f: CevapFormu): Partial<Record<keyof CevapFormu, string>> {
  const bulgu = f.sonuc === 'uygun_degil';
  return {
    ...((bulgu || f.sonuc === 'gozlem') && f.gorulen.trim() === '' ? { gorulen: 'Ne görüldüğünü yazın.' } : {}),
    ...(f.sonuc === 'bakilmadi' && f.bakilmamaNedeni.trim() === '' ? { bakilmamaNedeni: 'Neden bakılmadığını yazın.' } : {}),
    ...(bulgu && f.sorumluId === '' ? { sorumluId: 'Sorumluyu seçin.' } : {}),
    ...(bulgu && f.takipTarihi === '' ? { takipTarihi: 'Takip tarihini girin.' } : {}),
  };
}

// Kaydedilmemiş cevaplar sekme kapanana dek kişinin tarayıcısında durur: ara vermek, geri tuşu ve sayfa yenileme yazılanı silmez.
export type Taslaklar = Record<number, CevapFormu>;
export const taslaksiz = (t: Taslaklar, soruId: number): Taslaklar => Object.fromEntries(Object.entries(t).filter(([k]) => k !== String(soruId)));
const taslakAnahtari = (kisiId: number, denetimId: number): string => `tmiv2:denetim-hazirlik:cevap:${String(kisiId)}:${String(denetimId)}`;
export function taslaklariOku(kisiId: number, denetimId: number): Taslaklar {
  try {
    const ham = JSON.parse(sessionStorage.getItem(taslakAnahtari(kisiId, denetimId)) ?? '{}') as Record<string, Partial<CevapFormu> | null>;
    const bos = bosForm('uygun', '2000-01-01');
    return Object.fromEntries(Object.entries(ham).filter((x): x is [string, CevapFormu] => {
      const f = x[1];
      return f !== null && (Object.keys(bos) as (keyof CevapFormu)[]).every((a) => typeof f[a] === typeof bos[a]) && SONUCLAR.some((s) => s.anahtar === f.sonuc);
    }));
  } catch { return {}; }
}
export function taslaklariSakla(kisiId: number, denetimId: number, t: Taslaklar): void {
  try {
    if (Object.keys(t).length === 0) sessionStorage.removeItem(taslakAnahtari(kisiId, denetimId));
    else sessionStorage.setItem(taslakAnahtari(kisiId, denetimId), JSON.stringify(t));
  } catch { /* depolama kapalıysa taslak yalnız ekranda durur */ }
}

// Sıradaki cevapsız soru: önce sonrakiler, yoksa baştan. Hepsi cevaplıysa null.
export function siradakiCevapsiz(sorular: readonly { cevap: unknown }[], i: number): number | null {
  for (let k = 1; k <= sorular.length; k += 1) {
    const j = (i + k) % sorular.length;
    if (sorular[j]?.cevap === null) return j;
  }
  return null;
}

// Geçmiş takip tarihiyle DÖF açılmaz (sunucu da reddeder): denetim bitmeden düzeltilecek soruların sırası.
export const tarihiGecenler = (sorular: readonly IcDenetimSorusu[], bugun: string): number[] =>
  sorular.flatMap((s, i) => (s.cevap?.sonuc === 'uygun_degil' && (s.cevap.takipTarihi ?? '') < bugun ? [i + 1] : []));

export const hepsiCevapli = (d: Pick<IcDenetimSatiri, 'durum' | 'soruSayisi' | 'cevapSayisi'>): boolean => d.durum === 'suruyor' && d.cevapSayisi === d.soruSayisi;

export function denetimRozeti(d: Pick<IcDenetimSatiri, 'durum' | 'planTarihi' | 'soruSayisi' | 'cevapSayisi' | 'uygunDegil'>, bugun: string): { ton: RozetTonu; metin: string } {
  if (hepsiCevapli(d)) return { ton: 'uyari', metin: `${String(d.cevapSayisi)} / ${String(d.soruSayisi ?? 0)}, bitirilmeyi bekliyor` };
  if (d.durum === 'suruyor') return { ton: 'bilgi', metin: `Sürüyor: ${String(d.cevapSayisi)} / ${String(d.soruSayisi ?? 0)}` };
  if (d.durum === 'bitti') return d.uygunDegil > 0 ? { ton: 'uyari', metin: `Bitti: ${String(d.uygunDegil)} uygun değil` } : { ton: 'tamam', metin: 'Bitti' };
  if (d.durum === 'iptal') return { ton: 'pasif', metin: 'İptal' };
  if (d.planTarihi < bugun) return { ton: 'hata', metin: 'Gecikti' };
  return d.planTarihi.slice(0, 7) === bugun.slice(0, 7) ? { ton: 'bilgi', metin: 'Bu ay' } : { ton: 'pasif', metin: 'Planlı' };
}

// Süren önce, sonra tarihi en yakın plan; kapananlarda en yenisi üstte (sunucunun sırası).
export function ayir(l: readonly IcDenetimSatiri[]): { siradaki: IcDenetimSatiri[]; kapanan: IcDenetimSatiri[] } {
  const siradaki = l.filter((d) => d.durum === 'suruyor' || d.durum === 'planli')
    .sort((a, b) => Number(b.durum === 'suruyor') - Number(a.durum === 'suruyor') || (a.planTarihi < b.planTarihi ? -1 : a.planTarihi > b.planTarihi ? 1 : a.id - b.id));
  return { siradaki, kapanan: l.filter((d) => d.durum === 'bitti' || d.durum === 'iptal') };
}

// Bölümün listesi varsa o, yoksa tek ortak liste kendiliğinden seçilir; birden çoksa kişi seçer.
export function listeOner(listeler: IcDenetimlerCevabi['listeler'], departmanNo: string): string {
  const kendi = listeler.filter((l) => String(l.departmanNo ?? '') === departmanNo && departmanNo !== '');
  const aday = kendi.length > 0 ? kendi : listeler.filter((l) => l.departmanNo === null);
  return aday.length === 1 ? String(aday[0]?.id) : '';
}
export const KADEMELER: readonly { anahtar: DenetciKademesi; ad: string }[] = [
  { anahtar: 'aday', ad: 'Aday' }, { anahtar: 'ic_denetci', ad: 'İç denetçi' }, { anahtar: 'bas_denetci', ad: 'Baş denetçi' }, { anahtar: 'yok', ad: 'Kademesi yok' },
];
export const kademeAdi = (k: DenetciKademesi | null): string => KADEMELER.find((x) => x.anahtar === k)?.ad ?? 'kademe yazılmamış';
export const denetciSecenekleri = (l: IcDenetimlerCevabi['denetciler'], departmanNo: string) =>
  l.filter((k) => k.departmanNo === null || String(k.departmanNo) !== departmanNo)
    .map((k) => ({ deger: String(k.id), baslik: `${k.ad} (${[kademeAdi(k.kademe), ...(k.departmanNo === null ? ['bölümü bilinmiyor'] : [])].join(', ')})` }));
