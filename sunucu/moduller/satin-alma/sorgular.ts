import type { MasrafKopyasi, MasrafYazimi } from './bolunen-masraf-kurallar.ts';
import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { ZarfSonucu } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { AlimKalemi, SiparisOdemeYontemi as OdemeYontemi } from '#paylasilan/sozlesme/finans.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { AlternatifIzni, KabulSiniri, TalepDurumu, TeklifAlternatifi, TeklifAlternatifKarti,
  Ayarlar, AyarlarKaydetYazimi, Hareket, KatalogKaydetYazimi, KatalogKaydi, Onay, Talep, TalepYazimi, Teklif,
  TedarikciKaydetYazimi, SiparisGrubuLogosu,
} from '#paylasilan/sozlesme/satin-alma.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

const ISO = (s: string) => `to_json(${s}) #>> '{}'`;
// Kademeli fiyat (2975): teklif satırının fiyatı alınan miktarın basamağından okunur; basamaksız satırda taban fiyattır.
// Sipariş satırının miktarı alınan miktardır (en az miktar dahil), basamak ona göre seçilir.
const etkin = (f: string, miktar: string): string =>
  `satin_alma_etkin_birim_fiyat(${f}.talep_id, ${f}.teklif_id, ${f}.kalem_id, ${f}.birim_fiyat, ${miktar})`;
// Sipariş satırının tutarı: satır ve teklif iskontosu düşülmüş, satırda kuruşa yuvarlanmış; bütün toplamlar bunun toplamıdır
// (s: sipariş satırı, f: teklif satırı; teklifin takma adı q'dur).
const satirTutari = (s: string, f: string): string =>
  `round(${s}.miktar * ${etkin(f, `${s}.miktar`)} * (1 - COALESCE(${f}.iskonto_yuzdesi, 0) / 100) * (1 - q.iskonto_yuzdesi / 100), 2)`;
// Tedarikçiye ödenen masraf: siparişin, ödeme planının ve tedarikçi faturasının tutarı bununla hesaplanır. Başkasına ödenen (baska_masraf)
// yalnız alım maliyetine girer.
const TEKLIF_MASRAFI = '(CASE WHEN q.nakliye_dahil THEN 0 ELSE q.nakliye END + q.diger_masraf)';

// ---- Numaralar ayardaki kalıptan gelir (ayarlar numaraAl); kalıp değişince çakışan numara atlanır.
// 3437 a (dilim 3b-3): alternatifle verilen sipariş satırının kartı (boşsa istenen kart). Siparişten sonraki her okuma (stok, fiyat, Logo,
// kart kopyası, yolda, termin, emir tedariki) alınan kartı okur: sipariş emrin bileşenini alternatif karta geçirir (3b-3b), emir artık onu
// bekler. Siparişten önceki talep düzeyi okumalar istenen kartta kalır.
const ALTERNATIF_KARTI = (satir: string): string => `coalesce(${satir}.alternatif_malzeme_no, c.malzeme_no)`;

export async function talepNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_talep WHERE no = $1', [no])) !== null;
}
export async function kokluTalepNolari(db: Db, kokNo: string): Promise<string[]> {
  return (await db.sorgu<{ no: string }>("SELECT no FROM satin_alma_talep WHERE starts_with(no, $1 || '-')", [kokNo])).map((x) => x.no);
}
export async function siparisNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_siparis WHERE no = $1', [no])) !== null;
}
export async function rfqNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_talep WHERE rfq_no = $1', [no])) !== null;
}

// ---- Okuma: ana satırlar ve alt tablolar ayrı sorgularla, istemcinin bütününe burada değil serviste dizilir.
export interface TalepSatiri {
  id: string; no: string; baslik: string; birim: string | null; talepEdenKisiId: number; acanKisiId: number; oncelik: string;
  ihtiyacTarihi: string | null; notlar: string; durum: string; iptalNedeni: string;
  agirlikMaliyet: number | null; agirlikTermin: number | null; agirlikTedarikci: number | null; agirlikGaranti: number | null;
  teslimYontemi: 'firma_getirir' | 'biz_alacagiz' | null; uretimEmriId: number | null; surum: number; olusturma: string; guncelleme: string;
  birlesenTalepId: string | null; projeId: number | null; genelProje: boolean; idariTalepId: number | null; guncellenenTalepId: string | null; ayrildigiTalepId: string | null;
  rfqNo: string | null; kategori: string | null; logoBagli: boolean;
}
const TALEP = `id, no, baslik, birim, talep_eden_kisi_id AS "talepEdenKisiId", acan_kisi_id AS "acanKisiId", oncelik,
  ihtiyac_tarihi AS "ihtiyacTarihi", notlar, durum, iptal_nedeni AS "iptalNedeni", agirlik_maliyet AS "agirlikMaliyet",
  agirlik_termin AS "agirlikTermin", agirlik_tedarikci AS "agirlikTedarikci", agirlik_garanti AS "agirlikGaranti", teslim_yontemi AS "teslimYontemi", uretim_emri_id AS "uretimEmriId", surum,
  ${ISO('olusturma')} AS olusturma, ${ISO('guncelleme')} AS guncelleme, birlesen_talep_id AS "birlesenTalepId",
  proje_id AS "projeId", genel_proje AS "genelProje", idari_talep_id AS "idariTalepId", guncellenen_talep_id AS "guncellenenTalepId", ayrildigi_talep_id AS "ayrildigiTalepId", rfq_no AS "rfqNo", kategori, logo_kayit_no IS NOT NULL AS "logoBagli"`;

// kisiId verilirse yalnız o kişinin açtığı ya da adına açılan talepler.
export function talepSatirlariOku(db: Db, kisiId: number | null, id: string | null = null): Promise<TalepSatiri[]> {
  return db.sorgu<TalepSatiri>(
    `SELECT ${TALEP} FROM satin_alma_talep
      WHERE ($1::int IS NULL OR acan_kisi_id = $1 OR talep_eden_kisi_id = $1) AND ($2::uuid IS NULL OR id = $2)
      ORDER BY olusturma DESC, no DESC`,
    [kisiId, id],
  );
}
// 5449: Talepler listesinin bir sayfası, yeniden eskiye. `sonra` verilirse sıradaki o yerden eskileri; sayım bütün listenindir.
export async function talepSayfasiOku(
  db: Db, kisiId: number | null, sinir: number, sonra: { olusturma: string; no: string } | null,
): Promise<{ satirlar: TalepSatiri[]; toplam: number; devamVar: boolean }> {
  const KAPSAM = '($1::int IS NULL OR acan_kisi_id = $1 OR talep_eden_kisi_id = $1)';
  const satirlar = await db.sorgu<TalepSatiri>(
    `SELECT ${TALEP} FROM satin_alma_talep
      WHERE ${KAPSAM} AND ($2::timestamptz IS NULL OR (olusturma, no) < ($2::timestamptz, $3::text))
      ORDER BY olusturma DESC, no DESC LIMIT $4`,
    [kisiId, sonra?.olusturma ?? null, sonra?.no ?? null, sinir + 1],
  );
  const { n } = (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM satin_alma_talep WHERE ${KAPSAM}`, [kisiId]))!;
  return { satirlar: satirlar.slice(0, sinir), toplam: n, devamVar: satirlar.length > sinir };
}

// 4540 (6): talep kimliğinden sayı kimliği (Logo rozeti ve giden kutusu belgeyi sayıyla tutar).
export async function talepSayilari(db: Db, idler: readonly string[]): Promise<Map<string, number>> {
  if (idler.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: string; sayi: number }>('SELECT id, sayi_id AS sayi FROM satin_alma_talep WHERE id = ANY($1::uuid[])', [idler]))
    .map((r) => [r.id, r.sayi]));
}
// 4540 (6): Logo'ya bağlı taleplerin Logo kayıt numarası (gönderilen, elle bağlanan ya da Logo'dan alınan).
export async function talepLogoKayitNolari(db: Db, sayilar: readonly number[]): Promise<Map<number, string>> {
  if (sayilar.length === 0) return new Map();
  return new Map((await db.sorgu<{ sayi: number; kayitNo: string }>(
    'SELECT sayi_id AS sayi, logo_kayit_no AS "kayitNo" FROM satin_alma_talep WHERE sayi_id = ANY($1::int[]) AND logo_kayit_no IS NOT NULL', [sayilar]))
    .map((r) => [r.sayi, r.kayitNo]));
}

export function talepSatirlariIdlerle(db: Db, idler: readonly string[]): Promise<TalepSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<TalepSatiri>(`SELECT ${TALEP} FROM satin_alma_talep WHERE id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], id)`, [idler]);
}

// 2454: yılın bütçe kullanımına girebilecek talepler (kararlı, siparişi verilmiş; iptal değil). Yıl siparişin ya da kararın tarihinden;
// süzgeç geniştir, kesin yıl kuralda.
export async function butceTalepIdleri(db: Db, yil: number): Promise<string[]> {
  return (await db.sorgu<{ id: string }>(
    `SELECT t.id FROM satin_alma_talep t JOIN satin_alma_karar k ON k.talep_id = t.id
      WHERE t.durum = 'siparis_verildi' AND t.birlesen_talep_id IS NULL
        AND (extract(year FROM k.karar_tarihi) = $1
             OR EXISTS (SELECT 1 FROM satin_alma_siparis p WHERE p.talep_id = t.id AND extract(year FROM p.siparis_tarihi) = $1))
      ORDER BY t.yil, t.sira`, [yil])).map((r) => r.id);
}

// Sonradan verilen izinde (soru, ret) kim, ne zaman ve not yazılır; talepteki işarette (talep) yazılmaz (kısıt).
// 3593: alternatifin dayandığı kart ayrı sütundadır (set silinince boşalır); jsonb yalnız nitelikleri taşır, izin karşılaştırması da öyle.
const alternatifJsonu = ({ kartId: _k, ...a }: TeklifAlternatifi): string => JSON.stringify(a);
const sonradanIzin = (f: { alternatif?: TeklifAlternatifi | null; alternatifSonucu?: { izin: AlternatifIzni | null } | null }): boolean =>
  !!f.alternatif && (f.alternatifSonucu?.izin === 'soru' || f.alternatifSonucu?.izin === 'ret');
// 3437 a (dilim 3b-1): talep edenin şartlı alternatif izni. Teklif satırının o anki alternatifine bağlıdır: alternatif değiştiyse satır
// bulunmaz (0 satır). Talepteki işaretle verilmiş izin (talep) değişmez.
export async function alternatifIzniYaz(
  db: Db, talepId: string, teklifId: string, kalemId: string, alternatif: TeklifAlternatifi, izin: 'soru' | 'ret', kisiId: number, notu: string,
): Promise<number> {
  return (await db.sorgu(
    `UPDATE satin_alma_teklif_satiri SET alternatif_izin = $5, alternatif_izin_kisi_id = $6, alternatif_izin_zaman = now(), alternatif_izin_notu = $7
      WHERE talep_id = $1 AND teklif_id = $2 AND kalem_id = $3 AND alternatif = $4::jsonb AND alternatif_sonuc = 'sartli'
        AND alternatif_izin IS DISTINCT FROM 'talep' RETURNING kalem_id`,
    [talepId, teklifId, kalemId, alternatifJsonu(alternatif), izin, kisiId, notu === '' ? null : notu],
  )).length;
}

// 5124: onayı kaldırılan talebin gitmemiş fişi kuyruktan çıkar; karar yeniden onaylanınca yeniden girer.
export async function bekleyenTalepFisiniKaldir(db: Db, talepId: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_talep SET logo_gonderim_durumu = NULL, logo_hata = NULL WHERE id = $1 AND logo_gonderim_durumu IN ('bekliyor', 'hata') AND logo_kayit_no IS NULL", [talepId]);
}
export async function fisiLogodaTalepler(db: Db, idler: readonly string[]): Promise<Set<string>> {
  if (idler.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: string }>("SELECT id FROM satin_alma_talep WHERE id = ANY($1::uuid[]) AND (logo_kayit_no IS NOT NULL OR logo_gonderim_durumu = 'gonderildi')", [[...idler]])).map((x) => x.id));
}

export interface AltKayitlar {
  kalemler: (Talep['kalemler'][number] & { talepId: string })[];
  istekler: (Talep['teklifIstekleri'][number] & { talepId: string })[];
  teklifler: (Omit<Teklif, 'fiyatlar'> & { talepId: string })[];
  fiyatlar: {
    talepId: string; teklifId: string; kalemId: string; birimFiyat: string; iskontoYuzdesi: string | null; terminGun: number | null; enAzMiktar: string | null; vadeGun: number | null; teslimSekli: string | null;
    alternatif: TeklifAlternatifi | null; alternatifSonuc: ZarfSonucu | null; alternatifNedenler: string[] | null; alternatifIzin: AlternatifIzni | null;
    alternatifIzinKisiId: number | null; alternatifIzinZaman: string | null; alternatifIzinNotu: string | null; alternatifKartNo: number | null;
    alternatifSetiId: number | null; alternatifSiniri: Omit<TeklifAlternatifKarti, 'setId'> | null;
    talepDegisimi: 'fiyat' | 'termin' | null;
  }[];
  basamaklar: { talepId: string; teklifId: string; kalemId: string; esik: string; birimFiyat: string }[];
  kararlar: { talepId: string; mod: 'tek' | 'bolunmus'; teklifId: string | null; gerekce: string; kararVerenKisiId: number | null; kararTarihi: string; ogrenilenler: string; kurKilidi: string | null }[];
  bolunmeler: { talepId: string; kalemId: string; teklifId: string }[];
  oneriler: { talepId: string; kalemId: string; teklifId: string }[];
  sabitKurlar: { talepId: string; paraBirimi: string; kur: string; aylikFaizYuzdesi: string | null }[];
  siparisler: {
    id: number; grupId: string | null; grupNo: string | null; grupLogo: SiparisGrubuLogosu | null;
    talepId: string; teklifId: string; no: string | null; siparisNo: string; siparisTarihi: string | null; beklenenTeslim: string | null; vadeBaslangici: 'teslim' | 'siparis';
    logoDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoKayitNo: string | null; logoHata: string | null;
    logoIptalDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoIptalHata: string | null;
    logoGuncellemeDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoGuncellemeHata: string | null;
    logoKapatmaDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoKapatmaHata: string | null;
    logoBekletmeIstegi: 'beklet' | 'serbest' | null; logoBekletmeDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoBekletmeHata: string | null; logodanAlindi: boolean;
    teslimYeri: string; tedarikciAdresi: string; tedarikciNotu: string; icNot: string; degisiklikNo: number; kdvOrani: string | null; degerlendirmeBeklenir: boolean;
  }[];
  siparisSatirlari: {
    talepId: string; teklifId: string; id: number; kalemId: string; miktar: string; birim: string; parcaRevizyonu: string | null;
    beklenenTeslim: string | null; notlar: string; anaNo: number | null; alternatifNo: number | null;
  }[];
  onaylar: (Omit<Onay, 'kisiAdi' | 'vekaletenAdi'> & { talepId: string; vekaletId: number | null })[];
  hareketler: (Omit<Hareket, 'kisiAdi'> & { talepId: string })[];
  senaryolar: { talepId: string; id: string; ad: string; kisiId: number | null; olusturma: string }[];
  paylar: { talepId: string; senaryoId: string; kalemId: string; teklifId: string; miktar: string }[];
  dengeler: { talepId: string; senaryoId: string; kalemId: string; denge: string | null }[];
}

export async function altKayitlariOku(db: Db, idler: readonly string[]): Promise<AltKayitlar> {
  const p = [idler];
  const q = <T>(sql: string) => db.sorgu<T>(sql, p);
  return {
    kalemler: await q(`SELECT talep_id AS "talepId", id, katalog_id AS "katalogId", ad, ozellik, miktar, birim, kategori
      FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, sira`),
    // 4508: seçimli istekte kalemler satırlardan, kalem sırasıyla; eski istek null (bütün kalemler).
    istekler: await q(`SELECT i.talep_id AS "talepId", i.firma_id AS "firmaId", i.gonderim, i.son_tarih AS "sonTarih",
        CASE WHEN i.kalem_secimli THEN coalesce((SELECT array_agg(r.kalem_id ORDER BY k.sira) FROM satin_alma_teklif_istegi_kalemi r
          JOIN satin_alma_talep_kalemi k ON k.talep_id = r.talep_id AND k.id = r.kalem_id WHERE r.talep_id = i.talep_id AND r.firma_id = i.firma_id), '{}') END AS "kalemIdleri",
        (i.kalem_secimli AND i.gonderim IS NOT NULL AND EXISTS (SELECT 1 FROM satin_alma_teklif_istegi_kalemi r
          WHERE r.talep_id = i.talep_id AND r.firma_id = i.firma_id AND r.gonderim IS NULL)) AS "yenidenGonderilecek"
      FROM satin_alma_teklif_istegi i WHERE i.talep_id = ANY($1::uuid[]) ORDER BY i.talep_id, i.gonderim, i.firma_id`),
    teklifler: await q(`SELECT talep_id AS "talepId", id, firma_id AS "firmaId", tedarikci_adi AS "tedarikciAdi", teklif_tarihi AS "teklifTarihi",
      gecerlilik, para_birimi AS "paraBirimi", kur, iskonto_yuzdesi AS "iskontoYuzdesi", nakliye, diger_masraf AS "digerMasraf", baska_masraf AS "baskaMasraf",
      teslim_sekli AS "teslimSekli", nakliye_dahil AS "nakliyeDahil", termin_gun AS "terminGun", vade_gun AS "vadeGun",
      avans_yuzdesi AS "avansYuzdesi", odeme_yontemi AS "odemeYontemi", garanti_ay AS "garantiAy", teknik_uygun AS "teknikUygun", notlar, ilk_toplam AS "ilkToplam", revizyon,
      kaynak
      FROM satin_alma_teklif WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, sira, id`),
    // Satırlar silinip yeniden yazıldığı için sıra veritabanına bırakılmaz: kalemin sırası esastır.
    fiyatlar: await q(`SELECT s.talep_id AS "talepId", s.teklif_id AS "teklifId", s.kalem_id AS "kalemId", s.birim_fiyat AS "birimFiyat",
      s.iskonto_yuzdesi AS "iskontoYuzdesi", s.termin_gun AS "terminGun", s.en_az_miktar AS "enAzMiktar", s.vade_gun AS "vadeGun", s.teslim_sekli AS "teslimSekli",
      s.alternatif, s.alternatif_sonuc AS "alternatifSonuc", s.alternatif_nedenler AS "alternatifNedenler", s.alternatif_izin AS "alternatifIzin",
      s.alternatif_izin_kisi_id AS "alternatifIzinKisiId", ${ISO('s.alternatif_izin_zaman')} AS "alternatifIzinZaman", s.alternatif_izin_notu AS "alternatifIzinNotu",
      s.alternatif_kart_no AS "alternatifKartNo", s.alternatif_seti_id AS "alternatifSetiId", s.alternatif_siniri AS "alternatifSiniri", s.talep_degisimi AS "talepDegisimi"
      FROM satin_alma_teklif_satiri s JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      WHERE s.talep_id = ANY($1::uuid[]) ORDER BY s.talep_id, s.teklif_id, k.sira`),
    basamaklar: await q(`SELECT talep_id AS "talepId", teklif_id AS "teklifId", kalem_id AS "kalemId", esik, birim_fiyat AS "birimFiyat"
      FROM satin_alma_teklif_fiyat_basamagi WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, teklif_id, kalem_id, esik`),
    kararlar: await q(`SELECT talep_id AS "talepId", mod, teklif_id AS "teklifId", gerekce, karar_veren_kisi_id AS "kararVerenKisiId",
      karar_tarihi AS "kararTarihi", ogrenilenler, ${ISO('kur_kilidi')} AS "kurKilidi" FROM satin_alma_karar WHERE talep_id = ANY($1::uuid[])`),
    bolunmeler: await q(`SELECT b.talep_id AS "talepId", b.kalem_id AS "kalemId", b.teklif_id AS "teklifId"
      FROM satin_alma_karar_kalemi b JOIN satin_alma_talep_kalemi k ON k.talep_id = b.talep_id AND k.id = b.kalem_id
      WHERE b.talep_id = ANY($1::uuid[]) ORDER BY b.talep_id, k.sira`),
    oneriler: await q(`SELECT b.talep_id AS "talepId", b.kalem_id AS "kalemId", b.teklif_id AS "teklifId"
      FROM satin_alma_karar_onerisi b JOIN satin_alma_talep_kalemi k ON k.talep_id = b.talep_id AND k.id = b.kalem_id
      WHERE b.talep_id = ANY($1::uuid[]) ORDER BY b.talep_id, k.sira`),
    sabitKurlar: await q(`SELECT talep_id AS "talepId", para_birimi AS "paraBirimi", kur, aylik_faiz_yuzdesi AS "aylikFaizYuzdesi"
      FROM satin_alma_sabit_kur WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, para_birimi`),
    siparisler: await q(`SELECT id, grup_id AS "grupId", (SELECT g.no FROM satin_alma_siparis_grubu g WHERE g.id = grup_id) AS "grupNo",
      (SELECT jsonb_build_object('durum', g.logo_gonderim_durumu, 'kayitNo', g.logo_kayit_no, 'hata', g.logo_hata) FROM satin_alma_siparis_grubu g
        WHERE g.id = grup_id AND g.logo_gonderim_durumu IS NOT NULL) AS "grupLogo",
      talep_id AS "talepId", teklif_id AS "teklifId", no, siparis_no AS "siparisNo", siparis_tarihi AS "siparisTarihi",
      beklenen_teslim AS "beklenenTeslim", vade_baslangici AS "vadeBaslangici", logo_gonderim_durumu AS "logoDurumu", logo_kayit_no AS "logoKayitNo", logo_hata AS "logoHata",
      logo_iptal_durumu AS "logoIptalDurumu", logo_iptal_hata AS "logoIptalHata",
      logo_guncelleme_durumu AS "logoGuncellemeDurumu", logo_guncelleme_hata AS "logoGuncellemeHata",
      logo_kapatma_durumu AS "logoKapatmaDurumu", logo_kapatma_hata AS "logoKapatmaHata",
      logo_bekletme_istegi AS "logoBekletmeIstegi", logo_bekletme_durumu AS "logoBekletmeDurumu", logo_bekletme_hata AS "logoBekletmeHata", logodan_alindi AS "logodanAlindi",
      teslim_yeri AS "teslimYeri", tedarikci_adresi AS "tedarikciAdresi", tedarikci_notu AS "tedarikciNotu", ic_not AS "icNot", degisiklik_no AS "degisiklikNo", kdv_orani::text AS "kdvOrani",
      degerlendirme_beklenir AS "degerlendirmeBeklenir"
      FROM satin_alma_siparis WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, id`),
    siparisSatirlari: await q(`SELECT s.talep_id AS "talepId", s.teklif_id AS "teklifId", s.id, s.kalem_id AS "kalemId", s.miktar, s.birim,
        s.parca_revizyonu AS "parcaRevizyonu", s.beklenen_teslim::text AS "beklenenTeslim", s.notlar,
        c.malzeme_no AS "anaNo", s.alternatif_malzeme_no AS "alternatifNo"
      FROM satin_alma_siparis_satiri s JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE s.talep_id = ANY($1::uuid[]) ORDER BY s.talep_id, s.teklif_id, k.sira`),
    onaylar: await q(`SELECT talep_id AS "talepId", id, ${ISO('zaman')} AS zaman, kisi_id AS "kisiId", sonuc, dort_gozsuz AS "dortGozsuz", notlar, oneri,
        vekalet_id AS "vekaletId"
      FROM satin_alma_onay WHERE talep_id = ANY($1::uuid[]) ORDER BY zaman, id`),
    hareketler: await q(`SELECT talep_id AS "talepId", id, ${ISO('zaman')} AS zaman, kisi_id AS "kisiId", metin
      FROM satin_alma_hareket WHERE talep_id = ANY($1::uuid[]) ORDER BY zaman, id`),
    senaryolar: await q(`SELECT talep_id AS "talepId", id, ad, kisi_id AS "kisiId", ${ISO('olusturma')} AS olusturma
      FROM satin_alma_senaryo WHERE talep_id = ANY($1::uuid[]) ORDER BY olusturma, id`),
    paylar: await q(`SELECT talep_id AS "talepId", senaryo_id AS "senaryoId", kalem_id AS "kalemId", teklif_id AS "teklifId", miktar
      FROM satin_alma_senaryo_payi WHERE talep_id = ANY($1::uuid[])`),
    dengeler: await q(`SELECT talep_id AS "talepId", senaryo_id AS "senaryoId", kalem_id AS "kalemId", denge
      FROM satin_alma_senaryo_kalemi WHERE talep_id = ANY($1::uuid[])`),
  };
}

// ---- Yazma: ana satır sürümle; alt kayıtlar eşitlenir (çıkarılan silinir, kalan güncellenir ya da eklenir).
const anaDegerler = (t: TalepYazimi, talepEden: number) => [
  t.baslik, t.birim, talepEden, t.oncelik, t.ihtiyacTarihi, t.notlar, t.durum, t.iptalNedeni,
  t.agirliklar?.maliyet ?? null, t.agirliklar?.termin ?? null, t.agirliklar?.tedarikci ?? null, t.agirliklar?.garanti ?? null, t.uretimEmriId,
  t.projeId ?? null, t.kategori ?? null,
];

// 2614 1/2 a: idari talep bağı yalnız açılışta yazılır; güncelleme yolu onu değiştirmez.
export async function talepEkle(db: Db, t: TalepYazimi, no: string, talepEden: number, acan: number, genelProje: boolean, idariTalepId: number | null = null): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep (id, no, acan_kisi_id, baslik, birim, talep_eden_kisi_id, oncelik, ihtiyac_tarihi, notlar, durum,
       iptal_nedeni, agirlik_maliyet, agirlik_termin, agirlik_tedarikci, agirlik_garanti, uretim_emri_id, proje_id, kategori, idari_talep_id, genel_proje)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
    [t.id, no, acan, ...anaDegerler(t, talepEden), idariTalepId, genelProje],
  );
  await talepEdenGecmisineEkle(db, t.id, [acan, talepEden]);
}

// 2398 a: talebi açan ve talep eden olmuş herkes; dört göz bunların onayını reddeder. Yalnız ekleme.
async function talepEdenGecmisineEkle(db: Db, talepId: string, kisiler: readonly number[]): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_eden_gecmisi (talep_id, kisi_id) SELECT $1, k FROM unnest($2::int[]) AS k ON CONFLICT DO NOTHING`,
    [talepId, [...new Set(kisiler)]],
  );
}
export async function talepEdenGecmisi(db: Db, talepId: string): Promise<number[]> {
  return (await db.sorgu<{ kisiId: number }>('SELECT kisi_id AS "kisiId" FROM satin_alma_talep_eden_gecmisi WHERE talep_id = $1', [talepId])).map((r) => r.kisiId);
}

// Sürüm tutmazsa satır dönmez; çağıran çekirdeğin surumluGuncelle'si ile 404/409 ayırır.
// 2876: güncelleme talebi açılışta kök talebe bağlanır (açılışın parçası; aynı işlemde, sürüm değişmez).
export async function guncellenenTalepYaz(db: Db, id: string, kokId: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_talep SET guncellenen_talep_id = $2 WHERE id = $1', [id, kokId]);
}

// 2876: verilen taleplerin güncelleme grupları (kök ve köke bağlı talepler). Tek üyeli grup (güncellemesiz talep) dönmez.
export interface GuncellemeUyesi { kokId: string; id: string; no: string; durum: string; surum: number }
export function guncellemeGruplariOku(db: Db, idler: readonly string[]): Promise<GuncellemeUyesi[]> {
  return db.sorgu(
    `WITH kokler AS (SELECT DISTINCT coalesce(guncellenen_talep_id, id) AS kok FROM satin_alma_talep WHERE id = ANY($1::uuid[])),
          uyeler AS (SELECT k.kok, t.id, t.no, t.durum, t.surum, t.olusturma FROM kokler k JOIN satin_alma_talep t ON t.id = k.kok OR t.guncellenen_talep_id = k.kok)
     SELECT kok AS "kokId", id, no, durum, surum FROM uyeler
      WHERE kok IN (SELECT kok FROM uyeler GROUP BY kok HAVING count(*) > 1)
      ORDER BY kok, id <> kok, olusturma, no`,
    [idler],
  );
}

// Projesi değişmeyen talebin genel proje işareti hiçbir kayıtta değişmez: eski alımın yolu ve ayı yerinde kalır.
export async function talepGuncelle(db: Db, t: TalepYazimi, talepEden: number, surum: number, genelProje: boolean): Promise<{ id: string } | null> {
  const satir = await db.tek<{ id: string }>(
    `UPDATE satin_alma_talep SET baslik = $3, birim = $4, talep_eden_kisi_id = $5, oncelik = $6, ihtiyac_tarihi = $7, notlar = $8, durum = $9,
       iptal_nedeni = $10, agirlik_maliyet = $11, agirlik_termin = $12, agirlik_tedarikci = $13, agirlik_garanti = $14, uretim_emri_id = $15, proje_id = $16, kategori = $17,
       genel_proje = CASE WHEN proje_id IS DISTINCT FROM $16 THEN $18 ELSE genel_proje END,
       durum_zamani = CASE WHEN durum IS DISTINCT FROM $9 THEN now() ELSE durum_zamani END,
       iptal_oncesi_durum = CASE WHEN $9 <> 'iptal' THEN NULL WHEN durum <> 'iptal' THEN durum ELSE iptal_oncesi_durum END,
       surum = surum + 1, guncelleme = now()
     WHERE id = $1 AND surum = $2 RETURNING id`,
    [t.id, surum, ...anaDegerler(t, talepEden), genelProje],
  );
  if (satir !== null) await talepEdenGecmisineEkle(db, t.id, [talepEden]);
  return satir;
}

// 2614 1/2 a: idari talepten açılmış satın alma talepleri (idari talep başına en çok bir).
export function idariTalepSatinAlmalari(db: Db, idariIdler: readonly number[]): Promise<{ idariTalepId: number; talepId: string; no: string; durum: string }[]> {
  return db.sorgu(
    `SELECT idari_talep_id AS "idariTalepId", id AS "talepId", no, durum FROM satin_alma_talep WHERE idari_talep_id = ANY($1::int[])`,
    [idariIdler],
  );
}

// 2624 b: kalemin üretim emri. Birleşik talepte kaynaktan gelen kalem kaynağın emrine bağlı kalır (kaynak birleşmişken donmuştur);
// talebin emri yalnız kaynaksız kaleme uygulanır. Mal kabul, proje ve emir tutarı ve genel gider oranı bu tek ifadeyi kullanır (Veri 3).
// 3462 a: kalemin kendi emri (talepten farklıysa yazılır) önce gelir. Sorguda k kalem, t talep, kt kalemin kaynak talebi takma adıdır.
// Başka ekranda ve aramada yazılan talep durumu (GORUNEN_TALEP_DURUMLARI): içerik kaydı defterin son satırı olsa da kaldırma sürer.
export const GORUNEN_TALEP_DURUMU = `CASE WHEN t.durum = 'talep_onayda' AND (SELECT o.onay_kaldirma FROM satin_alma_talep_onayi o
  WHERE o.talep_id = t.id AND o.onay_kaldirma IS DISTINCT FROM 'duzenleme' ORDER BY o.id DESC LIMIT 1) = 'kaldirma' THEN 'onayi_kaldirildi' ELSE t.durum END`;
export const KALEM_EMRI = 'COALESCE(k.uretim_emri_id, kt.uretim_emri_id, t.uretim_emri_id)';
// 3462 a: kalemin termini; kalemin kendisi, birleşik talepte kaynağın tarihi, yoksa talebin. Takma adlar KALEM_EMRI ile aynı (kt gerekmez).
export const KALEM_TERMINI = 'coalesce(k.ihtiyac_tarihi, k.kaynak_ihtiyac_tarihi, t.ihtiyac_tarihi)';
// Sipariş satırının geçerli termini: satırın kendi tarihi, yoksa siparişin başlık tarihi. Satır başına okuyan her sorgu (plan, mal kabul, termin
// takibi, emir tedariki, karne) bu tek ifadeyi kullanır; "Siparişi değiştir" yalnız satırın tarihini yazar, başlığa dokunmaz. Takma adlar: s satır, p sipariş.
export const SIPARIS_SATIRI_TERMINI = 'coalesce(s.beklenen_teslim, p.beklenen_teslim)';
// 4829: siparişin bütün malı geldikten sonra iade edilenin yenisi beklenir; tedarikçi terminini tutmuştur, bekleme iade gününden sayılır.
// Hiç gelmemiş mal da bekleniyorsa termin değişmez.
const IADE_BEKLEME_GUNU = `(SELECT (max(e.yazilma) FILTER (WHERE e.iade))::date FROM satin_alma_teslim e WHERE e.siparis_satiri_id = s.id
          HAVING sum(e.miktar) FILTER (WHERE NOT e.iade) >= s.miktar)`;
// Kalan malın beklendiği gün: gecikme sayıları, takvim ve plan bunu okur. Söz verilen gün (karne, belge, sipariş formu) SIPARIS_SATIRI_TERMINI'dir.
export const SIPARIS_SATIRI_GELISI = `(CASE WHEN ${SIPARIS_SATIRI_TERMINI} IS NOT NULL THEN greatest(${SIPARIS_SATIRI_TERMINI}, ${IADE_BEKLEME_GUNU}) END)`;

// 2611 a, 2637 a, 2638: filtreye uyan siparişlerin bütün satırları (masraf payı siparişin bütün malına oranlanır). Satırın genel iskontolu
// mal tutarı, sipariş miktarı, net teslimi, kartı (kalemin katalog kartı), fason bağı (sipariş satırının ya da kalemin iş emri), emri
// (KALEM_EMRI, 2624) ve talebin projesi; masraf siparişin nakliyesi (hariçse) ve tedarikçiye ödenen masrafı, baskaMasraf başkasına ödenen. İptal talep gelmez; birleşmiş kaynağın
// siparişi yoktur (siparişler birleşik taleptedir).
export interface YolSatiri {
  satirId: number; kalemAdi: string; birim: string; talepId: string; teklifId: string; paraBirimi: string; mal: string; miktar: string; teslim: string;
  malzemeNo: number | null; fason: boolean; emirId: number | null; projeId: number | null; masraf: string; baskaMasraf: string;
  // Birleşik talepte kaynağın birimi ve kategorisi (V4 a).
  talepBirimi: string | null; talepKategorisi: string | null;
}
// siparisler: Finans'ın belgesine bağlı sipariş; talep iptal olsa da fatura gerçektir, durum süzülmez.
export interface YolFiltresi { projeIdler?: readonly number[]; emirIdler?: readonly number[]; siparisler?: readonly { talepId: string; teklifId: string }[] }
// Genel projeye yazılan alım projenin maliyeti değildir: genel giderde ve kategorisinin bütçe kaleminde kalır.
const PROJE_YOLU = 'CASE WHEN t.genel_proje THEN NULL ELSE t.proje_id END';
const YOL_KAYNAGI = `FROM satin_alma_talep t
       JOIN satin_alma_siparis_satiri s ON s.talep_id = t.id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id`;
export function siparisYolSatirlari(db: Db, f: YolFiltresi): Promise<YolSatiri[]> {
  return db.sorgu<YolSatiri>(
    `WITH secilen AS (
       SELECT DISTINCT s.talep_id, s.teklif_id ${YOL_KAYNAGI}
        WHERE (t.durum <> 'iptal' AND (${PROJE_YOLU} = ANY($1::int[]) OR ${KALEM_EMRI} = ANY($2::int[])))
           OR (s.talep_id, s.teklif_id) IN (SELECT * FROM unnest($3::uuid[], $4::uuid[])))
     SELECT s.id AS "satirId", k.ad AS "kalemAdi", k.birim, s.talep_id AS "talepId", s.teklif_id AS "teklifId", q.para_birimi::text AS "paraBirimi",
            ${satirTutari('s', 'f')}::text AS mal,
            s.miktar::text AS miktar,
            coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0)::text AS teslim,
            ${ALTERNATIF_KARTI('s')} AS "malzemeNo", (s.is_emri_id IS NOT NULL OR k.is_emri_id IS NOT NULL) AS fason,
            ${KALEM_EMRI} AS "emirId", ${PROJE_YOLU} AS "projeId",
            ${TEKLIF_MASRAFI}::text AS masraf, coalesce(q.baska_masraf, 0)::text AS "baskaMasraf",
            coalesce(kt.birim, t.birim) AS "talepBirimi", coalesce(kt.kategori, t.kategori) AS "talepKategorisi"
       ${YOL_KAYNAGI}
       JOIN secilen x ON x.talep_id = s.talep_id AND x.teklif_id = s.teklif_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
      ORDER BY s.talep_id, s.teklif_id, s.id`,
    [f.projeIdler ?? [], f.emirIdler ?? [], (f.siparisler ?? []).map((x) => x.talepId), (f.siparisler ?? []).map((x) => x.teklifId)],
  );
}

// 4947: onaylanmış, siparişi verilmemiş kararın satırları, sipariş verilseydi açılacak miktar ve tutarla. `varsay` talebi, onay kaydı henüz
// yazılmamışken de onaylı sayılır ('hepsi': onay bekleyenlerin tümü). Onay kur kilidinden sonra değilse geçersizdir (kararGecerliOnayliMi).
export interface OnayliTalepSatiri extends YolSatiri { kur: string | null; termin: string | null }
export const onayliTalepSatirlari = (db: Db, varsay: string | 'hepsi' | null, bugun: string): Promise<OnayliTalepSatiri[]> => db.sorgu<OnayliTalepSatiri>(
  `SELECT -row_number() OVER (ORDER BY t.id, q.id, k.id)::int AS "satirId", k.ad AS "kalemAdi", k.birim, t.id AS "talepId", q.id AS "teklifId", q.para_birimi::text AS "paraBirimi",
          (m.miktar * ${etkin('f', 'm.miktar')} * (1 - COALESCE(f.iskonto_yuzdesi, 0) / 100) * (1 - q.iskonto_yuzdesi / 100))::text AS mal,
          m.miktar::text AS miktar, '0' AS teslim, coalesce(f.alternatif_kart_no, c.malzeme_no) AS "malzemeNo", k.is_emri_id IS NOT NULL AS fason,
          ${KALEM_EMRI} AS "emirId", ${PROJE_YOLU} AS "projeId", ${TEKLIF_MASRAFI}::text AS masraf, coalesce(q.baska_masraf, 0)::text AS "baskaMasraf",
          coalesce(kt.birim, t.birim) AS "talepBirimi", coalesce(kt.kategori, t.kategori) AS "talepKategorisi",
          coalesce(sk.kur, q.kur)::text AS kur, to_char(coalesce($2::date + coalesce(f.termin_gun, q.termin_gun), ${KALEM_TERMINI}), 'YYYY-MM-DD') AS termin
     FROM satin_alma_talep t
     JOIN satin_alma_karar r ON r.talep_id = t.id
     JOIN satin_alma_teklif_satiri f ON f.talep_id = t.id
     JOIN satin_alma_teklif q ON q.talep_id = t.id AND q.id = f.teklif_id
     JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id AND k.id = f.kalem_id AND k.miktar IS NOT NULL
     LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
     LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
     LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = t.id AND sk.para_birimi = q.para_birimi
     CROSS JOIN LATERAL (SELECT greatest(k.miktar, f.en_az_miktar) AS miktar) m
     LEFT JOIN LATERAL (SELECT o.sonuc, o.zaman FROM satin_alma_onay o WHERE o.talep_id = t.id ORDER BY o.zaman DESC, o.id DESC LIMIT 1) son ON true
    WHERE t.durum = 'onayda' AND t.birlesen_talep_id IS NULL
      AND (CASE r.mod WHEN 'tek' THEN r.teklif_id = q.id
           ELSE EXISTS (SELECT 1 FROM satin_alma_karar_kalemi b WHERE b.talep_id = t.id AND b.kalem_id = k.id AND b.teklif_id = q.id) END)
      AND ($3 OR t.id = $1 OR (son.sonuc = 'onay' AND (r.kur_kilidi IS NULL OR son.zaman >= r.kur_kilidi)))
    ORDER BY t.id, q.id, k.id`, [varsay === 'hepsi' ? null : varsay, bugun, varsay === 'hepsi']);

// 4947: bütçeden alım onayının dayanağı (yalnız eklenir).
export const onayButcesiEkle = (db: Db, g: { talepId: string; kisiId: number; vekaletId: number | null; islem: string; yil: number; butceSurumNo: number; birimNo: number | null; kalem: string | null; durum: string; butce: string | null; kalan: string | null; artis: string | null; kursuz: number }) => db.sorgu(
  `INSERT INTO satin_alma_onay_butcesi (talep_id, kisi_id, vekalet_id, islem, yil, butce_surum_no, birim_no, kalem, durum, butce, kalan, artis, kursuz)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
  [g.talepId, g.kisiId, g.vekaletId, g.islem, g.yil, g.butceSurumNo, g.birimNo, g.kalem, g.durum, g.butce, g.kalan, g.artis, g.kursuz]);

// 4947: verilmiş siparişler ve satırlarının termini; kur siparişin sabit kuru, yoksa teklifin kendi gününün kurudur (T1).
export interface VerilmisSiparis {
  talepId: string; teklifId: string; no: string; firmaId: number | null; paraBirimi: string; kur: string | null; kapali: boolean;
  terminler: Record<string, string | null>; sonTeslimler: Record<string, string | null>;
}
export const verilmisSiparisler = (db: Db, talepId: string | null = null): Promise<VerilmisSiparis[]> => db.sorgu<VerilmisSiparis>(
  `SELECT p.talep_id AS "talepId", p.teklif_id AS "teklifId", coalesce(p.no, p.siparis_no) AS no, q.firma_id AS "firmaId", q.para_birimi::text AS "paraBirimi",
          coalesce(sk.kur, q.kur)::text AS kur, p.logo_kapatma_durumu IS NOT NULL AS kapali,
          json_object_agg(s.id, to_char(${SIPARIS_SATIRI_TERMINI}, 'YYYY-MM-DD')) AS terminler,
          json_object_agg(s.id, (SELECT to_char(max(x.zaman) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id AND x.miktar > 0)) AS "sonTeslimler"
     FROM satin_alma_siparis p
     JOIN satin_alma_talep t ON t.id = p.talep_id AND t.durum = 'siparis_verildi' AND t.birlesen_talep_id IS NULL
     JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
     JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
     LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = p.talep_id AND sk.para_birimi = q.para_birimi
    WHERE $1::uuid IS NULL OR p.talep_id = $1
    GROUP BY p.talep_id, p.teklif_id, p.no, p.siparis_no, q.firma_id, q.para_birimi, sk.kur, q.kur, p.logo_kapatma_durumu
    ORDER BY p.talep_id, p.teklif_id`, [talepId]);

// 2642 b: belgelerin eşlemeleri (kaldırılmışlar dahil; sürüm onlarla hesaplanır). Satırın siparişi okunur: belgenin güncel siparişiyle
// karşılaştırılır (Veri 1). Satır silinemez (RESTRICT), iç birleştirme.
export interface EslemeSatiri { id: number; belgeId: number; siparisSatiriId: number; tutar: string; kaldirilma: string | null; talepId: string; teklifId: string }
export function faturaEslemeleri(db: Db, belgeIdler: readonly number[]): Promise<EslemeSatiri[]> {
  return db.sorgu<EslemeSatiri>(
    `SELECT e.id, e.belge_id AS "belgeId", e.siparis_satiri_id AS "siparisSatiriId", e.tutar::text AS tutar, e.kaldirilma::text AS kaldirilma,
            s.talep_id AS "talepId", s.teklif_id AS "teklifId"
       FROM satin_alma_fatura_eslemesi e JOIN satin_alma_siparis_satiri s ON s.id = e.siparis_satiri_id
      WHERE e.belge_id = ANY($1::int[]) ORDER BY e.belge_id, e.id`, [belgeIdler]);
}
// Maliyet N2: satır başına başka belgelerin etkin eşlemeleri (mükerrer eşleme uyarısı). Para birimi Finans'tadır; toplamı servis
// aynı para birimindeki belgelerle yapar.
export function satirlarinBaskaEslemeleri(db: Db, belgeId: number, satirIdler: readonly number[]): Promise<{ siparisSatiriId: number; belgeId: number; tutar: string }[]> {
  return db.sorgu<{ siparisSatiriId: number; belgeId: number; tutar: string }>(
    `SELECT siparis_satiri_id AS "siparisSatiriId", belge_id AS "belgeId", tutar::text AS tutar FROM satin_alma_fatura_eslemesi
      WHERE siparis_satiri_id = ANY($2::int[]) AND belge_id <> $1 AND kaldirilma IS NULL`, [belgeId, satirIdler]);
}
export function faturaEslemesiEkle(db: Db, g: { belgeId: number; siparisSatiriId: number; tutar: string; kisiId: number }): Promise<unknown> {
  return db.sorgu('INSERT INTO satin_alma_fatura_eslemesi (belge_id, siparis_satiri_id, tutar, ekleyen_kisi_id) VALUES ($1, $2, $3, $4)',
    [g.belgeId, g.siparisSatiriId, g.tutar, g.kisiId]);
}
export function faturaEslemesiKaldir(db: Db, idler: readonly number[], kisiId: number): Promise<unknown> {
  return db.sorgu('UPDATE satin_alma_fatura_eslemesi SET kaldiran_kisi_id = $2, kaldirilma = now() WHERE id = ANY($1::int[]) AND kaldirilma IS NULL', [idler, kisiId]);
}

export function talepNolari(db: Db, idler: readonly string[]): Promise<{ id: string; no: string }[]> {
  return db.sorgu<{ id: string; no: string }>('SELECT id, no FROM satin_alma_talep WHERE id = ANY($1::uuid[])', [idler]);
}
// 3626: Logo giden kutusundaki talep belge numarası talebin sayı kimliğidir; Logo'ya gönderilen talep numarası buradan okunur.
export async function talepNoSayiKimligiyle(db: Db, sayiId: number): Promise<string | null> {
  return (await db.tek<{ no: string }>('SELECT no FROM satin_alma_talep WHERE sayi_id = $1', [sayiId]))?.no ?? null;
}
export function teslimYontemiYaz(db: Db, id: string, teslimYontemi: string | null, surum: number): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>(
    'UPDATE satin_alma_talep SET teslim_yontemi = $3, surum = surum + 1, guncelleme = now() WHERE id = $1 AND surum = $2 RETURNING id',
    [id, surum, teslimYontemi],
  );
}

// Talebin birimi (departman) ayarlardaki listeden seçilir; yazmadan önce denetlenir ki kullanıcı genel bir bağ hatası yerine açık ileti görsün.
export async function birimVarMi(db: Db, ad: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_birim WHERE ad = $1', [ad])) !== null;
}

// Stok mal kabulü: sipariş satırının üretim emri (KALEM_EMRI); emre bağlı olmayan satır haritada yoktur.
export async function siparisSatirlarininEmri(db: Db, idler: readonly number[]): Promise<{ id: number; uretimEmriId: number; emreRezerve: boolean }[]> {
  return db.sorgu<{ id: number; uretimEmriId: number; emreRezerve: boolean }>(
    `SELECT s.id, ${KALEM_EMRI} AS "uretimEmriId", k.emre_rezerve AS "emreRezerve" FROM satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE s.id = ANY($1::int[]) AND ${KALEM_EMRI} IS NOT NULL`,
    [idler],
  );
}

export async function talepVarMi(db: Db, id: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_talep WHERE id = $1', [id])) !== null;
}

export function talepSil(db: Db, id: string, surum: number): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>('DELETE FROM satin_alma_talep WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);
}

// 4508 D6: onaylı olmayan firmaya istek eklenince iz yazılır; yalnız izi boş satıra (ilk ekleyen ve ilk durum kalır).
export async function teklifIstegiSecimIziYaz(db: Db, talepId: string, izler: readonly { firmaId: number; durum: string }[], kisiId: number): Promise<void> {
  if (izler.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_teklif_istegi i SET secim_durumu = x.durum, secen_kisi_id = $4, secim_zamani = now()
       FROM unnest($2::int[], $3::text[]) AS x(firma_id, durum)
      WHERE i.talep_id = $1 AND i.firma_id = x.firma_id AND i.secim_durumu IS NULL`,
    [talepId, izler.map((x) => x.firmaId), izler.map((x) => x.durum), kisiId]);
}

// 4450: teklif e-postası kuyruğa alınınca firma "soruldu" olur. Talep satırı kilitlenir: talep kaydı aynı satırı sürümle kilitlediği için ikisi
// sıralı işler. Yalnız boş gönderim yazılır, ilk tarih kalır.
export async function teklifIstegiGonderildi(db: Db, talepId: string, firmaId: number, gun: string): Promise<void> {
  await db.sorgu('SELECT 1 FROM satin_alma_talep WHERE id = $1 FOR UPDATE', [talepId]);
  await db.sorgu('UPDATE satin_alma_teklif_istegi SET gonderim = $3 WHERE talep_id = $1 AND firma_id = $2 AND gonderim IS NULL', [talepId, firmaId, gun]);
  // 4508: giden kalemin kendi gönderimi; önceden gitmiş kalemin ilk günü kalır.
  await db.sorgu('UPDATE satin_alma_teklif_istegi_kalemi SET gonderim = $3 WHERE talep_id = $1 AND firma_id = $2 AND gonderim IS NULL', [talepId, firmaId, gun]);
}

export async function istekFirmalari(db: Db, talepId: string): Promise<number[]> {
  return (await db.sorgu<{ firma_id: number }>('SELECT firma_id FROM satin_alma_teklif_istegi WHERE talep_id = $1', [talepId])).map((x) => x.firma_id);
}

// 4508 (Risk 1): satırı kalmayan seçimli istek "hepsi"ne dönmez; o firmanın teklifi yoksa istek kalkar, teklifi varsa kalır.
export async function bosSecimliIstekleriSil(db: Db, talepId: string): Promise<void> {
  await db.sorgu(
    `DELETE FROM satin_alma_teklif_istegi i WHERE i.talep_id = $1 AND i.kalem_secimli
        AND NOT EXISTS (SELECT 1 FROM satin_alma_teklif_istegi_kalemi r WHERE r.talep_id = i.talep_id AND r.firma_id = i.firma_id)
        AND NOT EXISTS (SELECT 1 FROM satin_alma_teklif t WHERE t.talep_id = i.talep_id AND t.firma_id = i.firma_id)`, [talepId]);
}

// 4508: dizi gelen istek seçimlidir ve satırları tam o kalemlerdir; gelmeyen (null) istek seçimini korur. Eski (hepsi) istek seçimliye ilk
// dönüşünde bu kayıttan önce var olan kalemler istekle birlikte gitmiş sayılır: satırları isteğin gönderim günüyle yazılır. Yeni satırın
// gönderimi boştur (henüz gitmedi); kalan satırın gönderimi değişmez. Kalem silinince satırlar FK ile gider; boş seçimli istek sonra temizlenir.
async function istekKalemleriniYaz(db: Db, talepId: string, istekler: TalepYazimi['teklifIstekleri'], oncekiKalemler: readonly string[]): Promise<void> {
  for (const r of istekler) {
    if (r.kalemIdleri == null) continue;
    const once = await db.tek<{ secimli: boolean; gonderim: string | null }>(
      'SELECT kalem_secimli AS secimli, gonderim::text FROM satin_alma_teklif_istegi WHERE talep_id = $1 AND firma_id = $2 FOR UPDATE', [talepId, r.firmaId]);
    if (once === null) continue;
    if (!once.secimli) {
      await db.sorgu('UPDATE satin_alma_teklif_istegi SET kalem_secimli = true WHERE talep_id = $1 AND firma_id = $2', [talepId, r.firmaId]);
      await db.sorgu(
        `INSERT INTO satin_alma_teklif_istegi_kalemi (talep_id, firma_id, kalem_id, gonderim)
         SELECT $1, $2, k.id, $4::date FROM satin_alma_talep_kalemi k WHERE k.talep_id = $1 AND k.id = ANY($3::uuid[]) ON CONFLICT DO NOTHING`,
        [talepId, r.firmaId, [...oncekiKalemler], once.gonderim]);
    }
    await db.sorgu('DELETE FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND firma_id = $2 AND NOT (kalem_id = ANY($3::uuid[]))',
      [talepId, r.firmaId, r.kalemIdleri]);
    await db.sorgu(
      `INSERT INTO satin_alma_teklif_istegi_kalemi (talep_id, firma_id, kalem_id)
       SELECT $1, $2, k.id FROM satin_alma_talep_kalemi k WHERE k.talep_id = $1 AND k.id = ANY($3::uuid[]) ON CONFLICT DO NOTHING`,
      [talepId, r.firmaId, r.kalemIdleri]);
  }
  await bosSecimliIstekleriSil(db, talepId);
}

export async function altKayitlariYaz(db: Db, t: TalepYazimi, yeniSiparisNo: () => Promise<string>, yeniRfqNo: () => Promise<string>): Promise<void> {
  const id = t.id;
  // 4508 (Risk T2-1): eski istek seçimliye dönerken o ana dek gitmiş kalemler bu kayıttan önceki kalemlerdir.
  const oncekiKalemler = (await db.sorgu<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [id])).map((x) => x.id);
  const kalemIdleri = t.kalemler.map((k) => k.id);
  const teklifIdleri = t.teklifler.map((k) => k.id);
  // Karar kalktıysa önce o gider (bağlı sipariş, kur ve kalem kararı birlikte); karar varken teklif silmeyi tetikleyici reddeder.
  if (t.karar === null) await db.sorgu('DELETE FROM satin_alma_karar WHERE talep_id = $1', [id]);
  await db.sorgu('DELETE FROM satin_alma_senaryo WHERE talep_id = $1', [id]);
  await db.sorgu('DELETE FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND NOT (id = ANY($2::uuid[]))', [id, kalemIdleri]);
  // Sıra benzersizliği yeniden sıralamada çakışmasın: önce kullanılmayan aralığa (1000+) kaydırılır (en çok 200 kalem).
  await db.sorgu('UPDATE satin_alma_talep_kalemi SET sira = sira + 1000 WHERE talep_id = $1', [id]);
  // Tek sorguda yazılır (H-3). Aynı kimlik iki kez gelirse sonuncusu kalır, sırası kendi konumundandır (satır satır yazmayla aynı).
  const kalemler = [...new Map(t.kalemler.map((k, i) => [k.id, { ...k, sira: i + 1 }] as const)).values()];
  await db.sorgu(
    `INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, katalog_id, ad, ozellik, miktar, birim, kategori)
     SELECT $1, * FROM unnest($2::uuid[], $3::smallint[], $4::uuid[], $5::text[], $6::text[], $7::numeric[], $8::text[], $9::text[])
     ON CONFLICT (talep_id, id) DO UPDATE SET sira = EXCLUDED.sira, katalog_id = EXCLUDED.katalog_id, ad = EXCLUDED.ad,
       ozellik = EXCLUDED.ozellik, miktar = EXCLUDED.miktar, birim = EXCLUDED.birim, kategori = EXCLUDED.kategori`,
    [id, kalemler.map((k) => k.id), kalemler.map((k) => k.sira), kalemler.map((k) => k.katalogId), kalemler.map((k) => k.ad),
      kalemler.map((k) => k.ozellik), kalemler.map((k) => k.miktar), kalemler.map((k) => k.birim), kalemler.map((k) => k.kategori)],
  );
  // Dolu gönderim ne boşla ne yeni tarihle ezilir: e-posta yolu gönderimi sunucuda yazar, istemcinin eski kopyası onu geri almaz, ilk tarih kalır.
  // Upsert satırı kilitler ve son işlenmiş değeri okur; DELETE + INSERT eşzamanlı e-posta yazımını kaybederdi (Risk U1).
  const firmaIdleri = t.teklifIstekleri.map((r) => r.firmaId);
  await db.sorgu('DELETE FROM satin_alma_teklif_istegi WHERE talep_id = $1 AND NOT (firma_id = ANY($2::int[]))', [id, firmaIdleri]);
  await db.sorgu(
    `INSERT INTO satin_alma_teklif_istegi (talep_id, firma_id, gonderim, son_tarih) SELECT $1, * FROM unnest($2::int[], $3::date[], $4::date[])
     ON CONFLICT (talep_id, firma_id) DO UPDATE SET gonderim = coalesce(satin_alma_teklif_istegi.gonderim, EXCLUDED.gonderim), son_tarih = EXCLUDED.son_tarih`,
    [id, firmaIdleri, t.teklifIstekleri.map((r) => r.gonderim), t.teklifIstekleri.map((r) => r.sonTarih)]);
  await istekKalemleriniYaz(db, id, t.teklifIstekleri, oncekiKalemler);
  // 4414 (B1): teklif isteği yalnız buradan yazılır; RFQ numarası ilk istekte bir kez verilir, istek silinse de durum geri dönse de kalır.
  // Talep satırı bu işlemde sürüm denetimiyle kilitlidir: eşzamanlı ikinci ilk istek sürüm çatışmasıyla düşer, iki numara verilmez.
  if (t.teklifIstekleri.length > 0 && (await db.tek('SELECT 1 FROM satin_alma_talep WHERE id = $1 AND rfq_no IS NULL', [id])) !== null) {
    await db.sorgu('UPDATE satin_alma_talep SET rfq_no = $2 WHERE id = $1 AND rfq_no IS NULL', [id, await yeniRfqNo()]);
  }
  await db.sorgu('DELETE FROM satin_alma_teklif WHERE talep_id = $1 AND NOT (id = ANY($2::uuid[]))', [id, teklifIdleri]);
  for (const [sira, q] of t.teklifler.entries()) {
    // SAT-13: pazarlık izi sunucunundur; istemcinin ilk toplam ve revizyonu yok sayılır.
    const once = await db.tek<{ ilk: string | null; revizyon: number; toplam: string | null }>(
      'SELECT ilk_toplam AS ilk, revizyon, satin_alma_teklif_toplami(talep_id, id) AS toplam FROM satin_alma_teklif WHERE talep_id = $1 AND id = $2', [id, q.id]);
    await db.sorgu(
      `INSERT INTO satin_alma_teklif (talep_id, id, sira, firma_id, tedarikci_adi, teklif_tarihi, gecerlilik, para_birimi, kur, iskonto_yuzdesi,
         nakliye, diger_masraf, teslim_sekli, nakliye_dahil, termin_gun, vade_gun, avans_yuzdesi, garanti_ay, teknik_uygun, notlar, ilk_toplam, revizyon,
         odeme_yontemi, baska_masraf)
       VALUES ($1, $2, $22, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $23, $24)
       ON CONFLICT (talep_id, id) DO UPDATE SET sira = EXCLUDED.sira, firma_id = EXCLUDED.firma_id, tedarikci_adi = EXCLUDED.tedarikci_adi,
         teklif_tarihi = EXCLUDED.teklif_tarihi, gecerlilik = EXCLUDED.gecerlilik, para_birimi = EXCLUDED.para_birimi, kur = EXCLUDED.kur,
         iskonto_yuzdesi = EXCLUDED.iskonto_yuzdesi, nakliye = EXCLUDED.nakliye, diger_masraf = EXCLUDED.diger_masraf,
         teslim_sekli = EXCLUDED.teslim_sekli, nakliye_dahil = EXCLUDED.nakliye_dahil, termin_gun = EXCLUDED.termin_gun,
         vade_gun = EXCLUDED.vade_gun, avans_yuzdesi = EXCLUDED.avans_yuzdesi, garanti_ay = EXCLUDED.garanti_ay,
         teknik_uygun = EXCLUDED.teknik_uygun, notlar = EXCLUDED.notlar, ilk_toplam = EXCLUDED.ilk_toplam, revizyon = EXCLUDED.revizyon,
         odeme_yontemi = EXCLUDED.odeme_yontemi, baska_masraf = EXCLUDED.baska_masraf`,
      [id, q.id, q.firmaId, q.tedarikciAdi, q.teklifTarihi, q.gecerlilik, q.paraBirimi, q.kur, q.iskontoYuzdesi, q.nakliye, q.digerMasraf,
        q.teslimSekli, q.nakliyeDahil, q.terminGun, q.vadeGun, q.avansYuzdesi, q.garantiAy, q.teknikUygun, q.notlar, q.ilkToplam, q.revizyon, sira,
        q.odemeYontemi ?? null, q.baskaMasraf ?? null],
    );
    await db.sorgu('DELETE FROM satin_alma_teklif_satiri WHERE talep_id = $1 AND teklif_id = $2', [id, q.id]);
    await db.sorgu(
      `INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat, iskonto_yuzdesi, termin_gun, en_az_miktar,
         alternatif, alternatif_sonuc, alternatif_nedenler, alternatif_izin, alternatif_izin_kisi_id, alternatif_izin_zaman, alternatif_izin_notu, alternatif_kart_no,
         alternatif_seti_id, alternatif_siniri, talep_degisimi, vade_gun, teslim_sekli)
       SELECT $1, $2, u.k, u.f, u.i, u.t, u.e, u.a, u.s, CASE WHEN u.s IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.n)) END, u.z,
           u.ik, u.iz, u.inot, u.kn, u.si, u.sn, u.td, u.vg, u.ts
         FROM unnest($3::uuid[], $4::numeric[], $5::numeric[], $6::int[], $7::numeric[], $8::jsonb[], $9::text[], $10::jsonb[], $11::text[],
           $12::int[], $13::timestamptz[], $14::text[], $15::int[], $16::int[], $17::jsonb[], $18::text[], $19::int[], $20::text[])
           AS u(k, f, i, t, e, a, s, n, z, ik, iz, inot, kn, si, sn, td, vg, ts)`,
      [id, q.id, q.fiyatlar.map((f) => f.kalemId), q.fiyatlar.map((f) => f.birimFiyat), q.fiyatlar.map((f) => f.iskontoYuzdesi ?? null),
        q.fiyatlar.map((f) => f.terminGun ?? null), q.fiyatlar.map((f) => f.enAzMiktar ?? null),
        q.fiyatlar.map((f) => (f.alternatif ? alternatifJsonu(f.alternatif) : null)), q.fiyatlar.map((f) => (f.alternatif ? f.alternatifSonucu?.sonuc ?? null : null)),
        q.fiyatlar.map((f) => (f.alternatif && f.alternatifSonucu ? JSON.stringify(f.alternatifSonucu.nedenler) : null)),
        q.fiyatlar.map((f) => (f.alternatif ? f.alternatifSonucu?.izin ?? null : null)),
        ...(['izinKisiId', 'izinZaman', 'izinNotu'] as const).map((a) => q.fiyatlar.map((f) => (sonradanIzin(f) ? f.alternatifSonucu?.[a] ?? null : null))),
        q.fiyatlar.map((f) => (f.alternatif ? f.alternatifSonucu?.kartNo ?? null : null)),
        q.fiyatlar.map((f) => (f.alternatif && f.alternatifSonucu?.kart ? f.alternatifSonucu.kart.setId : null)),
        q.fiyatlar.map((f) => (f.alternatif && f.alternatifSonucu?.kart ? JSON.stringify((({ setId: _s, ...x }) => x)(f.alternatifSonucu.kart)) : null)),
        q.fiyatlar.map((f) => f.talepDegisimi ?? null), q.fiyatlar.map((f) => f.vadeGun ?? null), q.fiyatlar.map((f) => f.teslimSekli ?? null)]);
    // Basamaklar satırla birlikte silinir (yabancı anahtar, CASCADE) ve yeniden yazılır.
    const basamaklar = q.fiyatlar.flatMap((f) => (f.basamaklar ?? []).map((b) => ({ kalemId: f.kalemId, ...b })));
    if (basamaklar.length > 0) {
      await db.sorgu(
        `INSERT INTO satin_alma_teklif_fiyat_basamagi (talep_id, teklif_id, kalem_id, esik, birim_fiyat)
         SELECT $1, $2, * FROM unnest($3::uuid[], $4::numeric[], $5::numeric[])`,
        [id, q.id, basamaklar.map((b) => b.kalemId), basamaklar.map((b) => b.esik), basamaklar.map((b) => b.birimFiyat)]);
    }
    // İlk toplam bir kez yazılır; toplam 0,005'ten fazla değişirse revizyon artar (prototip kuralı).
    await db.sorgu(
      `UPDATE satin_alma_teklif SET
         ilk_toplam = COALESCE($3::numeric, satin_alma_teklif_toplami(talep_id, id)),
         revizyon = $4::int + CASE WHEN $5::numeric IS NOT NULL AND abs($5::numeric - satin_alma_teklif_toplami(talep_id, id)) > 0.005 THEN 1 ELSE 0 END
       WHERE talep_id = $1 AND id = $2`,
      [id, q.id, once?.ilk ?? null, once?.revizyon ?? 0, once?.toplam ?? null]);
  }
  const k = t.karar;
  if (k !== null) {
    await db.sorgu(
      `INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, gerekce, karar_veren_kisi_id, karar_tarihi, ogrenilenler, kur_kilidi)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (talep_id) DO UPDATE SET mod = EXCLUDED.mod, teklif_id = EXCLUDED.teklif_id, gerekce = EXCLUDED.gerekce,
         karar_veren_kisi_id = EXCLUDED.karar_veren_kisi_id, karar_tarihi = EXCLUDED.karar_tarihi, ogrenilenler = EXCLUDED.ogrenilenler,
         kur_kilidi = EXCLUDED.kur_kilidi`,
      [id, k.mod, k.teklifId, k.gerekce, k.kararVerenKisiId, k.kararTarihi, k.ogrenilenler, k.kurKilidi ?? null],
    );
    await db.sorgu('DELETE FROM satin_alma_karar_kalemi WHERE talep_id = $1', [id]);
    await db.sorgu('INSERT INTO satin_alma_karar_kalemi (talep_id, kalem_id, teklif_id) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[])',
      [id, k.bolunme.map((b) => b.kalemId), k.bolunme.map((b) => b.teklifId)]);
    await db.sorgu('DELETE FROM satin_alma_karar_onerisi WHERE talep_id = $1', [id]);
    // Kaydın sonunda duran kalem ve teklifler: aynı kayıtta silinenin önerisi yazılmaz, seçim ondan etkilenmez.
    await db.sorgu(
      `INSERT INTO satin_alma_karar_onerisi (talep_id, kalem_id, teklif_id)
       SELECT $1, x.kalem, x.teklif FROM unnest($2::uuid[], $3::uuid[]) AS x(kalem, teklif)
         JOIN satin_alma_talep_kalemi k ON k.talep_id = $1 AND k.id = x.kalem JOIN satin_alma_teklif t ON t.talep_id = $1 AND t.id = x.teklif
       ON CONFLICT DO NOTHING`, [id, (k.oneriler ?? []).map((b) => b.kalemId), (k.oneriler ?? []).map((b) => b.teklifId)]);
    await db.sorgu('DELETE FROM satin_alma_sabit_kur WHERE talep_id = $1', [id]);
    await db.sorgu('INSERT INTO satin_alma_sabit_kur (talep_id, para_birimi, kur, aylik_faiz_yuzdesi) SELECT $1, * FROM unnest($2::text[], $3::numeric[], $4::numeric[])',
      [id, k.sabitKurlar.map((s) => s.paraBirimi), k.sabitKurlar.map((s) => s.kur), k.sabitKurlar.map((s) => s.aylikFaizYuzdesi ?? null)]);
    await db.sorgu('DELETE FROM satin_alma_siparis WHERE talep_id = $1 AND NOT (teklif_id = ANY($2::uuid[]))', [id, k.siparisler.map((s) => s.teklifId)]);
    for (const s of k.siparisler) {
      // Numara yalnız yeni siparişe verilir ve değişmez; istemci numara yazamaz. Sayaç boşa harcanmasın diye önce var mı bakılır.
      const mevcut = await db.tek('SELECT 1 FROM satin_alma_siparis WHERE talep_id = $1 AND teklif_id = $2', [id, s.teklifId]);
      const no = mevcut ? null : await yeniSiparisNo();
      await db.sorgu(
        // 3574-1: başlık ayrıntısını bilmeyen ekran (gönderilmeyen alan) kaydedince saklanan değer korunur.
        `INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi, beklenen_teslim, vade_baslangici, teslim_yeri, tedarikci_notu, ic_not, tedarikci_adresi)
         VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8, ''), coalesce($9, ''), coalesce($10, ''), coalesce($11, ''))
         ON CONFLICT (talep_id, teklif_id) DO UPDATE SET siparis_no = EXCLUDED.siparis_no, siparis_tarihi = EXCLUDED.siparis_tarihi,
           beklenen_teslim = EXCLUDED.beklenen_teslim, vade_baslangici = EXCLUDED.vade_baslangici,
           teslim_yeri = coalesce($8, satin_alma_siparis.teslim_yeri), tedarikci_notu = coalesce($9, satin_alma_siparis.tedarikci_notu),
           ic_not = coalesce($10, satin_alma_siparis.ic_not), tedarikci_adresi = coalesce($11, satin_alma_siparis.tedarikci_adresi)`,
        [id, s.teklifId, no, s.siparisNo, s.siparisTarihi, s.beklenenTeslim, s.vadeBaslangici, s.teslimYeri ?? null, s.tedarikciNotu ?? null, s.icNot ?? null, s.tedarikciAdresi ?? null],
      );
      // Sipariş satırları: tek kararda teklifin fiyat verdiği kalemler, kalem bazlı kararda o teklife atananlar. Kimlik korunur
      // (stokun mal kabulü ve GKK buna bağlanır); kapsamdan çıkan satır silinir, miktarı boş kalem satır olmaz.
      const kapsam = k.mod === 'tek'
        ? (t.teklifler.find((x) => x.id === s.teklifId)?.fiyatlar ?? []).map((f) => f.kalemId)
        : k.bolunme.filter((b) => b.teklifId === s.teklifId).map((b) => b.kalemId);
      const kalemler = t.kalemler.filter((x) => kapsam.includes(x.id) && x.miktar !== null);
      // 1099 a: en az miktar kalem miktarından büyükse sipariş o miktarla verilir (ödenen ve teslim beklenen miktar).
      const enAz = new Map((t.teklifler.find((x) => x.id === s.teklifId)?.fiyatlar ?? []).map((f) => [f.kalemId, f.enAzMiktar ?? null]));
      // Logo'da numarası olan satır kaldırılınca numarası siparişte saklanır: Logo düzenlemesi silineni açık listeden alır.
      await db.sorgu(
        `WITH silinen AS (DELETE FROM satin_alma_siparis_satiri WHERE talep_id = $1 AND teklif_id = $2 AND NOT (kalem_id = ANY($3::uuid[]))
           RETURNING logo_satir_ref)
         UPDATE satin_alma_siparis SET logo_kaldirilan_satir_refleri = logo_kaldirilan_satir_refleri
           || ARRAY(SELECT logo_satir_ref FROM silinen WHERE logo_satir_ref IS NOT NULL)
         WHERE talep_id = $1 AND teklif_id = $2`,
        [id, s.teklifId, kalemler.map((x) => x.id)]);
      for (const x of kalemler) {
        await db.sorgu(
          // 3437 a (dilim 3b-2): siparişin kartı teklif satırındaki alternatifin kartıdır (boş = kalemin kartı).
          `INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, alternatif_malzeme_no)
           VALUES ($1, $2, $3, GREATEST($4::numeric, $6::numeric), $5,
             (SELECT alternatif_kart_no FROM satin_alma_teklif_satiri WHERE talep_id = $1 AND teklif_id = $2 AND kalem_id = $3))
           ON CONFLICT (talep_id, teklif_id, kalem_id) DO UPDATE SET miktar = EXCLUDED.miktar, birim = EXCLUDED.birim,
             alternatif_malzeme_no = EXCLUDED.alternatif_malzeme_no`,
          [id, s.teklifId, x.id, x.miktar, x.birim, enAz.get(x.id) ?? null],
        );
      }
    }
  }
  for (const s of t.senaryolar) {
    // Kişi ve zaman sunucunundur (B-010): servis yeni senaryoya oturumdaki kişiyi ve boş zaman verir, boş zaman sunucunun saatidir.
    await db.sorgu("INSERT INTO satin_alma_senaryo (talep_id, id, ad, kisi_id, olusturma) VALUES ($1, $2, $3, $4, COALESCE(NULLIF($5, '')::timestamptz, now()))",
      [id, s.id, s.ad, s.kisiId, s.olusturma]);
    await db.sorgu('INSERT INTO satin_alma_senaryo_payi (talep_id, senaryo_id, kalem_id, teklif_id, miktar) SELECT $1, $2, * FROM unnest($3::uuid[], $4::uuid[], $5::numeric[])',
      [id, s.id, s.paylar.map((p) => p.kalemId), s.paylar.map((p) => p.teklifId), s.paylar.map((p) => p.miktar)]);
    await db.sorgu('INSERT INTO satin_alma_senaryo_kalemi (talep_id, senaryo_id, kalem_id, denge) SELECT $1, $2, * FROM unnest($3::uuid[], $4::numeric[])',
      [id, s.id, s.dengeler.map((d) => d.kalemId), s.dengeler.map((d) => d.denge)]);
  }
}

// Yalnız ekleme: kişi ve zaman sunucunun; aynı kimlik yeniden gelirse yok sayılır.
export async function onayEkle(
  db: Db, talepId: string, o: Pick<Onay, 'id' | 'sonuc' | 'notlar' | 'oneri'>, kisiId: number, dortGozsuz: boolean, vekaletId: number | null = null,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_onay (id, talep_id, kisi_id, sonuc, dort_gozsuz, notlar, oneri, vekalet_id) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) ON CONFLICT (id) DO NOTHING`,
    [o.id, talepId, kisiId, o.sonuc, dortGozsuz, o.notlar, o.oneri ? JSON.stringify(o.oneri) : null, vekaletId],
  );
}
// Borç 36: kalem ve sipariş satırları birlikte değişir; satır kimliği korunur (mal kabul ve GKK ona bağlı). Talep sürümü önce artar,
// bu satır kilidi teslim yazımının kilidiyle (teslimHedefiKilitle) sıraya girer.
// Talep satırını işlem sonuna kadar kilitler (eşzamanlı kayıtla yarışan küçük komutlar için).
export async function talepKilitle(db: Db, id: string): Promise<boolean> {
  return (await db.tek<{ id: string }>('SELECT id FROM satin_alma_talep WHERE id = $1 FOR UPDATE', [id])) !== null;
}
export function talepSurumuArttir(db: Db, id: string, surum: number): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);
}
export async function talepSurumunuYurut(db: Db, id: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [id]);
}
export async function siparisKalemiYaz(db: Db, talepId: string, kalemId: string, miktar: string, birim: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_talep_kalemi SET miktar = $3, birim = $4 WHERE talep_id = $1 AND id = $2', [talepId, kalemId, miktar, birim]);
  await db.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = $3, birim = $4 WHERE talep_id = $1 AND kalem_id = $2', [talepId, kalemId, miktar, birim]);
}
// 4419 Madde 1 a (açıldığı taraf ana): Logo'dan alınan sipariş hiçbir kuyrukla Logo'ya yazılmaz; Logo kaydı olan siparişe bakan her Logo yazma
// işareti ve okuması bu koşulu taşır. Yalnız kayıt numarasız (gönderilmemiş) siparişe bakan yerde gerekmez: alınan siparişin kaydı hep vardır
// (kısıt satin_alma_siparis_logodan_alindi_logo ve satin_alma_siparis_logo_butun).
const LOGOYA_YAZILIR = (p: string): string => `NOT ${p}logodan_alindi`;
// ---- Logo (#205 karar 1). Sipariş verilince siparişler Logo kuyruğuna girer; kayıtsız tedarikçinin siparişi gönderilemez, hata olarak
// görünür. Bağlantıdan önce verilmiş sipariş kuyruğa girmez (durum boş kalır).
export async function siparisleriLogoyaIsaretle(db: Db, talepId: string, kayitsizIletisi: string): Promise<void> {
  await db.sorgu(
    `UPDATE satin_alma_siparis p SET logo_gonderim_durumu = CASE WHEN q.firma_id IS NULL THEN 'hata' ELSE 'bekliyor' END,
       logo_hata = CASE WHEN q.firma_id IS NULL THEN $2 END, logo_gonderim_zamani = CASE WHEN q.firma_id IS NULL THEN now() END
       FROM satin_alma_teklif q WHERE q.talep_id = p.talep_id AND q.id = p.teklif_id AND p.talep_id = $1 AND p.logo_gonderim_durumu IS NULL`,
    [talepId, kayitsizIletisi],
  );
}
// 4661 a: firmasız teklif kayıtlı firmaya bağlanır; teklifin fiyat, vade ve eki değişmez. Firması dolu teklif değişmez (null döner).
export function teklifFirmasiniBagla(db: Db, talepId: string, teklifId: string, firmaId: number, ad: string): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>(`UPDATE satin_alma_teklif SET firma_id = $3, tedarikci_adi = $4 WHERE talep_id = $1 AND id = $2 AND firma_id IS NULL RETURNING id`,
    [talepId, teklifId, firmaId, ad.slice(0, 160)]);
}
// 4661 a madde 8: kayıtsız tedarikçi yüzünden Logo'ya gönderilemeyen sipariş, firma bağlanınca kuyruğa bir kez girer (başka hata yeniden denenmez).
export async function kayitsizSiparisiLogoyaIsaretle(db: Db, talepId: string, teklifId: string, kayitsizIletisi: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'bekliyor', logo_hata = NULL, logo_gonderim_zamani = NULL
    WHERE talep_id = $1 AND teklif_id = $2 AND logo_kayit_no IS NULL AND logo_gonderim_durumu = 'hata' AND logo_hata = $3 AND logo_iptal_durumu IS NULL`,
  [talepId, teklifId, kayitsizIletisi]);
}
// S2 b: içeriği değişen, Logo'da kaydı olan ve iptali kuyrukta olmayan sipariş düzenleme kuyruğuna girer (hata da yeniden denenir).
export async function siparisGuncellemesiniIsaretle(db: Db, talepId: string, teklifIdler: readonly string[]): Promise<void> {
  if (teklifIdler.length === 0) return;
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_guncelleme_durumu = 'bekliyor', logo_guncelleme_hata = NULL
    WHERE talep_id = $1 AND teklif_id = ANY($2::uuid[]) AND logo_kayit_no IS NOT NULL AND logo_iptal_durumu IS NULL AND ${LOGOYA_YAZILIR('')}`, [talepId, teklifIdler]);
}
// Sırada ya da hatada kalan bekletme isteği düşer; Logo'ya gitmiş son durum (bekletildi / serbest) kalır.
const BEKLEYEN_BEKLETME_DUSER = `logo_bekletme_istegi = CASE WHEN logo_bekletme_durumu = 'gonderildi' THEN logo_bekletme_istegi END,
      logo_bekletme_durumu = CASE WHEN logo_bekletme_durumu = 'gonderildi' THEN 'gonderildi' END, logo_bekletme_hata = NULL`;
// Talep iptal edilince: Logo'da kaydı olan siparişin iptali kuyruğa girer (bekleyen düzenleme düşer), henüz gitmemiş sipariş kuyruktan çıkar.
export async function siparisIptaliniLogoyaIsaretle(db: Db, talepId: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_iptal_durumu = 'bekliyor', logo_iptal_hata = NULL, logo_guncelleme_durumu = NULL, logo_guncelleme_hata = NULL,
      logo_kapatma_durumu = CASE WHEN logo_kapatma_durumu = 'gonderildi' THEN 'gonderildi' END, logo_kapatma_hata = NULL, ${BEKLEYEN_BEKLETME_DUSER}
    WHERE talep_id = $1 AND logo_kayit_no IS NOT NULL AND logo_iptal_durumu IS NULL AND ${LOGOYA_YAZILIR('')}`, [talepId]);
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = NULL, logo_hata = NULL, logo_gonderim_zamani = NULL
    WHERE talep_id = $1 AND logo_kayit_no IS NULL`, [talepId]);
}
export interface LogoSiparisSatiri {
  id: number; no: string; tarih: string; firmaId: number; paraBirimi: string; kur: string | null; iskontoYuzdesi: string; termin: string | null;
  durum: 'bekliyor' | 'hata'; logoKayitNo: string | null; kaldirilanSatirRefleri: string[]; bekletmeIstegi: 'beklet' | 'serbest' | null;
  // 3315: siparişin projesi talebinin projesidir.
  projeId: number | null;
}
// Tarih sipariş tarihidir; girilmemişse Logo'ya gönderildiği gün (İstanbul). Kur siparişte sabitlenen, yoksa teklifin kuru; TRY'de boş.
// Gönderim kuyruğu ilk kaydı, düzenleme kuyruğu Logo'da kaydı olanın değişikliğini taşır (iptali kuyrukta olan düzenlenmez).
// Bekletme Logo'ya düzenleme gövdesiyle gider (Logo'da sipariş durumu yalnız düzenlemeyle yazılır): sırada düzenleme varken ya da
// Logo'da numarası olmayan satır varken gitmez, yoksa yeni satır iki kez eklenirdi. Kapatılan ve iptal edilen sipariş bekletilmez.
const KUYRUK_KOSULU = {
  // Gruptaki sipariş tek başına Logo'ya gitmez (CHECK satin_alma_siparis_grupta_logo); grubun tek fiş olarak gönderimi ayrı dilimdir.
  // 4658 D2 (Risk 3): düzenlemeye açılan eski siparişin Logo iptali gitmeden aynı talebin yeni siparişi gitmez (Logo'da çift sipariş olmaz).
  gonderim: `p.logo_gonderim_durumu IN ('bekliyor', 'hata') AND p.grup_id IS NULL AND NOT EXISTS (SELECT 1 FROM satin_alma_siparis_iptal_izi i
    WHERE i.talep_id = p.talep_id AND i.logo_iptal_durumu IN ('bekliyor', 'hata'))`,
  guncelleme: "p.logo_guncelleme_durumu IN ('bekliyor', 'hata') AND p.logo_iptal_durumu IS NULL",
  bekletme: `p.logo_bekletme_durumu IN ('bekliyor', 'hata') AND p.logo_iptal_durumu IS NULL AND p.logo_kapatma_durumu IS NULL AND p.logo_kayit_no IS NOT NULL
    AND p.logo_guncelleme_durumu IS DISTINCT FROM 'bekliyor' AND p.logo_guncelleme_durumu IS DISTINCT FROM 'hata'
    AND NOT EXISTS (SELECT 1 FROM satin_alma_siparis_satiri x WHERE x.talep_id = p.talep_id AND x.teklif_id = p.teklif_id AND x.logo_satir_ref IS NULL)`,
} as const;
export function logoyaGidecekSiparislerOku(db: Db, sinir: number, kuyruk: keyof typeof KUYRUK_KOSULU = 'gonderim'): Promise<LogoSiparisSatiri[]> {
  const kosul = KUYRUK_KOSULU[kuyruk];
  const durum = kuyruk === 'gonderim' ? 'p.logo_gonderim_durumu' : kuyruk === 'guncelleme' ? 'p.logo_guncelleme_durumu' : 'p.logo_bekletme_durumu';
  return db.sorgu<LogoSiparisSatiri>(
    `SELECT p.id, coalesce(p.no, '') AS no, coalesce(p.siparis_tarihi, (now() AT TIME ZONE 'Europe/Istanbul')::date)::text AS tarih,
        q.firma_id AS "firmaId", q.para_birimi AS "paraBirimi",
        CASE WHEN q.para_birimi = 'TRY' THEN NULL ELSE coalesce(sk.kur, q.kur)::text END AS kur, q.iskonto_yuzdesi::text AS "iskontoYuzdesi",
        p.beklenen_teslim::text AS termin, ${durum} AS durum, p.logo_kayit_no AS "logoKayitNo",
        p.logo_kaldirilan_satir_refleri AS "kaldirilanSatirRefleri", p.logo_bekletme_istegi AS "bekletmeIstegi", tl.proje_id AS "projeId"
       FROM satin_alma_siparis p
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN satin_alma_talep tl ON tl.id = p.talep_id
       LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = p.talep_id AND sk.para_birimi = q.para_birimi
      WHERE ${kosul} AND q.firma_id IS NOT NULL AND ${LOGOYA_YAZILIR('p.')}
      ORDER BY p.id LIMIT $1`,
    [sinir],
  );
}
export interface LogoSiparisKalemi {
  siparisId: number; satirId: number; malzemeNo: number | null; miktar: string; birim: string; birimFiyat: string; logoSatirRef: string | null;
}
export function logoSiparisKalemleriOku(db: Db, siparisIdler: readonly number[]): Promise<LogoSiparisKalemi[]> {
  return db.sorgu<LogoSiparisKalemi>(
    `SELECT p.id AS "siparisId", s.id AS "satirId", ${ALTERNATIF_KARTI('s')} AS "malzemeNo", s.miktar::text AS miktar, s.birim, round(${etkin('f', 's.miktar')} * (1 - COALESCE(f.iskonto_yuzdesi, 0) / 100), 4)::text AS "birimFiyat",
        s.logo_satir_ref AS "logoSatirRef"
       FROM satin_alma_siparis p
       JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
      WHERE p.id = ANY($1::int[]) ORDER BY p.id, k.sira`,
    [siparisIdler],
  );
}
// 4429: Logo kaydının firma ve dönemi (yardımcının o anki dönemi ya da aynanın); bilinmiyorsa null, sütun boş kalır.
export type LogoYeri = { firma: number; donem: number | null } | null;
const yerParametreleri = (yer: LogoYeri | undefined): [number | null, number | null] => [yer?.firma ?? null, yer?.donem ?? null];
// İlk yazımda boş kalan firma ve dönem tekrar gelen aynı sonuçla doldurulur; dolu damga değişmez.
const DAMGA = (onek: string, f: string, d: string) =>
  `logo_firma = coalesce(${onek}logo_firma, ${f}::int), logo_donem = CASE WHEN ${onek}logo_firma IS NULL THEN ${d}::int ELSE ${onek}logo_donem END`;

// Başarı tekrarlanabilir: aynı kayıt numarası yeniden yazılırsa değişmez. Sipariş bu arada iptal edildiyse Logo'daki kaydın iptali
// kuyruğa girer. Dönen satır yoksa sipariş yok ya da başka kayıt numarasıyla gönderilmiş.
export function siparisLogoBasarisiYaz(db: Db, id: number, kayitNo: string, yer?: LogoYeri): Promise<{ talepId: string; teklifId: string } | null> {
  return db.tek(
    `UPDATE satin_alma_siparis p SET logo_kayit_no = $2, logo_gonderim_durumu = 'gonderildi', logo_hata = NULL, ${DAMGA('p.', '$3', '$4')},
       logo_gonderim_zamani = CASE WHEN p.logo_kayit_no IS NULL THEN now() ELSE p.logo_gonderim_zamani END,
       logo_iptal_durumu = CASE WHEN t.durum = 'iptal' THEN coalesce(p.logo_iptal_durumu, 'bekliyor') ELSE p.logo_iptal_durumu END
       FROM satin_alma_talep t WHERE t.id = p.talep_id AND p.id = $1 AND (p.logo_kayit_no IS NULL OR p.logo_kayit_no = $2)
     RETURNING p.talep_id AS "talepId", p.teklif_id AS "teklifId"`,
    [id, kayitNo, ...yerParametreleri(yer)],
  );
}
export async function siparisSatiriLogoRefYaz(db: Db, sip: { talepId: string; teklifId: string }, satirId: number, ref: string): Promise<boolean> {
  return (await db.tek('UPDATE satin_alma_siparis_satiri SET logo_satir_ref = $4 WHERE id = $3 AND talep_id = $1 AND teklif_id = $2 RETURNING id',
    [sip.talepId, sip.teklifId, satirId, ref])) !== null;
}
// Hata yalnız kuyruktaki siparişe yazılır: bu arada iptalle kuyruktan çıkan ya da gönderilmiş sipariş değişmez.
export async function siparisLogoHatasiYaz(db: Db, id: number, hata: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'hata', logo_hata = $2, logo_gonderim_zamani = now()
    WHERE id = $1 AND logo_gonderim_durumu IN ('bekliyor', 'hata')`, [id, hata]);
}
// Düzenleme sonucu yalnız kuyruktaki siparişe yazılır; dönen satır yoksa sipariş kuyrukta değil (iptal edildi ya da yok).
export function siparisLogoGuncellemeSonucuYaz(db: Db, id: number, hata: string | null): Promise<{ talepId: string; teklifId: string } | null> {
  return db.tek(`UPDATE satin_alma_siparis SET logo_guncelleme_durumu = CASE WHEN $2::text IS NULL THEN 'gonderildi' ELSE 'hata' END,
      logo_guncelleme_hata = $2, logo_kaldirilan_satir_refleri = CASE WHEN $2::text IS NULL THEN '{}' ELSE logo_kaldirilan_satir_refleri END
    WHERE id = $1 AND logo_guncelleme_durumu IN ('bekliyor', 'hata') AND logo_iptal_durumu IS NULL
    RETURNING talep_id AS "talepId", teklif_id AS "teklifId"`, [id, hata]);
}
// "Kalanı kapat": yalnız Logo'da kaydı olan, iptali ve kapatması kuyrukta olmayan sipariş kapatma kuyruğuna girer.
export async function siparisiKapatmayaIsaretle(db: Db, talepId: string, teklifId: string): Promise<boolean> {
  return (await db.tek(`UPDATE satin_alma_siparis SET logo_kapatma_durumu = 'bekliyor', logo_kapatma_hata = NULL, ${BEKLEYEN_BEKLETME_DUSER}
    WHERE talep_id = $1 AND teklif_id = $2 AND logo_kayit_no IS NOT NULL AND logo_iptal_durumu IS NULL AND logo_kapatma_durumu IS NULL AND ${LOGOYA_YAZILIR('')} RETURNING id`,
    [talepId, teklifId])) !== null;
}
// 4431 D1: kayıt numarasıyla giden isteklerde bağın damgası da gelir (logo dönem koruması).
export interface LogoBagDamgasi { logoFirma: number | null; logoDonem: number | null; logoZamani: Date | null }
const BAG_DAMGASI = (onek: string, zaman: string) => `${onek}logo_firma AS "logoFirma", ${onek}logo_donem AS "logoDonem", ${zaman} AS "logoZamani"`;
export function logoyaKapatmaGidecekSiparislerOku(db: Db, sinir: number): Promise<({ id: number; no: string; logoKayitNo: string; satirRefleri: string[] } & LogoBagDamgasi)[]> {
  return db.sorgu(`SELECT p.id, coalesce(p.no, '') AS no, p.logo_kayit_no AS "logoKayitNo", ${BAG_DAMGASI('p.', 'p.logo_gonderim_zamani')},
      ARRAY(SELECT s.logo_satir_ref FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
        AND s.logo_satir_ref IS NOT NULL ORDER BY s.id) AS "satirRefleri"
    FROM satin_alma_siparis p WHERE p.logo_kapatma_durumu IN ('bekliyor', 'hata') AND p.logo_iptal_durumu IS NULL AND ${LOGOYA_YAZILIR('p.')} ORDER BY p.id LIMIT $1`, [sinir]);
}
// Sonuç yalnız kuyruktaki siparişe yazılır; bu arada iptal kuyruğuna giren siparişin sonucu yok sayılır (iptal gider).
export async function siparisLogoKapatmaSonucuYaz(db: Db, id: number, hata: string | null): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_kapatma_durumu = CASE WHEN $2::text IS NULL THEN 'gonderildi' ELSE 'hata' END, logo_kapatma_hata = $2
    WHERE id = $1 AND logo_kapatma_durumu IN ('bekliyor', 'hata') AND logo_iptal_durumu IS NULL`, [id, hata]);
}
// 2966-1 b: istek kuyruğa girer; aynı istek zaten Logo'ya gitmişse ya da sırada iş varsa satır dönmez (kural önce söyler, bu yarışı kapatır).
export async function siparisiBekletmeyeIsaretle(db: Db, talepId: string, teklifId: string, istek: 'beklet' | 'serbest'): Promise<boolean> {
  return (await db.tek(`UPDATE satin_alma_siparis SET logo_bekletme_istegi = $3, logo_bekletme_durumu = 'bekliyor', logo_bekletme_hata = NULL
    WHERE talep_id = $1 AND teklif_id = $2 AND logo_kayit_no IS NOT NULL AND logo_iptal_durumu IS NULL AND logo_kapatma_durumu IS NULL
      AND logo_bekletme_durumu IS DISTINCT FROM 'bekliyor' AND ${LOGOYA_YAZILIR('')}
      AND NOT (logo_bekletme_durumu IS NOT DISTINCT FROM 'gonderildi' AND logo_bekletme_istegi = $3)
      AND ($3 = 'beklet' OR logo_bekletme_istegi IS NOT NULL) RETURNING id`, [talepId, teklifId, istek])) !== null;
}
// Sonuç yalnız kuyruktaki ve gönderilen istekle aynı isteğe yazılır: bu arada iptal, kapatma ya da yeni istek geldiyse yok sayılır.
export async function siparisLogoBekletmeSonucuYaz(db: Db, id: number, istek: 'beklet' | 'serbest', hata: string | null): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_bekletme_durumu = CASE WHEN $3::text IS NULL THEN 'gonderildi' ELSE 'hata' END, logo_bekletme_hata = $3
    WHERE id = $1 AND logo_bekletme_istegi = $2 AND logo_bekletme_durumu IN ('bekliyor', 'hata') AND logo_iptal_durumu IS NULL AND logo_kapatma_durumu IS NULL`,
    [id, istek, hata]);
}
// 4658 D2: düzenlemeye açılan siparişin iptali izinden, eski sipariş kimliğiyle gider (kimlik yeniden verilmez; iki tablo çakışmaz).
export function logoyaIptalGidecekSiparislerOku(db: Db, sinir: number): Promise<({ id: number; no: string; logoKayitNo: string } & LogoBagDamgasi)[]> {
  return db.sorgu(`SELECT * FROM (
      SELECT id, coalesce(no, '') AS no, logo_kayit_no AS "logoKayitNo", ${BAG_DAMGASI('', 'logo_gonderim_zamani')} FROM satin_alma_siparis
       WHERE logo_iptal_durumu IN ('bekliyor', 'hata') AND ${LOGOYA_YAZILIR('')}
      UNION ALL
      SELECT eski_siparis_id, coalesce(no, ''), logo_kayit_no, ${BAG_DAMGASI('', 'logo_gonderim_zamani')} FROM satin_alma_siparis_iptal_izi
       WHERE logo_iptal_durumu IN ('bekliyor', 'hata')) x ORDER BY id LIMIT $1`, [sinir]);
}
export async function siparisLogoIptalSonucuYaz(db: Db, id: number, hata: string | null): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_iptal_durumu = CASE WHEN $2::text IS NULL THEN 'gonderildi' ELSE 'hata' END, logo_iptal_hata = $2
    WHERE id = $1 AND logo_iptal_durumu IN ('bekliyor', 'hata')`, [id, hata]);
  await db.sorgu(`UPDATE satin_alma_siparis_iptal_izi SET logo_iptal_durumu = CASE WHEN $2::text IS NULL THEN 'gonderildi' ELSE 'hata' END, logo_iptal_hata = $2
    WHERE eski_siparis_id = $1 AND logo_iptal_durumu IN ('bekliyor', 'hata')`, [id, hata]);
}

// ---- Logo talep fişi ve karşılama (#205 S3 b, kart #790). Talep onaylanınca (ya da onaysız siparişe geçince) talep fişi kuyruğa
// girer; iptal edilen talebin gitmemiş fişi kuyruktan çıkar. Bağlantıdan önce onaylanmış talep kuyruğa girmez.
export async function talebiLogoyaIsaretle(db: Db, talepId: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_talep SET logo_gonderim_durumu = 'bekliyor' WHERE id = $1 AND logo_gonderim_durumu IS NULL", [talepId]);
}
export async function talepIptaliniLogoyaIsaretle(db: Db, talepId: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_talep SET logo_gonderim_durumu = NULL, logo_hata = NULL WHERE id = $1 AND logo_kayit_no IS NULL', [talepId]);
}
export interface LogoTalepSatiri { id: number; no: string; tarih: string; ihtiyacTarihi: string | null; durum: 'bekliyor' | 'hata'; projeId: number | null }
// Tarih talebin açıldığı gündür (İstanbul).
export function logoyaGidecekTaleplerOku(db: Db, sinir: number): Promise<LogoTalepSatiri[]> {
  return db.sorgu<LogoTalepSatiri>(
    `SELECT sayi_id AS id, no, (olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, ihtiyac_tarihi::text AS "ihtiyacTarihi",
        logo_gonderim_durumu AS durum, proje_id AS "projeId"
       FROM satin_alma_talep WHERE logo_gonderim_durumu IN ('bekliyor', 'hata') ORDER BY sayi_id LIMIT $1`,
    [sinir],
  );
}
export interface LogoTalepKalemi { talepId: number; satirId: number; malzemeNo: number | null; miktar: string; birim: string }
export function logoTalepKalemleriOku(db: Db, talepIdler: readonly number[]): Promise<LogoTalepKalemi[]> {
  return db.sorgu<LogoTalepKalemi>(
    `SELECT t.sayi_id AS "talepId", k.sayi_id AS "satirId", c.malzeme_no AS "malzemeNo", k.miktar::text AS miktar, k.birim
       FROM satin_alma_talep t
       JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE t.sayi_id = ANY($1::int[]) AND k.miktar IS NOT NULL ORDER BY t.sayi_id, k.sira`,
    [talepIdler],
  );
}
// Başarı tekrarlanabilir: aynı kayıt numarası yeniden yazılırsa değişmez. Dönen satır yoksa talep yok ya da başka numarayla gönderilmiş.
export function talepLogoBasarisiYaz(db: Db, id: number, kayitNo: string, yer?: LogoYeri): Promise<{ talepId: string; durum: TalepDurumu } | null> {
  return db.tek(
    `UPDATE satin_alma_talep SET logo_kayit_no = $2, logo_gonderim_durumu = 'gonderildi', logo_hata = NULL, ${DAMGA('', '$3', '$4')}
      WHERE sayi_id = $1 AND (logo_kayit_no IS NULL OR logo_kayit_no = $2) RETURNING id AS "talepId", durum`,
    [id, kayitNo, ...yerParametreleri(yer)],
  );
}
export async function talepKalemiLogoRefYaz(db: Db, talepId: string, satirId: number, ref: string): Promise<boolean> {
  return (await db.tek('UPDATE satin_alma_talep_kalemi SET logo_satir_ref = $3 WHERE talep_id = $1 AND sayi_id = $2 RETURNING sayi_id',
    [talepId, satirId, ref])) !== null;
}
// 4268: Logo'dan alınan talep açılışta Logo kaydına bağlanır; "gönderildi" durumu onu Logo kuyruğuna hiç sokmaz (onayda yalnız boş durum
// "bekliyor" olur). Aynı Logo kaydına ikinci bağ tekil dizine (satin_alma_talep_logo_kayit_no_tek) takılır.
export async function talepLogodanBagYaz(db: Db, talepId: string, kayitNo: string, yer?: LogoYeri): Promise<boolean> {
  return (await db.tek(
    `UPDATE satin_alma_talep SET logo_kayit_no = $2, logo_gonderim_durumu = 'gonderildi', logo_hata = NULL, logo_firma = $3, logo_donem = $4
      WHERE id = $1 AND logo_kayit_no IS NULL AND logo_gonderim_durumu IS NULL RETURNING id`,
    [talepId, kayitNo, ...yerParametreleri(yer)],
  )) !== null;
}
export async function talepKalemiLogodanRefYaz(db: Db, talepId: string, kalemId: string, ref: string): Promise<boolean> {
  return (await db.tek('UPDATE satin_alma_talep_kalemi SET logo_satir_ref = $3 WHERE talep_id = $1 AND id = $2 RETURNING id',
    [talepId, kalemId, ref])) !== null;
}
// 4268: Logo kaydına bağlı CORE talebi (Logo'dan alınmış ya da CORE'dan gönderilmiş).
// 4429: talepte gönderim anı tutulmaz; dönemsiz eski bağın zamanı talebin oluşturulmasıdır (VARSAYIM: gönderim aynı dönemdedir).
export function logoKaydinaBagliTalepler(db: Db, kayitNolari: readonly string[]): Promise<{ kayitNo: string; talepId: string; sayiId: number; no: string; firma: number | null; donem: number | null; zaman: Date | null }[]> {
  return db.sorgu(
    `SELECT logo_kayit_no AS "kayitNo", id AS "talepId", sayi_id AS "sayiId", no, logo_firma AS firma, logo_donem AS donem, olusturma AS zaman
       FROM satin_alma_talep WHERE logo_kayit_no = ANY($1::text[])`,
    [[...kayitNolari]],
  );
}
// 4153: talep fişi gönderimi kapalıyken bekleyen talep Logo'ya hiç gitmeyecek diye işaretlenir; işaret anahtar açılınca kalkmaz.
export async function taleplerLogoyaGonderilmeyecek(db: Db, idler: readonly number[]): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_talep SET logo_gonderim_durumu = 'gonderilmeyecek', logo_hata = NULL
    WHERE sayi_id = ANY($1::int[]) AND logo_gonderim_durumu IN ('bekliyor', 'hata')`, [[...idler]]);
}
export async function talepLogoHatasiYaz(db: Db, id: number, hata: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_talep SET logo_gonderim_durumu = 'hata', logo_hata = $2 WHERE sayi_id = $1 AND logo_gonderim_durumu IN ('bekliyor', 'hata')",
    [id, hata]);
}
// Sipariş bağının damgası (gruptaysa grubun) ve talep bağının damgası (talepte gönderim anı tutulmaz: açılış anı).
export interface LogoKarsilamaSatiri extends LogoBagDamgasi {
  siparisSatirId: number; siparisKayitNo: string; talepSatirRef: string; siparisSatirRef: string; miktar: string; malzemeNo: number; birim: string; firmaId: number;
  talepLogoFirma: number | null; talepLogoDonem: number | null; talepLogoZamani: Date | null;
}
// Karşılama: Logo'da satır numarası olan sipariş satırı, Logo'da satır numarası olan talep kalemine bağlanır. İptali kuyrukta olan
// siparişin karşılaması gitmez (Logo iptalde karşılamayı kendisi geri alır). Hata kuyrukta kalır. 4217 D2b-2: gruptaki siparişin
// satırı grubun fişindedir (kayıt no grubun); grubun ayrılması (fiş iptali) sürerken gitmez.
export function logoyaGidecekKarsilamalarOku(db: Db, sinir: number): Promise<LogoKarsilamaSatiri[]> {
  return db.sorgu<LogoKarsilamaSatiri>(
    `SELECT s.id AS "siparisSatirId", coalesce(p.logo_kayit_no, g.logo_kayit_no) AS "siparisKayitNo", k.logo_satir_ref AS "talepSatirRef", s.logo_satir_ref AS "siparisSatirRef", s.miktar::text AS miktar,
        c.malzeme_no AS "malzemeNo", s.birim, q.firma_id AS "firmaId",
        CASE WHEN p.logo_kayit_no IS NULL THEN g.logo_firma ELSE p.logo_firma END AS "logoFirma",
        CASE WHEN p.logo_kayit_no IS NULL THEN g.logo_donem ELSE p.logo_donem END AS "logoDonem",
        CASE WHEN p.logo_kayit_no IS NULL THEN g.logo_gonderim_zamani ELSE p.logo_gonderim_zamani END AS "logoZamani",
        t.logo_firma AS "talepLogoFirma", t.logo_donem AS "talepLogoDonem", t.olusturma AS "talepLogoZamani"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       LEFT JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE s.logo_karsilama_durumu IS DISTINCT FROM 'gonderildi' AND s.logo_satir_ref IS NOT NULL AND k.logo_satir_ref IS NOT NULL
        AND coalesce(p.logo_kayit_no, g.logo_kayit_no) IS NOT NULL AND p.logo_iptal_durumu IS NULL AND (g.id IS NULL OR g.logo_iptal_durumu IS NULL)
        AND ${LOGOYA_YAZILIR('p.')} AND c.malzeme_no IS NOT NULL AND q.firma_id IS NOT NULL
      ORDER BY s.id LIMIT $1`,
    [sinir],
  );
}
// Başarı tekrarlanabilir (aynı numara); dönen satır yoksa satır yok ya da başka numarayla karşılanmış. Hata yalnız gitmemişe yazılır.
export async function karsilamaLogoBasarisiYaz(db: Db, siparisSatirId: number, ref: string): Promise<boolean> {
  return (await db.tek(
    `UPDATE satin_alma_siparis_satiri SET logo_karsilama_ref = $2, logo_karsilama_durumu = 'gonderildi', logo_karsilama_hata = NULL
      WHERE id = $1 AND (logo_karsilama_ref IS NULL OR logo_karsilama_ref = $2) RETURNING id`,
    [siparisSatirId, ref])) !== null;
}
export async function karsilamaLogoHatasiYaz(db: Db, siparisSatirId: number, hata: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_satiri SET logo_karsilama_durumu = 'hata', logo_karsilama_hata = $2
    WHERE id = $1 AND logo_karsilama_durumu IS DISTINCT FROM 'gonderildi'`, [siparisSatirId, hata]);
}

// 4507 (madde 6): talebin işleme alınması. Yalnız ilk yazılan kalır (iki satın almacı aynı anda açsa da); sürüm ve güncelleme değişmez.
export interface TalepIncelemeSatiri { talepId: string; durumZamani: Date; incelemeZamani: Date | null; inceleyenKisiId: number | null }
export function talepIncelemeleriOku(db: Db, talepIdleri: readonly string[]): Promise<TalepIncelemeSatiri[]> {
  return db.sorgu<TalepIncelemeSatiri>(
    `SELECT id AS "talepId", durum_zamani AS "durumZamani", inceleme_zamani AS "incelemeZamani", inceleyen_kisi_id AS "inceleyenKisiId"
       FROM satin_alma_talep WHERE id = ANY($1::uuid[])`, [talepIdleri]);
}
export async function talepIncele(db: Db, talepId: string, kisiId: number): Promise<boolean> {
  return (await db.sorgu('UPDATE satin_alma_talep SET inceleme_zamani = now(), inceleyen_kisi_id = $2 WHERE id = $1 AND inceleme_zamani IS NULL RETURNING id',
    [talepId, kisiId])).length === 1;
}

export async function hareketEkle(db: Db, talepId: string, id: string, metin: string, kisiId: number | null): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_hareket (id, talep_id, kisi_id, metin) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
    [id, talepId, kisiId, metin]);
}

// ---- Tedarikçi
export interface TedarikciSatiri { firmaId: number; durum: 'onayli' | 'deneme' | 'askida'; puan: number | null; notlar: string; surum: number; olusturma: string }
// firmaId null ise bütün tedarikçiler; verilirse yalnız o firma.
export function tedarikcileriOku(db: Db, firmaId: number | null = null): Promise<TedarikciSatiri[]> {
  return db.sorgu<TedarikciSatiri>(`SELECT firma_id AS "firmaId", durum, puan, notlar, surum, ${ISO('olusturma')} AS olusturma FROM satin_alma_tedarikci
    WHERE ($1::int IS NULL OR firma_id = $1) ORDER BY firma_id`, [firmaId]);
}
export function tedarikciKategorileriOku(db: Db, firmaId: number | null = null): Promise<{ firmaId: number; kategori: string }[]> {
  return db.sorgu('SELECT firma_id AS "firmaId", kategori FROM satin_alma_tedarikci_kategorisi WHERE ($1::int IS NULL OR firma_id = $1) ORDER BY firma_id, sira, kategori', [firmaId]);
}
export function degerlendirmeleriOku(db: Db, firmaId: number | null = null): Promise<{ firmaId: number; id: string; tarih: string; puan: number; metin: string; degerlendiren: string; kisiId: number | null }[]> {
  return db.sorgu(`SELECT firma_id AS "firmaId", id, tarih, puan, metin, degerlendiren, kisi_id AS "kisiId"
    FROM satin_alma_tedarikci_degerlendirmesi WHERE ($1::int IS NULL OR firma_id = $1) ORDER BY firma_id, tarih, olusturma`, [firmaId]);
}
export function tedarikciEkle(db: Db, t: TedarikciKaydetYazimi): Promise<{ firmaId: number } | null> {
  // 236 a: durum sütunu yazılmaz (onay durumu Kalite Merkezi'nindir); yeni satır sütunun varsayılanını alır.
  return db.tek(`INSERT INTO satin_alma_tedarikci (firma_id, puan, notlar) VALUES ($1, $2, $3) ON CONFLICT (firma_id) DO NOTHING RETURNING firma_id AS "firmaId"`,
    [t.firmaId, t.puan, t.notlar]);
}
export function tedarikciGuncelle(db: Db, t: TedarikciKaydetYazimi, surum: number): Promise<{ firmaId: number } | null> {
  return db.tek(`UPDATE satin_alma_tedarikci SET puan = $2, notlar = $3, surum = surum + 1, guncelleme = now()
    WHERE firma_id = $1 AND surum = $4 RETURNING firma_id AS "firmaId"`, [t.firmaId, t.puan, t.notlar, surum]);
}
export async function tedarikciVarMi(db: Db, firmaId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_tedarikci WHERE firma_id = $1', [firmaId])) !== null;
}
export async function tedarikciAltlariniYaz(db: Db, t: TedarikciKaydetYazimi, kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_tedarikci_kategorisi WHERE firma_id = $1', [t.firmaId]);
  // Girildiği sıra korunur (prototip kategorileri bu sırayla gösterir).
  for (const [i, k] of [...new Set(t.kategoriler)].entries()) await db.sorgu('INSERT INTO satin_alma_tedarikci_kategorisi (firma_id, kategori, sira) VALUES ($1, $2, $3)', [t.firmaId, k, i]);
  for (const d of t.degerlendirmeler) {
    await db.sorgu(`INSERT INTO satin_alma_tedarikci_degerlendirmesi (id, firma_id, tarih, puan, metin, degerlendiren, kisi_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`, [d.id, t.firmaId, d.tarih, d.puan, d.metin, d.degerlendiren, kisiId]);
  }
}
export function tedarikciSil(db: Db, firmaId: number): Promise<{ firmaId: number } | null> {
  return db.tek('DELETE FROM satin_alma_tedarikci WHERE firma_id = $1 RETURNING firma_id AS "firmaId"', [firmaId]);
}

// ---- Katalog
export function katalogOku(db: Db, id: string | null = null): Promise<Omit<KatalogKaydi, 'takmaAdlari' | 'kod' | 'ad' | 'birim'>[]> {
  return db.sorgu(`SELECT id, kategori, ozellik, notlar, malzeme_no AS "malzemeNo", surum, ${ISO('olusturma')} AS olusturma
    FROM satin_alma_katalog WHERE ($1::uuid IS NULL OR id = $1) ORDER BY malzeme_no`, [id]);
}
export function takmaAdlariOku(db: Db): Promise<{ katalogId: string; takmaAd: string }[]> {
  return db.sorgu('SELECT katalog_id AS "katalogId", takma_ad AS "takmaAd" FROM satin_alma_katalog_takma_adi ORDER BY katalog_id, takma_ad');
}
// Katalog kalemi ekleme işlem sonuna kadar sıralanır: aynı karta ikinci kalem açılmamalıdır (KD-012).
export async function katalogEklemeKilidi(db: Db): Promise<void> {
  await islemKilidiAl(db, 'satin-alma-katalog-ekle');
}
// Faturanın sipariş bağı işlem sonuna kadar sıralanır: iki kişi aynı faturayı iki siparişe aynı anda bağlarsa ikincisi öncekinin bağını görür.
export async function faturaBagKilidi(db: Db, belgeId: number): Promise<void> {
  await islemKilidiAl(db, 'satin-alma-fatura-bag', belgeId);
}
type KatalogYazimi = KatalogKaydetYazimi & { kategori: string };
export function katalogEkle(db: Db, k: KatalogYazimi): Promise<{ id: string } | null> {
  return db.tek(
    `INSERT INTO satin_alma_katalog (id, kategori, ozellik, notlar, malzeme_no) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [k.id, k.kategori, k.ozellik, k.notlar, k.malzemeNo],
  );
}
export function katalogGuncelle(db: Db, k: KatalogYazimi, surum: number): Promise<{ id: string } | null> {
  return db.tek(`UPDATE satin_alma_katalog SET kategori = $2, ozellik = $3, notlar = $4, malzeme_no = $5, surum = surum + 1, guncelleme = now()
    WHERE id = $1 AND surum = $6 RETURNING id`, [k.id, k.kategori, k.ozellik, k.notlar, k.malzemeNo, surum]);
}
export async function katalogMalzemeNosu(db: Db, id: string): Promise<number | null> {
  return (await db.tek<{ no: number | null }>('SELECT malzeme_no AS no FROM satin_alma_katalog WHERE id = $1', [id]))?.no ?? null;
}
export function katalogMalzemeNolari(db: Db, idler: string[]): Promise<{ id: string; no: number | null }[]> {
  return db.sorgu('SELECT id, malzeme_no AS no FROM satin_alma_katalog WHERE id = ANY($1::uuid[])', [idler]);
}
export function katalogBaglari(db: Db, nolar: number[]): Promise<{ no: number; id: string }[]> {
  return db.sorgu('SELECT malzeme_no AS no, id FROM satin_alma_katalog WHERE malzeme_no = ANY($1::int[])', [nolar]);
}
export async function katalogVarMi(db: Db, id: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_katalog WHERE id = $1', [id])) !== null;
}
export async function takmaAdlariYaz(db: Db, id: string, adlar: readonly string[]): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_katalog_takma_adi WHERE katalog_id = $1', [id]);
  for (const a of new Set(adlar)) await db.sorgu('INSERT INTO satin_alma_katalog_takma_adi (katalog_id, takma_ad) VALUES ($1, $2)', [id, a]);
}
export function katalogSil(db: Db, id: string, surum: number): Promise<{ id: string } | null> {
  return db.tek('DELETE FROM satin_alma_katalog WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);
}

// ---- Ayarlar
// Kur bu tabloda değil, finanstadır (SA3 a); servis ekler.
export type OnayLimitiSatiri = { azamiTutar: string | null; seviye: string; rolId: number | null; kisiIdleri: number[] };
export type AyarSatirlari = Omit<Ayarlar, 'kurTarihi' | 'kurlar' | 'sirket' | 'dortGoz' | 'onayKademesi' | 'onayLimitleri'>
  & { kurlar: { paraBirimi: Ayarlar['kurlar'][number]['paraBirimi'] }[]; onayLimitleri: OnayLimitiSatiri[] };
export async function onayLimitleri(db: Db): Promise<OnayLimitiSatiri[]> {
  return db.sorgu(`SELECT l.azami_tutar AS "azamiTutar", l.seviye, l.rol_id AS "rolId",
      COALESCE((SELECT array_agg(k.kisi_id ORDER BY k.kisi_id) FROM satin_alma_onay_limiti_kisi k WHERE k.sira = l.sira), '{}') AS "kisiIdleri"
    FROM satin_alma_onay_limiti l ORDER BY l.sira`);
}
export const birimAdlariOku = async (db: Db): Promise<string[]> => (await db.sorgu<{ ad: string }>('SELECT ad FROM satin_alma_birim ORDER BY sira, ad')).map((b) => b.ad);
// Kategorilerin bütçe kalemi: kuralı olanlar, sonra adı değişmiş kategorinin eski adları (eski talepler onları taşır; takma), sonra kuralsız
// eski adlar. Kalem ad listesindeki satırda durur (4947).
export const kategoriKalemleriOku = (db: Db): Promise<{ ad: string; kalem: AlimKalemi | null; takma: boolean }[]> => db.sorgu(
  `SELECT x.ad, x.kalem, x.grup = 1 AS takma FROM (
     SELECT k.ad, e.butce_kalemi AS kalem, 0 AS grup, k.sira FROM satin_alma_kategori_kurali k LEFT JOIN satin_alma_talep_kategorisi e ON e.ad = k.ad
     UNION ALL SELECT a.ad, e.butce_kalemi, 1, k.sira FROM satin_alma_kategori_kurali k CROSS JOIN LATERAL unnest(k.eski_adlar) AS a(ad) LEFT JOIN satin_alma_talep_kategorisi e ON e.ad = k.ad
     UNION ALL SELECT e.ad, e.butce_kalemi, 2, e.sira FROM satin_alma_talep_kategorisi e
       WHERE NOT EXISTS (SELECT 1 FROM satin_alma_kategori_kurali k WHERE k.ad = e.ad OR e.ad = ANY(k.eski_adlar))
   ) x ORDER BY x.grup, x.sira, x.ad`);
export async function ayarlariOku(db: Db): Promise<AyarSatirlari> {
  const a = (await db.tek<{ m: number; t: number; td: number; g: number; gecerlilikGun: number; enAzTeklif: number; fiyatUyariYuzdesi: string; surum: number }>(
    `SELECT agirlik_maliyet AS m, agirlik_termin AS t, agirlik_tedarikci AS td, agirlik_garanti AS g, gecerlilik_gun AS "gecerlilikGun",
      en_az_teklif AS "enAzTeklif", fiyat_uyari_yuzdesi AS "fiyatUyariYuzdesi", surum FROM satin_alma_ayar`))!;
  const kategoriler = (await kategoriKalemleriOku(db)).filter((x) => !x.takma);
  return {
    agirliklar: { maliyet: a.m, termin: a.t, tedarikci: a.td, garanti: a.g }, gecerlilikGun: a.gecerlilikGun,
    enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi, surum: a.surum,
    kurlar: await db.sorgu('SELECT para_birimi AS "paraBirimi" FROM satin_alma_kur ORDER BY sira, para_birimi'),
    kategoriler: (await db.sorgu<{ ad: string }>('SELECT ad FROM satin_alma_kategori ORDER BY sira, ad')).map((k) => k.ad),
    talepKategorileri: kategoriler.map((x) => x.ad),
    kategoriKalemleri: kategoriler.map(({ ad, kalem }) => ({ ad, kalem })),
    birimler: await db.sorgu('SELECT ad, yillik_butce AS "yillikButce", departman_no AS "departmanNo" FROM satin_alma_birim ORDER BY sira, ad'),
    onayLimitleri: await onayLimitleri(db),
  };
}
// Teklif ve sabit kur satin_alma_kur'a bağlıdır: ayarları hiç kaydetmemiş kurulumda döviz teklifi yabancı anahtara takılmasın diye yazmadan
// önce eksik para birimi satırı eklenir (sıra sona). Finansın kur tablosuna yazılmaz. Faiz bu tablodan okunmaz, finanstandır (937 b).
export async function paraBirimleriniEkle(db: Db, paraBirimleri: readonly string[]): Promise<void> {
  if (paraBirimleri.length === 0) return;
  await db.sorgu(
    `INSERT INTO satin_alma_kur (para_birimi, sira)
     SELECT k.kod, (SELECT COALESCE(max(sira), 0) FROM satin_alma_kur) + k.n
       FROM unnest($1::char(3)[]) WITH ORDINALITY AS k(kod, n)
     ON CONFLICT (para_birimi) DO NOTHING`,
    [paraBirimleri],
  );
}
export function ayarGuncelle(db: Db, a: AyarlarKaydetYazimi): Promise<{ surum: number } | null> {
  return db.tek(`UPDATE satin_alma_ayar SET agirlik_maliyet = $1, agirlik_termin = $2, agirlik_tedarikci = $3, agirlik_garanti = $4,
      gecerlilik_gun = $5, en_az_teklif = $6, fiyat_uyari_yuzdesi = $7, surum = surum + 1, guncelleme = now()
    WHERE surum = $8 RETURNING surum`,
  [a.agirliklar.maliyet, a.agirliklar.termin, a.agirliklar.tedarikci, a.agirliklar.garanti, a.gecerlilikGun, a.enAzTeklif,
    a.fiyatUyariYuzdesi, a.surum]);
}
export const butceKaydiAl = (db: Db, yil: number) => db.sorgu(
  `INSERT INTO satin_alma_birim_butce_kaydi (yil, kayit_no, birim, yillik_butce)
   SELECT $1, (SELECT coalesce(max(kayit_no), 0) + 1 FROM satin_alma_birim_butce_kaydi WHERE yil = $1), ad, yillik_butce FROM satin_alma_birim`, [yil]);
export const butceKaydiYillari = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ yil: number }>('SELECT DISTINCT yil FROM satin_alma_birim_butce_kaydi ORDER BY yil')).map((x) => x.yil);
// Yılın kendi kaydı, yoksa ondan sonraki ilk kayıt: kayıt alınana dek bütün geçmiş yıllar aynı tutarı gösteriyordu.
export const butceKaydi = (db: Db, yil: number) => db.sorgu<{ ad: string; yillikButce: string }>(
  `SELECT birim AS ad, yillik_butce::text AS "yillikButce" FROM satin_alma_birim_butce_kaydi
    WHERE (yil, kayit_no) = (SELECT yil, kayit_no FROM satin_alma_birim_butce_kaydi WHERE yil >= $1 ORDER BY yil, kayit_no DESC LIMIT 1) ORDER BY birim`, [yil]);
// Listeler: kurlar eşitlenir (tekliflerin bağlı olduğu para birimi silinemez), diğerleri baştan yazılır.
export async function ayarListeleriniYaz(db: Db, a: AyarlarKaydetYazimi): Promise<void> {
  const kodlar = a.kurlar.map((k) => k.paraBirimi);
  await db.sorgu("DELETE FROM satin_alma_kur WHERE para_birimi <> 'TRY' AND NOT (para_birimi = ANY($1::char(3)[]))", [kodlar]);
  for (const [i, k] of a.kurlar.entries()) {
    await db.sorgu(`INSERT INTO satin_alma_kur (para_birimi, sira) VALUES ($1, $2)
      ON CONFLICT (para_birimi) DO UPDATE SET sira = EXCLUDED.sira`, [k.paraBirimi, i]);
  }
  await db.sorgu('DELETE FROM satin_alma_kategori');
  for (const [i, ad] of [...new Set(a.kategoriler)].entries()) await db.sorgu('INSERT INTO satin_alma_kategori (ad, sira) VALUES ($1, $2)', [ad, i]);
  if (a.talepKategorileri !== undefined || a.kategoriKalemleri !== undefined) {
    // Liste baştan yazılır; kategorinin bütçe kalemi adıyla taşınır, göndermeyen (eski) ekran eşlemeyi silmez.
    const eski = await db.sorgu<{ ad: string; kalem: AlimKalemi | null }>('SELECT ad, butce_kalemi AS kalem FROM satin_alma_talep_kategorisi ORDER BY sira, ad');
    const kalemler = new Map([...eski, ...a.kategoriKalemleri ?? []].map((k) => [k.ad, k.kalem]));
    await db.sorgu('DELETE FROM satin_alma_talep_kategorisi');
    for (const [i, ad] of [...new Set(a.talepKategorileri ?? eski.map((k) => k.ad))].entries()) {
      await db.sorgu('INSERT INTO satin_alma_talep_kategorisi (ad, sira, butce_kalemi) VALUES ($1, $2, $3)', [ad, i, kalemler.get(ad) ?? null]);
    }
  }
  // Birim talebe bağlı olabilir: kullanılmayanlar silinir, kalanlar güncellenir.
  await db.sorgu('DELETE FROM satin_alma_birim b WHERE NOT (ad = ANY($1::text[])) AND NOT EXISTS (SELECT 1 FROM satin_alma_talep t WHERE t.birim = b.ad)',
    [a.birimler.map((b) => b.ad)]);
  // Departmanı iki birim arasında değiştiren kayıt, satır satır yazılırken tek departman kuralına takılmasın.
  await db.sorgu('UPDATE satin_alma_birim SET departman_no = NULL WHERE departman_no IS NOT NULL');
  for (const [i, b] of a.birimler.entries()) {
    await db.sorgu(`INSERT INTO satin_alma_birim (ad, yillik_butce, sira, departman_no) VALUES ($1, $2, $3, $4)
      ON CONFLICT (ad) DO UPDATE SET yillik_butce = EXCLUDED.yillik_butce, sira = EXCLUDED.sira, departman_no = EXCLUDED.departman_no`, [b.ad, b.yillikButce, i, b.departmanNo ?? null]);
  }
  await db.sorgu('DELETE FROM satin_alma_onay_limiti');
  for (const [i, l] of a.onayLimitleri.entries()) {
    await db.sorgu('INSERT INTO satin_alma_onay_limiti (sira, azami_tutar, seviye, rol_id) VALUES ($1, $2, $3, $4)',
      [i + 1, l.azamiTutar, l.seviye, l.rolId ?? null]);
    await db.sorgu('INSERT INTO satin_alma_onay_limiti_kisi (sira, kisi_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [i + 1, l.kisiIdleri ?? []]);
  }
}

// ---- Stok için: teslim bekleyen sipariş satırları (fiyatsız; mal kabul belgesi bunlara bağlanır). Liste net teslimi miktara ulaşan
// satırı vermez (#544); kimlikle istenen satır teslimi tamamlansa da gelir (geri alma ve fazla teslim o satıra yazılır).
// Kalan miktar (sipariş - net teslim, eksiye inmez) mal kabulde önerilecek miktardır (denetim #18).
export interface SiparisSatiriOkuma {
  id: number; talepId: string; talepNo: string; siparisNo: string; firmaId: number | null; tedarikciAdi: string;
  malzemeNo: number | null; kalemAdi: string; miktar: string; kalanMiktar: string; birim: string; beklenenTeslim: string | null;
  isEmriId: number | null; parcaRevizyonu: string | null;
  // 2881: revizyonun kartı (fasonda uygulanacak parça, değilse kalemin kartı); yürürlükteki revizyon bununla sorulur.
  revizyonMalzemeNo: number | null;
  // 3712: kalemin kayıtlı "uygulanan parça" bağı (fason hizmette işlenen parça); bağ yoksa null. revizyonMalzemeNo kalemin kartına düşebilir, bu düşmez.
  uygulananMalzemeNo: number | null;
  // 4615: talebin kendi projesi (emirsiz talep); emirli talepte proje emirdedir, burada null (projeEmirli kuralı).
  talepProjeId: number | null;
  // 5416: malı kimin getireceği; mal kabulde "Kim getirdi?" bununla işaretli gelir.
  teslimYontemi: 'firma_getirir' | 'biz_alacagiz' | null;
}
export function siparisSatirlariOku(db: Db, idler: readonly number[] | null): Promise<SiparisSatiriOkuma[]> {
  return db.sorgu<SiparisSatiriOkuma>(
    `SELECT s.id, s.talep_id AS "talepId", t.no AS "talepNo", coalesce(p.no, p.siparis_no) AS "siparisNo", q.firma_id AS "firmaId", q.tedarikci_adi AS "tedarikciAdi",
        ${ALTERNATIF_KARTI('s')} AS "malzemeNo", k.ad AS "kalemAdi", s.miktar, greatest(s.miktar - coalesce(m.toplam, 0), 0)::text AS "kalanMiktar", s.birim,
        CASE WHEN coalesce(m.toplam, 0) < s.miktar THEN ${SIPARIS_SATIRI_GELISI} ELSE ${SIPARIS_SATIRI_TERMINI} END AS "beklenenTeslim", coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId", s.parca_revizyonu AS "parcaRevizyonu",
        coalesce(k.uygulanan_malzeme_no, ${ALTERNATIF_KARTI('s')}) AS "revizyonMalzemeNo", k.uygulanan_malzeme_no AS "uygulananMalzemeNo",
        t.proje_id AS "talepProjeId", t.teslim_yontemi AS "teslimYontemi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE ($1::int[] IS NULL AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar)
         OR s.id = ANY($1::int[])
      ORDER BY ${SIPARIS_SATIRI_TERMINI} NULLS LAST, t.yil, t.sira, k.sira`,
    [idler],
  );
}

// 5136: sipariş satırının verildiği an (talebin sipariş durumuna geçişi) ve siparişi veren: kararı veren, yazılmamışsa talebi açan.
export interface SiparisVerilisi { id: number; zaman: string; kisiId: number }
export const siparisVerilisleriOku = (db: Db, idler: readonly number[]): Promise<SiparisVerilisi[]> => db.sorgu<SiparisVerilisi>(
  `SELECT s.id, ${ISO('t.durum_zamani')} AS zaman, coalesce(k.karar_veren_kisi_id, t.acan_kisi_id) AS "kisiId"
     FROM satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id LEFT JOIN satin_alma_karar k ON k.talep_id = t.id
    WHERE s.id = ANY($1::int[]) AND t.durum = 'siparis_verildi'`, [[...idler]]);

// 4769: taleplerin bütün sipariş satırlarının teslim kalanı; Logo'da kapatılan sipariş mal beklemez, kalanı sıfırdır.
// 5588: durum alım kaleminin siparişsiz kabulünü denetler. bekler: mal bekleniyor; alindi: hepsi geldi; kapandi: bir kısmı geldi, kalanı
// kapatıldı; bos: hiç gelmedi ve beklenmiyor (iptal ya da mal gelmeden kapatılan sipariş).
export type AlimSatirDurumu = 'bekler' | 'alindi' | 'kapandi' | 'bos';
export interface AlimSatirKalani { id: number; talepId: string; firmaId: number | null; fason: boolean; kalan: string; siparisNo: string; durum: AlimSatirDurumu }
export function alimSatirKalanlari(db: Db, talepIdler: readonly string[]): Promise<AlimSatirKalani[]> {
  return db.sorgu<AlimSatirKalani>(
    `SELECT s.id, s.talep_id AS "talepId", q.firma_id AS "firmaId", (s.is_emri_id IS NOT NULL OR k.is_emri_id IS NOT NULL) AS fason,
            (CASE WHEN p.logo_kapatma_durumu IS NOT NULL THEN 0 ELSE greatest(s.miktar - coalesce(m.toplam, 0), 0) END)::text AS kalan,
            coalesce(nullif(p.no, ''), nullif(p.siparis_no, ''), t.no) AS "siparisNo",
            CASE WHEN t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar THEN 'bekler'
              WHEN coalesce(m.toplam, 0) <= 0 THEN 'bos' WHEN p.logo_kapatma_durumu IS NOT NULL THEN 'kapandi' ELSE 'alindi' END AS durum
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE s.talep_id = ANY($1::uuid[])
      ORDER BY k.sira, s.id`,
    [talepIdler],
  );
}

// 3437-3b-3b: talebin alternatifle verilen sipariş satırları; emir kalemin emridir (KALEM_EMRI), fason iş emri bağı ayrıca. Talep durumu
// ikamenin açık olup olmadığını verir (sipariş verildi). Teslim net teslimdir.
export interface AlternatifSiparisSatiri {
  satirId: number; kalemId: string; ad: string; anaNo: number; alternatifNo: number; emirId: number | null; fason: boolean;
  miktar: string; birim: string; teslim: string; talepDurumu: string;
  // 4104: teklif satırına dondurulan alternatif kartı (3593); kartsız alternatifte null. Ad ve özet dondurma anındaki metindir.
  kartSetId: number | null; kartAdi: string | null; kartOzeti: string | null;
}
export function alternatifSiparisSatirlari(db: Db, talepId: string): Promise<AlternatifSiparisSatiri[]> {
  return db.sorgu<AlternatifSiparisSatiri>(
    `SELECT s.id AS "satirId", k.id AS "kalemId", k.ad, c.malzeme_no AS "anaNo", s.alternatif_malzeme_no AS "alternatifNo", ${KALEM_EMRI} AS "emirId",
            (s.is_emri_id IS NOT NULL OR k.is_emri_id IS NOT NULL) AS fason, s.miktar::text AS miktar, s.birim,
            coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0)::text AS teslim, t.durum AS "talepDurumu",
            f.alternatif_seti_id AS "kartSetId", f.alternatif_siniri ->> 'ad' AS "kartAdi", f.alternatif_siniri ->> 'ozet' AS "kartOzeti"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep t ON t.id = s.talep_id
       LEFT JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE s.talep_id = $1 AND s.alternatif_malzeme_no IS NOT NULL
      ORDER BY k.sira, s.id`,
    [talepId],
  );
}

// 4280 D6a (Risk r5): emre bağlı, sipariş verilmiş ve alternatifle kabul edilmiş satırlar (fason hariç); emir ekranı koşula uymayıp
// bağlanmayanı gösterir. Kalan tarafı ve teslim burada önemsizdir: ikame sipariş anında yazılır.
export function emrinAlternatifSiparisleri(db: Db, emirId: number): Promise<{ talepNo: string; anaNo: number; alternatifNo: number }[]> {
  return db.sorgu<{ talepNo: string; anaNo: number; alternatifNo: number }>(
    `SELECT DISTINCT t.no AS "talepNo", c.malzeme_no AS "anaNo", s.alternatif_malzeme_no AS "alternatifNo"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE ${KALEM_EMRI} = $1 AND t.durum = 'siparis_verildi' AND s.alternatif_malzeme_no IS NOT NULL
        AND s.is_emri_id IS NULL AND k.is_emri_id IS NULL
      ORDER BY 1, 2, 3`,
    [emirId],
  );
}

// ---- Plan için: açık siparişte gelecek malzeme. Kalan = sipariş miktarı - net teslim (> 0); kalanı kapatılmış sipariş gelmez.
// satirId: sipariş satırının kimliği (talepGelisleriOku ile aynı anahtar); tedarikciAdi: siparişin teklifindeki ad, yazılmadıysa boş.
// Satış siparişi kalemi için alınan (3429-3 F3) müşterinindir: plana gelmez (Risk D1).
export interface MalzemeGelisiOkuma { malzemeNo: number; tarih: string | null; miktar: string; birim: string; siparisNo: string; satirId: number; tedarikciAdi: string | null }
export function malzemeGelisleriOku(db: Db, malzemeNolar: readonly number[]): Promise<MalzemeGelisiOkuma[]> {
  return db.sorgu<MalzemeGelisiOkuma>(
    `SELECT ${ALTERNATIF_KARTI('s')} AS "malzemeNo", ${SIPARIS_SATIRI_GELISI} AS tarih, (s.miktar - coalesce(m.toplam, 0))::text AS miktar, s.birim,
        coalesce(p.no, p.siparis_no) AS "siparisNo", s.id AS "satirId", nullif(q.tedarikci_adi, '') AS "tedarikciAdi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE ${ALTERNATIF_KARTI('s')} = ANY($1::int[]) AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar
        AND k.satis_siparis_satiri_id IS NULL
      ORDER BY ${ALTERNATIF_KARTI('s')}, ${SIPARIS_SATIRI_GELISI} NULLS LAST, t.yil, t.sira, k.sira`,
    [[...malzemeNolar]],
  );
}

// 3256-2: onaylanmış (kararı var, son onay kaydı "onay"), durumu hâlâ "onayda" olan talebin siparişe geçmemiş malzeme kalemleri; q kalemin
// karardaki teklifidir (tek kararda kararın teklifi, bölünmüş kararda kalemin teklifi). Karara girmemiş, miktarsız ve fason iş emrine bağlı
// kalem ve satış siparişi kalemi için alınan (3429-3 F3) gelmez. Plan girdisi ve canlı planın eskime karşılaştırması aynı süzgeci kullanır.
const ONAYLI_TALEP_KALEMI = `FROM satin_alma_talep t
       JOIN satin_alma_karar r ON r.talep_id = t.id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_karar_kalemi rk ON rk.talep_id = t.id AND rk.kalem_id = k.id
       JOIN satin_alma_teklif q ON q.talep_id = t.id AND q.id = coalesce(rk.teklif_id, r.teklif_id)
      WHERE t.durum = 'onayda' AND c.malzeme_no IS NOT NULL AND k.miktar IS NOT NULL AND k.is_emri_id IS NULL AND k.satis_siparis_satiri_id IS NULL
        AND (SELECT o.sonuc FROM satin_alma_onay o WHERE o.talep_id = t.id ORDER BY o.zaman DESC, o.id DESC LIMIT 1) = 'onay'
        AND NOT EXISTS (SELECT 1 FROM satin_alma_siparis_satiri x WHERE x.talep_id = t.id AND x.kalem_id = k.id)`;

// 3256-1: bir talebin plana giden gelişleri (malzemeGelisleriOku'nun süzgeciyle); talep kaydından önce ve sonra okunur, farkı plan işaretler.
export interface TalepGelisiOkuma { malzemeNo: number; tarih: string | null; miktar: string; satirId: number }
export function talepGelisleriOku(db: Db, talepId: string): Promise<TalepGelisiOkuma[]> {
  return db.sorgu<TalepGelisiOkuma>(
    `SELECT ${ALTERNATIF_KARTI('s')} AS "malzemeNo", ${SIPARIS_SATIRI_GELISI} AS tarih, (s.miktar - coalesce(m.toplam, 0))::text AS miktar, s.id AS "satirId"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE s.talep_id = $1 AND ${ALTERNATIF_KARTI('s')} IS NOT NULL AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL
        AND coalesce(m.toplam, 0) < s.miktar AND k.satis_siparis_satiri_id IS NULL
     UNION ALL
     -- 3256-2: onaylı, siparişe geçmemiş talep kalemi de planın gelişidir (ONAYLI_TALEP_KALEMI). Anahtar kalemin sayı
     -- kimliğinin eksisidir (sipariş satırı kimliğiyle karışmaz); onaylı karar değişmediği için geliş günü karşılaştırılmaz (boş).
     SELECT c.malzeme_no, NULL::date, k.miktar::text, -k.sayi_id
       ${ONAYLI_TALEP_KALEMI}
        AND t.id = $1
      ORDER BY 4`,
    [talepId],
  );
}

// 3256-2: onaylı talep kalemleri plana gelecek malzeme olarak (ONAYLI_TALEP_KALEMI); termin günü ve tedarikçi adı kalemin karardaki
// teklifinden. Anahtar kalemin sayı kimliğinin eksisidir (talepGelisleriOku ile aynı). Fiyat taşımaz.
export interface OnayliTalepKalemiOkuma { malzemeNo: number; miktar: string; birim: string; talepNo: string; terminGun: number | null; satirId: number; tedarikciAdi: string | null }
export function onayliTalepKalemleriOku(db: Db, malzemeNolar: readonly number[]): Promise<OnayliTalepKalemiOkuma[]> {
  return db.sorgu<OnayliTalepKalemiOkuma>(
    `SELECT c.malzeme_no AS "malzemeNo", k.miktar::text AS miktar, k.birim, t.no AS "talepNo", q.termin_gun AS "terminGun",
        -k.sayi_id AS "satirId", nullif(q.tedarikci_adi, '') AS "tedarikciAdi"
       ${ONAYLI_TALEP_KALEMI}
        AND c.malzeme_no = ANY($1::int[])
      ORDER BY c.malzeme_no, t.yil, t.sira, k.sira`,
    [[...malzemeNolar]],
  );
}

// ---- Stok değeri için alış fiyatları (1382 d). Fiyat net: teklif satırının ve teklifin iskontosu düşülür; masraf dağıtılmaz.
// TRY karşılığı siparişte sabitlenen kurla, yoksa teklif günü kuruyla (döviz teklifi kursuz yazılamaz, SA3); ikisi de yoksa boş.
// Güncel kur finanstadır, burada kullanılmaz. Teslim mal kabul satırı başına netlenir: geri alınan (neti sıfır ya da eksi) teslim
// ne son alış ne ortalama sayılır.
const ETKIN_TESLIM_FIYATI = etkin('f', 's.miktar');
const NET_BIRIM_FIYAT = `${ETKIN_TESLIM_FIYATI} * (1 - COALESCE(f.iskonto_yuzdesi, 0) / 100) * (1 - COALESCE(q.iskonto_yuzdesi, 0) / 100)`;
// 3143 a: sıfır fiyatlı (bedelsiz) teslim alış fiyatı değildir: müşteri malı sıfır fiyatlı siparişle girer (3139 b); sıfır sayılsaydı kendi
// alışımızın ortalamasını ve son alışını düşürürdü. Ortalama, son alış ve stok değerlemesi için fiyatı yoktur (boş), bir önceki gerçek
// alış geçer. Emrin ya da projenin sipariş fiyatı (siparisBirimFiyatlariOku) sıfırı korur: o emre gerçekten bedelsiz gelmiştir.
const ALIS_BIRIM_FIYATI = `nullif(${NET_BIRIM_FIYAT}, 0)`;
const TRY_KURU = "coalesce(sk.kur, q.kur, CASE WHEN q.para_birimi = 'TRY' THEN 1 END)";
const TESLIM_FIYATI_BAGI = `
           JOIN satin_alma_siparis_satiri s ON s.id = m.siparis_satiri_id
           JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
           JOIN satin_alma_katalog c ON c.id = k.katalog_id
           JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
           JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
           LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = s.talep_id AND sk.para_birimi = q.para_birimi`;
// 3332-2 a: teslimin miktarı sipariş biriminde, stok_miktar mal kabulün stok birimindedir (boşsa ikisi aynı). Fiyat sipariş birimi
// başınadır; stok birimi başına fiyat ondan sipariş/stok miktar oranıyla çıkar (240 kg = 10 adet ise adet fiyatı 24 kg'ın fiyatı).
const STOK_MIKTARI = 'coalesce(m.stok_miktar, m.miktar)';
const STOK_BIRIMINE = `(sum(m.miktar) / nullif(sum(${STOK_MIKTARI}), 0))`;
// 4828: siparişin kartı hizmetse stok_miktar o kartın değil dönen parçanındır; hizmet kartının kendi fiyatı sipariş biriminde kalır ($2: hizmet kartları).
const KART_MIKTARI = `CASE WHEN ${ALTERNATIF_KARTI('s')} = ANY($2::int[]) THEN m.miktar ELSE ${STOK_MIKTARI} END`;
const KART_BIRIMINE = `(sum(m.miktar) / nullif(sum(${KART_MIKTARI}), 0))`;
// Ağırlıklı ortalama: neti artı kalan teslimler, net miktarla; karşılığı olmayan teslim ortalamaya girmez.
export interface OrtalamaAlisFiyatiSatiri { malzemeNo: number; tryBirimFiyat: string | null; teslimSayisi: number }
export function ortalamaAlisFiyatlariOku(db: Db, malzemeNolar: readonly number[], hizmetNolar: readonly number[]): Promise<OrtalamaAlisFiyatiSatiri[]> {
  return db.sorgu<OrtalamaAlisFiyatiSatiri>(
    `SELECT n.no AS "malzemeNo", (round(sum(x.tl * x.net) / nullif(sum(x.net), 0), 4))::text AS "tryBirimFiyat", count(x.net)::int AS "teslimSayisi"
       FROM unnest($1::int[]) AS n(no)
       LEFT JOIN (
         SELECT ${ALTERNATIF_KARTI('s')} AS malzeme_no, sum(${KART_MIKTARI}) AS net, ${ALIS_BIRIM_FIYATI} * ${TRY_KURU} * ${KART_BIRIMINE} AS tl
           FROM satin_alma_teslim m ${TESLIM_FIYATI_BAGI}
          WHERE ${ALTERNATIF_KARTI('s')} = ANY($1::int[])
          GROUP BY ${ALTERNATIF_KARTI('s')}, m.mal_kabul_satiri_id, m.siparis_satiri_id, ${ETKIN_TESLIM_FIYATI}, f.iskonto_yuzdesi, q.iskonto_yuzdesi, sk.kur, q.kur, q.para_birimi
         HAVING sum(m.miktar) > 0) x ON x.malzeme_no = n.no AND x.tl IS NOT NULL
      GROUP BY n.no`,
    [malzemeNolar, hizmetNolar],
  );
}
// 2613 2/2, 2720-1: emre (KALEM_EMRI) ya da projeye (talebin projesi; emirli talep projeye sayılmaz, 2611 a) bağlı siparişin malzeme başına
// net TRY birim fiyatı, stok değeriyle aynı yoldan; net teslimi olan satırlar, net teslimle ağırlıklı. Fason satırı (iş emri bağı) ve
// kartsız kalem gelmez; iptal talep sayılmaz. Bir satırın TL karşılığı yoksa o çiftin fiyatı boş: kısmi ortalama gerçek alıştan sapardı.
// 2733 a: teslim miktarı fiyatın ağırlığı olan aynı net teslimdir (teslimler eksi iadeler); mal kabul onu stok giriş hareketiyle aynı
// miktardan yazar; stok birimindeki karşılığı (stok_miktar, 3332-2 a) kullanılır, fiyat da stok birimi başınadır. Fiyatı boş çiftin miktarı da bilinir.
export interface SiparisBirimFiyatiSatiri { hedef: 'emir' | 'proje'; hedefId: number; malzemeNo: number; tryBirimFiyati: string | null; teslimMiktari: string }
export function siparisBirimFiyatlariOku(db: Db, emirIdler: readonly number[], projeIdler: readonly number[], malzemeNolar: readonly number[]): Promise<SiparisBirimFiyatiSatiri[]> {
  return db.sorgu<SiparisBirimFiyatiSatiri>(
    `SELECT x.hedef, x.hedef_id AS "hedefId", x.malzeme_no AS "malzemeNo",
            CASE WHEN bool_or(x.tl IS NULL) THEN NULL ELSE (round(sum(x.tl * x.net) / sum(x.net), 4))::text END AS "tryBirimFiyati",
            sum(x.net)::text AS "teslimMiktari"
       FROM (
         SELECT h.hedef, h.hedef_id, ${ALTERNATIF_KARTI('s')} AS malzeme_no, sum(${STOK_MIKTARI}) AS net, ${NET_BIRIM_FIYAT} * ${TRY_KURU} * ${STOK_BIRIMINE} AS tl
           FROM satin_alma_teslim m ${TESLIM_FIYATI_BAGI}
           JOIN satin_alma_talep t ON t.id = s.talep_id
           LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
           CROSS JOIN LATERAL (VALUES ('emir', ${KALEM_EMRI}), ('proje', CASE WHEN ${KALEM_EMRI} IS NULL THEN t.proje_id END)) AS h(hedef, hedef_id)
          WHERE t.durum <> 'iptal' AND s.is_emri_id IS NULL AND k.is_emri_id IS NULL AND ${ALTERNATIF_KARTI('s')} = ANY($3::int[])
            AND ((h.hedef = 'emir' AND h.hedef_id = ANY($1::int[])) OR (h.hedef = 'proje' AND h.hedef_id = ANY($2::int[])))
          GROUP BY h.hedef, h.hedef_id, ${ALTERNATIF_KARTI('s')}, m.mal_kabul_satiri_id, m.siparis_satiri_id, ${ETKIN_TESLIM_FIYATI}, f.iskonto_yuzdesi, q.iskonto_yuzdesi, sk.kur, q.kur, q.para_birimi
         HAVING sum(m.miktar) > 0) x
      GROUP BY x.hedef, x.hedef_id, x.malzeme_no
      ORDER BY x.hedef, x.hedef_id, x.malzeme_no`,
    [emirIdler, projeIdler, malzemeNolar],
  );
}
export interface SonAlisFiyatiSatiri { malzemeNo: number; birimFiyat: string; paraBirimi: string; tryBirimFiyat: string | null; zaman: string }
// yalnizMalzeme: iş emrine ya da kalıba (DIE) bağlı satır sayılmaz; orada fiyat parçanın değil, üstüne yapılan işin fiyatıdır.
export function sonAlisFiyatlariOku(db: Db, malzemeNolar: readonly number[], hizmetNolar: readonly number[], yalnizMalzeme = false): Promise<SonAlisFiyatiSatiri[]> {
  return db.sorgu<SonAlisFiyatiSatiri>(
    `SELECT DISTINCT ON (x.malzeme_no) x.malzeme_no AS "malzemeNo", (round(x.net_fiyat, 4))::text AS "birimFiyat", x.para_birimi AS "paraBirimi",
        (round(x.net_fiyat * x.kur, 4))::text AS "tryBirimFiyat", ${ISO('x.zaman')} AS zaman
       FROM (
         SELECT ${ALTERNATIF_KARTI('s')} AS malzeme_no, ${ALIS_BIRIM_FIYATI} * ${KART_BIRIMINE} AS net_fiyat, q.para_birimi::text AS para_birimi, ${TRY_KURU} AS kur,
                max(m.zaman) FILTER (WHERE m.miktar > 0) AS zaman, max(m.id) FILTER (WHERE m.miktar > 0) AS id
           FROM satin_alma_teslim m ${TESLIM_FIYATI_BAGI}
          WHERE ${ALTERNATIF_KARTI('s')} = ANY($1::int[]) AND (NOT $3::bool OR (s.is_emri_id IS NULL AND k.is_emri_id IS NULL AND k.die_id IS NULL))
          GROUP BY ${ALTERNATIF_KARTI('s')}, m.mal_kabul_satiri_id, m.siparis_satiri_id, ${ETKIN_TESLIM_FIYATI}, f.iskonto_yuzdesi, q.iskonto_yuzdesi, sk.kur, q.kur, q.para_birimi
         HAVING sum(m.miktar) > 0) x
      WHERE x.net_fiyat IS NOT NULL
      ORDER BY x.malzeme_no, x.zaman DESC, x.id DESC`,
    [malzemeNolar, hizmetNolar, yalnizMalzeme],
  );
}
// Stokun mal kabul satırı başına net TRY birim fiyatı (stok hareketli ortalaması ve son alışı için). Teslimi olmayan satır yoktur.
export interface MalKabulFiyatiSatiri { malKabulSatirId: number; tryBirimFiyat: string | null }
export function malKabulFiyatlariOku(db: Db, malKabulSatirIdler: readonly number[]): Promise<MalKabulFiyatiSatiri[]> {
  return db.sorgu<MalKabulFiyatiSatiri>(
    `SELECT DISTINCT ON (m.mal_kabul_satiri_id) m.mal_kabul_satiri_id::int AS "malKabulSatirId",
        (round(${ALIS_BIRIM_FIYATI} * ${TRY_KURU} * m.miktar / ${STOK_MIKTARI}, 4))::text AS "tryBirimFiyat"
       FROM satin_alma_teslim m ${TESLIM_FIYATI_BAGI}
      WHERE m.mal_kabul_satiri_id = ANY($1::bigint[])
      ORDER BY m.mal_kabul_satiri_id, m.id`,
    [malKabulSatirIdler],
  );
}

// 197 a: iş emrine bağlı sipariş satırlarının KDV hariç tutarı, iş emri ve teklif para birimi başına. İskonto teklif başına yüzde
// olduğundan satıra düşer; nakliye ve diğer masraf teklif başınadır, iş emrine dağıtılmaz. İptal edilen talebin satırı sayılmaz.
// İş emri bağı talep kalemindedir; sipariş satırındaki bağ (varsa) önce gelir. Birleştirilmiş talebin siparişi birleşen taleptedir.
export interface IsEmriFasonTutari { isEmriId: number; tutar: string; paraBirimi: string }
export function isEmriFasonTutarlari(db: Db, isEmriIdler: readonly number[]): Promise<IsEmriFasonTutari[]> {
  return db.sorgu<IsEmriFasonTutari>(
    `SELECT coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId", sum(${satirTutari('s', 'f')})::text AS tutar, q.para_birimi::text AS "paraBirimi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
      WHERE coalesce(s.is_emri_id, k.is_emri_id) = ANY($1::int[]) AND t.durum <> 'iptal' AND t.birlesen_talep_id IS NULL
      GROUP BY 1, q.para_birimi
      ORDER BY 1, q.para_birimi`,
    [isEmriIdler],
  );
}

// 4414 (B4): kalemin gelen toplamı için sipariş satırları: kendi birimi, alternatif kartı olup olmadığı ve net teslimi (teslim yoksa boş).
export interface GelenSatiri { talepId: string; kalemId: string; birim: string; alternatif: boolean; gelen: string | null }
export function gelenSatirlari(db: Db, talepIdleri: readonly string[]): Promise<GelenSatiri[]> {
  if (talepIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<GelenSatiri>(
    `SELECT s.talep_id AS "talepId", s.kalem_id AS "kalemId", s.birim, s.alternatif_malzeme_no IS NOT NULL AS alternatif,
            (SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id)::text AS gelen
       FROM satin_alma_siparis_satiri s WHERE s.talep_id = ANY($1::uuid[]) ORDER BY s.talep_id, s.id`,
    [talepIdleri],
  );
}
// 4414 (C1): talep sürecinde fiyat görene teklif toplamı ve sipariş tutarı (KDV hariç, satır ve teklif iskontolu; masraf ayrı değil).
export function surecTutarlari(db: Db, talepId: string): Promise<{ teklifId: string; toplam: string | null; siparisTutari: string | null }[]> {
  return db.sorgu(
    `SELECT q.id AS "teklifId", round(satin_alma_teklif_toplami(q.talep_id, q.id), 2)::text AS toplam,
            (SELECT sum(${satirTutari('s', 'f')})
               FROM satin_alma_siparis_satiri s
               JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
              WHERE s.talep_id = q.talep_id AND s.teklif_id = q.id)::text AS "siparisTutari"
       FROM satin_alma_teklif q WHERE q.talep_id = $1 ORDER BY q.sira`,
    [talepId],
  );
}

// ---- Teslim (SH1 a): stok mal kabul işleminin içinde yazar; kayıt yalnız eklenir.
// iade: tedarikçiye iade edildiği için düşen miktar (artı); iadeBekleme: yalnız iadenin yenisi bekleniyorsa bekleme günü.
export interface TeslimToplami { siparisSatiriId: number; toplam: string; sonTarih: string | null; iade: string | null; iadeBekleme: string | null }
// Satır başına net teslim ve artı kayıtların son günü; teslim kaydı olmayan satır listede yoktur.
export function teslimToplamlari(db: Db, siparisSatirIdler: readonly number[]): Promise<TeslimToplami[]> {
  return db.sorgu<TeslimToplami>(
    `SELECT s.id AS "siparisSatiriId", sum(t.miktar)::text AS toplam, (max(t.zaman) FILTER (WHERE t.miktar > 0))::date::text AS "sonTarih",
            (-sum(t.miktar) FILTER (WHERE t.iade))::text AS iade,
            CASE WHEN sum(t.miktar) < s.miktar THEN ${IADE_BEKLEME_GUNU}::text END AS "iadeBekleme"
       FROM satin_alma_teslim t JOIN satin_alma_siparis_satiri s ON s.id = t.siparis_satiri_id WHERE s.id = ANY($1::int[]) GROUP BY s.id, s.miktar`,
    [siparisSatirIdler],
  );
}
// Teslim yazılacak sipariş satırının talebi kilitlenir: aynı anda talep kaydı ya da başka teslim beklesin.
export function teslimHedefiKilitle(db: Db, siparisSatirId: number): Promise<{ talepId: string; talepDurumu: string; kapali: boolean } | null> {
  return db.tek<{ talepId: string; talepDurumu: string; kapali: boolean }>(
    `SELECT t.id AS "talepId", t.durum AS "talepDurumu", p.logo_kapatma_durumu IS NOT NULL AS kapali
       FROM satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
      WHERE s.id = $1 FOR UPDATE OF t`,
    [siparisSatirId],
  );
}
// 3876: sipariş satırlarının mal kabul satırları; düzeltmeyle geri alınan kabul düşer, tamamı iade edilen kalır (gelen lotun kalite sonucudur).
export function siparisSatiriMalKabulleri(db: Db, siparisSatirIdleri: readonly number[]): Promise<{ siparisSatiriId: number; malKabulSatirId: number }[]> {
  return db.sorgu<{ siparisSatiriId: number; malKabulSatirId: number }>(
    `SELECT siparis_satiri_id AS "siparisSatiriId", mal_kabul_satiri_id::int AS "malKabulSatirId" FROM satin_alma_teslim
      WHERE siparis_satiri_id = ANY($1::int[]) GROUP BY siparis_satiri_id, mal_kabul_satiri_id HAVING sum(miktar) <> 0 OR bool_or(iade)
      ORDER BY siparis_satiri_id, mal_kabul_satiri_id`,
    [siparisSatirIdleri],
  );
}
// Mal kabul satırı başına, sipariş satırına göre net teslim (sıfır olanlar düşer); stokNet stok birimindedir (3332-2), an teslimin yazıldığı andır.
export function malKabulNetleri(db: Db, malKabulSatirId: number): Promise<{ siparisSatiriId: number; net: string; stokNet: string; an: string }[]> {
  return db.sorgu<{ siparisSatiriId: number; net: string; stokNet: string; an: string }>(
    `SELECT siparis_satiri_id AS "siparisSatiriId", sum(miktar)::text AS net, sum(coalesce(stok_miktar, miktar))::text AS "stokNet",
            ${zamanMetni('max(zaman) FILTER (WHERE miktar > 0)')} AS an FROM satin_alma_teslim
      WHERE mal_kabul_satiri_id = $1 GROUP BY siparis_satiri_id HAVING sum(miktar) <> 0 ORDER BY siparis_satiri_id`,
    [malKabulSatirId],
  );
}
// 4829: mal kabul satırlarının siparişteki teslimi ve siparişin o anki hali; yazan önce teslimHedefiKilitle ile sıraya girer.
export interface IadeLotuOkuma {
  malKabulSatirId: number; siparisSatirId: number; siparisMiktari: string; siparisNeti: string; lotNeti: string; lotStogu: string; birim: string; talepDurumu: string; kapali: boolean;
  ayrilan: { no: string; grupNo: string } | null;
}
export function iadeLotlari(db: Db, malKabulSatirIdler: readonly number[]): Promise<IadeLotuOkuma[]> {
  return db.sorgu<IadeLotuOkuma>(
    `SELECT n.mal_kabul_satiri_id::int AS "malKabulSatirId", s.id AS "siparisSatirId", s.miktar::text AS "siparisMiktari", s.birim, t.durum AS "talepDurumu",
            (SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id)::text AS "siparisNeti", n.net::text AS "lotNeti", n.stok::text AS "lotStogu",
            p.logo_kapatma_durumu IS NOT NULL AS kapali,
            CASE WHEN g.logo_iptal_durumu IS NOT NULL THEN json_build_object('no', coalesce(p.no, p.siparis_no), 'grupNo', g.no) END AS ayrilan
       FROM (SELECT mal_kabul_satiri_id, siparis_satiri_id, sum(miktar) AS net, sum(coalesce(stok_miktar, miktar)) AS stok FROM satin_alma_teslim
              WHERE mal_kabul_satiri_id = ANY($1::bigint[]) GROUP BY mal_kabul_satiri_id, siparis_satiri_id HAVING sum(miktar) > 0) n
       JOIN satin_alma_siparis_satiri s ON s.id = n.siparis_satiri_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       LEFT JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'`,
    [malKabulSatirIdler],
  );
}
// an null: şimdi. Düzeltmede ters ve doğru kayıt, iadede eksi kayıt asıl teslimin anını taşır: vade ve karne malın geldiği güne bakar.
export async function teslimEkle(db: Db, t: { siparisSatirId: number; malKabulSatirId: number; miktar: string; stokMiktar: string | null; kisiId: number; an: string | null; iade?: true }): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id, stok_miktar, zaman, iade) VALUES ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()), $7)',
    [t.siparisSatirId, t.malKabulSatirId, t.miktar, t.kisiId, t.stokMiktar, t.an, t.iade === true]);
}

// 4839: mal kabul satırlarının net teslimi (sipariş ve stok biriminde), siparişin toplamı ve düzeltmeye engel olan durumu. Neti sıfır olan (geri alınmış) satır gelmez.
export interface TeslimKaydi {
  malKabulSatirId: number; siparisSatirId: number; net: string; stokNet: string; siparisTeslimi: string; talepDurumu: string; kapali: boolean; ayriliyor: boolean; faturali: boolean;
  // Teslimin kayıt sayısı: 1 ise asıl kayıt olduğu gibi duruyor.
  kayitSayisi: number;
}
export function teslimKayitlariOku(db: Db, malKabulSatirIdleri: readonly number[]): Promise<TeslimKaydi[]> {
  return db.sorgu<TeslimKaydi>(
    `SELECT x.mk::int AS "malKabulSatirId", s.id AS "siparisSatirId", x.net::text AS net, x.stok_net::text AS "stokNet", tt.toplam::text AS "siparisTeslimi",
            t.durum AS "talepDurumu", p.logo_kapatma_durumu IS NOT NULL AS kapali, coalesce(g.durum = 'acik' AND g.logo_iptal_durumu IS NOT NULL, false) AS ayriliyor, x.sayi AS "kayitSayisi",
            EXISTS (SELECT 1 FROM satin_alma_fatura_eslemesi e WHERE e.siparis_satiri_id = s.id AND e.kaldirilma IS NULL) AS faturali
       FROM (SELECT mal_kabul_satiri_id AS mk, siparis_satiri_id AS ss, sum(miktar) AS net, sum(coalesce(stok_miktar, miktar)) AS stok_net, count(*)::int AS sayi FROM satin_alma_teslim
              WHERE mal_kabul_satiri_id = ANY($1::bigint[]) GROUP BY 1, 2 HAVING sum(miktar) <> 0) x
       JOIN satin_alma_siparis_satiri s ON s.id = x.ss
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       LEFT JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id
       JOIN LATERAL (SELECT sum(miktar) AS toplam FROM satin_alma_teslim WHERE siparis_satiri_id = s.id) tt ON true
      ORDER BY x.mk, s.id`, [malKabulSatirIdleri]);
}
// Teslim yazan her yolun kilidi (teslimHedefiKilitle) talep satırıdır; birden çok sipariş kimlik sırasıyla kilitlenir.
export const siparisTalepleriniKilitle = async (db: Db, siparisSatirIdleri: readonly number[]): Promise<string[]> => (await db.sorgu<{ id: string }>(
  `SELECT id FROM satin_alma_talep WHERE id IN (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = ANY($1::int[])) ORDER BY id FOR UPDATE`, [siparisSatirIdleri])).map((r) => r.id);
// 4827: siparişten fazla. Aday satır: net teslimi sipariş miktarını aşan ya da `ekler`de verilen (fason bildirimi olan) satır; idler null ise hepsi.
export interface FazlaAdayi {
  siparisSatirId: number; talepId: string; siparisNo: string; tedarikciAdi: string; kalemAdi: string; birim: string; miktar: string;
  // Fason hizmet satırında işlenen parçanın kartı; değilse null.
  islenenMalzemeNo: number | null;
}
export function fazlaAdaylari(db: Db, idler: readonly number[] | null, ekler: readonly number[]): Promise<FazlaAdayi[]> {
  return db.sorgu<FazlaAdayi>(
    `SELECT s.id AS "siparisSatirId", s.talep_id AS "talepId", coalesce(p.no, p.siparis_no) AS "siparisNo", q.tedarikci_adi AS "tedarikciAdi", k.ad AS "kalemAdi", s.birim, s.miktar::text AS miktar,
            CASE WHEN coalesce(s.is_emri_id, k.is_emri_id) IS NULL THEN NULL ELSE k.uygulanan_malzeme_no END AS "islenenMalzemeNo"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN (SELECT siparis_satiri_id, sum(miktar) AS toplam FROM satin_alma_teslim WHERE $1::int[] IS NULL OR siparis_satiri_id = ANY($1::int[]) GROUP BY siparis_satiri_id) t ON t.siparis_satiri_id = s.id
      WHERE ($1::int[] IS NULL OR s.id = ANY($1::int[])) AND (t.toplam > s.miktar OR s.id = ANY($2::int[]))
      ORDER BY s.id`,
    [idler, ekler],
  );
}
// Yaşayan teslimler: mal kabul satırı başına net (sıfıra inen geri alınmış ya da tamamı iade edilmiştir, gelmez); kişi ve an malı getiren kayıttandır. `stoksuz`: stok karşılığı ayrı yazılmamış.
export interface YasayanTeslim { siparisSatirId: number; malKabulSatirId: number; net: string; gelen: string; stokNet: string; stoksuz: boolean; zaman: string; kisiId: number; iade: { miktar: string; zaman: string; kisiId: number } | null }
export function yasayanTeslimler(db: Db, siparisSatirIdler: readonly number[]): Promise<YasayanTeslim[]> {
  return db.sorgu<YasayanTeslim>(
    `SELECT siparis_satiri_id AS "siparisSatirId", mal_kabul_satiri_id::int AS "malKabulSatirId", sum(miktar)::text AS net, (sum(miktar) FILTER (WHERE NOT iade))::text AS gelen,
            sum(coalesce(stok_miktar, miktar))::text AS "stokNet", bool_or(stok_miktar IS NULL) AS stoksuz, ${ISO('max(zaman)')} AS zaman, (array_agg(kisi_id ORDER BY id DESC) FILTER (WHERE NOT iade))[1] AS "kisiId",
            CASE WHEN bool_or(iade) THEN json_build_object('miktar', (-sum(miktar) FILTER (WHERE iade))::text, 'zaman', max(yazilma) FILTER (WHERE iade),
              'kisiId', (array_agg(kisi_id ORDER BY id DESC) FILTER (WHERE iade))[1]) END AS iade
       FROM satin_alma_teslim WHERE siparis_satiri_id = ANY($1::int[])
      GROUP BY siparis_satiri_id, mal_kabul_satiri_id HAVING sum(miktar) <> 0 ORDER BY max(id) DESC`,
    [siparisSatirIdler],
  );
}
// Mal kabul satırlarının bağlı olduğu (net teslimi olan) sipariş satırı.
export function malKabulSiparisleri(db: Db, malKabulSatirIdler: readonly number[]): Promise<{ siparisSatirId: number; malKabulSatirId: number }[]> {
  return db.sorgu(
    `SELECT siparis_satiri_id AS "siparisSatirId", mal_kabul_satiri_id::int AS "malKabulSatirId" FROM satin_alma_teslim
      WHERE mal_kabul_satiri_id = ANY($1::bigint[]) GROUP BY siparis_satiri_id, mal_kabul_satiri_id HAVING sum(miktar) <> 0`,
    [malKabulSatirIdler],
  );
}
// Satırın son fazla kabulü ve ondan sonraki teslim hareketleri. Bir işlemin yazdıkları aynı yazılma anını taşır; düzeltme (geri alma ve yeni
// satır) bu yüzden tek net harekettir. `zaman` ölçü olmaz: düzeltme satırları malın geldiği günü taşır, ayrı düzeltmeler birleşirdi.
export interface FazlaKabuluHam {
  siparisSatirId: number; siparisMiktari: string; fazla: string; kisiId: number; zaman: string; aciklama: string | null; sonraki: string[];
}
export function fazlaKabulleri(db: Db, siparisSatirIdler: readonly number[]): Promise<FazlaKabuluHam[]> {
  return db.sorgu<FazlaKabuluHam>(
    `SELECT k.siparis_satiri_id AS "siparisSatirId", k.siparis_miktari::text AS "siparisMiktari", k.fazla::text AS fazla, k.kisi_id AS "kisiId", ${ISO('k.zaman')} AS zaman, k.aciklama,
            coalesce((SELECT json_agg(x.net ORDER BY x.sira) FROM (SELECT sum(t.miktar)::text AS net, min(t.id) AS sira FROM satin_alma_teslim t
                       WHERE t.siparis_satiri_id = k.siparis_satiri_id AND t.id > k.son_teslim_id GROUP BY t.yazilma) x), '[]'::json) AS sonraki
       FROM (SELECT DISTINCT ON (siparis_satiri_id) * FROM satin_alma_fazla_kabulu WHERE siparis_satiri_id = ANY($1::int[]) ORDER BY siparis_satiri_id, id DESC) k`,
    [siparisSatirIdler],
  );
}
export async function fazlaKabuluEkle(db: Db, g: { siparisSatirId: number; fazla: string; kaynak: 'kabul-onayi' | 'sonradan'; aciklama: string | null; kisiId: number }): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_fazla_kabulu (siparis_satiri_id, siparis_miktari, fazla, kaynak, son_teslim_id, aciklama, kisi_id, zaman)
     SELECT s.id, s.miktar, $2, $3, (SELECT max(t.id) FROM satin_alma_teslim t WHERE t.siparis_satiri_id = s.id), $4, $5, now()
       FROM satin_alma_siparis_satiri s WHERE s.id = $1`,
    [g.siparisSatirId, g.fazla, g.kaynak, g.aciklama, g.kisiId],
  );
}

// Kart 1474: tedarikçi karnesine giden teslim olayının kaynağı. Firma siparişin teklifinden (kayıtsız tedarikçide null); net teslim
// satırın bütün teslimlerinden, son zaman geri alınmamış mal kabullerdendir. 3711 (Risk, öneriyle): termin ilk söz verilen gündür; "Siparişi değiştir" ile ileri alınan
// tarih tedarikçiyi aklamaz. İlk söz, satırın uygulanmış ilk termin değişikliğindeki "önce" değeridir (satırın kendi tarihi yoksa başlığınki);
// değişiklik yoksa geçerli termindir. Güncel termin plan, takip, Taleplerim ve pano içindir.
export interface KarneTeslimBilgisi { firmaId: number | null; termin: string | null; miktar: string; net: string; sonZaman: string | null }
export function karneTeslimBilgisi(db: Db, siparisSatirId: number): Promise<KarneTeslimBilgisi | null> {
  return db.tek<KarneTeslimBilgisi>(
    `SELECT q.firma_id AS "firmaId", coalesce(
              (SELECT coalesce(nullif(o.oge ->> 'once', '')::date, p.beklenen_teslim) FROM satin_alma_siparis_degisikligi d
                 CROSS JOIN LATERAL jsonb_array_elements(d.ozet) AS o(oge)
                WHERE d.talep_id = s.talep_id AND d.teklif_id = s.teklif_id AND d.sonuc IN ('onaysiz', 'onaylandi')
                  AND o.oge ->> 'alan' = 'termin' AND o.oge ->> 'kalemId' = s.kalem_id::text
                ORDER BY d.olusturma, d.id LIMIT 1),
              ${SIPARIS_SATIRI_TERMINI})::text AS termin, s.miktar::text AS miktar,
            coalesce((SELECT sum(miktar) FROM satin_alma_teslim WHERE siparis_satiri_id = s.id), 0)::text AS net,
            ${ISO(`(SELECT max(x.an) FROM (SELECT max(zaman) FILTER (WHERE miktar > 0) AS an FROM satin_alma_teslim
                      WHERE siparis_satiri_id = s.id GROUP BY mal_kabul_satiri_id HAVING sum(miktar) > 0) x)`)} AS "sonZaman"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
      WHERE s.id = $1`,
    [siparisSatirId],
  );
}

// Onay bekleyen talep, menüde ve panoda tek tanım: onaydaki talepte son onay kaydı "onay" değil (onaylanıp sipariş bekleyen sayılmaz;
// ret sonrası yeniden gönderilen sayılır). Menü yalnız durumu sayınca boş Onaylar sayfasında sayaç 1 görünüyordu (TMI A4).
// 4420 E2: talep onayında son kaydı gönderim olan talep de onay bekler (ret sonrası sahibinde olan beklemez).
// 1. onayı (planlama) bekleyen talep 2. onaycının işi değildir, burada sayılmaz.
const SON_TALEP_ONAYI_SQL = (kosul: string): string =>
  `(SELECT ${kosul} FROM satin_alma_talep_onayi o WHERE o.talep_id = t.id AND o.onay_kaldirma IS DISTINCT FROM 'duzenleme' ORDER BY o.id DESC LIMIT 1)`;
const ONAY_BEKLEYEN_SQL = `SELECT count(*)::int FROM satin_alma_talep t WHERE (t.durum = 'onayda'
               AND (SELECT o.sonuc FROM satin_alma_onay o WHERE o.talep_id = t.id ORDER BY o.zaman DESC, o.id DESC LIMIT 1) IS DISTINCT FROM 'onay')
            OR (t.durum = 'talep_onayda' AND ${SON_TALEP_ONAYI_SQL("o.tur = 'gonder' AND o.asama IS DISTINCT FROM 'planlama_bekliyor'")})`;
// Planlama Müdürü'nün işi: 1. onayı bekleyen talepler.
const PLANLAMA_BEKLEYEN_SQL = `SELECT count(*)::int FROM satin_alma_talep t WHERE t.durum = 'talep_onayda' AND ${SON_TALEP_ONAYI_SQL("o.tur = 'gonder' AND o.asama IS NOT DISTINCT FROM 'planlama_bekliyor'")}`;

// ---- İkinci menü sayıları (madde başına tek sorgu; yetki serviste süzülür)
export async function menuSayilari(db: Db): Promise<{ acik: number; onayda: number; katalog: number; tedarikci: number }> {
  return (await db.tek<{ acik: number; onayda: number; katalog: number; tedarikci: number }>(
    // "Açık" prototipteki tanımdır (OPEN: taslak, teklif isteniyor, değerlendirme, onayda): menü sayısı listeyle aynı olsun.
    `SELECT (SELECT count(*)::int FROM satin_alma_talep WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')) AS acik,
            (${ONAY_BEKLEYEN_SQL}) AS onayda,
            (SELECT count(*)::int FROM satin_alma_katalog) AS katalog,
            (SELECT count(*)::int FROM satin_alma_tedarikci) AS tedarikci`))!;
}

// Pano sayıları. Onay bekleyen: onaydaki talepte son onay kaydı "onay" değil (onaylanıp sipariş bekleyen sayılmaz; ret
// sonrası yeniden gönderilen sayılır). Teslim bekleyen satır: siparişteki talepte net teslimi miktarın altında kalan satır;
// açık sipariş: böyle satırı olan sipariş. Açık sipariş tutarı: bu siparişlerin bütün satırları, iskontolu, nakliye ve masraf
// sipariş başına bir kez; TL'ye sabit kurla, yoksa teklif kuruyla. Kuru bilinmeyen sipariş varsa tutar boş (sıfır uydurulmaz).
export interface PanoSayilariSatiri {
  onayBekleyen: number; planlamaBekleyen: number; acikTalep: number; teslimBekleyenSatir: number; acikSiparis: number; acikSiparisTutari: string | null;
  gecikenTeslim: number; buHaftaGelecekTeslim: number; siparisVerilecek: number; kararVerilecek: number; ihtiyaciGecen: number;
  gecikenEnEskiGun: number | null; ihtiyaciGecenEnEskiGun: number | null;
}
// 2425: iş kutusunun sayımları (istemci calc.ts panoSayilari ve roles.ts ile aynı). Sipariş tedarikçi başına sayılır; Logo'da
// kapatılmamış ve satırlarından biri tam gelmemişse açıktır. Termin beklenen teslim, yoksa sipariş tarihi + teklif termini;
// hesaplanamayan sipariş gecikmeye ve bu haftaya girmez. Numarası olmayan eski sipariş talebinin numarasını taşır: elle yazılmış numara
// serbest metindir, masaüstü penceresine firma adı taşıyabilir. Bu hafta bugün dahil önümüzdeki 7 gündür.
const ACIK_SIPARIS_TERMINI_SQL = `SELECT p.id, coalesce(nullif(p.no, ''), t.no) AS no, COALESCE(a.termin, p.siparis_tarihi + q.termin_gun) AS termin
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id AND t.durum = 'siparis_verildi'
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN LATERAL (SELECT count(*) AS adet, min(${SIPARIS_SATIRI_GELISI}) AS termin FROM satin_alma_siparis_satiri s
         WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
           AND coalesce((SELECT sum(m.miktar) FROM satin_alma_teslim m WHERE m.siparis_satiri_id = s.id), 0) < s.miktar) a ON a.adet > 0
      WHERE p.logo_kapatma_durumu IS NULL`;
const SON_ONAY_SQL = `(SELECT o.sonuc FROM satin_alma_onay o WHERE o.talep_id = t.id ORDER BY o.zaman DESC, o.id DESC LIMIT 1)`;
export async function panoSayilari(db: Db): Promise<PanoSayilariSatiri> {
  return (await db.tek<PanoSayilariSatiri>(
    `WITH bekleyen AS (
       SELECT s.talep_id, s.teklif_id FROM satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id AND t.durum = 'siparis_verildi'
       WHERE coalesce((SELECT sum(m.miktar) FROM satin_alma_teslim m WHERE m.siparis_satiri_id = s.id), 0) < s.miktar),
     termin AS (${ACIK_SIPARIS_TERMINI_SQL})
     SELECT (${ONAY_BEKLEYEN_SQL}) AS "onayBekleyen", (${PLANLAMA_BEKLEYEN_SQL}) AS "planlamaBekleyen",
            (SELECT count(*)::int FROM satin_alma_talep WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')) AS "acikTalep",
            (SELECT count(*)::int FROM bekleyen) AS "teslimBekleyenSatir",
            (SELECT count(*)::int FROM termin WHERE termin < current_date) AS "gecikenTeslim",
            (SELECT max(current_date - termin) FROM termin WHERE termin < current_date) AS "gecikenEnEskiGun",
            (SELECT count(*)::int FROM termin WHERE termin BETWEEN current_date AND current_date + 6) AS "buHaftaGelecekTeslim",
            (SELECT count(*)::int FROM satin_alma_talep t WHERE t.durum = 'onayda' AND ${SON_ONAY_SQL} = 'onay') AS "siparisVerilecek",
            (SELECT count(*)::int FROM satin_alma_talep WHERE durum = 'degerlendirme') AS "kararVerilecek",
            (SELECT count(*)::int FROM satin_alma_talep WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda') AND ihtiyac_tarihi < current_date) AS "ihtiyaciGecen",
            (SELECT max(current_date - ihtiyac_tarihi) FROM satin_alma_talep WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda') AND ihtiyac_tarihi < current_date) AS "ihtiyaciGecenEnEskiGun",
            (SELECT count(*)::int FROM (SELECT DISTINCT talep_id, teklif_id FROM bekleyen) x) AS "acikSiparis",
            (SELECT CASE WHEN bool_and(kur IS NOT NULL) IS NOT FALSE THEN coalesce(round(sum(tutar * kur), 2), 0)::text END
               FROM (SELECT sum(${satirTutari('s', 'f')}) + ${TEKLIF_MASRAFI} AS tutar,
                            coalesce(sk.kur, q.kur, CASE WHEN q.para_birimi = 'TRY' THEN 1 END) AS kur
                       FROM (SELECT DISTINCT talep_id, teklif_id FROM bekleyen) b
                       JOIN satin_alma_siparis_satiri s ON s.talep_id = b.talep_id AND s.teklif_id = b.teklif_id
                       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
                       JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
                       LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = s.talep_id AND sk.para_birimi = q.para_birimi
                      GROUP BY b.talep_id, b.teklif_id, q.iskonto_yuzdesi, q.nakliye_dahil, q.nakliye, q.diger_masraf, q.para_birimi, q.kur, sk.kur) x) AS "acikSiparisTutari"`))!;
}

// Yukarıdaki geciken ve bu hafta gelecek sayılarının siparişleri; ikisi aynı kümeden okunur.
const EN_COK_TESLIM = 20;
export const yakinTeslimler = (db: Db, enCok = EN_COK_TESLIM): Promise<{ id: number; no: string; termin: string }[]> => db.sorgu(
  `SELECT id, no, termin::text AS termin FROM (${ACIK_SIPARIS_TERMINI_SQL}) x WHERE termin <= current_date + 6 ORDER BY x.termin, no, id LIMIT $1`, [enCok]);

// Karar tarihi sunucunun günüdür (B-001).
export async function bugun(db: Db): Promise<string> {
  const satir = await db.tek<{ bugun: string }>('SELECT current_date::text AS bugun');
  if (satir === null) throw new Error('current_date okunamadı');
  return satir.bugun;
}

export async function teklifVarMi(db: Db, talepId: string, teklifId: string): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM satin_alma_teklif WHERE talep_id = $1 AND id = $2) AS var', [talepId, teklifId]))?.var ?? false;
}

export async function siparisSatiriVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM satin_alma_siparis_satiri WHERE id = $1) AS var', [id]))?.var ?? false;
}

// Kart #1124 (SAT-74): siparişin KDV hariç toplamı (teklif toplamı formülü, sipariş satırlarının miktarıyla; kalem bazlı kararda
// yalnız bu tedarikçiye düşen kalemler), avans ve kalan tutarı, vade günü ve tarihleri. numeric ile hesaplanır.
// 2417: partiler mal kabul günü başına net teslim edilen malın sipariş malına oranı (satır fiyatı ve iskontosuyla), gün sırasıyla;
// geri alınan teslimin günü eksi paydır (kural son partilerden düşer).
export interface SiparisOdemeKosulu {
  teklifId: string; toplam: string; avans: string; kalan: string; vadeGun: number; siparisTarihi: string | null; beklenenTeslim: string | null; malKabul: string | null; kdvOrani: string | null;
  vadeBaslangici: 'teslim' | 'siparis'; partiler: { gun: string; oran: string }[]; tamTeslim: boolean;
  // 2472: kalanı kapatılmış (Logo kapatma durumu dolu) siparişin gerçekleşen değeri kuralda hesaplanır; SQL satır değerlerini verir:
  // satırın genel iskontolu mal tutarı, sipariş miktarı ve net teslimi; masraf nakliye (hariçse) ve tedarikçiye ödenen masraf.
  // Satırın vadesi (boş: genel), kendi beklenen teslimi ve gün başına net teslimi; kalemlerin vadesi farklıysa plan bunlardan kurulur.
  kapali: boolean; masraf: string;
  satirlar: { mal: string; miktar: string; teslim: string; vadeGun: number | null; beklenenTeslim: string | null; partiler: { gun: string; miktar: string }[] }[];
  odemeYontemi: OdemeYontemi | null;
}
export function siparisOdemeKosullari(db: Db, talepId: string): Promise<SiparisOdemeKosulu[]> {
  return db.sorgu<SiparisOdemeKosulu>(
    `WITH t AS (
       SELECT o.teklif_id, round(
           COALESCE((SELECT sum(${satirTutari('ss', 'ts')}) FROM satin_alma_siparis_satiri ss
                       JOIN satin_alma_teklif_satiri ts ON ts.talep_id = ss.talep_id AND ts.teklif_id = ss.teklif_id AND ts.kalem_id = ss.kalem_id
                      WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id), 0)
           + ${TEKLIF_MASRAFI}, 2) AS toplam,
         q.avans_yuzdesi, q.vade_gun, q.odeme_yontemi, o.siparis_tarihi, o.logo_kapatma_durumu IS NOT NULL AS kapali,
         (SELECT COALESCE(json_agg(json_build_object(
                   'mal', ${satirTutari('ss', 'ts')}::text,
                   'miktar', ss.miktar::text,
                   'teslim', coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = ss.id), 0)::text,
                   'vadeGun', ts.vade_gun, 'beklenenTeslim', to_char(coalesce(ss.beklenen_teslim, o.beklenen_teslim), 'YYYY-MM-DD'),
                   'partiler', (SELECT coalesce(json_agg(json_build_object('gun', to_char(g.gun, 'YYYY-MM-DD'), 'miktar', g.miktar::text) ORDER BY g.gun), '[]'::json)
                      FROM (SELECT (x.zaman AT TIME ZONE 'Europe/Istanbul')::date AS gun, sum(x.miktar) AS miktar
                              FROM satin_alma_teslim x WHERE x.siparis_satiri_id = ss.id GROUP BY 1) g WHERE g.miktar <> 0)) ORDER BY ss.id), '[]'::json)
            FROM satin_alma_siparis_satiri ss
            JOIN satin_alma_teklif_satiri ts ON ts.talep_id = ss.talep_id AND ts.teklif_id = ss.teklif_id AND ts.kalem_id = ss.kalem_id
           WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id) AS satirlar,
         ${TEKLIF_MASRAFI}::text AS masraf, o.beklenen_teslim, o.kdv_orani, o.vade_baslangici,
         (SELECT COALESCE(json_agg(json_build_object('gun', to_char(p.gun, 'YYYY-MM-DD'), 'oran', round(p.deger / NULLIF(m.deger, 0), 6)::text) ORDER BY p.gun), '[]'::json)
            FROM (SELECT (x.zaman AT TIME ZONE 'Europe/Istanbul')::date AS gun, sum(x.miktar * ${etkin('ts', 'ss.miktar')} * (1 - COALESCE(ts.iskonto_yuzdesi, 0) / 100)) AS deger
                    FROM satin_alma_teslim x JOIN satin_alma_siparis_satiri ss ON ss.id = x.siparis_satiri_id
                    JOIN satin_alma_teklif_satiri ts ON ts.talep_id = ss.talep_id AND ts.teklif_id = ss.teklif_id AND ts.kalem_id = ss.kalem_id
                   WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id GROUP BY 1) p,
                 (SELECT sum(ss.miktar * ${etkin('ts', 'ss.miktar')} * (1 - COALESCE(ts.iskonto_yuzdesi, 0) / 100)) AS deger FROM satin_alma_siparis_satiri ss
                    JOIN satin_alma_teklif_satiri ts ON ts.talep_id = ss.talep_id AND ts.teklif_id = ss.teklif_id AND ts.kalem_id = ss.kalem_id
                   WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id) m
           WHERE p.deger <> 0 AND m.deger > 0) AS partiler,
         -- Teslimi bitti: kalanı kapatıldı ya da her satır net tam geldi.
         (o.logo_kapatma_durumu IS NOT NULL OR NOT EXISTS (SELECT 1 FROM satin_alma_siparis_satiri ss WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id
            AND coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = ss.id), 0) < ss.miktar)) AS tam_teslim,
         -- 2132-6: net teslimi kalan siparişin son mal kabul günü (tesis günü); geri alınmış teslim sayılmaz.
         (SELECT CASE WHEN sum(x.miktar) > 0 THEN (max(x.zaman) FILTER (WHERE x.miktar > 0) AT TIME ZONE 'Europe/Istanbul')::date END
            FROM satin_alma_teslim x JOIN satin_alma_siparis_satiri ss ON ss.id = x.siparis_satiri_id
           WHERE ss.talep_id = o.talep_id AND ss.teklif_id = o.teklif_id) AS mal_kabul
         FROM satin_alma_siparis o JOIN satin_alma_teklif q ON q.talep_id = o.talep_id AND q.id = o.teklif_id
        WHERE o.talep_id = $1)
     SELECT teklif_id AS "teklifId", toplam, round(toplam * avans_yuzdesi / 100, 2) AS avans, toplam - round(toplam * avans_yuzdesi / 100, 2) AS kalan,
            vade_gun AS "vadeGun", ${ISO('siparis_tarihi')} AS "siparisTarihi", ${ISO('beklenen_teslim')} AS "beklenenTeslim",
            ${ISO('mal_kabul')} AS "malKabul", kdv_orani::text AS "kdvOrani", vade_baslangici AS "vadeBaslangici", partiler, tam_teslim AS "tamTeslim",
            kapali, satirlar, masraf, odeme_yontemi AS "odemeYontemi"
       FROM t`, [talepId]);
}
// 2132-7: siparişin elle seçilen KDV oranı (boş: genel oran).
export async function siparisKdvOraniYaz(db: Db, talepId: string, teklifId: string, oran: string | null): Promise<void> {
  await db.sorgu('UPDATE satin_alma_siparis SET kdv_orani = $3 WHERE talep_id = $1 AND teklif_id = $2', [talepId, teklifId, oran]);
}

// ---- Kg fiyatı (SAT-77): yalnız eklenir. TL karşılığı çağıranın verdiği kurla (para birimi, kur dizileri); kuru olmayan boş.
export interface KgFiyatiOkuma {
  id: number; kaynak: KgFiyatiKaynagi | null; iptalEdildi: boolean;
  // Güvenlik E2: iptal edilen girişin iptal kaydı (gerekçe, kişi, zaman); iptal edilmemişse null.
  iptal: { gerekce: string; kisiId: number; zaman: string } | null;
  kaliteKodu: string; form: string | null; kgFiyati: string; paraBirimi: string; tryKgFiyati: string | null; talasKgFiyati: string | null;
  tryTalasKgFiyati: string | null; gecerlilik: string; aciklama: string; kisiId: number; zaman: string;
  islemKatsayisi: string | null; araciKatsayisi: string | null; etkinKgFiyati: string | null;
}
export type KgFiyatiKaynagi = 'tedarikci_teklifi' | 'piyasa' | 'son_alis';
// 2455-A: iptal satırı (iptal_edilen_id dolu) okunmaz; iptal edilen giriş güncelden düşer, geçmişte işaretli görünür.
const KG_IPTAL_EDILDI = 'EXISTS (SELECT 1 FROM satin_alma_kg_fiyati i WHERE i.iptal_edilen_id = f.id)';
const KG_FIYATI_SECIMI = `f.id, f.kaynak, ${KG_IPTAL_EDILDI} AS "iptalEdildi",
  (SELECT json_build_object('gerekce', i.aciklama, 'kisiId', i.kisi_id, 'zaman', ${ISO('i.zaman')}) FROM satin_alma_kg_fiyati i WHERE i.iptal_edilen_id = f.id) AS iptal,
  f.kalite_kodu AS "kaliteKodu", f.form, f.kg_fiyati::text AS "kgFiyati", f.para_birimi::text AS "paraBirimi",
  (round(f.kg_fiyati * k.kur, 4))::text AS "tryKgFiyati",
  f.talas_kg_fiyati::text AS "talasKgFiyati", (round(f.talas_kg_fiyati * k.kur, 4))::text AS "tryTalasKgFiyati", f.gecerlilik::text AS gecerlilik, f.aciklama, f.kisi_id AS "kisiId", ${ISO('f.zaman')} AS zaman,
  trim_scale(f.islem_katsayisi)::text AS "islemKatsayisi", trim_scale(f.araci_katsayisi)::text AS "araciKatsayisi",
  (round(f.kg_fiyati * f.islem_katsayisi * f.araci_katsayisi, 4))::text AS "etkinKgFiyati"`;
const KG_KURU = 'LEFT JOIN unnest($1::text[], $2::numeric[]) AS k(para_birimi, kur) ON k.para_birimi = f.para_birimi::text';
export interface KurDizisi { paraBirimleri: string[]; kurlar: string[] }
// Kalite + form başına geçerlilik günü bugünü geçmemiş en son giriş; aynı günde sonra girilen kazanır.
// Gün verilirse o gün geçerli olan giriş (stok değerinin ay sonu serisi, 1382 d).
export function guncelKgFiyatlari(db: Db, kur: KurDizisi, gun: string | null = null): Promise<KgFiyatiOkuma[]> {
  return db.sorgu<KgFiyatiOkuma>(
    `SELECT ${KG_FIYATI_SECIMI} FROM (
       SELECT DISTINCT ON (kalite_kodu, form) * FROM satin_alma_kg_fiyati g
        WHERE g.gecerlilik <= coalesce($3::date, current_date) AND g.iptal_edilen_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM satin_alma_kg_fiyati i WHERE i.iptal_edilen_id = g.id)
        ORDER BY kalite_kodu, form, gecerlilik DESC, id DESC) f
       ${KG_KURU}
      ORDER BY f.kalite_kodu, f.form NULLS FIRST`,
    [kur.paraBirimleri, kur.kurlar, gun],
  );
}
export function kgFiyatiGecmisi(db: Db, kur: KurDizisi, kaliteKodu: string, form: string | null): Promise<KgFiyatiOkuma[]> {
  return db.sorgu<KgFiyatiOkuma>(
    `SELECT ${KG_FIYATI_SECIMI} FROM satin_alma_kg_fiyati f ${KG_KURU}
      WHERE f.kalite_kodu = $3 AND f.form IS NOT DISTINCT FROM $4::text AND f.iptal_edilen_id IS NULL ORDER BY f.gecerlilik DESC, f.id DESC`,
    [kur.paraBirimleri, kur.kurlar, kaliteKodu, form],
  );
}
export interface KgFiyatiYazimi { kaliteKodu: string; form: string | null; kgFiyati: string; talasKgFiyati: string | null; paraBirimi: string;
  gecerlilik: string; aciklama: string; islemKatsayisi: string | null; araciKatsayisi: string | null; kaynak: KgFiyatiKaynagi | null;
}
export async function kgFiyatlariEkle(db: Db, kisiId: number, satirlar: readonly KgFiyatiYazimi[]): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_kg_fiyati (kalite_kodu, form, kg_fiyati, para_birimi, gecerlilik, aciklama, talas_kg_fiyati, islem_katsayisi, araci_katsayisi, kaynak, kisi_id)
     SELECT a, b, c, d, e, f, g, h, i, j, $11::int
       FROM unnest($1::text[], $2::text[], $3::numeric[], $4::text[], $5::date[], $6::text[], $7::numeric[], $8::numeric[], $9::numeric[], $10::text[])
            WITH ORDINALITY AS x(a, b, c, d, e, f, g, h, i, j, sira)
      ORDER BY sira`,
    [satirlar.map((s) => s.kaliteKodu), satirlar.map((s) => s.form), satirlar.map((s) => s.kgFiyati), satirlar.map((s) => s.paraBirimi),
      satirlar.map((s) => s.gecerlilik), satirlar.map((s) => s.aciklama), satirlar.map((s) => s.talasKgFiyati),
      satirlar.map((s) => s.islemKatsayisi), satirlar.map((s) => s.araciKatsayisi), satirlar.map((s) => s.kaynak), kisiId],
  );
}
// 2455-A: iptal yeni satırdır (tablo yalnız eklenir): kalite ve form iptal edilenden, geçerlilik bugün, gerekçe açıklamada.
// İptal edilen satır kilitlenir; iptal satırı ya da zaten iptal edilmiş satır için null döner (ikincisi benzersiz dizinle de korunur).
export type KgIptalSonucu = 'yok' | 'iptal-satiri' | 'zaten-iptal' | 'tamam';
export async function kgFiyatiIptalEt(db: Db, id: number, kisiId: number, gerekce: string): Promise<KgIptalSonucu> {
  const r = await db.tek<{ iptalSatiri: boolean; iptalEdildi: boolean }>(
    `SELECT f.iptal_edilen_id IS NOT NULL AS "iptalSatiri", ${KG_IPTAL_EDILDI} AS "iptalEdildi" FROM satin_alma_kg_fiyati f WHERE f.id = $1 FOR UPDATE`, [id]);
  if (r === null) return 'yok';
  if (r.iptalSatiri) return 'iptal-satiri';
  if (r.iptalEdildi) return 'zaten-iptal';
  await db.sorgu(
    `INSERT INTO satin_alma_kg_fiyati (kalite_kodu, form, gecerlilik, aciklama, iptal_edilen_id, kisi_id)
     SELECT kalite_kodu, form, current_date, $3, id, $2 FROM satin_alma_kg_fiyati WHERE id = $1`, [id, kisiId, gerekce]);
  return 'tamam';
}
// 2455-A son alış: teslimi olan malzeme numaraları (karttan kalite ve form, satın almadan fiyat okunur).
export async function teslimliMalzemeNolari(db: Db): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT DISTINCT ${ALTERNATIF_KARTI('s')} AS no FROM satin_alma_teslim m ${TESLIM_FIYATI_BAGI} WHERE m.miktar > 0 AND ${ALTERNATIF_KARTI('s')} IS NOT NULL ORDER BY 1`)).map((r) => r.no);
}

// ---- 533 a: tedarik termini (malzeme başına tek satır). Planın gereken tarihi sürümü artırmaz: plan her kayıtta tam listeyi
// yazar, sürüm artsaydı açık termin girişleri 409'a düşerdi. Sürüm ve güncelleme yalnız termin girişini izler.
export interface TedarikTerminiOkuma {
  malzemeNo: number; termin: string | null; gerekenTarih: string | null; aciklama: string; surum: number; kisiId: number | null; guncelleme: string;
}
const TERMIN_SECIMI = `malzeme_no AS "malzemeNo", termin, gereken_tarih AS "gerekenTarih", aciklama, surum, kisi_id AS "kisiId",
  ${ISO('guncelleme')} AS guncelleme`;
// nolar null: termini ya da gereken tarihi dolu bütün satırlar (ekran listesi).
export function tedarikTerminleriOku(db: Db, nolar: readonly number[] | null): Promise<TedarikTerminiOkuma[]> {
  return nolar === null
    ? db.sorgu<TedarikTerminiOkuma>(`SELECT ${TERMIN_SECIMI} FROM satin_alma_tedarik_termini
        WHERE termin IS NOT NULL OR gereken_tarih IS NOT NULL ORDER BY gereken_tarih NULLS LAST, termin NULLS LAST, malzeme_no`)
    : db.sorgu<TedarikTerminiOkuma>(`SELECT ${TERMIN_SECIMI} FROM satin_alma_tedarik_termini WHERE malzeme_no = ANY($1::int[]) ORDER BY malzeme_no`, [[...nolar]]);
}
export interface TedarikTerminiYazimi { malzemeNo: number; termin: string | null; aciklama: string }
export function tedarikTerminiEkle(db: Db, y: TedarikTerminiYazimi, kisiId: number): Promise<TedarikTerminiOkuma | null> {
  return db.tek<TedarikTerminiOkuma>(
    `INSERT INTO satin_alma_tedarik_termini (malzeme_no, termin, aciklama, kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (malzeme_no) DO NOTHING RETURNING ${TERMIN_SECIMI}`, [y.malzemeNo, y.termin, y.aciklama, kisiId]);
}
export function tedarikTerminiGuncelle(db: Db, y: TedarikTerminiYazimi, surum: number, kisiId: number): Promise<TedarikTerminiOkuma | null> {
  return db.tek<TedarikTerminiOkuma>(
    `UPDATE satin_alma_tedarik_termini SET termin = $2, aciklama = $3, kisi_id = $4, surum = surum + 1, guncelleme = now()
      WHERE malzeme_no = $1 AND surum = $5 RETURNING ${TERMIN_SECIMI}`, [y.malzemeNo, y.termin, y.aciklama, kisiId, surum]);
}
export async function tedarikTerminiVarMi(db: Db, malzemeNo: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_tedarik_termini WHERE malzeme_no = $1', [malzemeNo])) !== null;
}
// Listede olmayanın gereken tarihi boşalır (plan artık istemiyor); aynı tarih yeniden yazılmaz.
export async function gerekenTarihleriYaz(db: Db, ihtiyaclar: readonly { malzemeNo: number; gerekenTarih: string }[]): Promise<void> {
  const nolar = ihtiyaclar.map((i) => i.malzemeNo);
  await db.sorgu(`UPDATE satin_alma_tedarik_termini SET gereken_tarih = NULL WHERE gereken_tarih IS NOT NULL AND malzeme_no <> ALL($1::int[])`, [nolar]);
  if (ihtiyaclar.length === 0) return;
  await db.sorgu(
    `INSERT INTO satin_alma_tedarik_termini AS t (malzeme_no, gereken_tarih)
     SELECT * FROM unnest($1::int[], $2::date[])
     ON CONFLICT (malzeme_no) DO UPDATE SET gereken_tarih = EXCLUDED.gereken_tarih WHERE t.gereken_tarih IS DISTINCT FROM EXCLUDED.gereken_tarih`,
    [nolar, ihtiyaclar.map((i) => i.gerekenTarih)]);
}

// 898 a: fason ön talep. Bağlı iş emri: siparişi verilmiş ya da iptal olmayan bir talebin kaleminde olan.
export async function fasonBagliIsEmirleri(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  if (isEmriIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT k.is_emri_id AS id FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id
      WHERE k.is_emri_id = ANY($1::int[]) AND t.durum <> 'iptal'
     UNION SELECT s.is_emri_id FROM satin_alma_siparis_satiri s WHERE s.is_emri_id = ANY($1::int[])`,
    [isEmriIdleri],
  );
  return new Set(satirlar.map((r) => r.id));
}
// Aynı fason adımı iki talep aynı anda bağlamasın: bağ denetimi ile yazma arası iş emri başına sıralanır.
export async function fasonBagKilidi(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  for (const id of [...new Set(isEmriIdleri)].sort((a, b) => a - b)) await islemKilidiAl(db, 'satin-alma-fason-bag', id);
}
// 3429-3 F3: satış siparişi kalemine bağlı talepler. `iptal` dışındaki talep kalemi bağı tutar (ön talep düşmez, sipariş kalemi kilitli);
// açık talep (iptal ya da teslim alınmış olmayan) siparişin iptalini durdurur. Güncelleme grubunda yalnız bağı taşıyan kalem sayılır.
export function satisSatiriTalepleri(db: Db, satirIdleri: readonly number[]): Promise<{ satirId: number; no: string; durum: string }[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT k.satis_siparis_satiri_id AS "satirId", t.no, t.durum FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id
      WHERE k.satis_siparis_satiri_id = ANY($1::int[]) AND t.durum <> 'iptal' ORDER BY t.no`,
    [[...satirIdleri]],
  );
}
// Aynı satış kalemini iki talep aynı anda bağlamasın: bağ denetimi ile yazma arası kalem başına sıralanır.
export async function satisBagKilidi(db: Db, satirIdleri: readonly number[]): Promise<void> {
  for (const id of [...new Set(satirIdleri)].sort((a, b) => a - b)) await islemKilidiAl(db, 'satin-alma-satis-bag', id);
}
export interface OnTalepYoksaySatiri { id: number; isEmriId: number; neden: string; kisiId: number; zaman: string }
export function fasonYoksaylari(db: Db): Promise<OnTalepYoksaySatiri[]> {
  return db.sorgu<OnTalepYoksaySatiri>(
    `SELECT id, is_emri_id AS "isEmriId", neden, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM satin_alma_on_talep_yoksay WHERE kaynak = 'fason' ORDER BY zaman DESC, id DESC`,
  );
}
// Aynı iş emri ikinci kez yoksayılırsa ilk karar kalır.
export async function fasonYoksayEkle(db: Db, g: { isEmriId: number; neden: string; kisiId: number }): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_on_talep_yoksay (kaynak, is_emri_id, neden, kisi_id) VALUES ('fason', $1, $2, $3) ON CONFLICT (is_emri_id) DO NOTHING`,
    [g.isEmriId, g.neden, g.kisiId],
  );
}
export async function onTalepYoksaySil(db: Db, id: number): Promise<boolean> {
  return (await db.tek('DELETE FROM satin_alma_on_talep_yoksay WHERE id = $1 RETURNING id', [id])) !== null;
}
// satisSiparisSatiriId (3429-3 F3): kalem satış siparişinin "Satın al" kaleminden açıldı; isteğe bağlı, yazılmazsa boş.
export interface KalemBagSatiri { kalemId: string; uygulananMalzemeNo: number | null; isEmriId: number | null; dieId: number | null; satisSiparisSatiriId?: number | null }
export async function kalemBaglariYaz(db: Db, talepId: string, baglar: readonly KalemBagSatiri[]): Promise<void> {
  if (baglar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi k SET uygulanan_malzeme_no = b.uygulanan, is_emri_id = b.is_emri, die_id = b.die, satis_siparis_satiri_id = b.satis
       FROM unnest($2::uuid[], $3::int[], $4::int[], $5::int[], $6::int[]) AS b(id, uygulanan, is_emri, die, satis) WHERE k.talep_id = $1 AND k.id = b.id`,
    [talepId, baglar.map((b) => b.kalemId), baglar.map((b) => b.uygulananMalzemeNo), baglar.map((b) => b.isEmriId), baglar.map((b) => b.dieId),
      baglar.map((b) => b.satisSiparisSatiriId ?? null)],
  );
}
// 3437: kalemin kabul sınırı (yalnız kartlı kalem); null sınır sütunları boşaltır (zarfın tamamı).
export async function kalemKabulleriYaz(db: Db, talepId: string, kabuller: readonly { kalemId: string; kabul: KabulSiniri | null }[]): Promise<void> {
  if (kabuller.length === 0) return;
  const k = kabuller.map((x) => x.kabul);
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi k SET yalniz_ayni = b.ayni, sartli_kabul = b.sartli,
            kabul_kaliteleri = CASE WHEN b.kalite IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(b.kalite)) END,
            kabul_durumlari = CASE WHEN b.durum IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(b.durum)) END,
            kabul_pay_mm = b.pay
       FROM unnest($2::uuid[], $3::boolean[], $4::boolean[], $5::jsonb[], $6::jsonb[], $7::numeric[]) AS b(id, ayni, sartli, kalite, durum, pay)
      WHERE k.talep_id = $1 AND k.id = b.id`,
    [talepId, kabuller.map((x) => x.kalemId), k.map((x) => x?.yalnizAyni ?? false), k.map((x) => x?.sartliKabul ?? false),
      k.map((x) => (x?.kaliteler == null ? null : JSON.stringify(x.kaliteler))), k.map((x) => (x?.durumlar == null ? null : JSON.stringify(x.durumlar))),
      k.map((x) => x?.payMm ?? null)],
  );
}
export interface KalemKabulSatiri { kalemId: string; yalnizAyni: boolean; sartliKabul: boolean; kaliteler: string[] | null; durumlar: string[] | null; payMm: number | null }
export function kalemKabulleriOku(db: Db, talepIdleri: readonly string[]): Promise<KalemKabulSatiri[]> {
  return db.sorgu(
    `SELECT id AS "kalemId", yalniz_ayni AS "yalnizAyni", sartli_kabul AS "sartliKabul", kabul_kaliteleri AS kaliteler, kabul_durumlari AS durumlar,
            kabul_pay_mm::float8 AS "payMm"
       FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) AND katalog_id IS NOT NULL`,
    [talepIdleri],
  );
}
// 3593: kalemde işaretli alternatif kartları, işaretlendiği hâliyle (ad, tür, özet); sıra işaretleme sırasıdır.
export interface KalemAlternatifKartiSatiri { talepId: string; kalemId: string; setId: number | null; ad: string; tur: 'tam' | 'ust' | 'sartli'; ozet: string }
export function kalemAlternatifKartlariOku(db: Db, talepIdleri: readonly string[]): Promise<KalemAlternatifKartiSatiri[]> {
  return db.sorgu(
    `SELECT talep_id AS "talepId", kalem_id AS "kalemId", set_id AS "setId", ad, tur, ozet
       FROM satin_alma_talep_kalemi_alternatif_karti WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, kalem_id, sira`,
    [talepIdleri],
  );
}
// Gönderilen kalemlerin işaretleri baştan yazılır (boş liste işaretleri kaldırır); listede olmayan kalem değişmez.
export async function kalemAlternatifKartlariYaz(
  db: Db, talepId: string, kalemler: readonly { kalemId: string; kartlar: readonly { setId: number | null; ad: string; tur: string; ozet: string }[] }[],
): Promise<void> {
  if (kalemler.length === 0) return;
  await db.sorgu('DELETE FROM satin_alma_talep_kalemi_alternatif_karti WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])', [talepId, kalemler.map((x) => x.kalemId)]);
  const satirlar = kalemler.flatMap((x) => x.kartlar.map((k, i) => ({ kalemId: x.kalemId, sira: i + 1, ...k })));
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO satin_alma_talep_kalemi_alternatif_karti (talep_id, kalem_id, sira, set_id, ad, tur, ozet)
     SELECT $1, b.kalem, b.sira, b.set_id, b.ad, b.tur, b.ozet FROM unnest($2::uuid[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[]) AS b(kalem, sira, set_id, ad, tur, ozet)`,
    [talepId, satirlar.map((x) => x.kalemId), satirlar.map((x) => x.sira), satirlar.map((x) => x.setId), satirlar.map((x) => x.ad), satirlar.map((x) => x.tur), satirlar.map((x) => x.ozet)],
  );
}
// Talepteki kalem sırasıyla: sıra burada verilir, PostgreSQL ORDER BY olmadan sıra garantisi vermez (kalem bağları ekranda bu sırayla).
export function kalemBaglariOku(db: Db, talepIdleri: readonly string[]): Promise<(KalemBagSatiri & { talepId: string })[]> {
  return db.sorgu(
    `SELECT talep_id AS "talepId", id AS "kalemId", uygulanan_malzeme_no AS "uygulananMalzemeNo", is_emri_id AS "isEmriId", die_id AS "dieId",
            satis_siparis_satiri_id AS "satisSiparisSatiriId"
       FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[])
        AND (uygulanan_malzeme_no IS NOT NULL OR is_emri_id IS NOT NULL OR die_id IS NOT NULL OR satis_siparis_satiri_id IS NOT NULL)
      ORDER BY talep_id, sira`,
    [talepIdleri],
  );
}

// 4898: kalemin emri (KALEM_EMRI) ve fason iş emri; ikisi de olmayan kalem dönmez.
export function kalemEmirBaglariOku(db: Db, talepIdleri: readonly string[]): Promise<{ kalemId: string; emirId: number | null; isEmriId: number | null }[]> {
  return db.sorgu(
    `SELECT k.id AS "kalemId", ${KALEM_EMRI} AS "emirId", k.is_emri_id AS "isEmriId"
       FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE k.talep_id = ANY($1::uuid[]) AND (${KALEM_EMRI} IS NOT NULL OR k.is_emri_id IS NOT NULL) ORDER BY k.talep_id, k.sira`,
    [talepIdleri],
  );
}
// 4898: emre ya da emrin fason adımına bağlı, iptal edilmemiş talepler. Teslimi tamamlanan talep de gelir; onu çağıran ayıklar.
export function emreBagliTalepler(db: Db, emirId: number, isEmriIdleri: readonly number[]): Promise<{ id: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT t.id FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE t.durum <> 'iptal' AND (${KALEM_EMRI} = $1 OR k.is_emri_id = ANY($2::int[])) ORDER BY t.id`,
    [emirId, isEmriIdleri],
  );
}

// 3462 a: kalemin kendi termini ve emri (yalnız talepten farklıysa doludur, kalemTerminEmriTuret). Okuma yalnız dolu satırları döner.
export function kalemTerminEmirleriOku(db: Db, talepIdleri: readonly string[]): Promise<{ talepId: string; kalemId: string; ihtiyacTarihi: string | null; uretimEmriId: number | null }[]> {
  return db.sorgu(
    `SELECT talep_id AS "talepId", id AS "kalemId", to_char(ihtiyac_tarihi, 'YYYY-MM-DD') AS "ihtiyacTarihi", uretim_emri_id AS "uretimEmriId"
       FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) AND (ihtiyac_tarihi IS NOT NULL OR uretim_emri_id IS NOT NULL)
      ORDER BY talep_id, sira`,
    [talepIdleri],
  );
}
export async function kalemTerminEmirleriYaz(db: Db, talepId: string, satirlar: readonly { kalemId: string; ihtiyacTarihi: string | null; uretimEmriId: number | null }[]): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi k SET ihtiyac_tarihi = b.tarih, uretim_emri_id = b.emir
       FROM unnest($2::uuid[], $3::date[], $4::int[]) AS b(id, tarih, emir) WHERE k.talep_id = $1 AND k.id = b.id`,
    [talepId, satirlar.map((x) => x.kalemId), satirlar.map((x) => x.ihtiyacTarihi), satirlar.map((x) => x.uretimEmriId)],
  );
}
// 4680: "Emre rezerve et" işareti kaldırılmış kalemler; işaretli kalem (varsayılan) dönmez.
export function rezerveEdilmeyenKalemler(db: Db, talepIdleri: readonly string[]): Promise<{ talepId: string; kalemId: string }[]> {
  return db.sorgu(
    'SELECT talep_id AS "talepId", id AS "kalemId" FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) AND NOT emre_rezerve ORDER BY talep_id, sira',
    [talepIdleri],
  );
}
export async function kalemRezerveSecimleriYaz(db: Db, talepId: string, satirlar: readonly { kalemId: string; emreRezerve: boolean }[]): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi k SET emre_rezerve = b.rezerve
       FROM unnest($2::uuid[], $3::boolean[]) AS b(id, rezerve) WHERE k.talep_id = $1 AND k.id = b.id`,
    [talepId, satirlar.map((x) => x.kalemId), satirlar.map((x) => x.emreRezerve)],
  );
}

// 4441 a madde 7: Teklif Talep Formu'nun kalem bilgisi; ikisi de boş kalem dönmez.
export function kalemFormBilgileriOku(db: Db, talepIdleri: readonly string[]): Promise<{ talepId: string; kalemId: string; istenenTeslim: string | null; aciklama: string | null }[]> {
  return db.sorgu(
    `SELECT talep_id AS "talepId", id AS "kalemId", to_char(form_istenen_teslim, 'YYYY-MM-DD') AS "istenenTeslim", form_aciklama AS aciklama
       FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) AND (form_istenen_teslim IS NOT NULL OR form_aciklama IS NOT NULL)
      ORDER BY talep_id, sira`,
    [talepIdleri],
  );
}
// Boş açıklama NULL yazılır (kısıt boş metni reddeder). Dönen sayı yazılan kalem sayısıdır; talepte olmayan kalem yazılmaz.
export async function kalemFormBilgileriYaz(db: Db, talepId: string, satirlar: readonly { kalemId: string; istenenTeslim: string | null; aciklama: string }[]): Promise<number> {
  const r = await db.sorgu<{ id: string }>(
    `UPDATE satin_alma_talep_kalemi k SET form_istenen_teslim = b.tarih, form_aciklama = NULLIF(b.aciklama, '')
       FROM unnest($2::uuid[], $3::date[], $4::text[]) AS b(id, tarih, aciklama) WHERE k.talep_id = $1 AND k.id = b.id RETURNING k.id`,
    [talepId, satirlar.map((x) => x.kalemId), satirlar.map((x) => x.istenenTeslim), satirlar.map((x) => x.aciklama)],
  );
  return r.length;
}

// 2428: dış işlem emrine bağlı talep kalemleri. Emre bağlı belgede bağ kalemin die_id'si ya da (DIE'den önce açılmış talepte) is_emri_id'sidir.
export interface DieTalepKalemi { talepId: string; talepNo: string; kalemId: string; ad: string; miktar: string | null; birim: string; durum: TalepDurumu }
export function dieTalepKalemleri(db: Db, dieId: number, isEmriId: number | null): Promise<DieTalepKalemi[]> {
  return db.sorgu(
    `SELECT k.talep_id AS "talepId", t.no AS "talepNo", k.id AS "kalemId", k.ad, k.miktar::text AS miktar, k.birim, t.durum
       FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id
      WHERE k.die_id = $1 OR ($2::int IS NOT NULL AND k.is_emri_id = $2)
      ORDER BY t.olusturma, t.id, k.sira`,
    [dieId, isEmriId],
  );
}
// Sipariş satırının DIE'si kalemden okunur (sipariş satırında DIE sütunu yok); emre bağlı satır is_emri_id'siyle de gelir.
export interface DieSiparisSatiri { id: number; talepId: string; siparisNo: string | null; miktar: string; birim: string; tedarikciAdi: string | null }
export function dieSiparisSatirlari(db: Db, dieId: number, isEmriId: number | null): Promise<DieSiparisSatiri[]> {
  return db.sorgu(
    `SELECT s.id, s.talep_id AS "talepId", nullif(p.siparis_no, '') AS "siparisNo", s.miktar::text AS miktar, s.birim,
            nullif(q.tedarikci_adi, '') AS "tedarikciAdi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      WHERE k.die_id = $1 OR ($2::int IS NOT NULL AND s.is_emri_id = $2)
      ORDER BY s.id`,
    [dieId, isEmriId],
  );
}
// Parti belgelerinin sipariş satırı: belge başına en son, iptal olmayan talepten.
export function dieSiparisSatirIdleri(db: Db, dieIdleri: readonly number[]): Promise<{ dieId: number; id: number }[]> {
  if (dieIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT ON (k.die_id) k.die_id AS "dieId", s.id
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_talep t ON t.id = s.talep_id AND t.durum <> 'iptal'
      WHERE k.die_id = ANY($1::int[])
      ORDER BY k.die_id, s.id DESC`,
    [dieIdleri],
  );
}

// 1105 a: kart kopyası henüz alınmamış sipariş satırları (kartlı kalemler); kopyası olan ve kartsız kalem dönmez.
export function kopyasizSiparisSatirlari(db: Db, talepId: string): Promise<{ satirId: number; malzemeNo: number }[]> {
  return db.sorgu(
    `SELECT ss.id AS "satirId", ${ALTERNATIF_KARTI('ss')} AS "malzemeNo"
       FROM satin_alma_siparis_satiri ss
       JOIN satin_alma_talep_kalemi k ON k.talep_id = ss.talep_id AND k.id = ss.kalem_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_siparis_kart_kopyasi kk ON kk.siparis_satiri_id = ss.id
      WHERE ss.talep_id = $1 AND kk.siparis_satiri_id IS NULL`, [talepId]);
}
export async function kartKopyalariniYaz(db: Db, satirlar: readonly { satirId: number; malzemeNo: number; kartSurumu: number; ayrinti: object }[]): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO satin_alma_siparis_kart_kopyasi (siparis_satiri_id, malzeme_no, kart_surumu, ayrinti)
     SELECT * FROM unnest($1::int[], $2::int[], $3::int[], $4::jsonb[]) ON CONFLICT (siparis_satiri_id) DO NOTHING`,
    [satirlar.map((x) => x.satirId), satirlar.map((x) => x.malzemeNo), satirlar.map((x) => x.kartSurumu), satirlar.map((x) => JSON.stringify(x.ayrinti))]);
}
export interface KartKopyasiSatiri { kalemId: string; teklifId: string; malzemeNo: number; kartSurumu: number; ayrinti: Record<string, unknown>; zaman: string }
export function kartKopyalariOku(db: Db, talepId: string): Promise<KartKopyasiSatiri[]> {
  return db.sorgu(
    `SELECT ss.kalem_id AS "kalemId", ss.teklif_id AS "teklifId", kk.malzeme_no AS "malzemeNo", kk.kart_surumu AS "kartSurumu", kk.ayrinti,
            ${ISO('kk.zaman')} AS zaman
       FROM satin_alma_siparis_kart_kopyasi kk JOIN satin_alma_siparis_satiri ss ON ss.id = kk.siparis_satiri_id
      WHERE ss.talep_id = $1 ORDER BY ss.id`, [talepId]);
}
// 3121: sipariş satırlarının kart kopyası, talepler toplu (merkezin sipariş tablosu sütunları).
export function kartKopyalariToplu(db: Db, talepIdleri: readonly string[]): Promise<{ talepId: string; kalemId: string; teklifId: string; ayrinti: Record<string, unknown> }[]> {
  return db.sorgu(
    `SELECT ss.talep_id AS "talepId", ss.kalem_id AS "kalemId", ss.teklif_id AS "teklifId", kk.ayrinti
       FROM satin_alma_siparis_kart_kopyasi kk JOIN satin_alma_siparis_satiri ss ON ss.id = kk.siparis_satiri_id
      WHERE ss.talep_id = ANY($1::uuid[]) ORDER BY ss.id`, [talepIdleri]);
}
// 898 a, Dal 2: planın malzeme eksiği. Plan canlıya alınınca tam liste yazılır; listede olmayan satır silinir, aynı satır yeniden yazılmaz.
// 4216 A: dagilim eksiğin emir kırılımıdır (plan yazar); eski satırda boştur.
export interface PlanEmirPayi { emirId: number; emirNo: string; miktar: number; gerekenTarih: string }
export interface PlanIhtiyaciSatiri {
  malzemeNo: number; miktar: string; gerekenTarih: string; emirler: string[]; dagilim: PlanEmirPayi[]; stokBilinmiyor: boolean; hazirParca?: number;
}
export interface PlanIhtiyaciYazimi {
  malzemeNo: number; miktar: number; gerekenTarih: string; emirler: readonly string[]; dagilim?: readonly PlanEmirPayi[]; stokBilinmiyor: boolean;
  // 5151: yalnız okunurken gösterilir, tabloya yazılmaz.
  hazirParca?: number;
}
export async function planIhtiyaclariYaz(db: Db, l: readonly PlanIhtiyaciYazimi[]): Promise<void> {
  const nolar = l.map((x) => x.malzemeNo);
  await db.sorgu('DELETE FROM satin_alma_plan_ihtiyaci WHERE malzeme_no <> ALL($1::int[])', [nolar]);
  if (l.length === 0) return;
  await db.sorgu(
    `INSERT INTO satin_alma_plan_ihtiyaci AS p (malzeme_no, miktar, gereken_tarih, emirler, dagilim, stok_bilinmiyor)
     SELECT n, m, g, ARRAY(SELECT jsonb_array_elements_text(e)), d, b
       FROM unnest($1::int[], $2::numeric[], $3::date[], $4::jsonb[], $5::jsonb[], $6::bool[]) AS x(n, m, g, e, d, b)
     ON CONFLICT (malzeme_no) DO UPDATE SET miktar = EXCLUDED.miktar, gereken_tarih = EXCLUDED.gereken_tarih, emirler = EXCLUDED.emirler,
       dagilim = EXCLUDED.dagilim, stok_bilinmiyor = EXCLUDED.stok_bilinmiyor, zaman = now()
     WHERE (p.miktar, p.gereken_tarih, p.emirler, p.dagilim, p.stok_bilinmiyor)
       IS DISTINCT FROM (EXCLUDED.miktar, EXCLUDED.gereken_tarih, EXCLUDED.emirler, EXCLUDED.dagilim, EXCLUDED.stok_bilinmiyor)`,
    [nolar, l.map((x) => x.miktar), l.map((x) => x.gerekenTarih), l.map((x) => JSON.stringify(x.emirler)),
      l.map((x) => JSON.stringify((x.dagilim ?? []).map((d) => ({ emirId: d.emirId, emirNo: d.emirNo, miktar: d.miktar, gerekenTarih: d.gerekenTarih })))),
      l.map((x) => x.stokBilinmiyor)],
  );
}
// 4321 (D2): plan ihtiyacının gereken tarih izi. Yalnız plan ihtiyacı yazılırken çağrılır; planın istemediği malzemenin satırı gider,
// tarihi değişen satırda eski "son" "önceki" olur, değişmeyen satıra dokunulmaz. D3: bu yazımda tarihi değişen satırlar döner
// (ilk görülen dönmez); bugunBildirildi bildirimin günde bir sınırı içindir (Risk k5, tesis günü current_date).
export interface IhtiyacIziDegisimi { malzemeNo: number; sonGereken: string; oncekiGereken: string; bugunBildirildi: boolean }
export async function ihtiyacIziniYaz(db: Db, l: readonly { malzemeNo: number; gerekenTarih: string }[]): Promise<IhtiyacIziDegisimi[]> {
  const nolar = l.map((x) => x.malzemeNo);
  await db.sorgu('DELETE FROM satin_alma_ihtiyac_izi WHERE malzeme_no <> ALL($1::int[])', [nolar]);
  if (l.length === 0) return [];
  return db.sorgu<IhtiyacIziDegisimi>(
    `WITH y AS (
       INSERT INTO satin_alma_ihtiyac_izi AS i (malzeme_no, son_gereken)
       SELECT * FROM unnest($1::int[], $2::date[])
       ON CONFLICT (malzeme_no) DO UPDATE SET onceki_gereken = i.son_gereken, son_gereken = EXCLUDED.son_gereken, degisim_zamani = now()
       WHERE i.son_gereken <> EXCLUDED.son_gereken
       RETURNING i.malzeme_no, i.son_gereken, i.onceki_gereken, i.son_bildirilen)
     SELECT malzeme_no AS "malzemeNo", to_char(son_gereken, 'YYYY-MM-DD') AS "sonGereken", to_char(onceki_gereken, 'YYYY-MM-DD') AS "oncekiGereken",
            coalesce(son_bildirilen::date = current_date, false) AS "bugunBildirildi"
       FROM y WHERE onceki_gereken IS NOT NULL ORDER BY malzeme_no`,
    [nolar, l.map((x) => x.gerekenTarih)],
  );
}
export async function ihtiyacBildirildiIsaretle(db: Db, nolar: readonly number[]): Promise<void> {
  await db.sorgu('UPDATE satin_alma_ihtiyac_izi SET son_bildirilen = now() WHERE malzeme_no = ANY($1::int[])', [nolar]);
}
export interface IhtiyacIziSatiri { malzemeNo: number; sonGereken: string; oncekiGereken: string | null; degisim: Date }
export function ihtiyacIzleriOku(db: Db): Promise<IhtiyacIziSatiri[]> {
  return db.sorgu<IhtiyacIziSatiri>(
    `SELECT malzeme_no AS "malzemeNo", to_char(son_gereken, 'YYYY-MM-DD') AS "sonGereken", to_char(onceki_gereken, 'YYYY-MM-DD') AS "oncekiGereken",
            degisim_zamani AS degisim
       FROM satin_alma_ihtiyac_izi WHERE onceki_gereken IS NOT NULL`,
  );
}
// 4890: son canlıya almadaki liste; arada giren malı ve sarfı bilmez, ihtiyaç göstermek için okunmaz (servis guncelPlanIhtiyaclari canlı plandan
// hesaplar). Yalnız testler ve kart izi içindir.
export function planIhtiyaclariOku(db: Db): Promise<PlanIhtiyaciSatiri[]> {
  return db.sorgu<PlanIhtiyaciSatiri>(
    `SELECT malzeme_no AS "malzemeNo", miktar::text AS miktar, to_char(gereken_tarih, 'YYYY-MM-DD') AS "gerekenTarih", emirler, dagilim,
            stok_bilinmiyor AS "stokBilinmiyor"
       FROM satin_alma_plan_ihtiyaci ORDER BY gereken_tarih, malzeme_no`,
  );
}
// Sipariş verilmemiş açık talepteki miktar, malzeme ve birim başına (siparişe geçen talep sipariş satırıyla sayılır).
// 2876 (Maliyet E1): güncelleme grubunda aynı ihtiyacın birden çok açık talebi olabilir; grubun yalnız en yeni açık talebi sayılır.
export function acikTalepMiktarlari(db: Db, malzemeNolar: readonly number[]): Promise<{ malzemeNo: number; birim: string; miktar: string }[]> {
  if (malzemeNolar.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH sayilan AS (
       SELECT DISTINCT ON (coalesce(guncellenen_talep_id, id)) id FROM satin_alma_talep
        WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')
        ORDER BY coalesce(guncellenen_talep_id, id), olusturma DESC, id DESC)
     SELECT c.malzeme_no AS "malzemeNo", k.birim, sum(k.miktar)::text AS miktar
       FROM satin_alma_talep_kalemi k JOIN sayilan t ON t.id = k.talep_id JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE c.malzeme_no = ANY($1::int[]) AND k.miktar IS NOT NULL AND k.satis_siparis_satiri_id IS NULL
      GROUP BY c.malzeme_no, k.birim`,
    [[...malzemeNolar]],
  );
}
// 4216 A: açık talep ve siparişin üretim emrine bağlı kısmı (KALEM_EMRI), malzeme, birim ve emir başına; plan ön talebi bu kısmı önce
// kendi emrinin payından düşer. Süzgeç acikTalepMiktarlari ve malzemeGelisleriOku ile aynıdır.
export interface EmirBagliMiktar { malzemeNo: number; birim: string; emirId: number; miktar: string }
export function emreBagliTalepMiktarlari(db: Db, malzemeNolar: readonly number[]): Promise<EmirBagliMiktar[]> {
  if (malzemeNolar.length === 0) return Promise.resolve([]);
  return db.sorgu<EmirBagliMiktar>(
    `WITH sayilan AS (
       SELECT DISTINCT ON (coalesce(guncellenen_talep_id, id)) id FROM satin_alma_talep
        WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')
        ORDER BY coalesce(guncellenen_talep_id, id), olusturma DESC, id DESC)
     SELECT c.malzeme_no AS "malzemeNo", k.birim, ${KALEM_EMRI} AS "emirId", sum(k.miktar)::text AS miktar
       FROM satin_alma_talep_kalemi k JOIN sayilan s ON s.id = k.talep_id JOIN satin_alma_talep t ON t.id = k.talep_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE c.malzeme_no = ANY($1::int[]) AND k.miktar IS NOT NULL AND k.satis_siparis_satiri_id IS NULL AND ${KALEM_EMRI} IS NOT NULL
      GROUP BY c.malzeme_no, k.birim, ${KALEM_EMRI}`,
    [[...malzemeNolar]],
  );
}
export function emreBagliSiparisMiktarlari(db: Db, malzemeNolar: readonly number[]): Promise<EmirBagliMiktar[]> {
  if (malzemeNolar.length === 0) return Promise.resolve([]);
  return db.sorgu<EmirBagliMiktar>(
    `SELECT ${ALTERNATIF_KARTI('s')} AS "malzemeNo", s.birim, ${KALEM_EMRI} AS "emirId", sum(s.miktar - coalesce(m.toplam, 0))::text AS miktar
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE ${ALTERNATIF_KARTI('s')} = ANY($1::int[]) AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar
        AND k.satis_siparis_satiri_id IS NULL AND ${KALEM_EMRI} IS NOT NULL
      GROUP BY ${ALTERNATIF_KARTI('s')}, s.birim, ${KALEM_EMRI}`,
    [[...malzemeNolar]],
  );
}
// 5442: talepte emir seçilince önerilen malzeme için açık alımların tek tek satırları: verilen kartların ve verilen emirlere bağlı kalemlerin
// açık talebi ve siparişin gelmemiş kalanı. Süzgeç acikTalepMiktarlari ve malzemeGelisleriOku ile aynıdır; siparişe dönen talep yalnız
// siparişiyle gelir. `kartNo` alınan kart (alternatif verildiyse o), `istenenKartNo` kalemin kartı; kartsız kalemde ikisi de null.
export interface AcikAlimSatiri { tur: 'talep' | 'siparis'; no: string; kartNo: number | null; istenenKartNo: number | null; birim: string; emirId: number | null; miktar: string; termin: string | null }
export function acikAlimlar(db: Db, malzemeNolar: readonly number[], emirIdleri: readonly number[]): Promise<AcikAlimSatiri[]> {
  return db.sorgu<AcikAlimSatiri>(
    `WITH sayilan AS (
       SELECT DISTINCT ON (coalesce(guncellenen_talep_id, id)) id FROM satin_alma_talep
        WHERE durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')
        ORDER BY coalesce(guncellenen_talep_id, id), olusturma DESC, id DESC)
     SELECT 'talep' AS tur, t.no, c.malzeme_no AS "kartNo", c.malzeme_no AS "istenenKartNo", k.birim, ${KALEM_EMRI} AS "emirId", k.miktar::text AS miktar, NULL AS termin
       FROM satin_alma_talep_kalemi k JOIN sayilan s ON s.id = k.talep_id JOIN satin_alma_talep t ON t.id = k.talep_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE k.miktar IS NOT NULL AND k.satis_siparis_satiri_id IS NULL AND k.is_emri_id IS NULL AND k.uygulanan_malzeme_no IS NULL
        AND (c.malzeme_no = ANY($1::int[]) OR ${KALEM_EMRI} = ANY($2::int[]))
     UNION ALL
     SELECT 'siparis', coalesce(p.no, p.siparis_no), ${ALTERNATIF_KARTI('s')}, c.malzeme_no, s.birim, ${KALEM_EMRI}, (s.miktar - coalesce(m.toplam, 0))::text, ${SIPARIS_SATIRI_GELISI}::text
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar
        AND k.satis_siparis_satiri_id IS NULL AND k.is_emri_id IS NULL AND s.is_emri_id IS NULL AND k.uygulanan_malzeme_no IS NULL
        AND (${ALTERNATIF_KARTI('s')} = ANY($1::int[]) OR ${KALEM_EMRI} = ANY($2::int[]))
      ORDER BY 1, 2, 3`,
    [[...malzemeNolar], [...emirIdleri]],
  );
}
// 5442: girişte kalite kararı bekleyen mal kabul satırlarının siparişi ve emri. Sipariş bütünüyle gelmişse talebi kapanmış olabilir; mal yine
// de stokta kullanılamaz. `net` satırın bu siparişe yazılan payı, stok biriminde.
export interface GiristeBekleyenAlim { malKabulSatirId: number; no: string; kartNo: number | null; istenenKartNo: number | null; emirId: number | null; net: string }
export function giristeBekleyenAlimlar(db: Db, malKabulSatirIdleri: readonly number[]): Promise<GiristeBekleyenAlim[]> {
  if (malKabulSatirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<GiristeBekleyenAlim>(
    `SELECT n.mal_kabul_satiri_id::int AS "malKabulSatirId", coalesce(p.no, p.siparis_no) AS no, ${ALTERNATIF_KARTI('s')} AS "kartNo", c.malzeme_no AS "istenenKartNo",
            CASE WHEN k.satis_siparis_satiri_id IS NULL THEN ${KALEM_EMRI} END AS "emirId", n.net::text AS net
       FROM (SELECT mal_kabul_satiri_id, siparis_satiri_id, sum(coalesce(stok_miktar, miktar)) AS net FROM satin_alma_teslim
              WHERE mal_kabul_satiri_id = ANY($1::int[]) GROUP BY 1, 2 HAVING sum(miktar) > 0) n
       JOIN satin_alma_siparis_satiri s ON s.id = n.siparis_satiri_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
      WHERE k.is_emri_id IS NULL AND s.is_emri_id IS NULL
      ORDER BY 1, 2`,
    [[...malKabulSatirIdleri]],
  );
}
export interface PlanYoksaySatiri { id: number; malzemeNo: number; miktar: string; neden: string; kisiId: number; zaman: string }
export function planYoksaylari(db: Db): Promise<PlanYoksaySatiri[]> {
  return db.sorgu<PlanYoksaySatiri>(
    `SELECT id, malzeme_no AS "malzemeNo", miktar::text AS miktar, neden, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM satin_alma_on_talep_yoksay WHERE kaynak = 'plan' ORDER BY zaman DESC, id DESC`,
  );
}
// 4905: okunduktan sonra yeniden yoksayılan kayıt (zamanı değişen) kalır. Silinenlerin kimliği döner.
export async function planYoksaylariSil(db: Db, l: readonly Pick<PlanYoksaySatiri, 'id' | 'zaman'>[]): Promise<number[]> {
  if (l.length === 0) return [];
  return (await db.sorgu<{ id: number }>(
    `DELETE FROM satin_alma_on_talep_yoksay y USING unnest($1::int[], $2::timestamptz[]) AS g(id, zaman) WHERE y.kaynak = 'plan' AND y.id = g.id AND y.zaman = g.zaman RETURNING y.id`,
    [l.map((x) => x.id), l.map((x) => x.zaman)],
  )).map((x) => x.id);
}
// Malzeme yeniden yoksayılırsa (ihtiyaç arttı) karar o anki miktarla yenilenir.
export async function planYoksayYaz(db: Db, g: { malzemeNo: number; miktar: number; neden: string; kisiId: number }): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_on_talep_yoksay (kaynak, malzeme_no, miktar, neden, kisi_id) VALUES ('plan', $1, $2, $3, $4)
     ON CONFLICT (malzeme_no) DO UPDATE SET miktar = EXCLUDED.miktar, neden = EXCLUDED.neden, kisi_id = EXCLUDED.kisi_id, zaman = now()`,
    [g.malzemeNo, g.miktar, g.neden, g.kisiId],
  );
}

// Takvim (891): beklenen teslimi aralıkta olan, siparişi verilmiş talebin siparişleri; satırlar teslim durumunu türetmek için gelir.
export interface TakvimSiparisSatiri {
  id: number; no: string | null; beklenenTeslim: string; firmaId: number | null; tedarikciAdi: string; talepBasligi: string; kapali: boolean;
  satirlar: { miktar: string; birim: string; teslimAlinan: string | null; iadeEdilen: string | null }[];
}
export function takvimSiparisleri(db: Db, baslangic: string, bitis: string): Promise<TakvimSiparisSatiri[]> {
  // Günü açık satırların en erken geçerli termini belirler (satır tarihi siparişin başlığından önce gelir); açık satır kalmadıysa en son satır tarihi.
  return db.sorgu<TakvimSiparisSatiri>(
    `SELECT p.id, coalesce(p.no, nullif(p.siparis_no, '')) AS no, g.gun::text AS "beklenenTeslim", q.firma_id AS "firmaId",
        q.tedarikci_adi AS "tedarikciAdi", t.baslik AS "talepBasligi", p.logo_kapatma_durumu IS NOT NULL AS kapali,
        coalesce((SELECT json_agg(json_build_object('miktar', s.miktar::text, 'birim', s.birim, 'teslimAlinan', m.net, 'iadeEdilen', m.iade) ORDER BY s.id)
           FROM satin_alma_siparis_satiri s
           CROSS JOIN LATERAL (SELECT sum(x.miktar)::text AS net, (-sum(x.miktar) FILTER (WHERE x.iade))::text AS iade FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m
          WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id), '[]'::json) AS satirlar
       FROM satin_alma_siparis p
       JOIN satin_alma_talep t ON t.id = p.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       CROSS JOIN LATERAL (SELECT coalesce(
          min(${SIPARIS_SATIRI_GELISI}) FILTER (WHERE coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0) < s.miktar),
          max(${SIPARIS_SATIRI_TERMINI}), p.beklenen_teslim) AS gun
         FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id) g
      WHERE t.durum IN ('siparis_verildi', 'teslim_alindi') AND g.gun BETWEEN $1::date AND $2::date
      ORDER BY g.gun, p.id`,
    [baslangic, bitis],
  );
}

// 1647: revizyonu henüz yazılmamış, malzemeli sipariş satırları (talep başına) ve revizyonun bir kez yazılması.
// 2881: fason kaleminin revizyonu hizmet kartının değil, uygulanacak parçanındır (REVIZYON_KARTI).
const REVIZYON_KARTI = `coalesce(k.uygulanan_malzeme_no, ${ALTERNATIF_KARTI('s')})`;
// Yalnız bu kayıtta açılan satır (oncekiler dışındaki): eski boş satıra kayıt anının revizyonu yazılmaz (2881 Test B1).
export function siparisSatirIdleri(db: Db, talepId: string): Promise<number[]> {
  return db.sorgu<{ id: number }>('SELECT id FROM satin_alma_siparis_satiri WHERE talep_id = $1', [talepId]).then((l) => l.map((x) => x.id));
}
export function revizyonsuzSiparisSatirlari(db: Db, talepId: string, oncekiler: readonly number[] = []): Promise<{ id: number; malzemeNo: number }[]> {
  return db.sorgu(
    `SELECT s.id, ${REVIZYON_KARTI} AS "malzemeNo"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE s.talep_id = $1 AND s.parca_revizyonu IS NULL AND ${REVIZYON_KARTI} IS NOT NULL AND NOT (s.id = ANY($2::int[]))
      ORDER BY s.id`, [talepId, oncekiler]);
}
export async function siparisSatiriRevizyonlariYaz(db: Db, satirlar: readonly { id: number; parcaRevizyonu: string }[]): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_siparis_satiri s SET parca_revizyonu = r.rev
       FROM unnest($1::int[], $2::text[]) AS r(id, rev) WHERE s.id = r.id AND s.parca_revizyonu IS NULL`,
    [satirlar.map((x) => x.id), satirlar.map((x) => x.parcaRevizyonu)]);
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Satın alma kataloğu' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id::text) AS ornek
       FROM k JOIN satin_alma_katalog t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Ön talep yoksayma' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id::text) AS ornek
       FROM k JOIN satin_alma_on_talep_yoksay t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Plan ihtiyacı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN satin_alma_plan_ihtiyaci t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Sipariş kart kopyası' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.siparis_satiri_id::text) AS ornek
       FROM k JOIN satin_alma_siparis_kart_kopyasi t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Talep kalemi' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.talep_id::text) AS ornek
       FROM k JOIN satin_alma_talep_kalemi t ON t.uygulanan_malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Tedarik termini' AS kayit, 'kesin' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN satin_alma_tedarik_termini t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Sipariş kart kopyası ayrıntısı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.siparis_satiri_id::text) AS ornek
       FROM k JOIN satin_alma_siparis_kart_kopyasi t ON jsonb_path_exists(t.ayrinti, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

// 4359: silinemeyen kartı kalemine uygulanmış satın alma talepleri ve kartın kopyasını taşıyan siparişler; sayı ve en yeni 3 kayıt
// (yalnız okuma). Siparişin numarası yoksa talebin numarası gösterilir.
export async function kartSatinAlmaKullanimi(db: Db, kartNo: number): Promise<{ talepAdet: number; talepler: { talepId: string; no: string }[]; siparisAdet: number; siparisler: { talepId: string; no: string }[] }> {
  const r = await db.tek<{ talepAdet: number; talepler: { talepId: string; no: string }[]; siparisAdet: number; siparisler: { talepId: string; no: string }[] }>(
    `WITH t AS (SELECT DISTINCT talep_id FROM satin_alma_talep_kalemi WHERE uygulanan_malzeme_no = $1),
          p AS (SELECT DISTINCT s.talep_id, s.teklif_id FROM satin_alma_siparis_kart_kopyasi k
                  JOIN satin_alma_siparis_satiri s ON s.id = k.siparis_satiri_id WHERE k.malzeme_no = $1)
     SELECT (SELECT count(*)::int FROM t) AS "talepAdet",
            COALESCE((SELECT json_agg(json_build_object('talepId', x.id, 'no', x.no) ORDER BY x.yil DESC, x.sira DESC)
                        FROM (SELECT a.id, a.no, a.yil, a.sira FROM satin_alma_talep a JOIN t ON t.talep_id = a.id ORDER BY a.yil DESC, a.sira DESC LIMIT 3) x), '[]'::json) AS talepler,
            (SELECT count(*)::int FROM p) AS "siparisAdet",
            COALESCE((SELECT json_agg(json_build_object('talepId', x.talep_id, 'no', x.no) ORDER BY x.yil DESC, x.sira DESC)
                        FROM (SELECT p.talep_id, COALESCE(o.no, a.no) AS no, a.yil, a.sira FROM p
                                JOIN satin_alma_siparis o ON o.talep_id = p.talep_id AND o.teklif_id = p.teklif_id
                                JOIN satin_alma_talep a ON a.id = p.talep_id ORDER BY a.yil DESC, a.sira DESC LIMIT 3) x), '[]'::json) AS siparisler`,
    [kartNo],
  );
  return r ?? { talepAdet: 0, talepler: [], siparisAdet: 0, siparisler: [] };
}

// 2151: Satın alma analizi için sipariş satırları (iptal edilmemiş talep, sipariş günü verilen günden sonra). Fiyat teklif para
// biriminde ve iskontosuzdur; teslim toplamı ve son teslimin tesis günü yanında gelir. Hesap analiz-kurallar.ts'tedir.
export interface AnalizSiparisSatiri {
  id: number; siparisTarihi: string; firmaId: number | null; tedarikciAdi: string; paraBirimi: string; kur: string | null;
  genelIskonto: string; birimFiyat: string | null; satirIskonto: string | null; terminGun: number | null; miktar: string; birim: string;
  katalogId: string | null; ad: string; malzemeNo: number | null; teslimMiktari: string | null; sonTeslimGunu: string | null;
}
export function analizSiparisSatirlari(db: Db, basTarih: string, saatDilimi: string): Promise<AnalizSiparisSatiri[]> {
  return db.sorgu<AnalizSiparisSatiri>(
    `SELECT r.id, s.siparis_tarihi::text AS "siparisTarihi", q.firma_id AS "firmaId", q.tedarikci_adi AS "tedarikciAdi",
            trim(q.para_birimi) AS "paraBirimi", q.kur::text AS kur, q.iskonto_yuzdesi::text AS "genelIskonto",
            ${etkin('f', 'r.miktar')}::text AS "birimFiyat", f.iskonto_yuzdesi::text AS "satirIskonto", COALESCE(f.termin_gun, q.termin_gun) AS "terminGun",
            r.miktar::text AS miktar, r.birim, k.katalog_id::text AS "katalogId", k.ad, ${ALTERNATIF_KARTI('r')} AS "malzemeNo",
            t.teslim::text AS "teslimMiktari", t.son AS "sonTeslimGunu"
       FROM satin_alma_siparis_satiri r
       JOIN satin_alma_siparis s ON s.talep_id = r.talep_id AND s.teklif_id = r.teklif_id
       JOIN satin_alma_talep tl ON tl.id = r.talep_id AND tl.durum <> 'iptal'
       JOIN satin_alma_teklif q ON q.talep_id = r.talep_id AND q.id = r.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = r.talep_id AND k.id = r.kalem_id
       LEFT JOIN satin_alma_teklif_satiri f ON f.talep_id = r.talep_id AND f.teklif_id = r.teklif_id AND f.kalem_id = r.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN LATERAL (SELECT sum(e.miktar) AS teslim, ((max(e.zaman) FILTER (WHERE e.miktar > 0) AT TIME ZONE $2)::date)::text AS son
                            FROM satin_alma_teslim e WHERE e.siparis_satiri_id = r.id) t ON true
      WHERE s.siparis_tarihi >= $1::date
      ORDER BY s.siparis_tarihi, r.id`,
    [basTarih, saatDilimi],
  );
}

// 2471: talebin aşama uçları (tesis günü). İptal talep gelmez; açılışı verilen günden önce olan gelmez. Onay yalnız 'onay' sonuçlu
// son kayıttır. Tam teslim: talebin her sipariş satırının net teslimi sipariş miktarına ulaştıysa son artı teslimin günüdür.
export interface TalepAsamaOkuma {
  talepId: string; acilis: string; ilkIstek: string | null; sonTeklif: string | null; karar: string | null; kararVeren: number | null;
  sonOnay: string | null; siparis: string | null; ilkTeslim: string | null; tamTeslim: string | null; birim: string | null; kategoriler: string[];
}
export function analizTalepAsamalari(db: Db, basTarih: string, saatDilimi: string): Promise<TalepAsamaOkuma[]> {
  return db.sorgu<TalepAsamaOkuma>(
    `SELECT t.id AS "talepId", ((t.olusturma AT TIME ZONE $2)::date)::text AS acilis,
            (SELECT min(i.gonderim) FROM satin_alma_teklif_istegi i WHERE i.talep_id = t.id)::text AS "ilkIstek",
            (SELECT max(q.teklif_tarihi) FROM satin_alma_teklif q WHERE q.talep_id = t.id AND q.kaynak = 'teklif')::text AS "sonTeklif",
            kr.karar_tarihi::text AS karar, kr.karar_veren_kisi_id AS "kararVeren",
            (SELECT ((max(o.zaman) AT TIME ZONE $2)::date)::text FROM satin_alma_onay o WHERE o.talep_id = t.id AND o.sonuc = 'onay') AS "sonOnay",
            (SELECT min(sp.siparis_tarihi) FROM satin_alma_siparis sp WHERE sp.talep_id = t.id)::text AS siparis,
            (SELECT ((min(e.zaman) AT TIME ZONE $2)::date)::text FROM satin_alma_teslim e JOIN satin_alma_siparis_satiri r ON r.id = e.siparis_satiri_id
              WHERE r.talep_id = t.id AND e.miktar > 0) AS "ilkTeslim",
            (SELECT CASE WHEN count(*) > 0 AND bool_and(x.net >= x.miktar) THEN ((max(x.son) AT TIME ZONE $2)::date)::text END
               FROM (SELECT r.miktar, coalesce(sum(e.miktar), 0) AS net, max(e.zaman) FILTER (WHERE e.miktar > 0) AS son
                       FROM satin_alma_siparis_satiri r LEFT JOIN satin_alma_teslim e ON e.siparis_satiri_id = r.id
                      WHERE r.talep_id = t.id GROUP BY r.id, r.miktar) x) AS "tamTeslim",
            t.birim, ARRAY(SELECT DISTINCT k.kategori FROM satin_alma_talep_kalemi k WHERE k.talep_id = t.id) AS kategoriler
       FROM satin_alma_talep t LEFT JOIN satin_alma_karar kr ON kr.talep_id = t.id
      WHERE t.durum <> 'iptal' AND (t.olusturma AT TIME ZONE $2)::date >= $1::date
      ORDER BY t.olusturma, t.id`,
    [basTarih, saatDilimi],
  );
}

// 2471: sipariş satırının talep, teklif ve kalem bağı; talebin açılış günü ve teklif sayısı (analizSiparisSatirlari ile aynı süzgeç).
export function analizSiparisBaglari(db: Db, basTarih: string, saatDilimi: string): Promise<{
  id: number; talepId: string; teklifId: string; kalemId: string; talepAcilis: string; teklifSayisi: number;
}[]> {
  return db.sorgu(
    `SELECT r.id, r.talep_id AS "talepId", r.teklif_id AS "teklifId", r.kalem_id AS "kalemId",
            ((tl.olusturma AT TIME ZONE $2)::date)::text AS "talepAcilis",
            (SELECT count(*)::int FROM satin_alma_teklif q WHERE q.talep_id = r.talep_id AND q.kaynak = 'teklif') AS "teklifSayisi"
       FROM satin_alma_siparis_satiri r
       JOIN satin_alma_siparis s ON s.talep_id = r.talep_id AND s.teklif_id = r.teklif_id
       JOIN satin_alma_talep tl ON tl.id = r.talep_id AND tl.durum <> 'iptal'
      WHERE s.siparis_tarihi >= $1::date`,
    [basTarih, saatDilimi],
  );
}

// 2471: verilen taleplerin bütün teklif satırları (teklif para biriminde, iskontosuz), kaçınılan maliyet için.
export function analizTeklifFiyatlari(db: Db, talepIdler: readonly string[]): Promise<{
  talepId: string; teklifId: string; kalemId: string; paraBirimi: string; kur: string | null; genelIskonto: string; birimFiyat: string;
  satirIskonto: string | null; teknikUygun: boolean;
}[]> {
  if (talepIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT f.talep_id AS "talepId", f.teklif_id AS "teklifId", f.kalem_id AS "kalemId", trim(q.para_birimi) AS "paraBirimi", q.kur::text AS kur,
            q.iskonto_yuzdesi::text AS "genelIskonto", ${etkin('f', 'GREATEST(k.miktar, f.en_az_miktar)')}::text AS "birimFiyat", f.iskonto_yuzdesi::text AS "satirIskonto",
            q.teknik_uygun AS "teknikUygun"
       FROM satin_alma_teklif_satiri f JOIN satin_alma_teklif q ON q.talep_id = f.talep_id AND q.id = f.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = f.talep_id AND k.id = f.kalem_id
      WHERE f.talep_id = ANY($1::uuid[]) AND q.kaynak = 'teklif'`,
    [talepIdler],
  );
}

// 2426: fason iş emrinin hizmet sipariş satırı (iptal olmayan talep). Birden çoksa teslimi tamamlanmamış en yenisi, hepsi tamamsa en yenisi.
// 2874-1 a: talebin siparişe geçen fason satırları, bağlı iş emri ve siparişin tedarikçisiyle (kalem bağı ya da satır bağı).
export function siparisFasonFirmalari(db: Db, talepId: string): Promise<{ isEmriId: number; firmaId: number }[]> {
  return db.sorgu<{ isEmriId: number; firmaId: number }>(
    `SELECT DISTINCT COALESCE(s.is_emri_id, k.is_emri_id) AS "isEmriId", q.firma_id AS "firmaId"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
      WHERE s.talep_id = $1 AND COALESCE(s.is_emri_id, k.is_emri_id) IS NOT NULL AND q.firma_id IS NOT NULL
      ORDER BY 1, 2`,
    [talepId]);
}
// İş emri bağını ürün akışı talep kalemine yazar, sipariş satırına yazmaz; ikisi de sayılır.
export function fasonSiparisSatirlari(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; id: number; siparisId: number; siparisNo: string; termin: string | null }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ isEmriId: number; id: number; siparisId: number; siparisNo: string; termin: string | null }>(
    `SELECT DISTINCT ON (coalesce(s.is_emri_id, k.is_emri_id)) coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId", s.id, p.id AS "siparisId", coalesce(p.no, p.siparis_no) AS "siparisNo",
        to_char(CASE WHEN coalesce(m.toplam, 0) < s.miktar THEN ${SIPARIS_SATIRI_GELISI} ELSE ${SIPARIS_SATIRI_TERMINI} END, 'YYYY-MM-DD') AS termin
       FROM satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id AND t.durum <> 'iptal'
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE coalesce(s.is_emri_id, k.is_emri_id) = ANY($1::int[])
      ORDER BY coalesce(s.is_emri_id, k.is_emri_id), coalesce(m.toplam, 0) < s.miktar DESC, s.id DESC`,
    [isEmriIdleri]);
}

// Termin takibinde "açık" sayılan talep ve sipariş satırı; 4321 D3 talep sahiplerini aynı koşulla bulur.
const ACIK_TALEP = "t.durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda')";
const ACIK_SIPARIS_SATIRI = "t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND coalesce(m.toplam, 0) < s.miktar";
const SIPARIS_SATIRI_TESLIMI = 'LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true';

// ---- 2433 termin takibi: siparişi verilmemiş açık talep kalemleri ve açık sipariş satırlarının kalanı (net teslim düşülür; Logo'da
// kapatılan ya da tamamı gelen satır gelmez). Fiyat taşımaz.
export interface TerminKalemiOkuma {
  kaynak: 'talep' | 'siparis'; talepId: string; talepNo: string; talepDurumu: string; ihtiyacTarihi: string | null;
  kalemId: string; ad: string; birim: string; miktar: string | null; malzemeNo: number | null; isEmriId: number | null;
  teklifId: string | null; siparisNo: string | null; beklenenTeslim: string | null;
}
export function terminKalemleriOku(db: Db): Promise<TerminKalemiOkuma[]> {
  return db.sorgu<TerminKalemiOkuma>(
    `SELECT 'talep' AS kaynak, t.id AS "talepId", t.no AS "talepNo", t.durum AS "talepDurumu", to_char(${KALEM_TERMINI}, 'YYYY-MM-DD') AS "ihtiyacTarihi",
        k.id AS "kalemId", k.ad, k.birim, k.miktar::text AS miktar, c.malzeme_no AS "malzemeNo", k.is_emri_id AS "isEmriId",
        NULL::uuid AS "teklifId", NULL::text AS "siparisNo", NULL::text AS "beklenenTeslim", t.yil, t.sira, k.sira AS ksira
       FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE ${ACIK_TALEP}
     UNION ALL
     SELECT 'siparis', t.id, t.no, t.durum, to_char(${KALEM_TERMINI}, 'YYYY-MM-DD'),
        k.id, k.ad, s.birim, (s.miktar - coalesce(m.toplam, 0))::text, ${ALTERNATIF_KARTI('s')}, k.is_emri_id,
        s.teklif_id, coalesce(p.no, p.siparis_no), to_char(${SIPARIS_SATIRI_GELISI}, 'YYYY-MM-DD'), t.yil, t.sira, k.sira
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       ${SIPARIS_SATIRI_TESLIMI}
      WHERE ${ACIK_SIPARIS_SATIRI}
      ORDER BY yil, sira, ksira`,
  );
}
// 4321 D2b: termin takibinin açık sipariş koşulu (Logo'da kapatılmamış, teslimi tamamlanmamış satırı olan); null: açık sipariş yok.
export function acikSiparisNo(db: Db, talepId: string, teklifId: string): Promise<{ no: string | null } | null> {
  return db.tek<{ no: string | null }>(
    `SELECT coalesce(p.no, p.siparis_no) AS no
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id
      WHERE p.talep_id = $1 AND p.teklif_id = $2 AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL
        AND EXISTS (SELECT 1 FROM satin_alma_siparis_satiri s ${SIPARIS_SATIRI_TESLIMI}
                     WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id AND coalesce(m.toplam, 0) < s.miktar)`,
    [talepId, teklifId]);
}
// 4321 a (D3): malzemenin açık talebini açan ve talep eden kişiler (termin takibiyle aynı açık koşulu; siparişte alternatif kart sayılır).
export function ihtiyacTalepSahipleri(db: Db, nolar: readonly number[]): Promise<{ malzemeNo: number; kisiId: number }[]> {
  return db.sorgu<{ malzemeNo: number; kisiId: number }>(
    `SELECT DISTINCT y.malzeme_no AS "malzemeNo", u.kisi AS "kisiId"
       FROM (SELECT c.malzeme_no, t.acan_kisi_id, t.talep_eden_kisi_id
               FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id JOIN satin_alma_katalog c ON c.id = k.katalog_id
              WHERE ${ACIK_TALEP}
             UNION ALL
             SELECT ${ALTERNATIF_KARTI('s')}, t.acan_kisi_id, t.talep_eden_kisi_id
               FROM satin_alma_siparis_satiri s
               JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
               JOIN satin_alma_talep t ON t.id = s.talep_id
               JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
               LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
               ${SIPARIS_SATIRI_TESLIMI}
              WHERE ${ACIK_SIPARIS_SATIRI}) y
      CROSS JOIN LATERAL unnest(ARRAY[y.acan_kisi_id, y.talep_eden_kisi_id]) AS u(kisi)
      WHERE y.malzeme_no = ANY($1::int[]) AND u.kisi IS NOT NULL
      ORDER BY 1, 2`,
    [nolar]);
}

// 2432: hatırlatma adayları. İptal ve teslim alınmış talep aday değildir; sipariş verilmiş talepte yalnız açık siparişler gelir
// (termin takibiyle aynı koşul: Logo'da kapatılmamış ve teslimi tamamlanmamış satırı olan).
export interface HatirlatmaTalebiOkuma {
  talepId: string;
  talepEdenId: number | null;
  no: string;
  durum: TalepDurumu;
  ihtiyacTarihi: string | null;
  durumZamani: Date;
  incelendi: boolean;
  teklifIstegiVar: boolean;
  kararVar: boolean;
  kurKilidi: Date | null;
  sonOnay: { id: string; sonuc: 'onay' | 'ret'; zaman: string } | null;
  // 4665: talep onayı defterinin son kaydı (gönder, onay, ret); kaydı yoksa null.
  sonTalepOnayi: { tur: 'gonder' | 'onay' | 'ret'; zaman: string; asama: TalepOnayiSatiri['asama'] } | null;
  istekler: { firmaId: number; tedarikci: string; gonderim: string; teklifVar: boolean }[];
  teklifler: { teklifId: string; tedarikci: string; gecerlilik: string | null }[];
  siparisler: { teklifId: string; siparisNo: string | null; beklenenTeslim: string | null }[];
}
// Teslim günü takvimle aynıdır: açık satırların en erken günü. Başlık en geç kalemin günüdür; ona bakan uyarı erken kalemin gecikmesini saklar.
export function hatirlatmaTalepleriOku(db: Db): Promise<HatirlatmaTalebiOkuma[]> {
  return db.sorgu<HatirlatmaTalebiOkuma>(
    `SELECT t.id AS "talepId", t.no, t.durum, to_char(t.ihtiyac_tarihi, 'YYYY-MM-DD') AS "ihtiyacTarihi", t.durum_zamani AS "durumZamani",
        t.inceleme_zamani IS NOT NULL AS "incelendi", t.talep_eden_kisi_id AS "talepEdenId",
        EXISTS (SELECT 1 FROM satin_alma_teklif_istegi r WHERE r.talep_id = t.id AND r.gonderim IS NOT NULL) AS "teklifIstegiVar",
        (k.talep_id IS NOT NULL) AS "kararVar", k.kur_kilidi AS "kurKilidi",
        (SELECT json_build_object('id', o.id, 'sonuc', o.sonuc, 'zaman', o.zaman) FROM satin_alma_onay o WHERE o.talep_id = t.id ORDER BY o.zaman DESC, o.id DESC LIMIT 1) AS "sonOnay",
        (SELECT json_build_object('tur', o.tur, 'zaman', o.zaman, 'asama', o.asama) FROM satin_alma_talep_onayi o WHERE o.talep_id = t.id AND o.onay_kaldirma IS DISTINCT FROM 'duzenleme' ORDER BY o.id DESC LIMIT 1) AS "sonTalepOnayi",
        coalesce((SELECT json_agg(json_build_object('firmaId', r.firma_id, 'tedarikci', coalesce(q1.tedarikci_adi, ''), 'gonderim', to_char(r.gonderim, 'YYYY-MM-DD'),
            'teklifVar', q1.id IS NOT NULL) ORDER BY r.firma_id)
          FROM satin_alma_teklif_istegi r
          LEFT JOIN LATERAL (SELECT q.id, q.tedarikci_adi FROM satin_alma_teklif q WHERE q.talep_id = r.talep_id AND q.firma_id = r.firma_id LIMIT 1) q1 ON true
          WHERE r.talep_id = t.id AND r.gonderim IS NOT NULL), '[]') AS istekler,
        coalesce((SELECT json_agg(json_build_object('teklifId', q.id, 'tedarikci', q.tedarikci_adi, 'gecerlilik', to_char(q.gecerlilik, 'YYYY-MM-DD')) ORDER BY q.sira, q.id)
          FROM satin_alma_teklif q WHERE q.talep_id = t.id AND q.kaynak = 'teklif'), '[]') AS teklifler,
        coalesce((SELECT json_agg(json_build_object('teklifId', p.teklif_id, 'siparisNo', coalesce(p.no, p.siparis_no), 'beklenenTeslim', to_char(
              (SELECT min(greatest(${SIPARIS_SATIRI_TERMINI}, ${IADE_BEKLEME_GUNU})) FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
                 AND coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0) < s.miktar), 'YYYY-MM-DD'))
            ORDER BY p.teklif_id)
          FROM satin_alma_siparis p
          WHERE p.talep_id = t.id AND p.logo_kapatma_durumu IS NULL AND EXISTS (
            SELECT 1 FROM satin_alma_siparis_satiri s
            LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
            WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id AND coalesce(m.toplam, 0) < s.miktar)), '[]') AS siparisler
       FROM satin_alma_talep t LEFT JOIN satin_alma_karar k ON k.talep_id = t.id
      WHERE t.durum NOT IN ('iptal', 'teslim_alindi') AND t.birlesen_talep_id IS NULL
      ORDER BY t.yil, t.sira`,
  );
}

export async function hatirlatmaKayitlari(db: Db): Promise<{ anahtar: string; tur: string; acik: boolean }[]> {
  return db.sorgu<{ anahtar: string; tur: string; acik: boolean }>('SELECT anahtar, tur, kapandi IS NULL AS acik FROM satin_alma_hatirlatma');
}
// Yalnız yeni eklenen anahtar döner: aynı anda koşan iki tur aynı hatırlatmayı iki kez göndermez.
export async function hatirlatmaEkle(db: Db, anahtar: string, tur: string, talepId: string | null): Promise<boolean> {
  return (await db.tek('INSERT INTO satin_alma_hatirlatma (anahtar, tur, talep_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO NOTHING RETURNING anahtar',
    [anahtar, tur, talepId])) !== null;
}
export async function hatirlatmaKapat(db: Db, anahtarlar: readonly string[]): Promise<void> {
  if (anahtarlar.length === 0) return;
  await db.sorgu('UPDATE satin_alma_hatirlatma SET kapandi = now() WHERE anahtar = ANY($1::text[]) AND kapandi IS NULL', [anahtarlar]);
}

// 2413 a: iptalden önceki durum yalnız sunucunundur (gövdeden yazılmaz); kayıtlı değilse null.
export async function iptalOncesiDurum(db: Db, id: string): Promise<TalepDurumu | null> {
  return (await db.tek<{ d: TalepDurumu | null }>('SELECT iptal_oncesi_durum AS d FROM satin_alma_talep WHERE id = $1', [id]))?.d ?? null;
}

// 2414 a: birleşen talebin kalemlerinin kaynakları (kaynak talep, sırası, ihtiyaç tarihi, birimi).
export interface KalemKaynagi { talepId: string; kalemId: string; kaynakTalepId: string; kaynakIhtiyacTarihi: string | null; kaynakBirim: string | null }
export function kalemKaynaklariOku(db: Db, talepIdleri: readonly string[]): Promise<KalemKaynagi[]> {
  return db.sorgu<KalemKaynagi>(
    `SELECT talep_id AS "talepId", id AS "kalemId", kaynak_talep_id AS "kaynakTalepId", to_char(kaynak_ihtiyac_tarihi, 'YYYY-MM-DD') AS "kaynakIhtiyacTarihi",
        kaynak_birim AS "kaynakBirim"
       FROM satin_alma_talep_kalemi WHERE talep_id = ANY($1::uuid[]) AND kaynak_talep_id IS NOT NULL ORDER BY talep_id, sira`,
    [talepIdleri],
  );
}
// K7: birleştirilecek talepler tek işlemde, kimlik sırasıyla kilitlenir (aynı anda iki birleştirme kilitlenmez); bulunanlar döner.
export async function talepleriKilitle(db: Db, idler: readonly string[]): Promise<string[]> {
  return (await db.sorgu<{ id: string }>('SELECT id FROM satin_alma_talep WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [idler])).map((r) => r.id);
}
// Kalemler kaynak sırası ve kendi sırasıyla birleşen talebe taşınır; anahtar (talep, kalem) değişir. Teklif satırı, karar, senaryo ve
// sipariş satırı yokken çağrılır (2414 V2 a): kalem yabancı anahtarlarında ON UPDATE yoktur; yalnız alternatif kartı işareti kalemle taşınır (ON UPDATE CASCADE).
export async function kalemleriBirlesenTalebeTasi(db: Db, birlesenId: string, kaynakIdleri: readonly string[]): Promise<void> {
  await db.sorgu(
    `WITH sirali AS (
       SELECT k.talep_id, k.id, row_number() OVER (ORDER BY array_position($2::uuid[], k.talep_id), k.sira) AS yeni_sira
         FROM satin_alma_talep_kalemi k WHERE k.talep_id = ANY($2::uuid[]))
     UPDATE satin_alma_talep_kalemi k SET talep_id = $1, sira = s.yeni_sira, kaynak_talep_id = k.talep_id, kaynak_sira = k.sira,
         kaynak_ihtiyac_tarihi = t.ihtiyac_tarihi, kaynak_birim = t.birim
       FROM sirali s, satin_alma_talep t
      WHERE k.talep_id = s.talep_id AND k.id = s.id AND t.id = k.talep_id`,
    [birlesenId, kaynakIdleri],
  );
  await db.sorgu('UPDATE satin_alma_talep SET birlesen_talep_id = $1, surum = surum + 1, guncelleme = now() WHERE id = ANY($2::uuid[])', [birlesenId, kaynakIdleri]);
}
// Ayırma: kalemler kaynağına, kaynaktaki sırasıyla döner; kaynak talebin birleşme bağı kalkar.
export async function kalemleriKaynagaDondur(db: Db, birlesenId: string, kaynakIdleri: readonly string[]): Promise<void> {
  // 4508: birleşik talebin teklif isteği kaynağa gitmez (birleştirmeye istekli kaynak girmez); dönen kalemin istek satırı kalemden önce silinir,
  // satırı kalmayan seçimli istek teklifsizse kalkar.
  await db.sorgu(
    `DELETE FROM satin_alma_teklif_istegi_kalemi r USING satin_alma_talep_kalemi k
      WHERE r.talep_id = $1 AND k.talep_id = r.talep_id AND k.id = r.kalem_id AND k.kaynak_talep_id = ANY($2::uuid[])`, [birlesenId, kaynakIdleri]);
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi SET talep_id = kaynak_talep_id, sira = kaynak_sira, kaynak_talep_id = NULL, kaynak_sira = NULL,
         kaynak_ihtiyac_tarihi = NULL, kaynak_birim = NULL
      WHERE talep_id = $1 AND kaynak_talep_id = ANY($2::uuid[])`,
    [birlesenId, kaynakIdleri],
  );
  await db.sorgu('UPDATE satin_alma_talep SET birlesen_talep_id = NULL, surum = surum + 1, guncelleme = now() WHERE id = ANY($2::uuid[]) AND birlesen_talep_id = $1',
    [birlesenId, kaynakIdleri]);
  await bosSecimliIstekleriSil(db, birlesenId);
}
// Dört göz (madde 8): kaynakların açanları, talep edenleri ve geçmişleri birleşen talebin talep eden geçmişine girer. Okuma erişimine girmez (K3).
export async function talepEdenGecmisiniKopyala(db: Db, hedef: string, kaynakIdleri: readonly string[]): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_eden_gecmisi (talep_id, kisi_id)
     SELECT $1, k FROM (
       SELECT acan_kisi_id AS k FROM satin_alma_talep WHERE id = ANY($2::uuid[])
       UNION SELECT talep_eden_kisi_id FROM satin_alma_talep WHERE id = ANY($2::uuid[])
       UNION SELECT kisi_id FROM satin_alma_talep_eden_gecmisi WHERE talep_id = ANY($2::uuid[])) x
     WHERE k IS NOT NULL ON CONFLICT DO NOTHING`,
    [hedef, kaynakIdleri],
  );
}
// Son kaynak da ayrılınca kalemsiz birleşen talep silinmez, iptal edilir: numara ve geçmiş kalır (Veri). Sürüm çağıranda arttı.
export async function kalemsizTalebiIptalEt(db: Db, id: string, neden: string): Promise<void> {
  await db.sorgu(
    `UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = $2, iptal_oncesi_durum = NULL, durum_zamani = now(), surum = surum + 1, guncelleme = now()
      WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM satin_alma_talep_kalemi WHERE talep_id = $1)`,
    [id, neden],
  );
}

// 2893 D2: Adım Durumu için emre (KALEM_EMRI) ya da fason iş emrine (sipariş satırının ya da kalemin iş emri) bağlı talep kalemleri;
// sipariş satırı varsa sipariş no, beklenen teslim ve net teslim. Fiyat ve tedarikçi okunmaz. İptal talep ve birleşmiş kaynak gelmez
// (kalemi birleşik taleptedir).
export interface EmirTedarikSatiri {
  uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; talepId: string; talepNo: string; talepDurumu: string;
  siparisNo: string | null; beklenenTeslim: string | null; miktar: string | null; teslim: string; kapali: boolean;
  // 3355: siparişin firması (kazanan teklifin firması); sipariş yoksa null.
  firmaId: number | null;
  // 4746: kayıtlı olmayan tedarikçinin yazılı adı, sipariş satırının birimi ve kalemin yazılı adı.
  tedarikciAdi: string | null; birim: string | null; kalemAdi: string | null; satirId: number | null;
}
export function emirTedarikDurumlariOku(db: Db, uretimEmriIdleri: readonly number[], isEmriIdleri: readonly number[]): Promise<EmirTedarikSatiri[]> {
  return db.sorgu<EmirTedarikSatiri>(
    `SELECT ${KALEM_EMRI} AS "uretimEmriId", coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId", ${ALTERNATIF_KARTI('s')} AS "malzemeNo",
            t.id AS "talepId", t.no AS "talepNo", ${GORUNEN_TALEP_DURUMU} AS "talepDurumu", coalesce(p.no, nullif(p.siparis_no, '')) AS "siparisNo", ${SIPARIS_SATIRI_GELISI}::text AS "beklenenTeslim",
            s.miktar::text AS miktar, coalesce(m.toplam, 0)::text AS teslim, (p.logo_kapatma_durumu IS NOT NULL) AS kapali,
            tk.firma_id AS "firmaId", nullif(tk.tedarikci_adi, '') AS "tedarikciAdi", s.birim, nullif(k.ad, '') AS "kalemAdi", s.id::int AS "satirId"
       FROM satin_alma_talep_kalemi k
       JOIN satin_alma_talep t ON t.id = k.talep_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN satin_alma_siparis_satiri s ON s.talep_id = k.talep_id AND s.kalem_id = k.id
       LEFT JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       LEFT JOIN satin_alma_teklif tk ON tk.talep_id = p.talep_id AND tk.id = p.teklif_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE t.durum <> 'iptal' AND t.birlesen_talep_id IS NULL
        AND (${KALEM_EMRI} = ANY($1::int[]) OR coalesce(s.is_emri_id, k.is_emri_id) = ANY($2::int[]))
      ORDER BY t.yil, t.sira, k.sira`,
    [uretimEmriIdleri, isEmriIdleri],
  );
}

// 3349: talebin kalemlerinin (ya da sipariş satırlarının) bağlı olduğu fason iş emirleri.
export async function talepIsEmirleriOku(db: Db, talepId: string): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT coalesce(s.is_emri_id, k.is_emri_id) AS id
       FROM satin_alma_talep_kalemi k
       LEFT JOIN satin_alma_siparis_satiri s ON s.talep_id = k.talep_id AND s.kalem_id = k.id
      WHERE k.talep_id = $1 AND coalesce(s.is_emri_id, k.is_emri_id) IS NOT NULL
      ORDER BY 1`,
    [talepId],
  )).map((x) => x.id);
}

// D7: numarası ya da Logo kayıt numarası CORE MES siparişine ait mi (Logo'daki sipariş düzeltmesi bunu düzeltmez, G3).
// 4217 D2b: sipariş grubunun fişi de CORE MES'indir (grup numarası ya da Logo kaydı); Logo'da dışarıdan düzeltilmez.
export async function coreSiparisiMi(db: Db, no: string, logoKayitNo: string): Promise<boolean> {
  return (await db.tek(`SELECT 1 WHERE EXISTS (SELECT 1 FROM satin_alma_siparis WHERE (no = $1 OR logo_kayit_no = $2) AND ${LOGOYA_YAZILIR('')})
      OR EXISTS (SELECT 1 FROM satin_alma_siparis_grubu WHERE no = $1 OR logo_kayit_no = $2)`, [no, logoKayitNo])) !== null;
}

// 3279 a: onaylı listenin "Son 12 ay" sütunu. Firma başına son 12 ayda (tesis günü dahil) verilen sipariş; iptal talep sayılmaz.
// 12 ay geriye PostgreSQL takvimiyle gidilir (29 Şubat 28 Şubat'a düşer).
export function sonYilSiparisSayilari(db: Db, bugun: string): Promise<{ firmaId: number; sayi: number }[]> {
  return db.sorgu(
    `SELECT q.firma_id AS "firmaId", count(*)::int AS sayi
       FROM satin_alma_siparis p
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN satin_alma_talep t ON t.id = p.talep_id AND t.durum <> 'iptal'
      WHERE q.firma_id IS NOT NULL AND p.siparis_tarihi > ($1::date - interval '12 months')::date AND p.siparis_tarihi <= $1::date
      GROUP BY q.firma_id`,
    [bugun],
  );
}

// 3345 a: Logo irsaliye satırının bağlı olduğu sipariş satırı (Logo satır kaydıyla) ve net teslimi; Logo irsaliyeleri sayfası eşleşme için okur.
export function logoSatirliSiparisSatirlari(db: Db, logoSatirRefleri: readonly string[]): Promise<{ logoSatirRef: string; siparisSatiriId: number; siparisNo: string | null; birim: string; teslim: string }[]> {
  return db.sorgu(
    `SELECT s.logo_satir_ref AS "logoSatirRef", s.id AS "siparisSatiriId", p.no AS "siparisNo", s.birim,
            coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0)::text AS teslim
       FROM satin_alma_siparis_satiri s JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
      WHERE s.logo_satir_ref = ANY($1::text[])`,
    [[...new Set(logoSatirRefleri)]],
  );
}

// 3384 a: Logo özeti için siparişin bütün satırları (CORE numarasıyla); teslim, düzeltmeler düşülmüş net toplamdır. Fiyat yok.
// 4247: logoNo, siparişin Logo'daki fişinin numarasıdır: açık ve Logo kaydı olan grubun üyesinde grup no, değilse siparişin kendi no'su
// (ayrılan grupta üye kendi numarasına döner).
export interface LogoSiparisKalemiOkuma {
  siparisNo: string; logoNo: string; siparisTarihi: string | null; siparisSatiriId: number; kalemAdi: string; miktar: string; birim: string; teslim: string; logoSatirRef: string | null;
}
export function logoSiparisKalemleri(db: Db, nolar: readonly string[]): Promise<LogoSiparisKalemiOkuma[]> {
  return db.sorgu<LogoSiparisKalemiOkuma>(
    `SELECT p.no AS "siparisNo", coalesce(gr.no, p.no) AS "logoNo", p.siparis_tarihi::text AS "siparisTarihi", s.id AS "siparisSatiriId", k.ad AS "kalemAdi", s.miktar::text AS miktar, s.birim,
            coalesce((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0)::text AS teslim, s.logo_satir_ref AS "logoSatirRef"
       FROM satin_alma_siparis p
       JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_siparis_grubu gr ON gr.id = p.grup_id AND gr.durum = 'acik' AND gr.logo_kayit_no IS NOT NULL
      WHERE p.no = ANY($1::text[])
      ORDER BY p.no, k.sira, s.id`,
    [[...new Set(nolar)]],
  );
}

// 3398-2: teklif istenmeden önce stokla karşılaştırılacak kalemler: taslak talebin kartlı, miktarlı kalemleri. Fiyat yok.
// Stoktan karşılamanın engeli (yoksa null): Logo'ya gitmiş, iş emrine, kalıba ya da satış siparişine bağlı (3429-3 F3), teklif, karar, senaryo ya da siparişe girmiş kalem.
const STOKTAN_ENGEL = `CASE WHEN k.logo_satir_ref IS NOT NULL THEN 'logo' WHEN k.is_emri_id IS NOT NULL THEN 'is-emri' WHEN k.die_id IS NOT NULL THEN 'kalip'
          WHEN k.satis_siparis_satiri_id IS NOT NULL THEN 'satis-siparisi'
          WHEN EXISTS (SELECT 1 FROM satin_alma_teklif_satiri s WHERE s.talep_id = k.talep_id AND s.kalem_id = k.id)
            OR EXISTS (SELECT 1 FROM satin_alma_karar_kalemi s WHERE s.talep_id = k.talep_id AND s.kalem_id = k.id)
            OR EXISTS (SELECT 1 FROM satin_alma_siparis_satiri s WHERE s.talep_id = k.talep_id AND s.kalem_id = k.id)
            OR EXISTS (SELECT 1 FROM satin_alma_senaryo_kalemi s WHERE s.talep_id = k.talep_id AND s.kalem_id = k.id)
            OR EXISTS (SELECT 1 FROM satin_alma_senaryo_payi s WHERE s.talep_id = k.talep_id AND s.kalem_id = k.id) THEN 'teklif' END`;
export type StoktanEngel = 'logo' | 'is-emri' | 'kalip' | 'satis-siparisi' | 'teklif';
export interface StokKontroluKalemiOkuma {
  talepId: string; talepNo: string; baslik: string; kalemId: string; ad: string; malzemeNo: number; miktar: string; birim: string;
  uretimEmriId: number | null; ihtiyacTarihi: string | null; engel: StoktanEngel | null;
}
// tek verilirse yalnız o kalem (kilitsiz okuma; yazmadan önce stoktanKalemKilitle kilitler).
export function stokKontroluKalemleriOku(db: Db, sinir: number, tek?: { talepId: string; kalemId: string }): Promise<StokKontroluKalemiOkuma[]> {
  return db.sorgu<StokKontroluKalemiOkuma>(
    `SELECT t.id AS "talepId", t.no AS "talepNo", t.baslik, k.id AS "kalemId", k.ad, c.malzeme_no AS "malzemeNo", k.miktar::text AS miktar, k.birim,
        ${KALEM_EMRI} AS "uretimEmriId", ${KALEM_TERMINI} AS "ihtiyacTarihi", ${STOKTAN_ENGEL} AS engel
       FROM satin_alma_talep t
       JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE t.durum = 'taslak' AND k.miktar IS NOT NULL AND ($2::uuid IS NULL OR (t.id = $2 AND k.id = $3::uuid))
      ORDER BY ${KALEM_TERMINI} NULLS LAST, t.yil, t.sira, k.sira
      LIMIT $1`,
    [sinir, tek?.talepId ?? null, tek?.kalemId ?? null],
  );
}

// 3398-2 a: stoktan karşılanan miktar talep kaleminden düşer; kalem tamamen karşılanırsa silinir ve satırı (jsonb) geri yükleme için döner.
export interface StoktanKalemOkuma { durum: string; ad: string; miktar: string | null; birim: string; malzemeNo: number | null; uretimEmriId: number | null; engel: StoktanEngel | null }
export function stoktanKalemKilitle(db: Db, talepId: string, kalemId: string): Promise<StoktanKalemOkuma | null> {
  return db.tek<StoktanKalemOkuma>(
    `SELECT t.durum, k.ad, k.miktar::text AS miktar, k.birim, c.malzeme_no AS "malzemeNo", ${KALEM_EMRI} AS "uretimEmriId",
        ${STOKTAN_ENGEL} AS engel
       FROM satin_alma_talep t JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE t.id = $1 AND k.id = $2 FOR UPDATE OF t, k`, [talepId, kalemId]);
}
export async function stoktanKalemAzalt(db: Db, talepId: string, kalemId: string, miktar: string): Promise<unknown> {
  const sil = await db.tek<{ satir: unknown }>(
    `DELETE FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND id = $2 AND miktar <= $3::numeric RETURNING to_jsonb(satin_alma_talep_kalemi.*) AS satir`,
    [talepId, kalemId, miktar]);
  if (sil === null) await db.sorgu('UPDATE satin_alma_talep_kalemi SET miktar = miktar - $3::numeric WHERE talep_id = $1 AND id = $2', [talepId, kalemId, miktar]);
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
  return sil?.satir ?? null;
}
export function stoktanTalepKilitle(db: Db, talepId: string): Promise<{ durum: string } | null> {
  return db.tek('SELECT durum FROM satin_alma_talep WHERE id = $1 FOR UPDATE', [talepId]);
}
// Geri alma: kalem duruyorsa miktar eklenir; silinmişse saklanan satır aynı kimlikle geri yüklenir (sıra doluysa sona).
export async function stoktanKalemGeriAl(db: Db, talepId: string, kalemId: string, miktar: string, satir: unknown): Promise<boolean> {
  const g = await db.tek<{ id: string }>('UPDATE satin_alma_talep_kalemi SET miktar = miktar + $3::numeric WHERE talep_id = $1 AND id = $2 RETURNING id',
    [talepId, kalemId, miktar]);
  if (g === null) {
    if (satir === null) return false;
    const eklenen = await db.sorgu(
      `INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, katalog_id, ad, ozellik, miktar, birim, kategori, logo_satir_ref, uygulanan_malzeme_no,
              is_emri_id, kaynak_talep_id, kaynak_sira, kaynak_ihtiyac_tarihi, kaynak_birim, die_id, satis_siparis_satiri_id,
              yalniz_ayni, sartli_kabul, kabul_kaliteleri, kabul_durumlari, kabul_pay_mm, ihtiyac_tarihi, uretim_emri_id,
              form_istenen_teslim, form_aciklama, emre_rezerve)
       SELECT (r).talep_id, (r).id,
              CASE WHEN EXISTS (SELECT 1 FROM satin_alma_talep_kalemi x WHERE x.talep_id = (r).talep_id AND x.sira = (r).sira)
                   THEN (SELECT coalesce(max(sira), 0) + 1 FROM satin_alma_talep_kalemi x WHERE x.talep_id = (r).talep_id) ELSE (r).sira END,
              (r).katalog_id, (r).ad, (r).ozellik, $3::numeric, (r).birim, (r).kategori, (r).logo_satir_ref, (r).uygulanan_malzeme_no,
              (r).is_emri_id, (r).kaynak_talep_id, (r).kaynak_sira, (r).kaynak_ihtiyac_tarihi, (r).kaynak_birim, (r).die_id, (r).satis_siparis_satiri_id,
              -- 3437-2 öncesi saklanan satırda kabul anahtarı yoktur: varsayılan sınır (NOT NULL sütunlar false).
              coalesce((r).yalniz_ayni, false), coalesce((r).sartli_kabul, false), (r).kabul_kaliteleri, (r).kabul_durumlari, (r).kabul_pay_mm,
              (r).ihtiyac_tarihi, (r).uretim_emri_id, (r).form_istenen_teslim, (r).form_aciklama,
              -- 4680 öncesi saklanan satırda işaret yoktur: emre ayrılır.
              coalesce((r).emre_rezerve, true)
         FROM (SELECT jsonb_populate_record(NULL::satin_alma_talep_kalemi, $1::jsonb) AS r) q
        WHERE (r).talep_id = $2 RETURNING id`, [JSON.stringify(satir), talepId, miktar]);
    if (eklenen.length === 0) return false;
  }
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
  return true;
}

// teklif isteme formunun şablonu (tek satır).
export function teklifIstekFormuOku(db: Db): Promise<{ icerik: unknown; surum: number } | null> {
  return db.tek<{ icerik: unknown; surum: number }>('SELECT icerik, surum FROM satin_alma_teklif_istek_formu WHERE tek');
}
export function teklifIstekFormuGuncelle(db: Db, icerik: object, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE satin_alma_teklif_istek_formu SET icerik = $1::jsonb, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE tek AND surum = $2 RETURNING surum`,
    [JSON.stringify(icerik), surum, kisiId],
  );
}

// 3571: talep çiziminin kaynağı ve satın almanın kaldırdığı talep çizimi notu.
export interface CizimKaynagiSatiri {
  ozet: string;
  kaynakTur: 'yuklendi' | 'cizim-merkezi' | 'ortak-dosyalar';
  belgeId: number | null;
  revizyonId: number | null;
  dosyaId: number | null;
  surumSirasi: number | null;
  klasorYolu: string[] | null;
  kaynakTalepId: string | null;
  kaynakTalepNo: string | null;
  ekleyenId: number;
}
export function cizimKaynaklari(db: Db, talepId: string): Promise<CizimKaynagiSatiri[]> {
  return db.sorgu(
    `SELECT k.ozet, k.kaynak_tur AS "kaynakTur", k.belge_id AS "belgeId", k.revizyon_id AS "revizyonId", k.dosya_id AS "dosyaId",
            k.surum_sirasi AS "surumSirasi", k.klasor_yolu AS "klasorYolu", k.kaynak_talep_id AS "kaynakTalepId", t.no AS "kaynakTalepNo",
            k.ekleyen_id AS "ekleyenId"
       FROM satin_alma_talep_cizim_kaynagi k LEFT JOIN satin_alma_talep t ON t.id = k.kaynak_talep_id
      WHERE k.talep_id = $1 ORDER BY k.zaman, k.ozet`,
    [talepId],
  );
}
export async function cizimKaynagiYaz(db: Db, talepId: string, k: Omit<CizimKaynagiSatiri, 'kaynakTalepNo'>): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_cizim_kaynagi (talep_id, ozet, kaynak_tur, belge_id, revizyon_id, dosya_id, surum_sirasi, klasor_yolu, kaynak_talep_id, ekleyen_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (talep_id, ozet) DO UPDATE SET kaynak_tur = EXCLUDED.kaynak_tur, belge_id = EXCLUDED.belge_id, revizyon_id = EXCLUDED.revizyon_id,
       dosya_id = EXCLUDED.dosya_id, surum_sirasi = EXCLUDED.surum_sirasi, klasor_yolu = EXCLUDED.klasor_yolu, kaynak_talep_id = EXCLUDED.kaynak_talep_id,
       ekleyen_id = EXCLUDED.ekleyen_id, zaman = now()`,
    [talepId, k.ozet, k.kaynakTur, k.belgeId, k.revizyonId, k.dosyaId, k.surumSirasi, k.klasorYolu, k.kaynakTalepId, k.ekleyenId],
  );
}
export async function cizimKaynagiSil(db: Db, talepId: string, ozet: string): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_talep_cizim_kaynagi WHERE talep_id = $1 AND ozet = $2', [talepId, ozet]);
}
export async function cizimKaldirmaYaz(db: Db, talepId: string, ad: string, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_talep_cizim_kaldirma (talep_id, ad, kaldiran_id) VALUES ($1, $2, $3)', [talepId, ad.slice(0, 200), kisiId]);
}
export function cizimKaldirmalari(db: Db, talepId: string): Promise<{ ad: string; kaldiranId: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT ad, kaldiran_id AS "kaldiranId", ${zamanMetni('zaman')} AS zaman FROM satin_alma_talep_cizim_kaldirma WHERE talep_id = $1 ORDER BY zaman, id`,
    [talepId],
  );
}
// ---- 3574-1: sipariş satırları (pay, satır termini, firma başlığı) ve onay bekleyen sipariş.
// Siparişte açılan firmanın kaydı (R2); var olan kaydın kaynağı değişmez.
export async function teklifKaynaginiYaz(db: Db, talepId: string, teklifIdleri: readonly string[]): Promise<void> {
  if (teklifIdleri.length === 0) return;
  await db.sorgu("UPDATE satin_alma_teklif SET kaynak = 'siparis' WHERE talep_id = $1 AND id = ANY($2::uuid[])", [talepId, [...teklifIdleri]]);
}
// Bölünen kalemin yeni payı kaynağın kalem başına alanlarını (kalem termini, emri ve rezerve işareti) taşır; kimlik ve sıra kendisinindir.
export async function kalemAyrintisiniKopyala(db: Db, talepId: string, kopyalar: readonly { kaynak: string; yeni: string }[]): Promise<void> {
  if (kopyalar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi n SET ihtiyac_tarihi = o.ihtiyac_tarihi, uretim_emri_id = o.uretim_emri_id, emre_rezerve = o.emre_rezerve
       FROM unnest($2::uuid[], $3::uuid[]) AS c(kaynak, yeni)
       JOIN satin_alma_talep_kalemi o ON o.talep_id = $1 AND o.id = c.kaynak
      WHERE n.talep_id = $1 AND n.id = c.yeni`,
    [talepId, kopyalar.map((x) => x.kaynak), kopyalar.map((x) => x.yeni)]);
}
export async function siparisSatirBilgileriYaz(
  db: Db, talepId: string, satirlar: readonly { teklifId: string; kalemId: string; beklenenTeslim: string | null; notlar: string }[],
): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_siparis_satiri s SET beklenen_teslim = b.termin, notlar = b.notlar
       FROM unnest($2::uuid[], $3::uuid[], $4::date[], $5::text[]) AS b(teklif, kalem, termin, notlar)
      WHERE s.talep_id = $1 AND s.teklif_id = b.teklif AND s.kalem_id = b.kalem`,
    [talepId, satirlar.map((x) => x.teklifId), satirlar.map((x) => x.kalemId), satirlar.map((x) => x.beklenenTeslim), satirlar.map((x) => x.notlar)]);
}
export interface SiparisOnerisiOkuma {
  talepId: string; tur: 'siparis-ver' | 'siparis-degistir'; govde: unknown; onayliTutar: string | null; yeniTutar: string | null; yeniFirmalar: string[]; gerekce: string;
  onerenKisiId: number; zaman: string;
}
export function siparisOnerileriOku(db: Db, talepIdleri: readonly string[]): Promise<SiparisOnerisiOkuma[]> {
  if (talepIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SiparisOnerisiOkuma>(
    `SELECT talep_id AS "talepId", tur, govde, onayli_tutar::text AS "onayliTutar", yeni_tutar::text AS "yeniTutar", yeni_firmalar AS "yeniFirmalar",
            gerekce, oneren_kisi_id AS "onerenKisiId", ${ISO('olusturma')} AS zaman
       FROM satin_alma_siparis_onerisi WHERE talep_id = ANY($1::uuid[])`,
    [[...talepIdleri]]);
}
// Talep başına tek bekleyen (birincil anahtar): ikinci öneri çakışır, sessizce üstüne yazılmaz.
export async function siparisOnerisiEkle(db: Db, o: Omit<SiparisOnerisiOkuma, 'zaman'>): Promise<boolean> {
  const r = await db.sorgu(
    `INSERT INTO satin_alma_siparis_onerisi (talep_id, tur, govde, onayli_tutar, yeni_tutar, yeni_firmalar, gerekce, oneren_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (talep_id) DO NOTHING RETURNING talep_id`,
    [o.talepId, o.tur, JSON.stringify(o.govde), o.onayliTutar, o.yeniTutar, o.yeniFirmalar, o.gerekce, o.onerenKisiId]);
  return r.length > 0;
}
// 3574-1 Risk L1: Logo'ya gitmiş talep kalemi (talep satırı Logo'da); bölünürse yeni pay Logo karşılaması göndermez, bölünmez.
export async function logoyaGitmisKalemler(db: Db, talepId: string): Promise<string[]> {
  return (await db.sorgu<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND logo_satir_ref IS NOT NULL', [talepId])).map((x) => x.id);
}
export async function siparisOnerisiSil(db: Db, talepId: string): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_siparis_onerisi WHERE talep_id = $1', [talepId]);
}

// ---- 3574-2a: sipariş değişikliği. Yazımlar yalnız değişikliğin dokunduğu alanlardır; talep kaydının bütününü yeniden yazmaz.
// Faturaya eşlenmiş (kaldırılmış eşleme dahil) sipariş satırlarının kalemleri: fiyatı değişmez, satır iptal edilmez.
export async function faturaliSiparisKalemleri(db: Db, talepId: string, teklifId: string): Promise<Set<string>> {
  const r = await db.sorgu<{ kalemId: string }>(
    `SELECT DISTINCT s.kalem_id AS "kalemId" FROM satin_alma_fatura_eslemesi e JOIN satin_alma_siparis_satiri s ON s.id = e.siparis_satiri_id
      WHERE s.talep_id = $1 AND s.teklif_id = $2`, [talepId, teklifId]);
  return new Set(r.map((x) => x.kalemId));
}
export async function teklifFiyatlariYaz(db: Db, talepId: string, teklifId: string, fiyatlar: readonly { kalemId: string; birimFiyat: string }[]): Promise<void> {
  if (fiyatlar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_teklif_satiri s SET birim_fiyat = f.fiyat FROM unnest($3::uuid[], $4::numeric[]) AS f(kalem, fiyat)
      WHERE s.talep_id = $1 AND s.teklif_id = $2 AND s.kalem_id = f.kalem`,
    [talepId, teklifId, fiyatlar.map((x) => x.kalemId), fiyatlar.map((x) => x.birimFiyat)]);
}
export async function teklifKalemKosullariYaz(
  db: Db, talepId: string, teklifId: string, kosullar: readonly { kalemId: string; vadeGun: number | null; teslimSekli: string | null }[],
): Promise<void> {
  if (kosullar.length === 0) return;
  await db.sorgu(
    `UPDATE satin_alma_teklif_satiri s SET vade_gun = f.vade, teslim_sekli = f.sekil FROM unnest($3::uuid[], $4::int[], $5::text[]) AS f(kalem, vade, sekil)
      WHERE s.talep_id = $1 AND s.teklif_id = $2 AND s.kalem_id = f.kalem`,
    [talepId, teklifId, kosullar.map((x) => x.kalemId), kosullar.map((x) => x.vadeGun), kosullar.map((x) => x.teslimSekli)]);
}
export async function teklifVadesiYaz(db: Db, talepId: string, teklifId: string, vadeGun: number): Promise<void> {
  await db.sorgu('UPDATE satin_alma_teklif SET vade_gun = $3 WHERE talep_id = $1 AND id = $2', [talepId, teklifId, vadeGun]);
}
export async function teklifTeslimSekliYaz(db: Db, talepId: string, teklifId: string, teslimSekli: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_teklif SET teslim_sekli = $3 WHERE talep_id = $1 AND id = $2', [talepId, teklifId, teslimSekli]);
}
// Sürümü sipariş değişikliği komutu arttırmıştır; burada yalnız alan yazılır.
export async function siparisinTeslimYontemiYaz(db: Db, talepId: string, teslimYontemi: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_talep SET teslim_yontemi = $2 WHERE id = $1', [talepId, teslimYontemi]);
}
// Başlık alanları yazılır ve değişiklik numarası bir artar; yeni numara döner.
export async function siparisBasligiYaz(db: Db, talepId: string, teklifId: string,
  b: { kdvOrani: string | null; teslimYeri: string; tedarikciAdresi?: string | undefined; tedarikciNotu: string; icNot: string }): Promise<number> {
  const [r] = await db.sorgu<{ no: number }>(
    `UPDATE satin_alma_siparis SET kdv_orani = $3, teslim_yeri = $4, tedarikci_notu = $5, ic_not = $6, tedarikci_adresi = coalesce($7, tedarikci_adresi), degisiklik_no = degisiklik_no + 1
      WHERE talep_id = $1 AND teklif_id = $2 RETURNING degisiklik_no AS no`,
    [talepId, teklifId, b.kdvOrani, b.teslimYeri, b.tedarikciNotu, b.icNot, b.tedarikciAdresi ?? null]);
  if (r === undefined) throw new Error('Sipariş bulunamadı.');
  return r.no;
}
// Teslimi olmayan iptal satırı: talep kalemi silinir (sipariş satırı, teklif fiyatı ve karar bölünmesi onunla gider).
export async function talepKalemleriniSil(db: Db, talepId: string, kalemIdleri: readonly string[]): Promise<void> {
  if (kalemIdleri.length === 0) return;
  // Sipariş satırı kalemle birlikte silinir; Logo'daki satır numarası altKayitlariYaz'daki gibi siparişte saklanır.
  await db.sorgu(
    `UPDATE satin_alma_siparis p SET logo_kaldirilan_satir_refleri = p.logo_kaldirilan_satir_refleri || x.refler
       FROM (SELECT teklif_id, array_agg(logo_satir_ref ORDER BY id) AS refler FROM satin_alma_siparis_satiri
              WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[]) AND logo_satir_ref IS NOT NULL GROUP BY teklif_id) x
      WHERE p.talep_id = $1 AND p.teklif_id = x.teklif_id`, [talepId, [...kalemIdleri]]);
  await db.sorgu('DELETE FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND id = ANY($2::uuid[])', [talepId, [...kalemIdleri]]);
}
export interface SiparisDegisikligiOkuma {
  talepId: string; id: string; teklifId: string; degisiklikNo: number | null; sonuc: 'onaysiz' | 'onaylandi' | 'reddedildi' | 'geri-alindi';
  ozet: unknown; onceTutar: string | null; sonraTutar: string | null; gerekce: string; teyitKisi: string; teyitTarihi: string | null;
  yapanKisiId: number; onaylayanKisiId: number | null; kararNotu: string; dortGozsuz: boolean; zaman: string; vekaletId: number | null;
}
export function siparisDegisiklikleriOku(db: Db, talepIdleri: readonly string[]): Promise<SiparisDegisikligiOkuma[]> {
  if (talepIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SiparisDegisikligiOkuma>(
    `SELECT talep_id AS "talepId", id, teklif_id AS "teklifId", degisiklik_no AS "degisiklikNo", sonuc, ozet, once_tutar::text AS "onceTutar",
            sonra_tutar::text AS "sonraTutar", gerekce, teyit_kisi AS "teyitKisi", teyit_tarihi::text AS "teyitTarihi", yapan_kisi_id AS "yapanKisiId",
            onaylayan_kisi_id AS "onaylayanKisiId", karar_notu AS "kararNotu", dort_gozsuz AS "dortGozsuz", ${ISO('olusturma')} AS zaman,
            vekalet_id AS "vekaletId"
       FROM satin_alma_siparis_degisikligi WHERE talep_id = ANY($1::uuid[]) ORDER BY olusturma DESC, id`,
    [[...talepIdleri]]);
}
export async function siparisDegisikligiEkle(
  db: Db, d: Omit<SiparisDegisikligiOkuma, 'zaman' | 'talepId' | 'vekaletId'> & { talepId: string; oneriZamani: string | null; vekaletId?: number | null },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_siparis_degisikligi (id, talep_id, teklif_id, degisiklik_no, sonuc, ozet, once_tutar, sonra_tutar, gerekce, teyit_kisi,
       teyit_tarihi, yapan_kisi_id, onaylayan_kisi_id, karar_notu, dort_gozsuz, oneri_zamani, vekalet_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [d.id, d.talepId, d.teklifId, d.degisiklikNo, d.sonuc, JSON.stringify(d.ozet), d.onceTutar, d.sonraTutar, d.gerekce, d.teyitKisi, d.teyitTarihi,
      d.yapanKisiId, d.onaylayanKisiId, d.kararNotu, d.dortGozsuz, d.oneriZamani, d.vekaletId ?? null]);
}

// 3590 (P1): kalan kalemlerin gideceği talep kaynağın başlığıyla açılır; açan, talep eden, emir ve proje kaynaktandır (S6). Numara olağan sayaçtan.
// Teklif toplanırken ayrılan parça toplanmaya devam eder; eksik teklifle değerlendirmede görünmesin.
export async function ayrilanTalepEkle(db: Db, kaynakId: string, yeniId: string, no: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep (id, no, acan_kisi_id, baslik, birim, talep_eden_kisi_id, oncelik, ihtiyac_tarihi, notlar, durum, iptal_nedeni,
       agirlik_maliyet, agirlik_termin, agirlik_tedarikci, agirlik_garanti, uretim_emri_id, proje_id, kategori, idari_talep_id, teslim_yontemi, genel_proje, ayrildigi_talep_id)
     SELECT $2, $3, acan_kisi_id, baslik, birim, talep_eden_kisi_id, oncelik, ihtiyac_tarihi, notlar, CASE WHEN durum = 'teklif_isteniyor' THEN durum ELSE 'degerlendirme' END, '',
       agirlik_maliyet, agirlik_termin, agirlik_tedarikci, agirlik_garanti, uretim_emri_id, proje_id, kategori, idari_talep_id, teslim_yontemi, genel_proje, id
       FROM satin_alma_talep WHERE id = $1`,
    [kaynakId, yeniId, no],
  );
  await talepEdenGecmisiniKopyala(db, yeniId, [kaynakId]);
  await db.sorgu(
    `INSERT INTO satin_alma_teklif_istegi (talep_id, firma_id, gonderim, son_tarih, kalem_secimli, secim_durumu, secen_kisi_id, secim_zamani)
     SELECT $2, firma_id, gonderim, son_tarih, kalem_secimli, secim_durumu, secen_kisi_id, secim_zamani FROM satin_alma_teklif_istegi WHERE talep_id = $1`,
    [kaynakId, yeniId]);
}

// 3590 (S3, S4): kalem taşınır, kopyalanmaz (kimlik, sayı kimliği, emir ve satış bağı, alternatif kartı kalemle gider). Kaleme fiyat vermiş teklifin
// başlığı yeni kimlikle kopyalanır; satırları, basamakları ve senaryo payları yeni talebe geçer. İlk toplam iki tarafta kalem payıyla bölünür:
// ayırma revizyon saymaz, tasarruf şişmez. Kaynağın kararı silinir; komut yeni kararı aynı işlemde yazar. Dönen eşleme: eski teklif -> yeni teklif.
// Nakliye ve masraf teklifin bütünü içindir, tedarikçi bir kez alır: teklif kaynakta seçildiyse orada kalır, kopyası sıfırlanır; seçilmediyse
// kopya tam taşır (karşılaştırma eksik kalmasın). Orana bölünmez: kalan başka tedarikçiye giderse pay hiçbir siparişte görünmezdi.
// `kararKalir` (kısmi onay): kaynağın kararı silinmez (seçen, tarih, gerekçe ve kilitli kur onaylananla aynı kalsın); ayrılan kalemlerin
// seçimi ve gönderim anındaki önerisi yeni teklif kimlikleriyle yeni talebin kararına yazılır.
export async function kalemleriAyrilanTalebeTasi(
  db: Db, kaynakId: string, yeniId: string, kalemIdleri: readonly string[], secilenTeklifler: readonly string[], kararKalir = false,
): Promise<{ eski: string; yeni: string; masrafKaldi: boolean }[]> {
  type Secim = { kalemId: string; teklifId: string };
  const secimAl = (tablo: string): Promise<Secim[]> => db.sorgu<Secim>(
    `DELETE FROM ${tablo} WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[]) RETURNING kalem_id AS "kalemId", teklif_id AS "teklifId"`, [kaynakId, kalemIdleri]);
  const secimler = kararKalir ? await secimAl('satin_alma_karar_kalemi') : [];
  const oneriler = kararKalir ? await secimAl('satin_alma_karar_onerisi') : [];
  if (!kararKalir) await db.sorgu('DELETE FROM satin_alma_karar WHERE talep_id = $1', [kaynakId]);
  const teklifler = await db.sorgu<{ eski: string; yeni: string; ilk: string | null; toplam: string | null; masrafKaldi: boolean }>(
    `SELECT t.id AS eski, gen_random_uuid() AS yeni, t.ilk_toplam AS ilk, satin_alma_teklif_toplami(t.talep_id, t.id) AS toplam,
            t.id = ANY($3::uuid[]) AND (CASE WHEN t.nakliye_dahil THEN 0 ELSE t.nakliye END) + t.diger_masraf + COALESCE(t.baska_masraf, 0) > 0 AS "masrafKaldi"
       FROM satin_alma_teklif t WHERE t.talep_id = $1
        AND EXISTS (SELECT 1 FROM satin_alma_teklif_satiri x WHERE x.talep_id = t.talep_id AND x.teklif_id = t.id AND x.kalem_id = ANY($2::uuid[]))
      ORDER BY t.sira, t.id`, [kaynakId, kalemIdleri, secilenTeklifler]);
  const eslem = [teklifler.map((t) => t.eski), teklifler.map((t) => t.yeni)];
  await db.sorgu(
    `INSERT INTO satin_alma_teklif (talep_id, id, sira, firma_id, tedarikci_adi, teklif_tarihi, gecerlilik, para_birimi, kur, iskonto_yuzdesi, nakliye,
       diger_masraf, teslim_sekli, nakliye_dahil, termin_gun, vade_gun, avans_yuzdesi, garanti_ay, teknik_uygun, notlar, ilk_toplam, revizyon, olusturma,
       odeme_yontemi, kaynak, baska_masraf)
     SELECT $2, m.yeni, t.sira, t.firma_id, t.tedarikci_adi, t.teklif_tarihi, t.gecerlilik, t.para_birimi, t.kur, t.iskonto_yuzdesi,
       CASE WHEN m.kaldi THEN 0 ELSE t.nakliye END, CASE WHEN m.kaldi THEN 0 ELSE t.diger_masraf END, t.teslim_sekli, t.nakliye_dahil, t.termin_gun, t.vade_gun, t.avans_yuzdesi, t.garanti_ay, t.teknik_uygun, t.notlar, t.ilk_toplam,
       t.revizyon, t.olusturma, t.odeme_yontemi, t.kaynak,
       CASE WHEN m.kaldi AND t.baska_masraf IS NOT NULL THEN 0 ELSE t.baska_masraf END
       FROM unnest($3::uuid[], $4::uuid[], $5::boolean[]) AS m(eski, yeni, kaldi) JOIN satin_alma_teklif t ON t.talep_id = $1 AND t.id = m.eski`,
    [kaynakId, yeniId, ...eslem, teklifler.map((t) => t.masrafKaldi)]);
  const satirlar = await db.sorgu<Record<string, unknown>>(
    `SELECT * FROM satin_alma_teklif_satiri WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`, [kaynakId, kalemIdleri]);
  const basamaklar = await db.sorgu<{ teklifId: string; kalemId: string; esik: string; birimFiyat: string }>(
    `SELECT teklif_id AS "teklifId", kalem_id AS "kalemId", esik, birim_fiyat AS "birimFiyat" FROM satin_alma_teklif_fiyat_basamagi
      WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`, [kaynakId, kalemIdleri]);
  const senaryolar = await db.sorgu<{ eski: string; yeni: string }>(
    `SELECT s.id AS eski, gen_random_uuid() AS yeni FROM satin_alma_senaryo s WHERE s.talep_id = $1
        AND (EXISTS (SELECT 1 FROM satin_alma_senaryo_payi x WHERE x.talep_id = s.talep_id AND x.senaryo_id = s.id AND x.kalem_id = ANY($2::uuid[]))
          OR EXISTS (SELECT 1 FROM satin_alma_senaryo_kalemi x WHERE x.talep_id = s.talep_id AND x.senaryo_id = s.id AND x.kalem_id = ANY($2::uuid[])))`,
    [kaynakId, kalemIdleri]);
  const senEslem = [senaryolar.map((x) => x.eski), senaryolar.map((x) => x.yeni)];
  await db.sorgu(
    `INSERT INTO satin_alma_senaryo (talep_id, id, ad, kisi_id, olusturma)
     SELECT $2, m.yeni, s.ad, s.kisi_id, s.olusturma FROM unnest($3::uuid[], $4::uuid[]) AS m(eski, yeni) JOIN satin_alma_senaryo s ON s.talep_id = $1 AND s.id = m.eski`,
    [kaynakId, yeniId, ...senEslem]);
  const paylar = await db.sorgu<{ senaryoId: string; kalemId: string; teklifId: string; miktar: string }>(
    `SELECT senaryo_id AS "senaryoId", kalem_id AS "kalemId", teklif_id AS "teklifId", miktar FROM satin_alma_senaryo_payi
      WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`, [kaynakId, kalemIdleri]);
  const dengeler = await db.sorgu<{ senaryoId: string; kalemId: string; denge: string | null }>(
    `SELECT senaryo_id AS "senaryoId", kalem_id AS "kalemId", denge FROM satin_alma_senaryo_kalemi WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`,
    [kaynakId, kalemIdleri]);
  // 4508 (Risk 1b, 2): seçimli isteğin kalem satırı kalemle yeni talebe aynı firmayla geçer (gönderimi korunur).
  const istekKalemleri = await db.sorgu<{ firmaId: number; kalemId: string; gonderim: string | null }>(
    `SELECT firma_id AS "firmaId", kalem_id AS "kalemId", gonderim::text FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`,
    [kaynakId, kalemIdleri]);
  // Kalemin kaynaktaki çocukları silinir (basamak satırla gider); kalem satırı böylece yerinde yeni talebe geçer.
  for (const t of ['satin_alma_teklif_satiri', 'satin_alma_senaryo_payi', 'satin_alma_senaryo_kalemi', 'satin_alma_teklif_istegi_kalemi']) {
    await db.sorgu(`DELETE FROM ${t} WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])`, [kaynakId, kalemIdleri]);
  }
  await db.sorgu(
    `UPDATE satin_alma_talep_kalemi k SET talep_id = $2, sira = y.sira
       FROM (SELECT id, row_number() OVER (ORDER BY sira, id) AS sira FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND id = ANY($3::uuid[])) y
      WHERE k.talep_id = $1 AND k.id = y.id`, [kaynakId, yeniId, kalemIdleri]);
  await db.sorgu(
    `INSERT INTO satin_alma_teklif_istegi_kalemi (talep_id, firma_id, kalem_id, gonderim) SELECT $1, * FROM unnest($2::int[], $3::uuid[], $4::date[])`,
    [yeniId, istekKalemleri.map((x) => x.firmaId), istekKalemleri.map((x) => x.kalemId), istekKalemleri.map((x) => x.gonderim)]);
  // Taşınan kalemi istenmemiş firmanın seçimli isteği yeni talepte kalmaz; kalemi tümüyle giden seçimli istek kaynakta teklifsizse kalkar.
  await bosSecimliIstekleriSil(db, yeniId);
  await bosSecimliIstekleriSil(db, kaynakId);
  const yeniTeklif = new Map(teklifler.map((t) => [t.eski, t.yeni]));
  const yeniSenaryo = new Map(senaryolar.map((x) => [x.eski, x.yeni]));
  // Satır bütün sütunlarıyla taşınır (alternatif sonucu ve izni dahil): yeni sütun eklenince burası değişmeden onu da taşır.
  await db.sorgu(
    `INSERT INTO satin_alma_teklif_satiri SELECT (jsonb_populate_record(NULL::satin_alma_teklif_satiri, r)).* FROM jsonb_array_elements($1::jsonb) AS r`,
    [JSON.stringify(satirlar.map((r) => ({ ...r, talep_id: yeniId, teklif_id: yeniTeklif.get(r['teklif_id'] as string) })))]);
  await db.sorgu(
    `INSERT INTO satin_alma_teklif_fiyat_basamagi (talep_id, teklif_id, kalem_id, esik, birim_fiyat) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::numeric[], $5::numeric[])`,
    [yeniId, basamaklar.map((b) => yeniTeklif.get(b.teklifId)), basamaklar.map((b) => b.kalemId), basamaklar.map((b) => b.esik), basamaklar.map((b) => b.birimFiyat)]);
  await db.sorgu(
    `INSERT INTO satin_alma_senaryo_payi (talep_id, senaryo_id, kalem_id, teklif_id, miktar) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::uuid[], $5::numeric[])`,
    [yeniId, paylar.map((x) => yeniSenaryo.get(x.senaryoId)), paylar.map((x) => x.kalemId), paylar.map((x) => yeniTeklif.get(x.teklifId)), paylar.map((x) => x.miktar)]);
  await db.sorgu(
    `INSERT INTO satin_alma_senaryo_kalemi (talep_id, senaryo_id, kalem_id, denge) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::numeric[])`,
    [yeniId, dengeler.map((x) => yeniSenaryo.get(x.senaryoId)), dengeler.map((x) => x.kalemId), dengeler.map((x) => x.denge)]);
  // Pazarlık izi: ilk toplam ayırmadan önceki ilk/toplam oranıyla iki tarafa bölünür; revizyon değişmez.
  await db.sorgu(
    `UPDATE satin_alma_teklif t SET ilk_toplam = round(m.ilk * satin_alma_teklif_toplami(t.talep_id, t.id) / m.toplam, 4)
       FROM unnest($2::uuid[], $3::uuid[], $4::numeric[], $5::numeric[]) AS m(eski, yeni, ilk, toplam)
      WHERE m.ilk IS NOT NULL AND m.toplam > 0 AND ((t.talep_id = $1 AND t.id = m.eski) OR (t.talep_id = $6 AND t.id = m.yeni))`,
    [kaynakId, ...eslem, teklifler.map((t) => t.ilk), teklifler.map((t) => t.toplam), yeniId]);
  if (kararKalir) {
    await db.sorgu(
      `INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, gerekce, karar_veren_kisi_id, karar_tarihi, ogrenilenler)
       SELECT $2, k.mod, m.yeni, k.gerekce, k.karar_veren_kisi_id, k.karar_tarihi, k.ogrenilenler
         FROM satin_alma_karar k LEFT JOIN unnest($3::uuid[], $4::uuid[]) AS m(eski, yeni) ON m.eski = k.teklif_id
        WHERE k.talep_id = $1 AND (m.yeni IS NOT NULL OR (k.mod = 'bolunmus' AND $5::boolean))`, [kaynakId, yeniId, ...eslem, secimler.length > 0]);
    for (const [tablo, liste] of [['satin_alma_karar_kalemi', secimler], ['satin_alma_karar_onerisi', oneriler]] as const) {
      const tasinan = liste.flatMap((x) => (yeniTeklif.has(x.teklifId) ? [{ kalemId: x.kalemId, teklifId: yeniTeklif.get(x.teklifId)! }] : []));
      await db.sorgu(
        `INSERT INTO ${tablo} (talep_id, kalem_id, teklif_id) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[]) WHERE EXISTS (SELECT 1 FROM satin_alma_karar WHERE talep_id = $1)`,
        [yeniId, tasinan.map((x) => x.kalemId), tasinan.map((x) => x.teklifId)]);
    }
  }
  return teklifler.map((t) => ({ eski: t.eski, yeni: t.yeni, masrafKaldi: t.masrafKaldi }));
}

// 3590: ayırma ailesi (kök ve ondan ayrılanlar, zincir dahil); tek üyeli aile dönmez. Onay basamağı ailenin karar toplamından (S5).
export async function ayrilmaAilesi(db: Db, id: string): Promise<{ id: string; no: string; durum: string }[]> {
  return db.sorgu(
    `WITH RECURSIVE yukari AS (SELECT id, ayrildigi_talep_id FROM satin_alma_talep WHERE id = $1
                               UNION ALL SELECT t.id, t.ayrildigi_talep_id FROM satin_alma_talep t JOIN yukari y ON t.id = y.ayrildigi_talep_id),
          kok AS (SELECT id FROM yukari WHERE ayrildigi_talep_id IS NULL),
          asagi AS (SELECT id FROM kok UNION ALL SELECT t.id FROM satin_alma_talep t JOIN asagi a ON t.ayrildigi_talep_id = a.id)
     SELECT t.id, t.no, t.durum FROM satin_alma_talep t WHERE t.id IN (SELECT id FROM asagi) AND (SELECT count(*) FROM asagi) > 1
      ORDER BY t.olusturma, t.no`, [id]);
}

// Dönen parçada retin sahibi, vekaleti ve dört göz işareti aynı işlemde yazılan onayınkidir.
export async function donenParcayaRetYaz(db: Db, onayId: string, talepId: string, notlar: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_onay (id, talep_id, kisi_id, sonuc, dort_gozsuz, notlar, vekalet_id)
     SELECT gen_random_uuid(), $2, kisi_id, 'ret', dort_gozsuz, $3, vekalet_id FROM satin_alma_onay WHERE id = $1`, [onayId, talepId, notlar]);
}
// Bölünen talebin parçalarındaki teklifler ve taşıdıkları masraf; parça yoksa boş. Ayırma `olusturma`yı aynen kopyalar, kayıt onu değiştirmez.
export function bolunenMasraflar(db: Db, aile: readonly string[]): Promise<MasrafKopyasi[]> {
  return db.sorgu<MasrafKopyasi>(
    `SELECT t.id AS "talepId", t.no AS "talepNo", t.durum, q.id AS "teklifId", q.sira,
            concat_ws('|', q.olusturma, q.para_birimi, coalesce(q.firma_id::text, q.tedarikci_adi)) AS iz,
            t.durum IN ('onayda', 'siparis_verildi') AND (EXISTS (SELECT 1 FROM satin_alma_karar k WHERE k.talep_id = t.id AND k.teklif_id = q.id)
              OR EXISTS (SELECT 1 FROM satin_alma_karar_kalemi k WHERE k.talep_id = t.id AND k.teklif_id = q.id)) AS kararda,
            q.nakliye_dahil AS "nakliyeDahil", q.nakliye, q.diger_masraf AS "digerMasraf", q.baska_masraf AS "baskaMasraf"
       FROM satin_alma_talep t JOIN satin_alma_teklif q ON q.talep_id = t.id WHERE t.id = ANY($1::uuid[]) ORDER BY t.olusturma, t.no, q.sira, q.id`, [aile]);
}
// Masraf pazarlık değildir: ilk toplam aynı oranla kayar, revizyon artmaz. Sürüm artar ki açık formdaki eski masraf geri yazılmasın.
export async function bolunenMasrafiYaz(db: Db, m: MasrafYazimi): Promise<void> {
  const once = await db.tek<{ toplam: string | null }>('SELECT satin_alma_teklif_toplami(talep_id, id) AS toplam FROM satin_alma_teklif WHERE talep_id = $1 AND id = $2', [m.talepId, m.teklifId]);
  await db.sorgu('UPDATE satin_alma_teklif SET nakliye = $3, diger_masraf = $4, baska_masraf = $5 WHERE talep_id = $1 AND id = $2', [m.talepId, m.teklifId, m.nakliye, m.digerMasraf, m.baskaMasraf]);
  await db.sorgu(
    `UPDATE satin_alma_teklif SET ilk_toplam = round(ilk_toplam * satin_alma_teklif_toplami(talep_id, id) / $3::numeric, 4)
      WHERE talep_id = $1 AND id = $2 AND ilk_toplam IS NOT NULL AND $3::numeric > 0`, [m.talepId, m.teklifId, once?.toplam ?? null]);
}

// 3590 (S9): talebin ayrıldığı talep ve ondan ayrılanlar (kalem sayısıyla); tutar taşımaz.
export function ayrilmaBaglariOku(db: Db, idler: readonly string[]): Promise<{ talepId: string; yon: 'kaynak' | 'ayrilan'; id: string; no: string; kalemSayisi: number }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT t.id AS "talepId", 'kaynak' AS yon, k.id, k.no, (SELECT count(*)::int FROM satin_alma_talep_kalemi x WHERE x.talep_id = k.id) AS "kalemSayisi"
       FROM satin_alma_talep t JOIN satin_alma_talep k ON k.id = t.ayrildigi_talep_id WHERE t.id = ANY($1::uuid[])
     UNION ALL
     SELECT a.ayrildigi_talep_id, 'ayrilan', a.id, a.no, (SELECT count(*)::int FROM satin_alma_talep_kalemi x WHERE x.talep_id = a.id)
       FROM satin_alma_talep a WHERE a.ayrildigi_talep_id = ANY($1::uuid[])
     ORDER BY 1, 2, 4`, [idler]);
}

// 3590 (S7): talep fişi Logo kuyruğuna girmiş ya da gitmişse talep bölünmez.
export async function talepLogoyaGirdiMi(db: Db, id: string): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT ((logo_gonderim_durumu IS NOT NULL AND logo_gonderim_durumu <> 'gonderilmeyecek') OR logo_kayit_no IS NOT NULL) AS var
       FROM satin_alma_talep WHERE id = $1`, [id]))?.var ?? false;
}

// ---- 4217-2 D2: sipariş grubu (üst belge). Üye siparişin satırları, teslimi ve finans bağı bu tablolardan etkilenmez.
export async function siparisGrubuNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_siparis_grubu WHERE no = $1', [no])) !== null;
}
export interface GrupAdayiSatiri {
  id: number; talepId: string; teklifId: string; no: string | null; siparisNo: string; grupId: string | null;
  firmaId: number | null; paraBirimi: string; projeId: number | null; talepDurumu: string;
  logoKayitNo: string | null; logoDurumu: string | null; logoDenendi: boolean; kapatildi: boolean; teslimVar: boolean;
  kur: string | null; iskontoYuzdesi: string;
}
// Adaylar satır kilidiyle okunur: aynı siparişi iki kişi aynı anda gruplayamaz; koşullar kilitten sonraki hâle bakar.
export function siparisleriGrupAdayiOlarakKilitle(db: Db, idler: readonly number[]): Promise<GrupAdayiSatiri[]> {
  return db.sorgu<GrupAdayiSatiri>(
    `SELECT p.id, p.talep_id AS "talepId", p.teklif_id AS "teklifId", p.no, p.siparis_no AS "siparisNo", p.grup_id AS "grupId",
        q.firma_id AS "firmaId", q.para_birimi AS "paraBirimi", t.proje_id AS "projeId", t.durum AS "talepDurumu",
        CASE WHEN q.para_birimi = 'TRY' THEN NULL ELSE coalesce(sk.kur, q.kur)::text END AS kur, q.iskonto_yuzdesi::text AS "iskontoYuzdesi",
        p.logo_kayit_no AS "logoKayitNo", p.logo_gonderim_durumu AS "logoDurumu", (p.logo_kapatma_durumu IS NOT NULL) AS kapatildi,
        (p.logo_gonderim_durumu = 'hata' OR p.logo_hata IS NOT NULL OR p.logo_gonderim_zamani IS NOT NULL) AS "logoDenendi",
        EXISTS (SELECT 1 FROM satin_alma_teslim x JOIN satin_alma_siparis_satiri r ON r.id = x.siparis_satiri_id
          WHERE r.talep_id = p.talep_id AND r.teklif_id = p.teklif_id) AS "teslimVar"
       FROM satin_alma_siparis p
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN satin_alma_talep t ON t.id = p.talep_id
       LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = p.talep_id AND sk.para_birimi = q.para_birimi
      WHERE p.id = ANY($1::int[]) ORDER BY p.id
        FOR UPDATE OF p`,
    [idler],
  );
}
export async function siparisGrubuEkle(db: Db, g: { id: string; no: string; firmaId: number; paraBirimi: string; projeId: number | null; kisiId: number }): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_siparis_grubu (id, no, firma_id, para_birimi, proje_id, olusturan_kisi_id) VALUES ($1, $2, $3, $4, $5, $6)',
    [g.id, g.no, g.firmaId, g.paraBirimi, g.projeId, g.kisiId]);
}
export async function siparisleriGrubaBagla(db: Db, grupId: string, idler: readonly number[]): Promise<number> {
  return (await db.sorgu(`UPDATE satin_alma_siparis SET grup_id = $1 WHERE id = ANY($2::int[]) AND grup_id IS NULL AND ${LOGOYA_YAZILIR('')} RETURNING id`, [grupId, idler])).length;
}
export async function siparisleriGruptanCikar(db: Db, grupId: string): Promise<number[]> {
  return (await db.sorgu<{ id: number }>('UPDATE satin_alma_siparis SET grup_id = NULL WHERE grup_id = $1 RETURNING id', [grupId])).map((x) => x.id);
}
export interface SiparisGrubuSatiri {
  id: string; sayiId: number; no: string; firmaId: number; paraBirimi: string; projeId: number | null; durum: 'acik' | 'iptal';
  logoDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoKayitNo: string | null; logoHata: string | null; olusturanKisiId: number; olusturma: string;
  logoIptalDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoIptalHata: string | null;
}
export function siparisGrubuOku(db: Db, id: string, kilitle = false): Promise<SiparisGrubuSatiri | null> {
  return db.tek<SiparisGrubuSatiri>(
    `SELECT id, sayi_id AS "sayiId", no, firma_id AS "firmaId", para_birimi AS "paraBirimi", proje_id AS "projeId", durum, logo_gonderim_durumu AS "logoDurumu",
        logo_kayit_no AS "logoKayitNo", logo_hata AS "logoHata", olusturan_kisi_id AS "olusturanKisiId", ${ISO('olusturma')} AS olusturma,
        logo_iptal_durumu AS "logoIptalDurumu", logo_iptal_hata AS "logoIptalHata"
       FROM satin_alma_siparis_grubu WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`,
    [id],
  );
}
export async function siparisGrubuIptalEt(db: Db, id: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_siparis_grubu SET durum = 'iptal' WHERE id = $1", [id]);
}
export interface SiparisGrubuUyesi { siparisId: number; talepId: string; talepNo: string; no: string | null; siparisNo: string }
export function siparisGrubuUyeleriOku(db: Db, grupId: string): Promise<SiparisGrubuUyesi[]> {
  return db.sorgu<SiparisGrubuUyesi>(
    `SELECT p.id AS "siparisId", p.talep_id AS "talepId", t.no AS "talepNo", p.no, p.siparis_no AS "siparisNo"
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id
      WHERE p.grup_id = $1 ORDER BY p.id`,
    [grupId],
  );
}
// 4217 D4: verilen siparişlerin AÇIK grubundaki üyeler (kendisi dahil, sıra sipariş kimliği). Grupta olmayan sipariş satır döndürmez.
export interface GrupUyeSatiri { talepId: string; teklifId: string; grupNo: string; uyeTalepId: string; uyeTeklifId: string; uyeNo: string }
export function acikGrupUyeleri(db: Db, siparisler: readonly { talepId: string; teklifId: string }[]): Promise<GrupUyeSatiri[]> {
  return db.sorgu<GrupUyeSatiri>(
    `SELECT p.talep_id AS "talepId", p.teklif_id AS "teklifId", g.no AS "grupNo", u.talep_id AS "uyeTalepId", u.teklif_id AS "uyeTeklifId",
            coalesce(u.no, u.siparis_no) AS "uyeNo"
       FROM satin_alma_siparis p
       JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'
       JOIN satin_alma_siparis u ON u.grup_id = g.id
      WHERE (p.talep_id, p.teklif_id) IN (SELECT * FROM unnest($1::uuid[], $2::uuid[]))
      ORDER BY p.talep_id, p.teklif_id, u.id`,
    [siparisler.map((x) => x.talepId), siparisler.map((x) => x.teklifId)],
  );
}
// 4217 D4 (Risk 3): eşleme kaydı, belgenin siparişinin grubunu paylaşımlı kilitler; Ayır (FOR UPDATE) bitene kadar bekler ya da bekletir.
// Sıra belge -> grup -> eşleme satırıdır; Ayır belge kilidi almaz.
export async function siparisGrubunuPaylasimliKilitle(db: Db, siparis: { talepId: string; teklifId: string }): Promise<void> {
  await db.sorgu(
    `SELECT g.id FROM satin_alma_siparis p JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id
      WHERE p.talep_id = $1 AND p.teklif_id = $2 FOR SHARE OF g`, [siparis.talepId, siparis.teklifId]);
}
// 4217 D4 (Risk 2): grup ayrılırken üye siparişlerin satırlarındaki etkin eşlemeler; belgenin siparişi Finans'tan ayrıca okunur.
export function grupUyeSatirEslemeleri(db: Db, grupId: string): Promise<{ id: number; belgeId: number; talepId: string; teklifId: string }[]> {
  return db.sorgu<{ id: number; belgeId: number; talepId: string; teklifId: string }>(
    `SELECT e.id, e.belge_id AS "belgeId", s.talep_id AS "talepId", s.teklif_id AS "teklifId"
       FROM satin_alma_fatura_eslemesi e
       JOIN satin_alma_siparis_satiri s ON s.id = e.siparis_satiri_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
      WHERE p.grup_id = $1 AND e.kaldirilma IS NULL ORDER BY e.id`, [grupId]);
}
// 4217 D4 (Risk 5): talebin açık gruptaki siparişleri; sipariş satırları paylaşımlı kilitlenir (grup kurma FOR UPDATE ile sıraya girer).
export function talebinGruptakiSiparisleri(db: Db, talepId: string): Promise<{ teklifId: string; no: string; grupNo: string; grupLogoda: boolean }[]> {
  return db.sorgu<{ teklifId: string; no: string; grupNo: string; grupLogoda: boolean }>(
    `SELECT p.teklif_id AS "teklifId", coalesce(p.no, p.siparis_no) AS no, g.no AS "grupNo",
            (g.logo_kayit_no IS NOT NULL OR g.logo_gonderim_durumu IN ('gonderildi', 'hata')) AS "grupLogoda"
       FROM satin_alma_siparis p JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'
      WHERE p.talep_id = $1 ORDER BY p.id FOR SHARE OF p`, [talepId]);
}
export interface SiparisGrubuHareketi { id: string; zaman: string; kisiId: number; metin: string }
export function siparisGrubuHareketleriOku(db: Db, grupId: string): Promise<SiparisGrubuHareketi[]> {
  return db.sorgu<SiparisGrubuHareketi>(
    `SELECT id, ${ISO('zaman')} AS zaman, kisi_id AS "kisiId", metin FROM satin_alma_siparis_grubu_hareketi WHERE grup_id = $1 ORDER BY zaman, id`,
    [grupId],
  );
}
export async function siparisGrubuHareketiEkle(db: Db, grupId: string, id: string, metin: string, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_siparis_grubu_hareketi (id, grup_id, kisi_id, metin) VALUES ($1, $2, $3, $4)', [id, grupId, kisiId, metin.slice(0, 1000)]);
}
export async function siparisGrubuTedarikciAdi(db: Db, grupId: string): Promise<string | null> {
  return (await db.tek<{ ad: string | null }>(
    `SELECT nullif(q.tedarikci_adi, '') AS ad FROM satin_alma_siparis p JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
      WHERE p.grup_id = $1 ORDER BY p.id LIMIT 1`, [grupId]))?.ad ?? null;
}

// ---- 4217 D2b: sipariş grubunun tek Logo fişi. Kuyruk açık ve gönderimi bekleyen ya da hatada kalan gruptur; tarih grubun kuruluş günü (İstanbul).
export interface LogoGrupSatiri { id: string; sayiId: number; no: string; tarih: string; firmaId: number; paraBirimi: string; projeId: number | null; durum: 'bekliyor' | 'hata' }
export function logoyaGidecekGruplarOku(db: Db, sinir: number): Promise<LogoGrupSatiri[]> {
  return db.sorgu<LogoGrupSatiri>(
    `SELECT g.id, g.sayi_id AS "sayiId", g.no, (g.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, g.firma_id AS "firmaId",
            g.para_birimi AS "paraBirimi", g.proje_id AS "projeId", g.logo_gonderim_durumu AS durum
       FROM satin_alma_siparis_grubu g
      WHERE g.durum = 'acik' AND g.logo_gonderim_durumu IN ('bekliyor', 'hata') ORDER BY g.sayi_id LIMIT $1`, [sinir]);
}
// Üyelerin başlık alanları (kur sabit kurdan, yoksa tekliften; TRY'de boş) ve termini; sıra sipariş kimliği.
export function grupUyeLogoBasliklari(db: Db, grupIdler: readonly string[]): Promise<{ id: number; grupId: string; kur: string | null; iskontoYuzdesi: string; termin: string | null }[]> {
  return db.sorgu<{ id: number; grupId: string; kur: string | null; iskontoYuzdesi: string; termin: string | null }>(
    `SELECT p.id, p.grup_id AS "grupId", CASE WHEN q.para_birimi = 'TRY' THEN NULL ELSE coalesce(sk.kur, q.kur)::text END AS kur,
            q.iskonto_yuzdesi::text AS "iskontoYuzdesi", p.beklenen_teslim::text AS termin
       FROM satin_alma_siparis p
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = p.talep_id AND sk.para_birimi = q.para_birimi
      WHERE p.grup_id = ANY($1::uuid[]) ORDER BY p.id`, [grupIdler]);
}
export async function siparisGrubuLogoyaIsaretle(db: Db, grupId: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_siparis_grubu SET logo_gonderim_durumu = 'bekliyor' WHERE id = $1 AND logo_kayit_no IS NULL", [grupId]);
}
// Kuyrukta bekleyip hiç denenmemiş grup ayrılınca grubun kuyruğu düşer; üyeler kendi durumlarıyla kuyruğa döner.
export async function siparisGrubuLogoKuyrugunuBirak(db: Db, grupId: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_grubu SET logo_gonderim_durumu = NULL, logo_hata = NULL, logo_gonderim_zamani = NULL
    WHERE id = $1 AND logo_gonderim_durumu IN ('bekliyor', 'hata') AND logo_kayit_no IS NULL`, [grupId]);
}
// Hata yalnız kuyruktaki gruba yazılır.
export async function siparisGrubuLogoHatasiYaz(db: Db, sayiId: number, hata: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_grubu SET logo_gonderim_durumu = 'hata', logo_hata = $2, logo_gonderim_zamani = now()
    WHERE sayi_id = $1 AND logo_gonderim_durumu IN ('bekliyor', 'hata')`, [sayiId, hata]);
}
// Başarı: kayıt numarası bir kez yazılır; aynı numara ikinci kez gelirse değişmez, başka numara gelirse satır dönmez (çağıran hata atar).
export function siparisGrubuLogoBasarisiYaz(db: Db, sayiId: number, kayitNo: string, yer?: LogoYeri): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>(
    `UPDATE satin_alma_siparis_grubu SET logo_kayit_no = $2, logo_gonderim_durumu = 'gonderildi', logo_hata = NULL, logo_gonderim_zamani = coalesce(logo_gonderim_zamani, now()),
       ${DAMGA('', '$3', '$4')}
      WHERE sayi_id = $1 AND durum = 'acik' AND (logo_kayit_no IS NULL OR logo_kayit_no = $2) RETURNING id`, [sayiId, kayitNo, ...yerParametreleri(yer)]);
}
// Grup Logo'ya gidince üyelerin tek başına gönderim durumu düşer (gruptaki sipariş tek başına gitmez; CHECK satin_alma_siparis_grupta_logo).
export async function grupUyeleriniLogoKuyrugundanCikar(db: Db, grupId: string): Promise<void> {
  await db.sorgu('UPDATE satin_alma_siparis SET logo_gonderim_durumu = NULL, logo_hata = NULL, logo_gonderim_zamani = NULL WHERE grup_id = $1 AND logo_kayit_no IS NULL', [grupId]);
}
export async function grupSatiriLogoRefYaz(db: Db, grupId: string, satirId: number, ref: string): Promise<boolean> {
  return (await db.tek(`UPDATE satin_alma_siparis_satiri s SET logo_satir_ref = $3 FROM satin_alma_siparis p
     WHERE p.grup_id = $1 AND s.id = $2 AND s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id RETURNING s.id`, [grupId, satirId, ref])) !== null;
}
export async function siparisGruptaMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM satin_alma_siparis WHERE id = $1 AND grup_id IS NOT NULL', [id])) !== null;
}
// Kapatma ve bekletmede: siparişin açık grubu Logo'da mı (gönderildi, hata ya da kayıt numarası).
export function siparisinLogodakiGrubu(db: Db, talepId: string, teklifId: string): Promise<{ no: string; grupNo: string } | null> {
  return db.tek<{ no: string; grupNo: string }>(
    `SELECT coalesce(p.no, p.siparis_no) AS no, g.no AS "grupNo" FROM satin_alma_siparis p JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'
      WHERE p.talep_id = $1 AND p.teklif_id = $2 AND (g.logo_kayit_no IS NOT NULL OR g.logo_gonderim_durumu IN ('gonderildi', 'hata')) FOR SHARE OF p`, [talepId, teklifId]);
}

// ---- 4217 D2b-2: Logo'daki grubun ayrılması. İstek grubu kuyruğa koyar (fiş iptali); sonuç gelince ayırma aynı işlemde tamamlanır.
export async function grupUyesindeTeslimVar(db: Db, grupId: string): Promise<boolean> {
  return (await db.tek(`SELECT 1 FROM satin_alma_teslim x JOIN satin_alma_siparis_satiri r ON r.id = x.siparis_satiri_id
      JOIN satin_alma_siparis p ON p.talep_id = r.talep_id AND p.teklif_id = r.teklif_id WHERE p.grup_id = $1 LIMIT 1`, [grupId])) !== null;
}
export async function grupAyirmaIstegiYaz(db: Db, grupId: string, kisiId: number, not: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_grubu SET logo_iptal_durumu = 'bekliyor', logo_iptal_hata = NULL, ayirma_kisi_id = $2, ayirma_notu = nullif($3, '')
    WHERE id = $1 AND durum = 'acik' AND logo_kayit_no IS NOT NULL`, [grupId, kisiId, not]);
}
// Kuyruk yalnız 'bekliyor': kesin ret ('hata') kendiliğinden yinelenmez, kişi yeniden Ayır der ya da geri alır.
// durum: sahibi isteği yeniden verdiyse (kesin retten sonra yeniden Ayır) Logo'daki duran iz kendiliğinden açılır.
export function logoyaIptalGidecekGruplarOku(db: Db, sinir: number): Promise<({ id: number; no: string; logoKayitNo: string; durum: 'bekliyor' } & LogoBagDamgasi)[]> {
  return db.sorgu(`SELECT sayi_id AS id, no, logo_kayit_no AS "logoKayitNo", 'bekliyor' AS durum, ${BAG_DAMGASI('', 'logo_gonderim_zamani')} FROM satin_alma_siparis_grubu
    WHERE durum = 'acik' AND logo_iptal_durumu = 'bekliyor' ORDER BY sayi_id LIMIT $1`, [sinir]);
}
export async function grupIptalHatasiYaz(db: Db, sayiId: number, hata: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_grubu SET logo_iptal_durumu = 'hata', logo_iptal_hata = $2
    WHERE sayi_id = $1 AND durum = 'acik' AND logo_iptal_durumu = 'bekliyor'`, [sayiId, hata]);
}
export function grupIptalBasarisiYaz(db: Db, sayiId: number): Promise<{ id: string; kisiId: number; not: string | null } | null> {
  return db.tek(`UPDATE satin_alma_siparis_grubu SET logo_iptal_durumu = 'gonderildi', logo_iptal_hata = NULL
      WHERE sayi_id = $1 AND durum = 'acik' AND logo_iptal_durumu = 'bekliyor' RETURNING id, ayirma_kisi_id AS "kisiId", ayirma_notu AS not`, [sayiId]);
}
export async function grupIptalTamamMi(db: Db, sayiId: number): Promise<boolean> {
  return (await db.tek("SELECT 1 FROM satin_alma_siparis_grubu WHERE sayi_id = $1 AND durum = 'iptal' AND logo_iptal_durumu = 'gonderildi'", [sayiId])) !== null;
}
export function grupAyirmaGeriAlYaz(db: Db, grupId: string): Promise<{ id: string } | null> {
  return db.tek(`UPDATE satin_alma_siparis_grubu SET logo_iptal_durumu = NULL, logo_iptal_hata = NULL, ayirma_kisi_id = NULL, ayirma_notu = NULL
    WHERE id = $1 AND durum = 'acik' AND logo_iptal_durumu = 'hata' RETURNING id`, [grupId]);
}
// Logo iptalde karşılamaları kaldırır: üye satırlarının karşılama alanları boşalır (geri almada karşılama turu yeniden yazar; tur önce
// Logo'daki listeyi okuduğu için çift kayıt açmaz). Ayırma tamamlanınca satırların grup fişindeki numaraları da boşalır.
export async function grupUyeKarsilamalariniBosalt(db: Db, grupId: string, satirRefleri: boolean): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_satiri s SET logo_karsilama_ref = NULL, logo_karsilama_durumu = NULL, logo_karsilama_hata = NULL,
      logo_satir_ref = CASE WHEN $2 THEN NULL ELSE s.logo_satir_ref END
    FROM satin_alma_siparis p WHERE p.grup_id = $1 AND s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id`, [grupId, satirRefleri]);
}
// Ayrılan üyeler tek başına Logo kuyruğuna girer (Risk R5: zaman ve hata boş; ilk tur niyetle başlar). Teslimli üye kuyruğa girmez.
export async function grupUyeleriniLogoKuyrugunaAl(db: Db, grupId: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'bekliyor', logo_hata = NULL, logo_gonderim_zamani = NULL
    WHERE grup_id = $1 AND logo_kayit_no IS NULL`, [grupId]);
}
// Teslim alma: siparişin açık grubu ayrılıyorsa (fiş iptali kuyrukta ya da reddedildi) teslim yazılmaz. Grup satırı paylaşımlı kilitlenir:
// ayırma isteği (FOR UPDATE) teslim işlemini bekler, sonra teslimi görür.
export async function siparisSatirininAyrilanGrubu(db: Db, siparisSatirId: number): Promise<{ no: string; grupNo: string } | null> {
  const g = await db.tek<{ no: string; grupNo: string; ayriliyor: boolean }>(`SELECT coalesce(p.no, p.siparis_no) AS no, g.no AS "grupNo",
        (g.logo_iptal_durumu IS NOT NULL) AS ayriliyor FROM satin_alma_siparis_satiri r
      JOIN satin_alma_siparis p ON p.talep_id = r.talep_id AND p.teklif_id = r.teklif_id
      JOIN satin_alma_siparis_grubu g ON g.id = p.grup_id AND g.durum = 'acik'
     WHERE r.id = $1 FOR SHARE OF g`, [siparisSatirId]);
  return g?.ayriliyor ? { no: g.no, grupNo: g.grupNo } : null;
}

// 4324 D2: tedarikçi teslim performansı. Ölçü birimi sipariş satırıdır; termin satırın günü, yoksa siparişin (SIPARIS_SATIRI_TERMINI).
// Verilmiş ve teslim alınmış talepler ölçülür; taslak, onaydaki ve iptal ölçülmez. Teslimler net (eksi düzeltme dahil), gün çağıranda.
export interface PerformansSatiri {
  id: number; talepId: string; siparisNo: string; kalemSira: number; kalemAdi: string; firmaId: number | null; tedarikciAdi: string | null;
  malzemeNo: number | null; miktar: string; termin: string; teslimler: { zaman: string; miktar: string }[];
}
export function performansSatirlari(db: Db, q: { baslangic: string; bitis: string; firmaId: number | null }): Promise<PerformansSatiri[]> {
  return db.sorgu<PerformansSatiri>(
    `SELECT s.id, s.talep_id AS "talepId", coalesce(p.no, p.siparis_no) AS "siparisNo", k.sira AS "kalemSira", k.ad AS "kalemAdi",
            q.firma_id AS "firmaId", nullif(q.tedarikci_adi, '') AS "tedarikciAdi", ${ALTERNATIF_KARTI('s')} AS "malzemeNo",
            s.miktar::text AS miktar, ${SIPARIS_SATIRI_TERMINI}::text AS termin,
            coalesce((SELECT json_agg(json_build_object('zaman', x.zaman, 'miktar', x.miktar::text) ORDER BY x.zaman, x.id)
                        FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), '[]'::json) AS teslimler
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE t.durum IN ('siparis_verildi', 'teslim_alindi')
        AND ${SIPARIS_SATIRI_TERMINI} BETWEEN $1::date AND $2::date
        AND ($3::int IS NULL OR q.firma_id = $3)
      ORDER BY ${SIPARIS_SATIRI_TERMINI}, t.yil, t.sira, k.sira, s.id`,
    [q.baslangic, q.bitis, q.firmaId],
  );
}

// 4324 D4: teslim satırının kök nedeni; anahtar satırın doğal anahtarı (talep, teklif, kalem).
export interface SaKokNedenKaydi { talepId: string; teklifId: string; kalemId: string; termin: string; kod: string; aciklama: string | null }
export function kokNedenleriOku(db: Db, satirIdleri: readonly number[]): Promise<(SaKokNedenKaydi & { satirId: number })[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT s.id AS "satirId", n.talep_id AS "talepId", n.teklif_id AS "teklifId", n.kalem_id AS "kalemId", to_char(n.termin, 'YYYY-MM-DD') AS termin, n.kod, n.aciklama
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_teslim_kok_neden n ON n.talep_id = s.talep_id AND n.teklif_id = s.teklif_id AND n.kalem_id = s.kalem_id
      WHERE s.id = ANY($1::int[])`,
    [[...new Set(satirIdleri)]],
  );
}
// Ölçülen (verilmiş ya da teslim alınmış talep) sipariş satırı ve bugünkü ölçü termini; yoksa null.
export function performansSatiriBul(db: Db, id: number): Promise<{ talepId: string; teklifId: string; kalemId: string; termin: string | null } | null> {
  return db.tek(
    `SELECT s.talep_id AS "talepId", s.teklif_id AS "teklifId", s.kalem_id AS "kalemId", ${SIPARIS_SATIRI_TERMINI}::text AS termin
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
      WHERE s.id = $1 AND t.durum IN ('siparis_verildi', 'teslim_alindi')`,
    [id],
  );
}
export async function kokNedenYaz(db: Db, k: { talepId: string; teklifId: string; kalemId: string; termin: string }, kod: string, aciklama: string | null, yazanId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_teslim_kok_neden (talep_id, teklif_id, kalem_id, termin, kod, aciklama, yazan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (talep_id, teklif_id, kalem_id)
     DO UPDATE SET termin = EXCLUDED.termin, kod = EXCLUDED.kod, aciklama = EXCLUDED.aciklama, yazan_id = EXCLUDED.yazan_id, zaman = now()`,
    [k.talepId, k.teklifId, k.kalemId, k.termin, kod, aciklama, yazanId],
  );
}
export async function kokNedenSil(db: Db, k: { talepId: string; teklifId: string; kalemId: string }): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_teslim_kok_neden WHERE talep_id = $1 AND teklif_id = $2 AND kalem_id = $3', [k.talepId, k.teklifId, k.kalemId]);
}

// 4419 S1: Logo kayıt numarası CORE'da bir siparişe (gönderilmiş ya da Logo'dan alınmış) ya da sipariş grubuna bağlı olanlar.
export interface LogoBagi { kayitNo: string; coreId: number; coreNo: string; firma: number | null; donem: number | null; zaman: Date | null }
// Bağın zamanı gönderim ya da alma anıdır (dönemsiz eski bağı dönem başlangıcıyla karşılaştırmak için). Numarası boş eski sipariş "SA #id" görünür.
export function logoKaydinaBagliSiparisler(db: Db, logoKayitNolari: readonly string[]): Promise<LogoBagi[]> {
  if (logoKayitNolari.length === 0) return Promise.resolve([]);
  return db.sorgu<LogoBagi>(
    `SELECT logo_kayit_no AS "kayitNo", id AS "coreId", coalesce(nullif(btrim(no), ''), 'SA #' || id) AS "coreNo", logo_firma AS firma, logo_donem AS donem,
       logo_gonderim_zamani AS zaman FROM satin_alma_siparis WHERE logo_kayit_no = ANY($1::text[])
     UNION ALL SELECT logo_kayit_no, sayi_id, no, logo_firma, logo_donem, logo_gonderim_zamani FROM satin_alma_siparis_grubu WHERE logo_kayit_no = ANY($1::text[])`,
    [[...logoKayitNolari]]);
}

// 4430: Logo'ya bağlı ve hâlâ açık sipariş (talep iptal değil, kalanı kapatılmamış ve iptali istenmemiş; açık satır = net teslimi miktarın
// altında). Logo numarası yalnız Logo'dan alınmış siparişte bilinir (sipariş no). Firma verilirse yalnız o tedarikçinin siparişleri.
// 4431 D2: kayitNo bağın Logo kayıt numarası, satır anahtarı CORE satırının kimliği (sipariş satırı id, talep kalemi sayi_id); coreId verilirse
// yalnız o kayıt (kilitten sonra yeniden okuma).
export interface LogoBagliAcikKayit {
  coreId: number; no: string; logoNo: string | null; kayitNo: string; firma: number | null; donem: number | null; zaman: Date | null;
  satirlar: { anahtar: string; ref: string | null; malzemeNo: number | null; miktar: string; kalan: string }[];
}
export function logoBagliAcikSiparisler(db: Db, firmaId: number | null, coreId: number | null = null): Promise<LogoBagliAcikKayit[]> {
  return db.sorgu<LogoBagliAcikKayit>(
    `SELECT p.id AS "coreId", coalesce(nullif(btrim(p.no), ''), 'SA #' || p.id) AS no, CASE WHEN p.logodan_alindi THEN p.siparis_no END AS "logoNo",
            p.logo_kayit_no AS "kayitNo", p.logo_firma AS firma, p.logo_donem AS donem, p.logo_gonderim_zamani AS zaman,
            json_agg(json_build_object('anahtar', s.id::text, 'ref', s.logo_satir_ref, 'malzemeNo', ${ALTERNATIF_KARTI('s')}, 'miktar', s.miktar::text,
                                       'kalan', (s.miktar - coalesce(m.toplam, 0))::text) ORDER BY s.id) AS satirlar
       FROM satin_alma_siparis p
       JOIN satin_alma_talep t ON t.id = p.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
       LEFT JOIN LATERAL (SELECT sum(x.miktar) AS toplam FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id) m ON true
      WHERE p.logo_kayit_no IS NOT NULL AND t.durum = 'siparis_verildi' AND p.logo_kapatma_durumu IS NULL AND p.logo_iptal_durumu IS NULL
        AND ($1::int IS NULL OR q.firma_id = $1) AND ($2::int IS NULL OR p.id = $2) AND coalesce(m.toplam, 0) < s.miktar
      GROUP BY p.talep_id, p.teklif_id ORDER BY p.id`,
    [firmaId, coreId],
  );
}
// 4430: Logo'ya bağlı ve hâlâ açık talep (iptal değil, siparişe geçmemiş kalemi var); kalemler yalnız siparişe geçmemiş olanlardır. Talepte Logo
// numarası ayrı tutulmaz (logoNo boş); otomatik almanın aynası verir.
// Talepte gönderim anı tutulmaz: dönemsiz bağın zamanı oluşturmadır (4429 ile aynı).
export function logoBagliAcikTalepler(db: Db, coreId: number | null = null): Promise<LogoBagliAcikKayit[]> {
  return db.sorgu<LogoBagliAcikKayit>(
    `SELECT t.sayi_id AS "coreId", t.no, NULL::text AS "logoNo", t.logo_kayit_no AS "kayitNo", t.logo_firma AS firma, t.logo_donem AS donem, t.olusturma AS zaman,
            json_agg(json_build_object('anahtar', k.sayi_id::text, 'ref', k.logo_satir_ref, 'malzemeNo', c.malzeme_no, 'miktar', k.miktar::text, 'kalan', k.miktar::text)
                     ORDER BY k.sira) AS satirlar
       FROM satin_alma_talep t
       JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id
       JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE t.logo_kayit_no IS NOT NULL AND t.durum <> 'iptal' AND k.miktar IS NOT NULL AND ($1::int IS NULL OR t.sayi_id = $1)
        AND NOT EXISTS (SELECT 1 FROM satin_alma_siparis_satiri x WHERE x.talep_id = t.id AND x.kalem_id = k.id)
      GROUP BY t.id ORDER BY t.sayi_id`,
    [coreId],
  );
}

// 4431 D2: devir bağı. Kayıt kilitlenir (bağ hâlâ eski numaradaysa); sonra numara ve damga yeni yere, satır numaraları eşlemeye yazılır.
// Talepte eşlemede olmayan kalemin (siparişe geçmiş) eski dönem numarası boşalır: yeni dönemde başka satırdır (karşılama onu kullanmasın).
export async function siparisLogoBaginiKilitle(db: Db, id: number, kayitNo: string): Promise<boolean> {
  return (await db.tek('SELECT id FROM satin_alma_siparis WHERE id = $1 AND logo_kayit_no = $2 FOR UPDATE', [id, kayitNo])) !== null;
}
export function siparisLogoDevriYaz(db: Db, id: number, kayitNo: string, yer: { firma: number; donem: number }): Promise<{ talepId: string; teklifId: string } | null> {
  return db.tek(`UPDATE satin_alma_siparis SET logo_kayit_no = $2, logo_firma = $3, logo_donem = $4 WHERE id = $1
    RETURNING talep_id AS "talepId", teklif_id AS "teklifId"`, [id, kayitNo, yer.firma, yer.donem]);
}
export async function eslemeDisiLogoSatiriVar(db: Db, id: number, satirIdler: readonly number[]): Promise<boolean> {
  return (await db.tek(`SELECT 1 FROM satin_alma_siparis_satiri s JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
    WHERE p.id = $1 AND s.logo_satir_ref IS NOT NULL AND NOT (s.id = ANY($2::int[])) LIMIT 1`, [id, [...satirIdler]])) !== null;
}
export async function siparisSatirLogoRefleriniYaz(db: Db, talepId: string, teklifId: string, esleme: readonly { satirId: number; ref: string }[]): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_siparis_satiri s SET logo_satir_ref = m.ref FROM unnest($3::int[], $4::text[]) AS m (id, ref)
    WHERE s.talep_id = $1 AND s.teklif_id = $2 AND s.id = m.id`, [talepId, teklifId, esleme.map((x) => x.satirId), esleme.map((x) => x.ref)]);
}
export async function talepLogoBaginiKilitle(db: Db, sayiId: number, kayitNo: string): Promise<boolean> {
  return (await db.tek('SELECT id FROM satin_alma_talep WHERE sayi_id = $1 AND logo_kayit_no = $2 FOR UPDATE', [sayiId, kayitNo])) !== null;
}
export function talepLogoDevriYaz(db: Db, sayiId: number, kayitNo: string, yer: { firma: number; donem: number }): Promise<{ talepId: string } | null> {
  return db.tek(`UPDATE satin_alma_talep SET logo_kayit_no = $2, logo_firma = $3, logo_donem = $4 WHERE sayi_id = $1 RETURNING id AS "talepId"`,
    [sayiId, kayitNo, yer.firma, yer.donem]);
}
// Döner: numarası boşalan kalemler ve eski numaraları (denetim ve hareket için).
export async function talepKalemiLogoRefleriniYaz(db: Db, talepId: string, esleme: readonly { satirId: number; ref: string }[]): Promise<{ satirId: number; eskiRef: string }[]> {
  const r = await db.sorgu<{ satirId: number; eskiRef: string; bosaldi: boolean }>(`UPDATE satin_alma_talep_kalemi k SET logo_satir_ref = e.ref
      FROM (SELECT x.id, x.logo_satir_ref AS eski, m.ref FROM satin_alma_talep_kalemi x
              LEFT JOIN unnest($2::int[], $3::text[]) AS m (sayi_id, ref) ON m.sayi_id = x.sayi_id WHERE x.talep_id = $1) e
    WHERE k.talep_id = $1 AND k.id = e.id AND k.logo_satir_ref IS DISTINCT FROM e.ref
    RETURNING k.sayi_id AS "satirId", e.eski AS "eskiRef", e.ref IS NULL AS bosaldi`,
    [talepId, esleme.map((x) => x.satirId), esleme.map((x) => x.ref)]);
  return r.filter((x) => x.bosaldi).map(({ satirId, eskiRef }) => ({ satirId, eskiRef }));
}

// 4419 S1: CORE'un Logo'ya kendi numarasıyla gönderdiği fiş geri gelmesin: numara bir sipariş ya da grup numarasıysa CORE'undur.
export async function siparisNumarasiCoredaMi(db: Db, nolar: readonly string[]): Promise<boolean> {
  if (nolar.length === 0) return false;
  return (await db.tek(`SELECT 1 WHERE EXISTS (SELECT 1 FROM satin_alma_siparis WHERE upper(btrim(no)) = ANY($1::text[]))
      OR EXISTS (SELECT 1 FROM satin_alma_siparis_grubu WHERE upper(btrim(no)) = ANY($1::text[]))`, [[...nolar]])) !== null;
}

// 4419 S1: Logo gönderiminin sonucu bilinmeyen sipariş ve grupların firmaları (logo modülü giden kaydından kimlikleri verir).
export async function siparisVeGrupFirmalari(db: Db, siparisIdleri: readonly number[], grupSayiIdleri: readonly number[]): Promise<number[]> {
  if (siparisIdleri.length === 0 && grupSayiIdleri.length === 0) return [];
  return (await db.sorgu<{ firmaId: number }>(
    `SELECT q.firma_id AS "firmaId" FROM satin_alma_siparis p JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       WHERE p.id = ANY($1::int[]) AND q.firma_id IS NOT NULL
     UNION SELECT firma_id FROM satin_alma_siparis_grubu WHERE sayi_id = ANY($2::int[])`, [[...siparisIdleri], [...grupSayiIdleri]])).map((r) => r.firmaId);
}

// 4419 S1: aynı malzemede siparişsiz açık talep kalemleri (Logo'dan alınan siparişte çift sayım uyarısı; alma durmaz).
export function siparissizAcikTalepKalemleri(db: Db, malzemeNolari: readonly number[]): Promise<{ talepId: string; no: string; malzemeNo: number }[]> {
  if (malzemeNolari.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT t.id AS "talepId", t.no, c.malzeme_no AS "malzemeNo"
       FROM satin_alma_talep t JOIN satin_alma_talep_kalemi k ON k.talep_id = t.id JOIN satin_alma_katalog c ON c.id = k.katalog_id
      WHERE c.malzeme_no = ANY($1::int[]) AND t.durum IN ('taslak', 'teklif_isteniyor', 'degerlendirme', 'onayda')
      ORDER BY t.no LIMIT 50`, [[...malzemeNolari]]);
}

// 4509: Logo'dan alınan sipariş değerlendirme beklemez (Logo'da teslim alınmış eski siparişler görev doğurmasın); elle değerlendirilir.
// 4419 S1 (Madde 3 a): Logo'dan alınan sipariş Logo'da verilmiştir; CORE'da gönderilmiş ve Logo kaynaklı işaretlenir (Logo kuyruklarına hiç girmez).
// Yalnız henüz Logo durumu olmayan sipariş işaretlenir; satırlar Logo satır kayıt numarasını alır.
export async function siparisiLogodanIsaretle(
  db: Db, talepId: string, teklifId: string, logoKayitNo: string, satirlar: readonly { kalemId: string; logoSatirRef: string }[], yer?: LogoYeri,
): Promise<{ id: number; no: string } | null> {
  const p = await db.tek<{ id: number; no: string }>(
    `UPDATE satin_alma_siparis SET logodan_alindi = true, logo_kayit_no = $3, logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(),
       logo_firma = $4, logo_donem = $5, degerlendirme_beklenir = false
      WHERE talep_id = $1 AND teklif_id = $2 AND logo_gonderim_durumu IS NULL RETURNING id, no`, [talepId, teklifId, logoKayitNo, ...yerParametreleri(yer)]);
  if (p === null) return null;
  await db.sorgu(
    `UPDATE satin_alma_siparis_satiri s SET logo_satir_ref = b.ref FROM unnest($3::uuid[], $4::text[]) AS b(kalem, ref)
      WHERE s.talep_id = $1 AND s.teklif_id = $2 AND s.kalem_id = b.kalem`,
    [talepId, teklifId, satirlar.map((x) => x.kalemId), satirlar.map((x) => x.logoSatirRef)]);
  return p;
}

// 4763: Logo'dan alınmış siparişin satır ekleme bilgisi; önce talep kilitlenir (teslim, fatura ve kayıtla aynı sıra), sonra okunur.
export interface LogodanAlinanSiparisOkuma {
  talepId: string; teklifId: string; no: string; talepDurumu: string; paraBirimi: string; beklenenTeslim: string | null; kapali: boolean; faturali: boolean;
  terminler: (string | null)[]; logoSatirRefleri: string[];
}
export async function logodanAlinanSiparisiKilitle(db: Db, siparisId: number): Promise<LogodanAlinanSiparisOkuma | null> {
  const p = await db.tek<{ talepId: string }>('SELECT talep_id AS "talepId" FROM satin_alma_siparis WHERE id = $1 AND logodan_alindi', [siparisId]);
  if (p === null || !(await talepKilitle(db, p.talepId))) return null;
  await siparisleriKilitle(db, p.talepId);
  return db.tek<LogodanAlinanSiparisOkuma>(
    `SELECT p.talep_id AS "talepId", p.teklif_id AS "teklifId", coalesce(p.no, p.siparis_no) AS no, t.durum AS "talepDurumu", q.para_birimi::text AS "paraBirimi",
            p.beklenen_teslim::text AS "beklenenTeslim", (p.logo_kapatma_durumu IS NOT NULL OR p.logo_iptal_durumu IS NOT NULL) AS kapali,
            EXISTS (SELECT 1 FROM satin_alma_fatura_eslemesi e JOIN satin_alma_siparis_satiri s ON s.id = e.siparis_satiri_id
              WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id AND e.kaldirilma IS NULL) AS faturali,
            ARRAY(SELECT s.beklenen_teslim::text FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id ORDER BY s.id) AS terminler,
            ARRAY(SELECT s.logo_satir_ref FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
              AND s.logo_satir_ref IS NOT NULL) AS "logoSatirRefleri"
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
      WHERE p.id = $1 AND p.logodan_alindi`, [siparisId]);
}
interface LogodanKalem { id: string; katalogId: string | null; ad: string; miktar: string | null; birim: string; kategori: string; logoSatirRef: string }
async function kalemleriSonaEkle(db: Db, talepId: string, satirlar: readonly Omit<LogodanKalem, 'logoSatirRef'>[]): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, katalog_id, ad, ozellik, miktar, birim, kategori)
     SELECT $1, u.id, (SELECT coalesce(max(sira), 0) FROM satin_alma_talep_kalemi WHERE talep_id = $1) + u.sira, u.katalog, u.ad, '', u.miktar, u.birim, u.kategori
       FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::numeric[], $6::text[], $7::text[]) WITH ORDINALITY AS u(id, katalog, ad, miktar, birim, kategori, sira)`,
    [talepId, satirlar.map((x) => x.id), satirlar.map((x) => x.katalogId), satirlar.map((x) => x.ad), satirlar.map((x) => x.miktar), satirlar.map((x) => x.birim), satirlar.map((x) => x.kategori)]);
}
// 4763: Logo'dan alınan taslak talebe sonradan tamamlanan kalemler, Logo satır bağıyla.
export async function logodanTalepKalemleriniEkle(db: Db, talepId: string, kalemler: readonly LogodanKalem[]): Promise<void> {
  await kalemleriSonaEkle(db, talepId, kalemler);
  await db.sorgu('UPDATE satin_alma_talep_kalemi k SET logo_satir_ref = u.ref FROM unnest($2::uuid[], $3::text[]) AS u(id, ref) WHERE k.talep_id = $1 AND k.id = u.id',
    [talepId, kalemler.map((x) => x.id), kalemler.map((x) => x.logoSatirRef)]);
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
}
export async function logodanAlinanTalebiKilitle(db: Db, sayiId: number): Promise<{ id: string; no: string; durum: TalepDurumu; logoSatirRefleri: string[] } | null> {
  if ((await db.tek('SELECT 1 FROM satin_alma_talep WHERE sayi_id = $1 AND logo_kayit_no IS NOT NULL FOR UPDATE', [sayiId])) === null) return null;
  return db.tek(
    `SELECT t.id, t.no, t.durum, ARRAY(SELECT k.logo_satir_ref FROM satin_alma_talep_kalemi k WHERE k.talep_id = t.id AND k.logo_satir_ref IS NOT NULL) AS "logoSatirRefleri"
       FROM satin_alma_talep t WHERE t.sayi_id = $1`, [sayiId]);
}
// 4763: Logo fişine bağlanabilecek talepler: Logo kaydı olmayan, iptal edilmemiş ve başka talepte birleştirilmemiş; yeni önce.
const LOGO_BAGSIZ_TALEP = "logo_kayit_no IS NULL AND durum <> 'iptal' AND birlesen_talep_id IS NULL AND NOT EXISTS (SELECT 1 FROM satin_alma_siparis p WHERE p.talep_id = t.id AND p.logodan_alindi)";
export function logoBagsizTalepler(db: Db): Promise<{ siparisId: number; no: string; tarih: string; aciklama: string | null }[]> {
  return db.sorgu(
    `SELECT t.sayi_id AS "siparisId", t.no, (t.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, t.baslik AS aciklama
       FROM satin_alma_talep t WHERE ${LOGO_BAGSIZ_TALEP} ORDER BY t.olusturma DESC, t.sayi_id DESC LIMIT 200`);
}
export async function logoBagsizTalebiKilitle(db: Db, sayiId: number): Promise<{ id: string; no: string } | null> {
  return db.tek(`SELECT t.id, t.no FROM satin_alma_talep t WHERE t.sayi_id = $1 AND ${LOGO_BAGSIZ_TALEP} FOR UPDATE`, [sayiId]);
}
export async function logodanSiparisSatirlariniEkle(db: Db, talepId: string, teklifId: string, satirlar: readonly {
  id: string; katalogId: string | null; ad: string; miktar: string | null; birim: string; kategori: string; birimFiyat: string | null; termin: string | null; logoSatirRef: string;
}[]): Promise<void> {
  const idler = satirlar.map((x) => x.id);
  await kalemleriSonaEkle(db, talepId, satirlar);
  await db.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) SELECT $1, $2, * FROM unnest($3::uuid[], $4::numeric[])',
    [talepId, teklifId, idler, satirlar.map((x) => x.birimFiyat)]);
  await db.sorgu(
    `INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, beklenen_teslim, logo_satir_ref)
     SELECT $1, $2, u.* FROM unnest($3::uuid[], $4::numeric[], $5::text[], $6::date[], $7::text[]) AS u(kalem, miktar, birim, termin, ref)`,
    [talepId, teklifId, idler, satirlar.map((x) => x.miktar), satirlar.map((x) => x.birim), satirlar.map((x) => x.termin), satirlar.map((x) => x.logoSatirRef)]);
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
}
// 4763 S5: verilmiş Logo siparişinin boş satır terminleri dolar; dolu termine dokunulmaz. Döner: termini dolan Logo satırları.
export async function logodanBosTerminleriDoldur(db: Db, talepId: string, teklifId: string, terminler: ReadonlyMap<number, string>): Promise<number[]> {
  const dolan = await db.sorgu<{ ref: string }>(
    `UPDATE satin_alma_siparis_satiri s SET beklenen_teslim = t.termin FROM unnest($3::text[], $4::date[]) AS t(ref, termin)
      WHERE s.talep_id = $1 AND s.teklif_id = $2 AND s.logo_satir_ref = t.ref AND s.beklenen_teslim IS NULL RETURNING s.logo_satir_ref AS ref`,
    [talepId, teklifId, [...terminler.keys()].map(String), [...terminler.values()]]);
  if (dolan.length > 0) await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
  return dolan.map((x) => Number(x.ref));
}
// 4763 S5: Logo kaydına bağlanabilecek siparişler: tedarikçinin verilmiş, Logo kaydı olmayan ve grupta olmayan siparişleri, yeni tarih önce.
export function logoBagsizSiparisler(db: Db, firmaId: number): Promise<{ siparisId: number; no: string; tarih: string; aciklama: string | null }[]> {
  return db.sorgu(
    `SELECT p.id AS "siparisId", coalesce(p.no, p.siparis_no) AS no, p.siparis_tarihi::text AS tarih, t.baslik AS aciklama
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
      WHERE q.firma_id = $1 AND t.durum = 'siparis_verildi' AND p.logo_kayit_no IS NULL AND p.grup_id IS NULL AND p.logo_iptal_durumu IS NULL
        AND p.siparis_tarihi IS NOT NULL ORDER BY p.siparis_tarihi DESC, p.id DESC LIMIT 200`, [firmaId]);
}
export async function siparisTalebi(db: Db, siparisId: number): Promise<string | null> {
  return (await db.tek<{ id: string }>('SELECT talep_id AS id FROM satin_alma_siparis WHERE id = $1', [siparisId]))?.id ?? null;
}
export async function siparisBeklenenTesliminiYaz(db: Db, siparisId: number, termin: string | null): Promise<void> {
  await db.sorgu('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE id = $1 AND beklenen_teslim IS DISTINCT FROM $2::date', [siparisId, termin]);
}

// 4419 S1: Logo'dan alınan talep doğrudan siparişe geçer (onaysız, Madde 3 a); geçiş tablosu bu yolu tanımaz, yalnız bu işlev yazar.
export async function talebiLogodanSipariseGecir(db: Db, talepId: string): Promise<void> {
  await db.sorgu(`UPDATE satin_alma_talep SET durum = 'siparis_verildi', durum_zamani = now(), surum = surum + 1, guncelleme = now()
    WHERE id = $1 AND durum = 'taslak'`, [talepId]);
}

// 4419 S3: Logo talep fişinin numarası CORE'un bir talep numarasıysa (CORE'un gönderdiği ama bağlanmamış fiş olabilir) alınmaz.
export async function talepNumarasiCoredaMi(db: Db, nolar: readonly string[]): Promise<boolean> {
  if (nolar.length === 0) return false;
  return (await db.tek('SELECT 1 FROM satin_alma_talep WHERE upper(btrim(no)) = ANY($1::text[]) LIMIT 1', [[...nolar]])) !== null;
}
// 4419 S3: Logo senkronu şeridi talebe sayı kimliğiyle bağlanır (logo_ayna.core_id tam sayı).
export async function talepSayiKimligi(db: Db, talepId: string): Promise<number | null> {
  return (await db.tek<{ sayi: number }>('SELECT sayi_id AS sayi FROM satin_alma_talep WHERE id = $1', [talepId]))?.sayi ?? null;
}

// 4416 a: talep onayı defteri (gönderim, onay, ret); sıra kimlikle (aynı andaki kayıtlar da sıralı kalır).
export type TalepOnayiSatiri = { id: number; tur: 'gonder' | 'onay' | 'ret'; kisiId: number; zaman: string; notlar: string; vekaletId: number | null; dortGozsuz: boolean;
  onayKaldirma: 'kaldirma' | 'duzenleme' | null; asama: 'planlama_bekliyor' | 'planlama' | null };
export async function talepOnaylariOku(db: Db, talepIdleri: readonly string[]): Promise<(TalepOnayiSatiri & { talepId: string })[]> {
  if (talepIdleri.length === 0) return [];
  return db.sorgu<TalepOnayiSatiri & { talepId: string }>(
    `SELECT id::int AS id, talep_id AS "talepId", tur, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman, notlar, vekalet_id AS "vekaletId", dort_gozsuz AS "dortGozsuz", onay_kaldirma AS "onayKaldirma", asama
       FROM satin_alma_talep_onayi WHERE talep_id = ANY($1::uuid[]) ORDER BY talep_id, id`, [talepIdleri]);
}
export async function talepOnayiEkle(
  db: Db, talepId: string, tur: 'gonder' | 'onay' | 'ret', kisiId: number, notlar: string, vekaletId: number | null, dortGozsuz = false,
  onayKaldirma: 'kaldirma' | 'duzenleme' | null = null, asama: TalepOnayiSatiri['asama'] = null,
): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, notlar, vekalet_id, dort_gozsuz, onay_kaldirma, asama) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [talepId, tur, kisiId, notlar, vekaletId, dortGozsuz, onayKaldirma, asama]);
}
// 5124: onayın kaldırılması talebi talep onayına döndürür; karar durur ama kur kilidi ve sabit kurları kalkar (yeniden onayda yenileri kurulur).
export async function onayiKaldirildiYaz(db: Db, talepId: string): Promise<void> {
  await db.sorgu("UPDATE satin_alma_talep SET durum = 'talep_onayda', durum_zamani = now(), guncelleme = now() WHERE id = $1", [talepId]);
  await db.sorgu('UPDATE satin_alma_karar SET kur_kilidi = NULL WHERE talep_id = $1', [talepId]);
  await db.sorgu('DELETE FROM satin_alma_sabit_kur WHERE talep_id = $1', [talepId]);
}
// 5124: satırlar işaretlenir ya da işaret kalkar. 'fiyat' 'termin'i ezer, tersi olmaz.
export async function talepDegisimiYaz(db: Db, talepId: string, kalemIdleri: readonly string[]): Promise<void> {
  await db.sorgu("UPDATE satin_alma_teklif_satiri SET talep_degisimi = 'fiyat' WHERE talep_id = $1 AND kalem_id = ANY($2::uuid[])", [talepId, [...kalemIdleri]]);
}
export async function talepDegisimiKaldir(db: Db, talepId: string, teklifId: string, kalemIdleri: readonly string[]): Promise<string[]> {
  return (await db.sorgu<{ kalemId: string }>(
    `UPDATE satin_alma_teklif_satiri SET talep_degisimi = NULL WHERE talep_id = $1 AND teklif_id = $2 AND kalem_id = ANY($3::uuid[]) AND talep_degisimi IS NOT NULL
     RETURNING kalem_id AS "kalemId"`, [talepId, teklifId, [...kalemIdleri]])).map((x) => x.kalemId);
}
// 5124: gitmiş istekte verilen kalemler yeniden gönderilecek olur (kalemin gönderimi boşalır, isteğin ilk günü kalır). Kalem seçimi olmayan
// istekte önce bütün kalemler ilk günle satırlaşır. İşaretlenen kalemlerin ilk gönderim günü döner.
export async function istekleriYenidenGonder(db: Db, talepId: string, kalemIdleri: readonly string[]): Promise<{ kalemId: string; gonderim: string }[]> {
  if (kalemIdleri.length === 0) return [];
  await db.sorgu(
    `WITH eski AS (UPDATE satin_alma_teklif_istegi SET kalem_secimli = true WHERE talep_id = $1 AND gonderim IS NOT NULL AND NOT kalem_secimli RETURNING firma_id, gonderim)
     INSERT INTO satin_alma_teklif_istegi_kalemi (talep_id, firma_id, kalem_id, gonderim)
     SELECT $1, e.firma_id, k.id, e.gonderim FROM eski e JOIN satin_alma_talep_kalemi k ON k.talep_id = $1 ON CONFLICT DO NOTHING`, [talepId]);
  return db.sorgu<{ kalemId: string; gonderim: string }>(
    `WITH once AS (SELECT r.firma_id, r.kalem_id, r.gonderim FROM satin_alma_teklif_istegi_kalemi r
        JOIN satin_alma_teklif_istegi i ON i.talep_id = r.talep_id AND i.firma_id = r.firma_id AND i.gonderim IS NOT NULL
       WHERE r.talep_id = $1 AND r.kalem_id = ANY($2::uuid[]) AND r.gonderim IS NOT NULL FOR UPDATE OF r),
     yaz AS (UPDATE satin_alma_teklif_istegi_kalemi r SET gonderim = NULL FROM once o
       WHERE r.talep_id = $1 AND r.firma_id = o.firma_id AND r.kalem_id = o.kalem_id)
     SELECT kalem_id AS "kalemId", to_char(min(gonderim), 'YYYY-MM-DD') AS gonderim FROM once GROUP BY kalem_id`, [talepId, [...kalemIdleri]]);
}
export async function talepOnaylariniKopyala(db: Db, kaynakId: string, hedefId: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_onayi (talep_id, tur, zaman, kisi_id, notlar, vekalet_id, dort_gozsuz, onay_kaldirma, asama)
     SELECT $2, tur, zaman, kisi_id, notlar, vekalet_id, dort_gozsuz, onay_kaldirma, asama FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id`, [kaynakId, hedefId]);
}
// 4898: talep yalnız iptal edilir, başka alanı değişmez; iptalden önceki durum "İptali geri al" için saklanır.
export function talepIptalYaz(db: Db, id: string, surum: number, neden: string): Promise<{ id: string } | null> {
  return db.tek<{ id: string }>(
    `UPDATE satin_alma_talep SET iptal_oncesi_durum = durum, durum = 'iptal', iptal_nedeni = $3, durum_zamani = now(), surum = surum + 1, guncelleme = now()
      WHERE id = $1 AND surum = $2 AND durum <> 'iptal' RETURNING id`, [id, surum, neden]);
}
// Sürüm çağıranın kilidiyle (talepSurumuArttir) aynı işlemde artmıştır; burada yalnız durum yazılır.
export async function talepOnayiDurumuYaz(db: Db, talepId: string, durum: 'taslak' | 'teklif_isteniyor' | 'degerlendirme'): Promise<void> {
  await db.sorgu("UPDATE satin_alma_talep SET durum = $2, durum_zamani = now(), guncelleme = now() WHERE id = $1 AND durum = 'talep_onayda'", [talepId, durum]);
}

// ---- 4509 sipariş değerlendirmesi
export interface SiparisDegerlendirmesiOkuma {
  siparisId: number; fiyat: boolean; vade: boolean; termin: boolean; kalite: boolean; dfYok: boolean; puan: number; notlar: string;
  degerlendirenKisiId: number; zaman: string; surum: number;
}
export function siparisDegerlendirmeleriOku(db: Db, siparisIdler: readonly number[]): Promise<SiparisDegerlendirmesiOkuma[]> {
  if (siparisIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT siparis_id AS "siparisId", fiyat, vade, termin, kalite, df_yok AS "dfYok", puan, notlar, degerlendiren_kisi_id AS "degerlendirenKisiId",
       ${ISO('zaman')} AS zaman, surum
       FROM satin_alma_siparis_degerlendirmesi WHERE siparis_id = ANY($1::int[])`, [[...siparisIdler]]);
}

// ---- 4921 onaylı olmayan tedarikçiye verilen siparişin gerekçesi (değişmez kayıt)
// Siparişteyken teklifin firması değişebilir: önceki firma için yazılan gerekçe kayıtta kalır, yeni firmanın siparişinde gösterilmez.
export function onaysizTedarikciGerekceleriOku(db: Db, siparisIdler: readonly number[]): Promise<{ siparisId: number; durum: string; gerekce: string; kisiId: number; zaman: string }[]> {
  if (siparisIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT g.siparis_id AS "siparisId", g.durum, g.gerekce, g.kisi_id AS "kisiId", ${ISO('g.zaman')} AS zaman
       FROM satin_alma_onaysiz_tedarikci_gerekcesi g JOIN satin_alma_siparis p ON p.id = g.siparis_id
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id AND q.firma_id = g.firma_id
      WHERE g.siparis_id = ANY($1::int[])`, [[...siparisIdler]]);
}
// Sipariş satırı yazıldıktan sonra çağrılır; zaman boşsa şimdi.
export function onaysizTedarikciGerekcesiYaz(db: Db, g: {
  talepId: string; teklifId: string; firmaId: number; durum: string; gerekce: string; kisiId: number; zaman: string | null;
}): Promise<{ no: string | null } | null> {
  return db.tek(
    `INSERT INTO satin_alma_onaysiz_tedarikci_gerekcesi (siparis_id, siparis_no, talep_id, firma_id, durum, gerekce, kisi_id, zaman)
     SELECT id, no, talep_id, $3, $4, $5, $6, coalesce($7::timestamptz, now()) FROM satin_alma_siparis WHERE talep_id = $1 AND teklif_id = $2
     RETURNING siparis_no AS no`, [g.talepId, g.teklifId, g.firmaId, g.durum, g.gerekce, g.kisiId, g.zaman]);
}

// Değerlendirilecek siparişin talebi, durumu ve tedarikçisi; yazmada kilitli okunur (aynı anda iki kayıt sürümle ayrılır).
export function siparisDegerlendirmeHedefi(db: Db, siparisId: number, kilitle: boolean): Promise<{
  talepId: string; teklifId: string; no: string | null; talepDurumu: string; logoIptalDurumu: string | null; firmaId: number | null;
} | null> {
  return db.tek(
    `SELECT p.talep_id AS "talepId", p.teklif_id AS "teklifId", p.no, t.durum AS "talepDurumu", p.logo_iptal_durumu AS "logoIptalDurumu", q.firma_id AS "firmaId"
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
      WHERE p.id = $1${kilitle ? ' FOR UPDATE OF p' : ''}`, [siparisId]);
}

// Yeni kayıt (surum null) ya da sürümü tutan düzeltme; tutmazsa null (409).
export async function siparisDegerlendirmesiYaz(db: Db, g: {
  siparisId: number; fiyat: boolean; vade: boolean; termin: boolean; kalite: boolean; dfYok: boolean; puan: number; notlar: string; kisiId: number; surum: number | null;
}): Promise<{ surum: number } | null> {
  const d = [g.siparisId, g.fiyat, g.vade, g.termin, g.kalite, g.dfYok, g.puan, g.notlar, g.kisiId];
  if (g.surum === null) {
    return db.tek(
      `INSERT INTO satin_alma_siparis_degerlendirmesi (siparis_id, fiyat, vade, termin, kalite, df_yok, puan, notlar, degerlendiren_kisi_id, zaman)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now()) ON CONFLICT (siparis_id) DO NOTHING RETURNING surum`, d);
  }
  return db.tek(
    `UPDATE satin_alma_siparis_degerlendirmesi SET fiyat = $2, vade = $3, termin = $4, kalite = $5, df_yok = $6, puan = $7, notlar = $8,
       degerlendiren_kisi_id = $9, zaman = now(), surum = surum + 1
      WHERE siparis_id = $1 AND surum = $10 RETURNING surum`, [...d, g.surum]);
}

// Tedarikçinin dönemdeki değerlendirmeleri (gün tesis saatinde); ortalama saf kuralda. Sonradan iptal edilen talebin ya da Logo'da
// iptal edilen siparişin puanı sayılmaz (Risk D2 bilgi 1); kayıt silinmez, iptalden dönünce yine sayılır.
export function anlikPuanKayitlari(db: Db, firmaIdler: readonly number[], bas: string): Promise<{ firmaId: number; puan: number; gun: string }[]> {
  if (firmaIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT q.firma_id AS "firmaId", d.puan, (d.zaman AT TIME ZONE 'Europe/Istanbul')::date::text AS gun
       FROM satin_alma_siparis_degerlendirmesi d JOIN satin_alma_siparis p ON p.id = d.siparis_id
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       JOIN satin_alma_talep t ON t.id = p.talep_id
      WHERE q.firma_id = ANY($1::int[]) AND d.zaman >= ($2::date - 1) AND t.durum <> 'iptal' AND p.logo_iptal_durumu IS NULL`, [[...firmaIdler], bas]);
}

// Karar kaydı değerlendirilmiş siparişi silmek isterse önceden söylenir (RESTRICT de durdurur; ileti bunu açıklar).
export async function degerlendirilmisSiparisVar(db: Db, talepId: string, kalanTeklifler: readonly string[]): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM satin_alma_siparis p JOIN satin_alma_siparis_degerlendirmesi d ON d.siparis_id = p.id
       WHERE p.talep_id = $1 AND NOT (p.teklif_id = ANY($2::uuid[]))) AS var`, [talepId, [...kalanTeklifler]]))!.var;
}

// 4551 a: Teklif Talep Formu'nun bu talep için yazılan metinleri (NULL alan ayardaki metin).
export interface TalepFormuSatiri { giris: string | null; kapanis: string | null; alt: string | null; genelSartlar: string[] | null; genelSonTarih: string | null; surum: number }
export function talepFormuOku(db: Db, talepId: string): Promise<TalepFormuSatiri | null> {
  return db.tek<TalepFormuSatiri>(
    `SELECT giris, kapanis, alt, genel_sartlar AS "genelSartlar", to_char(genel_son_tarih, 'YYYY-MM-DD') AS "genelSonTarih", surum
       FROM satin_alma_talep_formu WHERE talep_id = $1`, [talepId]);
}
// Kayıt yoksa açılır (beklenen sürüm null), varsa beklenen sürümle güncellenir; sürüm tutmazsa null döner.
export function talepFormuYaz(db: Db, talepId: string, beklenen: number | null, f: Omit<TalepFormuSatiri, 'surum'>, kisiId: number): Promise<{ surum: number } | null> {
  const degerler = [talepId, f.giris, f.kapanis, f.alt, f.genelSartlar, f.genelSonTarih, kisiId];
  return beklenen === null
    ? db.tek<{ surum: number }>(
      `INSERT INTO satin_alma_talep_formu (talep_id, giris, kapanis, alt, genel_sartlar, genel_son_tarih, guncelleyen_kisi_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (talep_id) DO NOTHING RETURNING surum`, degerler)
    : db.tek<{ surum: number }>(
      `UPDATE satin_alma_talep_formu SET giris = $2, kapanis = $3, alt = $4, genel_sartlar = $5, genel_son_tarih = $6, guncelleyen_kisi_id = $7,
         guncelleme = now(), surum = surum + 1 WHERE talep_id = $1 AND surum = $8 RETURNING surum`, [...degerler, beklenen]);
}
// Firmalı formun son teklif tarihi o firmanın teklif isteğindedir (tek kaynak, Risk 4551); talebin sürümü artar (kaydet ile yarışmasın).
export async function teklifIstegiSonTarihiYaz(db: Db, talepId: string, firmaId: number, sonTarih: string | null): Promise<boolean> {
  const r = await db.tek<{ talepId: string }>(
    'UPDATE satin_alma_teklif_istegi SET son_tarih = $3 WHERE talep_id = $1 AND firma_id = $2 RETURNING talep_id AS "talepId"', [talepId, firmaId, sonTarih]);
  if (r === null) return false;
  await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1, guncelleme = now() WHERE id = $1', [talepId]);
  return true;
}

// 4590: GKK formunun talep ve sipariş bilgisi, sipariş satırı başına (fiyatsız). Proje ve emir kimliktir; adı okuyan modül sahibinden alır.
// Kart sürümü siparişteki kart kopyasının sürümüdür (kopyasız satırda null).
export interface GkkTalepSatiri {
  siparisSatirId: number; talepId: string; talepNo: string; baslik: string | null; talepEdenKisiId: number | null; birim: string | null; oncelik: string | null;
  ihtiyacTarihi: string | null; talepNotu: string | null; projeId: number | null; uretimEmriId: number | null;
  kalemAd: string; kalemOzellik: string | null; kalemKategori: string | null; kalemAciklama: string | null; talepMiktari: string; talepBirimi: string;
  yalnizAyni: boolean; sartliKabul: boolean; kaliteler: string[] | null; durumlar: string[] | null; payMm: number | null;
  siparisNo: string; siparisTarihi: string | null; beklenenTeslim: string | null; siparisMiktari: string; parcaRevizyonu: string | null; siparisNotu: string | null;
  kartSurumu: number | null; kartKopyasi: Record<string, unknown> | null;
}
export function gkkTalepSatirlari(db: Db, siparisSatirIdleri: readonly number[]): Promise<GkkTalepSatiri[]> {
  return db.sorgu<GkkTalepSatiri>(
    `SELECT s.id AS "siparisSatirId", t.id AS "talepId", t.no AS "talepNo", t.baslik, t.talep_eden_kisi_id AS "talepEdenKisiId", t.birim, t.oncelik,
            coalesce(k.ihtiyac_tarihi, t.ihtiyac_tarihi)::text AS "ihtiyacTarihi", t.notlar AS "talepNotu", t.proje_id AS "projeId", ${KALEM_EMRI} AS "uretimEmriId",
            k.ad AS "kalemAd", k.ozellik AS "kalemOzellik", k.kategori AS "kalemKategori", k.form_aciklama AS "kalemAciklama", k.miktar::text AS "talepMiktari", k.birim AS "talepBirimi",
            coalesce(k.yalniz_ayni, false) AS "yalnizAyni", coalesce(k.sartli_kabul, false) AS "sartliKabul", k.kabul_kaliteleri AS kaliteler, k.kabul_durumlari AS durumlar,
            k.kabul_pay_mm::float8 AS "payMm",
            coalesce(p.no, p.siparis_no) AS "siparisNo", p.siparis_tarihi::text AS "siparisTarihi", ${SIPARIS_SATIRI_TERMINI}::text AS "beklenenTeslim",
            s.miktar::text AS "siparisMiktari", s.parca_revizyonu AS "parcaRevizyonu", coalesce(s.notlar, p.tedarikci_notu) AS "siparisNotu",
            kk.kart_surumu AS "kartSurumu", kk.ayrinti AS "kartKopyasi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       LEFT JOIN satin_alma_talep kt ON kt.id = k.kaynak_talep_id
       LEFT JOIN satin_alma_siparis_kart_kopyasi kk ON kk.siparis_satiri_id = s.id
      WHERE s.id = ANY($1::int[])`,
    [siparisSatirIdleri],
  );
}

// 4612 a: silinen teklifin projesi satın alma talebine ya da sipariş grubuna bağlıysa arşive gitmez (iptal talep de bağdır).
export async function projeyeBagliSatinAlmaVarMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var WHERE EXISTS (SELECT 1 FROM satin_alma_talep WHERE proje_id = $1)
        OR EXISTS (SELECT 1 FROM satin_alma_siparis_grubu WHERE proje_id = $1)`, [projeId],
  )) !== null;
}

// ---- 4658 D2: siparişi verilmiş teklifi "Düzenlemeye aç". Sipariş ve satırları kilitlenir; mal kabul, eşleme ve fatura aynı satırı
// kilitleyip yeniden okuduğundan biri bekler, ikincisi güncel durumu görür (Risk 6).
export async function siparisleriKilitle(db: Db, talepId: string): Promise<void> {
  await db.sorgu('SELECT id FROM satin_alma_siparis WHERE talep_id = $1 ORDER BY id FOR UPDATE', [talepId]);
  await db.sorgu('SELECT id FROM satin_alma_siparis_satiri WHERE talep_id = $1 ORDER BY id FOR UPDATE', [talepId]);
}
// Fatura eşlemesi olan sipariş satırları (eşleme RESTRICT; ileti nedenini söyler).
export async function eslemeliSiparisler(db: Db, talepId: string): Promise<Set<string>> {
  return new Set((await db.sorgu<{ teklifId: string }>(
    `SELECT DISTINCT s.teklif_id AS "teklifId" FROM satin_alma_siparis_satiri s JOIN satin_alma_fatura_eslemesi e ON e.siparis_satiri_id = s.id
      WHERE s.talep_id = $1`, [talepId])).map((x) => x.teklifId));
}
export async function degerlendirilmisSiparisler(db: Db, talepId: string): Promise<Set<string>> {
  return new Set((await db.sorgu<{ teklifId: string }>(
    `SELECT p.teklif_id AS "teklifId" FROM satin_alma_siparis p JOIN satin_alma_siparis_degerlendirmesi d ON d.siparis_id = p.id WHERE p.talep_id = $1`,
    [talepId])).map((x) => x.teklifId));
}
// İz eski siparişin tam kopyasıdır (Risk 1): başlık, tutar, Logo kaydı ve satırlar; Logo'da kaydı olanın iptali kuyruğa girer.
// Tutar satırların genel iskontolu mal tutarıdır (isEmriFasonTutarlari ile aynı hesap). Kopya, silmeden önce aynı işlemde yazılır.
export interface SiparisIptalIziOzeti { eskiSiparisId: number; teklifId: string; no: string | null; tutar: string; satirSayisi: number; logoKayitNo: string | null }
export function siparisIptalIziYaz(db: Db, talepId: string, gerekce: string, kisiId: number): Promise<SiparisIptalIziOzeti[]> {
  return db.sorgu<SiparisIptalIziOzeti>(
    `INSERT INTO satin_alma_siparis_iptal_izi (eski_siparis_id, talep_id, teklif_id, no, siparis_no, siparis_tarihi, beklenen_teslim, firma_id, tedarikci_adi,
        para_birimi, kur, iskonto_yuzdesi, kdv_orani, tutar, degisiklik_no, satirlar, logo_kayit_no, logo_firma, logo_donem, logo_gonderim_zamani,
        logo_kaldirilan_satir_refleri, logo_iptal_durumu, gerekce, kisi_id)
     SELECT p.id, p.talep_id, p.teklif_id, p.no, p.siparis_no, p.siparis_tarihi, p.beklenen_teslim, q.firma_id, coalesce(q.tedarikci_adi, ''),
        q.para_birimi, CASE WHEN q.para_birimi = 'TRY' THEN NULL ELSE coalesce(sk.kur, q.kur) END, q.iskonto_yuzdesi, p.kdv_orani,
        coalesce((SELECT sum(${satirTutari('s', 'f')})
           FROM satin_alma_siparis_satiri s
           JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
          WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id), 0),
        p.degisiklik_no,
        coalesce((SELECT jsonb_agg(jsonb_build_object('satirId', s.id, 'kalemId', s.kalem_id, 'malzemeNo', ${ALTERNATIF_KARTI('s')}, 'miktar', s.miktar::text,
              'birim', s.birim, 'birimFiyat', round(${etkin('f', 's.miktar')} * (1 - COALESCE(f.iskonto_yuzdesi, 0) / 100), 4)::text,
              'termin', ${ISO(SIPARIS_SATIRI_TERMINI)}, 'isEmriId', coalesce(s.is_emri_id, k.is_emri_id), 'parcaRevizyonu', s.parca_revizyonu,
              'logoSatirRef', s.logo_satir_ref, 'notlar', s.notlar) ORDER BY k.sira, s.id)
           FROM satin_alma_siparis_satiri s
           JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
           LEFT JOIN satin_alma_katalog c ON c.id = k.katalog_id
           JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id
          WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id), '[]'::jsonb),
        p.logo_kayit_no, p.logo_firma, p.logo_donem, p.logo_gonderim_zamani, p.logo_kaldirilan_satir_refleri,
        CASE WHEN p.logo_kayit_no IS NOT NULL AND NOT p.logodan_alindi THEN 'bekliyor' END, $2, $3
       FROM satin_alma_siparis p
       JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
       LEFT JOIN satin_alma_sabit_kur sk ON sk.talep_id = p.talep_id AND sk.para_birimi = q.para_birimi
      WHERE p.talep_id = $1
     RETURNING eski_siparis_id AS "eskiSiparisId", teklif_id AS "teklifId", no, tutar::text AS tutar, jsonb_array_length(satirlar) AS "satirSayisi",
       logo_kayit_no AS "logoKayitNo"`,
    [talepId, gerekce, kisiId],
  );
}
export interface SiparisIptalIziSatiri {
  talepId: string; eskiSiparisId: number; teklifId: string; no: string | null; firmaId: number | null; tedarikciAdi: string; paraBirimi: string; tutar: string;
  satirSayisi: number; logoKayitNo: string | null; logoIptalDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoIptalHata: string | null;
  gerekce: string; kisiId: number; zaman: string;
}
export function siparisIptalIzleriOku(db: Db, talepIdleri: readonly string[]): Promise<SiparisIptalIziSatiri[]> {
  if (talepIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SiparisIptalIziSatiri>(
    `SELECT talep_id AS "talepId", eski_siparis_id AS "eskiSiparisId", teklif_id AS "teklifId", no, firma_id AS "firmaId", tedarikci_adi AS "tedarikciAdi",
        para_birimi::text AS "paraBirimi", tutar::text AS tutar, jsonb_array_length(satirlar) AS "satirSayisi", logo_kayit_no AS "logoKayitNo",
        logo_iptal_durumu AS "logoIptalDurumu", logo_iptal_hata AS "logoIptalHata", gerekce, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM satin_alma_siparis_iptal_izi WHERE talep_id = ANY($1::uuid[]) ORDER BY zaman, eski_siparis_id`,
    [[...talepIdleri]],
  );
}
// Gönderimi sürerken kalkan siparişin Logo sonucu: kayıt numarası ize yazılır ve iptali kuyruğa girer (Logo'da sahipsiz sipariş kalmaz).
export function iptalIzineLogoBasarisiYaz(db: Db, eskiSiparisId: number, kayitNo: string, yer?: LogoYeri): Promise<{ talepId: string } | null> {
  return db.tek(
    `UPDATE satin_alma_siparis_iptal_izi SET logo_kayit_no = $2, logo_firma = coalesce(logo_firma, $3::int), logo_donem = CASE WHEN logo_firma IS NULL THEN $4::int ELSE logo_donem END,
        logo_gonderim_zamani = coalesce(logo_gonderim_zamani, now()), logo_iptal_durumu = coalesce(logo_iptal_durumu, 'bekliyor')
      WHERE eski_siparis_id = $1 AND (logo_kayit_no IS NULL OR logo_kayit_no = $2) RETURNING talep_id AS "talepId"`,
    [eskiSiparisId, kayitNo, ...yerParametreleri(yer)],
  );
}
// 4699: fason iş emirlerinin verilmiş siparişlerinin hepsi (no, tedarikçi, sipariş adedi; fiyat yok). Koşul fasonSiparisTedarikcileriOku ile aynıdır.
export interface FasonIsEmriSiparisi extends FasonSiparisTedarikcisi { miktar: string | null; birim: string | null }
export function fasonIsEmriSiparisleriOku(db: Db, isEmriIdleri: readonly number[]): Promise<FasonIsEmriSiparisi[]> {
  return db.sorgu<FasonIsEmriSiparisi>(
    `SELECT coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId", coalesce(p.no, nullif(p.siparis_no, '')) AS "siparisNo", tk.firma_id AS "firmaId",
            nullif(tk.tedarikci_adi, '') AS "tedarikciAdi", trim_scale(sum(s.miktar))::text AS miktar, s.birim
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif tk ON tk.talep_id = p.talep_id AND tk.id = p.teklif_id
      WHERE t.durum <> 'iptal' AND t.birlesen_talep_id IS NULL AND p.logo_kapatma_durumu IS NULL
        AND coalesce(s.is_emri_id, k.is_emri_id) = ANY($1::int[])
      GROUP BY 1, 2, 3, 4, s.birim ORDER BY 1, min(s.id)`,
    [isEmriIdleri],
  );
}
// 4708: fason adıma bağlı siparişler ve adımın kaç siparişi olduğu; talep verilirse yalnız onunkiler (sayı bütün siparişlerdendir).
export interface FasonSiparisAdimi { talepId: string; teklifId: string; isEmriId: number; siparisSayisi: number; siparisAdedi: number | null }
export function fasonSiparisAdimlariOku(db: Db, talepId: string | null): Promise<FasonSiparisAdimi[]> {
  return db.sorgu<FasonSiparisAdimi>(
    `WITH bag AS (
       SELECT s.talep_id, s.teklif_id, coalesce(s.is_emri_id, k.is_emri_id) AS is_emri_id,
              CASE WHEN bool_and(lower(btrim(s.birim)) = 'adet' AND s.miktar = trunc(s.miktar)) THEN sum(s.miktar)::int END AS adet
         FROM satin_alma_siparis_satiri s
         JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
         JOIN satin_alma_talep t ON t.id = s.talep_id
         JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
        WHERE t.durum <> 'iptal' AND t.birlesen_talep_id IS NULL AND coalesce(s.is_emri_id, k.is_emri_id) IS NOT NULL
        GROUP BY 1, 2, 3
     ), sayili AS (SELECT talep_id, teklif_id, is_emri_id, adet, (count(*) OVER (PARTITION BY is_emri_id))::int AS sayi FROM bag)
     SELECT talep_id AS "talepId", teklif_id AS "teklifId", is_emri_id AS "isEmriId", sayi AS "siparisSayisi", adet AS "siparisAdedi"
       FROM sayili WHERE $1::uuid IS NULL OR talep_id = $1::uuid ORDER BY talep_id, teklif_id, is_emri_id`,
    [talepId]);
}
// Sipariş satırlarının fason iş emirleri (satırın ya da kalemin bağı).
export function siparisIsEmirleri(db: Db, talepId: string): Promise<{ teklifId: string; isEmriId: number }[]> {
  return db.sorgu(
    `SELECT DISTINCT s.teklif_id AS "teklifId", coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId"
       FROM satin_alma_siparis_satiri s JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      WHERE s.talep_id = $1 AND coalesce(s.is_emri_id, k.is_emri_id) IS NOT NULL`, [talepId]);
}
// 4668: fason iş emrinin verilmiş siparişi ve tedarikçisi (Üretim akışı fason satırında öneri). Birden çok siparişte en yenisi; kayıtsız
// tedarikçide firma boştur, ad teklifte kalır. İptal, birleşen ve Logo'da kapanan sipariş dönmez.
export interface FasonSiparisTedarikcisi { isEmriId: number; siparisNo: string | null; firmaId: number | null; tedarikciAdi: string | null }
export function fasonSiparisTedarikcileriOku(db: Db, isEmriIdleri: readonly number[]): Promise<FasonSiparisTedarikcisi[]> {
  return db.sorgu<FasonSiparisTedarikcisi>(
    `SELECT DISTINCT ON (coalesce(s.is_emri_id, k.is_emri_id)) coalesce(s.is_emri_id, k.is_emri_id) AS "isEmriId",
            coalesce(p.no, nullif(p.siparis_no, '')) AS "siparisNo", tk.firma_id AS "firmaId", nullif(tk.tedarikci_adi, '') AS "tedarikciAdi"
       FROM satin_alma_siparis_satiri s
       JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
       JOIN satin_alma_talep t ON t.id = s.talep_id
       JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
       JOIN satin_alma_teklif tk ON tk.talep_id = p.talep_id AND tk.id = p.teklif_id
      WHERE t.durum <> 'iptal' AND t.birlesen_talep_id IS NULL AND p.logo_kapatma_durumu IS NULL
        AND coalesce(s.is_emri_id, k.is_emri_id) = ANY($1::int[])
      ORDER BY coalesce(s.is_emri_id, k.is_emri_id), t.yil DESC, t.sira DESC, s.id DESC`,
    [isEmriIdleri],
  );
}

// ---- 4947: Logo'ya gitmeyen belgenin numarası, firması ve günü. Tutar ve fiyat okunmaz. ----
export type LogoBelgeBasligiTuru = 'siparis' | 'siparis-satiri' | 'siparis-grubu' | 'talep';
export interface LogoBelgeBasligi { id: number; no: string | null; tarih: string | null; firmaId: number | null; talepId: string | null; teklifId: string | null }
const SIPARIS_BASLIGI = `coalesce(p.no, nullif(p.siparis_no, '')) AS no, p.siparis_tarihi::text AS tarih, q.firma_id AS "firmaId", p.talep_id AS "talepId", p.teklif_id AS "teklifId"`;
const BASLIK_SORGUSU: Readonly<Record<LogoBelgeBasligiTuru, string>> = {
  siparis: `SELECT p.id, ${SIPARIS_BASLIGI} FROM satin_alma_siparis p
     JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id WHERE p.id = ANY($1::int[])`,
  'siparis-satiri': `SELECT s.id, ${SIPARIS_BASLIGI} FROM satin_alma_siparis_satiri s
     JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id
     JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id WHERE s.id = ANY($1::int[])`,
  // Grubun kendi sayfası yoktur; ilk üyesi açılır. Üyesi kalmamış grupta yer yoktur.
  'siparis-grubu': `SELECT g.sayi_id AS id, g.no, (g.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, g.firma_id AS "firmaId",
       u.talep_id AS "talepId", u.teklif_id AS "teklifId" FROM satin_alma_siparis_grubu g
     LEFT JOIN LATERAL (SELECT p.talep_id, p.teklif_id FROM satin_alma_siparis p WHERE p.grup_id = g.id ORDER BY p.id LIMIT 1) u ON true
     WHERE g.sayi_id = ANY($1::int[])`,
  talep: `SELECT t.sayi_id AS id, t.no, (t.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, NULL::int AS "firmaId", t.id AS "talepId", NULL::uuid AS "teklifId"
     FROM satin_alma_talep t WHERE t.sayi_id = ANY($1::int[])`,
};
export const logoBelgeBasliklari = (db: Db, tur: LogoBelgeBasligiTuru, idler: readonly number[]): Promise<LogoBelgeBasligi[]> =>
  db.sorgu<LogoBelgeBasligi>(BASLIK_SORGUSU[tur], [idler]);
