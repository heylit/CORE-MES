import { KONTROL_DISI_TIPI_ILETISI, kontrolTipiMi } from '#paylasilan/fason-kontrol.ts';
import { BIZDE_MUAYENE_ISTASYONSUZ, FIRMADA_MUAYENE_YERI, MUAYENE_YAPAN_BOS, MUAYENE_YERI_BOS, type MuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { ON_ROTA_KONTROL_DIS_TURLERI } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import { YENI_ADIM_VARSAYILANI } from '#paylasilan/sozlesme/rota.ts';
import type { Bagimlilik, GerceklesenKaynagi, GerceklesenTuru, KontrolNoktasi, MakineKullanimi, ParametreDegeri, ParametreDegerleri, ParametreTuru, RevizyonDurumu, RevizyonKomutu, SablonAdimDegeri, SablonSahneHareketi, SartnameKapsami, SartnameKopyasi, TalimatAsamasi } from '#paylasilan/sozlesme/rota.ts';
import { oncullerCikar } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import type { Oncul } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import { ROTA_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';

// Rota verisi yalnız rotayla çalışan rollere açıktır (2490 b); uçlar ve rota dosyalarını gösteren başka modüller (Ortak Dosyalar) bu listeyi kullanır.
export const ROTA_OKUMA_ISLEMLERI = [
  'sayfa.recete-rota', 'recete-rota.oku', ...ROTA_YAZMA_ISLEMLERI, 'rota.onayla', 'rota.talimat-yaz', 'rota.emre-kopyala', 'rota.sartname-yaz', 'rota.sartname-yayinla',
] as const;

// rota.yaz bölündü (3165 a): revizyonu düzenlemek ile onaya göndermek ayrı eylemdir.
export const YAZ = 'rota.revizyon-yaz';
export const ONAYA_GONDER = 'rota.onaya-gonder';
export const TASLAK_AC = 'rota.taslak-ac';
export const ONAYLA = 'rota.onayla';
export const TALIMAT_YAZ = 'rota.talimat-yaz';

/* ---------------- revizyon harfi (RT-03) ---------------- */

const HARFLER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// A=0 ... Z=25, AA=26 ... ZZ=701. Biçim dışı harf -1.
export function harfSirasi(harf: string): number {
  if (/^[A-Z]$/.test(harf)) return HARFLER.indexOf(harf);
  if (/^[A-Z]{2}$/.test(harf)) return 26 + HARFLER.indexOf(harf[0] ?? '') * 26 + HARFLER.indexOf(harf[1] ?? '');
  return -1;
}

function sirayaHarf(sira: number): string | null {
  if (sira < 26) return HARFLER[sira] ?? null;
  const kalan = sira - 26;
  if (kalan >= 26 * 26) return null;
  return `${HARFLER[Math.floor(kalan / 26)] ?? ''}${HARFLER[kalan % 26] ?? ''}`;
}

// İptal edilen revizyonun harfi de kullanılmış sayılır: yeni harf hep en büyüğün bir sonrasıdır. ZZ'den sonra null.
export function revizyonHarfi(kullanilanlar: readonly string[]): string | null {
  const enBuyuk = kullanilanlar.reduce((m, h) => Math.max(m, harfSirasi(h)), -1);
  return sirayaHarf(enBuyuk + 1);
}

/* ---------------- durum geçişleri (RT-15) ---------------- */

// Veritabanındaki rota_revizyon_kilitli tetikleyicisiyle aynı tablo.
export const DURUM_GECISLERI: Record<RevizyonDurumu, readonly RevizyonDurumu[]> = {
  taslak: ['onay_bekliyor', 'iptal'],
  onay_bekliyor: ['taslak', 'onayli', 'yururlukte'],
  onayli: ['yururlukte'],
  yururlukte: ['onayli'],
  iptal: [],
};

export function durumGecisiGecerliMi(eski: RevizyonDurumu, yeni: RevizyonDurumu): boolean {
  return DURUM_GECISLERI[eski].includes(yeni);
}

/* ---------------- OP numarası (RT-30, RT-31, 3252 b) ---------------- */

export const OP_ARALIGI = 10;

// OP numarası revizyonda adımın sırasından verilir: 10, 20, 30; ekleme, silme ve sıra değişiminde yeniden dizilir (3252 b; 2519 a kalktı).
// Ürün düzeyinde kalıcı olan numara değil, operasyonun gizli kimliğidir (3250 b).
export function yeniOpNo(kullanilmislar: readonly number[]): number {
  return kullanilmislar.reduce((m, n) => Math.max(m, n), 0) + OP_ARALIGI;
}

/* ---------------- türetilmiş operasyon kodu ve adı (3381) ---------------- */

// 3377 cevabı: adımın operasyon kodu tipin kısaltması ile tip içindeki sırasının 10 katıdır (TRN10, FRZ10, TRN20), adı tipin adı ile tip
// içindeki sırasıdır ("Torna 1. operasyon"). Saklanmaz, rotadaki sıradan her okumada türetilir: adım yer değiştirince kod da değişir
// (OP numarası gibi, 3250 b). Tipi bilinmeyen adımın kodu ve adı null'dur (uydurulmaz). Sonuç girdinin sırasıyla hizalıdır.
export interface OperasyonKodu { kod: string; ad: string }
export function operasyonKodlari(
  adimlar: readonly { sira: number; operasyonTipiId: number }[],
  tipler: ReadonlyMap<number, { kisaltma: string; ad: string }>,
): (OperasyonKodu | null)[] {
  const sayac = new Map<number, number>();
  const sonuc: (OperasyonKodu | null)[] = adimlar.map(() => null);
  const sirali = adimlar.map((a, i) => ({ a, i })).sort((x, y) => x.a.sira - y.a.sira);
  for (const { a, i } of sirali) {
    const tip = tipler.get(a.operasyonTipiId);
    if (tip === undefined) continue;
    const n = (sayac.get(a.operasyonTipiId) ?? 0) + 1;
    sayac.set(a.operasyonTipiId, n);
    sonuc[i] = { kod: `${tip.kisaltma}${String(n * OP_ARALIGI)}`, ad: `${tip.ad} ${String(n)}. operasyon` };
  }
  return sonuc;
}

/* ---------------- komutlar ve dört göz (RT-18) ---------------- */

export interface KomutBaglami {
  durum: RevizyonDurumu;
  islemler: readonly string[];
  kisiId: number;
  gonderenKisiId: number | null;
  duzenleyenKisiIdleri: readonly number[];
  // Ayar kapalıyken dört göz uygulanmaz.
  dortGozAcik: boolean;
}

// Dört göz: revizyonu onaya gönderen ve taslağı düzenleyen kişi onaylayamaz. Kuralın tek yeri burasıdır.
export function dortGozEngeli(b: Pick<KomutBaglami, 'kisiId' | 'gonderenKisiId' | 'duzenleyenKisiIdleri' | 'dortGozAcik'>): boolean {
  if (!b.dortGozAcik) return false;
  return b.kisiId === b.gonderenKisiId || b.duzenleyenKisiIdleri.includes(b.kisiId);
}

export function izinliKomutlar(b: KomutBaglami): RevizyonKomutu[] {
  const yazar = b.islemler.includes(YAZ);
  const gonderir = b.islemler.includes(ONAYA_GONDER);
  const taslakAcar = b.islemler.includes(TASLAK_AC);
  const onaylar = b.islemler.includes(ONAYLA);
  const k: RevizyonKomutu[] = [];
  if (b.durum === 'taslak' && yazar) k.push('kaydet');
  if (b.durum === 'taslak' && gonderir) k.push('onaya-gonder');
  if (b.durum === 'taslak' && yazar) k.push('iptal');
  if (b.durum === 'onay_bekliyor' && onaylar) {
    k.push('geri-gonder');
    if (!dortGozEngeli(b)) k.push('onayla');
  }
  if (b.durum === 'onayli' && onaylar) k.push('yururluge-al');
  // Kopya hedef üründe yeni taslak açar: düzenleme ile taslak açma birlikte gerekir.
  if (b.durum !== 'iptal' && yazar && taslakAcar) k.push('kopyala');
  return k;
}

export type KomutReddi = { tur: 'yetki' | 'durum'; ileti: string };

export function komutDenetle(komut: RevizyonKomutu, b: KomutBaglami): KomutReddi | null {
  if (izinliKomutlar(b).includes(komut)) return null;
  if (komut === 'onayla' && b.durum === 'onay_bekliyor' && b.islemler.includes(ONAYLA) && dortGozEngeli(b)) {
    return { tur: 'yetki', ileti: 'Onaya gönderdiğin ya da düzenlediğin revizyonu onaylayamazsın.' };
  }
  return { tur: 'durum', ileti: `Revizyon ${DURUM_ADI[b.durum]} durumundayken bu işlem yapılamaz.` };
}

export const DURUM_ADI: Record<RevizyonDurumu, string> = {
  taslak: 'taslak', onay_bekliyor: 'onay bekliyor', onayli: 'onaylı', yururlukte: 'yürürlükte', iptal: 'iptal',
};

/* ---------------- taslak denetimi (RT-30, RT-33, RT-34, RT-39, RT-42, RT-47) ---------------- */

// Kaynak: makine ya da kişi; anahtarı "tür:kimlik".
// Kişinin rotadaki istasyonu: o gün geçerli atamalarından en büyük yüzdeli olanı; eşitlikte küçük istasyon kimliği.
// Seçim okuyan modüldedir (IR5 b); istasyonlar bütün atamaları verir.
export function kisiIstasyonlari(atamalar: readonly { kisiId: number; istasyonId: number; yuzde: string }[]): Map<number, number> {
  const enIyi = new Map<number, { istasyonId: number; yuzde: number }>();
  for (const a of atamalar) {
    const yuzde = Number(a.yuzde);
    const onceki = enIyi.get(a.kisiId);
    if (!onceki || yuzde > onceki.yuzde || (yuzde === onceki.yuzde && a.istasyonId < onceki.istasyonId)) {
      enIyi.set(a.kisiId, { istasyonId: a.istasyonId, yuzde });
    }
  }
  return new Map([...enIyi].map(([kisiId, { istasyonId }]) => [kisiId, istasyonId]));
}

// Adımın kaynağı fason firma da olabilir; aday kaynak makine, kişi ya da istasyondur (FS2 a, #1184).
// 2681 (2682 a): firması seçilmemiş fason adımda id null'dır.
export type KaynakRef = { tur: 'makine' | 'kisi' | 'istasyon' | 'fason'; id: number } | { tur: 'fason'; id: null };
export const kaynakAnahtari = (k: KaynakRef): string => `${k.tur}:${String(k.id)}`;

// Emre kopyada istasyona bağlı adımın iş emri kaynağı atanmamıştır; istasyon iş emrinin istasyonu olur (makineyi plan seçer, #1184).
// 2874: firmasız fason adım emre firmasız fason iş emri olarak gelir; firma uydurulmaz, sonra satın alma ya da emir ekranı seçer.
export function isEmriKaynagi(a: { kaynak: KaynakRef | null; fason: { firmaId: number | null } | null }):
  { kaynak: { tur: 'makine' | 'kisi' | 'fason'; id: number } | null; istasyonId: number | null; fasonFirmasiz?: true } {
  if (a.fason) return a.fason.firmaId === null ? { kaynak: null, istasyonId: null, fasonFirmasiz: true } : { kaynak: { tur: 'fason', id: a.fason.firmaId }, istasyonId: null };
  if (a.kaynak?.tur === 'istasyon') return { kaynak: null, istasyonId: a.kaynak.id };
  return { kaynak: a.kaynak === null || a.kaynak.tur === 'fason' ? null : { tur: a.kaynak.tur, id: a.kaynak.id }, istasyonId: null };
}


export interface TaslakAdimi {
  opNo: number | null;
  kaynak: KaynakRef | null;
  ayarSuresiDk: number | null;
  birimSureDk: number | null;
  terminGun: number | null;
  // 4298: fason sonrası kontrol dış adımı; gelmeyen alan false.
  kontrolDisi?: boolean;
  bagimlilik: Bagimlilik;
  devirAdedi: number | null;
  makineKullanimi: MakineKullanimi;
  enKucukParca: number | null;
  adaylar: readonly { kaynak: KaynakRef }[];
  bilesenler: readonly { malzemeId: number }[];
  yanUrunler: readonly { malzemeId: number }[];
}

// 4298 (Risk r1): dış kontrol adımı fason dönüşünün kararıyla (GKK) ya da kaynağında muayene onayıyla (KYM) kapanır; ikisi de adımın tek
// öncülü olan fason adımını bulur. Öncülü fason olmayan ya da birden çok öncüllü dış kontrol hiçbir karar yolunda bulunmaz, kapanmaz.
export const DIS_KONTROL_ONCUL_ILETISI = 'Dış kontrol adımı yalnız fason adımının hemen ardında olur (tek öncülü fason).';
type OnculAdimi = Pick<TaslakAdimi, 'kaynak' | 'kontrolDisi' | 'bagimlilik' | 'devirAdedi'> & { dal?: string | null; birlesen?: readonly string[]; muayene?: MuayeneTanimi | null };
export function disKontrolOnculIhlali(adimlar: readonly OnculAdimi[]): { alan: string; ileti: string } | null {
  const dalli = oncullerCikar(adimlar.map((a, i) => ({ opNo: i, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));
  for (const [i, a] of adimlar.entries()) {
    if (a.kontrolDisi !== true) continue;
    const onculler = dalli[i]?.map((o) => o.opNo) ?? (i > 0 && a.bagimlilik !== 'bagimsiz' ? [i - 1] : []);
    const oncul = onculler.length === 1 ? adimlar[onculler[0]!] : undefined;
    if (oncul?.kaynak?.tur !== 'fason') return { alan: `adimlar.${String(i)}.kontrolDisi`, ileti: a.muayene?.yer === 'firmada' ? FIRMADA_MUAYENE_YERI : DIS_KONTROL_ONCUL_ILETISI };
  }
  return null;
}

// İlk adımın önceki adımı yoktur: bekleyen sayılır ve devir adedi taşımaz.
export function ilkAdimiDuzenle<A extends { bagimlilik: Bagimlilik; devirAdedi: number | null }>(adimlar: readonly A[]): A[] {
  return adimlar.map((a, i) => (i === 0 ? { ...a, bagimlilik: 'bekleyen', devirAdedi: null } : a));
}

// Dönen ileti alanı söyler; null: taslak kaydedilebilir.
export function taslakDenetle(
  adimlar: readonly TaslakAdimi[],
  b: { urunId: number; taslaktakiOpNolari: readonly number[] },
): { alan: string; ileti: string } | null {
  const gorulen = new Set<number>();
  for (const [i, a] of adimlar.entries()) {
    const alan = `adimlar.${i}`;
    if (a.opNo !== null) {
      if (!b.taslaktakiOpNolari.includes(a.opNo)) {
        return { alan: `${alan}.opNo`, ileti: `OP ${a.opNo} bu taslakta yok; yeni adımın numarasını sistem verir.` };
      }
      if (gorulen.has(a.opNo)) return { alan: `${alan}.opNo`, ileti: `OP ${a.opNo} iki kez kullanılamaz.` };
      gorulen.add(a.opNo);
    }
    // Fason adım dakikayla değil takvim günüyle ölçülür (FS4 a); fason olmayan adımın termini yoktur. Kontrol dış adımı (4298) da
    // günle ölçülür: işi kalite ya da firma yapar, atölyede kaynağı ve süresi yoktur.
    if (a.kontrolDisi === true) {
      if (a.kaynak !== null) return { alan: `${alan}.kaynak`, ileti: 'Dış kontrol adımında makine, kişi, istasyon ya da fason firma seçilmez.' };
      if (a.ayarSuresiDk !== null || a.birimSureDk !== null) {
        return { alan: `${alan}.ayarSuresiDk`, ileti: 'Dış kontrol adımında ayar ve birim süre girilmez; gün girilir.' };
      }
      if (a.adaylar.length > 0) return { alan: `${alan}.adaylar`, ileti: 'Dış kontrol adımında aday makine ya da kişi olmaz.' };
      if (a.makineKullanimi !== 'tek') return { alan: `${alan}.makineKullanimi`, ileti: 'Dış kontrol adımında paralel bölme olmaz.' };
    } else if (a.kaynak?.tur === 'fason') {
      if (a.ayarSuresiDk !== null || a.birimSureDk !== null) {
        return { alan: `${alan}.ayarSuresiDk`, ileti: 'Fason adımda ayar ve birim süre girilmez; termin günü girilir.' };
      }
      // RT-69: fason işi firma yapar; aday makine ya da kişi ve paralel bölme planı fason işi atölyeye yükletir.
      if (a.adaylar.length > 0) return { alan: `${alan}.adaylar`, ileti: 'Fason adımda aday makine ya da kişi olmaz; işi firma yapar.' };
      if (a.makineKullanimi !== 'tek') return { alan: `${alan}.makineKullanimi`, ileti: 'Fason adımda paralel bölme olmaz.' };
    } else if (a.terminGun !== null) {
      return { alan: `${alan}.terminGun`, ileti: 'Termin günü yalnız fason ve dış kontrol adımında girilir.' };
    }
    if ((a.bagimlilik === 'akisli') !== (a.devirAdedi !== null)) {
      return { alan: `${alan}.devirAdedi`, ileti: 'Devir adedi yalnız akışlı adımda ve orada zorunludur.' };
    }
    if (a.makineKullanimi === 'tek' && a.enKucukParca !== null) {
      return { alan: `${alan}.enKucukParca`, ileti: 'En küçük parça yalnız paralel bölmede girilir.' };
    }
    const adaylar = new Set<string>();
    const kendi = a.kaynak ? kaynakAnahtari(a.kaynak) : null;
    for (const aday of a.adaylar) {
      const k = kaynakAnahtari(aday.kaynak);
      if (k === kendi) return { alan: `${alan}.adaylar`, ileti: 'Aday kaynak adımın kendi makinesi ya da kişisi olamaz.' };
      if (adaylar.has(k)) return { alan: `${alan}.adaylar`, ileti: 'Aynı aday kaynak iki kez eklenemez.' };
      adaylar.add(k);
    }
    const bilesenler = new Set<number>();
    for (const bil of a.bilesenler) {
      if (bil.malzemeId === b.urunId) return { alan: `${alan}.bilesenler`, ileti: 'Ürün kendisini bileşen olarak alamaz.' };
      if (bilesenler.has(bil.malzemeId)) return { alan: `${alan}.bilesenler`, ileti: 'Aynı bileşen bir adımda iki kez yazılamaz.' };
      bilesenler.add(bil.malzemeId);
    }
    if (a.yanUrunler.some((y) => y.malzemeId === b.urunId)) {
      return { alan: `${alan}.yanUrunler`, ileti: 'Ürün kendi yan ürünü olamaz.' };
    }
  }
  return null;
}

/* ---------------- çok dallı rota (1248 a) ---------------- */
// Dal ve öncül kuralı ekranla ortaktır (canlı akış şeması aynı listeyi çizer): paylasilan'dadır.

export { dalDenetle, dalliMi, oncullerCikar } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
export type { DalAdimi, Oncul, OnculTuru } from '#paylasilan/sozlesme/rota-dal-kurali.ts';

// Dallı rotada (1248 a) iş emri öncülleri taşır; adımın kendi bağımlılığı öncüllerle uyumlu yazılır: dal başı (boş liste) bağımsızdır,
// öncüllü adım ilk öncülün türünü ve devir adedini alır. Tek hatlı rotada (null) adımın bağımlılığı olduğu gibi kalır.
export function isEmriBagimliligi(a: { bagimlilik: Bagimlilik; devirAdedi: number | null; dal: string | null; onculler: readonly Oncul[] | null }) {
  if (a.onculler === null) return { bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, dal: a.dal, onculler: null };
  const ilk = a.onculler[0];
  return {
    bagimlilik: ilk === undefined ? 'bagimsiz' as const : ilk.tur, devirAdedi: ilk === undefined ? null : ilk.devirAdedi,
    dal: a.dal, onculler: a.onculler.map((o) => ({ ...o })),
  };
}

/* ---------------- onaya hazırlık (RT-08, RT-09) ---------------- */

export interface HazirlikAdimi {
  opNo: number;
  operasyonTipiAktif: boolean;
  // null: kaynağı henüz atanmamış adım.
  kaynakAktif: boolean | null;
  adaylarAktif: readonly boolean[];
  // 1737 c: aday kaynakların kendi süreleri, adaylarAktif ile aynı sırada. Verilmezse aday süresi denetlenmez (eski çağıran).
  adaySureleri?: readonly { ayarSuresiDk: number | null; birimSureDk: number | null }[];
  fason: boolean;
  // 4298: dış kontrol adımı süresizdir; günü fason gibi isteğe bağlıdır.
  kontrolDisi?: boolean;
  // 5526: yalnız kaynağında muayene işaretli tipte verilir; yeri ve yapanı seçilmeden rota onaya gitmez.
  muayene?: MuayeneTanimi | null;
  istasyonsuz?: boolean;
  makineKullanimi: MakineKullanimi;
  ayarSuresiDk: number | null;
  birimSureDk: number | null;
  terminGun: number | null;
  bagimlilik: Bagimlilik;
  girenSayisi: number;
  dal?: string | null;
  birlesen?: readonly string[];
  ayar?: boolean;
  ayarDk?: number | null;
}

// Terminal adımda ne tüketeceğini girenden okur (#1372): ilk adım ve önceki adımı beklemeyen adım girensiz olmaz; bekleyen ya da akışlı ara adım
// önceki adımın çıktısını tüketir. Adımlar sıra düzenindedir.
// Dallı rotada (1248 a) öncülü olmayan adım (dalın ilk adımı) girensiz olmaz.
export function girdiEksikleri(
  adimlar: readonly { opNo: number; bagimlilik: Bagimlilik; girenSayisi: number; dal?: string | null; birlesen?: readonly string[] }[],
): string[] {
  const onculler = oncullerCikar(adimlar.map((a) => ({ opNo: a.opNo, bagimlilik: a.bagimlilik, devirAdedi: null, dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));
  const eksikler: string[] = [];
  for (const [i, a] of adimlar.entries()) {
    if (a.girenSayisi > 0) continue;
    if (i === 0) { eksikler.push(`OP ${a.opNo}: giren (hammadde ya da yarı mamul) seçilmeli.`); continue; }
    const o = onculler[i];
    if (o === null || o === undefined) {
      if (a.bagimlilik === 'bagimsiz') eksikler.push(`OP ${a.opNo}: önceki adımı beklemediği için giren seçilmeli.`);
    } else if (o.length === 0) {
      eksikler.push(`OP ${a.opNo}: hiçbir adımı beklemediği için giren seçilmeli.`);
    }
  }
  return eksikler;
}

export function girdiEksigi(
  adimlar: readonly { opNo: number; bagimlilik: Bagimlilik; girenSayisi: number; dal?: string | null; birlesen?: readonly string[] }[],
): string | null {
  return girdiEksikleri(adimlar)[0] ?? null;
}

function adimHatalari(a: HazirlikAdimi): string[] {
  const h: string[] = [];
  if (!a.operasyonTipiAktif) h.push(`OP ${a.opNo}: operasyon tipi kullanıma kapalı.`);
  if (a.kaynakAktif === false) {
    h.push(a.fason ? `OP ${a.opNo}: fason firma kullanımda değil ya da fason işaretli değil.` : `OP ${a.opNo}: makine ya da kişi kullanımda değil.`);
  }
  // RT-69 onayda yeniden: kural gelmeden kaydedilmiş taslak da onaya gidemez.
  if (a.fason && (a.adaylarAktif.length > 0 || a.makineKullanimi !== 'tek')) h.push(`OP ${a.opNo}: fason adımda aday kaynak ve paralel bölme olmaz.`);
  if (a.adaylarAktif.includes(false)) h.push(`OP ${a.opNo}: aday kaynaklardan biri kullanımda değil.`);
  if (a.muayene !== undefined) {
    if ((a.muayene?.yer ?? null) === null) h.push(`OP ${a.opNo}: ${MUAYENE_YERI_BOS}`);
    if ((a.muayene?.yapan ?? null) === null) h.push(`OP ${a.opNo}: ${MUAYENE_YAPAN_BOS}`);
    if (a.muayene?.yer === 'bizde' && a.istasyonsuz === true) h.push(`OP ${a.opNo}: ${BIZDE_MUAYENE_ISTASYONSUZ}`);
  }
  // Fason adımın termini isteğe bağlıdır: boşsa plan süreyi satın almadaki geçmiş teslimattan ya da varsayılandan alır.
  if (a.fason || a.kontrolDisi === true) return h;
  if (a.birimSureDk === null) h.push(`OP ${a.opNo}: işlem süresi girilmeli; hazırlık ve değişim 0 olabilir.`);
  if (a.ayarSuresiDk === null) h.push(`OP ${a.opNo}: hazırlık süresi girilmeli; yoksa 0 yazın.`);
  if (a.ayar === true && (a.ayarDk ?? null) === null) h.push(`OP ${a.opNo}: ayar işaretli; ayar süresi girilmeli.`);
  // 1737 c: aday kaynakta süre boşsa plan adımın süresini kullanıyordu (kaynaktakiSure); onayda adayın kendi süresi zorunludur.
  for (const x of a.adaySureleri ?? []) {
    if (x.birimSureDk === null) h.push(`OP ${a.opNo}: aday kaynağın işlem süresi girilmeli.`);
    if (x.ayarSuresiDk === null) h.push(`OP ${a.opNo}: aday kaynağın hazırlık süresi girilmeli; yoksa 0 yazın.`);
  }
  return [...new Set(h)];
}

// Onaya gönderen bütün eksikleri bir kerede görür (ROT-4); tek tek düzeltip yeniden göndermesi gerekmez.
export function onayaHazirlikHatalari(adimlar: readonly HazirlikAdimi[]): string[] {
  if (adimlar.length === 0) return ['Adımı olmayan revizyon onaya gönderilemez.'];
  return [...girdiEksikleri(adimlar), ...adimlar.flatMap(adimHatalari)];
}

export function onayaHazirMi(adimlar: readonly HazirlikAdimi[]): string | null {
  return onayaHazirlikHatalari(adimlar)[0] ?? null;
}

// Uzun liste iletiyi okunmaz yapar: ilk sorunlar yazılır, kalanın sayısı söylenir.
export const AZAMI_LISTELENEN_SORUN = 10;
export function topluHataIletisi(hatalar: readonly string[]): string | null {
  if (hatalar.length === 0) return null;
  if (hatalar.length === 1) return hatalar[0]!;
  const gorunen = hatalar.slice(0, AZAMI_LISTELENEN_SORUN);
  const kalan = hatalar.length - gorunen.length;
  return `Onaya gönderilemez, ${hatalar.length} sorun var: ${gorunen.join(' ')}${kalan > 0 ? ` Ve ${kalan} sorun daha.` : ''}`;
}

export interface HazirlikBolumu { hazirlikDk: number | null; ayar: boolean; ayarDk: number | null }

// Hazırlık süresi (1310 a): toplam = hazırlık + (ayar işaretliyse) ayar. Plan ve iş emri toplamı okur; ayar işareti planın ayarcı arayıp
// aramayacağını söyler. Bölümü göndermeyen eski istemci yalnız toplamı yollar: toplam aynıysa kayıtlı bölüm kalır, değiştiyse
// kayıtlı işaret korunur ve fark ayara (işaret kapalıysa hazırlığa) yazılır; kayıt yoksa göç kuralı: süre varsa ayardır.
// Bölüm gelince toplam sunucuda yeniden hesaplanır; gönderilen toplam bölümle çelişiyorsa sessizce yok sayılmaz (ROT-4).
// Kuruş farkı (ondalık toplama) çelişki sayılmaz.
export function hazirlikCeliskisi(g: { ayarSuresiDk: number | null; hazirlikDk?: number | null; ayar?: boolean; ayarDk?: number | null }): string | null {
  if (g.ayar === undefined || g.ayarSuresiDk === null) return null;
  const { toplam } = hazirlikBol(g, null);
  if (Math.abs((toplam ?? 0) - g.ayarSuresiDk) < 0.01) return null;
  return `Hazırlık toplamı (${g.ayarSuresiDk} dk) hazırlık ve ayar sürelerinin toplamıyla (${toplam ?? 0} dk) aynı değil.`;
}

// Ölçüm kabulü açık taslağa yazılır. Taslak yürürlükteki revizyondan açılmadıysa onaylandığında yürürlükteki değişiklikler geri gidebilir;
// kabul durmaz, kullanıcı uyarılır (ROT-4).
export function eskiTabanUyarisi(
  taslak: { harf: string; kaynakRevizyonId: number | null; kaynakHarf: string | null },
  yururlukte: { id: number; harf: string } | null,
): string | null {
  if (yururlukte === null || taslak.kaynakRevizyonId === yururlukte.id) return null;
  const taban = taslak.kaynakHarf === null ? 'boş ya da başka bir kaynaktan' : `Rev ${taslak.kaynakHarf} üzerinden`;
  return `Ölçüm Rev ${taslak.harf} taslağına yazıldı; bu taslak yürürlükteki Rev ${yururlukte.harf} yerine ${taban} açıldı. `
    + `Onaylanırsa Rev ${yururlukte.harf}'deki öteki değişiklikler geri alınabilir; farkı onaydan önce kontrol edin.`;
}

export function hazirlikBol(
  g: { ayarSuresiDk: number | null; hazirlikDk?: number | null; ayar?: boolean; ayarDk?: number | null },
  eski: (HazirlikBolumu & { toplam: number | null }) | null,
): HazirlikBolumu & { toplam: number | null } {
  if (g.ayar !== undefined) {
    const hazirlikDk = g.hazirlikDk ?? null;
    const ayarDk = g.ayar ? (g.ayarDk ?? null) : null;
    const toplam = hazirlikDk === null && ayarDk === null ? null : (hazirlikDk ?? 0) + (ayarDk ?? 0);
    return { hazirlikDk, ayar: g.ayar, ayarDk, toplam };
  }
  const toplam = g.ayarSuresiDk;
  if (eski !== null && eski.toplam === toplam) return eski;
  if (toplam === null) return { hazirlikDk: null, ayar: eski?.ayar ?? false, ayarDk: null, toplam: null };
  if (eski === null) return toplam > 0 ? { hazirlikDk: 0, ayar: true, ayarDk: toplam, toplam } : { hazirlikDk: toplam, ayar: false, ayarDk: null, toplam };
  if (!eski.ayar) return { hazirlikDk: toplam, ayar: false, ayarDk: null, toplam };
  const hazirlikDk = Math.min(eski.hazirlikDk ?? 0, toplam);
  return { hazirlikDk, ayar: true, ayarDk: Math.round((toplam - hazirlikDk) * 100) / 100, toplam };
}

// Bileşen olan mamulün onay anında yürürlükte rotası olmalıdır: alt ürünü yapılamayan ürün onaylanmaz.
// Ticari mal alınıp satılır, hizmet malzeme değildir: ikisi de reçetede girdi olmaz (kart #1218).
const GIRDI_OLMAYAN_TURLER: readonly string[] = ['ticari_mal', 'hizmet'];
export function girdiOlabilirMi(tur: string): boolean {
  return !GIRDI_OLMAYAN_TURLER.includes(tur);
}

export function rotasizMamuller(bilesenMamulleri: readonly number[], rotasiOlanlar: ReadonlySet<number>): number[] {
  return [...new Set(bilesenMamulleri)].filter((id) => !rotasiOlanlar.has(id));
}

/* ---------------- akış (RT-22, RT-45, RT-46) ---------------- */

export type Cikti = { tur: 'ara-hal'; opNo: number } | { tur: 'kart'; malzemeId: number } | { tur: 'urun' };

export interface AkisAdimi {
  opNo: number;
  tuketir: number[];
  cikti: Cikti;
}

// Adımlar sıralı gelir. Bağımsız adım önceki adımı beklemez ve tüketmez; bekleyen ve akışlı adım zincirdeki önceki
// adımın çıktısını ve aradaki bağımsız adımların çıktısını tüketir. Son adımın çıktısı ürünün kendisidir.
// Dallı rotada (1248 a) adım öncüllerinin çıktısını tüketir. Ara adımın çıktı kartı (3320 a) varsa çıktı o karttır.
export function akisiCikar(
  adimlar: readonly { opNo: number; bagimlilik: Bagimlilik; dal?: string | null; birlesen?: readonly string[]; ciktiMalzemeId?: number | null }[],
): AkisAdimi[] {
  const onculler = oncullerCikar(adimlar.map((a) => ({ opNo: a.opNo, bagimlilik: a.bagimlilik, devirAdedi: null, dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));
  return adimlar.map((a, i) => {
    const kart = a.ciktiMalzemeId ?? null;
    const cikti: Cikti = i === adimlar.length - 1 ? { tur: 'urun' } : kart !== null ? { tur: 'kart', malzemeId: kart } : { tur: 'ara-hal', opNo: a.opNo };
    const o = onculler[i];
    if (o) return { opNo: a.opNo, tuketir: o.map((x) => x.opNo), cikti };
    if (i === 0 || a.bagimlilik === 'bagimsiz') return { opNo: a.opNo, tuketir: [], cikti };
    const tuketir: number[] = [];
    for (let j = i - 1; j >= 0; j -= 1) {
      const onceki = adimlar[j];
      if (!onceki) break;
      tuketir.unshift(onceki.opNo);
      if (onceki.bagimlilik !== 'bagimsiz' || j === 0) break;
    }
    return { opNo: a.opNo, tuketir, cikti };
  });
}

/* ---------------- adımın giriş ve çıkış yeri (4248 R) ---------------- */

// Varsayılan yer parçanın durduğu fiziksel yerdir: istasyon, ara alan, raf gözü ya da depo zemini. Kabul, fason, hurda, karantina, yolda,
// sevkiyat ve kişi konumları akışın kendi yerleridir, seçilmez. Yeni seçilen yer kullanımda olmalı; var olan seçimde pasif yer taslakta
// kalır (akış kopyayı okurken bugünkü durumuna yeniden bakar).
export const ADIM_YERI_TURLERI: readonly string[] = ['istasyon', 'ara_alan', 'raf_gozu', 'depo_zemini'];
export interface AdimYeri { kod: string; tur: string; aktif: boolean }
export function adimYeriDenetle(
  adimlar: readonly { girisKonumId: number | null; cikisKonumId: number | null }[],
  g: { yerler: ReadonlyMap<number, AdimYeri>; yeniSecim: (i: number, alan: 'girisKonumId' | 'cikisKonumId') => boolean },
): CiktiHatasi | null {
  for (const [i, a] of adimlar.entries()) {
    for (const alanAdi of ['girisKonumId', 'cikisKonumId'] as const) {
      const id = a[alanAdi];
      if (id === null || !g.yeniSecim(i, alanAdi)) continue;
      const alan = `adimlar.${i}.${alanAdi}`;
      const y = g.yerler.get(id);
      if (!y) return { ileti: 'Yer bulunamadı.', alan };
      if (!ADIM_YERI_TURLERI.includes(y.tur)) return { ileti: `${y.kod}: adımın yeri yalnız istasyon, ara alan, raf gözü ya da depo zemini olur.`, alan };
      if (!y.aktif) return { ileti: `${y.kod} kullanımda değil.`, alan };
    }
  }
  return null;
}

/* ---------------- ara adım çıktısı (3320 a) ---------------- */

export const CIKTI_TURLERI: readonly string[] = ['yarimamul', 'mamul'];
export interface CiktiKarti { tur: string; aktif: boolean; ad: string; rotali: boolean }
export interface CiktiHatasi { ileti: string; alan: string }
// Ara adımın çıktı kartı: son adımda olmaz (son adımın çıktısı ürünün kendisidir); yalnız yarı mamul ya da mamul; ürünün kendisi, rotada
// giren olan ya da kendi rotası olan kart olmaz; bir kart rotada tek adımın çıktısıdır. Yeni seçilen kart kullanımda olmalı; var olan
// seçimde pasif kart taslakta kalır (onayda yeniden denetlenir, yeniSecim tümü sayılır). Sıra kayıttaki sıradır.
export function ciktiDenetle(
  adimlar: readonly { ciktiMalzemeId: number | null; bilesenler: readonly { malzemeId: number }[] }[],
  g: { urunId: number; kartlar: ReadonlyMap<number, CiktiKarti>; yeniSecim: (i: number) => boolean },
): CiktiHatasi | null {
  const girenler = new Set(adimlar.flatMap((a) => a.bilesenler.map((b) => b.malzemeId)));
  const gorulen = new Set<number>();
  for (const [i, a] of adimlar.entries()) {
    const m = a.ciktiMalzemeId;
    if (m === null) continue;
    const alan = `adimlar.${i}.ciktiMalzemeId`;
    if (i === adimlar.length - 1) return { ileti: 'Son adımın çıktısı ürünün kendisidir; çıktı kartı yalnız ara adımda seçilir.', alan };
    if (m === g.urunId) return { ileti: 'Rotanın kendi ürünü ara adımın çıktısı olamaz.', alan };
    const k = g.kartlar.get(m);
    if (!k) return { ileti: 'Çıktı kartı bulunamadı.', alan };
    if (!CIKTI_TURLERI.includes(k.tur)) return { ileti: `${k.ad}: ara adımın çıktısı yalnız yarı mamul ya da mamul kartı olur.`, alan };
    if (g.yeniSecim(i) && !k.aktif) return { ileti: `${k.ad} kartı kullanımda değil.`, alan };
    if (k.rotali) return { ileti: `${k.ad} kartının kendi rotası var; iki yerde üretilmesin diye çıktı seçilemez. Kartı adıma giren olarak ekleyin.`, alan };
    if (girenler.has(m)) return { ileti: `${k.ad} bu rotada giren; aynı kart hem giren hem çıktı olamaz.`, alan };
    if (gorulen.has(m)) return { ileti: `${k.ad} bu rotada başka bir adımın da çıktısı; bir kart tek adımın çıktısı olur.`, alan };
    gorulen.add(m);
  }
  return null;
}

/* ---------------- miktar ve süre (RT-26, RT-27, RT-35, RT-36, RT-41, RT-42) ---------------- */

// Adım miktarı: ürün miktarı, kendisi ve ardıllarının (adımın çıktısını tüketen adımlar, zincirle) fire paylarıyla büyür:
// miktar / Π(1 - pay); birden çok ardıl yolunda en büyüğü. Dallı rotada bir dalın firesi paralel dalı büyütmez. Emrin malzeme
// ihtiyacıyla (uretim-emirleri malzemeIhtiyaci) aynı kuraldır; öncüller emre kopyalanan listedir (oncullerCikar), tek hatta önceki adım.
export function adimMiktarlari(
  adimlar: readonly { opNo: number; firePayiYuzde: number; bagimlilik?: Bagimlilik; dal?: string | null; birlesen?: readonly string[] }[],
  urunMiktari: number,
): Map<number, number> {
  const onculler = oncullerCikar(adimlar.map((a) => ({ opNo: a.opNo, bagimlilik: a.bagimlilik ?? 'bekleyen', devirAdedi: null, dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));
  const ardillar = new Map<number, number[]>();
  adimlar.forEach((a, i) => {
    const onceki = adimlar[i - 1];
    const liste = onculler[i]?.map((o) => o.opNo) ?? (onceki ? [onceki.opNo] : []);
    for (const o of liste) ardillar.set(o, [...(ardillar.get(o) ?? []), a.opNo]);
  });
  const carpan = new Map<number, number>();
  for (let i = adimlar.length - 1; i >= 0; i -= 1) {
    const a = adimlar[i];
    if (!a) continue;
    carpan.set(a.opNo, Math.max(1, ...(ardillar.get(a.opNo) ?? []).map((x) => carpan.get(x) ?? 1)) / (1 - a.firePayiYuzde / 100));
  }
  return new Map(adimlar.map((a) => [a.opNo, urunMiktari * (carpan.get(a.opNo) ?? 1)]));
}

// Emrin adım fire çarpanı (2557): uretim-emirleri malzemeIhtiyaci ile aynı kural, emre kopyalanan adımlar üzerinde. Çarpan
// max(1, ardılların çarpanı) / (1 - pay); öncül listesi yoksa (tek hat) öncül sırası bir önceki adımdır, listede sonraki sıradaki adım sayılmaz.
// Anahtar emirdeki OP no.
export function emirFireCarpanlari(
  adimlar: readonly { sira: number; opNo: number; firePayiYuzde: number; onculler?: readonly { opNo: number }[] | null }[],
): Map<number, number> {
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira);
  const sirasi = new Map(sirali.map((a) => [a.opNo, a.sira]));
  const ardillar = new Map<number, number[]>();
  sirali.forEach((a, i) => {
    const onceki = sirali[i - 1];
    const liste = a.onculler != null
      ? a.onculler.filter((o) => (sirasi.get(o.opNo) ?? Infinity) < a.sira).map((o) => o.opNo)
      : (onceki ? [onceki.opNo] : []);
    for (const o of liste) ardillar.set(o, [...(ardillar.get(o) ?? []), a.opNo]);
  });
  const carpan = new Map<number, number>();
  for (let i = sirali.length - 1; i >= 0; i -= 1) {
    const a = sirali[i];
    if (!a) continue;
    carpan.set(a.opNo, Math.max(1, ...(ardillar.get(a.opNo) ?? []).map((x) => carpan.get(x) ?? 1)) / (1 - a.firePayiYuzde / 100));
  }
  return carpan;
}

// Teorik süre (dk) = ayar + birim süre x adım miktarı; süre eksikse null (sıfır uydurulmaz).
export function teorikSure(ayarSuresiDk: number | null, birimSureDk: number | null, miktar: number): number | null {
  if (ayarSuresiDk === null || birimSureDk === null) return null;
  return ayarSuresiDk + birimSureDk * miktar;
}

// Etkin süre: ölçülmüş süre varsa o, yoksa teorik süre.
export function etkinSure(teorik: number | null, olculmus: number | null): number | null {
  return olculmus ?? teorik;
}

// Akışlı adım, öncülün teslim ettiği sağlam adetten fazlasını işleyemez.
export function akisliIslenebilirAdet(onculunSaglamTeslimi: number, islenmis: number): number {
  return Math.max(0, onculunSaglamTeslimi - islenmis);
}

// Akışlı adım, öncül devir adedi kadar sağlam parça teslim edince başlayabilir.
export function akisliBaslayabilirMi(onculunSaglamTeslimi: number, devirAdedi: number): boolean {
  return onculunSaglamTeslimi >= devirAdedi;
}

// Aday kaynakta süre boşsa adımın süresi geçerlidir.
export function kaynaktakiSure(
  adim: { ayarSuresiDk: number | null; birimSureDk: number | null },
  aday: { ayarSuresiDk: number | null; birimSureDk: number | null } | null,
): { ayarSuresiDk: number | null; birimSureDk: number | null } {
  return {
    ayarSuresiDk: aday?.ayarSuresiDk ?? adim.ayarSuresiDk,
    birimSureDk: aday?.birimSureDk ?? adim.birimSureDk,
  };
}

// Rotanın toplam teorik süresi; süresi eksik adım varsa toplam yoktur (sıfır uydurulmaz). En uzun adım süresi bilinenlerden seçilir.
export function rotaOzeti(adimlar: readonly { opNo: number; sure: number | null }[]): { toplam: number | null; enUzunOpNo: number | null } {
  const bilinen = adimlar.filter((a): a is { opNo: number; sure: number } => a.sure !== null);
  const enUzun = bilinen.reduce<{ opNo: number; sure: number } | null>((m, a) => (m === null || a.sure > m.sure ? a : m), null);
  return {
    toplam: adimlar.length > 0 && bilinen.length === adimlar.length ? bilinen.reduce((t, a) => t + a.sure, 0) : null,
    enUzunOpNo: enUzun?.opNo ?? null,
  };
}

// Fason adımların termin günleri toplamı; fason adım yoksa ya da birinin termini boşsa null (sıfır uydurulmaz).
export function fasonTerminToplami(terminler: readonly (number | null)[]): number | null {
  if (terminler.length === 0 || terminler.includes(null)) return null;
  return (terminler as number[]).reduce((t, g) => t + g, 0);
}

/* ---------------- ürün ağacı ve döngü (RT-55, RT-56, RT-57) ---------------- */

// Kökten başlayarak kendisine dönen ilk yolu döner (dolaylı bileşen dahil); döngü yoksa null.
export function donguBul(kok: number, cocuklar: ReadonlyMap<number, readonly number[]>): number[] | null {
  const yol: number[] = [];
  const bitti = new Set<number>();
  const gez = (dugum: number): number[] | null => {
    if (yol.includes(dugum)) return [...yol.slice(yol.indexOf(dugum)), dugum];
    if (bitti.has(dugum)) return null;
    yol.push(dugum);
    for (const cocuk of cocuklar.get(dugum) ?? []) {
      const dongu = gez(cocuk);
      if (dongu) return dongu;
    }
    yol.pop();
    bitti.add(dugum);
    return null;
  };
  return gez(kok);
}

export interface AgacRotasi {
  revizyonId: number;
  adimlar: readonly {
    opNo: number;
    firePayiYuzde: number;
    bagimlilik?: Bagimlilik;
    dal?: string | null;
    birlesen?: readonly string[];
    bilesenler: readonly { malzemeId: number; miktar: number; fireYuzde: number }[];
  }[];
}

export interface AgacDugumu {
  derinlik: number;
  ust: number | null;
  malzemeId: number;
  opNo: number;
  birimMiktar: number;
  fireYuzde: number;
  toplamMiktar: number;
  // Açılan mamulün rotası; açılmadıysa null.
  revizyonId: number | null;
}

// Ağacı üstten aşağı açar: bileşen ihtiyacı = adım miktarı (fire payıyla) x bir adet miktarı x (1 + bileşen firesi).
// Rotası verilen mamul bileşen kendi rotasıyla açılır; toplamlar yalnız açılmayan (hammadde, sarf, rotasız) kalemlerdir.
export function agaciAc(
  kok: number,
  miktar: number,
  rotalar: ReadonlyMap<number, AgacRotasi>,
  azamiDerinlik: number,
): { dugumler: AgacDugumu[]; toplamlar: Map<number, number> } {
  const dugumler: AgacDugumu[] = [];
  const toplamlar = new Map<number, number>();
  const ac = (urun: number, urunMiktari: number, derinlik: number, ust: number | null, yol: readonly number[]) => {
    const rota = rotalar.get(urun);
    if (!rota) return;
    const adimMiktari = adimMiktarlari(rota.adimlar, urunMiktari);
    for (const adim of rota.adimlar) {
      for (const b of adim.bilesenler) {
        const toplam = (adimMiktari.get(adim.opNo) ?? urunMiktari) * b.miktar * (1 + b.fireYuzde / 100);
        const altRota = rotalar.get(b.malzemeId);
        const acilir = altRota !== undefined && !yol.includes(b.malzemeId) && derinlik < azamiDerinlik;
        dugumler.push({
          derinlik, ust, malzemeId: b.malzemeId, opNo: adim.opNo, birimMiktar: b.miktar, fireYuzde: b.fireYuzde,
          toplamMiktar: toplam, revizyonId: acilir ? altRota.revizyonId : null,
        });
        const sira = dugumler.length - 1;
        if (acilir) ac(b.malzemeId, toplam, derinlik + 1, sira, [...yol, b.malzemeId]);
        else toplamlar.set(b.malzemeId, (toplamlar.get(b.malzemeId) ?? 0) + toplam);
      }
    }
  };
  ac(kok, miktar, 1, null, [kok]);
  return { dugumler, toplamlar };
}

/* ---------------- süre ayrımı ve gerçekleşen süre (RT-70 ... RT-75) ---------------- */

// Süre sütunları dört basamaklıdır; toplam, yuvarlanmış parçaların toplamıdır (veritabanı kısıtı da öyle karşılaştırır).
const onbinde = (x: number): number => Math.round(x * 10_000);

export interface SureGirdisi { birimSureDk: number | null; islemSuresiDk: number | null; degisimSuresiDk: number | null }

// RT-70: değişim işlemsiz girilmez; işlem girilince birim süre (çevrim) işlem + değişimdir, değişim boşsa yalnız işlem.
// Birim süre de gelirse toplamla aynı olmalıdır. Dönen: saklanacak birim süre ya da ileti.
export function sureAyrimi(g: SureGirdisi): { birimSureDk: number | null } | { ileti: string; alan: 'islemSuresiDk' | 'birimSureDk' } {
  if (g.degisimSuresiDk !== null && g.islemSuresiDk === null) return { ileti: 'Değişim süresi işlem süresiyle birlikte girilir.', alan: 'islemSuresiDk' };
  if (g.islemSuresiDk === null) return { birimSureDk: g.birimSureDk };
  const toplam = onbinde(g.islemSuresiDk) + onbinde(g.degisimSuresiDk ?? 0);
  if (g.birimSureDk !== null && onbinde(g.birimSureDk) !== toplam) {
    return { ileti: 'Birim süre işlem ve değişim süresinin toplamıdır.', alan: 'birimSureDk' };
  }
  return { birimSureDk: toplam / 10_000 };
}

// Taslağın bütün adım ve aday sürelerine RT-70 uygulanır; fason adımda işlem ve değişim de girilmez (FS4 a).
export function taslakSureleri<A extends SureGirdisi & { kaynak: KaynakRef | null; adaylar: readonly (SureGirdisi & { kaynak: KaynakRef })[] }>(
  adimlar: readonly A[],
): { hata: { alan: string; ileti: string } } | { adimlar: A[] } {
  const sonuc: A[] = [];
  for (const [i, a] of adimlar.entries()) {
    if (a.kaynak?.tur === 'fason' && (a.islemSuresiDk !== null || a.degisimSuresiDk !== null)) {
      return { hata: { alan: `adimlar.${i}.islemSuresiDk`, ileti: 'Fason adımda işlem ve değişim süresi girilmez; termin günü girilir.' } };
    }
    const kendi = sureAyrimi(a);
    if ('ileti' in kendi) return { hata: { alan: `adimlar.${i}.${kendi.alan}`, ileti: kendi.ileti } };
    const adaylar = [];
    for (const [j, x] of a.adaylar.entries()) {
      const ayrim = sureAyrimi(x);
      if ('ileti' in ayrim) return { hata: { alan: `adimlar.${i}.adaylar.${j}.${ayrim.alan}`, ileti: ayrim.ileti } };
      adaylar.push({ ...x, birimSureDk: ayrim.birimSureDk });
    }
    sonuc.push({ ...a, birimSureDk: kendi.birimSureDk, adaylar });
  }
  return { adimlar: sonuc };
}

// RT-71: ayrılmamış adımda (işlem boş) işlem bugünkü çevrimdir, değişim boştur (S1 a). Değer metin ya da sayı olabilir.
export function teorikAyrim<T>(birim: T | null, islem: T | null, degisim: T | null): { islem: T | null; degisim: T | null } {
  return islem === null ? { islem: birim, degisim: null } : { islem, degisim };
}

// RT-72: değişim oranı (%) = değişim / işlem x 100. Saklanmaz; işlem ya da değişim yoksa, işlem 0 ise null.
export function degisimOrani(islem: number | null, degisim: number | null): number | null {
  if (islem === null || degisim === null || islem <= 0) return null;
  return (degisim / islem) * 100;
}


// RT-75: gerçekleşen işlem süresi sıfır olamaz (birim süre sıfır olmaz); hazırlık ve değişim sıfır olabilir. Boş süre teoriğe dönüştür.
export function gerceklesenDenetle(tur: GerceklesenTuru, sureDk: number | null): string | null {
  return tur === 'islem' && sureDk !== null && sureDk <= 0 ? 'Gerçekleşen işlem süresi sıfırdan büyük olmalı.' : null;
}

export interface GerceklesenSatiri { id: number; tur: GerceklesenTuru; makineId: number | null; sureDk: number | null; kaynak: GerceklesenKaynagi }

// Defterde ölçüm, dolu elle ya da terminal satırıdır; boş elle satırı (boşaltma) ölçümleri kapatır. Kabul satırı kapatmaz: ölçüm revizyon
// yürürlüğe girince boşaltılır (169 c, 171 a).
const olcumMu = (x: Pick<GerceklesenSatiri, 'sureDk' | 'kaynak'>): boolean => x.sureDk !== null && (x.kaynak === 'terminal' || x.kaynak === 'elle');
const kapatirMi = (x: GerceklesenSatiri): boolean => x.kaynak === 'elle' && x.sureDk === null;

// RT-73: bekleyen ölçüm tür başına bu görünümdeki son boşaltmadan sonraki son ölçümdür. Makinesiz görünüm her makinenin ölçümünü
// gösterir, makineye özgü kapatma onu kapatmaz; makine görünümü o makinenin ve makinesiz ölçümü gösterir, makinesiz kapatma da onu kapatır.
// Pencere (2564 a) aynı sınırdan sonraki bütün ölçümlerdir, eskiden yeniye.
export function olcumPenceresi(satirlar: readonly GerceklesenSatiri[], makineId: number | null): Record<GerceklesenTuru, GerceklesenSatiri[]> {
  const sec = (tur: GerceklesenTuru): GerceklesenSatiri[] => {
    const turun = [...satirlar].filter((x) => x.tur === tur).sort((a, b) => a.id - b.id);
    const sinir = turun.filter((x) => kapatirMi(x) && (x.makineId === null || x.makineId === makineId)).at(-1)?.id ?? 0;
    return turun.filter((x) => olcumMu(x) && x.id > sinir && (makineId === null || x.makineId === null || x.makineId === makineId));
  };
  return { hazirlik: sec('hazirlik'), islem: sec('islem'), degisim: sec('degisim') };
}

export function bekleyenOlcum(satirlar: readonly GerceklesenSatiri[], makineId: number | null): Record<GerceklesenTuru, GerceklesenSatiri | null> {
  const p = olcumPenceresi(satirlar, makineId);
  return { hazirlik: p.hazirlik.at(-1) ?? null, islem: p.islem.at(-1) ?? null, degisim: p.degisim.at(-1) ?? null };
}

// 2564 a: penceredeki ölçümlerin sayısı, ortancası ve aralığı; çift sayıda ortanca ortadaki iki değerin ortalamasıdır. Ölçüm yoksa null.
// Ortanca tek bir aykırı ölçümün (makine arızası, unutulmuş bitir) kabul edilen süreyi bozmasını önler.
export interface OlcumOzeti { n: number; ortanca: number; enAz: number; enCok: number }
export function olcumOzeti(sureler: readonly number[]): OlcumOzeti | null {
  if (sureler.length === 0) return null;
  const s = [...sureler].sort((a, b) => a - b);
  const orta = Math.floor(s.length / 2);
  const ortanca = s.length % 2 === 1 ? s[orta]! : (s[orta - 1]! + s[orta]!) / 2;
  return { n: s.length, ortanca, enAz: s[0]!, enCok: s.at(-1)! };
}

// 2564 a: ortanca bundan az ölçümle kabul edilirse uyarılır; kabul yine yapılır.
export const AZ_OLCUM_SINIRI = 3;
export const azOlcumUyarisi = (n: number): string | null =>
  (n >= AZ_OLCUM_SINIRI ? null : `Ortanca ${String(n)} ölçümden; güvenilir süre için en az ${String(AZ_OLCUM_SINIRI)} ölçüm önerilir.`);

export interface KabulSatiri { malzemeId: number; operasyonId: number; tur: GerceklesenTuru; makineId: number | null; kaynak: GerceklesenKaynagi; sureDk: number | null }

// RT-77: kabul edilen satır bu adımın bu türdeki ölçümü (dolu elle ya da terminal satırı) olmalı; makineye özgü kabul başka makinenin
// ölçümünü almaz.
export function kabulDenetle(
  satir: KabulSatiri, hedef: { malzemeId: number; operasyonId: number; tur: GerceklesenTuru; makineId: number | null },
): string | null {
  if (!olcumMu(satir)) return 'Yalnız ölçülmüş süre kabul edilir.';
  if (satir.malzemeId !== hedef.malzemeId || satir.operasyonId !== hedef.operasyonId || satir.tur !== hedef.tur) return 'Ölçüm bu adımın bu süresine ait değil.';
  if (hedef.makineId !== null && satir.makineId !== null && satir.makineId !== hedef.makineId) return 'Ölçüm başka makinenin.';
  return null;
}

// RT-76: terminal ölçümü (B38). İş emrinin net birim süresi değişim dahil toplam çevrimdir (170 b); "işlem" türü ölçüldüğünde birim süredir.
// Ölçülemeyen ya da sıfır birim süre ölçüm değildir (RT-75); hazırlık ayar olayı yoksa ölçülmemiştir.
export function terminalOlcumleri(olcum: { hazirlikDk: number | null; netBirimDk: number | null }): { hazirlik: number | null; islem: number | null } {
  return {
    hazirlik: olcum.hazirlikDk === null || olcum.hazirlikDk < 0 ? null : onbinde(olcum.hazirlikDk) / 10_000,
    islem: olcum.netBirimDk === null || olcum.netBirimDk <= 0 ? null : onbinde(olcum.netBirimDk) / 10_000,
  };
}

// İş emri ya da emir bitince terminal ölçümü (B38, 2578 a) ve Arkon "Süre ölçülmedi" (2567) aynı ölçütü kullanır. Ölçüm adayı bitmiş (tamam), kaynağı ya da
// istasyonu olan (4493: yalnız istasyona verilen iş de), fason olmayan iş emridir; kalite kontrol adımını çağıran önceden ayıklar. Rotada olmayan adım (ek adım) ölçülmez. Rotadaki adımda süresi çıkan tür yazılır; çıkmayan tür atlanır ve
// nedeni yazılır. İşlem süresi sağlam ya da hurda sayımdan çıkar: sayımı olup hepsi karar bekleyen ya da red olan iş emri "sağlam sayım
// yok"tur (2566 S-1), sayımı hiç olmayan "sayım yok"tur.
export type OlcumAtlamaNedeni = 'rotada-yok' | 'ayar-yok' | 'sayim-yok' | 'saglam-yok';
export interface OlcumAdayi { id: number; opNo: number; durum: string; kaynak: { tur: string } | null; istasyon: { id: number } | null }

export function terminalOlcumAdaylari<T extends OlcumAdayi>(isEmirleri: readonly T[], opNolari: ReadonlySet<number>): { rotada: T[]; rotadaYok: T[] } {
  const adaylar = isEmirleri.filter((i) => i.durum === 'tamam' && (i.kaynak === null ? i.istasyon !== null : i.kaynak.tur !== 'fason'));
  return { rotada: adaylar.filter((i) => opNolari.has(i.opNo)), rotadaYok: adaylar.filter((i) => !opNolari.has(i.opNo)) };
}

// 4493: ölçümün makinesi. Makine kaynağında o makine; kaynaksız (yalnız istasyonlu) işte kullanımlarda tek makine geçtiyse o; değilse
// makinesiz (her makine için). Kişi kaynağı bugünkü gibi makinesizdir: kişinin kullandığı makine kabulde yanlış makinenin süresi olur.
export function olcumMakinesi(kaynak: { tur: string; id: number } | null, kullanilanMakineler: readonly number[]): number | null {
  if (kaynak !== null) return kaynak.tur === 'makine' ? kaynak.id : null;
  const farkli = [...new Set(kullanilanMakineler)];
  return farkli.length === 1 ? farkli[0]! : null;
}

export function terminalOlcumKarari(
  olcum: { hazirlik: number | null; islem: number | null }, sayimVar: boolean,
): { yazilacak: { tur: 'hazirlik' | 'islem'; sureDk: number }[]; atlananlar: OlcumAtlamaNedeni[] } {
  const yazilacak: { tur: 'hazirlik' | 'islem'; sureDk: number }[] = [];
  const atlananlar: OlcumAtlamaNedeni[] = [];
  if (olcum.hazirlik === null) atlananlar.push('ayar-yok');
  else yazilacak.push({ tur: 'hazirlik', sureDk: olcum.hazirlik });
  if (olcum.islem === null) atlananlar.push(sayimVar ? 'saglam-yok' : 'sayim-yok');
  else yazilacak.push({ tur: 'islem', sureDk: olcum.islem });
  return { yazilacak, atlananlar };
}

export interface AdimSureleri { ayarSuresiDk: number | null; birimSureDk: number | null; islemSuresiDk: number | null; degisimSuresiDk: number | null }

// RT-78: kabul ölçümü teorik süreye yazar (169 c). Hazırlık ayar süresidir. "İşlem" ölçümü birim süredir (170 b): değişim korunur, işlem
// birimden değişim düşülerek bulunur; ayrılmamış adım ayrılmamış kalır. Değişim ölçümü değişimi değiştirir, birim işlem + değişim olur;
// ayrılmamış adımda işlem bugünkü birim süredir (RT-71). Birim değişimden kısa olamaz.
export function kabulSureleri(eski: AdimSureleri, tur: GerceklesenTuru, deger: number): AdimSureleri | { ileti: string } {
  const sayi = (x: number): number => x / 10_000;
  if (tur === 'hazirlik') return { ...eski, ayarSuresiDk: deger };
  if (tur === 'islem') {
    if (eski.islemSuresiDk === null) return { ...eski, birimSureDk: deger };
    const islem = onbinde(deger) - onbinde(eski.degisimSuresiDk ?? 0);
    if (islem <= 0) return { ileti: 'Ölçülen birim süre değişim süresinden uzun olmalı.' };
    return { ...eski, birimSureDk: deger, islemSuresiDk: sayi(islem) };
  }
  const islem = eski.islemSuresiDk ?? eski.birimSureDk;
  if (islem === null) return { ileti: 'Birim süresi olmayan adıma değişim süresi yazılmaz.' };
  return { ...eski, islemSuresiDk: islem, degisimSuresiDk: deger, birimSureDk: sayi(onbinde(islem) + onbinde(deger)) };
}

// RT-79: revizyon yürürlüğe girince teorik süresi değişen türün ölçümü boşaltılır (171 a). İşlem türü birim ya da işlem süresiyle değişir.
export function degisenTurler(eski: AdimSureleri | null, yeni: AdimSureleri): GerceklesenTuru[] {
  const farkli = (a: number | null | undefined, b: number | null): boolean => (a ?? null) !== b;
  const turler: GerceklesenTuru[] = [];
  if (farkli(eski?.ayarSuresiDk, yeni.ayarSuresiDk)) turler.push('hazirlik');
  if (farkli(eski?.birimSureDk, yeni.birimSureDk) || farkli(eski?.islemSuresiDk, yeni.islemSuresiDk)) turler.push('islem');
  if (farkli(eski?.degisimSuresiDk, yeni.degisimSuresiDk)) turler.push('degisim');
  return turler;
}

export interface TeorikSureler { hazirlikDk: number | null; islemDk: number | null; degisimDk: number | null }
export interface EtkinAdimSuresi {
  ayarSuresiDk: number | null;
  birimSureDk: number | null;
  islemSuresiDk: number | null;
  degisimSuresiDk: number | null;
}

// RT-74: plan yalnız teorik süreyle çalışır (169 c); ölçüm teoriğe ancak kabul ve revizyonla geçer. Birim süre işlem + değişimdir, değişim
// bilinmiyorsa işlem; işlem bilinmiyorsa birim süre yoktur (sıfır uydurulmaz).
export function etkinAdimSuresi(teorik: TeorikSureler): EtkinAdimSuresi {
  return {
    ayarSuresiDk: teorik.hazirlikDk,
    birimSureDk: teorik.islemDk === null ? null : (onbinde(teorik.islemDk) + onbinde(teorik.degisimDk ?? 0)) / 10_000,
    islemSuresiDk: teorik.islemDk,
    degisimSuresiDk: teorik.degisimDk,
  };
}

/* ---------------- fark ---------------- */

export interface FarkAdimi {
  opNo: number;
  // Operasyonun gizli kimliği (3250 b): numara revizyonda sıradan dizildiğinden adımlar kimlikle eşlenir (yoksa numarayla).
  kimlik?: number;
  sira: number;
  ad: string;
  operasyonTipi: string;
  kaynak: string | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  islemSuresiDk: string | null;
  degisimSuresiDk: string | null;
  terminGun: number | null;
  bagimlilik: Bagimlilik;
  devirAdedi: number | null;
  firePayiYuzde: string;
  cevrimdeParca?: number;
  beklemeDk?: string | number | null;
  bilesenler: readonly { ad: string; miktar: string }[];
}

export const BAGIMLILIK_ADI: Record<Bagimlilik, string> = { bagimsiz: 'bağımsız', bekleyen: 'bekleyen', akisli: 'akışlı' };

// Adımlar OP numarasıyla eşlenir: numara kalıcı olduğu için aynı numara aynı adımdır.
export function revizyonFarki(eski: readonly FarkAdimi[], yeni: readonly FarkAdimi[]): string[] {
  const farklar: string[] = [];
  // Numara farkı tek başına değişiklik sayılmaz (3250-2 R4): eklenen adımdan sonrakiler kayar, operasyonları aynıdır.
  const anahtar = (a: FarkAdimi): number => a.kimlik ?? a.opNo;
  const eskiler = new Map(eski.map((a) => [anahtar(a), a]));
  const yeniler = new Map(yeni.map((a) => [anahtar(a), a]));
  for (const a of yeni) if (!eskiler.has(anahtar(a))) farklar.push(`OP ${a.opNo} eklendi: ${a.ad}`);
  for (const a of eski) if (!yeniler.has(anahtar(a))) farklar.push(`OP ${a.opNo} çıkarıldı: ${a.ad}`);
  const ortakEski = eski.filter((a) => yeniler.has(anahtar(a))).map(anahtar);
  const ortakYeni = yeni.filter((a) => eskiler.has(anahtar(a))).map(anahtar);
  if (ortakEski.join(',') !== ortakYeni.join(',')) farklar.push('Adım sırası değişti');
  for (const y of yeni) {
    const e = eskiler.get(anahtar(y));
    if (!e) continue;
    const alan = (ad: string, once: string | number | null, sonra: string | number | null) => {
      if (once !== sonra) farklar.push(`OP ${y.opNo} ${ad}: ${once ?? 'yok'} -> ${sonra ?? 'yok'}`);
    };
    alan('ad', e.ad, y.ad);
    alan('operasyon tipi', e.operasyonTipi, y.operasyonTipi);
    alan('makine / kişi', e.kaynak, y.kaynak);
    alan('hazırlık süresi', e.ayarSuresiDk, y.ayarSuresiDk);
    alan('birim süre', e.birimSureDk, y.birimSureDk);
    alan('işlem süresi', e.islemSuresiDk, y.islemSuresiDk);
    alan('değişim süresi', e.degisimSuresiDk, y.degisimSuresiDk);
    alan('termin günü', e.terminGun, y.terminGun);
    alan('bağımlılık', BAGIMLILIK_ADI[e.bagimlilik], BAGIMLILIK_ADI[y.bagimlilik]);
    alan('devir adedi', e.devirAdedi, y.devirAdedi);
    alan('fire payı', e.firePayiYuzde, y.firePayiYuzde);
    alan('çevrimde parça', e.cevrimdeParca ?? 1, y.cevrimdeParca ?? 1);
    alan('bekleme (dk)', e.beklemeDk == null ? null : Number(e.beklemeDk), y.beklemeDk == null ? null : Number(y.beklemeDk));
    const bm = (l: readonly { ad: string; miktar: string }[]) => l.map((b) => `${b.ad} x ${b.miktar}`).sort().join(', ');
    alan('bileşenler', bm(e.bilesenler) || null, bm(y.bilesenler) || null);
  }
  return farklar;
}

/* ---------------- biçim ---------------- */

// Hesaplanan ölçü metin olarak döner (ondalık metin biçimi); sondaki sıfırlar atılır.
export function ondalikMetin(sayi: number, basamak = 4): string {
  const metin = sayi.toFixed(basamak);
  return metin.includes('.') ? metin.replace(/0+$/, '').replace(/\.$/, '') : metin;
}

export const sayiyaCevir = (metin: string | null): number | null => (metin === null ? null : Number(metin));

/* ---------------- emre kopya (K1, RT-66, RT-67) ---------------- */

export const KONTROL_SATIRI_EN_COK = 120;

// Talimat metni iş emrinin kontrol listesi olur: boş olmayan her satır bir madde; uzun satır kısaltılmaz, bölünür.
export function kontrolListesi(talimat: string | null): { ad: string; aciklama: string | null }[] {
  if (!talimat) return [];
  return talimat.split(/\r?\n/).map((x) => x.trim()).filter((x) => x !== '').flatMap((x) => {
    const parcalar: string[] = [];
    for (let i = 0; i < x.length; i += KONTROL_SATIRI_EN_COK) parcalar.push(x.slice(i, i + KONTROL_SATIRI_EN_COK));
    return parcalar.map((ad) => ({ ad, aciklama: null }));
  });
}

// Yalnız yürürlükteki revizyon emre kopyalanır; adımsız rota emir açmaz.
export function emreKopyalanabilirMi(r: { durum: RevizyonDurumu; adimSayisi: number }): string | null {
  if (r.durum !== 'yururlukte') return 'Yalnız yürürlükteki rota emre kopyalanır.';
  if (r.adimSayisi === 0) return 'Adımı olmayan rota emre kopyalanmaz.';
  return null;
}

/* ---------------- karttan taslak (#688) ---------------- */

export interface KartOperasyonu { no: number; kod: string; ad: string | null }
export interface KartAdimi { opNo: number | null; operasyonTipiId: number; ad: string; eslesti: boolean }

// Kartın operasyon kodu katalogdaki aktif tipin koduyla eşlenir (büyük-küçük harf ve boşluk farkı sayılmaz). Eşleşmeyen satır
// düşmez: varsayılan tiple taslakta kalır ve "eslesti: false" ile işaretlenir, kullanıcı tipini düzeltir. Kart numaraları
// geçerli ve tekilse OP numarası olarak korunur; değilse taslak numarayı kendisi verir.
export function karttanAdimlar(
  ops: readonly KartOperasyonu[],
  tipler: readonly { id: number; kod: string; ad: string; aktif: boolean }[],
  varsayilanTipId: number,
): KartAdimi[] {
  const anahtar = (k: string) => k.trim().toLocaleLowerCase('tr-TR');
  const tip = new Map(tipler.filter((t) => t.aktif).map((t) => [anahtar(t.kod), t]));
  const nolar = ops.map((o) => o.no);
  const numaraKorunur = nolar.every((n) => Number.isInteger(n) && n > 0) && new Set(nolar).size === nolar.length;
  return [...ops].sort((a, b) => a.no - b.no).map((o) => {
    const t = tip.get(anahtar(o.kod));
    // Adsız satır tipin adını alır; tipi de bulunmazsa kartın kodunu (rota adımının adı boş olamaz).
    const ad = o.ad?.trim() || t?.ad || o.kod.trim();
    return { opNo: numaraKorunur ? o.no : null, operasyonTipiId: t?.id ?? varsayilanTipId, ad, eslesti: t !== undefined };
  });
}

/* ---------------- işlem şartnamesi (971 a) ---------------- */

export const SARTNAME_YAZ = 'rota.sartname-yaz';
export const SARTNAME_YAYINLA = 'rota.sartname-yayinla';

export interface SartnameAlani {
  anahtar: string; ad: string; tur: ParametreTuru; secenekler: readonly string[] | null; varsayilan: ParametreDegeri; zorunlu: boolean; adimdaDegisir: boolean;
}

// Değer alanın türüne uymalıdır; null "verilmedi" demektir ve her türde geçer (zorunluluk ayrı denetlenir).
export function degerHatasi(a: Pick<SartnameAlani, 'ad' | 'tur' | 'secenekler'>, d: ParametreDegeri): string | null {
  if (d === null) return null;
  const secenek = a.secenekler ?? [];
  switch (a.tur) {
    case 'sayi':
      return typeof d === 'number' ? null : `${a.ad}: sayı olmalı.`;
    case 'aralik':
      if (!Array.isArray(d) || d.length !== 2 || d.some((x) => typeof x !== 'number')) return `${a.ad}: alt ve üst sayı olmalı.`;
      return (d[0] as number) <= (d[1] as number) ? null : `${a.ad}: alt değer üstten büyük olamaz.`;
    case 'secim':
      return typeof d === 'string' && secenek.includes(d) ? null : `${a.ad}: seçeneklerden biri olmalı.`;
    case 'coklu':
      if (!Array.isArray(d) || d.some((x) => typeof x !== 'string' || !secenek.includes(x))) return `${a.ad}: yalnız seçenekler seçilir.`;
      return new Set<unknown>(d).size === d.length ? null : `${a.ad}: aynı seçenek iki kez seçilmez.`;
    case 'metin':
      return typeof d === 'string' && d.trim() !== '' ? null : `${a.ad}: metin olmalı.`;
    case 'evet':
      return typeof d === 'boolean' ? null : `${a.ad}: evet ya da hayır olmalı.`;
  }
}

// Boş dizi ve boş metin değer sayılmaz: zorunlu çoklu seçimde en az bir seçenek gerekir.
const bosMu = (d: ParametreDegeri | undefined): boolean => d === null || d === undefined || (Array.isArray(d) && d.length === 0) || (typeof d === 'string' && d.trim() === '');

export interface SablonHatasi { alan: string; ileti: string }

// Taslak kaydında şablonun biçimi denetlenir; eksik değer (sabit zorunlu alanın değeri) yayında denetlenir.
export function sartnameSablonuDenetle(
  alanlar: readonly (SartnameAlani & { birim: string | null })[],
  atiflar: readonly { standartId: number; rol: string }[],
): SablonHatasi | null {
  const anahtarlar = new Set<string>();
  for (const [i, a] of alanlar.entries()) {
    if (anahtarlar.has(a.anahtar)) return { alan: `parametreler.${i}.anahtar`, ileti: `${a.anahtar}: aynı anahtar iki kez kullanılmış.` };
    anahtarlar.add(a.anahtar);
    const secimli = a.tur === 'secim' || a.tur === 'coklu';
    if (secimli && (a.secenekler === null || a.secenekler.length === 0)) return { alan: `parametreler.${i}.secenekler`, ileti: `${a.ad}: seçenek girilmeli.` };
    if (!secimli && a.secenekler !== null) return { alan: `parametreler.${i}.secenekler`, ileti: `${a.ad}: bu türde seçenek olmaz.` };
    if (a.secenekler && new Set(a.secenekler).size !== a.secenekler.length) return { alan: `parametreler.${i}.secenekler`, ileti: `${a.ad}: aynı seçenek iki kez yazılmış.` };
    const hata = degerHatasi(a, a.varsayilan);
    if (hata) return { alan: `parametreler.${i}.varsayilan`, ileti: hata };
  }
  const atif = new Set<string>();
  for (const [i, x] of atiflar.entries()) {
    const k = `${x.standartId}|${x.rol}`;
    if (atif.has(k)) return { alan: `atiflar.${i}`, ileti: 'Aynı standart aynı rolde iki kez atıflanmış.' };
    atif.add(k);
  }
  return null;
}

// Sabit (adımda değişmeyen) zorunlu alanın değeri şablondadır; boşsa sürüm yayınlanmaz.
export function yayinEksigi(alanlar: readonly SartnameAlani[]): string | null {
  const eksik = alanlar.filter((a) => a.zorunlu && !a.adimdaDegisir && bosMu(a.varsayilan)).map((a) => a.ad);
  return eksik.length === 0 ? null : `Sabit zorunlu alanın değeri yok: ${eksik.join(', ')}`;
}

// Adım yalnız "adımda değişir" alanlara değer verir; bilinmeyen ya da sabit alan reddedilir.
export function adimDegerleriDenetle(alanlar: readonly SartnameAlani[], degerler: Readonly<ParametreDegerleri>): string | null {
  const harita = new Map(alanlar.map((a) => [a.anahtar, a]));
  for (const [k, d] of Object.entries(degerler)) {
    const a = harita.get(k);
    if (!a) return `${k}: şartnamede böyle bir alan yok.`;
    if (!a.adimdaDegisir) return `${a.ad}: bu alan şartnamede sabittir, adımda değişmez.`;
    const hata = degerHatasi(a, d);
    if (hata) return hata;
  }
  return null;
}

// Emre sabitlenecek değerler: adımda değişen alan adımın değerini (verilmediyse varsayılanı), sabit alan şablonun değerini alır.
// Sürüm değişince alanı kalmayan adım değeri düşer; türü değişen alanın uymayan değeri varsayılana döner.
export function cozulmusDegerler(alanlar: readonly SartnameAlani[], degerler: Readonly<ParametreDegerleri>): ParametreDegerleri {
  const sonuc: ParametreDegerleri = {};
  for (const a of alanlar) {
    const adimdaki = degerler[a.anahtar];
    const gecerli = a.adimdaDegisir && adimdaki !== undefined && !bosMu(adimdaki) && degerHatasi(a, adimdaki) === null;
    sonuc[a.anahtar] = gecerli ? (adimdaki as ParametreDegeri) : a.varsayilan;
  }
  return sonuc;
}

export function eksikZorunlular(alanlar: readonly SartnameAlani[], cozulmus: Readonly<ParametreDegerleri>): string[] {
  return alanlar.filter((a) => a.zorunlu && bosMu(cozulmus[a.anahtar])).map((a) => a.ad);
}

// Fason adım fason ya da ikisi kapsamlı, iç adım (makine, kişi, istasyon ya da kaynaksız) iç ya da ikisi kapsamlı şartname alır (972 a).
export const kapsamUyarMi = (kapsam: SartnameKapsami, fason: boolean): boolean => kapsam === 'ikisi' || kapsam === (fason ? 'fason' : 'ic');

// Kopyalanan adımın şartnamesi neden gelmez; gelirse null. Kopya bu yüzden durmaz, gelmeyen söylenir ve revizyon notuna yazılır.
export function sartnameTasimaEngeli(x: {
  aktif: boolean; alanlar: readonly SartnameAlani[] | null; kapsam: SartnameKapsami; fason: boolean; degerler: Readonly<ParametreDegerleri>;
}): string | null {
  if (!x.aktif) return 'kullanımda değil';
  if (x.alanlar === null) return 'yayında değil';
  if (!kapsamUyarMi(x.kapsam, x.fason)) return x.kapsam === 'fason' ? 'yalnız fason adıma eklenir' : 'yalnız iç adıma eklenir';
  return adimDegerleriDenetle(x.alanlar, x.degerler) === null ? null : 'değeri şartnamenin yeni sürümüne uymuyor';
}

const gelmeyenMetni = (x: SartnameKopyasi['gelmeyen'][number]): string => `OP ${x.opNo} ${x.adim}: ${x.sartname ?? 'şartnameler'} (${x.neden})`;

// Gelmeyen şartname revizyon notunda da durur: rotayı onaylayan kopyalama anındaki uyarıyı görmez. Not sınırına sığmayan sayıyla yazılır;
// yazanın kendi notu ancak o da sığmazsa kısalır.
export function gelmeyenSartnameNotu(not: string | null, gelmeyen: SartnameKopyasi['gelmeyen'], azami: number): string | null {
  if (gelmeyen.length === 0) return not;
  const bas = not === null ? '' : `${not.replace(/[.\s]+$/, '')}. `;
  const ek = (n: number): string => {
    const kalan = gelmeyen.length - n;
    const satirlar = [...gelmeyen.slice(0, n).map(gelmeyenMetni), ...(kalan === 0 ? [] : [n === 0 ? `${kalan} adet` : `${kalan} şartname daha`])];
    return `Gelmeyen şartname: ${satirlar.join('; ')}.`;
  };
  for (let n = gelmeyen.length; n > 0; n--) if (bas.length + ek(n).length <= azami) return bas + ek(n);
  const kisa = ek(0);
  return bas.length + kisa.length <= azami ? bas + kisa : `${bas.slice(0, azami - kisa.length - 2)}… ${kisa}`;
}

export interface AdimSartnameDurumu {
  opNo: number; kod: string; aktif: boolean; yururlukteVar: boolean; kapsamUyar: boolean; eksikler: readonly string[];
}

// Onaya gönderme ve onayda: bağlı her şartname kullanımda, yayınlanmış, adımın kaynağına uygun ve zorunlu alanları dolu olmalıdır.
export function sartnameOnayEngeli(durumlar: readonly AdimSartnameDurumu[]): string | null {
  for (const d of durumlar) {
    if (!d.aktif) return `OP ${d.opNo}: ${d.kod} şartnamesi kullanımda değil.`;
    if (!d.yururlukteVar) return `OP ${d.opNo}: ${d.kod} şartnamesinin yayınlanmış sürümü yok.`;
    if (!d.kapsamUyar) return `OP ${d.opNo}: ${d.kod} şartnamesi adımın kaynağına uymuyor (iç ya da fason).`;
    if (d.eksikler.length > 0) return `OP ${d.opNo}: ${d.kod} şartnamesinde zorunlu alan boş: ${d.eksikler.join(', ')}`;
  }
  return null;
}

/* ---------------- adım adım talimat (989 a, 993 a) ---------------- */

export interface TalimatAdimiYazisi {
  baslik: string; metin: string | null; kontrol: KontrolNoktasi; zorunlu: boolean; medya: readonly { ozet: string; ad: string }[]; asama: TalimatAsamasi;
  hedefSureDk: number | null;
  // Yalnız şablon adımında (3646); talimat adımı bunu yazmaz.
  sahneHareketi?: SablonSahneHareketi | null | undefined;
}

// Şemanın tek başına göremediği adım kuralları; hata yoksa null.
export function talimatAdimiHatasi(a: TalimatAdimiYazisi): string | null {
  if (a.zorunlu && a.kontrol.tur === 'yok') return `"${a.baslik}": kontrol noktası olmayan adım zorunlu olamaz.`;
  const k = a.kontrol;
  if (k.tur === 'olcum' && k.alt !== null && k.ust !== null && k.alt > k.ust) return `"${a.baslik}": ölçümün alt sınırı üst sınırdan büyük.`;
  if (new Set(a.medya.map((m) => m.ozet)).size !== a.medya.length) return `"${a.baslik}": aynı dosya adımda iki kez var.`;
  if (k.tur === 'secim' && new Set(k.secenekler.map((x) => x.toLocaleLowerCase('tr'))).size !== k.secenekler.length) {
    return `"${a.baslik}": seçenekler birbirinden farklı olmalı.`;
  }
  return null;
}

// Tabloda tür ve ayar ayrı sütundur; ayar türün dışındaki alanlardır.
export function kontrolAyrisi(k: KontrolNoktasi): { tur: KontrolNoktasi['tur']; ayar: Record<string, unknown> } {
  const { tur, ...ayar } = k;
  return { tur, ayar };
}

// Okunan ayar eksik ya da bozuksa nokta sınırsız sayılır; yazımda şema denetlediği için bu yalnız elle girilmiş satırı korur.
export function kontrolKur(tur: string, ayar: Record<string, unknown>): KontrolNoktasi {
  const sayi = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const yazi = (x: unknown): string | null => (typeof x === 'string' && x.trim() !== '' ? x : null);
  switch (tur) {
    case 'onay': return { tur };
    case 'olcum': return { tur, ad: yazi(ayar.ad) ?? 'Ölçüm', alt: sayi(ayar.alt), ust: sayi(ayar.ust), birim: yazi(ayar.birim) ?? '' };
    case 'foto': return { tur, aciklama: yazi(ayar.aciklama) };
    case 'secim': return { tur, secenekler: Array.isArray(ayar.secenekler) ? ayar.secenekler.filter((x): x is string => typeof x === 'string') : [] };
    default: return { tur: 'yok' };
  }
}

// Adımlı sürüm de rota_talimati satırıdır: metni adım başlıklarıdır, böylece emre giden kontrol listesi ve sürüm sabitleme değişmez.
export const adimliTalimatMetni = (adimlar: readonly { baslik: string }[]): string => adimlar.map((a) => a.baslik).join('\n');

export const EMIR_ACIKLAMASI_EN_COK = 300;

// Adımlı sürümde kontrol listesi maddesi adımın başlığı, açıklaması adımın metnidir (emir adımı açıklaması en çok 300 karakter).
// Aşama maddeyle emre gider (2098-1 a): terminal hazırlık listelerini emrin kendi kopyasından kurar.
// 3249-2 a: maddeyle birlikte kontrol noktası da emre gider; Adım Durumu kanıtı buna göre ister ('yok' kontrolsüzdür).
export function adimliKontrolListesi(
  adimlar: readonly { baslik: string; metin: string | null; asama: TalimatAsamasi; kontrol?: KontrolNoktasi; zorunlu?: boolean }[],
): { ad: string; aciklama: string | null; asama: TalimatAsamasi; kontrol: KontrolNoktasi | null; zorunlu: boolean }[] {
  return adimlar.map((a) => ({
    ad: a.baslik, asama: a.asama, kontrol: a.kontrol === undefined || a.kontrol.tur === 'yok' ? null : a.kontrol, zorunlu: a.zorunlu === true,
    aciklama: a.metin === null || a.metin.length <= EMIR_ACIKLAMASI_EN_COK ? a.metin : `${a.metin.slice(0, EMIR_ACIKLAMASI_EN_COK - 1)}…`,
  }));
}

// Düz metinle yazılmış eski sürüm tek adımdır: başlık ilk dolu satır, metin bütün talimat; kontrol noktası yok (993 a).
export function eskiTalimatAdimi(metin: string): {
  sira: number; baslik: string; metin: string | null; kontrol: KontrolNoktasi; zorunlu: boolean; medya: []; asama: TalimatAsamasi; hedefSureDk: null;
} {
  const ilk = metin.split(/\r?\n/).map((x) => x.trim()).find((x) => x !== '') ?? 'Talimat';
  return { sira: 1, baslik: ilk.slice(0, KONTROL_SATIRI_EN_COK), metin, kontrol: { tur: 'yok' }, zorunlu: false, medya: [], asama: 'uretim', hedefSureDk: null };
}

// Dosya türünden medya türü; resim ve video dışı tür medya olamaz (null).
export function medyaTuru(dosyaTuru: string): 'resim' | 'video' | null {
  if (dosyaTuru === 'png' || dosyaTuru === 'jpeg' || dosyaTuru === 'webp') return 'resim';
  return dosyaTuru === 'mp4' ? 'video' : null;
}

// Tek dosya sınırı türe göre; ürün sınırı ürünün bütün sürümlerindeki farklı dosyaların toplamıdır (aynı dosya bir kez sayılır).
export function medyaSinirHatasi(
  tur: 'resim' | 'video', boyut: number, sinir: { resimBayt: number; videoBayt: number },
): string | null {
  const azami = tur === 'resim' ? sinir.resimBayt : sinir.videoBayt;
  return boyut > azami ? `${tur === 'resim' ? 'Resim' : 'Video'} en çok ${Math.round(azami / 1024 ** 2)} MB olabilir.` : null;
}

export function urunMedyaToplami(mevcut: readonly { ozet: string; boyut: number }[], yeni: readonly { ozet: string; boyut: number }[]): number {
  const harita = new Map<string, number>();
  for (const x of [...mevcut, ...yeni]) harita.set(x.ozet, x.boyut);
  return [...harita.values()].reduce((t, b) => t + b, 0);
}

// 1034: kola konan rework, tamir ya da ek adıma (hatalı parçanın rework adımı dahil) şartname buradan sabitlenir; rota adımı şartnamesini
// rotadan alır. Sabitlenen şartname adım başlamadan değiştirilebilir; kapanmış emirde değişmez.
export const EK_ADIM_SARTNAME_ROTA = 'Rota adımının şartnamesi rotadan gelir; burada yalnız rework, tamir ya da ek adıma şartname sabitlenir.';
export const EK_ADIM_SARTNAME_BASLAMIS = 'Adım başladı; şartnamesi değişmez.';
export const EK_ADIM_SARTNAME_KAPALI = 'Emir kapandı ya da iptal; şartname sabitlenmez.';
export function ekAdimSartnameIhlali(emir: { durum: string; arsiv: boolean }, adim: { tur: string; durum: string }): string | null {
  if (emir.arsiv || emir.durum === 'bitti' || emir.durum === 'iptal') return EK_ADIM_SARTNAME_KAPALI;
  if (adim.tur === 'rota') return EK_ADIM_SARTNAME_ROTA;
  return adim.durum === 'bekliyor' ? null : EK_ADIM_SARTNAME_BASLAMIS;
}

/* ---------------- patlamış rota ve çok katmanlı emir (1476; 1481 a, 1482 a, 1483 a, 1484 a) ---------------- */

// Düğüm yolu emirde dal adı olur ("K2.1/A"); emrin dal sütunu en çok 20 karakter taşıdığı için katman sınırı 5'tir.
export const PATLATMA_AZAMI_KATMAN = 5;

export interface PatlatmaRotasi {
  revizyonId: number;
  adimlar: readonly { id: number; opNo: number; sira: number; bilesenler: readonly { malzemeId: number; miktar: number }[] }[];
}

export interface PatlamisSatir {
  sira: number;
  dugum: string;
  katman: number;
  malzemeId: number;
  revizyonId: number;
  rotaAdimiId: number;
  kaynakOpNo: number;
  birimCarpani: number;
  tuketenDugum: string | null;
  tuketenOpNo: number | null;
}

// Kökün rotası, bileşenlerinden rotası verilenlerin rotalarıyla yinelemeli açılır; rotası verilmeyen bileşen satın alınan ya da stoktan
// gelen malzemedir ve adımın bileşeni olarak kalır. Sıra: her düğümün alt düğümleri (tüketen adım sırasıyla) kendisinden önce gelir.
// Birim çarpanı kökün 1 adedi için düğümden kaç adettir; bileşen firesi adet çarpanına girmez (fire adımın fire payıyla karşılanır).
// Sınır (4309, seçilen seviye) ağacın tamamı kurulduktan sonra uygulanır: döngü ve katman iletisi seviyeden bağımsız aynı kalır. Sınırın
// altındaki en üst parça açılmaz, tüketen adımın bileşeni olarak kalır (rotası olmayan bileşen gibi); kesilenler bu parçalardır.
export interface KesilenParca { dugum: string; malzemeId: number; tuketenDugum: string; tuketenOpNo: number }
export function rotaPatlat(
  kokMalzemeId: number, rotalar: ReadonlyMap<number, PatlatmaRotasi>, sinir?: number,
): { satirlar: PatlamisSatir[]; derinlik: number; kesilenler: KesilenParca[] } | { ileti: string; yol?: number[] } {
  const satirlar: Omit<PatlamisSatir, 'sira'>[] = [];
  let hata: { ileti: string; yol?: number[] } | null = null;
  const ac = (malzemeId: number, dugum: string, katman: number, carpan: number, yol: readonly number[], tuketen: { dugum: string; opNo: number } | null): void => {
    const rota = rotalar.get(malzemeId);
    if (rota === undefined || hata !== null) return;
    const adimlar = [...rota.adimlar].sort((a, b) => a.sira - b.sira);
    let k = 0;
    for (const adim of adimlar) {
      for (const b of adim.bilesenler) {
        if (!rotalar.has(b.malzemeId)) continue;
        if (yol.includes(b.malzemeId)) { hata = { ileti: 'Reçete döngüsü var.', yol: [...yol, b.malzemeId] }; return; }
        if (katman + 1 > PATLATMA_AZAMI_KATMAN) { hata = { ileti: `Reçete en çok ${PATLATMA_AZAMI_KATMAN} katman açılır.`, yol: [...yol, b.malzemeId] }; return; }
        if (!(b.miktar > 0)) { hata = { ileti: 'Ürün bileşeninin miktarı sıfırdan büyük olmalı.', yol: [...yol, b.malzemeId] }; return; }
        k += 1;
        ac(b.malzemeId, `${dugum}.${k}`, katman + 1, carpan * b.miktar, [...yol, b.malzemeId], { dugum, opNo: adim.opNo });
        if (hata !== null) return;
      }
    }
    for (const adim of adimlar) {
      satirlar.push({
        dugum, katman, malzemeId, revizyonId: rota.revizyonId, rotaAdimiId: adim.id, kaynakOpNo: adim.opNo,
        birimCarpani: Math.round(carpan * 10_000) / 10_000, tuketenDugum: tuketen?.dugum ?? null, tuketenOpNo: tuketen?.opNo ?? null,
      });
    }
  };
  if (!rotalar.has(kokMalzemeId)) return { ileti: 'Kök ürünün rotası yok.' };
  ac(kokMalzemeId, '0', 0, 1, [kokMalzemeId], null);
  if (hata !== null) return hata;
  const derinlik = Math.max(0, ...satirlar.map((x) => x.katman));
  const kesilenler = new Map<string, KesilenParca>();
  if (sinir !== undefined) {
    for (const x of satirlar) {
      if (x.katman === sinir + 1 && x.tuketenDugum !== null && x.tuketenOpNo !== null) {
        kesilenler.set(x.dugum, { dugum: x.dugum, malzemeId: x.malzemeId, tuketenDugum: x.tuketenDugum, tuketenOpNo: x.tuketenOpNo });
      }
    }
  }
  const kalan = sinir === undefined ? satirlar : satirlar.filter((x) => x.katman <= sinir);
  return { satirlar: kalan.map((x, i) => ({ ...x, sira: i + 1 })), derinlik, kesilenler: [...kesilenler.values()] };
}

// Aynı revizyon kümesi aynı patlatmayı verir: özet düğümlerin malzeme:revizyon çiftlerinin sıralı listesidir.
export function patlatmaOzeti(satirlar: readonly Pick<PatlamisSatir, 'malzemeId' | 'revizyonId'>[]): string {
  return [...new Set(satirlar.map((x) => `${x.malzemeId}:${x.revizyonId}`))].sort().join(',');
}

export interface KatmanAdimi {
  sira: number;
  opNo: number;
  bagimlilik: Bagimlilik;
  devirAdedi: number | null;
  dal?: string | null | undefined;
  onculler?: readonly Oncul[] | null | undefined;
  adetCarpani?: number | null | undefined;
  bilesenler?: readonly { malzemeNo: number; miktar: string; fireYuzde?: string }[] | undefined;
}

export interface KatmanDugumu {
  ad: string;
  malzemeNo: number;
  kaynakOpNo: number;
  birimCarpani: string;
}

// Düğümün emirdeki dal adı: "0.2.1" -> "K2.1"; kök dalsızdır.
export const dugumDalAdi = (dugum: string): string | null => (dugum === '0' ? null : `K${dugum.slice(2)}`);

// Patlamış satırların emirdeki op numaraları (1484 a): kök adımlar rotadaki numarayı korur, alt düğüm adımları satır sırasıyla kökün en
// büyük numarasından sonraki binlikten onar artar. Emir açılışı (cokKatmanaCevir) ve önizleme aynı numarayı verir. Anahtar "düğüm|rota op no".
export function emirOpNumaralari(satirlar: readonly Pick<PatlamisSatir, 'dugum' | 'kaynakOpNo'>[]): Map<string, number> {
  const enBuyuk = Math.max(0, ...satirlar.filter((x) => x.dugum === '0').map((x) => x.kaynakOpNo));
  let yeniNo = (Math.floor(enBuyuk / 1000) + 1) * 1000;
  const numara = new Map<string, number>();
  for (const x of satirlar) numara.set(`${x.dugum}|${x.kaynakOpNo}`, x.dugum === '0' ? x.kaynakOpNo : (yeniNo += 10));
  return numara;
}

// Emir dal sütunu en çok 20 karakter; dal çarpanı 1-1000 tam sayı (uretim_emirleri_is_emri_dali kısıtları).
const EMIR_DAL_AZAMI = 20;
export const DAL_CARPANI_AZAMI = 1000;

// Patlamış rotadan tek emrin iş emri girdileri (1484 a): kök adımlar rotadaki op numarasını korur, alt düğüm adımları kökün en büyük
// numarasından sonraki binlikten onar artan yeni numara alır; rotadaki numara düğüm bilgisinde kalır. Alt düğüm emirde bir dal olur
// ("K" + yol, kendi dalı varsa "/" ile), adedi emir adedi x birim çarpanı (dal çarpanı); son adımları tüketen üst adımın öncülüdür.
// 1482 a: alt düğümün ürünü tüketen adımın bileşeninden çıkar, stoğa girmeden akar. 1483 a: stoktan karşılanan düğüm (alt ağacıyla)
// emre girmez, ürünü tüketen adımda bileşen olarak kalır.
// 4309 D2 (Risk r3): seviyede kesilen en üst düğümler (kesilen) stoktanla aynı yoldan emir dışında kalır ve tüketen adımda bileşen olur;
// ayrı tutulur ki "stoktan" anlamı karışmasın (vt'ye yalnız alt emrin besledigi_dugum'u yazılır).
export function cokKatmanaCevir<T extends KatmanAdimi>(
  satirlar: readonly PatlamisSatir[],
  dugumGirdileri: ReadonlyMap<string, readonly T[]>,
  stoktan: readonly string[],
  kesilen: readonly string[] = [],
): { girdiler: (T & { dugum: KatmanDugumu })[] } | { ileti: string; alan: string } {
  const dugumler = new Set(satirlar.map((x) => x.dugum));
  for (const d of stoktan) {
    if (d === '0') return { ileti: 'Kök ürün stoktan karşılanmaz.', alan: 'stoktanDugumler' };
    if (!dugumler.has(d)) return { ileti: `${d} düğümü patlatmada yok.`, alan: 'stoktanDugumler' };
  }
  for (const d of kesilen) if (d === '0' || !dugumler.has(d)) return { ileti: `${d} düğümü patlatmada yok.`, alan: 'seviye' };
  const disarida = (d: string) => [...stoktan, ...kesilen].some((x) => d === x || d.startsWith(`${x}.`));
  const kalan = satirlar.filter((x) => !disarida(x.dugum));
  const sirali = [...new Set(kalan.map((x) => x.dugum))];
  const altVar = sirali.some((d) => d !== '0');
  const bilgi = new Map<string, PatlamisSatir>();
  const bas = new Map<string, PatlamisSatir>();
  for (const x of kalan) { bilgi.set(`${x.dugum}|${x.kaynakOpNo}`, x); if (!bas.has(x.dugum)) bas.set(x.dugum, x); }
  for (const d of sirali) {
    for (const a of dugumGirdileri.get(d) ?? []) {
      if (!bilgi.has(`${d}|${a.opNo}`)) return { ileti: `${d} düğümünün ${a.opNo} adımı patlatmada yok.`, alan: 'isEmirleri' };
    }
  }
  const numara = emirOpNumaralari(kalan);
  // Düğümün son adımları: düğüm içinde hiçbir adımın öncülü olmayanlar; tek hatlıda son sıradaki.
  const sonAdimlar = (d: string): number[] => {
    const adimlar = [...(dugumGirdileri.get(d) ?? [])].sort((a, b) => a.sira - b.sira);
    if (adimlar.every((a) => a.onculler == null)) return adimlar.length === 0 ? [] : [adimlar.at(-1)!.opNo];
    const oncul = new Set(adimlar.flatMap((a) => (a.onculler ?? []).map((o) => o.opNo)));
    return adimlar.filter((a) => !oncul.has(a.opNo)).map((a) => a.opNo);
  };
  const girdiler: (T & { dugum: KatmanDugumu })[] = [];
  let sira = 0;
  for (const d of sirali) {
    const adimlar = [...(dugumGirdileri.get(d) ?? [])].sort((a, b) => a.sira - b.sira);
    for (const [i, a] of adimlar.entries()) {
      const p = bilgi.get(`${d}|${a.opNo}`)!;
      const no = (op: number) => numara.get(`${d}|${op}`)!;
      sira += 1;
      const dugum: KatmanDugumu = { ad: d, malzemeNo: p.malzemeId, kaynakOpNo: a.opNo, birimCarpani: String(p.birimCarpani) };
      if (!altVar) { girdiler.push({ ...a, sira, dugum }); continue; }
      let onculler: Oncul[];
      if (a.onculler != null) onculler = a.onculler.map((o) => ({ ...o, opNo: no(o.opNo) }));
      else {
        const onceki = adimlar[i - 1];
        onculler = onceki === undefined || a.bagimlilik === 'bagimsiz' ? [] : [{
          opNo: no(onceki.opNo), tur: a.bagimlilik === 'akisli' ? 'akisli' : 'bekleyen', devirAdedi: a.bagimlilik === 'akisli' ? a.devirAdedi : null,
        }];
      }
      const altlar = sirali.filter((c) => bas.get(c)?.tuketenDugum === d && bas.get(c)?.tuketenOpNo === a.opNo);
      const tuketilen = new Set<number>();
      for (const c of altlar) {
        tuketilen.add(bas.get(c)!.malzemeId);
        for (const op of sonAdimlar(c)) {
          const yeni = numara.get(`${c}|${op}`)!;
          if (!onculler.some((o) => o.opNo === yeni)) onculler.push({ opNo: yeni, tur: 'bekleyen', devirAdedi: null });
        }
      }
      const ilk = onculler[0];
      let dal = a.dal ?? null;
      let adetCarpani = a.adetCarpani ?? null;
      if (d !== '0') {
        dal = `${dugumDalAdi(d)}${a.dal ? `/${a.dal}` : ''}`;
        const carpan = p.birimCarpani * (a.adetCarpani ?? 1);
        if (!dalCarpaniUygunMu(carpan)) {
          return { ileti: `${d} düğümünün kök başına adedi (${carpan}) 1-${DAL_CARPANI_AZAMI} arası tam sayı olmalı.`, alan: 'isEmirleri' };
        }
        adetCarpani = carpan;
      }
      if (dal !== null && dal.length > EMIR_DAL_AZAMI) return { ileti: `${d} düğümünün dal adı ${EMIR_DAL_AZAMI} karakteri aşıyor.`, alan: 'isEmirleri' };
      girdiler.push({
        ...a, sira, opNo: no(a.opNo), dal, adetCarpani, onculler,
        bagimlilik: ilk === undefined ? 'bagimsiz' : ilk.tur, devirAdedi: ilk === undefined ? null : ilk.devirAdedi,
        ...(a.bilesenler === undefined ? {} : { bilesenler: a.bilesenler.filter((b) => !tuketilen.has(b.malzemeNo)) }),
        dugum,
      });
    }
  }
  return { girdiler };
}

// 4309 D2: seviyede patlatmada katmanı seviyeden derin her düğüm kesilendir (patlatmada yalnız rotalı parça düğüm olur; rotasız bileşen
// zaten açılmaz). Her katman ağaç sırasıyla döner; enUst, tüketeni emirde kalan (katmanı seviye + 1) düğümdür.
export interface KesilenDugum {
  dugum: string; katman: number; malzemeId: number; revizyonId: number; birimCarpani: number; tuketenDugum: string; tuketenOpNo: number; enUst: boolean;
}
export function kesilenDugumler(satirlar: readonly PatlamisSatir[], seviye: number): KesilenDugum[] {
  const sonuc = new Map<string, KesilenDugum>();
  for (const x of satirlar) {
    if (x.katman <= seviye || x.tuketenDugum === null || x.tuketenOpNo === null || sonuc.has(x.dugum)) continue;
    sonuc.set(x.dugum, {
      dugum: x.dugum, katman: x.katman, malzemeId: x.malzemeId, revizyonId: x.revizyonId, birimCarpani: x.birimCarpani,
      tuketenDugum: x.tuketenDugum, tuketenOpNo: x.tuketenOpNo, enUst: x.katman === seviye + 1,
    });
  }
  return [...sonuc.values()].sort((a, b) => dugumSirasi(a.dugum, b.dugum));
}
const dugumSirasi = (a: string, b: string): number => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
};

// 5666: ağacın bütün bileşenleri ve kök 1 adet için tüketen adımın onlardan istediği miktar. Hesap emrin malzeme ihtiyacıyla aynıdır: adımın fire
// çarpanı kendi düğümünün içindeki çarpanla düğümü tüketen adımınkinin çarpımıdır (düğümün her son adımı tüketen adımın öncülüdür). Oran hangi
// parçanın üretileceğinden bağımsızdır; seçim yalnız düğümü ve altını emre alır ya da almaz. Satırlar altlar önce sıralıdır, çarpan üstten iner.
export interface OranAdimi {
  sira: number; opNo: number; firePayiYuzde: number; bagimlilik: Bagimlilik; onculler: readonly { opNo: number }[] | null;
  bilesenler: readonly { malzemeId: number; miktar: number; fireYuzde: number }[];
}
export interface AltParcaOrani { dugum: string; katman: number; altDugum: string | null; malzemeId: number; oran: number }
export function altParcaOranlari(satirlar: readonly PatlamisSatir[], adimlar: ReadonlyMap<string, readonly OranAdimi[]>): AltParcaOrani[] {
  const bas = [...new Map(satirlar.map((x) => [x.dugum, x])).values()].sort((a, b) => a.katman - b.katman);
  const carpan = new Map<string, number>();
  const sonuc: AltParcaOrani[] = [];
  for (const d of bas) {
    const kendi = [...(adimlar.get(d.dugum) ?? [])].sort((a, b) => a.sira - b.sira);
    const ust = d.tuketenDugum === null ? 1 : carpan.get(`${d.tuketenDugum}|${String(d.tuketenOpNo)}`) ?? 1;
    const icinde = emirFireCarpanlari(kendi.map((a) => ({ ...a, onculler: a.onculler ?? (a.bagimlilik === 'bagimsiz' ? [] : null) })));
    const altlar = bas.filter((c) => c.tuketenDugum === d.dugum);
    for (const a of kendi) {
      const c = ust * (icinde.get(a.opNo) ?? 1);
      carpan.set(`${d.dugum}|${String(a.opNo)}`, c);
      const acik = altlar.filter((x) => x.tuketenOpNo === a.opNo);
      for (const b of a.bilesenler) {
        const i = acik.findIndex((x) => x.malzemeId === b.malzemeId);
        const alt = i < 0 ? null : acik.splice(i, 1)[0]!.dugum;
        sonuc.push({ dugum: d.dugum, katman: d.katman, altDugum: alt, malzemeId: b.malzemeId, oran: d.birimCarpani * c * b.miktar * (1 + b.fireYuzde / 100) });
      }
    }
  }
  return sonuc;
}
export const dalCarpaniUygunMu = (carpan: number): boolean => Number.isInteger(carpan) && carpan >= 1 && carpan <= DAL_CARPANI_AZAMI;

// 4309 D2: ayrı emir yalnız seviyeyle çok katmanlı emirde, seviyenin altında kesilen (rotalı) düğüme açılır; stoktan karşılanan düğümün
// altındaki parçaya açılmaz (beslenecek emir yok).
export const AYRI_EMIR_SEVIYESIZ = 'Ayrı emir yalnız çok katmanlı emirde, patlatma seviyesi seçilince açılır.';
export const SEVIYE_COK_KATMANSIZ = 'Patlatma seviyesi yalnız çok katmanlı emirde seçilir.';
export function ayriEmirDogrula(g: {
  cokKatmanli: boolean; seviye: number | null; ayriEmirDugumleri: readonly string[]; stoktan: readonly string[]; satirlar: readonly PatlamisSatir[] | null;
}): { ileti: string; alan: string } | null {
  if (g.seviye !== null && !g.cokKatmanli) return { ileti: SEVIYE_COK_KATMANSIZ, alan: 'seviye' };
  if (g.ayriEmirDugumleri.length === 0) return null;
  if (!g.cokKatmanli || g.seviye === null || g.satirlar === null) return { ileti: AYRI_EMIR_SEVIYESIZ, alan: 'ayriEmirDugumleri' };
  const kesilen = new Set(kesilenDugumler(g.satirlar, g.seviye).map((x) => x.dugum));
  const dugumler = new Set(g.satirlar.map((x) => x.dugum));
  for (const d of g.ayriEmirDugumleri) {
    if (!dugumler.has(d)) return { ileti: `${d}: bu parçanın rotası yok ya da patlatmada değil; ayrı emir açılmaz.`, alan: 'ayriEmirDugumleri' };
    if (!kesilen.has(d)) return { ileti: `${d}: bu parça seçilen seviyenin altında değil.`, alan: 'ayriEmirDugumleri' };
    if (g.stoktan.some((x) => d === x || d.startsWith(`${x}.`))) return { ileti: `${d}: stoktan karşılanan parçanın içinde; ayrı emir açılmaz.`, alan: 'ayriEmirDugumleri' };
  }
  return null;
}

// Zincir kuralı (Akış 4e): seçilen düğümün beslediği, ondan yukarıdaki en yakın seçili düğümdür; seçili ata yoksa ana emir (null).
export function besledigiDugum(dugum: string, secilen: readonly string[]): string | null {
  let ata: string | null = null;
  for (const x of secilen) if (dugum.startsWith(`${x}.`) && (ata === null || x.length > ata.length)) ata = x;
  return ata;
}

// Alt emrin adedi: kök başına birim çarpanı x ana emir adedi; tam sayı değilse emir açılmaz (dal çarpanı kuralıyla aynı).
export function altEmirAdedi(birimCarpani: number, anaAdet: number): number | null {
  const adet = Math.round(birimCarpani * anaAdet * 10_000) / 10_000;
  return Number.isInteger(adet) && adet >= 1 ? adet : null;
}

// Excel ile rota adımları (2627): satırın adıma işlenmesi. Saf; servis okunan taslak adımına uygular, sonra kaydet komutu bütün denetimleri yapar.
export const ONAYDAKI_ROTA = 'Ürünün rotası onay bekliyor; Excel yalnız taslağa yazar. Önce onaydan geri gönderin ya da onaylayın.';
export const ROTA_DEGISTI = 'Rota bu arada değişti; Excel penceresini kapatıp dosyayı yeniden yükleyin.';
export const AYRILMIS_SURE = 'Bu adımın birim süresi işlem ve değişim olarak ayrılmış; sayfada değiştirin.';
export const FASON_KAYNAGI = 'Fason adıma Excel\'de makine ya da istasyon yazılamaz; kaynağı sayfada değiştirin.';
export const YENI_ADIM_EKSIK = 'Yeni adımda operasyon tipi ve adım adı zorunlu.';

export interface ExcelAdimSatiri {
  operasyonTipiId?: number | undefined;
  ad?: string | undefined;
  kaynak?: { tur: 'istasyon' | 'makine'; id: number } | undefined;
  ayarSuresiDk?: number | undefined;
  birimSureDk?: number | undefined;
}
type Sure = number | string | null;
export interface ExcelAdimHedefi {
  operasyonTipiId: number;
  ad: string;
  kaynak: { tur: string; id: number | null } | null;
  ayarSuresiDk: Sure;
  birimSureDk: Sure;
  islemSuresiDk: Sure;
  degisimSuresiDk: Sure;
}

// Yeni adımın Excel'de gelmeyen alanları YENI_ADIM_VARSAYILANI'ndan; null: tip ya da ad eksik.
export function excelYeniAdimi(x: ExcelAdimSatiri): (typeof YENI_ADIM_VARSAYILANI & {
  opNo: null; operasyonTipiId: number; ad: string; kaynak: { tur: 'istasyon' | 'makine'; id: number } | null; ayarSuresiDk: number | null; birimSureDk: number | null;
  adaylar: never[]; bilesenler: never[]; yanUrunler: never[]; birlesen: never[];
}) | null {
  if (x.operasyonTipiId === undefined || x.ad === undefined) return null;
  return {
    ...YENI_ADIM_VARSAYILANI, opNo: null, operasyonTipiId: x.operasyonTipiId, ad: x.ad, kaynak: x.kaynak ?? null,
    ayarSuresiDk: x.ayarSuresiDk ?? null, birimSureDk: x.birimSureDk ?? null, adaylar: [], bilesenler: [], yanUrunler: [], birlesen: [],
  };
}

// Gelen alanlar adıma yazılır (gelmeyen değişmez). Dönüş: ret iletisi ya da hazırlık toplamının değişip değişmediği (değiştiyse
// hazırlık bölümü kaydette yeniden kurulur, 1310 a).
export function excelAdimiUygula(hedef: ExcelAdimHedefi, x: ExcelAdimSatiri): { hata: string } | { hazirlikDegisti: boolean } {
  if (x.birimSureDk !== undefined && (hedef.islemSuresiDk !== null || hedef.degisimSuresiDk !== null)) return { hata: AYRILMIS_SURE };
  // 2703 b (kullanıcı kararı): fason adım (firmalı ya da firmasız) Excel'le iç adıma çevrilmez; satır reddedilir.
  if (x.kaynak !== undefined && hedef.kaynak?.tur === 'fason') return { hata: FASON_KAYNAGI };
  if (x.operasyonTipiId !== undefined) hedef.operasyonTipiId = x.operasyonTipiId;
  if (x.ad !== undefined) hedef.ad = x.ad;
  if (x.kaynak !== undefined) hedef.kaynak = x.kaynak;
  if (x.birimSureDk !== undefined) hedef.birimSureDk = x.birimSureDk;
  if (x.ayarSuresiDk === undefined) return { hazirlikDegisti: false };
  hedef.ayarSuresiDk = x.ayarSuresiDk;
  return { hazirlikDegisti: true };
}

// Önizlemenin dayandığı revizyon yazım anındakiyle aynı mı (Veri koşulu). simdiki: açık taslak, yoksa yürürlükteki; null: ürünün revizyonu yok.
export function excelDayanagiTutar(
  dayanak: { revizyonId: number; surum: number } | null,
  simdiki: { id: number; surum: number } | null,
): boolean {
  if (dayanak === null || simdiki === null) return dayanak === simdiki;
  return dayanak.revizyonId === simdiki.id && dayanak.surum === simdiki.surum;
}

// Hazırlık matrisinin aparat ve ölçü aleti maddeleri (2893-4 a): iş emrinin listesi boşsa madde gerekmez; listedeki her öğe hazırsa tamam,
// biri hazır değilse eksik ('yok'). Hazır olmayı çağıran söyler (aparat stokta, ölçü aleti türünde geçerli alet).
export interface EkipmanHazirligi { durum: 'yok' | 'tamam'; secildi: boolean }
export function ekipmanHazirliklari(
  isEmriIdleri: readonly number[], gerekli: readonly { isEmriId: number; kimlik: number }[], hazir: (kimlik: number) => boolean,
): Map<number, EkipmanHazirligi> {
  return new Map([...new Set(isEmriIdleri)].map((i) => {
    const liste = gerekli.filter((g) => g.isEmriId === i);
    return [i, liste.length === 0 ? { durum: 'yok', secildi: false } : { durum: liste.every((g) => hazir(g.kimlik)) ? 'tamam' : 'yok', secildi: true }];
  }));
}

// Talimatın 3B sahnesi (3209 a). RT-90: adım sırası talimat sürümünün adımlarından biridir ve sahnede bir kez geçer.
// RT-91: parça (model okumasındaki ağ sırası) adım içinde tekrarlanmaz ve bütün sahnede tek adımda girer (parça bir kez takılır).
export function sahneHatasi(
  adimlar: readonly { sira: number; hareket: { parcalar: readonly number[]; kaymalar?: readonly { parca: number }[] | undefined } }[], adimSayisi: number,
): string | null {
  const siralar = new Set<number>();
  for (const a of adimlar) {
    if (a.sira > adimSayisi) return `Talimatın ${String(adimSayisi)} adımı var; ${String(a.sira)}. adıma sahne yazılamaz.`;
    if (siralar.has(a.sira)) return `${String(a.sira)}. adım sahnede iki kez var.`;
    siralar.add(a.sira);
  }
  const giren = new Map<number, number>();
  for (const a of adimlar) {
    if (new Set(a.hareket.parcalar).size !== a.hareket.parcalar.length) return `${String(a.sira)}. adımda aynı parça iki kez var.`;
    // 3846: kayma yalnız adımda giren parçaya yazılır ve parça başına tektir; başka parçanın kayması terminalde sessizce yok sayılırdı.
    const kaymalar = a.hareket.kaymalar ?? [];
    if (new Set(kaymalar.map((k) => k.parca)).size !== kaymalar.length) return `${String(a.sira)}. adımda bir parçanın kayması iki kez var.`;
    const disari = kaymalar.find((k) => !a.hareket.parcalar.includes(k.parca));
    if (disari !== undefined) return `${String(disari.parca + 1)}. parça ${String(a.sira)}. adımda girmiyor; kayması yazılamaz.`;
    for (const p of a.hareket.parcalar) {
      const onceki = giren.get(p);
      if (onceki !== undefined) return `${String(p + 1)}. parça hem ${String(onceki)}. hem ${String(a.sira)}. adımda giriyor; parça tek adımda takılır.`;
      giren.set(p, a.sira);
    }
  }
  return null;
}

// 3846 1b: taslak talimat düzenleyicisinden sahnesiz kaydedilince sahne korunur; adım azaldıysa artık olmayan adımların hareketi düşer.
// Hiç adım kalmazsa sahne yoktur (null).
export function taslakSahnesiKirp<T extends { adimlar: readonly { sira: number }[] }>(sahne: T, adimSayisi: number): T | null {
  const adimlar = sahne.adimlar.filter((a) => a.sira <= adimSayisi);
  return adimlar.length === 0 ? null : { ...sahne, adimlar };
}

// 3296 (Risk N2): tek emir açılışında revizyonun rotası emrin türünün rotası olmalı; rota formda elle seçildiyse türden bağımsızdır.
export const turunRotasiDegilIletisi = (turAdi: string, turRotasi: string): string =>
  `${turAdi} emri ${turRotasi} rotasıyla açılır; başka rotayla açmak için formda Rota alanından seçin.`;
export function turRotasiIhlali(g: { revizyonRotaId: number; turRotasi: { rotaId: number; ad: string } | null; elle: boolean; turAdi: string }): string | null {
  if (g.elle || g.turRotasi === null || g.turRotasi.rotaId === g.revizyonRotaId) return null;
  return turunRotasiDegilIletisi(g.turAdi, g.turRotasi.ad);
}

// Emir türünün rotası (3411 a): türe bağlı rotanın yürürlükte revizyonu varsa o; yoksa Standart (Seri). Standart yoksa türe bağlı rota
// (yürürlükte revizyonu yoksa emir rota bekler). seriyeDustu: tür Seri değilken Standart seçildi; turunRotasi o zaman yürürlükte olmayan
// türe bağlı rotanın adıdır (türün rotası yoksa null).
export interface TurunRotasi { rotaId: number; ad: string; standart: boolean; revizyonId: number | null; seriyeDustu: boolean; turunRotasi: string | null }
export interface TurunRotasiAdayi { rotaId: number; ad: string; standart: boolean; revizyonId: number | null; turun: boolean }
export function turunRotasiSec(adaylar: readonly TurunRotasiAdayi[], emirTuru: string | null): TurunRotasi | null {
  const turun = adaylar.find((a) => a.turun && !a.standart) ?? null;
  const standart = adaylar.find((a) => a.standart) ?? null;
  const sec = turun !== null && (turun.revizyonId !== null || standart === null) ? turun : standart;
  if (sec === null) return null;
  const seriyeDustu = sec.standart && emirTuru !== null && emirTuru !== 'seri';
  return { rotaId: sec.rotaId, ad: sec.ad, standart: sec.standart, revizyonId: sec.revizyonId, seriyeDustu, turunRotasi: seriyeDustu ? turun?.ad ?? null : null };
}

/* ---------------- ön rotadan taslak (3958-6 b) ---------------- */

// Ön rota Proses'indir; rota yalnız adımları alır ve kaynağı (ön rota, sürüm) yazar. Ön rotanın aparat, takım ve ölçüm aleti
// durumları taşınmaz: rota ekipmanı kart ister. OP numarasını rota verir; sıra ön rotanın OP numarasıdır.
export const ON_ROTA_AZAMI_AD = 80;
export const ON_ROTA_AZAMI_ADAY = 10;
export interface OnRotaAdimGirdisi {
  opNo: number;
  operasyonTipiId: number | null;
  tanim: string | null;
  istasyonId: number | null;
  makineIdleri: readonly number[];
  ayarDk: number | null;
  birimDk: number | null;
  dis: { islem: string; tur: string } | null;
}
export interface OnRotaBilesenGirdisi { malzemeId: number; miktar: number }
export interface OnRotaTipi { ad: string; aktif: boolean; kod: string; grup: string | null }
export interface OnRotaAdimi {
  // Ön rotadaki OP numarası; rota kendi numarasını verir, eşleme aktarım cevabında döner.
  onRotaOpNo: number;
  operasyonTipiId: number;
  ad: string;
  kaynak: { tur: 'istasyon'; id: number } | { tur: 'fason'; id: null } | null;
  ayarDk: number | null;
  islemDk: number | null;
  makineIdleri: number[];
  // 4298: ön rotada dış türü GKK ya da kaynağında muayene olan operasyon; rotada kaynaksız, süresiz dış kontrol adımı olur.
  kontrolDisi: boolean;
}
export interface OnRotaHatasi { alan: string; ileti: string }

export function onRotaAdimlariniKur(
  adimlar: readonly OnRotaAdimGirdisi[], bilesenler: readonly OnRotaBilesenGirdisi[], urunId: number, tipler: ReadonlyMap<number, OnRotaTipi>,
): { adimlar: OnRotaAdimi[]; hatalar: OnRotaHatasi[] } {
  const hatalar: OnRotaHatasi[] = [];
  if (adimlar.length === 0) hatalar.push({ alan: 'adimlar', ileti: 'Ön rotada operasyon yok.' });
  const sirali = adimlar.map((a, i) => ({ a, i })).sort((x, y) => x.a.opNo - y.a.opNo);
  const sonuc: OnRotaAdimi[] = [];
  for (const { a, i } of sirali) {
    const yer = `adimlar.${String(i)}`;
    const op = `OP ${String(a.opNo)}`;
    const tip = a.operasyonTipiId === null ? undefined : tipler.get(a.operasyonTipiId);
    if (a.operasyonTipiId === null) hatalar.push({ alan: `${yer}.operasyonTipiId`, ileti: `${op}: operasyon tipi seçilmemiş.` });
    else if (tip === undefined) hatalar.push({ alan: `${yer}.operasyonTipiId`, ileti: `${op}: operasyon tipi bulunamadı.` });
    else if (!tip.aktif) hatalar.push({ alan: `${yer}.operasyonTipiId`, ileti: `${op}: operasyon tipi kullanımdan kaldırılmış.` });
    const ad = (a.tanim ?? a.dis?.islem ?? tip?.ad ?? '').trim();
    if (ad.length > ON_ROTA_AZAMI_AD) hatalar.push({ alan: `${yer}.tanim`, ileti: `${op}: ad rotada en çok ${String(ON_ROTA_AZAMI_AD)} karakter olabilir.` });
    const makineler = [...new Set(a.makineIdleri)];
    if (a.dis !== null && makineler.length > 0) hatalar.push({ alan: `${yer}.makineIdleri`, ileti: `${op}: dış operasyonun makinesi olmaz.` });
    if (makineler.length > ON_ROTA_AZAMI_ADAY) hatalar.push({ alan: `${yer}.makineIdleri`, ileti: `${op}: en çok ${String(ON_ROTA_AZAMI_ADAY)} makine seçilebilir.` });
    const kontrolDisi = a.dis !== null && (ON_ROTA_KONTROL_DIS_TURLERI as readonly string[]).includes(a.dis.tur);
    if (kontrolDisi && tip !== undefined && !kontrolTipiMi(tip)) hatalar.push({ alan: `${yer}.operasyonTipiId`, ileti: `${op}: ${KONTROL_DISI_TIPI_ILETISI}` });
    if (a.operasyonTipiId === null || tip === undefined || ad === '') continue;
    sonuc.push({
      onRotaOpNo: a.opNo,
      operasyonTipiId: a.operasyonTipiId,
      ad,
      kaynak: kontrolDisi ? null : a.dis !== null ? { tur: 'fason', id: null } : a.istasyonId === null ? null : { tur: 'istasyon', id: a.istasyonId },
      // Dış kontrol adımının süresi yoktur (ön rotada girilmiş olsa da rotaya geçmez); beklemesi rotada gün olarak girilir.
      ayarDk: kontrolDisi ? null : a.ayarDk,
      islemDk: kontrolDisi ? null : a.birimDk,
      makineIdleri: a.dis !== null ? [] : makineler,
      kontrolDisi,
    });
  }
  const gorulen = new Set<number>();
  for (const [i, b] of bilesenler.entries()) {
    if (b.malzemeId === urunId) hatalar.push({ alan: `bilesenler.${String(i)}.malzemeId`, ileti: 'Ürün kendi reçetesinde bileşen olamaz.' });
    else if (gorulen.has(b.malzemeId)) hatalar.push({ alan: `bilesenler.${String(i)}.malzemeId`, ileti: 'Aynı bileşen iki kez verildi.' });
    if (!(b.miktar > 0)) hatalar.push({ alan: `bilesenler.${String(i)}.miktar`, ileti: 'Bileşen miktarı sıfırdan büyük olmalı.' });
    gorulen.add(b.malzemeId);
  }
  return { adimlar: sonuc, hatalar };
}

/* ---------------- yürürlükteki rotadan ön rota (4405, CAPP K1) ---------------- */

// Benzer parçadan ön rota: yürürlükteki rotanın adımları ön rota operasyon girdisine geri çevrilir (onRotaAdimlariniKur'un tersi).
// Süre alınmaz (1195 c): yalnız son ölçümlerin ortancası gösterim için döner. Pasif makine düşer ve sayılır; pasif istasyon boş kalır.
// Kişi kaynaklı adımın istasyonu ve makinesi yoktur.
export const ON_ROTA_TERS_OLCUM_SAYISI = 5;
export interface TersAdimGirdisi {
  id: number; opNo: number; sira: number; operasyonTipiId: number; ad: string; operasyonId: number;
  kaynak: { tur: 'makine' | 'kisi' | 'istasyon' | 'fason'; id: number | null } | null; kontrolDisi: boolean;
}
export interface OnRotaTersAdimi {
  opNo: number; operasyonTipiId: number; ad: string; fason: boolean; kontrolDisi: boolean; kisiKaynakli: boolean;
  istasyonId: number | null; makineIdleri: number[]; dusenMakine: number;
  olcumOrtancaDk: number | null; olcumAdedi: number;
  // Süre önerisi (4407): hazırlık ölçümlerinin ortancası, ön rotada ayar önerisinin girdisi; aynı pencere.
  hazirlikOrtancaDk: number | null; hazirlikAdedi: number;
}
export function onRotaTersEsle(
  // adayMakineleri: adım kimliği -> aday makineler; olcumler: operasyon kimliği -> işlem ölçümleri (eskiden yeniye).
  adimlar: readonly TersAdimGirdisi[], adayMakineleri: ReadonlyMap<number, readonly number[]>,
  makineler: ReadonlyMap<number, { istasyonId: number | null; aktif: boolean }>, aktifIstasyonlar: ReadonlySet<number>,
  olcumler: ReadonlyMap<number, readonly number[]>, hazirliklar: ReadonlyMap<number, readonly number[]> = new Map(),
): { adimlar: OnRotaTersAdimi[]; olcumToplamDk: number | null } {
  const sonuc = [...adimlar].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo).map((a): OnRotaTersAdimi => {
    const k = a.kaynak;
    const fason = k?.tur === 'fason';
    const kisi = k?.tur === 'kisi';
    const adayIdleri = [...new Set([...(k?.tur === 'makine' && k.id !== null ? [k.id] : []), ...(adayMakineleri.get(a.id) ?? [])])];
    const tezgahli = !fason && !kisi && !a.kontrolDisi;
    const aktifMakine = tezgahli ? adayIdleri.filter((id) => makineler.get(id)?.aktif === true) : [];
    const istasyon = k?.tur === 'istasyon' ? k.id : k?.tur === 'makine' && k.id !== null ? makineler.get(k.id)?.istasyonId ?? null : null;
    const o = olcumOzeti((olcumler.get(a.operasyonId) ?? []).slice(-ON_ROTA_TERS_OLCUM_SAYISI));
    const h = olcumOzeti((hazirliklar.get(a.operasyonId) ?? []).slice(-ON_ROTA_TERS_OLCUM_SAYISI));
    return {
      opNo: a.opNo, operasyonTipiId: a.operasyonTipiId, ad: a.ad, fason, kontrolDisi: a.kontrolDisi, kisiKaynakli: kisi,
      istasyonId: tezgahli && istasyon !== null && aktifIstasyonlar.has(istasyon) ? istasyon : null,
      makineIdleri: aktifMakine, dusenMakine: tezgahli ? adayIdleri.length - aktifMakine.length : 0,
      olcumOrtancaDk: o === null ? null : Math.round(o.ortanca * 10000) / 10000, olcumAdedi: o?.n ?? 0,
      hazirlikOrtancaDk: h === null ? null : Math.round(h.ortanca * 10000) / 10000, hazirlikAdedi: h?.n ?? 0,
    };
  });
  const olculen = sonuc.flatMap((a) => (a.olcumOrtancaDk === null ? [] : [a.olcumOrtancaDk]));
  return { adimlar: sonuc, olcumToplamDk: olculen.length === 0 ? null : Math.round(olculen.reduce((t, x) => t + x, 0) * 10000) / 10000 };
}

/* ---------------- şablon adımının değerleri (5089) ---------------- */

const DEGERSIZ: SablonAdimDegeri = {
  istasyonId: null, makineId: null, fason: false, fasonFirmaId: null, terminGun: null, hazirlikDk: null, ayarDk: null, islemSuresiDk: null,
  degisimSuresiDk: null, beklemeDk: null, bagimlilik: null, devirAdedi: null, firePayiYuzde: null, cevrimdeParca: null,
};
// Çevrim işlem ve değişimin toplamıdır (RT-70); saklanan dört basamakta toplanır.
export const cevrimSuresi = (islem: number, degisim: number | null): number => (Math.round(islem * 10_000) + Math.round((degisim ?? 0) * 10_000)) / 10_000;
export const sablonDegeriBosMu = (d: SablonAdimDegeri): boolean => (Object.keys(DEGERSIZ) as (keyof SablonAdimDegeri)[]).every((k) => d[k] === DEGERSIZ[k]);

// Veritabanı kısıtlarının okunur iletisi; null: değerler tutarlı.
export function sablonDegeriCeliskisi(d: SablonAdimDegeri): string | null {
  if (d.fason) {
    if ([d.istasyonId, d.makineId, d.hazirlikDk, d.ayarDk, d.islemSuresiDk, d.degisimSuresiDk, d.cevrimdeParca].some((x) => x !== null)) {
      return 'Fason adımda istasyon, makine ve süre yazılmaz; yalnız firma ve termin yazılır.';
    }
  } else if (d.fasonFirmaId !== null || d.terminGun !== null) return 'Firma ve termin yalnız fason adımda yazılır.';
  if (d.degisimSuresiDk !== null && d.islemSuresiDk === null) return 'Değişim süresi yazılınca işlem süresi de yazılır.';
  if ((d.bagimlilik === 'akisli') !== (d.devirAdedi !== null)) return 'Devir adedi yalnız örtülü adımda ve o adımda zorunludur.';
  return null;
}

export const SABLON_ESKI_SAYFA = 'Şablonun adımlarında istasyon ve süre kayıtlı; bu sayfa onları taşımıyor. Sayfayı yenileyin.';

// Kayıtlı değer adımın sırasıyla değil, okunan sürümdeki sırasıyla eşleşir: yer değiştiren ve araya giren adım değerleri kaydırmaz.
// Değeri göndermeyen adım kayıtlıyı korur, null siler. Sırayı hiç göndermeyen (alanı bilmeyen) sayfa kayıtlı değeri silemez.
export function sablonDegerleriniEsle(
  adimlar: readonly { operasyonTipiId: number; oncekiSira?: number | null | undefined; deger?: SablonAdimDegeri | null | undefined }[],
  kayitli: readonly { sira: number; operasyonTipiId: number; deger: SablonAdimDegeri | null }[],
): { hata: { alan: string | null; ileti: string } } | { degerler: (SablonAdimDegeri | null)[] } {
  if (kayitli.some((k) => k.deger !== null) && adimlar.some((a) => a.oncekiSira === undefined)) return { hata: { alan: null, ileti: SABLON_ESKI_SAYFA } };
  const sirasi = new Map(kayitli.map((k) => [k.sira, k]));
  const kullanilan = new Set<number>();
  const degerler: (SablonAdimDegeri | null)[] = [];
  for (const [i, a] of adimlar.entries()) {
    const n = a.oncekiSira ?? null;
    const eski = n === null ? undefined : sirasi.get(n);
    if (n !== null) {
      if (!eski || kullanilan.has(n) || eski.operasyonTipiId !== a.operasyonTipiId) return { hata: { alan: `adimlar.${i}.oncekiSira`, ileti: 'Adım okunan şablondakiyle eşleşmiyor. Sayfayı yenileyin.' } };
      kullanilan.add(n);
    }
    const d = a.deger === undefined ? eski?.deger ?? null : a.deger;
    const celiski = d === null ? null : sablonDegeriCeliskisi(d);
    if (celiski !== null) return { hata: { alan: `adimlar.${i}.deger`, ileti: celiski } };
    degerler.push(d === null || sablonDegeriBosMu(d) ? null : d);
  }
  return { degerler };
}
