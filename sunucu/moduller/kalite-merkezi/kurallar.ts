import { createHash } from 'node:crypto';
import type { KayitIziHam } from '../kisiler/disari.ts';
import {
  KALITE_MERKEZI_KOLEKSIYONLARI, KM_EMIR_KIMLIGI, KM_TEDARIKCI_DURUMLARI, KM_VIR_DURUMLARI, KM_VIR_KAPALI, KM_VIR_KARARLARI, KM_VIR_TASLAK,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KaliteMerkeziKoleksiyonu, KmEmirKaynagi, KmEmirTipi, KmGkkKontrolu, KmOnayReddiAlani, KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { DosyaTuru } from '#paylasilan/sozlesme/dosya.ts';
import { gecmiseGirenLotlar, lotunIsi, type LotunIsi } from '#paylasilan/kontrol-lotu-gecmisi.ts';
import type { LotKarari } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import type { Durum as AletDurumu } from '#paylasilan/sozlesme/kalibrasyon.ts';
import type { HataliKarari, HataliKaydiOzeti, KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { KM_TASINAN_TEDARIKCI_ALANLARI, KM_YETKILI_SECENEKLERI, type KmKaliteBilgisiAlanlari } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import { KM_KRITIKLIKLER } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import { denetimDofuEksikleri, denetimDofuMu } from '#paylasilan/denetim-dofu.ts';
import { elementAnahtari } from '#paylasilan/gkk-sonucu.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import { kapananForm, kapananFormMetni } from '#paylasilan/kapanan-kalite-formlari.ts';
import { numaraKur } from '#paylasilan/numara.ts';
import { balonOlcumleri, type SiraliOlcum } from '#paylasilan/olcum-gecerliligi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';

// Ortak dosya deposundaki bağların modül adı: bağ (modül, uygulamanın dosya kimliği) ile kurulur.
export const KM_MODULU = 'kalite-merkezi';

// Uygulamanın dosya sınırı (resim, model, fotoğraf, sertifika): 50 MB. Liste açık yazılır: ortak depoya eklenen tür (ofis belgesi,
// ADR 0030, 9) buraya kendiliğinden girmez.
const KM_DOSYA_TURLERI = ['pdf', 'png', 'jpeg', 'webp', 'step', 'stl', 'iges', 'glb', 'gltf', 'dxf', 'mp4'] as const satisfies readonly DosyaTuru[];
export const KM_DOSYA_SINIRI = { turler: KM_DOSYA_TURLERI, azamiBayt: 50 * 1024 * 1024 } as const;

export const IZ_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'iz';

// Uygulamanın kendi panosu uygunsuzluğu yalnız "Kapalı" durumunda kapalı sayar; durumu boş kayıt açıktır.
export const UYGUNSUZLUK_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'ncr';
export const UYGUNSUZLUK_KAPALI = 'Kapalı';
export const TEDARIKCI_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'sup';
export const TEDARIKCI_ASKIDA = 'Askıda';
// 4513 D6 (KURGU 6c): eski "Onay durumu" alanı salt okunurdur; geçiş göçü onu değerlendirme durumuna kopyaladı. Gövdede alan varsa ve
// önceki değerden farklıysa (boş ve eksik aynı sayılır) değişiklik reddedilir; alanı hiç göndermeyen yazma serbesttir.
export function tedarikciOnayiDegisiyor(onceki: Record<string, unknown> | null, govde: Record<string, unknown>): boolean {
  if (!('onay' in govde)) return false;
  const yalin = (v: unknown): unknown => (v === undefined || v === null || v === '' ? null : v);
  return yalin(govde.onay) !== yalin(onceki?.onay);
}

// 4524 D3 (karar 1 a): kalite bilgisi firma kartına kopyalandı; kopyalanan eski kaydın bu alanları salt okunurdur. Gövdede alan varsa ve
// önceki değerden farklıysa (boş, boş dizi ve eksik aynı sayılır) değişen alanların adı döner; alanı hiç göndermeyen yazma serbesttir.
export function tasinanAlanlarDegisiyor(onceki: Record<string, unknown> | null, govde: Record<string, unknown>): string[] {
  const yalin = (v: unknown): string => (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) ? 'null' : JSON.stringify(v));
  return KM_TASINAN_TEDARIKCI_ALANLARI.filter((a) => a in govde && yalin(govde[a]) !== yalin(onceki?.[a]));
}

// Firma kartından gelen kalite bilgisi: sertifikalar tekilleşir ve Türkçe sıralanır (aynı sertifika iki kez yazılmaz).
export function kaliteBilgisiniDuzenle<T extends { sertifikalar: readonly string[] }>(a: T): T {
  return { ...a, sertifikalar: [...new Set(a.sertifikalar)].sort((x, y) => x.localeCompare(y, 'tr')) };
}

// Eski kayıt sonradan firmaya bağlanınca kalite bilgisi göçteki kuralla okunur: geçersiz seçenek ve biçimsiz tarih null, boş metin null.
export function eskiKayittanKaliteBilgisi(g: Record<string, unknown>): KmKaliteBilgisiAlanlari {
  const tarih = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const metin = (v: unknown, en: number): string | null => (typeof v === 'string' && v.trim() !== '' && v.trim().length <= en ? v.trim() : null);
  const kr = KM_KRITIKLIKLER.find((x) => x === g.kritik) ?? null;
  const yt = KM_YETKILI_SECENEKLERI.find((x) => x === g.yetkili) ?? null;
  const serts = Array.isArray(g.serts) ? g.serts.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [];
  return kaliteBilgisiniDuzenle({
    kritiklik: kr, yetkiliDistributor: yt, sertifikalar: serts, sertifikaBitisi: tarih(g.sertBitis), sonDenetim: tarih(g.sonDenetim),
    kaliteIrtibati: metin(g.iletisim, 500), flowDownNotu: metin(g.not, 10000),
  });
}

export const ILETILER = {
  muayeneRetiFirmadaYok: 'Bu kararda ret edilen parça firmada görünmüyor; muayene kararı geri alınamaz.',
  lotsuzRetIceride: 'Muayenede ret edilen lotsuz parça içeri girmiş; stokta kırmızı kaldı, lotu olmadığı için bu uygunsuzlukla serbest bırakılamaz.',
  muayeneRetiSorulur: 'Aynı lotta, serbest bırakılacak adedi sorulması gereken başka kırmızı parça var. Bu kararın uygunsuzluğunu Kalite Merkezi > Uygunsuzluk sayfasından kapatın.',
  muayeneRetiKararli: 'Bu kararda ret edilen parçanın uygunsuzluğuna karar verilmiş; muayene kararı geri alınamaz.',
  emirliMuayene: 'Üretim emrinin ölçümü muayene formuna yazılmaz; Kalite Merkezi, Üretim emirleri sayfasında emri açıp girin.',
  ilkParcaAdimi: 'İlk parça kararının adımı bu üretim emrine ait değil.',
  izDegismez: 'Değişiklik izi kayıtları değiştirilemez.',
  izSilinmez: 'Değişiklik izi kayıtları silinemez.',
  dosyaYok: 'Dosya bulunamadı.',
  yalnizYonetici: 'Kalite Merkezi kullanıcı ve ayar kayıtlarını yalnız yönetici değiştirir.',
  yalnizYoneticiOkur: 'Kalite Merkezi kullanıcı kayıtlarını yalnız yönetici görür.',
  arsivYonetici: 'Kayıtları yalnız yönetici arşive alır.',
  silmeYonetici: 'Bu Kalite Merkezi kaydını yalnız yönetici siler.',
  kaynakOnay: 'Tedarikçi ve form şablonu kayıtlarını onay yetkisi olan değiştirir.',
  tedarikciFirmasi: 'Tedarikçi kaydının firması Müşteri-Tedarikçi\'de aktif bir tedarikçi firma olmalı.',
  onayUcu: 'Onay ve kapanış alanları kayıt yazmayla değişmez; onay yetkisiyle kaydedilir.',
  onayDegeri: 'Onay ya da durum değeri geçersiz.',
  kaliteBilgisiTasindi: 'Bu tedarikçinin kalite bilgisi (kritiklik, sertifikalar, denetim, irtibat, flow-down) artık Müşteriler ve Tedarikçiler > firma kartı > Kalite bilgileri\'nde değişir.',
  kaliteBilgisiTedarikci: 'Kalite bilgisi yalnız tedarikçi firmaya yazılır.',
  kaliteBilgisiSurum: 'Kalite bilgisi siz açtıktan sonra değişti; yeniden açıp tekrar deneyin.',
  tedarikciOnayiTasindi: 'Tedarikçi onay durumu artık Satın alma > Tedarikçiler > Değerlendirme\'de değişir.',
  onayliForm: 'Onaylanmış form değiştirilemez ve silinemez; önce onayı geri alın.',
  onayliDegil: 'Form onaylı değil; geri alınacak onay yok.',
  formYok: 'Form bulunamadı.',
  gecersizCihaz: 'Kalibrasyonu geçersiz cihazla ölçüm kaydedilemez.',
  kapanmisKayit: 'Kapanmış uygunsuzluk, DÖF ve VIR ile sonuçlanmış muayene değiştirilemez ve silinemez; düzeltme yeni kayıtla yapılır.',
  kararliLot: 'Lot kararı değiştirilemez ve silinemez; yanlışsa uygunsuzluk bildirin.',
  iadeAdetliKarar: 'Müşteri iadesinin kararı adet adet verilir; Giriş kontrolünde kaydı yeniden açın.',
  iadeKarariBekliyor: 'Bu uygunsuzluğa bağlı müşteri iadesinin giriş kontrolü ve kararı bitmedi; kayıt kapatılamaz ve silinemez. Önce Giriş kontrolünde kararı verin.',
  fasonKontrolYerine: 'Fason işinin giriş kontrolü (GKK) yapılmamıştı; bu karar onun yerine geçer, parça mal kabul alanına serbest çıktı.',
  serbestMiktarGerekli: 'Kaç parçanın serbest bırakılacağı bildirilmedi, uygunsuzluk kapatılmadı. Sayfayı yenileyip yeniden kapatın.',
  etkilenenGerekli: 'Lotta farklı durumda parçalar var, kayıt yazılmadı. Sayfayı yenileyip yeniden kaydedin; hangi parçaların etkilendiği sorulacak.',
  etkilenenDegisti: 'Lottaki parçalar bu arada değişti, kayıt yazılmadı. Yeni adetlere bakıp yeniden kaydedin.',
  etkilenenFazla: 'Yazılan adetlerin toplamı etkilenen miktarı geçiyor, kayıt yazılmadı.',
  serbestMiktarDegisti: 'Serbest bırakılabilecek adet bu arada değişti, uygunsuzluk kapatılmadı. Yeni adetleri onaylayın.',
  ayrilanBeklemede: "Lotta sınır dışı ölçümle ayrılmış, kararı verilmemiş parça da var; o beklemede kaldı, kararı Kalite işleri'nde verilir.",
  sayimdaBulunanBirakildi: 'Serbest bırakılan lotta sayımda bulunan parça da vardı; o parçayı denetleyin.',
  karantinadaSayim: 'Parti karantinada kaldı: duran red parça sayımda bulunmuş, bu uygunsuzluğa bağlı değil; ayrıca karar verin.',
  karantinadaAcikNcr: 'Parti karantinada kaldı: başka açık NCR tutuyor, adedi o kapanırken sorulur.',
  kontrolNotu: 'Yeniden işlenen parçanın ne ile kontrol edildiğini karar gerekçesine yazın (rapor no ya da ölçü aleti).',
  dofKaynagi: 'DÖF kaynağı ya da kaynak anahtarı geçersiz.',
  dofBaskaKaynak: 'Bu bulgunun DÖF kimliğinde başka bir kayıt var; DÖF açılmadı. Kalite\'ye haber verin.',
  dofBasligi: 'DÖF başlığı boş olamaz.',
  dofSeviyesi: 'DÖF açılan bulgunun seviyesi majör ya da minör olmalı.',
  lotKaynagi: 'Lot kararının kaynağı ya da kaynak anahtarı geçersiz.',
  lotParcasi: 'Lot kararı için parça no gerekli.',
  lotBuyuklugu: 'Lot kararı için geçerli bir parti büyüklüğü (en az 2) gerekli.',
  lotAyari: 'Lot planının muayene seviyesi ya da AQL değeri geçersiz.',
  lotSayisi: 'Lot kararı için en az bir sınıfın bulunan uygunsuz sayısı gerekli; sayı 0 ile parti büyüklüğü arasında olmalı.',
  lotDurduruldu: 'Bu parça için kabul muayenesi durduruldu; Kalite Merkezi\'nde İşler sayfasından ya da emrin kalite sayfasından yeniden başlatılmalı.',
  lotDurdurulmamis: 'Bu parçanın kabul muayenesi durdurulmuş değil; yeniden başlatılacak bir şey yok.',
  lotElleYazilmaz: 'Lot kararı elle yazılmaz: üretim emrinin kalite sayfasından ya da Üretim Terminali\'nden verilir.',
  lotKarari: 'Lot kararı plan ve bulunan uygunsuz sayılarıyla uyuşmuyor.',
  lotPlani: 'Lot planı parti büyüklüğü, seviye, AQL ve sıkılıkla uyuşmuyor.',
  lotSikiligi: 'Bu parça sıkılaştırılmış muayenede; lot normal sıkılıkla kaydedilemez.',
  karakteristikSonucu: 'Karakteristik sonucu ölçülen değer ve toleransla uyuşmuyor.',
  muayeneSonucu: 'Muayene sonucu karakteristiklerle ve belge kontrolüyle uyuşmuyor.',
  partiMiktari: 'Parti miktarı sıfırdan büyük bir sayı olmalı.',
  numuneSayisi: 'Numune sayısı 0 ile parti miktarı arasında olmalı.',
  ileriTarih: 'Kayıt tarihi bugünden ileri olamaz.',
  ciftNumara: 'Bu numarayla başka bir kayıt var.',
  parcaYok: 'Parça no Malzemeler\'de bulunamadı.',
  muayeneci: 'Muayeneci oturumdaki kişidir; başkası adına kayıt yalnız yöneticidedir.',
  izIslemi: 'Değişiklik izinin işlemi ya da kaydı geçersiz.',
  dofKapanisAdimi: 'Kapatmak için 8 adımın tamamı işaretlenmeli.',
  dofKapanisEtkinlik: 'Etkinlik doğrulanmadan DÖF kapatılamaz.',
  dofKapanisKokNeden: 'Kök neden girilmeden DÖF kapatılamaz.',
  dofKapatmaIzni: 'Denetim bulgusunun düzeltici faaliyetini Genel Müdür ya da yardımcısı kapatır.',
  dofKaynakDegismez: 'Düzeltici faaliyetin denetim kaynağı değiştirilemez.',
  dofYok: 'DÖF bulunamadı.',
  dofEkiKapali: 'Kapanmış denetim DÖF\'ünün eki değiştirilemez ve silinemez.',
  dofDenetimdenDegil: 'Bu DÖF denetim bulgusundan açılmadı; DÖF formundan kapatılır.',
  dofTermini: 'DÖF termini açılış gününden önce olamaz.',
  ncrMrbKarari: 'MRB kararı verilmeden NCR kapatılamaz.',
  ncrOnayReferansi: 'Müşteri onaylı kararda onay referansı gerekli.',
  ncrMiktari: 'Etkilenen miktar 0 ya da daha büyük, en çok üç ondalıklı bir sayı olmalı.',
  virTalebi: 'Müşteriye göndermek için talep edilen karar ve teknik gerekçe gerekli; tamirde tamir adımları da.',
  virKarari: 'Müşteri kararı işlenmeden VIR "Karar geldi" ya da "Kapalı" olamaz.',
  virMusteriBilgisi: 'Müşteri kararında müşteri yetkilisi ve onay tarihi gerekli.',
  ncrBagliSilinmez: 'Bağlı DÖF ya da müşteri onayı (VIR) var; uygunsuzluk silinemez, kapatın.',
  virGonderildi: 'Müşteriye gönderilmiş VIR\'in içeriği değişmez; değiştirmek için önce Taslak\'a alın.',
} as const;

// Uygulamanın rolleri ve ayarları bu kayıtlardadır; giriş TMI oturumu olduğu için onları yalnız yönetici değiştirir.
const YONETICI_KOLEKSIYONLARI: readonly string[] = ['kullanici', 'settings'];
export const yoneticiKoleksiyonuMu = (koleksiyon: string): boolean => YONETICI_KOLEKSIYONLARI.includes(koleksiyon);
// 3926 a: kullanıcı ve rol kayıtları (kişi adı, rol) yalnız yöneticiye okunur; ayarlar herkese okunur (uygulama onları kullanır).
// Eşitleme imleci süzülmeden önceki son sürümdür: süzülen satır sonraki çekişte yeniden istenmez.
export const yoneticiyeOkunurMu = (koleksiyon: string): boolean => koleksiyon === 'kullanici';
export function degisiklikleriSuz<T extends { koleksiyon: string }>(satirlar: readonly T[], yonetici: boolean): T[] {
  return yonetici ? [...satirlar] : satirlar.filter((x) => !yoneticiyeOkunurMu(x.koleksiyon));
}

// Listelerin "Açan / düzenleyen" sütunu (5365). Ayar ve silinmiş kayıtta iz yoktur.
export const izGosterilir = (x: { koleksiyon: string; govde: unknown }): boolean => x.koleksiyon !== 'settings' && x.govde !== null;
// Kayıt geçmişi bu gün başladı; ondan önce yazılmış ilk hâlin kaydı açan olduğu bilinmez, uydurulmaz.
export const GECMIS_BASLADI = '2026-10-20T00:00:00+03:00';
export function kayitIziHami(x: { yazanId: number; degisti: string; ilkYazanId: number | null; ilkYazildi: string | null }): KayitIziHam {
  const degismis = x.ilkYazildi !== null;
  const ilk = degismis ? { id: x.ilkYazanId, zaman: x.ilkYazildi! } : { id: x.yazanId, zaman: x.degisti };
  const bilinir = Date.parse(ilk.zaman) >= Date.parse(GECMIS_BASLADI);
  return {
    acanId: bilinir ? ilk.id : null, acilis: bilinir ? ilk.zaman : null,
    duzenleyenId: degismis || !bilinir ? x.yazanId : null, duzenleme: degismis || !bilinir ? x.degisti : null,
  };
}

// Soru 229 a: uygulamanın ekranda rol seviyesiyle sınırladığı kaynak kayıtları (tedarikçi ve form şablonu; uygulamada Kalite
// mühendisi) sunucuda onay işlemini ister. Silme ve arşivleme yöneticinindir (uygulamada Kalite yöneticisi).
const KAYNAK_KOLEKSIYONLARI: readonly string[] = [TEDARIKCI_KOLEKSIYONU, 'tpl'];
export const kaynakKoleksiyonuMu = (koleksiyon: string): boolean => KAYNAK_KOLEKSIYONLARI.includes(koleksiyon);
// Soru 260 a: belge, Teknik kütüphane bayrağı ve form şablonu (varsayılana dönüş) onay işlemiyle de silinir; öteki silmeler yöneticinindir.
const ONAYLA_SILINENLER: readonly string[] = ['belge', 'bayrak', 'tpl'];
export const onaylaSilinirMi = (koleksiyon: string): boolean => ONAYLA_SILINENLER.includes(koleksiyon);

// Giriş TMI oturumudur: uygulamanın kullanıcı kaydı PIN özeti taşımaz (eski yedekten ya da eski ekrandan gelse de saklanmaz).
export function pinsiz<T extends Record<string, unknown>>(koleksiyon: string, govde: T): T {
  if (koleksiyon !== 'kullanici' || !Object.hasOwn(govde, 'pin')) return govde;
  const kalan = { ...govde };
  delete kalan.pin;
  return kalan;
}

// Değişiklik izi yalnız eklenir: var olan iz kaydının üzerine yazılmaz, iz kaydı silinmez (uygulamanın yerel sunucusundaki kural).
export function izReddi(koleksiyon: string, islem: 'yaz' | 'sil', doluKayitVar: boolean): 'izDegismez' | 'izSilinmez' | null {
  if (koleksiyon !== IZ_KOLEKSIYONU) return null;
  if (islem === 'sil') return 'izSilinmez';
  return doluKayitVar ? 'izDegismez' : null;
}

// Onay ve kapanış kararları uygulamanın kayıt gövdesindedir. Genel kayıt yazması bunları değiştiremez (onay sahteciliği,
// kart #1583); yalnız onay ucu değiştirir. Serbest geçiş, kaydı dolduranın kendi adımıdır: formu taslak tutmak ya da onaya
// göndermek, uygunsuzluğu ve DÖF'ü kapanmamış durumlar arasında yürütmek. Kapatmak ve yeniden açmak karardır.
type Deger = unknown;
interface OnayAlani {
  degerler: readonly string[] | null;
  serbest?: (onceki: Deger, yeni: Deger) => boolean;
}
const kapanmamis = (kapali: string) => (onceki: Deger, yeni: Deger): boolean => onceki !== kapali && yeni !== kapali;
const FORM_SERBEST: readonly Deger[] = [undefined, 'Taslak', 'Onay bekliyor'];
// MRB kararı da karardır (195 a, B18): kararsız hâl ("Karar bekliyor" ya da boş) kaydı dolduranındır, karar onay ucundan girer.
// Değer serbest metin kalır: eski kayıtlar kısa adla ("Tamir") durur ve KM-K90 kararı baş eşleşmeyle okur.
export const MRB_KARARI_BEKLIYOR = 'Karar bekliyor';
const MRB_KARARSIZ: readonly Deger[] = [undefined, null, '', MRB_KARARI_BEKLIYOR];
// 4024 a (M2): VIR taslağı yazma işlemiyle yürür; müşteriye gönderme ve müşteri dönüşünü işleme onay işlemidir (yeni işlem yok).
const VIR_TASLAK: readonly Deger[] = [undefined, null, '', KM_VIR_TASLAK];
const BOS: readonly Deger[] = [undefined, null, ''];
const ikisiBos = (o: Deger, y: Deger): boolean => BOS.includes(o) && BOS.includes(y);
// Genel yazmanın onay alanı reddi bu alan adıyla döner: köprü aynı kaydı onay ucuna gönderir.
export const ONAY_ALANI_HATASI: KmOnayReddiAlani = 'onay';
export const FORM_ONAYLANDI = 'Onaylandı';
export const ONAY_ALANLARI: Readonly<Partial<Record<KaliteMerkeziKoleksiyonu, Readonly<Record<string, OnayAlani>>>>> = {
  frm: {
    durum: {
      degerler: ['Taslak', 'Onay bekliyor', FORM_ONAYLANDI],
      serbest: (o, y) => FORM_SERBEST.includes(o) && y !== undefined && FORM_SERBEST.includes(y),
    },
    onaylayan: { degerler: null },
    onayTarih: { degerler: null },
    onayNot: { degerler: null },
    onayGeriAlan: { degerler: null },
    onayGeriAlmaZamani: { degerler: null },
  },
  ncr: {
    durum: { degerler: ['Açık', 'MRB değerlendirmesinde', 'DÖF açıldı', UYGUNSUZLUK_KAPALI], serbest: kapanmamis(UYGUNSUZLUK_KAPALI) },
    mrb: { degerler: null, serbest: (o, y) => MRB_KARARSIZ.includes(o) && MRB_KARARSIZ.includes(y) },
  },
  capa: { durum: { degerler: ['Açık', 'Kapalı'], serbest: kapanmamis('Kapalı') } },
  vir: {
    durum: { degerler: KM_VIR_DURUMLARI, serbest: (o, y) => VIR_TASLAK.includes(o) && VIR_TASLAK.includes(y) },
    musteriKarari: { degerler: KM_VIR_KARARLARI, serbest: ikisiBos },
    ozelSartlar: { degerler: null, serbest: ikisiBos },
    musteriYetkili: { degerler: null, serbest: ikisiBos },
    musteriUnvan: { degerler: null, serbest: ikisiBos },
    musteriOnayTarihi: { degerler: null, serbest: ikisiBos },
  },
  sup: { onay: { degerler: KM_TEDARIKCI_DURUMLARI } },
};

const ayni = (a: Deger, b: Deger): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Genel yazmanın değiştirmek istediği ve serbest olmayan onay alanları; boşsa yazma onay alanına dokunmuyordur.
export function onayDegisiklikleri(koleksiyon: string, onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): string[] {
  const alanlar = ONAY_ALANLARI[koleksiyon as KaliteMerkeziKoleksiyonu] ?? {};
  return Object.entries(alanlar)
    .filter(([ad, a]) => {
      const o = onceki?.[ad];
      const y = yeni[ad];
      return !ayni(o, y) && !(a.serbest?.(o, y) ?? false);
    })
    .map(([ad]) => ad);
}

// Onay ucunun kabul ettiği değerler uygulamanın seçenekleridir; serbest metin alanlarında (not) yalnız metin aranır.
export function onayDegeriGecerliMi(koleksiyon: string, govde: Record<string, unknown>): boolean {
  const alanlar = ONAY_ALANLARI[koleksiyon as KaliteMerkeziKoleksiyonu] ?? {};
  return Object.entries(alanlar).every(([ad, a]) => {
    const d = govde[ad];
    if (d === undefined || d === null) return true;
    return a.degerler === null ? typeof d === 'string' : a.degerler.includes(d as string);
  });
}

export const onayAlaniVarMi = (koleksiyon: string): boolean => ONAY_ALANLARI[koleksiyon as KaliteMerkeziKoleksiyonu] !== undefined;

// Form onayında kişi ve zaman istemciden alınmaz: onaylayan ve onay günü oturumdaki kişi ve tesisin bugünüdür. Onaylı formun
// onayı geri alınınca (durum "Onaylandı"dan çıkar) onaylayan ve gün kalkar, geri alan ve saati yazılır (kullanıcı kararı
// 17.10.2026, "Eklensin"). Bu alanlar istemcinin gövdesinden hiç alınmaz: önceki değerleri korunur.
const SUNUCU_FORM_ALANLARI = ['onaylayan', 'onayTarih', 'onayGeriAlan', 'onayGeriAlmaZamani'] as const;
export interface SunucuOnayKisisi { ad: string; gun: string; saat: string }
export function sunucuOnayi(
  koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>, k: SunucuOnayKisisi,
): Record<string, unknown> {
  if (koleksiyon !== 'frm') return govde;
  const g: Record<string, unknown> = { ...govde };
  for (const a of SUNUCU_FORM_ALANLARI) {
    if (onceki !== null && Object.hasOwn(onceki, a)) g[a] = onceki[a];
    else delete g[a];
  }
  if (onceki?.durum === FORM_ONAYLANDI && g.durum !== FORM_ONAYLANDI) {
    delete g.onaylayan;
    delete g.onayTarih;
    return { ...g, onayGeriAlan: k.ad, onayGeriAlmaZamani: k.saat };
  }
  return { ...g, onaylayan: k.ad, onayTarih: k.gun };
}

// Onayı geri alınan form taslağa döner; içeriği aynı kalır, dolduran düzeltip yeniden onaya gönderir.
export const FORM_TASLAK = 'Taslak';
export const onayiGeriAlinmis = (onceki: Record<string, unknown>, simdi: string): Record<string, unknown> =>
  ({ ...onceki, durum: FORM_TASLAK, guncelleme: simdi });

// Onaylanmış form kilitlidir (kullanıcı kararı 16.10.2026, "Kilitle"): içeriği değişmez, silinmez. Değişiklik yalnız onay ucundan,
// durum "Onaylandı"dan çıkarılarak (onay geri alınarak) yapılır. Aynı gövdeyi yeniden yazmak değişiklik sayılmaz.
const sirali = (d: unknown): unknown =>
  Array.isArray(d) ? d.map(sirali)
    : d !== null && typeof d === 'object' ? Object.fromEntries(Object.keys(d).sort().map((k) => [k, sirali((d as Record<string, unknown>)[k])]))
      : d;
export const onayliFormMu = (koleksiyon: string, govde: Record<string, unknown> | null): boolean =>
  koleksiyon === 'frm' && govde?.durum === FORM_ONAYLANDI;
export function onayliFormReddi(koleksiyon: string, onceki: Record<string, unknown> | null, yeni: Record<string, unknown> | null): boolean {
  if (!onayliFormMu(koleksiyon, onceki)) return false;
  if (yeni === null) return true;
  return yeni.durum === FORM_ONAYLANDI && JSON.stringify(sirali(onceki)) !== JSON.stringify(sirali(yeni));
}

// KM-K89 (258 a, 19.10.2026): kapanmış NCR ve sonuçlanmış (Kabul, Ret) muayene kilitlidir; yazma, onay ve silme reddedilir, düzeltme
// yeni kayıtla yapılır.
// B16: uygulamanın ekranda kilitlediği kapanmış DÖF ve kararı verilmiş lot kabul kaydı da aynı kilittedir (uygulamanın `isLocked`
// kuralı). Lot kararı formun hesabıdır; "yeniden başlat" (`tip: reset`) kaydı muayene değildir, kilitlenmez.
const SONUCLU_MUAYENE: readonly string[] = ['Kabul', 'Ret'];
export const DOF_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'capa';
export const VIR_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'vir';
export const LOT_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'lot';
export function kapanmisKayitMi(koleksiyon: string, govde: Record<string, unknown> | null): boolean {
  const alan = (a: string): string => (typeof govde?.[a] === 'string' ? (govde[a] as string).trim() : '');
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU || koleksiyon === DOF_KOLEKSIYONU) return alan('durum') === UYGUNSUZLUK_KAPALI;
  if (koleksiyon === VIR_KOLEKSIYONU) return alan('durum') === KM_VIR_KAPALI;
  if (koleksiyon === 'insp') return SONUCLU_MUAYENE.includes(alan('sonuc'));
  if (koleksiyon === LOT_KOLEKSIYONU) return alan('karar') !== '' && alan('tip') !== 'reset';
  return false;
}

