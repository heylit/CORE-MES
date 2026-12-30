import { kayitNoktasi } from './db.ts';
import type { Db } from './db.ts';
import { UygulamaHatasi } from './hata.ts';

// Silinemeyen kaydın nerede kullanıldığını söyler (4632 a). Bağlı tablolar katalogdan bulunur: her modülün tablosu için ayrı
// sayaç yazılsaydı yeni bağlanan her tablo unutulurdu. Başka modülün tablosu yalnız sayılır, satır içeriği dönmez (4632 a).

export interface KullanimYeri {
  yer: string;
  sayi: number;
  // Sayım üst sınırda kesildi: gerçek sayı en az bu kadardır.
  enAz: boolean;
}

// Ret yolunda büyük tabloyu baştan sona saymamak için. İletide "1000+" görünür.
export const SAYIM_TAVANI = 1000;

// Kullanıcının tanıdığı ad; ham tablo adı yalnız haritada olmayan tabloda görünür.
const YER_ADLARI: Readonly<Record<string, string>> = {
  istasyon: 'İstasyonlar', makine: 'Makineler', istasyon_kisi: 'İstasyon kişi atamaları', makine_kisi: 'Makine kişi atamaları',
  kisi_is_merkezi: 'Kişi iş merkezi kısıtları', ekip: 'Ekipler', istasyonlar_operasyon_tipi: 'Operasyon tipleri (varsayılan istasyon)',
  uretim_emri: 'Üretim emirleri', uretim_kaydi: 'Üretim kayıtları', uretim_sayimi: 'Üretim sayımları', uretim_olayi: 'Üretim olayları',
  uretim_emirleri_is_emri: 'İş emirleri', uretim_emirleri_is_emri_adayi: 'İş emri adayları', uretim_emirleri_arsiv: 'Arşivlenmiş üretim emirleri',
  uretim_emirleri_katilim: 'Üretime katılım kayıtları', uretim_emirleri_makine_kullanimi: 'Makine kullanım kayıtları',
  uretim_emirleri_sira_disi_baslatma: 'Sıra dışı başlatmalar', uretim_emirleri_uretim_yeri_degisimi: 'Üretim yeri değişiklikleri',
  uretim_emirleri_hatali_kaydi: 'Hatalı üretim kayıtları', uretim_emirleri_elle_hareket: 'Elle üretim hareketleri',
  rota_adimi: 'Rota adımları', rota_aday_kaynagi: 'Rota aday kaynakları', rota_sablon_adimi: 'Rota şablonları', rota_gerceklesen_sure: 'Gerçekleşen rota süreleri',
  proses_on_rota_operasyonu: 'Ön rota operasyonları', proses_on_rota_makinesi: 'Ön rota makineleri', proses_nc_programi: 'NC programları',
  plan_yerlesimi: 'Plan yerleşimi', plan_yerlesim_parcasi: 'Plan yerleşimi', plan_senaryo_yerlesimi: 'Plan senaryoları',
  plan_senaryo_yerlesim_parcasi: 'Plan senaryoları', plan_senaryo_ek_mesai: 'Plan senaryosu ek mesaileri', plan_urun_aylik_adet: 'Elle yazılan aylık plan adedi',
  stok_konum: 'Stok konumları', stok_malzeme_istegi: 'Malzeme istekleri',
  vardiya_planli_durus: 'Planlı duruşlar', vardiya_fazla_mesai: 'Fazla mesailer', vardiya_matrisi: 'Vardiya matrisi',
  atolye_istasyon_yeri: 'Fabrika haritası', atolye_makine_yeri: 'Fabrika haritası', atolye_is_merkezi_yeri: 'Fabrika haritası',
  atolye_istasyon_alani: 'Fabrika haritası alanları',
  finans_istasyon_maliyet: 'İstasyon maliyetleri', finans_sabit_kiymet: 'Sabit kıymetler',
  arkon_kuyruk_sirasi: 'Terminal iş sırası', arkon_cihaz_bagi: 'Terminal cihaz bağları',
  cnc_kurulum_tezgah: 'CNC kurulum kayıtları', cnc_kurulum_model: 'CNC kurulum kayıtları', malzemeler_demirbas_teknik: 'Demirbaş teknik bilgileri',
  tezgah_makine_esleme: 'Tezgah eşlemeleri', tezgah_sayim_imleci: 'Tezgah sayım kayıtları', tezgah_sayim_yazimi: 'Tezgah sayım kayıtları',
  tezgah_oee_gecisi: 'Tezgah OEE kayıtları', ik_personel: 'Personel kartları', ik_pozisyon: 'Pozisyonlar',
  satin_alma_siparis_grubu: 'Satın alma sipariş grupları', satin_alma_tedarikci_degerlendirmesi: 'Tedarikçi değerlendirmeleri',
  satin_alma_teklif: 'Satın alma teklifleri', satin_alma_teklif_istegi: 'Teklif istekleri', satin_alma_talep_kalemi: 'Satın alma talep kalemleri',
  siparisler_teklif_satiri: 'Teklif satırları', siparisler_teklif_surumu: 'Teklif sürümleri', siparisler_teklif_plan_taslagi: 'Teklif plan taslakları',
  portal_siparis_bagi: 'Portal sipariş bağları',
  kisi_rolu: 'Rolü taşıyan kişiler', raci_hucresi: 'Sorumluluk matrisi', satin_alma_onay_limiti: 'Satın alma onay basamakları',
  bildirim_cagri_alicisi: 'Çağrı alıcıları', bildirim_tur_rolu: 'Bildirim alıcıları', bildirim_eposta_yukselt_rolu: 'E-posta yükseltme alıcıları',
  bildirim_kademe_ayari: 'Kademeli uyarı ayarları', ortak_dosyalar_yetki: 'Klasör yetkileri',
  projeler_gorev: 'Proje görevleri', projeler_gorev_sablon_kalemi: 'Proje şablonu görevleri', projeler_hazirlik_kademe_ayari: 'Hazırlık kademe ayarları',
  stok_bakiye: 'Stok bakiyeleri', stok_hareketi: 'Stok hareketleri', stok_parti: 'Partiler', stok_rezerve: 'Rezerveler', stok_rezerve_kaydi: 'Rezerve kayıtları',
  stok_mal_kabul_satiri: 'Mal kabul satırları', stok_malzeme_ayari: 'Stok ayarı', stok_sayim_farki: 'Sayım farkları', stok_sepet_satiri: 'Depo sepeti',
  stok_teslim: 'Depo teslimleri', stok_toplama_kalemi: 'Hazırlık listeleri', stok_uretim_etiketi: 'Üretim etiketleri', stok_artik_parca: 'Artık parçalar',
  stok_ayirma_istegi: 'Ayırma istekleri', stok_acilis_goruntusu: 'Açılış sayımı', stok_acilis_satiri: 'Açılış sayımı',
  stok_elle_payi: 'Bölünen işin malzeme payı', stok_artan_devri: 'Artan parça devirleri', stok_artan_istegi: 'Artan parça istekleri',
  stok_pay: 'Parçanın sahibi', stok_pay_devri: 'Parça sahibi değişiklikleri', stok_tutan_dilim: 'Tutulan parça kaydı', stok_fason_devri: 'Fasona bırakılan parçalar',
  uretim_emirleri_is_emri_bileseni: 'İş emri bileşenleri', uretim_emirleri_bilesen_ikamesi: 'Bileşen ikameleri', uretim_emirleri_dis_islem_emri: 'Dış işlem emirleri',
  rota_bileseni: 'Rota bileşenleri', rota_yan_urunu: 'Rota yan ürünleri', rota_adim_ciktisi: 'Rota adımı çıktıları', rota_adim_ekipmani: 'Rota ekipmanları',
  rota_is_emri_ekipmani: 'İş emri ekipmanları', rota_op_numarasi: 'Rota operasyonları', rota_patlamis_rota: 'Çok seviyeli rotalar', rota_patlatma: 'Çok seviyeli rotalar',
  rota_revizyonu: 'Rota revizyonları', rota_tanimi: 'Rotalar', recete_rota_adim_bagi: 'Reçete adımları', recete_rota_giren_statusu: 'Reçete bileşenleri',
  proses_on_rota: 'Ön rotalar', malzeme_alternatif_seti: 'Alternatif setleri', malzeme_alternatif_onayi: 'Alternatif onayları', takimhane_emir_takimi: 'Emir takımları', finans_malzeme_maliyet: 'Malzeme maliyeti',
  satin_alma_on_talep_yoksay: 'Yok sayılan ön talepler', satin_alma_plan_ihtiyaci: 'Satın alma ihtiyacı', satin_alma_katalog: 'Satın alma kataloğu', satin_alma_siparis_kart_kopyasi: 'Satın alma siparişleri',
  satin_alma_siparis_satiri: 'Satın alma siparişleri', satin_alma_teklif_satiri: 'Satın alma teklifleri', siparisler_rfq_kalemi: 'Müşteri teklif istekleri',
  siparisler_siparis_satiri: 'Satış siparişleri', smartes_devreye_alma_satiri: 'Devreye alma fişleri',
  uretim_emirleri_hazirlik_sablonu_satir: 'Hazırlık şablonu maddeleri', uretim_emirleri_hazirlik_sablonu_ozel: 'Özel hazırlık maddeleri', uretim_emirleri_hazirlik_durusu: 'Hazırlık duruşları', uretim_emirleri_pay_durusu: 'Bölünmüş işin duruşları',
};

