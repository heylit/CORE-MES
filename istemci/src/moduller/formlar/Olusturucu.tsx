import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Isaretci } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Oge, SablonOzeti, SablonTasarimCevabi, YayinlanmisSablonCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { kisiselBolumMu } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { adlariIzle, kuralSorunu } from '#paylasilan/sozlesme/formlar-kural.ts';
import { ogeSorunu } from '#paylasilan/sozlesme/formlar-oge-siniri.ts';
import { kisaHucreler } from '#paylasilan/sozlesme/formlar-izgara.ts';
import {
  AcilirBolum, Bant, Dugme, DurumKutusu, Kart, Menu, OnayPenceresi, Pencere, Rozet, Secim, Simge, useBildirim, useTelefon, type MenuOgesi,
} from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DoldurmaDenemesi } from './FormDoldur.tsx';
import { FormAyari, type KurulanBilgi } from './FormAyari.tsx';
import { FormBasligi } from './FormBasligi.tsx';
import { ImzaBlogu, OgeGovdesi, ogeSinifi } from './FormOnizleme.tsx';
import { Yaklasinca, cokHucreli } from './Izgara.tsx';
import { OgeAyari } from './OgeAyari.tsx';
import { PdfOnizleme } from './PdfOnizleme.tsx';
import { RevizyonPenceresi } from './RevizyonPenceresi.tsx';
import { YayimPenceresi, type YayimBilgisi } from './YayimPenceresi.tsx';
import { sablonPdf, type SablonKagidi } from './form-pdf.ts';
import { SABLON_DURUMU, hesapMetni, kosulMetni, ogeNumaralari, siradakiRevNo, tarihMetni, yeniAnahtar, yinelenenBasliklar } from './gorunum.ts';
import { turAdi, turu } from './oge.ts';
import { ortakDosyaGondericisi } from './ortak-kayit.ts';
import { govdeBoyu, satirdanOge, yazidanOgeler, type YazidanSonuc } from './yazidan.ts';
import { icerikDegis, geriAl, useCikisSorusu, yarimOku, yarimYaz, type Kurulan } from './yarim-is.ts';
import { useKategoriler, useSiradakiNo, useTasarim, useTasarimListesi, useTemelSablonlar } from './veri.ts';
import './formlar.css';

// Yazarak form kurma (4886): her satıra bir alan yazılır, türü addan seçilir. Taslak serbestçe kaydedilir; Yayımla değişmez yeni
// bir sürüm açar. Yeni form da var olan form da burada düzenlenir.
const HAZIR = ['Tarih', 'İş emri', 'Tezgâh', 'Operatör', 'Adet', 'Kontrol listesi', 'Tablo', 'Fotoğraf', 'Açıklama', 'İmza'];
const bugun = (): string => new Date().toLocaleDateString('sv-SE');
const BOS_BILGI: Omit<KurulanBilgi, 'kategoriId'> = { kod: '', ad: '', yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] };
const ayniMi = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const surumCakismasi = (h: unknown): boolean => h instanceof ApiHatasi && h.durum === 409 && h.sunucuIletisi === null;

const kaynakOku = (d: string): { tur: 'temel'; anahtar: string } | { tur: 'sablon'; sablonId: number } | null =>
  (d.startsWith('temel:') ? { tur: 'temel', anahtar: d.slice(6) } : d.startsWith('sablon:') ? { tur: 'sablon', sablonId: Number(d.slice(7)) } : null);

// Yüzlerce hücreli formda her tuş bütün kâğıdı çizmesin: gövde yalnız öğesi değişince çizilir.
const Govde = memo(function Govde({ oge, parca }: { oge: Oge; parca: boolean }) {
  return parca && oge.tur === 'izgara' ? <Yaklasinca satir={oge.satir}><OgeGovdesi oge={oge} /></Yaklasinca> : <OgeGovdesi oge={oge} />;
});

