import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, Menu, OnayPenceresi, Simge, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import {
  kolaEkle, katilanDalEkle, seritteKaydir, ortalamaGunSaati, adimSurukle, agacKur, agacUrunleri, acikRevizyon, malzemeMaliyetiSonucu, rotaSahibiOlur, rotaSorunlari,
  fasonMu, sirali, statuNo, type EksikAlani, yeniAdim, adimDali, type Adim, yururlukteki, type Operasyon, adimGuncelle, ciktiAdaylari, ciktiEngeli, ciktiYaz,
} from './kurallar.ts';
import { sayi, YOK } from '../bicim.ts';
import { secimiCevir, tercihOku, tercihYaz, type RotaEkrani, type Secim } from './ortak.tsx';
import { useRotaDuzeni, yeniKimlik } from './useRotaDuzeni.ts';
import { duzenlemeAcar, yeniRotaAcar } from '../yetki.ts';
import { AkisSemasi, SURUKLE_TURU, surukleCoz } from './AkisSemasi.tsx';
import { YatayHat } from './YatayHat.tsx';
import { AkisTablosu } from './AkisTablosu.tsx';
import { RotaTablosu, type TabloIstegi } from './RotaTablosu.tsx';
import { duzeltilecekler, satirAnahtari } from './rotaTablosu.ts';
import { SureSeridi, sureGirdisi } from './SureSeridi.tsx';
import { hatYerlesimi, zamanCizelgesi } from './yatayHat.ts';
import { AyrilmaSorusu, useAyrilmaUyarisi } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { TABLO_SUTUNLARI } from './tabloSutunlari.ts';
import { EmirTakimi } from './TabloTakimi.tsx';
import { TABLO_TAKIMLARI, type TabloTakimi } from './tabloSutunlari.ts';
import { AdimPaneli } from './AdimPaneli.tsx';
import { ekleYeriAdi, OperasyonKutusu, type EkleYeri } from './OperasyonKutusu.tsx';
import { DuzenlemePaneli, PanelSeridi } from './DuzenlemePaneli.tsx';
import { PanelTutamagi } from './PanelTutamagi.tsx';
import { RevizyonCubugu, revizyonAnaEylemiVar, type Duzenleme, type UstSatir } from './RevizyonCubugu.tsx';
import { UrunSecici, sonUruneYaz } from './UrunSecici.tsx';
import { useTalimatYok } from './AdimTalimati.tsx';
import { UrunListesi } from './UrunListesi.tsx';
import { RotaExcelPenceresi } from './ExcelGirisi.tsx';
import { useKalanBoy } from './kalanBoy.ts';
import { KaynakPenceresi, SablonSaklaPenceresi, SablonSecici, UrunDosyaPenceresi } from './SablonSecici.tsx';

// Akış tablosunun satırında yazılan eksik alanlar (hücrenin data-alan adı); ötekiler düzenleme panelindedir.
const TABLO_ALANI: Partial<Record<EksikAlani, string>> = { sure: 'proc', istasyon: 'istasyon', firma: 'firma', termin: 'termin' };
// Rota tablosunda sütunu olan eksikler; ötekiler ayrıntı alanında açılır.
const ROTA_TABLOSU_SUTUNU: Partial<Record<EksikAlani, string>> = { sure: 'isl', istasyon: 'yer', firma: 'yer', termin: 'gun', giren: 'giren', dal: 'dal' };

