import { KAPANISTA_CANLI_BLOKLAR } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { tesisGunBasi, tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { TOPLANTI_CIZIM_TURLERI } from '#paylasilan/sozlesme/toplantilar.ts';
import type { AksiyonDurumu, GirdiBlogu, GirdiBloguVerisi, IlgiliGovdesi, IlgiliKayitTuru, KonuGovdesi, ToplantiCizimTuru, ToplantiDurumu } from '#paylasilan/sozlesme/toplantilar.ts';

// TOP-1: toplantı tek günlüktür (başlangıç ve bitiş tesis saatiyle aynı gün); en çok 24 saat kısıtı veritabanındadır.
export const TEK_GUN = 'Toplantı tek günlüktür: bitiş başlangıçla aynı gün olmalı.';
export const tekGunMu = (baslangic: string, bitis: string): boolean => tesisGunu(Date.parse(baslangic)) === tesisGunu(Date.parse(bitis));

// TOP-2: yalnız planlanan toplantı değiştirilir, iptal edilir ya da yapıldı işaretlenir.
export const PLANLANMADI = 'Yalnız planlanan toplantı değiştirilir.';
export const planlandiMi = (durum: ToplantiDurumu): boolean => durum === 'planlandi';

// TOP-3: "Yapıldı" başlama saatinden sonra işaretlenir; işaretlenince katılımcı ve gündem kilitlenir, karar ve aksiyon yazılmaya devam eder.
export const BASLAMADI = 'Toplantı başlamadan "Yapıldı" işaretlenemez.';
export const baslamisMi = (baslangic: string, simdi: string): boolean => Date.parse(simdi) >= Date.parse(baslangic);

// TOP-4: iptal edilen toplantıya karar ve aksiyon yazılmaz.
export const IPTAL_EDILDI = 'İptal edilen toplantıya karar ya da aksiyon yazılmaz.';

// TOP-5 (3842-1 b): aksiyon açıkken ve görevi yokken göreve çevrilir; projesiz toplantının görevi projesiz proje görevidir.
export const KAPALI_AKSIYON = 'Yalnız açık aksiyon göreve çevrilir.';
export const GOREVI_VAR = 'Bu aksiyonun görevi zaten açık.';
export function goreveCevirmeReddi(a: { aksiyonDurumu: AksiyonDurumu; gorevVar: boolean }): string | null {
  if (a.aksiyonDurumu !== 'acik') return KAPALI_AKSIYON;
  return a.gorevVar ? GOREVI_VAR : null;
}

// TOP-28 (4973): görevi olan aksiyon görevle birlikte kapanır; görevi bitmiş aksiyon toplantıdan geri açılmaz, görev açılınca açılır.
// Projesiz görev başka yerde açılamaz: onda aksiyon yeniden açılınca görev de açılır.
export const GOREVI_BITTI = 'Bu aksiyonun görevi bitti; aksiyon yalnız görevi yeniden açılınca açılır.';
export const GOREVI_BITTI_PROJESIZ = 'Bu aksiyonun görevi bitti; iptal etmek için önce aksiyonu yeniden açın.';
export function aksiyonDurumuReddi(yeni: AksiyonDurumu, gorev: { durum: string; toplantidanAcilir: boolean } | null): string | null {
  if (yeni === 'bitti' || gorev?.durum !== 'bitti') return null;
  if (!gorev.toplantidanAcilir) return GOREVI_BITTI;
  return yeni === 'acik' ? null : GOREVI_BITTI_PROJESIZ;
}

// TOP-33 (4872 madde 3 a): yazma işlemi olmayan sorumlu yalnız kendi aksiyonunu, yalnız "Bitti" yapabilir; metin, tarih, iptal ve yeniden
// açma düzenleyendedir. Görev başkasına devredildiyse onun işini kapatamaz: aksiyon görev bitince kapanır.
export const kendiAksiyonuMu = (kisiId: number, sorumluKisiId: number, yeni: AksiyonDurumu): boolean => yeni === 'bitti' && kisiId === sorumluKisiId;
export const BITIRILEMEZ_IPTAL = 'İptal edilen toplantının aksiyonu bitirilemez.';
export const BITIRILEMEZ_KAPALI = 'Yalnız açık aksiyon bitirilir.';
export const GOREV_BASKASINDA = 'Bu aksiyonun görevi başka kişide; görev bitince aksiyon da biter.';
export function sorumluBitirmeReddi(
  kisiId: number, d: { toplantiDurumu: ToplantiDurumu; aksiyonDurumu: AksiyonDurumu; gorev: { sorumluKisiId: number | null } | null },
): string | null {
  if (d.toplantiDurumu === 'iptal') return BITIRILEMEZ_IPTAL;
  if (d.aksiyonDurumu !== 'acik') return BITIRILEMEZ_KAPALI;
  return d.gorev !== null && d.gorev.sorumluKisiId !== kisiId ? GOREV_BASKASINDA : null;
}

// TOP-6 (3448-2 a): düzenleyen ve katılımcı kendi toplantısını görür; `toplantilar.oku` bütünü görür.
export const goruntulerMi = (k: { id: number; islemler: readonly string[] }, duzenleyenId: number, katilimci: boolean): boolean =>
  k.islemler.includes('toplantilar.oku') || k.id === duzenleyenId || katilimci;

// TOP-7: eski konu sütunları ana kaydı taşır (4142'de ilgili kayıtlarla aynı tutulur); sipariş ve malzeme bu sütunlarda yoktur, serbest
// konuda hepsi boş.
export interface KonuSutunlari { projeId: number | null; uretimEmriId: number | null; firmaId: number | null; rfqId: number | null }
export function konuSutunlari(k: KonuGovdesi): KonuSutunlari {
  return {
    projeId: k.tur === 'proje' ? k.id : null,
    uretimEmriId: k.tur === 'uretim-emri' ? k.id : null,
    firmaId: k.tur === 'firma' ? k.id : null,
    rfqId: k.tur === 'rfq' ? k.id : null,
  };
}

// TOP-26 (4142): yazılacak ilgili liste ana kayıtla başlar, istenen öteki kayıtlar sırasıyla gelir; okuyanın göremediği eski öteki
// kayıtlar (korunan) sona eklenir, değiştirmede kaybolmaz. Aynı kayıt bir kez.
export interface IlgiliYazisi { tur: IlgiliKayitTuru; kayitId: number; ana: boolean }
export function ilgiliListesi(konu: KonuGovdesi, ek: readonly IlgiliGovdesi[], korunan: readonly IlgiliGovdesi[]): IlgiliYazisi[] {
  const sonuc: IlgiliYazisi[] = [];
  const gorulen = new Set<string>();
  const ekle = (i: IlgiliGovdesi, ana: boolean) => {
    const anahtar = `${i.tur}:${String(i.id)}`;
    if (gorulen.has(anahtar)) return;
    gorulen.add(anahtar);
    sonuc.push({ tur: i.tur, kayitId: i.id, ana });
  };
  if (konu.tur !== 'serbest') ekle(konu, true);
  for (const i of ek) ekle(i, false);
  for (const i of korunan) ekle(i, false);
  return sonuc;
}
// Yazmadan önce denetlenecekler: listede olup eskide olmayanlar (eski bağ yeniden denetlenmez, RFQ konusu gibi).
export function yeniIlgililer(liste: readonly IlgiliYazisi[], eski: readonly { tur: IlgiliKayitTuru; kayitId: number }[]): IlgiliYazisi[] {
  const onceki = new Set(eski.map((e) => `${e.tur}:${String(e.kayitId)}`));
  return liste.filter((l) => !onceki.has(`${l.tur}:${String(l.kayitId)}`));
}

// TOP-8: e-posta ve takvim için saat aralığı "21.11.2026 09:30-10:15" (tesis saati).
export function zamanAraligi(baslangic: string, bitis: string): string {
  const b = tesisSaati(Date.parse(baslangic));
  const e = tesisSaati(Date.parse(bitis));
  return `${b.slice(8, 10)}.${b.slice(5, 7)}.${b.slice(0, 4)} ${b.slice(11)}-${e.slice(11)}`;
}

// TOP-9: değişiklik bildirimi neyin değiştiğini söyler; saat değiştiyse önceki aralık da yazılır.
export function degisiklikOzeti(
  eski: { baslik: string; baslangic: string; bitis: string; yer: string | null },
  yeni: { baslik: string; baslangic: string; bitis: string; yer: string | null },
): { degisenler: string[]; zaman: string } {
  const degisenler: string[] = [];
  const saatDegisti = Date.parse(eski.baslangic) !== Date.parse(yeni.baslangic) || Date.parse(eski.bitis) !== Date.parse(yeni.bitis);
  if (saatDegisti) degisenler.push('saat');
  if (eski.yer !== yeni.yer) degisenler.push('yer');
  if (eski.baslik !== yeni.baslik) degisenler.push('başlık');
  const simdiki = zamanAraligi(yeni.baslangic, yeni.bitis);
  return { degisenler, zaman: saatDegisti ? `${simdiki} (önceki: ${zamanAraligi(eski.baslangic, eski.bitis)})` : simdiki };
}

// TOP-10: davet yeni eklenen katılımcıya, değişiklik kalanlara, iptal çıkarılana gider; yapan kendisi almaz (bildirim kuralı).
export function katilimciFarki(eski: readonly number[], yeni: readonly number[]): { eklenen: number[]; kalan: number[]; cikan: number[] } {
  const e = new Set(eski);
  const y = new Set(yeni);
  return { eklenen: yeni.filter((k) => !e.has(k)), kalan: yeni.filter((k) => e.has(k)), cikan: eski.filter((k) => !y.has(k)) };
}

// TOP-11: görev tarihleri: plan başlangıcı bugün (son tarih geçmişse son tarih), bitişi son tarih.
export const gorevTarihleri = (bugun: string, sonTarih: string): { planBaslangic: string; planBitis: string } =>
  ({ planBaslangic: sonTarih < bugun ? sonTarih : bugun, planBitis: sonTarih });

// TOP-12 (3842 a): karar, aksiyon ve not gündemde olan bir maddeye bağlanır; null genel demektir.
export const GUNDEMDE_YOK = 'Bu gündem maddesi yok.';
export const gundemSirasiGecerliMi = (sira: number | null, gundemUzunlugu: number): boolean => sira === null || (sira >= 1 && sira <= gundemUzunlugu);

// TOP-13 (3842 a): tutanak notu toplantı kapanana (Yapıldı ya da iptal) kadar yazılır; yalnız yazanı değiştirir ya da siler.
export const TUTANAK_KAPALI = 'Tutanak kapandı; not eklenemez ve değiştirilemez.';
export const BASKASININ_NOTU = 'Yalnız kendi notunu değiştirebilirsin.';
export const notYazilirMi = (durum: ToplantiDurumu): boolean => durum === 'planlandi';
export const notDegistirirMi = (durum: ToplantiDurumu, yazanKisiId: number, kisiId: number): boolean => notYazilirMi(durum) && yazanKisiId === kisiId;

// TOP-21 (4057 a): gündem maddesi RFQ'nun bir maddesine bağlanabilir (tek giriş: toplantıda yazılan RFQ'ya kaydolur). Bağ yalnız RFQ
// konulu toplantıda olur ve bir RFQ maddesi gündemde bir kez geçer. Anahtarın anlamını RFQ verir (siparisler/disari rfqMaddeleri).
export const RFQ_MADDESI_KONUSUZ = 'RFQ maddesi yalnız RFQ konulu toplantıda gündeme bağlanır.';
export const RFQ_MADDESI_TEKRAR = 'Aynı RFQ maddesi gündemde iki kez olamaz.';
export const RFQ_MADDESI_YOK = 'RFQ maddesi bulunamadı ya da görme yetkin yok.';
export const RFQ_MADDESI_BAGSIZ = 'Bu gündem maddesi RFQ\'ya bağlı değil.';
export const RFQ_MADDESI_YAZILMAZ = 'RFQ bu aşamada bu alanın değişmesine izin vermiyor.';
export function gundemRfqReddi(konuTuru: KonuGovdesi['tur'], maddeler: readonly { rfqMadde: string | null }[]): { ileti: string; alan: string } | null {
  const gorulen = new Set<string>();
  for (const [i, m] of maddeler.entries()) {
    if (m.rfqMadde === null) continue;
    if (konuTuru !== 'rfq') return { ileti: RFQ_MADDESI_KONUSUZ, alan: `gundem.${String(i)}` };
    if (gorulen.has(m.rfqMadde)) return { ileti: RFQ_MADDESI_TEKRAR, alan: `gundem.${String(i)}` };
    gorulen.add(m.rfqMadde);
  }
  return null;
}
// Değiştirmede aynı RFQ'da önceden bağlı olan anahtar yeniden denetlenmez (RFQ'yu okuyamayan düzenleyen başlığı değiştirebilir; 3904-3 ile aynı).
export const yeniRfqMaddeleri = (maddeler: readonly { rfqMadde: string | null }[], eskiler: ReadonlySet<string>): string[] =>
  maddeler.flatMap((m) => (m.rfqMadde === null || eskiler.has(m.rfqMadde) ? [] : [m.rfqMadde]));
// Toplantıdan RFQ'ya yazma: toplantilar.yaz, maddenin RFQ işlemi, açık tutanak ve RFQ'nun o alana izni birlikte gerekir.
export const rfqYazabilirMi = (g: { yaz: boolean; rfqIslemi: boolean; durum: ToplantiDurumu; yazilir: boolean }): boolean =>
  g.yaz && g.rfqIslemi && notYazilirMi(g.durum) && g.yazilir;
// Değişmeyen değer yeniden yazılmaz (RFQ'ya boş kayıt, tutanağa yinelenen not düşmez).
export const RFQ_MADDESI_DEGISTI = "RFQ'da bu alan siz açtıktan sonra değişti; sayfayı yenileyip yeniden yazın.";
export const rfqDegisirMi = (eski: { deger: string | null; not: string | null }, yeni: { deger: string | null; not: string | null }): boolean =>
  eski.deger !== yeni.deger || eski.not !== yeni.not;
// Tutanağa düşen satır: seçenekli alanda kod değil ad yazılır; boş değer "boş" diye yazılır (sıfır uydurulmaz).
export function rfqTutanakNotu(m: { etiket: string; deger: string | null; not: string | null; secenekler: readonly { deger: string; ad: string }[] }): string {
  const d = m.deger;
  // Adı değişen seçenekte eski kısa cevap (4055: "3.1") parantezdeki kısaltmayla yeni ada eşlenir.
  const deger = d === null ? 'boş'
    : m.secenekler.find((x) => x.deger === d)?.ad ?? m.secenekler.find((x) => x.deger.endsWith(`(${d})`) || x.ad.endsWith(`(${d})`))?.ad ?? d;
  const metin = `RFQ'ya yazıldı · ${m.etiket}: ${deger}${m.not === null ? '' : ` · ${m.not}`}`;
  return metin.length <= 1000 ? metin : `${metin.slice(0, 999)}…`;
}

// TOP-14 (3842 a): girdi bloğunu görmek için kaynağın okuma işlemi gerekir; anlık görüntüde de aynı süzgeç geçer (görüntü kapatanın
// yetkisiyle alınır, okuyan o işleme sahip değilse blok "yetkisiz" döner, içeriği gönderilmez).
// Dizi verilen blokta işlemlerden biri yeter (RFQ: okuma ya da ön teknik değerlendirme; siparisler/disari rfqToplantiOzeti ile aynı).
const RFQ_OKUMA = ['siparisler.oku', 'siparisler.rfq-degerlendir'] as const;
export const BLOK_ISLEMI: Readonly<Record<GirdiBlogu, string | readonly string[] | null>> = {
  uretim: 'oee.oku', oee: 'oee.oku', durus: 'oee.oku', 'vardiya-durus': 'oee.oku',
  'duran-tezgahlar': 'oee.oku', 'yarim-isler': 'oee.oku', 'siradaki-isler': 'oee.oku', kalite: 'kalite-merkezi.oku', 'onceki-aksiyonlar': null,
  'proje-hazirlik': 'projeler.oku', 'rfq-ozet': RFQ_OKUMA, 'rfq-dosyalar': RFQ_OKUMA, 'rfq-on-teknik': RFQ_OKUMA,
};
export const blokGorurMu = (kod: GirdiBlogu, islemler: readonly string[]): boolean => {
  const islem = BLOK_ISLEMI[kod];
  if (islem === null) return true;
  return typeof islem === 'string' ? islemler.includes(islem) : islem.some((i) => islemler.includes(i));
};
export const yetkisizBlok = (kod: GirdiBlogu): GirdiBloguVerisi => ({ kod, durum: 'yetkisiz', ozet: null, ton: 'notr', satirlar: [] });
export const okunamayanBlok = (kod: GirdiBlogu): GirdiBloguVerisi => ({ kod, durum: 'okunamadi', ozet: null, ton: 'notr', satirlar: [] });
// TOP-6 girdide de geçer: önceki aksiyon satırı kaynak toplantısını taşır; okuyanın göremediği toplantının satırı çıkar.
// Görüntüde kaynak kimliği saklanır, cevapta gönderilmez.
export const gorenKisi = (k: { id: number; islemler: readonly string[] }): number | null => (k.islemler.includes('toplantilar.oku') ? null : k.id);
export type OncekiSatir = GirdiBloguVerisi['satirlar'][number] & { kaynakToplantiId?: number };
export function oncekiSatirlariniSuz(b: GirdiBloguVerisi, gorunur: ReadonlySet<number>): GirdiBloguVerisi {
  if (b.kod !== 'onceki-aksiyonlar' || b.durum !== 'tamam') return b;
  const satirlar = (b.satirlar as OncekiSatir[])
    .filter((x) => x.kaynakToplantiId !== undefined && gorunur.has(x.kaynakToplantiId))
    .map(({ etiket, deger, ton }) => ({ etiket, deger, ton }));
  const ton = satirlar.some((x) => x.ton === 'kotu') ? 'kotu' : satirlar.length > 0 ? 'uyari' : 'iyi';
  return { ...b, ozet: String(satirlar.length), ton, satirlar };
}
export const oncekiKaynaklari = (bloklar: readonly GirdiBloguVerisi[]): number[] => [...new Set(bloklar
  .filter((b) => b.kod === 'onceki-aksiyonlar')
  .flatMap((b) => (b.satirlar as OncekiSatir[]).flatMap((x) => (x.kaynakToplantiId === undefined ? [] : [x.kaynakToplantiId]))))];

export function goruntuyuSuz(bloklar: readonly GirdiBloguVerisi[], islemler: readonly string[]): GirdiBloguVerisi[] {
  return bloklar.map((b) => (blokGorurMu(b.kod, islemler) ? b : yetkisizBlok(b.kod)));
}

// TOP-15 (3842 a): girdi değerlerinin yazımı. Oran yüzde tam sayı; OEE eşiği %65 altı kötü, %75 ve üstü iyi, arası uyarı.
// Veri yoksa null; sıfır uydurulmaz.
export const OEE_ALT_ESIK = 0.65;
export const OEE_UST_ESIK = 0.75;
export const yuzde = (oran: number | null): string | null => (oran === null ? null : `%${String(Math.round(oran * 100))}`);
export const oeeTonu = (oran: number | null): 'iyi' | 'uyari' | 'kotu' | 'notr' => {
  if (oran === null) return 'notr';
  if (oran < OEE_ALT_ESIK) return 'kotu';
  return oran >= OEE_UST_ESIK ? 'iyi' : 'uyari';
};
export const adet = (n: number): string => n.toLocaleString('tr-TR');
export function sureMetni(saniye: number): string {
  const dk = Math.round(saniye / 60);
  if (dk < 60) return `${String(dk)} dk`;
  const sa = Math.floor(dk / 60);
  const kalan = dk % 60;
  return kalan === 0 ? `${String(sa)} sa` : `${String(sa)} sa ${String(kalan)} dk`;
}
// Dün: tesis gününden bir önceki gün (YYYY-MM-DD).
export function oncekiGun(gun: string): string {
  const t = new Date(`${gun}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
// Hatırlatma bildirimi yarın son tarihli ve gecikmiş açık aksiyona birer kez gider; seçim SQL'dedir (hatirlatilacakAksiyonlar), metin burada.
export const hatirlatmaBasligi = (metin: string, sonTarih: string): string => `${metin} (son tarih ${sonTarih.slice(8, 10)}.${sonTarih.slice(5, 7)}.${sonTarih.slice(0, 4)})`;

// TOP-16 (3842 a dilim 2): devir-teslim toplantısında devreden vardiya, toplantı başlangıcına en yakın vardiya bitişidir (en çok 2 saat
// önce ya da sonra). Vardiya toplantı gününde, bir önceki ya da sonraki günde başlamış olabilir; bitişi başlangıcından küçük
// olan vardiya ertesi gün biter. Eşit uzaklıkta önce biten seçilir. Pasif vardiya sayılmaz. Bulunamazsa null (aralık uydurulmaz).
export const DEVIR_PENCERESI_DK = 120;
export interface VardiyaSaati { ad: string; baslangic: string; bitis: string; aktif: boolean }
export interface DevredenVardiya { ad: string; baslangic: string; bitis: string; bas: number; son: number }
const dakika = (saat: string): number => Number(saat.slice(0, 2)) * 60 + Number(saat.slice(3, 5));
function sonrakiGun(gun: string): string {
  const t = new Date(`${gun}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
export const devirGunleri = (baslangicMs: number): string[] => { const gun = tesisGunu(baslangicMs); return [oncekiGun(gun), gun, sonrakiGun(gun)]; };
export function devredenVardiya(gununVardiyalari: (gun: string) => readonly VardiyaSaati[], baslangicMs: number): DevredenVardiya | null {
  const adaylar: (DevredenVardiya & { uzaklik: number })[] = [];
  // Vardiya, başladığı günün tanımıyla okunur: düzen sonradan değişse de eski toplantı kendi vardiyasını gösterir.
  for (const d of devirGunleri(baslangicMs)) {
    for (const v of gununVardiyalari(d)) {
      if (!v.aktif) continue;
      // Başlangıç ve bitiş eşit olamaz (vardiya_sure_var); bitiş küçükse vardiya gece yarısını geçer.
      const sureDk = (dakika(v.bitis) - dakika(v.baslangic) + 1440) % 1440;
      const bas = tesisGunBasi(d) + dakika(v.baslangic) * 60_000;
      const son = bas + sureDk * 60_000;
      const uzaklik = Math.abs(son - baslangicMs);
      if (uzaklik <= DEVIR_PENCERESI_DK * 60_000) adaylar.push({ ad: v.ad, baslangic: v.baslangic, bitis: v.bitis, bas, son, uzaklik });
    }
  }
  adaylar.sort((a, b) => a.uzaklik - b.uzaklik || a.son - b.son);
  const s = adaylar[0];
  return s === undefined ? null : { ad: s.ad, baslangic: s.baslangic, bitis: s.bitis, bas: s.bas, son: s.son };
}

// Bilgi satırı (veri yok, bulunamadı): ekranda değer sütunu çizilmez.
export const mesajSatiri = (etiket: string): GirdiBloguVerisi['satirlar'][number] => ({ etiket, deger: null, ton: 'notr', mesaj: true });
// TOP-17 (3863): iş emri satırı "UE-000012 · Op 20 Freze"; istasyonu kodla. Sıradaki işler en çok 8, yarım işler en çok 8 satır.
export const IS_SATIR_EN_COK = 8;
export const isEtiketi = (x: { emirNo: string; opNo: number; ad: string }): string => `${x.emirNo} · Op ${String(x.opNo)} ${x.ad}`;
export interface AcikIsSatiri { id: number; uretimEmriId: number; emirNo: string; opNo: number; ad: string; durum: 'bekliyor' | 'calisiyor'; istasyonId: number | null }
// Yarım iş: çalışan iş emri. Sıradaki iş: emrin açık ilk adımı bekliyorsa o adım (sonraki adımlar sırada değildir). Yalnız görünür
// istasyonlardaki adım sayılır; istasyonsuz adım (fason, kaynaksız) gelmez. Girdi emir ve sıra düzenindedir; çıktı da öyledir.
export function isleriAyir(isler: readonly AcikIsSatiri[], gorunur: ReadonlySet<number>): { yarim: AcikIsSatiri[]; siradaki: AcikIsSatiri[] } {
  const yarim: AcikIsSatiri[] = [];
  const siradaki: AcikIsSatiri[] = [];
  const ilkiGoruldu = new Set<number>();
  for (const x of isler) {
    const ilk = !ilkiGoruldu.has(x.uretimEmriId);
    ilkiGoruldu.add(x.uretimEmriId);
    if (x.istasyonId === null || !gorunur.has(x.istasyonId)) continue;
    if (x.durum === 'calisiyor') yarim.push(x);
    else if (ilk) siradaki.push(x);
  }
  return { yarim, siradaki };
}

// TOP-18 (3904-2 a): devreye almada projenin hazırlık görevleri. İptal görev gelmez. Açık görev önce (plan bitişi erken olan önce), biten
// sonra; satır "<görev> · <sorumlu>", değer açıkta plan bitişi (GG.AA), bitende "Bitti". Plan bitişi geçmiş açık görev kötü; özet biten/toplam.
// 3905 a: liste okuyanın görebildiği görevlerdir. Görüntü bütün satırları görev kimliğiyle saklar; okurken okuyanın göremediği görev çıkar,
// özet ve 12 satır sınırı (artan "+N görev daha") kalan satırlarla kurulur. Kimlik cevapta gönderilmez.
export const HAZIRLIK_SATIR_EN_COK = 12;
export interface ProjeHazirlikGorevi { id: number; ad: string; durum: string; planBitis: string; sorumlu: string | null }
export type HazirlikSatiri = GirdiBloguVerisi['satirlar'][number] & { gorevId?: number };
const BITTI = 'Bitti';
const HAZIRLIK_YOK = 'Hazırlık görevi yok';
export function hazirlikSatirlari(gorevler: readonly ProjeHazirlikGorevi[], bugun: string): HazirlikSatiri[] {
  const bitti = (g: ProjeHazirlikGorevi) => g.durum === 'bitti';
  return gorevler.filter((g) => g.durum !== 'iptal')
    .sort((a, b) => Number(bitti(a)) - Number(bitti(b)) || a.planBitis.localeCompare(b.planBitis) || a.ad.localeCompare(b.ad, 'tr'))
    .map((g) => ({
      gorevId: g.id,
      etiket: `${g.ad} · ${g.sorumlu ?? 'Sorumlu yok'}`,
      deger: bitti(g) ? BITTI : `${g.planBitis.slice(8, 10)}.${g.planBitis.slice(5, 7)}`,
      ton: bitti(g) ? 'iyi' : g.planBitis < bugun ? 'kotu' : 'notr',
    }));
}
// Saklanan (kimlikli) satırlardan okuyanın bloğu. gorunur null ise süzülmez (canlı okuma zaten okuyanın listesidir).
export function hazirlikBloguKur(satirlar: readonly HazirlikSatiri[], gorunur: ReadonlySet<number> | null): GirdiBloguVerisi {
  const liste = satirlar.filter((x) => x.gorevId !== undefined && (gorunur === null || gorunur.has(x.gorevId)));
  if (liste.length === 0) return { kod: 'proje-hazirlik', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri(HAZIRLIK_YOK)] };
  const biten = liste.filter((x) => x.deger === BITTI).length;
  const kalan = liste.length - HAZIRLIK_SATIR_EN_COK;
  return {
    kod: 'proje-hazirlik', durum: 'tamam', ozet: `${String(biten)}/${String(liste.length)} tamam`,
    ton: liste.some((x) => x.ton === 'kotu') ? 'kotu' : biten < liste.length ? 'uyari' : 'iyi',
    satirlar: [
      ...liste.slice(0, HAZIRLIK_SATIR_EN_COK).map(({ etiket, deger, ton }) => ({ etiket, deger, ton })),
      ...(kalan > 0 ? [mesajSatiri(`+${String(kalan)} görev daha`)] : []),
    ],
  };
}
export function projeHazirlikBlogu(gorevler: readonly ProjeHazirlikGorevi[], bugun: string): GirdiBloguVerisi {
  return hazirlikBloguKur(hazirlikSatirlari(gorevler, bugun), null);
}
// Kapanış görüntüsü: bütün satırlar kimlikleriyle saklanır (süzme okurken).
export const hazirlikGoruntuBlogu = (gorevler: readonly ProjeHazirlikGorevi[], bugun: string): GirdiBloguVerisi =>
  ({ kod: 'proje-hazirlik', durum: 'tamam', ozet: null, ton: 'notr', satirlar: hazirlikSatirlari(gorevler, bugun) });
export const hazirlikKaynaklari = (bloklar: readonly GirdiBloguVerisi[]): number[] => [...new Set(bloklar
  .filter((b) => b.kod === 'proje-hazirlik' && b.durum === 'tamam')
  .flatMap((b) => (b.satirlar as HazirlikSatiri[]).flatMap((x) => (x.gorevId === undefined ? [] : [x.gorevId]))))];
// Görüntüdeki blok kimlikli satır taşımıyorsa (projesiz toplantı mesajı) olduğu gibi kalır.
export function hazirlikSatirlariniSuz(b: GirdiBloguVerisi, gorunur: ReadonlySet<number>): GirdiBloguVerisi {
  if (b.kod !== 'proje-hazirlik' || b.durum !== 'tamam') return b;
  const satirlar = b.satirlar as HazirlikSatiri[];
  const kimlikli = satirlar.some((x) => x.gorevId !== undefined);
  if (!kimlikli && satirlar.some((x) => x.mesaj === true)) return b;
  return hazirlikBloguKur(satirlar, gorunur);
}
export const projesizHazirlikBlogu = (): GirdiBloguVerisi =>
  ({ kod: 'proje-hazirlik', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri('Konu proje değil; proje seçilince dolar')] });

// TOP-19 (3904-1 a): üretilebilirlik gözden geçirmede RFQ blokları. RFQ okuyana göre okunur (siparisler/disari rfqToplantiOzeti) ve
// başkasına kopyalanmaz: kapanış görüntüsü bu blokları saklamaz, kapanmış toplantıda da okuyan için canlı okunur. Karar RFQ'da verilir.
export const RFQ_BLOKLARI: readonly GirdiBlogu[] = KAPANISTA_CANLI_BLOKLAR;
export const rfqBloguMu = (kod: GirdiBlogu): boolean => RFQ_BLOKLARI.includes(kod);
export const KALEM_SATIR_EN_COK = 12;
export interface RfqOzetGirdisi {
  no: string; musteriRfqNo: string | null; konu: string; durum: string; firmaAd: string | null;
  kalemler: readonly { tanim: string; miktar: string; birim: string | null }[];
  belgeler: readonly { ad: string; tur: string }[] | null;
  onTeknik: { uygun: number; risk: number; engel: number; oneri: 'go' | 'sartli' | 'no-go' | null } | null;
  karar: { karar: 'go' | 'no-go'; zaman: string } | null;
}
type RfqBlogu = 'rfq-ozet' | 'rfq-dosyalar' | 'rfq-on-teknik';
const tekMesaj = (kod: RfqBlogu, metin: string): GirdiBloguVerisi => ({ kod, durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri(metin)] });
export const rfqsizBlok = (kod: RfqBlogu): GirdiBloguVerisi => tekMesaj(kod, 'Konu RFQ değil; RFQ seçilince dolar');
export const rfqYokBlok = (kod: RfqBlogu): GirdiBloguVerisi => tekMesaj(kod, 'RFQ bulunamadı');
// Kapanış görüntüsünde RFQ bloğunun yerine konan işaret; okurken canlı okumayla değişir.
export const rfqGoruntuIsareti = (kod: RfqBlogu): GirdiBloguVerisi => ({ kod, durum: 'tamam', ozet: null, ton: 'notr', satirlar: [] });
// RFQ durumunun ekran adı (siparisler istemcisindeki RFQ_DURUMU ile aynı yazım).
export const PROJE_DURUM_ADI: Readonly<Record<string, string>> = { aktif: 'Aktif', tamamlandi: 'Tamamlandı', iptal: 'İptal' };
export const EMIR_DURUM_ADI: Readonly<Record<string, string>> = { taslak: 'Taslak', planli: 'Planlı', basladi: 'Başladı', bitti: 'Bitti', iptal: 'İptal' };
export const RFQ_DURUM_ADI: Readonly<Record<string, string>> = {
  taslak: 'Taslak', degerlendirmede: 'Değerlendirmede', 'karar-bekliyor': 'Karar bekliyor', go: 'GO', 'teklife-dondu': 'Teklife döndü',
  'no-go': 'NO-GO', beklemede: 'Beklemede', iptal: 'İptal',
};
const ONERI_ADI = { go: 'Go', sartli: 'Şartlı', 'no-go': 'No-Go' } as const;
const tarihGosterimi = (an: string): string => { const g = tesisGunu(Date.parse(an)); return `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}`; };
// RFQ kalemi miktarı numeric metin gelir ("10.000"); ekranda RFQ ekranı gibi binlik nokta, ondalık virgül, sondaki sıfırsız.
export const miktarGosterimi = (m: string): string => { const n = Number(m); return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 4 }) : m; };
// RFQ belge türünün ekran adı (siparisler istemcisindeki BELGE_TURU ile aynı yazım).
export const RFQ_BELGE_TURU_ADI: Readonly<Record<string, string>> = {
  cizim: 'Çizim (PDF)', step: '3B model (STEP)', sartname: 'Teknik şartname', anlasma: 'Anlaşma / NDA', diger: 'Diğer',
};
const fazlasi = (kalan: number, ad: string) => (kalan > 0 ? [mesajSatiri(`+${String(kalan)} ${ad} daha`)] : []);
export function rfqOzetBlogu(r: RfqOzetGirdisi): GirdiBloguVerisi {
  const kalemler = r.kalemler.slice(0, KALEM_SATIR_EN_COK).map((k) => ({ etiket: k.tanim, deger: [miktarGosterimi(k.miktar), k.birim].filter((x) => x !== null && x !== '').join(' '), ton: 'notr' as const }));
  return {
    kod: 'rfq-ozet', durum: 'tamam', ozet: r.no, ton: 'notr',
    satirlar: [
      { etiket: 'Konu', deger: r.konu, ton: 'notr' },
      { etiket: 'Durum', deger: RFQ_DURUM_ADI[r.durum] ?? r.durum, ton: 'notr' },
      { etiket: 'Müşteri', deger: r.firmaAd, ton: 'notr' },
      { etiket: 'Müşteri RFQ no', deger: r.musteriRfqNo, ton: 'notr' },
      ...(r.kalemler.length === 0 ? [mesajSatiri('Kalem yok')] : kalemler),
      ...fazlasi(r.kalemler.length - KALEM_SATIR_EN_COK, 'kalem'),
    ],
  };
}
// Belgeler null: okuyan RFQ klasörünü Ortak Dosyalar'da görmüyor (ADR 0030); blok yetkisizdir.
export function rfqDosyaBlogu(belgeler: RfqOzetGirdisi['belgeler']): GirdiBloguVerisi {
  if (belgeler === null) return yetkisizBlok('rfq-dosyalar');
  if (belgeler.length === 0) return tekMesaj('rfq-dosyalar', 'Dosya yok');
  return {
    kod: 'rfq-dosyalar', durum: 'tamam', ozet: String(belgeler.length), ton: 'notr',
    satirlar: [...belgeler.slice(0, KALEM_SATIR_EN_COK).map((b) => ({ etiket: b.ad, deger: RFQ_BELGE_TURU_ADI[b.tur] ?? b.tur, ton: 'notr' as const })), ...fazlasi(belgeler.length - KALEM_SATIR_EN_COK, 'dosya')],
  };
}
// Engel varsa kötü, risk varsa uyarı, değerlendirme hepsi uygunsa iyi. Karar yoksa "Karar bekliyor"; karar RFQ'nun kendi sekmesinde yazılır.
export function rfqOnTeknikBlogu(o: RfqOzetGirdisi['onTeknik'], karar: RfqOzetGirdisi['karar']): GirdiBloguVerisi {
  const kararSatiri = { etiket: 'Go/No-Go', deger: karar === null ? 'Karar bekliyor' : `${ONERI_ADI[karar.karar]} · ${tarihGosterimi(karar.zaman)}`, ton: karar === null ? 'notr' as const : karar.karar === 'go' ? 'iyi' as const : 'kotu' as const };
  if (o === null) return { kod: 'rfq-on-teknik', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri('Ön teknik değerlendirme yapılmadı'), kararSatiri] };
  return {
    kod: 'rfq-on-teknik', durum: 'tamam', ozet: o.oneri === null ? null : ONERI_ADI[o.oneri],
    ton: o.engel > 0 ? 'kotu' : o.risk > 0 ? 'uyari' : 'iyi',
    satirlar: [
      { etiket: 'Uygun', deger: String(o.uygun), ton: 'notr' },
      { etiket: 'Riskli', deger: String(o.risk), ton: o.risk > 0 ? 'uyari' : 'notr' },
      { etiket: 'Engel', deger: String(o.engel), ton: o.engel > 0 ? 'kotu' : 'notr' },
      { etiket: 'Öneri', deger: o.oneri === null ? null : ONERI_ADI[o.oneri], ton: 'notr' },
      kararSatiri,
    ],
  };
}

