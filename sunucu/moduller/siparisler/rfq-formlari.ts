import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { formSablonIcerigiSemasi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type {
  FormCevabi, FormSablonIcerigi, FormSablonKaydetVerisi, FormSablonlariCevabi, FormYazVerisi, RfqFormTuru, RfqFormlari, RfqFormu,
} from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import {
  RFQ_FORM_SABLONU_YOK, RFQ_YOK, rfqAgirlikliPuan, rfqDuzenlemeReddi, rfqFormCevapReddi, rfqFormSablonReddi, rfqGecisReddi,
} from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 3902: RFQ formları. Şablon türü başına tektir (Sistem Ayarları > Formlar, yalnız yönetici); RFQ'nun formu her kaydedişte yeni
// satırdır ve o günkü soruların kopyasını taşır. Form, RFQ'nun o aşamasındayken o aşamanın yetkilisi tarafından yazılır.

// Saklanan içerik uygulamanın yazdığıdır; okurken yine sözleşmeden geçer ki bozuk satır sessizce ekrana gitmesin.
const icerikOku = (ham: unknown): FormSablonIcerigi => formSablonIcerigiSemasi.parse(ham);

interface KayitIcerigi { icerik: FormSablonIcerigi; cevaplar: Record<string, FormCevabi> }
function kayitOku(ham: unknown): KayitIcerigi {
  const k = ham as { icerik?: unknown; cevaplar?: Record<string, FormCevabi> };
  return { icerik: icerikOku(k.icerik), cevaplar: k.cevaplar ?? {} };
}

export async function rfqFormSablonlari(db: Db): Promise<FormSablonlariCevabi> {
  const satirlar = await sorgular.rfqFormSablonlari(db);
  const kisiler = await kisiAdlari(db, satirlar.flatMap((s) => (s.guncelleyen_id === null ? [] : [s.guncelleyen_id])));
  return {
    sablonlar: satirlar.map((s) => ({
      tur: s.tur, icerik: icerikOku(s.icerik), guncelleyen: s.guncelleyen_id === null ? null : kisiler.get(s.guncelleyen_id) ?? null, guncelleme: s.guncelleme, surum: s.surum,
    })),
  };
}

export async function rfqFormSablonuKaydet(db: Db, k: Kullanici, tur: RfqFormTuru, g: FormSablonKaydetVerisi): Promise<FormSablonlariCevabi> {
  const ret = rfqFormSablonReddi(tur, g.icerik);
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  await surumluGuncelle({
    guncelle: () => sorgular.rfqFormSablonuGuncelle(db, tur, g.icerik, g.surum, k.id),
    varMi: () => sorgular.rfqFormSablonuVarMi(db, tur),
    bulunamadiIletisi: RFQ_FORM_SABLONU_YOK,
  });
  return rfqFormSablonlari(db);
}

// Formun yazıldığı aşama: RFQ gereksinimleri taslakta, kontrol listesi değerlendirmede, kriter puanları karar beklerken.
const ASAMA: Record<RfqFormTuru, RfqDurumu> = { rfq: 'taslak', 'on-teknik': 'degerlendirmede', 'go-no-go': 'karar-bekliyor' };
function asamaReddi(tur: RfqFormTuru, durum: RfqDurumu): string | null {
  if (tur === 'rfq') return rfqDuzenlemeReddi(durum);
  return rfqGecisReddi(tur === 'on-teknik' ? 'degerlendir' : 'karar', durum);
}

// Kayıt güncel şablonun sorularıyla yazılır; şablonda olmayan cevap reddedilir. Boş cevaplar da saklanır: form parça parça dolar.
export async function rfqFormYaz(db: Db, k: Kullanici, rfqId: number, tur: RfqFormTuru, g: FormYazVerisi): Promise<void> {
  const mevcut = await sorgular.rfqKilitle(db, rfqId);
  if (mevcut === null) throw bulunamadi(RFQ_YOK);
  const ret = asamaReddi(tur, mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  const sablon = await sorgular.rfqFormSablonu(db, tur);
  if (sablon === null) throw bulunamadi(RFQ_FORM_SABLONU_YOK);
  const icerik = icerikOku(sablon.icerik);
  const cevapRet = rfqFormCevapReddi(icerik, g.cevaplar);
  if (cevapRet !== null) throw dogrulama(cevapRet.ileti, cevapRet.alan);
  await surumluGuncelle({
    guncelle: () => sorgular.rfqSurumuDurumdaArtir(db, rfqId, ASAMA[tur], g.surum, k.id),
    varMi: () => sorgular.rfqVarMi(db, rfqId),
    bulunamadiIletisi: RFQ_YOK,
  });
  await sorgular.rfqFormKaydiEkle(db, { rfqId, tur, sablonSurum: sablon.surum, icerik: { icerik, cevaplar: g.cevaplar }, kisiId: k.id });
}

// RFQ ayrıntısındaki formlar; kontrol listesi eksiklerine ve GO/NO-GO önerisine de bu okunur.
export async function rfqFormlari(db: Db, rfqId: number): Promise<RfqFormlari> {
  const satirlar = await sorgular.rfqSonFormKayitlari(db, rfqId);
  const kisiler = await kisiAdlari(db, satirlar.map((s) => s.yazan_id));
  const bul = (tur: RfqFormTuru): RfqFormu | null => {
    const s = satirlar.find((x) => x.tur === tur);
    if (s === undefined) return null;
    const { icerik, cevaplar } = kayitOku(s.icerik);
    const p = tur === 'go-no-go' ? rfqAgirlikliPuan(icerik, cevaplar) : { puan: null, oneri: null };
    return { kayitId: s.id, sablonSurum: s.sablon_surum, icerik, cevaplar, yazan: kisiler.get(s.yazan_id) ?? null, zaman: s.zaman, puan: p.puan, oneri: p.oneri };
  };
  return { rfq: bul('rfq'), onTeknik: bul('on-teknik'), goNoGo: bul('go-no-go') };
}
