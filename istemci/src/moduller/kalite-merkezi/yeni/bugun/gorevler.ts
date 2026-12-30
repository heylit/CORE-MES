import { butunAnahtarlar, DURDURULDU } from '../aql.ts';
import { sayiMetni, trd } from '../bicim.ts';
import { devDurumu, gunKaldi, karantina } from '../kurallar.ts';
import { KAPALI } from '../sabitler.ts';
import { OLCU_ALETLERI_YOLU, STUDYO_YOLU } from '../sekmeler.ts';
import type { FormKaydi, KmGecis, KmGorunum } from '../tipler.ts';
import { acikOlaySayisi, olaylariKur } from '../uygunsuzluk/asama.ts';
import type { KmVerisi } from '../veri.ts';
import type { KategoriAnahtari } from './kategoriler.ts';

export type GorevEylemi =
  | { tur: 'gorunum'; gorunum: KmGorunum; gecis?: KmGecis }
  | { tur: 'yol'; yol: string }
  | { tur: 'formOnayi'; kayit: FormKaydi };

// Öncelik uygulamadakiyle aynıdır: 0 en acil (kırmızı), 1 acil (sarı), 4 hazırlık.
export interface Gorev {
  oncelik: number;
  grup: string;
  // 4644: Kalite işleri tablosunun kategorisi (çip süzgeci).
  kategori: KategoriAnahtari;
  // Kategorinin içindeki iş türü (Geçersiz, Yaklaşıyor ...); yoksa boş.
  altTur?: string;
  baslik: string;
  alt: string;
  eylemMetni: string;
  eylem: GorevEylemi;
  // 4591: Bugün tablosunun sütunları; bilinmeyen alan boştur (uydurulmaz).
  kayit?: string;
  parca?: string;
  lot?: string;
  miktar?: string;
  kisi?: string;
  tarih?: string;
  // Bekleme (pozitif) ya da termine kalan gün (negatif: geçti); yoksa boş.
  gun?: number;
  gunEtiketi?: string;
}
const dolu1 = (v: unknown): string | undefined => { const m = String(v ?? '').trim(); return m === '' ? undefined : m; };

export const yarimMi = (i: { adimli?: boolean; sonuc?: string }): boolean => !!i.adimli && i.sonuc === 'Devam ediyor';

const dolu = (v: unknown): boolean => String(v ?? '').trim() !== '';