// TOP-22 (4129-2): toplantıda yalnız teknik resim (PDF) ve 3B model (STEP, IGES, STL) açılır; bağ tutanak açıkken kurulur ve kaldırılır.
export const CIZIM_TURU_DISI = 'Toplantıya yalnız PDF teknik resim ya da 3B model (STEP, IGES, STL) bağlanır.';
export const CIZIM_YOK = 'Çizim bulunamadı.';
export const CIZIM_KAYNAK_YOK = 'Çizim bulunamadı, yayında değil ya da görme yetkin yok.';
export const CIZIM_TEKRAR = 'Bu çizim bu gündem maddesine zaten bağlı.';
export const CIZIM_KAPALI = 'Tutanak kapandı; çizim bağlanamaz ve kaldırılamaz.';
const CIZIM_TURLERI: readonly string[] = TOPLANTI_CIZIM_TURLERI;
export const toplantiCizimTuruMu = (t: string | null): t is ToplantiCizimTuru => t !== null && CIZIM_TURLERI.includes(t);
export const cizimYazilirMi = (durum: ToplantiDurumu): boolean => notYazilirMi(durum);

// TOP-23 (4129-3): çizim üzerine işaret ve not. Görmek çizimi görmekle aynıdır (TOP-22); eklemek toplantilar.yaz, çizim okuma işlemi
// ve açık tutanak ister; değiştirmek ve silmek ayrıca yazanın kendisi olmayı (TOP-13 not kuralı). İşaret yalnız PDF çizime konur
// ve 3B modele yalnız yüzey raptiyesi (4129-4); işaretin türü sonradan değişmez. İşaretli çizim bağı kaldırılmaz; önce işaretler
// silinir (not kaybolmasın).
export const ISARET_YOK = 'İşaret bulunamadı.';
export const ISARET_PDF_DEGIL = 'Ok, daire, çizgi ve yazı yalnız teknik resme (PDF) konur.';
export const ISARET_3B_DEGIL = 'Yüzey raptiyesi yalnız 3B modele konur.';
export const ISARET_TURU_DEGISMEZ = 'İşaretin türü değiştirilemez.';
export const ISARET_KAPALI = 'Tutanak kapandı; işaret eklenemez, değiştirilemez.';
export const ISARET_YAZANIN = 'Yalnız işareti koyan değiştirir ya da siler.';
export const CIZIM_ISARETLI = 'Bu çizimde işaret var; önce işaretleri silin.';
export const isaretYazilirMi = (durum: ToplantiDurumu): boolean => notYazilirMi(durum);
export const isaretDegistirirMi = (durum: ToplantiDurumu, yazanKisiId: number, kisiId: number): boolean => notDegistirirMi(durum, yazanKisiId, kisiId);

