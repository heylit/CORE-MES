// Emir tamamlama, statülü stok, stok değeri, emirsiz çıkış, alış fiyatı.
import type { MalzemeIstegiDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin } from './ortak.ts';
import { DORT_ONDALIK } from './yardimci.ts';

export function ihtiyacToplami(satirlar: readonly { malzemeId: number; brut: string }[]): Map<number, bigint> {
  const onBinde = new Map<number, bigint>();
  for (const s of satirlar) {
    const p = DORT_ONDALIK.exec(s.brut.trim());
    if (!p) throw new Error(`Brüt ihtiyaç biçimi geçersiz: ${s.brut}`);
    const d = BigInt(p[1] ?? '0') * 10000n + BigInt((p[2] ?? '').padEnd(4, '0'));
    onBinde.set(s.malzemeId, (onBinde.get(s.malzemeId) ?? 0n) + d);
  }
  return new Map([...onBinde].map(([id, d]) => [id, (d + 9n) / 10n]));
}
// Mal kabulün malzeme başına ayırma seçimi. Satırın emri talepte "Emre rezerve et" işaretliyse sıranın önüne geçer (önde); işaret
// kaldırılmışsa bu kabulün sırasından çıkar (hariç; 4680), açılışta rezerve istemiş olsa da. Aynı malzeme ve emirde işaretli satır da
// varsa işaret geçerlidir.
export interface RezerveSecimi { onde: Map<number, Set<number>>; haric: Map<number, Set<number>> }
export function rezerveSecimi(satirlar: readonly { malzemeId: number; uretimEmriId: number; emreRezerve: boolean }[]): RezerveSecimi {
  const onde = new Map<number, Set<number>>();
  const haric = new Map<number, Set<number>>();
  const ekle = (m: Map<number, Set<number>>, x: { malzemeId: number; uretimEmriId: number }) => m.set(x.malzemeId, (m.get(x.malzemeId) ?? new Set()).add(x.uretimEmriId));
  for (const x of satirlar) if (x.emreRezerve) ekle(onde, x);
  for (const x of satirlar) if (!x.emreRezerve && onde.get(x.malzemeId)?.has(x.uretimEmriId) !== true) ekle(haric, x);
  return { onde, haric };
}
// Emre verilmiş net sarf brütten düşülür; fazla verilmişse kalan sıfırdır (artanın iadesi ayrı iştir).
export const kalanSarf = (brut: bigint, verilen: bigint): bigint => (brut > verilen ? brut - verilen : 0n);
// Engel sırası: emir bitmeden stok tamamlanmaz; eksik varsa ilk sistemdeki gibi reddedilir; yapılacak bir şey yoksa ikinci kez yazılmaz.
export function tamamlamaEngeli(d: { durum: string; eksikVar: boolean; yapilacakVar: boolean }): string | null {
  if (d.durum !== 'bitti') return 'Emir bitmedi; stokta tamamlama bitmiş emirde yapılır.';
  if (d.eksikVar) return 'Eksik malzeme var; önce eksikleri teslim alın.';
  if (!d.yapilacakVar) return 'Bu emir stokta zaten tamamlandı.';
  return null;
}

// Malzeme isteği yalnız ileri gider: açık (ya da stok yok) hazırlanır; açık, stok yok ya da hazırlanan teslim edilir ya da iptal
// edilir. Kapanan değişmez.
export type IstekGecisi = 'hazirla' | 'teslim' | 'iptal';
export const ISTEK_GECIS_KAYNAKLARI: Record<IstekGecisi, readonly MalzemeIstegiDurumu[]> = {
  hazirla: ['acik', 'stok_yok'],
  teslim: ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'],
  iptal: ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'],
};
export function istekGecisEngeli(durum: MalzemeIstegiDurumu, gecis: IstekGecisi): string | null {
  if (ISTEK_GECIS_KAYNAKLARI[gecis].includes(durum)) return null;
  if (durum === 'teslim') return 'İstek teslim edildi; değiştirilemez.';
  if (durum === 'iptal') return 'İstek iptal edildi; değiştirilemez.';
  return 'İstek zaten hazırlanıyor.';
}