export const yerAdi = (tablo: string): string => YER_ADLARI[tablo] ?? tablo.replaceAll('_', ' ');

interface BagliSutun { tablo: string; nitelikli: string; sutun: string; sayilir: boolean }

export interface KullanimSayimi {
  yerler: KullanimYeri[];
  // Sayılamayan engelleyici anahtar var (çok sütunlu ya da birincil anahtar dışına bağlı): liste eksik olabilir.
  eksik: boolean;
}

// Yalnız silmeyi engelleyen anahtarlar (NO ACTION, RESTRICT): CASCADE ve SET NULL silmeyi durdurmaz. Bölümlü tablonun
// bölümlerindeki kopya kısıtlar (conparentid) atlanır. Sayılan: tek sütunlu ve tablonun tek sütunlu birincil anahtarına bağlı olan.
// Ad ve sütun SQL içinde katalogdan kaçışlı üretilir (regclass metni, quote_ident); JS'te elle kaçış yoktur.
const BAGLI_SUTUNLAR = `
  SELECT c.relname AS tablo, k.conrelid::regclass::text AS nitelikli, quote_ident(a.attname) AS sutun,
    (cardinality(k.conkey) = 1 AND i.indexrelid IS NOT NULL) AS sayilir
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
  LEFT JOIN pg_index i ON i.indrelid = k.confrelid AND i.indisprimary AND i.indnatts = 1 AND i.indkey[0] = k.confkey[1]
  WHERE k.contype = 'f' AND k.confrelid = $1::regclass AND k.conparentid = 0 AND k.confdeltype IN ('a', 'r')
  ORDER BY c.relname, a.attname`;

