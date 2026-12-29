import type { Db } from '#cekirdek/db.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import { kayitIziKisileri, kayitIziKur, kayitOnaylariKur, type KayitIziHam, type KayitOnayiHam } from './kayit-izi.ts';
import { islemleriBirlestir } from './kurallar.ts';
import {
  etkinKisiSecenekleri, kisiAra, kisiAdlariniBul, kisiGorevBul, kisiGorevleriniBul, kisiIslemSatirlari, kisiRolIslemSatirlari, kisininRolSatirlari, kullaniciAdindanKisiNo, rolBayrakSatirlari, rolIslemSatirlari, rolKodSatirlari,
  rollerdekiKisiSatirlari,
} from './sorgular.ts';
import { etkinVekaletSatirlari, etkinVekilNolari, vekaletVerenSatirlari } from './vekalet/sorgular.ts';
import type { EtkinVekaletSatiri } from './vekalet/sorgular.ts';

// 4814: kişi adı gösteren listelerin sunucuda sıralanması için bütün kişi kimlikleri, ada göre.
export { kisiAdSirasi } from './sorgular.ts';
export { girisAdiniDuzelt, kullaniciAdiniDuzelt } from './kurallar.ts';
export {
  girisDogrula, ilkPiniYaz, kartGirisDurumu, kendiParolasiniDegistir, kendiPininiDegistir, kisiBayrakliMi, kisileriListele, kisiKullaniciAdi, kisiVarMi, kullaniciYukle, yoneticiOlustur, yeniPinHatasi,
} from './servis.ts';
export type { CikisSonucu, GirisSirri } from './servis.ts';
// Sınırlı hesabın kendi gizlilik taahhüdü (2158-5 a): yalnız oturum modülü (hesabım) çağırır.
export { gizlilikTaahhuduVer } from './servis.ts';
// İK personel kartının itmesi (1302 a, 1315): ad, sicil no, görev ve çıkış tarihi bağlı kişiye yazılır, kişi kartında salt okunur
// olur; çıkış tarihi geçmişse kişi pasife alınır. Bayraklı kişiye yalnız bayraklı aktör iter. Yetki İK ucunda denetlenir.
export { ozlukBaginiKaldir, ozluguIkdenYaz } from './servis.ts';
// İK'da açılan yeni personelin kişisi (1878 a): yalnız İK personel yazma ucu çağırır; kişi girişsiz, rolsüz açılır ve hemen
// ozluguIkdenYaz ile İK'ya bağlanır. Değişiklik defterine İK ucunun transaction'ından düşer.
export { ikKisisiAc } from './servis.ts';
// Ortak kişi seçicinin araması; seçiciyi kendi yazma yetkisiyle açan modül kendi ucundan verir (Proses, 4967).
export { kisiSecimAra } from './servis.ts';
// İK'nın yeni personele açtığı PIN'li hesap ve verebileceği roller (1925 a). Rol sınırı burada, yetki (ik.hesap-ac) İK ucunda.
export { ikHesabiAc, ikRolSecenekleri } from './servis.ts';
export type { IkHesabi } from './servis.ts';
// Rol komutları başka modüllerin test kurulumunda kullanılır; dışarıdan çağrıda da eylemi yapanın rol yönetme işlemi sorulur.
// Serbest kişi ekleme, serbest hesap açma, elle pasife alma ve aktif yapma dışarı açılmaz: yalnız uçtan (yetki ve denetim kaydıyla) yapılır.
export { rolAlYetkili as rolAl, rolAtaYetkili as rolAta } from './servis.ts';

// Vekalet (4415 a). Yetki çözümü kullaniciYukle'dedir; bunlar onay kaydına hangi verenin adına yazılacağını (SAT-V5, başlangıcı en
// eski önce) ve onay bildiriminin ek alıcılarını verir. Koşul yetki çözümüyle aynıdır (ETKIN_VEKALET_KOSULU). bugun yalnız testte verilir.
export function etkinVekaletler(db: Db, vekilId: number, islem: string, bugun: string | null = null): Promise<EtkinVekaletSatiri[]> {
  return etkinVekaletSatirlari(db, vekilId, islem, bugun);
}
export function etkinVekiller(db: Db, islem: string, bugun: string | null = null): Promise<number[]> {
  return etkinVekilNolari(db, islem, bugun);
}
export type { EtkinVekaletSatiri } from './vekalet/sorgular.ts';
// Vekalet kimliğinden veren (geçmiş onay kayıtları için; iptal ve bitmiş dahil). Boş dizide sorgu atılmaz.
export async function vekaletVerenleri(db: Db, idler: readonly number[]): Promise<Map<number, { verenId: number; verenAdi: string }>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await vekaletVerenSatirlari(db, benzersiz)).map((v) => [v.id, { verenId: v.verenId, verenAdi: v.verenAdi }]));
}