// 228 a: uygulamanın "Arşive al" komutu kapanmış, sonuçlanmış ve onaylı kaydı listeden kaldırmak için yalnız `arsiv` bayrağını
// ve kendi yazma damgasını (`guncelleme`) değiştirerek yeniden yazar. Kilitli içerik değişmediği için bu yazma kilide takılmaz;
// bayrak yalnız açık ya da kapalıdır, içerik taşıyamaz. Bayrağı yalnız yönetici değiştirir (229 a; uygulamada Kalite yöneticisi).
export const ARSIV_ALANI = 'arsiv';
const ARSIV_DISI = new Set([ARSIV_ALANI, 'guncelleme']);
const arsivDisi = (g: Record<string, unknown>): string =>
  JSON.stringify(sirali(Object.fromEntries(Object.entries(g).filter(([k]) => !ARSIV_DISI.has(k)))));
export const arsivDegisiyor = (onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): boolean =>
  !ayni(onceki?.[ARSIV_ALANI], yeni[ARSIV_ALANI]);
export function yalnizArsivDegisiyor(onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): boolean {
  if (onceki === null) return false;
  const bayrak = yeni[ARSIV_ALANI];
  if (bayrak !== undefined && typeof bayrak !== 'boolean') return false;
  return arsivDegisiyor(onceki, yeni) && arsivDisi(onceki) === arsivDisi(yeni);
}

// KM-K85 (kullanıcı kararı 85, 19.10.2026): kalibrasyonu geçersiz cihazla ölçüm sunucuda reddedilir. Cihaz uygulamanın `dev`
// kaydıdır. KM-K88 (262 a): geçerliliği yalnız kalibrasyon modülü verir; uygulamanın kendi tarihi elle ileri alınabildiği için
// sayılmaz. Cihaz kodu kalibrasyondaki alet numarasıyla eşlenir (numara orada kırpılmış büyük harftir); geçerli ve yaklaşan
// kullanılır, eşi olmayan kanıtsızdır. Önceki hâlinde aynı cihaz ve aynı değerlerle duran karakteristik yeni ölçüm değildir:
// aletin süresi ölçümden sonra dolduysa kayıt düzenlenebilir kalır.
export const MUAYENE_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'insp';
// Üretim emrinin ölçümü resimdeki balona girer; elle muayeneye yeni emir bağlanmaz. Eskiden bağlanmış muayene emriyle bitirilir.
export function yeniMuayeneEmri(koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): string | null {
  const emir = koleksiyon === MUAYENE_KOLEKSIYONU ? metin(govde.emir) : '';
  return emir === '' || emir === metin(onceki?.emir) ? null : emir;
}
// Bilgisi kayıttan dolan yerleşik form (KF-10, 13, 19, 20, 21): yeni kayıt açılmaz, açılmış olan bitirilir.
export function kapananFormReddi(koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): string | null {
  const kod = metin(govde.kod);
  const f = koleksiyon === 'frm' && metin(onceki?.kod) !== kod ? kapananForm(kod) : null;
  return f === null ? null : kapananFormMetni(kod, f);
}
// 5412: eski ürün durum etiketinin içeriği kapalıdır; onay, iade, arşiv ve yazma damgası sürer. Kod, tasarım metni ve sonuç da içeriktir:
// biri değişirse aynı değerler başka durum olarak okunur.
const DURUM_ETIKETI_KODU = 'KF-19';
const DURUM_ETIKETI_SERBEST: ReadonlySet<string> = new Set(['_id', 'durum', 'onayNot', ...SUNUCU_FORM_ALANLARI, ARSIV_ALANI, 'guncelleme']);
const durumEtiketiIcerigi = (g: Record<string, unknown>): string =>
  JSON.stringify(sirali(Object.fromEntries(Object.entries(g).filter(([k, d]) => d !== undefined && !DURUM_ETIKETI_SERBEST.has(k)))));
export const durumEtiketiReddi = (koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): boolean =>
  koleksiyon === 'frm' && onceki !== null && metin(onceki.kod) === DURUM_ETIKETI_KODU && durumEtiketiIcerigi(onceki) !== durumEtiketiIcerigi(govde);
export const CIHAZ_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'dev';
export const GECERSIZ_CIHAZ_ALANI = 'cihaz';

const metin = (d: unknown): string => (typeof d === 'string' ? d.trim() : '');

export function cihazGecerliMi(cihaz: Record<string, unknown> | null, aletDurumlari: ReadonlyMap<string, AletDurumu>): boolean {
  const no = metin(cihaz?.kod).toUpperCase();
  const durum = no === '' ? undefined : aletDurumlari.get(no);
  return durum === 'gecerli' || durum === 'yaklasan';
}

// 329 a: ölçü aletlerinin tek kaynağı Kalibrasyon modülüdür. Uygulamanın cihaz listesi (`dev`) ondan salt okunur gelir; eski `dev`
// kayıtları silinmez. Ölçüm kaydı cihazı kimliğiyle tutar: aynı kodlu eski kaydın kimliği korunur, yeni aletin kimliği `kal-<alet>`tir.
export interface OlcuAleti {
  id: number; no: string; tur: string; ad: string | null; olcmeAraligi: string | null; yer: string | null; periyotGun: number;
  kullanimDisi: boolean; sonKalibrasyon: string | null; durum: AletDurumu; vade: string | null; kalanGun: number | null;
  kayitlar: readonly { tarih: string; sonuc: 'uygun' | 'uygunsuz'; sertifikaNo: string | null; aciklama: string | null }[];
}
export interface CihazKaydi { kimlik: string; govde: Record<string, unknown> }

export const OLCU_ALETI_KAYIT_ADEDI = 20;
const KALIBRASYON_KIMLIGI = /^kal-([1-9]\d{0,9})$/;
export const kalibrasyonKimligi = (aletId: number): string => `kal-${String(aletId)}`;
export function kalibrasyonAletKimligi(kimlik: string): number | null {
  const e = KALIBRASYON_KIMLIGI.exec(kimlik);
  return e === null ? null : Number(e[1]);
}

// Kalibrasyonda karşılığı olmayan alanlar (marka, seri, çözünürlük, laboratuvar, izlenebilirlik) hiç yazılmaz; metin alanları
// boş metindir, sıfır ya da uydurma değer yazılmaz. Periyot ay olarak gün / 30'dur ve yuvarlanmaz; durum `periyotGun` ile hesaplanır.
// B17: durum, vade ve kalan gün Kalibrasyonun veritabanı gününe göre hesapladığıdır; ölçüm denetimi (KM-K88) de bu durumu kullanır,
// ekran onu gösterir ve tarayıcı saatiyle ayrışmaz. Eşi olmayan eski kayıtta bu alanlar yoktur (ekran kuralı yerelde koşar).
export function olcuAletiGovdesi(a: OlcuAleti): Record<string, unknown> {
  const sonUygun = [...a.kayitlar].reverse().find((k) => k.sonuc === 'uygun' && k.tarih === a.sonKalibrasyon);
  return {
    aletId: a.id,
    kod: a.no,
    ad: a.ad ?? '',
    tip: a.tur,
    lokasyon: a.yer ?? '',
    aralik: a.olcmeAraligi ?? '',
    sonKal: a.sonKalibrasyon ?? '',
    periyot: a.periyotGun / 30,
    periyotGun: a.periyotGun,
    sertifika: sonUygun?.sertifikaNo ?? '',
    kullanimDisi: a.kullanimDisi,
    gecmis: a.kayitlar.map((k) => ({ tarih: k.tarih, sonuc: k.sonuc === 'uygun' ? 'Uygun' : 'Uygun değil', sertifika: k.sertifikaNo ?? '', not: k.aciklama ?? '' })),
    kalibrasyondan: true,
    kalibrasyonDurumu: a.durum,
    kalibrasyonVadesi: a.vade,
    kalibrasyonKalanGun: a.kalanGun,
  };
}

// Her alet bir cihazdır; aletle eşleşmeyen eski kayıt kimliğiyle kalır ama kalibrasyon bilgisi boşaltılır (sunucu da onu geçersiz sayar).
export function olcuAletleriListesi(aletler: readonly OlcuAleti[], eskiler: readonly CihazKaydi[]): CihazKaydi[] {
  const sirali = [...eskiler].sort((x, y) => (x.kimlik < y.kimlik ? -1 : x.kimlik > y.kimlik ? 1 : 0));
  const kodlar = new Map<string, string>();
  for (const e of sirali) {
    const kod = metin(e.govde['kod']).toUpperCase();
    if (kod !== '' && !kodlar.has(kod)) kodlar.set(kod, e.kimlik);
  }
  const baglanan = new Set<string>();
  const liste = aletler.map((a) => {
    const eski = kodlar.get(a.no.toUpperCase());
    if (eski !== undefined) baglanan.add(eski);
    return { kimlik: eski ?? kalibrasyonKimligi(a.id), govde: olcuAletiGovdesi(a) };
  });
  for (const e of sirali) if (!baglanan.has(e.kimlik)) liste.push({ kimlik: e.kimlik, govde: { ...e.govde, sonKal: '', kalibrasyondaYok: true } });
  return liste;
}

// `kal-` kimlikli cihazın kaydı yoktur; Kalibrasyondaki aletin numarasından kurulur (cihazGecerliMi kodla eşler).
export function kalibrasyonCihazi(aletler: readonly Pick<OlcuAleti, 'id' | 'no'>[], aletId: number): Record<string, unknown> | null {
  const alet = aletler.find((a) => a.id === aletId);
  return alet === undefined ? null : { kod: alet.no };
}

interface Karakteristik { ad?: unknown; balon?: unknown; cihaz?: unknown; olcum?: unknown; olcumler?: unknown }
const karakteristikler = (govde: Record<string, unknown> | null): Karakteristik[] =>
  Array.isArray(govde?.chars) ? govde.chars.filter((c): c is Karakteristik => c !== null && typeof c === 'object') : [];
const olcumIzi = (c: Karakteristik): string => JSON.stringify([metin(c.cihaz), metin(c.olcum), Array.isArray(c.olcumler) ? c.olcumler : []]);
const olculmus = (c: Karakteristik): boolean =>
  metin(c.olcum) !== '' || (Array.isArray(c.olcumler) && c.olcumler.some((v) => metin(v) !== ''));

// Yazılacak muayenede yeni ölçümü olan karakteristiklerin cihaz kimlikleri (sırasıyla, tekrarsız).
export function yeniOlcumCihazlari(koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): string[] {
  if (koleksiyon !== MUAYENE_KOLEKSIYONU) return [];
  const eskiler = new Set(karakteristikler(onceki).map(olcumIzi));
  const yeniler = karakteristikler(govde).filter((c) => metin(c.cihaz) !== '' && olculmus(c) && !eskiler.has(olcumIzi(c)));
  return [...new Set(yeniler.map((c) => metin(c.cihaz)))];
}

// KM-K90 (229 a, 147 b; koordinatör kararı 19.10.2026): NCR MRB kararı "Olduğu gibi kullan" ya da "Tamir" ile kapanınca karantinaya
// aldığı partiler serbest bırakılır. Yeniden işle, Hurda ve Tedarikçiye iade stoğa dokunmaz: parti karantinada kalır, çıkışı depo ya da
// ilgili modül yapar. Kapalı kayıt değişmediğinden (KM-K89) istek yalnız kapanışta bir kez doğar.
const SERBEST_BIRAKAN_MRB: readonly string[] = ['Olduğu gibi kullan', 'Tamir'];
export const serbestBirakanMrb = (govde: Record<string, unknown>): string | null => {
  const mrb = typeof govde.mrb === 'string' ? govde.mrb.trim() : '';
  return SERBEST_BIRAKAN_MRB.some((k) => mrb.startsWith(k)) ? mrb : null;
};
export function serbestBirakmaIstegi(koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): boolean {
  if (koleksiyon !== UYGUNSUZLUK_KOLEKSIYONU) return false;
  const durum = (g: Record<string, unknown> | null) => (typeof g?.durum === 'string' ? g.durum.trim() : '');
  if (durum(govde) !== UYGUNSUZLUK_KAPALI || durum(onceki) === UYGUNSUZLUK_KAPALI) return false;
  return serbestBirakanMrb(govde) !== null;
}

// KM-K90: karantina defterindeki bir red girişi, defterine yazan NCR kapanan NCR'nin kendisiyse, hâlâ açıksa ya da serbest bırakan
// MRB kararıyla kapandıysa NCR'nin bıraktığı redi sayılır. Silinmiş ya da Hurda, Yeniden işle, İade ile kapanmış NCR'nin redi bırakılmaz.
export function serbestBirakanNcrMi(kimlik: string, govde: Record<string, unknown> | null, kapanan: string): boolean {
  if (kimlik === kapanan) return true;
  if (govde === null) return false;
  if ((typeof govde.durum === 'string' ? govde.durum.trim() : '') !== UYGUNSUZLUK_KAPALI) return true;
  return serbestBirakanMrb(govde) !== null;
}

