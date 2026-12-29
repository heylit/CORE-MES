import type { Islem } from '#paylasilan/islemler.ts';
import type { PlanlanabilirlikCevabi } from '#paylasilan/sozlesme/plan.ts';
import { NEDEN_DUZELTME_YERI, type DuzeltmeYeri, type PlanlanamamaNedeni } from '#paylasilan/sozlesme/planlanamama-sabitleri.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';

// Planlanamayan emirlerin saf kuralları (2779, 2781): kontrolleri sunucu ölçer (2780 ile aynı kurallar); ekran yalnız adlandırır, kök
// nedenleri sayar, öncül zincirini katlar ve düzeltme yerini sayfa adresine çevirir.

export type Emir = PlanlanabilirlikCevabi['emirler'][number];
export type Adim = Emir['adimlar'][number];
export type Kontrol = Adim['kontroller'][number];

// Kontrol satırının adı (soru biçiminde değil, neyin ölçüldüğü). Kod listesi sözleşmedendir; eksik ad tip hatasıdır.
export const KONTROL_ADLARI: Readonly<Record<PlanlanamamaNedeni, string>> = {
  'sure-bos': 'Adım süresi',
  'istasyon-yok': 'Rotada istasyon',
  'istasyon-pasif': 'İstasyon kullanımda',
  'makine-yok': 'İstasyonda aktif makine',
  'makine-pasif': 'Seçili makine kullanımda',
  'kisi-pasif': 'Seçili kişi kullanımda',
  'yetkin-kisi-yok': 'İstasyonda yetkin kişi',
  'kisi-vardiyasiz': 'Yetkin kişinin vardiyası',
  'takvim-yok': 'Tezgâhın vardiya takvimi',
  'insanli-makine': 'İnsanlı istasyonda makine seçimi',
  malzeme: 'Malzeme ufukta',
  oncul: 'Önceki adım',
  ufuk: 'Ufuk ve kapasite',
  'rotada-yok': 'Adım emrin rotasında',
  bolunmus: 'Bölünmüş iş',
  'elle-sirali': 'Elle sıralı iş',
  'ek-adaysiz': 'Ek adımın tezgâhı',
  'bagli-parti': 'Bağlı parti',
  'yetki-disi': 'Kaynak yetkinizde',
  'emir-beklemede': 'Emir bekletilmemiş',
  'hedef-yok': 'Adımın hedef adedi',
  'is-merkezi-kapali': 'İş merkezinin açık vardiyası',
  'is-emri-yok': 'Adımın iş emri',
  bilinmiyor: 'Diğer',
};

// Üst özetin ve kök sütununun kısa adı: eksik olan şey.
export const NEDEN_ADLARI: Readonly<Record<PlanlanamamaNedeni, string>> = {
  'sure-bos': 'Süre boş',
  'istasyon-yok': 'İstasyon seçilmemiş',
  'istasyon-pasif': 'İstasyon pasif',
  'makine-yok': 'Aktif makine yok',
  'makine-pasif': 'Makine pasif',
  'kisi-pasif': 'Kişi pasif',
  'yetkin-kisi-yok': 'Yetkin kişi yok',
  'kisi-vardiyasiz': 'Kişi vardiyası yok',
  'takvim-yok': 'Tezgâh takvimi yok',
  'insanli-makine': 'İnsanlı istasyonda makine',
  malzeme: 'Malzeme yok',
  oncul: 'Başka işi bekliyor',
  ufuk: 'Ufukta yer yok',
  'rotada-yok': 'Rotada yok',
  bolunmus: 'Bölünmüş iş',
  'elle-sirali': 'Elle sıralı iş',
  'ek-adaysiz': 'Ek adımın tezgâhı yok',
  'bagli-parti': 'Bağlı parti bekliyor',
  'yetki-disi': 'Yetki dışı kaynak',
  'emir-beklemede': 'Emir beklemede',
  'hedef-yok': 'İşlenecek parça yok',
  'is-merkezi-kapali': 'İş merkezinde vardiya yok',
  'is-emri-yok': 'İş emri yok',
  bilinmiyor: 'Neden ölçülemedi',
};