// ---- Statülü stok (#1108, STK-S1, STK-S4) -----------------------------------------------------------------------------------
// Statü yalnız hareketle değişir: değişim aynı statüye olmaz, statüdeki mevcuttan fazlası taşınmaz (statülü stok eksiye düşmez).
export function statuDegisimiEngeli(kaynakStatuId: number | null, hedefStatuId: number | null, mevcut: string, miktar: string): string | null {
  if (kaynakStatuId === hedefStatuId) return 'Kaynak ve hedef statü aynı.';
  if (binde(mevcut) < binde(miktar)) return `Statüde yeterli stok yok. Mevcut: ${bindenMetin(binde(mevcut))}.`;
  return null;
}
// Toplam stoğun statü kırılımı: önce serbest, sonra statü kimliği sırası. Bekleme süresi statüye girişten sayılır: satırın
// ilk girişi o statüdeki en eski giriştir (statü değişiminde yeni satır değişim anıyla açılır).
export function statuKirilimi(b: readonly { statuId: number | null; miktar: string; ilkGiris: string }[]): { statuId: number | null; miktar: string; ilkGiris: string }[] {
  const t = new Map<number | null, { miktar: bigint; ilkGiris: string }>();
  for (const x of b) {
    const o = t.get(x.statuId);
    t.set(x.statuId, { miktar: (o?.miktar ?? 0n) + binde(x.miktar), ilkGiris: o && Date.parse(o.ilkGiris) <= Date.parse(x.ilkGiris) ? o.ilkGiris : x.ilkGiris });
  }
  return [...t].filter(([, v]) => v.miktar !== 0n).sort(([a], [c]) => (a ?? 0) - (c ?? 0)).map(([statuId, v]) => ({ statuId, miktar: bindenMetin(v.miktar), ilkGiris: v.ilkGiris }));
}
// Statü Reçete ve Rota'nın rota tanımından gelir (recete_rota_statu); stok yalnız kimliğini tutar. Statü kartına malzeme numarası
// metniyle bağlıdır (yabancı anahtar yok): kart kodu büyük harfe çevrilip karşılaştırılır, malzemeler de kodu böyle arar.
export interface StatuOzeti { id: number; malzemeNo: string; ad: string; urunKodu: string | null }
const statuKodu = (kod: string): string => kod.trim().toLocaleUpperCase('tr-TR');
// Statü tek bir kartın OP durumudur; başka kartın statüsüne geçilmez (statuKodu kuralıyla). Listede olmayan statüyü yabancı anahtar reddeder.
export function statuKartEngeli(statuKarti: string | undefined, kartKodu: string | null): string | null {
  if (statuKarti === undefined || (kartKodu !== null && statuKodu(statuKarti) === statuKodu(kartKodu))) return null;
  return `Bu statü ${statuKarti} kartına ait; bu karta verilemez.`;
}
// Metnin statü adında, statünün malzeme kodunda ya da mamül kodunda geçtiği statüler ("OP 10" gibi).
export function statuAramasi(statuler: readonly StatuOzeti[], metin: string): number[] {
  const m = metin.trim().toLocaleLowerCase('tr-TR');
  if (m === '') return [];
  return statuler.filter((s) => [s.ad, s.malzemeNo, s.urunKodu ?? ''].some((x) => x.toLocaleLowerCase('tr-TR').includes(m))).map((s) => s.id);
}
// Statülerin bağlı olduğu kart kodları, tekrarsız.
export const statuKodlari = (statuler: readonly StatuOzeti[]): string[] => [...new Set(statuler.map((s) => statuKodu(s.malzemeNo)).filter((k) => k !== ''))];
// Kartın tanımlı ama stoğu olmayan statüleri, kimlik sırasıyla (ayrıntıda salt okunur "tanımlı, stok yok" satırı).
export function stoksuzStatuler(statuler: readonly StatuOzeti[], kartKodu: string, kirilim: readonly { statuId: number | null }[]): { statuId: number }[] {
  const kod = statuKodu(kartKodu);
  const stoklu = new Set(kirilim.flatMap((k) => (k.statuId === null ? [] : [k.statuId])));
  return statuler.filter((s) => statuKodu(s.malzemeNo) === kod && !stoklu.has(s.id)).map((s) => s.id).sort((a, b) => a - b).map((statuId) => ({ statuId }));
}