// Stoktan ne ayrılacağını belirleyen alanlardan biri değişti mi. "5", 5 ve "5,0" aynı miktardır; okunamayan yazıldığı gibi karşılaştırılır.
const ayirmaMetni = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const miktarAnahtari = (v: unknown): string => (ncrMiktariOkunurMu(v) ? String(ncrKarantinaMiktari(v)) : `"${ayirmaMetni(v)}"`);
export const ayirmaAlaniDegisti = (onceki: Readonly<Record<string, unknown>>, govde: Readonly<Record<string, unknown>>): boolean =>
  ['lot', 'emir', 'parcaNo'].some((k) => ayirmaMetni(onceki[k]) !== ayirmaMetni(govde[k])) || miktarAnahtari(onceki.miktar) !== miktarAnahtari(govde.miktar);

// Uygunsuzluk kaydının stokta karantinaya alacağı parti anahtarı (229 a): açık NCR'nin lotu ya da iş emri. Lot, emir, parça no ve miktarı
// aynı kalan düzeltme yeniden istemez (5399); kapalıdan yeniden açılan ister. Hangi partiye düştüğünü stok çözer.
export function karantinaIstegi(
  koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>,
): { lotNo: string | null; emirNo: string | null } | null {
  if (koleksiyon !== UYGUNSUZLUK_KOLEKSIYONU) return null;
  const acik = (g: Record<string, unknown>) => metin(g.durum) !== UYGUNSUZLUK_KAPALI;
  const anahtar = (g: Record<string, unknown>) => ({ lotNo: metin(g.lot) || null, emirNo: metin(g.emir) || null });
  const yeni = anahtar(govde);
  if (!acik(govde) || (yeni.lotNo === null && yeni.emirNo === null)) return null;
  return onceki !== null && acik(onceki) && !ayirmaAlaniDegisti(onceki, govde) ? null : yeni;
}

const MIKTAR_BICIMI = /^(\d+)(?:\.(\d{1,3}))?$/;
const miktarMetni = (v: unknown): string => String(v ?? '').trim().replace(',', '.');
export const ncrMiktariOkunurMu = (v: unknown): boolean => miktarMetni(v) === '' || MIKTAR_BICIMI.test(miktarMetni(v));
// KM-11 a (kart 1848): NCR'nin etkilenen miktarı karantinanın üst sınırıdır (stok miktarı biçimi, binde tam sayı). Boşsa null: bütün parti
// alınır. Sıfırda ve okunamayan miktarda hiç parça alınmaz (5399).
export function ncrKarantinaMiktari(v: unknown): bigint | null {
  const m = miktarMetni(v);
  return m === '' ? null : MIKTAR_BICIMI.test(m) ? binde(m) : 0n;
}
// 5399: uygunsuzluğun stoktan daha ayıracağı. ayrilan: bu kaydın eşleşen lotlardan bugüne kadar ayırdığı; parça sonradan kullanılsa ya da
// reddedilse de ayrılmış sayılır, yerine sağlam parça alınmaz. Miktar boşsa null (lotun hepsi); kayıt daha önce ayırdıysa boş miktar yenisini istemez.
export function ayrilacakMiktar(miktar: unknown, ayrilan: bigint): bigint | null {
  const istenen = ncrKarantinaMiktari(miktar);
  if (istenen === null) return ayrilan > 0n ? 0n : null;
  return istenen > ayrilan ? istenen - ayrilan : 0n;
}
// Stok miktarı en çok üç ondalıklıdır; binde birle sayılır.
export const binde = (m: string): bigint => {
  const p = MIKTAR_BICIMI.exec(m.trim());
  if (!p) throw new Error(`Miktar biçimi geçersiz: ${m}`);
  return BigInt(p[1] ?? '0') * 1000n + BigInt((p[2] ?? '').padEnd(3, '0'));
};
export const bindeMetni = (b: bigint): string => `${b / 1000n}${b % 1000n === 0n ? '' : `.${(b % 1000n).toString().padStart(3, '0').replace(/0+$/, '')}`}`;

export interface BekleyenEmir { id: number; emirNo: string; parcaNo: string; parcaAd: string; adet: number }

// ayrilan: karar bekleyenin sınır dışı ölçümle ayrılmış kısmı (4877 D3c); kararı ilk parça kararı değildir.
export interface BekleyenAdim { isEmriId: number | null; opNo: number | null; kararBekliyor: number; ayrilan: number }

// 3755: emrin parça revizyonu (sabitlenen; null seçilmemiş) ile kalitedeki etkin resimlerin revizyonları. Resimler arasında emrin revizyonu
// yoksa ve en az birinin kodu biliniyorsa uyarı; ölçüm durmaz. `ayni` gösterim kuralıyla karşılaştırır ("R00" ile "00" aynı).
export function kaliteResmiUyarisi(emirRev: string | null, resimRevleri: readonly (string | null)[], ayni: (a: string | null, b: string | null) => boolean): string | null {
  if (emirRev === null) return null;
  const bilinen = resimRevleri.filter((r): r is string => r !== null);
  if (bilinen.length === 0 || bilinen.some((r) => ayni(r, emirRev))) return null;
  return `Bu emir Rev ${emirRev} ile açıldı; elinizdeki resim Rev ${bilinen.join(', Rev ')}. Ölçümü Rev ${emirRev} çizimine göre yapın.`;
}

// İlk parça kararı bekleyenler: karar bekleyen sayımı olan açık emirlerin adımları, emir ve OP sırasıyla (325 a, 744 a).
export function ilkParcaBekleyenleri(emirler: readonly BekleyenEmir[], sayaclar: ReadonlyMap<number, readonly BekleyenAdim[]>) {
  return emirler
    .flatMap((e) => (sayaclar.get(e.id) ?? []).filter((a) => a.kararBekliyor > a.ayrilan).map((a) => ({
      uretimEmriId: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, isEmriId: a.isEmriId, opNo: a.opNo, adet: e.adet,
      kararBekleyenAdet: a.kararBekliyor - a.ayrilan,
    })))
    .sort((a, b) => a.uretimEmriId - b.uretimEmriId || (a.opNo ?? 0) - (b.opNo ?? 0));
}

// T4 (155 a): DÖF'ün tek sahibi Kalite Merkezi'dir. Başka modül (denetim hazırlığı) bulgusundan DÖF'ü buradan açar ve durumunu
// buradan okur; kendi DÖF'ünü tutmaz. Açılan kayıt uygulamanın DÖF formundaki biçimdedir ve kaynağıyla kaynak anahtarını taşır;
// aynı anahtar ikinci DÖF açmaz. Bulgunun maddesi başlığın önüne yazılır (uygulamanın DÖF listesi başlığı gösterir); seviye ve
// açıklama kaynak alanlarında durur. Bulguda termin ve sorumlu yoktur: boş metin yazılır, uygulama DÖF'ü düzenlerken ister.
export const DOF_KAYNAKLARI = ['denetim-hazirlik'] as const;
export type DofKaynagi = (typeof DOF_KAYNAKLARI)[number];
export const DOF_SEVIYELERI = ['major', 'minor'] as const;
export interface DofAcIstegi {
  kaynak: DofKaynagi; kaynakAnahtari: string; baslik: string; madde: string | null; seviye: (typeof DOF_SEVIYELERI)[number];
  aciklama: string | null;
  // Bulguyu düzeltecek kişi ve son gün; vermeyen çağıranda DÖF bunlar boş açılır, Kalite doldurur.
  sorumlu?: { id: number; ad: string }; termin?: string;
}
export const DOF_ANAHTAR_SINIRI = 200;

export function dofIstegiReddi(i: DofAcIstegi): 'dofKaynagi' | 'dofBasligi' | 'dofSeviyesi' | null {
  if (!(DOF_KAYNAKLARI as readonly string[]).includes(i.kaynak)) return 'dofKaynagi';
  if (typeof i.kaynakAnahtari !== 'string' || i.kaynakAnahtari === '' || i.kaynakAnahtari.length > DOF_ANAHTAR_SINIRI) return 'dofKaynagi';
  if (metin(i.baslik) === '') return 'dofBasligi';
  return (DOF_SEVIYELERI as readonly string[]).includes(i.seviye) ? null : 'dofSeviyesi';
}

// Kimlik kaynak ve anahtarın özetinden türer: aynı anahtar aynı kimliğe düşer, eşzamanlı iki açış ikinci kaydı açamaz. Anahtar
// serbest metindir (bulgunun maddesi ve metni); kimlik biçimine sığmadığı için özeti alınır.
export const dofKimligi = (kaynak: string, kaynakAnahtari: string): string =>
  `capa-${createHash('sha256').update(`${kaynak}\n${kaynakAnahtari}`).digest('hex').slice(0, 40)}`;

export function dofGovdesi(i: DofAcIstegi, no: string, gun: string): Record<string, unknown> {
  const madde = metin(i.madde);
  return {
    no, acilis: gun, termin: i.termin ?? '', baslik: madde === '' ? metin(i.baslik) : `${madde} ${metin(i.baslik)}`, sorumlu: i.sorumlu?.ad ?? '',
    ...(i.sorumlu === undefined ? {} : { sorumluKisi: i.sorumlu }), tur: 'Düzeltici', adim: 0,
    durum: 'Açık', etkinlik: 'Doğrulanmadı', kaynak: i.kaynak, kaynakAnahtari: i.kaynakAnahtari, kaynakMadde: madde, kaynakSeviye: i.seviye,
    kaynakAciklama: metin(i.aciklama),
  };
}

// Kaynak yalnız denetimden gelir; değişirse kapatma izni ve denetim sayfasındaki durum yanlış kayda bakar.
const DOF_KAYNAK_ALANLARI = ['kaynak', 'kaynakAnahtari', 'kaynakMadde', 'kaynakSeviye', 'kaynakAciklama', 'sorumluKisi'] as const;
export const dofKaynagiDegisiyor = (koleksiyon: string, onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): boolean =>
  koleksiyon === DOF_KOLEKSIYONU && DOF_KAYNAK_ALANLARI.some((a) => JSON.stringify(sirali(onceki?.[a] ?? null)) !== JSON.stringify(sirali(yeni[a] ?? null)));
export const denetimDofuKapaniyor = (koleksiyon: string, onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): boolean =>
  koleksiyon === DOF_KOLEKSIYONU && denetimDofuMu(yeni) && !kapanmisKayitMi(koleksiyon, onceki) && kapanmisKayitMi(koleksiyon, yeni);
// Kapanışta kanıt sayılan ek, kapanıştan sonra kayıt gibi durur.
export const kapanmisDenetimDofuMu = (govde: Record<string, unknown> | null): boolean =>
  govde !== null && denetimDofuMu(govde) && kapanmisKayitMi(DOF_KOLEKSIYONU, govde);
// Kapanışı bekleyen DÖF: açık, arşivde değil ve kapatma penceresinin istediği her şey dolu.
export const dofKapanisaHazir = (g: Record<string, unknown>, ekVar: boolean): boolean =>
  denetimDofuMu(g) && izlenir(DOF_KOLEKSIYONU, { kimlik: '', govde: g }) && denetimDofuEksikleri(g, ekVar).length === 0;

export interface DofDurumu { kimlik: string; no: string; durum: 'Açık' | 'Kapalı'; kapanis: string | null }
export function dofDurumu(kimlik: string, govde: Record<string, unknown>): DofDurumu {
  const kapali = kapanmisKayitMi(DOF_KOLEKSIYONU, govde);
  const kapanis = metin(govde.kapanis);
  return { kimlik, no: metin(govde.no) || kimlik, durum: kapali ? 'Kapalı' : 'Açık', kapanis: kapali && kapanis !== '' ? kapanis : null };
}

// 3478: kademeli uyarı kaynakları. Açık DÖF termini (son gün sayacı) ve MRB kararı bekleyen uygunsuzluk (bekleme sayacı, açılış
// gününden). Kapanmış, arşivdeki ve tarihi okunamayan kayıt girmez.
const GUN_BICIMI = /^\d{4}-\d{2}-\d{2}/;
type BelgeKaydi = { kimlik: string; govde: Record<string, unknown> };
const izlenir = (koleksiyon: string, k: BelgeKaydi): boolean => !kapanmisKayitMi(koleksiyon, k.govde) && k.govde[ARSIV_ALANI] !== true;
// Sorumlu ekranda düz metindir; kişi bağı yalnız yazılan ad hâlâ o kişininkiyse geçerlidir (Kalite başka ad yazmış olabilir).
export function dofSorumlusu(g: Record<string, unknown>): number | null {
  const k = g.sorumluKisi as { id?: unknown; ad?: unknown } | null | undefined;
  return typeof k?.id === 'number' && metin(k.ad) !== '' && metin(k.ad) === metin(g.sorumlu) ? k.id : null;
}
export interface AcikDof { kimlik: string; no: string; termin: string; sorumluId: number | null }
export function acikDofTerminleri(kayitlar: readonly BelgeKaydi[]): AcikDof[] {
  return kayitlar.flatMap((k) => {
    const termin = metin(k.govde.termin);
    if (!izlenir(DOF_KOLEKSIYONU, k) || !GUN_BICIMI.test(termin)) return [];
    return [{ kimlik: k.kimlik, no: metin(k.govde.no) || k.kimlik, termin: termin.slice(0, 10), sorumluId: dofSorumlusu(k.govde) }];
  });
}
export function kararBekleyenUygunsuzluklar(kayitlar: readonly BelgeKaydi[]): { kimlik: string; no: string; tarih: string }[] {
  return kayitlar.flatMap((k) => {
    const tarih = metin(k.govde.tarih);
    if (!izlenir(UYGUNSUZLUK_KOLEKSIYONU, k) || !MRB_KARARSIZ.includes(k.govde.mrb) || !GUN_BICIMI.test(tarih)) return [];
    return [{ kimlik: k.kimlik, no: metin(k.govde.no) || k.kimlik, tarih: tarih.slice(0, 10) }];
  });
}
// Yukarıdaki iki listenin tarih yazılmadığı için dışarıda bıraktığı açık kayıtlar (4881): denetim eksikleri "hepsi süresinde" demesin.
export function tarihsizAcikKayitlar(dofler: readonly BelgeKaydi[], ncrler: readonly BelgeKaydi[]): Record<'dofler' | 'ncrler', { kimlik: string; no: string }[]> {
  const ad = (k: BelgeKaydi) => ({ kimlik: k.kimlik, no: metin(k.govde.no) || k.kimlik });
  return {
    dofler: dofler.filter((k) => izlenir(DOF_KOLEKSIYONU, k) && !GUN_BICIMI.test(metin(k.govde.termin))).map(ad),
    ncrler: ncrler.filter((k) => izlenir(UYGUNSUZLUK_KOLEKSIYONU, k) && MRB_KARARSIZ.includes(k.govde.mrb) && !GUN_BICIMI.test(metin(k.govde.tarih))).map(ad),
  };
}

// 236 a: tedarikçi kaydının `firmaId` alanı Müşteri-Tedarikçi firmasının kimliğidir. Yok ya da boşsa null (eski kayıt); öteki
// her değer (metin, sıfır, kesir) geçersizdir.
export const TEDARIKCI_FIRMA_ALANI = 'firmaId';
export function tedarikciFirmaKimligi(govde: Record<string, unknown> | null): number | null | 'gecersiz' {
  const d = govde?.[TEDARIKCI_FIRMA_ALANI];
  if (d === undefined || d === null) return null;
  return typeof d === 'number' && Number.isSafeInteger(d) && d > 0 ? d : 'gecersiz';
}

