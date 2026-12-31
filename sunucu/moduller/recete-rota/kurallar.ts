import type { IsMerkezi, Istasyon, Makine, MakineDurumuDegeri, OperasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { OPERASYON_GRUP_ADLARI } from '#paylasilan/sozlesme/istasyonlar.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type { KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import type {
  DurumEmirleri, DurumMalzemesi, DurumRotaAdimi as DurumRotaAdimiCikti, DurumRotaRevizyonu, DurumMaliyeti, ReceteRotaDurumCevabi,
} from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { adimMiktarlari, girdiOlabilirMi } from '../rota/disari.ts';
import type { DurumRotaAdimi, DurumRotaRevizyonu as DurumRotaRevizyonuGirdisi } from '../rota/disari.ts';
import type { Hareket } from '#paylasilan/sozlesme/stok.ts';
import type { Vardiya } from '#paylasilan/sozlesme/vardiya.ts';

// Reçete ve Rota kayıt deposunun saf kuralları.

// Yazma yalnız kayıt istemcinin bildiği sürümdeyse olur; null "kayıt hiç yok" demektir. Ortak kayıtta başkasının yazdığının
// üstüne yazılmaz.
export function surumUyarMi(mevcut: number | null, beklenen: number | null): boolean {
  return mevcut === beklenen;
}

// Metin biçimli değer dizedir; json biçiminde her JSON değeri geçer.
export function degerBicimeUyarMi(bicim: 'json' | 'metin', deger: unknown): boolean {
  return bicim === 'json' || typeof deger === 'string';
}

// Elle sıra, dondurma ve elle makine ataması canlı planındır (plan tabloları; plan-ekran-verisi-yeri.md 5.2): ana kayıt yazılırken ekranın
// gönderdiği `qorder`, `frozen`, `frozenAt` ve atamanın makinesi (`assign[iş].resId`) yazılmaz, kayıttaki eski hâl olduğu gibi kalır
// (silinmez). Eski kayıtta yoksa yeni kayıtta da olmaz. Atamanın kişisi (`personId`) kayıtta kalır, gönderilen yazılır.
const PLAN_ALANLARI = ['qorder', 'frozen', 'frozenAt'] as const;
export function planAlanlariniKoru(yeni: unknown, eski: unknown): unknown {
  const y = nesne(yeni);
  if (y === null) return yeni;
  const e = nesne(eski);
  const sonuc: Record<string, unknown> = { ...y };
  for (const k of PLAN_ALANLARI) {
    if (e !== null && Object.prototype.hasOwnProperty.call(e, k)) sonuc[k] = e[k];
    else delete sonuc[k];
  }
  const yeniAtama = nesne(y['assign']), eskiAtama = nesne(e?.['assign']);
  if (yeniAtama !== null || eskiAtama !== null) {
    const atama: Record<string, unknown> = {};
    for (const is of new Set([...Object.keys(yeniAtama ?? {}), ...Object.keys(eskiAtama ?? {})])) {
      const { resId: _gonderilen, ...geri } = nesne(yeniAtama?.[is]) ?? {};
      const eskiMakine = nesne(eskiAtama?.[is])?.['resId'];
      const satir = eskiMakine === undefined ? geri : { ...geri, resId: eskiMakine };
      if (Object.keys(satir).length > 0) atama[is] = satir;
    }
    sonuc['assign'] = atama;
  }
  return sonuc;
}

// Sahibinden okunan ve ekranın açılışta olduğu gibi değiştirdiği dilimler ana kayda yazılmaz; kayıttaki kopya bayatlar (309 b): iş merkezi,
// istasyon, makine, kişi, emir listesi, takvimin vardiya ve tatilleri, plan ayarının plan modülündeki beş alanı. Öteki dilimler kopya değildir,
// olduğu gibi kalır: malzemede kartsız kalem ve kalemin yerel alanları, rotada ve revizyonda adımın çıktı kartı, çıkan ve giren statüsü
// (ekran yeniden açılışta bunları yalnız kayıttan okur), henüz rota modülüne gitmemiş yerel revizyon, plan ayarının yerel alanları.
// Reçete ve Rota'nın okuma uçlarının işlem listesi (uclar.ts OKUMA ile aynı; 4359 kart kullanımı örneği bu sayfayı açar).
export const RECETE_ROTA_OKUMA_ISLEMLERI = ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz'] as const;
export const BAGLI_DILIMLER = ['wcs', 'stations', 'machines', 'people', 'emirler'] as const;
export const BAGLI_ALANLAR = { cal: ['shifts', 'holidays'], settings: ['rule', 'dir', 'buffer', 'freezeDays', 'peopleLimit'] } as const;
export function bagliDilimleriAyikla(deger: unknown): unknown {
  const d = nesne(deger);
  if (d === null) return deger;
  const sonuc: Record<string, unknown> = { ...d };
  for (const k of BAGLI_DILIMLER) delete sonuc[k];
  for (const [dilim, alanlar] of Object.entries(BAGLI_ALANLAR)) {
    const ic = nesne(d[dilim]);
    if (ic === null) continue;
    const kalan: Record<string, unknown> = { ...ic };
    for (const a of alanlar) delete kalan[a];
    if (Object.keys(kalan).length === 0) delete sonuc[dilim];
    else sonuc[dilim] = kalan;
  }
  return sonuc;
}

// Birim maliyetin sahibi Finans'tır (2601 a); durumda maliyet dilimi yalnız finans.maliyet-oku taşıyana gelir. Ham kayıtta eski çerçeveden
// ya da örnek veriden kalmış malzeme, istasyon ve kişi maliyeti (prototipin items, stations, people dizilerinde cost) bu yetkisi olmayana
// ham kayıt okumasından da dönmemelidir (2783). Değer null'a iner, alan ve öteki alanlar kalır. Metin biçimi JSON olarak çözülürse aynı
// süzgeçten geçer; çözülemeyen metin prototipin durumu değildir, olduğu gibi döner. Kayıt değişmez: süzgeç yalnız cevaptadır.
export const MALIYETLI_DIZILER = ['items', 'stations', 'people'] as const;
function maliyetSil(deger: unknown): { deger: unknown; degisti: boolean } {
  const d = nesne(deger);
  if (d === null) return { deger, degisti: false };
  let degisti = false;
  const sonuc: Record<string, unknown> = { ...d };
  for (const dizi of MALIYETLI_DIZILER) {
    const liste = d[dizi];
    if (!Array.isArray(liste)) continue;
    sonuc[dizi] = liste.map((x: unknown) => {
      const s = nesne(x);
      if (s === null || s['cost'] === undefined || s['cost'] === null) return x;
      degisti = true;
      return { ...s, cost: null };
    });
  }
  return degisti ? { deger: sonuc, degisti } : { deger, degisti };
}
export function kayitMaliyetiniSuz<T extends { bicim: string; deger: unknown }>(k: T): T {
  if (k.bicim !== 'metin') {
    const s = maliyetSil(k.deger);
    return s.degisti ? { ...k, deger: s.deger } : k;
  }
  if (typeof k.deger !== 'string') return k;
  let cozulen: unknown;
  try { cozulen = JSON.parse(k.deger); } catch { return k; }
  const s = maliyetSil(cozulen);
  return s.degisti ? { ...k, deger: JSON.stringify(s.deger) } : k;
}

// Maliyet görmeyen kişinin yazmasında gelen cost yok sayılır (2783; 2601 a: birim maliyetin sahibi Finans, yazma yolu finans.maliyet-yaz): kayıtta
// aynı dizide aynı kimlikli kalemin dolu cost'u varsa o kalır (süzülmüş kaydın geri yazması maliyeti silmez, Veri N1), yoksa null olur.
// Kimliksiz ya da kayıtta olmayan kalemin gelen değeri null'a iner; cost alanı hiç gelmeyen ve kayıtta da olmayan kaleme alan eklenmez.
const cozulmus = (k: { bicim: string; deger: unknown }): unknown => {
  if (k.bicim !== 'metin') return k.deger;
  if (typeof k.deger !== 'string') return null;
  try { return JSON.parse(k.deger); } catch { return null; }
};
export function kayitMaliyetiniKoru<T extends { bicim: string; deger: unknown }>(yeni: T, eski: { bicim: string; deger: unknown } | null): T {
  const y = nesne(cozulmus(yeni));
  const e = eski === null ? null : nesne(cozulmus(eski));
  if (y === null) return yeni;
  let degisti = false;
  const sonuc: Record<string, unknown> = { ...y };
  for (const dizi of MALIYETLI_DIZILER) {
    const liste = y[dizi];
    const eskiListe = e?.[dizi];
    if (!Array.isArray(liste)) continue;
    const eskiMaliyet = new Map<unknown, unknown>();
    for (const x of Array.isArray(eskiListe) ? (eskiListe as unknown[]) : []) {
      const s = nesne(x);
      if (s !== null && s['id'] !== undefined && s['cost'] !== undefined && s['cost'] !== null) eskiMaliyet.set(s['id'], s['cost']);
    }
    sonuc[dizi] = liste.map((x: unknown) => {
      const s = nesne(x);
      if (s === null) return x;
      const gelen = s['cost'];
      const kalan = eskiMaliyet.has(s['id']) ? eskiMaliyet.get(s['id']) : gelen === undefined ? undefined : null;
      if (kalan === gelen) return x;
      degisti = true;
      return { ...s, cost: kalan };
    });
  }
  if (!degisti) return yeni;
  return { ...yeni, deger: yeni.bicim === 'metin' ? JSON.stringify(sonuc) : sonuc };
}

// PostgreSQL jsonb dizede U+0000 kabul etmez; bu değer sunucu hatası yerine doğrulama hatasıyla döner.
export function nulKarakteriVarMi(deger: unknown): boolean {
  return JSON.stringify(deger).includes('\\u0000');
}

// Değerin JSON metni UTF-8 bayt olarak bu sınırı aşamaz: köprü de 1 MB üstünü göndermez; uca doğrudan gelen büyük değer
// tabloyu şişirmesin (sızma testi B3).
export const DEGER_AZAMI_BAYT = 1_000_000;
export function degerCokBuyukMu(deger: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(deger)).length > DEGER_AZAMI_BAYT;
}

// ----- Bağlı durum çevirisi (kart #1104): sahibi modüllerin kayıtları prototipin `st` biçimine. Saf; veritabanı ve saat yok. -----

const KATALOG_TURU_PROTOTIP: Readonly<Record<KatalogMalzemeOzeti['tur'], DurumMalzemesi['type']>> = {
  hammadde: 'ham', yarimamul: 'yari', mamul: 'mamul', sarf: 'sarf', demirbas: 'demirbas', hizmet: 'hizmet',
  // Prototipte ticari mal türü yok; satın alınan kalem gibi görünür, reçetede girdi olmaması girdiOlabilir ile söylenir (kart #1218).
  ticari_mal: 'ham',
};

// numeric metin -> sayı; metin yoksa ya da sayı değilse null (sıfır uydurulmaz).
export function metindenSayi(metin: string | null | undefined): number | null {
  if (metin === null || metin === undefined || metin.trim() === '') return null;
  const sayi = Number(metin);
  return Number.isFinite(sayi) ? sayi : null;
}

export function malzemeCevir(
  ozet: KatalogMalzemeOzeti,
  stok: { serbest: string; kritikSeviye: string | null } | undefined,
  disarida?: string,
  parcaTipi?: string,
): DurumMalzemesi {
  return {
    id: String(ozet.id),
    kayitNo: ozet.id,
    code: ozet.kod,
    name: ozet.ad ?? ozet.kod,
    type: KATALOG_TURU_PROTOTIP[ozet.tur],
    unit: ozet.birim,
    cost: null,
    stock: metindenSayi(stok?.serbest),
    ...(disarida === undefined ? {} : { disarida: Number(disarida) }),
    min: metindenSayi(stok?.kritikSeviye),
    aktif: ozet.onayDurumu === 'aktif',
    kategori: ozet.kategori,
    kategoriAdi: ozet.kategoriAdi,
    ...(parcaTipi === undefined ? {} : { parcaTipi }),
    girdiOlabilir: girdiOlabilirMi(ozet.tur),
  };
}

export function operasyonCevir(t: OperasyonTipi): NonNullable<DurumCevabi['opdefs']>[number] {
  return {
    id: String(t.id),
    code: t.kod,
    abbr: t.kisaltma,
    name: t.ad,
    group: t.grup,
    groupName: OPERASYON_GRUP_ADLARI[t.grup],
    stationId: t.varsayilanIstasyonId === null ? null : String(t.varsayilanIstasyonId),
    setup: metindenSayi(t.varsayilanAyarDk),
    cycle: metindenSayi(t.varsayilanBirimDk),
    aktif: t.aktif,
    ...(t.kaynaktaMuayene === true ? { kaynaktaMuayene: true, belgeler: t.zorunluBelgeler ?? [] } : {}),
  };
}

export function isMerkeziCevir(m: IsMerkezi): NonNullable<DurumCevabi['wcs']>[number] {
  return { id: String(m.id), code: m.kod, name: m.ad, week: null, aktif: m.aktif };
}

// Plan ayarı satırı olmayan istasyon sahibinin kuralıyla verim %100, operatör 1 sayılır (istasyonlar/disari.ts planAyarlari).
export function istasyonCevir(
  i: Istasyon,
  ayar: { verimYuzde: string; operatorIhtiyaci: string } | undefined,
  aktifMakineSayisi: number,
): NonNullable<DurumCevabi['stations']>[number] {
  return {
    id: String(i.id),
    code: i.kod,
    name: i.ad,
    wcId: String(i.isMerkeziId),
    eff: ayar === undefined ? 100 : metindenSayi(ayar.verimYuzde),
    opPer: ayar === undefined ? 1 : metindenSayi(ayar.operatorIhtiyaci),
    count: aktifMakineSayisi,
    cost: null,
    aktif: i.aktif,
  };
}

const MAKINE_DURUMU_PROTOTIP = { calisir: 'aktif', bakim: 'bakim', ariza: 'ariza' } as const;

// Durum satırı olmayan makine çalışır sayılır (istasyonlar/disari.ts makineDurumlari).
export function makineCevir(m: Makine, durum: MakineDurumuDegeri | undefined): NonNullable<DurumCevabi['machines']>[number] {
  return {
    id: String(m.id),
    code: m.kod,
    name: m.ad,
    stationId: m.istasyonId === null ? null : String(m.istasyonId),
    status: MAKINE_DURUMU_PROTOTIP[durum ?? 'calisir'],
    aktif: m.aktif,
  };
}

