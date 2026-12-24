import type {
  DevreyeAraParca, DevreyeBitmisKarari, DevreyeBitmisParca, DevreyeGirdisi, DevreyeHammadde, DevreyeIstegi, DevreyeKaydi, DevreyeKaynagi, DevreyeOnizlemesi, DevreyeSayimCevabi, DevreyeYazGovdesi,
} from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { zamanMetni } from './gosterim.ts';

// 4760: devreye almanın seçimi, istek metni ve ekran cümleleri (saf).

// Kişinin sayım farkı seçimi: adım -> hesaba katılacak adet. null: seçim yapılmadı, sunucu yazılabilir farkların tamamını katar.
export type FarkSecimi = ReadonlyMap<number, number> | null;
// Önerisi değiştirilen stok satırları. yer: "konum:lot", null ise öneri sırası.
export interface DevreyeSecimi { farklar: FarkSecimi; girdiler: ReadonlyMap<string, { adet: number; yer: string | null }>; onler: ReadonlyMap<string, number>; bitmis: BitmisSecimi | null }
// konum null: son adımın istasyonu.
export interface BitmisSecimi { adet: number; konum: { id: number; etiket: string } | null }
export const BOS_SECIM: DevreyeSecimi = { farklar: null, girdiler: new Map(), onler: new Map(), bitmis: null };
// Yazmadan önce cevaplanan iki soru; null: cevaplanmadı.
export interface DevreyeCevaplari { hammadde: DevreyeHammadde | null; bitmis: DevreyeBitmisKarari | null }
export const CEVAPSIZ: DevreyeCevaplari = { hammadde: null, bitmis: null };

export const girdiAnahtari = (g: { isEmriId: number; malzemeId: number }): string => `${String(g.isEmriId)}:${String(g.malzemeId)}`;
export const onAnahtari = (a: { isEmriId: number; oncekiOpNo: number }): string => `${String(a.isEmriId)}:${String(a.oncekiOpNo)}`;

const farkMetni = (s: ReadonlyMap<number, number>): string => [...s].filter(([, adet]) => adet > 0).map(([id, adet]) => `${String(id)}:${String(adet)}`).join(',');
const girdiMetni = (s: DevreyeSecimi): string => [...s.girdiler].map(([a, x]) => `${a}:${String(x.adet)}${x.yer === null ? '' : `:${x.yer}`}`).join(',');
const onMetni = (s: DevreyeSecimi): string => [...s.onler].map(([a, adet]) => `${a}:${String(adet)}`).join(',');
const bitmisMetni = ({ bitmis }: DevreyeSecimi): string => (bitmis === null ? '' : `${String(bitmis.adet)}${bitmis.konum === null ? '' : `:${String(bitmis.konum.id)}`}`);

export function secimSorgusu(s: DevreyeSecimi): string {
  const parcalar = [
    ...(s.farklar === null ? [] : [`farklar=${farkMetni(s.farklar)}`]), ...(s.girdiler.size === 0 ? [] : [`girdiler=${girdiMetni(s)}`]), ...(s.onler.size === 0 ? [] : [`onler=${onMetni(s)}`]),
    ...(s.bitmis === null ? [] : [`bitmis=${bitmisMetni(s)}`]),
  ];
  return parcalar.length === 0 ? '' : `?${parcalar.join('&')}`;
}
// Yazma isteği ekranda görünen seçimi açıkça taşır; özet, sunucunun aynı şeyi yazdığını denetler.
export const yazGovdesi = (d: DevreyeOnizlemesi, s: DevreyeSecimi, cevap: DevreyeCevaplari, gerekce: string): DevreyeYazGovdesi => ({
  farklar: farkMetni(new Map(d.adimlar.map((a) => [a.isEmriId, a.secilen]))), girdiler: girdiMetni(s), onler: onMetni(s), bitmis: bitmisMetni(s), ozet: d.ozet,
  hammadde: yazilacakGirdiler(d).length === 0 ? null : cevap.hammadde, bitmisKarari: yazilacakBitmis(d) === null ? null : cevap.bitmis, gerekce,
});

