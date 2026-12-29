import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  isinYeri, kuyrukIsiMi, kuyrukTasimaIstegi, planaOneriIstekleri, sahaAtamasi, siralamaIstegi, siralamayiGonder, tmiPlani, type KuyrukIstegi, type SiralamaIstegi,
} from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { bolunmusMu, parcaNumarasi } from '../../../../../../arkon/web/src/data/parca.ts';
import type { Pkg, Result, User } from '../../../../../../arkon/shared/model.ts';
import { OnayPenceresi } from '../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { istasyonBul, istasyonListesi, makineBul } from '../cekirdek/tesis.ts';
import { arkasi, birakmaYeri, enBasaYeri, isEmriKimligi, komsular } from '../takip/tahta.ts';
import { useArkon, useBelgeler } from '../veri/baglam.ts';
import { OPTYPE_ADLARI, baskaIstasyonUyarisi, sahaHedefReddi, seritSirala, tasimaPlani, tmiIsi, type SahaHedefi } from './kurallar.ts';
import { gunlugeYaz, useSoyle, useYetkiDenetimi } from './ortak.tsx';
import { SahaPenceresi, type SahaIstegi, type SahaSonucu } from './SahaAtamasi.tsx';

// İstasyon sırasının verisi ve işlemleri (kart 527, 3784, 5559). Sıra Üretim Hazırlık'ındır (519 1 c): canlı plan referanstır ve yalnız
// "Plana öner" ile taslağa gider. Taşıma üç yere yazar: açık CORE işi ve payı istasyon sırasına, bölünmüşün bütünü plan taslağına, CORE
// dışı paket kendisine. Ekran önceden oynatmaz; sunucunun cevabından sonra yeniden okunan sıra çizilir.
const PAKET_ILETILERI = ['pkg', 'pkg-removed', 'progress'] as const;
const SONUC_ILETILERI = ['progress', 'result'] as const;
const hataMetni = (e: unknown, yedek: string): string => (e as { message?: string } | null)?.message || yedek;
interface Onay { baslik: string; onayMetni: string; metin: string; devam: () => void }

export interface SiraIslemleri {
  paketler: readonly Pkg[]; sonuclar: Readonly<Record<string, Result>>; kisiler: readonly User[]; hazir: boolean; hata: boolean; yenile: () => void;
  // Yetkiler: istasyon sırası, plan taslağı ve CORE dışı paket, başka yere verme.
  kuyrukDuzenle: boolean; planDuzenle: boolean; ataDuzenle: boolean;
  siralanir: (p: Pkg) => boolean; verilir: (p: Pkg) => boolean;
  // gorunen: işin sütununda süzgeçten geçen paketler, çizildikleri sırayla.
  birak: (p: Pkg, istasyon: string, gorunen: readonly Pkg[], ustundeki: string | null) => void;
  verYaDaDon: (p: Pkg, h: SahaHedefi) => void;
  ver: (p: Pkg) => void;
  // sessiz: sonucu ekranın kendisi söylüyorsa başarı bildirimi çıkmaz; ret her zaman söylenir.
  adim: (p: Pkg, gorunen: readonly Pkg[], yon: -1 | 1 | 'bas', sessiz?: boolean) => void;
  yaziliyor: boolean;
  adimVar: (p: Pkg, gorunen: readonly Pkg[], yon: -1 | 1 | 'bas') => boolean;
  istasyonaTasi: (p: Pkg, istasyon: string) => void;
  sahaPlanaDon: (p: Pkg) => void; planaDon: (istasyon: string) => void; planaOner: (istasyon: string) => void;
  pencereler: ReactNode;
}