// Kişinin istasyonu: ataması varsa en büyük yüzdeli atama, yoksa yetkin olduğu ilk aktif istasyon; iş merkezi o istasyonunkidir.
export function kisiCevir(
  kisi: { id: number; ad: string; sicilNo: string | null },
  istasyonId: number | undefined,
  istasyonIsMerkezi: ReadonlyMap<number, number>,
  yetkinlikler: readonly number[],
  makine: { makineler: readonly number[]; enCok: number | null } = { makineler: [], enCok: null },
): NonNullable<DurumCevabi['people']>[number] {
  const istasyon = istasyonId !== undefined && istasyonIsMerkezi.has(istasyonId) ? istasyonId : yetkinlikler.find((y) => istasyonIsMerkezi.has(y));
  const merkez = istasyon === undefined ? undefined : istasyonIsMerkezi.get(istasyon);
  return {
    id: String(kisi.id),
    name: kisi.ad,
    code: kisi.sicilNo,
    role: null,
    stationId: istasyon === undefined ? null : String(istasyon),
    stationAtama: istasyon !== undefined && istasyon === istasyonId,
    wcId: merkez === undefined ? null : String(merkez),
    shiftId: null,
    skills: yetkinlikler.map(String),
    cost: null,
    active: true,
    machines: makine.makineler.map(String),
    maxMachines: makine.enCok,
  };
}

export function vardiyaCevir(v: Vardiya): DurumCevabi['cal']['shifts'][number] {
  return {
    id: String(v.id),
    name: v.ad,
    start: v.baslangic,
    end: v.bitis,
    breaks: v.molalar.map((m) => ({ start: m.baslangic, end: m.bitis })),
    netDakika: v.netDakika,
  };
}

// ----- Emir dilimi (kart #1185): uretim-emirleri kayıtları prototipin `st.orders`, `opStatus` ve `opProg` biçimine. -----

// Sahibinin `EmirDilimiSatiri` biçimi (uretim-emirleri/disari.ts); kurallar başka modülü ithal etmediği için yapısal olarak tanımlıdır.
export interface EmirKaydi {
  id: number;
  emirNo: string;
  malzemeNo: number;
  adet: number;
  baslangic: string | null;
  teslim: string | null;
  oncelik: number;
  aciklama: string | null;
  kaynakRotaRevizyonId: number | null;
  // 3755: emrin parça revizyonu (gösterim kuralıyla); alanı bilmeyen test verisinde yok.
  parcaRevizyonKodu?: string | null | undefined;
  parcaCizimRevizyonId?: number | null | undefined;
  durum: 'taslak' | 'planli' | 'basladi' | 'bitti' | 'iptal';
  emirTuru: string;
  acilma: string;
  bitis: string | null;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  birlestigiEmirId: number | null;
  birlesmeOpNo: number | null;
  surum: number;
  // 3050 a: bekletilen emrin nedeninin adı (uretim-emirleri verir); yoksa null ya da yok.
  bekletme?: string | null;
  // 4282: partilere dağıtılmış ana emir (üst kayıt).
  ustKayit?: boolean | undefined;
  // 4498 D2: 4309 alt emrinin beslediği emir ve düğüm; alanı bilmeyen test verisinde yok. besleme servisin beslemeleriCevir sonucudur.
  besledigiEmirId?: number | null | undefined;
  besledigiDugum?: string | null | undefined;
  besleme?: DurumEmirleri['orders'][number]['besleme'];
  // Adım alanları rotasız emrin adımlarını göstermek içindir (uretim-emirleri B13).
  isEmirleri: readonly {
    sira: number; opNo: number; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; saglamAdet: number | null; canliAdet: number | null;
    // Çalışan adımın sağlam dışındaki sayımı; yoksa alan yok.
    canliDiger?: { hurda: number; kararBekliyor: number; red: number } | undefined;
    ad: string; operasyonTipiId: number; istasyonId: number | null; ayarSuresiDk: string | null; birimSureDk: string | null;
    // Emirdeki üretim yeri (UE-URY): kaynak fason ise adım dışarıda yapılır; termin yalnız fasonda dolu.
    kaynak?: { tur: string; id: number } | null; terminGun?: number | null;
    // B-2483-11: termini girilmemiş bitmemiş fason adımda Satın Alma'nın geçmiş teslim tahmini (takvim günü; veri yoksa null ya da yok).
    tahminGun?: number | null;
    // 3330 a: iş emrinin kimliği ve bitmemiş fason adımın açık siparişindeki firma tarihi (Satın Alma; sipariş no yalnız görme yetkisi olana).
    id?: number; fasonSiparis?: { tarih: string; siparisNo: string | null; firmaId?: number } | null;
    // Rotadan gelen adım 'rota'dır; kola konan rework, tamir ya da ek adım türünü taşır. Verilmezse rota adımı sayılır.
    tur?: 'rota' | 'rework' | 'tamir' | 'ek';
    // 1476-D: çok katmanlı emirde adımın düğümü (kök "0"), düğüm ürününün rotasındaki op numarası ve kök başına adedi; emir içindeki
    // öncüller (op_no). Tek katmanlı emirde düğüm yoktur.
    dugum?: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani?: string } | null;
    onculler?: readonly { opNo: number }[] | null;
    // 4362: dış kontrol adımı ve beklemesinin başlangıcından geçen gün (uretim-emirleri; başlamadıysa null). Plan motoru adımı fason gibi kurar.
    kontrolDisi?: true; disKontrolGecenGun?: number | null;
    // 5186: gönderilmiş, dönmemiş fasonun gidişi; gönderilmemişse alan yok.
    fasonGidis?: string;
    // 5701: çalışan fason adımda firmaya gitmiş adet; gitmemişse alan yok.
    fasonGiden?: number;
    // 4366 a: bitmiş adımın kalan beklemesi (saat); yoksa alan yok. beklemeDk: adımdan sonraki bekleme (numeric metni; boş = yok).
    beklemeKalanSaat?: number; beklemeDk?: string | null;
    // Kök rota adımının emrin kendi revizyonundaki yeri (1'den; rotadakiYerleriYaz). null: adım o revizyonda yok. Revizyonu okunmayan emirde yok.
    rotadakiYer?: number | null;
  }[];
}

// 697: durum anahtarındaki sıra (`emir|root|sıra`) adımın rotadaki yeridir; okuyanlar (sayfa, motor girdisi, değerlendirme) öyle eşler. Ek adım
// rotada yoktur ama iş emri sırası alır: rota adımının yeri, sırasından önündeki ek adımların sayısı düşülerek bulunur. Ek adımın yeri yoktur.
// Rotasız emrin (revizyonsuz) bütün adımları kendi adımlarıdır (adim-ekle 'ek' yazar); orada sıra adımın yeridir (rotasizAdimlariCevir).
const ekAdimMi = (i: EmirKaydi['isEmirleri'][number]): boolean => (i.tur ?? 'rota') !== 'rota';
const kokAdimiMi = (i: EmirKaydi['isEmirleri'][number]): boolean => i.dugum == null || i.dugum.ad === '0';
// 5006: bölünen emrin iş emri sırası baştan da başlayabilir, ana emirdeki sırayla da devam edebilir; op numarası ise kopyada değişmez. Aynı
// revizyondan bölünen emrin adımı bu yüzden ana emirdeki aynı op numaralı adımın yerindedir (rotaYerleri). Op numarası ana emirde yoksa
// kolun yeri yine sıradan değil, adımın kolun rota adımları arasındaki sırasından bulunur (701).
// 1476-D: çok katmanlı emirde alt düğüm adımları kökten önce sıralanır ve kökün rotasında yer almaz; kök adımın yeri yalnız kökün rota
// adımları arasındaki sırasıdır. Alt düğüm adımı kendi düğümüyle gider (dugumleriCevir).
export function rotaYeri(e: EmirKaydi, sira: number, kol: { n: number } | null = null): number | null {
  if (e.kaynakRotaRevizyonId === null) return sira;
  const i = e.isEmirleri.find((x) => x.sira === sira);
  if (i !== undefined && (ekAdimMi(i) || !kokAdimiMi(i))) return null;
  if (i?.rotadakiYer !== undefined) return i.rotadakiYer;
  if (kol !== null || e.isEmirleri.some((x) => !kokAdimiMi(x))) {
    return (kol?.n ?? 0) + e.isEmirleri.filter((x) => x.sira <= sira && kokAdimiMi(x) && !ekAdimMi(x)).length;
  }
  return sira - e.isEmirleri.filter((x) => x.sira < sira && ekAdimMi(x)).length;
}

// 5528: emrin adımları ile açıldığı revizyonun adımları birebir olmayabilir ("Rotayı güncelle" bitmiş ya da süren eski adımı emirde
// bırakır); yer sıradan sayılırsa durum ve süre yanlış adıma yazılır. Yer operasyon kimliğiyle bulunur, kimliği olmayan eski iş emrinde op
// numarasıyla. revizyonlar: revizyon -> op numarası -> operasyon kimliği, rota sırasıyla; adımı okunamayan revizyonun emri olduğu gibi kalır.
export function rotadakiYerleriYaz(
  emirler: readonly EmirKaydi[], revizyonlar: ReadonlyMap<number, ReadonlyMap<number, number>>, kimlikler: ReadonlyMap<number, number | null>,
): EmirKaydi[] {
  return emirler.map((e) => {
    const adimlar = [...(e.kaynakRotaRevizyonId === null ? undefined : revizyonlar.get(e.kaynakRotaRevizyonId)) ?? []];
    if (adimlar.length === 0) return e;
    return { ...e, isEmirleri: e.isEmirleri.map((i) => {
      if (ekAdimMi(i) || !kokAdimiMi(i)) return i;
      const kimlik = i.id === undefined ? null : kimlikler.get(i.id) ?? null;
      const n = adimlar.findIndex(([opNo, operasyonId]) => (kimlik === null ? opNo === i.opNo : operasyonId === kimlik));
      return { ...i, rotadakiYer: n < 0 ? null : n + 1 };
    }) };
  });
}