// Ret yolunda büyük tabloyu taramak isteği uzatmasın; aşılırsa sayım atlanır, ret yalın iletiyle döner.
export const SAYIM_SURESI_MS = 2000;

async function sureliSay(db: Db, sutunlar: readonly { nitelikli: string; sutun: string }[], deger: number | string): Promise<{ sira: number; sayi: number }[]> {
  const parcalar = sutunlar.map((s, i) =>
    `SELECT ${String(i)} AS sira, count(*)::int AS sayi FROM (SELECT 1 FROM ${s.nitelikli} WHERE ${s.sutun} = $1 LIMIT ${String(SAYIM_TAVANI)}) t`);
  // SET LOCAL transaction sonuna kadar kalır: sayımdan sonra önceki değere dönülür. Hata olursa kayıt noktası onu da geri alır.
  const onceki = await db.tek<{ deger: string }>("SELECT current_setting('statement_timeout') AS deger");
  await db.sorgu("SELECT set_config('statement_timeout', $1, true)", [`${String(SAYIM_SURESI_MS)}ms`]);
  const sayilar = await db.sorgu<{ sira: number; sayi: number }>(parcalar.join(' UNION ALL '), [deger]);
  await db.sorgu("SELECT set_config('statement_timeout', $1, true)", [onceki?.deger ?? '0']);
  return sayilar;
}

export async function kullanimYerleriniSay(db: Db, tablo: string, id: number | string): Promise<KullanimSayimi> {
  const hepsi = await db.sorgu<BagliSutun>(BAGLI_SUTUNLAR, [tablo]);
  const sutunlar = hepsi.filter((s) => s.sayilir);
  const eksik = sutunlar.length < hepsi.length;
  if (sutunlar.length === 0) return { yerler: [], eksik };
  const sayilar = await sureliSay(db, sutunlar, id);
  const yerler = new Map<string, number>();
  for (const { sira, sayi } of sayilar) {
    const sutun = sutunlar[sira];
    if (sayi === 0 || sutun === undefined) continue;
    const yer = yerAdi(sutun.tablo);
    yerler.set(yer, (yerler.get(yer) ?? 0) + sayi);
  }
  return {
    yerler: [...yerler].map(([yer, sayi]) => ({ yer, sayi: Math.min(sayi, SAYIM_TAVANI), enAz: sayi >= SAYIM_TAVANI }))
      .sort((a, b) => b.sayi - a.sayi || a.yer.localeCompare(b.yer, 'tr')),
    eksik,
  };
}

export interface BagliTabloSayisi { tablo: string; sayi: number; enAz: boolean }

