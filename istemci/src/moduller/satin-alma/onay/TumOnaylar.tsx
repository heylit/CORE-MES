import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiltreCipleri, IsaretKutusu, Rozet, Tablo, useIzgaraListesi, type SiraDegeri, type Sutun } from '../../../ortak/arayuz/index.ts';
import { approvalState, awardTotals, awardedQuoteFor, evaluate, requiredApprover, supName, type Evaluation } from '../merkez/calc.ts';
import { kararVeren } from '../merkez/onaylayan.ts';
import { S, nameOf } from '../merkez/store.ts';
import { oneriHali } from '../merkez/oneri-talebi.ts';
import type { PurchaseRequest, RequestItem } from '../merkez/tipler.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { gecmisSuz, onayGecmisi, type OnayDurumu, type OnayGecmisiSatiri, type OnayTuru } from './gecmis.ts';
import { kendiSatiri, onaylaGorunur, satirKarari, satirKarariVerilir, type SatirSonucu } from './satir-karari.ts';
import { KENDI_ONAYI_METNI } from '../merkez/karar-onayi.ts';
import { islemSutunu } from '../ekran/islem-sutunu.tsx';
import { eylemAdresi, talepOnayiAdresi } from '../talep/eylem-adresi.ts';
import { butceAsimi, butceEngeli, butceSatirlari, ONAY_BUTCESI } from '../merkez/onay-butcesi.ts';
import { butceOzeti, KararPenceresi, OnayOzeti, type OzetSatiri } from './KararPenceresi.tsx';
import './onay.css';

