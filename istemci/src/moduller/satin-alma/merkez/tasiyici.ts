/**
 * TMI taşıyıcısı: Satın Alma Merkezi'nin ekranları değişmeden TMI CORE'a bağlanır (kullanıcı kararı, sürüm 6).
 * Açılış `GET /satin-alma-acilis`; yazma kayıt türüne göre TMI komutu. Ekranın İngilizce veri biçimi ile TMI'nin Türkçe
 * sözleşmesi arasındaki eşleme yalnız burada. Kural sunucuda denetlenir; burası yalnız taşır.
 */
import type {
  AcilisCevabi, Ayarlar, KatalogKaydetYazimi, KatalogKaydi, SatinAlmaUclari, SiparisCikisi, Talep, TalepGovdesi, Tedarikci,
} from '#paylasilan/sozlesme/satin-alma.ts';
import type { FirmaCevabi, FirmaEkleGovdesi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { SiparisIrsaliyeleriCevabi, SonPartilerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import { ApiHatasi, api } from '../../../ortak/veri/api.ts';
import { karsilikYaz } from '../talep/ortak.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi, type Deneme } from '../../../ortak/veri/istek-kimligi.ts';
import { ucCagrisi } from '../../../ortak/veri/uc-cagrisi.ts';
import { ayrintiyiBirlestir, kartSatirlariniHazirla } from './kart-satirlari.ts';
import { FIRMA_KARTLARI, S, applyLocal, notify, scheduleRender, type Backend, type Coll, type Entity, type Transport } from './store.ts';
import type {
  AppUser, ApprovalLimit, Approval, Award, AwardOrder, Currency, ExcessLine, Material, Priority, LineTerms, PurchaseRequest, Quality, Quote, RequestStatus, Settings, SimScenario,
  Supplier, SupplierStatus,
} from './tipler.ts';

import { ONAYLI } from './onayli.ts';
import { ONAY_BUTCESI } from './onay-butcesi.ts';

const uc = ucCagrisi<SatinAlmaUclari>();
// Cevap bu sürede gelmezse istek kesilir (TMI kalıbı; modülün sabiti).
export const ISTEK_ZAMAN_ASIMI_MS = 15_000;
const sure = { zamanAsimiMs: ISTEK_ZAMAN_ASIMI_MS };
// Sunucuda tekrar korumalı uca (talep açma, katalog kaydı) tek kimlikle gider; cevabı yitirilen gönderim aynı
// kimlikle yeniden denenir, komut en çok bir kez uygulanır.
export const korumali = <T>(gonder: (deneme: Deneme) => Promise<T>, istekKimligi?: string): Promise<T> =>
  tekrarKorumaliGonder(gonder, { zamanAsimiMs: ISTEK_ZAMAN_ASIMI_MS, ...(istekKimligi ? { istekKimligi } : {}) });

/* ---------------- değer eşlemesi ---------------- */
const DURUM: Record<RequestStatus, Talep['durum']> = {
  reqApproval: 'talep_onayda', draft: 'taslak', rfq: 'teklif_isteniyor', eval: 'degerlendirme', approval: 'onayda', ordered: 'siparis_verildi', received: 'teslim_alindi', cancelled: 'iptal',
};
const ONCELIK: Record<Priority, Talep['oncelik']> = { low: 'dusuk', normal: 'normal', urgent: 'acil' };
// 236 a: tedarikçinin onay durumu Kalite Merkezi'nindir; ekranın durumu ondan türer ve yazılmaz. "Aday" ve "Askıda" tedarikçiye sipariş
// verilmez (ekranda askıda işareti); kaydı olmayan tedarikçi engellenmez.
const KALITE_EKRAN_DURUMU: Record<NonNullable<Tedarikci['kaliteDurumu']>, SupplierStatus> = { 'Onaylı': 'approved', 'Şartlı onaylı': 'trial', 'Aday': 'suspended', 'Askıda': 'suspended' };
const ters = <A extends string, B extends string>(r: Record<A, B>) => Object.fromEntries(Object.entries(r).map(([a, b]) => [b, a])) as Record<B, A>;
const DURUM_T = ters(DURUM);
const ONCELIK_T = ters(ONCELIK);
const KALITE_T: Record<'sorunsuz' | 'kismi_sorun' | 'red_iade', Quality> = { sorunsuz: 'ok', kismi_sorun: 'partial', red_iade: 'rejected' };

// Ekran sayıyla çalışır; sunucuya ondalık metin gider (bilimsel gösterim yok, sondaki sıfırlar atılır).
const ond = (n: number, basamak = 4): string => {
  const m = n.toFixed(basamak);
  return m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
};
const ondN = (n: number | null | undefined, basamak = 4): string | null => (n === null || n === undefined || Number.isNaN(n) ? null : ond(n, basamak));
const sayi = (d: string | null | undefined): number | null => (d === null || d === undefined ? null : Number(d));
type FiyatSatiri = TalepGovdesi['teklifler'][number]['fiyatlar'][number];
const kosulluMu = (f: Pick<FiyatSatiri, 'iskontoYuzdesi' | 'terminGun' | 'vadeGun' | 'teslimSekli'>): boolean =>
  [f.iskontoYuzdesi, f.terminGun, f.vadeGun, f.teslimSekli].some((x) => x !== null && x !== undefined);
// Yalnız ekranın tuttuğu alan gider: gönderilmeyen saklananı korur, boş (null) kalemi teklifin geneline döndürür.
const kosulGovdesi = (k: LineTerms | undefined): Pick<FiyatSatiri, 'iskontoYuzdesi' | 'terminGun' | 'vadeGun' | 'teslimSekli'> => ({
  ...(k?.disc !== undefined ? { iskontoYuzdesi: ondN(k.disc, 3) } : {}), ...(k?.lead !== undefined ? { terminGun: k.lead } : {}),
  ...(k?.pay !== undefined ? { vadeGun: k.pay } : {}), ...(k?.term !== undefined ? { teslimSekli: k.term } : {}),
});
const tarihN = (d: string | undefined | null): string | null => (d ? d : null);
const ms = (iso: string): number => (iso ? Date.parse(iso) : Date.now());

/* ---------------- sunucudan ekrana ---------------- */
// Ekranın göremediği sunucu bilgileri: kayıt yazılırken geri konur.
const talepSunucu = new Map<string, { talepEden: number; kararVeren: number | null; surum: number }>();
const sunucudaki = { suppliers: new Set<string>(), materials: new Set<string>() };

function kullaniciEkle(id: number | null, ad: string | null): string {
  if (id === null) return '';
  const k = String(id);
  if (!S.users[k] && ad !== null) S.users[k] = { id: k, email: '', name: ad };
  return k;
}

export function talepEkrana(t: Talep): PurchaseRequest {
  talepSunucu.set(t.id, { talepEden: t.talepEdenKisiId ?? 0, kararVeren: t.karar?.kararVerenKisiId ?? null, surum: t.surum });
  kullaniciEkle(t.talepEdenKisiId, t.talepEdenAdi);
  const k = t.karar;
  const siparisi = (qid: string | null) => k?.siparisler.find((x) => x.teklifId === qid);
  // Teslim bilgisi stoktaki mal kabulden (SAT-38): bütün satırlar tam kabul edilince ya da kalanı kapatılınca son kabul tarihi; kalite GKK'dan.
  const teslimTarihi = (x: SiparisCikisi): string => (x.teslimDurumu === 'tamam' || x.kapanis === 'kalani' ? x.satirlar.map((r) => r.sonTeslimTarihi ?? '').sort().at(-1) ?? '' : '');
  const tekSiparis = k?.mod === 'tek' ? siparisi(k.teklifId) : undefined;
  const fazlasi = (x: SiparisCikisi): ExcessLine[] => x.satirlar.flatMap((r) => (r.fazla == null ? [] : [{ satirId: r.id, item: t.kalemler.find((i) => i.id === r.kalemId)?.ad ?? '', ozet: r.fazla }]));
  const award: Award | null = k === null ? null : {
    mode: k.mod === 'tek' ? 'single' : 'split',
    quoteId: k.teklifId,
    splits: Object.fromEntries(k.bolunme.map((b) => [b.kalemId, b.teklifId])),
    reason: k.gerekce,
    by: k.kararVerenAdi ?? '',
    kararVerenId: k.kararVerenKisiId === null ? null : String(k.kararVerenKisiId),
    decidedAt: k.kararTarihi,
    approvals: t.onaylar.map((o): Approval => ({
      id: o.id, at: ms(o.zaman), by: kullaniciEkle(o.kisiId, o.kisiAdi), name: o.kisiAdi ?? '', decision: o.sonuc === 'onay' ? 'approved' : 'rejected', note: o.notlar, vekaleten: o.vekaletenAdi ?? null,
      ...(o.oneri ? { oneri: { atama: Object.fromEntries(o.oneri.atama.map((x) => [x.kalemId, x.teklifId])), gerekce: o.oneri.gerekce,
        ...(o.oneri.kosullar ? { kosullar: Object.fromEntries(o.oneri.kosullar.map((x) => [x.kalemId, { birim: Number(x.birimFiyat), para: x.paraBirimi, masraf: Number(x.masraf), vade: x.vadeGun, avans: Number(x.avansYuzdesi) }])) } : {}) } } : {}),
    })),
    lessons: k.ogrenilenler,
    ...(k.oneriler?.length ? { suggested: Object.fromEntries(k.oneriler.map((o) => [o.kalemId, o.teklifId])) } : {}),
    fx: Object.fromEntries(k.sabitKurlar.map((s) => [s.paraBirimi, Number(s.kur)])),
    kurKilidi: k.kurKilidi ?? null,
    sabitFaiz: Object.fromEntries(k.sabitKurlar.map((s) => [s.paraBirimi, s.aylikFaizYuzdesi == null ? null : Number(s.aylikFaizYuzdesi)])),
    ...(tekSiparis ? {
      orderNo: tekSiparis.no ?? '', poNo: tekSiparis.siparisNo, orderDate: tekSiparis.siparisTarihi ?? '', expectedDate: tekSiparis.beklenenTeslim ?? '', vadeBaslangici: tekSiparis.vadeBaslangici,
      teslimYeri: tekSiparis.teslimYeri ?? '', tedarikciAdresi: tekSiparis.tedarikciAdresi ?? '', tedarikciNotu: tekSiparis.tedarikciNotu ?? '', icNot: tekSiparis.icNot ?? '',
      deliveredDate: teslimTarihi(tekSiparis), kapanis: tekSiparis.kapanis ?? null, excess: fazlasi(tekSiparis), ...(tekSiparis.kalite ? { quality: KALITE_T[tekSiparis.kalite] } : {}), gkkBekleyen: tekSiparis.gkkBekleyen ?? 0,
      logo: tekSiparis.logo,
      ...(tekSiparis.id === undefined ? {} : { siparisId: tekSiparis.id }), ...(tekSiparis.grup ? { grup: tekSiparis.grup } : {}),
      ...(tekSiparis.degerlendirme ? { degerlendirme: tekSiparis.degerlendirme } : {}),
      ...(tekSiparis.onaysizTedarikci ? { onaysizTedarikci: tekSiparis.onaysizTedarikci } : {}),
    } : {}),
    lines: k.siparisler.flatMap((x) => x.satirlar.map((r) => ({
      id: r.id, itemId: r.kalemId, quoteId: x.teklifId, qty: Number(r.miktar), unit: r.birim, received: r.teslimAlinan === null ? null : Number(r.teslimAlinan),
      iade: r.iadeEdilen == null ? null : Number(r.iadeEdilen), iadeBekleme: r.iadeBekleme ?? null,
      parcaRevizyonu: r.parcaRevizyonu ?? null, expectedDate: r.beklenenTeslim ?? null, note: r.notlar ?? '', ...(r.ikame ? { ikame: r.ikame } : {}),
      ...((o) => (o ? { malzeme: { kalite: o.kalite, durum: o.durum, islem: o.islem, olcu: o.olcu, aciklama: o.aciklama, ayrinti: o.ayrinti, kayitsiz: o.kayitsiz, ...(o.kod === undefined ? {} : { kod: o.kod, ad: o.ad ?? null }) } } : {}))(
        t.siparisOzellikleri?.find((y) => y.kalemId === r.kalemId && y.teklifId === x.teklifId)),
    }))),
    ...(k.mod === 'bolunmus' ? {
      orders: Object.fromEntries(k.siparisler.map((s): [string, AwardOrder] => [s.teklifId, {
        orderNo: s.no ?? '', poNo: s.siparisNo, orderDate: s.siparisTarihi ?? '', expectedDate: s.beklenenTeslim ?? '', vadeBaslangici: s.vadeBaslangici, deliveredDate: teslimTarihi(s), kapanis: s.kapanis ?? null,
        quality: s.kalite ? KALITE_T[s.kalite] : '', gkkBekleyen: s.gkkBekleyen ?? 0, excess: fazlasi(s), logo: s.logo,
        ...(s.id === undefined ? {} : { siparisId: s.id }), ...(s.grup ? { grup: s.grup } : {}), ...(s.degerlendirme ? { degerlendirme: s.degerlendirme } : {}),
        ...(s.onaysizTedarikci ? { onaysizTedarikci: s.onaysizTedarikci } : {}),
        teslimYeri: s.teslimYeri ?? '', tedarikciAdresi: s.tedarikciAdresi ?? '', tedarikciNotu: s.tedarikciNotu ?? '', icNot: s.icNot ?? '',
      }])),
    } : {}),
  };
  return {
    id: t.id, no: t.no, ...(t.cizimSayisi ? { cizimSayisi: t.cizimSayisi } : {}), ...(t.rfqNo ? { rfqNo: t.rfqNo } : {}), title: t.baslik, department: t.birim ?? '', requester: t.talepEdenAdi ?? '', priority: ONCELIK_T[t.oncelik],
    needDate: t.ihtiyacTarihi ?? '', notes: t.notlar, status: DURUM_T[t.durum], ...(t.statu ? { statu: t.statu } : {}), ...(t.siparisOnaylari?.length ? { siparisOnaylari: t.siparisOnaylari } : {}),
    ...(t.talepOnaylari?.length ? { talepOnaylari: t.talepOnaylari } : {}), acanKisiId: t.acanKisiId, ...(t.iptalNedeni ? { cancelReason: t.iptalNedeni } : {}), teslimYontemi: t.teslimYontemi,
    uretimEmriId: t.uretimEmriId, uretimEmriNo: t.uretimEmriNo,
    // 3279-2 a: teklifte projenin müşterisinin onayı (emirli talepte proje emirdedir; burada gelmez).
    projeId: t.proje?.id ?? null, proje: t.proje ?? null, ...(t.sebep ? { sebep: t.sebep } : {}), ...(t.logodanAlindi ? { logodanAlindi: true } : {}),
    ...(t.guncellemeGrubu ? { guncellemeGrubu: t.guncellemeGrubu.map((x) => ({ id: x.id, no: x.no, status: DURUM_T[x.durum], kok: x.kok, ...(x.kapanis ? { kapanis: x.kapanis } : {}) })) } : {}),
    ...(t.ayrilma ? { ayrilma: t.ayrilma } : {}),
    ...(t.birlesme ? { birlesme: { id: t.birlesme.talepId, no: t.birlesme.no, status: DURUM_T[t.birlesme.durum] } } : {}),
    ...(t.kaynaklar?.length ? { kaynaklar: t.kaynaklar.map((x) => ({ id: x.talepId, no: x.no, kalemIdleri: x.kalemIdleri })) } : {}),
    ...(t.iptalEdilenSiparisler?.length ? { iptalEdilenSiparisler: t.iptalEdilenSiparisler } : {}),
    ...(t.siparisIptalUyarisi ? { siparisIptalUyarisi: t.siparisIptalUyarisi } : {}),
    ...(t.kalemEmirleri?.length ? { kalemEmirleri: t.kalemEmirleri } : {}),
    ...(t.iptalEmirler?.length ? { iptalEmirler: t.iptalEmirler, emirliKalemler: t.emirliKalemler ?? [] } : {}),
    weights: t.agirliklar === null ? null : { cost: t.agirliklar.maliyet, lead: t.agirliklar.termin, supplier: t.agirliklar.tedarikci, warranty: t.agirliklar.garanti },
    items: t.kalemler.map((i) => {
      const bag = t.kalemBaglari?.find((b) => b.kalemId === i.id);
      return {
        id: i.id, materialId: i.katalogId, name: i.ad, spec: i.ozellik, qty: sayi(i.miktar), unit: i.birim, category: i.kategori,
        ...(bag?.uygulanan ? { parca: bag.uygulanan } : {}),
        ...((k) => (k ? { karsilik: karsilikYaz(k) } : {}))(t.kalemKarsiliklari?.find((x) => x.kalemId === i.id)),
        ...((o) => (o ? { malzeme: { kalite: o.kalite, durum: o.durum, islem: o.islem, olcu: o.olcu, aciklama: o.aciklama, ayrinti: ayrintiyiBirlestir(o.ayrinti, o.kart), ...(o.kart ? { kart: o.kart } : {}), ...(o.ic?.length ? { ic: o.ic } : {}), ...(o.kod ? { kod: o.kod } : {}) } } : {}))(t.kalemOzellikleri?.find((x) => x.kalemId === i.id)),
        ...((a) => (a && a.kartlar.length > 0 ? { alternatifler: a.kartlar } : {}))(t.kalemAlternatifleri?.find((x) => x.kalemId === i.id)),
        ...((k) => (k ? { istenenTermin: k.ihtiyacTarihi.slice(0, 10) } : {}))(t.kalemTerminleri?.find((x) => x.kalemId === i.id)),
        ...((f) => (f ? { ...(f.istenenTeslim ? { formTeslim: f.istenenTeslim } : {}), ...(f.aciklama ? { formAciklama: f.aciklama } : {}) } : {}))(t.kalemFormBilgileri?.find((x) => x.kalemId === i.id)),
        ...(bag?.fason ? { fason: { emirNo: bag.fason.emirNo, opNo: bag.fason.opNo, adim: bag.fason.adim, firmaAdi: bag.fason.firmaAdi, ...(bag.fason.parcaHali ? { parcaHali: bag.fason.parcaHali } : {}) }, ...(bag.fason.sartnameler ? { sartnameler: bag.fason.sartnameler } : {}) } : {}),
        // Bağ satırı her bağ türünde gelir (satış siparişi ve die yalnız kimlikle); kalem bölünürse bağ yeni satıra geçmez.
        ...(bag ? { sabit: 'bag' as const } : t.kaynaklar?.some((x) => x.kalemIdleri.includes(i.id)) ? { sabit: 'kaynak' as const } : {}),
      };
    }),
    rfqs: t.teklifIstekleri.map((r) => ({ supplierId: String(r.firmaId), sentAt: r.gonderim, dueDate: r.sonTarih ?? '', items: r.kalemIdleri ?? null, ...(r.yenidenGonderilecek ? { yenidenGonderilecek: true } : {}) })),
    quotes: t.teklifler.map((q): Quote => ({
      id: q.id, supplierId: q.firmaId === null ? '' : String(q.firmaId), supplierName: q.tedarikciAdi, date: q.teklifTarihi, validUntil: q.gecerlilik ?? '',
      currency: q.paraBirimi, fxRate: sayi(q.kur), prices: Object.fromEntries(q.fiyatlar.map((f) => [f.kalemId, Number(f.birimFiyat)])),
      ...(q.fiyatlar.some((f) => f.enAzMiktar) ? { minQty: Object.fromEntries(q.fiyatlar.filter((f) => f.enAzMiktar).map((f) => [f.kalemId, Number(f.enAzMiktar)])) } : {}),
      ...(q.fiyatlar.some(kosulluMu) ? { lineTerms: Object.fromEntries(q.fiyatlar.filter(kosulluMu).map((f) => [f.kalemId,
        { disc: sayi(f.iskontoYuzdesi ?? null), lead: f.terminGun ?? null, pay: f.vadeGun ?? null, term: f.teslimSekli ?? null }])) } : {}),
      ...(q.fiyatlar.some((f) => f.alternatif) ? { alternatives: Object.fromEntries(q.fiyatlar.filter((f) => f.alternatif).map((f) => [f.kalemId, f.alternatif!])) } : {}),
      ...(q.fiyatlar.some((f) => f.talepDegisimi) ? { talepDegisimi: Object.fromEntries(q.fiyatlar.flatMap((f) => (f.talepDegisimi ? [[f.kalemId, f.talepDegisimi]] : []))) } : {}),
      ...(q.fiyatlar.some((f) => f.alternatifSonucu) ? { altResults: Object.fromEntries(q.fiyatlar.filter((f) => f.alternatifSonucu).map((f) => [f.kalemId, f.alternatifSonucu!])) } : {}),
      ...(q.fiyatlar.some((f) => f.basamaklar?.length) ? { tiers: Object.fromEntries(q.fiyatlar.filter((f) => f.basamaklar?.length).map((f) => [f.kalemId, f.basamaklar!.map((b) => ({ min: Number(b.esik), price: Number(b.birimFiyat) }))])) } : {}),
      discountPct: Number(q.iskontoYuzdesi), shipping: Number(q.nakliye), otherCost: Number(q.digerMasraf), thirdPartyCost: sayi(q.baskaMasraf ?? null), deliveryTerm: q.teslimSekli,
      deliveryIncluded: q.nakliyeDahil, leadDays: q.terminGun, payDays: q.vadeGun, advancePct: Number(q.avansYuzdesi), ...(q.odemeYontemi !== undefined ? { payMethod: q.odemeYontemi } : {}), warrantyMonths: q.garantiAy,
      compliant: q.teknikUygun, note: q.notlar, ...(q.ilkToplam !== null ? { firstTotal: Number(q.ilkToplam) } : {}), revisions: q.revizyon,
      ...(q.kaynak === 'siparis' ? { source: 'siparis' as const } : {}),
    })),
    ...(k ? { siparisGecmisi: Object.fromEntries(k.siparisler.map((s) => [s.teklifId, { no: s.degisiklikNo ?? 0, kdvOrani: s.kdvOrani ?? null, genelKdvOrani: s.genelKdvOrani ?? null, degisiklikler: s.degisiklikler ?? null }])) } : {}),
    siparisOnerisi: t.siparisOnerisi == null ? null : {
      tur: t.siparisOnerisi.tur, degisiklik: t.siparisOnerisi.degisiklik ?? null, butceAsimi: t.siparisOnerisi.butceAsimi ?? null,
      onayliTutar: sayi(t.siparisOnerisi.onayliTutar), yeniTutar: sayi(t.siparisOnerisi.yeniTutar), yeniFirmalar: t.siparisOnerisi.yeniFirmalar,
      gerekce: t.siparisOnerisi.gerekce, onerenId: kullaniciEkle(t.siparisOnerisi.onerenKisiId, t.siparisOnerisi.onerenAdi),
      onerenAdi: t.siparisOnerisi.onerenAdi ?? '', zaman: ms(t.siparisOnerisi.zaman),
      paylar: (t.siparisOnerisi.govde?.paylar ?? []).map((p) => ({ itemId: p.kalemId, quoteId: p.teklifId, qty: Number(p.miktar), price: Number(p.birimFiyat), exp: p.beklenenTeslim ?? '', note: p.notlar })),
      basliklar: (t.siparisOnerisi.govde?.siparisler ?? []).map((h) => ({
        quoteId: h.teklifId, yeniFirmaId: h.yeniFirma ? String(h.yeniFirma.firmaId) : null, currency: h.yeniFirma ? h.yeniFirma.paraBirimi as Currency : null, poNo: h.siparisNo,
        orderDate: h.siparisTarihi, expectedDate: h.beklenenTeslim, teslimYeri: h.teslimYeri, tedarikciAdresi: h.tedarikciAdresi, tedarikciNotu: h.tedarikciNotu, icNot: h.icNot, kosul: h.kosul, tedarikciGerekcesi: h.tedarikciGerekcesi,
      })),
    },
    award,
    log: t.hareketler.map((h) => ({ id: h.id, at: ms(h.zaman), by: kullaniciEkle(h.kisiId, h.kisiAdi), t: h.metin })),
    scenarios: t.senaryolar.map((s): SimScenario => {
      const alloc: Record<string, Record<string, number>> = {};
      for (const p of s.paylar) (alloc[p.kalemId] ??= {})[p.teklifId] = Number(p.miktar);
      return {
        id: s.id, name: s.ad, alloc, itemBal: Object.fromEntries(s.dengeler.map((d) => [d.kalemId, sayi(d.denge)])), createdAt: ms(s.olusturma),
        by: kullaniciEkle(s.kisiId, s.kisiAdi),
      };
    }),
    createdAt: ms(t.olusturma), updatedAt: ms(t.guncelleme), version: t.surum,
  };
}

export function tedarikciEkrana(t: Tedarikci): Supplier {
  const id = String(t.firmaId);
  sunucudaki.suppliers.add(id);
  return {
    id, name: t.ad, categories: t.kategoriler, contact: t.yetkili ?? '', phone: t.telefon ?? '', email: t.eposta ?? '', city: t.sehir ?? '',
    taxNo: t.vergiNo ?? '', ...(t.cariKodu ? { cariKodu: t.cariKodu } : {}), status: t.kaliteDurumu === null ? 'unregistered' : KALITE_EKRAN_DURUMU[t.kaliteDurumu], kaliteDurumu: t.kaliteDurumu, active: t.firmaAktif, rating: t.puan, notes: t.notlar,
    evals: t.degerlendirmeler.map((d) => ({ id: d.id, date: d.tarih, rating: d.puan, text: d.metin, name: d.degerlendiren, by: kullaniciEkle(d.kisiId, d.kisiAdi) })),
    createdAt: ms(t.olusturma), version: t.surum, ...(t.kartKategorileri ? { kartKategorileri: t.kartKategorileri } : {}),
  };
}

function katalogEkrana(k: KatalogKaydi): Material {
  sunucudaki.materials.add(k.id);
  return {
    id: k.id, code: k.kod, name: k.ad, category: k.kategori, unit: k.birim, spec: k.ozellik, notes: k.notlar, aliases: k.takmaAdlari, malzemeNo: k.malzemeNo,
    createdAt: ms(k.olusturma), version: k.surum,
  };
}

// SA2: ad, kategori ve birim malzeme kartındadır; katalog yalnız kartı ve kendi alanlarını yazar.
export function katalogSunucuya(m: Material, surum: number | null): KatalogKaydetYazimi {
  if (m.malzemeNo === undefined) throw new Error('Katalog kalemi bir malzeme kartına bağlanmalı.');
  return { id: m.id, malzemeNo: m.malzemeNo, ozellik: m.spec ?? '', notlar: m.notes ?? '', takmaAdlari: m.aliases ?? [], surum };
}

export const onayLimitleriEkrana = (l: Ayarlar['onayLimitleri']): ApprovalLimit[] =>
  l.map((x) => ({ max: sayi(x.azamiTutar), role: x.seviye, rolId: x.rolId ?? null, rolAdi: x.rolAdi ?? null, ...(x.kisiler ? { kisiler: x.kisiler } : {}) }));
// 2397-5 a: basamaklar rolüyle geldiği gibi gider (rolAdi gitmez); yönetici olmayan değiştirmediği sürece sunucu 403 vermez.
export const onayLimitleriGovdesi = (l: readonly ApprovalLimit[]) =>
  l.map((x) => ({ azamiTutar: ondN(x.max, 2), seviye: x.role, ...(x.rolId === undefined ? {} : { rolId: x.rolId }), ...(x.kisiler === undefined ? {} : { kisiIdleri: x.kisiler.map((k) => k.id) }) }));

function ayarEkrana(a: Ayarlar): Settings {
  const currencies = Object.fromEntries(a.kurlar.map((k) => [k.paraBirimi, { rate: sayi(k.kur), monthly: sayi(k.aylikFaizYuzdesi) }])) as Settings['currencies'];
  return {
    company: a.sirket, currencies,
    weights: { cost: a.agirliklar.maliyet, lead: a.agirliklar.termin, supplier: a.agirliklar.tedarikci, warranty: a.agirliklar.garanti },
    validityDays: a.gecerlilikGun, minQuotes: a.enAzTeklif, priceAlertPct: Number(a.fiyatUyariYuzdesi), ratesDate: a.kurTarihi ?? '',
    categories: a.kategoriler, departments: a.birimler.map((b) => ({
      name: b.ad, budget: Number(b.yillikButce), ...(b.departmanNo === undefined ? {} : { departmanNo: b.departmanNo }), ...(b.gecerliButce === undefined ? {} : { gecerli: sayi(b.gecerliButce) }),
    })),
    ...(a.departmanlar === undefined ? {} : { departmanlar: a.departmanlar }),
    ...(a.butceDurumu === undefined ? {} : { butceDurumu: { yil: a.butceDurumu.yil, kaynak: a.butceDurumu.kaynak.tur, onay: a.butceDurumu.kaynak.onay, kapaliYil: a.butceDurumu.kapaliYil, sirketGeneli: sayi(a.butceDurumu.sirketGeneli), birimsizDepartman: sayi(a.butceDurumu.birimsizDepartman) } }),
    approvalLimits: onayLimitleriEkrana(a.onayLimitleri),
    ...(a.onayKademesi === undefined ? {} : { onayKademesi: a.onayKademesi }), dortGoz: a.dortGoz, version: a.surum,
  };
}

/* ---------------- ekrandan sunucuya ---------------- */
export function talepSunucuya(r: PurchaseRequest): TalepGovdesi {
  const sun = talepSunucu.get(r.id);
  const a = r.award ?? null;
  const benim = S.me ? Number(S.me.id) : null;
  // Siparişte yalnız satın almanın alanları gider; teslim ve kalite stoktan ve GKK'dan okunur, yazılmaz.
  const siparis = (qid: string, o: Partial<AwardOrder>) => ({
    teklifId: qid, siparisNo: o.poNo ?? '', siparisTarihi: tarihN(o.orderDate), beklenenTeslim: tarihN(o.expectedDate), vadeBaslangici: o.vadeBaslangici ?? 'teslim',
  });
  const siparisler = a === null ? [] : a.mode === 'split'
    ? Object.entries(a.orders ?? {}).filter(([, o]) => !!(o.poNo || o.orderDate || o.expectedDate)).map(([qid, o]) => siparis(qid, o))
    : a.quoteId && (a.poNo || a.orderDate || a.expectedDate)
      ? [siparis(a.quoteId, { poNo: a.poNo ?? '', orderDate: a.orderDate ?? '', expectedDate: a.expectedDate ?? '', ...(a.vadeBaslangici ? { vadeBaslangici: a.vadeBaslangici } : {}) })]
      : [];
  return {
    id: r.id, baslik: r.title.trim() || 'Adsız talep', birim: r.department || null, talepEdenKisiId: sun?.talepEden || null,
    oncelik: ONCELIK[r.priority], ihtiyacTarihi: tarihN(r.needDate), notlar: r.notes ?? '', durum: DURUM[r.status], iptalNedeni: r.cancelReason ?? '', uretimEmriId: r.uretimEmriId ?? null,
    agirliklar: r.weights ? { maliyet: r.weights.cost, termin: r.weights.lead, tedarikci: r.weights.supplier, garanti: r.weights.warranty } : null,
    kalemler: r.items.map((i) => ({
      id: i.id, katalogId: i.materialId ?? null, ad: i.name.trim() || 'Adsız kalem', ozellik: i.spec ?? '', miktar: ondN(i.qty), birim: i.unit || 'adet', kategori: i.category ?? '',
    })),
    teklifIstekleri: (r.rfqs ?? []).map((q) => ({ firmaId: Number(q.supplierId), gonderim: q.sentAt, sonTarih: tarihN(q.dueDate), ...(q.items ? { kalemIdleri: q.items } : {}),
      ...(q.kalemleriGonderildi ? { kalemleriGonderildi: true as const } : {}) })),
    teklifler: (r.quotes ?? []).map((q) => ({
      id: q.id, firmaId: q.supplierId ? Number(q.supplierId) : null, tedarikciAdi: q.supplierName ?? '', teklifTarihi: q.date, gecerlilik: tarihN(q.validUntil),
      paraBirimi: q.currency, kur: q.currency === 'TRY' ? null : ondN(q.fxRate, 6), iskontoYuzdesi: ond(q.discountPct || 0, 3), nakliye: ond(q.shipping || 0),
      digerMasraf: ond(q.otherCost || 0), baskaMasraf: ondN(q.thirdPartyCost ?? null), teslimSekli: q.deliveryTerm ?? '', nakliyeDahil: q.deliveryIncluded, terminGun: q.leadDays, vadeGun: q.payDays || 0,
      avansYuzdesi: ond(q.advancePct || 0, 3), ...('payMethod' in q ? { odemeYontemi: q.payMethod ?? null } : {}), garantiAy: q.warrantyMonths, teknikUygun: q.compliant, notlar: q.note ?? '',
      ilkToplam: ondN(q.firstTotal ?? null), revizyon: q.revisions ?? 0,
      // Kaynak sunucunundur ama geri gönderilmezse satın alma izi farklı çıkar ve onaylayanın kaydı 403 alır.
      kaynak: q.source === 'siparis' ? 'siparis' as const : 'teklif' as const,
      fiyatlar: Object.entries(q.prices ?? {}).filter(([, p]) => typeof p === 'number' && !Number.isNaN(p)).map(([kalemId, p]) => ({
        kalemId, birimFiyat: ond(p),
        // Basamak yalnız ekran tuttuysa gider; gönderilmeyen alan sunucuda saklananı korur.
        ...(q.minQty && kalemId in q.minQty ? { enAzMiktar: ondN(q.minQty[kalemId] ?? null) } : {}),
        ...kosulGovdesi(q.lineTerms?.[kalemId]),
        // 3437 a: alternatif yalnız ekran tuttuysa gider (null siler); gönderilmeyen alan sunucuda saklananı korur.
        ...(q.alternatives && kalemId in q.alternatives ? { alternatif: q.alternatives[kalemId] ?? null } : {}),
        ...(q.tiers?.[kalemId] ? { basamaklar: q.tiers[kalemId]!.filter((t) => t.min > 0 && t.price >= 0).map((t) => ({ esik: ond(t.min), birimFiyat: ond(t.price) })) } : {}),
      })),
    })),
    karar: a === null ? null : {
      mod: a.mode === 'single' ? 'tek' : 'bolunmus', teklifId: a.mode === 'single' ? a.quoteId : null,
      bolunme: a.mode === 'split' ? Object.entries(a.splits ?? {}).map(([kalemId, teklifId]) => ({ kalemId, teklifId })) : [],
      gerekce: a.reason ?? '', kararVerenKisiId: sun?.kararVeren ?? benim, kararTarihi: a.decidedAt, ogrenilenler: a.lessons ?? '',
      sabitKurlar: Object.entries(a.fx ?? {}).filter(([c]) => c !== 'TRY').map(([c, k]) => ({ paraBirimi: c as Currency, kur: ond(k, 6) })),
      siparisler,
      ...(a.suggested ? { oneriler: Object.entries(a.suggested).map(([kalemId, teklifId]) => ({ kalemId, teklifId })) } : {}),
    },
    // Onay ve geçmiş yalnız eklenir: kişi ve zaman sunucunun.
    onaylar: (a?.approvals ?? []).map((o) => ({
      id: o.id, zaman: '', kisiId: null, kisiAdi: null, sonuc: o.decision === 'approved' ? 'onay' : 'ret', dortGozsuz: false, notlar: o.note ?? '',
      ...(o.oneri ? { oneri: { atama: Object.entries(o.oneri.atama).map(([kalemId, teklifId]) => ({ kalemId, teklifId })), gerekce: o.oneri.gerekce,
        ...(o.oneri.kosullar ? { kosullar: Object.entries(o.oneri.kosullar).map(([kalemId, k]) => ({ kalemId, birimFiyat: ond(k.birim), paraBirimi: k.para, masraf: ond(k.masraf), vadeGun: k.vade, avansYuzdesi: ond(k.avans) })) } : {}) } } : {}),
    })),
    hareketler: (r.log ?? []).map((h) => ({ id: h.id, zaman: '', kisiId: null, kisiAdi: null, metin: h.t })),
    senaryolar: (r.scenarios ?? []).map((s) => ({
      id: s.id, ad: s.name, kisiId: null, kisiAdi: null, olusturma: new Date(s.createdAt).toISOString(),
      paylar: Object.entries(s.alloc).flatMap(([kalemId, q]) => Object.entries(q).map(([teklifId, m]) => ({ kalemId, teklifId, miktar: ond(m) }))),
      dengeler: Object.entries(s.itemBal ?? {}).map(([kalemId, d]) => ({ kalemId, denge: ondN(d) })),
    })),
  };
}

/* ---------------- yazma kuyruğu ----------------
   Sonucu bilinmeyen hatada (ağ, zaman aşımı, 5xx) değişiklik atılmaz (S-07): kuyrukta kalır, ekranda "kaydedilmedi" görünür,
   bağlantı dönünce ya da artan beklemeyle yeniden gönderilir. Tekrar korumalı yazım (talep açma, katalog kaydı) aynı gövde ve
   aynı kimlikle yeniden gider (S-09): kimlik başka gövdeyle gelirse sunucu reddeder, ilk gönderim uygulanmışsa ikinci kez
   yazılmaz. Sürümlü kayıtta en yeni hâl gider. Sunucunun reddettiği (4xx) değişiklik bugünkü gibi bırakılır, ekran yenilenir. */
type Veri = Entity | Settings | null;
interface Belirsiz { d: Veri; kimlik: string }
interface Bekleyen { mesgul: boolean; sonraki: Veri | undefined; belirsiz: Belirsiz | null; bitince?: (() => void)[] }
const Q = new Map<string, Bekleyen>();
// Sunucunun reddettiği son yazım ve nedeni; ret ekranda "yapıldı" denmesin diye tutulur (K1). Eski sürümde ve bağlantı hatasında neden boştur.
const reddedilen = new Map<string, string | null>();
export const YENIDEN_DENEME_MS = [2_000, 5_000, 15_000, 30_000] as const;

function write(coll: Coll | 'settings', id: string, data: Veri): void {
  const anahtar = `${coll}:${id}`;
  const w = Q.get(anahtar) ?? { mesgul: false, sonraki: undefined, belirsiz: null };
  Q.set(anahtar, w);
  w.sonraki = data;
  reddedilen.delete(anahtar);
  if (!w.mesgul) void kuyruk(coll, id, w);
}

const korumaliYazimMi = (coll: Coll | 'settings', id: string, d: Veri): boolean =>
  d !== null && ((coll === 'requests' && !talepSunucu.has(id)) || coll === 'materials');

async function kuyruk(coll: Coll | 'settings', id: string, w: Bekleyen): Promise<void> {
  w.mesgul = true;
  let deneme = 0;
  while (w.belirsiz !== null || w.sonraki !== undefined) {
    let is: Belirsiz;
    if (w.belirsiz !== null && (w.sonraki === undefined || korumaliYazimMi(coll, id, w.belirsiz.d))) is = w.belirsiz;
    else { is = { d: w.sonraki as Veri, kimlik: yeniIstekKimligi() }; w.sonraki = undefined; }
    w.belirsiz = null;
    try {
      await yaz(coll, id, is.d, is.kimlik);
      deneme = 0;
      kayitDurumu(true);
    } catch (h) {
      if (yenidenDenenebilirMi(h)) {
        w.belirsiz = is;
        kayitDurumu(false);
        await baglantiyiBekle(YENIDEN_DENEME_MS[Math.min(deneme, YENIDEN_DENEME_MS.length - 1)]!);
        deneme += 1;
        continue;
      }
      w.sonraki = undefined;
      reddedilen.set(`${coll}:${id}`, h instanceof ApiHatasi && h.durum < 500 && !eskiSurumMu(h.govde) ? h.message : null);
      await hata(h);
    }
  }
  w.mesgul = false;
  const l = w.bitince ?? []; w.bitince = [];
  for (const f of l) f();
}

// 4067: aynı talebin sürümlü komutları sırayla gider ve önce talebin kayıt kuyruğu boşalır; yoksa yanıtı sürümü henüz yenilememiş
// bir kayıt varken sonraki komut eski sürümle gidip 409 alır (ör. "Tedarikçi getirir" dönmeden "Siparişi ver").
const talepSirasi = new Map<string, Promise<unknown>>();
function sirayla<T>(id: string, is: () => Promise<T>): Promise<T> {
  const sonraki = (talepSirasi.get(id) ?? Promise.resolve()).catch(() => undefined).then(() => yazimBitti('requests', id)).then(is);
  talepSirasi.set(id, sonraki);
  void sonraki.catch(() => undefined).then(() => { if (talepSirasi.get(id) === sonraki) talepSirasi.delete(id); });
  return sonraki;
}

// 3404: teklifin eki teklif sunucuya yazıldıktan sonra bağlanır; kuyruk boşalınca çözülür.
function yazimBitti(coll: Coll, id: string): Promise<void> {
  const w = Q.get(`${coll}:${id}`);
  if (!w || !w.mesgul) return Promise.resolve();
  return new Promise((coz) => { (w.bitince ??= []).push(coz); });
}

const bekleyenVarMi = (): boolean => [...Q.values()].some((w) => w.belirsiz !== null);
// Topbar'daki uyarı: bekleyen değişiklik varken görünür; yeniden çizim yalnız içerik alanını değiştirir, uyarıyı silmez.
function kayitDurumu(gitti: boolean): void {
  const ilk = S.online;
  S.online = gitti && !bekleyenVarMi();
  const el = document.getElementById('kayit-uyari');
  if (el) { el.hidden = S.online; el.textContent = S.online ? '' : 'Kaydedilmedi; bağlantı dönünce gönderilecek'; }
  if (ilk && !S.online) notify('Sunucuya ulaşılamadı; değişiklik kaydedilmedi, bağlantı dönünce gönderilecek.');
}
function baglantiyiBekle(ms: number): Promise<void> {
  return new Promise((coz) => {
    const bitti = () => { clearTimeout(z); window.removeEventListener('online', bitti); coz(); };
    const z = setTimeout(bitti, ms);
    window.addEventListener('online', bitti);
  });
}

async function yaz(coll: Coll | 'settings', id: string, d: Veri, kimlik: string): Promise<void> {
  if (coll === 'settings') {
    const s = d as Settings;
    const a = await uc.post('/satin-alma-ayarlari/kaydet', { govde: {
      agirliklar: { maliyet: s.weights.cost, termin: s.weights.lead, tedarikci: s.weights.supplier, garanti: s.weights.warranty },
      gecerlilikGun: s.validityDays, enAzTeklif: s.minQuotes, fiyatUyariYuzdesi: ond(s.priceAlertPct),
      // Kur ve faiz finansındır (SA3 a, 937 b): yalnız para birimi listesi gider.
      kurlar: (Object.keys(s.currencies) as Currency[]).map((c) => ({ paraBirimi: c })),
      kategoriler: s.categories, birimler: s.departments.map((b) => ({ ad: b.name, yillikButce: ond(b.budget, 2), ...(b.departmanNo === undefined ? {} : { departmanNo: b.departmanNo }) })),
      onayLimitleri: onayLimitleriGovdesi(s.approvalLimits), surum: s.version ?? 1,
    }, ...sure });
    applyLocal('settings', id, ayarEkrana(a));
    return;
  }
  if (coll === 'requests') {
    const sun = talepSunucu.get(id);
    if (d === null) {
      if (sun) await uc.post('/satin-alma-talepleri/:id/sil', { parametre: { id }, govde: { surum: sun.surum }, ...sure });
      talepSunucu.delete(id);
      return;
    }
    const g = talepSunucuya(d as PurchaseRequest);
    const t = sun === undefined
      ? await korumali((deneme) => uc.post('/satin-alma-talepleri/ac', { ...deneme, govde: g }), kimlik)
      : await uc.post('/satin-alma-talepleri/:id/kaydet', { parametre: { id }, govde: { ...g, surum: sun.surum }, ...sure });
    applyLocal('requests', id, talepEkrana(t));
    onayButcesiYenile();
    // Sunucu ilk kez kullanılan para birimini listeye bu kayıtta ekler; Finans'taki kuru ve faizi yeniden okununca gelir.
    if (t.teklifler.some((q) => S.settings && !(q.paraBirimi in S.settings.currencies))) void ayarlariYenile();
    return;
  }
  if (coll === 'materials') {
    const m = d as Material | null;
    const surum = (S.materials[id]?.version ?? 1);
    if (m === null) {
      if (sunucudaki.materials.has(id)) await uc.post('/satin-alma-katalogu/:id/sil', { parametre: { id }, govde: { surum }, ...sure });
      sunucudaki.materials.delete(id);
      return;
    }
    const govde = katalogSunucuya(m, sunucudaki.materials.has(id) ? (m.version ?? 1) : null);
    const k = await korumali((deneme) => uc.post('/satin-alma-katalogu/kaydet', { ...deneme, govde }), kimlik)
    applyLocal('materials', id, katalogEkrana(k));
    return;
  }
  // Tedarikçi: firma kartı finansındır, orada düzenlenir; burada seçilir ya da ortak listeye açılır (firmaEkle). Ekrandaki kimlik firma kimliğidir.
  // Satın alma yalnız kendi alanlarını (puan, not, kategori, değerlendirme) yazar; onay durumu Kalite Merkezi'nindir.
  const s = d as Supplier | null;
  if (s === null) {
    if (sunucudaki.suppliers.has(id)) await uc.post('/satin-alma-tedarikcileri/:id/sil', { parametre: { id: Number(id) }, ...sure });
    sunucudaki.suppliers.delete(id);
    return;
  }
  const yeni = !sunucudaki.suppliers.has(id);
  const firmaId = Number(id);
  const t = await uc.post('/satin-alma-tedarikcileri/kaydet', { govde: {
    firmaId, puan: s.rating, notlar: s.notes ?? '', kategoriler: s.categories ?? [],
    degerlendirmeler: (s.evals ?? []).map((e) => ({ id: e.id, tarih: e.date, puan: e.rating, metin: e.text ?? '', degerlendiren: e.name ?? '' })),
    surum: yeni ? null : (s.version ?? 1),
  }, ...sure });
  applyLocal('suppliers', String(t.firmaId), tedarikciEkrana(t));
}

async function hata(h: unknown): Promise<void> {
  if (h instanceof ApiHatasi && eskiSurumMu(h.govde)) {
    notify('Bu kayıt bu arada başka biri tarafından değiştirildi. Güncel hâli yüklendi; değişikliğinizi tekrar yapın.');
  } else if (h instanceof ApiHatasi && h.durum < 500) {
    notify(h.message);
  } else {
    S.online = false;
    notify('Sunucuya ulaşılamadı; değişiklik kaydedilemedi.');
  }
  // Ekran sunucunun gerçek hâline döner: reddedilen değişiklik ekranda kalmaz.
  try { await yukle(); } catch { scheduleRender(); }
}

/* ---------------- yükleme ---------------- */
const kimlikle = <T extends { id: string }>(l: T[]): Record<string, T> => Object.fromEntries(l.map((x) => [x.id, x]));

// Fiyat görmeyen okuyamaz; okunamayan bütçe onayı kapatmaz, sunucu karar anında denetler.
async function onayButcesiOku(): Promise<void> {
  try {
    const v = await uc.get('/satin-alma-onay-butcesi', sure);
    ONAY_BUTCESI.veri = Array.isArray(v?.talepler) ? v : null;
  } catch { ONAY_BUTCESI.veri = null; }
}
// Bir alımın kararı ya da siparişi öteki bekleyenlerin kalanını değiştirir.
const onayButcesiYenile = (): void => { if (ONAY_BUTCESI.veri !== null) void onayButcesiOku().then(() => { S.ver++; scheduleRender(); }); };

// Yalnız ayarlar tazelenir: süren kayıtların talepleri ellenmez. Okunamazsa sonraki yenileme getirir.
async function ayarlariYenile(): Promise<void> {
  try {
    const { ayarlar } = await uc.get('/satin-alma-acilis', sure);
    if ([...Q.keys()].some((k) => k.startsWith('settings:'))) return;
    S.settings = ayarEkrana(ayarlar); S.ver++;
    scheduleRender();
  } catch { /* eldeki ayar kalır: bilinmeyen faiz boş sayılır */ }
}
async function yukle(): Promise<void> {
  const a: AcilisCevabi = await uc.get('/satin-alma-acilis', sure);
  talepSunucu.clear(); sunucudaki.suppliers.clear(); sunucudaki.materials.clear();
  S.users = {};
  const ben: AppUser = { id: String(a.kullanici.id), email: a.kullanici.eposta ?? '', name: a.kullanici.ad };
  S.users[ben.id] = ben;
  S.me = ben;
  await kartSatirlariniHazirla(a.talepler.flatMap((t) => (t.kalemOzellikleri ?? []).map((o) => o.kart)));
  S.requests = kimlikle(a.talepler.map(talepEkrana));
  S.suppliers = kimlikle(a.tedarikciler.map(tedarikciEkrana));
  FIRMA_KARTLARI.splice(0, FIRMA_KARTLARI.length, ...a.firmaKartlari.map((f) => ({ id: String(f.id), ad: f.ad, ...(f.kartKategorileri ? { kartKategorileri: f.kartKategorileri } : {}) })));
  S.materials = kimlikle(a.katalog.map(katalogEkrana));
  S.settings = ayarEkrana(a.ayarlar);
  S.istekFormu = a.teklifIstekFormu ?? null;
  S.onayFormuBandi = a.onayFormuBandi ?? null;
  S.siparisFasonlari = new Map((a.siparisFasonlari ?? []).map((f) => [`${f.talepId}:${f.teklifId}`, f]));
  S.siparisIzleri = new Map((a.siparisIzleri ?? []).map((x) => [`${x.talepId}:${x.teklifId}`, x.iz]));
  S.teklifIzleri = new Map((a.teklifIzleri ?? []).map((x) => [`${x.talepId}:${x.teklifId}`, x.iz]));
  // 3279 a: Kalite rehberi; okunamazsa rehber çıkmaz (kimse onaylı sayılmaz), ekranın geri kalanı açılır.
  // Eksik ya da beklenmeyen cevap (ör. uç henüz olmayan sunucu) rehbersiz açılır; kimse onaylı sayılmaz.
  try {
    const v = await uc.get('/satin-alma-onayli-liste', sure);
    ONAYLI.veri = Array.isArray(v?.firmalar) && Array.isArray(v.kategoriler) && Array.isArray(v.malzemeKategorileri) ? v : null;
  } catch { ONAYLI.veri = null; }
  await onayButcesiOku();
  // Henüz gitmemiş değişiklik sunucudan gelen hâlin üstünde kalır: yeniden yükleme onu ekrandan silmez (S-07).
  for (const [anahtar, w] of Q) {
    const d = w.sonraki !== undefined ? w.sonraki : w.belirsiz?.d;
    if (d === undefined) continue;
    const [coll, id] = [anahtar.slice(0, anahtar.indexOf(':')) as Coll | 'settings', anahtar.slice(anahtar.indexOf(':') + 1)];
    if (coll === 'settings') S.settings = d as Settings;
    else if (d === null) delete S[coll][id];
    else (S[coll] as Record<string, Entity>)[id] = d as Entity;
  }
  S.ready = true; S.online = !bekleyenVarMi(); S.ver++;
  scheduleRender();
}

const backend: Backend = {
  // Veri sunucuda; kenar çubuğunda tarayıcı notu yok.
  statusHTML: () => '',
  // TCMB'den kur çekme kalkar: TMI'de dış servis çağrısı yok (kırmızı çizgi). Elle kur girişi kalır.
  tcmb: false,
  exportData: () => Promise.reject(new Error('Yedek CORE tarafından alınır.')),
  importData: () => Promise.reject(new Error('Yedekten geri yükleme CORE tarafından yapılır.')),
  deleteSamples: () => Promise.reject(new Error('Örnek veri yok.')),
  fetchTcmb: () => Promise.reject(new Error('Dış servis çağrısı yok.')),
  async firmaAra(metin) {
    const c = await uc.get('/satin-alma-firma-secenekleri', { sorgu: { ara: metin }, ...sure });
    return c.firmalar.map((f) => ({ id: String(f.id), ad: f.ad, tedarikci: f.tedarikci }));
  },
  async firmaEkle(kimlik, g, benzerOnayi) {
    const govde: FirmaEkleGovdesi = { ad: g.ad, tur: 'tedarikci', vergiNo: g.vergiNo, il: g.il, telefon: g.telefon, ePosta: g.ePosta, benzerOnayi };
    const c = await korumali((deneme) => api.post<FirmaCevabi>('/musteri-tedarikci/firmalar/ekle', govde, {
      istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
    }), kimlik);
    return { id: String(c.firma.id), ad: c.firma.ad };
  },
  // Katalog hizmet kartını da taşır: fason ve hizmet talebinin kalemi ancak kataloğa bağlı hizmet kartıyla siparişe gider. Uç
  // tür başına süzer (talep formu için); burada iki tür birlikte aranır.
  async malzemeAra(metin) {
    const [malzeme, hizmet] = await Promise.all((['malzeme', 'hizmet'] as const).map((tur) => uc.get('/satin-alma-malzeme-secenekleri', { sorgu: { ara: metin, tur }, ...sure })));
    const gorulen = new Set<number>();
    return [...malzeme!.malzemeler, ...hizmet!.malzemeler].filter((m) => !gorulen.has(m.no) && gorulen.add(m.no));
  },
  siparisVer(id, govde) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-ver', { parametre: { id }, govde: { ...govde, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        onayButcesiYenile();
        return t.siparisOnerisi ? 'onayda' : 'verildi';
      } catch (h) {
        // Ekran onay gerekmediğini sanıyordu; bütçe aşımını sunucu bulur ve gerekçe ister. Girilenler durur.
        if (h instanceof ApiHatasi && h.durum === 400 && (govde.gerekce ?? '').trim() === '' && (h.govde as { alan?: unknown } | null)?.alan === 'gerekce') return 'gerekce';
        await hata(h);
        return null;
      }
    });
  },
  teklifFirmasiBagla(id, teklifId, firmaId) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return 'Talep bulunamadı.';
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/teklifler/:teklifId/firma-bagla', { parametre: { id, teklifId }, govde: { firmaId, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return null;
      } catch (h) {
        // Kural reddi pencerede satırın altında yazılır; sürüm çakışması ve bağlantı hatası ortak bildirimle.
        if (h instanceof ApiHatasi && h.durum < 500 && !eskiSurumMu(h.govde)) return h.message;
        await hata(h);
        return 'Firma bağlanamadı.';
      }
    });
  },
  parcaliOnayaGonder(id, kalanKalemIdleri, talep) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      const karar = talepSunucuya(talep).karar;
      if (karar === null) return null;
      try {
        const ayrilanTalepId = yeniIstekKimligi();
        const c = await korumali((deneme) => uc.post('/satin-alma-talepleri/:id/parcali-onaya-gonder', {
          ...deneme, parametre: { id }, govde: { ayrilanTalepId, kalanKalemIdleri: [...kalanKalemIdleri], karar, surum: sun.surum },
        }));
        applyLocal('requests', c.ayrilan.id, talepEkrana(c.ayrilan));
        applyLocal('requests', id, talepEkrana(c.kaynak));
        return { ayrilanId: c.ayrilan.id, ayrilanNo: c.ayrilan.no };
      } catch (h) {
        await hata(h);
        return null;
      }
    });
  },
  kismiOnayVer(id, donenKalemIdleri, notlar) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      try {
        const ayrilanTalepId = yeniIstekKimligi();
        const c = await korumali((deneme) => uc.post('/satin-alma-talepleri/:id/kismi-onay', {
          ...deneme, parametre: { id }, govde: { ayrilanTalepId, donenKalemIdleri: [...donenKalemIdleri], notlar, surum: sun.surum },
        }));
        applyLocal('requests', c.ayrilan.id, talepEkrana(c.ayrilan));
        applyLocal('requests', id, talepEkrana(c.kaynak));
        return { ayrilanId: c.ayrilan.id, ayrilanNo: c.ayrilan.no };
      } catch (h) {
        await hata(h);
        return null;
      }
    });
  },
  talepleriBirlestir(idler) {
    return (async () => {
      try {
        const id = yeniIstekKimligi();
        const t = await uc.post('/satin-alma-talepleri/birlestir', { govde: { id, talepIdleri: [...idler] }, ...sure });
        applyLocal('requests', t.id, talepEkrana(t));
        // Kaynak talepler sunucuda birleşti (sürümleri ve kalemleri değişti); ekran sunucunun hâline döner.
        try { await yukle(); } catch { scheduleRender(); }
        return { id: t.id, no: t.no };
      } catch (h) {
        await hata(h);
        return null;
      }
    })();
  },
  fiyatGecerli(id, teklifId, kalemIdleri) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/teklifler/:teklifId/fiyat-gecerli', { parametre: { id, teklifId }, govde: { kalemIdleri: [...kalemIdleri], surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  talepAyir(id) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/ayir', { parametre: { id }, govde: { surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        try { await yukle(); } catch { scheduleRender(); }
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  siparisOnerisiKarari(id, sonuc, notlar) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-onerisi-karari', { parametre: { id }, govde: { sonuc, notlar, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        onayButcesiYenile();
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  talepOnayiKarari(id, sonuc, notlar) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/talep-onayi', { parametre: { id }, govde: { sonuc, notlar, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  formKalemleriYaz(id, kalemler) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/form-kalemleri', { parametre: { id }, govde: { kalemler: [...kalemler], surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  siparisDegistir(id, govde) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-degistir', { parametre: { id }, govde: { ...govde, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return t.siparisOnerisi ? 'onayda' : 'uygulandi';
      } catch (h) {
        await hata(h);
        return null;
      }
    });
  },
  siparisOnerisiGeriAl(id) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-onerisi-geri-al', { parametre: { id }, govde: { surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  async siparisDuzenlemesi(id) {
    try {
      return await uc.get('/satin-alma-talepleri/:id/siparis-duzenlemesi', { parametre: { id }, ...sure });
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  duzenlemeyeAc(id, gerekce) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      try {
        const c = await uc.post('/satin-alma-talepleri/:id/duzenlemeye-ac', { parametre: { id }, govde: { gerekce, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(c.talep));
        return { uyarilar: c.uyarilar };
      } catch (h) {
        await hata(h);
        return null;
      }
    });
  },
  iptaliGeriAl(id, gerekce) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return null;
      try {
        const c = await uc.post('/satin-alma-talepleri/:id/iptali-geri-al', { parametre: { id }, govde: { gerekce, surum: sun.surum }, ...sure });
        const t = talepEkrana(c.talep);
        applyLocal('requests', id, t);
        return { durum: t.status, turetildi: c.turetildi };
      } catch (h) {
        await hata(h);
        return null;
      }
    });
  },
  teslimYontemi(id, teslimYontemi) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/teslim-yontemi', { parametre: { id }, govde: { teslimYontemi, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  siparisKapat(id, teklifId, gerekce) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-kapat', { parametre: { id }, govde: { teklifId, gerekce, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  siparisLogoBeklet(id, teklifId, istek) {
    return sirayla(id, async () => {
      const sun = talepSunucu.get(id);
      if (sun === undefined) return false;
      try {
        const t = await uc.post('/satin-alma-talepleri/:id/siparis-logo-beklet', { parametre: { id }, govde: { teklifId, istek, surum: sun.surum }, ...sure });
        applyLocal('requests', id, talepEkrana(t));
        return true;
      } catch (h) {
        await hata(h);
        return false;
      }
    });
  },
  async siparisGrubuBirlestir(siparisIdleri) {
    try {
      const g = await uc.post('/satin-alma-siparis-gruplari', { govde: { id: yeniIstekKimligi(), siparisIdleri: [...siparisIdleri] }, ...sure });
      try { await yukle(); } catch { scheduleRender(); }
      return { id: g.id, no: g.no };
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisDegerlendir(siparisId, govde) {
    try {
      await uc.post('/satin-alma-siparisleri/:id/degerlendir', { parametre: { id: siparisId }, govde, ...sure });
      try { await yukle(); } catch { scheduleRender(); }
      return true;
    } catch (h) {
      await hata(h);
      return false;
    }
  },
  async siparisGrubuAyir(grupId) {
    try {
      await uc.post('/satin-alma-siparis-gruplari/:id/ayir', { parametre: { id: grupId }, govde: {}, ...sure });
      try { await yukle(); } catch { scheduleRender(); }
      return true;
    } catch (h) {
      await hata(h);
      return false;
    }
  },
  async siparisGrubuAyirmaGeriAl(grupId) {
    try {
      await uc.post('/satin-alma-siparis-gruplari/:id/ayirma-geri-al', { parametre: { id: grupId }, govde: {}, ...sure });
      try { await yukle(); } catch { scheduleRender(); }
      return true;
    } catch (h) {
      await hata(h);
      return false;
    }
  },
  async siparisGrubu(grupId) {
    try {
      return await uc.get('/satin-alma-siparis-gruplari/:id', { parametre: { id: grupId }, ...sure });
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisFaturalari(talepId, teklifId) {
    try {
      return (await uc.get('/satin-alma-siparis-faturalari', { sorgu: { talepId, teklifId }, ...sure })).faturalar;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisBelgeleri(satirId) {
    try {
      return (await uc.get('/satin-alma-siparis-satirlari/:id/belgeler', { parametre: { id: satirId }, ...sure })).belgeler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisBelgesiEkle(satirId, kimlik, govde) {
    try {
      return (await korumali((deneme) => uc.post('/satin-alma-siparis-satirlari/:id/belge-ekle', { ...deneme, parametre: { id: satirId }, govde }), kimlik)).belgeler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async kalemZarflari(talepId) {
    try {
      return (await uc.get('/satin-alma-talepleri/:id/kalem-zarflari', { parametre: { id: talepId }, ...sure })).kalemler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async teklifEkleri(talepId, teklifId) {
    try {
      return (await uc.get('/satin-alma-talepleri/:id/teklifler/:teklifId/ekler', { parametre: { id: talepId, teklifId }, ...sure })).ekler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async teklifEkiBagla(talepId, teklifId, kimlik, govde) {
    await yazimBitti('requests', talepId);
    try {
      return (await korumali((deneme) => uc.post('/satin-alma-talepleri/:id/teklifler/:teklifId/ek-bagla', { ...deneme, parametre: { id: talepId, teklifId }, govde }), kimlik)).ekler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async tedarikciEkleri(talepId, firmaId) {
    // Yeni eklenen tedarikçi kaydı yazılmadan okunursa sunucuda henüz yoktur.
    await yazimBitti('requests', talepId);
    try {
      return (await uc.get('/satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler', { parametre: { id: talepId, firmaId }, ...sure })).ekler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async tedarikciEkiBagla(talepId, firmaId, kimlik, govde) {
    await yazimBitti('requests', talepId);
    try {
      return (await korumali((deneme) => uc.post('/satin-alma-talepleri/:id/tedarikciler/:firmaId/ek-bagla', { ...deneme, parametre: { id: talepId, firmaId }, govde }), kimlik)).ekler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisBelgesiKaldir(satirId, belgeId) {
    try {
      return (await uc.post('/satin-alma-siparis-satirlari/:id/belgeler/:belgeId/kaldir', { parametre: { id: satirId, belgeId }, ...sure })).belgeler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async malzemePartileri(malzemeNo) {
    try {
      return (await api.get<SonPartilerCevabi>(`/stok/malzemeler/${malzemeNo}/son-partiler`, sure)).partiler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisTakibi(talepId) {
    try {
      return await uc.get('/satin-alma-talepleri/:id/siparis-takibi', { parametre: { id: talepId }, ...sure });
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  // Plan talebin sürümüyle yazılır ve sürümü bir artırır: sonraki kayıt eski sürümle gitmesin diye yerel sürüm de artar.
  async odemePlaniKaydet(talepId, teklifId, satirlar, kdvOrani) {
    const sun = talepSunucu.get(talepId);
    if (sun === undefined) return null;
    try {
      const c = await uc.post('/satin-alma-talepleri/:id/odeme-plani', { parametre: { id: talepId }, govde: { teklifId, satirlar, ...(kdvOrani === undefined ? {} : { kdvOrani }), surum: sun.surum }, ...sure });
      sun.surum += 1;
      return c;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  async siparisIrsaliyeleri(siparisSatirIdler) {
    try {
      return (await api.get<SiparisIrsaliyeleriCevabi>(`/stok/siparis-irsaliyeleri?siparisSatirlari=${siparisSatirIdler.join(',')}`, sure)).irsaliyeler;
    } catch (h) {
      await hata(h);
      return null;
    }
  },
  // Kopan bağlantıda aynı kimlikle yinelenir; sunucu ilk cevabı verir, geçmişe ikinci satır yazılmaz.
  async siparisFaturasiBagla(talepId, teklifId, belgeId, bagla) {
    try {
      const c = await korumali((deneme) => uc.post('/satin-alma-talepleri/:id/siparis-faturasi', { ...deneme, parametre: { id: talepId }, govde: { teklifId, belgeId, bagla } }));
      return { liste: c.faturalar, uyarilar: c.uyarilar };
    } catch (h) {
      await hata(h);
      return null;
    }
  },
};

export const transport: Transport = {
  async init() {
    try {
      await yukle();
    } catch (h) {
      const el = document.getElementById('main');
      if (el) el.innerHTML = h instanceof ApiHatasi && h.durum === 403
        ? '<div class="panel"><div class="empty"><h3>Satın almaya erişiminiz yok</h3><p>Yetki için yöneticinize başvurun.</p></div></div>'
        : '<div class="panel"><div class="empty"><h3>Sunucuya bağlanılamadı</h3><p>Biraz sonra sayfayı yenileyin.</p></div></div>';
    }
  },
  async yenile() {
    try { await yukle(); } catch { /* bağlantı yoksa eldeki görünüm kalır; yazma yolu durumu ayrıca bildirir */ }
  },
  write,
  // Sayfa kapanırken bekleyen yazma sıradan gönderilir (TMI isteği keepalive taşımaz; kayıp riski V-37).
  writeOnUnload: (coll, id, data) => write(coll, id, data),
  async yazimSonucu(coll, id) {
    await yazimBitti(coll as Coll, id);
    return !reddedilen.has(`${coll}:${id}`);
  },
  retNedeni: (coll, id) => reddedilen.get(`${coll}:${id}`) ?? null,
  canWrite: () => S.ready,
  backend,
};
