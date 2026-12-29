import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KapaliSaatIsi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CanliFarkiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { Dugme, Rozet, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { planGuncel } from '../durum.ts';
import { bekleyenListesi } from '../kayit.ts';
import { useBekleyenKarari } from '../motor/coz.ts';
import { bitenler, derle, girdiKur, plandanBitenler, saatYaz, yerlesmeyenSiparisler } from '../motor/kurallar.ts';
import { anahtarlarYaziyla, gunSaat, kapaliListeFarkli, onizlemeEngeli, onizlemeVerisi, useGondermeOnizlemesi } from '../motor/atolye/canli-onizleme.ts';
import { CanliOnizleme, ItilenAdimlar, KapaliKisitSatiri, SaatFarkiKarti, TerminHukumleri, type TaslakKilitleri } from '../motor/atolye/CanliOnizleme.tsx';
import { calismayiYolla, canliDegistiOku, GonderHatasi, gonderHataIletisi, type GonderHedefi, type GonderSonucu, type GorulenSurumler } from '../motor/atolye/gonder.ts';
import { calismaEkMesai, ekMesaiKontrol, gecikmeSaat, paCalismaKontrol, PLAN_GUNCEL, yerlesmemeNedeni, type KontrolMaddesi } from '../motor/atolye/kurallar.ts';
import { Bekleyenler, Kontrol } from '../motor/atolye/onay-parcalari.tsx';
import { emirNoOkuyucu } from '../ortak/emir-no.ts';
import { ayriSaatSayisi, emireGore, engeller, engelYazisi, GRUP_ADI, GRUPLAR, grupla, kokNedenler, oburKararlar, tasinanIsler, yazilacakSaatler, yeniGecikenler, type Grup } from './canliya-al.ts';
import { kisaGecikme } from './gecikme-kuyrugu.ts';
import { malzemeEksigiYazisi } from './malzeme.ts';
import { adlar } from './plandan-cikar.ts';
import { sonDegisiklikleriGeriAl, taslakOzeti } from './taslak.ts';
import { yayinDurumu, type YayinSatiri } from './yayin.ts';
import { BakilacakIsler, IsSatirlari, KAPALI_SAAT_SONUCU, KapaliSaatSayisi, KapaliSaatUyarisi, MetinAlani, SecimListesi, type BakilacakIs } from './YayinParcalari.tsx';
import type { YayinSeridiOzellikleri } from './YayinSeridi.tsx';

// Canlıya al penceresinin kontrolü ve sonucu (5518). Kontrol: tek cümle, karar düğmeleri, çözülecek ve bakılacak işler, taşınan ve yeni geciken
// işler; olumlu kontroller ve seyrek işler Ayrıntı'dadır.
const ONIZLEME_ADI = 'Önizleme';
const ILK_TASINAN = 10, ILK_GRUP = 8;
// Pencereyi ya da sonucu açan çift tıklamanın ikinci basışı karar sayılmasın.
const BASIS_BEKLEME_MS = 500;
function useIlkAn(): boolean {
  const [ilk, setIlk] = useState(true);
  useEffect(() => { const t = setTimeout(() => { setIlk(false); }, BASIS_BEKLEME_MS); return () => { clearTimeout(t); }; }, []);
  return ilk;
}
const emirSatiri = (emirNo: string, k: string | null, opNo = 0): YayinSatiri => ({ anahtar: `bak-${emirNo}-${k ?? ''}`, emirNo, opNo, k, tur: 'degisti', eski: null, yeni: null });

// Gönderim anında dondurulur: sonuç açıkken yeniden okunan fark bu listeyi değiştirmez.
export interface YayinSonucu {
  hedef: GonderHedefi; sonuc: GonderSonucu; an: string;
  // Yazılan canlı sürüm; okunamadıysa null.
  surum: number | null;
  gonderilen: readonly YayinSatiri[]; cikanEmir: number;
  oncekiCevap: CanliFarkiCevabi | undefined;
}

export function YayinSonu({ r, gosterilen, goster, kapat }: { r: YayinSonucu; gosterilen: string | null; goster: (x: YayinSatiri) => void; kapat: () => void }) {
  const ilkAn = useIlkAn();
  const { hedef, sonuc: g } = r, canli = hedef === 'canli';
  const cikmayan = emireGore(g.yazilamaz);
  const bak: BakilacakIs[] = [
    ...cikmayan.map(({ emirNo, oplar }): BakilacakIs => ({
      anahtar: emirNo, ne: `${emirNo}${oplar.length > 0 ? ` OP ${oplar.join(', ')}` : ''} çıkmadı`, neden: 'İş emri yok ya da kapalı.',
      dugme: <Dugme onClick={() => { goster(emirSatiri(emirNo, null)); }}>Planda göster</Dugme>,
    })),
    ...(g.ekMesaiAtlanan > 0 ? [{ anahtar: 'ek-mesai', ne: `${String(g.ekMesaiAtlanan)} ek vardiya ${canli ? 'canlıya' : 'taslağa'} geçmedi`, neden: 'Sunucuda bu vardiya yok.' }] : []),
    ...(g.uyarilar ?? []).map((u): BakilacakIs => ({ anahtar: u, ne: anahtarlarYaziyla(u) })),
  ];
  const baslik = !canli ? 'Plan onaya gönderildi' : g.yazilan > 0 || r.cikanEmir > 0 ? 'Plan canlıda' : 'Yazılan iş yok';
  return (
    <div className="ypn-tek">
      <div className="ypn-baslik">
        <div className="ypn-sonuc" role="status">
          <Simge ad={baslik === 'Yazılan iş yok' ? 'alert' : 'check'} />
          <span>
            <b>{baslik}</b>
            <small>{!canli ? 'Onaylanana kadar atölye eski planı görür.'
              : [...(r.gonderilen.length > 0 ? [`${String(r.gonderilen.length)} iş değişti`] : []), g.yazilan > 0 ? `atölyede toplam ${String(g.yazilan)} iş` : r.cikanEmir > 0 ? `${String(r.cikanEmir)} emir canlıdan çıktı` : null, r.surum === null ? null : `Sürüm ${String(r.surum)}`, gunSaat(r.an).slice(-5)].filter((x) => x !== null).join(' · ')}</small>
          </span>
        </div>
        <Dugme tur="birincil" disabled={ilkAn} onClick={kapat}>Tamam</Dugme>
      </div>
      {bak.length > 0 && <section aria-label="Çıkmayanlar"><h3>{g.yazilamaz.length > 0 ? `Çıkmayan ${String(new Set(g.yazilamaz).size)} iş` : 'Bakmanız gerekenler'}</h3><BakilacakIsler l={bak} /></section>}
      {(r.gonderilen.length > 0 || g.atlanan > 0) && (
        <div className="ypn-alt">
          {r.gonderilen.length > 0 && <details><summary>{`Gönderdikleriniz (${String(r.gonderilen.length)} iş)`}</summary><IsSatirlari l={r.gonderilen} gosterilen={gosterilen} goster={goster} en={ILK_TASINAN} /></details>}
          {g.atlanan > 0 && <details><summary>Ayrıntı</summary><p className="ypn-sessiz">{`${String(g.atlanan)} iş yerinde kaldı (başlamış, kilitli ya da dondurulmuş).`}</p></details>}
        </div>
      )}
    </div>
  );
}

// 5388: plandan çıkarılan emirler. Canlıda yeri olan işler canlıya alınca kalkar; canlıda kilitli olanı kaldırma yetkisi yoksa yerinde kalır.
function cikarilanlar(n: number, f: NonNullable<CanliFarkiCevabi>['cikarilan'] | undefined): BakilacakIs[] {
  return [
    ...(n > 0 && (f?.isler.length ?? 0) > 0 ? [{ anahtar: 'cikan', ne: `${String(n)} emir canlı plandan da çıkar`, neden: 'Bütünüyle çıkan emrin malzemesi satın alma ihtiyacından düşer.' }] : []),
    ...((f?.kilitli.length ?? 0) > 0 ? [{ anahtar: 'cikan-kilitli', ne: `Canlıda yerinde kalır: ${adlar(f!.kilitli)}`, neden: 'Canlıda kilitli.' }] : []),
  ];
}

export function CanliyaAl({ o, c, p, malzeme, taslak, fark, sen, senYaz, kilit, ustteGuncelle, satirlar: ham, canliPlan, gosterilen, gosterVeTut, gidiyor, gidiyorYaz, alindi, ustu }: YayinSeridiOzellikleri & {
  satirlar: readonly YayinSatiri[]; canliPlan: PlanCevabi | null | undefined; gosterilen: string | null; gosterVeTut: (x: YayinSatiri) => void;
  gidiyor: GonderHedefi | null; gidiyorYaz: (h: GonderHedefi | null) => void; alindi: (r: YayinSonucu) => void; ustu: ReactNode;
}) {
  const { bildir } = useBildirim();
  const hataBildir = useCallback((ileti: string) => { bildir('hata', ileti); }, [bildir]);
  const ilkAn = useIlkAn();
  const [metin, setMetin] = useState('');
  const [notAcik, setNotAcik] = useState(false);
  const [silSor, setSilSor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [gerekceIster, setGerekceIster] = useState<string | null>(null);
  const [canliUyarisi, setCanliUyarisi] = useState<string | null>(null);
  const [kapaliSaatRed, setKapaliSaatRed] = useState<{ gorulen: GorulenSurumler; isler: readonly KapaliSaatIsi[] } | null>(null);
  const [digerAcik, setDigerAcik] = useState<boolean | null>(null);
  const [ayrintiAcik, setAyrintiAcik] = useState(false);
  const diger = useRef<HTMLDetailsElement>(null), ayrinti = useRef<HTMLDetailsElement>(null);
  const gonderiliyor = useRef(false);
  // Ret gelince basılan düğme bir an kapalıdır, odak sayfaya düşer; klavyeyle çalışan ret satırından sürdürür.
  const retYeri = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (gidiyor === null && (hata !== null || canliUyarisi !== null) && (document.activeElement === null || document.activeElement === document.body)) retYeri.current?.focus({ preventScroll: true }); }, [gidiyor, hata, canliUyarisi]);
  const g = fark.cevap?.gonderme;
  const planSurumu = fark.cevap?.planSurumu ?? null;
  const taslagim = taslak?.cevap?.taslak ?? null;
  const oz = taslakOzeti(taslagim);
  const taslakVar = taslagim !== null;
  const { yayinda } = yayinDurumu(fark.cevap, bekleyenListesi(c).length);
  const yazP = o.yetki.planYaz && o.komut !== null, yazC = yazP && o.yetki.planCanliyaAl;
  const mesgul = taslak?.mesgul === true || taslak?.diziliyor === true;
  // Canlıya alınca çalışma yeniden okunur ve fark kısa süre eskir; o sırada düğme geri gelmez, son cevap yeni bir şey söyleyene kadar durur.
  const canliKayit = yayinda && oz.n === 0 && !mesgul && fark.hata === null;

  const guncel = planGuncel(c);
  const etkin = p !== null && yazP && guncel && !oz.bayat && oz.bozuk.length === 0 && !canliKayit;
  const gorulen = useMemo((): GorulenSurumler | null => (fark.guncel && g !== undefined && planSurumu !== null ? { calismaSurumu: g.calismaSurumu, taslakSurumu: g.taslakSurumu, planSurumu } : null), [fark.guncel, g, planSurumu]);
  const { durum: onizleme, yenidenDene } = useGondermeOnizlemesi({ gorulen, etkin, ad: ONIZLEME_ADI, eskidi: fark.yenile });
  const veri = canliKayit ? null : onizlemeVerisi(onizleme);

  // Taslak varken ortak planın bekleyenleri burada uygulanmaz: taslağın dizmesi onları zaten işler (Planı güncelle).
  const karar = useBekleyenKarari(taslakVar ? { ...o, komut: null } : o, hataBildir);
  const bekleyen = useMemo(() => bekleyenListesi(c), [c]);
  const emirler = o.depo.durum?.emirler ?? null;
  const emirNo = useMemo(() => emirNoOkuyucu({ orders: c.D.siparisler.map((s) => ({ id: s.id, no: s['no'] })) }, emirler), [c, emirler]);
  const emirGoster = (id: string, k: string | null): ReactNode => <Dugme onClick={() => { gosterVeTut(emirSatiri(emirNo(id), k, k === null ? 0 : Number(k.slice(k.lastIndexOf('.') + 1)) || 0)); }}>Planda göster</Dugme>;

  const K = useMemo(() => {
    if (p === null) return null;
    const biten = emirler ? bitenler(emirler, c.D) : plandanBitenler(c, p);
    // Planlamacının plandan çıkardığı emir yerleşmeyen değildir; kendi satırında yazar.
    const cikma = cikarmaOku(c), fail = p.fail.filter((id) => p.failNeden?.[id]?.kod !== 'cikarildi');
    const cikan = cikma.emirler.filter((id) => cikma.disarida(id) && !biten.siparis.has(id)).length;
    const planDisi = yerlesmeyenSiparisler(c, p, biten).filter((id) => !cikma.disarida(id));
    const cx = fail.length > 0 ? derle(girdiKur(c, biten, Date.now())) : null;
    return {
      cikan, planDisi,
      yerlesmeyen: cx === null ? [] : kokNedenler(fail, p.failNeden).map((x) => ({ ...x, emir: cx.byId[x.id]?.job ?? x.id.slice(0, x.id.lastIndexOf('.')), neden: yerlesmemeNedeni(cx, fail, x.id, p.failNeden, emirNo) })),
      kontrol: [...paCalismaKontrol(planGuncel(c), fail.length, true, bekleyen.length, planDisi.length, '', cikan), ...ekMesaiKontrol(calismaEkMesai(c))],
      geciken: Object.entries(p.J).map(([id, x]) => ({ emirNo: emirNo(id), bitis: x.C, gec: x.T })),
    };
  }, [c, p, emirler, bekleyen, emirNo]);
  const malzemeEksigi = useMemo(() => (p === null ? null : malzemeEksigiYazisi(malzeme, p)), [malzeme, p]);

  // Kilit düzeltmesi taslağa yazılır; biri yazılamazsa yazılanlar geri alınır. Araya başka değişiklik girdiyse Geri al onu alırdı, alınmaz.
  const sonAdim = useRef<number | null>(null);
  const adimRef = useRef(oz.n);
  adimRef.current = oz.n;
  const kilitler = useMemo((): TaslakKilitleri | null => (taslak === null || !taslakVar ? null : {
    tasi: async (isler) => {
      const once = adimRef.current;
      for (const [i, is] of isler.entries()) {
        if (!(await taslak.yaz({ tur: 'tasi', ...is }, i === isler.length - 1))) { if (i > 0) await sonDegisiklikleriGeriAl(taslak, i); return false; }
      }
      sonAdim.current = once + isler.length;
      return true;
    },
    kaldir: async (emirId) => {
      const once = adimRef.current;
      const tamam = await taslak.yaz({ tur: 'yeniden-planla', isler: [emirId], kilitKaldir: true });
      if (tamam) sonAdim.current = once + 1;
      return tamam;
    },
    geriAl: async (n) => {
      if (sonAdim.current !== adimRef.current) { hataBildir('Geri alınamadı: sonra başka değişiklik yaptınız. Üstteki Geri al ile sırayla alın.'); return false; }
      return sonDegisiklikleriGeriAl(taslak, n);
    },
  }), [taslak, taslakVar, hataBildir]);

  const catismalar = onizleme.tur === 'secim' ? onizleme.catismalar : [];
  // 4857: başlama saati geçmiş, başlamamış iş varken canlıya yazılan saatler Kokpit'tekinden ayrılır; karar plan güncellenince açılır.
  const eskidi = onizleme.tur === 'hazir' ? onizleme.veri.planEskidi ?? null : null;
  // 4931: kapalı saate düşen işler önizlemeden, arada düzen değiştiyse canlıya almanın reddinden gelir; ret yalnız gördüğü sürümler için geçerlidir.
  const kapaliSaat = kapaliSaatRed !== null && kapaliSaatRed.gorulen === gorulen ? kapaliSaatRed.isler : onizleme.tur === 'hazir' ? onizleme.veri.kapaliSaat ?? [] : [];
  const ekMesaiAsimi = K?.kontrol.find(([d, yazi]) => d === 'red' && !yazi.includes('bekleyen değişiklik') && !yazi.startsWith('Veri plandan'))?.[1] ?? null;
  const E = canliKayit ? [] : engeller({
    planVar: p !== null, kilit, diziliyor: mesgul, bozuk: oz.bozuk.length > 0, bekleyen: bekleyen.length > 0 && !oz.bayat && !taslakVar, bayat: oz.bayat || !guncel,
    farkHata: fark.hata !== null, farkGuncel: fark.guncel, secim: g?.secim === true || catismalar.length > 0, eskidi: eskidi !== null, ekMesaiAsildi: ekMesaiAsimi !== null,
    denetim: onizlemeEngeli(onizleme, etkin), denetimSuruyor: onizleme.tur === 'yukleniyor', gerekceEksik: gerekceIster !== null && metin.trim() === '', acilis: ilkAn,
  });
  const engelVar = (kod: string): boolean => E.some((x) => x.kod === kod);
  const kapali = gidiyor !== null || E.length > 0;

  const ayrilan = veri?.saatFarki?.isler ?? [], itilen = veri?.itilen ?? [];
  const satirlar = useMemo(() => yazilacakSaatler(ham, veri?.saatFarki?.isler ?? [], veri?.itilen ?? []), [ham, veri]);
  const gruplar = useMemo(() => grupla(satirlar, tasinanIsler(taslagim)), [satirlar, taslagim]);
  const gecNo = useMemo(() => new Map((K?.geciken ?? []).flatMap((x) => (x.gec !== null && x.gec > 0 ? [[x.emirNo, x.gec] as const] : []))), [K]);
  const gecRozeti = (x: YayinSatiri): string | null => { const s = gecNo.get(x.emirNo); return s === undefined ? null : kisaGecikme(s); };
  const tasidi = useMemo(() => [...gruplar.tasidi].sort((a, b) => (gecNo.get(b.emirNo) ?? 0) - (gecNo.get(a.emirNo) ?? 0)), [gruplar, gecNo]);
  const yeniGec = useMemo(() => yeniGecikenler(K?.geciken ?? [], canliPlan ?? null, gecikmeSaat), [K, canliPlan]);
  const yazilamaz = fark.cevap?.yazilamaz ?? [];

  const gonder = async (hedef: GonderHedefi): Promise<void> => {
    // Çift basış tek istektir: düğme yeniden çizilmeden gelen ikinci basış da burada durur.
    if (gonderiliyor.current || gorulen === null) return;
    gonderiliyor.current = true;
    gidiyorYaz(hedef); setHata(null);
    const cikmayan = new Set(yazilamaz), oncekiCevap = fark.cevap;
    try {
      const r = await calismayiYolla({ o, c, gorulen, hedef, not: metin.trim() || null, dortSaatGerekcesi: hedef === 'canli' && gerekceIster !== null ? metin.trim() : null, ...(hedef === 'canli' && kapaliSaat.length > 0 ? { kapaliSaatKabul: kapaliSaat.map((x) => x.isEmriId) } : {}) });
      if (r.tur === 'secim') { setHata('Plan bu arada değişti, hiçbir şey gönderilmedi. Aşağıdaki seçimi yapın.'); fark.yenile(); yenidenDene(); return; }
      setMetin(''); setNotAcik(false); setGerekceIster(null); setCanliUyarisi(null); setDigerAcik(null);
      if (r.sonuc.senaryolar) senYaz(r.sonuc.senaryolar);
      taslak?.yenile(); fark.yenile(); o.yenile();
      for (const a of r.sonuc.yazilamaz) cikmayan.add(a);
      alindi({
        hedef, sonuc: r.sonuc, an: new Date().toISOString(), surum: hedef === 'onay' ? gorulen.planSurumu : r.sonuc.senaryolar?.canliSurum ?? null,
        gonderilen: satirlar.filter((x) => !cikmayan.has(x.anahtar)), cikanEmir: (fark.cevap?.cikarilan?.isler.length ?? 0) > 0 ? K?.cikan ?? 0 : 0, oncekiCevap,
      });
    } catch (e) {
      const engel = e instanceof GonderHatasi ? e.engel : null;
      if (engel === 'gerekce') setGerekceIster(gonderHataIletisi(e));
      else if (e instanceof GonderHatasi && engel === 'kapali-saat') setKapaliSaatRed({ gorulen, isler: e.kapaliSaat });
      else if (engel === 'canli-degisti') setCanliUyarisi(await canliDegistiOku());
      else setHata(anahtarlarYaziyla(gonderHataIletisi(e)));
      if (engel !== 'gerekce' && engel !== 'kapali-saat') { taslak?.yenile(); fark.yenile(); if (engel !== null) o.yenile(); else yenidenDene(); }
    } finally { gonderiliyor.current = false; gidiyorYaz(null); }
  };

  if (canliKayit) return <>{ustu}<p className="ypn-canlida" role="status"><Simge ad="check" boyut="k" /><span>Bu plan canlıda; gönderilecek değişiklik yok.</span></p></>;

  const bekle = mesgul || gidiyor !== null;
  const yenidenKur = (): void => { setHata(null); void taslak?.yaz({ tur: 'yeniden-planla', isler: ['*'] }); };
  const cozulecek: BakilacakIs[] = [
    ...(engelVar('plan-yok') || engelVar('baska-islem') ? [{ anahtar: 'durum', ne: E[0]!.neden, engel: true as const }] : []),
    ...oz.bozuk.map((b, i): BakilacakIs => ({ anahtar: `bozuk-${String(i)}`, ne: `Artık geçerli değil: ${b.ne} (${b.hata})`, neden: 'Üstteki Geri al ile geri alın ya da değişiklikleri silin.', engel: true })),
    ...((oz.bayat || (taslakVar && !guncel)) && oz.bozuk.length === 0 && !mesgul && taslak !== null ? [{
      anahtar: 'bayat', ne: 'Plan bu arada değişti', neden: ustteGuncelle ? 'Önce üstteki Planı güncelle; sonra değişiklikleriniz yeni plana göre dizilir.' : 'Değişiklikleriniz yeni plana göre yeniden dizilir.', engel: true as const,
      ...(ustteGuncelle ? {} : { dugme: <Dugme tur="birincil" simge="rotate" disabled={bekle} onClick={() => { void taslak.diz(); }}>Planı güncelle</Dugme> }),
    }] : []),
    ...(engelVar('bayat') && !oz.bayat && !taslakVar ? [{ anahtar: 'veri', ne: 'Veri plandan sonra değişti', neden: 'Önce üstteki Planı güncelle ile planı yenileyin.', engel: true as const }] : []),
    ...(fark.hata === null || mesgul ? [] : [{ anahtar: 'fark', ne: `Değişenler okunamadı: ${fark.hata}`, engel: true as const, dugme: <Dugme simge="rotate" onClick={fark.yenile}>Listeyi yenile</Dugme> }]),
    ...(eskidi === null ? [] : [{
      anahtar: 'eskidi', ne: `Plan eskidi: başlama saati geçmiş ${String(eskidi.adet)} iş başlamadı (en eskisi ${gunSaat(eskidi.baslangic)})`, neden: 'Güncelleyince saatler şimdiden sayılır, iş sırası değişmez.', engel: true as const,
      ...(taslak === null ? {} : { dugme: <Dugme tur="birincil" simge="rotate" disabled={bekle} onClick={yenidenKur}>Planı güncelle</Dugme> }),
    }]),
    ...(ekMesaiAsimi === null ? [] : [{ anahtar: 'ek-mesai', ne: ekMesaiAsimi, engel: true as const }]),
  ];
  const canliVar = (sen?.canliSurum ?? 0) > 0, canliGeciken = sen?.canli?.geciken ?? null;
  const bakilacak: BakilacakIs[] = [
    ...oz.uyarilar.map((u): BakilacakIs => ({ anahtar: `taslak-${u}`, ne: u })),
    ...(K?.yerlesmeyen ?? []).map((x): BakilacakIs => {
      const op = x.id.slice(x.id.lastIndexOf('.') + 1);
      return {
        anahtar: `yer-${x.id}`, ne: `${emirNo(x.emir)}${/^\d+$/.test(op) ? ` OP ${op}` : ''} yerleşmedi`,
        neden: `${x.neden.charAt(0).toLocaleUpperCase('tr')}${x.neden.slice(1)}${x.bekleyen.length > 0 ? `; ${String(x.bekleyen.length)} iş onu bekliyor` : ''}`, dugme: emirGoster(x.emir, x.id),
      };
    }),
    ...(K?.planDisi ?? []).map((id): BakilacakIs => ({ anahtar: `sip-${id}`, ne: `${emirNo(id)} planda bitmiyor`, neden: 'Bütün adımlarının planda yeri yok.', dugme: emirGoster(id, null) })),
    ...emireGore(yazilamaz).map(({ emirNo: no, oplar }): BakilacakIs => ({
      anahtar: `yaz-${no}`, ne: `${no}${oplar.length > 0 ? ` OP ${oplar.join(', ')}` : ''} çıkmayacak`, neden: 'İş emri yok ya da kapalı.', dugme: <Dugme onClick={() => { gosterVeTut(emirSatiri(no, null)); }}>Planda göster</Dugme>,
    })),
    ...(veri?.uyarilar ?? []).map((u): BakilacakIs => ({ anahtar: u, ne: anahtarlarYaziyla(u) })),
    ...cikarilanlar(K?.cikan ?? 0, fark.cevap?.cikarilan),
    ...(malzemeEksigi === null ? [] : [{ anahtar: 'malzeme', ne: malzemeEksigi.split('; ')[0]!, neden: 'Plan malzemeyi zamanında gelmiş saydı.', dugme: <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal" href="/satin-alma/malzemeler" target="_blank" rel="noopener noreferrer">Malzemeye git<span className="tc-gizli-etiket"> (yeni sekmede açılır)</span></a> }]),
    // Okunan planda malzeme hep doludur (kaydı yoksa boş); kaydın kendisine bakılır.
    ...(p !== null && c.plan?.['mal'] === undefined ? [{ anahtar: 'malzeme-yok', ne: 'Malzeme durumu okunamadı', neden: 'Bu planda malzeme kaydı yok; planı güncelleyince gelir.' }] : []),
    ...(canliVar && (canliPlan === null || (sen !== null && sen.canli !== null && canliGeciken === null)) ? [{ anahtar: 'canli-yok', ne: 'Canlıdaki plan okunamadı', neden: 'Yeni geciken emirler karşılaştırılamadı.' }] : []),
    ...(veri !== null && kapaliListeFarkli(c, veri.kapali) ? [{ anahtar: 'kisit', ne: 'Kaydedilmemiş kısıt değişikliği var', neden: 'Kontrol, kayıtlı çalışmadaki kısıtlara göre yapıldı.' }] : []),
    ...(K?.kontrol ?? []).flatMap(([d, yazi]): BakilacakIs[] => (d === 'uyari' && !yazi.endsWith('yerleşmedi') ? [{ anahtar: yazi, ne: yazi }] : [])),
  ];
  const olumlu: KontrolMaddesi[] = [
    ...(K?.kontrol ?? []).filter(([d, yazi]) => d === 'ok' && (eskidi === null || yazi !== PLAN_GUNCEL)),
    ...(onizleme.tur === 'hazir' && onizleme.veri.ihlaller.length === 0 ? [['ok', 'Sıraya aykırı adım yok.'] as KontrolMaddesi] : []),
    ...((p?.kisiTezgahIsleri?.length ?? 0) > 0 ? [['ok', `${String(p!.kisiTezgahIsleri!.length)} iş kişilere atandı`] as KontrolMaddesi] : []),
    ...((K?.cikan ?? 0) > 0 ? [['ok', `${String(K!.cikan)} emir Kokpit'te plandan çıkarıldı`] as KontrolMaddesi] : []),
  ];
  const kararlar = oburKararlar(taslagim);
  const n = satirlar.length, okunuyor = fark.cevap === undefined && fark.hata === null;
  const baslik = p === null ? 'Plan kurulmadı' : okunuyor || mesgul ? 'Kontrol ediliyor' : fark.hata !== null && n === 0 ? 'Değişenler okunamadı' : n > 0 ? `${String(n)} iş değişiyor` : 'İşlerin yeri değişmiyor; kilit, ek mesai ya da plan ayarı farklı.';
  const late = p?.ozet.late ?? null;
  const digerGoster = digerAcik ?? tasidi.length === 0;
  const listeyeGit = (d: HTMLDetailsElement | null): void => { setTimeout(() => { d?.scrollIntoView?.({ block: 'nearest' }); d?.querySelector('summary')?.focus({ preventScroll: true }); }, 0); };
  const ayriSaat = ayriSaatSayisi(ayrilan, itilen), geciken = gruplar.oteki.gec.length;
  const neden = engelYazisi(E);
  const notVar = gerekceIster === null && notAcik;
  return (
    <>
      {ustu}
      <div className="ypn-baslik">
        <section className="ypn-ozet" aria-label="Sonuç" aria-busy={!fark.guncel || undefined}>
          <h3>{baslik}</h3>
          <p>
            {late !== null && <span>Geciken sipariş <b>{canliGeciken === null || canliGeciken === late ? String(late) : `${String(canliGeciken)} → ${String(late)}`}</b>{canliGeciken === late ? ', değişmiyor' : ''}</span>}
            {geciken > 0 && <button type="button" className="ypn-bag" onClick={() => { setDigerAcik(true); listeyeGit(diger.current); }}>{`${String(geciken)} iş daha geç başlıyor`}</button>}
            {ayriSaat > 0 && <button type="button" className="ypn-bag" onClick={() => { setAyrintiAcik(true); listeyeGit(ayrinti.current); }}>{`${String(ayriSaat)} iş canlıda ayrı saatte`}</button>}
            {c.kapali.length > 0 && <button type="button" className="ypn-bag" onClick={() => { setAyrintiAcik(true); listeyeGit(ayrinti.current); }}>{`${String(c.kapali.length)} kısıt kapalı`}</button>}
          </p>
        </section>
        <div className="ypn-karar">
          {!yazP ? (
            <p className="ypn-sessiz">{o.yetki.planCanliyaAl ? 'Onay bekleyen plan listeden açılıp onaylanır. Kendi planını göndermek plan yazma yetkisi ister.' : 'Bu rol planı yalnız görür.'}</p>
          ) : (
            <>
              {yazC && kapaliSaat.length > 0 && eskidi === null && <KapaliSaatSayisi adet={kapaliSaat.length} yer="aşağıda" />}
              {/* Basılı tutulan tuş art arda basış üretir; karar yalnız ilk basıştır. */}
              <span className="ypn-dugmeler" onKeyDown={(e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }}>
                <Dugme tur={yazC ? 'ikincil' : 'birincil'} simge="upload" disabled={kapali} onClick={() => { void gonder('onay'); }}>Onaya gönder</Dugme>
                {yazC && <Dugme tur={kapaliSaat.length > 0 ? 'ikincil' : 'birincil'} simge="check" disabled={kapali} onClick={() => { void gonder('canli'); }}>{canliUyarisi !== null || kapaliSaat.length > 0 ? 'Yine de canlıya al' : 'Canlıya al'}</Dugme>}
              </span>
              {neden !== null && gidiyor === null && <small role="status" data-bekler={E.every((x) => x.bekler) || undefined}>{neden}</small>}
            </>
          )}
        </div>
      </div>
      {hata !== null && <p ref={retYeri} tabIndex={-1} className="ypn-hata" role="alert"><Simge ad="alert" boyut="k" /><span>{hata}</span></p>}
      {canliUyarisi !== null && <p ref={hata === null ? retYeri : undefined} tabIndex={-1} className="ypn-uyari" role="alert"><Simge ad="alert" boyut="k" /><span>{canliUyarisi}</span></p>}
      {gerekceIster !== null && (
        <div className="ypn-gerekce">
          <p className="ypn-uyari"><Simge ad="alert" boyut="k" /><span>{gerekceIster}</span></p>
          <MetinAlani etiket="Gerekçe (zorunlu: 4 saat kuralı; onay kaydına adınızla yazılır)" deger={metin} yaz={setMetin} zorunlu odakla />
        </div>
      )}
      {yazP && kapaliSaat.length > 0 && eskidi === null && (
        <KapaliSaatUyarisi isler={kapaliSaat} odakla={kapaliSaat === kapaliSaatRed?.isler}>
          {`Önerilen: planı yeniden kurun. ${KAPALI_SAAT_SONUCU} `}
          {taslak !== null && <Dugme tur="birincil" simge="rotate" disabled={bekle} onClick={yenidenKur}>Planı yeniden kur</Dugme>}
        </KapaliSaatUyarisi>
      )}
      {taslak !== null && g !== undefined && catismalar.length > 0 && <SecimListesi l={catismalar} bekle={bekle} yaz={(s) => { setHata(null); void taslak.secimYaz(s, g.calismaSurumu); }} />}
      {yazP && cozulecek.length > 0 && <section aria-label="Önce çözün"><h3>Önce çözün</h3><BakilacakIsler l={cozulecek} en={cozulecek.length} /></section>}
      {bekleyen.length > 0 && !oz.bayat && <Bekleyenler c={c} l={bekleyen} karar={karar} gidiyor={gidiyor !== null} />}
      {yazP && onizleme.tur !== 'secim' && eskidi === null && <CanliOnizleme o={o} c={c} p={p} durum={onizleme} yenidenDene={yenidenDene} etkin={etkin} taslak={kilitler} />}
      {bakilacak.length > 0 && <section aria-label="Bakmanız gerekenler"><h3>{`Bakmanız gerekenler ${String(bakilacak.length)}`} <small>canlıya almayı durdurmaz</small></h3><BakilacakIsler l={bakilacak} /></section>}
      {tasidi.length > 0 && <section aria-label="Taşıdıklarınız"><h3>{`Taşıdığınız ${String(tasidi.length)} iş`}</h3><IsSatirlari l={tasidi} gosterilen={gosterilen} goster={gosterVeTut} en={ILK_TASINAN} gec={gecRozeti} /></section>}
      {(yeniGec.length > 0 || (veri?.saatFarki?.emirler ?? []).some((x) => x.gecikir)) && (
        <section aria-label="Yeni geciken emirler">
          {yeniGec.length > 0 && (
            <>
              <h3>{`Yeni geciken ${String(yeniGec.length)} emir`}</h3>
              <ul className="ypn-liste">{yeniGec.map((x) => (
                <li key={x.emirNo}><button type="button" title="Planda göster" onClick={() => { gosterVeTut(emirSatiri(x.emirNo, null)); }}><b className="mono">{x.emirNo}</b><small>{`Bitiş ${gunSaat(x.canliBitis)}`}<span className="ypn-yeni-yer"><Simge ad="chev-right" boyut="k" /><b>{saatYaz(c.D, x.bitis)}</b></span></small><Rozet ton="hata" gorunum="cizgi">{kisaGecikme(x.gec)}</Rozet></button></li>
              ))}</ul>
            </>
          )}
          <ul className="ypn-hukumler"><TerminHukumleri durum={onizleme} gecikir /></ul>
        </section>
      )}
      <div className="ypn-alt">
        {gruplar.otekiSayisi > 0 && (
          <details ref={diger} open={digerGoster} onToggle={(e) => { if (e.currentTarget.open !== digerGoster) setDigerAcik(e.currentTarget.open); }}>
            <summary>{`Sizin taşımadığınız ${String(gruplar.otekiSayisi)} iş`}</summary>
            {GRUPLAR.filter((x) => gruplar.oteki[x].length > 0).map((x: Grup) => (
              <section key={x} aria-label={GRUP_ADI[x]}><h4>{`${GRUP_ADI[x]} ${String(gruplar.oteki[x].length)}`}</h4><IsSatirlari l={gruplar.oteki[x]} gosterilen={gosterilen} goster={gosterVeTut} en={ILK_GRUP} ilk={!canliVar && sen !== null} gec={gecRozeti} /></section>
            ))}
          </details>
        )}
        <details ref={ayrinti} open={ayrintiAcik} onToggle={(e) => { setAyrintiAcik(e.currentTarget.open); }}>
          <summary>Ayrıntı</summary>
          <div className="ypn-ayrintilar">
            <Kontrol K={olumlu} />
            <ul className="ypn-hukumler"><TerminHukumleri durum={onizleme} gecikir={false} /></ul>
            {kararlar.length > 0 && <div><h4>{`Öteki kararlarınız ${String(kararlar.length)}`}</h4><ul className="ypn-kararlar">{kararlar.map((x, i) => <li key={`${String(i)}-${x}`}>{x}</li>)}</ul></div>}
            <KapaliKisitSatiri c={c} sunucu={veri?.kapali ?? null} />
            <ItilenAdimlar itilen={itilen} />
            <SaatFarkiKarti isler={ayrilan} />
            {yazP && (
              <>
                {notVar && <MetinAlani etiket="Not (karar geçmişine yazılır)" deger={metin} yaz={setMetin} zorunlu={false} odakla />}
                <span className="ypn-baglar">
                  {gerekceIster === null && !notAcik && <button type="button" className="ypn-bag" onClick={() => { setNotAcik(true); }}><Simge ad="edit" boyut="k" />Not ekle</button>}
                  {taslakVar && !silSor && <button type="button" className="ypn-bag" disabled={bekle} onClick={() => { setSilSor(true); }}><Simge ad="trash" boyut="k" />Değişiklikleri sil</button>}
                </span>
                {silSor && taslak !== null && (
                  <div>
                    <p role="alert">{`${String(oz.n)} değişikliğiniz silinir; ortak plan ve canlı plan değişmez.`}</p>
                    <span className="ypn-dugmeler">
                      <Dugme onClick={() => { setSilSor(false); }}>Kalsın</Dugme>
                      <Dugme tur="tehlike" simge="trash" disabled={bekle} onClick={() => { setSilSor(false); void taslak.vazgec(); }}>Değişiklikleri sil</Dugme>
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        </details>
      </div>
    </>
  );
}