export const secilebilir = (a: DevreyeOnizlemesi['adimlar'][number]): boolean => a.engel === null && a.fark !== null && a.fark > 0;

// Seçim başlarken ekranda görünen adetler taşınır; değişen adım dışındakiler aynı kalır. Fark değişince stok önerisi de değişir: eski
// öneriye göre yazılmış adetler bırakılır.
export function farkiDegistir(s: DevreyeSecimi, adimlar: DevreyeOnizlemesi['adimlar'], isEmriId: number, adet: number): DevreyeSecimi {
  return { ...BOS_SECIM, farklar: new Map(s.farklar ?? adimlar.filter(secilebilir).map((a) => [a.isEmriId, a.secilen] as const)).set(isEmriId, adet) };
}
export const girdiyiDegistir = (s: DevreyeSecimi, anahtar: string, x: { adet: number; yer: string | null }): DevreyeSecimi => ({ ...s, girdiler: new Map(s.girdiler).set(anahtar, x) });
export const oniDegistir = (s: DevreyeSecimi, anahtar: string, adet: number): DevreyeSecimi => ({ ...s, onler: new Map(s.onler).set(anahtar, adet) });

// 1 ile üst sınır (yoksa sınırsız) arasında tam sayı; değilse null (sunucuya gitmez).
export function gecerliAdet(metin: string, enCok: number | null): number | null {
  if (!/^\d{1,9}$/.test(metin.trim())) return null;
  const n = Number(metin);
  return n > 0 && (enCok === null || n <= enCok) ? n : null;
}

const sayi = (n: number): string => n.toLocaleString('tr-TR');
const birimli = (miktar: string, birim: string | null): string => `${miktar.replace('.', ',')}${birim === null ? '' : ` ${birim}`}`;
const yerMetni = (k: { konum: string; lotNo: string | null }): string => `${k.konum}${k.lotNo === null ? '' : ` · lot ${k.lotNo}`}`;
export const kaynakMetni = (k: DevreyeKaynagi, birim: string | null): string => `${birimli(k.miktar, birim)} · ${yerMetni(k)}`;
export const malzemeMetni = (x: { kod: string | null; ad: string | null }): string => [x.kod, x.ad].filter((m) => m !== null).join(' ');
export const yerSecenekleri = (g: DevreyeGirdisi): { deger: string; baslik: string }[] =>
  g.adaylar.map((a) => ({ deger: `${String(a.konumId)}:${String(a.partiId ?? 0)}`, baslik: `${yerMetni(a)} · ${birimli(a.eldeki, g.birim)}` }));

export const girdiNotlari = (g: DevreyeGirdisi): string[] => (g.engel !== null ? [g.engel] : [
  ...(g.adet > g.onerilen ? [`Önerilenden ${sayi(g.adet - g.onerilen)} adet çok düşülecek.`] : []),
  ...(g.verilen === '0' ? [] : [`${birimli(g.verilen, g.birim)} emre önceden verilmiş, düşüldü.`]),
  ...(g.eksik === null ? [] : [`${birimli(g.eksik, g.birim)} CORE stoğunda yok.`]),
]);
export const miktarMetni = birimli;
// Kişi hammaddenin depoda hâlâ görünüp görünmediğine bu tarihlerle karar verir; kayıt yoksa tarih uydurulmaz.
export const sayimNotlari = (g: DevreyeGirdisi): string[] => (g.engel !== null ? [] : [
  g.sonSayim === null ? 'Sayım kaydı yok' : `Son sayım ${zamanMetni(g.sonSayim)}`, ...(g.acilisGirisi === null ? [] : [`Açılış girişi ${zamanMetni(g.acilisGirisi)}`]),
]);