const TUR_ADI: Record<Exclude<OnayTuru, 'talep'>, string> = { karar: 'Karar onayı', siparis: 'Sipariş onayı', degisiklik: 'Sipariş değişikliği' };
const turAdi = (s: Pick<OnayGecmisiSatiri, 'tur' | 'sira'>): string => (s.tur !== 'talep' ? TUR_ADI[s.tur] : s.sira === 'planlama' ? 'Talebin 1. onayı' : 'Talebin 2. onayı');
const DURUM: Record<OnayDurumu, { ad: string; ton: 'uyari' | 'tamam' | 'hata' }> = {
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' }, onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'hata' }, kaldirildi: { ad: 'Onayı kaldırıldı', ton: 'uyari' },
};
type Donem = '30' | '90' | '365' | 'hepsi';
const DONEMLER: readonly { deger: Donem; baslik: string }[] = [
  { deger: '30', baslik: 'Son 30 gün' }, { deger: '90', baslik: '90 gün' }, { deger: '365', baslik: '1 yıl' }, { deger: 'hepsi', baslik: 'Tümü' },
];
const tl = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`);
const zaman = (ms: number) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const gunFarki = (a: number, b: number) => Math.max(0, Math.round((b - a) / 86_400_000));

// 4947: bekleyen karar ya da öneri onaylı yıl bütçesini aşıyor.
const asimBekliyor = (s: Pick<OnayGecmisiSatiri, 'durum' | 'tur' | 'talepId'>): boolean => {
  const r = s.durum === 'bekliyor' && s.tur !== 'talep' ? S.requests[s.talepId] : undefined;
  return r !== undefined && butceAsimi(r);
};
const durumMetni = (s: Pick<OnayGecmisiSatiri, 'durum' | 'dortGozsuz' | 'kendi' | 'tur' | 'talepId'>): string => `${DURUM[s.durum].ad}${s.dortGozsuz === true ? ' (dört gözsüz)' : ''}${s.kendi === true ? ' (kendi onayı)' : ''}${asimBekliyor(s) ? ' (bütçe aşımı)' : ''}`;
const kararKisisi = (s: Pick<OnayGecmisiSatiri, 'kararVerenAdi' | 'vekaletenAdi'>): string | null =>
  (s.kararVerenAdi === null ? null : kararVeren({ name: s.kararVerenAdi, vekaleten: s.vekaletenAdi }));

function kararMetni(s: OnayGecmisiSatiri, simdi: number): string {
  if (s.karar !== null) return s.gonderim === null ? zaman(s.karar) : `${zaman(s.karar)} (${gunFarki(s.gonderim, s.karar)} gün)`;
  return s.gonderim === null ? 'Bekliyor' : `${gunFarki(s.gonderim, simdi)} gündür bekliyor`;
}

// 4454: her satır bir kalem. Onayın (talebin) alanları her satırda yazılır: süzme, sıralama ve CSV satır başına doğru kalır.
// Kalemi olmayan onay tek satırdır. Kararda kalemin seçilen teklifi, birim fiyatı ve tutarı (KDV hariç TL) yazılır.
// 4920: bekleyen sipariş ya da değişiklik önerisinde sayılar onaylanacak hâldir; `eski` kalemin onaylı tutarıdır (öneri değilse null).
interface KalemBilgisi { kalem: RequestItem | null; tedarikci: string | null; birimTL: number | null; tutar: number | null; eski: number | null; diger: { ad: string; tutar: number } | null }
// `anahtar` onayındır (satır kararı onu kullanır); `satir` tablo satırının anahtarıdır.
type Satir = OnayGecmisiSatiri & { satir: string; k: KalemBilgisi };

const BOS: KalemBilgisi = { kalem: null, tedarikci: null, birimTL: null, tutar: null, eski: null, diger: null };
const topla = (l: readonly (number | null)[]): number | null => (l.length === 0 || l.some((x) => x === null) ? null : l.reduce<number>((a, b) => a + (b ?? 0), 0));

/** Kalemin karardaki hâli. Öneride kalem firmalara bölündüyse `idler` birden çoktur: tutar ve miktar toplanır, firmalar yan yana yazılır. */
function kalemBilgisi(r: PurchaseRequest, ev: Evaluation | null, idler: readonly string[]): KalemBilgisi {
  const parcalar = idler.map((id) => {
    const qid = ev ? awardedQuoteFor(r, id) : null;
    const x = qid ? ev?.all.find((e) => e.q.id === qid) : undefined;
    const satir = x?.c.lines[id];
    return { id, kalem: r.items.find((it) => it.id === id) ?? null, x, tutar: satir && x ? satir.line * x.c.unitTRY : null };
  });
  const ilk = parcalar[0]?.kalem ?? null;
  const adet = topla(parcalar.map((p) => p.kalem?.qty ?? null));
  const tutar = topla(parcalar.map((p) => p.tutar));
  const secilen = new Set(parcalar.map((p) => p.x?.q.id));
  // Kalemde seçilen dışındaki en ucuz değerlendirmeye giren teklif (Karşılaştırma sütunu).
  const digerleri = (ev?.elig ?? []).filter((y) => !secilen.has(y.q.id)).flatMap((y) => {
    const t = topla(idler.map((id) => { const l = y.c.lines[id]; return l ? l.line * y.c.unitTRY : null; }));
    return t === null ? [] : [{ ad: supName(y.q), tutar: t }];
  });
  const diger = digerleri.reduce<{ ad: string; tutar: number } | null>((a, b) => (a === null || b.tutar < a.tutar ? b : a), null);
  return {
    kalem: ilk && { ...ilk, qty: adet }, tedarikci: [...new Set(parcalar.flatMap((p) => (p.x ? [supName(p.x.q)] : [])))].join(', ') || null,
    tutar, birimTL: tutar !== null && adet ? tutar / adet : null, eski: null, diger,
  };
}

function kalemlere(s: OnayGecmisiSatiri): Satir[] {
  const r = S.requests[s.talepId];
  if (!r || r.items.length === 0) return [{ ...s, satir: s.anahtar, k: BOS }];
  const oneri = s.durum === 'bekliyor' && s.eskiTutar !== undefined ? oneriHali(r) : null;
  if (oneri) {
    const [once, sonra] = [evaluate(oneri.once), evaluate(oneri.sonra)];
    return [...oneri.kalemler].map(([id, idler]) => ({
      ...s, satir: `${s.anahtar}:${id}`, k: { ...kalemBilgisi(oneri.sonra, sonra, idler), eski: kalemBilgisi(oneri.once, once, [id]).tutar },
    }));
  }
  const ev = s.tur === 'talep' ? null : awardTotals(r)?.ev ?? null;
  return r.items.map((kalem) => ({ ...s, satir: `${s.anahtar}:${kalem.id}`, k: kalemBilgisi(r, ev, [kalem.id]) }));
}
const miktar = (k: RequestItem) => (k.qty === null ? null : `${k.qty.toLocaleString('tr-TR')} ${k.unit}`);

function gerekenOnay(s: OnayGecmisiSatiri): string | null {
  if (s.durum !== 'bekliyor' || s.tutar === null || s.tur === 'talep') return null;
  const l = requiredApprover(s.tutar);
  return l ? (l.rolAdi ?? l.role) : null;
}

const talebi = (s: OnayGecmisiSatiri) => S.requests[s.talepId];
const tl2 = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`);

