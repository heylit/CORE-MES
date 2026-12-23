import type { KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';

// 4901: ilk parça kararı bekleyen satırın ölçü durumu ve gerekçe koşulu; Bugün ve kalite istasyonu aynı metni gösterir. Karar kuralı
// sunucudadır, buradaki yalnız hangi adımın açılacağını seçer.
type Emir = KmIlkParcaBekleyenCevabi['emirler'][number];

export function ilkParcaOlcuOzeti(e: Pick<Emir, 'olcu'>): { metin: string; ton: 'iyi' | 'kotu' | 'uyari' } | null {
  const o = e.olcu;
  if (o === undefined) return null;
  if (o.durum === 'plansiz') return { metin: 'Kontrol planında ölçü yok', ton: 'uyari' };
  const girilen = `${String(o.girilen)}/${String(o.beklenen)} ölçü`;
  if (o.durum === 'sinirDisi') return { metin: `${girilen}, ${String(o.sinirDisi)} sınır dışı`, ton: 'kotu' };
  return { metin: girilen, ton: o.durum === 'tam' ? 'iyi' : 'uyari' };
}

export const ilkParcaPeriyodikBekliyor = (e: Pick<Emir, 'bekledigi'>): boolean => e.bekledigi === 'periyodik';
export const PERIYODIK_BEKLER = 'Periyodik numune kararını bekliyor';
export const PERIYODIK_YERI = 'Karar, Üretim Terminali\'nin kalite istasyonunda "Numune ve lot" sekmesinde verilir.';

// Onay, ölçülen parçayı değil karar bekleyen bütün adedi sağlama geçirir; onaylayan ikisini yan yana görür.
export function ilkParcaOnayMetni(e: Pick<Emir, 'kararBekleyenAdet' | 'olcu'>): string {
  const ozet = ilkParcaOlcuOzeti(e);
  return [
    `Onayla ${String(e.kararBekleyenAdet)} parça sağlam olur${(e.olcu?.girilen ?? 0) > 0 && e.kararBekleyenAdet > 1 ? '; ölçüler yalnız ilk parçanındır' : ''}.`,
    ...(ozet === null ? [] : [`İlk parça: ${ozet.metin}.`]),
    ...(e.olcu?.olcen ? [`Ölçen: ${e.olcu.olcen}.`] : []),
  ].join(' ');
}

export const ilkParcaGerekceIster = (e: Pick<Emir, 'olcu'>, karar: 'onay' | 'ret'): boolean => karar === 'ret' || e.olcu?.gerekceGerekli === true;