// Form onayı mühendis işidir; onaylayamayan kişi aynı satırda kaydı görüntüler. Yazamayan kişiye NCR açtıran eylem verilmez:
// form onda açılmaz, satır yalnız ilgili görünüme götürür.
export function bugunGorevleri(veri: KmVerisi, onaylayabilir: boolean, yazabilir = true): Gorev[] {
  const T: Gorev[] = [];
  for (const i of veri.insp.filter(yarimMi)) {
    const kar = i.chars ?? [];
    const olculen = kar.filter((c) => (c.olcumler ?? [c.olcum]).every(dolu)).length;
    T.push({
      oncelik: 1, grup: 'Yarım kalan ölçümler', kategori: 'olcum', altTur: 'Yarım kaldı', baslik: `${i.parcaNo ?? ''}: ${i.no ?? ''} ${i.tur ?? ''}`,
      alt: `${String(olculen)}/${String(kar.length)} ölçüldü | ${i.muayeneci ?? ''} | ${trd(i.tarih)}`,
      eylemMetni: 'Devam et', eylem: { tur: 'yol', yol: STUDYO_YOLU },
      kayit: dolu1(i.no), parca: dolu1(i.parcaNo), lot: dolu1(i.lot), miktar: `${String(olculen)}/${String(kar.length)} ölçüldü`, kisi: dolu1(i.muayeneci), tarih: dolu1(i.tarih),
    });
  }
  for (const q of karantina(veri)) {
    T.push({
      oncelik: q.ton === 'kotu' ? 0 : 2, grup: 'Karar bekleyen ürünler', kategori: 'urun-karari', baslik: `${q.parcaNo}: ${q.baslik}`,
      alt: `${q.ref}${q.lot ? ` | lot ${q.lot}` : ''} | ${sayiMetni(q.miktar)} adet | ${String(q.yas)} gündür bekliyor`,
      kayit: dolu1(q.ref), parca: dolu1(q.parcaNo), lot: dolu1(q.lot), miktar: `${sayiMetni(q.miktar)} adet`, gun: q.yas, gunEtiketi: `${String(q.yas)} gün bekliyor`,
      ...(yazabilir
        ? { eylemMetni: q.eylem, eylem: { tur: 'gorunum', gorunum: q.hedef, gecis: q.gecis } }
        : { eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: q.hedef } }),
    });
  }
  for (const c of veri.capa) {
    const k = c.durum === KAPALI ? null : gunKaldi(c.termin);
    if (k === null || k > 7) continue;
    T.push({
      oncelik: k < 0 ? 0 : 3, grup: 'Düzeltici faaliyetler', kategori: 'dof', baslik: `${c.no ?? ''}: ${c.baslik ?? ''}`,
      alt: k < 0 ? `Termin ${String(-k)} gün geçti | ${c.sorumlu ?? ''}` : `Termine ${String(k)} gün | ${c.sorumlu ?? ''}`,
      kayit: dolu1(c.no), kisi: dolu1(c.sorumlu), tarih: dolu1(c.termin), gun: -k, gunEtiketi: k < 0 ? `Termin ${String(-k)} gün geçti` : `Termine ${String(k)} gün`,
      eylemMetni: 'Aç', eylem: { tur: 'gorunum', gorunum: 'dof', gecis: { ac: c._id } },
    });
  }
  for (const d of veri.dev) {
    if (d.kullanimDisi) continue;
    const s = devDurumu(d);
    const ad = `${d.kod ?? ''} ${d.ad ?? ''}`;
    const eylem: GorevEylemi = { tur: 'yol', yol: d.aletId === undefined ? OLCU_ALETLERI_YOLU : `${OLCU_ALETLERI_YOLU}?alet=${String(d.aletId)}&form=kalibrasyon` };
    if (s.ton === 'kotu') T.push({ oncelik: 1, grup: 'Ölçüm cihazları', kategori: 'kalibrasyon', altTur: 'Geçersiz', baslik: ad, alt: 'Kalibrasyonu geçersiz, ölçümde kullanılamaz', eylemMetni: 'Kalibrasyon kaydet', eylem, kayit: dolu1(d.kod), gunEtiketi: 'Geçersiz' });
    else if (s.ton === 'uyari') T.push({ oncelik: 4, grup: 'Ölçüm cihazları', kategori: 'kalibrasyon', altTur: 'Yaklaşıyor', baslik: ad, alt: `Kalibrasyona ${String(s.kalan ?? '')} gün`, eylemMetni: 'Kalibrasyon kaydet', eylem, kayit: dolu1(d.kod), ...(s.kalan === undefined || s.kalan === null ? {} : { gun: -s.kalan, gunEtiketi: `${String(s.kalan)} gün kaldı` }) });
  }
  for (const r of veri.frm.filter((x) => x.durum === 'Onay bekliyor')) {
    T.push({
      oncelik: 3, grup: 'Onay bekleyen formlar', kategori: 'form', baslik: `${r.kod ?? ''} ${r.ad ?? ''}`, alt: `${trd(r.tarih)} | ${r.dolduran ?? ''}`,
      kayit: dolu1(r.kod), kisi: dolu1(r.dolduran), tarih: dolu1(r.tarih),
      ...(onaylayabilir
        ? { eylemMetni: 'Onayla', eylem: { tur: 'formOnayi', kayit: r } }
        : { eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'formlar', gecis: { ac: r._id } } }),
    });
  }
  for (const d of veri.cizim.filter((x) => !(x.balonlar ?? []).length)) {
    T.push({
      oncelik: 4, grup: 'Hazırlık', kategori: 'hazirlik', baslik: `${d.parcaNo ?? ''}: ${d.dosyaTip === 'step' ? '3D model' : 'teknik resim'} balonlanmamış`, alt: d.dosyaAdi ?? '',
      eylemMetni: 'Balonla', eylem: { tur: 'yol', yol: STUDYO_YOLU }, parca: dolu1(d.parcaNo),
    });
  }
  for (const b of veri.belge) {
    const k = gunKaldi(b.gecerlilik);
    if (k === null || k > 30) continue;
    T.push({
      oncelik: k < 0 ? 1 : 4, grup: 'Belgeler ve sertifikalar', kategori: 'belge', baslik: `${b.tur ?? ''}: ${b.belgeNo || b.ad || ''}`,
      alt: k < 0 ? `Süresi ${String(-k)} gün önce doldu` : `${String(k)} gün içinde doluyor`,
      kayit: dolu1(b.belgeNo), tarih: dolu1(b.gecerlilik), gun: -k, gunEtiketi: k < 0 ? `${String(-k)} gün önce doldu` : `${String(k)} gün kaldı`,
      eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'belgeler', gecis: { ac: b._id } },
    });
  }
  for (const { son, s } of butunAnahtarlar(veri.lot)) {
    if (s.st !== DURDURULDU) continue;
    T.push({
      oncelik: 1, grup: 'Lot kabul', kategori: 'lot-kabul', baslik: `${son.parcaNo ?? ''}: kabul muayenesi durduruldu`, alt: s.sonraki, parca: dolu1(son.parcaNo),
      eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'lot-kabul' },
    });
  }
  // Sıralama kararlıdır: aynı öncelikte ekleme sırası (uygulamadaki grup sırası) korunur.
  return T.sort((a, b) => a.oncelik - b.oncelik);
}

export interface GorevGrubu {
  grup: string;
  oncelik: number;
  gorevler: Gorev[];
}

// Grup, içindeki en acil görevin önceliğiyle sıralanır; grup içi sıra görev sırasıdır.
export function gruplara(gorevler: readonly Gorev[]): GorevGrubu[] {
  const gruplar: GorevGrubu[] = [];
  for (const g of gorevler) {
    let grup = gruplar.find((x) => x.grup === g.grup);
    if (!grup) { grup = { grup: g.grup, oncelik: g.oncelik, gorevler: [] }; gruplar.push(grup); }
    grup.gorevler.push(g);
    grup.oncelik = Math.min(grup.oncelik, g.oncelik);
  }
  return gruplar.sort((a, b) => a.oncelik - b.oncelik);
}

export interface BugunOzeti {
  acikNcr: number;
  karantinada: number;
  yarim: number;
  gecersizCihaz: number;
}

export function bugunOzeti(veri: KmVerisi): BugunOzeti {
  return {
    acikNcr: acikOlaySayisi(olaylariKur(veri)).n,
    karantinada: karantina(veri).length,
    yarim: veri.insp.filter(yarimMi).length,
    gecersizCihaz: veri.dev.filter((d) => !d.kullanimDisi && devDurumu(d).ton === 'kotu').length,
  };
}