// ---- Stok değeri (kullanıcı kararı 12.10.2026, #544: ağırlıklı ortalama alış fiyatı) ------------------------------------------
// Değer = her kartın pozitif toplamı x birim fiyat (TRY; servis ağırlıklı ortalama alış fiyatını verir). Fiyatı (ya da TRY karşılığı) olmayan stoklu kart değere katılmaz,
// sayılır; hiç fiyatlı kart yoksa değer null (sıfır uydurulmaz). Hesap tam sayıyla: miktar binde, fiyat on binde, sonuç kuruşa yarım yukarı.
const FIYAT = /^(\d+)(?:\.(\d+))?$/;
export function onBinde(fiyat: string): bigint {
  const p = FIYAT.exec(fiyat.trim());
  if (!p) throw new Error(`Fiyat biçimi geçersiz: ${fiyat}`);
  const ondalik = (p[2] ?? '').padEnd(5, '0');
  const kesik = BigInt(p[1]!) * 10000n + BigInt(ondalik.slice(0, 4));
  return Number(ondalik[4]) >= 5 ? kesik + 1n : kesik;
}
export function stokDegeri(toplamlar: readonly { malzemeId: number; toplam: string }[], tryFiyat: ReadonlyMap<number, string | null>): { deger: string | null; fiyatsizKart: number } {
  let toplam = 0n, fiyatli = 0, fiyatsizKart = 0;
  for (const t of toplamlar) {
    const m = binde(t.toplam);
    if (m <= 0n) continue;
    const f = tryFiyat.get(t.malzemeId) ?? null;
    if (f === null) { fiyatsizKart += 1; continue; }
    fiyatli += 1;
    toplam += m * onBinde(f);
  }
  if (fiyatli === 0) return { deger: null, fiyatsizKart };
  const kurus = (toplam + 50000n) / 100000n;
  return { deger: `${kurus / 100n}.${(kurus % 100n).toString().padStart(2, '0')}`, fiyatsizKart };
}


// ---- Emirsiz stok çıkışı (2623 a, 2594 b) --------------------------------------------------------------------------------------
// Emre bağlı olmayan, genel kullanıma giden çıkışlar ve sayım eksiği (2709 c) genel giderin "diğer" bileşenine girer. Sevk (satış)
// ve tedarikçiye iade tüketim değildir; üretime sarf hep emirlidir. Sayım eksiği aynı ayın sayım fazlasıyla netleşmez.
export const EMIRSIZ_CIKIS_NEDENLERI = ['diger', 'numune', 'fire'] as const;
// Tutar = her çıkışın miktarı x çıkış anındaki son alış fiyatı (TRY), kuruşa yarım yukarı. 2710 b: fiyatı bilinmeyen çıkış toplama
// girmez, sayısı ayrı döner; sıfır fiyat uydurulmaz. Çıkış yoksa tutar sıfırdır.
export function emirsizCikisTutari(cikislar: readonly { miktar: string; fiyat: string | null }[]): { tutar: string; fiyatsizCikis: number } {
  let toplam = 0n, fiyatsizCikis = 0;
  for (const c of cikislar) {
    if (c.fiyat === null) { fiyatsizCikis += 1; continue; }
    toplam += binde(c.miktar) * onBinde(c.fiyat);
  }
  const kurus = (toplam + 50000n) / 100000n;
  return { tutar: `${kurus / 100n}.${(kurus % 100n).toString().padStart(2, '0')}`, fiyatsizCikis };
}

