import type { KmKurullarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { butunAnahtarlar, DURDURULDU } from '../aql.ts';
import { sayiMetni, trd } from '../bicim.ts';
import { bugun, devDurumu, gunKaldi, karantina, kilitliMi } from '../kurallar.ts';
import { KAPALI } from '../sabitler.ts';
import { OLCU_ALETLERI_YOLU } from '../sekmeler.ts';
import { YENI_KAYIT, type FormKaydi, type KmGecis, type KmGorunum, type Muayene } from '../tipler.ts';
import { acikAsamalar, kapandiMi, kimde, olayAdedi, olayBul, olayGunu, olaylariKur, olayNo, olayParcasi, olaySorunu } from '../uygunsuzluk/asama.ts';
import type { KmVerisi } from '../veri.ts';
import type { KategoriAnahtari } from './kategoriler.ts';

export type GorevEylemi =
  | { tur: 'gorunum'; gorunum: KmGorunum; gecis?: KmGecis }
  | { tur: 'yol'; yol: string }
  | { tur: 'formOnayi'; kayit: FormKaydi }
  | { tur: 'yenidenBaslat'; parcaNo: string };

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
  parcaAd?: string;
  lot?: string;
  miktar?: string;
  kisi?: string;
  // Satır yenilemede yer değiştirse de aynı iştir.
  kimlik: string;
  konu: string;
  // Son günü olan işte termin, olmayanda kaç gündür beklediği; bilinmeyen boştur.
  termin?: string;
  bekleyenGun?: number;
  // Uygunsuzluk kaydının işi o kaydın penceresinde biter.
  olay?: string;
  // Süren ya da belgesi eksik muayene: yönetici yanlış açılanı buradan siler.
  muayene?: string;
}
const dolu1 = (v: unknown): string | undefined => { const m = String(v ?? '').trim(); return m === '' ? undefined : m; };

// Sonuçlanmamış muayene yalnız burada görünür; belgesi eksik olan (Beklemede) ürün kararı bekleyenlerdedir.
export const yarimMi = (i: Muayene): boolean => !kilitliMi('insp', i) && i.sonuc !== 'Beklemede';

const dolu = (v: unknown): boolean => String(v ?? '').trim() !== '';

