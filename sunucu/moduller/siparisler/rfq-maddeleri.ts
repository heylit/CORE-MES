import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { formSablonIcerigiSemasi, rfqMaddeYazGovdesi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { FormCevabi, FormSablonIcerigi, RfqFormTuru, RfqMaddesi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import {
  RFQ_BASLIK_ADLARI, RFQ_BASLIK_SECENEKLERI, RFQ_DUZENLEME_DURUMLARI, RFQ_FORM_SABLONU_YOK, RFQ_KALEM_SECENEKLERI, RFQ_KALEMI_YOK,
  RFQ_MADDE_TANINMADI, RFQ_MADDESI_YOK, RFQ_YOK, rfqDuzenlemeReddi, rfqFormCevapReddi, rfqMaddeAlani, rfqMaddeDegerReddi, rfqMaddeIslemi,
  rfqMaddeYeri, rfqSoruBul, rfqSoruSecenekleri,
} from './kurallar.ts';
import type { RfqMaddeYeri } from './kurallar.ts';
import { rfqOkuyabilir } from './rfq-servis.ts';
import * as sorgular from './sorgular.ts';
import type { RfqDegerlendirmeAlanlari, RfqDegerlendirmeSatiri } from './sorgular.ts';

// 4064 (4057 a): toplantı gündemi RFQ'nun maddelerinden kurulur ve madde toplantıda yazılır. Okuma kilitsizdir (toplantı ayrıntısı
// salt okunur işlemde çağırır); yazma RFQ satırını FOR UPDATE kilitler, beklenen sürümle yazar ve sürümü bir artırır. Yazma işlemi
// maddeye göre değişir (GO / NO-GO puanı rfq-karar ister); toplantı ucunun yetkisi sabit olduğu için yazma bunu kendisi de denetler.

const icerikOku = (ham: unknown): FormSablonIcerigi => formSablonIcerigiSemasi.parse(ham);
const sonCevaplar = (ham: unknown): Record<string, FormCevabi> => (ham as { cevaplar?: Record<string, FormCevabi> }).cevaplar ?? {};

export function rfqMaddeYetkisi(anahtar: string): Islem | null {
  const y = rfqMaddeYeri(anahtar);
  return y === null ? null : rfqMaddeIslemi(y);
}

const FORM_ADLARI: Readonly<Record<RfqFormTuru, string>> = { rfq: 'RFQ gereksinimleri', 'on-teknik': 'Ön teknik kontrol listesi', 'go-no-go': 'GO/NO-GO kriterleri' };

const BASLIK_SUTUNLARI = {
  geometri: ['geometri', 'geometri_notu'], tezgah: ['tezgah', 'tezgah_notu'], malzeme: ['malzeme', 'malzeme_notu'],
  fason: ['fason', 'fason_notu'], kalite: ['kalite', 'kalite_notu'], takim: ['takim', 'takim_notu'],
} as const;

const BOS_DEGERLENDIRME: RfqDegerlendirmeAlanlari = {
  geometri: null, geometri_notu: null, tezgah: null, tezgah_notu: null, malzeme: null, malzeme_notu: null, fason: null, fason_notu: null,
  kalite: null, kalite_notu: null, takim: null, takim_notu: null, cevrim_dk: null, hazirlik_dk: null, oneri: null, acik_sorular: null,
};
const degerlendirmeAlanlari = (d: RfqDegerlendirmeSatiri | null): RfqDegerlendirmeAlanlari => {
  if (d === null) return { ...BOS_DEGERLENDIRME };
  const { yazan_id: _y, guncelleme: _g, ...alanlar } = d;
  return alanlar;
};

// Girdi sırasıyla döner; RFQ okuyamayana, RFQ yoksa ya da madde tanınmıyor veya yoksa o sıra null.
export async function rfqMaddeleri(db: Db, k: Kullanici, rfqId: number, anahtarlar: readonly string[]): Promise<(RfqMaddesi | null)[]> {
  if (!rfqOkuyabilir(k)) return anahtarlar.map(() => null);
  const rfq = await sorgular.rfqGetir(db, rfqId);
  if (rfq === null) return anahtarlar.map(() => null);
  const yerler = anahtarlar.map((a) => rfqMaddeYeri(a));
  const formlar = [...new Set(yerler.flatMap((y) => (y?.tur === 'form' ? [y.form] : [])))];
  const sablonlar = new Map<RfqFormTuru, FormSablonIcerigi>();
  for (const f of formlar) {
    const s = await sorgular.rfqFormSablonu(db, f);
    if (s !== null) sablonlar.set(f, icerikOku(s.icerik));
  }
  const kayitlar = formlar.length === 0 ? [] : await sorgular.rfqSonFormKayitlari(db, rfqId);
  const d = yerler.some((y) => y?.tur === 'baslik') ? await sorgular.rfqDegerlendirmesi(db, rfqId) : null;
  const kalemler = yerler.some((y) => y?.tur === 'kalem') ? await sorgular.rfqKalemleri(db, rfqId) : [];

  const ortak = (anahtar: string, y: RfqMaddeYeri) => {
    const islem = rfqMaddeIslemi(y);
    return { anahtar, islem, yazilir: islemVarMi(k, islem) && rfqDuzenlemeReddi(rfq.durum, rfqMaddeAlani(y)) === null, surum: rfq.surum };
  };
  return yerler.map((y, i): RfqMaddesi | null => {
    const anahtar = anahtarlar[i] ?? '';
    if (y === null) return null;
    if (y.tur === 'form') {
      const sablon = sablonlar.get(y.form);
      const bulunan = sablon === undefined ? null : rfqSoruBul(sablon, y.soru);
      if (bulunan === null) return null;
      const kayit = kayitlar.find((x) => x.tur === y.form);
      const c = kayit === undefined ? undefined : sonCevaplar(kayit.icerik)[y.soru];
      return {
        ...ortak(anahtar, y), etiket: bulunan.soru.metin, bolum: `${FORM_ADLARI[y.form]} · ${bolumAdi(y.form, bulunan.bolum)}`, tip: bulunan.soru.tip,
        secenekler: rfqSoruSecenekleri(bulunan.soru), deger: c?.deger ?? null, not: c?.not ?? null,
      };
    }
    if (y.tur === 'baslik') {
      const [durum, not] = BASLIK_SUTUNLARI[y.baslik];
      return {
        ...ortak(anahtar, y), etiket: RFQ_BASLIK_ADLARI[y.baslik], bolum: 'Ön teknik değerlendirme', tip: 'baslik',
        secenekler: [...RFQ_BASLIK_SECENEKLERI], deger: d?.[durum] ?? null, not: d?.[not] ?? null,
      };
    }
    const kalem = kalemler.find((x) => x.id === y.kalemId);
    if (kalem === undefined) return null;
    return {
      ...ortak(anahtar, y), etiket: `Kalem ${kalem.sira}: ${kalem.tanim}`, bolum: 'Kalem yapılabilirliği', tip: 'kalem',
      secenekler: [...RFQ_KALEM_SECENEKLERI], deger: kalem.yapilabilirlik, not: kalem.degerlendirme_notu,
    };
  });
}

// Bölüm adları ekrandakiyle aynıdır (rfq-gorunum.ts RFQ_FORM_BOLUMLERI).
const BOLUM_ADLARI: Readonly<Record<RfqFormTuru, Readonly<Record<string, string>>>> = {
  rfq: { ticari: 'Ticari şartlar', teknik: 'Teknik gereksinimler', kalite: 'Kalite ve belgeler', lojistik: 'Paketleme ve teslim' },
  'on-teknik': RFQ_BASLIK_ADLARI,
  'go-no-go': { stratejik: 'Stratejik uyum', teknik: 'Teknik', ticari: 'Ticari', risk: 'Risk' },
};
const bolumAdi = (form: RfqFormTuru, bolum: string): string => BOLUM_ADLARI[form][bolum] ?? bolum;

// Tek maddeyi yazar ve RFQ'nun yeni sürümünü döner. Form sorusunda öteki cevaplar son kayıttan aynen taşınır (yalnız bu cevap
// denetlenir: şablonu sonradan değişmiş eski cevap yazımı durdurmaz). Bilinmeyen anahtar 400, RFQ, soru ya da kalem yoksa 404,
// kişinin maddeyi yazma işlemi yoksa 403, aşama izin vermiyorsa 422, sürüm eskiyse 409.
export async function rfqMaddeYaz(
  db: Db, k: Kullanici, rfqId: number, anahtar: string, girdi: { deger: string | null; not: string | null; surum: number },
): Promise<number> {
  const y = rfqMaddeYeri(anahtar);
  if (y === null) throw dogrulama(RFQ_MADDE_TANINMADI, 'anahtar');
  if (!islemVarMi(k, rfqMaddeIslemi(y))) throw yetkiYok();
  const ayrik = rfqMaddeYazGovdesi.safeParse(girdi);
  if (!ayrik.success) {
    const ilk = ayrik.error.issues[0];
    throw dogrulama(ilk?.message ?? 'Değer kabul edilmedi.', ilk?.path.join('.') || 'deger');
  }
  const g = ayrik.data;
  const mevcut = await sorgular.rfqKilitle(db, rfqId);
  if (mevcut === null) throw bulunamadi(RFQ_YOK);
  const alan = rfqMaddeAlani(y);
  const ret = rfqDuzenlemeReddi(mevcut.durum, alan);
  if (ret !== null) throw gecersiz(ret);
  const degerRet = rfqMaddeDegerReddi(y, g.deger);
  if (degerRet !== null) throw dogrulama(degerRet, 'deger');

  const surumuArtir = () => surumluGuncelle({
    guncelle: () => sorgular.rfqSurumuDurumdaArtir(db, rfqId, RFQ_DUZENLEME_DURUMLARI[alan], g.surum, k.id),
    varMi: () => sorgular.rfqVarMi(db, rfqId),
    bulunamadiIletisi: RFQ_YOK,
  });

  if (y.tur === 'form') {
    const sablon = await sorgular.rfqFormSablonu(db, y.form);
    if (sablon === null) throw bulunamadi(RFQ_FORM_SABLONU_YOK);
    const icerik = icerikOku(sablon.icerik);
    if (rfqSoruBul(icerik, y.soru) === null) throw bulunamadi(RFQ_MADDESI_YOK);
    const yeni = { deger: g.deger, not: g.not };
    const cevapRet = rfqFormCevapReddi(icerik, { [y.soru]: yeni });
    if (cevapRet !== null) throw dogrulama(cevapRet.ileti, 'deger');
    const kayit = (await sorgular.rfqSonFormKayitlari(db, rfqId)).find((x) => x.tur === y.form);
    const eski = kayit === undefined ? {} : sonCevaplar(kayit.icerik);
    const tasinan = Object.fromEntries(Object.entries(eski).filter(([a]) => rfqSoruBul(icerik, a) !== null));
    await surumuArtir();
    await sorgular.rfqFormKaydiEkle(db, { rfqId, tur: y.form, sablonSurum: sablon.surum, icerik: { icerik, cevaplar: { ...tasinan, [y.soru]: yeni } }, kisiId: k.id });
  } else if (y.tur === 'baslik') {
    const alanlar = degerlendirmeAlanlari(await sorgular.rfqDegerlendirmesi(db, rfqId));
    const [durum, not] = BASLIK_SUTUNLARI[y.baslik];
    await surumuArtir();
    await sorgular.rfqDegerlendirmeYaz(db, rfqId, { ...alanlar, [durum]: g.deger, [not]: g.not }, k.id);
  } else {
    if (!(await sorgular.rfqKalemleri(db, rfqId)).some((x) => x.id === y.kalemId)) throw bulunamadi(RFQ_KALEMI_YOK);
    await surumuArtir();
    await sorgular.rfqKalemDegerlendirmeYaz(db, rfqId, [{ id: y.kalemId, yapilabilirlik: g.deger, not: g.not }]);
  }
  return g.surum + 1;
}
