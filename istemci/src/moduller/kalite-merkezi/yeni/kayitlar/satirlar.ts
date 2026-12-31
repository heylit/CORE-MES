import type { KmFasonOzeti, KmGirisOzeti, KmHataliOzeti, KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { ARSIV_AYI, arsivlikMi } from '../arsiv.ts';
import { trd } from '../bicim.ts';
import { durumOf, ONAY_BEKLIYOR, ONAYLANDI } from '../formlar/durum.ts';
import { FASON_SONUC, gkkSonucu, GKK_SONUC_TONU, sonucMetni } from '../giris/ortak.ts';
import { KARAR_ADI, KARAR_TONU } from '../hatali/ortak.ts';
import { ayEkle, bugun, kilitliMi } from '../kurallar.ts';
import { sonucTonu as muayeneTonu } from '../muayene/hesap.ts';
import type { BelgeKaydi, Emir, FormKaydi, Lot, Muayene } from '../tipler.ts';
import type { KmVerisi } from '../veri.ts';

// Kayıtlar listesinin satırı: kaydı duran her tür aynı sütunlarla okunur; `kaynak` kaydın kendisidir.
export type KayitKaynagi =
  | { tur: 'muayene' | 'fai'; r: Muayene } | { tur: 'lot'; r: Lot } | { tur: 'form'; r: FormKaydi } | { tur: 'belge'; r: BelgeKaydi } | { tur: 'emir'; r: Emir }
  | { tur: 'giris'; r: KmGirisOzeti } | { tur: 'fason'; r: KmFasonOzeti } | { tur: 'hatali'; r: KmHataliOzeti };
export type KayitTuru = 'muayene' | 'fai' | 'giris' | 'lot' | 'hatali' | 'form' | 'belge' | 'emir';
export const TUR_ADI: Readonly<Record<KayitTuru, string>> = {
  muayene: 'Muayene', fai: 'İlk parça (FAI)', giris: 'Giriş kontrolü', lot: 'Lot kararı', hatali: 'Hatalı parça kararı', form: 'Form', belge: 'Belge', emir: 'Eski iş emri',
};
export interface KaliteKaydi {
  id: string; tur: KayitTuru; no: string; ad: string; gun: string; parcaNo: string; parcaAdi: string; emir: string; lot: string; firma: string;
  sonuc: string; sonucAlt: string; ton: RozetTonu; iz: KayitIzi | null; arsiv: boolean; aranan: string; kaynak: KayitKaynagi;
}

const metin = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const birlestir = (...l: unknown[]): string => l.map(metin).filter(Boolean).join(' ');
type Alanlar = Partial<Omit<KaliteKaydi, 'id' | 'tur' | 'aranan' | 'kaynak' | 'no'>> & { no: string };

function satir(tur: KayitTuru, kimlik: string | number, kaynak: KayitKaynagi, a: Alanlar, ek: readonly unknown[] = []): KaliteKaydi {
  const k = { ad: '', gun: '', parcaNo: '', parcaAdi: '', emir: '', lot: '', firma: '', sonuc: '', sonucAlt: '', ton: 'pasif' as const, iz: null, arsiv: false, ...a };
  const kisiler = [k.iz?.acan.ad, k.iz?.duzenleyen?.ad];
  return { ...k, id: `${tur}:${String(kimlik)}`, tur, kaynak, aranan: sadelestir(birlestir(TUR_ADI[tur], k.no, k.ad, k.parcaNo, k.parcaAdi, k.emir, k.lot, k.firma, k.sonuc, k.sonucAlt, ...kisiler, ...ek)) };
}

export type Ozetler = Pick<KmKararOzetleriCevabi, 'girisler' | 'fason' | 'hatalilar'>;
export const OZET_YOK: Ozetler = { girisler: [], fason: [], hatalilar: [] };

const bagliNo = (veri: KmVerisi, b: BelgeKaydi): string => metin(b.bagli?.no) || (b.bagli?.col === 'dev' ? metin(veri.dev.find((d) => d._id === b.bagli?.id)?.kod) : '');
function belgeSonucu(b: BelgeKaydi, simdi: string): { sonuc: string; ton: RozetTonu } {
  if (!b.gecerlilik) return { sonuc: '', ton: 'pasif' };
  if (b.gecerlilik < simdi) return { sonuc: 'Süresi doldu', ton: 'hata' };
  return b.gecerlilik <= new Date(Date.parse(simdi) + 30 * 86_400_000).toISOString().slice(0, 10) ? { sonuc: 'Yaklaşıyor', ton: 'uyari' } : { sonuc: 'Geçerli', ton: 'tamam' };
}

export function kayitlariKur(veri: KmVerisi, ozetler: Ozetler, simdi: string = bugun()): KaliteKaydi[] {
  const firmalar = new Map(veri.sup.map((s) => [s._id, metin(s.ad)]));
  const firma = (id: unknown): string => firmalar.get(metin(id)) ?? '';
  // Uygunsuzluk ve sunucudan özeti gelen kararların 24 ay kuralı kayıtlarınkiyle aynıdır; bunlar yazılınca kapanır.
  const eski = (gun: string): boolean => gun !== '' && gun < ayEkle(simdi, -ARSIV_AYI);
  const karar = (ad: string | null, zaman: string): KayitIzi => ({ acan: { ad, zaman }, duzenleyen: null });
  const l: KaliteKaydi[] = [];
  // Ölçümü süren ve belgesi eksik olan muayene kayıt değil iştir.
  for (const r of veri.insp) {
    if (!kilitliMi('insp', r)) continue;
    const tur = r.tur === 'FAI' ? 'fai' as const : 'muayene' as const;
    l.push(satir(tur, r._id, { tur, r }, {
      no: metin(r.no), ad: tur === 'fai' ? metin(r.faiNeden) : metin(r.tur), gun: metin(r.tarih), parcaNo: metin(r.parcaNo), parcaAdi: metin(r.parcaAdi), emir: metin(r.emir), lot: metin(r.lot), firma: firma(r.tedarikci),
      sonuc: metin(r.sonuc), ton: muayeneTonu(r.sonuc), iz: r._iz ?? null, arsiv: arsivlikMi('insp', r, simdi),
    }, [r.muayeneci, ...(r.chars ?? []).map((c) => veri.dev.find((d) => d._id === c.cihaz)?.kod)]));
  }
  for (const r of veri.lot) {
    if (r.tip === 'reset') continue;
    l.push(satir('lot', r._id, { tur: 'lot', r }, {
      no: metin(r.no), ad: r.yenidenSunum ? 'Yeniden sunum' : '', gun: metin(r.tarih), parcaNo: metin(r.parcaNo), parcaAdi: metin(r.parcaAdi), emir: metin(r.emir), lot: metin(r.lotNo), firma: firma(r.tedarikci),
      sonuc: metin(r.karar), ton: r.karar === 'Kabul' ? 'tamam' : r.karar ? 'hata' : 'pasif', iz: r._iz ?? null, arsiv: arsivlikMi('lot', r, simdi),
    }, [r.muayeneci]));
  }
  for (const r of veri.frm) {
    const d = durumOf(r);
    l.push(satir('form', r._id, { tur: 'form', r }, {
      no: metin(r.kod), ad: metin(r.ad), gun: metin(r.tarih), parcaNo: metin(r.parcaNo), emir: metin(r.emir),
      sonuc: d, sonucAlt: metin(r.sonuc), ton: d === ONAYLANDI ? 'tamam' : d === ONAY_BEKLIYOR ? 'uyari' : 'pasif', iz: r._iz ?? null, arsiv: arsivlikMi('frm', r, simdi),
    }, [r.dolduran]));
  }
  for (const r of veri.belge) {
    const bagli = r.bagli?.col, no = bagliNo(veri, r);
    l.push(satir('belge', r._id, { tur: 'belge', r }, {
      no: metin(r.belgeNo) || metin(r.ad), ad: metin(r.tur), gun: metin(r.tarih), parcaNo: metin(r.parcaNo) || metin(r.bagli?.parcaNo), emir: bagli === 'emir' ? no : '', lot: bagli === 'lot' ? no : '', firma: bagli === 'sup' ? firma(r.bagli?.id) : '',
      ...belgeSonucu(r, simdi), sonucAlt: r.gecerlilik ? trd(r.gecerlilik) : '', iz: r._iz ?? null,
    }, [r.ad, no, r.yukleyen]));
  }
  // Sahibindeki emirle eşleşmeyen eski kendi kayıtları yalnız Arşiv'de okunur.
  for (const r of veri.eskiEmir ?? []) {
    l.push(satir('emir', r._id, { tur: 'emir', r }, { no: metin(r.no), ad: metin(r.tip), gun: metin(r.termin), parcaNo: metin(r.parcaNo), parcaAdi: metin(r.parcaAdi), emir: metin(r.no), firma: metin(r.musteri), sonuc: metin(r.durum), ton: 'pasif', iz: r._iz ?? null, arsiv: true }, [r.proje]));
  }
  for (const r of ozetler.girisler) {
    const gun = tesisGunu(Date.parse(r.kararZaman ?? r.gkkZaman)), s = gkkSonucu(r);
    l.push(satir('giris', r.malKabulSatirId, { tur: 'giris', r }, {
      no: r.gkkNo ?? r.malKabulNo, ad: r.iade ? 'Müşteri iadesi' : 'Mal kabul', gun, parcaNo: metin(r.malzemeKod), parcaAdi: metin(r.malzemeAd), lot: metin(r.partiEtiketi), firma: metin(r.tedarikciAdi) || metin(r.musteriAdi),
      sonuc: sonucMetni({ ...r, durum: 'kapandi' }), ton: s === null ? 'pasif' : GKK_SONUC_TONU[s], arsiv: eski(gun),
      iz: { acan: { ad: r.gkkKisiAd, zaman: r.gkkZaman }, duzenleyen: r.kararZaman === null ? null : { ad: r.kararKisiAd, zaman: r.kararZaman } },
    }, [r.malKabulNo, r.siparisNo, r.ncrNo]));
  }
  for (const [i, r] of ozetler.fason.entries()) {
    const gun = tesisGunu(Date.parse(r.zaman));
    l.push(satir('giris', `fason-${String(r.uretimEmriId)}-${String(r.opNo)}-${r.zaman}-${r.sonuc}-${String(i)}`, { tur: 'fason', r }, {
      no: metin(r.emirNo), ad: `Fason dönüşü, OP ${String(r.opNo)}`, gun, parcaNo: metin(r.parcaNo), parcaAdi: metin(r.parcaAd), emir: metin(r.emirNo),
      sonuc: FASON_SONUC[r.sonuc].ad, ton: FASON_SONUC[r.sonuc].ton, iz: karar(r.kisiAd, r.zaman), arsiv: eski(gun),
    }));
  }
  for (const r of ozetler.hatalilar) {
    const gun = tesisGunu(Date.parse(r.kararZamani));
    l.push(satir('hatali', r.id, { tur: 'hatali', r }, {
      no: metin(r.lotNo) || r.emirNo, ad: `${r.neden}, OP ${String(r.opNo)}`, gun, parcaNo: r.parcaNo, parcaAdi: r.parcaAd, emir: r.emirNo, lot: metin(r.lotNo),
      sonuc: KARAR_ADI[r.karar], ton: KARAR_TONU[r.karar], iz: karar(r.kararKisiAd, r.kararZamani), arsiv: eski(gun),
    }));
  }
  return l.sort((a, b) => b.gun.localeCompare(a.gun) || b.no.localeCompare(a.no, 'tr', { numeric: true }));
}

export const SUZGECLER = ['tumu', 'muayene', 'fai', 'giris', 'lot', 'hatali', 'form', 'belge', 'arsiv'] as const;
export type Suzgec = (typeof SUZGECLER)[number];
export const SUZGEC_ADI: Readonly<Record<Suzgec, string>> = { ...TUR_ADI, tumu: 'Tümü', arsiv: 'Arşiv' };
// Karar özetlerini okuyamayan kişide giriş ve hatalı parça süzgeci yoktur; adresten gelirse Tümü açılır.
export const suzgecOku = (v: string | null, kararGorur: boolean): Suzgec => {
  const s = SUZGECLER.find((x) => x === v) ?? 'tumu';
  return !kararGorur && (s === 'giris' || s === 'hatali') ? 'tumu' : s;
};
export const uyarMi = (k: KaliteKaydi, s: Suzgec): boolean => (s === 'arsiv' ? k.arsiv : !k.arsiv && (s === 'tumu' || k.tur === s));
export const araKayitlarda = (l: readonly KaliteKaydi[], aranan: string): KaliteKaydi[] => {
  const p = sadelestir(aranan).split(' ').filter(Boolean);
  return l.filter((k) => p.every((x) => k.aranan.includes(x)));
};

// Bağlantı kaydı kimliğiyle anar; giriş kontrolü ile hatalı parçanın kimliği sayı olduğundan önekle ayrılır (`giris:12`, `hatali:5`).
export const kayitBul = (l: readonly KaliteKaydi[], kimlik: string): KaliteKaydi | undefined => l.find((k) => k.id === kimlik) ?? l.find((k) => k.kaynak.tur !== 'giris' && k.kaynak.tur !== 'fason' && k.kaynak.tur !== 'hatali' && k.kaynak.r._id === kimlik);

export const emirKaydi = (veri: KmVerisi, no: string): { id: number; no: string; malzemeNo: number | null } | null => {
  const e = no === '' ? undefined : veri.emir.find((x) => x.no === no && /^ue-\d+$/.test(x._id));
  return e === undefined ? null : { id: Number(e._id.slice(3)), no, malzemeNo: e.malzemeNo ?? null };
};
// Yazılan metin bir iş emrinin numarası ya da en az üç son rakamı olarak tek emri gösteriyorsa o emir. Parça no yazmak emir bulmaz.
export function arananEmir(veri: KmVerisi, aranan: string): ReturnType<typeof emirKaydi> {
  const a = sadelestir(aranan).trim();
  if (a === '') return null;
  const emirler = [...new Set(veri.emir.flatMap((e) => (e.no && /^ue-\d+$/.test(e._id) ? [e.no] : [])))];
  const tam = emirler.filter((no) => sadelestir(no) === a);
  const uyan = tam.length > 0 ? tam : /^\d{3,}$/.test(a) ? emirler.filter((no) => sadelestir(no).endsWith(a)) : [];
  return uyan.length === 1 ? emirKaydi(veri, uyan[0]!) : null;
}
export const ayniEmrinKayitlari = (l: readonly KaliteKaydi[], k: KaliteKaydi): KaliteKaydi[] => (k.emir === '' ? [] : l.filter((x) => x.id !== k.id && x.emir === k.emir));
