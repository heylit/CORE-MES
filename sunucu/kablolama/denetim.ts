import type { Db } from '#cekirdek/db.ts';
import { ayarAnahtariMi, ayarTanimi } from '#paylasilan/ayarlar.ts';
import type { KayitEtiketi, KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';
import { denetimEtiketleri as atolye } from '../moduller/atolye/disari.ts';
import { type EtiketAnahtarTuru, type KayitEtiketiOkuyucusu, kayitEtiketiKaydet } from '../moduller/denetim/disari.ts';
import { denetimEtiketleri as belgeMerkezi, disKaynakEtiketleri, disKaynakKontroluEtiketleri, yonetimBelgesiEtiketleri, yonetimSurumuEtiketleri } from '../moduller/belge-merkezi/disari.ts';
import { denetimEtiketleri as finans } from '../moduller/finans/disari.ts';
import { denetimEtiketleri as formlar } from '../moduller/formlar/disari.ts';
import { denetimEtiketleri as durusNedenleri } from '../moduller/durus-nedenleri/disari.ts';
import { denetimEtiketleri as idariIsler } from '../moduller/idari-isler/disari.ts';
import { denetimEtiketleri as kalibrasyon } from '../moduller/kalibrasyon/disari.ts';
import { denetimEtiketleri as etiketMerkezi } from '../moduller/etiket-merkezi/disari.ts';
import { denetimEtiketleri as sevkiyat } from '../moduller/sevkiyat/disari.ts';
import { denetimEtiketleri as istasyonlar } from '../moduller/istasyonlar/disari.ts';
import { denetimEtiketleri as kisiler, kisiAdlari } from '../moduller/kisiler/disari.ts';
import { denetimEtiketleri as malzemeler } from '../moduller/malzemeler/disari.ts';
import { denetimEtiketleri as firmalar } from '../moduller/musteri-tedarikci/disari.ts';
import { denetimEtiketleri as rota } from '../moduller/rota/disari.ts';
import { denetimEtiketleri as satinAlma, talepNolari } from '../moduller/satin-alma/disari.ts';
import { denetimEtiketleri as siparisler } from '../moduller/siparisler/disari.ts';
import { denetimEtiketleri as stok } from '../moduller/stok/disari.ts';
import { emirNolari, isEmriOzetleri } from '../moduller/uretim-emirleri/disari.ts';
import { denetimEtiketleri as vardiya } from '../moduller/vardiya/disari.ts';
import { bag, type Bag } from './bag.ts';

type Getir<T extends number | string> = (db: Db, idler: readonly T[]) => Promise<KayitEtiketSatiri[]>;
type Adres = (ust: number | string) => string | null;
type Harita = Map<number | string, KayitEtiketi>;

const etiketHaritasi = (satirlar: readonly KayitEtiketSatiri[], adres: Adres): Harita =>
  new Map(satirlar.flatMap((s) => (s.ad === null ? [] : [[s.id, { ad: s.ad, yol: adres(s.ust) }] as const])));

// Anahtar türü denetim modülünde süzülmüştür ('sayi' yalnız sayı, ötekiler yalnız metin verir).
const sayili = (getir: Getir<number>, adres: Adres = () => null): KayitEtiketiOkuyucusu =>
  async (db, degerler) => etiketHaritasi(await getir(db, degerler as readonly number[]), adres);
const metinli = (getir: Getir<string>, adres: Adres = () => null): KayitEtiketiOkuyucusu =>
  async (db, degerler) => etiketHaritasi(await getir(db, degerler as readonly string[]), adres);

// `ust` malzeme numarası olan kayıtlar: malzemenin kodu kaydın adının önüne yazılır.
const malzemeli = (getir: Getir<number>, adres: Adres): KayitEtiketiOkuyucusu => async (db, degerler) => {
  const satirlar = await getir(db, degerler as readonly number[]);
  const kodlar = new Map((await malzemeler.malzemeNoEtiketleri(db, [...new Set(satirlar.map((s) => Number(s.ust)))])).map((m) => [m.id, m.ad]));
  return etiketHaritasi(satirlar.map((s) => ({ ...s, ad: [kodlar.get(s.ust), s.ad].filter((p) => p !== null && p !== undefined).join(', ') })), adres);
};

const emir = (id: number | string) => `/uretim-emirleri/${String(id)}`;
const siparis = (id: number | string) => `/siparisler/${String(id)}`;
const rfq = (id: number | string) => `/siparisler/rfq/${String(id)}`;
const talep = (id: number | string) => `/satin-alma/talepler?talep=${String(id)}`;
const alim = (id: number | string) => `${talep(id)}&bolum=order`;
const kart = (kimlik: number | string) => `/malzemeler/kart/${encodeURIComponent(String(kimlik))}`;
const rotaEkrani = (malzemeNo: number | string) => `/recete-rota/schema?kayit=${String(malzemeNo)}`;
const firma = (id: number | string) => `/musteri-tedarikci?firma=${String(id)}`;
const sabit = (yol: string): Adres => () => yol;

const emirEtiketleri: KayitEtiketiOkuyucusu = async (db, degerler) =>
  new Map([...await emirNolari(db, degerler as readonly number[])].map(([id, no]) => [id, { ad: no, yol: emir(id) }]));
const isEmriEtiketleri: KayitEtiketiOkuyucusu = async (db, degerler) =>
  new Map([...await isEmriOzetleri(db, degerler as readonly number[])].map(([id, i]) => [id, { ad: `${i.emirNo} / OP ${String(i.opNo)}`, yol: emir(i.uretimEmriId) }]));
const kisiEtiketleri: KayitEtiketiOkuyucusu = async (db, degerler) =>
  new Map([...await kisiAdlari(db, [...degerler] as number[])].map(([id, ad]) => [id, { ad, yol: `/personel?kisi=${String(id)}` }]));
const talepEtiketleri: KayitEtiketiOkuyucusu = async (db, degerler) =>
  new Map([...await talepNolari(db, degerler as readonly string[])].map(([id, no]) => [id, { ad: no, yol: talep(id) }]));
const ayarEtiketleri: KayitEtiketiOkuyucusu = (_db, degerler) => Promise.resolve(new Map(degerler.flatMap((anahtar) => (
  typeof anahtar === 'string' && ayarAnahtariMi(anahtar) ? [[anahtar, { ad: ayarTanimi(anahtar).baslik, yol: `/ayarlar?ayar=${encodeURIComponent(anahtar)}` }] as const] : []))));

const yonetimBelgesi: Adres = (id) => `/formlar/belge/${String(id)}`;
const mevzuat: Adres = (id) => `/formlar/mevzuat/${String(id)}`;
const yer = (tur: EtiketAnahtarTuru, ...yerler: string[]) => (oku: KayitEtiketiOkuyucusu): void => { kayitEtiketiKaydet(yerler, tur, oku); };

// `denetim` modülünün kancasına bağlananlar (4970): defterdeki anahtarın yerine görünen numara ya da ad ve kaydı açan adres.
export function denetimBaglari(): Bag[] {
  const b = (ad: string, yerler: ReturnType<typeof yer>, oku: KayitEtiketiOkuyucusu) => bag(`${ad} -> denetim kaydı`, yerler, oku);
  return [
    b('emir no', yer('sayi', 'uretim_emri.id'), emirEtiketleri),
    b('iş emri', yer('sayi', 'uretim_emirleri_is_emri.id'), isEmriEtiketleri),
    b('kişi adı', yer('sayi', 'kisi.id', 'kisi_rolu.kisi_id', 'kisi_islemi.kisi_id', 'kisi_is_merkezi.kisi_id', 'istasyonlar_kisi_tezgah_siniri.kisi_id',
      'vardiya_kisi.kisi_id', 'vardiya_fazla_mesai_kisi.kisi_id'), kisiEtiketleri),
    b('rol adı', yer('sayi', 'rol.id', 'rol_islemi.rol_id', 'kisi_rolu.rol_id'), sayili(kisiler.rolEtiketleri, sabit('/personel/sistem-yetkileri'))),
    b('sipariş no', yer('sayi', 'siparisler_siparis.id'), sayili(siparisler.siparisEtiketleri, siparis)),
    b('sipariş satırı', yer('sayi', 'siparisler_siparis_satiri.id'), sayili(siparisler.siparisSatiriEtiketleri, siparis)),
    b('sipariş partisi', yer('sayi', 'siparisler_siparis_satiri_parti.id'), sayili(siparisler.siparisPartisiEtiketleri, siparis)),
    b('RFQ no', yer('sayi', 'siparisler_rfq.id', 'siparisler_rfq_degerlendirme.rfq_id'), sayili(siparisler.rfqEtiketleri, rfq)),
    b('RFQ kalemi', yer('sayi', 'siparisler_rfq_kalemi.id'), sayili(siparisler.rfqKalemiEtiketleri, rfq)),
    b('ödeme seçeneği', yer('sayi', 'siparisler_odeme_secenegi.id'), sayili(siparisler.odemeSecenegiEtiketleri)),
    b('sipariş birimi', yer('sayi', 'siparisler_siparis_birimi.id'), sayili(siparisler.siparisBirimiEtiketleri)),
    b('teklif formu şablonu', yer('sayi', 'siparisler_teklif_formu_sablonu.id'), sayili(siparisler.teklifSablonuEtiketleri)),
    b('talep no', yer('uuid', 'satin_alma_talep.id', 'satin_alma_siparis.talep_id', 'satin_alma_teklif.talep_id'), talepEtiketleri),
    b('satın alma sipariş no', yer('uuid', 'satin_alma_siparis.teklif_id'), metinli(satinAlma.alimEtiketleri, alim)),
    b('satın alma teklifi', yer('uuid', 'satin_alma_teklif.id'), metinli(satinAlma.teklifEtiketleri, alim)),
    b('satın alma sipariş satırı', yer('sayi', 'satin_alma_siparis_satiri.id'), sayili(satinAlma.alimSatiriEtiketleri, alim)),
    b('finans hesabı', yer('sayi', 'finans_hesap.id'), sayili(finans.hesapEtiketleri, sabit('/finans/ayarlar?sekme=hesaplar'))),
    b('sabit kıymet', yer('sayi', 'finans_sabit_kiymet.id'), sayili(finans.sabitKiymetEtiketleri, sabit('/finans/ayarlar?sekme=sabit'))),
    b('sipariş ödemesi', yer('sayi', 'finans_siparis_odemesi.id'), sayili(finans.siparisOdemesiEtiketleri, alim)),
    b('tedarikçi alacağı', yer('sayi', 'finans_tedarikci_alacagi.id'), sayili(finans.tedarikciAlacagiEtiketleri, alim)),
    b('malzeme kodu (kart)', yer('metin', 'malzeme_katalog_karti.kimlik'), metinli(malzemeler.malzemeKimlikEtiketleri, kart)),
    b('malzeme kodu', yer('sayi', 'malzeme_alternatif_seti.ana_no', 'malzeme_alternatif_seti_niteligi.ana_no', 'malzeme_secili_alternatif.ana_no',
      'malzeme_secili_alternatif.alternatif_no', 'satin_alma_tedarik_termini.malzeme_no', 'stok_malzeme_ayari.malzeme_id', 'rota_tanimi_turu.malzeme_id'),
    sayili(malzemeler.malzemeNoEtiketleri, kart)),
    b('alternatif seti', yer('sayi', 'malzeme_alternatif_seti.id', 'malzeme_alternatif_seti_niteligi.set_id'), sayili(malzemeler.alternatifSetiEtiketleri)),
    b('ortak alternatif kartı', yer('sayi', 'malzeme_ortak_alternatif_karti.id', 'malzeme_ortak_alternatif_karti_niteligi.kart_id'), sayili(malzemeler.ortakAlternatifEtiketleri)),
    b('rota', yer('sayi', 'rota_tanimi.id', 'rota_tanimi_turu.rota_id'), malzemeli(rota.rotaEtiketleri, rotaEkrani)),
    b('rota revizyonu', yer('sayi', 'rota_revizyonu.id'), malzemeli(rota.rotaRevizyonuEtiketleri, rotaEkrani)),
    b('rota adımı', yer('sayi', 'rota_adimi.id'), malzemeli(rota.rotaAdimiEtiketleri, rotaEkrani)),
    b('ölçü aleti', yer('sayi', 'olcu_aleti.id'), sayili(kalibrasyon.aletEtiketleri, (id) => `/kalibrasyon?alet=${String(id)}`)),
    b('alet türü', yer('sayi', 'olcu_aleti_turu.id'), sayili(kalibrasyon.aletTuruEtiketleri, sabit('/kalibrasyon/turler'))),
    b('duruş nedeni', yer('sayi', 'durus_nedeni.id'), sayili(durusNedenleri.durusNedeniEtiketleri, sabit('/durus-nedenleri'))),
    b('etiket yazıcısı', yer('sayi', 'etiket_merkezi_yazici.id'), sayili(etiketMerkezi.yaziciEtiketleri, sabit('/etiket-merkezi/yazicilar'))),
    b('sevkiyat noktası', yer('sayi', 'sevkiyat_noktasi.id'), sayili(sevkiyat.noktaEtiketleri, sabit('/sevkiyat/noktalar'))),
    b('sevkiyat aracı', yer('sayi', 'sevkiyat_araci.id'), sayili(sevkiyat.aracEtiketleri, sabit('/sevkiyat/araclar'))),
    b('belge', yer('sayi', 'belge_merkezi_belge.id'), sayili(belgeMerkezi.belgeEtiketleri, (id) => `/cizimler/belge/${String(id)}`)),
    b('araç', yer('sayi', 'idari_isler_arac.id'), sayili(idariIsler.aracEtiketleri, sabit('/idari-isler/filo'))),
    b('demirbaş', yer('sayi', 'idari_isler_demirbas.id'), sayili(idariIsler.demirbasEtiketleri, sabit('/idari-isler/zimmet'))),
    b('periyodik kontrol', yer('sayi', 'idari_isler_kontrol.id'), sayili(idariIsler.kontrolEtiketleri, sabit('/idari-isler/periyodik'))),
    b('iş merkezi', yer('sayi', 'is_merkezi.id', 'kisi_is_merkezi.is_merkezi_id', 'vardiya_matrisi.is_merkezi_id'), sayili(istasyonlar.isMerkeziEtiketleri, sabit('/istasyonlar/is-merkezleri'))),
    b('istasyon', yer('sayi', 'istasyon.id', 'istasyonlar_plan_ayari.istasyon_id'), sayili(istasyonlar.istasyonEtiketleri, sabit('/istasyonlar/is-merkezleri'))),
    b('ekip', yer('sayi', 'ekip.id'), sayili(istasyonlar.ekipEtiketleri, sabit('/istasyonlar/personel'))),
    b('operasyon tipi', yer('sayi', 'istasyonlar_operasyon_tipi.id'), sayili(istasyonlar.operasyonTipiEtiketleri, sabit('/istasyonlar/operasyon-tipleri'))),
    b('makine', yer('sayi', 'makine.id', 'istasyonlar_makine_durumu.makine_id'), sayili(istasyonlar.makineEtiketleri, sabit('/istasyonlar/makineler'))),
    b('firma kodu', yer('sayi', 'musteri_tedarikci_firma.id', 'musteri_tedarikci_firma_faaliyet_turu.firma_id', 'musteri_tedarikci_firma_kategorisi.firma_id',
      'musteri_tedarikci_firma_sektoru.firma_id'), sayili(firmalar.firmaEtiketleri, firma)),
    b('firma adresi', yer('sayi', 'musteri_tedarikci_adres.id'), sayili(firmalar.adresEtiketleri, firma)),
    b('stok konumu', yer('sayi', 'stok_konum.id'), sayili(stok.konumEtiketleri, (id) => `/stok/konumlar/${String(id)}`)),
    b('stok bakiyesi', yer('sayi', 'stok_bakiye.id'), malzemeli(stok.bakiyeEtiketleri, (no) => `/stok/malzemeler/${String(no)}`)),
    b('lot', yer('sayi', 'stok_parti_son_kullanma.parti_id'), malzemeli(stok.partiEtiketleri, (no) => `/stok/malzemeler/${String(no)}`)),
    b('atölye rafı', yer('sayi', 'atolye_raf.id'), sayili(atolye.rafEtiketleri)),
    b('form şablonu', yer('sayi', 'formlar_sablon.id'), sayili(formlar.formSablonuEtiketleri, (id) => `/formlar/${String(id)}`)),
    b('form kaydı', yer('sayi', 'formlar_kayit.id'), sayili(formlar.formKaydiEtiketleri, (id) => `/formlar/kayitlar/${String(id)}`)),
    b('form kategorisi', yer('sayi', 'formlar_kategori.id'), sayili(formlar.formKategorisiEtiketleri)),
    b('prosedür ve talimat', yer('sayi', 'belge_merkezi_yonetim_belgesi.id'), sayili(yonetimBelgesiEtiketleri, yonetimBelgesi)),
    b('prosedür ve talimat sürümü', yer('sayi', 'belge_merkezi_yonetim_surumu.id'), sayili(yonetimSurumuEtiketleri, yonetimBelgesi)),
    b('mevzuat ve standart', yer('sayi', 'belge_merkezi_dis_kaynak.id'), sayili(disKaynakEtiketleri, mevzuat)),
    b('mevzuat kontrolü', yer('sayi', 'belge_merkezi_dis_kaynak_kontrolu.id'), sayili(disKaynakKontroluEtiketleri, mevzuat)),
    b('vardiya', yer('sayi', 'vardiya.id', 'vardiya_gunu.vardiya_id', 'vardiya_matrisi.vardiya_id'), sayili(vardiya.vardiyaEtiketleri, sabit('/vardiya'))),
    b('vardiya molası', yer('sayi', 'vardiya_molasi.id'), sayili(vardiya.molaEtiketleri, sabit('/vardiya'))),
    b('planlı duruş', yer('sayi', 'vardiya_planli_durus.id'), sayili(vardiya.planliDurusEtiketleri, sabit('/vardiya'))),
    b('fazla mesai', yer('sayi', 'vardiya_fazla_mesai.id', 'vardiya_fazla_mesai_kisi.fazla_mesai_id'), sayili(vardiya.fazlaMesaiEtiketleri, sabit('/vardiya'))),
    b('ayar başlığı', yer('metin', 'ayar.anahtar'), ayarEtiketleri),
  ];
}