// 1476-D: çok katmanlı emrin alt düğümleri motorun montaj bağına (plan motor/girdi.betik): her düğüm kendi ürününün rotasıyla ayrı iş olur,
// çıktısını tüketen üst adımı bekletir. Tüketen adım üst düğümde, öncülleri arasında bu düğümün bir adımı bulunan ilk adımdır (emrin kendi
// kaydı; emir açılırken patlatmadan kurulur). carpan kök başına, birim üst düğüm başına adettir; okunamayan çarpan null (uydurulmaz).
// 1559 a: bitmemiş düğüm adımı emirdeki yerini taşır (kökte opYer'in işi); motor adımı oradaki istasyon, süre, bekleme ve fasonla kurar.
export function dugumleriCevir(e: EmirKaydi): NonNullable<DurumEmirleri['orders'][number]['dugumler']> | undefined {
  const gruplar = new Map<string, EmirKaydi['isEmirleri'][number][]>();
  for (const i of [...e.isEmirleri].sort((a, b) => a.sira - b.sira)) {
    if (i.dugum == null || i.dugum.ad === '0' || ekAdimMi(i)) continue;
    gruplar.set(i.dugum.ad, [...(gruplar.get(i.dugum.ad) ?? []), i]);
  }
  if (gruplar.size === 0) return undefined;
  const acik = acikEmirMi(e);
  const carpan = (d: string): number | null => {
    if (d === '0') return 1;
    const n = Number(gruplar.get(d)?.[0]?.dugum?.birimCarpani);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const sirali = [...e.isEmirleri].sort((a, b) => a.sira - b.sira);
  const kok = sirali.filter((i) => kokAdimiMi(i) && !ekAdimMi(i));
  return [...gruplar].map(([d, adimlar]) => {
    const ust = d.slice(0, d.lastIndexOf('.'));
    // Düğümün son işi elle eklenmişse üst adım onu bekler; o iş rotada olmadığı için adimlar'da yoktur.
    const kendi = new Set(e.isEmirleri.filter((a) => a.dugum?.ad === d).map((a) => a.opNo));
    // 5780: düğümsüz ek iş de parçayı tüketmez, araya girer; tüketen adım onun ardındaki rota adımıdır.
    for (const a of sirali) if (ekAdimMi(a) && (a.onculler ?? []).some((o) => kendi.has(o.opNo))) kendi.add(a.opNo);
    const tuketen = (ust === '0' ? kok : gruplar.get(ust) ?? []).find((a) => (a.onculler ?? []).some((o) => kendi.has(o.opNo)));
    const c = carpan(d), uc = carpan(ust);
    return {
      dugum: d, itemId: String(adimlar[0]!.dugum!.malzemeNo), carpan: c, birim: c === null || uc === null ? null : c / uc, ust,
      ustOpNo: tuketen === undefined ? null : tuketen.dugum?.kaynakOpNo ?? tuketen.opNo,
      adimlar: adimlar.map((a) => ({
        opNo: a.opNo, kaynakOpNo: a.dugum!.kaynakOpNo, durum: a.durum,
        // 2694: firmasız fason emre gitmez (rota reddeder); gitse de "null" firma kimliği yazılmasın.
        ...(a.durum !== 'tamam' && a.kaynak?.tur === 'fason' && a.kaynak.id != null ? { fasonId: String(a.kaynak.id), terminGun: a.terminGun ?? null, ...(a.fasonSiparis != null ? { fasonSiparis: a.fasonSiparis } : {}) } : {}),
        ...(a.durum !== 'tamam' ? { yer: emirYeri(a) } : acik ? { bitenYer: emirYeri(a) } : {}),
        // 4375 a (Risk k1): yalnız sonlu ve sıfırdan büyük kalan yazılır; sözleşme pozitif ister, bozuk değer bütün cevabı düşürmesin.
        ...(a.durum === 'tamam' && a.beklemeKalanSaat !== undefined && Number.isFinite(a.beklemeKalanSaat) && a.beklemeKalanSaat > 0 ? { beklemeKalanSaat: a.beklemeKalanSaat } : {}),
      })),
    };
  });
}
// 4498 D2: 4309 alt emri motorda çıktısını tüketen adıma bağlanır (çok katmanlı düğümdeki montaj bağı). Kök, besleme zincirinin başındaki
// emirdir (patlatması olan ana emir); zincir döngülüyse ya da bir halkası listede yoksa bağ yoktur (Risk U3). Tüketen adım kökün
// patlatmasında kesilen düğümün tüketen düğümü ve op numarasıdır: o düğüm başka bir alt emrin beslediği düğümse o emir, kökte kalan
// düğümse (kök "0" ya da seviyedeki düğüm) kök emir tüketir; ikisi de değilse (ara parça stoktan) bağ kurulmaz. birim kesilen düğümün
// çarpanı bölü tüketen düğümün çarpanıdır (ikisi kök başına). İptal emir bağlanmaz, iptal emre bağlanılmaz; bağ uydurulmaz.
export interface PatlatmaSatiriOzeti { dugum: string; birimCarpani: string; tuketenDugum: string | null; tuketenOpNo: number | null }
export function beslemeKoku(e: EmirKaydi, kimlige: ReadonlyMap<number, EmirKaydi>): EmirKaydi | null {
  const gorulen = new Set<number>([e.id]);
  let x = e;
  while (x.besledigiEmirId != null) {
    if (gorulen.has(x.besledigiEmirId)) return null;
    gorulen.add(x.besledigiEmirId);
    const ust = kimlige.get(x.besledigiEmirId);
    if (ust === undefined) return null;
    x = ust;
  }
  return x === e ? null : x;
}
export function beslemeleriCevir(
  emirler: readonly EmirKaydi[], kokPatlatmasi: ReadonlyMap<number, readonly PatlatmaSatiriOzeti[]>,
): Map<number, NonNullable<DurumEmirleri['orders'][number]['besleme']>> {
  const kimlige = new Map(emirler.map((e) => [e.id, e]));
  const sonuc = new Map<number, NonNullable<DurumEmirleri['orders'][number]['besleme']>>();
  for (const e of emirler) {
    if (e.besledigiEmirId == null || e.besledigiDugum == null || e.durum === 'iptal') continue;
    const kok = beslemeKoku(e, kimlige);
    const satirlar = kok === null ? undefined : kokPatlatmasi.get(kok.id);
    if (kok === null || satirlar === undefined) continue;
    const satir = satirlar.find((x) => x.dugum === e.besledigiDugum);
    if (satir === undefined || satir.tuketenDugum === null || satir.tuketenOpNo === null) continue;
    const td = satir.tuketenDugum;
    const carpan = (d: string): number => (d === '0' ? 1 : Number(satirlar.find((x) => x.dugum === d)?.birimCarpani));
    const birim = Number(satir.birimCarpani) / carpan(td);
    if (!Number.isFinite(birim) || birim <= 0) continue;
    const tuketenEmir = emirler.find((x) => x.id !== e.id && x.besledigiDugum === td && x.besledigiEmirId != null && beslemeKoku(x, kimlige)?.id === kok.id);
    const kokteMi = td === '0' || kok.isEmirleri.some((i) => i.dugum?.ad === td && i.durum !== 'iptal');
    const ust = tuketenEmir ?? (kokteMi ? kok : undefined);
    if (ust === undefined || ust.durum === 'iptal') continue;
    sonuc.set(e.id, { ust: String(ust.id), ustDugum: ust === kok ? td : '0', ustOpNo: satir.tuketenOpNo, birim });
  }
  return sonuc;
}

// Emrin iş emri sırası -> rotadaki yeri. anaYerleri: ana emirde op numarası -> yer (kök, ana emri okunmayan ya da başka revizyondan emirde
// null). Orada bulunmayan adım kolda kolun başından, kol olmayan emirde kendi sırasından sayılır.
type RotaYerleri = ReadonlyMap<number, number>;
function rotaYerleri(e: EmirKaydi, kol: { n: number } | null, anaYerleri: RotaYerleri | null): RotaYerleri {
  const kendi = e.isEmirleri.filter((i) => rotaYeri(e, i.sira) !== null).sort((a, b) => a.sira - b.sira);
  return new Map(kendi.map((i, n) => [i.sira, i.rotadakiYer ?? anaYerleri?.get(i.opNo) ?? (kol !== null ? kol.n + n + 1 : rotaYeri(e, i.sira) ?? n + 1)]));
}
function kolAyrilmaYeri(e: EmirKaydi, ana: EmirKaydi, anaKolMu: boolean): number {
  // Bölünme sırası ana emrin sırasıdır; önündeki ek adımlar rotada yer tutmaz. Ana emir kolsa sırası 1'den başlamayabilir (rotaYeri).
  const b = e.bolunmeSira ?? 1;
  if (anaKolMu && ana.kaynakRotaRevizyonId !== null) return ana.isEmirleri.filter((x) => x.sira < b && kokAdimiMi(x) && !ekAdimMi(x)).length;
  return ana.kaynakRotaRevizyonId === null ? b - 1 : b - 1 - ana.isEmirleri.filter((x) => x.sira < b && ekAdimMi(x)).length;
}

const EMIR_DURUMU_PROTOTIP = { taslak: 'taslak', planli: 'serbest', basladi: 'uretimde', bitti: 'tamam', iptal: 'iptal' } as const;

// Alt emir ana emrin hangi adımından ayrılıp hangisinde katılır: ayrılma adımı bölünme sırasından, katılma adımı ana emrin o op numaralı iş emrinin
// sırasından gelir. Bölünme sırası 1 olan ve katılmayan alt emir tam rotalı partidir (kol değildir). Katılmayan ve ortadan ayrılan kol
// ana emrin sonuna kadar yürür (VARSAYIM: katılma adımı = adım sayısı + 1).
// Ana emir kendisi kolsa (koldan bölünen parti) sıraları kolun içindedir; rotadaki yer ananın kolu kadar kayar (anaKolu.n). Kolun ilk
// adımından ayrılan parti de koldur: ananın adımları rotanın başından değil.
export function kolCevir(
  e: EmirKaydi, ana: EmirKaydi | undefined, anaKolu: DurumEmirleri['orders'][number]['kol'] = null, anaYerleri: RotaYerleri | null = null,
): DurumEmirleri['orders'][number]['kol'] {
  if (ana === undefined || e.ustEmirId === null) return null;
  const kayma = anaKolu?.n ?? 0;
  // Partiden yeniden ayrılan kardeş parti bölünme sırasını ilk bölünmeden taşır ama daha sonraki adımdan başlar: yer kendi ilk adımındandır.
  const ilk = e.isEmirleri.filter((i) => !ekAdimMi(i) && kokAdimiMi(i)).reduce<number | null>((t, i) => { const y = anaYerleri?.get(i.opNo); return y === undefined || (t !== null && t <= y) ? t : y; }, null);
  const n = ilk === null ? kayma + kolAyrilmaYeri(e, ana, anaKolu !== null) : ilk - 1;
  if (e.birlesmeOpNo !== null) {
    const katilma = ana.isEmirleri.find((i) => i.opNo === e.birlesmeOpNo);
    const m = anaYerleri?.get(e.birlesmeOpNo) ?? (katilma === undefined ? null : rotaYeri(ana, katilma.sira, anaKolu));
    return m === null ? null : { n, m };
  }
  return n > 0 || anaKolu !== null
    ? { n, m: kayma + (ana.kaynakRotaRevizyonId === null ? ana.isEmirleri : ana.isEmirleri.filter((i) => !ekAdimMi(i))).length + 1 } : null;
}

// Rotasız emrin iş emri -> prototipin adım satırı. Süre numeric metnidir; okunamayan süre bilinmiyordur (null), sıfır uydurulmaz.
export interface RotasizIsEmri {
  sira: number; opNo: number; ad: string; operasyonTipiId: number | null; istasyonId: number | null; ayarSuresiDk: string | null; birimSureDk: string | null;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
}
export function rotasizAdimlariCevir(isEmirleri: readonly RotasizIsEmri[]): NonNullable<DurumEmirleri['orders'][number]['adimlar']> {
  return [...isEmirleri].sort((a, b) => a.sira - b.sira).map((i) => ({
    seq: i.sira, opNo: i.opNo, ad: i.ad, opId: i.operasyonTipiId === null ? null : String(i.operasyonTipiId), stationId: i.istasyonId === null ? null : String(i.istasyonId),
    setup: metindenSayi(i.ayarSuresiDk), cycle: metindenSayi(i.birimSureDk), durum: i.durum,
  }));
}


// Sahibinin açık adım satırı (uretim-emirleri planlanacakIsEmirleri): adimAdedi önceki biten adımın hurdası düşülmüş adettir (tek kaynak).
export interface AcikAdimKaydi { emirNo: string; opNo: number; adet: number; adimAdedi?: number }

export function adimAdetleriCevir(adimlar: readonly AcikAdimKaydi[]): NonNullable<DurumCevabi['adimAdetleri']> {
  const y: NonNullable<DurumCevabi['adimAdetleri']> = {};
  for (const a of adimlar) if (a.adimAdedi !== undefined && a.adimAdedi !== a.adet) y[`${a.emirNo}|${String(a.opNo)}`] = a.adimAdedi;
  return y;
}

// 2530 a: rotalı emrin kök ek adımları (rotaYeri bunlara yer vermez) ve elle eklenen işler; alt parçaya eklenen iş onun rotasında da yoktur.
function ekAdimlariCevir(isEmirleri: EmirKaydi['isEmirleri']): NonNullable<DurumEmirleri['orders'][number]['ekAdimlar']> {
  return [...isEmirleri].filter((i) => ekAdimMi(i) && (kokAdimiMi(i) || i.tur === 'ek')).sort((a, b) => a.opNo - b.opNo).map((i) => ({
    opNo: i.opNo, tur: i.tur === 'rework' || i.tur === 'tamir' ? i.tur : 'ek', ad: i.ad, opId: String(i.operasyonTipiId), durum: i.durum,
    saglam: i.durum === 'tamam' ? i.saglamAdet : i.durum === 'calisiyor' && i.canliAdet !== null && i.canliAdet > 0 ? i.canliAdet : null,
  }));
}

// 3330 a: firma tarihi sorulacak iş emirleri (rotalı emrin bitmemiş fason adımları) ve cevabın adıma yazılması. Tarih emri okuyan herkese
// gider (plan zaten kullanır, 3257 a); sipariş numarası yalnız Satın Alma'yı görebilene, ötekine null. Siparişi olmayan adım değişmez.
const fasonSiparisiSorulur = (e: EmirKaydi, i: EmirKaydi['isEmirleri'][number]): boolean =>
  e.kaynakRotaRevizyonId !== null && i.durum !== 'tamam' && i.kaynak?.tur === 'fason' && i.id !== undefined;
export function fasonSiparisiSorulacaklar(emirler: readonly EmirKaydi[]): number[] {
  return emirler.flatMap((e) => e.isEmirleri.flatMap((i) => (fasonSiparisiSorulur(e, i) ? [i.id!] : [])));
}
export function fasonSiparisleriniYaz(
  emirler: EmirKaydi[], tarihler: ReadonlyMap<number, { tarih: string; siparisNo: string | null; firmaId?: number | null }>, noGorunur: boolean,
): EmirKaydi[] {
  if (tarihler.size === 0) return emirler;
  return emirler.map((e) => ({ ...e, isEmirleri: e.isEmirleri.map((i) => {
    const x = fasonSiparisiSorulur(e, i) ? tarihler.get(i.id!) : undefined;
    // 3355: siparişin firması plan içindir (rotada firması olmayan fason adımın hattı); firma kimliği emri okuyan herkese gider, adı plan
    // fason listesinden okur.
    return x === undefined ? i : { ...i, fasonSiparis: { tarih: x.tarih, siparisNo: noGorunur ? x.siparisNo : null, ...(x.firmaId == null ? {} : { firmaId: x.firmaId }) } };
  }) }));
}

// Biten ya da iptal emir plana girmez: biten adımının yeri gönderilmez.
const acikEmirMi = (e: EmirKaydi): boolean => e.durum !== 'bitti' && e.durum !== 'iptal';
// Adımın emirdeki yeri: kök adımda opYer, alt düğüm adımında yer (1559 a); biten adımda opBitenYer ve bitenYer (4984).
function emirYeri(i: EmirKaydi['isEmirleri'][number]): NonNullable<DurumEmirleri['opYer']>[string] {
  // 2694: firmasız fason emre gitmez (rota reddeder); gitse de "null" firma kimliği yazılmasın.
  const fason = i.kaynak?.tur === 'fason' && i.kaynak.id != null ? String(i.kaynak.id) : null;
  const dis = fason === null && i.kontrolDisi === true;
  return {
    fasonId: fason, terminGun: fason === null && !dis ? null : i.terminGun ?? null, stationId: i.istasyonId === null ? null : String(i.istasyonId),
    setup: metindenSayi(i.ayarSuresiDk), cycle: metindenSayi(i.birimSureDk),
    ...(fason !== null && i.terminGun == null && i.tahminGun != null ? { tahminGun: i.tahminGun } : {}),
    ...(fason !== null && i.fasonSiparis != null ? { fasonSiparis: i.fasonSiparis } : {}),
    ...(fason !== null && i.fasonGidis !== undefined ? { gidis: i.fasonGidis } : {}),
    // 4362: dış kontrol motorda fason gibi gün beklemesidir; geçen gün süresinden düşülür.
    ...(dis ? { kontrolDisi: true as const, ...(i.disKontrolGecenGun != null ? { gecenGun: i.disKontrolGecenGun } : {}) } : {}),
    // 4366 a: emrin beklemesi (alan gelmezse motor rotanınkini kullanır).
    ...(i.beklemeDk === undefined ? {} : { bekleme: beklemeDakikasi(i.beklemeDk) }),
  };
}

// kapanislar: sahibinin (uretim-emirleri) onaylı kapanış sonucu; haritada olmayan bitmiş emir onay bekliyordur (null).
// bekleyenHatalilar: bitmiş emrin sonucu belli olmamış hatalı parçaları (5439).
export function emirleriCevir(
  emirler: readonly EmirKaydi[], kapanislar: ReadonlyMap<number, 'tamamlandi' | 'saglamsiz' | null> = new Map(),
  bekleyenHatalilar: ReadonlyMap<number, NonNullable<DurumEmirleri['orders'][number]['bekleyenHatali']>> = new Map(),
): DurumEmirleri {
  const kimlige = new Map(emirler.map((e) => [e.id, e]));
  const yerlesimler = new Map<number, { kol: DurumEmirleri['orders'][number]['kol']; yerler: RotaYerleri }>();
  const yerlesimi = (e: EmirKaydi, yol: readonly number[] = []): { kol: DurumEmirleri['orders'][number]['kol']; yerler: RotaYerleri } => {
    const hazir = yerlesimler.get(e.id);
    if (hazir !== undefined) return hazir;
    const ana = e.ustEmirId === null || yol.includes(e.ustEmirId) ? undefined : kimlige.get(e.ustEmirId);
    const anaYerlesimi = ana === undefined ? null : yerlesimi(ana, [...yol, e.id]);
    const anaYerleri = ana === undefined || anaYerlesimi === null || e.kaynakRotaRevizyonId === null || e.kaynakRotaRevizyonId !== ana.kaynakRotaRevizyonId ? null
      : new Map(ana.isEmirleri.flatMap((i) => { const y = anaYerlesimi.yerler.get(i.sira); return y === undefined ? [] : [[i.opNo, y] as const]; }));
    const kol = kolCevir(e, ana, anaYerlesimi?.kol ?? null, anaYerleri);
    const sonuc = { kol, yerler: rotaYerleri(e, kol, anaYerleri) };
    yerlesimler.set(e.id, sonuc);
    return sonuc;
  };
  const opStatus: DurumEmirleri['opStatus'] = {};
  const opProg: DurumEmirleri['opProg'] = {};
  const opSaglam: NonNullable<DurumEmirleri['opSaglam']> = {};
  const opGiden: NonNullable<DurumEmirleri['opGiden']> = {};
  const opYer: NonNullable<DurumEmirleri['opYer']> = {};
  const opBitenYer: NonNullable<DurumEmirleri['opBitenYer']> = {};
  const opBekleme: NonNullable<DurumEmirleri['opBekleme']> = {};
  const orders = emirler.map((e): DurumEmirleri['orders'][number] => {
    // Sayfa kolu kol (n, m) geçerliyse rotanın n+1. adımından kurar; kol değilse emir kendi sırasıyla rotanın başından yürür.
    const { kol, yerler } = yerlesimi(e);
    for (const i of e.isEmirleri) {
      const yer = yerler.get(i.sira);
      if (yer === undefined) continue;
      const anahtar = `${String(e.id)}|root|${String(yer)}`;
      // İptal adım (arşivlenen emir) rota görünümünde süren ya da biten sayılmaz.
      if (i.durum === 'calisiyor' || i.durum === 'tamam') opStatus[anahtar] = i.durum;
      // Biten adımın ilerlemesi prototipte durumdan okunur; ilerleme yalnız süren adımın kendi sayacıdır (sayım yoksa yazılmaz).
      if (i.durum === 'calisiyor' && i.canliAdet !== null && i.canliAdet > 0) opProg[anahtar] = i.canliAdet;
      if (i.fasonGiden !== undefined) opGiden[anahtar] = i.fasonGiden;
      if (i.durum === 'tamam' && i.saglamAdet !== null) opSaglam[anahtar] = i.saglamAdet;
      if (i.durum === 'tamam' && i.beklemeKalanSaat !== undefined && Number.isFinite(i.beklemeKalanSaat) && i.beklemeKalanSaat > 0) opBekleme[anahtar] = i.beklemeKalanSaat;
      if (e.kaynakRotaRevizyonId !== null) {
        if (i.durum !== 'tamam') opYer[anahtar] = emirYeri(i);
        else if (acikEmirMi(e)) opBitenYer[anahtar] = emirYeri(i);
      }
    }
    const dugumler = e.kaynakRotaRevizyonId === null ? undefined : dugumleriCevir(e);
    const ekAdimlar = e.kaynakRotaRevizyonId === null ? [] : ekAdimlariCevir(e.isEmirleri);
    return {
      id: String(e.id), kayitNo: e.id, no: e.emirNo, itemId: String(e.malzemeNo), qty: e.adet, start: e.baslangic, due: e.teslim, priority: e.oncelik,
      note: e.aciklama, rev: e.kaynakRotaRevizyonId === null ? null : String(e.kaynakRotaRevizyonId), parcaRev: e.parcaRevizyonKodu ?? null, parcaRevId: e.parcaCizimRevizyonId == null ? null : String(e.parcaCizimRevizyonId),
      status: EMIR_DURUMU_PROTOTIP[e.durum],
      created: Date.parse(e.acilma), doneAt: e.bitis === null ? null : Date.parse(e.bitis), tur: e.emirTuru,
      parentId: e.ustEmirId === null ? null : String(e.ustEmirId), kol,
      birlestigiId: e.birlestigiEmirId === null ? null : String(e.birlestigiEmirId), surum: e.surum,
      ...(e.kaynakRotaRevizyonId === null ? { rotasiz: true, adimlar: rotasizAdimlariCevir(e.isEmirleri) } : {}),
      ...(dugumler === undefined ? {} : { dugumler }),
      ...(ekAdimlar.length === 0 ? {} : { ekAdimlar }),
      ...(e.durum === 'bitti' ? { kapanisSonucu: kapanislar.get(e.id) ?? null } : {}),
      ...(bekleyenHatalilar.has(e.id) ? { bekleyenHatali: bekleyenHatalilar.get(e.id)! } : {}),
      ...(e.bekletme ? { bekletme: e.bekletme } : {}),
      ...(e.ustKayit === true ? { ustKayit: true as const } : {}),
      ...(e.besleme === undefined ? {} : { besleme: e.besleme }),
    };
  });
  return { orders, opStatus, opProg, opSaglam, opYer, ...(Object.keys(opGiden).length === 0 ? {} : { opGiden }), ...(Object.keys(opBitenYer).length === 0 ? {} : { opBitenYer }), ...(Object.keys(opBekleme).length === 0 ? {} : { opBekleme }) };
}

const beklemeDakikasi = (x: string | null): number | null => { const n = metindenSayi(x); return n !== null && n > 0 ? n : null; };

// 677 a: motorun tatili hem resmî tatil hem kapalı gündür (Vardiya yalnız kapalı gün yazar; plan stüdyosunun kapattığı gün de kapalıdır).
export function tatilTarihleri(gunler: readonly { tarih: string; tur: 'tatil' | 'kapali' }[]): string[] {
  return gunler.map((g) => g.tarih);
}

// ----- Statü türetme (kart #1107): rotanın statülü adımı malzemesi için kendiliğinden statü açar. -----


const CIKIS_ETIKETI: Readonly<Record<NonNullable<Hareket['cikisNedeni']>, string>> = {
  uretime_sarf: 'Üretime sarf', sevk: 'Sevk', fire: 'Fire', numune: 'Numune', diger: 'Stok çıkışı', tedarikci_iade: 'Tedarikçiye iade', musteriye_iade: 'Müşteriye geri gönderme',
};

// Stok hareketi -> prototipin `moves` satırı (kart #1186). Statü kimliği prototipin "step:<adım>" anahtarına çevrilir; tanımsız statü
// "statu:<id>" olur. Net etkisi olmayan hareket (konum taşıması, geri alınan hareket, geri alma satırı) listeye girmez. Eskiden yeniye.
export function hareketleriCevir(hareketler: readonly Hareket[], statuAnahtari: ReadonlyMap<number, string>): NonNullable<DurumCevabi['moves']> {
  const anahtar = (id: number | null): string => (id === null ? '' : statuAnahtari.get(id) ?? `statu:${String(id)}`);
  const satirlar: NonNullable<DurumCevabi['moves']> = [];
  for (const h of hareketler) {
    if (h.tur === 'geri_alma' || h.geriAlindi) continue;
    const miktar = metindenSayi(h.miktar);
    if (miktar === null) continue;
    const t = Date.parse(h.zaman);
    const emir = h.uretimEmriId === null ? '' : ` (emir ${String(h.uretimEmriId)})`;
    const ek = h.aciklama === null || h.aciklama.trim() === '' ? '' : `: ${h.aciklama.trim()}`;
    const ortak = { t, itemId: String(h.malzemeId), batch: null } as const;
    if (h.tur === 'transfer') {
      if (h.kaynakStatuId === null && h.hedefStatuId === null) continue;
      const not = `Statü atlatma${ek}`;
      satirlar.push({ ...ortak, id: `h${String(h.id)}-k`, qty: -miktar, note: not, status: anahtar(h.kaynakStatuId) });
      satirlar.push({ ...ortak, id: `h${String(h.id)}-h`, qty: miktar, note: not, status: anahtar(h.hedefStatuId) });
      continue;
    }
    const girisYonlu = h.tur === 'giris' || h.tur === 'sayim_fazla';
    const not = h.tur === 'giris' ? (h.girisKaynagi === 'uretim' ? `Üretim girişi${emir}` : `Mal kabul girişi${emir}`)
      : h.tur === 'cikis' ? `${CIKIS_ETIKETI[h.cikisNedeni ?? 'diger']}${emir}` : 'Sayım düzeltmesi';
    satirlar.push({ ...ortak, id: `h${String(h.id)}`, qty: girisYonlu ? miktar : -miktar, note: `${not}${ek}`, status: '' });
  }
  const sira = (id: string): number => Number(/^h(\d+)/.exec(id)?.[1] ?? 0);
  return satirlar.sort((x, y) => x.t - y.t || sira(x.id) - sira(y.id) || Number(x.id.endsWith('-h')) - Number(y.id.endsWith('-h')));
}

export interface TuretilenStatu { malzemeNo: string; ad: string; kaynakAdim: string; renk: string; tur: 'HM' | 'YM' | 'MM' }

const STATU_TURU_PROTOTIP: Readonly<Record<string, TuretilenStatu['tur']>> = { ham: 'HM', yari: 'YM', mamul: 'MM' };
export const STATU_RENKLERI = ['#2F6FDE', '#1F9E6A', '#9A7400', '#8A4FD3', '#C8102E', '#0E8A9A', '#B5560F', '#4B5D7A'] as const;

const nesne = (d: unknown): Record<string, unknown> | null => (typeof d === 'object' && d !== null && !Array.isArray(d) ? (d as Record<string, unknown>) : null);
const metinMi = (d: unknown): d is string => typeof d === 'string' && d.trim() !== '';

// Adım çıktısının ait olduğu malzeme (taşınan malzeme), prototipin flowCard kuralıyla aynı: adım önceki adımın çıktısını tüketiyorsa
// (zincirin bağımsız olmayan ilk adımı) onun malzemesini taşır, o adım başka bir karta dönüşmüşse o kartı; ilk ve bağımsız adım ilk
// girdisini taşır (HM girerse HM, YM girerse YM statüsü); girdisi yoksa ya da girdi statü açmayan türdeyse rota sahibini (kullanıcı kararı
// 14.10.2026). Liste sıralı adımlardır.
// Öncül listesi olan adımda (1248 a) "önceki" sıra değil öncüldür (1348 a): öncülsüz dal başı ilk girdisini taşır; tek öncüllü adım öncülün
// parçasını taşır, yalnız başka dala geçen ve kendi girdisi olan adım kendi girdisini; birden çok dalı birleştiren adımda dalların
// parçaları tüketilir, adım rota sahibini taşır. Başka öncülün zaten beklediği öncül sayılmaz (birleştirmede ana hattın eski adımı).
function tasinanMalzemeler(adimlar: readonly Record<string, unknown>[], sahipId: string, turu: ReadonlyMap<string, { malzemeNo: string; tur: TuretilenStatu['tur'] }>): ({ malzemeNo: string; tur: TuretilenStatu['tur'] } | undefined)[] {
  const bagimsiz = (a: Record<string, unknown> | undefined): boolean => a?.['dep'] === 'bagimsiz';
  const ilkGirdi = (adim: Record<string, unknown>): string | undefined => {
    const girdiler = Array.isArray(adim['ins']) ? adim['ins'].map(nesne) : [];
    return girdiler.map((g) => g?.['itemId']).find((x): x is string => metinMi(x) && turu.has(x));
  };
  const onculler = dalOnculleri(adimlar);
  const kimlikler: string[] = [];
  const devralinan = (ana: number): string => {
    const donusen = adimlar[ana]?.['outItem'];
    return metinMi(donusen) && turu.has(donusen) ? donusen : kimlikler[ana] ?? sahipId;
  };
  adimlar.forEach((adim, i) => {
    const liste = onculler[i];
    if (liste !== null && liste !== undefined) {
      const tek = liste.length === 1 ? liste[0]! : undefined;
      if (liste.length > 1) kimlikler.push(sahipId);
      else if (tek === undefined) kimlikler.push(ilkGirdi(adim) ?? sahipId);
      else kimlikler.push((adim['dal'] ?? null) !== (adimlar[tek]?.['dal'] ?? null) ? ilkGirdi(adim) ?? devralinan(tek) : devralinan(tek));
      return;
    }
    let ana = -1;
    if (i > 0 && !bagimsiz(adim)) for (let j = i - 1; j >= 0; j--) { ana = j; if (!bagimsiz(adimlar[j]) || j === 0) break; }
    kimlikler.push(ana >= 0 ? devralinan(ana) : ilkGirdi(adim) ?? sahipId);
  });
  return kimlikler.map((k) => turu.get(k) ?? turu.get(sahipId));
}

// Sıralı adımların öncülleri (sıra konumuyla): adımın `onculler` dizisi (seq ile) varsa ondan, başka öncülün atası olan öncül atılarak;
// dizi yoksa null (eski sıra kuralı). Bilinmeyen ya da kendinden sonraki seq atlanır.
function dalOnculleri(adimlar: readonly Record<string, unknown>[]): (number[] | null)[] {
  const konum = new Map<unknown, number>();
  adimlar.forEach((a, i) => { if (!konum.has(a['seq'])) konum.set(a['seq'], i); });
  const dogrudan = adimlar.map((a, i): number[] | null => {
    const ham = a['onculler'];
    if (!Array.isArray(ham)) return null;
    const l = ham.map((o) => konum.get(nesne(o)?.['seq'])).filter((k): k is number => k !== undefined && k < i);
    return [...new Set(l)].sort((x, y) => x - y);
  });
  const atalar: Set<number>[] = [];
  dogrudan.forEach((l, i) => {
    const s = new Set<number>();
    for (const k of l ?? []) { s.add(k); for (const x of atalar[k] ?? []) s.add(x); }
    atalar[i] = s;
  });
  return dogrudan.map((l) => (l === null ? null : l.filter((k) => !l.some((d) => d !== k && atalar[d]?.has(k)))));
}

// Statülü adım: rotanın son olmayan ve çıktısı gerçek bir karta ya da tanımlı bir statüye bağlanmamış adımı (prototipte adımın
// otomatik "OP <no>" kartı). Yalnız ham, yarı mamul ve mamul malzemenin rotası statü açar; statü, adımın taşıdığı malzemenindir. Ad, adımın OP numarası (yerel adımda sırası) ve
// operasyon tanımının adıdır (prototipin statusLabel etiketi; tanım bulunamazsa "OP <no>"). Kaynak adım, malzemeyi de taşıyan adım kimliğidir.
// Belge bozuksa ilgili parça atlanır.
export function statuleriTuret(belge: unknown): TuretilenStatu[] {
  const kok = nesne(belge);
  const malzemeler = Array.isArray(kok?.['items']) ? (kok['items'] as unknown[]) : [];
  const operasyonlar = Array.isArray(kok?.['opdefs']) ? (kok['opdefs'] as unknown[]) : [];
  const rotalar: Record<string, unknown> = nesne(kok?.['routes']) ?? {};
  const opAdi = new Map<string, string>();
  for (const o of operasyonlar.map(nesne)) if (o && metinMi(o['id']) && metinMi(o['name'])) opAdi.set(o['id'], o['name'].trim());
  const cikti: TuretilenStatu[] = [];
  const gorulen = new Set<string>();
  const turu = new Map<string, { malzemeNo: string; tur: TuretilenStatu['tur'] }>();
  for (const m of malzemeler.map(nesne)) {
    const t = m && typeof m['type'] === 'string' ? STATU_TURU_PROTOTIP[m['type']] : undefined;
    if (m && t !== undefined && metinMi(m['id']) && metinMi(m['code'])) turu.set(m['id'], { malzemeNo: m['code'].trim(), tur: t });
  }
  for (const m of malzemeler.map(nesne)) {
    if (!m || !metinMi(m['id']) || !metinMi(m['code'])) continue;
    const tur = typeof m['type'] === 'string' ? STATU_TURU_PROTOTIP[m['type']] : undefined;
    if (tur === undefined) continue;
    const malzemeNo = m['code'].trim();
    const ham = nesne(rotalar[m['id']])?.['steps'];
    if (!Array.isArray(ham)) continue;
    // Prototip adımları seq sırasıyla okur (stepsOf); son adım sıralı listenin sonudur.
    const adimlar = ham
      .map((a: unknown, i) => ({ adim: nesne(a), i }))
      .filter((x): x is { adim: Record<string, unknown>; i: number } => x.adim !== null)
      .map(({ adim, i }) => ({ adim, seq: typeof adim['seq'] === 'number' && Number.isFinite(adim['seq']) ? adim['seq'] : i + 1 }))
      .sort((x, y) => x.seq - y.seq);
    const tasinan = tasinanMalzemeler(adimlar.map((x) => x.adim), m['id'], turu);
    adimlar.slice(0, -1).forEach(({ adim, seq }, sira) => {
      if (!metinMi(adim['id']) || gorulen.has(adim['id'])) return;
      if (metinMi(adim['outItem']) || metinMi(adim['outStatus'])) return;
      gorulen.add(adim['id']);
      const tasiyan = tasinan[sira] ?? { malzemeNo, tur };
      const opAd = metinMi(adim['opId']) ? opAdi.get(adim['opId']) : undefined;
      // Bağlı adımda ad OP numarasıyla kurulur: adım taşınınca sırası değişir, statünün adı değişmez.
      const no = typeof adim['opNo'] === 'number' && Number.isInteger(adim['opNo']) ? adim['opNo'] : seq;
      cikti.push({
        malzemeNo: tasiyan.malzemeNo,
        ad: opAd === undefined ? `OP ${String(no)}` : `OP ${String(no)} ${opAd}`,
        kaynakAdim: adim['id'],
        renk: STATU_RENKLERI[sira % STATU_RENKLERI.length] ?? STATU_RENKLERI[0],
        tur: tasiyan.tur,
      });
    });
  }
  return cikti;
}

// Adımın çıktı kartı (kart #1289): rotada ara adımın "çıkan" kalemi, parçanın dönüştüğü karttır (prototipin outItem alanı). Son adımın
// çıktısı ürünün kendisidir, null döner. Kalem belgede ham, yarı mamul ya da mamul olarak bulunmalıdır (statüdeki taşınan kuralıyla aynı);
// bulunamazsa ya da kimlik sayı değilse null. Belge bozuksa null.
export function adimCiktisiBul(belge: unknown, malzemeNo: number, opNo: number): number | null {
  const kok = nesne(belge);
  const ham = nesne(nesne(kok?.['routes'])?.[String(malzemeNo)])?.['steps'];
  if (!Array.isArray(ham)) return null;
  const adimlar = ham.map(nesne).filter((a): a is Record<string, unknown> => a !== null)
    .map((adim, i) => ({ adim, seq: typeof adim['seq'] === 'number' && Number.isFinite(adim['seq']) ? adim['seq'] : i + 1 }))
    .sort((x, y) => x.seq - y.seq);
  const kimlik = adimKimligi(malzemeNo, opNo);
  const yer = adimlar.findIndex((x) => x.adim['id'] === kimlik);
  if (yer < 0 || yer === adimlar.length - 1) return null;
  const cikti = adimlar[yer]?.adim['outItem'];
  if (!metinMi(cikti) || !/^\d+$/.test(cikti)) return null;
  const malzemeler = Array.isArray(kok?.['items']) ? (kok['items'] as unknown[]).map(nesne) : [];
  const kalem = malzemeler.find((m) => m?.['id'] === cikti);
  return kalem && typeof kalem['type'] === 'string' && STATU_TURU_PROTOTIP[kalem['type']] !== undefined ? Number(cikti) : null;
}

// Sayımda okunan belge (kart #1289): kayıtlı belgenin `routes` alanı çerçevenin son yazdığı andır; rota o yazımdan sonra onaylanıp
// yürürlüğe girdiyse orada yoktur ve statü açılmaz. Ürünün rotası rota modülünün yürürlükteki hâliyle değiştirilir; adımın "çıkan" kalemi
// ve statü bağı yalnız çerçevede tutulduğundan kayıtlı belgedeki aynı adımdan (yürürlükteki rota, sonra revizyonlar) taşınır. Rota modülünde
// yürürlükte rota yoksa belge olduğu gibi okunur.
export function sayimBelgesi(belge: unknown, malzemeNo: number, yururlukteki: { steps: readonly { id: string; opNo: number }[] } | undefined): unknown {
  const kok = nesne(belge);
  if (kok === null || yururlukteki === undefined) return belge;
  const anahtar = String(malzemeNo);
  const rotalar: Record<string, unknown> = { ...(nesne(kok['routes']) ?? {}) };
  const kayitliAdimlar = (veri: unknown): Record<string, unknown>[] => {
    const ham = nesne(veri)?.['steps'];
    return Array.isArray(ham) ? ham.map(nesne).filter((a): a is Record<string, unknown> => a !== null) : [];
  };
  const revizyonlar = (Array.isArray(kok['routeRevs']) ? (kok['routeRevs'] as unknown[]).map(nesne) : [])
    .filter((r): r is Record<string, unknown> => r !== null && r['itemId'] === anahtar)
    .sort((a, b) => Number(b['status'] === 'yururlukte') - Number(a['status'] === 'yururlukte'));
  const kaynaklar = [kayitliAdimlar(rotalar[anahtar]), ...revizyonlar.map((r) => kayitliAdimlar(r['data']))];
  const steps = yururlukteki.steps.map((adim) => {
    const eski = kaynaklar.flatMap((l) => l).find((x) => x['id'] === adim.id || x['id'] === `o${String(adim.opNo)}`);
    if (eski === undefined) return adim;
    return { ...adim, ...(metinMi(eski['outItem']) ? { outItem: eski['outItem'] } : {}), ...(metinMi(eski['outStatus']) ? { outStatus: eski['outStatus'] } : {}) };
  });
  rotalar[anahtar] = { ...(nesne(rotalar[anahtar]) ?? {}), steps };
  return { ...kok, routes: rotalar };
}

// Sayımda okunan belge, adımın çıktı kartı ve statü bağı tablodan (geçiş planı adım 4): ürünün adımları yürürlükteki rotadan (yoksa kayıtlı
// belgenin `routes` alanından), "çıkan" kalem ve statü bağı recete_rota_adim_bagi satırından okunur; adımda belgeden kalan bağ alanı yok sayılır.
// Belge bozuksa ya da ürünün adımı yoksa belge olduğu gibi döner.
export function sayimBelgesiTablodan(
  belge: unknown, malzemeNo: number, yururlukteki: { steps: readonly { id: string; opNo: number }[] } | undefined, baglar: readonly AdimBagiSatiri[],
): unknown {
  const kok = nesne(belge);
  if (kok === null) return belge;
  const anahtar = String(malzemeNo);
  const rotalar: Record<string, unknown> = { ...(nesne(kok['routes']) ?? {}) };
  const kayitli = nesne(rotalar[anahtar]);
  const ham: readonly unknown[] | null = yururlukteki?.steps ?? (Array.isArray(kayitli?.['steps']) ? (kayitli['steps'] as unknown[]) : null);
  if (ham === null) return belge;
  const bag = new Map(baglar.filter((b) => b.malzemeId === malzemeNo).map((b) => [b.opNo, b]));
  const steps = ham.map((a) => {
    const adim = nesne(a);
    if (adim === null) return a;
    const { outItem: _cikti, outStatus: _statu, ...geri } = adim;
    const op = adimOpNo(adim);
    const b = op === null ? undefined : bag.get(op);
    // 3320 a: rota adımında çıktı yazılıysa (ciktiId alanı var) çıktı kartı oradan; eski bağ yalnız çıktısı hiç yazılmamış revizyonda okunur.
    const rotadan = 'ciktiId' in adim;
    const kart = rotadan ? (metinMi(adim['ciktiId']) ? adim['ciktiId'] : null) : b?.ciktiMalzemeId != null ? String(b.ciktiMalzemeId) : null;
    return {
      ...geri,
      ...(kart !== null ? { outItem: kart } : {}),
      ...((!rotadan || kart === null) && b?.ciktiStatu != null ? { outStatus: b.ciktiStatu } : {}),
    };
  });
  rotalar[anahtar] = { ...(kayitli ?? {}), steps };
  return { ...kok, routes: rotalar };
}

// Sayımda okunan kart ve operasyon sunucudan (geçiş planı R0): sayfa açılışı artık kaydı yazmadığından belgedeki kart listesi eski kalabilir.
// Ürünün adımlarının andığı kartlar (ürün, çıktı, girdi) sunucunun kaydıyla değiştirilir ya da eklenir; operasyon adları sunucunun
// tanımıdır. Belgede olup sunucuda olmayan kalem olduğu gibi kalır.
export function sayimKartKimlikleri(belge: unknown, malzemeNo: number): number[] {
  const ham = nesne(nesne(nesne(belge)?.['routes'])?.[String(malzemeNo)])?.['steps'];
  const kimlikler = new Set<number>([malzemeNo]);
  for (const a of Array.isArray(ham) ? ham.map(nesne) : []) {
    const cikti = kartNo(a?.['outItem']);
    if (cikti !== null) kimlikler.add(cikti);
    for (const g of Array.isArray(a?.['ins']) ? (a['ins'] as unknown[]).map(nesne) : []) { const k = kartNo(g?.['itemId']); if (k !== null) kimlikler.add(k); }
  }
  return [...kimlikler];
}
export function sunucuKaynaklariyla(
  belge: unknown, kartlar: readonly { id: string; code: string; type: string }[], operasyonlar: readonly { id: string; name: string }[],
): unknown {
  const kok = nesne(belge);
  if (kok === null) return belge;
  const birlestir = <T extends { id: string }>(eski: unknown, yeni: readonly T[]): unknown[] => {
    const liste = Array.isArray(eski) ? (eski as unknown[]) : [];
    const yeniler = new Map(yeni.map((x) => [x.id, x]));
    const kalan = liste.filter((x) => { const id = nesne(x)?.['id']; return !(typeof id === 'string' && yeniler.has(id)); });
    return [...kalan, ...yeni.map((x) => ({ ...(nesne(liste.find((y) => nesne(y)?.['id'] === x.id)) ?? {}), ...x }))];
  };
  return { ...kok, items: birlestir(kok['items'], kartlar), opdefs: birlestir(kok['opdefs'], operasyonlar) };
}

// Gölge karşılaştırma (geçiş planı): belgenin adım bağı tablodakiyle aynı değilse sayım artık belgeden farklı okur. Fark, tabloya
// yazılamayan bağdır (katalogda olmayan çıktı kartı, tanımlı olmayan statü, sayı olmayan kimlik).
export function bagFarklari(belgeden: JsondanSatirlar, tablodaki: readonly AdimBagiSatiri[]): string[] {
  const metin = (b: AdimBagiSatiri | undefined) => (b === undefined ? 'bağ yok' : `çıktı ${b.ciktiMalzemeId === null ? '-' : String(b.ciktiMalzemeId)}, statü ${b.ciktiStatu ?? '-'}`);
  const anahtar = (b: AdimBagiSatiri) => `${String(b.malzemeId)} revizyon ${String(b.revizyonId)} OP ${String(b.opNo)}`;
  const tablo = new Map(tablodaki.map((b) => [anahtar(b), b]));
  const fark = belgeden.adimBaglari.flatMap((b) => {
    const t = tablo.get(anahtar(b));
    return t !== undefined && t.ciktiMalzemeId === b.ciktiMalzemeId && t.ciktiStatu === b.ciktiStatu ? [] : [`${anahtar(b)}: belgede ${metin(b)}, tabloda ${metin(t)}`];
  });
  return [...belgeden.atlananlar, ...fark];
}

// Bağı belgede değişen ürünler: önceki belge yoksa (ilk yazma) bağı olan her ürün. Karşılaştırma belgenin kendi satırlarıyladır (sunucu
// revizyonuyla süzülmeden önce).
export function bagiDegisenUrunler(eski: JsondanSatirlar | null, yeni: JsondanSatirlar): Set<number> {
  const grupla = (s: JsondanSatirlar | null): Map<number, string> => {
    const g = new Map<number, string[]>();
    for (const b of s?.adimBaglari ?? []) g.set(b.malzemeId, [...(g.get(b.malzemeId) ?? []), JSON.stringify([b.revizyonId, b.opNo, b.ciktiMalzemeId, b.ciktiStatu])]);
    return new Map([...g].map(([m, l]) => [m, l.sort().join('|')]));
  };
  const [e, y] = [grupla(eski), grupla(yeni)];
  if (eski === null) return new Set(y.keys());
  return new Set([...new Set([...e.keys(), ...y.keys()])].filter((m) => e.get(m) !== y.get(m)));
}

// ----- Tablolara taşıma (geçiş planı adım 3): JSON'da yalnız duran parçaların tablo satırları. -----

export interface StatuTanimiSatiri { kimlik: string; kod: string; ad: string; tur: string; renk: string; sira: number }
export interface AdimBagiSatiri { revizyonId: number; malzemeId: number; opNo: number; ciktiMalzemeId: number | null; ciktiStatu: string | null }
export interface GirenStatusuSatiri { revizyonId: number; malzemeId: number; opNo: number; girenMalzemeId: number; statu: string | null; girenOpNo: number | null }
export interface StatuKartiSatiri { malzemeId: number; statu: string }
export interface JsondanSatirlar {
  statuTanimlari: StatuTanimiSatiri[];
  adimBaglari: AdimBagiSatiri[];
  girenStatuleri: GirenStatusuSatiri[];
  statuKartlari: StatuKartiSatiri[];
  // Tabloya sığmayan değer (sayı olmayan kart kimliği, OP numarası çözülemeyen adım): taşımada sessizce düşmez, sayılır.
  atlananlar: string[];
}

// Kart kimliği sunucunun yazdığı biçimdedir: başında sıfır ve boşluk olmayan, `int` sütununa sığan sayı. Başka biçim kart sayılmaz (göçteki
// kopyayla aynı kural); iki farklı yazımın aynı karta düşüp satırı ikilemesi de böylece olmaz.
const kartNo = (d: unknown): number | null => (typeof d === 'string' && /^[1-9]\d{0,8}$/.test(d) ? Number(d) : null);
// Sayım adımı kimliğiyle eşler (`<malzeme>-o<opNo>`, eski `o<opNo>`); kimlikte OP yoksa adımın OP alanı. OP 0 çözülemez.
const adimOpNo = (adim: Record<string, unknown>): number | null => {
  const m = typeof adim['id'] === 'string' ? /(?:^|-)o(\d{1,9})$/.exec(adim['id']) : null;
  if (m) return Number(m[1]) > 0 ? Number(m[1]) : null;
  return typeof adim['opNo'] === 'number' && Number.isInteger(adim['opNo']) && adim['opNo'] > 0 && adim['opNo'] < 1e9 ? adim['opNo'] : null;
};

// Bağ revizyonundadır (kullanıcı onayı 16.10.2026): her revizyon kendi adımlarıyla okunur. `routes` ürünün yürürlükteki hâlidir; yürürlükteki
// revizyonda önce o okunur. Yürürlükte revizyonu olmayan üründe `routes` revizyonsuz kalır (tabloya yazılamaz). Revizyon içinde aynı OP'nin
// ilk bulunan adımı geçerlidir.
function urunRevizyonlari(kok: Record<string, unknown>, malzeme: string): { revizyon: string | null; adimlar: Record<string, unknown>[] }[] {
  const adimlarOf = (veri: unknown): Record<string, unknown>[] => {
    const ham = nesne(veri)?.['steps'];
    return Array.isArray(ham) ? ham.map(nesne).filter((a): a is Record<string, unknown> => a !== null) : [];
  };
  const revizyonlar = (Array.isArray(kok['routeRevs']) ? (kok['routeRevs'] as unknown[]).map(nesne) : [])
    .filter((r): r is Record<string, unknown> => r !== null && r['itemId'] === malzeme);
  const rota = adimlarOf(nesne(kok['routes'])?.[malzeme]);
  const yururlukte = revizyonlar.some((r) => r['status'] === 'yururlukte');
  return [
    ...(yururlukte || rota.length === 0 ? [] : [{ revizyon: null, adimlar: rota }]),
    ...revizyonlar.map((r) => ({
      revizyon: typeof r['id'] === 'string' ? r['id'] : null,
      adimlar: [...(r['status'] === 'yururlukte' ? rota : []), ...adimlarOf(r['data'])],
    })),
  ];
}

// recete_rota_statu_tanimi kısıtlarının aynısı: uymayan tanım yazılmaz, atlananlara düşer.
const STATU_TANIMI_TURLERI: ReadonlySet<string> = new Set(['uretim', 'kalite', 'ret', 'giris']);
export const statuTanimiGecerliMi = (s: { kimlik: string; kod: string; ad: string; tur: string; renk: string }): boolean =>
  /^[A-Za-z0-9_-]{1,40}$/.test(s.kimlik) && s.kod.trim() !== '' && s.kod.length <= 5 && s.ad.trim() !== '' && STATU_TANIMI_TURLERI.has(s.tur)
  && /^#[0-9A-Fa-f]{6}$/.test(s.renk);

export function jsondanSatirlar(belge: unknown): JsondanSatirlar {
  const sonuc: JsondanSatirlar = { statuTanimlari: [], adimBaglari: [], girenStatuleri: [], statuKartlari: [], atlananlar: [] };
  const kok = nesne(belge);
  if (kok === null) return sonuc;
  const statuler = Array.isArray(kok['statuses']) ? (kok['statuses'] as unknown[]).map(nesne) : [];
  statuler.forEach((s, sira) => {
    if (s === null || !metinMi(s['id'])) return;
    const satir = {
      kimlik: s['id'], kod: metinMi(s['code']) ? s['code'] : s['id'], ad: metinMi(s['name']) ? s['name'] : s['id'],
      tur: typeof s['kind'] === 'string' ? s['kind'] : '', renk: typeof s['color'] === 'string' ? s['color'] : '', sira,
    };
    if (!statuTanimiGecerliMi(satir)) { sonuc.atlananlar.push(`statü ${satir.kimlik}: tanım tablonun kuralına uymuyor`); return; }
    if (!sonuc.statuTanimlari.some((x) => x.kimlik === satir.kimlik)) sonuc.statuTanimlari.push(satir);
  });
  const urunler = new Set<string>([
    ...Object.keys(nesne(kok['routes']) ?? {}),
    ...(Array.isArray(kok['routeRevs']) ? (kok['routeRevs'] as unknown[]).map((r) => nesne(r)?.['itemId']).filter(metinMi) : []),
  ]);
  for (const urun of [...urunler].sort()) {
    const malzemeId = kartNo(urun);
    for (const grup of urunRevizyonlari(kok, urun)) {
      const revizyonId = kartNo(grup.revizyon);
      const gorulen = new Set<number>();
      let revizyonsuz = false;
      for (const adim of grup.adimlar) {
        const opNo = adimOpNo(adim);
        if (opNo === null) { sonuc.atlananlar.push(`${urun}: OP numarası çözülemeyen adım ${String(adim['id'])}`); continue; }
        if (gorulen.has(opNo)) continue;
        gorulen.add(opNo);
        const cikti = metinMi(adim['outItem']) ? adim['outItem'] : null;
        const statu = metinMi(adim['outStatus']) ? adim['outStatus'] : null;
        const girenler = (Array.isArray(adim['ins']) ? adim['ins'].map(nesne) : []).filter((g): g is Record<string, unknown> => g !== null && metinMi(g['status']));
        if (cikti === null && statu === null && girenler.length === 0) continue;
        if (malzemeId === null) { sonuc.atlananlar.push(`${urun}: kart kimliği sayı değil`); continue; }
        // Sunucuda olmayan revizyonun (bağlanmadan önceki yerel rota) bağı tabloya yazılamaz; revizyon başına bir kez sayılır.
        if (revizyonId === null) {
          if (!revizyonsuz) sonuc.atlananlar.push(`${urun}: sunucuda olmayan rota revizyonu (${grup.revizyon ?? 'yürürlükteki revizyon yok'})`);
          revizyonsuz = true;
          continue;
        }
        if (cikti !== null || statu !== null) {
          const ciktiNo = cikti === null ? null : kartNo(cikti);
          if (cikti !== null && ciktiNo === null) sonuc.atlananlar.push(`${urun} OP ${String(opNo)}: çıktı kartı sayı değil (${cikti})`);
          if (ciktiNo !== null || statu !== null) sonuc.adimBaglari.push({ revizyonId, malzemeId, opNo, ciktiMalzemeId: ciktiNo, ciktiStatu: statu });
        }
        const girenGorulen = new Set<number>();
        for (const g of girenler) {
          const giren = kartNo(g['itemId']);
          const deger = g['status'] as string;
          if (giren === null) { sonuc.atlananlar.push(`${urun} OP ${String(opNo)}: giren kart sayı değil`); continue; }
          // Aynı giren kart adımda bir kez tutulur (tablonun anahtarı); ilk girdi geçerlidir.
          if (girenGorulen.has(giren)) continue;
          girenGorulen.add(giren);
          if (!deger.startsWith('step:')) { sonuc.girenStatuleri.push({ revizyonId, malzemeId, opNo, girenMalzemeId: giren, statu: deger, girenOpNo: null }); continue; }
          const m = /^step:(\d{1,9})-o(\d{1,9})$/.exec(deger);
          if (m === null || Number(m[1]) !== giren || Number(m[2]) === 0) { sonuc.atlananlar.push(`${urun} OP ${String(opNo)}: giren statüsü çözülemedi (${deger})`); continue; }
          sonuc.girenStatuleri.push({ revizyonId, malzemeId, opNo, girenMalzemeId: giren, statu: null, girenOpNo: Number(m[2]) });
        }
      }
    }
  }
  const kartlar = Array.isArray(kok['statusCards']) ? (kok['statusCards'] as unknown[]).map(nesne) : [];
  const kartGorulen = new Set<string>();
  for (const k of kartlar) {
    if (k === null || !metinMi(k['status'])) continue;
    const malzemeId = kartNo(k['itemId']);
    if (malzemeId === null) { sonuc.atlananlar.push(`statülü kart: kart kimliği sayı değil (${String(k['itemId'])})`); continue; }
    const anahtar = `${String(malzemeId)}:${k['status']}`;
    if (kartGorulen.has(anahtar)) continue;
    kartGorulen.add(anahtar);
    sonuc.statuKartlari.push({ malzemeId, statu: k['status'] });
  }
  return sonuc;
}

// Belgedeki revizyon kimliği sunucuda o ürünün revizyonu değilse (silinmiş ya da başka ürünün kimliği) satır yazılmaz, atlananlara düşer.
export function sunucuRevizyonlariyla(s: JsondanSatirlar, revizyonlar: readonly { id: number; malzemeId: number }[]): JsondanSatirlar {
  const urunu = new Map(revizyonlar.map((r) => [r.id, r.malzemeId]));
  const uyar = (x: { revizyonId: number; malzemeId: number }) => urunu.get(x.revizyonId) === x.malzemeId;
  const yok = [...new Set([...s.adimBaglari, ...s.girenStatuleri].filter((x) => !uyar(x)).map((x) => `${String(x.malzemeId)}: revizyon ${String(x.revizyonId)} sunucuda bu ürünün değil`))];
  return { ...s, adimBaglari: s.adimBaglari.filter(uyar), girenStatuleri: s.girenStatuleri.filter(uyar), atlananlar: [...s.atlananlar, ...yok] };
}

// ----- Rota (kart #1184): rota modülünün revizyonları prototipin `routes` ve `routeRevs` biçimine. -----

const REVIZYON_DURUMU_PROTOTIP = { taslak: 'taslak', onay_bekliyor: 'onay', onayli: 'onayli', yururlukte: 'yururlukte', iptal: null } as const;
const BAGIMLILIK_PROTOTIP = { bekleyen: 'bagimli', akisli: 'ortulu', bagimsiz: 'bagimsiz' } as const;
const KULLANIM_PROTOTIP = { tek: 'tek', paralel: 'bol' } as const;

const kimlik = (n: number | null): string | null => (n === null ? null : String(n));
const zamanMs = (iso: string | null): number | null => {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
};

// Adım kimliği malzeme ve OP numarasıdır (`<malzeme>-o<opNo>`): iki ürünün OP 10'u aynı kimliği almaz, adım taşınsa da kimlik ve statü
// değişmez (kullanıcı kararı 14.10.2026).
export const adimKimligi = (malzemeId: number | string, opNo: number): string => `${String(malzemeId)}-o${String(opNo)}`;

// 3919: emre sonradan eklenen adım (fason, otomatik GKK) emrin rotasında yoktur ve parçayı başka statüye çevirmez; parça rotadaki en yakın
// önceki adımın statüsünde kalır, yoksa döndüğünde ham malzemeyle aynı görünür. Adım rotadaysa ya da önünde rota adımı yoksa null.
export function rotadaOlmayanAdiminOncesi(belge: unknown, malzemeNo: number, opNo: number): number | null {
  const ham = nesne(nesne(nesne(belge)?.['routes'])?.[String(malzemeNo)])?.['steps'];
  if (!Array.isArray(ham)) return null;
  const onek = `${String(malzemeNo)}-o`;
  const oplar = ham.map(nesne).map((a) => a?.['id']).filter(metinMi)
    .filter((id) => id.startsWith(onek) && /^\d+$/.test(id.slice(onek.length))).map((id) => Number(id.slice(onek.length)));
  if (oplar.includes(opNo)) return null;
  const onceki = oplar.filter((x) => x < opNo);
  return onceki.length === 0 ? null : Math.max(...onceki);
}

// 4481: rota yeniden dizilince açık emir kendi OP numarasını korur (3250 b); emrin OP 20'si rotanın OP 10'u olabilir. Emirdeki adım rotada
// iş emrinin operasyon kimliğiyle bulunur. Kimliği olmayan adım aynı numaralı rota adımıdır, o numara emirde kimlikli başka bir adımın değilse
// (rotayiEmreCevir ile aynı eşleme). Rotada karşılığı olmayan adımda (emre eklenen fason, GKK; rotadan kalkmış başlamış adım) emirde ondan
// önceki en yakın eşleşen adımın rota numarası 'onceki' olarak döner, yoksa null. Adım emirde yoksa null: çağıran numarayla okur.
// Her adım kendi revizyonunda aranır: rota emre yeniden uygulanınca sayılmış parça eski revizyonun hâlinde kalır (statuRevizyonlari). Dönen
// revizyon, bulunan adımın revizyonudur.
export type EmirAdimiRotada = { tur: 'rota'; opNo: number; revizyonId: number } | { tur: 'onceki'; opNo: number; revizyonId: number } | { tur: 'onceki'; opNo: null; revizyonId: null };
export interface EmirAdimininBagi { opNo: number; operasyonId: number | null; revizyonId: number | null }
export type RevizyonAdimlari = ReadonlyMap<number, readonly { opNo: number; operasyonId: number | null }[]>;
type RotaYeri = { opNo: number; revizyonId: number };
function rotadakiYeri(emir: readonly EmirAdimininBagi[], rotalar: RevizyonAdimlari, e: EmirAdimininBagi): RotaYeri | null {
  const rota = e.revizyonId === null ? undefined : rotalar.get(e.revizyonId);
  if (rota === undefined) return null;
  const kimlikle = (id: number): number | undefined => rota.find((r) => r.operasyonId === id)?.opNo;
  const opNo = e.operasyonId !== null ? kimlikle(e.operasyonId)
    : rota.some((r) => r.opNo === e.opNo) && !emir.some((x) => x.operasyonId !== null && kimlikle(x.operasyonId) === e.opNo) ? e.opNo : undefined;
  return opNo === undefined ? null : { opNo, revizyonId: e.revizyonId! };
}
// Emirde verilen adıma kadarki (kendisi hariç) en yakın rota adımı.
export function oncekiRotaAdimi(emir: readonly EmirAdimininBagi[], rotalar: RevizyonAdimlari, adimSayisi: number): EmirAdimiRotada {
  for (let j = adimSayisi - 1; j >= 0; j -= 1) {
    const y = rotadakiYeri(emir, rotalar, emir[j]!);
    if (y !== null) return { tur: 'onceki', ...y };
  }
  return { tur: 'onceki', opNo: null, revizyonId: null };
}
export function emirAdiminiRotayaCevir(emir: readonly EmirAdimininBagi[], rotalar: RevizyonAdimlari, opNo: number): EmirAdimiRotada | null {
  const i = emir.findIndex((e) => e.opNo === opNo);
  if (i < 0) return null;
  const kendi = rotadakiYeri(emir, rotalar, emir[i]!);
  return kendi !== null ? { tur: 'rota', ...kendi } : oncekiRotaAdimi(emir, rotalar, i);
}

function adimCevir(a: DurumRotaAdimi, sira: number, malzemeId: number, makineIstasyonu: ReadonlyMap<number, number>, seqOf: ReadonlyMap<number, number>): DurumRotaAdimiCikti {
  const k = a.kaynak;
  const makine = k?.tur === 'makine' ? k.id : null;
  const istasyon = k?.tur === 'istasyon' ? k.id : makine === null ? null : makineIstasyonu.get(makine) ?? null;
  const aday = a.adaylar.filter((x) => x.kaynak.tur === 'istasyon');
  return {
    id: adimKimligi(malzemeId, a.opNo),
    opNo: a.opNo,
    ...(a.operasyonId === undefined ? {} : { operasyonId: a.operasyonId }),
    seq: (sira + 1) * 10,
    opId: String(a.operasyonTipiId),
    name: a.ad,
    stationId: kimlik(istasyon),
    machineId: kimlik(makine),
    kisiId: k?.tur === 'kisi' ? String(k.id) : null,
    fasonId: k?.tur === 'fason' && k.id !== null ? String(k.id) : null,
    fason: k?.tur === 'fason',
    terminGun: a.terminGun,
    setup: metindenSayi(a.ayarSuresiDk),
    proc: metindenSayi(a.islemSuresiDk ?? a.birimSureDk),
    chg: metindenSayi(a.degisimSuresiDk),
    cycle: metindenSayi(a.birimSureDk),
    dep: BAGIMLILIK_PROTOTIP[a.bagimlilik],
    depQty: a.devirAdedi,
    rejectPct: metindenSayi(a.firePayiYuzde) ?? 0,
    split: KULLANIM_PROTOTIP[a.makineKullanimi],
    minLot: a.enKucukParca,
    resetup: a.yenidenAyar,
    // setup toplamdır (hazırlık + ayar); ayarlı adımda plan ayarcı arar (1310 a).
    hazirlik: metindenSayi(a.hazirlikDk),
    ayarli: a.ayar,
    ayarDk: metindenSayi(a.ayarDk),
    ilkParca: a.ilkParca,
    kontrolTuru: a.kontrolTuru,
    muayeneSuresiSaat: metindenSayi(a.muayeneSuresiSaat),
    kontrolDisi: a.kontrolDisi,
    fasonTuru: a.fasonTuru,
    donusKontrolu: a.donusKontrolu,
    muayene: a.muayene,
    kontrolBeklemeGun: a.kontrolBeklemeGun,
    beklemeDk: metindenSayi(a.beklemeDk),
    dal: a.dal,
    birlesen: a.birlesen,
    adetCarpani: a.adetCarpani,
    cevrimdeParca: a.cevrimdeParca,
    ...(a.ciktiYazili ? { ciktiId: kimlik(a.ciktiMalzemeId) } : {}),
    // 4248 R: varsayılan giriş ve çıkış yeri; yoksa alan yok (istasyonun yeri, ekran göndermez, sunucu korur).
    ...(a.girisKonumId === null ? {} : { girisYeriId: String(a.girisKonumId) }),
    ...(a.cikisKonumId === null ? {} : { cikisYeriId: String(a.cikisKonumId) }),
    onculler: a.onculler === null ? null : a.onculler.flatMap((o) => {
      const seq = seqOf.get(o.opNo);
      return seq === undefined ? [] : [{ seq, tur: o.tur }];
    }),
    alts: aday.map((x) => String(x.kaynak.id)),
    altTimes: Object.fromEntries(aday.map((x) => [String(x.kaynak.id), { setup: metindenSayi(x.ayarSuresiDk), cycle: metindenSayi(x.birimSureDk) }])),
    digerAdaylar: a.adaylar.filter((x) => x.kaynak.tur !== 'istasyon').map((x) => ({
      tur: x.kaynak.tur === 'kisi' ? 'kisi' as const : 'makine' as const,
      id: String(x.kaynak.id),
      setup: metindenSayi(x.ayarSuresiDk),
      proc: metindenSayi(x.islemSuresiDk ?? x.birimSureDk),
      chg: metindenSayi(x.degisimSuresiDk),
      cycle: metindenSayi(x.birimSureDk),
    })),
    // Miktar ve fire rota tablosunda boş olamaz (rota_bileseni_miktar, rota_yan_urunu_miktar): sıfır yedeği yazılmaz (B-2484-6).
    ins: a.bilesenler.map((b) => ({ itemId: String(b.malzemeId), qty: Number(b.miktar), scrap: Number(b.fireYuzde) })),
    outs: a.yanUrunler.map((y) => ({ itemId: String(y.malzemeId), qty: Number(y.miktar), kind: 'yan' as const })),
  };
}

// 3320 a (Risk K2): çıktısı rota modülünde hiç yazılmamış revizyonun eski çıktı kartı (recete_rota_adim_bagi) ekrana adımın çıktısı olarak
// konur; ekran kaydedince seçim rota modülüne açıkça yazılır, eski bağ kaybolmaz. Çıktısı yazılmış revizyon ve son adım değişmez.
export function eskiCiktilariYerlestir<R extends DurumRotaRevizyonuGirdisi>(revizyonlar: readonly R[], baglar: readonly AdimBagiSatiri[]): R[] {
  const bag = new Map(baglar.flatMap((b) => (b.ciktiMalzemeId === null ? [] : [[`${String(b.revizyonId)}:${String(b.opNo)}`, b.ciktiMalzemeId] as const])));
  if (bag.size === 0) return [...revizyonlar];
  return revizyonlar.map((r) => {
    if (r.adimlar.some((a) => a.ciktiYazili)) return r;
    const son = r.adimlar.length - 1;
    return { ...r, adimlar: r.adimlar.map((a, i) => {
      const k = i === son ? undefined : bag.get(`${String(r.id)}:${String(a.opNo)}`);
      return k === undefined ? a : { ...a, ciktiMalzemeId: k, ciktiYazili: true };
    }) };
  });
}

// Prototip adım sırasını `seq` ile tutar ve sürükleyince 10, 20, 30... diye yeniden numaralar: `seq` adımın sırasıdır, adımın kimliği
// sunucudaki OP numarasıdır (`opNo`, adım kimliği `<malzeme>-o<opNo>`). Sıra revizyonların verildiği sıradır. Yürürlükteki revizyonun rotası `routes` olur; yürürlüğü olmayan ürünün kaydı yoktur.
export function rotaDilimiCevir(
  revizyonlar: readonly DurumRotaRevizyonuGirdisi[],
  makineIstasyonu: ReadonlyMap<number, number>,
): { routes: Record<string, DurumRotaRevizyonu['data']>; routeRevs: DurumRotaRevizyonu[] } {
  const routes: Record<string, DurumRotaRevizyonu['data']> = {};
  const routeRevs: DurumRotaRevizyonu[] = [];
  for (const r of revizyonlar) {
    const status = REVIZYON_DURUMU_PROTOTIP[r.durum];
    if (status === null) continue;
    const seqOf = new Map(r.adimlar.map((a, i) => [a.opNo, (i + 1) * 10]));
    const data = { base: null, steps: r.adimlar.map((a, i) => adimCevir(a, i, r.malzemeId, makineIstasyonu, seqOf)) };
    routeRevs.push({
      id: String(r.id), itemId: String(r.malzemeId), no: r.harf, status, surum: r.surum, note: r.aciklama ?? '',
      created: zamanMs(r.acilma) ?? 0, approvedAt: zamanMs(r.yururlugeAlma ?? r.onaylama), geriGondermeNedeni: r.geriGondermeNedeni,
      rotaId: String(r.rotaId), rotaStandart: r.rotaStandart, data,
    });
    // `routes` ürünün Standart rotasıdır (plan ve sayım onu okur); öteki rotaların revizyonları yalnız routeRevs'te durur (3247 a).
    if (status === 'yururlukte' && r.rotaStandart) routes[String(r.malzemeId)] = data;
  }
  return { routes, routeRevs };
}

// Birim maliyetler (kart #1187): finansın kayıtları prototipin kimlik metinleriyle anahtarlanır. Kaydı olmayan kalem haritada yoktur.
export type MaliyetKayitlari = ReadonlyMap<number, DurumMaliyeti['kisi'][string]>;
const maliyetHaritasi = (k: MaliyetKayitlari): DurumMaliyeti['kisi'] =>
  Object.fromEntries([...k].map(([id, g]) => [String(id), { birimMaliyet: g.birimMaliyet, paraBirimi: g.paraBirimi, surum: g.surum }]));
// 4675, 4897: malzemede geçerli birim fiyat (Finans, yoksa kg fiyatı, yoksa son alış) TL olarak yazılır. Sürüm yalnız Finans kaydınındır. Kuru olmayan dövizli
// Finans kaydı, yerine geçecek fiyat da yoksa kendi para birimiyle kalır.
export type GecerliFiyatlar = ReadonlyMap<number, { tryBirimFiyati: string | null; kaynak: 'finans' | 'satin-alma' | 'son-alis' | 'musteri' | null; alisGunu?: string }>;
export function malzemeMaliyetHaritasi(finans: MaliyetKayitlari, fiyatlar: GecerliFiyatlar): DurumMaliyeti['malzeme'] {
  const sonuc: DurumMaliyeti['malzeme'] = maliyetHaritasi(finans);
  for (const [no, f] of fiyatlar) {
    if (f.tryBirimFiyati === null || f.kaynak === null) continue;
    sonuc[String(no)] = {
      birimMaliyet: f.tryBirimFiyati, paraBirimi: 'TRY', surum: finans.get(no)?.surum ?? null, kaynak: f.kaynak,
      ...(f.alisGunu === undefined ? {} : { alisGunu: f.alisGunu }),
    };
  }
  return sonuc;
}
export function maliyetCevir(
  malzeme: DurumMaliyeti['malzeme'], istasyon: MaliyetKayitlari, kisi: MaliyetKayitlari, yazabilir: boolean,
): DurumMaliyeti {
  return { yazabilir, malzeme, istasyon: maliyetHaritasi(istasyon), kisi: maliyetHaritasi(kisi) };
}

// Genel aramanın rota kaynağı (kart #1241): yalnız yürürlükte rotası olan kalem sonuçtur. Kodu tam tutan önce, sonra koddan
// başlayan, sonra öteki (malzemelerin verdiği sıra korunur). Sonuç kalemin "Ürün ve rotalar" bölümünü o kalem seçili açar.
export interface RotaAramaAdayi { id: number; kod: string; ad: string | null }
export interface RotaAramaSonucu { anahtar: string; baslik: string; aciklama: string | null; yol: `/${string}` }
export function rotaAramaSonuclari(
  adaylar: readonly RotaAramaAdayi[], rotaHarfi: ReadonlyMap<number, string>, metin: string, sinir: number,
): RotaAramaSonucu[] {
  // Türkçe harf farkı genel aramanın sadeleştirmesiyle kalkar ("mil" yazan "MIL-..." kodunu tam tutmuş sayılır).
  const sade = (x: string): string => aramaSade(x.trim());
  const m = sade(metin);
  const derece = (kod: string): number => { const k = sade(kod); return k === m ? 0 : k.startsWith(m) ? 1 : 2; };
  return adaylar
    .filter((a) => rotaHarfi.has(a.id))
    .map((a, sira) => ({ a, sira, d: derece(a.kod) }))
    .sort((x, y) => x.d - y.d || x.sira - y.sira)
    .slice(0, Math.max(0, sinir))
    .map(({ a }) => ({
      anahtar: String(a.id),
      baslik: a.kod,
      aciklama: [a.ad?.trim() ?? '', `Rota ${rotaHarfi.get(a.id) ?? ''} · yürürlükte`].filter((p) => p !== '').join(' · '),
      yol: `/recete-rota/schema?kayit=${String(a.id)}`,
    }));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Emir malzeme ihtiyacı (2486-8, B-2484-3; 461 b): ekranın kuralı sunucuda. Emirler plan sırasıyla (başlamış önce, sonra öncelik, teslim,
// açılış) açılır; serbest stok ve ara adım stoğu emirlere bu sırayla paylaştırılır. Kökte brüt emrin kendi iş emri kopyasındandır
// (uretim-emirleri malzemeIhtiyaci: emrin adedi, adım düzenlemesi, dal firesi, kol); emre verilmiş net sarf malzeme başına düşülür (plan
// malzeme ihtiyacıyla aynı kural). Ara adım stoğu (ürünün kendi rota adımının statüsünde bekleyen) sonraki adımın girdisini karşılar, o adım
// ve öncekiler o kadar az üretir; kolu olan ya da kol olan emirde kullanılmaz (ekranla aynı). Çok katmanlı emirde düğüm ürünü emrin içinde
// üretilir: kopyadaki bileşen olarak yeniden açılmaz. Kök altındaki yarı mamul yürürlükteki rotasından açılır (ekranın kuralı).
type IhtiyacDurumu = Pick<ReceteRotaDurumCevabi, 'items' | 'routes' | 'routeRevs' | 'emirler'>;
type IhtiyacEmri = NonNullable<ReceteRotaDurumCevabi['emirler']>['orders'][number];
type IhtiyacAdimi = NonNullable<ReceteRotaDurumCevabi['routes']>[string]['steps'][number];
export interface IhtiyacGirdisi {
  durum: IhtiyacDurumu;
  // Emir kaydı (kayitNo) başına kopyanın brüt satırları; kopyası olmayan emirde null.
  kopyalar: ReadonlyMap<number, readonly { malzemeNo: number; opNo: number; brut: string }[] | null>;
  sarflar: readonly { emirId: number; malzemeId: number; miktar: string }[];
  // Ara adım stoğu, anahtar `<ürün>|<adım kimliği>`; stok okunamıyorsa boş.
  araStok: ReadonlyMap<string, number>;
  // 5026: açık işlerin çıktı kartı ürettiği adımlar (surec-kurallar.ts); stok okunamıyorsa yok.
  kartUretimi?: { satirlar: readonly { emirId: number; opNo: number; kartNo: number; uretilen: number; elde: number; disaridan: number; bitti: boolean }[]; ara: readonly { malzemeNo: number; opNo: number; miktar: number }[]; belirsiz: ReadonlySet<number> };
  // 5459: kart stoklarının içinden müşterilerin payı ve işlerin tek müşterisi; stok okunamıyorsa yok.
  musteriArzi?: { arzlar: readonly IhtiyacMusteriArzi[]; musteriler: ReadonlyMap<number, number> };
}
export interface IhtiyacMusteriArzi { malzemeId: number; firmaId: number; serbest: number; disarida: number }
export interface IhtiyacHamSatiri { malzemeNo: number; brut: number; verilen: number; stoktan: number; disaridan: number; alinacak: number }
export interface EmirIhtiyacSonucu { emirId: number; hammadde: IhtiyacHamSatiri[]; yanUrun: { malzemeNo: number; miktar: number }[]; uyarilar: string[] }

const IHTIYAC_EPS = 1e-9;
export const KOPYA_OKUNAMADI = 'Emrin iş emri kopyası okunamadı; malzeme ihtiyacı hesaplanmadı.';
const yuvarla6 = (x: number): number => Math.round(x * 1e6) / 1e6;
const plandaMi = (o: IhtiyacEmri): boolean => o.status === 'serbest' || o.status === 'uretimde';
const siraliAdimlar = (adimlar: readonly IhtiyacAdimi[]): IhtiyacAdimi[] => [...adimlar].sort((a, b) => a.seq - b.seq);
const kolIcinde = (kol: { n: number; m: number }, j: number): boolean => j >= kol.n && j <= kol.m - 2;
// Ayrı ilerleyen kolun m'si adım sayısı + 1'dir (katılma adımı yok); kol en az bir adım yapar.
const kolAraligiGecerli = (n: number, m: number, adimSayisi: number): boolean => n >= 0 && m - n >= 2 && m <= adimSayisi + 1;

// Adımın yapacağı miktar çarpanı (ürün başına): rota modülünün adım miktarı kuralı (rota/disari adimMiktarlari, 2486-1). Adım kendisinin ve
// ardıllarının ret payıyla büyür; dallı rotada bir dalın reti paralel dalı büyütmez. Ret en çok %95 sayılır.
const ROTA_BAGIMLILIGI = { bagimli: 'bekleyen', ortulu: 'akisli', bagimsiz: 'bagimsiz' } as const;
export function adimRetCarpanlari(adimlar: readonly (Pick<IhtiyacAdimi, 'rejectPct' | 'opNo'> & Partial<Pick<IhtiyacAdimi, 'dep' | 'dal' | 'birlesen'>>)[]): number[] {
  const m = adimMiktarlari(adimlar.map((a) => ({
    opNo: a.opNo, firePayiYuzde: Math.min(95, Math.max(0, a.rejectPct || 0)), bagimlilik: ROTA_BAGIMLILIGI[a.dep ?? 'bagimli'], dal: a.dal ?? null, birlesen: a.birlesen ?? [],
  })), 1);
  return adimlar.map((a) => m.get(a.opNo) ?? 1);
}
const dalliMi = (adimlar: readonly IhtiyacAdimi[]): boolean => adimlar.some((a) => (a.dal ?? null) !== null || (a.birlesen?.length ?? 0) > 0);

export function ihtiyacPlanSirasi(e: NonNullable<IhtiyacDurumu['emirler']>): IhtiyacEmri[] {
  // opStatus ve opProg biten emirlerin adımlarını da taşır ve geçmişle büyür: bir kez taranır, sıralama içinde taranmaz.
  const emirKimligi = (anahtar: string): string => anahtar.slice(0, anahtar.indexOf('|'));
  const baslamis = new Set(Object.keys(e.opStatus).map(emirKimligi));
  for (const [k, v] of Object.entries(e.opProg)) if (v > IHTIYAC_EPS) baslamis.add(emirKimligi(k));
  return e.orders.filter(plandaMi).sort((a, b) =>
    Number(baslamis.has(b.id)) - Number(baslamis.has(a.id)) || a.priority - b.priority || String(a.due).localeCompare(String(b.due)) || a.created - b.created);
}

// Ara adım havuzu: statünün kaynak adımı `<ürün no>-o<OP>`; ürünü yazmayan eski biçim sayılmaz. Statünün stoğu hangi kartta görünürse toplanır.
export function araStokHavuzuKur(statuler: readonly { id: number; kaynakAdim: string }[], stoklar: readonly { statuId: number; miktar: string }[]): Map<string, number> {
  const anahtar = new Map<number, string>();
  for (const s of statuler) { const m = /^(\d+)-(o\d+)$/.exec(s.kaynakAdim); if (m) anahtar.set(s.id, `${m[1] ?? ''}|${m[1] ?? ''}-${m[2] ?? ''}`); }
  const havuz = new Map<string, number>();
  for (const x of stoklar) {
    const a = anahtar.get(x.statuId);
    const q = Number(x.miktar);
    if (a !== undefined && Number.isFinite(q) && q > IHTIYAC_EPS) havuz.set(a, (havuz.get(a) ?? 0) + q);
  }
  return havuz;
}

// 5459: müşterinin malı ortak havuzda değildir; yalnız onun işine, havuzdan önce verilir (önce dışarıdaki). Ortak havuz bizimkidir.
export function emirMalzemeIhtiyaclari(g: IhtiyacGirdisi): EmirIhtiyacSonucu[] {
  const d = g.durum;
  const malzeme = new Map((d.items ?? []).map((i) => [i.id, i]));
  const onlarin = (alan: 'serbest' | 'disarida', id: string): number => (g.musteriArzi?.arzlar ?? []).reduce((t, x) => (String(x.malzemeId) === id ? t + x[alan] : t), 0);
  const havuz = new Map<string, number>((d.items ?? []).map((i) => [i.id, Math.max(0, (i.stock ?? 0) + (i.disarida ?? 0) - onlarin('serbest', i.id) - onlarin('disarida', i.id))]));
  const musteriKalani = (g.musteriArzi?.arzlar ?? []).map((x) => ({ ...x }));
  const musteridenDus = (emirId: number, id: string, miktar: number): { stoktan: number; disaridan: number } => {
    const firma = g.musteriArzi?.musteriler.get(emirId);
    const l = firma === undefined ? undefined : musteriKalani.find((x) => x.firmaId === firma && String(x.malzemeId) === id);
    if (l === undefined) return { stoktan: 0, disaridan: 0 };
    const disaridan = Math.min(l.disarida, miktar), serbestten = Math.min(l.serbest, miktar - disaridan);
    l.disarida -= disaridan;
    l.serbest -= serbestten;
    return { stoktan: disaridan + serbestten, disaridan };
  };
  // 4889: işlerin fasondaki malzemesi havuzun ilk harcanan kısmıdır; ne kadarının oradan geldiği satırda yazar.
  const disHavuz = new Map<string, number>((d.items ?? []).flatMap((i) => (i.disarida === undefined ? [] : [[i.id, Math.max(0, i.disarida - onlarin('disarida', i.id))] as const])));
  const havuzdanDus = (id: string, eldeki: number, miktar: number): number => {
    const disHavuzdan = Math.min(disHavuz.get(id) ?? 0, eldeki, miktar);
    if (disHavuzdan > IHTIYAC_EPS) disHavuz.set(id, (disHavuz.get(id) ?? 0) - disHavuzdan);
    havuz.set(id, eldeki - miktar);
    return disHavuzdan;
  };
  // Açık işin yapıp kullanmadığı kart hazır stok sayılmaz: malzemesi zaten verilendedir. Miktarı hesaplanamayan işin ürettiği kart hiç sayılmaz.
  const kartUretimi = g.kartUretimi?.satirlar ?? [];
  const disaridan = new Map<string, number>();
  const kartIsi = (emirId: number, opNo: number): string => `${String(emirId)}|${String(opNo)}`;
  for (const kartNo of new Set(kartUretimi.map((x) => x.kartNo))) {
    const l = kartUretimi.filter((x) => x.kartNo === kartNo);
    const stok = havuz.get(String(kartNo)) ?? 0;
    const elde = l.reduce((t, x) => t + x.elde, 0);
    havuz.set(String(kartNo), Math.max(0, stok - elde));
    // İşin yapmadan kullandığı kart sahipsizse yeniden istenmez; başka açık işin yaptığıysa (stokta o kadar eksik) malzemesi yine gerekir.
    let baskasinin = Math.max(0, elde - stok);
    for (const x of l) {
      const kendi = Math.min(baskasinin, x.disaridan);
      baskasinin -= kendi;
      disaridan.set(kartIsi(x.emirId, x.opNo), x.disaridan - kendi);
    }
  }
  for (const kartNo of g.kartUretimi?.belirsiz ?? []) havuz.set(String(kartNo), 0);
  const araHavuz = new Map(g.araStok);
  for (const x of g.kartUretimi?.ara ?? []) {
    const a = `${String(x.malzemeNo)}|${String(x.malzemeNo)}-o${String(x.opNo)}`;
    if (araHavuz.has(a)) araHavuz.set(a, Math.max(0, (araHavuz.get(a) ?? 0) - x.miktar));
  }
  const sira = d.emirler ? ihtiyacPlanSirasi(d.emirler) : [];
  const revizyonu = (o: IhtiyacEmri) => (o.rev === null ? null
    : (d.routeRevs ?? []).find((r) => r.itemId === o.itemId && r.id === o.rev && (r.status === 'yururlukte' || r.status === 'onayli')) ?? null);
  const sonuc: EmirIhtiyacSonucu[] = [];

  for (const o of sira) {
    const ham = new Map<string, IhtiyacHamSatiri>();
    const yan = new Map<string, number>();
    const uyarilar: string[] = [];
    const uyar = (m: string) => { if (!uyarilar.includes(m)) uyarilar.push(m); };
    const hamaYaz = (id: string, brut: number, verilen: number, stoktan: number, disaridan: number, alinacak: number) => {
      const e = ham.get(id) ?? { malzemeNo: Number(id), brut: 0, verilen: 0, stoktan: 0, disaridan: 0, alinacak: 0 };
      e.brut += brut; e.verilen += verilen; e.stoktan += stoktan; e.disaridan += disaridan; e.alinacak += alinacak;
      ham.set(id, e);
    };

    // Kök altı: stoktan netleşir, rotası varsa yürürlükteki rotasından açılır (ekranın patlat kuralı, kok=false).
    const alt = (urunId: string, miktar: number, verilen: number, yol: readonly string[]): void => {
      const kart = malzeme.get(urunId);
      if (yol.includes(urunId)) { uyar(`${kart?.code ?? urunId} kendi akışında tekrar kullanılıyor (döngü).`); return; }
      const ihtiyac = Math.max(0, miktar - verilen);
      const eldeki = havuz.get(urunId) ?? 0;
      const musteriden = musteridenDus(o.kayitNo, urunId, ihtiyac);
      const havuzdan = Math.min(eldeki, ihtiyac - musteriden.stoktan);
      const stoktan = musteriden.stoktan + havuzdan;
      const disaridan = musteriden.disaridan + (havuzdan > IHTIYAC_EPS ? havuzdanDus(urunId, eldeki, havuzdan) : 0);
      const net = ihtiyac - stoktan;
      const ss = kart !== undefined && kart.type !== 'ham' ? d.routes?.[urunId]?.steps ?? null : null;
      if (ss === null || ss.length === 0) {
        hamaYaz(urunId, miktar, Math.min(verilen, miktar), stoktan, disaridan, net);
        if (kart && kart.type !== 'ham' && kart.type !== 'sarf') uyar(`${kart.code} ${kart.name}: rotası yok, satın alınan parça gibi hesaplandı.`);
        return;
      }
      if (net <= IHTIYAC_EPS) return;
      const sirali = siraliAdimlar(ss);
      const fs = adimRetCarpanlari(sirali);
      const yapilacak = sirali.map((_, j) => net * (fs[j] ?? 1));
      araStokDus(urunId, sirali, yapilacak);
      sirali.forEach((s, j) => {
        const carpan = yapilacak[j] ?? 0;
        for (const x of s.ins) alt(x.itemId, carpan * x.qty * (1 + (x.scrap || 0) / 100), 0, [...yol, urunId]);
        for (const c of s.outs) yan.set(c.itemId, (yan.get(c.itemId) ?? 0) + carpan * c.qty);
      });
    };
    // Ara stok son adımdan geriye: adımın çıktısı olarak bekleyen sonraki adımın girdisini karşılar. Çıktısı kart olan adımda (3320 a)
    // bekleyen, kartın serbest stoğudur; aynı havuzdan düşülür ki kart başka yerde de girense iki kez sayılmasın.
    // Dallı rotada ara stok düşülmez: geri yürüyüş tek hattır (VARSAYIM, ekranla aynı kapsam).
    // Kökte emrin yaptığı ve dışarıdan kullandığı kart bilinir: sahipsiz stok yalnız yapılmamış kısmı karşılar.
    const araStokDus = (urunId: string, sirali: readonly IhtiyacAdimi[], yapilacak: number[], emirId: number | null = null): void => {
      if (dalliMi(sirali) || (araHavuz.size === 0 && !sirali.some((x) => (x.ciktiId ?? null) !== null))) return;
      for (let k = sirali.length - 2; k >= 0; k--) {
        const kart = sirali[k]?.ciktiId ?? null;
        const kaynak = kart === null ? araHavuz : havuz;
        const a = kart ?? `${urunId}|${sirali[k]?.id ?? ''}`;
        const is = kart === null || emirId === null ? undefined : kartUretimi.find((x) => x.emirId === emirId && x.opNo === sirali[k]?.opNo);
        const kullanilmis = is === undefined ? 0 : Math.min(yapilacak[k + 1] ?? 0, disaridan.get(kartIsi(is.emirId, is.opNo)) ?? 0);
        const yapilmamis = is?.bitti === true ? 0 : Math.max(0, (yapilacak[k + 1] ?? 0) - (is?.uretilen ?? 0) - kullanilmis);
        const stoktan = Math.min(kaynak.get(a) ?? 0, yapilmamis);
        if (stoktan > IHTIYAC_EPS) { if (kart === null) araHavuz.set(a, (araHavuz.get(a) ?? 0) - stoktan); else havuzdanDus(kart, havuz.get(kart) ?? 0, stoktan); }
        const kullan = kullanilmis + stoktan;
        const ret = Math.min(0.95, Math.max(0, (sirali[k]?.rejectPct ?? 0) / 100));
        yapilacak[k] = Math.max(0, (yapilacak[k + 1] ?? 0) - Math.max(0, kullan)) / (1 - ret);
      }
    };

    const kopya = g.kopyalar.get(o.kayitNo) ?? null;
    const adimlar = o.rotasiz ? [] : (revizyonu(o)?.data ?? d.routes?.[o.itemId])?.steps ?? [];
    const sirali = siraliAdimlar(adimlar);
    const n = sirali.length;
    // Bölmede emrin adedi kolun adedi kadar düşer (uretim-emirleri kilitliEmriBol); kolun yapmadığı adımları (bölünmeden önce, katıldıktan
    // sonra) emir kolun adedi kadar fazla yapar. Sahibinin malzeme kuralıyla aynı (uretim-emirleri malzemeIhtiyaci, tasinan).
    const kollar = o.qty > 0 ? sira.filter((k) => k.parentId === o.id && k.kol !== null && kolAraligiGecerli(k.kol.n, k.kol.m, n) && k.qty > 0) : [];
    // Koldan bölünen torunun adedi de koldan düşmüştür; kolun yapmadığı adımda kol alt ağacıyla sayılır (sahibinde dogrudanAltPartiler toplamı).
    const agacAdedi = (k: IhtiyacEmri, yol: readonly string[] = []): number => (yol.includes(k.id) ? 0
      : k.qty + sira.filter((t) => t.parentId === k.id && t.qty > 0).reduce((t, x) => t + agacAdedi(x, [...yol, k.id]), 0));
    const olcek = (j: number) => kollar.reduce((f, k) => (k.kol && !kolIcinde(k.kol, j) ? f + agacAdedi(k) / o.qty : f), 1);
    let tut: ((j: number) => number) | null = kollar.length ? olcek : null;
    if (o.kol !== null && o.parentId !== null) {
      const kol = o.kol;
      tut = kolAraligiGecerli(kol.n, kol.m, n) ? (j) => (kolIcinde(kol, j) ? olcek(j) : 0) : () => 0;
    }
    // Ara stok kökte adım oranıyla uygulanır: adımın yapacağı miktar azaldıkça o adımın kopyadaki bileşeni de aynı oranda azalır.
    const tam = sirali.map((_, j) => o.qty * (adimRetCarpanlari(sirali)[j] ?? 1));
    const azalan = [...tam];
    if (tut === null) araStokDus(o.itemId, sirali, azalan, o.kayitNo);
    const oran = new Map(sirali.map((s, j) => [s.opNo, (tam[j] ?? 0) > IHTIYAC_EPS ? (azalan[j] ?? 0) / (tam[j] ?? 1) : 1]));
    sirali.forEach((s, j) => {
      const kf = tut ? tut(j) : 1;
      for (const c of s.outs) if (kf > IHTIYAC_EPS) yan.set(c.itemId, (yan.get(c.itemId) ?? 0) + (azalan[j] ?? 0) * kf * c.qty);
    });
    if (kopya === null) {
      if (n > 0) uyar(KOPYA_OKUNAMADI);
    } else {
      const dugumUrunu = new Set((o.dugumler ?? []).map((x) => x.itemId));
      const kok = new Map<string, { brut: number; ilkOp: number }>();
      for (const s of kopya) {
        const id = String(s.malzemeNo);
        if (dugumUrunu.has(id)) continue;
        const e = kok.get(id) ?? { brut: 0, ilkOp: s.opNo };
        e.brut += Number(s.brut) * (oran.get(s.opNo) ?? 1);
        e.ilkOp = Math.min(e.ilkOp, s.opNo);
        kok.set(id, e);
      }
      const verilen = (id: string) => g.sarflar.filter((x) => x.emirId === o.kayitNo && String(x.malzemeId) === id).reduce((t, x) => t + (Number(x.miktar) || 0), 0);
      for (const [id, e] of [...kok].sort((a, b) => a[1].ilkOp - b[1].ilkOp || Number(a[0]) - Number(b[0]))) {
        if (e.brut > IHTIYAC_EPS) alt(id, e.brut, Math.max(0, verilen(id)), [o.itemId]);
      }
    }
    sonuc.push({
      emirId: o.kayitNo,
      hammadde: [...ham.values()].map((e) => ({ ...e, brut: yuvarla6(e.brut), verilen: yuvarla6(e.verilen), stoktan: yuvarla6(e.stoktan), disaridan: yuvarla6(e.disaridan), alinacak: yuvarla6(e.alinacak) })),
      yanUrun: [...yan].map(([id, m]) => ({ malzemeNo: Number(id), miktar: yuvarla6(m) })),
      uyarilar,
    });
  }
  return sonuc;
}