export function useSiraIslemleri(degisti: () => void): SiraIslemleri {
  const { depo, ayarlar, yetkiVar, saltOkunur } = useArkon();
  const izinli = useYetkiDenetimi();
  const soyle = useSoyle();
  const pk = useBelgeler<Pkg>('pkgs', PAKET_ILETILERI);
  const rs = useBelgeler<Result>('results', SONUC_ILETILERI);
  const islemler = useOturum().data?.islemler ?? [];
  const [onay, onayYaz] = useState<Onay | null>(null);
  const [kisiler, kisilerYaz] = useState<User[]>([]);
  const [saha, sahaYaz] = useState<SahaIstegi | null>(null);
  const [sahaYaziliyor, sahaYaziliyorYaz] = useState(false);
  const planDuzenle = !saltOkunur && yetkiVar('plan.edit');
  // Kuyruk işlemi Arkon rolünden değil TMI yetkisinden gelir (522 2 a); sunucu ayrıca Arkon rolünü ve iş merkezi kapsamını denetler.
  const kuyrukDuzenle = !saltOkunur && islemler.includes('arkon.kuyruk-sirala');
  // Saha ataması ayrı işlemdir (3784): sıra değiştirmekten güçlüdür, iş başka makineye ya da kişiye geçer.
  const ataDuzenle = !saltOkunur && islemler.includes('arkon.kuyruk-ata');
  useEffect(() => {
    let canli = true;
    depo.Saha.kisiler().then((l) => { if (canli) kisilerYaz(l.filter((u) => u.active !== false)); }, () => undefined);
    return () => { canli = false; };
  }, [depo]);

  // Canlı plan sürümü paketlerden önce okunur: açılışta, sürüm yokken ve ret gelince önce sürüm, sonra paketler.
  const [planSurumu, planSurumuYaz] = useState<number | null>(null);
  const yeniden = (): Promise<void> => { rs.yenile(); degisti(); return pk.oku(); };
  // Yeni sıra okunana dek ikinci adım eski sırayla hesaplanır ve sunucudan ret alırdı: yazma sürerken adım atılmaz.
  const yaziyor = useRef(false);
  const [yaziliyor, yaziliyorYaz] = useState(false);
  const yenile = async () => {
    try { planSurumuYaz((await depo.Plan.surum()).planSurumu); } catch { planSurumuYaz(null); }
    await yeniden();
  };
  // Açılışta bir kez; düzenleme yetkisi yoksa sürüm okunmaz.
  useEffect(() => { if (planDuzenle) void yenile(); }, []);

  const R = Object.fromEntries(rs.liste.map((r) => [r.id, r]));
  // Kuyruk isteği istasyonun bütün açık TMI işleriyle gider (gizli tamamlananlar dahil): sunucu da aynı işleri sayar, eksik liste 409 alır.
  const istasyonPaketleri = (st: string) => seritSirala(pk.liste.filter((x) => x.machine === st));
  // Plan taslağı ve paketin kendi sırası yalnız açık işlerle yazılır; biten paket boşuna yeniden yazılmaz.
  const acikPaketler = (p: Pkg) => pk.liste.filter((x) => x.id === p.id || R[x.id]?.state !== 'done' || R[p.id]?.state === 'done');
  const seridi = (p: Pkg, st: string) => (kuyrukIsiMi(p) ? istasyonPaketleri(st) : seritSirala(acikPaketler(p).filter((x) => x.machine === st)));

  const planaSirala = async (p: Pkg, st: string, onceki?: string) => {
    if (!tmiPlani(p)?.canli) { soyle('Plana yerleşmemiş iş sıralanamaz', 'hata'); return; }
    const once = seridi(p, st);
    const yeni = once.filter((x) => x.id !== p.id);
    const i = onceki === undefined ? -1 : yeni.findIndex((x) => x.id === onceki);
    yeni.splice(i < 0 ? yeni.length : i, 0, p);
    const istek: SiralamaIstegi | null = siralamaIstegi(once, yeni, p);
    if (!istek) { soyle('Plan sırası değişmedi', 'bilgi'); return; }
    const r = await siralamayiGonder(istek, planSurumu, (g) => depo.Plan.sirala(g));
    if (r.sonuc === 'yazildi') {
      gunlugeYaz(depo, 'plan', 'plan taslağına sıra', p.no, st);
      soyle('Sıra taslağa yazıldı · onaylanıp canlıya alınınca geçerli', 'bilgi');
      await yeniden();
      return;
    }
    soyle(r.ileti, 'hata');
    if (r.yenile) await yenile();
  };
  const paketeYaz = async (p: Pkg, st: string, onceki?: string) => {
    const plan = tasimaPlani(acikPaketler(p), p, st, onceki);
    for (const x of plan.yazilacaklar) await depo.DB.put('pkgs', x);
    if (plan.tasindi && p.status !== 'draft') {
      depo.Bus.send({ type: 'pkg-removed', id: p.id });
      depo.Bus.send({ type: 'pkg', id: p.id, no: p.no, rev: p.rev, version: p.version, machine: st });
    } else depo.Bus.send({ type: 'pkg-order', machine: st });
    gunlugeYaz(depo, 'plan', plan.tasindi ? 'istasyon değişti' : 'sıra değişti', p.no, plan.tasindi ? `${p.machine} → ${st}` : `${st} · ${plan.sira + 1}. sıra`);
    soyle(plan.tasindi ? `${p.no} → ${st}` : `${p.no} sırası güncellendi`);
    await yeniden();
  };
  const kuyrugaYaz = async (p: Pkg, st: string, onceki?: string, sessiz = false) => {
    if (!kuyrukDuzenle) { soyle('Yetkin yok: Üretim kuyruğunun sırasını değiştirme', 'hata'); return; }
    const istek: KuyrukIstegi | null = kuyrukTasimaIstegi(st, istasyonPaketleri(st), p, onceki);
    if (!istek) { soyle('Kuyruk sırası değişmedi', 'bilgi'); return; }
    try {
      await depo.Kuyruk.sirala(istek);
      gunlugeYaz(depo, 'plan', 'kuyruk sırası', p.no, st);
      if (!sessiz) soyle(`${p.no} kuyruk sırası güncellendi`);
    } catch (e) {
      soyle(hataMetni(e, 'Kuyruk sırası yazılamadı'), 'hata');
    }
    await yeniden();
  };
  // TMI'den gelen işin istasyonu TMI planından değişir; aynı şeritte sıra değiştirme serbesttir.
  const tasi = async (p: Pkg, st: string, onceki?: string, sessiz = false) => {
    if (tmiIsi(p) && p.machine !== st) { soyle('İşin istasyonu Planlama Kokpiti\'nden değişir. Başka makineye vermek için kartı açıp "Başka yere ver"e basın', 'hata'); return; }
    if (kuyrukIsiMi(p)) { await kuyrugaYaz(p, st, onceki, sessiz); return; }
    if (!izinli('plan.edit')) return;
    if (tmiPlani(p)) { await planaSirala(p, st, onceki); return; }
    const mt = istasyonBul(ayarlar.tesis, st).t;
    const pt = p.opType && Object.hasOwn(OPTYPE_ADLARI, p.opType) ? p.opType : 'cnc';
    if (istasyonListesi(ayarlar.tesis, true).some((s) => s.id === st) && mt !== pt) {
      onayYaz({
        baslik: 'İstasyon tipi farklı', onayMetni: 'Taşı',
        metin: `${p.no} bir ${OPTYPE_ADLARI[pt]} paketi; ${st} istasyonu ${OPTYPE_ADLARI[mt] ?? OPTYPE_ADLARI.cnc} tipinde. Yine de taşınsın mı?`,
        devam: () => { void paketeYaz(p, st, onceki); },
      });
      return;
    }
    await paketeYaz(p, st, onceki);
  };
  const birak: SiraIslemleri['birak'] = (p, st, gorunen, ustundeki) => {
    const yer = birakmaYeri(seridi(p, st), gorunen, p, ustundeki);
    if (yer !== null) void tasi(p, st, yer);
    else if (p.machine !== st) void tasi(p, st);
  };
  const adimYeri = (p: Pkg, gorunen: readonly Pkg[], yon: -1 | 1 | 'bas'): { onceki: string | undefined } | null => {
    const serit = seridi(p, p.machine);
    if (yon === 'bas') { const x = enBasaYeri(serit, gorunen, p); return x === null ? null : { onceki: x }; }
    const l = komsular(gorunen, p);
    const komsu = l[l.findIndex((x) => x.id === p.id) + yon];
    if (komsu === undefined) return null;
    return { onceki: yon < 0 ? komsu.id : arkasi(serit, p, komsu) };
  };

  const adim: SiraIslemleri['adim'] = (p, gorunen, yon, sessiz) => {
    const y = yaziyor.current ? null : adimYeri(p, gorunen, yon);
    if (y === null) return;
    yaziyor.current = true;
    yaziliyorYaz(true);
    void tasi(p, p.machine, y.onceki, sessiz).finally(() => { yaziyor.current = false; yaziliyorYaz(false); });
  };

  const planaDon = (st: string) => onayYaz({
    baslik: 'Plan sırasına dön', onayMetni: 'Plan sırasına dön',
    metin: `${st} istasyonunun Hazırlık sırası silinir; kuyruk yeniden canlı plan sırasıyla dizilir.`,
    devam: () => {
      void depo.Kuyruk.planaDon(st).then(
        () => { gunlugeYaz(depo, 'plan', 'kuyruk plan sırasına döndü', st); soyle(`${st} kuyruğu plan sırasında`); },
        (e: unknown) => { soyle(hataMetni(e, 'Kuyruk plan sırasına dönemedi'), 'hata'); },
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

  const kisiAdi = (id: string): string => kisiler.find((u) => u.id === id)?.name ?? `Kişi ${id}`;
  // İşin plandaki istasyonu: atanmış işte planın makinesininki (iş başka istasyona verilmiş olabilir), değilse kartın istasyonu.
  const planIstasyonu = (p: Pkg): string => {
    const s = sahaAtamasi(p);
    return (s?.tur === 'makine' && s.plan ? makineBul(ayarlar.tesis, s.plan)?.st : null) ?? p.machine;
  };
  // Atanmış işin plandaki yeri: makinede atamanın plan adı (makine kodu), kişide planın kişi kaynağı.
  const planYeriMi = (p: Pkg, h: SahaHedefi): boolean => {
    const s = sahaAtamasi(p);
    if (!s) return false;
    const k = tmiPlani(p)?.kaynak;
    return h.tur === 'makine' ? s.plan === h.kod : k?.tur === 'kisi' && String(k.id) === h.kod;
  };
  // Makine adayları: önce planın istasyonu, sonra öteki istasyonlar (onayla verilir; ad istasyonu da söyler). Planın yeri listede yoktur:
  // oraya dönüş "Plana dön"dür, neden istemez.
  const hedefAdaylari = (p: Pkg): SahaHedefi[] => {
    const y = isinYeri(p);
    const plan = planIstasyonu(p);
    const makineAdi = (m: { id: string; name: string }) => (m.name && m.name !== m.id ? `${m.id} · ${m.name}` : m.id);
    const adaylar: SahaHedefi[] = y?.tur === 'kisi'
      ? kisiler.map((u) => ({ tur: 'kisi', kod: u.id, ad: u.name }))
      : [...istasyonListesi(ayarlar.tesis)].sort((a, b) => Number(b.id === plan) - Number(a.id === plan)).flatMap((s) => s.mcs.map((m): SahaHedefi => (
        { tur: 'makine', kod: m.id, ad: s.id === plan ? makineAdi(m) : `${makineAdi(m)} (${s.id}, başka istasyon)`, st: s.id })));
    return adaylar.filter((h) => sahaHedefReddi(p, h, y, bolunmusMu(p)) === null && !planYeriMi(p, h));
  };
  const sahaAc = (p: Pkg, h: SahaHedefi | null) => {
    if (!ataDuzenle) { soyle('Yetkin yok: Üretim kuyruğunda işi başka makineye ya da kişiye verme', 'hata'); return; }
    const y = isinYeri(p);
    const red = h ? sahaHedefReddi(p, h, y, bolunmusMu(p)) : null;
    if (red) { soyle(red, 'hata'); return; }
    const secenekler = h ? [] : hedefAdaylari(p);
    if (!h && !secenekler.length) { soyle(sahaHedefReddi(p, { tur: 'makine', kod: '', ad: '' }, y, bolunmusMu(p)) ?? 'Verilecek başka yer yok', 'hata'); return; }
    const plan = planIstasyonu(p);
    sahaYaz({
      p, hedef: h, secenekler, plandaki: sahaAtamasi(p)?.plan ?? (y?.tur === 'kisi' ? kisiAdi(String(y.id)) : p.mc || p.machine), sabit: tmiPlani(p)?.sabit ?? null,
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
      await yeniden();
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

  return {
    paketler: pk.liste, sonuclar: R, kisiler, hazir: pk.hazir && rs.hazir, hata: pk.hata, yenile: () => { void yenile(); }, kuyrukDuzenle, planDuzenle, ataDuzenle,
    siralanir: (p) => (kuyrukIsiMi(p) ? kuyrukDuzenle : planDuzenle),
    verilir: (p) => ataDuzenle && isEmriKimligi(p) !== null && !bolunmusMu(p) && R[p.id]?.state !== 'done',
    birak, adim, yaziliyor, adimVar: (p, gorunen, yon) => adimYeri(p, gorunen, yon) !== null,
    verYaDaDon: (p, h) => { if (planYeriMi(p, h)) sahaPlanaDon(p); else sahaAc(p, h); }, ver: (p) => sahaAc(p, null),
    istasyonaTasi: (p, st) => { void tasi(p, st); }, sahaPlanaDon, planaDon, planaOner: (st) => { void planaOner(st); },
    pencereler: (
      <>
        <OnayPenceresi acik={onay !== null} baslik={onay?.baslik ?? ''} onayMetni={onay?.onayMetni}
          onayla={() => { const o = onay; onayYaz(null); o?.devam(); }} vazgec={() => onayYaz(null)}>
          <p>{onay?.metin}</p>
        </OnayPenceresi>
        <SahaPenceresi istek={saha} sonuc={saha ? R[saha.p.id] : undefined} yukleniyor={sahaYaziliyor}
          gonder={(x) => { void sahaGonder(x); }} vazgec={() => sahaYaz(null)} />
      </>
    ),
  };
}