export const DURUM_GOSTERIMI: Readonly<Record<Kontrol['durum'], { ad: string; simge: SimgeAdi; ton: RozetTonu }>> = {
  tamam: { ad: 'Tamam', simge: 'check', ton: 'tamam' },
  eksik: { ad: 'Eksik', simge: 'x', ton: 'hata' },
  olculemedi: { ad: 'Ölçülemedi', simge: 'help', ton: 'pasif' },
};

// Kök neden: emrin zincir dışı (öncül olmayan) adımları. Öncül bekleyen adımın kökü zincirin başındaki adımdadır, sayılmaz; ama emrin
// hiçbir adımı kök değilse ve zincir emrin dışında başlıyorsa (başka emir ya da bilinmeyen öncül) emrin nedeni 'oncul'dur.
export function kokAdimlar(e: Emir): Adim[] {
  const kok = e.adimlar.filter((a) => a.kok !== null && a.kok !== 'oncul');
  return kok.length > 0 ? kok : e.adimlar.filter((a) => a.kok === 'oncul' && (baskaEmir(a, e.emirNo) !== null || a.bekledigiOp === null));
}

export interface OzetSatiri { kod: PlanlanamamaNedeni; emir: number; adim: number }
// Üst özet (2781 2/2 a): neden türü başına kaç emir ve kaç adım. Bir emir birden çok türde sayılabilir; en çok emri etkileyen önce.
export function ozet(emirler: readonly Emir[]): OzetSatiri[] {
  const s = new Map<PlanlanamamaNedeni, { emir: Set<number>; adim: number }>();
  for (const e of emirler) {
    for (const a of kokAdimlar(e)) {
      const kod = a.kok as PlanlanamamaNedeni;
      const x = s.get(kod) ?? { emir: new Set<number>(), adim: 0 };
      x.emir.add(e.uretimEmriId);
      x.adim += 1;
      s.set(kod, x);
    }
  }
  return [...s].map(([kod, x]) => ({ kod, emir: x.emir.size, adim: x.adim }))
    .sort((a, b) => b.emir - a.emir || b.adim - a.adim || NEDEN_ADLARI[a.kod].localeCompare(NEDEN_ADLARI[b.kod], 'tr'));
}

export function emirNedenleri(e: Emir): PlanlanamamaNedeni[] {
  return [...new Set(kokAdimlar(e).map((a) => a.kok as PlanlanamamaNedeni))];
}

export function suzgeceUyar(e: Emir, kod: PlanlanamamaNedeni | null): boolean {
  return kod === null || kokAdimlar(e).some((a) => a.kok === kod);
}

// Adımlar ekranda iki türdür: kendi eksiği olan (kontrolleriyle) ve zincirde bekleyen (kök adıma göre tek satırda toplanır).
// bekledigiEmirNo aynı emirde emrin kendi numarasıdır (bağlı partide öteki emrin, rota sekmesinde null; Mimar 2779-2780): yalnız başka
// emrin numarası satıra yazılır.
const baskaEmir = (a: Adim, emirNo: string | null): string | null => (a.bekledigiEmirNo === null || a.bekledigiEmirNo === emirNo ? null : a.bekledigiEmirNo);

export type AdimSatiri = { tur: 'kok'; adim: Adim } | { tur: 'zincir'; bekledigiEmirNo: string | null; bekledigiOp: number | null; oplar: number[] };
export function adimSatirlari(adimlar: readonly Adim[], emirNo: string | null): AdimSatiri[] {
  const sirali = [...adimlar].sort((a, b) => a.opNo - b.opNo);
  const zincir = new Map<string, number[]>();
  const sonuc: AdimSatiri[] = [];
  for (const a of sirali) {
    if (a.kok === 'oncul') {
      const bekledigiEmirNo = baskaEmir(a, emirNo);
      const anahtar = `${bekledigiEmirNo ?? ''}|${String(a.bekledigiOp)}`;
      const l = zincir.get(anahtar);
      if (l) { l.push(a.opNo); continue; }
      const yeni = [a.opNo];
      zincir.set(anahtar, yeni);
      sonuc.push({ tur: 'zincir', bekledigiEmirNo, bekledigiOp: a.bekledigiOp, oplar: yeni });
    } else {
      sonuc.push({ tur: 'kok', adim: a });
    }
  }
  return sonuc;
}