// Ürün ve rotalar: ürün listesi, akış şeması ya da akış tablosu, revizyon çubuğu ve düzenleme paneli. Açılışta yazma yoktur; rota
// değişikliği ilk düzenlemede taslağa yazılır.
export function UrunVeRotalar(o: EkranOzellikleri) {
  const { bildir } = useBildirim();
  const [sorgu] = useSearchParams();
  const yonlen = useNavigate();
  const [secim, setSecim] = useState<Secim | null>(() => (yeniRotaAcar(o.yetki) && sorgu.get('yeni') === '1' ? { tur: 'yeniRota' } : null));
  // 4878: ayrı düzenleme kipi yoktur. Alanlar yetkiliye açıktır; taslak ilk değişiklikte açılır (useRotaDuzeni), yalnız bakmak yazmaz.
  const [odak, setOdak] = useState<{ urunId: string; adimId: string } | null>(null);
  const duzen = useRotaDuzeni(o.veri, o.yetki, (urunId, adimId) => { setSecim({ tur: 'adim', urunId, adimId, seq: 0, miktar: 1 }); }, (urunId, yeni) => {
    setSecim((x) => (x && 'urunId' in x && x.urunId === urunId ? secimiCevir(x, yeni) : x));
    setOdak((x) => (x?.urunId === urunId ? { ...x, adimId: yeni(x.adimId) } : x));
  });
  const [araKartlar, setAraKartlar] = useState(() => tercihOku('ara-kartlar', '') === '1');
  const { h } = duzen;
  const urunler = useMemo(() => [...h.malzeme.values()]
    .filter((m) => rotaSahibiOlur(m, o.veri.durum.routes?.[m.id]?.steps.length ?? 0, (o.veri.durum.routeRevs ?? []).filter((r) => r.itemId === m.id).length))
    .sort((a, b) => a.code.localeCompare(b.code, 'tr')), [h, o.veri.durum]);
  // 3846 b: başka modülden gelen bağlantı ürünü `?urun=<malzeme no>` ile seçer (ör. 3D Atölyesi'nin Talimat Stüdyosu düğmesi).
  const [kok, setKok] = useState<string | null>(() => {
    const gelen = o.kimlik ?? sorgu.get('urun');
    return gelen !== null && h.malzeme.has(gelen) ? gelen : tercihOku('kok', '') || null;
  });
  const kokId = kok !== null && h.malzeme.has(kok) ? kok : urunler[0]?.id ?? null;
  const [revUrun, setRevUrun] = useState<string | null>(null);
  const [liste, setListe] = useState(false);
  const [excelAcik, setExcelAcik] = useState(false);
  // Dolu taslağa şablon ya da üründen adım ekleme (5088) ve gösterilen rotayı şablon olarak saklama (3273 a).
  const [alinacak, setAlinacak] = useState<string | null>(null);
  const [dosyaUrunu, setDosyaUrunu] = useState<string | null>(null);
  const [saklaAcik, setSaklaAcik] = useState(false);
  const [gorunumTercihi, setGorunum] = useState(() => tercihOku('gorunum', 'hat'));
  // 3248: açılış yatay hattır; eski dikey şema 'dikey' adıyla seçilince açılır (eski 'sema' tercihi hatta düşer). Patlamış rota (1476-F)
  // tablonun emir takımıdır ve emri açabilenindir; işlemi olmayanda kalmış tercih Giriş takımına düşer.
  const gorunum = gorunumTercihi === 'patlamis' ? 'rota-tablosu' : ['rota-tablosu', 'dikey', 'tablo'].includes(gorunumTercihi) ? gorunumTercihi : 'hat';
  const emirYetkisi = o.yetki.rotaEmreKopyala;
  const [takimTercihi, setTakim] = useState(() => (tercihOku('gorunum', 'hat') === 'patlamis' ? 'emir' : tercihOku('tablo-takim', 'giris')));
  const takim = TABLO_TAKIMLARI.find((x) => x.ad === takimTercihi && (x.ad !== 'emir' || emirYetkisi))?.ad ?? 'giris';
  const takimSec = (x: TabloTakimi, kalici: boolean) => { setTakim(x); if (kalici) { tercihYaz('tablo-takim', x); tercihYaz('gorunum', 'rota-tablosu'); setGorunum('rota-tablosu'); } };
  const hatli = gorunum === 'hat';
  const tabloda = gorunum === 'rota-tablosu';
  const [tabloIstegi, setTabloIstegi] = useState<TabloIstegi | null>(null);
  const seritHatti = useRef<HTMLDivElement>(null);
  const [kip, setKip] = useState(() => tercihOku('miktar-kipi', 'siparis'));
  const [siparis, setSiparis] = useState(() => { const n = Number(tercihOku('siparis', '1')); return Number.isFinite(n) && n > 0 ? n : 1; });
  // Şema ve tabloda operasyon paleti yalnız "+" ile açılır. Yatay hatta palet yoktur: aynı istek üstteki operasyon kutusunu odaklar.
  const [adimPaneli, setAdimPaneli] = useState(false);
  const [kutuOdak, setKutuOdak] = useState(false);
  const kutuOdaklandi = useCallback(() => { setKutuOdak(false); }, []);
  const [kapali, setKapali] = useState<ReadonlySet<string>>(new Set());
  const [tamEkran, setTamEkran] = useState(false);
  // Tam ekrandan Esc ile her yerden çıkılır (B-2482-R3); açık pencere Esc'i kendisi kullanırsa (defaultPrevented) dokunulmaz.
  useEffect(() => {
    if (!tamEkran) return undefined;
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setTamEkran(false); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); };
  }, [tamEkran]);
  // 2558 b/10: Düzenleme paneli yan çekmecedir, açılışta kapalıdır; tek tık seçer ama açmaz. Çift tık (odak), Enter, "Odakla", üst
  // çubuktaki düğme ve kapalı şerit açar. Girdi isteyen seçim (giren, yan ürün, adım ekleme, yeni rota) paneli kendisi açar; yoksa
  // dokunuşun karşılığı görünmezdi. Genişlik sürükleyerek değişir ve hatırlanır (B-2482-R5).
  const [panelAcik, setPanelAcik] = useState(false);
  const panelDar = !panelAcik;
  const [panelGenis, setPanelGenis] = useState<number | null>(() => { const n = Number(tercihOku('duzen-paneli-genis', '')); return n > 0 ? n : null; });
  const govdeRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const g = govdeRef.current;
    if (!g) return;
    if (panelGenis === null) g.style.removeProperty('--tc-rr1-panel'); else g.style.setProperty('--tc-rr1-panel', `${String(panelGenis)}px`);
  });
  // Gövde sayfanın kalan boyunu alır; tam ekranda kaydıran kap değişir, ürün listesi ve patlamış rota gövdesizdir.
  // Yatay hatta gövde boy almaz: sayfa kayar, hat yalnız yana kayar, alttaki düzenleme alanı kendi boyundadır (3248).
  useKalanBoy(govdeRef, !liste && gorunum === 'dikey', `${gorunum}|${String(tamEkran)}|${kok ?? ''}`);
  // Kap 1200 px'ten darsa iki çekmece birlikte açılınca şema ya da tablo okunmaz: biri açılınca öteki kapanır. 1000'de menü açık
  // 1280 ekranda palet, şema ve panel birlikte kalıyor, ortadaki adım kartı taşıyordu (3095).
  const katmanli = () => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches;
  const darKap = () => (govdeRef.current?.clientWidth ?? 1280) < 1200;
  const seciliyeDon = () => {
    window.requestAnimationFrame(() => { govdeRef.current?.querySelector<HTMLElement>('.tc-rr1-secili')?.focus(); });
  };
  const panelAcYaz = (v: boolean) => {
    setPanelAcik(v);
    // Emir takımında düzenleme alanı çizilmez; onu açan her yol yazılabilen takıma geçer.
    if (v && emirde) takimSec('giris', false);
    // Yatay hatta düzenleme alanı alttadır, "+" listesi onunla yarışmaz; şema ve tabloda iki çekmece dar kapta birlikte açılmaz.
    if (v && !hatli && darKap()) setAdimPaneli(false);
    if (!v) { setOdak(null); seciliyeDon(); }
  };
  const paletYaz = (v: boolean) => {
    setAdimPaneli(v);
    if (v && darKap()) setPanelAcik(false);
    if (!v) seciliyeDon();
  };
  const ACAN: ReadonlySet<Secim['tur']> = new Set(['girenEkle', 'yanEkle', 'adimEkle', 'yeniRota']);
  const secimYaz = (x: Secim | null) => {
    setSecim(x);
    if (x && ACAN.has(x.tur)) panelAcYaz(true);
    if (odak && !(x?.tur === 'adim' && x.adimId === odak.adimId)) setOdak(null);
  };
  const panelGenisYaz = (px: number | null, bitti: boolean) => { setPanelGenis(px); if (bitti) tercihYaz('duzen-paneli-genis', px === null ? '' : String(px)); };
  const [alanIstegi, setAlanIstegi] = useState<RotaEkrani['alanIstegi']>(null);
  const alanaGidildi = useCallback(() => { setAlanIstegi(null); }, []);
  const [copUstunde, setCopUstunde] = useState(false);
  const [surukleniyor, setSurukleniyor] = useState(false);

  const miktar = kip === 'baz' ? 1 : siparis;
  const gunSaati = useMemo(() => {
    const dk = new Map((o.veri.durum.cal?.shifts ?? []).map((v) => [v.id, v.netDakika]));
    const hafta = o.veri.ek.takvim?.hafta;
    return (wcId: string | null) => ortalamaGunSaati(wcId === null ? undefined : hafta?.[wcId], (id) => dk.get(id) ?? 0);
  }, [o.veri.durum.cal, o.veri.ek.takvim]);
  // 4352: Malzeme Ekle'den yeni YM ile dönüş (`?urun&adim&ciktiKod`): kart aktifse adımın çıktısı olur ve adım açılır; onaydaysa
  // (katalog onay akışı) rotada yoktur, bağlanmaz, uyarı verilir. Açık taslak varsa dönüş onun üstüne yazar.
  const donusUygulandi = useRef(false);
  useEffect(() => {
    if (donusUygulandi.current) return;
    const urun = sorgu.get('urun'); const adimId = sorgu.get('adim'); const kod = sorgu.get('ciktiKod');
    if (urun === null || adimId === null || kod === null) return;
    donusUygulandi.current = true;
    // Yönlendirici değil tarayıcı geçmişi: sayfa sorgu değişince yeniden kurulur ve henüz kaydedilmemiş taslak düşerdi.
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?urun=${encodeURIComponent(urun)}`);
    const kart = [...h.malzeme.values()].find((m) => m.code === kod);
    if (!kart) { bildir('uyari', `${kod} kaydedildi ve onaya gönderildi. Onaylanınca bu adımın çıktısı olarak listeden seç.`); return; }
    if (kart.aktif === false) { bildir('uyari', `${kod} kullanım dışı; çıktı olamaz.`); return; }
    // Revizyon seçimi açılışta boştur; gösterilen ve yazılan revizyon kendiliğinden açık taslaktır (useRotaDuzeni gorulen).
    const a = duzen.adimlar(urun).find((x) => x.id === adimId);
    if (!a || !duzen.duzenlenebilir(urun)) { bildir('uyari', `${kod} kaydedildi; rota şu an düzenlenemiyor. Çıktıyı adımın Malzeme bölümünden seç.`); return; }
    // Elle yazılmış adresle de seçim listesinin kuralı geçerli: aday olmayan (hammadde, rotanın ürünü, giren, başka adımın çıktısı) ya da
    // kendi rotası olan kart bağlanmaz.
    const engel = ciktiEngeli(kart, (id) => (duzen.durum.routeRevs ?? []).some((x) => x.itemId === id));
    if (engel !== null) { bildir('uyari', engel); return; }
    if (!ciktiAdaylari([kart], '', urun, duzen.adimlar(urun), adimId).length) { bildir('uyari', `${kod} bu adımın çıktısı olamaz.`); return; }
    duzen.degistir(urun, (l) => adimGuncelle(l, adimId, (x) => ciktiYaz(x, kart.id)), `${kod} çıktı seçildi`);
    bildir('tamam', `${kod} kaydedildi ve OP ${String(statuNo(a))} çıktısı oldu.`);
    setSecim({ tur: 'adim', urunId: urun, adimId, seq: a.seq, miktar: 1 });
    setPanelAcik(true);
  }, [sorgu, h, duzen, bildir]);
  const kokDegis = (id: string) => { setKok(id); tercihYaz('kok', id); if (kokId) sonUruneYaz(kokId); sonUruneYaz(id); setRevUrun(null); setListe(false); setKapali(new Set()); setOdak(null); };
  // Tabloda yazılmayan hücreler ekrandaki üründedir; başka ürüne geçince kaybolacakları için önce sorulur.
  const [gecilecek, setGecilecek] = useState<string | null>(null);
  const kokSec = (id: string) => { if (id !== kokId && yazilmayanVar) setGecilecek(id); else kokDegis(id); };
  const r: RotaEkrani = {
    duzen, yetki: o.yetki, secim, sec: secimYaz, git: o.git, kokSec, kapali, gunSaati, odak, araKartlar,
    odakla: (x) => {
      if (x === null) { panelAcYaz(false); return; }
      const a = duzen.adimlar(x.urunId).find((y) => y.id === x.adimId);
      if (!a) return;
      setSecim({ tur: 'adim', urunId: x.urunId, adimId: x.adimId, seq: a.seq, miktar });
      setOdak(x);
      // 1023 px altında panel şemanın üstüne binen çekmecedir; odakta açılırsa odaklanan adımı örter. Orada panel üst çubuktaki düğmeyle açılır.
      // Tabloda ise satırda olmayan alanlar yalnız paneldedir; çekmece kapanınca imleç satıra döner.
      if (katmanli() && gorunum !== 'tablo') return;
      setPanelAcik(true);
      if (darKap()) setAdimPaneli(false);
    },
    kapaliDegistir: (nid) => { const y = new Set(kapali); if (y.has(nid)) y.delete(nid); else y.add(nid); setKapali(y); },
    // Açık kalma tercihi yalnız üst çubuktaki düğmeyle yazılır (1111 b); "Araya adım" paleti yalnız bu oturumda açar.
    paletAc: () => { if (hatli) { setKutuOdak(true); return; } setAdimPaneli(true); if (darKap()) setPanelAcik(false); },
    urundenAc: setAlinacak, exceldenAc: setDosyaUrunu,
    eksigeGit: (urunId, adimId, alan) => { eksigeGit(urunId, adimId, alan); },
    alanIstegi, alanaGidildi,
    surukleniyor,
    hatli,
    // Sürükleme başlarken şema değişirse tarayıcı sürüklemeyi bırakabilir; şeritler bir sonraki turda açılır.
    surukleBasla: () => { window.setTimeout(() => { setSurukleniyor(true); }, 0); },
    surukleBitti: () => { setSurukleniyor(false); },
  };
  const malzeme = (id: string) => h.malzeme.get(id);
  const agac = kokId ? agacUrunleri(kokId, duzen.adimlar, malzeme, (id) => duzen.adimlar(id).length > 0 || acikRevizyon(duzen.revler(id)) !== null) : [];
  const revId = revUrun !== null && agac.includes(revUrun) ? revUrun : kokId;
  const dugum = kokId ? agacKur(kokId, miktar, duzen.adimlar, malzeme) : null;
  // Emir yalnız yürürlükteki revizyondan açılır; patlamış rota da ondan kurulur.
  const yururlukteRevizyon = ((y) => (y === null ? null : Number(y.id)))(kokId ? yururlukteki(duzen.revler(kokId)) : null);
  // Özet çubuğu motorsuzdur: birim malzeme maliyeti (prototipte matCost) ve şemadaki rotaların eksikleri. Bitiş ve darboğaz plan işidir.
  const birim = (id: string): number | null => {
    const g = duzen.durum.maliyet?.malzeme[id];
    const n = g ? Number(g.birimMaliyet) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const maliyetSonucu = kokId && duzen.durum.maliyet ? malzemeMaliyetiSonucu(kokId, duzen.adimlar, malzeme, birim) : null;
  const birimMaliyet = maliyetSonucu?.deger ?? null;
  // 2558 b/7: şemadaki bütün rotaların eksikleri; seçilince adım seçilir ve imleç eksik alana gider.
  const talimatYok = useTalimatYok(agac.map((id) => ({ urunId: id, revizyonId: duzen.gorulen(id)?.id ?? null })));
  const sorunlar = agac.flatMap((id) => {
    const kod = h.malzeme.get(id)?.code ?? id;
    return rotaSorunlari(duzen.adimlar(id), duzen.malzemeVar, duzen.opAdi, (a) => talimatYok(id, a, fasonMu(a))).map((x) => ({ ...x, urunId: id, kod }));
  });
  const yazilmayanlar = agac.flatMap((id) => (duzen.bekleyenSayisi(id) === 0 ? [] : duzeltilecekler(id, { hal: { adimlar: duzen.adimlar(id), bekleyen: duzen.bekleyen(id) }, satirKimligi: (a) => duzen.satirKimligi(id, a) })));
  // Tablonun altına açılan ayrıntı görünür yere kayar; yoksa düğme işe yaramamış görünür.
  useEffect(() => {
    const p = tabloda && panelAcik ? document.getElementById('tc-rr1-duzen') : null;
    // Yanda açılan panel zaten görünür; onun için kaydırmak tablonun boyunu boşa düşürür.
    if (p && p.getBoundingClientRect().top > window.innerHeight * 0.75) p.scrollIntoView?.({ block: 'nearest' });
  }, [tabloda, panelAcik]);
  const emirde = tabloda && takim === 'emir' && yururlukteRevizyon !== null;
  const yazilmayanVar = agac.some((id) => duzen.yazilmayanNedeni(id) !== null);
  useAyrilmaUyarisi('Rota tablosunda yazılmayan hücreler', yazilmayanVar);
  // Emir takımı yazılmaz: gidilecek hücre Giriş takımındadır.
  const istekYaz = (x: TabloIstegi) => { if (emirde) takimSec('giris', false); setTabloIstegi(x); };
  const tabloHucresineGit = (x: TabloIstegi) => { tercih('gorunum', 'rota-tablosu', setGorunum); istekYaz(x); };
  const eksigeGit = (urunId: string, adimId: string, alan: EksikAlani) => {
    const a = duzen.adimlar(urunId).find((x) => x.id === adimId);
    if (!a) return;
    setKapali(new Set());
    secimYaz({ tur: 'adim', urunId, adimId, seq: a.seq, miktar });
    const sutun = ROTA_TABLOSU_SUTUNU[alan];
    if (tabloda && sutun !== undefined) { istekYaz({ satir: satirAnahtari(urunId, duzen.satirKimligi(urunId, adimId)), sutun }); return; }
    // Tabloda alan satırın içindedir: panel açılmaz, imleç hücreye gider. Kapalı alanda (yetki yok) adımın kendisine.
    if (gorunum === 'tablo' && TABLO_ALANI[alan]) {
      window.requestAnimationFrame(() => {
        const satir = govdeRef.current?.querySelector(`[data-adim="${adimId}"]`);
        const hucre = satir?.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-alan="${TABLO_ALANI[alan] ?? ''}"]`);
        const hedef = hucre && !hucre.disabled ? hucre : satir?.querySelector<HTMLElement>('.tc-rr1-at-ad');
        hedef?.focus();
        hedef?.scrollIntoView?.({ block: 'center' });
      });
      return;
    }
    if (gorunum === 'dikey' || gorunum === 'tablo' || tabloda) panelAcYaz(true);
    setAlanIstegi({ adimId, alan });
  };
  const taslakAcik = kokId !== null && agac.some((x) => acikRevizyon(duzen.revler(x)) !== null || duzen.taslakVar(x));
  const tercihYazVeAyarla = (k: string, v: boolean, yaz: (v: boolean) => void) => { yaz(v); tercihYaz(k, v ? '1' : ''); };
  const digerIslemler: MenuOgesi[] = [
    { anahtar: 'liste', baslik: liste ? 'Şemaya dön' : 'Rota listesi', simge: 'list', sec: () => { setListe(!liste); } },
    ...(yeniRotaAcar(o.yetki) ? [{ anahtar: 'yeni', baslik: 'Yeni ürün rotası', simge: 'plus' as const, sec: () => { setListe(false); secimYaz({ tur: 'yeniRota' }); } }] : []),
    ...(duzenlemeAcar(o.yetki, taslakAcik) ? [{ anahtar: 'excel', baslik: 'Birçok ürünü Excel ile güncelle', simge: 'file' as const, sec: () => { setExcelAcik(true); } }] : []),
    // 4521: yatay hattaki rota başlığı satırı kalktı; ürün kartı ve rota özeti buradan açılır.
    ...(!liste && hatli && dugum ? [{ anahtar: 'urun', baslik: 'Ürün kartı ve rota özeti', simge: 'box' as const,
      sec: () => { secimYaz({ tur: 'urun', urunId: dugum.id, nid: dugum.nid, miktar: dugum.miktar }); } }] : []),
    ...(!liste && kokId ? [
      { anahtar: 'ara', baslik: araKartlar ? 'Ara kartları gizle' : 'Ara kartları göster', simge: 'box' as const,
        sec: () => { tercihYazVeAyarla('ara-kartlar', !araKartlar, setAraKartlar); } },
      { anahtar: 'tam', baslik: tamEkran ? 'Tam ekrandan çık' : 'Tam ekranda aç (F)', simge: (tamEkran ? 'x' : 'expand') as 'x' | 'expand', sec: () => { setTamEkran(!tamEkran); } },
    ] : []),
  ];

  const tercih = (k: string, v: string, yaz: (v: string) => void) => { yaz(v); tercihYaz(k, v); };

  // Ekleme yeri: "Adım ekle" seçiminde onun yeri (null: başa); seçili adımın ardı; yoksa gösterilen rotanın sonu (hatta ana hattın sonu).
  const ekleYeri = (): EkleYeri | null => {
    const hedef = secim && 'urunId' in secim && duzen.duzenlenebilir(secim.urunId) ? secim.urunId : hatli ? kokId : revId;
    if (!hedef) return null;
    if (secim?.tur === 'adimEkle' && secim.urunId === hedef) return { urunId: hedef, sonraId: secim.sonraId, ...(secim.dal ? { dal: secim.dal } : {}), ...(secim.katilir ? { katilir: secim.katilir } : {}) };
    if (secim && 'adimId' in secim && (hatli || secim.tur === 'adim') && secim.urunId === hedef) return { urunId: hedef, sonraId: secim.adimId };
    const l = sirali(duzen.adimlar(hedef));
    return { urunId: hedef, sonraId: (hatli ? l.filter((x) => adimDali(x) === null).at(-1) : undefined)?.id ?? l.at(-1)?.id ?? null };
  };
  const ekleyebilir = revId !== null && duzen.duzenlenebilir(revId);
  const yer = adimPaneli || hatli ? ekleYeri() : null;
  const yerMetni = yer ? `${h.malzeme.get(yer.urunId)?.code ?? ''}: ${ekleYeriAdi(sirali(duzen.adimlar(yer.urunId)), yer)}` : null;
  const adimiEkle = (yeni: Adim, op: Operasyon): boolean => {
    const y = ekleYeri();
    if (!y) return false;
    const l = sirali(duzen.adimlar(y.urunId));
    const l2 = y.katilir && y.dal ? katilanDalEkle(l, y.katilir, yeni, y.dal) : kolaEkle(l, y.sonraId, yeni, y.dal);
    if (!duzen.degistir(y.urunId, () => l2, `${op.abbr ?? op.code} adımı eklendi`)) return false;
    setSecim({ tur: 'adim', urunId: y.urunId, adimId: yeni.id, seq: l2.find((x) => x.id === yeni.id)?.seq ?? 0, miktar });
    return true;
  };
  const panelEkle = (op: Operasyon) => { adimiEkle(yeniAdim(op, yeniKimlik()), op); };

  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    // Esc önce odaktan çıkar (şema kendisi), sonra açık çekmeceyi kapatır; tam ekran ancak ondan sonra kapanır.
    if (e.key === 'Escape' && !e.defaultPrevented && (odak || panelAcik || adimPaneli) && !(e.target as HTMLElement).closest('[role="dialog"]')) {
      e.preventDefault();
      if (odak || panelAcik) panelAcYaz(false); else paletYaz(false);
      return;
    }
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const k = e.key.toLocaleLowerCase('tr-TR');
    const hedef = secim && 'urunId' in secim ? secim.urunId : revId;
    // B-2482-2: F tam ekranı her görünümde açar ve kapatır (şema, tablo, patlamış rota); yalnız şema odaktayken değil.
    if (k === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && (tamEkran || (!liste && kokId))) {
      e.preventDefault();
      setTamEkran(!tamEkran);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && hedef && (k === 'z' || k === 'y')) {
      e.preventDefault();
      duzen.geriAl(hedef, k === 'z' && !e.shiftKey ? 'geri' : 'ileri');
      return;
    }
    // 4523: Delete seçili adımı siler; geri alma bildirimde ve Ctrl+Z'dedir (soru sorulmaz).
    if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && secim?.tur === 'adim') {
      e.preventDefault();
      const a = duzen.adimlar(secim.urunId).find((x) => x.id === secim.adimId);
      if (!a || !duzen.adimiSil(secim.urunId, a)) return;
      const urunId = secim.urunId;
      secimYaz(null);
      bildir('bilgi', `OP ${String(statuNo(a))} ${duzen.opAdi(a.opId) ?? ''} silindi.`, { eylem: { etiket: 'Geri al', yap: () => { duzen.geriAl(urunId, 'geri'); } } });
      return;
    }
    // Yatay hatta sağ ve sol ok da gezer; Alt+Shift ile taşıma hatta yalnız kendi şeridindedir (3248-2).
    const geri = e.key === 'ArrowUp' || (hatli && e.key === 'ArrowLeft');
    const ileri = e.key === 'ArrowDown' || (hatli && e.key === 'ArrowRight');
    if (!e.altKey || secim?.tur !== 'adim' || (!geri && !ileri)) return;
    e.preventDefault();
    const l = sirali(duzen.adimlar(secim.urunId));
    const i = l.findIndex((x) => x.id === secim.adimId);
    const komsu = l[i + (geri ? -1 : 1)];
    if (!komsu) return;
    if (e.shiftKey && hatli) duzen.tasi(secim.urunId, (x) => seritteKaydir(x, secim.adimId, geri ? -1 : 1), 'Adım taşındı');
    else if (e.shiftKey) duzen.tasi(secim.urunId, (x) => adimSurukle(x, secim.adimId, komsu.id), 'Adım taşındı');
    else setSecim({ ...secim, adimId: komsu.id, seq: komsu.seq });
  };

  const copeBirak = (v: string) => {
    const s = surukleCoz(duzen, v);
    if (s?.tur !== 'adim') return;
    const a = duzen.adimlar(s.urunId).find((x) => x.id === s.adimId);
    if (!a || !duzen.adimiSil(s.urunId, a)) return;
    if (secim?.tur === 'adim' && secim.adimId === s.adimId) secimYaz(null);
    bildir('bilgi', `OP ${String(statuNo(a))} ${duzen.opAdi(a.opId) ?? ''} silindi.`, { eylem: { etiket: 'Geri al', yap: () => { duzen.geriAl(s.urunId, 'geri'); } } });
  };
  // 2558 b/2: çöp alanı yalnız sürüklerken, şemanın üstüne bindirme olarak çıkar; yer açmaz, bırakma hedefi kaymaz.
  const cop = kokId && duzen.duzenlenebilir(kokId) && surukleniyor ? (
    <div className={`tc-rr1-copkutu${copUstunde ? ' tc-rr1-cop-ustunde' : ''}`} role="region" aria-label="Adımı silmek için buraya sürükle"
      onDragOver={(e) => { e.preventDefault(); setCopUstunde(true); }} onDragLeave={() => { setCopUstunde(false); }}
      onDrop={(e) => { e.preventDefault(); setCopUstunde(false); copeBirak(e.dataTransfer.getData(SURUKLE_TURU)); }}>
      <Simge ad="trash" boyut="k" /> Silmek için adımı buraya sürükle
    </div>
  ) : null;

  // 3095: Panel, gösterilen rotanın revizyon satırındadır (revizyonun hemen yanında, Geri al ve Yinele ile); üst çubuğun sağında
  // kaldığında kaydırınca görünmüyordu.
  const panelDugmesi = (
    <Dugme className="tc-rr1-kd" tur="ikincil" simge={panelDar ? 'chev-left' : 'chev-right'} aria-expanded={panelAcik} aria-controls="tc-rr1-duzen"
      aria-label="Düzenleme paneli"
      title={panelDar ? 'Düzenleme panelini aç' : 'Düzenleme panelini kapat; çalışma alanı genişler'} onClick={() => { panelAcYaz(!panelAcik); }}><span className="tc-rr1-dar-gizli">Panel</span></Dugme>
  );
  // Revizyon çubuğu yalnız seçili rota varken çizilir; yoksa (ilk rota) Panel üst çubukta kalır.
  const revSatiri = !liste && kokId !== null && revId !== null;
  // 3295 a: şablon işleri revizyon çubuğundadır; palet düğmesi yoktur, adım "+" ile eklenir.
  const sablonVar = revId !== null && duzen.adimlar(revId).length > 0;
  const duzenleme: Duzenleme | null = revSatiri && !emirde ? {
    kaynakEkle: duzenlemeAcar(o.yetki, taslakAcik) && sablonVar ? () => { setAlinacak(revId); } : null,
    exceldenEkle: revId !== null && duzen.duzenlenebilir(revId) && sablonVar ? () => { setDosyaUrunu(revId); } : null,
    sablonSakla: o.yetki.sablonYaz && sablonVar ? () => { setSaklaAcik(true); } : null,
    panelDugmesi: hatli || tabloda ? null : panelDugmesi,
  } : null;

  // 4878: revizyon satırı varken üst alan onun içinde iki satırdır (ürün, revizyon ve eylemler; altında görünüm, miktar ve özet); yoksa
  // (rota listesi, ilk rota) yalnız üst satır çizilir.
  const revCubuguVar = revSatiri && h.malzeme.get(revId)?.type !== 'ham';
  const urunSecici = urunler.length > 0 && (
    // 4358: ürün seçimi yazarak aranır (kod ya da ad); uzun listede kaydırarak bulma kalkar. Bütün rotalar tabloda: Rota listesi.
    <>
      <UrunSecici urunler={urunler} duzen={duzen} deger={kokId} sec={(id) => { kokSec(id); secimYaz(null); }} />
      <Dugme className="tc-rr1-kd" tur="ikincil" simge="list" onClick={() => { setListe(true); }} aria-label="Rota listesi"
        title="Bütün ürünler ve rota durumları: arama, süzgeç, tablo" />
    </>
  );
  const gorunumler: { ad: string; baslik: string; simge: 'route' | 'layers' | 'grid' | 'list'; ipucu: string }[] = [
    { ad: 'hat', baslik: 'Yatay hat', simge: 'route', ipucu: 'Rota soldan sağa; dallar kendi şeridinde, üstte süre şeridi' },
    { ad: 'rota-tablosu', baslik: 'Tablo', simge: 'grid', ipucu: 'Bütün parçaların adımları Excel gibi: kopyala, yapıştır, doldur, sil' },
    { ad: 'dikey', baslik: 'Akış şeması', simge: 'layers', ipucu: 'Dikey akış şeması: yakınlaştırma ve sürükleyerek taşıma' },
    { ad: 'tablo', baslik: 'Akış tablosu', simge: 'list', ipucu: 'Adımlar tablo olarak' },
  ];
  const gorunumSecimi = (
    <span className="tc-rr1-seg tc-rr1-gorunum-seg" role="group" aria-label="Görünüm">
      {gorunumler.map((g) => (
        <button key={g.ad} type="button" aria-pressed={gorunum === g.ad} aria-label={g.baslik} title={`${g.baslik}: ${g.ipucu}`}
          onClick={() => { tercih('gorunum', g.ad, setGorunum); }}>
          <Simge ad={g.simge} boyut="k" /><span className="tc-rr1-gorunum-ad">{g.baslik}</span>
        </button>
      ))}
    </span>
  );
  // 4353: miktar seçimi ile sipariş miktarı birlikte satır değiştirir; sayı kutusu tek başına alt satıra düşmez.
  const miktarSecimi = (
    <span className="tc-rr1-miktargrup">
      <span className="tc-rr1-seg" role="group" aria-label="Gösterilen miktar">
        <button type="button" aria-pressed={kip === 'baz'} aria-label="Baz miktar" title="Baz miktar: ürünün 1 birimi" onClick={() => { tercih('miktar-kipi', 'baz', setKip); }}>Baz<span className="tc-rr1-genis-ad"> miktar</span></button>
        <button type="button" aria-pressed={kip !== 'baz'} onClick={() => { tercih('miktar-kipi', 'siparis', setKip); }}>Sipariş</button>
      </span>
      {kip !== 'baz' && (
        <input className="tc-rr1-sayi" inputMode="decimal" aria-label="Sipariş miktarı" value={String(siparis)}
          onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); if (Number.isFinite(n) && n > 0) { setSiparis(n); tercihYaz('siparis', String(n)); } }} />
      )}
    </span>
  );
  // Adet hatta süre şeridindedir; 1, ürünün baz miktarıdır.
  const adetYaz = (n: number) => { setSiparis(n); tercihYaz('siparis', String(n)); tercih('miktar-kipi', n === 1 ? 'baz' : 'siparis', setKip); };
  // Düzenlenemeyen rotada kutunun yerinde nedeni yazar; onaydaki revizyonun durumu alttaki satırda zaten yazılıdır.
  const operasyonKutusu = !yer || dugum?.dongu ? null : duzen.duzenlenebilir(yer.urunId)
    ? <OperasyonKutusu r={r} yer={yer} baskaParca={yer.urunId === kokId ? null : h.malzeme.get(yer.urunId)?.code ?? null} odakIste={kutuOdak} odaklandi={kutuOdaklandi} ekle={adimiEkle} />
    : <span className="tc-rr1-ipucu tc-rr1-kilit" title={duzen.kilitNedeni(yer.urunId) ?? undefined}><Simge ad="lock" boyut="k" /> {duzen.gorulen(yer.urunId)?.status === 'onay' ? 'Onay sürerken değişmez' : duzen.kilitNedeni(yer.urunId)}</span>;
  const araclar = hatli ? operasyonKutusu : tabloda ? null : miktarSecimi;
  const sorunOzeti = sorunlar.length + yazilmayanlar.length > 0 ? (
    <span className="tc-rr1-sorunlar">
      <Menu etiket={`Eksikler: ${String(sorunlar.length + yazilmayanlar.length)}`} simge="alert" metin={<>Eksikler <b>{sorunlar.length + yazilmayanlar.length}</b></>}
        ipucu="Eksik alana gitmek için seç" ogeler={[...yazilmayanlar.map((x): MenuOgesi => ({
          anahtar: `y|${x.satir}|${x.sutun}`, simge: 'x', sec: () => { tabloHucresineGit({ satir: x.satir, sutun: x.sutun }); },
          baslik: `${agac.length > 1 ? `${h.malzeme.get(x.urunId)?.code ?? ''} · ` : ''}${x.baslik}, ${TABLO_SUTUNLARI.find((y) => y.anahtar === x.sutun)?.baslik ?? ''}: ${x.metin === '' ? '' : `"${x.metin}" yazılmadı, `}${x.neden}`,
        })), ...sorunlar.map((x, i): MenuOgesi => ({
          anahtar: `${x.urunId}|${x.adimId}|${String(i)}`, baslik: agac.length > 1 ? `${x.kod} · ${x.metin}` : x.metin, simge: x.alan === 'talimat' ? 'file' : 'alert',
          sec: () => { eksigeGit(x.urunId, x.adimId, x.alan); },
        }))]} />
    </span>
  ) : <span className="tc-rr1-sorunyok" title="Şemadaki rotalarda eksik yok"><Simge ad="check" boyut="k" />Eksik yok</span>;
  // 2558 b/7: özet maliyet ve eksiklerdir; 1440 altında maliyetin adı ipucunda kalır, değer ve simge görünür.
  const rotaOzeti = (
    <span className="tc-rr1-ozetgrup" role="group" aria-label="Rota özeti">
      {o.yetki.maliyetOku && (
        <span className="tc-rr1-ozet" title={birimMaliyet === null ? maliyetSonucu?.neden ?? 'Maliyet okuma yetkiniz yok ya da maliyet okunamadı.' : 'Birim malzeme maliyeti: girenlerin birim maliyet toplamı; işçilik ve makine hariç'}>
          <Simge ad="lira" boyut="k" /><span className="tc-rr1-genis-ad">Birim malzeme maliyeti </span><b>{birimMaliyet === null ? YOK : `${sayi(Math.round(birimMaliyet * 100) / 100)} ₺`}</b>
        </span>
      )}
      {sorunOzeti}
    </span>
  );
  const emirDugmesi = kokId && (o.yetki.emirRotasizAc || o.yetki.rotaEmreKopyala) && (
    // Revizyon satırında birincil eylem varken bu düğme ikincildir (2155-9 a, tek birincil).
    <Dugme className="tc-rr1-kd" simge="clipboard-check" aria-label="Üretim emri oluştur" title="Bu üründen üretim emri oluştur"
      tur={revId !== null && revizyonAnaEylemiVar(r, revId) ? 'ikincil' : 'birincil'}
      onClick={() => { void yonlen(`/uretim-emirleri?yeni=1&urun=${encodeURIComponent(kokId)}`); }}>Üretim emri</Dugme>
  );
  // 4523: revizyonun ana eylemi (Onaya gönder, Onayla, Yürürlüğe al) varken üretim emri "⋯" menüsüne iner.
  const anaEylemVar = revId !== null && revizyonAnaEylemiVar(r, revId);
  const emirMenude = Boolean(emirDugmesi) && anaEylemVar && kokId !== null;
  const ust: UstSatir = {
    bas: urunSecici, alt: <>{gorunumSecimi}{araclar}<span className="tc-rr1-grow" />{rotaOzeti}</>,
    son: <>{!emirMenude && emirDugmesi}</>,
    ekMenu: emirMenude && kokId ? [...digerIslemler, {
      anahtar: 'emir', baslik: 'Üretim emri oluştur', simge: 'clipboard-check', sec: () => { void yonlen(`/uretim-emirleri?yeni=1&urun=${encodeURIComponent(kokId)}`); },
    }] : digerIslemler,
  };

  // Eklenecek yer kutunun yanında yazar: adım eklerken ve seçim yokken hattın panel alanı boş yer tutmaz.
  const hatPaneli = secim !== null && secim.tur !== 'adimEkle';
  const seritAdimlari = tabloda && dugum && !dugum.dongu ? sirali(duzen.adimlar(dugum.id)) : [];

  const pencereler = (
    <>
      {excelAcik && <RotaExcelPenceresi durum={o.veri.durum} kapat={() => { setExcelAcik(false); }} />}
      {alinacak !== null && (
        <KaynakPenceresi r={r} urunId={alinacak} kapat={() => { setAlinacak(null); }}
          seciliId={secim?.tur === 'adim' && secim.urunId === alinacak ? secim.adimId : null} />
      )}
      {dosyaUrunu !== null && (
        <UrunDosyaPenceresi r={r} durum={o.veri.durum} urunId={dosyaUrunu} kapat={() => { setDosyaUrunu(null); }}
          seciliId={secim?.tur === 'adim' && secim.urunId === dosyaUrunu ? secim.adimId : null} />
      )}
      {revId && <SablonSaklaPenceresi r={r} urunId={revId} acik={saklaAcik} kapat={() => { setSaklaAcik(false); }} />}
    </>
  );
  return (
    <div className={`tc-rr1${tamEkran ? ' tc-rr1-tam' : ''}`} data-parca="R1" onKeyDown={tus}>
      {pencereler}
      {(liste || !revCubuguVar || tamEkran) && (
      <div className="tc-rr1-top">
          <div className="tc-rr1-top-sira" data-parca="ust-kimlik">
            {liste ? <Dugme className="tc-rr1-kd" tur="ikincil" simge="chev-left" onClick={() => { setListe(false); }}>Şemaya dön</Dugme> : !revCubuguVar && urunSecici}
            {!liste && !revCubuguVar && kokId && gorunumSecimi}
            {!liste && !revCubuguVar && kokId && araclar}
            <span className="tc-rr1-grow" />
            {!liste && !revCubuguVar && kokId && rotaOzeti}
            {!liste && !hatli && !tabloda && !revSatiri && panelDugmesi}
            {/* Tam ekrandan çıkış kaydırmadan görünür kalır (B-2482-R3); girişi ⋯ menüsünde ve F tuşundadır. */}
            <span className="tc-rr1-eylemgrup">
              {tamEkran && (
                <Dugme className="tc-rr1-kd" simge="x" title="Tam ekrandan çık (Esc ya da F)" onClick={() => { setTamEkran(false); }}>Tam ekrandan çık</Dugme>
              )}
              {!liste && !revCubuguVar && emirDugmesi}
              {!revCubuguVar && <Menu etiket="Diğer rota işlemleri" ogeler={digerIslemler} />}
            </span>
          </div>
      </div>
      )}
      {duzen.yururlukPenceresi}
      <AyrilmaSorusu adlar={gecilecek === null ? null : ['Rota tablosunda yazılmayan hücreler']} kal={() => { setGecilecek(null); }}
        gec={() => { const id = gecilecek; setGecilecek(null); duzen.bekleyeniBirak(agac); if (id !== null) kokDegis(id); }} />
      <OnayPenceresi
        acik={duzen.tasimaOnayi !== null} baslik="Dalın yeri değişsin mi?" onayMetni="Taşı" vazgec={() => { duzen.tasimaKarari(false); }}
        onayla={() => { duzen.tasimaKarari(true); }}
      >
        <p>Bu taşıma dalın çatallandığı ya da birleştiği adımı değiştirir:</p>
        <ul>{duzen.tasimaOnayi?.farklar.map((f) => <li key={f}>{f}</li>)}</ul>
      </OnayPenceresi>
      {liste ? <UrunListesi duzen={duzen} ac={(id) => { kokSec(id); secimYaz(null); }} /> : (
        <>
          {kokId && revId && <RevizyonCubugu r={r} agac={agac} urunId={revId} urunSec={setRevUrun} duzenleme={duzenleme} ust={revCubuguVar ? ust : null} tabloda={tabloda && revCubuguVar} />}
          {tabloda && dugum ? (
            <div className="tc-rr1-hatli tc-rr1-tabloda">
              {seritAdimlari.length > 0 && (
                <SureSeridi r={r} d={dugum} z={zamanCizelgesi(seritAdimlari, sureGirdisi(r, dugum))} y={hatYerlesimi(seritAdimlari)} adet={miktar} adetYaz={adetYaz} hat={seritHatti} />
              )}
              {emirde ? (
                <EmirTakimi revizyonId={yururlukteRevizyon} miktar={miktar} baz={kip === 'baz'} sec={(x) => { takimSec(x, true); }} buyuk={tamEkran} buyukYaz={setTamEkran} />
              ) : (
              <div className="tc-rr1-hatli-ic" {...(panelAcik ? { 'data-panel': '' } : {})}>
                <RotaTablosu r={r} kok={dugum} urunler={agac} sorunlar={sorunlar} istek={tabloIstegi} istekYaz={setTabloIstegi} buyuk={tamEkran} buyukYaz={setTamEkran} panel={panelAcik} panelYaz={panelAcYaz}
                  revUrun={revId} revSec={(id) => { setRevUrun(id); setTamEkran(false); }} takim={takim} takimSec={takimSec} emir={emirYetkisi} />
                {panelAcik && <DuzenlemePaneli r={r} acik kapat={() => { panelAcYaz(false); }} />}
              </div>
              )}
            </div>
          ) : hatli || tabloda ? (
            // Üstte süre şeridi, altında yatay hat; seçilen öğenin düzenleme alanı geniş ekranda hattın yanında, darda altındadır.
            <div ref={govdeRef} className="tc-rr1-hatli">
              <div className="tc-rr1-hatli-ic" {...(hatPaneli ? { 'data-panel': '' } : {})}>
              {dugum ? <YatayHat r={r} kok={dugum} adet={miktar} adetYaz={adetYaz} /> : (
                <div className="tc-rr1-emptycv">
                  <h3>İlk rotanı kur</h3>
                  <p className="tc-rr1-ipucu">Bir mamul seç, sonra rotasına adım ekleyip her adıma giren ve çıkan malzemeleri bağla. Ürün kartı Malzeme Kataloğu&apos;nda açılır.</p>
                  {yeniRotaAcar(o.yetki) && <Dugme tur="birincil" simge="plus" onClick={() => { secimYaz({ tur: 'yeniRota' }); }}>Yeni rota</Dugme>}
                </div>
              )}
              {hatPaneli && <DuzenlemePaneli r={r} acik kapat={() => { secimYaz(null); }} />}
              </div>
            </div>
          ) : (
          <div ref={govdeRef} className={`tc-rr1-body${ekleyebilir ? ' tc-rr1-adimli' : ''}${adimPaneli ? '' : ' tc-rr1-palet-dar'}${gorunum === 'tablo' ? ' tc-rr1-tbl' : ''}${panelDar ? ' tc-rr1-dar' : ''}`}>
            {kokId && adimPaneli && <AdimPaneli r={r} ekle={panelEkle} yer={yerMetni} urunId={yer?.urunId ?? null} kapat={() => { paletYaz(false); }} />}
            {dugum ? (
              gorunum === 'tablo'
                ? <AkisTablosu r={r} urunler={agac} miktar={miktar} cop={cop} eksikler={sorunlar} />
                // 3647: adımı olmayan tek ürünlük rotada Yatay hattaki "Nasıl başlayalım?" ekranı şemada da gelir (şablon, benzer ürün, boş).
                : kokId && agac.length === 1 && !dugum.dongu && duzen.adimlar(kokId).length === 0 && !duzen.mesgul
                  ? <SablonSecici r={r} urunId={kokId} />
                  : <AkisSemasi r={r} kok={dugum} cop={cop} />
            ) : (
              <div className="tc-rr1-emptycv">
                <h3>İlk rotanı kur</h3>
                <p className="tc-rr1-ipucu">Bir mamul seç, sonra rotasına adım ekleyip her adıma giren ve çıkan malzemeleri bağla. Ürün kartı Malzeme Kataloğu&apos;nda açılır.</p>
                {yeniRotaAcar(o.yetki) && <Dugme tur="birincil" simge="plus" onClick={() => { secimYaz({ tur: 'yeniRota' }); }}>Yeni rota</Dugme>}
              </div>
            )}
            <div className="tc-rr1-insp-kap">
              {!panelDar && <PanelTutamagi govde={() => govdeRef.current} genislik={panelGenis} yaz={panelGenisYaz} />}
              <DuzenlemePaneli r={r} acik={panelAcik} kapat={() => { panelAcYaz(false); }} />
              {panelDar && <PanelSeridi r={r} ac={() => { panelAcYaz(true); }} />}
            </div>
          </div>
          )}
        </>
      )}
    </div>
  );
}