const yuzde = (a: number, b: number) => `%${String(Math.round((Math.abs(a - b) / b) * 100))}`;
// 4454: kalemde seçilen teklif, öteki en ucuz teklifle karşılaştırılır; çoğu onay içeri girmeden verilir.
export function karsMetni(k: KalemBilgisi): string | null {
  if (k.tutar === null || k.kalem?.qty === 0) return null;
  if (k.diger === null) return 'Tek teklif';
  return k.tutar <= k.diger.tutar ? `En ucuz; sonraki teklif +${yuzde(k.diger.tutar, k.tutar)}` : `Daha ucuzu var: ${k.diger.ad} ${yuzde(k.tutar, k.diger.tutar)} ucuz`;
}
// 4539: tek satırda rozet ve fark; daha ucuz firmanın adı ipucunda ve CSV'de.
function karsHucresi(k: KalemBilgisi, kisa = false) {
  if (k.tutar === null || k.kalem?.qty === 0) return null;
  if (k.diger === null) return <Rozet ton="bilgi">Tek teklif</Rozet>;
  const ucuzu = k.tutar > k.diger.tutar;
  return (
    <span className="sa-onay-kars" title={karsMetni(k) ?? undefined}>
      <Rozet ton={ucuzu ? 'uyari' : 'tamam'}>{ucuzu ? 'Ucuzu var' : 'En ucuz'}</Rozet>
      {!kisa && <span className="sa-onay-fark">{ucuzu ? `${yuzde(k.tutar, k.diger.tutar)} pahalı` : `sonraki +${yuzde(k.diger.tutar, k.tutar)}`}</span>}
    </span>
  );
}

const farkOf = (k: KalemBilgisi): number | null => (k.eski === null || k.tutar === null ? null : k.tutar - k.eski);
/** "+700 TL (+%18)"; tabloda yüzdesiz (dar sütunda kesilmesin); değişmeyen kalemde "0 TL". Önceki tutar yoksa null. */
export function farkMetni(eski: number | null, yeni: number | null, yuzdeli = true): string | null {
  if (eski === null || yeni === null) return null;
  const f = yeni - eski;
  if (Math.abs(f) < 0.5) return '0 TL';
  const isaret = f > 0 ? '+' : '−';
  return `${isaret}${tl(Math.abs(f)) ?? ''}${yuzdeli && eski > 0 ? ` (${isaret}${yuzde(yeni, eski)})` : ''}`;
}