// Verilen kimliklerin adları tek sorguda. Boş dizide sorgu atılmaz; yinelenen kimlik tek kayıt, olmayan kimlik haritada yok,
// pasif kişi adıyla döner.
export async function kisiAdlari(db: Db, idler: number[]): Promise<Map<number, string>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await kisiAdlariniBul(db, benzersiz)).map((k) => [k.id, k.ad]));
}

// Listelerin "Açan / düzenleyen" sütunu (5047): satırların izi aynı sırayla, adlar tek sorguda. Yetki denetlemez: listeyi veren uç denetler.
export async function kayitIzleri(db: Db, satirlar: readonly KayitIziHam[]): Promise<KayitIzi[]> {
  const adlar = await kisiAdlari(db, satirlar.flatMap(kayitIziKisileri));
  return satirlar.map((s) => kayitIziKur(s, adlar));
}
// Aynı iş, satırların kendisine eklenerek: iz satıra kimliğiyle bağlanır, sıra önemli değildir; izi okunmayan satırda alan undefined kalır.
export async function izleriEkle<T extends { id: number }>(
  db: Db, satirlar: readonly T[], ham: readonly (KayitIziHam & { id: number })[],
): Promise<(T & { iz: KayitIzi | undefined })[]> {
  const izler = await kayitIzleri(db, ham);
  const kimlikten = new Map(ham.map((h, i) => [h.id, izler[i]]));
  return satirlar.map((s) => ({ ...s, iz: kimlikten.get(s.id) }));
}
// Listelerin "Onaylayan" sütunu: satır başına yürürlükteki onaylar (hangisinin yürürlükte olduğunu çağıran bilir), adlar ve vekaletler tek
// sorguda. Yetki denetlemez: listeyi veren uç denetler.
export async function kayitOnaylari(db: Db, satirlar: readonly (readonly KayitOnayiHam[])[]): Promise<KayitOnayi[][]> {
  const hepsi = satirlar.flat();
  const adlar = await kisiAdlari(db, hepsi.flatMap((h) => (h.kisiId === null ? [] : [h.kisiId])));
  const vekaletler = await vekaletVerenleri(db, hepsi.flatMap((h) => (h.vekaletId == null ? [] : [h.vekaletId])));
  return satirlar.map((s) => kayitOnaylariKur(s, adlar, vekaletler));
}
export type { KayitIziHam, KayitOnayiHam } from './kayit-izi.ts';
export { KISI_DUZENLEMESI_SAYILMAYAN, kisiIziOkuyucusuKaydet, type KisiIziOkuyucusu } from './servis.ts';

// Aktif ve girişli her kişinin işlemleri tek sorguda; kullaniciYukle ile aynı sonuç (bayraklı rol bütün kayıtlı işlemleri verir).
// Pasif ve girişsiz kişi haritada yoktur; rolsüz girişli kişi boş liste alır.
export async function kisilerinIslemleri(db: Db): Promise<Map<number, Islem[]>> {
  return new Map((await kisiIslemSatirlari(db)).map((k) => [k.id, islemleriBirlestir(k.butun_islemler, k.islemler)]));
}

// Rolden ya da kişiye verilen ek işlemden gelen işlemler; bayraklı rolün "bütün işlemler"i sayılmaz (4952: kurulda birim yetkilisi).
export async function kisilerinVerilenIslemleri(db: Db): Promise<Map<number, Islem[]>> {
  return new Map((await kisiIslemSatirlari(db)).map((k) => [k.id, islemleriBirlestir(false, k.islemler)]));
}

// 4507 (Risk T2-1): işlem kişinin rolünde kendi satırıyla mı var. Bayraklı rolün "bütün işlemler"i ve kişiye verilen ek işlem sayılmaz.
export async function rolIslemiVar(db: Db, kisiId: number, islem: Islem): Promise<boolean> {
  return (await kisiRolIslemSatirlari(db, kisiId)).some((k) => k.islemler.includes(islem));
}

// kisilerinIslemleri gibi, ama yalnız rolden gelen işlemler: kişiye verilen ek işlem girmez. Arkon rolü rolden çözülür (kart #1233 isteği).
export async function kisilerinRolIslemleri(db: Db, kisiId?: number): Promise<Map<number, Islem[]>> {
  return new Map((await kisiRolIslemSatirlari(db, kisiId)).map((k) => [k.id, islemleriBirlestir(k.butun_islemler, k.islemler)]));
}

// Etkin kişilerin seçim listesi (kimlik, ad, sicil no). İK personel kartındaki "TMI kullanıcısı" alanı bununla dolar.
export function kisiSecenekleri(db: Db): Promise<{ id: number; ad: string; sicilNo: string | null }[]> {
  return etkinKisiSecenekleri(db);
}