// Firma seçicisinde yalnız aktif tedarikçi firmalar (tür tedarikçi ya da ikisi) listelenir; adla sıralı.
type SeciciFirmasi = { id: number; kod: string | null; ad: string; aktif: boolean; tur: string };
export const tedarikciFirmasiMi = (f: Pick<SeciciFirmasi, 'aktif' | 'tur'>): boolean => f.aktif && (f.tur === 'tedarikci' || f.tur === 'ikisi');
export function tedarikciFirmalari(firmalar: readonly SeciciFirmasi[]): { id: number; kod: string | null; ad: string }[] {
  return firmalar.filter(tedarikciFirmasiMi).map(({ id, kod, ad }) => ({ id, kod, ad })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr-TR') || a.id - b.id);
}
// 4367 D5: müşteri AQL listesinin seçicisi: aktif müşteri firmaları (müşteri ya da ikisi), ada göre.
export function musteriFirmalari(firmalar: readonly SeciciFirmasi[]): { id: number; kod: string | null; ad: string }[] {
  return firmalar.filter((f) => f.aktif && (f.tur === 'musteri' || f.tur === 'ikisi')).map(({ id, kod, ad }) => ({ id, kod, ad }))
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr-TR') || a.id - b.id);
}

// 236 a: firma başına Kalite Merkezi onay durumu. Firma kimliği olan kayıt yalnız o firmaya bağlanır. Kimliği olmayan eski kayıt
// bugünkü eşlemeyle bağlanır (iki tarafta kod varsa kod, yoksa ad; boşluk ve büyük-küçük harf sayılmaz); eşlemeyi bırakmak askıdaki
// eski tedarikçiyi sessizce açardı. Firmaya birden çok kayıt bağlanırsa en kısıtlayıcı durum geçerlidir. Onayı geçersiz ya da boş
// kayıt durum vermez; kaydı olmayan firma haritada yoktur.
// Sözleşmedeki sıra en az kısıtlayıcıdan en çoğadır.
const KISIT_SIRASI: readonly KmTedarikciDurumu[] = KM_TEDARIKCI_DURUMLARI;
type TedarikciKaydi = { firmaId: number | null; kod: string | null; ad: string; onay: string | null };
type FirmaAdi = { id: number; kod: string | null; ad: string };
export function tedarikciOnayDurumlari(kayitlar: readonly TedarikciKaydi[], firmalar: readonly FirmaAdi[]): Map<number, KmTedarikciDurumu> {
  const yalin = (x: string | null) => (x ?? '').trim().toLocaleLowerCase('tr-TR');
  const eslesir = (f: FirmaAdi, k: TedarikciKaydi) => (yalin(f.kod) !== '' && yalin(k.kod) !== '' ? yalin(f.kod) === yalin(k.kod) : yalin(k.ad) !== '' && yalin(f.ad) === yalin(k.ad));
  const sonuc = new Map<number, KmTedarikciDurumu>();
  const koy = (id: number, d: KmTedarikciDurumu) => {
    const o = sonuc.get(id);
    if (o === undefined || KISIT_SIRASI.indexOf(d) > KISIT_SIRASI.indexOf(o)) sonuc.set(id, d);
  };
  for (const k of kayitlar) {
    const d = KISIT_SIRASI.find((x) => x === k.onay);
    if (d === undefined) continue;
    const bagli = k.firmaId !== null ? firmalar.filter((f) => f.id === k.firmaId) : firmalar.filter((f) => eslesir(f, k));
    for (const f of bagli) koy(f.id, d);
  }
  return sonuc;
}

// ---- AQL numune planı (564 2 a, 4 a) -------------------------------------------------------------------------------------------
// Kabul muayenesinin planı Kalite Merkezi'nindir: Arkon kalite istasyonunun lot planı ve lot kararı buradan gelir, ekran ile sunucu aynı
// tabloyu kullanır. ISO 2859-1 / ANSI-ASQ Z1.4 tek örneklemeli tablolar uygulamanın `yeni/aql.ts` dosyasıyla aynıdır (eşitlik testi
// `aql.test.ts`'de). AQL yalnız lot kabul yöntemidir; tezgah içi "her N parça" sıklığı Hazırlık'ta elle kalır (564 2 a).
// Sayılar MIL-STD-105E Tablo I, II-A, II-B ile aynı değerlerdir (doğrulanmadı); standart metni kopyalanmaz, yalnız sayılar.
// 4367: opun AQL lot kuralı numune planındadır; seviye ve değer listeleri sözleşmedeki `KM_AQL_*` listeleriyle aynıdır (eşitlik testi).
export const AQL_SEVIYELERI = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'] as const;
const KOD_TABLOSU: readonly (readonly [number, number, string])[] = [[2, 8, 'AAAAAAB'], [9, 15, 'AAAAABC'], [16, 25, 'AABBBCD'], [26, 50, 'ABBCCDE'],
  [51, 90, 'BBCCCEF'], [91, 150, 'BBCDDFG'], [151, 280, 'BCDEEGH'], [281, 500, 'BCDEFHJ'], [501, 1200, 'CCEFGJK'], [1201, 3200, 'CDEGHKL'],
  [3201, 10000, 'CDFGJLM'], [10001, 35000, 'CDFHKMN'], [35001, 150000, 'DEGJLNP'], [150001, 500000, 'DEGJMPQ'], [500001, Infinity, 'DEHKNQR']];
const HARFLER = 'ABCDEFGHJKLMNPQRS'.split('');
const NUMUNELER = [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150];
export const AQL_DEGERLERI = ['0.010', '0.015', '0.025', '0.040', '0.065', '0.10', '0.15', '0.25', '0.40', '0.65', '1.0', '1.5', '2.5', '4.0', '6.5', '10'];
export const AQL_YUZDE_YUZ = '%100';
const NORMAL_DIZI: Record<number, [number, number]> = { 0: [0, 1], 3: [1, 2], 4: [2, 3], 5: [3, 4], 6: [5, 6], 7: [7, 8], 8: [10, 11], 9: [14, 15], 10: [21, 22] };
const SIKI_DIZI: Record<number, [number, number]> = { 0: [0, 1], 2: [1, 2], 3: [2, 3], 4: [3, 4], 5: [5, 6], 6: [8, 9], 7: [12, 13], 8: [18, 19] };
export const AQL_NORMAL = 'Normal';
export const AQL_SIKI = 'Sıkılaştırılmış';
export const AQL_DURDURULDU = 'Durduruldu';
export type AqlSiddeti = typeof AQL_NORMAL | typeof AQL_SIKI;

type Hucre = readonly [number, number] | '↓' | '↑' | null | undefined;
export function aqlHucresi(i: number, j: number, siddet: string): Hucre {
  if (siddet === AQL_SIKI) {
    const e = i + j - 16;
    if (e < 0 || e === 1) return '↓';
    if (e > 8) return '↑';
    return SIKI_DIZI[e];
  }
  if (i > 15) return null;
  const d = i + j - 14;
  if (d < 0 || d === 2) return '↓';
  if (d === 1 || d > 10) return '↑';
  return NORMAL_DIZI[d];
}

export function aqlKodHarfi(N: number, seviye: string): string | null {
  const r = KOD_TABLOSU.find((x) => N >= x[0] && N <= x[1]);
  const i = (AQL_SEVIYELERI as readonly string[]).indexOf(seviye);
  return r && i >= 0 ? r[2][i] ?? null : null;
}

// Uygulamanın planıyla aynı alanlar: kod (tablo harfi), kodK (ok kuralından sonraki harf), numune, Ac, Re, %100 muayene ve not.
export interface AqlPlani { kod: string; kodK: string; n: number; ac: number; re: number; yuzde100: boolean; not: string }
export function aqlPlani(Nh: number, seviye: string, aql: string, siddet: string): AqlPlani | null {
  const N = Math.floor(Nh);
  if (!Number.isFinite(N) || N < 2) return null;
  if (aql === AQL_YUZDE_YUZ) return { kod: '—', kodK: '—', n: N, ac: 0, re: 1, yuzde100: true, not: '%100 muayene, sıfır kabul' };
  const L = aqlKodHarfi(N, seviye);
  const j = AQL_DEGERLERI.indexOf(aql);
  if (!L || j < 0) return null;
  let i = HARFLER.indexOf(L);
  const enCok = siddet === AQL_SIKI ? 16 : 15;
  let v: Hucre;
  let not = '';
  for (let g = 0; g < 40; g++) {
    v = aqlHucresi(i, j, siddet);
    if (Array.isArray(v)) break;
    if (v === '↓') {
      if (i < enCok) i++;
      else {
        not = 'Tablo sınırı: üstteki plan kullanıldı';
        do i--; while (i > 0 && !Array.isArray(aqlHucresi(i, j, siddet)));
        v = aqlHucresi(i, j, siddet);
        break;
      }
    } else if (i > 0) i--;
    else {
      i++;
      not = 'A satırında yukarı ok: alttaki ilk plan kullanıldı';
    }
  }
  if (!Array.isArray(v)) return null;
  const hucre = v as readonly [number, number];
  const r: AqlPlani = { kod: L, kodK: HARFLER[i] ?? L, n: NUMUNELER[i] ?? N, ac: hucre[0], re: hucre[1], yuzde100: false, not };
  if (HARFLER[i] !== L && !not) r.not = `Ok kuralı: ${L} → ${HARFLER[i] ?? ''}`;
  if (r.n >= N) {
    r.yuzde100 = true;
    r.n = N;
    r.not = `${r.not ? `${r.not}; ` : ''}numune ≥ parti, %100 muayene`;
  }
  return r;
}

// Uygulamanın lot anahtarı (parça no ve tedarikçi; iç üretim `IC`) ve sıkılık geçişi: normalde 5 lotta 2 ret sıkılaştırır,
// sıkılaştırılmışta 5 ardışık kabul normale döndürür, 5 ret durdurur; `tip: reset` sıkılaştırılmıştan başlatır, yeniden sunum sayılmaz.
export const lotAnahtari = (parcaNo: unknown, tedarikci: unknown): string =>
  `${(typeof parcaNo === 'string' ? parcaNo : '').trim().toLocaleUpperCase('tr')}|${typeof tedarikci === 'string' && tedarikci !== '' ? tedarikci : 'IC'}`;
// Aynı gün yeniden başlatılıp yeni lot kararı verilirse karar yeniden başlatmadan sonradır; kayıt o günkü son lot numarasını taşır.
const lotSirasi = (l: Record<string, unknown>): string => {
  const no = typeof l['no'] === 'string' ? l['no'] : '';
  return l['tip'] === 'reset' && typeof l['sonLotNo'] === 'string' ? `${l['sonLotNo']}~` : no;
};
export const sonrakiKardeslerDisinda = (lotlar: readonly Record<string, unknown>[], isEmriId: number, an: string): Record<string, unknown>[] =>
  lotlar.filter((l) => lotunIsi(l['emirLotu'])?.isEmriId !== isEmriId || Date.parse(String(l['kararAni'])) <= Date.parse(an));
export function lotSikiligi(lotlar: readonly Record<string, unknown>[], anahtar: string): AqlSiddeti | typeof AQL_DURDURULDU {
  const alan = (l: Record<string, unknown>, a: string): string => (typeof l[a] === 'string' ? (l[a] as string) : '');
  const L = gecmiseGirenLotlar(lotlar.filter((l) => alan(l, 'anahtar') === anahtar)
    .sort((a, b) => alan(a, 'tarih').localeCompare(alan(b, 'tarih')) || lotSirasi(a).localeCompare(lotSirasi(b))));
  let st: AqlSiddeti | typeof AQL_DURDURULDU = AQL_NORMAL;
  let pencere: boolean[] = [];
  let sKabul = 0;
  let sRet = 0;
  for (const l of L) {
    if (l['tip'] === 'reset') {
      st = AQL_SIKI;
      sKabul = 0;
      sRet = 0;
      continue;
    }
    if (l['yenidenSunum'] === true) continue;
    const ok = l['karar'] === 'Kabul';
    if (st === AQL_DURDURULDU) continue;
    if (st === AQL_NORMAL) {
      pencere.push(ok);
      if (pencere.length > 5) pencere.shift();
      if (pencere.filter((x) => !x).length >= 2) {
        st = AQL_SIKI;
        pencere = [];
        sKabul = 0;
        sRet = 0;
      }
    } else if (ok) {
      sKabul++;
      if (sKabul >= 5) {
        st = AQL_NORMAL;
        pencere = [];
      }
    } else {
      sKabul = 0;
      sRet++;
      if (sRet >= 5) st = AQL_DURDURULDU;
    }
  }
  return st;
}

// Muayene planı: uygulamanın `settings/genel` kaydındaki varsayılan seviye ve sınıf AQL'leri (yoksa uygulamanın varsayılanları II,
// kritik %100, majör 1.0, minör 2.5) ile parti büyüklüğünden. Arkon'un istasyon planı tek numune sayısı ister: `n` örneklemeli
// sınıfların en büyük numunesidir (aynı numune bütün sınıflara bakılır); %100 muayeneli sınıf (varsayılanda kritik) yalnız kendi
// özelliklerinde bütün partiye bakar ve `n`'yi büyütmez, bütün sınıflar %100 ise `n` partidir. Sıkılık durdurulmuşsa plan yoktur
// (uygulama da yeni lotu kaydetmez).
export const AQL_SINIFLARI = ['Kritik', 'Majör', 'Minör'] as const;
export type AqlSinifi = (typeof AQL_SINIFLARI)[number];
const SINIF_ALANI: Record<AqlSinifi, 'kr' | 'mj' | 'mn'> = { Kritik: 'kr', Majör: 'mj', Minör: 'mn' };
export interface MuayeneAqlAyari { seviye: string; kr: string; mj: string; mn: string }
export function varsayilanAqlAyari(genel: Record<string, unknown> | null): MuayeneAqlAyari {
  const m = (a: string, v: string): string => (typeof genel?.[a] === 'string' && (genel[a] as string) !== '' ? (genel[a] as string) : v);
  return { seviye: m('seviye', 'II'), kr: m('kritik', AQL_YUZDE_YUZ), mj: m('major', '1.0'), mn: m('minor', '2.5') };
}

// 4367 D5: müşteriye göre AQL, `settings/genel` kaydının `musteriAql` listesinde ({ firmaId, firma, seviye, kritik, majör, minör }; firma
// adı yalnız ekran içindir). Kayıt genel yazmadan gelir, sunucu yorumlamaz: seçenek dışı değerli ya da kimliksiz satır yok sayılır, aynı
// müşteri iki kez yazılmışsa ilki geçerlidir. Öncelik çağıranındır: opun kuralı > müşterininki > (yalnız terminal) genel ayar.
const aqlDegeriMi = (v: unknown): v is string => typeof v === 'string' && (v === AQL_YUZDE_YUZ || AQL_DEGERLERI.includes(v));
export function musteriAqlAyarlari(genel: Record<string, unknown> | null): Map<number, MuayeneAqlAyari> {
  const sonuc = new Map<number, MuayeneAqlAyari>();
  const liste = genel?.['musteriAql'];
  if (!Array.isArray(liste)) return sonuc;
  for (const s of liste as unknown[]) {
    if (typeof s !== 'object' || s === null) continue;
    const r = s as Record<string, unknown>;
    const firmaId = r['firmaId'];
    if (typeof firmaId !== 'number' || !Number.isInteger(firmaId) || firmaId <= 0 || sonuc.has(firmaId)) continue;
    const { seviye, kritik, major, minor } = r;
    if (typeof seviye !== 'string' || !(AQL_SEVIYELERI as readonly string[]).includes(seviye) || !aqlDegeriMi(kritik) || !aqlDegeriMi(major) || !aqlDegeriMi(minor)) continue;
    sonuc.set(firmaId, { seviye, kr: kritik, mj: major, mn: minor });
  }
  return sonuc;
}
export interface MuayenePlani {
  N: number; ayar: MuayeneAqlAyari; siddet: AqlSiddeti; n: number;
  siniflar: { sinif: AqlSinifi; aql: string; kod: string; n: number; ac: number; re: number; yuzde100: boolean; not: string }[];
}
export function muayenePlani(N: number, ayar: MuayeneAqlAyari, siddet: AqlSiddeti): MuayenePlani | null {
  const siniflar: MuayenePlani['siniflar'] = [];
  for (const sinif of AQL_SINIFLARI) {
    const aql = ayar[SINIF_ALANI[sinif]];
    const p = aqlPlani(N, ayar.seviye, aql, siddet);
    if (p === null) return null;
    siniflar.push({ sinif, aql, kod: p.kodK, n: p.n, ac: p.ac, re: p.re, yuzde100: p.yuzde100, not: p.not });
  }
  const ornekli = siniflar.filter((x) => !x.yuzde100);
  return { N: Math.floor(N), ayar, siddet, n: ornekli.length === 0 ? Math.floor(N) : Math.max(...ornekli.map((x) => x.n)), siniflar };
}

// 5682: emre özel AQL kuralı. taban: emre özel kural olmasa geçecek kural (null: genel ayar). Sıkılaştırılmış muayenedeki parçada emir, kişinin
// yazdığı kuralla daha az parça ölçülmesine ya da daha çok kusura izin veremez; öyleyse o lotta taban geçer.
export interface GecerliAqlAyari extends MuayeneAqlAyari { taban?: MuayeneAqlAyari | null }
const aqlSayisi = (aql: string): number => (aql === AQL_YUZDE_YUZ ? 0 : Number(aql));
export function aqlGevsek(N: number, ayar: MuayeneAqlAyari, taban: MuayeneAqlAyari): boolean {
  const y = muayenePlani(N, ayar, AQL_SIKI), t = muayenePlani(N, taban, AQL_SIKI);
  return y !== null && t !== null && y.siniflar.some((s, i) => s.n < t.siniflar[i]!.n || aqlSayisi(s.aql) > aqlSayisi(t.siniflar[i]!.aql));
}
export function lotunAqlAyari(N: number, { taban, ...ayar }: GecerliAqlAyari, siddet: string, genel: MuayeneAqlAyari): MuayeneAqlAyari {
  if (taban === undefined || siddet !== AQL_SIKI) return ayar;
  return aqlGevsek(N, ayar, taban ?? genel) ? { ...(taban ?? genel) } : ayar;
}

// 4367: N adetlik lotun numunesi. Durdurulmuşta ve tablonun planı olmayan küçük lotta (N < 2) numune N'dir; numune N'yi aşmaz.
export function lotNumunesi(N: number, ayar: MuayeneAqlAyari, siddet: AqlSiddeti | typeof AQL_DURDURULDU): number {
  const L = Math.max(0, Math.floor(N));
  const plan = siddet === AQL_DURDURULDU ? null : muayenePlani(L, ayar, siddet);
  return plan === null ? L : Math.min(plan.n, L);
}
// 4376 a: lot adedine göre numune basamakları; plan bölünmüş adımın her payını terminal gibi ayrı lot sayar (pay adedinden tablo).
// Basamak [en az adet, numune]; numune null ise lot adedidir (%100). Numune yalnız kod harfi sınırında ya da bir sınıfın %100'e döndüğü
// adette (tablo numunesi + 1) değişir; aradaki adetlerde ya sabit ya lot adedidir. Basamaklar enCok adede kadardır (pay adımı aşmaz).
export type NumuneBasamagi = readonly [number, number | null];
export function numuneBasamaklari(enCok: number, ayar: MuayeneAqlAyari, siddet: AqlSiddeti | typeof AQL_DURDURULDU): NumuneBasamagi[] {
  const ust = Math.max(0, Math.floor(enCok));
  const adaylar = [...new Set([0, 1, 2, ...KOD_TABLOSU.map((r) => r[0]), ...NUMUNELER.map((n) => n + 1)])].filter((a) => a <= ust).sort((a, b) => a - b);
  const l: NumuneBasamagi[] = [];
  for (const a of adaylar) {
    const n = lotNumunesi(a, ayar, siddet);
    const v = n === a ? null : n;
    if (l.length === 0 || l.at(-1)![1] !== v) l.push([a, v]);
  }
  return l;
}

// Lot kararı: sayısı verilen her sınıfta bulunan Ac'yi aşmıyorsa Kabul. Sayısı verilmeyen sınıf (istasyon sınıf ayırmıyorsa) null
// yazılır, sıfır sayılmaz; en az bir sınıfın sayısı gerekir.
export type LotBulunani = Record<AqlSinifi, number | null>;
export function lotKarari(plan: MuayenePlani, bulunan: LotBulunani): 'Kabul' | 'Ret' | null {
  const sayilan = plan.siniflar.filter((s) => bulunan[s.sinif] !== null);
  if (sayilan.length === 0) return null;
  return sayilan.every((s) => (bulunan[s.sinif] ?? 0) <= s.ac) ? 'Kabul' : 'Ret';
}

// 564 6 a: Arkon kalite istasyonunun lot kararı Kalite Merkezi'nde lot kabul kaydı olur; kayıt uygulamanın lot formundaki biçimdedir
// (`yeni/lot/LotFormu.tsx`) ve kararı verildiği için kilitlidir (KM-K89). Kimlik kaynak anahtarının özetidir: aynı karar ikinci kaydı
// açmaz. Numara uygulamanın `LOT-YYYY-NNNN` sırasıdır.
export const LOT_KAYNAKLARI = ['arkon'] as const;
export type LotKaynagi = (typeof LOT_KAYNAKLARI)[number];
export interface LotKarariIstegi {
  kaynak: LotKaynagi; kaynakAnahtari: string; uretimEmriId: number; parcaNo: string; parcaAdi: string | null; N: number;
  ayar: MuayeneAqlAyari | null; bulunan: LotBulunani; not: string | null;
  // 4367: lotun parçası ve opu; ayar verilmezse opun AQL lot kuralı geçerlidir (terminal planı gösterirken aynı kuralı okur).
  op?: { malzemeNo: number; opNo: number; isEmriId?: number };
  // 4816: reddedilmiş lotun ayıklanıp yeniden sunulan kalanı; sıkılık geçişine sayılmaz (`lotSikiligi`) ve durdurulmuş muayenede de karara girer.
  yenidenSunum?: true;
  // 5682: lot kontrol lotlarına bölünmüş operasyonundur; sayi karar anındaki lot sayısıdır (`gecmiseGirenLotlar`).
  emirLotu?: LotunIsi;
}
export const lotKimligi = (kaynak: string, kaynakAnahtari: string): string =>
  `lot-${createHash('sha256').update(`${kaynak}\n${kaynakAnahtari}`).digest('hex').slice(0, 40)}`;
export function lotIstegiReddi(i: LotKarariIstegi): 'lotKaynagi' | 'lotParcasi' | 'lotBuyuklugu' | 'lotAyari' | 'lotSayisi' | null {
  if (!(LOT_KAYNAKLARI as readonly string[]).includes(i.kaynak)) return 'lotKaynagi';
  if (typeof i.kaynakAnahtari !== 'string' || i.kaynakAnahtari === '' || i.kaynakAnahtari.length > DOF_ANAHTAR_SINIRI) return 'lotKaynagi';
  if (metin(i.parcaNo) === '') return 'lotParcasi';
  if (!Number.isSafeInteger(i.N) || i.N < 2) return 'lotBuyuklugu';
  if (i.ayar !== null) {
    if (!(AQL_SEVIYELERI as readonly string[]).includes(i.ayar.seviye)) return 'lotAyari';
    if (![i.ayar.kr, i.ayar.mj, i.ayar.mn].every((a) => a === AQL_YUZDE_YUZ || AQL_DEGERLERI.includes(a))) return 'lotAyari';
  }
  const sayilar = AQL_SINIFLARI.map((s) => i.bulunan[s]);
  if (sayilar.some((x) => x !== null && !(Number.isSafeInteger(x) && x >= 0 && x <= i.N))) return 'lotSayisi';
  return sayilar.some((x) => x !== null) ? null : 'lotSayisi';
}

/* ---------------- Stüdyo: teknik resim, balon, numune, ölçüm (595 1 b, 597 a, 600 a) ---------------- */

// 2037 (1080 a): onaylı kapanışı tamamlanmış emre ölçüm, numune isteği ve numune kararı yazılmaz; kapanış geri açılınca yazılır.
export const kapanmisEmirReddi = (kapanisTamam: boolean): StudyoIletisi | null => (kapanisTamam ? 'emirKapandi' : null);

export const STUDYO_ILETILER = {
  emirKapandi: 'Emrin kapanışı onaylanmış; ölçüm ve numune yazılmaz. Müdür kapanışı geri açınca yazılır.',
  parcaYok: 'Parça kartı bulunamadı.',
  belgeYok: 'Belge merkezinde yayında revizyonu olan belge bulunamadı.',
  belgeTuru: 'Stüdyo yalnız PDF resim ile STEP, STL ve IGES model açar.',
  resimYok: 'Resim bulunamadı.',
  balonYok: 'Balon bulunamadı ya da resmi kaldırılmış.',
  revizyonDegisti: 'Belge merkezinde bu resmin yeni revizyonu yayında; alınan revizyon artık verilemiyor. Yeni revizyonu parçaya alın.',
  emirYok: 'Üretim emri bulunamadı.',
  numuneYok: 'Numune bulunamadı.',
  isEmriEmirDisi: 'İş emri bu emrin ya da kollarının değil.',
  olcumAdimBaslamadi: 'Operasyon başlamadı; ölçüm iş başlayınca girilir.',
  olcumLotKararli: 'Bu kontrol lotunun kararı verildi; ölçümü artık değişmez.',
  olcumYeriYok: 'Bu parça işin şimdiki partilerinde yok: iş yeniden bölünmüş ya da adedi değişmiş.',
  aletGecersiz: 'Seçilen ölçü aleti ölçümde kullanılamaz: kalibrasyonu geçersiz ya da kullanım dışı. Başka aletle ölçün.',
  olcumYinelenen: 'Aynı balon bir girişte bir kez ölçülür.',
  balonEmirDisi: 'Balon bu emrin parçasının etkin resminde değil.',
  numuneEmirDisi: 'Numune bu emrin değil.',
  numuneKararli: 'Kararı verilmiş numuneye ölçüm girilmez.',
  balonNumuneDisi: 'Balon bu numunede istenmedi.',
  olcumSayisal: 'Bu ölçü sayısal değerle girilir.',
  olcumNitel: 'Bu ölçü geçer ya da geçmez ile girilir.',
  numuneBalonYinelenen: 'Numunede aynı balon bir kez istenir.',
  kararVar: 'Bu numunenin kararı verilmiş.',
  redOlcusuz: 'Red için en az bir ölçü girilmeli.',
  redGerekcesiz: 'Red için gerekçe yazılmalı.',
  kararEksikOlcum: 'Onay ve sapma için numunenin bütün balonları ölçülmeli.',
  onayUygunsuz: 'Uygunsuz ölçü varken onay verilmez; sapma ile onay ya da red seçilir.',
  sapmaGereksiz: 'Bütün ölçüler uygun; sapma değil onay verilir.',
  surumDegisti: 'Bu kayıt siz açtıktan sonra değişti; yenileyip yeniden deneyin.',
  resimPasif: 'Kaldırılmış resmin planı değiştirilmez.',
  resimEski: 'Eski revizyonun kontrol planı değiştirilmez; planı yeni revizyona kopyalayın.',
  kopyaHedefDolu: 'Plan yalnız balonu olmayan resme kopyalanır.',
  kopyaKaynakUygunsuz: 'Plan yalnız aynı belgenin bu parçadaki eski revizyonundan kopyalanır.',
  balonNoTekrar: 'Aynı balon numarası planda bir kez kullanılır.',
  balonResimDisi: 'Balon bu resmin etkin balonu değil.',
  balonSinirTers: 'Alt sınır üst sınırdan büyük olamaz.',
  balonKonumEksik: 'Balon konumu x ve y ile birlikte verilir.',
  balonAcikNumunede: 'Kararı verilmemiş numunede istenen balon kaldırılamaz.',
  balonYerIkisi: 'Elle konan balon yeri ile istenen yerleşim birlikte verilmez.',
  kuralKimlikTekrar: 'Numune planında aynı kural kimliği bir kez kullanılır.',
  kapiYalnizIlk: 'Sayım kilidi (kapı) yalnız ilk parça kuralında seçilir.',
  planOlculmez: 'Bu operasyonda ölçüm yapılmaz; numune planı yazılmaz.',
  planEmirIptal: 'Emir iptal edilmiş; numune planı değişmez.',
  planPartilerde: 'Emir partilere dağıtılmış; numune planı partinin kendi emrinde değişir.',
  planLotRet: 'Reddedilen lot yeniden sunulmayı bekliyor; numune planı karar verilene kadar değişmez.',
  planLotKararli: 'Bu operasyonun lot kararı verildi; numune planı artık değişmez.',
  planAdimBitti: 'Operasyon bitti; numune planı artık değişmez.',
  planSikiGevsek: 'Bu parça sıkılaştırılmış muayenede: lot kuralı parçanınkinden az numune isteyemez, ölçü çıkaramaz ve daha çok kusura izin veremez.',
  aqlTekrar: 'Bir opta tek AQL lot kuralı olur.',
  opRotadaYok: 'Bu operasyon parçanın yürürlükteki rotasında yok; numune planı rotadaki operasyona yazılır.',
  grupAdTekrar: 'Bu adla grup zaten var (büyük küçük harf farkı sayılmaz).',
  kopyaHedefGrupVar: 'Hedef resimde grup var; plan kopyalanmadan önce o grupları silin.',
  grupBalonYok: 'Gruptaki balon numarası bu resmin etkin balonlarında yok.',
  grupAtamaGrupYok: 'Atamadaki grup listede yok.',
  grupAtamaTekrar: 'Bir operasyon yalnız bir gruba bağlanır.',
  grupOperasyonYok: 'Operasyon bu parçanın yürürlükteki rotasında yok.',
  grupKimlikGecersiz: 'Grup bu resmin grubu değil.',
  kuralBalonYok: 'Numune kuralındaki balon numarası parçanın etkin resimlerinde yok.',
  karakteristikNoTekrar: 'Matriste aynı balon bir kez yazılır.',
  karakteristikBalonYok: 'Matristeki balon numarası bu resmin etkin balonlarında yok.',
  karakteristikOperasyonYok: 'Oluşturan operasyon bu parçanın yürürlükteki rotasında yok.',
  tepkiNoTekrar: 'Kontrol planında aynı balonun tepki planı bir kez yazılır.',
  tepkiBalonYok: 'Tepki planındaki balon numarası bu resmin etkin balonlarında yok.',
  prosesOpRotadaYok: 'Proses karakteristiğinin operasyonu parçanın yürürlükteki rotasında yok.',
  prosesTekrar: 'Aynı operasyonda aynı proses karakteristiği bir kez yazılır.',
  prosesZincirTekrar: 'Bir PFMEA zinciri kontrol planında tek proses karakteristiğine bağlanır.',
  kontrolPlaniDegismedi: 'Kontrol planı son yayından bu yana değişmedi; yeni revizyon açılmaz.',
} as const;
export type StudyoIletisi = keyof typeof STUDYO_ILETILER;

// 1995 a: parçada aynı belgenin daha sonra alınmış (kimliği büyük) etkin başka revizyonu varsa resim eski revizyondur.
export function eskiRevizyonlar(resimler: readonly { id: number; merkezBelgeId: number; ozet: string; aktif: boolean }[]): Set<number> {
  const enYeni = new Map<number, { id: number; ozet: string }>();
  for (const r of resimler) {
    const o = enYeni.get(r.merkezBelgeId);
    if (r.aktif && (o === undefined || r.id > o.id)) enYeni.set(r.merkezBelgeId, { id: r.id, ozet: r.ozet });
  }
  return new Set(resimler.filter((r) => { const y = enYeni.get(r.merkezBelgeId); return y !== undefined && y.id > r.id && y.ozet !== r.ozet; }).map((r) => r.id));
}

// Stüdyo PDF'i resim, STEP/STL/IGES'i model olarak açar (Arkon'un belge merkezinden aldığı türler); öteki türler stüdyoda açılmaz.
export function studyoResimTuru(dosyaTuru: string): 'resim' | 'model' | null {
  if (dosyaTuru === 'pdf') return 'resim';
  return dosyaTuru === 'step' || dosyaTuru === 'stl' || dosyaTuru === 'iges' ? 'model' : null;
}

interface Ondalik { isaret: -1 | 0 | 1; tam: string; kesir: string }
function ondalikCoz(s: string): Ondalik {
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(s);
  if (m === null) throw new Error(`Ondalık sayı değil: ${s}`);
  const tam = m[2]!.replace(/^0+/, '');
  const kesir = (m[3] ?? '').replace(/0+$/, '');
  return { isaret: tam === '' && kesir === '' ? 0 : m[1] === '-' ? -1 : 1, tam, kesir };
}

// Ölçülen değer ve balon sınırı ondalık metindir (numeric): kayan nokta yuvarlaması sınırdaki değeri yanlış tarafa atmasın diye
// basamak basamak karşılaştırılır.
export function ondalikKarsilastir(a: string, b: string): -1 | 0 | 1 {
  const x = ondalikCoz(a);
  const y = ondalikCoz(b);
  if (x.isaret !== y.isaret) return x.isaret < y.isaret ? -1 : 1;
  let mutlak: -1 | 0 | 1 = 0;
  if (x.tam.length !== y.tam.length) mutlak = x.tam.length < y.tam.length ? -1 : 1;
  else if (x.tam !== y.tam) mutlak = x.tam < y.tam ? -1 : 1;
  else {
    const n = Math.max(x.kesir.length, y.kesir.length);
    const xk = x.kesir.padEnd(n, '0');
    const yk = y.kesir.padEnd(n, '0');
    if (xk !== yk) mutlak = xk < yk ? -1 : 1;
  }
  return x.isaret < 0 ? (-mutlak as -1 | 0 | 1) : mutlak;
}

// 4207 3b: sınır tek taraflı olabilir ("en az 7", "en çok 1,6"); boş taraf karşılaştırılmaz. İki tarafı boş balon mastardır.
export const sinirliMi = (b: { alt: string | null; ust: string | null }): boolean => b.alt !== null || b.ust !== null;
export function sinirIcinde(b: { alt: string | null; ust: string | null }, deger: string): boolean {
  return (b.alt === null || ondalikKarsilastir(b.alt, deger) <= 0) && (b.ust === null || ondalikKarsilastir(deger, b.ust) <= 0);
}

// Sınırı olan balon sayısal değerle, sınırı olmayan (geçer/geçmez mastarı) nitel sonuçla ölçülür; uygunluk sınırdan hesaplanır.
export function olcumSonucu(
  balon: { alt: string | null; ust: string | null }, girdi: { deger?: string | undefined; nitel?: 'gecer' | 'gecmez' | undefined },
): { uygun: boolean } | { ret: StudyoIletisi } {
  if (sinirliMi(balon)) {
    if (girdi.deger === undefined) return { ret: 'olcumSayisal' };
    return { uygun: sinirIcinde(balon, girdi.deger) };
  }
  if (girdi.nitel === undefined) return { ret: 'olcumNitel' };
  return { uygun: girdi.nitel === 'gecer' };
}

// Ölçülen balon emrin parçasının etkin resmindedir; numuneye girilen ölçü o emrin kararsız numunesinin istenen balonudur.
export function olcumIstegiReddi(i: {
  uretimEmriId: number; emirMalzemeNo: number | null; istenen: readonly number[]; balonlar: readonly { id: number; malzemeNo: number }[];
  numune: { uretimEmriId: number; balonlar: readonly number[]; karar: string | null } | null;
}): StudyoIletisi | null {
  if (new Set(i.istenen).size !== i.istenen.length) return 'olcumYinelenen';
  const bulunan = new Map(i.balonlar.map((b) => [b.id, b]));
  if (i.istenen.some((id) => bulunan.get(id)?.malzemeNo !== i.emirMalzemeNo)) return 'balonEmirDisi';
  if (i.numune === null) return null;
  if (i.numune.uretimEmriId !== i.uretimEmriId) return 'numuneEmirDisi';
  if (i.numune.karar !== null) return 'numuneKararli';
  const numunede = new Set(i.numune.balonlar);
  return i.istenen.every((id) => numunede.has(id)) ? null : 'balonNumuneDisi';
}

export function numuneIstegiReddi(i: { emirMalzemeNo: number | null; istenen: readonly number[]; balonlar: readonly { id: number; malzemeNo: number }[] }): StudyoIletisi | null {
  if (new Set(i.istenen).size !== i.istenen.length) return 'numuneBalonYinelenen';
  const bulunan = new Map(i.balonlar.map((b) => [b.id, b]));
  return i.istenen.every((id) => bulunan.get(id)?.malzemeNo === i.emirMalzemeNo) ? null : 'balonEmirDisi';
}

// Arkon kalite istasyonunun düğmeleriyle aynı kural, sunucuda: red en az bir ölçü ve gerekçe ister; onay ve sapma bütün balonların
// ölçülmesini ister; onay yalnız bütün geçerli ölçüler uygunken, sapma yalnız uygunsuz ölçü varken verilir. Numunede birden çok parça ölçüldüyse
// birinin sınır dışı ölçüsü, ötekinin uygun ölçüsüyle örtülmez.
export function numuneKarariReddi(
  karar: 'onay' | 'ret' | 'sapma', not: string | null, balonlar: readonly number[], olcumler: readonly (SiraliOlcum & { uygun: boolean })[],
): StudyoIletisi | null {
  const son = balonOlcumleri(olcumler);
  if (karar === 'ret') {
    if (son.size === 0) return 'redOlcusuz';
    return (not ?? '').trim() === '' ? 'redGerekcesiz' : null;
  }
  if (!balonlar.every((b) => son.has(b))) return 'kararEksikOlcum';
  const uygunsuzVar = balonlar.some((b) => son.get(b)?.uygun === false);
  if (karar === 'onay') return uygunsuzVar ? 'onayUygunsuz' : null;
  return uygunsuzVar ? null : 'sapmaGereksiz';
}

// Kontrol planı resim başına bütün yazılır (603 a). Kimlikli balon resmin etkin balonudur; listede olmayan etkin balon kaldırılır,
// ama kararsız numunede istenen balon kaldırılmaz (ölçülemez kalır, numune karara bağlanamaz).
export function balonPlaniReddi(i: {
  girdiler: readonly {
    id?: number | undefined; no: number; alt?: string | null | undefined; ust?: string | null | undefined; x?: number | null | undefined; y?: number | null | undefined;
    yer?: readonly [number, number] | null | undefined; yerKipi?: string | null | undefined;
  }[];
  etkinler: readonly number[]; acikNumunedekiler: ReadonlySet<number>;
}): StudyoIletisi | null {
  const nolar = i.girdiler.map((g) => g.no);
  if (new Set(nolar).size !== nolar.length) return 'balonNoTekrar';
  const etkin = new Set(i.etkinler);
  const idler = i.girdiler.flatMap((g) => (g.id === undefined ? [] : [g.id]));
  if (new Set(idler).size !== idler.length || idler.some((id) => !etkin.has(id))) return 'balonResimDisi';
  for (const g of i.girdiler) {
    if (g.alt != null && g.ust != null && ondalikKarsilastir(g.alt, g.ust) > 0) return 'balonSinirTers';
    if ((g.x == null) !== (g.y == null)) return 'balonKonumEksik';
    const yer = balonYeriReddi(g);
    if (yer !== null) return yer;
  }
  const kalan = new Set(idler);
  return i.etkinler.some((id) => !kalan.has(id) && i.acikNumunedekiler.has(id)) ? 'balonAcikNumunede' : null;
}

// 3693: grup planı. Adlar büyük küçük harf gözetmeden tekil, üyeler resmin etkin balon numaraları, atama listedeki bir gruba ve rotadaki bir
// operasyona, operasyon başına bir kez.
export function grupPlaniReddi(i: {
  gruplar: readonly { id?: number | undefined; ad: string; balonlar: readonly number[] }[]; atamalar: readonly { operasyonId: number; grup: string }[];
  mevcutGruplar: ReadonlySet<number>; balonNolari: ReadonlySet<number>; operasyonlar: ReadonlySet<number>;
}): StudyoIletisi | null {
  const adlar = i.gruplar.map((g) => g.ad.toLowerCase());
  if (new Set(adlar).size !== adlar.length) return 'grupAdTekrar';
  const idler = i.gruplar.flatMap((g) => (g.id === undefined ? [] : [g.id]));
  if (new Set(idler).size !== idler.length || idler.some((id) => !i.mevcutGruplar.has(id))) return 'grupKimlikGecersiz';
  if (i.gruplar.some((g) => g.balonlar.some((no) => !i.balonNolari.has(no)))) return 'grupBalonYok';
  const ops = i.atamalar.map((a) => a.operasyonId);
  if (new Set(ops).size !== ops.length) return 'grupAtamaTekrar';
  if (i.atamalar.some((a) => !adlar.includes(a.grup.toLowerCase()))) return 'grupAtamaGrupYok';
  return i.atamalar.some((a) => !i.operasyonlar.has(a.operasyonId)) ? 'grupOperasyonYok' : null;
}

// 3848-1: matris resmin etkin balonlarına yazılır; oluşturan operasyon parçanın yürürlükteki rotasındadır.
export function karakteristikPlaniReddi(i: {
  girdiler: readonly { no: number; olusturanOperasyonId: number | null }[]; balonNolari: ReadonlySet<number>; operasyonlar: ReadonlySet<number>;
}): StudyoIletisi | null {
  const nolar = i.girdiler.map((g) => g.no);
  if (new Set(nolar).size !== nolar.length) return 'karakteristikNoTekrar';
  if (nolar.some((no) => !i.balonNolari.has(no))) return 'karakteristikBalonYok';
  return i.girdiler.some((g) => g.olusturanOperasyonId !== null && !i.operasyonlar.has(g.olusturanOperasyonId)) ? 'karakteristikOperasyonYok' : null;
}

// 3848-3: tepki planı resmin etkin balonlarına, balon başına bir kez yazılır.
export function tepkiPlaniReddi(i: { girdiler: readonly { no: number }[]; balonNolari: ReadonlySet<number> }): StudyoIletisi | null {
  const nolar = i.girdiler.map((g) => g.no);
  if (new Set(nolar).size !== nolar.length) return 'tepkiNoTekrar';
  return nolar.some((no) => !i.balonNolari.has(no)) ? 'tepkiBalonYok' : null;
}

// 3970 a: proses karakteristiği parçanın yürürlükteki rotasındaki operasyona yazılır; aynı operasyonda aynı ad ve aynı PFMEA zinciri
// bir kez yer alır (zincir yoksa bağ yoktur, birden çok satır bağsız olabilir). Ad büyük-küçük harf ve boşluk farkı gözetmeden karşılaştırılır.
// Operasyonu rotada olmayan ya da bilinmeyen satır yalnız kayıtlıysa korunur; yeni satır yürürlükteki rotanın operasyonuna yazılır.
export function prosesKarakteristigiReddi(
  satirlar: readonly { operasyonId: number | null; kayitliOpNo: number; karakteristik: string; zincirNo: number | null }[],
  rotaOperasyonlari: ReadonlySet<number>, kayitli: readonly { operasyonId: number | null; kayitliOpNo: number }[],
): StudyoIletisi | null {
  const op = (s: { operasyonId: number | null; kayitliOpNo: number }): string => (s.operasyonId === null ? `no-${String(s.kayitliOpNo)}` : String(s.operasyonId));
  const korunan = new Set(kayitli.map(op));
  if (satirlar.some((s) => !(s.operasyonId !== null && rotaOperasyonlari.has(s.operasyonId)) && !korunan.has(op(s)))) return 'prosesOpRotadaYok';
  const adlar = satirlar.map((s) => `${op(s)}:${s.karakteristik.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr')}`);
  if (new Set(adlar).size !== adlar.length) return 'prosesTekrar';
  const zincirler = satirlar.flatMap((s) => (s.zincirNo === null ? [] : [s.zincirNo]));
  return new Set(zincirler).size !== zincirler.length ? 'prosesZincirTekrar' : null;
}

// 3998-4: kontrol planının yayınlanan içeriği. Plan tablosunu kuran veridir (balon ölçü ve sınıfı, grup ataması, numune planı, aşama,
// tepki ve proses satırları); balonun resim üstündeki yeri ve sürüm sayaçları içerik değildir, değişmeleri yeni revizyon açmaz.
export interface KontrolPlaniKaynagi {
  ad: string; revizyon: string | null; kontrolAsamasi?: string | null;
  balonlar: readonly {
    no: number; nominal: string; tolerans: string | null; alt: string | number | null; ust: string | number | null; alet: string | null; siklik: string | null;
    kritik: boolean; yontem: string | null; tur: string | null; sinif?: string | null; olusturanOperasyonId?: number | null; tepkiPlani?: string | null;
  }[];
  gruplar?: readonly { ad: string; balonlar: readonly number[]; operasyonlar: readonly { opNo: number | null }[] }[];
  prosesKarakteristikleri?: readonly { opNo: number | null; operasyonId: number | null; kayitliOpNo: number }[];
}
export function kontrolPlaniIcerigi(
  r: KontrolPlaniKaynagi, numunePlanlari: readonly { opNo: number; kurallar: unknown }[], operasyonlar: readonly { operasyonId: number; opNo: number; ad: string }[],
) {
  return {
    resim: { ad: r.ad, revizyon: r.revizyon }, asama: r.kontrolAsamasi ?? null,
    balonlar: [...r.balonlar].sort((a, b) => a.no - b.no).map((b) => ({
      no: b.no, nominal: b.nominal, tolerans: b.tolerans, alt: b.alt === null ? null : String(b.alt), ust: b.ust === null ? null : String(b.ust), alet: b.alet,
      siklik: b.siklik, kritik: b.kritik, yontem: b.yontem, tur: b.tur, sinif: b.sinif ?? null, olusturanOperasyonId: b.olusturanOperasyonId ?? null,
      tepki: b.tepkiPlani ?? null,
    })),
    gruplar: (r.gruplar ?? []).map((g) => ({ ad: g.ad, balonlar: [...g.balonlar].sort((a, b) => a - b), opNolari: g.operasyonlar.map((o) => o.opNo).sort((a, b) => (a ?? 0) - (b ?? 0)) })),
    // Kimlik ve kayıtlı numara içerik değildir (eski yayınlarda yoktur); operasyonu rotada olmayan satır yayında öyle durur.
    proses: (r.prosesKarakteristikleri ?? []).map(({ operasyonId: _o, kayitliOpNo, opNo, ...p }) => ({ ...p, opNo: opNo ?? kayitliOpNo, ...(opNo === null ? { operasyonRotadaYok: true } : {}) })),
    numunePlanlari: [...numunePlanlari].sort((a, b) => a.opNo - b.opNo).map((p) => ({ opNo: p.opNo, kurallar: p.kurallar })),
    operasyonlar: [...operasyonlar].sort((a, b) => a.opNo - b.opNo).map((o) => ({ operasyonId: o.operasyonId, opNo: o.opNo, ad: o.ad })),
  };
}
export type KontrolPlaniIcerigi = ReturnType<typeof kontrolPlaniIcerigi>;

// jsonb anahtar sırasını korumaz; karşılaştırma anahtarları sıralı metinle yapılır.
export function icerikMetni(v: unknown): string {
  return JSON.stringify(v, (_k, d: unknown) => (d !== null && typeof d === 'object' && !Array.isArray(d)
    ? Object.fromEntries(Object.entries(d as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : d));
}

// Balon yeri (894 a, 913 a): elle konan yer sabittir ve yerleşim isteğini anlamsız kılar; ikisi birlikte verilmez.
export function balonYeriReddi(g: { yer?: readonly [number, number] | null | undefined; yerKipi?: string | null | undefined }): StudyoIletisi | null {
  return g.yer != null && g.yerKipi != null ? 'balonYerIkisi' : null;
}

// Numune kuralındaki balon numaraları parçanın etkin resimlerindeki numaralardır; kural kimliği planda tekildir.
// 3689-2: ilk parça onayının tek kaynağı plandaki "ilk parça" kuralıdır; kapı (kalite kararına kadar sayım kilidi) yalnız orada seçilir.
export function numunePlaniReddi(
  kurallar: readonly { kimlik: string; ne?: string; kapi?: boolean | undefined; balonlar: 'hepsi' | 'kritik' | readonly number[] }[], balonNolari: ReadonlySet<number>,
): StudyoIletisi | null {
  const kimlikler = kurallar.map((k) => k.kimlik);
  if (new Set(kimlikler).size !== kimlikler.length) return 'kuralKimlikTekrar';
  if (kurallar.some((k) => k.kapi === true && k.ne !== 'ilk')) return 'kapiYalnizIlk';
  // 4367: opun lot numunesi tek kuraldan gelir; iki AQL kuralında hangisinin plana ve terminale geçtiği belirsiz kalırdı.
  if (kurallar.filter((k) => k.ne === 'aql').length > 1) return 'aqlTekrar';
  return kurallar.every((k) => typeof k.balonlar === 'string' || k.balonlar.every((n) => balonNolari.has(n))) ? null : 'kuralBalonYok';
}

// 3689-2 (R1 "Geçiş"): opun ilk parça durumu. Kapılı "ilk parça" kuralı varsa açık; kuralsız plan ("İlk parça yok" diye kaydedilen) kapalı.
// Plan yoksa ya da kuralları olup kapılı ilk parçası yoksa null: bugünkü planlar kapı anlamıyla yazılmadı, kilidi sessizce kaldırmasın diye
// çağıran geçiş kuralıyla rotadaki eski seçime bakar.
export function plandanIlkParca(plan: { kurallar: readonly { ne: string; kapi?: boolean | undefined }[] } | null): boolean | null {
  if (plan === null) return null;
  if (plan.kurallar.some((k) => k.ne === 'ilk' && k.kapi === true)) return true;
  return plan.kurallar.length === 0 ? false : null;
}

export function numuneDurumu(karar: 'onay' | 'ret' | 'sapma' | null, olcumSayisi: number): 'bekliyor' | 'olculuyor' | 'onay' | 'ret' | 'sapma' {
  if (karar !== null) return karar;
  return olcumSayisi > 0 ? 'olculuyor' : 'bekliyor';
}

export function siradakiLotNo(lotlar: readonly Record<string, unknown>[], yil: number): string {
  const on = `LOT-${String(yil)}-`;
  let enBuyuk = 0;
  for (const l of lotlar) {
    const no = l['no'];
    if (typeof no === 'string' && no.startsWith(on)) enBuyuk = Math.max(enBuyuk, parseInt(no.slice(on.length), 10) || 0);
  }
  return on + String(enBuyuk + 1).padStart(4, '0');
}

export function lotGovdesi(
  i: LotKarariIstegi, d: { no: string; gun: string; kararAni: string; emirNo: string | null; muayeneci: string; plan: MuayenePlani; karar: 'Kabul' | 'Ret' },
): Record<string, unknown> {
  return {
    no: d.no, tarih: d.gun, kararAni: d.kararAni, parcaNo: metin(i.parcaNo), parcaAdi: metin(i.parcaAdi), tedarikci: '', lotNo: '', emir: d.emirNo ?? '', N: d.plan.N,
    seviye: d.plan.ayar.seviye, kr: d.plan.ayar.kr, mj: d.plan.ayar.mj, mn: d.plan.ayar.mn, muayeneci: d.muayeneci, yenidenSunum: i.yenidenSunum === true,
    bKr: i.bulunan.Kritik, bMj: i.bulunan.Majör, bMn: i.bulunan.Minör, not: metin(i.not), anahtar: lotAnahtari(i.parcaNo, ''), siddet: d.plan.siddet,
    plan: Object.fromEntries(d.plan.siniflar.map((s) => [s.sinif, { kod: s.kod, n: s.n, ac: s.ac, re: s.re, aql: s.aql }])),
    karar: d.karar, kaynak: i.kaynak, kaynakAnahtari: i.kaynakAnahtari, uretimEmriId: i.uretimEmriId, ...(i.emirLotu === undefined ? {} : { emirLotu: i.emirLotu }),
  };
}

// O gün lotu olmayan parçada son lot numarası boş yazılır: yeniden başlatma, o gün sonradan verilen bütün kararlardan önce sıralanır.
export function yenidenBaslatmaGovdesi(lotlar: readonly Record<string, unknown>[], d: { parcaNo: string; anahtar: string; gun: string; kisi: string }): Record<string, unknown> {
  const sonLotNo = lotlar.filter((l) => l['anahtar'] === d.anahtar && l['tarih'] === d.gun && l['tip'] !== 'reset').map((l) => metin(l['no'])).sort().at(-1) ?? '';
  return { tip: 'reset', anahtar: d.anahtar, parcaNo: metin(d.parcaNo), tedarikci: '', tarih: d.gun, no: `RESET-${d.gun}`, muayeneci: d.kisi, sonLotNo };
}

/* ---------------- iş emri, sipariş ve parça kaynakları (592, 594 a) ---------------- */

export const EMIR_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'emir';
export const PARCA_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'parca';
const BELGE_KOLEKSIYONU: KaliteMerkeziKoleksiyonu = 'belge';
export type EmirKaynagiTuru = 'ue' | 'sa' | 'ms';
export const EMIR_TIPI: Readonly<Record<EmirKaynagiTuru, KmEmirTipi>> = { ue: 'İş emri', sa: 'Satınalma siparişi', ms: 'Müşteri siparişi' };
// Parça kartı seçimi: üretilen ve alınıp satılan kartlar (giriş muayenesi de bunlara bakar).
export const PARCA_TURLERI = ['mamul', 'yarimamul', 'ticari_mal'] as const satisfies readonly KatalogTuru[];

export const emirKimligi = (tur: EmirKaynagiTuru, id: number): string => `${tur}-${id}`;
export function emirKimligiCoz(kimlik: unknown): { tur: EmirKaynagiTuru; id: number } | null {
  const m = typeof kimlik === 'string' ? KM_EMIR_KIMLIGI.exec(kimlik) : null;
  return m ? { tur: m[1] as EmirKaynagiTuru, id: Number(m[2]) } : null;
}

const doluMetin = (v: unknown): string | null => metin(v) || null;
export const sayiMetni = (v: string | null): number | null => {
  if (v === null) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

// Kalite Merkezi kayıtlarının iş emri ve siparişe bağları: belgenin kaynak kimliği ve lot, muayene, NCR'deki "İş emri / sipariş" metni.
export interface EmirBaglari { kimlikler: Map<EmirKaynagiTuru, number[]>; numaralar: string[] }
export function emirBaglari(kayitlar: { koleksiyon: string; govde: Record<string, unknown> }[]): EmirBaglari {
  const kimlikler = new Map<EmirKaynagiTuru, number[]>();
  const numaralar = new Set<string>();
  for (const { koleksiyon, govde } of kayitlar) {
    if (koleksiyon === BELGE_KOLEKSIYONU) {
      const bag = govde.bagli as { col?: unknown; id?: unknown } | undefined;
      const k = bag?.col === EMIR_KOLEKSIYONU ? emirKimligiCoz(bag.id) : null;
      if (k) kimlikler.set(k.tur, [...(kimlikler.get(k.tur) ?? []), k.id]);
      continue;
    }
    for (const alan of koleksiyon === 'lot' ? ['emir', 'siparis'] : ['emir']) {
      const no = doluMetin(govde[alan]);
      if (no) numaralar.add(no);
    }
  }
  return { kimlikler, numaralar: [...numaralar].sort() };
}

// Kalite Merkezi'nin kendi eski iş emri kaydının numarası; sahibinde aynı numara varsa eşleşir (tip ayrımı yok: numara tektir).
export const eskiEmirNo = (govde: Record<string, unknown>): string | null => doluMetin(govde.no);
export const eskiEmirTipi = (govde: Record<string, unknown>): string | null => doluMetin(govde.tip);
// Eski parça kartı: 592 B2 a'dan sonra kart malzeme kimliğini taşır; öncesinde yalnız parça numarası (stok kodu sayılır).
export const parcaKartiMalzemeNo = (govde: Record<string, unknown>): number | null =>
  typeof govde.malzemeNo === 'number' && Number.isInteger(govde.malzemeNo) && govde.malzemeNo > 0 ? govde.malzemeNo : null;
export const parcaKartiNo = (govde: Record<string, unknown>): string | null => doluMetin(govde.parcaNo);

// Termin sırası: yakın termin önce, termini olmayan sonda; eşitlikte numara.
export function emirKaynakSirasi<T extends { termin: string | null; no: string }>(liste: readonly T[]): T[] {
  return [...liste].sort((a, b) => (a.termin ?? '9999').localeCompare(b.termin ?? '9999') || a.no.localeCompare(b.no, 'tr'));
}

// Satın alma sipariş satırı: parça satırın katalog kartıdır; kartsız kalemde parça numarası boş, ad kalemin adı.
export interface SatinAlmaSatiri {
  id: number; siparisNo: string; firmaId: number | null; tedarikciAdi: string; malzemeNo: number | null; kalemAdi: string; miktar: string; beklenenTeslim: string | null;
}
export function satinAlmaKaynagi(r: SatinAlmaSatiri, acik: boolean, parcalar: ReadonlyMap<number, { kod: string; ad: string | null }>): KmEmirKaynagi {
  const p = r.malzemeNo === null ? undefined : parcalar.get(r.malzemeNo);
  return {
    kimlik: emirKimligi('sa', r.id), no: r.siparisNo, tip: EMIR_TIPI.sa, acik, malzemeNo: null, parcaNo: p?.kod ?? null, parcaAdi: p?.ad ?? r.kalemAdi,
    miktar: sayiMetni(r.miktar), termin: r.beklenenTeslim, firmaId: r.firmaId, firmaAd: r.tedarikciAdi,
  };
}

// Hatalı parça kararının uygunsuzluk kaydı (1034, 1038 a). MRB kararı kalite kararıdır: rework yeniden işle, hurda hurda; redde MRB
// sonra verilir. Hurda NCR'yi kapatır; rework yeniden işlenip doğrulanınca, red MRB kararıyla elle kapanır (VARSAYIM). Lot ve emir alanı
// boştur: dolu olsaydı açık NCR emrin bütün partisini karantinaya alırdı (karantinaIstegi); emir ve adım tanımdadır. Emre bağı
// yazma sırasında sunucu KAYNAK_EMIR_ALANI'na koyar (1074 a-netleştirme): karantina istemez, kapanışın NCR maddesi onu okur.
export const HATALI_NCR_KAYNAGI = 'Proses muayene';
// Tanım emir numarasıyla başlar; kaynak bağı olmayan eski hatalı parça NCR'sini kapanış bu önekten tanır.
export const HATALI_NCR_TANIM_ONEKI = 'Hatalı parça: ';
export const HATALI_MRB: Readonly<Record<HataliKarari, string>> = {
  rework: 'Yeniden işle', hurda: 'Hurda', red: 'Karar bekliyor', kabul: 'Olduğu gibi kabul', sartli_kabul: 'Şartlı kabul',
};
// Müşteriye bildirilecek uygunsuzluk kararı: serbest bırakan MRB ya da hatalı parçanın kabulü. Karantinayı yalnız serbestBirakanMrb bırakır.
export const sapmaSayilanMrb = (govde: Record<string, unknown>): string | null =>
  serbestBirakanMrb(govde) ?? [HATALI_MRB.kabul, HATALI_MRB.sartli_kabul].find((m) => typeof govde.mrb === 'string' && govde.mrb.trim().startsWith(m)) ?? null;
export function hataliNcrGovdesi(
  k: HataliKaydiOzeti, g: { karar: HataliKarari; ncrNo: string; ciddiyet: string; not: string | null }, sorumlu: string, gun: string,
): Record<string, unknown> {
  const not = k.aciklama === null ? '' : ` Operatör notu: ${k.aciklama}`;
  return {
    no: g.ncrNo, tarih: gun, kaynak: HATALI_NCR_KAYNAGI, ciddiyet: g.ciddiyet, parcaNo: k.uretimEmri.parcaNo, parcaAdi: k.uretimEmri.parcaAd,
    rev: '', lot: '', proje: '', emir: '', miktar: k.adet, hataTipi: '', sorumlu,
    durum: g.karar === 'hurda' ? UYGUNSUZLUK_KAPALI : 'Açık',
    tanim: `${HATALI_NCR_TANIM_ONEKI}${k.uretimEmri.emirNo} OP ${k.isEmri.opNo} ${k.isEmri.ad}, ${k.adet} adet, neden ${k.hurdaNedeni.kod} ${k.hurdaNedeni.ad}. ${k.hedefEmir.id === k.uretimEmri.id ? 'Adımlar emre eklendi' : `Kol ${k.hedefEmir.emirNo}`}.${not}`,
    mrb: HATALI_MRB[g.karar], mrbGerekce: g.not ?? '',
  };
}

// 2131-2 a: periyodik numunenin reddi NCR açar. Kimlik numuneden türer: aynı numune ikinci NCR açmaz. Emir ve lot alanı boştur (hatalı
// parça NCR'si gibi): NCR emre kaynak bağıyla bağlanır, emrin stoğunu karantinaya almaz; numunenin parçası stokta ayrıca redde geçer (2131-3 a).
// Ciddiyet istenen balonlardan biri kritikse Kritik, değilse ekranın varsayılanı Majör.
export const NUMUNE_NCR_TANIM_ONEKI = 'Numune reddi: ';
export const numuneNcrKimligi = (numuneId: number): string => `ncr-numune-${String(numuneId)}`;
export interface NumuneNcrGirdisi {
  numuneId: number; opNo: number; kritik: boolean; neden: string; parcaSayisi: number | null; not: string | null;
  emir: { emirNo: string; parcaNo: string; parcaAd: string } | null; uygunsuzBalonlar: readonly number[];
}
export function numuneNcrGovdesi(g: NumuneNcrGirdisi, ncrNo: string, sorumlu: string, gun: string): Record<string, unknown> {
  const balonlar = g.uygunsuzBalonlar.length === 0 ? '' : ` Uygunsuz balon: ${g.uygunsuzBalonlar.join(', ')}.`;
  const sayim = g.parcaSayisi === null ? '' : `, ${String(g.parcaSayisi)}. parça`;
  const not = g.not === null ? '' : ` Kalite notu: ${g.not}`;
  return {
    no: ncrNo, tarih: gun, kaynak: HATALI_NCR_KAYNAGI, ciddiyet: g.kritik ? 'Kritik' : 'Majör', parcaNo: g.emir?.parcaNo ?? '', parcaAdi: g.emir?.parcaAd ?? '',
    rev: '', lot: '', proje: '', emir: '', miktar: '', hataTipi: '', sorumlu, durum: 'Açık',
    tanim: `${NUMUNE_NCR_TANIM_ONEKI}${g.emir?.emirNo ?? ''} OP ${String(g.opNo)}, numune ${String(g.numuneId)} (${g.neden}${sayim}).${balonlar}${not}`,
    mrb: 'Karar bekliyor', mrbGerekce: '',
  };
}

// 4877: sınır dışı ölçümle ayrılmış parçanın reddi. Emir ve lot alanı numune NCR'sindeki nedenle boştur; reddedilen miktar karantina defterinden
// bağlanır.
export interface AyrilanNcrGirdisi { opNo: number; balonNo: number; kritik: boolean; adet: number; neden: string; not: string | null; emir: { emirNo: string; parcaNo: string; parcaAd: string } | null }
export const ayrilanNcrGovdesi = (g: AyrilanNcrGirdisi, ncrNo: string, sorumlu: string, gun: string): Record<string, unknown> => ({
  no: ncrNo, tarih: gun, kaynak: HATALI_NCR_KAYNAGI, ciddiyet: g.kritik ? 'Kritik' : 'Majör', parcaNo: g.emir?.parcaNo ?? '', parcaAdi: g.emir?.parcaAd ?? '',
  rev: '', lot: '', proje: '', emir: '', miktar: g.adet, hataTipi: '', sorumlu, durum: 'Açık',
  tanim: `Sınır dışı ölçüm: ${g.emir?.emirNo ?? ''} OP ${String(g.opNo)}, balon ${String(g.balonNo)}, ${String(g.adet)} adet, neden ${g.neden}.${g.not === null ? '' : ` Kalite notu: ${g.not}`}`,
  mrb: 'Karar bekliyor', mrbGerekce: '',
});

// 5526: firmadaki kaynağında muayenede ret edilen parça; karar satırı başına tek kayıt. Kimlik kararı taşır: kapanınca serbest kalan adet muayeneye
// oradan yazılır.
export const muayeneNcrKimligi = (isEmriId: number, kararNo: number): string => `ncr-muayene-${String(isEmriId)}-${String(kararNo)}`;
export function muayeneNcrKarari(kimlik: string): { muayeneIsEmriId: number; kararNo: number } | null {
  const e = /^ncr-muayene-(\d+)-(\d+)$/.exec(kimlik);
  return e === null ? null : { muayeneIsEmriId: Number(e[1]), kararNo: Number(e[2]) };
}
export interface MuayeneNcrGirdisi { opNo: number; adet: number; neden: string; not: string | null; firma: string | null; emir: { emirNo: string; parcaNo: string; parcaAd: string } | null }
export const muayeneNcrGovdesi = (g: MuayeneNcrGirdisi, ncrNo: string, sorumlu: string, gun: string): Record<string, unknown> => ({
  no: ncrNo, tarih: gun, kaynak: HATALI_NCR_KAYNAGI, ciddiyet: 'Majör', parcaNo: g.emir?.parcaNo ?? '', parcaAdi: g.emir?.parcaAd ?? '',
  rev: '', lot: '', proje: '', emir: '', miktar: g.adet, hataTipi: '', sorumlu, durum: 'Açık',
  tanim: `Kaynağında muayenede ret: ${g.emir?.emirNo ?? ''} OP ${String(g.opNo)}, ${String(g.adet)} adet, neden ${g.neden}. Parça firmada${g.firma === null ? '' : ` (${g.firma})`}.${g.not === null ? '' : ` Muayene notu: ${g.not}`}`,
  mrb: 'Karar bekliyor', mrbGerekce: '',
});
export const muayeneGeriAlmaGerekcesi = (neden: string): string => `Muayene kararı geri alındı: ${neden}`;

// 1074 a-netleştirme: hatalı parça kararından açılan NCR'nin kaynak üretim emri. Yalnız sunucu yazar: genel yazma ve onay ucu bu alanı
// getirse de yok sayılır, var olan kaydın bağı her yazmada korunur (ekran alanı bilmeden kaydı geri yazsa da bağ düşmez).
// Bağdan önce açılmış NCR'de alan yoktur; o NCR emre bağlanmaz.
export const KAYNAK_EMIR_ALANI = 'kaynakEmirId';
const kaynakEmri = (g: Record<string, unknown> | null): number | null => {
  const d = g?.[KAYNAK_EMIR_ALANI];
  return typeof d === 'number' && Number.isSafeInteger(d) && d > 0 ? d : null;
};
export function kaynakEmirBagi(
  koleksiyon: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>, sunucuBagi: number | null,
): Record<string, unknown> {
  if (koleksiyon !== UYGUNSUZLUK_KOLEKSIYONU) return govde;
  const { [KAYNAK_EMIR_ALANI]: _istemci, ...kalan } = govde;
  const bag = kaynakEmri(onceki) ?? sunucuBagi;
  return bag === null ? kalan : { ...kalan, [KAYNAK_EMIR_ALANI]: bag };
}

// Kapanış maddeleri (1074 a): emir başına Kalite Merkezi'nin verdiği durum. Üretim Emirleri çözücüyü emir başına çağırır.
export interface EmrinNcrSatiri { no: string; durum: string }
// Açık NCR: emre kaynak bağıyla ya da NCR'nin emir alanındaki emir numarasıyla bağlı, durumu "Kapalı" olmayan kayıt (VARSAYIM: elle
// açılan NCR'nin emir alanı da emre aittir). Bağ yazılmadan önce açılmış hatalı parça NCR'si (tanımda emir numarası, kaynak bağı yok)
// açıksa madde bilinmiyordur (null, 1074 a-netleştirme); bağlı açık NCR varsa eksik önce gelir. Bağlı NCR yoksa madde tamamdır.
export function ncrKapanisMaddesi(ncrler: readonly EmrinNcrSatiri[], bagsizAcikEski: number): KapanisMaddeBilgisi | null {
  const acik = ncrler.filter((n) => metin(n.durum) !== UYGUNSUZLUK_KAPALI).map((n) => n.no).sort((a, b) => a.localeCompare(b, 'tr'));
  if (acik.length > 0) return { durum: 'eksik', ayrinti: `${acik.length} açık NCR: ${acik.join(', ')}` };
  if (bagsizAcikEski > 0) return null;
  if (ncrler.length > 0) return { durum: 'tamam', ayrinti: `${ncrler.length} NCR kapandı` };
  return { durum: 'tamam', ayrinti: 'Emre bağlı NCR yok' };
}
export const ncrAcikMi = (durum: string): boolean => metin(durum) !== UYGUNSUZLUK_KAPALI;

export interface EmrinOlcumSayaci { numune: number; kararsiz: number; ret: number; olcum: number; uygunsuzOlcum: number }
// Ölçüm ve numune kararları: kararı verilmemiş numune durdurur. Karar (onay, ret, sapma) verildiyse madde tamamdır; ret ve uygunsuz
// ölçüm ayrıntıda görünür, sonucu hatalı parça ve NCR maddeleri taşır (VARSAYIM). Numunesi ve ölçümü olmayan emirde parçanın numune
// planı varsa eksik, yoksa gerekmez.
export function olcumKapanisMaddesi(s: EmrinOlcumSayaci, numunePlaniVar: boolean): KapanisMaddeBilgisi {
  if (s.kararsiz > 0) return { durum: 'eksik', ayrinti: `${s.kararsiz} numune karar bekliyor` };
  if (s.numune === 0 && s.olcum === 0) {
    return numunePlaniVar ? { durum: 'eksik', ayrinti: 'Numune planı var, ölçüm yok' } : { durum: 'gerekmez', ayrinti: 'Numune planı yok' };
  }
  const parcalar = [
    s.numune > 0 ? `${s.numune} numune kararı verildi` : null,
    s.ret > 0 ? `${s.ret} ret` : null,
    s.numune === 0 ? `${s.olcum} ölçüm` : null,
    s.uygunsuzOlcum > 0 ? `${s.uygunsuzOlcum} uygunsuz ölçüm` : null,
  ].filter((p) => p !== null);
  return { durum: 'tamam', ayrinti: parcalar.join(', ') };
}

// Ctrl K kayıt araması (1238; 1230 a, 1232 b; sözleşme paylasilan/kayit-aramasi.ts). NCR satırı sorgudan gelir; hatalı parça bekleyen
// listeden (sahibi Üretim Emirleri) burada süzülür. Başlık kayıt kodudur (çekirdek eşleşmeyi onunla puanlar). Sonuç yalnız kaydı açar,
// yazma ekrandadır (1230 a).
export interface NcrAramaSatiri {
  kimlik: string;
  no: string | null;
  parcaNo: string | null;
  parcaAdi: string | null;
  durum: string | null;
  arsiv: boolean;
}

// KM-A1: kayıt yolu kabuğun adres denetiminden (sayfa-tanimi.ts kayitYoluMu) geçmeli; kimlikte izinli `: @ + |` kodlanır.
export const kayitYoluParcasi = (metin: string): string =>
  Array.from(new TextEncoder().encode(metin), (b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9._~-]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');

const dolu = (p: string | null | undefined): p is string => typeof p === 'string' && p.trim() !== '';

// KM-A2: NCR sonucu NCR'yi Uygunsuzluklar görünümünde açar; numarası yoksa kimliği başlık olur. Arşivdeki kayıt da bulunur, açıklamada belli.
export function ncrAramaSonucu(n: NcrAramaSatiri): KayitAramaSonucu {
  return {
    anahtar: n.kimlik,
    baslik: dolu(n.no) ? n.no.trim() : n.kimlik,
    aciklama: [[n.parcaNo, n.parcaAdi].filter(dolu).join(' '), n.durum ?? '', n.arsiv ? 'Arşivde' : ''].filter(dolu).join(' · ') || null,
    yol: `/kalite-merkezi/uygunsuzluklar?ac=${kayitYoluParcasi(n.kimlik)}`,
  };
}

// KM-A3: karar bekleyen hatalı parça emir no'su, hedef emir no'su, parça no'su ya da parça adında geçen metinle bulunur (Türkçe harf ve
// büyük-küçük duyarsız, SQL'deki arama_sade ile aynı eşleme); emir no'su tam tutan, sonra emir no'su metinle başlayan önce. Sonuç kaydın inceleme formunu açar.
export function hataliAramaSonuclari(kayitlar: readonly HataliKaydiOzeti[], metin: string, sinir: number): KayitAramaSonucu[] {
  const aranan = aramaSade(metin.trim());
  const puan = (k: HataliKaydiOzeti): number => {
    const no = aramaSade(k.uretimEmri.emirNo);
    return no === aranan ? 2 : no.startsWith(aranan) ? 1 : 0;
  };
  return kayitlar
    .filter((k) => [k.uretimEmri.emirNo, k.hedefEmir.emirNo, k.uretimEmri.parcaNo, k.uretimEmri.parcaAd].some((a) => aramaSade(a).includes(aranan)))
    .sort((a, b) => puan(b) - puan(a))
    .slice(0, sinir)
    .map((k) => ({
      anahtar: String(k.id),
      baslik: k.uretimEmri.emirNo,
      aciklama: [`OP${k.isEmri.opNo}`, [k.uretimEmri.parcaNo, k.uretimEmri.parcaAd].filter(dolu).join(' '), `${k.adet} adet`, k.hurdaNedeni.ad, 'Karar bekliyor']
        .filter(dolu).join(' · '),
      yol: `/kalite-merkezi/hatali-parcalar?ac=${k.id}`,
    }));
}

// ---- Giriş kontrolü (1246; 1251 a, 1252, 1253 a) ----------------------------------------------------------------------------------
// GKK lotun karantinada karar bekleyen bütününe verilir: kabul ve hatalı toplamı bekleyene eşittir, kısmi GKK yoktur (VARSAYIM).
export function girisGkkEngeli(bekleyen: string, kabul: string, hatali: string): string | null {
  const b = binde(bekleyen);
  if (b <= 0n) return 'Bu lotun karantinada giriş kontrolü bekleyen miktarı yok.';
  if (binde(kabul) + binde(hatali) !== b) return `Kabul ve hatalı toplamı bekleyen miktara eşit olmalı: ${bindeMetni(b)}.`;
  return null;
}

// 3118: GKK formu kartın türündendir: yarı mamul ve mamul parça formu, gerisi (hammadde, sarf, kartı okunamayan) hammadde formu.
// Kontrol listesi formun maddeleriyle yazılır: başka formun maddesi, tekrar eden madde ya da seri, hammaddede işlem ve seri reddedilir.
// 4694: ilk kaydediş boş olamaz (listede "İnceleniyor" görünür ama içi boş kalırdı); sonraki kaydediş alanı boşaltabilir. Boyut tablo
// kısıtından önce denetlenir: kısıt jsonb metnini ölçer, o metin boşluklarla biraz uzundur.
const INCELEME_OLCUM_SINIRI = 15_000;
export function hataliIncelemeEngeli(g: { beklenenSira: number; kokNeden: string | null; bulgu: string | null; olcumler: readonly unknown[] }): string | null {
  if (g.beklenenSira === 0 && g.kokNeden === null && g.bulgu === null && g.olcumler.length === 0) return 'Kaydedilecek kök neden, bulgu ya da ölçüm yok.';
  if (Buffer.byteLength(JSON.stringify(g.olcumler)) > INCELEME_OLCUM_SINIRI) return 'Ölçüm satırları çok uzun; metinleri kısaltın.';
  return null;
}

// 4694: formda hazır gelen ölçülecekler. Satır adıyla eşlenir (kaydedilen ölçüm yeniden açılınca yerine döner), bu yüzden aynı ad sayıyla
// ayrılır; uzunluk kaydın sınırındadır.
export const HAZIR_OLCU_SINIRI = 30;
const OLCU_METNI = 40;
export function hazirOlculer(
  kart: readonly { ad: string; deger: string }[],
  balonlar: readonly { no: number; nominal: string; tolerans: string | null; alt: string | null; ust: string | null; tanim: string | null }[],
): { ad: string; deger: string; alt: string | null; ust: string | null }[] {
  const satirlar = [
    ...kart.map((o) => ({ ...o, alt: null, ust: null })),
    ...balonlar.map((b) => ({ ad: `Balon ${String(b.no)}${b.tanim ? ` ${b.tanim}` : ''}`, deger: [b.nominal, b.tolerans].filter(Boolean).join(' '), alt: b.alt, ust: b.ust })),
  ].slice(0, HAZIR_OLCU_SINIRI);
  const gorulen = new Map<string, number>();
  return satirlar.map((o) => {
    const ad = o.ad.slice(0, OLCU_METNI - 5).trim();
    const n = (gorulen.get(ad) ?? 0) + 1;
    gorulen.set(ad, n);
    return { ...o, ad: n === 1 ? ad : `${ad} (${String(n)})`, deger: o.deger.slice(0, OLCU_METNI).trim() };
  });
}

const sinirSayisi = (m: string | null): number | null => { const t = (m ?? '').replace(',', '.'); return /^[-+]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null; };
const tersSinir = (x: { alt: string | null; ust: string | null }): boolean => { const [a, u] = [sinirSayisi(x.alt), sinirSayisi(x.ust)]; return a !== null && u !== null && a > u; };
export function gkkKontrolEngeli(k: KmGkkKontrolu): string | null {
  for (const b of k.bolumler) {
    const maddeler = b.maddeler.map((m) => m.metin);
    if (new Set(maddeler).size !== maddeler.length) return 'Aynı bölümde bir kontrol maddesi iki kez yazılamaz.';
    const alanlar = b.alanlar.map((x) => x.etiket);
    if (new Set(alanlar).size !== alanlar.length) return 'Aynı bölümde bir alan iki kez yazılamaz.';
  }
  const seriler = k.seriler.map((x) => x.no);
  if (new Set(seriler).size !== seriler.length) return 'Aynı seri numarası iki kez yazılamaz.';
  const elementler = k.dogrulama?.kimya?.elementler ?? [];
  if (new Set(elementler.map((e) => elementAnahtari(e.ad))).size !== elementler.length) return 'Aynı element iki kez yazılamaz.';
  if ([...elementler, k.dogrulama?.sertlik, k.dogrulama?.iletkenlik].some((x) => x && tersSinir(x))) return 'Sahte parça kontrolünde en az değeri en çoktan büyük.';
  return null;
}

// Kayıttan önce gösterilen numara örneği: Sistem Ayarları'ndaki kalıp birinci sırayla kurulur; sayaç okunmaz ve tüketilmez.
export function gkkNoBicimi(kalip: string, g: { yil: number; ay: number; tur: string }): string {
  return numaraKur(kalip, { yil: g.yil, ay: g.ay, sira: 1, alanlar: { TUR: g.tur } });
}

export type GirisDurumu = 'gkk_bekliyor' | 'karar_bekliyor' | 'kapandi';
export function girisDurumu(gkk: { hataliMiktar: string | null } | null, karar: object | null): GirisDurumu {
  if (gkk === null) return 'gkk_bekliyor';
  if (karar === null && binde(gkk.hataliMiktar ?? '0') > 0n) return 'karar_bekliyor';
  return 'kapandi';
}

// Kart 2406: giriş kontrolünün tedarikçi karnesine giden lot kararı (1259 c). Hatalısız GKK kabuldür; hatalı lot kalite kararıyla
// kapanır: olduğu gibi kabul hatalı kabul, şartlı kabul şartlı kabul, red (tedarikçiye iade çıkışı) red sayılır. Karar bekleyen lot
// henüz sonuçlanmadığı için olay vermez. Zaman lotu kapatan aşamanın zamanıdır. Göç 20261109053712 aynı eşlemeyi SQL'le uygular.
export const GIRIS_KARNE_ANAHTARI = (malKabulSatirId: number): string => `giris:${malKabulSatirId}`;
export const girisKarneSatiri = (anahtar: string): number | null => { const no = /^giris:(\d{1,15})$/.exec(anahtar)?.[1]; return no === undefined ? null : Number(no); };
const GIRIS_KARNE_KARARI: Readonly<Record<'kabul' | 'sartli_kabul' | 'red', LotKarari>> = { kabul: 'hatali_kabul', sartli_kabul: 'sartli_kabul', red: 'red' };
export function girisKarneKarari(
  gkk: { hataliMiktar: string | null; zaman: string } | null, karar: { karar: 'kabul' | 'sartli_kabul' | 'red' | null; zaman: string } | null,
): { karar: LotKarari; zaman: string } | null {
  if (gkk === null) return null;
  if (binde(gkk.hataliMiktar ?? '0') <= 0n) return { karar: 'kabul', zaman: gkk.zaman };
  if (karar === null || karar.karar === null) return null;
  return { karar: GIRIS_KARNE_KARARI[karar.karar], zaman: karar.zaman };
}

// Hatalı giriş lotunun uygunsuzluk kaydı, üretimdeki hatalı parça kaydının eşi (1252). Lot ve emir alanı boştur: dolu olsaydı açık NCR
// partinin bütününü karantinaya alırdı (karantinaIstegi); lot tanımdadır. Stok kararla aynı işlemde yürüdüğü için MRB değeri stok
// yansıtmaz (serbest bırakan MRB değildir). Kabul ve şartlı kabul NCR'yi kapatır; red tedarikçi takibi için açık kalır (VARSAYIM).
export const GIRIS_NCR_KAYNAGI = 'Giriş muayene';
const GIRIS_MRB: Readonly<Record<'kabul' | 'sartli_kabul' | 'red', string>> = { kabul: 'Olduğu gibi kabul', sartli_kabul: 'Şartlı kabul', red: 'Tedarikçiye iade' };
// 4477: siparişsiz ("diğer") girişte malı getiren tedarikçi olmayabilir (müşteri malzemesi); red çıkışı getirene iadedir.
export const GETIRENE_IADE = 'Getirene iade';
// 4892: müşteri iadesinin uygunsuzluğu müşteriden gelmiştir; hatalı parçanın reddi müşteriye geri göndermektir.
export const MUSTERI_NCR_KAYNAGI = 'Müşteri şikâyeti';
export const MUSTERIYE_GERI_GONDER = 'Müşteriye geri gönder';
export const girisRedAdi = (k: { siparisNo: string | null; iade: boolean }): string => (k.iade ? MUSTERIYE_GERI_GONDER : k.siparisNo === null ? GETIRENE_IADE : GIRIS_MRB.red);
export function girisNcrGovdesi(
  s: { malKabulNo: string; iade: boolean; malzemeKod: string | null; malzemeAd: string | null; partiEtiketi: string | null; tedarikciAdi: string | null; siparisNo: string | null; hataliMiktar: string; gkkNot: string | null },
  g: { karar: 'kabul' | 'sartli_kabul' | 'red'; ncrNo: string; ciddiyet: string; not: string | null }, sorumlu: string, gun: string,
): Record<string, unknown> {
  const tedarikci = s.tedarikciAdi === null ? '' : `, tedarikçi ${s.tedarikciAdi}`;
  const not = s.gkkNot === null ? '' : ` GKK notu: ${s.gkkNot}`;
  return {
    no: g.ncrNo, tarih: gun, kaynak: s.iade ? MUSTERI_NCR_KAYNAGI : GIRIS_NCR_KAYNAGI, ciddiyet: g.ciddiyet, parcaNo: s.malzemeKod ?? '', parcaAdi: s.malzemeAd ?? '',
    rev: '', lot: '', proje: '', emir: '', miktar: Number(s.hataliMiktar), hataTipi: '', sorumlu,
    durum: g.karar === 'red' ? 'Açık' : UYGUNSUZLUK_KAPALI,
    tanim: `${s.iade ? 'Müşteri iadesi' : 'Hatalı giriş'}: ${s.malKabulNo}, lot ${s.partiEtiketi ?? '-'}, ${s.hataliMiktar} hatalı${tedarikci}.${not}`,
    mrb: g.karar === 'red' ? girisRedAdi(s) : GIRIS_MRB[g.karar], mrbGerekce: g.not ?? '',
  };
}

// 4892: hatalı dönen müşteri iadesinin uygunsuzluğu kabulle birlikte, karardan önce açılır. Lot ve emir alanı burada da boştur: dolu
// olsaydı asıl lotun depodaki parçası da karantinaya alınırdı. Metni sunucu kurar; ciddiyeti kaliteci değiştirir.
export interface IadeNcrGirdisi {
  malKabulNo: string; musteriAdi: string | null; nedenAdi: string; aciklama: string | null; miktar: string; birim: string | null; lotNo: string | null; malzemeKod: string | null; malzemeAd: string | null;
  sevk: { gun: string; asilLot: string | null; siparisNo: string | null; irsaliyeNo: string | null; emirNo: string | null } | null;
}
export const iadeNcrKimligi = (malKabulSatirId: number): string => `ncr-iade-${String(malKabulSatirId)}`;
export function iadeKunyesi(g: IadeNcrGirdisi): string {
  const s = g.sevk;
  const izler = s === null ? ['geldiği sevk bulunamadı']
    : [`sevk ${s.gun}`, ...(s.siparisNo === null ? [] : [`sipariş ${s.siparisNo}`]), ...(s.irsaliyeNo === null ? [] : [`irsaliye ${s.irsaliyeNo}`]), ...(s.emirNo === null ? [] : [`emir ${s.emirNo}`]), `asıl lot ${s.asilLot ?? '-'}`];
  return `${g.malKabulNo}, müşteri ${g.musteriAdi ?? '-'}, neden ${g.nedenAdi}, ${g.miktar} ${g.birim ?? 'adet'}, iade lotu ${g.lotNo ?? '-'}; ${izler.join(', ')}.${g.aciklama === null ? '' : ` Not: ${g.aciklama}`}`;
}
export function iadeNcrGovdesi(g: IadeNcrGirdisi, ncrNo: string, sorumlu: string, gun: string): Record<string, unknown> {
  return {
    no: ncrNo, tarih: gun, kaynak: MUSTERI_NCR_KAYNAGI, ciddiyet: 'Majör', parcaNo: g.malzemeKod ?? '', parcaAdi: g.malzemeAd ?? '', rev: '', lot: '', proje: '', emir: '', miktar: Number(g.miktar), hataTipi: '', sorumlu, durum: 'Açık',
    tanim: `Müşteri iadesi (mal kabulde sistem açtı): ${iadeKunyesi(g)}`, mrb: 'Karar bekliyor', mrbGerekce: '',
  };
}
export const tanimaEkle = (g: Record<string, unknown>, ek: string): string => [metin(g.tanim), ek].filter((x) => x !== '').join(' ');
// Düzeltilen iade belgesinin kaydı kapanır, silinmez. Kişi kayda lot ya da emir yazdıysa kayıt o parçayı da tutuyordur: yalnız not eklenir.
export function iadeNcrDuzeltmeGovdesi(onceki: Record<string, unknown>, d: { eskiNo: string; yeniNo: string }): Record<string, unknown> {
  const tanim = tanimaEkle(onceki, `İade belgesi düzeltildi: ${d.eskiNo}, yeni belge ${d.yeniNo}.`);
  return metin(onceki.lot) !== '' || metin(onceki.emir) !== '' ? { ...onceki, tanim } : { ...onceki, tanim, durum: UYGUNSUZLUK_KAPALI, mrb: '', mrbGerekce: 'İade belgesi düzeltildi.' };
}

/* ---------------- kayıt içeriği denetimi (K2 a; KM-1..4, kart 1779e) ---------------- */
// Kalite kararları ekranda hesaplanır ama sunucu da aynı kuralla yeniden hesaplar: istemciden gelen karar, sonuç ve kapanış koşulu
// uymuyorsa yazma reddedilir. Kurallar ekranın saf kurallarının kopyasıdır (`istemci/.../yeni/kurallar.ts karakteristikSonucu`,
// `muayene/hesap.ts muayeneTopla`, `dof/dof-kurallari.ts kapanisHatasi`, `ncr/ncr-kurallari.ts ncrSorunlari`); eşitliği testler korur.
export type IcerikReddi = { ileti: keyof typeof ILETILER; alan: string };
type G = Record<string, unknown>;

const sayiOku = (v: unknown): number => parseFloat(String(v ?? '').replace(',', '.'));
// Ekranın `karakteristikSonucu`: nitel seçim, nicel değer nominal ± tolerans içinde mi; değer yoksa boş.
export function karakteristikSonucu(c: G): 'OK' | 'NOK' | '' {
  if (c.tip === 'Nitel') return c.olcum === 'Uygun' ? 'OK' : c.olcum === 'Uygun değil' ? 'NOK' : '';
  const m = sayiOku(c.olcum);
  const n = sayiOku(c.nominal);
  const alt = Math.abs(sayiOku(c.alt || 0) || 0);
  const ust = Math.abs(sayiOku(c.ust || 0) || 0);
  if (Number.isNaN(m) || Number.isNaN(n)) return '';
  return m >= n - alt - 1e-9 && m <= n + ust + 1e-9 ? 'OK' : 'NOK';
}
// Ekranın belge kontrolü madde sayıları (`sabitler.ts` GIRIS_CHK, FAI_CHK).
export const GIRIS_KONTROL_SAYISI = 5;
export const FAI_KONTROL_SAYISI = 3;
const dizi = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
// Ekranın `muayeneTopla` sonucu: karakteristik yok ya da sonucu eksikse "Devam ediyor", uygunsuz varsa "Ret", belge kontrolü eksikse
// "Beklemede", yoksa "Kabul".
export function muayeneSonucu(g: G): string {
  const chars = dizi(g.chars) as G[];
  if (chars.length === 0 || chars.some((c) => karakteristikSonucu(c) === '')) return 'Devam ediyor';
  if (chars.some((c) => karakteristikSonucu(c) === 'NOK')) return 'Ret';
  const belgeEksik = (g.tur === 'Giriş' && dizi(g.gchk).length < GIRIS_KONTROL_SAYISI) || (g.tur === 'FAI' && dizi(g.fchk).length < FAI_KONTROL_SAYISI);
  return belgeEksik ? 'Beklemede' : 'Kabul';
}

const doluMu = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== '';
const degisti = (onceki: G | null, g: G, alan: string): boolean => onceki === null || JSON.stringify(onceki[alan] ?? null) !== JSON.stringify(g[alan] ?? null);
const tamSayi = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : null);
const LOT_SAYI_ALANLARI: Readonly<Record<AqlSinifi, 'bKr' | 'bMj' | 'bMn'>> = { Kritik: 'bKr', Majör: 'bMj', Minör: 'bMn' };
const LOT_KARARLARI: readonly unknown[] = ['Kabul', 'Ret'];

// 5682: lot kararını yalnız sunucu yazar (terminal ve emir sayfası), yeniden başlatmanın da kendi ucu vardır. İstemciden yalnız arşiv bayrağı ve
// kararı hiç yazılmamış eski kaydın bitirilmesi geçer: kararsız kayıt sıkılıkta ret sayılır, bitirilemezse numuneyi boşuna büyütür.
const LOT_KIMLIK_ALANLARI = ['no', 'parcaNo', 'tedarikci', 'anahtar', 'tip', 'kaynak', 'kaynakAnahtari', 'uretimEmriId', 'yenidenSunum'] as const;
export function istemciLotReddi(koleksiyon: string, onceki: G | null, g: G): boolean {
  if (koleksiyon !== LOT_KOLEKSIYONU || yalnizArsivDegisiyor(onceki, g)) return false;
  return onceki === null || onceki.tip === 'reset' || doluMu(onceki.karar) || LOT_KIMLIK_ALANLARI.some((a) => degisti(onceki, g, a));
}

function lotReddi(g: G): IcerikReddi | null {
  if (g.tip === 'reset') return null;
  const karar = LOT_KARARLARI.includes(g.karar);
  const N = tamSayi(g.N);
  if ((karar || doluMu(g.N)) && (N === null || N < 2)) return { ileti: 'lotBuyuklugu', alan: 'N' };
  const bulunan = {} as LotBulunani;
  for (const s of AQL_SINIFLARI) {
    const v = g[LOT_SAYI_ALANLARI[s]];
    if (!doluMu(v)) { bulunan[s] = null; continue; }
    const b = tamSayi(v);
    if (b === null || b < 0 || (N !== null && b > N)) return { ileti: 'lotSayisi', alan: LOT_SAYI_ALANLARI[s] };
    bulunan[s] = b;
  }
  if (!karar) return null;
  if (g.siddet !== AQL_NORMAL && g.siddet !== AQL_SIKI) return { ileti: 'lotAyari', alan: 'siddet' };
  const ayar: MuayeneAqlAyari = { seviye: metin(g.seviye), kr: metin(g.kr), mj: metin(g.mj), mn: metin(g.mn) };
  const plan = muayenePlani(N!, ayar, g.siddet);
  if (plan === null) return { ileti: 'lotAyari', alan: 'plan' };
  const yazilan = g.plan;
  if (yazilan !== undefined && yazilan !== null) {
    if (typeof yazilan !== 'object') return { ileti: 'lotPlani', alan: 'plan' };
    for (const s of plan.siniflar) {
      const p = (yazilan as G)[s.sinif] as G | undefined;
      if (p !== undefined && (p.n !== s.n || p.ac !== s.ac || p.re !== s.re)) return { ileti: 'lotPlani', alan: 'plan' };
    }
  }
  const hesap = lotKarari(plan, bulunan);
  if (hesap === null) return { ileti: 'lotSayisi', alan: 'bMj' };
  return hesap === g.karar ? null : { ileti: 'lotKarari', alan: 'karar' };
}

function muayeneReddi(g: G): IcerikReddi | null {
  for (const c of dizi(g.chars) as G[]) {
    // Satırın yazılmış sonucu hesapla uymalı; sonucu yazılmamış satır genel sonucun hesabına zaten girer.
    if (doluMu(c.sonuc) && c.sonuc !== karakteristikSonucu(c)) return { ileti: 'karakteristikSonucu', alan: 'chars' };
  }
  if ((g.sonuc ?? '') !== '' && g.sonuc !== muayeneSonucu(g)) return { ileti: 'muayeneSonucu', alan: 'sonuc' };
  const miktar = doluMu(g.miktar) ? sayiOku(g.miktar) : null;
  if (miktar !== null && !(miktar > 0)) return { ileti: 'partiMiktari', alan: 'miktar' };
  if (doluMu(g.numune)) {
    const n = sayiOku(g.numune);
    if (!(n >= 0) || (miktar !== null && n > miktar)) return { ileti: 'numuneSayisi', alan: 'numune' };
  }
  return null;
}

function dofReddi(onceki: G | null, g: G): IcerikReddi | null {
  if ((degisti(onceki, g, 'termin') || degisti(onceki, g, 'acilis')) && doluMu(g.termin) && doluMu(g.acilis) && metin(g.termin) < metin(g.acilis)) {
    return { ileti: 'dofTermini', alan: 'termin' };
  }
  if (g.durum !== 'Kapalı' || onceki?.durum === 'Kapalı') return null;
  if ((Number(g.adim ?? 0) || 0) < 8) return { ileti: 'dofKapanisAdimi', alan: 'adim' };
  if (g.etkinlik !== 'Etkin') return { ileti: 'dofKapanisEtkinlik', alan: 'etkinlik' };
  if (!doluMu(g.kokNeden)) return { ileti: 'dofKapanisKokNeden', alan: 'kokNeden' };
  return null;
}

const MRB_KARAR_BEKLIYOR = 'Karar bekliyor';
function ncrReddi(onceki: G | null, g: G): IcerikReddi | null {
  const kapaniyor = g.durum === UYGUNSUZLUK_KAPALI && onceki?.durum !== UYGUNSUZLUK_KAPALI;
  if (kapaniyor && (!doluMu(g.mrb) || g.mrb === MRB_KARAR_BEKLIYOR)) return { ileti: 'ncrMrbKarari', alan: 'mrb' };
  if ((kapaniyor || degisti(onceki, g, 'mrb')) && metin(g.mrb).includes('müşteri onaylı') && !doluMu(g.mrbGerekce)) {
    return { ileti: 'ncrOnayReferansi', alan: 'mrbGerekce' };
  }
  // Eski kayıttaki okunamayan miktar not, durum ve kapanışta denetlenmez; stok yeniden aranacaksa denetlenir, yoksa parça ayrılmadan geçerdi.
  const miktarYazildi = onceki === null || miktarAnahtari(onceki.miktar) !== miktarAnahtari(g.miktar);
  if (!ncrMiktariOkunurMu(g.miktar) && (miktarYazildi || karantinaIstegi(UYGUNSUZLUK_KOLEKSIYONU, onceki, g) !== null)) return { ileti: 'ncrMiktari', alan: 'miktar' };
  return null;
}

// 4024: gönderilen VIR müşteri mühendisliğinin karar verebileceği kadar doludur; karar ancak kim ve ne zaman onayladığıyla işlenir.
// Boş alan (yok, null, boş metin, boş liste) içerik sayılmaz: form kaydı boş alanı farklı biçimde yazabilir.
// Gönderilmiş belge müşteridekiyle aynı kalır: içerik yalnız Taslak'a dönüşle (onay işlemi) değişir; müşteri dönüşü ve durum yazılır.
const VIR_ICERIK_DISI = new Set(['durum', 'gonderim', 'musteriKarari', 'ozelSartlar', 'musteriYetkili', 'musteriUnvan', 'musteriOnayTarihi', ARSIV_ALANI, 'guncelleme']);
export function virIcerikDegisti(onceki: G, g: G): boolean {
  const icerik = (x: G): string => JSON.stringify(sirali(Object.fromEntries(Object.entries(x).filter(([k, d]) => !VIR_ICERIK_DISI.has(k) && doluMu(d)))));
  return icerik(onceki) !== icerik(g);
}
function virReddi(onceki: G | null, g: G): IcerikReddi | null {
  const durum = metin(g.durum);
  const oncekiDurum = metin(onceki?.durum);
  if (onceki && oncekiDurum !== '' && oncekiDurum !== KM_VIR_TASLAK && durum !== KM_VIR_TASLAK && virIcerikDegisti(onceki, g)) {
    return { ileti: 'virGonderildi', alan: 'durum' };
  }
  if (durum !== '' && durum !== KM_VIR_TASLAK) {
    if (!doluMu(g.talep) || !doluMu(g.gerekce)) return { ileti: 'virTalebi', alan: doluMu(g.talep) ? 'gerekce' : 'talep' };
    if (g.talep === 'Tamir' && !doluMu(g.tamirAdimlari)) return { ileti: 'virTalebi', alan: 'tamirAdimlari' };
  }
  if ((durum === 'Karar geldi' || durum === KM_VIR_KAPALI) && !doluMu(g.musteriKarari)) return { ileti: 'virKarari', alan: 'musteriKarari' };
  if (doluMu(g.musteriKarari) && !doluMu(g.musteriYetkili)) return { ileti: 'virMusteriBilgisi', alan: 'musteriYetkili' };
  if (doluMu(g.musteriKarari) && !doluMu(g.musteriOnayTarihi)) return { ileti: 'virMusteriBilgisi', alan: 'musteriOnayTarihi' };
  return null;
}

// Durumsuz içerik kuralları; veritabanına bakanlar (sıkılık, çift numara, parça, muayeneci) servistedir. Yalnız arşiv bayrağı değişen
// yazma içeriğe dokunmaz, denetlenmez. Kayıt tarihi yalnız değiştiğinde bugünle karşılaştırılır (eski kayıt düzenlenebilsin).
export function icerikReddi(koleksiyon: string, onceki: G | null, g: G, bugun: string): IcerikReddi | null {
  if (yalnizArsivDegisiyor(onceki, g)) return null;
  if ((koleksiyon === MUAYENE_KOLEKSIYONU || koleksiyon === LOT_KOLEKSIYONU || koleksiyon === UYGUNSUZLUK_KOLEKSIYONU || koleksiyon === VIR_KOLEKSIYONU)
    && degisti(onceki, g, 'tarih') && doluMu(g.tarih) && metin(g.tarih).slice(0, 10) > bugun) return { ileti: 'ileriTarih', alan: 'tarih' };
  if (koleksiyon === LOT_KOLEKSIYONU) return lotReddi(g);
  if (koleksiyon === MUAYENE_KOLEKSIYONU) return muayeneReddi(g);
  if (koleksiyon === DOF_KOLEKSIYONU) return dofReddi(onceki, g);
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU) return ncrReddi(onceki, g);
  if (koleksiyon === VIR_KOLEKSIYONU) return virReddi(onceki, g);
  return null;
}

// Numarası tek olması gereken kayıtlar; numara yeni ya da değiştiyse aynı koleksiyonda başka kimlikte aranır.
export const NUMARALI_KOLEKSIYONLAR: readonly string[] = [MUAYENE_KOLEKSIYONU, LOT_KOLEKSIYONU, UYGUNSUZLUK_KOLEKSIYONU, DOF_KOLEKSIYONU, VIR_KOLEKSIYONU];
export const numaraDenetlenirMi = (koleksiyon: string, onceki: G | null, g: G): boolean =>
  NUMARALI_KOLEKSIYONLAR.includes(koleksiyon) && g.tip !== 'reset' && doluMu(g.no) && degisti(onceki, g, 'no') && !yalnizArsivDegisiyor(onceki, g);
// Muayene ve lot kabulünde parça Malzemeler'de, muayeneci oturumdaki kişidir (yönetici başkası adına yazabilir); yalnız alan yeni
// ya da değiştiyse denetlenir.
export const KISILI_KOLEKSIYONLAR: readonly string[] = [MUAYENE_KOLEKSIYONU, LOT_KOLEKSIYONU];
export const parcaDenetlenirMi = (koleksiyon: string, onceki: G | null, g: G): boolean =>
  KISILI_KOLEKSIYONLAR.includes(koleksiyon) && g.tip !== 'reset' && doluMu(g.parcaNo) && degisti(onceki, g, 'parcaNo');
export const muayeneciReddi = (koleksiyon: string, onceki: G | null, g: G, kisiAdi: string, yonetici: boolean): boolean =>
  KISILI_KOLEKSIYONLAR.includes(koleksiyon) && g.tip !== 'reset' && !yonetici && doluMu(g.muayeneci) && degisti(onceki, g, 'muayeneci')
  && metin(g.muayeneci) !== kisiAdi.trim();
// Lot sıkılığı: kayıt sunucunun hesapladığından gevşek olamaz (sıkılaştırılmışta normal yazılamaz, durdurulmuşta karar yazılamaz).
export function lotSikilikReddi(g: G, hesap: AqlSiddeti | typeof AQL_DURDURULDU): 'lotSikiligi' | 'lotDurduruldu' | null {
  if (g.tip === 'reset' || !LOT_KARARLARI.includes(g.karar)) return null;
  if (hesap === AQL_DURDURULDU) return 'lotDurduruldu';
  return hesap === AQL_SIKI && g.siddet !== AQL_SIKI ? 'lotSikiligi' : null;
}

// KM-3, 5364: iz satırını sunucu yazar, kayıtla aynı işlemde. Tarayıcıdan yalnız kayda yazılmayan FAI paketi çıktısının izi gelir; kişi, rol ve zaman yine sunucudandır.
export const FAI_PAKETI_IZI = 'FAI paketi oluşturma';
export type IzIslemi = 'oluşturma' | 'değişiklik' | 'silme' | 'onay' | 'kapatma' | 'onayı geri alma' | typeof FAI_PAKETI_IZI;
export interface IzKisisi { ad: string; rol: string; zaman: string }
// Kalite yetkisi olmayan kişinin yaptırdığı kayıtta (depo, terminal) rol boş kalır.
export const izRolu = (k: { yonetici: boolean; onayla: boolean; yaz: boolean }): string => (k.yonetici ? 'Kalite yöneticisi' : k.onayla ? 'Kalite mühendisi' : k.yaz ? 'Muayeneci' : '');
export function izGovdesi(g: G, k: IzKisisi): { govde: G } | { ret: IcerikReddi } {
  if (typeof g.col !== 'string' || !(KALITE_MERKEZI_KOLEKSIYONLARI as readonly string[]).includes(g.col) || g.col === IZ_KOLEKSIYONU) return { ret: { ileti: 'izIslemi', alan: 'col' } };
  if (typeof g.id !== 'string' || g.id === '') return { ret: { ileti: 'izIslemi', alan: 'id' } };
  return { govde: { islem: FAI_PAKETI_IZI, col: g.col, id: g.id, no: bastan(izNo(g), 80), t: k.zaman, kim: k.ad, rol: k.rol } };
}
// İki birimlik karakteri (emoji) ortadan bölmez: veritabanı yarım karakterli izi, onunla birlikte kaydı da geri çevirirdi.
const bastan = (m: string, n: number): string => m.slice(0, n).replace(/[\uD800-\uDBFF]$/, '');
const izMetni = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return `${String(v.length)} öğe`;
  if (typeof v === 'object') return '{…}';
  const m = String(v);
  return m.startsWith('data:') ? 'dosya' : m.length > 80 ? `${bastan(m, 77)}…` : m;
};
const IZ_ALAN_ADLARI: Readonly<Record<string, string>> = {
  durum: 'Durum', mrb: 'MRB kararı', mrbGerekce: 'Karar gerekçesi', ciddiyet: 'Ciddiyet', tanim: 'Tanım', sorumlu: 'Sorumlu', termin: 'Termin', adim: '8D adımı',
  kokNeden: 'Kök neden', aksiyon: 'Aksiyon', etkinlik: 'Etkinlik', sonuc: 'Sonuç', chars: 'Ölçümler', karar: 'Karar', bKr: 'Bulunan kritik', bMj: 'Bulunan majör',
  bMn: 'Bulunan minör', balonlar: 'Balonlar', onaylayan: 'Onaylayan', veri: 'Form verisi', liste: 'Kontrol maddeleri', nominal: 'Nominal', parcaNo: 'Parça no',
  rev: 'Revizyon', arsiv: 'Arşiv', sonKal: 'Son kalibrasyon', gecmis: 'Kalibrasyon geçmişi', pin: 'PIN', rol: 'Rol', aktif: 'Aktif',
};
// Aynı alan adı başka kayıtta başka anlamdadır: tedarikçinin kritikliği AQL değildir.
const KAYDIN_ALAN_ADLARI: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  settings: {
    firma: 'Firma adı', adres: 'Adres', yururluk: 'Yürürlük tarihi', seviye: 'Muayene seviyesi', kritik: 'Kritik AQL', major: 'Majör AQL', minor: 'Minör AQL',
    musteriAql: 'Müşteriye göre AQL', terimKapali: 'Terim açıklamaları gizli',
  },
  sup: { kritik: 'Kritiklik' },
};
// Kişinin yazmadığı alanlar: damga, kimlik ve sunucunun uygunsuzlukta saydığı kırmızı.
const IZSIZ_ALANLAR: ReadonlySet<string> = new Set(['guncelleme', '_id', 'kirmiziSayilan']);
const EN_COK_IZ_ALANI = 30;
export function izFarki(koleksiyon: string, once: G, sonra: G): { alan: string; eski: string; yeni: string }[] {
  return [...new Set([...Object.keys(once), ...Object.keys(sonra)])]
    .filter((k) => !IZSIZ_ALANLAR.has(k) && JSON.stringify(once[k] ?? null) !== JSON.stringify(sonra[k] ?? null)).slice(0, EN_COK_IZ_ALANI)
    .map((k) => ({ alan: KAYDIN_ALAN_ADLARI[koleksiyon]?.[k] ?? IZ_ALAN_ADLARI[k] ?? k, eski: k === 'pin' ? '***' : izMetni(once[k]), yeni: k === 'pin' ? '***' : izMetni(sonra[k]) }));
}
export const izNo = (g: G): string => String([g.no, g.kod, g.ad, g.parcaNo].find((x) => x !== undefined && x !== null && x !== '') ?? '');
// once null: yeni kayıt; sonra null: silinen. Farksız yazmada null: iz açılmaz.
export function izSatiri(koleksiyon: string, kimlik: string, once: G | null, sonra: G | null, k: IzKisisi): G | null {
  const satir = (islem: IzIslemi, no: string, degisen: ReturnType<typeof izFarki>): G => ({ islem, col: koleksiyon, id: kimlik, no, degisen, t: k.zaman, kim: k.ad, rol: k.rol });
  if (sonra === null) return satir('silme', izNo(once ?? {}), [{ alan: 'Kayıt', eski: izNo(once ?? {}) || kimlik, yeni: 'silindi' }]);
  if (once === null) return satir('oluşturma', izNo(sonra), []);
  const degisen = izFarki(koleksiyon, once, sonra);
  if (degisen.length === 0) return null;
  const onayliydi = onayliFormMu(koleksiyon, once), onayli = onayliFormMu(koleksiyon, sonra);
  const islem = onayli && !onayliydi ? 'onay' : onayliydi && !onayli ? 'onayı geri alma' : kapanmisKayitMi(koleksiyon, sonra) && !kapanmisKayitMi(koleksiyon, once) ? 'kapatma' : 'değişiklik';
  return satir(islem, izNo(sonra), degisen);
}

// Eski satırları tarayıcı yazdı; biçimi bozuk olan da listelenir.
export function izGovdesiniOku(g: G): { kisi: string; rol: string; islem: string; koleksiyon: string; kimlik: string; no: string; degisen: { alan: string; eski: string; yeni: string }[]; gerekce: string } {
  const m = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  return {
    kisi: m(g.kim), rol: m(g.rol), islem: m(g.islem), koleksiyon: m(g.col), kimlik: m(g.id), no: m(g.no), gerekce: m(g.gerekce),
    degisen: !Array.isArray(g.degisen) ? [] : g.degisen.flatMap((d: unknown) => {
      if (d === null || typeof d !== 'object') return [];
      const x = d as G;
      return [{ alan: m(x.alan), eski: m(x.eski), yeni: m(x.yeni) }];
    }),
  };
}

// 4590: GKK formundaki kart föyü; boş alan yazılmaz (uydurulmaz). Fiyat, tercih tedarikçi ve en az sipariş girmez (satın almanın işi).
export interface GkkKartGirdisi {
  kod: string | null; ad: string | null; tur: string | null; cinsi: string | null; birim: string | null;
  kalite: string | null; form: string | null; olcu: string | null; olculer: readonly { ad: string; deger: string }[]; durum: string | null; yuzey: string | null;
  islem: string | null; standartlar: readonly string[]; tolerans: string | null; sertifikalar: readonly string[]; mensei: string | null; gtip: string | null;
  ureticiUrunKodu: string | null; resimNo: string | null; revizyon: string | null; aciklamalar: readonly string[]; not: string | null;
}
export function gkkKartFoyu(g: GkkKartGirdisi): { ad: string; deger: string }[] {
  const liste = (l: readonly string[]) => (l.length === 0 ? null : l.join(', '));
  const olcu = g.olcu ?? (g.olculer.length === 0 ? null : g.olculer.map((o) => `${o.ad} ${o.deger}`).join(' · '));
  const alanlar: [string, string | null][] = [
    ['Kod', g.kod], ['Ad', g.ad], ['Tür', g.tur], ['Cinsi', g.cinsi], ['Stok birimi', g.birim], ['Kalite', g.kalite], ['Form', g.form], ['Ölçü', olcu],
    ['Durum', g.durum], ['Yüzey', g.yuzey], ['İşlem', g.islem], ['Standart', liste(g.standartlar)], ['Tolerans', g.tolerans],
    ['İstenen sertifika', liste(g.sertifikalar)], ['Menşe', g.mensei], ['GTİP', g.gtip], ['Üretici ürün kodu', g.ureticiUrunKodu],
    ['Resim no', g.resimNo], ['Revizyon', g.revizyon], ['Açıklama', liste(g.aciklamalar)], ['Not', g.not],
  ];
  return alanlar.flatMap(([ad, deger]) => (deger === null || deger.trim() === '' ? [] : [{ ad, deger: deger.trim() }]));
}