// ---- Alış fiyatı ile değerleme (1382 d) ----------------------------------------------------------------------------------------
// Mal kabuller zaman sırasıyla işlenir; her kesimde (o andan önceki olaylar; null bütün geçmiş) kart başına iki fiyat çıkar:
// - Hareketli ortalama: mal kabulde (eldeki x ortalama + miktar x fiyat) / (eldeki + miktar). Eldeki, hareketten önceki stoktur;
//   eksiyse sıfır sayılır. Çıkış ortalamayı değiştirmez. Ortalama yokken (ilk fiyatlı kabul) eldeki her şey o fiyatla sayılır.
//   Geri alınan mal kabul kendi fiyatıyla çıkar: (eldeki x ortalama - miktar x fiyat) / (eldeki - miktar); kalan sıfırsa ya da
//   sonuç eksiye düşerse ortalama değişmez.
// - Son alış: geri alınmamış en son fiyatlı mal kabulün fiyatı.
// Fiyatı olmayan mal kabul (TRY karşılığı yok) fiyatı değiştirmez. Fiyat TRY, on binde yuvarlanır (yarım yukarı).
export interface AlisOlayi { malzemeId: number; zaman: string; miktar: string; once: string; malKabulSatirId: number; geri: boolean; fiyat: string | null }
export interface AlisFiyatlari { ortalama: string | null; sonAlis: string | null }
function onBindenMetin(d: bigint): string {
  const kalan = (d % 10000n).toString().padStart(4, '0').replace(/0+$/, '');
  return kalan === '' ? `${d / 10000n}` : `${d / 10000n}.${kalan}`;
}
const yuvarlaBol = (pay: bigint, payda: bigint): bigint => (2n * pay + payda) / (2n * payda);
export function alisFiyatlari(olaylar: readonly AlisOlayi[], kesimler: readonly (string | null)[]): Map<number, AlisFiyatlari>[] {
  const sinirlar = kesimler.map((k) => (k === null ? Infinity : Date.parse(k)));
  const sonuc = kesimler.map(() => new Map<number, AlisFiyatlari>());
  const kartlar = new Map<number, AlisOlayi[]>();
  for (const o of olaylar) kartlar.set(o.malzemeId, [...(kartlar.get(o.malzemeId) ?? []), o]);
  for (const [malzemeId, liste] of kartlar) {
    const sirali = [...liste].sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman));
    let ortalama: bigint | null = null;
    const acik: { malKabulSatirId: number; fiyat: bigint }[] = [];
    const yaz = (i: number) => {
      const son = acik.at(-1);
      sonuc[i]!.set(malzemeId, { ortalama: ortalama === null ? null : onBindenMetin(ortalama), sonAlis: son === undefined ? null : onBindenMetin(son.fiyat) });
    };
    const bekleyen = sinirlar.map((_, i) => i).sort((a, b) => sinirlar[a]! - sinirlar[b]!);
    let k = 0;
    for (const o of sirali) {
      const an = Date.parse(o.zaman);
      while (k < bekleyen.length && sinirlar[bekleyen[k]!]! <= an) yaz(bekleyen[k++]!);
      if (o.fiyat === null) continue;
      const f = onBinde(o.fiyat), q = binde(o.miktar), eldeki = binde(o.once) > 0n ? binde(o.once) : 0n;
      if (!o.geri) {
        acik.push({ malKabulSatirId: o.malKabulSatirId, fiyat: f });
        ortalama = ortalama === null || eldeki === 0n ? f : yuvarlaBol(eldeki * ortalama + q * f, eldeki + q);
        continue;
      }
      const i = acik.findIndex((x) => x.malKabulSatirId === o.malKabulSatirId);
      if (i >= 0) acik.splice(i, 1);
      const pay = ortalama === null ? -1n : eldeki * ortalama - q * f;
      if (ortalama !== null && eldeki > q && pay >= 0n) ortalama = yuvarlaBol(pay, eldeki - q);
    }
    while (k < bekleyen.length) yaz(bekleyen[k++]!);
  }
  return sonuc;
}

// ---- Müşterinin malı (5459) ----------------------------------------------------------------------------------------------------
// Malın işe uyduğunu `sahibininIsiMi` söyler (üretim emirleri; açılış uyarısı da onu kullanır).
// Müşterinin adı yazılmaz: iletiyi firma okuma yetkisi olmayan operatör de görür. Kimin malzemesi olduğu kartta yazar.
export const musteriMaliIletisi = (kod: string, emirNo: string, musteriSayisi: number): string => `${kod} müşterinin gönderdiği malzeme; ${
  musteriSayisi === 0 ? `${emirNo} işinin müşterisi yok` : musteriSayisi > 1 ? `${emirNo} birden çok müşteriye gidiyor` : `${emirNo} başka müşterinin işi`}. Kimin malzemesi olduğu malzeme kartında yazar.`;
export const musteriFazlasiIletisi = (emirNo: string, fazla: string, kodlar: readonly string[]): string =>
  `${emirNo}: siparişten fazla çıkan ${fazla} adet müşterinin gönderdiği malzemeden yapıldı (${kodlar.join(', ')}). Başkasına satmadan önce müşteriye sorun.`;
export const SIPARIS_BASKA_MUSTERI = (kod: string): string => `${kod} başka müşterinin malzemesi; bu siparişle sevk edilmez. Kimin malzemesi olduğu malzeme kartında yazar.`;
export const MUSTERI_MALI_SEVK = (kod: string): string => `${kod} müşterinin gönderdiği malzeme; elle sevk edilmez. Geri gönderiyorsanız çıkış nedeninde "Müşteriye iade" seçin.`;