// Form onayı mühendis işidir; onaylayamayan kişi aynı satırda kaydı görüntüler. Yazamayan kişiye NCR açtıran eylem verilmez:
// form onda açılmaz, satır yalnız ilgili görünüme götürür.
export function bugunGorevleri(veri: KmVerisi, onaylayabilir: boolean, yazabilir = true, kurullar: KmKurullarCevabi['kurullar'] = []): Gorev[] {
  const T: Gorev[] = [];
  const olaylar = olaylariKur(veri, kurullar);
  const simdi = bugun();
  const bekleyen = (gun: string | undefined): { bekleyenGun?: number } => { const k = gunKaldi(gun, simdi); return k === null || k > 0 ? {} : { bekleyenGun: -k }; };
  for (const i of veri.insp.filter(yarimMi)) {
    const kar = i.chars ?? [];
    const olculen = kar.filter((c) => (c.olcumler ?? [c.olcum]).every(dolu)).length;
    T.push({
      oncelik: 1, grup: 'Yarım kalan ölçümler', kategori: 'olcum', altTur: 'Yarım kaldı', baslik: `${i.parcaNo ?? ''}: ${i.no ?? ''} ${i.tur ?? ''}`,
      alt: `${String(olculen)}/${String(kar.length)} ölçüldü | ${i.muayeneci ?? ''} | ${trd(i.tarih)}`,
      eylemMetni: yazabilir ? 'Devam et' : 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'kayitlar', gecis: { ac: i._id } }, muayene: i._id,
      kimlik: `insp:${i._id}`, konu: `Yarım kalan ölçüm, ${String(olculen)}/${String(kar.length)} ölçüldü`, ...bekleyen(i.tarih),
      kayit: dolu1(i.no), parca: dolu1(i.parcaNo), lot: dolu1(i.lot), kisi: dolu1(i.muayeneci),
    });
  }
  for (const q of karantina(veri)) {
    const o = q.gecis.ac === undefined || q.gecis.ac === YENI_KAYIT || q.hedef !== 'uygunsuzluklar' ? undefined : olayBul(olaylar, q.gecis.ac);
    T.push({
      oncelik: q.ton === 'kotu' ? 0 : 2, grup: 'Karar bekleyen ürünler', kategori: 'urun-karari', baslik: `${q.parcaNo}: ${q.baslik}`,
      alt: `${q.ref}${q.lot ? ` | lot ${q.lot}` : ''} | ${sayiMetni(q.miktar)} adet | ${String(q.yas)} gündür bekliyor`,
      kimlik: `urun:${q.hedef}:${q.gecis.ac === undefined || q.gecis.ac === YENI_KAYIT ? q.ref : q.gecis.ac}`, konu: o === undefined ? q.baslik : `${olaySorunu(o)}, karar bekliyor`, bekleyenGun: Math.max(0, q.yas),
      kayit: dolu1(q.ref), parca: dolu1(q.parcaNo), lot: dolu1(q.lot), miktar: `${sayiMetni(q.miktar)} adet`, ...(o === undefined ? {} : { olay: o.id, kisi: dolu1(kimde(o)), parcaAd: dolu1(olayParcasi(o).ad) }),
      ...(yazabilir
        ? { eylemMetni: q.eylem, eylem: { tur: 'gorunum', gorunum: q.hedef, gecis: q.gecis } }
        : { eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: q.hedef, ...(q.gecis.ac === YENI_KAYIT ? {} : { gecis: q.gecis }) } }),
      ...(q.hedef === 'kayitlar' ? { muayene: q.gecis.ac } : {}),
    });
  }
  for (const c of veri.capa) {
    const k = c.durum === KAPALI ? null : gunKaldi(c.termin);
    if (k === null || k > 7) continue;
    T.push({
      oncelik: k < 0 ? 0 : 3, grup: 'Düzeltici faaliyetler', kategori: 'dof', baslik: `${c.no ?? ''}: ${c.baslik ?? ''}`,
      alt: k < 0 ? `Termin ${String(-k)} gün geçti | ${c.sorumlu ?? ''}` : `Termine ${String(k)} gün | ${c.sorumlu ?? ''}`,
      kimlik: `dof:${c._id}`, konu: dolu1(c.baslik) ?? 'DÖF', olay: c._id, kayit: dolu1(c.no), kisi: dolu1(c.sorumlu), termin: dolu1(c.termin),
      eylemMetni: 'Aç', eylem: { tur: 'gorunum', gorunum: 'uygunsuzluklar', gecis: { ac: c._id } },
    });
  }
  for (const o of olaylar) {
    if (o.ncr === null || kapandiMi(o.ncr) || !acikAsamalar(o).includes('kapanis')) continue;
    const adet = olayAdedi(o), p = olayParcasi(o);
    T.push({
      oncelik: 2, grup: 'Kapanacak kayıtlar', kategori: 'kapanis', baslik: `${olayNo(o)}: ${olaySorunu(o)}`, alt: 'Karar verildi, kayıt kapatılacak',
      kimlik: `kapanis:${o.id}`, konu: `Kapatılacak: ${olaySorunu(o)}`, olay: o.id, kayit: dolu1(olayNo(o)), parca: dolu1(p.no), parcaAd: dolu1(p.ad), lot: dolu1(o.ncr.lot),
      ...(adet === null ? {} : { miktar: `${sayiMetni(adet)} adet` }), kisi: dolu1(kimde(o)), ...bekleyen(olayGunu(o)),
      eylemMetni: 'Aç', eylem: { tur: 'gorunum', gorunum: 'uygunsuzluklar', gecis: { ac: o.id } },
    });
  }
  for (const d of veri.dev) {
    if (d.kullanimDisi) continue;
    const s = devDurumu(d);
    const ad = `${d.kod ?? ''} ${d.ad ?? ''}`;
    const eylem: GorevEylemi = { tur: 'yol', yol: d.aletId === undefined ? OLCU_ALETLERI_YOLU : `${OLCU_ALETLERI_YOLU}?alet=${String(d.aletId)}&form=kalibrasyon` };
    if (s.ton === 'kotu') T.push({ oncelik: 1, grup: 'Ölçüm cihazları', kategori: 'kalibrasyon', altTur: 'Geçersiz', baslik: ad, alt: 'Kalibrasyonu geçersiz, ölçümde kullanılamaz', eylemMetni: 'Kalibrasyon kaydet', eylem, kimlik: `dev:${d._id}`, konu: `${ad}: kalibrasyonu geçersiz`, kayit: dolu1(d.kod), ...(s.sonraki ? { termin: s.sonraki } : {}) });
    else if (s.ton === 'uyari') T.push({ oncelik: 4, grup: 'Ölçüm cihazları', kategori: 'kalibrasyon', altTur: 'Yaklaşıyor', baslik: ad, alt: `Kalibrasyona ${String(s.kalan ?? '')} gün`, eylemMetni: 'Kalibrasyon kaydet', eylem, kimlik: `dev:${d._id}`, konu: `${ad}: kalibrasyonu yaklaşıyor`, kayit: dolu1(d.kod), ...(s.sonraki ? { termin: s.sonraki } : {}) });
  }
  for (const r of veri.frm.filter((x) => x.durum === 'Onay bekliyor')) {
    T.push({
      oncelik: 3, grup: 'Onay bekleyen formlar', kategori: 'form', baslik: `${r.kod ?? ''} ${r.ad ?? ''}`, alt: `${trd(r.tarih)} | ${r.dolduran ?? ''}`,
      kimlik: `form:${r._id}`, konu: `${r.kod ?? ''} ${r.ad ?? ''}`.trim(), kayit: dolu1(r.kod), parca: dolu1(r.parcaNo), ...bekleyen(r.tarih),
      ...(onaylayabilir
        ? { eylemMetni: 'Onayla', eylem: { tur: 'formOnayi', kayit: r } }
        : { eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'kayitlar', gecis: { ac: r._id } } }),
    });
  }
  for (const d of veri.cizim.filter((x) => !(x.balonlar ?? []).length)) {
    T.push({
      oncelik: 4, grup: 'Hazırlık', kategori: 'hazirlik', baslik: `${d.parcaNo ?? ''}: ${d.dosyaTip === 'step' ? '3D model' : 'teknik resim'} balonlanmamış`, alt: d.dosyaAdi ?? '',
      eylemMetni: 'Ölçüleri çıkar', eylem: { tur: 'gorunum', gorunum: 'parcalar', gecis: { parca: d.parcaNo ?? '' } }, kimlik: `cizim:${d._id}`, konu: `${d.dosyaTip === 'step' ? '3D modelin' : 'Resmin'} ölçüleri çıkarılmamış`, parca: dolu1(d.parcaNo),
    });
  }
  for (const b of veri.belge) {
    const k = gunKaldi(b.gecerlilik);
    if (k === null || k > 30) continue;
    T.push({
      oncelik: k < 0 ? 1 : 4, grup: 'Belgeler ve sertifikalar', kategori: 'belge', baslik: `${b.tur ?? ''}: ${b.belgeNo || b.ad || ''}`,
      alt: k < 0 ? `Süresi ${String(-k)} gün önce doldu` : `${String(k)} gün içinde doluyor`,
      kimlik: `belge:${b._id}`, konu: `${b.tur ?? ''}: ${b.belgeNo || b.ad || ''}`, kayit: dolu1(b.belgeNo), termin: dolu1(b.gecerlilik),
      eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'kayitlar', gecis: { ac: b._id } },
    });
  }
  // Tedarikçili lot artık açılmaz: durdurulmuş eskisinin yapılacak işi yoktur.
  for (const { son, s } of butunAnahtarlar(veri.lot)) {
    if (s.st !== DURDURULDU || son.tedarikci) continue;
    T.push({
      oncelik: 1, grup: 'Kontrol lotu', kategori: 'kontrol-lotu', baslik: `${son.parcaNo ?? ''}: kabul muayenesi durduruldu`, alt: s.sonraki, kimlik: `lot:${son._id}`, konu: 'Kabul muayenesi durduruldu', parca: dolu1(son.parcaNo),
      ...(onaylayabilir
        ? { eylemMetni: 'Yeniden başlat', eylem: { tur: 'yenidenBaslat', parcaNo: son.parcaNo ?? '' } }
        : { eylemMetni: 'Üretim emirleri', eylem: { tur: 'gorunum', gorunum: 'is-emirleri' } }),
    });
  }
  // Sıralama kararlıdır: aynı öncelikte ekleme sırası (uygulamadaki grup sırası) korunur.
  return T.sort((a, b) => a.oncelik - b.oncelik);
}
