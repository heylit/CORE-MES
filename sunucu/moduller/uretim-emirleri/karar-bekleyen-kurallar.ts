import { BEKLEME_NEDENI_ADLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 4943: yayınlanmış değişiklik emrinin (ECO) kararını bekleyen üretim emri atölyede durur. Karar değişiklik yönetimindedir (1123 a);
// burada yalnız okunur, bekletme defterine satır yazılmaz. Veritabanı ve saat yok.

export interface DegisiklikKarari {
  uretimEmriId: number;
  // ECO numarası.
  no: string;
  yayin: string;
  // ECO'yu yayınlayan.
  kisiId: number;
  etki: 'bekliyor' | 'hurda' | 'yeniden' | 'serbest';
}

// Emrin kendisi (derinlik 0), bölündüğü üst emirler (1, 2, ...) ve ona katılmış kollar. hedefId: kolun katıldığı emir; adet: getirdiği sağlam.
export interface KararZinciri { emirId: number; kaynakId: number; derinlik: number; katilan: boolean; hedefId: number | null; basladi: boolean; adet: number }

export interface DurduranKarar {
  no: string;
  etki: Exclude<DegisiklikKarari['etki'], 'serbest'>;
  kisiId: number;
  // Durduran ECO'ların en eski yayını: karar anı alınsaydı yayınla karar arasında yapılmış iş sonradan yazılabilirdi.
  zaman: string;
  // Emrin adımı başlamış mı: çıkış yolu iptal ya da arşivdir.
  basladi: boolean;
  // 5041: durduranların hiçbirinin kararı verilmemiş. Hurda ya da yeniden oluştur kararı da durduruyorsa emrin akıbeti bellidir, kimseden karar beklenmez.
  kararBekler: boolean;
}

// ECO başına emrin kendi satırı, yoksa bölündüğü en yakın üst emrin satırı geçerlidir; katılmış kolun bekleyen kararı da durdurur.
// Katılanın verilmiş kararı durdurmaz: karar geri alınmaz, kol ayrılmaz; üst emrin sağlam parçası kilitli kalırdı (katilanHurdaKararlari).
// "Yeniden oluştur" yalnız başlamamış emri durdurur: başlamış emir, kararın sahada uygulanmadığını gösterir (Risk 4).
export function durduranKarar(zincir: readonly KararZinciri[], kararlar: readonly DegisiklikKarari[]): DurduranKarar | null {
  const yol = zincir.filter((z) => !z.katilan).sort((a, b) => a.derinlik - b.derinlik);
  const gecerli: { k: DegisiklikKarari; basladi: boolean }[] = [];
  for (const no of new Set(kararlar.map((k) => k.no))) {
    const satiri = (id: number) => kararlar.find((k) => k.no === no && k.uretimEmriId === id);
    const i = yol.findIndex((z) => satiri(z.kaynakId) !== undefined);
    if (i >= 0) gecerli.push({ k: satiri(yol[i]!.kaynakId)!, basladi: yol.slice(0, i + 1).some((z) => z.basladi) });
    for (const z of zincir.filter((x) => x.katilan)) {
      const k = satiri(z.kaynakId);
      if (k?.etki === 'bekliyor') gecerli.push({ k, basladi: true });
    }
  }
  const durduran = gecerli.filter(({ k, basladi }) => k.etki === 'bekliyor' || k.etki === 'hurda' || (k.etki === 'yeniden' && !basladi))
    .map(({ k }) => k).sort((a, b) => Date.parse(a.yayin) - Date.parse(b.yayin) || a.no.localeCompare(b.no));
  const ilk = durduran[0];
  if (ilk === undefined || ilk.etki === 'serbest') return null;
  return { no: ilk.no, etki: ilk.etki, kisiId: ilk.kisiId, zaman: ilk.yayin, basladi: yol[0]?.basladi ?? false, kararBekler: durduran.every((k) => k.etki === 'bekliyor') };
}

// Emre katılmış kollardan hurdaya ayrılması kararlaştırılanlar: parçası emrin sağlamına karışmıştır, atölye ayırır.
// Kola katılmış kolun parçası kolun sağlamında da sayılıdır: ikisi de hurdaysa yalnız üstteki sayılır.
export interface KatilanHurdaKarari { no: string; adet: number }
export function katilanHurdaKararlari(zincir: readonly KararZinciri[], kararlar: readonly DegisiklikKarari[]): KatilanHurdaKarari[] {
  const kollar = zincir.filter((z) => z.katilan);
  return [...new Set(kararlar.map((k) => k.no))].sort().flatMap((no) => {
    const hurda = new Set(kollar.filter((z) => kararlar.some((k) => k.no === no && k.uretimEmriId === z.kaynakId && k.etki === 'hurda')).map((z) => z.kaynakId));
    const ustuHurda = (z: KararZinciri): boolean => {
      const ust = kollar.find((x) => x.kaynakId === z.hedefId);
      return ust !== undefined && (hurda.has(ust.kaynakId) || ustuHurda(ust));
    };
    const adet = kollar.filter((z) => hurda.has(z.kaynakId) && !ustuHurda(z)).reduce((t, z) => t + z.adet, 0);
    return adet === 0 ? [] : [{ no, adet }];
  });
}
export const katilanHurdaMetni = (l: readonly KatilanHurdaKarari[]): string | null =>
  l.length === 0 ? null : l.map((x) => `Bu emre katılan ${String(x.adet)} parça değişiklik emri kararıyla (${x.no}) hurdaya ayrılacak. Henüz ayrılmadıysa sağlamlardan ayırıp hurda sayın.`).join(' ');

const ON_EK = BEKLEME_NEDENI_ADLARI.degisiklik;
// Terminal, liste ve hazırlık takibi bu adı gösterir; 360 px'te sığacak kadar kısadır.
export const durduranKararAdi = (d: Pick<DurduranKarar, 'no' | 'etki'>): string => {
  switch (d.etki) {
    case 'bekliyor': return `${ON_EK} bekleniyor (${d.no})`;
    case 'hurda': return `${ON_EK}: hurdaya ayrılacak (${d.no})`;
    case 'yeniden': return `${ON_EK}: yeniden oluşturulacak (${d.no})`;
  }
};
// Durmanın nasıl kalkacağı. Kararı verilmiş emir yeniden açılamaz: başlamamışsa iptal, başlamışsa arşiv.
export const durduranKararCikisi = (d: Pick<DurduranKarar, 'etki' | 'basladi'>): string =>
  d.etki === 'bekliyor' ? 'Karar Değişiklik Yönetimi’nde verilince kendiliğinden kalkar.' : d.basladi ? 'Emri arşive alın.' : 'Emri iptal edip yenisini açın.';
export const durduranKararIletisi = (d: DurduranKarar): string =>
  `${durduranKararAdi(d)}. Adım başlatılamaz, duran adım sürdürülemez. ${durduranKararCikisi(d)}`;
// SmartES reddedilen hareketi bu nedenle yeniden dener; ileti satırda metin olarak durur.
export const durduranKararIletisiMi = (ileti: string | null): boolean => ileti !== null && ileti.startsWith(ON_EK);
// Karar verilmiş (hurda, yeniden oluştur): bekleme kendiliğinden kalkmaz.
export const kesinKararIletisiMi = (ileti: string): boolean => ileti.startsWith(`${ON_EK}:`);

// İşin anı yayından önceyse (çevrimdışı kuyruk, SmartES, elle giriş) iş karar beklenmeden yapılmıştır; kayıt gerçeği yazar.
export const durduranKararIhlali = (d: DurduranKarar | null, an: string | null): string | null =>
  d === null || (an !== null && Date.parse(an) < Date.parse(d.zaman)) ? null : durduranKararIletisi(d);
// Geçmiş giriş gün taşır: gün yayının tesis gününden önce olmalıdır.
export const durduranKararGunIhlali = (d: DurduranKarar | null, gun: string, yayinGunu: string): string | null =>
  d === null || gun < yayinGunu ? null : durduranKararIletisi(d);