// Kullanıcı adından kişi no; yoksa null. Örnek veri yükleyen modüller örnek kişiyi (ornek.planlama gibi) bununla bulur.
export function kisiNoKullaniciAdindan(db: Db, kullaniciAdi: string): Promise<number | null> {
  return kullaniciAdindanKisiNo(db, kullaniciAdi);
}

// Kişi kartındaki görev; görev boşsa ya da kişi yoksa null. Yetki denetlemez: çağıran modül kendi ucunda denetler (portal unvanı).
export function kisiGorevi(db: Db, kisiId: number): Promise<string | null> {
  return kisiGorevBul(db, kisiId);
}

// kisiGorevi'nin toplu sürümü, tek sorguda (satış teklifi denemesi ayarcıyı görevden okur). Boş dizide sorgu atılmaz; olmayan kimlik
// haritada yok, görevi boş kişi null, pasif kişi göreviyle döner. Yetki denetlemez: çağıran uç denetler.
export async function kisiGorevleri(db: Db, idler: readonly number[]): Promise<Map<number, string | null>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await kisiGorevleriniBul(db, benzersiz)).map((k) => [k.id, k.gorev]));
}

// Bütün roller (kimlik, kod, ad); ekip çağrısı yönlendirmesinin seçenekleri (298 a). Yetki denetlemez: çağıran uç denetler.
export function rolSecenekleri(db: Db): Promise<{ id: number; kod: string; ad: string }[]> {
  return rolKodSatirlari(db);
}

// 5007: işlemlerin hepsini yetki matrisinde taşıyan rollerin adları (iletide "kim yapabilir"). Her şeyi yapan bayraklı rol yazılmaz.
export async function islemleriTasiyanRoller(db: Db, islemler: readonly Islem[]): Promise<string[]> {
  return (await rolIslemSatirlari(db)).filter((r) => !r.yonetici && islemler.every((i) => r.islemler.includes(i))).map((r) => r.ad);
}

// Pasife alma sorusundaki açık zimmetler: İdari İşler kablolamada bağlanır.
export { kisiZimmetCozucusu } from './servis.ts';

// Rolü yabancı anahtarsız tutan modül (dizi sütunu, ayar metni) sayacını kablolamada bağlar; ekrandan rol silme bunları sorar (4692).
export { rolKullanimiKaydet } from './ozel-rol/servis.ts';
export type { RolKullanimSayaci } from './ozel-rol/servis.ts';

// Kişinin rolleri (kimlik, kod, yönetici bayrağı); rol başına yetki boyutu tutan modül (ortak-dosyalar klasör yetkisi, ADR 0030)
// kişinin düzeyini bundan çözer. Kişiye verilen ek işlem rol değildir, girmez. Yetki denetlemez: çağıran uç denetler.
export function kisininRolleri(db: Db, kisiId: number): Promise<{ id: number; kod: string; yonetici: boolean }[]> {
  return kisininRolSatirlari(db, kisiId);
}

// Bütün roller yönetici bayrağıyla (ad sırasıyla); rol başına yetki yazan ekran bayraklı rolü sabit gösterir ve ona satır yazmaz.
// Yetki denetlemez: çağıran uç denetler.
export function rollerVeBayraklari(db: Db): Promise<{ id: number; kod: string; ad: string; yonetici: boolean }[]> {
  return rolBayrakSatirlari(db);
}

// Verilen rollerden birini taşıyan etkin ve girişli kişiler, kimlik sırasıyla. Boş dizide sorgu atılmaz.
export async function rollerdekiKisiler(db: Db, rolIdleri: readonly number[]): Promise<number[]> {
  if (rolIdleri.length === 0) return [];
  return rollerdekiKisiSatirlari(db, rolIdleri);
}

// Genel aramanın kişi kaynağı (kart #1236). Kişi listesini okuyan (kisiler.oku) bulur; sonuç Personel ekranında o kişinin
// düzenleme formunu açar (yazamayana liste açılır). Gösterilen yalnız listede de görünen ad, sicil no, görev ve durumdur:
// kullanıcı adı ve özel veri (İK) girmez. Çekirdek yetkisizi çağırmaz; kaynak yine de işlemi kendi denetler.
const KISI_ARAMA_ISLEMI = 'kisiler.oku' satisfies Islem;

export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [
  {
    tur: 'kisi',
    yetki: [KISI_ARAMA_ISLEMI],
    ara: async (db, istek) => {
      if (!istek.kullanici.islemler.includes(KISI_ARAMA_ISLEMI)) return [];
      return (await kisiAra(db, istek.sade, istek.icindeDeseni, istek.basDeseni, istek.sinir)).map((k) => ({
        anahtar: String(k.id),
        baslik: k.ad,
        aciklama: [k.sicilNo, k.gorev, k.aktif ? null : 'Pasif'].filter((p) => p !== null).join(' · ') || null,
        yol: `/personel?kisi=${k.id}`,
      }));
    },
  },
];

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