// Taslağı ve gerekiyorsa formun kendisini yazar. Yeni form bir kez açılır: sonraki adım düşerse yeniden basınca aynı forma yazılır.
function useYazici(ilk: SablonTasarimCevabi | null) {
  const taban = useRef(ilk);
  const istek = useRef<{ govde: unknown; kimlik: string } | null>(null);
  const yazilan = useRef<Pick<Kurulan, 'bilgi' | 'icerik'> | null>(null);
  const [gorunen, gorunenYaz] = useState(ilk);
  const tabanYaz = (t: SablonTasarimCevabi) => { taban.current = t; gorunenYaz(t); };
  const yaz = async (is: Kurulan, kaynak: string): Promise<SablonTasarimCevabi> => {
    let t = taban.current;
    if (t === null) {
      istek.current ??= { govde: { bilgi: is.bilgi, kaynak: kaynakOku(kaynak) }, kimlik: yeniIstekKimligi() };
      try {
        t = await api.post<SablonTasarimCevabi>('/formlar/tasarim/ekle', istek.current.govde, { istekKimligi: istek.current.kimlik });
      } catch (h) {
        // Reddedilen istek form açmadı; cevabı gelmeyen istek açmış olabilir, aynı kimlikle yinelenir.
        if (h instanceof ApiHatasi && h.durum >= 400 && h.durum < 500) istek.current = null;
        throw h;
      }
      tabanYaz(t);
    }
    const bilgi = { ...is.bilgi, kod: is.bilgi.kod.trim() === '' ? t.bilgi.kod : is.bilgi.kod, ...(ilk === null && { kisisel: is.bilgi.kisisel === true || t.bilgi.kisisel === true }) };
    if ((yazilan.current?.bilgi === is.bilgi && yazilan.current.icerik === is.icerik) || (ayniMi(bilgi, t.bilgi) && ayniMi(is.icerik, t.icerik))) return t;
    const c = await api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(t.id)}/kaydet`, { bilgi, icerik: kisaHucreler(is.icerik), surum: t.surum });
    tabanYaz(c);
    yazilan.current = is;
    return c;
  };
  return { taban: gorunen, tabanRef: taban, tabanYaz, yaz };
}

export function Olusturucu({ veri, bolum, ilkKaynak, sablonlar }: { veri: SablonTasarimCevabi | null; bolum: number | null; ilkKaynak: string; sablonlar: readonly SablonOzeti[] }) {
  const git = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const telefon = useTelefon();
  const yonetir = useYetki().var('formlar.ayar-yaz');
  const kurumLogosu = useKurumLogosu();
  const bolumler = useKategoriler();
  const temel = useTemelSablonlar();
  const kimlik = veri?.id ?? null;
  const [yarim] = useState(() => yarimOku(istemci, kimlik));
  const [donen, donenYaz] = useState(yarim !== undefined);
  const { taban, tabanRef, tabanYaz, yaz } = useYazici(yarim === undefined ? veri : yarim.taban);
  const tabandan = (t: SablonTasarimCevabi | null): Kurulan => ({ bilgi: t?.bilgi ?? { ...BOS_BILGI, kategoriId: bolum }, icerik: t?.icerik ?? { ogeler: [] }, gecmis: [], grup: null, yazi: '' });
  const [is, isYaz] = useState<Kurulan>(() => yarim?.is ?? tabandan(veri));
  const [kaynak, kaynakYaz] = useState(yarim?.kaynak ?? '');
  const [secili, seciliYaz] = useState<string | null>(null);
  const [kalan, kalanYaz] = useState<YazidanSonuc['kalan']>([]);
  const [hata, hataYaz] = useState<string | null>(null);
  const [cakisma, cakismaYaz] = useState(false);
  const [pencere, pencereYaz] = useState<'pdf' | 'dene' | 'yayim' | 'arsiv' | 'guncel' | null>(null);
  const [acikRev, acikRevYaz] = useState<number | null>(null);
  const [duyuru, duyuruYaz] = useState('');
  const [suruk, surukYaz] = useState<{ anahtar: string; hedef: number } | null>(null);
  const adKutu = useRef<HTMLInputElement>(null);
  const yazKutu = useRef<HTMLTextAreaElement>(null);
  const yazAlt = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLOListElement>(null);
  const ayarKap = useRef<HTMLDivElement>(null);
  const ogeler = is.icerik.ogeler;

  const degisti = useMemo(() => is.yazi.trim() !== '' || (taban === null
    ? is.bilgi.ad.trim() !== '' || is.icerik.ogeler.length > 0
    : !ayniMi(is.icerik, taban.icerik) || !ayniMi(is.bilgi, taban.bilgi)), [is, taban]);

  // Başka pencerede kaydedilen form, burada yazılmış bir şey yoksa kendiliğinden yenilenir; varsa kaydederken söylenir.
  if (veri !== null && taban !== null && veri.surum > taban.surum && !degisti) { tabanYaz(veri); isYaz(tabandan(veri)); }

  const son = useRef({ is, degisti, kaynak });
  const birak = useRef(false);
  useLayoutEffect(() => { son.current = { is, degisti, kaynak }; });
  useEffect(() => {
    birak.current = false;
    return () => { yarimYaz(istemci, kimlik, son.current.degisti && !birak.current ? { is: son.current.is, taban: tabanRef.current, kaynak: son.current.kaynak } : null); };
  }, [istemci, kimlik, tabanRef]);
  const cikis = useCikisSorusu(degisti);
  useAyrilmaUyarisi('Form şablonu taslağı', degisti);
  const ayril = (yol: string) => { birak.current = true; void git(yol); };

  useEffect(() => { if (veri === null) adKutu.current?.focus(); }, [veri]);

  const bilgiYaz = (bilgi: KurulanBilgi) => { isYaz((k) => ({ ...k, bilgi })); hataYaz(null); };
  const ogelerYaz = (yeni: readonly Oge[], grup: string | null = null) => { isYaz((k) => icerikDegis(k, { ...k.icerik, ogeler: [...yeni] }, grup)); hataYaz(null); };
  const ogeYaz = (o: Oge) => {
    const eski = ogeler.find((x) => x.anahtar === o.anahtar);
    if (eski !== undefined) ogelerYaz(adlariIzle(ogeler.map((x) => (x === eski ? o : x)), eski, o), `oge:${o.anahtar}`);
  };
  const sorunlar = useMemo(() => ogeler.map((o, i) => ogeSorunu(o) ?? kuralSorunu(ogeler, i)), [ogeler]);
  const ekle = (metin: string) => {
    const s = yazidanOgeler(metin, ogeler);
    isYaz((k) => ({ ...(s.ogeler.length === 0 ? k : icerikDegis(k, { ...k.icerik, ogeler: [...k.icerik.ogeler, ...s.ogeler] })), yazi: s.kalan.map((x) => x.yazi).join('\n') }));
    kalanYaz(s.kalan);
    hataYaz(null);
    if (s.ogeler.length > 0) duyuruYaz(s.ogeler.length === 1 ? `${s.ogeler[0]?.baslik ?? ''} eklendi.` : `${String(s.ogeler.length)} alan eklendi.`);
  };
  // Kutu ve altındaki tür ya da neden yazısı yazarken görünür kalır.
  useEffect(() => { if (document.activeElement === yazKutu.current) yazAlt.current?.scrollIntoView?.({ block: 'nearest' }); }, [is.yazi, kalan, ogeler.length]);
  const tasi = (anahtar: string, yer: number) => {
    const i = ogeler.findIndex((x) => x.anahtar === anahtar);
    const o = ogeler[i];
    if (o === undefined || yer < 0 || yer >= ogeler.length || i === yer) return;
    ogelerYaz(ogeler.toSpliced(i, 1).toSpliced(yer, 0, o), `sira:${anahtar}`);
    duyuruYaz(`${o.baslik} ${String(yer + 1)}. sıraya taşındı.`);
  };
  // Klavyeyle taşınan öğe yer değiştirince tarayıcı odağı düşürür; tutamak yeniden odaklanır.
  const tutTusu = (e: KeyboardEvent, anahtar: string, i: number) => {
    const yon = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (yon === 0) return;
    e.preventDefault();
    const tut = e.currentTarget as HTMLElement;
    tasi(anahtar, i + yon);
    requestAnimationFrame(() => { tut.focus(); });
  };
  // Sürüklerken öğe yerinde durur, yalnız bırakılacağı yer işaretlenir. Kenara gelince sayfa kayar.
  const surukle = (e: Isaretci, anahtar: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const kap = liste.current?.closest('.tc-kabuk-icerik') ?? document.documentElement;
    const sinir = kap.getBoundingClientRect();
    let [x, y, hedef, kare] = [e.clientX, e.clientY, ogeler.findIndex((o) => o.anahtar === anahtar), 0];
    const izle = () => {
      const KENAR = 90;
      // Hız kenara yaklaştıkça artar: kenar bölgesindeki alana bırakırken hedef elin altından kaçmaz.
      const hiz = (derinlik: number) => Math.min(20, Math.round((20 * derinlik * derinlik) / (KENAR * KENAR)));
      if (y < sinir.top + KENAR) kap.scrollTop -= hiz(sinir.top + KENAR - y); else if (y > sinir.bottom - KENAR) kap.scrollTop += hiz(y - sinir.bottom + KENAR);
      const kutular = [...(liste.current?.children ?? [])].map((li) => li.getBoundingClientRect());
      const uzak = (r: DOMRect) => Math.max(r.top - y, y - r.bottom, 0) + Math.max(r.left - x, x - r.right, 0) / 100;
      const yakin = kutular.reduce((en, r, i) => (uzak(r) < uzak(kutular[en] ?? r) ? i : en), 0);
      if (yakin !== hedef) { hedef = yakin; surukYaz({ anahtar, hedef }); }
      kare = requestAnimationFrame(izle);
    };
    const oynat = (o: PointerEvent) => { x = o.clientX; y = o.clientY; };
    const bitir = (o: Event) => {
      cancelAnimationFrame(kare);
      for (const [ad, f] of olaylar) window.removeEventListener(ad, f as EventListener);
      surukYaz(null);
      if (o.type === 'pointerup') tasi(anahtar, hedef);
    };
    const vazgec = (o: globalThis.KeyboardEvent) => { if (o.key === 'Escape') bitir(o); };
    const olaylar = [['pointermove', oynat], ['pointerup', bitir], ['pointercancel', bitir], ['keydown', vazgec]] as const;
    for (const [ad, f] of olaylar) window.addEventListener(ad, f as EventListener);
    surukYaz({ anahtar, hedef });
    kare = requestAnimationFrame(izle);
  };

  const kaynakSec = async (d: string) => {
    hataYaz(null);
    kaynakYaz(d);
    const k = kaynakOku(d);
    if (k === null) return;
    try {
      if (k.tur === 'temel') {
        const t = temel.data?.sablonlar.find((x) => x.anahtar === k.anahtar);
        if (t !== undefined) isYaz((o) => ({ ...icerikDegis(o, t.icerik), bilgi: { ...o.bilgi, yon: t.yon } }));
        return;
      }
      const t = await istemci.fetchQuery({ queryKey: anahtarlar.tasarim(k.sablonId), queryFn: () => api.get<SablonTasarimCevabi>(`/formlar/tasarim/${String(k.sablonId)}`) });
      const revId = t.revizyonlar[0]?.id;
      if (revId === undefined) throw new Error('Kaynak formun yayımlanmış sürümü yok.');
      const r = await istemci.fetchQuery({ queryKey: anahtarlar.revizyon(k.sablonId, revId), queryFn: () => api.get<YayinlanmisSablonCevabi>(`/formlar/tasarim/${String(k.sablonId)}/revizyonlar/${String(revId)}`) });
      isYaz((o) => ({ ...icerikDegis(o, r.icerik), bilgi: { ...o.bilgi, yon: r.yon, ad: o.bilgi.ad === '' ? `${t.bilgi.ad} (kopya)`.slice(0, 120) : o.bilgi.ad, kategoriId: o.bilgi.kategoriId ?? t.bilgi.kategoriId, ...(t.bilgi.kisisel === true && { kisisel: true }) } }));
    } catch (h) { kaynakYaz(''); hataYaz(hataIletisi(h, 'Başlangıç formu alınamadı.')); }
  };
  const ilkSecim = useRef(yarim === undefined ? ilkKaynak : '');
  useEffect(() => { const d = ilkSecim.current; ilkSecim.current = ''; if (d !== '') void kaynakSec(d); });

  const bolumKaydi = bolumler.data?.kategoriler.find((k) => k.id === is.bilgi.kategoriId) ?? null;
  const kisiselBolum = kisiselBolumMu(bolumKaydi?.kod ?? '');
  const siradaki = useSiradakiNo(taban === null ? is.bilgi.kategoriId : null).data?.numara ?? null;
  const sonRev = taban?.revizyonlar[0] ?? null;
  const asil = sonRev === null ? taban?.asil ?? null : null;
  const kod = is.bilgi.kod.trim() === '' ? siradaki ?? '' : is.bilgi.kod;

  // Kaydı ya da yayımı durduran ilk eksik; ilgili kutuya götürür.
  const eksik = (yayim: boolean): boolean => {
    const soyle = (m: string, git_?: () => void) => { hataYaz(m); git_?.(); return true; };
    if (is.bilgi.ad.trim() === '') return soyle('Forma bir ad yazın.', () => adKutu.current?.focus());
    if (is.bilgi.kategoriId === null) return soyle('Formun bölümünü seçin.');
    const bozukSira = sorunlar.findIndex((s) => s !== null);
    const bozuk = ogeler[bozukSira];
    if (bozuk !== undefined) return soyle(`${bozuk.baslik.trim() === '' ? 'Adsız alan' : `"${bozuk.baslik.slice(0, 40)}"`}: ${sorunlar[bozukSira] ?? ''}`, () => ac(bozuk.anahtar));
    if (govdeBoyu(ogeler) > 1_000_000) return soyle('Form kaydedilemeyecek kadar büyük; bazı alanları ayrı forma alın.');
    if (!yayim) return false;
    if (is.yazi.trim() !== '') return soyle('Yazı kutusunda eklenmemiş yazı var; ekleyin ya da silin.', () => yazKutu.current?.focus());
    if (ogeler.length === 0) return soyle('Formda en az bir alan olmalı.', () => yazKutu.current?.focus());
    if ((is.bilgi.kisisel === true || kisiselBolum) && is.bilgi.onaylayanRoller.length === 0) {
      return soyle('Form kişisel bilgi içeriyor; Form ayarları\'nda kim onaylar seçin.', () => { ayarKap.current?.querySelector('details')?.setAttribute('open', ''); ayarKap.current?.scrollIntoView?.({ block: 'start' }); });
    }
    return false;
  };
  const listeleriYenile = (c: SablonTasarimCevabi) => {
    istemci.setQueryData(anahtarlar.tasarim(c.id), c);
    for (const queryKey of [anahtarlar.tasarimListesi, anahtarlar.sablonlar, anahtarlar.kategoriler, anahtarlar.sablon(c.id), ['formlar', 'siradaki-no']]) void istemci.invalidateQueries({ queryKey, exact: queryKey === anahtarlar.tasarimListesi });
    hataYaz(null);
    cakismaYaz(false);
  };
  const hatada = (h: unknown, yedek: string) => { if (surumCakismasi(h)) { cakismaYaz(true); hataYaz(null); pencereYaz(null); } else hataYaz(hataIletisi(h, yedek)); };
  const kaydet = useMutation({
    mutationFn: async (g: Kurulan) => ({ c: await yaz(g, kaynak), g }),
    onSuccess: ({ c, g }) => {
      listeleriYenile(c);
      donenYaz(false);
      bildir('tamam', 'Taslak kaydedildi.');
      const simdi = son.current.is;
      const yeni: Kurulan = {
        ...simdi,
        bilgi: simdi.bilgi === g.bilgi ? c.bilgi : { ...simdi.bilgi, kod: simdi.bilgi.kod.trim() === '' ? c.bilgi.kod : simdi.bilgi.kod },
        icerik: simdi.icerik === g.icerik ? c.icerik : simdi.icerik,
      };
      isYaz(yeni);
      if (veri !== null) return;
      // Yeni form kendi adresine geçer; kaydederken yazılan ve kutuda bekleyen de birlikte gider.
      yarimYaz(istemci, c.id, yeni.yazi.trim() === '' && yeni.icerik === c.icerik && yeni.bilgi === c.bilgi ? null : { is: yeni, taban: c, kaynak: '' });
      birak.current = true;
      void git(`/formlar/tasarim/${String(c.id)}`, { replace: true });
    },
    onError: (h) => hatada(h, 'Taslak kaydedilemedi.'),
  });
  // 4102-5: yayımlanan sürümün PDF'i Ortak Dosyalar > Form şablonları > <bölüm> klasörüne gider. Hata yayımı geri almaz.
  const ortakKaydet = (c: SablonTasarimCevabi) => {
    const revId = c.revizyonlar[0]?.id;
    if (revId === undefined || !yonetir) return;
    const bolumAdi = bolumler.data?.kategoriler.find((k) => k.id === c.bilgi.kategoriId)?.ad ?? null;
    const gonder = ortakDosyaGondericisi(c.id, revId, (r) => sablonPdf(
      { ad: r.ad, kod: r.kod, yon: r.yon, revNo: r.revNo, revTarihi: r.revTarihi, bolum: bolumAdi, taslak: false, icerik: r.icerik }, kurumLogosu.data?.logo ?? null,
    ));
    const dene = () => {
      gonder().then(
        () => { bildir('tamam', `PDF Ortak Dosyalar'da Form şablonları${bolumAdi === null ? '' : ` / ${bolumAdi}`} klasörüne eklendi.`); },
        (h: unknown) => {
          const ileti = hataIletisi(h, "PDF Ortak Dosyalar'a eklenemedi.");
          // Sunucunun reddi (yetki, bölümsüz form) tekrarla düzelmez; yalnız ağ ya da sunucu hatası yeniden denenir.
          if (h instanceof ApiHatasi && h.durum < 500) bildir('hata', ileti);
          else bildir('hata', ileti, { eylem: { etiket: 'Yeniden dene', yap: dene } });
        },
      );
    };
    dene();
  };
  const yayimIstegi = useRef<{ govde: YayimBilgisi & { surum: number }; kimlik: string } | null>(null);
  const yayinla = useMutation({
    mutationFn: async ({ g, rev }: { g: Kurulan; rev: YayimBilgisi }) => {
      const t = await yaz(g, kaynak);
      const govde = { ...rev, surum: t.surum };
      // Cevabı kaybolan yayım aynı kimlikle yinelenir: ikinci sürüm açılmaz, "başkası kaydetti" de denmez.
      if (!ayniMi(yayimIstegi.current?.govde, govde)) yayimIstegi.current = { govde, kimlik: yeniIstekKimligi() };
      return api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(t.id)}/yayinla`, govde, { istekKimligi: yayimIstegi.current?.kimlik });
    },
    onSuccess: (c) => {
      tabanYaz(c);
      listeleriYenile(c);
      bildir('tamam', `${c.bilgi.kod} Rev ${c.revizyonlar[0]?.revNo ?? ''} yayımlandı.`);
      ortakKaydet(c);
      yarimYaz(istemci, c.id, null);
      ayril(`/formlar/${String(c.id)}`);
    },
    onError: (h) => hatada(h, 'Form yayımlanamadı.'),
  });
  const arsivle = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(taban?.id)}/arsivle`, { surum: taban?.surum }),
    onSuccess: (c) => { tabanYaz(c); listeleriYenile(c); bildir('tamam', 'Form arşive alındı.'); },
    onError: (h) => hatada(h, 'Form arşive alınamadı.'),
  });
  const guncelAl = useMutation({
    mutationFn: () => api.get<SablonTasarimCevabi>(`/formlar/tasarim/${String(taban?.id)}`),
    onSuccess: (c) => { tabanYaz(c); isYaz(tabandan(c)); listeleriYenile(c); kalanYaz([]); donenYaz(false); pencereYaz(null); },
    onError: (h) => { pencereYaz(null); hataYaz(hataIletisi(h, 'Formun güncel hâli alınamadı.')); },
  });
  const bekliyor = kaydet.isPending || yayinla.isPending || arsivle.isPending;
  // Düğme çizimle kapanana kadar gelen ikinci basış ikinci istek açmasın.
  const surer = useRef(false);
  const birKez = (yap: () => Promise<unknown>) => { if (surer.current) return; surer.current = true; void yap().catch(() => undefined).finally(() => { surer.current = false; }); };
  const yayimBas = () => {
    if (bekliyor || eksik(true)) return;
    // Yeni formda ve revizyonu kâğıtta yazan hazır formda sorulacak bir şey yoktur.
    if (sonRev !== null || (asil !== null && (asil.asilRevNo === null || asil.asilRevTarihi === null))) { hataYaz(null); pencereYaz('yayim'); return; }
    birKez(() => yayinla.mutateAsync({ g: is, rev: { revNo: asil?.asilRevNo ?? siradakiRevNo([]), revTarihi: asil?.asilRevTarihi ?? bugun(), ozet: 'İlk yayın' } }));
  };
  const kaydetBas = () => { if (!bekliyor && !eksik(false)) birKez(() => kaydet.mutateAsync(is)); };
  const ac = (anahtar: string) => { seciliYaz(anahtar); requestAnimationFrame(() => { document.getElementById(`oge-${anahtar}`)?.scrollIntoView?.({ block: 'nearest' }); }); };

  const kagit = useMemo<SablonKagidi>(() => ({
    ad: is.bilgi.ad, kod, yon: is.bilgi.yon, revNo: sonRev?.revNo ?? null, revTarihi: sonRev?.revTarihi ?? null, bolum: bolumKaydi?.ad ?? null, taslak: taban?.durum !== 'yayinda', icerik: is.icerik,
  }), [is.bilgi.ad, is.bilgi.yon, is.icerik, kod, sonRev, bolumKaydi, taban?.durum]);
  const numaralar = useMemo(() => ogeNumaralari(ogeler), [ogeler]);
  const yinelenen = useMemo(() => yinelenenBasliklar(ogeler), [ogeler]);
  const parca = useMemo(() => cokHucreli(ogeler), [ogeler]);
  const tahmin = useMemo(() => {
    if (is.yazi.trim() === '') return null;
    const satir = is.yazi.split('\n').filter((x) => x.trim() !== '');
    const o = satir.length === 1 ? satirdanOge(satir[0] ?? '') : null;
    return o === null ? null : turAdi(turu(o));
  }, [is.yazi]);

  const geriAlinir = is.gecmis.length > 0;
  const geriAlBas = () => { isYaz(geriAl); hataYaz(null); duyuruYaz('Son değişiklik geri alındı.'); };
  const islemler: MenuOgesi[] = [
    ...(telefon ? [
      { anahtar: 'geri', baslik: 'Geri al', simge: 'rotate' as const, pasif: !geriAlinir, sec: geriAlBas },
      { anahtar: 'kaydet', baslik: 'Taslağı kaydet', simge: 'check' as const, pasif: !degisti || bekliyor, sec: kaydetBas },
    ] : []),
    { anahtar: 'dene', baslik: 'Doldurmayı dene', simge: 'edit', pasif: ogeler.length === 0, sec: () => pencereYaz('dene') },
    { anahtar: 'pdf', baslik: 'PDF ön izleme', simge: 'eye', sec: () => pencereYaz('pdf') },
    ...(sonRev !== null && taban !== null ? [{ anahtar: 'turet', baslik: 'Bundan yeni form', simge: 'kopya' as const, sec: () => cikis.cik(() => ayril(`/formlar/yeni?bolum=${String(taban.bilgi.kategoriId)}&kaynak=sablon:${String(taban.id)}`)) }] : []),
    ...(taban?.durum === 'yayinda' ? [{ anahtar: 'arsiv', baslik: 'Arşive al', simge: 'box' as const, ton: 'tehlike' as const, sec: () => pencereYaz('arsiv') }] : []),
  ];
  // Hiç yayımlanmamış form, yayımlanınca alacağı sürümle görünür.
  const [ilkRev, ilkTarih] = asil === null ? [siradakiRevNo([]), bugun()] : [asil.asilRevNo, asil.asilRevTarihi];
  const baslik = (
    <FormBasligi ad={is.bilgi.ad.trim() === '' ? 'Form adı' : is.bilgi.ad} kod={kod} gizlilik={is.icerik.gizlilik} bolum={bolumKaydi?.ad ?? null}
      revNo={sonRev === null ? ilkRev : sonRev.revNo} revTarihi={sonRev === null ? ilkTarih : sonRev.revTarihi} />
  );
  const durum = SABLON_DURUMU[taban?.durum ?? 'taslak'];

  return (
    <div className="tc-frm-sayfa">
      <div className="tc-frm-kur-cubuk">
        <Dugme simge="back" onClick={() => cikis.cik(() => ayril('/formlar'))}>Formlar</Dugme>
        <span className="tc-frm-kur-no"><strong>{kod === '' ? 'Yeni form' : kod}</strong><Rozet ton={durum.ton}>{durum.ad}</Rozet>{sonRev !== null && <span>{`Rev ${sonRev.revNo}`}</span>}{degisti && <span className="tc-frm-soluk">Kaydedilmedi</span>}</span>
        {!telefon && <Dugme simge="rotate" disabled={!geriAlinir} onClick={geriAlBas}>Geri al</Dugme>}
        {!telefon && <span className="tc-frm-kur-genis"><Dugme simge="edit" disabled={ogeler.length === 0} onClick={() => pencereYaz('dene')}>Doldurmayı dene</Dugme></span>}
        {!telefon && <Dugme simge="check" disabled={!degisti || bekliyor} yukleniyor={kaydet.isPending} onClick={kaydetBas}>Taslağı kaydet</Dugme>}
        <Menu etiket="Form işlemleri" ogeler={islemler} />
        <Dugme tur="birincil" simge="upload" disabled={bekliyor} yukleniyor={yayinla.isPending} onClick={yayimBas}>Yayımla</Dugme>
        {/* Formun neresinde olunursa olunsun görünsün diye çubukla birlikte durur. */}
        <div className="tc-frm-kur-bant">
          {cakisma && (
            <Bant ton="hata" baslik="Kaydedilmedi" eylem={<span className="tc-frm-satir">
              <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal" href={`/formlar/tasarim/${String(taban?.id)}`} target="_blank" rel="noreferrer">Güncel hâlini yeni sekmede aç</a>
              <Dugme onClick={() => pencereYaz('guncel')}>Yazdıklarımı bırak, güncel hâlini al</Dugme>
            </span>}>
              Bu formu siz düzenlerken başkası kaydetti. Yazdıklarınız burada duruyor.
            </Bant>
          )}
          {hata !== null && pencere !== 'yayim' && <Bant ton="hata">{hata}</Bant>}
        </div>
      </div>
      {donen && !cakisma && (
        <Bant eylem={<Dugme onClick={() => { const t = tabanRef.current; isYaz(tabandan(t)); kaynakYaz(''); kalanYaz([]); donenYaz(false); }}>Bunları bırak</Dugme>}>
          Kaydetmeden çıktığınız çalışma geri geldi.
        </Bant>
      )}
      <Kart>
        <div className="tc-frm-kur-kimlik">
          <div className="tc-alan">
            <label className="tc-alan-etiket" htmlFor="form-adi">Form adı<span className="tc-alan-zorunlu" aria-hidden="true"> *</span></label>
            <input id="form-adi" ref={adKutu} className="tc-alan-kutu" required maxLength={120} value={is.bilgi.ad} placeholder="Tezgâh temizlik formu" autoComplete="off" enterKeyHint="next"
              onChange={(e) => bilgiYaz({ ...is.bilgi, ad: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); yazKutu.current?.focus(); } }} />
          </div>
          <Secim etiket="Bölüm" required value={is.bilgi.kategoriId === null ? '' : String(is.bilgi.kategoriId)} bosSecenek={is.bilgi.kategoriId === null ? 'Bölüm seçin' : undefined}
            onChange={(e) => { if (e.target.value !== '') bilgiYaz({ ...is.bilgi, kategoriId: Number(e.target.value) }); }}
            ipucu={bolumler.isSuccess && bolumler.data.kategoriler.length === 0 ? 'Bölüm yok; yönetici Sistem Ayarları > Belge ve numaralar > Form bölümleri ekranında ekler.' : undefined}
            secenekler={(bolumler.data?.kategoriler ?? []).map((k) => ({ deger: String(k.id), baslik: `${k.kod} · ${k.ad}` }))} />
          {taban === null && (
            <Secim etiket="Başlangıç" value={kaynak} onChange={(e) => { void kaynakSec(e.target.value); }} secenekler={[
              { deger: '', baslik: 'Boş form' },
              ...(temel.data?.sablonlar ?? []).map((t) => ({ deger: `temel:${t.anahtar}`, baslik: `Örnek: ${t.ad}` })),
              ...sablonlar.filter((s) => s.revNo !== null).map((s) => ({ deger: `sablon:${String(s.id)}`, baslik: `Kopya: ${s.kod} ${s.ad}` })),
            ]} />
          )}
        </div>
      </Kart>
      <section className={`tc-frm-kur-kagit tc-frm-kagit-${is.bilgi.yon}`} aria-label="Form">
        {baslik}
        <ol ref={liste} className="tc-frm-ogeler" aria-label="Alanlar">
          {ogeler.map((o, i) => {
            const acik = o.anahtar === secili;
            const sorun = sorunlar[i] ?? null;
            const kosul = kosulMetni(o, ogeler);
            const ad = o.baslik.trim() === '' ? 'Adsız alan' : o.baslik;
            const no = numaralar[i] ?? null;
            const sinif = [ogeSinifi(o, 'tc-frm-kur-oge'), acik && 'tc-frm-kur-acik', suruk?.anahtar === o.anahtar && 'tc-frm-kur-suruk', suruk !== null && suruk.hedef === i && suruk.anahtar !== o.anahtar && 'tc-frm-kur-hedef'].filter(Boolean).join(' ');
            return (
              <li key={o.anahtar} id={`oge-${o.anahtar}`} className={sinif} onClick={() => { if (!acik) seciliYaz(o.anahtar); }}>
                <div className="tc-frm-kur-bas">
                  <button type="button" className="tc-frm-kur-tut" aria-label={`${ad}: taşı (yukarı ve aşağı ok ya da sürükle)`} onPointerDown={(e) => surukle(e, o.anahtar)} onKeyDown={(e) => tutTusu(e, o.anahtar, i)} onClick={(e) => e.stopPropagation()}>
                    <Simge ad="sort" boyut="k" />
                  </button>
                  {no !== null && <span className="tc-frm-no" aria-hidden="true">{no}</span>}
                  {acik
                    ? <input className="tc-alan-kutu tc-frm-kur-ad" aria-label="Alan adı" value={o.baslik} maxLength={120} onChange={(e) => ogeYaz({ ...o, baslik: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); seciliYaz(null); } }} />
                    : (
                      <button type="button" className="tc-frm-kur-sec" aria-label={`${ad} (${turAdi(turu(o))})`} aria-expanded={false} onClick={(e) => { e.stopPropagation(); seciliYaz(o.anahtar); }}>
                        <strong className={yinelenen[i] === true ? 'tc-frm-soluk' : undefined}>{ad}</strong>{'zorunlu' in o && o.zorunlu && <span className="tc-frm-zorunlu" aria-hidden="true"> *</span>}
                      </button>
                    )}
                  {acik && <Dugme simge="check" onClick={(e) => { e.stopPropagation(); seciliYaz(null); }}>Tamam</Dugme>}
                  <span onClick={(e) => e.stopPropagation()}>
                    <Menu etiket={`${ad}: işlemler`} ogeler={[
                      { anahtar: 'yukari', baslik: 'Yukarı taşı', simge: 'up', pasif: i === 0, sec: () => tasi(o.anahtar, i - 1) },
                      { anahtar: 'asagi', baslik: 'Aşağı taşı', simge: 'down', pasif: i === ogeler.length - 1, sec: () => tasi(o.anahtar, i + 1) },
                      { anahtar: 'cogalt', baslik: 'Çoğalt', simge: 'kopya', pasif: ogeler.length >= 200, sec: () => ogelerYaz(ogeler.toSpliced(i + 1, 0, { ...o, anahtar: yeniAnahtar() })) },
                      { anahtar: 'sil', baslik: 'Sil', simge: 'trash', ton: 'tehlike', sec: () => { ogelerYaz(ogeler.filter((x) => x.anahtar !== o.anahtar)); if (acik) seciliYaz(null); bildir('bilgi', `${ad} silindi.`, { eylem: { etiket: 'Geri al', yap: () => isYaz((k) => (k.icerik.ogeler.some((x) => x.anahtar === o.anahtar) ? k : icerikDegis(k, { ...k.icerik, ogeler: k.icerik.ogeler.toSpliced(i, 0, o) }))) } }); } },
                    ]} />
                  </span>
                </div>
                {sorun !== null && <p className="tc-frm-hata">{sorun}</p>}
                {o.ipucu !== null && !acik && <p className="tc-frm-soluk">{o.ipucu}</p>}
                {kosul !== null && !acik && <p className="tc-frm-soluk">{`${kosul} görünür.`}</p>}
                {o.tur === 'alan' && o.hesap != null && !acik && <p className="tc-frm-soluk">{`Hesaplanır: ${hesapMetni(o.hesap, ogeler)}`}</p>}
                {acik && <OgeAyari key={turu(o)} oge={o} ustteki={ogeler.slice(0, i)} yaz={ogeYaz} />}
                {(!acik || o.tur === 'izgara' || o.tur === 'tablo') && <Govde oge={o} parca={parca} />}
              </li>
            );
          })}
        </ol>
        <form className="tc-frm-kur-yaz" onSubmit={(e) => { e.preventDefault(); ekle(is.yazi); }}>
          <label htmlFor="form-satir">{'Alan adını yazın, Enter\'a basın. Türü addan seçilir.'}</label>
          <div className="tc-frm-kur-yaz-satir">
            <textarea id="form-satir" ref={yazKutu} className="tc-alan-kutu" rows={Math.min(6, is.yazi.split('\n').length)} value={is.yazi} autoComplete="off" enterKeyHint="enter" placeholder="Vardiya: Gündüz, Gece" aria-describedby="form-satir-alt"
              onChange={(e) => { const yazi = e.target.value; isYaz((k) => ({ ...k, yazi })); if (kalan.length > 0) kalanYaz([]); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (is.yazi.trim() !== '') ekle(is.yazi); } }}
              onPaste={(e) => {
                const m = e.clipboardData.getData('text');
                if (is.yazi.trim() !== '' || !/[\n\t]/.test(m.trim())) return;
                e.preventDefault();
                ekle(m);
              }} />
            <Dugme type="submit" simge="plus" disabled={is.yazi.trim() === ''}>Ekle</Dugme>
          </div>
          <div id="form-satir-alt" ref={yazAlt} className="tc-frm-kur-yaz-alt">
            {kalan.length > 0
              ? <div role="alert" className="tc-frm-kur-kalan"><p className="tc-frm-hata">{`${String(kalan.length)} satır alınmadı; kutuda düzeltin.`}</p><ul>{kalan.slice(0, 10).map((k, i) => <li key={i}>{`${k.yazi.slice(0, 60)}${k.yazi.length > 60 ? '…' : ''}: ${k.neden}`}</li>)}</ul></div>
              : <p className="tc-frm-soluk" aria-live="polite">{tahmin === null ? 'Listeyi Excel ya da Word\'den yapıştırabilirsiniz: her satır bir alan, birkaç sütunluysa tek tablo olur.' : <>Eklenecek: <strong>{tahmin}</strong></>}</p>}
          </div>
          <div className="tc-frm-kur-hazir" role="group" aria-label="Hazır alanlar">{HAZIR.map((h) => <Dugme key={h} onClick={() => { const y = is.yazi; ekle(h); if (y !== '') isYaz((k) => ({ ...k, yazi: y })); }}>{h}</Dugme>)}</div>
        </form>
        <ImzaBlogu />
        <p className="tc-frm-soluk">Hazırlayan ve onaylayan her formda kendiliğinden gelir.</p>
      </section>
      <div ref={ayarKap} className="tc-frm-kur-alt">
        <AcilirBolum baslik="Form ayarları" simge="gear">
          <FormAyari bilgi={is.bilgi} bilgiYaz={bilgiYaz} icerik={is.icerik} icerikYaz={(icerik) => { isYaz((k) => icerikDegis(k, icerik)); hataYaz(null); }} taban={taban} kisiselBolum={kisiselBolum} yonetir={yonetir} siradaki={siradaki} />
        </AcilirBolum>
        {taban !== null && taban.revizyonlar.length > 0 && (
          <AcilirBolum baslik="Yayımlanan sürümler" simge="layers" sayi={taban.revizyonlar.length}>
            <ul className="tc-frm-revler" aria-label="Revizyonlar">
              {taban.revizyonlar.map((r) => (
                <li key={r.id}>
                  <span>{`Rev ${r.revNo} · ${tarihMetni(r.revTarihi)} · ${r.yayinlayan ?? '—'}`}{r.ozet !== null && <small>{r.ozet}</small>}</span>
                  <Dugme simge="eye" aria-label={`Rev ${r.revNo} aç`} onClick={() => acikRevYaz(r.id)}>Aç</Dugme>
                </li>
              ))}
            </ul>
          </AcilirBolum>
        )}
      </div>
      <p className="tc-gizli-etiket" role="status">{duyuru}</p>
      {pencere === 'pdf' && <PdfOnizleme kagit={kagit} kapat={() => pencereYaz(null)} />}
      {pencere === 'dene' && <Pencere acik kapat={() => pencereYaz(null)} yaziSorusu={false} tur="tam" baslik="Doldurmayı dene"><div className="tc-frm-rev-pencere"><p className="tc-frm-soluk">Buraya yazılanlar kaydedilmez.</p>{baslik}<DoldurmaDenemesi ogeler={ogeler} /></div></Pencere>}
      {pencere === 'yayim' && <YayimPenceresi taban={taban} icerik={is.icerik} bugun={bugun()} bekliyor={bekliyor} hata={hata} yayimla={(rev) => birKez(() => yayinla.mutateAsync({ g: is, rev }))} kapat={() => { if (!bekliyor) pencereYaz(null); }} />}
      {acikRev !== null && taban !== null && <RevizyonPenceresi veri={taban} revId={acikRev} taslak={is.icerik} bolum={bolumKaydi?.ad ?? null} kapat={() => acikRevYaz(null)} />}
      <OnayPenceresi acik={cikis.hedef !== null} baslik="Kaydedilmemiş değişiklikler var" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { birak.current = true; cikis.hedef?.(); }} vazgec={cikis.vazgec}>
        <p>Çıkarsanız kaydedilmemiş değişiklikler silinir.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={pencere === 'guncel'} baslik="Yazdıklarınız bırakılsın mı?" onayMetni="Güncel hâlini al" tehlikeli yukleniyor={guncelAl.isPending} onayla={() => guncelAl.mutate()} vazgec={() => pencereYaz(null)}>
        <p>Kaydedilmemiş değişiklikleriniz silinir, formun son kaydedilen hâli açılır.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={pencere === 'arsiv'} baslik="Form arşive alınsın mı" onayMetni="Arşive al" yukleniyor={arsivle.isPending} onayla={() => { pencereYaz(null); arsivle.mutate(); }} vazgec={() => pencereYaz(null)}>
        <p>Arşivdeki form artık doldurulmaz; yeniden açmak için yeni sürüm yayımlanır. Doldurulmuş formlar okunmaya devam eder.</p>
      </OnayPenceresi>
    </div>
  );
}

export function FormKurma({ id }: { id: number | null }) {
  const [adres] = useSearchParams();
  const liste = useTasarimListesi(id === null);
  const temel = useTemelSablonlar();
  const tasarim = useTasarim(id);
  if (tasarim.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(tasarim.error, 'Form alınamadı')} yenile={() => { void tasarim.refetch(); }} />;
  if (id !== null && tasarim.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form yükleniyor" />;
  if (id === null && temel.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Yeni form hazırlanıyor" />;
  return <Olusturucu key={id} veri={tasarim.data ?? null} bolum={Number(adres.get('bolum') ?? '') || null} ilkKaynak={adres.get('kaynak') ?? ''} sablonlar={liste.data?.sablonlar ?? []} />;
}
