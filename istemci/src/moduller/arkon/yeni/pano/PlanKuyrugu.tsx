import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import {
  PLAN_ETIKETI, SIRA_ONAYI, adimIstegi, isinYeri, kuyrukAdimHedefi, kuyrukIsiMi, kuyrukSirasi, kuyrukTasimaIstegi, planEtiketi, planFarkOzeti, planReferanslari,
  planaOneriIstekleri, sahaAtamasi, siraOnayi, siralamaIstegi, siralamayiGonder, tmiPlani, type KuyrukIstegi, type PlanReferansTuru, type PlanReferansi,
  type SiralamaIstegi,
} from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { bolunmusMu, parcaNumarasi } from '../../../../../../arkon/web/src/data/parca.ts';
import type { Pkg, Result, User } from '../../../../../../arkon/shared/model.ts';
import { Dugme, IsaretKutusu, OnayPenceresi, Simge } from '../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { dakikaMetni, gunAySaat, sayi } from '../cekirdek/bicim.ts';
import { istasyonBul, istasyonListesi, makineBul, tabletIstasyonu } from '../cekirdek/tesis.ts';
import { suankiDurus } from '../cekirdek/vardiya.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { useArkon, useBelgeler, useSimdi } from '../veri/baglam.ts';
import {
  KART_DURUMLARI, OPTYPE_ADLARI, baskaIstasyonUyarisi, kalanMs, kartDurumu, sahaHedefReddi, seritSirala, takvimle, tasimaPlani, terminCoz, tmiIsi, type SahaHedefi, type Tahmin,
} from './kurallar.ts';
import { Cip, IsMerkeziSuzgeci, Secmeli, SayfaCercevesi, gunlugeYaz, useSoyle, useTesisSecimi, useYerelSecim, useYetkiDenetimi } from './ortak.tsx';
import { PlanliDuruslar } from './PlanliDuruslar.tsx';
import { KuyrukPanosu } from '../takip/KuyrukPanosu.tsx';
import { SahaPenceresi, SahaRozeti, type SahaIstegi, type SahaSonucu } from './SahaAtamasi.tsx';

// Sıra (pano-planlama.ts PlanApp, OrdersBoard): istasyon şeritleri, sıra, istasyon ataması, vardiya ve duruşa göre başlama ve bitiş
// tahmini. Yalnız Kuyruk yetkisi olan (operatör) iş panosunu görür (4705); sıra ve istasyon yalnız Sıra'da değişir.
// TMI işinin sırası Üretim Hazırlık'ındır (kart 527, 519 1 c): operatör bu sırayı izler, canlı plan kartta ve şerit başında referans olarak görünür;
// plan yalnız "Plana öner" ile taslağa gider.

const PAKET_ILETILERI = ['pkg', 'pkg-removed', 'progress'] as const;
const SONUC_ILETILERI = ['progress', 'result'] as const;

export function PlanKuyruguSayfasi() {
  const { ayarlar } = useArkon();
  // Cihazda kalmış başka değer (iş panosu ayrı sekme oldu) iş emirlerini açar.
  const [kayitli, sekmeYaz] = useYerelSecim<'orders' | 'downs'>('planTab', 'orders');
  const sekme = kayitli === 'downs' ? 'downs' : 'orders';
  const duruslar = ayarlar.planliDuruslar.filter((x) => x.active !== false).length;
  const ek = (
    <Secmeli etiket="Sıra görünümü" deger={sekme} degistir={sekmeYaz}
      secenekler={[{ k: 'orders', etiket: 'İş emirleri' }, { k: 'downs', etiket: 'Planlı duruşlar', sayi: duruslar || null }]} />
  );
  return (
    <SayfaCercevesi simge="list" baslik="Sıra" renk="hazard" ek={ek}>
      {sekme === 'orders' ? <IsEmirleri /> : <PlanliDuruslar />}
    </SayfaCercevesi>
  );
}

export function IsPanosuSayfasi() {
  return (
    <SayfaCercevesi simge="layers" baslik="İş panosu" renk="hazard">
      <KuyrukPanosu ilkKapsam="hepsi" merkezli />
    </SayfaCercevesi>
  );
}

// Yalnız Kuyruk yetkisiyle görenin panosu: kendi işleriyle açılır.
export function KuyrukSayfasi() {
  return (
    <SayfaCercevesi simge="layers" baslik="İş panosu" renk="hazard">
      <KuyrukPanosu />
    </SayfaCercevesi>
  );
}

interface Onay { baslik: string; onayMetni: string; metin: string; devam: () => void }
type KaynakGorunumu = 'istasyon' | 'makine' | 'kisi';
// Uzun basış: parmak titremesi (birkaç piksel) iptal etmez, kaydırma eder (Test1 G1).
const UZUN_BAS_MS = 550;
const UZUN_BAS_TOLERANS_PX = 10;
const SABIT_ADLARI = { kilitli: 'Planda kilitli', dondurulmus: 'Dondurulmuş' } as const;
const isEmriKimligi = (p: Pkg): number | null => p.tmi?.isEmriId ?? null;
const hataMetni = (e: unknown, yedek: string): string => (e as { message?: string } | null)?.message || yedek;
// Kaynak görünümünde işin şeridi: makinede istasyon ve makine kodu, kişide kişi kimliği (saha ataması dahil, sunucu tmi.yer'e yazar).
const kaynakSeridi = (p: Pkg, g: KaynakGorunumu): string | null => {
  if (g === 'makine') return p.mc ? `makine:${p.machine}:${p.mc}` : null;
  const y = isinYeri(p);
  return g === 'kisi' && y?.tur === 'kisi' ? `kisi:${y.id}` : null;
};
const hedefSeridi = (h: SahaHedefi): string => (h.tur === 'makine' ? `makine:${h.st ?? ''}:${h.kod}` : `kisi:${h.kod}`);

