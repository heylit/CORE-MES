/* Durum kaydı (events) yalnız aynı işin durumu bu tablette değişince gönderilir. İş değiştirmek ya da sayfayı yenilemek işin durumunu
   değiştirmez: yenilemeden sonra etkin iş listenin ilk işidir ve onun eski durumunu yeniden göndermek CORE'da ret bırakıyordu
   (durmuş işte "Duruş nedeni yok", duraklamış işte "Yalnız çalışan iş duraklatılır"; ikinci tarayıcı turu Y3). Eski işin
   duraklatılması iş değiştirmenin kendi kaydıdır (is-gecisi.ts). */
export interface DurumIzi { no?: unknown; state?: unknown }

export const durumKaydiGerekir = (onceki: DurumIzi | null | undefined, simdiki: DurumIzi): boolean =>
  onceki !== null && onceki !== undefined && onceki.no === simdiki.no && onceki.state !== simdiki.state;

/* T3: "bu durumda geçen süre" işin son durum kaydından (sunucudaki kayıt, tabletin saatiyle) okunur. Tabletin yerel kaydı yalnız etkin işi
   tutar: yenileme sonrası etkin iş başka iş olunca, çalışan işe geri dönünce ya da başka cihazda süre sıfırdan başlıyordu. Son kayıt işin
   bugünkü durumu değilse (kayıt henüz gitmemiş) süre bilinmez: null, ekran kendi saatini korur. */
export interface DurumKaydiSatiri { state?: unknown; at?: unknown; pkgId?: unknown; orderNo?: unknown }
/* is verilirse yalnız o işin kaydı sayılır (paketi varsa paketle, yoksa emir numarasıyla): sunucu süzgeci atsa da başka işin daha yeni
   kaydı bu işin süresi olmaz. */
export function durumBaslangici(kayitlar: readonly DurumKaydiSatiri[], durum: string, is?: { pkgId: string | null; orderNo: string }): number | null {
  const bu = (k: DurumKaydiSatiri) => is === undefined || (is.pkgId !== null ? k.pkgId === is.pkgId : k.orderNo === is.orderNo);
  let son: { state?: unknown; at: number } | null = null;
  for (const k of kayitlar) if (bu(k) && typeof k.at === 'number' && Number.isFinite(k.at) && (son === null || k.at >= son.at)) son = { state: k.state, at: k.at };
  return son !== null && son.state === durum ? son.at : null;
}

/* Sürenin başlangıcı hangi işin (sıra anahtarı) hangi durumu için bilindiyse onunla saklanır; ekrandaki iş ya da durum başkaysa süre
   bilinmez. yerel: başlangıç bu cihazdaki durum değişikliğidir. */
export interface SureBaslangici { anahtar: string; durum: string; at: number | null; yerel: boolean }
export const BOS_SURE: SureBaslangici = { anahtar: '', durum: '', at: null, yerel: false };

export const sureBaslangiciOku = (s: SureBaslangici, anahtar: string, durum: string): number | null =>
  s.anahtar === anahtar && s.durum === durum ? s.at : null;

/* Sunucudan okunan başlangıç, aynı işin aynı durumu için bu cihazda yazılmış daha yeni bir başlangıcı ezmez: istek cihazın kendi kaydı
   sunucuya varmadan cevaplanırsa gelen saat önceki bir çalışmanındır. Daha yeni ya da eşit saat (başka cihazın sonraki değişikliği,
   cihazın kendi kaydı) alınır. */
export function sunucuSuresiniAl(onceki: SureBaslangici, gelen: { anahtar: string; durum: string; at: number }): SureBaslangici {
  const ayni = onceki.anahtar === gelen.anahtar && onceki.durum === gelen.durum;
  if (ayni && onceki.yerel && onceki.at !== null && gelen.at < onceki.at) return onceki;
  return { ...gelen, yerel: false };
}