// TOP-34 (4129-5, KARAR 4129 md1 a): toplantı yapıldı denince her bağlı çizimin işaretli kopyası Ortak Dosyalar'a, toplantının kaydının
// klasörüne sistemce yazılır. Kopyayı yazmak toplantilar.yaz ve çizim okuma işlemi ister; yalnız yapılmış toplantıda (açıkken işaret
// değişebilir, iptalde tutanak yoktur). Dosya adı çizim, madde, tarih ve başlıktır: aynı çizim yeniden yazılınca yeni sürüm olur.
export const KOPYA_ACIK = 'İşaretli kopya toplantı yapıldı olunca yazılır.';
export const kopyaYazilirMi = (durum: ToplantiDurumu): boolean => durum === 'yapildi';
const dosyaAdiParcasi = (s: string): string => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
// Kopya toplantının ana kaydının klasörüne gider (KARAR 4129 md1 a; ana kayıt 4142 ilgili listesinin başıdır). Ortak Dosyalar'da
// klasörü açılan kayıt RFQ, sipariş, proje ya da firmadır; ana kaydı üretim emri, malzeme olan ya da serbest konulu toplantı kök yoluna yazar.
export type KopyaKaydi = { tur: 'rfq' | 'siparis' | 'proje' | 'firma'; id: number } | null;
const KLASORLU_TURLER: readonly IlgiliKayitTuru[] = ['rfq', 'siparis', 'proje', 'firma'];
export function kopyaKaydi(ilgililer: readonly { ana: boolean; tur: IlgiliKayitTuru; kayitId: number }[]): KopyaKaydi {
  const ana = ilgililer.find((i) => i.ana);
  if (ana === undefined || !KLASORLU_TURLER.includes(ana.tur)) return null;
  return { tur: ana.tur as 'rfq' | 'siparis' | 'proje' | 'firma', id: ana.kayitId };
}
// Ad çizimle başlar: klasörün adı zaten tarih ve başlıktır, dar listede kesilen adın başı çizimi söylemelidir. Ortak Dosyalar uzantı
// dahil 120 harf alır: revizyon, madde, tarih ve ayırıcı hep kalır, artan yeri çizim adı ile başlık paylaşır. Başlık kısaysa
// çizim adı onun yerini de kullanır; yer yetmezse çizim adına beşte üçü düşer (başlık klasörün adında da vardır).
type KopyaCizimi = { id: number; gundemSira: number | null; ad: string; revKodu: string | null; dosyaTuru: string };
const AZAMI_KOPYA_ADI = 120;
// Harf bölünmeden (yüzey çifti) en çok n birim.
function kes(s: string, n: number): string {
  let kalan = '';
  for (const h of s) { if (kalan.length + h.length > n) break; kalan += h; }
  return kalan.trim();
}
function kopyaAdi(t: { gun: string; baslik: string }, c: KopyaCizimi, no: string): string {
  const madde = c.gundemSira === null ? 'Genel' : `Madde ${String(c.gundemSira)}`;
  const rev = c.revKodu === null ? '' : ` Rev ${dosyaAdiParcasi(c.revKodu)}`;
  const orta = `${c.dosyaTuru === 'pdf' ? '' : ' 3B'}${no}${rev} - ${madde} - ${t.gun} `;
  const son = ' (işaretli).pdf';
  const ad = dosyaAdiParcasi(c.ad), baslik = dosyaAdiParcasi(t.baslik);
  const yer = AZAMI_KOPYA_ADI - orta.length - son.length;
  const cizim = kes(ad, Math.max(Math.ceil(yer * 0.6), yer - baslik.length));
  return `${cizim}${orta}${kes(baslik, yer - cizim.length)}${son}`;
}
// Aynı parçanın PDF'i ile 3B modeli aynı adı taşıyabilir: model "3B" ile ayrılır. Aynı türde iki belge de aynı adlıysa çizim numarası
// eklenir; aynı dosya adı Ortak Dosyalar'da yeni sürüm sayılır ve biri ötekinin altında kalırdı. Karşılaştırma klasörün ad
// kuralından gevşektir: fazla numara zararsızdır, çakışma değildir.
const kopyaAnahtari = (ad: string): string => ad.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').normalize('NFKD').replace(/\p{M}/gu, '');
export function kopyaDosyaAdi(t: { gun: string; baslik: string }, c: KopyaCizimi, cizimler: readonly KopyaCizimi[]): string {
  const ad = kopyaAdi(t, c, '');
  const esi = cizimler.some((x) => x.id !== c.id && kopyaAnahtari(kopyaAdi(t, x, '')) === kopyaAnahtari(ad));
  return esi ? kopyaAdi(t, c, ` (${String(c.id)})`) : ad;
}