function IsEmirleri() {
  const { depo, kisi, ayarlar, yetkiVar, saltOkunur } = useArkon();
  const dar = useTelefon();
  const [gorunumAcik, gorunumAcikYaz] = useState(false);
  const izinli = useYetkiDenetimi();
  const soyle = useSoyle();
  const pk = useBelgeler<Pkg>('pkgs', PAKET_ILETILERI);
  const rs = useBelgeler<Result>('results', SONUC_ILETILERI);
  const [wc, wcYaz, ortakTesis] = useTesisSecimi('planWc');
  const [bitenler, bitenlerYaz] = useState(false);
  const [karsilastir, karsilastirYaz] = useYerelSecim('planKarsilastir', false);
  const [surukle, surukleYaz] = useState<string | null>(null);
  const [uzerinde, uzerindeYaz] = useState<string | null>(null);
  const [onay, onayYaz] = useState<Onay | null>(null);
  const [gorunum, gorunumYaz] = useYerelSecim<KaynakGorunumu>('planKaynak', 'istasyon');
  const [kisiler, kisilerYaz] = useState<User[]>([]);
  const [saha, sahaYaz] = useState<SahaIstegi | null>(null);
  const [sahaYaziliyor, sahaYaziliyorYaz] = useState(false);
  const simdi = useSimdi(60000);
  const oturum = useOturum();
  const planDuzenle = !saltOkunur && yetkiVar('plan.edit');
  // Kuyruk işlemi Arkon rolünden değil TMI yetkisinden gelir (522 2 a); sunucu ayrıca Arkon rolünü ve iş merkezi kapsamını denetler.
  const kuyrukDuzenle = !saltOkunur && (oturum.data?.islemler ?? []).includes('arkon.kuyruk-sirala');
  // Saha ataması ayrı işlemdir (3784): sıra değiştirmekten güçlüdür, iş başka makineye ya da kişiye geçer.
  const ataDuzenle = !saltOkunur && (oturum.data?.islemler ?? []).includes('arkon.kuyruk-ata');
  const duzenle = planDuzenle || kuyrukDuzenle || (gorunum !== 'istasyon' && ataDuzenle);
  useEffect(() => {
    if (gorunum !== 'kisi') return;
    let canli = true;
    depo.Saha.kisiler().then((l) => { if (canli) kisilerYaz(l.filter((u) => u.active !== false)); }, () => { if (canli) kisilerYaz([]); });
    return () => { canli = false; };
  }, [gorunum]);

  // Canlı plan sürümü paketlerden önce okunur: açılışta, sürüm yokken ve ret gelince önce sürüm, sonra paketler.
  const [planSurumu, planSurumuYaz] = useState<number | null>(null);
  const yenile = async () => {
    try { planSurumuYaz((await depo.Plan.surum()).planSurumu); } catch { planSurumuYaz(null); }
    pk.yenile();
    rs.yenile();
  };
  // Açılışta bir kez; düzenleme yetkisi yoksa sürüm okunmaz.
  useEffect(() => { if (planDuzenle) void yenile(); }, []);

  const R = Object.fromEntries(rs.liste.map((r) => [r.id, r]));
  const bitti = (p: Pkg) => R[p.id]?.state === 'done';
  // Telefonda şeritler alt alta durur; tabletin ya da kişinin istasyonu en üstte, aranmadan görünür.
  const kendi = dar ? (tabletIstasyonu(ayarlar.tesis, yerel.oku<string>('station'), kisi, yetkiVar('prod.station')) || null) : null;
  const seritler = istasyonListesi(ayarlar.tesis).filter((s) => !wc || s.wc === wc)
    .sort((a, b) => Number(b.id === kendi) - Number(a.id === kendi));
  const bilinen = new Set(istasyonListesi(ayarlar.tesis, true).map((s) => s.id));
  const isler = pk.liste.filter((p) => bitenler || !bitti(p));
  const yeniden = () => { pk.yenile(); rs.yenile(); };

  const planaGonder = async (p: Pkg, st: string, istek: SiralamaIstegi | null) => {
    if (!istek) { soyle('Plan sırası değişmedi', 'bilgi'); return; }
    const r = await siralamayiGonder(istek, planSurumu, (g) => depo.Plan.sirala(g));
    if (r.sonuc === 'yazildi') {
      gunlugeYaz(depo, 'plan', 'plan taslağına sıra', p.no, st);
      soyle('Sıra taslağa yazıldı · onaylanıp canlıya alınınca geçerli', 'bilgi');
      yeniden();
      return;
    }
    soyle(r.ileti, 'hata');
    if (r.yenile) await yenile();
  };
  // Rotalı TMI işinin sırası planındır (A4, 147 a): plan taslağına yazılır; taslak onaylanıp canlıya alınınca değişir.
  const planaSirala = async (p: Pkg, st: string, onceki?: string | null) => {
    if (!tmiPlani(p)?.canli) { soyle('Plana yerleşmemiş iş sıralanamaz', 'hata'); return; }
    const once = seritSirala(isler.filter((x) => x.machine === st));
    const yeni = once.filter((x) => x.id !== p.id);
    const i = onceki ? yeni.findIndex((x) => x.id === onceki) : -1;
    yeni.splice(i < 0 ? yeni.length : i, 0, p);
    await planaGonder(p, st, siralamaIstegi(once, yeni, p));
  };
  const yaz = async (p: Pkg, st: string, onceki?: string | null) => {
    const plan = tasimaPlani(isler, p, st, onceki);
    for (const x of plan.yazilacaklar) await depo.DB.put('pkgs', x);
    if (plan.tasindi && p.status !== 'draft') {
      depo.Bus.send({ type: 'pkg-removed', id: p.id });
      depo.Bus.send({ type: 'pkg', id: p.id, no: p.no, rev: p.rev, version: p.version, machine: st });
    } else depo.Bus.send({ type: 'pkg-order', machine: st });
    gunlugeYaz(depo, 'plan', plan.tasindi ? 'istasyon değişti' : 'sıra değişti', p.no, plan.tasindi ? `${p.machine} → ${st}` : `${st} · ${plan.sira + 1}. sıra`);
    soyle(plan.tasindi ? `${p.no} → ${st}` : `${p.no} sırası güncellendi`);
    yeniden();
  };
  // Kuyruk isteği istasyonun bütün açık TMI işleriyle gider (gizli tamamlananlar dahil): sunucu da aynı işleri sayar, eksik liste 409 alır.
  const istasyonPaketleri = (st: string) => seritSirala(pk.liste.filter((x) => x.machine === st));
  const kuyrukGonder = async (p: Pkg | null, st: string, istek: KuyrukIstegi | null) => {
    if (!istek) { soyle('Kuyruk sırası değişmedi', 'bilgi'); return; }
    try {
      await depo.Kuyruk.sirala(istek);
      gunlugeYaz(depo, 'plan', 'kuyruk sırası', p?.no ?? st, st);
      soyle(p ? `${p.no} kuyruk sırası güncellendi` : `${st} kuyruk sırası güncellendi`);
    } catch (e) {
      soyle((e as { message?: string } | null)?.message || 'Kuyruk sırası yazılamadı', 'hata');
    }
    yeniden();
  };
  const kuyrukTasi = async (p: Pkg, st: string, onceki?: string | null) => {
    if (!kuyrukDuzenle) { soyle('Yetkin yok: Üretim kuyruğunun sırasını değiştirme', 'hata'); return; }
    await kuyrukGonder(p, st, kuyrukTasimaIstegi(st, istasyonPaketleri(st), p, onceki));
  };
  const planaDon = (st: string) => onayYaz({
    baslik: 'Plan sırasına dön', onayMetni: 'Plan sırasına dön',
    metin: `${st} istasyonunun Hazırlık sırası silinir; kuyruk yeniden canlı plan sırasıyla dizilir.`,
    devam: () => {
      void depo.Kuyruk.planaDon(st).then(
        () => { gunlugeYaz(depo, 'plan', 'kuyruk plan sırasına döndü', st); soyle(`${st} kuyruğu plan sırasında`); },
        (e: unknown) => { soyle((e as { message?: string } | null)?.message || 'Kuyruk plan sırasına dönemedi', 'hata'); },
      ).finally(yeniden);
    },
  });
  // Plana öner: kuyruğun dizilişi kaynak başına plan taslağına yazılır (A4 komutu); müdür onaylayıp canlıya alınca plan da böyle olur.
  const planaOner = async (st: string) => {
    if (!izinli('plan.edit')) return;
    const istekler = planaOneriIstekleri(istasyonPaketleri(st).filter(kuyrukIsiMi));
    if (!istekler.length) { soyle('Sıra planla aynı', 'bilgi'); return; }
    for (const istek of istekler) {
      const r = await siralamayiGonder(istek, planSurumu, (g) => depo.Plan.sirala(g));
      if (r.sonuc !== 'yazildi') { soyle(r.ileti, 'hata'); if (r.yenile) await yenile(); return; }
    }
    gunlugeYaz(depo, 'plan', 'kuyruk plana önerildi', st, `${istekler.length} kaynak`);
    soyle('Kuyruk sırası plan taslağına yazıldı · onaylanıp canlıya alınınca geçerli', 'bilgi');
    await yenile();
  };
  // TMI'den gelen işin istasyonu TMI planından değişir; aynı şeritte sıra değiştirme serbesttir.
  const tasi = async (p: Pkg, st: string, onceki?: string | null) => {
    if (tmiIsi(p) && p.machine !== st) { soyle('İstasyon CORE planından değişir', 'hata'); return; }
    if (kuyrukIsiMi(p)) { await kuyrukTasi(p, st, onceki); return; }
    if (!izinli('plan.edit')) return;
    if (tmiPlani(p)) { await planaSirala(p, st, onceki); return; }
    const mt = istasyonBul(ayarlar.tesis, st).t;
    const pt = p.opType && Object.hasOwn(OPTYPE_ADLARI, p.opType) ? p.opType : 'cnc';
    if (bilinen.has(st) && mt !== pt) {
      onayYaz({
        baslik: 'İstasyon tipi farklı', onayMetni: 'Taşı',
        metin: `${p.no} bir ${OPTYPE_ADLARI[pt]} paketi; ${st} istasyonu ${OPTYPE_ADLARI[mt] ?? OPTYPE_ADLARI.cnc} tipinde. Yine de taşınsın mı?`,
        devam: () => { void yaz(p, st, onceki); },
      });
      return;
    }
    await yaz(p, st, onceki);
  };
  const adim = (p: Pkg, st: string, yon: -1 | 1) => {
    const L = seritSirala(isler.filter((x) => x.machine === st));
    if (kuyrukIsiMi(p)) {
      const h = kuyrukAdimHedefi(L, p, yon);
      if (h !== null) void kuyrukTasi(p, st, h);
      return;
    }
    if (tmiPlani(p)) {
      if (!izinli('plan.edit')) return;
      if (!tmiPlani(p)?.canli) { soyle('Plana yerleşmemiş iş sıralanamaz', 'hata'); return; }
      void planaGonder(p, st, adimIstegi(L, p, yon));
      return;
    }
    const i = L.findIndex((x) => x.id === p.id);
    const j = i + yon;
    if (j < 0 || j >= L.length) return;
    void tasi(p, st, yon < 0 ? L[j]!.id : L[j + 1]?.id);
  };
  const birak = (o: DragEvent, st: string, onceki?: string) => {
    o.preventDefault();
    o.stopPropagation();
    const x = pk.liste.find((q) => q.id === o.dataTransfer.getData('text/plain'));
    uzerindeYaz(null);
    if (x && x.id !== onceki) void tasi(x, st, onceki);
  };

  // Makine ve Kişi görünümü: aynı şeritte bırakmak sırayı değiştirir (istasyon sırasına işlenir), başka şeride bırakmak saha atamasıdır.
  const kisiAdi = (id: string): string => kisiler.find((u) => u.id === id)?.name ?? `Kişi ${id}`;
  const suankiYer = (p: Pkg): string => {
    const y = isinYeri(p);
    return y?.tur === 'kisi' ? kisiAdi(String(y.id)) : p.mc || p.machine;
  };
  // İşin plandaki istasyonu: atanmış işte planın makinesininki (iş başka istasyona verilmiş olabilir), değilse kartın istasyonu.
  const planIstasyonu = (p: Pkg): string => {
    const s = sahaAtamasi(p);
    return (s?.tur === 'makine' && s.plan ? makineBul(ayarlar.tesis, s.plan)?.st : null) ?? p.machine;
  };
  // Makine adayları: önce planın istasyonu, sonra öteki istasyonlar (onayla verilir; ad istasyonu da söyler).
  const hedefAdaylari = (p: Pkg): SahaHedefi[] => {
    const y = isinYeri(p);
    const plan = planIstasyonu(p);
    const makineAdi = (m: { id: string; name: string }) => (m.name && m.name !== m.id ? `${m.id} · ${m.name}` : m.id);
    const adaylar: SahaHedefi[] = y?.tur === 'kisi'
      ? kisiler.map((u) => ({ tur: 'kisi', kod: u.id, ad: u.name }))
      : [...istasyonListesi(ayarlar.tesis)].sort((a, b) => Number(b.id === plan) - Number(a.id === plan)).flatMap((s) => s.mcs.map((m): SahaHedefi => (
        { tur: 'makine', kod: m.id, ad: s.id === plan ? makineAdi(m) : `${makineAdi(m)} (${s.id}, başka istasyon)`, st: s.id })));
    // Planın yeri listede yoktur: oraya dönüş kartın "Plana dön" düğmesidir, neden istemez.
    return adaylar.filter((h) => sahaHedefReddi(p, h, y, bolunmusMu(p)) === null && !planYeriMi(p, h));
  };
  // Atanmış işin plandaki yeri: makinede atamanın plan adı (makine kodu), kişide planın kişi kaynağı.
  const planYeriMi = (p: Pkg, h: SahaHedefi): boolean => {
    const s = sahaAtamasi(p);
    if (!s) return false;
    const k = tmiPlani(p)?.kaynak;
    return h.tur === 'makine' ? s.plan === h.kod : k?.tur === 'kisi' && String(k.id) === h.kod;
  };
  const sahaAc = (p: Pkg, h: SahaHedefi | null) => {
    if (!ataDuzenle) { soyle('Yetkin yok: Üretim kuyruğunda işi başka makineye ya da kişiye verme', 'hata'); return; }
    const red = h ? sahaHedefReddi(p, h, isinYeri(p), bolunmusMu(p)) : null;
    if (red) { soyle(red, 'hata'); return; }
    const secenekler = h ? [] : hedefAdaylari(p);
    if (!h && !secenekler.length) { soyle(sahaHedefReddi(p, { tur: 'makine', kod: '', ad: '' }, isinYeri(p), bolunmusMu(p)) ?? 'Verilecek başka yer yok', 'hata'); return; }
    const plan = planIstasyonu(p);
    sahaYaz({
      p, hedef: h, secenekler, plandaki: sahaAtamasi(p)?.plan ?? suankiYer(p), sabit: tmiPlani(p)?.sabit ?? null,
      uyari: (x) => baskaIstasyonUyarisi(ayarlar.tesis, plan, x),
    });
  };
  const sahaGonder = async (s: SahaSonucu) => {
    const ist = saha;
    const id = ist ? isEmriKimligi(ist.p) : null;
    if (!ist || id === null) return;
    sahaYaziliyorYaz(true);
    try {
      const parcaNo = parcaNumarasi(ist.p);
      const r = await depo.Saha.ver({
        isEmriId: id, tur: s.hedef.tur, hedef: s.hedef.kod, neden: s.neden, ...(s.aciklama ? { aciklama: s.aciklama } : {}),
        ...(ist.uyari(s.hedef) ? { onay: true as const } : {}), ...(parcaNo === null ? {} : { parcaNo }),
      });
      soyle(`${ist.p.no} → ${s.hedef.ad}${r.duraklatildi ? ' · eski yerde duraklatıldı' : ''} · plan değişmedi`);
      sahaYaz(null);
    } catch (e) {
      soyle(hataMetni(e, 'İş başka yere verilemedi'), 'hata');
    } finally {
      sahaYaziliyorYaz(false);
      yeniden();
    }
  };
  const sahaPlanaDon = (p: Pkg) => {
    const s = sahaAtamasi(p);
    const id = isEmriKimligi(p);
    if (!s || id === null) return;
    onayYaz({
      baslik: 'Plana dön', onayMetni: 'Plana dön',
      metin: `${p.no} Hazırlık ataması kalkar, iş plandaki yerine (${s.plan ?? 'plan'}) döner. İş çalışıyorsa duraklatılır.`,
      devam: () => {
        void depo.Saha.planaDon(id, parcaNumarasi(p)).then(
          (r) => { soyle(`${p.no} planındaki yerde${r.duraklatildi ? ' · duraklatıldı' : ''}`); },
          (e: unknown) => { soyle(hataMetni(e, 'Plana dönülemedi'), 'hata'); },
        ).finally(yeniden);
      },
    });
  };
  const birakKaynak = (o: DragEvent, h: SahaHedefi, onceki?: string) => {
    o.preventDefault();
    o.stopPropagation();
    const x = pk.liste.find((q) => q.id === o.dataTransfer.getData('text/plain'));
    uzerindeYaz(null);
    if (!x || x.id === onceki) return;
    if (kaynakSeridi(x, gorunum) === hedefSeridi(h)) void tasi(x, x.machine, onceki);
    else if (planYeriMi(x, h)) sahaPlanaDon(x);
    else sahaAc(x, h);
  };
  const adimSerit = (p: Pkg, L: readonly Pkg[], yon: -1 | 1) => {
    const i = L.findIndex((x) => x.id === p.id);
    const j = i + yon;
    if (j < 0 || j >= L.length) return;
    void tasi(p, p.machine, yon < 0 ? L[j]!.id : L[j + 1]?.id);
  };
  // Telefonda sürükleme yok: karta uzun basınca hedef listesi açılır.
  const uzunBas = useRef<number | null>(null);
  const uzunBasYeri = useRef<{ x: number; y: number } | null>(null);
  const uzunBasBitir = () => { if (uzunBas.current !== null) { window.clearTimeout(uzunBas.current); uzunBas.current = null; } };

  const kart = (p: Pkg, st: string, sc: Tahmin | undefined, ref: PlanReferansi | undefined, kaynak?: { h: SahaHedefi | null; L: readonly Pkg[] }) => {
    const r = R[p.id];
    const iyi = r?.good || 0;
    const termin = terminCoz(p.due, p.createdAt);
    const gec = !!(termin && sc && sc.end && sc.end > termin);
    const calisiyor = r?.state === 'running';
    const dur = KART_DURUMLARI[kartDurumu(p, r)];
    const oynar = (kuyrukIsiMi(p) ? kuyrukDuzenle : planDuzenle) || (kaynak !== undefined && ataDuzenle && tmiIsi(p));
    const s = sahaAtamasi(p);
    const sabit = tmiPlani(p)?.sabit;
    const uzun = kaynak !== undefined && dar && ataDuzenle && tmiIsi(p);
    return (
      <div key={p.id} className="tc-ay3-kutu tc-ay3-kart" data-kayma={p.id} data-gec={gec || undefined} data-suruklenen={surukle === p.id || undefined}
        data-uzerinde={(surukle && surukle !== p.id && uzerinde === p.id) || undefined}
        draggable={oynar} aria-label={`${p.no} ${p.part || 'Adsız parça'}`}
        onDragStart={(o) => { surukleYaz(p.id); o.dataTransfer.setData('text/plain', p.id); }}
        onDragEnd={() => { surukleYaz(null); uzerindeYaz(null); }}
        onDragOver={(o) => { if (surukle) { o.preventDefault(); uzerindeYaz(p.id); } }}
        onDrop={(o) => { if (kaynak?.h) birakKaynak(o, kaynak.h, p.id); else if (kaynak) { o.preventDefault(); uzerindeYaz(null); } else birak(o, st, p.id); }}
        onPointerDown={uzun ? (o) => {
          if (o.pointerType === 'mouse') return;
          uzunBasBitir();
          uzunBasYeri.current = { x: o.clientX, y: o.clientY };
          uzunBas.current = window.setTimeout(() => { uzunBas.current = null; sahaAc(p, null); }, UZUN_BAS_MS);
        } : undefined}
        onPointerUp={uzun ? uzunBasBitir : undefined} onPointerCancel={uzun ? uzunBasBitir : undefined}
        onPointerMove={uzun ? (o) => { const y = uzunBasYeri.current; if (y && Math.hypot(o.clientX - y.x, o.clientY - y.y) > UZUN_BAS_TOLERANS_PX) uzunBasBitir(); } : undefined}
        onContextMenu={uzun ? (o) => o.preventDefault() : undefined} data-uzun={uzun || undefined}>
        <div className="tc-ay3-kart-ust">
          <span className="mono">{p.no}</span>
          {p.priority === 'urgent' && <Cip renk="stop">Acil</Cip>}
          <Cip renk={dur.renk}>{calisiyor ? 'Çalışıyor' : dur.etiket}</Cip>
          <KuyrukPlanCipi p={p} r={ref} ayrinti={karsilastir} />
          {sabit && <Cip renk="hold" simge="lock" baslik="Plan bu işi yerinde tutuyor; saha ataması planı değiştirmez">{SABIT_ADLARI[sabit]}</Cip>}
        </div>
        <b>{p.part || 'Adsız parça'}</b>
        <small className="tc-ay3-not">{p.op || ''} · Rev {p.rev}</small>
        {s && <SahaRozeti s={s} planaDon={ataDuzenle ? () => sahaPlanaDon(p) : null} />}
        <progress className="tc-ay3-cubuk" max={1} value={p.target ? Math.min(1, iyi / p.target) : 0} aria-label="İlerleme" />
        <div className="tc-ay3-iki"><span>{sayi(iyi)} / {sayi(p.target || 0)}</span><span>{dakikaMetni(kalanMs(p, r))}</span></div>
        <div className="tc-ay3-iki">
          <span>{sc?.start ? `Başlar ${gunAySaat(sc.start)}` : ''}</span>
          <span className={gec ? 'tc-ay3-gec' : undefined}>{sc?.end ? `Biter ${gunAySaat(sc.end)}` : sc ? 'Takvime sığmıyor' : ''}</span>
        </div>
        {p.due && <div className="tc-ay3-iki"><span>Termin {p.due}</span>{gec && <span className="tc-ay3-gec">Gecikecek</span>}</div>}
        {karsilastir && ref?.saat && <small className="tc-ay3-not">Planda {gunAySaat(Date.parse(ref.saat.baslangic))} – {gunAySaat(Date.parse(ref.saat.bitis))}</small>}
        {oynar && (
          <div className="tc-ay3-dugmeler">
            <button type="button" className="tc-ay3-secim" onClick={() => (kaynak ? adimSerit(p, kaynak.L, -1) : adim(p, st, -1))} aria-label="Yukarı"><Simge ad="up" boyut="k" /></button>
            <button type="button" className="tc-ay3-secim" onClick={() => (kaynak ? adimSerit(p, kaynak.L, 1) : adim(p, st, 1))} aria-label="Aşağı"><Simge ad="down" boyut="k" /></button>
            {kaynak && ataDuzenle && tmiIsi(p) && (
              <button type="button" className="tc-ay3-secim" onClick={() => sahaAc(p, null)}>Başka yere ver</button>
            )}
            {planDuzenle && !kaynak && (
              <select className="tc-ay3-secim" aria-label="İstasyona taşı" value={bilinen.has(st) ? st : ''} disabled={tmiIsi(p)}
                title={tmiIsi(p) ? 'İstasyon CORE planından değişir' : undefined}
                onChange={(o) => { if (o.target.value) void tasi(p, o.target.value); }}>
                <option value="">Taşı…</option>
                {istasyonListesi(ayarlar.tesis).map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
              </select>
            )}
          </div>
        )}
      </div>
    );
  };

  // kaynak: Makine ya da Kişi görünümünün şeridi; h null ise şerit hedef değildir (makinesi belirsiz işler).
  const serit = (id: string, baslik: string, alt: string, L: readonly Pkg[], istasyonlu: boolean, kaynak?: { h: SahaHedefi | null; takvim?: string }) => {
    const sirali = seritSirala(L);
    const takvimId = istasyonlu ? id : kaynak?.takvim;
    const sc = takvimId ? takvimle(takvimId, sirali.map((p) => ({ ms: bitti(p) ? 0 : kalanMs(p, R[p.id]) })), simdi, ayarlar) : [];
    const toplam = sirali.reduce((t, p) => t + (bitti(p) ? 0 : kalanMs(p, R[p.id])), 0);
    const son = sc.length ? sc[sc.length - 1]!.end : null;
    const refler = istasyonlu ? planReferanslari(sirali) : new Map<Pkg, PlanReferansi>();
    const ozet = planFarkOzeti(refler.values());
    const hazirlikSirali = istasyonlu && sirali.some((p) => kuyrukSirasi(p) !== null);
    const oneri = istasyonlu && planDuzenle && ozet !== null && ozet.tur !== 'ayni';
    const yanYana = istasyonlu && karsilastir;
    const kartlar = (
      <>
        {sirali.map((p, i) => kart(p, kaynak ? p.machine : id, sc[i], refler.get(p), kaynak ? { h: kaynak.h, L: sirali } : undefined))}
        {!sirali.length && <small className="tc-ay3-not tc-ay3-serit-bos">{duzenle && !dar ? 'İş emri sürükle' : 'İş yok'}</small>}
      </>
    );
    return (
      <section key={id} className="tc-ay3-kutu tc-ay3-serit" aria-label={`Şerit ${baslik}`} data-karsilastir={yanYana || undefined} data-uzerinde={(surukle && uzerinde === `serit:${id}`) || undefined}
        onDragOver={(o) => { if (surukle) { o.preventDefault(); if (uzerinde !== `serit:${id}` && !sirali.some((p) => p.id === uzerinde)) uzerindeYaz(`serit:${id}`); } }}
        onDrop={(o) => { if (kaynak?.h) birakKaynak(o, kaynak.h); else if (istasyonlu) birak(o, id); else { o.preventDefault(); uzerindeYaz(null); } }}>
        <div className="tc-ay3-serit-bas">
          <b className="mono">{baslik}</b><small className="tc-ay3-not" title={alt}>{alt}</small>
          <div className="tc-ay3-not">{sirali.length} iş · {dakikaMetni(toplam)}{son ? ` · biter ${gunAySaat(son)}` : ''}</div>
          {istasyonlu && suankiDurus(id, simdi, ayarlar.planliDuruslar, ayarlar.tesis) && <Cip renk="done">Planlı duruşta</Cip>}
          {ozet && <Cip renk={REFERANS_RENGI[ozet.tur]} simge="gantt" baslik="Kuyruk Hazırlık'ın sırasıdır; plan referanstır">{ozet.metin}</Cip>}
        </div>
        {yanYana ? (
          <div className="tc-ay3-karsilastir">
            <PlanSutunu istasyon={id} refler={refler} />
            <div className="tc-ay3-karsilastir-sutun" role="group" aria-label={`Kuyruk ${baslik}`}>
              <small className="tc-ay3-not tc-ay3-karsilastir-bas"><Simge ad="list" boyut="k" />Kuyruk</small>
              {kartlar}
            </div>
          </div>
        ) : kartlar}
        {((kuyrukDuzenle && hazirlikSirali) || oneri) && (
          <div className="tc-ay3-dugmeler tc-ay3-serit-alt">
            {kuyrukDuzenle && hazirlikSirali && <Dugme simge="rotate" onClick={() => planaDon(id)}>Plan sırasına dön</Dugme>}
            {oneri && <Dugme simge="gantt" onClick={() => { void planaOner(id); }}>Plana öner</Dugme>}
          </div>
        )}
      </section>
    );
  };

  const sahipsiz = isler.filter((p) => !bilinen.has(p.machine));
  const kok = useKayma(`${karsilastir}|${wc}|${bitenler}`);
  return (
    <div className="tc-ay3-sayfa">
      <div className="tc-ay3-arac tc-ay3-kuyruk-arac">
        {ortakTesis ? null : <IsMerkeziSuzgeci deger={wc} degistir={wcYaz} />}
        <Secmeli etiket="Kuyruk türü" deger={gorunum} degistir={gorunumYaz}
          secenekler={[{ k: 'istasyon', etiket: 'İstasyon' }, { k: 'makine', etiket: 'Makine' }, { k: 'kisi', etiket: 'Kişi' }]} />
        {dar && (
          <Dugme simge="eye" aria-expanded={gorunumAcik} aria-controls="tc-ay3-kuyruk-gorunum" onClick={() => gorunumAcikYaz((a) => !a)}>
            Görünüm
          </Dugme>
        )}
        {(!dar || gorunumAcik) && (
          <div id="tc-ay3-kuyruk-gorunum" className="tc-ay3-kuyruk-gorunum">
            <IsaretKutusu etiket="Tamamlananları göster" checked={bitenler} onChange={(o) => bitenlerYaz(o.target.checked)} />
            <IsaretKutusu etiket="Planla karşılaştır" checked={karsilastir} onChange={(o) => karsilastirYaz(o.target.checked)} />
            <span className="tc-ay3-bosluk" />
            <small className="tc-ay3-not">Tahminler vardiya, mola ve planlı duruşlara göre · kalan adet × çevrim süresi</small>
          </div>
        )}
      </div>
      <div className="tc-ay3-seritler" ref={kok}>
        {sahipsiz.length > 0 && serit('-', 'Atanmamış', 'İstasyonu tanımsız', sahipsiz, false)}
        {gorunum === 'istasyon' && seritler.map((s) => serit(s.id, s.id, s.name + (s.wcName ? ` · ${s.wcName}` : ''), isler.filter((p) => p.machine === s.id), true))}
        {gorunum === 'makine' && seritler.flatMap((s) => {
          const ist = isler.filter((p) => p.machine === s.id);
          const kodlar = new Set(s.mcs.map((m) => m.id));
          const belirsiz = ist.filter((p) => !p.mc || !kodlar.has(p.mc));
          return [
            ...s.mcs.map((m) => serit(`makine:${s.id}:${m.id}`, m.id, `${m.name || m.id} · ${s.id}`, ist.filter((p) => p.mc === m.id), false,
              { h: { tur: 'makine', kod: m.id, ad: m.id, st: s.id }, takvim: s.id })),
            ...(belirsiz.length ? [serit(`makine:${s.id}:-`, `${s.id} · makinesiz`, 'Makinesi belli olmayan ya da kişiye bağlı işler', belirsiz, false, { h: null, takvim: s.id })] : []),
          ];
        })}
        {gorunum === 'kisi' && kisiSeritleri(kisiler, seritler.map((s) => s.id), isler).map((k) => (
          serit(`kisi:${k.id}`, k.ad, k.istasyonlar.join(', ') || 'İstasyon ataması yok', k.isler, false, { h: { tur: 'kisi', kod: k.id, ad: k.ad } })
        ))}
      </div>
      <OnayPenceresi acik={onay !== null} baslik={onay?.baslik ?? ''} onayMetni={onay?.onayMetni}
        onayla={() => { const o = onay; onayYaz(null); o?.devam(); }} vazgec={() => onayYaz(null)}>
        <p>{onay?.metin}</p>
      </OnayPenceresi>
      <SahaPenceresi istek={saha} sonuc={saha ? R[saha.p.id] : undefined} yukleniyor={sahaYaziliyor}
        gonder={(x) => { void sahaGonder(x); }} vazgec={() => sahaYaz(null)} />
    </div>
  );
}

// Kişi görünümünün şeritleri: görünen istasyonlara atanmış kişiler ve kişi kaynaklı işi olan herkes. İş, kişi kaynağına (saha ataması
// dahil) göre düşer; kişisi listede olmayan iş kimlikle görünür.
export function kisiSeritleri(kisiler: readonly User[], istasyonlar: readonly string[], isler: readonly Pkg[]) {
  const gorunen = new Set(istasyonlar);
  const sonuc = new Map<string, { id: string; ad: string; istasyonlar: string[]; isler: Pkg[] }>();
  for (const u of kisiler) {
    const ist = [...new Set([u.st, ...(u.sts ?? [])].filter((x): x is string => !!x && gorunen.has(x)))];
    if (ist.length) sonuc.set(u.id, { id: u.id, ad: u.name, istasyonlar: ist, isler: [] });
  }
  for (const p of isler) {
    const y = isinYeri(p);
    if (y?.tur !== 'kisi' || !gorunen.has(p.machine)) continue;
    const id = String(y.id);
    const k = sonuc.get(id) ?? { id, ad: kisiler.find((u) => u.id === id)?.name ?? `Kişi ${id}`, istasyonlar: [], isler: [] };
    k.isler.push(p);
    sonuc.set(id, k);
  }
  return [...sonuc.values()].sort((a, b) => b.isler.length - a.isler.length || a.ad.localeCompare(b.ad, 'tr'));
}

// Telefon genişliği (pano.css'teki 767 px sınırı): tablet ve masaüstü düzeni değişmez.
const telefonMu = (): boolean => window.innerWidth < 768;
function useTelefon(): boolean {
  const [telefon, telefonYaz] = useState(telefonMu);
  useEffect(() => {
    const f = () => telefonYaz(telefonMu());
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return telefon;
}

// Şeridin canlı plan sırası, kuyruğun yanında salt okunur: plandaki yeri kuyruktakinden farklı ya da plana yeni girmiş iş vurgulanır.
function PlanSutunu({ istasyon, refler }: { istasyon: string; refler: ReadonlyMap<Pkg, PlanReferansi> }) {
  const satirlar = [...refler].filter(([, r]) => r.tur !== 'disi')
    .map(([p, r]) => ({ p, r, d: tmiPlani(p)! }))
    .sort((a, b) => (a.d.sira ?? 0) - (b.d.sira ?? 0) || (a.d.kaynak?.tur ?? '').localeCompare(b.d.kaynak?.tur ?? '') || (a.d.kaynak?.id ?? 0) - (b.d.kaynak?.id ?? 0));
  return (
    <div className="tc-ay3-karsilastir-sutun" role="group" aria-label={`Canlı plan ${istasyon}`}>
      <small className="tc-ay3-not tc-ay3-karsilastir-bas" title="Canlı plan (referans); sıra kuyrukta değişir"><Simge ad="gantt" boyut="k" />Canlı plan</small>
      {satirlar.map(({ p, r, d }) => (
        <div key={p.id} className="tc-ay3-plan-satir" data-fark={r.tur === 'ayni' ? undefined : r.tur} aria-label={`${p.no} ${r.metin}`}>
          <b className="mono">{d.sira}.</b>
          <span className="tc-ay3-plan-ad"><span className="mono">{p.no}</span> {p.part || 'Adsız parça'}</span>
          <small className="tc-ay3-not">{r.saat ? `${gunAySaat(Date.parse(r.saat.baslangic))} – ${gunAySaat(Date.parse(r.saat.bitis))}` : r.metin}</small>
        </div>
      ))}
      {!satirlar.length && <small className="tc-ay3-not tc-ay3-serit-bos">Planda iş yok</small>}
    </div>
  );
}

// Sıra değişince kartlar eski yerinden yenisine kayar (FLIP): yeni yer ölçülür, kart eski yerine çekilir, sonra hareket süresiyle bırakılır.
// Yerler şerit kabına göre tutulur, kaydırma kayma sayılmaz; düzen (karşılaştırma, süzgeç) değişince yalnız yerler yenilenir.
function useKayma(duzen: string) {
  const kok = useRef<HTMLDivElement>(null);
  const once = useRef<{ duzen: string; yer: Map<string, { x: number; y: number }> } | null>(null);
  useLayoutEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const kr = k.getBoundingClientRect();
    const ogeler = [...k.querySelectorAll<HTMLElement>('[data-kayma]')];
    const yer = new Map(ogeler.map((el) => {
      const r = el.getBoundingClientRect();
      return [el.dataset.kayma ?? '', { x: r.left - kr.left + k.scrollLeft, y: r.top - kr.top + k.scrollTop }] as const;
    }));
    const o = once.current;
    once.current = { duzen, yer };
    if (!o || o.duzen !== duzen) return undefined;
    const kayanlar = ogeler.filter((el) => {
      const a = o.yer.get(el.dataset.kayma ?? ''), b = yer.get(el.dataset.kayma ?? '');
      if (!a || !b || (a.x === b.x && a.y === b.y)) return false;
      el.style.setProperty('--kayma-x', `${a.x - b.x}px`);
      el.style.setProperty('--kayma-y', `${a.y - b.y}px`);
      el.setAttribute('data-kayiyor', '');
      return true;
    });
    if (!kayanlar.length) return undefined;
    void k.offsetHeight;
    const birak = () => { for (const el of kayanlar) el.removeAttribute('data-kayiyor'); };
    const a = requestAnimationFrame(birak);
    return () => { cancelAnimationFrame(a); birak(); };
  });
  return kok;
}

const REFERANS_RENGI: Record<PlanReferansTuru, 'idle' | 'hold' | 'stop' | 'cmm'> = { ayni: 'idle', farkli: 'hold', disi: 'stop', yeni: 'cmm' };

// Kuyruktaki işin canlı plandaki yeri; plan dışı iş PlanCipi'nin etiketiyle zaten görünür.
function PlanReferansCipi({ r }: { r: PlanReferansi }) {
  return <Cip renk={REFERANS_RENGI[r.tur]} simge="gantt" baslik="Canlı plan (referans)">{r.metin}</Cip>;
}

// Kuyruk Hazırlık'ın sırasıdır (892 a): kartta plan tek çiptir ve yalnız planla fark varsa görünür; plan durumu, sıra onayı ve
// plandaki yer "Planla karşılaştır" açıkken ayrıntıdır.
function KuyrukPlanCipi({ p, r, ayrinti }: { p: Pkg; r: PlanReferansi | undefined; ayrinti: boolean }) {
  if (ayrinti) return <><PlanCipi p={p} />{r && r.tur !== 'disi' && <PlanReferansCipi r={r} />}</>;
  const e = planEtiketi(p);
  if (e === 'planlanmadi' || e === 'kaynak-farkli') return <Cip renk={e === 'planlanmadi' ? 'idle' : 'stop'} simge="alert" baslik="Kuyruk Hazırlık'ın sırasıdır; plan referanstır">{PLAN_ETIKETI[e]}</Cip>;
  return r && (r.tur === 'farkli' || r.tur === 'yeni') ? <PlanReferansCipi r={r} /> : null;
}

// Rotalı işin plan durumu ve taslaktaki sıra (hazirlik.ts PlanChip).
export function PlanCipi({ p, sira = false }: { p: Pkg; sira?: boolean }) {
  const e = planEtiketi(p);
  const d = tmiPlani(p);
  const o = siraOnayi(p);
  return (
    <>
      {e && <Cip renk={e === 'planlanmadi' ? 'idle' : e === 'kaynak-farkli' ? 'stop' : 'hold'} simge={e === 'hazirlik-bekliyor' ? 'clock' : 'alert'}>{PLAN_ETIKETI[e]}</Cip>}
      {o && <Cip renk={o === 'taslakta' ? 'idle' : 'hold'} simge="clock" baslik="Sıra canlıya plan onaylanıp canlıya alınınca geçer">{SIRA_ONAYI[o]}</Cip>}
      {sira && d?.canli && d.sira ? <small className="tc-ay3-not">Plan sırası {d.sira}</small> : null}
    </>
  );
}
