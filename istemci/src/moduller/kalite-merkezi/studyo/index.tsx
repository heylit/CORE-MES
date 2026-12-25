import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TusOlayi, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { KmParcaKaynagi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmMerkezBelgesi, KmNumune, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { DurumKutusu, Dugme, Menu, OnayPenceresi, Rozet, Secim, Sekmeler, Simge, panelKimligi, sekmeKimligi, useBildirim, type MenuOgesi, type Sekme } from '../../../ortak/arayuz/index.ts';
import type { Balon } from '../../../ortak/cizim/kurallar.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { useParcaKaynaklari } from '../yeni/parcalar/kaynak.ts';
import { MalzemeSecici } from '../yeni/parcalar/MalzemeSecici.tsx';
import type { EkranOzellikleri, KmSayaci } from '../yeni/sekmeler.ts';
import { Resim, useKaliteFormu, type OlcumYazici } from './KaliteFormu.tsx';
import { NUMUNE_DURUMU, planGirdileri, satirBalonu, studyoKipi, uretimEmriKimligi, type StudyoKipi } from './kurallar.ts';
import { NumunePlani } from './NumunePlani.tsx';
import { CmmPlani } from './CmmPlani.tsx';
import { CmmYukle } from './CmmYukle.tsx';
import { GrupPaneli } from './GrupPaneli.tsx';
import { KarakteristikMatrisi } from './KarakteristikMatrisi.tsx';
import { KontrolPlani } from './KontrolPlani.tsx';
import { MsaPenceresi } from './MsaPenceresi.tsx';
import { YeterlilikPenceresi } from './YeterlilikPenceresi.tsx';
import { grupKodu } from './gruplar.ts';
import { MerkezdenAl } from './MerkezdenAl.tsx';
import { OkumaAyarlari, useOkumaAyari } from './OkumaAyarlari.tsx';
import { useBalonPlaniYaz, useEmirNumuneleri, useMerkezdenEsitle, useOlcumYaz, usePlanKopyala, useResimAl, useResimKaldir, useStudyoParcasi } from './veri.ts';
import './studyo.css';

// Resim ve modeller (597 a): iki kip (4207 C). Balonlama kipinde Arkon'la ortak teknik resim görüntüleyicisi (616 b) sayfanın tamamıdır;
// Tablo kipinde sekmeli çalışma alanı tam ekrandır: Kontrol planı, Karakteristik matrisi, Gruplar, Numune, MSA / GRR, Cp / Cpk. Balon koymak
// büyük resim, satır doldurmak geniş tablo ister; ikisi aynı anda yarım kalmasın diye bölünmüş düzen ve ayırıcı yoktur. Kip adreste kalır.
// Resimde balon seçilince tablodaki satırı işaretlenir; tablo satırına basılınca resimde balonu seçilir. Parça, resimler ve üretim emri resmin üstüne açılan çekmecededir; CMM ve
// Okuma ayarları "Daha" menüsündedir. Kontrol planını onay yetkisi olan düzenler ve kaydeder; seçili emre ölçüm yazma yetkisiyle yazılır (603 a).
type Cekmece = 'parca';
type IsSekmesi = 'gruplar' | 'numune' | 'matris' | 'kp' | 'msa' | 'cpk';
const IS_SEKMELERI: readonly IsSekmesi[] = ['gruplar', 'numune', 'matris', 'kp', 'msa', 'cpk'];
const RESIM_SEKMELERI: readonly IsSekmesi[] = ['matris', 'kp', 'msa', 'cpk'];
// Satırı balona bağlı tablolar: matris ve Cp/Cpk balon numarasıyla, kontrol planı "b<no>-<sıra>" anahtarıyla satırlanır.
const BALONLU_SEKMELER: readonly IsSekmesi[] = ['matris', 'kp', 'cpk'];
const ETKILESIMLI = 'a, button, input, select, textarea, label, [role="button"]';
// Gömülü tabloların kapatma düğmesi yoktur; sekme değişince kapanırlar.
const bosKapat = (): void => undefined;

function NumuneSatiri({ n }: { n: KmNumune }) {
  const d = NUMUNE_DURUMU[n.durum];
  return (
    <li className="km-st-numune">
      <div className="km-st-numune-ust"><b>{n.neden}</b><Rozet ton={d.ton}>{d.ad}</Rozet>{n.kritik ? <Rozet ton="hata">Kritik</Rozet> : null}</div>
      <span className="km-st-soluk">Op {n.opNo} · {n.balonlar.length} ölçü{n.parcaSayisi !== null ? ` · ${String(n.parcaSayisi)}. parça` : ''} · {tarihSaatMetni(n.istendi)}</span>
      {n.karar ? <span className="km-st-soluk">{n.karar.kisi ?? '—'} · {tarihSaatMetni(n.karar.zaman)}{n.karar.not ? ` · ${n.karar.not}` : ''}</span> : null}
    </li>
  );
}

const yerKontrolSayisi = (r: KmResim): number => r.balonlar.filter((b) => b.yerKontrol === true).length;

export const ResimVeModellerSayaci: KmSayaci = null;

export function ResimVeModeller({ veri, yetki, gecis, gecisTamam, atolye, ustEylem }: EkranOzellikleri) {
  const [adres, adresYaz] = useSearchParams();
  const malzemeNo = Number(adres.get('parca')) || null;
  const emirKimligi = adres.get('emir');
  const [resimId, resimIdYaz] = useState<number | null>(null);
  const [secici, seciciYaz] = useState(false);
  const [cmm, cmmYaz] = useState<'yukle' | 'plan' | null>(null);
  const [secili, seciliYaz] = useState<readonly number[]>([]);
  const [secimAnahtari, secimAnahtariYaz] = useState(0);
  // Parça seçilmemişse Parça çekmecesi açık gelir: seçim oradadır. Parçayla gelinirse resmin üstünü örtmez.
  const [cekmece, cekmeceYaz] = useState<Cekmece | null>(malzemeNo === null && typeof gecis?.on?.malzemeNo !== 'number' ? 'parca' : null);
  // Parça seçilmeden tablo yoktur; Balonlama kipi açılır.
  const kip = studyoKipi(malzemeNo, adres.get('kip'));
  // Resimde seçili balon (satırı işaretlenir) ve tablodan resme gönderilen odak (numara değişince görüntüleyici balonu seçer).
  const [seciliBalon, seciliBalonYaz] = useState<number | null>(null);
  const [odak, odakYaz] = useState<{ id: number; n: number } | null>(null);
  // Tablodan Resim sekmesine geçince seçili balon resimde seçilir ve görünür alana gelir. Sekme şeridi iki kipte de görünür kalır (4307 c): odak taşınmaz.
  const kipSec = (k: StudyoKipi) => {
    if (k === kip) return;
    const y = new URLSearchParams(adres);
    if (k === 'tablo') { y.set('kip', 'tablo'); cekmeceYaz(null); } else y.delete('kip');
    adresYaz(y, { replace: true });
    if (k === 'balon' && seciliBalon !== null) odakYaz((o) => ({ id: seciliBalon, n: (o?.n ?? 0) + 1 }));
  };
  // Parça çekmecesi resmin üstündedir: Tablo kipinde açılınca Balonlama kipine geçilir.
  const cekmeceDegistir = (c: Cekmece) => { if (kip === 'tablo') { kipSec('balon'); cekmeceYaz(c); return; } cekmeceYaz((a) => (a === c ? null : c)); };
  // Çekmece ve Okuma ayarları araç şeridinin altından başlar; şerit dar ekranda iki üç satıra sarabilir, yüksekliği ölçülür (görüntüleyici geç yüklenir).
  const [okumaAcik, okumaAcikYaz] = useState(false);
  const resimRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const k = resimRef.current;
    if (!k || (cekmece === null && !okumaAcik)) return undefined;
    let kare = 0;
    const olc = () => {
      kare = 0;
      // Görüntüleyicide araç çubuğu şeridin içindedir (şerit ölçülür); resim yokken sayfanın kendi şeridi doğrudan çocuktur.
      const t = k.querySelector('[role="toolbar"]');
      const cubuk = t && t.parentElement !== k ? t.parentElement : t;
      const alt = cubuk ? cubuk.getBoundingClientRect().bottom - k.getBoundingClientRect().top : 0;
      k.style.setProperty('--km-st-ust', `${String(Math.max(0, Math.round(alt)))}px`);
    };
    olc();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sira = () => { if (kare === 0) kare = requestAnimationFrame(olc); };
    const ro = new ResizeObserver(sira);
    ro.observe(k);
    const mo = new MutationObserver(sira);
    mo.observe(k, { childList: true, subtree: true });
    return () => { ro.disconnect(); mo.disconnect(); if (kare !== 0) cancelAnimationFrame(kare); };
  }, [cekmece, okumaAcik]);
  useEffect(() => {
    if (cekmece === null) return undefined;
    const tus = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) cekmeceYaz(null); };
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('keydown', tus); };
  }, [cekmece]);

  const parcaSec = (no: number, emirKimlik?: string) => {
    const y = new URLSearchParams(adres);
    y.set('parca', String(no));
    if (emirKimlik === undefined) y.delete('emir'); else y.set('emir', emirKimlik);
    adresYaz(y, { replace: true });
    resimIdYaz(null);
  };

  // Başka görünümden "şu parçanın resmi" geçişi (malzeme kartı numarasıyla) bir kez işlenir.
  useEffect(() => {
    if (!gecis) return;
    const no = gecis.on?.malzemeNo;
    const bagliEmir = gecis.on?.['emir'];
    // Parça adrese yazılınca geçiş de biter; ayrıca bitirmek adresin sorgusunu siler.
    if (typeof no === 'number') parcaSec(no, typeof bagliEmir === 'string' ? bagliEmir : undefined); else gecisTamam();
  }, [gecis]);

  const kart: KmParcaKaynagi | undefined = useParcaKaynaklari(malzemeNo === null ? [] : [malzemeNo]).get(malzemeNo ?? 0);
  const parca = useStudyoParcasi(malzemeNo);
  const resimler = useMemo(() => (parca.data?.resimler ?? []).filter((r) => r.aktif), [parca.data]);
  // Eski revizyon (1995 a) seçilmedikçe güncel resim açılır.
  const resim = resimler.find((r) => r.id === resimId) ?? resimler.find((r) => !r.eski) ?? resimler[0] ?? null;
  const eskiKaynak = resim && !resim.eski && resim.balonlar.length === 0
    ? resimler.find((r) => r.eski && r.merkezBelgeId === resim.merkezBelgeId && r.balonlar.length > 0) ?? null : null;

  // Parçanın iş emirleri: Üretim emirleri'nden gelen satırlar, stok kodu kartınkiyle aynı olanlar (596).
  const emirler = useMemo(
    () => (kart ? veri.emir.filter((e) => e.tip === 'İş emri' && e.parcaNo === kart.kod && uretimEmriKimligi(e._id) !== null) : []),
    [veri.emir, kart],
  );
  // Emir adreste adıyla istendiyse yalnız o: bulunamazsa başkası seçilmez, ölçüm yanlış emre yazılmasın.
  const emir = (emirKimligi === null ? emirler.find((e) => e.durum === 'Açık') ?? emirler[0] : emirler.find((e) => e._id === emirKimligi)) ?? null;
  const emirOkunamadi = veri.emirKaynagiHatasi !== undefined;
  const emirYok = !emirOkunamadi && kart !== undefined && emirKimligi !== null && emir === null;
  const emirUyarisi = emirOkunamadi ? 'İş emirleri okunamadı' : emirYok ? 'İstenen emir bulunamadı, seçin' : null;
  const uretimEmriId = emir ? uretimEmriKimligi(emir._id) : null;
  const numuneler = useEmirNumuneleri(uretimEmriId);
  const { bildir } = useBildirim();

  // Görüntüleyicideki plan değişikliği kaydedilene dek taslaktır; resim ya da sürümü değişince düşer.
  const duzenler = yetki.onayla;
  const planDuzenler = duzenler && resim?.eski !== true;
  // Okuma ayarları çekmecesi (2038 a): resim değişince yeniden okuma isteği ve tanı sıfırlanır (eski resmin sonucu yenisine karışmasın).
  const okuma = useOkumaAyari();
  const okumaSifirla = okuma.sifirla;
  useEffect(() => { okumaSifirla(); }, [resim?.id, okumaSifirla]);
  const [taslak, taslakYaz] = useState<Balon[] | null>(null);
  useEffect(() => { taslakYaz(null); }, [resim?.id, resim?.surum]);
  // Balon kodu: resimde balonun yanında grubunun adı (aynı balon birden çok grupta olabilir).
  const grupKodlari = useMemo(() => {
    const k: Record<number, string> = {};
    (resim?.gruplar ?? []).forEach((g, sira) => { for (const no of g.balonlar) k[no] = k[no] ? `${k[no]}, ${grupKodu(sira)}` : grupKodu(sira); });
    return k;
  }, [resim?.gruplar]);
  const balonEkleNedeni = planDuzenler ? null : resim?.eski ? `Eski revizyon (Rev ${resim.revizyon ?? ''}) salt okunur; güncel revizyona geç.` : 'Planı düzenlemek için kalite onayı gerekir.';
  const planYaz = useBalonPlaniYaz(malzemeNo);
  const planKaydet = () => {
    if (!resim || !taslak) return;
    planYaz.mutate({ resim, balonlar: planGirdileri(resim.balonlar, taslak) }, {
      onSuccess: () => { taslakYaz(null); bildir('tamam', 'Kontrol planı kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kontrol planı kaydedilemedi.')); },
    });
  };

  // Kartına bağlı yayındaki PDF ve 3B, kalite onayı olan açınca kendiliğinden alınır (1993 a); okuma yazmadığı için ayrı komuttur.
  // Parça başına bir kez denenir: hata olursa açılış başına tek bildirim.
  const esitle = useMerkezdenEsitle();
  const esitlenen = useRef(new Set<number>());
  const alinmamis = parca.data?.alinmamis ?? 0;
  useEffect(() => {
    if (malzemeNo === null || !duzenler || alinmamis === 0 || esitlenen.current.has(malzemeNo)) return;
    esitlenen.current.add(malzemeNo);
    esitle.mutate(malzemeNo, { onError: (h) => { bildir('hata', hataIletisi(h, 'Çizim Merkezi’ndeki resimler alınamadı.')); } });
  }, [malzemeNo, duzenler, alinmamis]);

  const kopyala = usePlanKopyala();
  const planiKopyala = () => {
    if (!resim || !eskiKaynak) return;
    kopyala.mutate({ hedef: resim, kaynak: eskiKaynak }, {
      onSuccess: () => { bildir('tamam', 'Eski revizyonun planı kopyalandı; işaretli balonların yerini kontrol edin.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Plan kopyalanamadı.')); },
    });
  };

  // Resim alma ve kaldırma kalite onayıdır (603 a).
  const [merkez, merkezYaz] = useState(false);
  const [kaldirilacak, kaldirilacakYaz] = useState<KmResim | null>(null);
  const resimAl = useResimAl();
  const resimKaldir = useResimKaldir();
  const al = (b: KmMerkezBelgesi) => {
    if (malzemeNo === null) return;
    resimAl.mutate({ malzemeNo, belge: b }, {
      onSuccess: ({ resim: r }) => { merkezYaz(false); resimIdYaz(r.id); bildir('tamam', `${r.ad} parçaya alındı.`); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Resim alınamadı.')); },
    });
  };
  const kaldir = () => {
    if (!kaldirilacak) return;
    resimKaldir.mutate(kaldirilacak, {
      onSuccess: ({ resim: r }) => { kaldirilacakYaz(null); resimIdYaz(null); bildir('tamam', `${r.ad} parçadan kaldırıldı.`); },
      onError: (h) => { kaldirilacakYaz(null); bildir('hata', hataIletisi(h, 'Resim kaldırılamadı.')); },
    });
  };

  // Ölçüm kalite formunun kaydıdır (798); stüdyo Kalite Merkezi ucuna yazar.
  const olcumYaz = useOlcumYaz();
  const yaz: OlcumYazici = useCallback((g) => olcumYaz.mutateAsync(g), [olcumYaz.mutateAsync]);
  const engel = useCallback(() => (taslak !== null ? 'Ölçümden önce kontrol planını kaydedin.' : yetki.yaz ? null : 'Ölçüm yazma yetkiniz yok.'), [taslak, yetki.yaz]);
  const { olcumler, balonlar, gosterilen, olcumlerYaz } = useKaliteFormu({ resim, uretimEmriId, yaz, engel });

  const emirSec = (kimlik: string) => {
    const y = new URLSearchParams(adres);
    if (kimlik) y.set('emir', kimlik); else y.delete('emir');
    adresYaz(y, { replace: true });
  };

  const bos = malzemeNo === null ? 'Parça seçin' : parca.isPending ? 'Yükleniyor' : parca.isError ? undefined : 'Bu parçaya alınmış resim ya da model yok.';

  // Araç şeridinin sayfaya ait ucu: çekmece düğmeleri ve seyrek işler için "Daha" menüsü (3907 a). Okuma ayarları da bu menüdedir (2038 a değişti).
  const cekmeceDugmesi = (c: Cekmece, simge: 'box', ad: string, sayi?: number): ReactNode => (
    <Dugme tur="ikincil" simge={simge} className={`km-st-cek-dugme${cekmece === c ? ' on' : ''}`} aria-pressed={cekmece === c} aria-controls={`km-st-cek-${c}`}
      aria-label={ad} title={ad} onClick={() => { cekmeceDegistir(c); }}>
      <span className="km-st-yazi">{ad}</span>{sayi !== undefined ? <span className="km-st-sayi">{String(sayi)}</span> : null}
    </Dugme>
  );
  const resimMi = resim !== null && resim.tur === 'resim';
  const isSekmeleri: Sekme<IsSekmesi>[] = [
    ...(resimMi ? [
      { anahtar: 'kp' as const, baslik: 'Kontrol planı', simge: 'clipboard-check' as const },
      { anahtar: 'matris' as const, baslik: 'Karakteristik matrisi', simge: 'grid' as const },
    ] : []),
    { anahtar: 'gruplar', baslik: 'Gruplar', simge: 'tag' },
    { anahtar: 'numune', baslik: 'Numune', simge: 'lab' },
    ...(resimMi ? [
      { anahtar: 'msa' as const, baslik: 'MSA / GRR', simge: 'gauge' as const },
      { anahtar: 'cpk' as const, baslik: 'Cp / Cpk', simge: 'chart' as const },
    ] : []),
  ];
  // Resim de çalışma alanının bir sekmesidir (4307 c): sekmeler resmin üstünde tek sırada.
  const tekSekmeler: Sekme<'resim' | IsSekmesi>[] = [{ anahtar: 'resim', baslik: 'Resim', simge: 'file' }, ...isSekmeleri];
  // Seçili sekme adreste kalır (yenileyince ve geri gelince aynı tablo); resim olmayan belgede resim sekmeleri yoktur.
  const isAdres = adres.get('is');
  const isIstenen = IS_SEKMELERI.find((k) => k === isAdres) ?? null;
  const isSekme: IsSekmesi = isIstenen !== null && (resimMi || !RESIM_SEKMELERI.includes(isIstenen)) ? isIstenen : resimMi ? 'kp' : 'numune';
  // Açılmış sekmeler gizli kalır, kapanmaz: matris, kontrol planı, MSA ve grup taslağı sekme değişince kaybolmaz. Başka resme geçince sıfırlanır.
  const [ziyaret, ziyaretYaz] = useState<{ resim: number | undefined; sekmeler: readonly IsSekmesi[] }>(() => ({ resim: resim?.id, sekmeler: [isSekme] }));
  if (ziyaret.resim !== resim?.id) ziyaretYaz({ resim: resim?.id, sekmeler: [isSekme] });
  else if (!ziyaret.sekmeler.includes(isSekme)) ziyaretYaz({ resim: ziyaret.resim, sekmeler: [...ziyaret.sekmeler, isSekme] });
  const acikPaneller = ziyaret.sekmeler.filter((k) => resimMi || !RESIM_SEKMELERI.includes(k));
  const isRef = useRef<HTMLElement>(null);
  // Resim ve tablolar tek sekme sırasıdır (4307 c): "Resim" Balonlama kipidir, öteki sekmeler Tablo kipinde açılır; adres (kip, is) eskisi gibi kalır.
  const sekmeSec = (k: 'resim' | IsSekmesi) => {
    if (k === 'resim') { kipSec('balon'); return; }
    const y = new URLSearchParams(adres);
    y.set('kip', 'tablo');
    y.set('is', k);
    cekmeceYaz(null);
    adresYaz(y, { replace: true });
  };

  // Balon -> satır: açık tabloda balonun satırları işaretlenir ve görünür alana kaydırılır (tablo geç yüklenebilir: değişiklik izlenir).
  const kayanBalon = useRef<number | null>(null);
  useEffect(() => {
    const panel = isRef.current?.querySelector('[role="tabpanel"]:not([hidden])');
    if (!panel) return undefined;
    const isaretle = () => {
      const bagli = seciliBalon !== null && BALONLU_SEKMELER.includes(isSekme);
      let ilk: HTMLElement | null = null;
      for (const tr of panel.querySelectorAll<HTMLTableRowElement>('tbody tr[data-satir]')) {
        const on = bagli && satirBalonu(tr.dataset.satir) === seciliBalon;
        if (on) { tr.setAttribute('data-balon-secili', ''); ilk ??= tr; } else tr.removeAttribute('data-balon-secili');
      }
      if (ilk && kayanBalon.current !== seciliBalon) {
        kayanBalon.current = seciliBalon;
        ilk.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    };
    kayanBalon.current = null;
    isaretle();
    if (typeof MutationObserver === 'undefined') return undefined;
    const mo = new MutationObserver(isaretle);
    mo.observe(panel, { childList: true, subtree: true });
    return () => { mo.disconnect(); };
  }, [seciliBalon, isSekme, resim?.id]);
  // Satır -> balon: düğme, alan ya da bağlantı dışında satıra basmak resimde balonu seçer.
  const satirdanBalon = (e: { target: EventTarget }) => {
    if (!BALONLU_SEKMELER.includes(isSekme) || !(e.target instanceof Element) || e.target.closest(ETKILESIMLI)) return;
    const no = satirBalonu(e.target.closest<HTMLElement>('tbody tr[data-satir]')?.dataset.satir);
    if (no === null || !resim?.balonlar.some((b) => b.no === no)) return;
    seciliBalonYaz(no);
    odakYaz((o) => ({ id: no, n: (o?.n ?? 0) + 1 }));
  };
  useEffect(() => { seciliBalonYaz(null); }, [resim?.id]);
  // Görüntüleyici balonu klavyeyle (Enter, boşluk) seçince seçim bildirmez; satır bağı burada aynı adla ("Kontrol <no> ...") kurulur.
  const balonTusu = (e: TusOlayi<HTMLDivElement>) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || !(e.target instanceof Element)) return;
    const no = /^Kontrol (\d+)\b/.exec(e.target.closest('[role="button"][aria-label^="Kontrol "]')?.getAttribute('aria-label') ?? '')?.[1];
    if (no !== undefined) seciliBalonYaz((a) => (a === Number(no) ? null : Number(no)));
  };

  const dahaOgeleri: MenuOgesi[] = [
    ...(resim && uretimEmriId !== null && yetki.yaz ? [{
      anahtar: 'cmm-yukle', baslik: 'CMM sonucu yükle', simge: 'upload' as const, pasif: taslak !== null, pasifNedeni: 'Önce kontrol planını kaydedin.',
      sec: () => { cmmYaz('yukle'); },
    }] : []),
    ...(resim ? [{ anahtar: 'cmm-plan', baslik: 'CMM ölçüm planı', simge: 'printer' as const, sec: () => { cmmYaz('plan'); } }] : []),
    { anahtar: 'okuma', baslik: okumaAcik ? 'Okuma ayarlarını kapat' : 'Okuma ayarları', simge: 'gear', sec: () => { okumaAcikYaz((a) => !a); } },
    ...(ustEylem ? [{ anahtar: 'atolye', baslik: atolye ? 'Atölye modunu kapat' : 'Atölye modu', simge: 'tool' as const, sec: ustEylem.atolyeDegistir }] : []),
  ];
  // Parça seçilmemişken sayfa şeridi yoktur: parça seçimi, yeni kayıt ve "Daha" resmin yerindeki şeritte kalır.
  const cubukDugmeleri = (
    <>
      {cekmeceDugmesi('parca', 'box', 'Parça')}
      {ustEylem?.yeni ? <Menu etiket="Yeni kayıt" simge="plus" ogeler={ustEylem.yeni} /> : null}
      <Menu etiket="Daha fazla" simge="more" ogeler={dahaOgeleri} />
    </>
  );
  // Sayfa şeridi (4307 c): sayfanın kendi işleri (parça kimliği, resim seçimi, yeni, daha) resmin araçlarından ayrıdır; resim şeridinde yalnız çizim araçları kalır.
  const resimOgeleri: MenuOgesi[] = [
    ...resimler.map((r) => ({
      anahtar: `r${String(r.id)}`, baslik: `${r.id === resim?.id ? '● ' : ''}${r.ad}${r.revizyon ? ` · Rev ${r.revizyon}` : ''}${r.eski ? ' (eski)' : ''}`,
      simge: r.tur === 'resim' ? 'file' as const : 'cube' as const, sec: () => { resimIdYaz(r.id); },
    })),
    ...(duzenler && kart ? [{ anahtar: 'al', baslik: 'Belge merkezinden al', simge: 'plus' as const, sec: () => { merkezYaz(true); } }] : []),
  ];
  const sayfaSeridi = malzemeNo === null ? null : (
    <div className="km-st-serit" role="toolbar" aria-label="Parça ve görünüm">
      <button type="button" className="km-st-kimlik" aria-label="Parça ve resimler" aria-describedby="km-st-serit-emir" aria-pressed={cekmece === 'parca'} onClick={() => { cekmeceDegistir('parca'); }}>
        <Simge ad="box" boyut="k" /><b className="km-st-kod">{kart?.kod ?? String(malzemeNo)}</b><span>{kart?.ad ?? ''}</span>
        <small id="km-st-serit-emir" className={emirUyarisi ? 'km-st-serit-emir km-st-serit-emir-yok' : 'km-st-serit-emir'}>{emirUyarisi ?? (emir ? `Emir ${emir.no ?? ''}` : '')}</small>
      </button>
      {resim ? (
        <Menu etiket="Resim ve modeller" simge={resim.tur === 'resim' ? 'file' : 'cube'} ogeler={resimOgeleri}
          metin={<span className="km-st-serit-resim"><span className="km-st-serit-ad">{resim.ad}</span>{resim.revizyon ? <span className="km-st-serit-rev">Rev {resim.revizyon}</span> : null}<small>{String(resimler.length)}</small></span>} />
      ) : null}
      <span className="km-st-serit-bosluk" />
      {ustEylem?.yeni ? <Menu etiket="Yeni kayıt" simge="plus" ogeler={ustEylem.yeni} /> : null}
      <Menu etiket="Daha fazla" simge="more" ogeler={dahaOgeleri} />
    </div>
  );
  const cekmeceBasligi = (ad: string) => (
    <div className="km-st-cek-ust">
      <span className="km-st-baslik">{ad}</span>
      <button type="button" className="km-st-kaldir" aria-label={`${ad} kapat`} onClick={() => { cekmeceYaz(null); }}><Simge ad="x" boyut="k" /></button>
    </div>
  );

  return (
    <div className="km-st" data-kip={kip}>
      {sayfaSeridi}
      {malzemeNo !== null ? (
        <div className="km-st-tek-sekme"><Sekmeler etiket="Çalışma alanı" kimlik="km-st-is" sekmeler={tekSekmeler} secili={kip === 'balon' ? 'resim' : isSekme} sec={sekmeSec} /></div>
      ) : null}
      {taslak !== null ? (
        <div className="km-st-taslak" role="status">
          <Simge ad="edit" boyut="k" />
          <span>Kontrol planında kaydedilmemiş değişiklik · {String(taslak.length)} nokta</span>
          <Dugme tur="ikincil" simge="x" disabled={planYaz.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={planYaz.isPending} onClick={planKaydet}>Planı kaydet</Dugme>
        </div>
      ) : null}
      <section className="km-st-orta" id={panelKimligi('km-st-is', 'resim')} aria-label="Teknik resim" hidden={kip === 'tablo'}>
        <div ref={resimRef} className="km-st-resim" onKeyDownCapture={balonTusu}>
          {resim ? (
            <Resim resim={resim} yerYaz={planDuzenler && taslak === null} okuma={okuma.okuma} kontrol={{
              ...okuma.kontrol(okumaAcik), aracYeri: 'ust',
              // Öneri listesi açılınca Okuma ayarları da kapanır: yeniden okumanın önerileri çekmecenin altında kalıyordu (4306).
              oneriGizli: cekmece !== null || okumaAcik, oneriDegisti: (acik) => { if (acik) { cekmeceYaz(null); okumaAcikYaz(false); } },
              grupKodlari, secimBildir: seciliYaz, secimAnahtari, saltOkunurNedeni: balonEkleNedeni,
              secildi: (id) => { seciliBalonYaz((a) => (a === id ? null : id)); }, odak,
              altSeritEylemi: taslak !== null ? <Dugme tur="birincil" simge="check" disabled={planYaz.isPending} onClick={planKaydet}>Planı kaydet</Dugme> : null,
              balonlar: taslak ?? balonlar, balonlarYaz: (b) => { taslakYaz(b); }, olcumler: gosterilen, olcumlerYaz, saltOkunur: !planDuzenler,
            }} />
          ) : <>{malzemeNo === null ? <div className="km-st-cubuk" role="toolbar" aria-label="Resim araçları">{cubukDugmeleri}</div> : null}
            <DurumKutusu durum="bos" mesaj={bos ?? 'Resimler alınamadı.'}>
              {kart && parca.isSuccess ? duzenler
                ? <Dugme tur="birincil" simge="plus" onClick={() => { merkezYaz(true); }}>Belge merkezinden al</Dugme>
                : <p>Resmi, kalite onayı olan biri Belge merkezinden alır.</p> : null}
            </DurumKutusu></>}
          {okumaAcik ? <OkumaAyarlari d={okuma} kapat={() => { okumaAcikYaz(false); }} degistirir={duzenler} dosyaVar={resim !== null} /> : null}
          {cekmece === 'parca' ? (
            <aside role="complementary" id="km-st-cek-parca" className="km-st-cekmece km-st-cek-sol" aria-label="Parça ve resimler">
              {cekmeceBasligi('Parça ve resimler')}
              <div className="km-st-cek-ic">
                <section className="km-st-kart">
                  <span className="km-st-baslik">Parça</span>
                  {kart ? <div className="km-st-parca"><b className="km-st-kod">{kart.kod}</b><span>{kart.ad ?? '—'}</span></div>
                    : malzemeNo !== null ? <span className="km-st-soluk">Kart yükleniyor</span> : <span className="km-st-soluk">Malzemeler kartından seçilir.</span>}
                  <Dugme tur="ikincil" simge="box" onClick={() => { seciciYaz(true); }}>{malzemeNo === null ? 'Parça seç' : 'Parça değiştir'}</Dugme>
                </section>
                {malzemeNo !== null ? (
                  <section className="km-st-kart">
                    <span className="km-st-baslik">Resim ve modeller</span>
                    {parca.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(parca.error, 'Resimler alınamadı')} yenile={() => { void parca.refetch(); }} />
                      : resimler.length ? (
                        <ul className="km-st-liste">{resimler.map((r) => (
                          <li key={r.id} className="km-st-belge-satir">
                            <button type="button" className={`km-st-belge${r.id === resim?.id ? ' cur' : ''}`} aria-pressed={r.id === resim?.id} onClick={() => { resimIdYaz(r.id); cekmeceYaz(null); }}>
                              <span className={`km-st-tur km-st-tur-${r.tur}`}><Simge ad={r.tur === 'resim' ? 'file' : 'cube'} boyut="k" /></span>
                              <span className="km-st-belge-ad"><b>{r.ad}</b><small>{[
                                r.revizyon ? `Rev ${r.revizyon}` : null, `${String(r.balonlar.length)} kontrol noktası`,
                                yerKontrolSayisi(r) ? `${String(yerKontrolSayisi(r))} yeri kontrol bekliyor` : null,
                              ].filter(Boolean).join(' · ')}</small></span>
                              {r.eski ? <Rozet ton="uyari">Eski revizyon</Rozet> : null}
                            </button>
                            {duzenler ? (
                              <button type="button" className="km-st-kaldir" aria-label={`${r.ad} resmini kaldır`} onClick={() => { kaldirilacakYaz(r); }}><Simge ad="trash" boyut="k" /></button>
                            ) : null}
                          </li>
                        ))}</ul>
                      ) : <span className="km-st-soluk">{parca.isPending ? 'Yükleniyor' : 'Belge merkezinden alınmış resim yok.'}</span>}
                    {!duzenler && alinmamis > 0 ? (
                      <span className="km-st-soluk">Çizim Merkezi’nde bu karta bağlı {String(alinmamis)} yayındaki belge var; kalite onayı olan biri açınca parçaya alınır.</span>
                    ) : null}
                    {duzenler && eskiKaynak ? (
                      <Dugme tur="ikincil" simge="layers" disabled={kopyala.isPending || taslak !== null} onClick={planiKopyala}>Eski revizyondan planı kopyala</Dugme>
                    ) : null}
                    {duzenler && kart ? <Dugme tur="ikincil" simge="plus" onClick={() => { merkezYaz(true); }}>Belge merkezinden al</Dugme> : null}
                  </section>
                ) : null}
                {kart ? (
                  <section className="km-st-kart">
                    <span className="km-st-baslik">Üretim emri</span>
                    {emirler.length ? (
                      <Secim etiket="Ölçümleri gösterilen emir" value={emir?._id ?? ''} {...(emirYok ? { bosSecenek: 'Seçiniz', hata: 'İstenen emir bulunamadı; ölçümün yazılacağı emri seçin.' } : {})} onChange={(o) => { emirSec(o.target.value); }}
                        secenekler={emirler.map((e) => ({ deger: e._id, baslik: `${e.no ?? e._id} · ${e.durum ?? ''}` }))} />
                    ) : <span className="km-st-soluk">{emirOkunamadi ? 'İş emirleri okunamadı; sayfayı yenileyin.' : 'Bu parçanın iş emri yok.'}</span>}
                  </section>
                ) : null}
              </div>
            </aside>
          ) : null}
        </div>
      </section>

      {malzemeNo !== null ? (
        <>
          <section ref={isRef} className="km-st-is" aria-label="Çalışma alanı" hidden={kip === 'balon'}>
            {/* Satıra basmak resimde balonu seçer; aynı iş klavyede satırdaki ilk düğmeyle ya da balon numarasıyla resimden yapılır. */}
            {acikPaneller.map((k) => (
            <div key={k} role="tabpanel" id={panelKimligi('km-st-is', k)} aria-labelledby={sekmeKimligi('km-st-is', k)} className="km-st-is-panel" hidden={k !== isSekme}
              data-balonlu={BALONLU_SEKMELER.includes(k) ? '' : undefined} onClick={satirdanBalon}>
              {k === 'gruplar' ? (
                resim && resim.tur === 'resim' ? (
                  <GrupPaneli key={`${String(resim.id)}-${String(resim.gruplarSurum ?? 0)}`} resim={resim} rota={parca.data?.operasyonlar ?? []} duzenler={duzenler} secili={secili}
                    secimTemizle={() => { secimAnahtariYaz((n) => n + 1); }} />
                ) : <span className="km-st-soluk">Gruplar yalnız teknik resimde tanımlanır.</span>
              ) : null}
              {k === 'numune' ? (
                <div className="km-st-is-numune">
                  <section className="km-st-kart">
                    <span className="km-st-baslik">Numune planı · ilk parça kaynağı</span>
                    <NumunePlani malzemeNo={malzemeNo} veri={parca.data} gruplar={resim?.gruplar ?? []} duzenler={duzenler} />
                  </section>
                  <section className="km-st-kart">
                    <span className="km-st-baslik">Numuneler{emir ? ` · ${emir.no ?? ''}` : ''}</span>
                    {uretimEmriId === null ? <span className="km-st-soluk">Üretim emri seçilmedi.</span>
                      : numuneler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(numuneler.error, 'Numuneler alınamadı')} yenile={() => { void numuneler.refetch(); }} />
                        : numuneler.data?.numuneler.length ? <ul className="km-st-liste">{numuneler.data.numuneler.map((n) => <NumuneSatiri key={n.id} n={n} />)}</ul>
                          : <span className="km-st-soluk">{numuneler.isPending ? 'Yükleniyor' : 'Bu emirde numune isteği yok.'}</span>}
                    {olcumler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(olcumler.error, 'Ölçümler alınamadı')} yenile={() => { void olcumler.refetch(); }} /> : null}
                  </section>
                </div>
              ) : null}
              {resim && resimMi && k === 'matris' ? (
                <KarakteristikMatrisi key={`${String(resim.id)}-${String(resim.karakteristikSurum ?? 0)}`} gomulu acik kapat={bosKapat} resim={resim}
                  rota={parca.data?.operasyonlar ?? []} duzenler={duzenler} />
              ) : null}
              {resim && resimMi && k === 'kp' ? (
                <KontrolPlani key={`${String(resim.id)}-${String(resim.kontrolTablosuSurum ?? 0)}`} gomulu acik kapat={bosKapat} resim={resim}
                  rota={parca.data?.operasyonlar ?? []} planlar={parca.data?.numunePlanlari ?? []} duzenler={duzenler}
                  kilitNedeni={taslak !== null ? 'Balonlama kipinde kaydedilmemiş değişiklik var; önce onu kaydedin ya da vazgeçin.' : null} />
              ) : null}
              {resim && resimMi && k === 'msa' ? <MsaPenceresi key={resim.id} gomulu acik kapat={bosKapat} resim={resim} duzenler={duzenler} /> : null}
              {resim && resimMi && k === 'cpk' ? <YeterlilikPenceresi key={resim.id} gomulu acik kapat={bosKapat} resim={resim} /> : null}
            </div>
            ))}
          </section>
        </>
      ) : null}

      <MerkezdenAl acik={merkez} kapat={() => { merkezYaz(false); }} al={al} alinan={resimAl.isPending ? resimAl.variables.belge.id : null} />
      <OnayPenceresi
        acik={kaldirilacak !== null} baslik="Resmi parçadan kaldır" onayMetni="Kaldır" tehlikeli yukleniyor={resimKaldir.isPending}
        onayla={kaldir} vazgec={() => { kaldirilacakYaz(null); }}
      >
        <p>{kaldirilacak?.ad} parçanın resimlerinden kaldırılır. Kontrol planı ve ölçümler silinmez; resim yeniden alınınca geri gelir.</p>
      </OnayPenceresi>
      {resim && uretimEmriId !== null ? (
        <CmmYukle acik={cmm === 'yukle'} kapat={() => { cmmYaz(null); }} uretimEmriId={uretimEmriId} emirAdi={emir?.no ?? emir?._id ?? ''} resim={resim} />
      ) : null}
      {resim ? <CmmPlani acik={cmm === 'plan'} kapat={() => { cmmYaz(null); }} resim={resim} /> : null}
      <MalzemeSecici acik={secici} kapat={() => { seciciYaz(false); }} sec={(k) => { seciciYaz(false); parcaSec(k.malzemeNo); }} />
    </div>
  );
}
