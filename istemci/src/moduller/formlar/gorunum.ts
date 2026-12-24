import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import type { Oge, OgeTuru, SablonIcerigi, SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import { kosulDegerleri, type Hesap, type HesapKaynagi } from '#paylasilan/sozlesme/formlar-kural.ts';
import { type ALAN_TIPLERI, type BAGLI_KAYNAKLAR, type GIZLILIK_DERECELERI, type HESAP_ISLEMLERI, type KAYIT_DURUMLARI, type SUTUN_TURLERI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { LISTE_OLABILIR } from '#paylasilan/sozlesme/formlar-paket.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

// Öğe türlerinin adı ve simgesi.
export const OGE_BILGISI: Record<OgeTuru, { ad: string; ipucu: string; simge: SimgeAdi }> = {
  alan: { ad: 'Alan', ipucu: 'metin, sayı, tarih, seçim', simge: 'edit' },
  'bagli-alan': { ad: 'Bağlı alan', ipucu: 'firma, malzeme, kişi, iş emri', simge: 'route' },
  'kontrol-maddeleri': { ad: 'Kontrol maddeleri', ipucu: 'Uygun / Uygun değil / UD', simge: 'clipboard-check' },
  'puan-tablosu': { ad: 'Puan tablosu', ipucu: 'ölçüt, ağırlık, eşik', simge: 'chart' },
  tablo: { ad: 'Tablo / ölçüm tablosu', ipucu: 'tolerans dışı RED', simge: 'grid' },
  'faaliyet-tablosu': { ad: 'Faaliyet tablosu', ipucu: 'faaliyet, sorumlu, termin', simge: 'kanban' },
  'sabit-metin': { ad: 'Sabit metin', ipucu: 'talimat, bilgi', simge: 'book' },
  ek: { ad: 'Ek', ipucu: 'dosya, fotoğraf', simge: 'camera' },
  'bolum-basligi': { ad: 'Bölüm başlığı', ipucu: '1. 2. numaralı ara başlık', simge: 'list' },
  'imza-kutulari': { ad: 'İmza kutuları', ipucu: 'hazırlayan, kontrol eden, onaylayan', simge: 'id-card' },
  izgara: { ad: 'Izgara', ipucu: 'birleşik hücreli kâğıt tablosu', simge: 'grid' },
};

export const GIZLILIK_ADI: Record<(typeof GIZLILIK_DERECELERI)[number], string> = { 'tasnif-disi': 'TASNİF DIŞI', 'hizmete-ozel': 'HİZMETE ÖZEL', 'sirket-ozel': 'ŞİRKETE ÖZEL' };

// Kâğıttaki numara: bölüm başlığı üst sırada bir numara alır ("3"); ondan sonraki öğeler o bölümün içinde "3.1", "3.2".
// İlk bölüm başlığından önceki öğeler düz sırayla numaralanır ve bölüm numarası onların ardından gelir, böylece numara tekrarlanmaz.
// Sabit metin, imza kutuları ve ızgara numara almaz. Ekran, doldurma ve PDF aynı numarayı buradan alır.
export function ogeNumaralari(ogeler: readonly Oge[]): (string | null)[] {
  let ust = 0;
  let bolumde = false;
  let no = 0;
  return ogeler.map((o) => {
    if (o.tur === 'bolum-basligi') { ust += 1; bolumde = true; no = 0; return String(ust); }
    if (o.tur === 'sabit-metin' || o.tur === 'imza-kutulari' || o.tur === 'izgara') return null;
    if (!bolumde) { ust += 1; return String(ust); }
    no += 1;
    return `${String(ust)}.${String(no)}`;
  });
}

// Izgaralı formda bölümün adı altındaki parçalarda yinelenir; art arda gelen aynı başlık bir kez görünür (ekran okuyucu yine okur).
export function yinelenenBasliklar(ogeler: readonly Oge[]): boolean[] {
  const izgarali = ogeler.some((o) => o.tur === 'izgara');
  return ogeler.map((o, i) => izgarali && (o.tur === 'izgara' || o.tur === 'sabit-metin' || o.tur === 'tablo') && ogeler[i - 1]?.baslik === o.baslik);
}

// Yarım alan (iki sütunlu düzen) yalnız alan ve bağlı alanda vardır.
export const yarimMi = (o: Oge): boolean => (o.tur === 'alan' || o.tur === 'bagli-alan') && o.yarim === true;

export const ALAN_TIPI_ADI: Record<(typeof ALAN_TIPLERI)[number], string> = {
  metin: 'Kısa metin', 'cok-satir': 'Çok satırlı metin', sayi: 'Sayı', tarih: 'Tarih', saat: 'Saat', secim: 'Seçim', coklu: 'Çoklu seçim', 'evet-hayir': 'Evet / Hayır',
};
export const KAYNAK_ADI: Record<(typeof BAGLI_KAYNAKLAR)[number], string> = {
  kisi: 'Kişi', firma: 'Firma (müşteri, tedarikçi)', 'is-emri': 'İş emri', malzeme: 'Malzeme', istasyon: 'İstasyon', 'olcu-aleti': 'Ölçü aleti',
};
export const SUTUN_TURU_ADI: Record<(typeof SUTUN_TURLERI)[number], string> = {
  metin: 'Metin', sayi: 'Sayı', tarih: 'Tarih', nominal: 'Nominal', 'alt-tolerans': 'Alt tolerans', 'ust-tolerans': 'Üst tolerans', olculen: 'Ölçülen',
};

export const HESAP_ADI: Record<(typeof HESAP_ISLEMLERI)[number], string> = {
  topla: 'Toplam', ortalama: 'Ortalama', cikar: 'Fark (birinci − ikinci)', carp: 'Çarpım', bol: 'Bölüm (birinci ÷ ikinci)', yuzde: 'Yüzde (birinci ÷ ikinci)',
};
const adi = (ogeler: readonly Oge[], anahtar: string): string => ogeler.find((o) => o.anahtar === anahtar)?.baslik ?? 'silinen alan';

// Koşul ve hesap kuran, dolduran ve kâğıda bakan için aynı cümleyle yazar.
export function kosulMetni(o: Oge, ogeler: readonly Oge[]): string | null {
  if (o.kosul == null || o.kosul.degerler.length === 0) return null;
  const { oge, degerler } = o.kosul;
  const kaynak = ogeler.find((x) => x.anahtar === oge);
  const ad = `"${adi(ogeler, oge)}"`;
  if (kaynak?.tur === 'kontrol-maddeleri') return `Yalnız ${ad} listesinde uygun olmayan varsa`;
  if (kaynak?.tur === 'tablo') return `Yalnız ${ad} tablosunda RED varsa`;
  const adlar = new Map(kaynak === undefined ? [] : kosulDegerleri(kaynak).map((d) => [d.deger, d.ad]));
  return `Yalnız ${ad} ${degerler.map((d) => adlar.get(d) ?? d).join(' ya da ')} ise`;
}
export function hesapMetni(h: Hesap, ogeler: readonly Oge[]): string {
  const ad = (k: HesapKaynagi) => (k.sutun === null ? adi(ogeler, k.oge) : `${adi(ogeler, k.oge)} tablosunda ${k.sutun}`);
  const toplam = (k: HesapKaynagi) => (k.sutun === null ? ad(k) : `${ad(k)} toplamı`);
  const l = h.kaynaklar;
  switch (h.islem) {
    case 'topla': return l.map(toplam).join(' + ');
    case 'ortalama': return `${l.map(ad).join(', ')} ortalaması`;
    case 'cikar': return l.map(toplam).join(' − ');
    case 'carp': return l.map(toplam).join(' × ');
    case 'bol': return l.map(toplam).join(' ÷ ');
    case 'yuzde': return `${l.map(toplam).join(' ÷ ')} × 100`;
  }
}

let sayac = 0;
// Anahtar cevabı öğeye bağlar; yeni öğeye tekil ve değişmeyen bir anahtar verilir.
export const yeniAnahtar = (): string => `o${Date.now().toString(36)}-${String((sayac += 1))}`;

export function bosOge(tur: OgeTuru): Oge {
  const ortak = { anahtar: yeniAnahtar(), baslik: OGE_BILGISI[tur].ad, ipucu: null };
  switch (tur) {
    case 'alan': return { ...ortak, tur, tip: 'metin', zorunlu: false, birim: null, secenekler: [] };
    case 'bagli-alan': return { ...ortak, tur, kaynak: 'firma', zorunlu: false };
    case 'kontrol-maddeleri': return { ...ortak, tur, maddeler: ['Yeni madde'], udVar: true };
    case 'puan-tablosu': return { ...ortak, tur, olcutler: [{ ad: 'Yeni ölçüt', agirlik: 1 }], olcek: 5, esik: null };
    case 'tablo': return { ...ortak, tur, sutunlar: [{ ad: 'Açıklama', tur: 'metin' }], satirEnCok: 50 };
    case 'faaliyet-tablosu': return { ...ortak, tur };
    case 'sabit-metin': return { ...ortak, tur, metin: 'Bilgi metni' };
    case 'ek': return { ...ortak, tur, enCok: 3 };
    case 'bolum-basligi': return { ...ortak, tur, baslik: 'Yeni bölüm' };
    case 'imza-kutulari': return { ...ortak, tur, baslik: 'İmzalar', roller: ['Hazırlayan', 'Kontrol eden', 'Onaylayan'] };
    case 'izgara': return { ...ortak, tur, satir: 2, sutun: 2, hucreler: [] };
  }
}

// Ölçüm tablosu kalıbı: tasarlayıcıda tek düğmeyle gelir.
export const OLCUM_SUTUNLARI = [
  { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' },
  { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
] as const;

export function ogeOzeti(o: Oge): string {
  switch (o.tur) {
    case 'alan': return `${ALAN_TIPI_ADI[o.tip]}${o.hesap != null ? ' · hesaplanır' : o.zorunlu ? ' · zorunlu' : ''}${o.birim ? ` · ${o.birim}` : ''}`;
    case 'bagli-alan': return `${KAYNAK_ADI[o.kaynak]}${o.zorunlu ? ' · zorunlu' : ''}`;
    case 'kontrol-maddeleri': return `${String(o.maddeler.length)} madde · Uygun / Uygun değil${o.udVar ? ' / UD' : ''}`;
    case 'puan-tablosu': return `${String(o.olcutler.length)} ölçüt · 1-${String(o.olcek)}${o.esik === null ? '' : ` · eşik ${String(o.esik)}`}`;
    case 'tablo': return o.sutunlar.map((s) => s.ad).join(' · ');
    case 'faaliyet-tablosu': return 'Faaliyet · sorumlu · termin · durum';
    case 'sabit-metin': return o.metin.length > 60 ? `${o.metin.slice(0, 60)}…` : o.metin;
    case 'ek': return `En çok ${String(o.enCok)} dosya${o.zorunlu === true ? ' · zorunlu' : ''}`;
    case 'bolum-basligi': return 'Ara başlık';
    case 'imza-kutulari': return o.roller.join(' · ');
    case 'izgara': return `${String(o.satir)} satır · ${String(o.sutun)} sütun`;
  }
}

export const tarihMetni = (iso: string | null): string => {
  if (iso === null) return '—';
  const [y, a, g] = iso.slice(0, 10).split('-');
  return `${g ?? ''}.${a ?? ''}.${y ?? ''}`;
};

export const kucukHarf = (m: string): string => m.toLocaleLowerCase('tr');

export const SABLON_DURUMU: Record<SablonOzeti['durum'], { ad: string; ton: RozetTonu; zaten: string }> = {
  taslak: { ad: 'Taslak', ton: 'uyari', zaten: 'Zaten taslak' }, yayinda: { ad: 'Yayında', ton: 'tamam', zaten: 'Zaten yayında' }, arsiv: { ad: 'Arşivde', ton: 'pasif', zaten: 'Arşivde' },
};

export const listeOlabilir = (s: SablonOzeti): boolean => (s.tasarim?.bosHucre ?? 0) > LISTE_OLABILIR;

// Topluca yayımlamada formu taslak bırakan neden; yoksa null. Revizyon tarihi uydurulmaz, kişisel bilgi onaylayansız açılmaz.
export function yayimEngeli(s: SablonOzeti, onaylayanSecildi: boolean): string | null {
  if (s.durum !== 'taslak' || s.tasarim === undefined) return 'Taslak değil.';
  if (s.tasarim.asilRevNo === null || s.tasarim.asilRevTarihi === null) return 'Kâğıttaki revizyon no ya da tarihi yok; formu açıp yayımlayın.';
  if (listeOlabilir(s)) return `Liste olabilir (${String(s.tasarim.bosHucre)} boş hücre); formu açıp yayımlayın.`;
  if (s.tasarim.kisisel && !s.tasarim.onaylayanVar && !onaylayanSecildi) return 'Kişisel bilgi var; kim onaylar seçin.';
  return null;
}

export const KAYIT_DURUMU: Record<(typeof KAYIT_DURUMLARI)[number], { ad: string; ton: RozetTonu }> = {
  taslak: { ad: 'Taslak', ton: 'pasif' },
  'onay-bekliyor': { ad: 'Onay bekliyor', ton: 'uyari' },
  'geri-gonderildi': { ad: 'Geri gönderildi', ton: 'hata' },
  onaylandi: { ad: 'Onaylandı', ton: 'tamam' },
};

// Zaman damgasını gün.ay.yıl saat:dakika yazar (tesis saati sunucudan metin olarak gelir).
export const zamanMetni = (iso: string | null): string => (iso === null ? '—' : `${tarihMetni(iso)} ${iso.slice(11, 16)}`);

type BagliKaynak = (typeof BAGLI_KAYNAKLAR)[number];

export interface BagliSecenegi { id: number; ad: string; aciklama: string | null }
interface SahipSecimi { sonuclar: readonly { id: number; kod: string; ad: string; aktif: boolean }[] }

// Malzeme ve iş emri katman kuralı yüzünden (ADR 0006) formlar sunucusundan okunamaz: sahibinin seçim ucundan, yalnız kod ve
// adla gelir (4016-3 b). Öbür kaynaklar formun kendi ucundan: o uç dolduranın taslağını ve öğenin kaynağını denetler.
const SAHIP_UCU: Partial<Record<BagliKaynak, string>> = { malzeme: '/malzemeler/secim-ara', 'is-emri': '/uretim-emirleri/secim-ara' };

export function bagliAdresi(kaynak: BagliKaynak, kayitId: number, oge: string, metin: string): string {
  const q = encodeURIComponent(metin.trim());
  const sahip = SAHIP_UCU[kaynak];
  return sahip === undefined ? `/formlar/kayitlar/${String(kayitId)}/secim-ara?oge=${encodeURIComponent(oge)}&q=${q}` : `${sahip}?q=${q}`;
}

// Kayda yazılan ad seçim anındaki kopyadır. Malzemede kod tek başına okunmaz, ad eklenir; iş emrinde emir no yeter.
export function bagliSecenekleri(kaynak: BagliKaynak, cevap: unknown): BagliSecenegi[] {
  if (SAHIP_UCU[kaynak] === undefined) return (cevap as { sonuclar: BagliSecenegi[] }).sonuclar;
  return (cevap as SahipSecimi).sonuclar.map((s) => {
    if (kaynak === 'malzeme') return { id: s.id, ad: `${s.kod} ${s.ad}`.trim().slice(0, 200), aciklama: s.aktif ? null : 'Pasif' };
    const parcalar = [s.ad.trim(), s.aktif ? '' : 'Kapalı'].filter((p) => p !== '');
    return { id: s.id, ad: s.kod, aciklama: parcalar.length > 0 ? parcalar.join(' · ') : null };
  });
}

// 4102-3: sonraki rev no son revizyonun bir fazlası, en az iki hane ("00", "01", ... "10"). İlk yayın "00".
// Son rev no sayı değilse öneri verilmez; kullanıcı yazar.
export function siradakiRevNo(revizyonlar: readonly { revNo: string }[]): string {
  const son = revizyonlar[0]?.revNo.trim();
  if (son === undefined) return '00';
  if (!/^\d+$/.test(son)) return '';
  return String(Number(son) + 1).padStart(Math.max(2, son.length), '0');
}

// 4102-3: iki içerik arasındaki fark öğe anahtarına göre: eklenen, çıkan, değişen; gizlilik derecesi ayrı satır.
export interface RevizyonFarki { tur: 'eklendi' | 'cikti' | 'degisti'; baslik: string }
export function revizyonFarki(eski: SablonIcerigi, yeni: SablonIcerigi): RevizyonFarki[] {
  const fark: RevizyonFarki[] = [];
  if ((eski.gizlilik ?? null) !== (yeni.gizlilik ?? null)) fark.push({ tur: 'degisti', baslik: 'Gizlilik derecesi' });
  const eskiler = new Map(eski.ogeler.map((o) => [o.anahtar, o]));
  const yeniler = new Map(yeni.ogeler.map((o) => [o.anahtar, o]));
  for (const o of yeni.ogeler) {
    const e = eskiler.get(o.anahtar);
    if (e === undefined) fark.push({ tur: 'eklendi', baslik: o.baslik });
    else if (JSON.stringify(e) !== JSON.stringify(o)) fark.push({ tur: 'degisti', baslik: o.baslik });
  }
  for (const o of eski.ogeler) if (!yeniler.has(o.anahtar)) fark.push({ tur: 'cikti', baslik: o.baslik });
  const sira = (a: readonly string[]) => a.join('\u0000');
  if (sira(eski.ogeler.filter((o) => yeniler.has(o.anahtar)).map((o) => o.anahtar)) !== sira(yeni.ogeler.filter((o) => eskiler.has(o.anahtar)).map((o) => o.anahtar))) {
    fark.push({ tur: 'degisti', baslik: 'Öğe sırası' });
  }
  return fark;
}

export const FARK_ADI: Record<RevizyonFarki['tur'], string> = { eklendi: 'Eklendi', cikti: 'Çıkarıldı', degisti: 'Değişti' };
const OZET_EN_COK = 500;
// Yayımlama penceresinin "Ne değişti" önerisi. Sığmayan liste kesilmez, sayıya iner.
export function farkOzeti(eski: SablonIcerigi, yeni: SablonIcerigi): string {
  const fark = revizyonFarki(eski, yeni);
  const turler = (['eklendi', 'degisti', 'cikti'] as const).map((t) => [t, fark.filter((f) => f.tur === t)] as const).filter(([, f]) => f.length > 0);
  const uzun = turler.map(([t, f]) => `${FARK_ADI[t]}: ${f.map((x) => x.baslik).join(', ')}.`).join(' ');
  return uzun.length <= OZET_EN_COK ? uzun : turler.map(([t, f]) => `${FARK_ADI[t]}: ${String(f.length)} alan.`).join(' ');
}