/** Onayın kapsadığı kalemlerin hepsine fiyat veren teklifler içinde en düşüğü (ortak pencerenin özeti). */
function enDusukTeklif(s: OnayGecmisiSatiri): { ad: string; tutar: number; sayi: number } | null {
  const r = S.requests[s.talepId];
  if (!r) return null;
  const oneri = s.eskiTutar === undefined ? null : oneriHali(r);
  const [ev, idler] = oneri ? [evaluate(oneri.sonra), [...oneri.kalemler.values()].flat()] : [evaluate(r), r.items.map((it) => it.id)];
  const toplamlar = ev.elig.flatMap((x) => {
    const t = topla(idler.map((id) => { const l = x.c.lines[id]; return l ? l.line * x.c.unitTRY : null; }));
    return t === null ? [] : [{ ad: supName(x.q), tutar: t + (idler.length === (oneri?.sonra ?? r).items.length ? (x.c.ship + x.c.other) * x.c.rate : 0) }];
  });
  const en = toplamlar.reduce<{ ad: string; tutar: number } | null>((a, b) => (a === null || b.tutar < a.tutar ? b : a), null);
  return en && { ...en, sayi: ev.elig.length };
}

const firmaAdi = (s: OnayGecmisiSatiri, quoteId: string, yeniFirmaId: string | null): string => {
  const q = S.requests[s.talepId]?.quotes.find((x) => x.id === quoteId);
  return q ? supName(q) : S.suppliers[yeniFirmaId ?? '']?.name ?? 'Başka firma';
};
// SA-6: pencerenin özeti Talepler tablosundaki pencereyle aynı satırları taşır; öneride önceki tutar, fark ve gerekçe eklenir (4920).
function pencereOzeti(s: OnayGecmisiSatiri, satirlar: readonly Satir[]): OzetSatiri[] {
  const o = s.eskiTutar === undefined ? null : S.requests[s.talepId]?.siparisOnerisi ?? null;
  const en = enDusukTeklif(s);
  const asim = en === null || s.tutar === null ? 0 : s.tutar - en.tutar;
  const basamak = gerekenOnay(s);
  return [
    { ad: 'Seçilen tedarikçi', deger: [...new Set(satirlar.flatMap((x) => (x.k.tedarikci === null ? [] : [x.k.tedarikci])))].join(', ') || '–' },
    ...(o ? [
      { ad: 'Önceki tutar', sayi: true, deger: tl2(s.eskiTutar ?? null) ?? '–' },
      { ad: 'Yeni tutar', sayi: true, deger: <b>{tl2(s.tutar) ?? '–'}</b> },
      { ad: 'Fark', sayi: true, deger: <b>{farkMetni(s.eskiTutar ?? null, s.tutar) ?? 'hesaplanamadı'}</b> },
    ] : [{ ad: 'Karar tutarı', sayi: true, deger: <b>{tl2(s.tutar) ?? '–'}</b> }]),
    { ad: 'En düşük teklif', sayi: true, deger: en === null ? '–' : `${tl2(en.tutar) ?? ''}${asim > 0.005 ? `, ${en.ad} (fark ${(tl2(asim) ?? '').replace(' ', '\u00a0')})` : ''}` },
    ...(en === null ? [] : [{ ad: 'Teklif', deger: `${String(en.sayi)} firma` }]),
    ...(basamak ? [{ ad: 'Onay basamağı', deger: basamak }] : []),
    ...(o?.butceAsimi ? [{ ad: 'Bütçe', deger: o.butceAsimi }] : o ? [] : butceOzeti(butceSatirlari(ONAY_BUTCESI.veri, s.talepId))),
    ...(o?.gerekce ? [{ ad: 'Gerekçe', deger: o.gerekce }] : []),
    // 4921: onaylayan, siparişin onaylı olmayan tedarikçiye gittiğini ve önerenin gerekçesini görür.
    ...(o?.basliklar ?? []).filter((h) => h.tedarikciGerekcesi).map((h) => ({
      ad: 'Onaylı olmayan tedarikçi', deger: `${firmaAdi(s, h.quoteId, h.yeniFirmaId)}: ${h.tedarikciGerekcesi ?? ''}`,
    })),
    { ad: 'Karşılaştırma', deger: <Link className="sa-tl-bag" to={eylemAdresi({ id: s.talepId }, 'onay')}>Karşılaştırmayı aç</Link> },
  ];
}
// Pencere açıkken talep yenilenebilir: açılışta görülen hâlden farklıysa onay verilmez, yoksa görülmeyen tutar onaylanırdı.
const gorulenHal = (s: OnayGecmisiSatiri): string => {
  const r = talebi(s);
  return JSON.stringify([r?.version, r?.status, r?.siparisOnerisi, r?.award]);
};
const DEGISTI = 'Bu onay pencere açıkken değişti. Onaylamak için pencereyi kapatıp yeniden açın.';
const BEKLEMIYOR = 'Bu onay artık beklemiyor: karar verilmiş ya da geri alınmış olabilir.';
const ACIKLAMA: Record<OnayTuru, string> = {
  talep: '',
  karar: 'Onaylanınca seçilen teklif siparişe hazır olur. Reddedilirse karar değerlendirmeye döner; not satın almacıya gider.',
  siparis: 'Onaylanınca sipariş yeni tutarla verilir. Reddedilirse sipariş verilmez; not önerene gider.',
  degisiklik: 'Onaylanınca sipariş yeni hâliyle geçerli olur. Reddedilirse eski hâli kalır; not önerene gider.',
};