// Kaydın birincil anahtarı dışındaki tekil sütununa bağlı tablolarda da sayar ve tabloları adlandırmadan, birleştirmeden döner:
// çağıran hangi bağların sayıldığına kendisi karar verir. `ayrica`: bağı silmeyi durdurmayan (CASCADE, SET NULL) ama kaydı ya da bağı
// silmeyle kaybolmaması gereken tablolar. Süre aşımı ve okuma hatası fırlatılır; "kullanılmıyor" anlamına gelmez.
const SUTUNA_BAGLI = `
  SELECT c.relname AS tablo, k.conrelid::regclass::text AS nitelikli, quote_ident(a.attname) AS sutun
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
  JOIN pg_attribute h ON h.attrelid = k.confrelid AND h.attnum = k.confkey[1] AND h.attname = $2
  WHERE k.contype = 'f' AND k.confrelid = $1::regclass AND k.conparentid = 0 AND (k.confdeltype IN ('a', 'r') OR c.relname = ANY ($4::text[]))
    AND cardinality(k.conkey) = 1 AND c.relname <> ALL ($3::text[])
  ORDER BY c.relname, a.attname`;

export async function bagliTablolariSay(
  db: Db, { tablo, sutun, deger, haric, ayrica = [] }: { tablo: string; sutun: string; deger: number | string; haric: readonly string[]; ayrica?: readonly string[] },
): Promise<BagliTabloSayisi[]> {
  const sutunlar = await db.sorgu<{ tablo: string; nitelikli: string; sutun: string }>(SUTUNA_BAGLI, [tablo, sutun, [...haric], [...ayrica]]);
  if (sutunlar.length === 0) return [];
  const sayilar = await sureliSay(db, sutunlar, deger);
  const toplam = new Map<string, number>();
  for (const { sira, sayi } of sayilar) if (sayi > 0) toplam.set(sutunlar[sira]!.tablo, (toplam.get(sutunlar[sira]!.tablo) ?? 0) + sayi);
  return [...toplam].map(([ad, sayi]) => ({ tablo: ad, sayi: Math.min(sayi, SAYIM_TAVANI), enAz: sayi >= SAYIM_TAVANI }));
}

const BASKA_YER = 'başka yerlerde de olabilir';

// Sayım boş ya da yapılamadıysa veritabanının bildirdiği ilk engelleyen tablo söylenir.
export function kullanimIletisi(ileti: string, sayim: KullanimSayimi | null, ilkTablo: string | null): string {
  if (sayim !== null && sayim.yerler.length > 0) {
    const liste = sayim.yerler.map((y) => `${y.yer} ${String(y.sayi)}${y.enAz ? '+' : ''}`).join(', ');
    return `${ileti} Kullanıldığı yerler: ${liste}.${sayim.eksik ? ` Liste eksik, ${BASKA_YER}.` : ''}`;
  }
  return ilkTablo === null ? ileti : `${ileti} Kullanıldığı yer: ${yerAdi(ilkTablo)} (${BASKA_YER}).`;
}

export interface KorumaliSilme {
  tablo: string;
  id: number | string;
  sil: () => Promise<boolean>;
  // Ret iletisinin başı (modülün kendi metni); yerler arkasına eklenir.
  ileti: string;
}

// Silme kayıt noktasında koşar: yabancı anahtar reddinde transaction kullanılır kalır ve aynı transaction'da sayılır.
// Sayım hata verirse (süre aşımı) ret yalın iletiyle döner; sayım silme reddini bozmaz. Yalnız yazma transaction'ında çağrılır.
// Dönüş: silindi mi (kayıt yoksa false); çağıran "bulunamadı" iletisini kendisi verir.
export async function korumaliSil(db: Db, { tablo, id, sil, ileti }: KorumaliSilme): Promise<boolean> {
  const sonuc = await kayitNoktasi(db, sil);
  if (sonuc.tamam) return sonuc.deger;
  if (sonuc.hata.kod !== 'BAGIMLI_KAYIT' || sonuc.kisit === null) throw sonuc.hata;
  let sayim: KullanimSayimi | null = null;
  try {
    const r = await kayitNoktasi(db, () => kullanimYerleriniSay(db, tablo, id));
    if (r.tamam) sayim = r.deger;
  } catch {
    // Süre aşımı ya da başka hata: kayıt noktasına dönüldü, ret yalın kalır.
  }
  throw new UygulamaHatasi('BAGIMLI_KAYIT', kullanimIletisi(ileti, sayim, sonuc.kisit.tablo), {
    ayrinti: { kullanimYerleri: sayim?.yerler ?? [], eksik: sayim?.eksik ?? true }, neden: sonuc.hata,
  });
}