// Ara parçanın ne olacağı: eksik önüne girer, fazla önünden düşer.
export function onIslemi(a: DevreyeAraParca): string | null {
  if (a.engel !== null || a.adet === null || a.adet === 0) return null;
  const adet = `${sayi(a.adet)} parça`;
  return a.yon === 'eksik' ? `${adet} girer${a.konum === null ? '' : ` · ${a.konum}`}` : `${adet} düşer`;
}
export const onNotlari = (a: DevreyeAraParca): string[] => [
  ...(a.engel === null ? [] : [a.engel]), ...a.kaynaklar.map((k) => kaynakMetni(k, a.birim)),
  ...(a.yetmeyen === null ? [] : [`${birimli(a.yetmeyen, a.birim)} CORE stoğunda bulunamadı.`]), ...a.uyarilar,
];

// Sunucunun bitmiş parçada reddettiği konum türleri seçicide çıkmaz; seçili yer aramada bulunmasa da listede kalır.
const BITMIS_KONUMU_OLMAYAN: readonly KonumTuru[] = ['karantina', 'hurda', 'yolda', 'fason', 'kabul', 'kisi', 'bileme_bekler', 'bilemede'];
export function bitmisYerleri(satirlar: readonly { id: number; kod: string; ad: string | null; tur: KonumTuru }[], secili: BitmisSecimi['konum']): { deger: string; baslik: string }[] {
  const l = satirlar.filter((k) => !BITMIS_KONUMU_OLMAYAN.includes(k.tur)).map((k) => ({ deger: String(k.id), baslik: k.ad === null ? k.kod : `${k.kod} · ${k.ad}` }));
  return secili === null || l.some((x) => x.deger === String(secili.id)) ? l : [{ deger: String(secili.id), baslik: secili.etiket }, ...l];
}
export const bitmisNotlari = (b: DevreyeBitmisParca): string[] => [
  ...(b.engel === null ? [] : [b.engel]), ...(b.girilmis === 0 ? [] : [`${sayi(b.girilmis)} parça depoya zaten girmiş, düşüldü.`]),
];

// ---- Yazma -------------------------------------------------------------------------------------------------------------------------
export const yazilacakGirdiler = (d: DevreyeOnizlemesi): DevreyeGirdisi[] => d.girdiler.filter((g) => g.engel === null && g.adet > 0);
const yazilacakOnler = (d: DevreyeOnizlemesi): (DevreyeAraParca & { adet: number })[] => d.araParcalar.flatMap((a) => (a.engel === null && a.adet !== null && a.adet > 0 ? [{ ...a, adet: a.adet }] : []));
export const yazilacakBitmis = (d: DevreyeOnizlemesi): DevreyeBitmisParca | null => (d.bitmis !== null && d.bitmis.engel === null && d.bitmis.adet > 0 ? d.bitmis : null);

// Yazmayı durduran ilk neden; yoksa null.
export const EKSIK_COZUMU = 'Adedi azaltın ya da satırı çıkarın.';
// Onaylayan seçimi değiştiremez.
export const ISTEKTE_EKSIK_COZUMU = 'Stok girilince onaylanabilir; girilmeyecekse reddedin.';
export const istekCevaplari = (i: DevreyeIstegi): DevreyeCevaplari => ({ hammadde: i.hammadde, bitmis: i.bitmisKarari });
export function yazmaEngeli(d: DevreyeOnizlemesi, { hammadde, bitmis }: DevreyeCevaplari, cozum = EKSIK_COZUMU): string | null {
  const girdiler = yazilacakGirdiler(d);
  const onler = yazilacakOnler(d);
  if (girdiler.length + onler.length === 0 && yazilacakBitmis(d) === null && d.adimlar.every((a) => a.secilen === 0)) return 'Yazılacak satır yok.';
  if (girdiler.length > 0 && hammadde === null) return 'Hammadde sorusunu cevaplayın.';
  if (yazilacakBitmis(d) !== null && bitmis === null) return 'Bitmiş parça sorusunu cevaplayın.';
  const g = hammadde === 'dus' ? girdiler.find((x) => x.eksik !== null) : undefined;
  if (g !== undefined) return `OP ${String(g.opNo)} hammaddesi yetmiyor: ${birimli(g.eksik ?? '', g.birim)} eksik. ${cozum}`;
  const a = onler.find((x) => x.yetmeyen !== null);
  return a === undefined ? null : `OP ${String(a.opNo)} önündeki fazla parça stokta bulunamadı: ${birimli(a.yetmeyen ?? '', a.birim)} eksik. ${cozum}`;
}

