import { ECN_BOLUMLERI, KURUL_BIRIMLERI, KURUL_BIRIM_ADLARI, KURUL_BIRIM_ISLEMLERI, HEDEF_IS_GUNU, ETKI_DEGERI_ADLARI, kapatilabilirMi, KARAR_KODLARI, MRB_KODLARI, OGE_TURU_ADLARI, TEKIL_OGE_TURLERI, mrbKarariMi, onerilenSinif } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type {
  Aciliyet, Cevap, EcnBolumu, EmirDurumu, GorevIslemi, HatAsamasi, EtkiAnalizi, FaiTuru, Gecerlilik, KapanisKosulu, KurulBirimi, KurulHakki, KurulHali, KurulKarari, KararHedefi, KararKodu, KararModu, KosulHali, OgeTuru, Sinif,
  BelgeUyumHali, SiniflandirmaSorusu, TalepDurumu, UyumHali,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';

type DegisiklikYonetimiIslemi = (typeof DEGISIKLIK_YONETIMI_ISLEMLERI)[number];

// İş kuralları DY numarasıyla KURAL-TEST.md'de testine bağlıdır. Veritabanı ve saat yok: bugün çağırandan gelir.

export type Cevaplar = Readonly<Record<SiniflandirmaSorusu, Cevap | null>>;

// DY-1: sınıf önerisi sözleşmededir (onerilenSinif; istemci de onu kullanır). 'planlama' çıkarsa talep gerekmez (1120 a).
export const talepGerekmezMi = (c: Cevaplar): boolean => onerilenSinif(c) === 'planlama';

export const PARAMETRE_ILETISI = 'Yalnız süre veya tezgâh tercihi değişiyorsa değişiklik talebi gerekmez; bu bir planlama parametresidir.';

// DY-2: talep ve emir adımları yalnız sıradaki durumda yapılır. Anahtar adım, değer başlangıç durumu.
export const TALEP_ADIMLARI = {
  siniflandir: 'gonderildi', etkiAnalizi: 'analizde', ccb: 'ccb_bekliyor', musteriOnayi: 'musteri_onayi_bekliyor', emirAc: 'onaylandi',
} as const satisfies Record<string, TalepDurumu>;
export const EMIR_ADIMLARI = {
  taslakAc: ['acik'], kalemKaydet: ['revizyon_hazirlaniyor'], yayinaGonder: ['revizyon_hazirlaniyor'], geriGonder: ['yayina_hazir'],
  yayinla: ['yayina_hazir'], karar: ['karar'], faiOnayla: ['karar', 'uygulamada'], kapat: ['dogrulama'],
} as const satisfies Record<string, readonly EmirDurumu[]>;

export function talepAdimiUygunMu(adim: keyof typeof TALEP_ADIMLARI, durum: TalepDurumu): boolean {
  return TALEP_ADIMLARI[adim] === durum;
}
export function emirAdimiUygunMu(adim: keyof typeof EMIR_ADIMLARI, durum: EmirDurumu): boolean {
  return (EMIR_ADIMLARI[adim] as readonly EmirDurumu[]).includes(durum);
}

// DY-3 (1122 a): talebi açan kişi kendi talebine kurul imzası veremez (görevler ayrılığı).
export const kendiTalebiMi = (acanKisiId: number, kisiId: number): boolean => acanKisiId === kisiId;

// DY-4: etki analizindeki ilk parça şartı sınıftan gelir.
export function faiGereksinimi(sinif: Sinif): EtkiAnalizi['fai'] {
  return sinif === 'D1' ? 'tam_ve_kismi' : sinif === 'P1' ? 'kismi' : 'gerekmez';
}

// DY-5: CCB onayından sonra müşteri onayı D1'de istenir; müşteri yetkisini veren bağ yoksa (null) güvenli yön seçilir, istenir.
export const musteriOnayiIstenirMi = (sinif: Sinif, musteriOnayiGerekir: boolean | null): boolean =>
  sinif === 'D1' && musteriOnayiGerekir !== false;

// DY-6: değiştirilebilirlik iki yönde evet değilse yeni parça numarası gerekir; yalnız tasarım sınıfında sorulur. Cevap eksikse bilinmez.
export function yeniParcaNoGerekirMi(sinif: Sinif, eskiYeniye: Cevap | null, yeniEskiye: Cevap | null): boolean | null {
  if (sinif === 'P1' || sinif === 'P2') return false;
  if (eskiYeniye === 'hayir' || yeniEskiye === 'hayir') return true;
  return eskiYeniye === null || yeniEskiye === null ? null : false;
}

export interface KalemTaslagi {
  malzemeAdi: string;
  eskiYeniyeUyar: Cevap | null;
  yeniEskiyeUyar: Cevap | null;
  yeniParcaNo: string | null;
  ozet: string;
}

// DY-7: yayın onayına gönderilmeden önce her kalemde özet yazılmış, tasarım sınıfında değiştirilebilirlik cevaplanmış ve gerekiyorsa
// yeni parça numarası verilmiş olmalı. İlk eksik iletiyle döner; eksik yoksa null.
export function yayinaGonderimEksigi(sinif: Sinif, kalemler: readonly KalemTaslagi[]): string | null {
  if (kalemler.length === 0) return 'Değişiklik emrinde parça yok.';
  for (const k of kalemler) {
    if (k.ozet.trim() === '') return `${k.malzemeAdi}: değişiklik özetini yazın.`;
    const gerekir = yeniParcaNoGerekirMi(sinif, k.eskiYeniyeUyar, k.yeniEskiyeUyar);
    if (gerekir === null) return `${k.malzemeAdi}: değiştirilebilirlik sorularını yanıtlayın.`;
    if (gerekir && k.yeniParcaNo === null) return `${k.malzemeAdi}: değiştirilemez değişiklik yeni parça numarası ister.`;
  }
  return null;
}

// DY-8: ilk parça şartı yayında doğar. D1'de yeni parça numarası alan kalem tam, revizyon kalemi kısmi; P1'de kısmi; D2 ve P2'de yok.
export function ilkParcaTuru(sinif: Sinif, yeniParcaNo: string | null): FaiTuru | null {
  if (sinif === 'D1') return yeniParcaNo === null ? 'kismi' : 'tam';
  return sinif === 'P1' ? 'kismi' : null;
}

// Etkilenen üretim emrinin karar için gereken özeti. Sahibi üretim emirleri modülüdür; Aşama 2'de bağlanır.
export interface EtkilenenEmir {
  durum: 'planli' | 'serbest' | 'uretimde' | 'fasonda' | 'tamamlandi';
  // En az bir adım başladı ya da bitti.
  basladi: boolean;
  donmus: boolean;
  // Emrin seri aralığı (son ürün geçerliliğindeki ürün için); yoksa null.
  seriAraligi: readonly [number, number] | null;
  // Emrin ürünü (ya da hizmet ettiği seri ürün) geçerliliğin son ürünü mü.
  sonUrunu: boolean;
  // Planlanan başlangıç; emirde yoksa null (uydurulmaz).
  baslangic: string | null;
  // Yeni rotayla termin kayıyor mu; hesaplanamıyorsa null.
  terminKayar: boolean | null;
}

export interface KararOnerisi { kod: KararKodu; mod: KararModu; gerekce: string }

// DY-9: etkilenen emir için karar önerisi (prototipteki öneri tablosu). Sıra önemlidir: seri sınırı, tarih, bitmiş, fason, başlamış, donmuş bölge.
export function emirKarariOner(sinif: Sinif, gecerlilik: Gecerlilik | null, e: EtkilenenEmir): KararOnerisi {
  const d1 = sinif === 'D1';
  const guclu = sinif === 'D1' || sinif === 'P1';
  if (gecerlilik?.tur === 'seri' && e.seriAraligi !== null && e.sonUrunu) {
    const [ilk, son] = e.seriAraligi;
    if (son < gecerlilik.ilkSeri) {
      return e.durum === 'tamamlandi'
        ? { kod: 'islem_yok', mod: d1 ? 'onayli' : 'otomatik', gerekce: 'Seriler geçerlilik başlangıcından önce.' }
        : { kod: 'eskiyle_tamamla', mod: d1 ? 'onayli' : 'otomatik', gerekce: 'Seriler geçerlilik başlangıcından önce; eski konfigürasyonda kalır.' };
    }
    if (ilk < gecerlilik.ilkSeri) return { kod: 'beklet', mod: 'mrb', gerekce: 'Seri aralığı geçerlilik sınırını kesiyor; emir bölünmeli.' };
  }
  if (gecerlilik?.tur === 'tarih' && !e.basladi && e.durum !== 'tamamlandi') {
    // Başlangıç yoksa emrin geçerlilikten önce mi sonra mı başlayacağı bilinmez: karar kişiye bırakılır.
    if (e.baslangic === null) return { kod: 'yeniden_olustur', mod: 'onayli', gerekce: 'Planlanan başlangıç yok; geçerlilik tarihine göre yeri bilinmiyor.' };
    if (e.baslangic < gecerlilik.tarih) return { kod: 'eskiyle_tamamla', mod: 'onayli', gerekce: 'Planlanan başlangıç geçerlilik tarihinden önce.' };
  }
  if (e.durum === 'tamamlandi') {
    return d1
      ? { kod: 'rework', mod: 'mrb', gerekce: 'Bitmiş ürün eski konfigürasyonda. Uygunsuzluk kararı gerekir: yeniden işlem, yedek veya hurda.' }
      : { kod: 'islem_yok', mod: sinif === 'P1' ? 'onayli' : 'otomatik', gerekce: 'Bitmiş ürün değiştirilebilir; olduğu gibi kullanılır.' };
  }
  if (e.durum === 'fasonda') {
    return guclu
      ? { kod: 'beklet', mod: 'mrb', gerekce: 'Parçalar fasonda. Dönüşte karantinaya alınır, uygunsuzluk kararı verilir.' }
      : { kod: 'eskiyle_tamamla', mod: 'onayli', gerekce: 'Fasondaki parça değiştirilebilir.' };
  }
  if (e.basladi) {
    if (d1) return { kod: 'beklet', mod: 'mrb', gerekce: 'Fiziksel parça üretildi. Uygunsuzluk kararı gerekir: yeniden işlem, sapma, yedek veya hurda.' };
    if (sinif === 'D2') return { kod: 'eskiyle_tamamla', mod: 'onayli', gerekce: 'Değiştirilebilir değişiklik; başlamış emir eski revizyonla biter.' };
    return { kod: 'kalanlari_gecir', mod: sinif === 'P1' ? 'mrb' : 'onayli', gerekce: 'Biten operasyonlar eski rotada kalır, başlamamışlar yeni rotaya geçer.' };
  }
  if (e.donmus) {
    return guclu
      ? { kod: 'yeniden_olustur', mod: 'mrb', gerekce: 'Donmuş bölge içinde; otomatik değişiklik yapılmaz.' }
      : { kod: 'eskiyle_tamamla', mod: 'onayli', gerekce: 'Donmuş bölge içinde; değiştirilebilir değişiklik eski revizyonla biter.' };
  }
  if (e.durum === 'serbest' && guclu) return { kod: 'yeniden_olustur', mod: 'onayli', gerekce: 'Serbest bırakılmış ama malzeme çekilmemiş.' };
  // Termin hesaplanamıyorsa otomatik uygulanmaz.
  if (e.terminKayar !== false) {
    return { kod: 'yeniden_olustur', mod: 'onayli', gerekce: e.terminKayar ? 'Yeni rota ile termin kayıyor.' : 'Yeni rotayla termin hesaplanamadı.' };
  }
  return { kod: 'yeniden_olustur', mod: 'otomatik', gerekce: 'Donmuş bölge dışında, fiziksel iş yok, termin kaymıyor.' };
}

// DY-10: serbest eski revizyon stoku için öneri. Değiştirilemez değişiklikte eski stok yalnız eski konfigürasyona hizmet eder (MRB).
export function stokKarariOner(sinif: Sinif): KararOnerisi {
  return sinif === 'D1'
    ? { kod: 'eski_yedek', mod: 'mrb', gerekce: 'Değiştirilemez değişiklik. Eski stok yalnızca eski konfigürasyona hizmet edebilir.' }
    : { kod: 'islem_yok', mod: 'otomatik', gerekce: 'Değiştirilebilir; stok kullanılabilir.' };
}

// 4943: kararın üretim emrine etkisi. Karar verilmeden emir atölyede durur ("beklet" karar değildir, satır karar bekler).
export type KararinEmreEtkisi = 'bekliyor' | 'hurda' | 'yeniden' | 'serbest';
export const kararinEmreEtkisi = (verilen: KararKodu | null): KararinEmreEtkisi =>
  verilen === null || verilen === 'beklet' ? 'bekliyor' : verilen === 'hurda' ? 'hurda' : verilen === 'yeniden_olustur' ? 'yeniden' : 'serbest';

// DY-46 (5411): stok kararının bağlı uygunsuzluğa etkisi. 'ayirir' uygunsuzluk açar ve lotu ayırır; 'not' yalnız önceki kararın açtığı kayda
// düşer; null uygunsuzluğu ilgilendirmez. Yeniden işlem ayırmaz: o kararla kapanan uygunsuzluğun parçası bir daha serbest kalmıyor.
export type UygunsuzlukEtkisi = 'ayirir' | 'not' | null;
export function uygunsuzlukEtkisi(hedef: KararHedefi, kod: KararKodu): UygunsuzlukEtkisi {
  if (hedef === 'partisiz_stok') return kod === 'hurda' ? 'ayirir' : null;
  if (hedef !== 'stok') return null;
  return kod === 'hurda' || kod === 'beklet' ? 'ayirir' : 'not';
}

// DY-25: açık satın alma sipariş satırı (yoldaki malzeme) için öneri (1647). Değiştirilemez değişiklikte yoldaki eski revizyon yeni
// konfigürasyona hizmet etmez: tedarikçiyle revizyon değişikliği ya da iptal MRB'de kararlaştırılır. Öteki sınıflarda olduğu gibi kullanılır.
export function siparisKarariOner(sinif: Sinif): KararOnerisi {
  return sinif === 'D1'
    ? { kod: 'beklet', mod: 'mrb', gerekce: 'Yoldaki malzeme eski revizyonda. Tedarikçiyle revizyon değişikliği ya da iptal uygunsuzluk kararıyla belirlenmeli.' }
    : { kod: 'islem_yok', mod: 'otomatik', gerekce: 'Değiştirilebilir; yoldaki malzeme kullanılabilir.' };
}

// DY-34: kurulun gördüğü etki. Emir, stok ve yoldaki malzeme kayıttan gelir; öneriler geçerlilik bilinmeden hesaplanır. Kaynağı olmayan
// bölüm (üst montaj, sahadaki birim, bitmiş seri, donmuş plan) null'dır, boş dizi uydurulmaz. Müşteri onayı yalnız D1'de sorulur (DY-5).
type Malzeme = EtkiAnalizi['ustParcalar'] extends readonly (infer M)[] | null ? M : never;
export interface EtkiVerisi {
  emirler: readonly { uretimEmriId: number; emirNo: string; malzeme: Malzeme; revizyon: string | null; adet: number; emir: EtkilenenEmir }[];
  stok: readonly { malzeme: Malzeme; revizyon: string | null; miktar: string; lotNo: string | null }[];
  siparisler: NonNullable<EtkiAnalizi['siparisler']>;
  ncProgramlari: string[] | null;
}
export type EtkiDegerlendirmesi = Required<Pick<EtkiAnalizi, 'maliyetEtkisi' | 'teslimatEtkisi' | 'etkiNotu'>>;
const EMIR_HALI_ADLARI: Readonly<Record<EtkilenenEmir['durum'], string>> = {
  planli: 'Taslak', serbest: 'Planlı', uretimde: 'Üretimde', fasonda: 'Fasonda', tamamlandi: 'Bitti',
};
export function etkiAnaliziKur(sinif: Sinif, zaman: string, v: EtkiVerisi, d: EtkiDegerlendirmesi): EtkiAnalizi {
  const emirler = v.emirler.map(({ emir, ...e }) => {
    const oneri = emirKarariOner(sinif, null, emir);
    return { ...e, durum: EMIR_HALI_ADLARI[emir.durum], donmus: null, seriAraligi: null, onerilenKod: oneri.kod, mod: oneri.mod, gerekce: oneri.gerekce };
  });
  const kurula = (oneri: KararOnerisi, adet: number): number => (oneri.mod === 'mrb' ? adet : 0);
  return {
    zaman, ustParcalar: null, emirler, sahada: null, stoktakiSeri: null, ncProgramlari: v.ncProgramlari,
    stok: v.stok.map((x) => ({ ...x, yer: null })), siparisler: [...v.siparisler],
    fai: faiGereksinimi(sinif), musteriOnayiGerekir: sinif === 'D1' ? null : false,
    mrbAdayi: emirler.filter((e) => e.mod === 'mrb').length + kurula(stokKarariOner(sinif), v.stok.length) + kurula(siparisKarariOner(sinif), v.siparisler.length),
    ...d,
  };
}
export function etkiOzeti(e: Pick<EtkiAnalizi, 'emirler' | 'stok' | 'siparisler' | 'maliyetEtkisi' | 'teslimatEtkisi'>): string {
  const etki = (d: EtkiAnalizi['maliyetEtkisi']): string => (d === undefined ? 'bilinmiyor' : ETKI_DEGERI_ADLARI[d].toLocaleLowerCase('tr'));
  return `Etki analizi: ${e.emirler?.length ?? 0} açık üretim emri, ${e.stok?.length ?? 0} stok kaydı, ${e.siparisler?.length ?? 0} açık satın alma satırı. `
    + `Maliyet etkisi ${etki(e.maliyetEtkisi)}, teslimat etkisi ${etki(e.teslimatEtkisi)}.`;
}

// DY-11: hedefe uygulanabilecek kodlar. Bitmiş emirde yeniden oluşturma ve geçirme yok; başlamış emir yeniden oluşturulmaz; yeni parça numarası
// alan kalemde kalanlar yeni revizyona geçirilemez. Stokta yalnız yedek, işlem yok, hurda ve rework, lotlu stokta ayrıca bekletme; sipariş
// satırında yalnız bekletme, işlem yok ve yedek (1647).
export function izinliKodlar(hedef: KararHedefi, emir: EtkilenenEmir | null, yeniParcaNoVar: boolean): KararKodu[] {
  if (hedef === 'siparis_satiri') return ['beklet', 'islem_yok', 'eski_yedek'];
  if (hedef === 'stok') return ['eski_yedek', 'islem_yok', 'hurda', 'rework', 'beklet'];
  if (hedef !== 'emir' || emir === null) return ['eski_yedek', 'islem_yok', 'hurda', 'rework'];
  if (emir.durum === 'tamamlandi') return ['islem_yok', 'rework', 'eski_yedek', 'hurda', 'eskiyle_tamamla_sapma'];
  const kodlar: KararKodu[] = [];
  if (!emir.basladi) kodlar.push('yeniden_olustur');
  if (emir.basladi && !yeniParcaNoVar) kodlar.push('kalanlari_gecir');
  kodlar.push('eskiyle_tamamla', 'eskiyle_tamamla_sapma', 'eski_yedek', 'hurda', 'beklet');
  return kodlar;
}

export interface KararDurumu {
  mod: KararModu;
  onerilenKod: KararKodu;
  izinliKodlar: readonly KararKodu[];
  verilenKod: KararKodu | null;
}

// DY-12 (1122 düzeltmesi): kararı hangi işlem verir. Hurda, rework, sapma, yedek ve MRB modundaki her kod mrb-karar ister.
export function kararIslemi(mod: KararModu, kod: KararKodu): Extract<DegisiklikYonetimiIslemi, 'degisiklik-yonetimi.karar-ver' | 'degisiklik-yonetimi.mrb-karar'> {
  return mrbKarariMi(mod, kod) ? 'degisiklik-yonetimi.mrb-karar' : 'degisiklik-yonetimi.karar-ver';
}

// DY-13: toplu onay yalnız MRB olmayan, bekletme olmayan ve hedefe uygulanabilen önerileri verir.
export function topluUygulanirMi(k: KararDurumu): boolean {
  return k.verilenKod === null && k.onerilenKod !== 'beklet' && !mrbKarariMi(k.mod, k.onerilenKod) && k.izinliKodlar.includes(k.onerilenKod);
}

// DY-35: değişiklik yayınlanınca kendi sayfasında yayınlanmamış yeni revizyon izlenir; yayınlanmadan ve kapandıktan sonra söylenmez.
export const yayiniIzlenirMi = (durum: EmirDurumu): boolean => durum === 'karar' || durum === 'uygulamada' || durum === 'dogrulama';

// DY-14: emir kendiliğinden ilerler: bütün kararlar verilince uygulamaya, bütün ilk parça şartları onaylanınca doğrulamaya.
export function emirIlerler(durum: EmirDurumu, kararlarTamam: boolean, faiTamam: boolean): EmirDurumu {
  let d = durum;
  if (d === 'karar' && kararlarTamam) d = 'uygulamada';
  if (d === 'uygulamada' && faiTamam) d = 'dogrulama';
  return d;
}

// asilabilir: tamam olmayan koşulun kanıtı artık oluşamaz, yönetici gerekçeyle aşabilir (DY-29). kayit: kapanış kaydına yazılan bütün liste.
export interface KosulSonucu { durum: KosulHali; ayrinti: string | null; asilabilir?: boolean; kayit?: string }
export interface KapanisGirdisi {
  kaynakBagli: boolean;
  bekleyenKarar: number;
  bekleyenFai: number;
  // Uygulandı demeyen ECN bölümü sayısı; ECN kaydı olmayan (3832 öncesi ya da yayınlanmamış) emirde null.
  bekleyenEcn: number | null;
  // Seri ve üretim kanıtı (DY-31, DY-32) kapanis-kurallari.ts'ten.
  uyumsuzSeri: KosulSonucu;
  yeniRevizyonlaUretim: KosulSonucu;
}

// DY-15: kapanış koşulları. 'eksik' de 'bilinmiyor' da kapanışı durdurur (K16 a); nedeni ayrıntıda yazar.
export function kapanisKosullari(g: KapanisGirdisi): ({ kosul: KapanisKosulu } & KosulSonucu)[] {
  const kararDurumu: KosulHali = g.bekleyenKarar > 0 ? 'eksik' : g.kaynakBagli ? 'tamam' : 'bilinmiyor';
  return [
    { kosul: 'kararlar', durum: kararDurumu, ayrinti: g.bekleyenKarar > 0 ? `${g.bekleyenKarar} karar bekliyor.` : g.kaynakBagli ? null : 'Etkilenen emir ve stok kaynağı bağlı değil.' },
    { kosul: 'fai', durum: g.bekleyenFai > 0 ? 'eksik' : 'tamam', ayrinti: g.bekleyenFai > 0 ? `${g.bekleyenFai} ilk parça onayı bekliyor.` : null },
    {
      kosul: 'ecn',
      durum: g.bekleyenEcn === null ? 'bilinmiyor' : g.bekleyenEcn > 0 ? 'eksik' : 'tamam',
      ayrinti: g.bekleyenEcn === null ? 'Bildirim kaydı yok.' : g.bekleyenEcn > 0 ? `${g.bekleyenEcn} bölüm uygulamayı teyit etmedi.` : null,
      asilabilir: g.bekleyenEcn !== 0,
    },
    { kosul: 'uyumsuz_seri', ...g.uyumsuzSeri },
    { kosul: 'yeni_revizyonla_uretim', ...g.yeniRevizyonlaUretim },
  ];
}

// DY-29 (3832, 4944 a): koşulların hepsi tamamsa kapanır. Kalan her engel ya ECN teyidi ya da artık oluşamayacak kanıtsa (revizyonu
// yazılmamış iş, eski çizimle süren emrin serisi) yalnız yönetici, aşmayı açıkça isteyerek (gerekçe sözleşmede zorunlu) kapatır.
type AsmaKosulu = Pick<KosulSonucu, 'durum' | 'asilabilir'>;
export const gerekceyleKapanirMi = (kosullar: readonly AsmaKosulu[]): boolean =>
  !kapatilabilirMi(kosullar) && kosullar.every((k) => k.durum === 'tamam' || k.asilabilir === true);
export type KapanisKarari = 'kapanir' | 'asarak_kapanir' | 'engel' | 'yetkisiz';
export function kapanisKarari(kosullar: readonly AsmaKosulu[], g: { gerekceyle: boolean; yonetici: boolean }): KapanisKarari {
  if (kapatilabilirMi(kosullar)) return 'kapanir';
  if (!g.gerekceyle || !gerekceyleKapanirMi(kosullar)) return 'engel';
  return g.yonetici ? 'asarak_kapanir' : 'yetkisiz';
}

// Aşılan koşullar kapanış kaydında kalır: ayrıntı sonradan yeniden hesaplanır, kayıt kapanış anını tutar.
const ASILAN_ADLARI: Readonly<Partial<Record<KapanisKosulu, string>>> = {
  ecn: 'bölüm teyidi', uyumsuz_seri: 'seri uygunluğu', yeni_revizyonla_uretim: 'yeni revizyonla üretim',
};
const GECMIS_OZETI_SINIRI = 300;
export function asilanKosullar(kosullar: readonly ({ kosul: KapanisKosulu } & KosulSonucu)[]): { ozet: string; kayit: string } {
  const acik = kosullar.filter((k) => k.durum !== 'tamam');
  // Ayrıntının ilk cümlesi durumu, sonrası yapılacak işi söyler; kayda durum girer.
  const durumu = (k: KosulSonucu) => (k.ayrinti ?? '').split('. ')[0]!.replace(/\.$/, '');
  const ozet = `Değişiklik emri kapandı; yönetici kararıyla aşıldı: ${acik.map((k) => `${ASILAN_ADLARI[k.kosul] ?? k.kosul} (${durumu(k)})`).join(', ')}`;
  return {
    ozet: ozet.length <= GECMIS_OZETI_SINIRI ? ozet : `${ozet.slice(0, GECMIS_OZETI_SINIRI - 1)}…`,
    kayit: acik.map((k) => k.kayit ?? durumu(k)).join('; '),
  };
}

// DY-27 (3832): ECN'nin gideceği bölümler yayında değişen öğelerden ve karar hedeflerinden önerilir. Çizim tezgâhta ve ölçümde,
// NC takımhanede ve tezgâhta, kontrol planı kalitede, PFMEA kalitede ve üretimde kullanılır; stok kararı depoya, sipariş satırı satın almaya düşer. Hiçbiri yoksa
// değişiklik yine üretimi ilgilendirir: ECN bölümsüz olmaz. Sıra sabittir (ECN_BOLUMLERI).
const OGE_BOLUMLERI: Readonly<Record<OgeTuru, readonly EcnBolumu[]>> = {
  'cizim': ['uretim', 'kalite'], 'model-3b': ['uretim', 'kalite'], 'rota': ['uretim'], 'islem-sartnamesi': ['uretim'],
  'kontrol-plani': ['kalite'], 'nc-programi': ['takimhane', 'uretim'], 'markalama-tanimi': ['uretim'], 'pfmea': ['kalite', 'uretim'],
};
const HEDEF_BOLUMLERI: Readonly<Record<KararHedefi, readonly EcnBolumu[]>> = {
  emir: ['uretim'], stok: ['depo'], partisiz_stok: ['depo'], siparis_satiri: ['satin_alma'],
};
// Karar hedefinin bölümü yayınlayan seçmese de ECN'ye girer: o karar o bölümün işidir.
export const kararBolumleri = (hedefler: readonly KararHedefi[]): EcnBolumu[] =>
  ECN_BOLUMLERI.filter((b) => hedefler.some((h) => HEDEF_BOLUMLERI[h].includes(b)));

export function ecnBolumOnerisi(g: { ogeler: readonly OgeTuru[]; kararHedefleri: readonly KararHedefi[] }): EcnBolumu[] {
  const secilen = new Set<EcnBolumu>([...g.ogeler.flatMap((o) => OGE_BOLUMLERI[o]), ...g.kararHedefleri.flatMap((h) => HEDEF_BOLUMLERI[h])]);
  if (secilen.size === 0) secilen.add('uretim');
  return ECN_BOLUMLERI.filter((b) => secilen.has(b));
}

// DY-28 (3832): teyit sırası okudum, sonra uyguladım; verilen teyit geri alınmaz, aynı adım ikinci kez verilmez.
export function ecnTeyitHatasi(adim: 'okudum' | 'uyguladim', t: { okundu: boolean; uygulandi: boolean }): string | null {
  if (adim === 'okudum') return t.okundu ? 'Bu bölüm okuduğunu zaten teyit etti.' : null;
  if (!t.okundu) return 'Önce okudum teyidi verilir.';
  return t.uygulandi ? 'Bu bölüm uyguladığını zaten teyit etti.' : null;
}

// DY-16: seri uyumu. Sapmalı seri sapmayla kabul edilir; geçerlilik kuralı yoksa uyumludur; yeni revizyonla yapılıp yapılmadığı bilinmiyorsa
// bilinmiyor; ilk seriden itibaren yeni, öncesinde eski revizyon beklenir.
export function seriUyumu(g: { sapmali: boolean; ilkSeri: number | null; seri: number; yeniRevizyonla: boolean | null }): UyumHali {
  if (g.sapmali) return 'sapmali';
  if (g.ilkSeri === null) return 'uyumlu';
  if (g.yeniRevizyonla === null) return 'bilinmiyor';
  return (g.seri >= g.ilkSeri) === g.yeniRevizyonla ? 'uyumlu' : 'uyumsuz';
}

const GUN_MS = 86_400_000;
const gunSayisi = (tarih: string): number => Date.parse(`${tarih}T00:00:00Z`) / GUN_MS;

// DY-17: iş günü farkı (`baslangic` hariç, `bitis` dahil; cumartesi ve pazar sayılmaz). Tatil takvimi vardiya modülündedir, bağlamada gelir.
export function isGunuFarki(baslangic: string, bitis: string): number {
  const a = gunSayisi(baslangic);
  const b = gunSayisi(bitis);
  let n = 0;
  for (let g = a + 1; g <= b; g += 1) {
    const haftaGunu = new Date(g * GUN_MS).getUTCDay();
    if (haftaGunu !== 0 && haftaGunu !== 6) n += 1;
  }
  return n;
}

// DY-17: çevrim hedefi müşteri onayını beklenen günleri saymaz (prototip: "müşteri onay süresi hariç"). Bekleme çevrimin içindedir.
export function cevrimIsGunu(acilis: string, kapanis: string, musteriBekleme: { baslangic: string; bitis: string } | null): number {
  const toplam = isGunuFarki(acilis, kapanis);
  if (musteriBekleme === null) return toplam;
  return Math.max(0, toplam - isGunuFarki(musteriBekleme.baslangic, musteriBekleme.bitis));
}

// DY-18: görev hedef süresi aciliyetten (acil 1, yüksek 3, normal 5 iş günü); hedefi aşan geç kalmıştır.
export function gorevSuresi(aciliyet: Aciliyet, sonAdim: string, bugun: string): { yasIsGunu: number; hedefIsGunu: number; gecikti: boolean } {
  const yasIsGunu = isGunuFarki(sonAdim, bugun);
  const hedefIsGunu = HEDEF_IS_GUNU[aciliyet];
  return { yasIsGunu, hedefIsGunu, gecikti: yasIsGunu > hedefIsGunu };
}

export const MRB_KODU_LISTESI: readonly KararKodu[] = MRB_KODLARI.filter((k) => (KARAR_KODLARI as readonly string[]).includes(k));

export interface GorevAdimi { adim: string; islem: GorevIslemi }

// DY-19: talebin sıradaki adımı ve onu yapan işlem. Ekip görünümü bütün adımları gösterir; kimin olduğunu `benimGorevimMi` söyler.
export function talepGorevi(durum: TalepDurumu): GorevAdimi | null {
  switch (durum) {
    case 'gonderildi': return { adim: 'Talebi sınıflandır', islem: 'degisiklik-yonetimi.siniflandir' };
    case 'analizde': return { adim: 'Etki analizini çalıştır', islem: 'degisiklik-yonetimi.siniflandir' };
    // Kurulun adımı birim başınadır (kurulGorevleri).
    case 'ccb_bekliyor': return null;
    case 'musteri_onayi_bekliyor': return { adim: 'Müşteri onayını kaydet', islem: 'degisiklik-yonetimi.musteri-onayi' };
    case 'onaylandi': return { adim: 'Değişiklik emri aç', islem: 'degisiklik-yonetimi.emir-ac' };
    case 'emir_acildi': case 'reddedildi': case 'geri_cekildi':
    default: return null;
  }
}

// DY-19: emrin bekleyen adımları; karar ve ilk parça işleri sayısıyla tek satırdır.
export function emirGorevleri(e: { durum: EmirDurumu; bekleyenKarar: number; bekleyenMrb: number; bekleyenFai: number }): GorevAdimi[] {
  switch (e.durum) {
    case 'acik': return [{ adim: 'Revizyon hazırlığını başlat', islem: 'degisiklik-yonetimi.revizyon-hazirla' }];
    case 'revizyon_hazirlaniyor': return [{ adim: 'Yeni revizyonları hazırla', islem: 'degisiklik-yonetimi.revizyon-hazirla' }];
    case 'yayina_hazir': return [{ adim: 'Geçerliliği belirle ve yayınla', islem: 'degisiklik-yonetimi.yayinla' }];
    case 'dogrulama': return [{ adim: 'Değişiklik emrini kapat', islem: 'degisiklik-yonetimi.kapat' }];
    case 'kapandi': return [];
    case 'karar': case 'uygulamada':
    default: break;
  }
  const adimlar: GorevAdimi[] = [];
  if (e.bekleyenKarar > 0) adimlar.push({ adim: `Etki kararlarını onayla (${e.bekleyenKarar})`, islem: 'degisiklik-yonetimi.karar-ver' });
  if (e.bekleyenMrb > 0) adimlar.push({ adim: `Uygunsuzluk kararı ver (${e.bekleyenMrb})`, islem: 'degisiklik-yonetimi.mrb-karar' });
  if (e.bekleyenFai > 0) adimlar.push({ adim: `İlk parça kontrolünü onayla (${e.bekleyenFai})`, islem: 'degisiklik-yonetimi.fai-onayla' });
  return adimlar;
}

// DY-19: adım, işlemi olan kişinindir.
export const benimGorevimMi = (g: GorevAdimi, islemler: readonly string[]): boolean => islemler.includes(g.islem);

/* ---------------- Değişiklik kurulu: dört birim (4952) ---------------- */

export interface KurulImzasi { birim: KurulBirimi; karar: KurulKarari; kisiId: number; zaman: string; aciklama: string | null; yerine: boolean }
export interface KurulBirimDurumu { birim: KurulBirimi; hal: KurulHali; imza: KurulImzasi | null; yetkililer: readonly number[] }
export interface KurulKisisi { id: number; sistemYoneticisi: boolean; islemler: readonly string[] }

// DY-37: birimin yetkilisi, birimin işlemini rolünden ya da kişiye verilen ek işlemden taşıyan etkin kişidir (`yetkiler` yönetici bayrağını
// saymaz). Talebi açan ve bu talepte başka birimin imzasını vermiş kişi sayılmaz; birim adına (yerine) imza kişinin kendi hakkını tüketmez.
export function kurulDurumu(t: {
  acik: boolean; acanKisiId: number; imzalar: readonly KurulImzasi[]; yetkiler: ReadonlyMap<number, readonly string[]>;
}): KurulBirimDurumu[] {
  const imzalayan = new Set(t.imzalar.filter((i) => !i.yerine).map((i) => i.kisiId));
  return KURUL_BIRIMLERI.map((birim) => {
    const imza = t.imzalar.find((i) => i.birim === birim) ?? null;
    if (imza !== null) return { birim, hal: imza.karar === 'onay' ? 'onayladi' : 'reddetti', imza, yetkililer: [] };
    if (!t.acik) return { birim, hal: 'imzalanmadi', imza, yetkililer: [] };
    const yetkililer = [...t.yetkiler].filter(([id, islemler]) =>
      islemler.includes(KURUL_BIRIM_ISLEMLERI[birim]) && id !== t.acanKisiId && !imzalayan.has(id)).map(([id]) => id);
    return { birim, hal: yetkililer.length === 0 ? 'yetkilisiz' : 'bekliyor', imza, yetkililer };
  });
}

const YERINE_ISLEMI = 'degisiklik-yonetimi.ccb-karar' satisfies DegisiklikYonetimiIslemi;

// DY-38: yetkilisi olan birimi yalnız yetkilisi imzalar; yetkilisi olmayan birim talebi kilitlemez, sistem yöneticisi onun adına imzalar.
// İşlemin kendisi yetmez, yönetici bayrağı da istenir: ccb-karar daha önce başka bir role verilmiş olabilir.
export function kurulHakki(s: KurulBirimDurumu, kisi: KurulKisisi, acanKisiId: number): KurulHakki | null {
  if (kendiTalebiMi(acanKisiId, kisi.id)) return null;
  if (s.hal === 'bekliyor') return s.yetkililer.includes(kisi.id) ? 'kendi' : null;
  return s.hal === 'yetkilisiz' && kisi.sistemYoneticisi && kisi.islemler.includes(YERINE_ISLEMI) ? 'yerine' : null;
}

// Kurul iki konuda imzalar: değişiklik talebi ve değişiklik emri olmadan yürürlüğe giren revizyonun kaydı.
export type KurulKonuTuru = 'talep' | 'yururluk';
const KURUL_ILETILERI: Readonly<Record<KurulKonuTuru, { imzaladi: string; kendi: string; baskaBirim: string }>> = {
  talep: {
    imzaladi: 'bu talebi imzaladı', kendi: 'Görevler ayrılığı: talebi açan kişi kendi talebine kurul kararı veremez.', baskaBirim: 'Bu talepte',
  },
  yururluk: {
    imzaladi: 'bu kaydı imzaladı', kendi: 'Görevler ayrılığı: revizyonu yürürlüğe alan kişi onun için kurul kararı veremez.', baskaBirim: 'Bu kayıtta',
  },
};

// İmza neden verilemiyor: imzalı birim çakışmadır, gerisi yetkidir. Hakkı olan kişide null.
export function kurulImzaEngeli(satirlar: readonly KurulBirimDurumu[], birim: KurulBirimi, kisi: KurulKisisi, acanKisiId: number, konu: KurulKonuTuru = 'talep'): { tur: 'cakisma' | 'yetki'; ileti: string } | null {
  const s = satirlar.find((x) => x.birim === birim);
  if (s === undefined) throw new Error(`Kurulda olmayan birim: ${birim}`);
  const ad = KURUL_BIRIM_ADLARI[birim];
  if (s.imza !== null) return { tur: 'cakisma', ileti: `${ad} ${KURUL_ILETILERI[konu].imzaladi}; birim bir kez imzalar.` };
  if (kurulHakki(s, kisi, acanKisiId) !== null) return null;
  if (kendiTalebiMi(acanKisiId, kisi.id)) return { tur: 'yetki', ileti: KURUL_ILETILERI[konu].kendi };
  if (satirlar.some((x) => x.imza !== null && !x.imza.yerine && x.imza.kisiId === kisi.id)) {
    return { tur: 'yetki', ileti: `${KURUL_ILETILERI[konu].baskaBirim} başka bir birim için imza verdiniz; bir kişi yalnız bir birimin imzasını verir.` };
  }
  if (s.hal === 'yetkilisiz') return { tur: 'yetki', ileti: `${ad} biriminde yetkili kişi yok; birimin yerine yalnız sistem yöneticisi imzalar.` };
  return { tur: 'yetki', ileti: `${ad} biriminin yetkilisi var; yerine başkası imzalayamaz.` };
}

// DY-36: kurulun sonucu imzalardan sayılır: biri reddederse ret, dördü onaylarsa onay.
export function kurulSonucu(imzalar: readonly KurulImzasi[]): KurulKarari | null {
  if (imzalar.some((i) => i.karar === 'ret')) return 'ret';
  return KURUL_BIRIMLERI.every((b) => imzalar.some((i) => i.birim === b)) ? 'onay' : null;
}

// Bekleyen her birim ayrı görevdir; yetkilisi olmayan birimin görevi sistem yöneticisine "adına" diye düşer.
export function kurulGorevleri(satirlar: readonly KurulBirimDurumu[], kisi: KurulKisisi, acanKisiId: number): (GorevAdimi & { benim: boolean })[] {
  return satirlar.filter((s) => s.hal === 'bekliyor' || s.hal === 'yetkilisiz').map((s) => ({
    adim: s.hal === 'bekliyor' ? `Kurul imzası: ${KURUL_BIRIM_ADLARI[s.birim]}` : `Kurul imzası: ${KURUL_BIRIM_ADLARI[s.birim]} yerine`,
    islem: s.hal === 'bekliyor' ? KURUL_BIRIM_ISLEMLERI[s.birim] : YERINE_ISLEMI,
    benim: kurulHakki(s, kisi, acanKisiId) !== null,
  }));
}

// Değişiklik hattının aşaması: açık talep, revizyon, yayın, karar, ilk parça, kapanış. Kapanmış emir ve kapanmış talep hatta yoktur.
export function talepHatti(durum: TalepDurumu): HatAsamasi | null {
  return durum === 'emir_acildi' || durum === 'reddedildi' || durum === 'geri_cekildi' ? null : 'talep';
}
export function emirHatti(durum: EmirDurumu): HatAsamasi | null {
  const esleme: Record<EmirDurumu, HatAsamasi | null> = {
    acik: 'revizyon', revizyon_hazirlaniyor: 'revizyon', yayina_hazir: 'yayin', karar: 'karar', uygulamada: 'fai', dogrulama: 'kapanis', kapandi: null,
  };
  return esleme[durum];
}

/* ---------------- Konfigürasyon (1642) ---------------- */

export interface KonfigurasyonOgesi { tur: OgeTuru; revizyonId: number }
export interface OgeDegisikligi { tur: OgeTuru; eskiRevizyonId: number | null; yeniRevizyonId: number | null }
export interface Konfigurasyon { parcaRevizyonu: string | null; prosesSurumu: number; ogeler: readonly KonfigurasyonOgesi[] }

const tekilMi = (tur: OgeTuru): boolean => (TEKIL_OGE_TURLERI as readonly OgeTuru[]).includes(tur);
const ayniOge = (a: KonfigurasyonOgesi, tur: OgeTuru, revizyonId: number): boolean => a.tur === tur && a.revizyonId === revizyonId;

// DY-22: kalemin öğe listesi kendi içinde tutarlıdır: aynı eski ya da aynı yeni revizyon iki kez geçmez, tekil türde (rota) en çok bir
// değişiklik vardır. Konfigürasyon varsa her eski revizyon onda bulunmalıdır (değişiklik yürürlükteki tanımdan başlar). İlk eksikle döner.
export function ogeEksigi(ogeler: readonly OgeDegisikligi[], mevcut: readonly KonfigurasyonOgesi[] | null): string | null {
  const gorulen = new Set<string>();
  for (const o of ogeler) {
    const ad = OGE_TURU_ADLARI[o.tur];
    for (const [yon, id] of [['eski', o.eskiRevizyonId], ['yeni', o.yeniRevizyonId]] as const) {
      if (id === null) continue;
      const anahtar = `${yon}:${o.tur}:${id}`;
      if (gorulen.has(anahtar)) return `${ad}: aynı revizyon iki kez verilmiş.`;
      gorulen.add(anahtar);
    }
    if (tekilMi(o.tur) && ogeler.filter((x) => x.tur === o.tur).length > 1) return `${ad}: parçada tek ${ad.toLocaleLowerCase('tr')} değişir.`;
    if (o.eskiRevizyonId !== null && mevcut !== null && !mevcut.some((m) => ayniOge(m, o.tur, o.eskiRevizyonId as number))) {
      return `${ad}: eski revizyon parçanın yürürlükteki konfigürasyonunda yok.`;
    }
  }
  return null;
}

// DY-25: rota öğesinin revizyonları rota modülünde vardır ve kalemin parçasınındır. Künyesi gelmeyen kimlik yoktur.
// Diğer türlerin sahibi modülde okuması yoktur (UYUM-BORCU 14); onlar denetlenmez. İlk eksikle döner.
export function rotaOgesiEksigi(
  ogeler: readonly OgeDegisikligi[], kunyeler: readonly { id: number; malzemeId: number }[], malzemeId: number,
): string | null {
  const bulunan = new Map(kunyeler.map((k) => [k.id, k.malzemeId]));
  for (const o of ogeler) {
    if (o.tur !== 'rota') continue;
    for (const id of [o.eskiRevizyonId, o.yeniRevizyonId]) {
      if (id === null) continue;
      const sahibi = bulunan.get(id);
      if (sahibi === undefined) return 'Rota revizyonu bulunamadı.';
      if (sahibi !== malzemeId) return 'Rota revizyonu bu kalemin parçasına ait değil.';
    }
  }
  return null;
}

// 3998: NC öğesinin sürümleri. Eski sürüm parçanın konfigürasyonundan okunur. Konfigürasyona giren program parçanındır; onaylıysa onaylı
// sürümüyle, doğrulanmışsa onayda alacağı sürümle (bir fazlası) girer; verilen sürüm bundan farklıysa (program arada değişti) hata döner. Aynı kimlikte geçiş eski
// sürümden farklı olmalıdır. Programlar null ise NC çözücüsü bağlı değildir: verilen sürüm yazılır, denetlenmez. Öteki türlerde sürüm yoktur.
// dogrulandi: onaya hazır program; onay sürümü bir artırır, ECO o sürümü önceden taşır (Proses ECO kapısı, 3998-3).
function markalamaOgeSurumu(
  o: OgeDegisikligi & { yeniSurum?: number | null | undefined }, tanimlar: readonly MarkalamaTanimDurumu[] | null,
  mevcut: readonly { tur: OgeTuru; revizyonId: number; surum: number | null }[] | null,
): { eskiSurum: number | null; yeniSurum: number | null } | { hata: string } {
  const eskiSurum = o.eskiRevizyonId === null ? null
    : (mevcut ?? []).find((m) => m.tur === 'markalama-tanimi' && m.revizyonId === o.eskiRevizyonId)?.surum ?? null;
  let yeniSurum = o.yeniSurum ?? null;
  if (tanimlar !== null) {
    for (const id of [o.eskiRevizyonId, o.yeniRevizyonId]) {
      if (id !== null && !tanimlar.some((t) => t.id === id)) return { hata: 'Markalama tanımı bu kalemin parçasına ait değil.' };
    }
    const yeni = o.yeniRevizyonId === null ? undefined : tanimlar.find((t) => t.id === o.yeniRevizyonId);
    if (yeni !== undefined) {
      if (yeniSurum === null) yeniSurum = yeni.surum;
      else if (yeniSurum !== yeni.surum && yeniSurum !== yeni.surum + 1) {
        return { hata: `Markalama tanımının sürümü s${yeni.surum}; değişiklik emri bu sürümü ya da kaydedilince alacağı s${yeni.surum + 1}'i taşır. Öğeyi yeniden seçin.` };
      }
    }
  }
  if (o.eskiRevizyonId === o.yeniRevizyonId && eskiSurum === yeniSurum) return { hata: 'Markalama tanımı bu sürümle zaten konfigürasyonda.' };
  return { eskiSurum, yeniSurum };
}

export interface NcProgramDurumu { id: number; surum: number; onayli: boolean; dogrulandi: boolean }
// 3998-6-2: markalama tanımı da aynı kimlikle sürümlenir. Tanım parçanın olmalı; girecek sürüm tanımın bugünkü sürümü ya da kaydedilince
// alacağı sürümdür (bir fazlası; Markalama kaydı ECO kapısına sorar). Verilmezse bugünkü sürüm. tanimlar null ise Markalama bağlı değildir.
export interface MarkalamaTanimDurumu { id: number; surum: number }
export function ncOgeSurumleri<T extends OgeDegisikligi & { yeniSurum?: number | null | undefined }>(
  ogeler: readonly T[], programlar: readonly NcProgramDurumu[] | null,
  mevcut: readonly { tur: OgeTuru; revizyonId: number; surum: number | null }[] | null,
  tanimlar: readonly MarkalamaTanimDurumu[] | null = null,
): { ogeler: (OgeDegisikligi & { eskiSurum: number | null; yeniSurum: number | null })[] } | { hata: string } {
  const sonuc: (OgeDegisikligi & { eskiSurum: number | null; yeniSurum: number | null })[] = [];
  for (const o of ogeler) {
    const temel = { tur: o.tur, eskiRevizyonId: o.eskiRevizyonId, yeniRevizyonId: o.yeniRevizyonId };
    if (o.tur === 'markalama-tanimi') {
      const m = markalamaOgeSurumu(o, tanimlar, mevcut);
      if ('hata' in m) return m;
      sonuc.push({ ...temel, ...m });
      continue;
    }
    if (o.tur !== 'nc-programi') { sonuc.push({ ...temel, eskiSurum: null, yeniSurum: null }); continue; }
    const eskiSurum = o.eskiRevizyonId === null ? null
      : (mevcut ?? []).find((m) => m.tur === 'nc-programi' && m.revizyonId === o.eskiRevizyonId)?.surum ?? null;
    let yeniSurum = o.yeniSurum ?? null;
    if (programlar !== null) {
      for (const id of [o.eskiRevizyonId, o.yeniRevizyonId]) {
        if (id !== null && !programlar.some((p) => p.id === id)) return { hata: 'NC programı bu kalemin parçasına ait değil.' };
      }
      const yeni = o.yeniRevizyonId === null ? undefined : programlar.find((p) => p.id === o.yeniRevizyonId);
      if (yeni !== undefined) {
        if (!yeni.onayli && !yeni.dogrulandi) return { hata: 'NC programı onaylı ya da doğrulanmış değil; konfigürasyona onaylı sürüm girer.' };
        const girecek = yeni.onayli ? yeni.surum : yeni.surum + 1;
        if (yeniSurum !== null && yeniSurum !== girecek) {
          return { hata: `NC programının ${yeni.onayli ? 'onaylı' : 'onayda alacağı'} sürümü s${girecek}; öğeyi yeniden seçin.` };
        }
        yeniSurum = girecek;
      }
    }
    if (o.eskiRevizyonId === o.yeniRevizyonId && eskiSurum === yeniSurum) return { hata: 'NC programı bu sürümle zaten konfigürasyonda.' };
    sonuc.push({ ...temel, eskiSurum, yeniSurum });
  }
  return { ogeler: sonuc };
}

// DY-23: eski alanla (yalnız yeni revizyon verilerek) yazılan öğenin eskisi konfigürasyondan okunur: tekil türde yürürlükteki tek öğe,
// başka türde o türden tek öğe varsa o; yoksa öğe eklenir (eski boş).
export function eskiRevizyonuBul(mevcut: readonly KonfigurasyonOgesi[] | null, tur: OgeTuru): number | null {
  const ayni = (mevcut ?? []).filter((m) => m.tur === tur);
  return ayni.length === 1 ? (ayni[0]?.revizyonId ?? null) : null;
}

// DY-24: yayında yeni konfigürasyon. Öğeler öncekinden kalemin değişiklikleriyle türetilir (eski çıkar, yeni girer). Parça revizyonu
// tasarım otoritesinindir (1608 a): yalnız tasarım sınıfında ve verilmişse değişir, o zaman proses sürümü 1'e döner; öbür durumda parça
// revizyonu kalır, proses sürümü bir artar. Yayın anında eski revizyon konfigürasyonda yoksa (araya başka yayın girdi) hata döner.
export function yeniKonfigurasyon(
  onceki: Konfigurasyon | null, d: { ogeler: readonly OgeDegisikligi[]; yeniParcaRevizyonu: string | null; tasarimMi: boolean },
): { konfigurasyon: Konfigurasyon } | { hata: string } {
  const eksik = ogeEksigi(d.ogeler, onceki === null ? null : onceki.ogeler);
  if (eksik !== null) return { hata: eksik };
  let ogeler = [...(onceki?.ogeler ?? [])];
  for (const o of d.ogeler) {
    if (o.eskiRevizyonId !== null) ogeler = ogeler.filter((m) => !ayniOge(m, o.tur, o.eskiRevizyonId as number));
  }
  for (const o of d.ogeler) {
    if (o.yeniRevizyonId !== null && !ogeler.some((m) => ayniOge(m, o.tur, o.yeniRevizyonId as number))) ogeler.push({ tur: o.tur, revizyonId: o.yeniRevizyonId });
  }
  for (const tur of TEKIL_OGE_TURLERI) {
    if (ogeler.filter((m) => m.tur === tur).length > 1) return { hata: `${OGE_TURU_ADLARI[tur]}: parçada tek ${OGE_TURU_ADLARI[tur].toLocaleLowerCase('tr')} olur; eskisini belirtin.` };
  }
  ogeler.sort((a, b) => a.tur.localeCompare(b.tur) || a.revizyonId - b.revizyonId);
  const revizyonDegisir = d.tasarimMi && d.yeniParcaRevizyonu !== null && d.yeniParcaRevizyonu !== (onceki?.parcaRevizyonu ?? null);
  return {
    konfigurasyon: {
      parcaRevizyonu: revizyonDegisir ? d.yeniParcaRevizyonu : (onceki?.parcaRevizyonu ?? (d.tasarimMi ? d.yeniParcaRevizyonu : null)),
      prosesSurumu: revizyonDegisir ? 1 : (onceki?.prosesSurumu ?? 0) + 1,
      ogeler,
    },
  };
}

// 3998: belge satırının uyumu. Kimlik ve (NC'de) sürüm kümeleri karşılaştırılır; NC'nin kilitli sürümü bilinmiyorsa karar verilmez.
export interface BelgeAnligi { revizyonId: number; surum: number | null }
export function belgeUyumu(g: {
  bagli: boolean; kilitVar: boolean; kilitli: readonly BelgeAnligi[]; yururlukte: readonly BelgeAnligi[]; surumlu: boolean;
}): BelgeUyumHali {
  if (!g.bagli) return 'bagli_degil';
  if (!g.kilitVar) return 'kilitsiz';
  if (g.surumlu && g.kilitli.some((k) => k.surum === null)) return 'bilinmiyor';
  const anahtar = (a: BelgeAnligi): string => (g.surumlu ? `${a.revizyonId}:${a.surum}` : String(a.revizyonId));
  const k = new Set(g.kilitli.map(anahtar));
  const y = new Set(g.yururlukte.map(anahtar));
  return k.size === y.size && [...k].every((x) => y.has(x)) ? 'uyumlu' : 'sapma';
}