export function zincirMetni(s: Extract<AdimSatiri, { tur: 'zincir' }>): string {
  const op = s.oplar.length === 1 ? `OP ${String(s.oplar[0])}` : `OP ${s.oplar.join(', ')}`;
  if (s.bekledigiEmirNo !== null) return `${op}: ${s.bekledigiEmirNo}${s.bekledigiOp === null ? '' : ` OP ${String(s.bekledigiOp)}`} bekleniyor`;
  return s.bekledigiOp === null ? `${op}: önceki adım yerleşmedi` : `${op}: OP ${String(s.bekledigiOp)} düzelince yerleşir`;
}

// Rota sekmesi: eksik kontrolü olan adımlar (rota cevabı bütün adımları verir).
export function eksikAdimlar(adimlar: readonly Adim[]): Adim[] {
  return adimlar.filter((a) => a.kontroller.some((k) => k.durum === 'eksik'));
}

// Düzeltme yerinin adresi ve o sayfayı açma işlemi. Reçete ve Rota bölümleri ürün seçili açılabilir (`?kayit=`).
export interface Gecis { yol: string; islem: Islem; baslik: string; urunlu: boolean }
const RR = (yol: string, baslik: string, urunlu = false): Gecis => ({ yol: `/recete-rota/${yol}`, islem: 'sayfa.recete-rota', baslik, urunlu });
const GECISLER: Readonly<Record<DuzeltmeYeri, Gecis>> = {
  sureler: RR('sureler', 'Süreler'),
  kaynaklar: { yol: '/istasyonlar', islem: 'sayfa.istasyonlar', baslik: 'İstasyonlar', urunlu: false },
  'urun-rotalar': RR('schema', 'Ürün ve rotalar', true),
  stok: { yol: '/stok/malzemeler', islem: 'sayfa.stok', baslik: 'Stok', urunlu: false },
  'vardiya-personel': { yol: '/vardiya/personel', islem: 'sayfa.vardiya', baslik: 'Vardiya başına personel', urunlu: false },
  vardiyalar: { yol: '/vardiya', islem: 'sayfa.vardiya', baslik: 'Vardiyalar ve tatiller', urunlu: false },
  'plan-ayarlari': { yol: '/plan/ayarlar?yer=motor', islem: 'plan.planlama-oku', baslik: 'Motor ayarları', urunlu: false },
  plan: { yol: '/plan', islem: 'plan.planlama-oku', baslik: 'Planlama Kokpiti', urunlu: false },
};
// Hedefi kişi olan nedenin yeri kişinin kartı, istasyonun kişileri olanınki Personel, yetkin kişi eksiğininki Yetkinlik sayfasıdır.
const personel = (kisi?: number): Gecis => ({ yol: `/istasyonlar/personel${kisi === undefined ? '' : `?kisi=${String(kisi)}`}`, islem: 'sayfa.istasyonlar', baslik: kisi === undefined ? 'Personel' : 'Kişi kartı', urunlu: false });
export function gecis(kod: PlanlanamamaNedeni, hedef: Kontrol['hedef'] = null): Gecis | null {
  if (hedef?.tur === 'kisi') return personel(hedef.id);
  if (kod === 'kisi-vardiyasiz' && hedef?.tur === 'istasyon') return personel();
  if (kod === 'yetkin-kisi-yok') return { yol: '/istasyonlar/yetkinlik', islem: 'sayfa.istasyonlar', baslik: 'Yetkinlik', urunlu: false };
  const yer: DuzeltmeYeri | null = NEDEN_DUZELTME_YERI[kod];
  return yer === null ? null : GECISLER[yer];
}

// Düğmenin gittiği adres: ürünlü geçişte ürün seçili açılır.
export const gecisAdresi = (g: Gecis, urunId: number | null): string => (g.urunlu && urunId !== null ? `${g.yol}?kayit=${String(urunId)}` : g.yol);