// 4539: her bilgi kendi sütununda, hücre tek satır (kalemin altında miktar yazılmaz). Sık bakılanlar önde: talep, kalem, miktar,
// firma, tutar, durum, karşılaştırma; ötekiler sağda, İşlem sonda (4547).
function sutunlar(simdi: number, kararAc: (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => void, ilkMi: (s: Satir) => boolean, ac: (s: OnayGecmisiSatiri) => void): Sutun<Satir>[] {
  return [
    // Telefon kartının başlığı bu hücredir: hangi kalemin satırı olduğu başlıkta görünür.
    { anahtar: 'no', baslik: 'Talep', sirala: true, mono: true, kirilmaz: true, sabit: 'sol', csv: (s) => s.talepNo, suzgecMetni: (s) => `${s.talepNo} ${talebi(s)?.rfqNo ?? ''} ${s.baslik}`,
      hucre: (s) => (
        <span className="sa-onay-no-kap">
          <span className="sa-onay-no">{s.talepNo}</span>
          <span className="sa-onay-kart-kalem">{s.k.kalem?.name ?? s.baslik}</span>
        </span>
      ) },
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, kartta: false, csv: (s) => s.k.kalem?.name ?? s.baslik, suzgecMetni: (s) => s.k.kalem?.name ?? s.baslik,
      hucre: (s) => s.k.kalem?.name ?? s.baslik },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, csv: (s) => (s.k.kalem ? miktar(s.k.kalem) : null), hucre: (s) => (s.k.kalem ? miktar(s.k.kalem) : null) },
    // 4465: uzun firma unvanı tabloyu yana uzatmasın; tek satırda kısalır, tam adı ipucunda.
    { anahtar: 'firma', baslik: 'Seçilen firma', kes: true, kartta: true, kartTamSatir: true, csv: (s) => s.k.tedarikci, hucre: (s) => s.k.tedarikci },
    // Başlık kısa: 1280'de Durum ilk ekranda kalsın; KDV hariç olduğu ipucunda ve onayın içinde yazılı.
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, sirala: true, csv: (s) => (s.k.tutar === null ? null : String(Math.round(s.k.tutar))), hucre: (s) => (s.k.tutar === null ? null : <span title="KDV hariç">{tl(s.k.tutar)}</span>) },
    // 4585: Durum Karşılaştırma'dan önce; 1280'de sağa yapışık İşlem sütununun altında kalmasın. İkinci rozet (4577) alt satıra iner.
    { anahtar: 'durum', baslik: 'Durum', kartRozet: true, suzgecMetni: (s) => DURUM[s.durum].ad, csv: (s) => durumMetni(s),
      hucre: (s) => <span className="sa-onay-durum">{<Rozet ton={DURUM[s.durum].ton}>{DURUM[s.durum].ad}</Rozet>}{s.dortGozsuz === true && <Rozet ton="uyari">Dört gözsüz</Rozet>}{s.kendi === true && <Rozet ton="uyari">Kendi onayı</Rozet>}{asimBekliyor(s) && <Rozet ton="hata">Bütçe aşımı</Rozet>}</span> },
    // 4920: yalnız bekleyen öneride dolu; öneri yokken sütunlar hiç çizilmez.
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => (farkOf(s.k) === null ? null : String(Math.round(farkOf(s.k)!))), hucre: (s) => farkMetni(s.k.eski, s.k.tutar, false) },
    { anahtar: 'kars', baslik: 'Karşılaştırma', kirilmaz: true, kartta: true, csv: (s) => karsMetni(s.k), hucre: (s) => karsHucresi(s.k) },
    { anahtar: 'onceki-tutar', baslik: 'Önceki tutar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => (s.k.eski === null ? null : String(Math.round(s.k.eski))), hucre: (s) => tl(s.k.eski) },
    { anahtar: 'birim-fiyat', baslik: 'Birim fiyat', hizala: 'sag', mono: true, kirilmaz: true, kartta: false, csv: (s) => (s.k.birimTL === null ? null : s.k.birimTL.toFixed(2)),
      hucre: (s) => (s.k.birimTL === null ? null : `${tl2(s.k.birimTL) ?? ''} / ${s.k.kalem?.unit || 'birim'}`) },
    { anahtar: 'ozellik', baslik: 'Özellik', kes: true, bossaGizle: true, kartta: false, csv: (s) => s.k.kalem?.spec || null, hucre: (s) => s.k.kalem?.spec || null },
    { anahtar: 'talep-eden', baslik: 'Talep eden', kes: true, kartta: true, kartTamSatir: true, csv: (s) => talebi(s)?.requester || null, hucre: (s) => talebi(s)?.requester || null },
    { anahtar: 'rfq', baslik: 'RFQ no', mono: true, kirilmaz: true, kartta: true, csv: (s) => talebi(s)?.rfqNo ?? null, hucre: (s) => talebi(s)?.rfqNo ?? null },
    { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, kartta: true, csv: turAdi, hucre: turAdi },
    { anahtar: 'karar-veren', baslik: 'Karar veren', kes: true, suzgecMetni: (s) => kararKisisi(s), csv: (s) => kararKisisi(s), hucre: (s) => kararKisisi(s) },
    { anahtar: 'gereken', baslik: 'Gereken onay', kes: true, bossaGizle: true, kartta: false, hucre: gerekenOnay },
    { anahtar: 'karar', baslik: 'Tarih', mono: true, kirilmaz: true, sirala: true, csv: (s) => (s.karar === null ? null : new Date(s.karar).toISOString()), hucre: (s) => kararMetni(s, simdi) },
    { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: (s) => s.not || null },
    // 4547: son sütun ortak İşlem; onay talebin bütünüdür, düğmeler yalnız onayın görünen ilk kalem satırında (4557 Talepler gibi).
    // 4665: talep onayı satırdan verilmez; "İncele ve onayla" talebin sayfasını açar (karar oradaki bantta, dönüş Onaylar).
    islemSutunu<Satir>((s) => (!ilkMi(s) || !satirKarariVerilir(s) ? []
      : s.tur === 'talep' ? [{ etiket: s.sira === 'planlama' ? 'İncele' : 'İncele ve onayla', simge: 'check' as const, ad: `${s.sira === 'planlama' ? 'İncele' : 'İncele ve onayla'}: ${s.talepNo}`, yap: () => { ac(s); } }]
        : [
          ...(onaylaGorunur(s) ? [{ etiket: 'Onayla', simge: 'check' as const, ad: `Onayla: ${s.talepNo}`, yap: () => { kararAc(s, 'onay'); } }] : []),
          { etiket: 'Reddet', simge: 'x', ton: 'ret', ad: `Reddet: ${s.talepNo}`, yap: () => { kararAc(s, 'ret'); } },
        ])),
  ];
}
// Tutar sıralaması onayın toplamına göredir: aynı onayın kalemleri ayrılmaz.
const SIRA: Readonly<Record<string, (s: Satir) => SiraDegeri>> = {
  no: (s) => s.talepNo, tutar: (s) => s.tutar, karar: (s) => s.karar ?? s.gonderim,
};

