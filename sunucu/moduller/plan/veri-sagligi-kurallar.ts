import type { ReceteRotaDurumCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { VERI_SAGLIGI_ORNEK, type VeriSagligiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { KaynakDilimiOkumasi } from './girdi/kaynaklar-kurallar.ts';

// Plana giden verinin kaynağında boş olan yerleri sayar (782). Etki metni motorun o boşlukta bugün ne yaptığıdır; kaynak satırı
// motor dosyasındadır, metin değişirse motorun davranışı da değişmiş demektir.

type Kategori = VeriSagligiCevabi['kategoriler'][number];
type Ornek = Kategori['ornekler'][number];

export interface VeriSagligiGirdisi {
  durum: ReceteRotaDurumCevabi;
  // İstasyonun plan ayarı satırı (verim, operatör ihtiyacı) olanlar; durum bunu ayırt etmez, satırı yoksa %100 ve 1 yazar.
  planAyarliIstasyonlar: ReadonlySet<string>;
  // Haftalık vardiya matrisinde en az bir satırı olan iş merkezleri.
  vardiyaliMerkezler: ReadonlySet<string>;
  // Planlama çalışmasındaki tezgâhlar; çalışma yoksa null.
  tezgahlar: readonly { id: string; ad: string; ucret: number | null; ucretIst: number | null | undefined }[] | null;
  // Planın kaynak dilimi (vardiya, iş merkezi haftası, kişi görevi); okunamazsa null (4301).
  kaynak: Pick<KaynakDilimiOkumasi, 'vardiyalar' | 'istasyon' | 'takvim' | 'kisiler'> | null;
}

// 4301: ayar isteyen adımı olan ve iş merkezinin haftalık vardiyalarının hiçbirinde ayarcı çalışmayan makine. Motor kuralı (engine.js
// ayarciAcik): tezgâhın açık saatiyle ayarcının vardiya tanımı hiç örtüşmüyorsa ayarlı adım o tezgâha yerleşmez. Haftası olmayan iş merkezinde
// tezgâh atölyenin günlerinde çalışır (kaynaklar-kurallar merkezHaftasi); ayarcı atölyenin o gün açık vardiyasındaysa çalışır. Vardiyası olan
// hiç ayarcı yoksa motor ayarcı sınırını uygulamaz (159 b), liste boştur. Molalar sayılmaz. Saatler hafta içinde dakikadır.
const HAFTA_DK = 7 * 1440;
const dakika = (s: string): number => { const [h, m] = s.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };
function ayarcisizTezgahlar(d: ReceteRotaDurumCevabi, k: VeriSagligiGirdisi['kaynak']): { eksik: Ornek[]; toplam: number } | null {
  if (k === null || k.istasyon === null || k.takvim === null || k.kisiler === null || d.routes === null) return null;
  const ist = k.istasyon, takvim = k.takvim;
  const aralik = new Map(k.vardiyalar.map((v) => { const a = dakika(v.bas), b = dakika(v.bit); return [v.id, [a, b > a ? b - a : b + 1440 - a] as const]; }));
  const merkezler = new Set(ist.merkezler.map((m) => m.id));
  const satirlar = takvim.hafta.filter((h) => merkezler.has(h.merkezId) && aralik.has(h.vardiyaId));
  const tesis = new Set(satirlar.map((h) => `${String(h.gun)}|${String(h.vardiyaId)}`));
  const pencere = (gun: number, v: number): [number, number] => { const [a, sure] = aralik.get(v)!; return [gun * 1440 + a, gun * 1440 + a + sure]; };
  const vardiya = new Map(takvim.kisiVardiyasi.map((x) => [x.kisiId, x.vardiyaId]));
  const ayarciVardiyalari = new Set(k.kisiler.filter((x) => x.gorev === 'Ayarcı').map((x) => vardiya.get(x.id)).filter((v) => v !== undefined && aralik.has(v)));
  const ayarci = [...tesis].map((x) => x.split('|').map(Number) as [number, number]).filter(([, v]) => ayarciVardiyalari.has(v)).map(([g, v]) => pencere(g, v));
  const ortusur = (a: [number, number], b: [number, number]): boolean => [-HAFTA_DK, 0, HAFTA_DK].some((o) => a[0] < b[1] + o && b[0] + o < a[1]);
  const ayarli = new Set<string>();
  for (const r of Object.values(d.routes)) {
    for (const s of r.steps) {
      if (s.fasonId !== null || s.fason === true || s.ayarli === false || !((s.setup ?? 0) > 0)) continue;
      for (const id of [s.stationId, ...s.alts]) if (id !== null) ayarli.add(String(id));
    }
  }
  const istasyonAdi = new Map(ist.istasyonlar.map((i) => [i.id, i]));
  const adaylar = ist.makineler.filter((m) => m.istasyonId !== null && ayarli.has(String(m.istasyonId)) && istasyonAdi.get(m.istasyonId) !== undefined);
  if (ayarciVardiyalari.size === 0) return { eksik: [], toplam: adaylar.length };
  const eksik = adaylar.flatMap((m) => {
    const i = istasyonAdi.get(m.istasyonId!)!;
    const kendi = i.merkezId !== null && merkezler.has(i.merkezId) ? satirlar.filter((h) => h.merkezId === i.merkezId).map((h) => pencere(h.gun, h.vardiyaId))
      : [...tesis].map((x) => x.split('|').map(Number) as [number, number]).map(([g, v]) => pencere(g, v));
    if (kendi.length === 0 || kendi.some((a) => ayarci.some((b) => ortusur(a, b)))) return [];
    return [{ kod: m.kod, ad: `${m.ad} (${i.ad})` }];
  });
  return { eksik, toplam: adaylar.length };
}

// 4300: el işi istasyonun iş merkezi haftasında ve kişinin vardiyasında dizilir (girdi.js rrCevir; tezgâhın haftası merkezin, vardiyası
// kişinin). Kişinin vardiyası yetkin olduğu insanlı istasyonun merkez haftasında hiç yoksa o istasyonun işi kişiye düşmez. Haftası okunmayan
// merkezde tezgâh atölyenin takvimiyle çalışır, sayılmaz. Toplam: vardiyalı kişi x yetkin insanlı istasyon çifti.
function merkezdeKapaliKisiler(k: VeriSagligiGirdisi['kaynak']): { eksik: Ornek[]; toplam: number } | null {
  if (k === null || k.istasyon === null || k.takvim === null || k.kisiler === null) return null;
  const merkezler = new Set(k.istasyon.merkezler.map((m) => m.id));
  const insanli = new Map(k.istasyon.istasyonlar.filter((i) => i.insanli === true).map((i) => [i.id, i]));
  const vardiya = new Map(k.takvim.kisiVardiyasi.map((x) => [x.kisiId, x.vardiyaId]));
  const acik = new Set(k.takvim.hafta.map((h) => `${String(h.merkezId)}|${String(h.vardiyaId)}`));
  let toplam = 0;
  const eksik = k.kisiler.flatMap((x) => {
    const v = vardiya.get(x.id);
    if (v === undefined) return [];
    return x.yetkinlikler.flatMap((g) => {
      const i = insanli.get(g);
      if (i === undefined || i.merkezId === null || !merkezler.has(i.merkezId)) return [];
      toplam += 1;
      return acik.has(`${String(i.merkezId)}|${String(v)}`) ? [] : [{ kod: String(x.id), ad: `${x.ad}: vardiyası ${i.ad} iş merkezinde açık değil` }];
    });
  });
  return { eksik, toplam };
}

const PLANA_GIREN_EMIR: ReadonlySet<string> = new Set(['serbest', 'uretimde']);

function kategori(anahtar: Kategori['anahtar'], baslik: string, etki: string, eksikler: Ornek[] | null, toplam: number | null): Kategori {
  return { anahtar, baslik, etki, sayi: eksikler === null ? null : eksikler.length, toplam, ornekler: (eksikler ?? []).slice(0, VERI_SAGLIGI_ORNEK) };
}

export function veriSagligi(g: VeriSagligiGirdisi): VeriSagligiCevabi {
  const d = g.durum;
  const items = d.items ?? [];
  const kart = new Map(items.map((x) => [x.id, x]));
  const kod = (id: string) => kart.get(id)?.code ?? id;
  const rotalar = d.routes === null ? null : Object.entries(d.routes);

  // Yürürlükteki rotalarda girdi olarak geçen ham malzeme.
  let stok: Ornek[] | null = null;
  let stokToplam: number | null = null;
  if (d.items !== null && rotalar !== null) {
    const kullanilan = new Set(rotalar.flatMap(([, r]) => r.steps.flatMap((s) => s.ins.map((x) => x.itemId))));
    const ham = items.filter((x) => x.type === 'ham' && x.aktif && kullanilan.has(x.id));
    stokToplam = ham.length;
    stok = ham.filter((x) => x.stock === null).map((x) => ({ kod: x.code, ad: x.name }));
  }

  let sure: Ornek[] | null = null;
  let sureToplam: number | null = null;
  if (rotalar !== null) {
    sure = [];
    sureToplam = 0;
    for (const [urun, r] of rotalar) {
      for (const s of r.steps) {
        // Firmasız fason adım (2681) de fasondur: süresi yoktur, eksik sayılmaz.
        if (s.fasonId !== null || s.fason === true) continue;
        sureToplam += 1;
        const islemYok = s.cycle === null && s.proc === null;
        const alternatifYok = Object.entries(s.altTimes).filter(([, t]) => t.cycle === null).map(([id]) => id);
        if (islemYok || s.setup === null || alternatifYok.length > 0) {
          const neden = [islemYok ? 'işlem süresi' : null, s.setup === null ? 'hazırlık süresi' : null,
            alternatifYok.length > 0 ? `alternatif istasyon süresi (${String(alternatifYok.length)})` : null].filter((x) => x !== null).join(', ');
          sure.push({ kod: `${kod(urun)} OP ${String(s.opNo)}`, ad: `${s.name}: ${neden} boş` });
        }
      }
    }
  }

  const istasyonlar = d.stations === null ? null : d.stations.filter((x) => x.aktif);
  const ayarsiz = istasyonlar === null ? null
    : istasyonlar.filter((x) => !g.planAyarliIstasyonlar.has(x.id)).map((x) => ({ kod: x.code, ad: x.name }));
  const vardiyasiz = istasyonlar === null ? null
    : istasyonlar.filter((x) => !g.vardiyaliMerkezler.has(x.wcId)).map((x) => ({ kod: x.code, ad: x.name }));

  const m = d.maliyet;
  const maliyetsiz = istasyonlar === null || m === null ? null
    : istasyonlar.filter((x) => m.istasyon[x.id] === undefined).map((x) => ({ kod: x.code, ad: x.name }));
  let doviz: Ornek[] | null = null;
  if (m !== null) {
    const ad = (tur: string, id: string) => (tur === 'malzeme' ? kart.get(id)?.name : tur === 'istasyon' ? d.stations?.find((x) => x.id === id)?.name
      : d.people?.find((x) => x.id === id)?.name) ?? id;
    doviz = (['malzeme', 'istasyon', 'kisi'] as const).flatMap((tur) => Object.entries(m[tur])
      .filter(([, v]) => v.paraBirimi !== 'TRY').map(([id, v]) => ({ kod: `${tur} ${tur === 'malzeme' ? kod(id) : id}`, ad: `${ad(tur, id)} (${v.paraBirimi})` })));
  }

  const emirler = d.emirler === null || d.emirler === undefined ? null : d.emirler.orders.filter((x) => PLANA_GIREN_EMIR.has(x.status));
  const terminsiz = emirler === null ? null : emirler.filter((x) => x.due === null).map((x) => ({ kod: x.no, ad: kod(x.itemId) }));

  const makineler = d.machines === null ? null : d.machines.filter((x) => x.aktif);
  const arizali = makineler === null ? null
    : makineler.filter((x) => x.status !== 'aktif').map((x) => ({ kod: x.code, ad: `${x.name} (${x.status === 'ariza' ? 'arıza' : 'bakım'})` }));

  const ayarcisiz = ayarcisizTezgahlar(d, g.kaynak);
  const merkezdeKapali = merkezdeKapaliKisiler(g.kaynak);

  const elle = g.tezgahlar === null ? null
    : g.tezgahlar.filter((t) => t.ucretIst !== undefined && t.ucret !== t.ucretIst).map((t) => ({ kod: t.id, ad: t.ad }));

  return {
    calismaVar: g.tezgahlar !== null,
    malzemeKesildi: d.malzemeKesildi,
    kategoriler: [
      kategori('stok-bos', 'Stoku bilinmeyen malzeme',
        'Planda 0 sayılır; eksik miktar için siparişi verilmemiş satın alma satırı açılır, satın almada termini yoksa malzeme elde sayılır.', stok, stokToplam),
      kategori('sure-bos', 'Süresi boş rota adımı', 'Boş süre planda 0 sayılır; adım hiç zaman almadan biter.', sure, sureToplam),
      kategori('istasyon-plan-ayari-yok', 'Plan ayarı olmayan istasyon', 'Verim %100 ve operatör ihtiyacı 1 varsayılır.', ayarsiz, istasyonlar?.length ?? null),
      kategori('vardiyasiz-istasyon', 'Haftalık vardiyası olmayan istasyon',
        'İş merkezinin haftalık vardiyası yoksa tezgâh atölyenin bütün vardiyalarında çalışır sayılır.', vardiyasiz, istasyonlar?.length ?? null),
      kategori('istasyon-maliyet-yok', 'Saat maliyeti olmayan istasyon',
        'Tezgâh ücreti boş kalır; o adımın makine seçiminde maliyet kıyaslanmaz, yalnız bitişe bakılır (763); siparişin kârı hesaplanmaz.', maliyetsiz, istasyonlar?.length ?? null),
      kategori('maliyet-doviz', 'TL dışı birim maliyet', 'Yalnız TL maliyet okunur; döviz maliyet bilinmiyor sayılır.', doviz, null),
      kategori('terminsiz-emir', 'Teslimi olmayan emir', 'Gecikmesi hesaplanmaz; sıralamada en sona itilir.', terminsiz, emirler?.length ?? null),
      kategori('arizali-makine', 'Arızada ya da bakımda makine',
        'Bitişi girilmemiş duruş 8 saat sürer sayılır; makine sonra çalışır kabul edilir.', arizali, makineler?.length ?? null),
      // 2601 a: ücret her okumada Finans istasyon saat maliyetiyle ezilir; çalışmada kalan farklı elle değer yalnız gösterilir.
      kategori('elle-tezgah-ucreti', 'Planda elle değiştirilmiş tezgâh ücreti',
        "Finans'tan farklı elle ücret yok sayıldı; planda Finans istasyon saat maliyeti kullanılır.", elle, g.tezgahlar?.length ?? null),
      kategori('ayarcisiz-tezgah', 'Açık saatlerinde ayarcı olmayan tezgâh',
        'Ayar isteyen adım bu tezgâha yerleşmez ("ayarcı yok"); ayarcının vardiyasını tezgâhın iş merkezi vardiyasıyla eşleyin.',
        ayarcisiz?.eksik ?? null, ayarcisiz?.toplam ?? null),
      kategori('kisi-vardiyasi-merkezde-yok', 'Vardiyası istasyonunun iş merkezinde açık olmayan kişi',
        'Bu istasyonun el işi kişiye verilmez: el işi istasyonun iş merkezi ve kişinin vardiyası aynı anda açıkken dizilir. Kişinin vardiyasını ya da merkezin haftasını düzeltin.',
        merkezdeKapali?.eksik ?? null, merkezdeKapali?.toplam ?? null),
    ],
  };
}