// Onay penceresinin düz cümleleri: basınca tam olarak ne yazılacağı.
export function yazmaOzeti(d: DevreyeOnizlemesi, { hammadde, bitmis }: DevreyeCevaplari): string[] {
  const b = yazilacakBitmis(d);
  return [
    ...d.adimlar.filter((a) => a.secilen > 0).map((a) => `OP ${String(a.opNo)} adedine ${sayi(a.secilen)} eklenecek.`),
    ...yazilacakGirdiler(d).map((g) => (hammadde === 'dus'
      ? `${birimli(g.miktar, g.birim)} ${malzemeMetni(g)} stoktan düşülecek (OP ${String(g.opNo)}, ${sayi(g.adet)} adet).`
      : `${malzemeMetni(g)} düşülmeyecek; OP ${String(g.opNo)} için ${sayi(g.adet)} adet bir daha önerilmeyecek.`)),
    ...yazilacakOnler(d).map((a) => (a.yon === 'eksik'
      ? `${a.konum ?? ''} istasyonuna ${sayi(a.adet)} ara parça girecek (OP ${String(a.opNo)} önü).` : `OP ${String(a.opNo)} önünden ${sayi(a.adet)} fazla ara parça düşülecek.`)),
    ...(b === null ? [] : [bitmis === 'gir' ? `${sayi(b.adet)} bitmiş parça ${malzemeMetni(b)} depoya girecek: ${b.konum ?? ''}.`
      : `${sayi(b.adet)} bitmiş parça ${malzemeMetni(b)} depoya girmeyecek ve bir daha önerilmeyecek.`]),
  ];
}

export const sayimSonucu = (c: DevreyeSayimCevabi): string => (c.toplam === 0 ? 'Yazılmayı bekleyen SmartES sayımı yok.'
  : `Bekleyen ${sayi(c.toplam)} SmartES kaydından ${sayi(c.yazilan)} tanesi yazıldı, ${c.bekleyen === 0 ? 'bekleyen kalmadı' : `${sayi(c.bekleyen)} tanesi bekliyor`}.`);

// Emrin geçmişinde bir devreye almanın yazdıkları.
export function kayitSatirlari(k: DevreyeKaydi): string[] {
  return k.satirlar.map((x) => {
    const op = `OP ${String(x.opNo)}`;
    if (x.tur === 'fark') return `${op} adedine ${sayi(x.adet)} eklendi.`;
    if (x.tur === 'bitmis') return `${op}: ${sayi(x.adet)} bitmiş parça ${k.bitmisKarari === 'gir' ? 'depoya girdi' : 'depoya girilmedi (zaten kayıtlı ya da sevk edilmiş)'}.`;
    const malzeme = `${x.miktar === null ? '' : `${birimli(x.miktar, x.birim)} `}${x.malzeme ?? ''}`.trim();
    if (x.tur === 'girdi') return k.hammadde === 'dus' ? `${op}: ${sayi(x.adet)} adet için ${malzeme} düşüldü.` : `${op}: ${sayi(x.adet)} adetlik hammadde düşülmedi (depo sayılmış).`;
    return `${op} önü${x.tur === 'eksik' ? 'ne' : 'nden'} ${sayi(x.adet)} ara parça ${x.tur === 'eksik' ? 'girdi' : 'düşüldü'}.`;
  });
}
export const geriAlmaMetni = (g: NonNullable<DevreyeKaydi['geriAlma']>): string => `Geri alındı: ${zamanMetni(g.zaman)} · ${g.kisiAd ?? 'kişi okunamadı'} · ${g.gerekce}`;
// İkinci kişi onayıyla yazılan kayıtta iki ad da görünür.
export const kayitKisileri = (k: DevreyeKaydi): string[] => (k.onayli ? [`Hazırlayan: ${k.hazirlayanAd ?? 'kişi okunamadı'}`, `Onaylayan: ${k.kisiAd ?? 'kişi okunamadı'}`] : [k.kisiAd ?? '—']);