// 4421, 4436 a: bekleyen ve verilmiş bütün onaylar tek tabloda (Onaylar sekmesi). Satırlar merkezin yüklediği taleplerden türer
// (yeni uç yok). Bekleyen satırda Onayla ve Reddet küçük pencereyle karar verir (onayın içine girmeden); satır tıklanınca tam
// ayrıntı açılır. Düğmeler son İşlem sütunundadır (4547). Varsayılan dönem son 30 gündür; bekleyen her zaman görünür.
export function TumOnaylar() {
  const git = useNavigate();
  const bugun = todayStr();
  const [durum, durumYaz] = useState<'hepsi' | OnayDurumu>('hepsi');
  const [donem, donemYaz] = useState<Donem>('30');
  const bas = donem === 'hepsi' ? '' : addDays(bugun, -Number(donem));
  const son = bugun;
  const [vekaleten, vekaletenYaz] = useState(false);
  const tum = onayGecmisi(Object.values(S.requests), {
    kararTutari: (r) => awardTotals(r)?.totalTRY ?? null,
    kararBekliyor: (r) => r.status === 'approval' && approvalState(r).state === 'pending',
    ad: nameOf,
  });
  const araliktaki = gecmisSuz(tum, { durum: 'hepsi', tur: 'hepsi', bas, son, yalnizVekaleten: vekaleten });
  const satirlar: Satir[] = (durum === 'hepsi' ? araliktaki : araliktaki.filter((s) => s.durum === durum)).flatMap(kalemlere);
  const [karar, kararYaz] = useState<{ s: OnayGecmisiSatiri; hal: string; sonuc: SatirSonucu } | null>(null);
  const [not, notYaz] = useState('');
  const [gidiyor, gidiyorYaz] = useState<SatirSonucu | null>(null);
  const [notHatasi, notHatasiYaz] = useState<string | null>(null);
  const kararAc = (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => { notYaz(''); notHatasiYaz(null); kararYaz({ s, hal: gorulenHal(s), sonuc }); };
  // Özet ve kalemler aynı anın verisidir: satır her çizimde canlı listeden bulunur. Karar giderken değişiklik kendi yazımımızdır.
  const bekleyen = karar === null ? null : tum.find((s) => s.anahtar === karar.s.anahtar && s.durum === 'bekliyor') ?? null;
  const degisti = gidiyor === null && karar !== null && bekleyen !== null && gorulenHal(bekleyen) !== karar.hal;
  const bekleyenTalep = bekleyen === null || bekleyen.tur === 'talep' ? undefined : S.requests[bekleyen.talepId];
  const engel = bekleyenTalep === undefined ? null : butceEngeli(bekleyenTalep);
  const kararVer = (sonuc: SatirSonucu) => {
    if (!karar || !bekleyen || gidiyor !== null || (sonuc === 'onay' && gorulenHal(bekleyen) !== karar.hal)) return;
    if (sonuc === 'ret' && not.trim() === '') { notHatasiYaz('Ret nedenini Not alanına yazın; gönderen görür.'); return; }
    notHatasiYaz(null);
    gidiyorYaz(sonuc);
    void satirKarari(bekleyen, sonuc, not.trim()).then((ok) => { gidiyorYaz(null); if (ok) kararYaz(null); });
  };
  // Karar yazılırken talep yerelde ilerler; pencere kapanana dek özet kaybolmasın.
  const gosterilen = bekleyen ?? (gidiyor === null ? null : karar?.s ?? null);
  const pencereSatirlari = gosterilen ? kalemlere(gosterilen) : [];
  // Düğmeler onayın görünen ilk kalem satırında: süzme ilk kalemi gizlerse sonraki satıra geçer. Küme, hücreler çizilirken doludur.
  const ilkler = new Set<string>();
  // Talep onayı talebin sayfasında (4665); öteki onaylar merkezin onay ayrıntısında.
  const ac = (s: OnayGecmisiSatiri) => {
    void git(s.tur === 'talep' ? talepOnayiAdresi({ id: s.talepId }, 'onaylar') : `/satin-alma/onaylar?talep=${encodeURIComponent(s.talepId)}`);
  };
  const sut = sutunlar(Date.now(), kararAc, (s) => ilkler.has(s.satir), ac);
  const izgara = useIzgaraListesi<Satir>({ anahtar: 'sa-onaylar', sutunlar: sut, satirlar, siraDegeri: SIRA, degerListesi: true });
  const gorulen = new Set<string>();
  for (const s of izgara.satirlar) if (!gorulen.has(s.anahtar)) { gorulen.add(s.anahtar); ilkler.add(s.satir); }
  const sayi = (d: OnayDurumu) => araliktaki.filter((s) => s.durum === d).length;
  return (
    <section className="sa-onay-bolum" aria-label="Onaylar">
      <Tablo etiket="Onaylar" kip="kayit" izgara={izgara.izgara} sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(s) => s.satir}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj="Bu süzgeçle onay yok."
        satirTuru={(s) => (ilkler.has(s.satir) ? 'sa-onay-ilk' : undefined)}
        satirSec={ac}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'onaylar' },
          sol: <FiltreCipleri etiket="Dönem" secenekler={DONEMLER} secili={donem} sec={donemYaz} />,
          sag: <IsaretKutusu etiket="Yalnız vekaleten" checked={vekaleten} onChange={(e) => { vekaletenYaz(e.target.checked); }} />,
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as 'hepsi' | OnayDurumu), secenekler: [
          { deger: 'hepsi', baslik: `Hepsi ${araliktaki.length}` }, { deger: 'bekliyor', baslik: `Bekliyor ${sayi('bekliyor')}` },
          { deger: 'onaylandi', baslik: `Onaylandı ${sayi('onaylandi')}` }, { deger: 'reddedildi', baslik: `Reddedildi ${sayi('reddedildi')}` },
          ...(sayi('kaldirildi') > 0 ? [{ deger: 'kaldirildi', baslik: `Onayı kaldırıldı ${sayi('kaldirildi')}` }] : [])] } }} />
      <KararPenceresi acik={karar !== null} kapat={() => { kararYaz(null); }} baslik={karar ? `${turAdi(karar.s)}: ${karar.s.talepNo.replaceAll('-', '\u2011')}` : ''}
        aciklama={karar ? ACIKLAMA[karar.s.tur] : ''} konu={karar && <><b>{karar.s.baslik}</b>{karar.s.gonderenAdi ? ` · ${karar.s.gonderenAdi}` : ''}</>}
        uyari={karar === null || gidiyor !== null ? null : bekleyen === null ? BEKLEMIYOR : degisti ? DEGISTI : engel !== null ? engel : kendiSatiri(bekleyen) && onaylaGorunur(bekleyen) ? KENDI_ONAYI_METNI : null}
        ozet={gosterilen && <OnayOzeti satirlar={pencereOzeti(gosterilen, pencereSatirlari)} />}
        kalemler={pencereSatirlari.flatMap((x) => (x.k.kalem ? [{ anahtar: x.satir, ad: x.k.kalem.name, miktar: miktar(x.k.kalem) ?? '–', birimFiyat: tl2(x.k.birimTL), tutar: tl2(x.k.tutar), kars: karsHucresi(x.k, true) }] : []))}
        odak={karar?.sonuc ?? 'onay'} onaylanir={karar !== null && onaylaGorunur(karar.s)} verilir={gosterilen !== null} hazir={!degisti && engel === null} notEnCok={500}
        not={not} notYaz={(x) => { notYaz(x); notHatasiYaz(null); }} hata={notHatasi} gidiyor={gidiyor} ver={kararVer} />
    </section>
  );
}
