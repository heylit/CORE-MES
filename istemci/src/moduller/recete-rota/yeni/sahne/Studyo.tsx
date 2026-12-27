import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import type { SahneAdimi, TalimatlarCevabi, TaslakSahnesi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, DurumKutusu, IsaretKutusu, OnayPenceresi, Pencere, Secim, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { dosyaYukle, girisVektoru, MontajOynatici as Sahne3B, type ParcaTasima, type SahneDenetimi } from '../../../belge-merkezi/disari.ts';
import { AdimDuzenleyici, onizlemeAdresi } from '../sartnameler/AdimDuzenleyici.tsx';
import { adimEksikleri, AZAMI_ADIM_MEDYASI, girdiyeCevir, taslagaCevir, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import { useSablon, useTalimatKomutu, useTalimatlar } from '../sartnameler/veri.ts';
import { StudyoHatasi, type ParcaKutusu } from './kurallar.ts';
import { adimlariYenidenSirala, donguSuresi, hareketYaz, kaydedilecekler, kaymaEkle, kaymaOzeti, kaymaYaz, parcaParcaMi, SAHNE_SINIRI, SAHNE_YONLERI, parcaDegistir, sablonHareketiUygula, type Eksen, type SablonUygulamaOzeti, sahneEksigi, sahneOner, tekYoneDon, VARSAYILAN_HAREKET } from './kurallar.ts';
import { KOMUT_ORNEKLERI, kaymaSonucu, komutCoz, parcaAdlari, secimParcalari } from './komut.ts';
import { anahtarlar as sahneAnahtarlari, studyoHataIletisi, useModelDosyasi, useSahneler, useUrunModelleri } from './veri.ts';
import { ResimDuzenleyici } from './ResimDuzenleyici.tsx';
import type { AcikResim } from './resim-tuval.ts';
import { TeknikResimSekmesi } from './TeknikResim.tsx';
import { VideoDuzenleyici } from './VideoDuzenleyici.tsx';
import { OperatorOnizlemesi } from './OperatorOnizlemesi.tsx';
import { medyaEkle, tuvalKaydet, tuvalResmi, videoDesteklenirMi } from './video.ts';
import './sahne.css';

// 3B Adım Stüdyosu (3209 a, "A Adım şeridi"): yayındaki talimat sürümünün adımlarına montaj modelinden parça, giriş yönü, mesafe ve süre
// bağlanır. Kayıt yeni sahne sürümüdür (yalnız eklenir); talimat metni ve kontrol noktaları bugünkü talimat düzenleyicisinde kalır.
// Telefonda yalnız izlenir: düzenleme denetimleri dar ekranda gizlidir (Arayüz K3).
// 3846 dilim 1 (Talimat Stüdyosu A): parça başına kayma ("parça parça"), seçim, patlatma (yalnız görünüm), komut satırı, geri al ve
// sahneden resim. Seçim kayda girmez: sahnede tıklanan parça adımda değilse adıma girer, adımdaysa seçilir ya da seçimden çıkar.
// 3846 1b (tek kayıt): stüdyo talimat taslağını düzenler. "Taslağı kaydet" metin, kontrol, medya ve 3B hareketleri birlikte yazar;
// "Yayınla" taslağı yeni talimat sürümü yapar, sahnesi o sürümün ilk sahne sürümü olur. Sahne adımın sırasına bağlıdır; Metin ve kontrol
// sekmesinde adım taşınınca hareket adımla gider.
// 3846 b: yayında talimatı olmayan adımda da açılır (talimat null); ilk taslak stüdyoda yazılır, yayınla 1. sürümü yapar.
type Surum = TalimatlarCevabi['surumler'][number];

const GECMIS_SINIRI = 50;
const sayi = (x: number, h = 1): string => x.toLocaleString('tr-TR', { minimumFractionDigits: h, maximumFractionDigits: h });
// Kayma alanı ve listesi aynı biçimde yazar: "12,5" (gruplama yok, alana yazılan değer geri okunabilsin).
const mmYazi = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 1, useGrouping: false });

export function Studyo({ urunId, opNo, revizyonId, talimat, yazabilir, kapat }: {
  urunId: number; opNo: number; revizyonId: number | null; talimat: Surum | null; yazabilir: boolean; kapat: () => void;
}) {
  const yayindaki = talimat?.surum ?? null;
  const sahneler = useSahneler(urunId, opNo, revizyonId);
  const modeller = useUrunModelleri(urunId);
  const liste = useTalimatlar(urunId, opNo, revizyonId);
  const kayitli = sahneler.data?.sahneler.find((s) => s.talimatSurum === yayindaki) ?? null;
  // Bu sürümün sahnesi yoksa önceki sürümün son sahnesinden başlanır (talimat yeniden yayınlanınca sahne kaybolmasın).
  const onceki = kayitli === null && yayindaki !== null ? (sahneler.data?.sahneler.find((s) => s.talimatSurum < yayindaki) ?? null) : null;
  const taslak = liste.data?.taslak ?? null;
  // Açık taslak bu sürümden açıldıysa stüdyo onu düzenler; başka sürümden açılmış taslağın üstüne yazılmaz (yayın zaten durur).
  const taslakBuSurum = taslak !== null && taslak.tabanSurum === yayindaki ? taslak : null;
  const baslangic: TaslakSahnesi | null = taslakBuSurum?.sahne ?? ((kayitli ?? onceki) && { modelRevizyonId: (kayitli ?? onceki)!.modelRevizyonId, adimlar: (kayitli ?? onceki)!.adimlar });
  const yukleniyor = sahneler.isPending || modeller.isPending || liste.isPending;
  const kirliRef = useRef(false);
  const [cikis, cikisYaz] = useState(false);
  // Kaydet, Yayınla ve kaydedememe nedeni pencerenin sabit alt satırında: uzun gövde kaysa da görünür kalır.
  const [altYeri, altYeriYaz] = useState<HTMLDivElement | null>(null);
  const kapatIste = () => { if (kirliRef.current) cikisYaz(true); else kapat(); };
  return (
    <Pencere acik tur="tam" kapat={kapatIste} yaziSorusu={false} baslik={`OP ${String(opNo)} · Talimat stüdyosu · ${yayindaki === null ? 'yayında sürüm yok' : `talimat sürüm ${String(yayindaki)}`}`}
      alt={<div ref={altYeriYaz} className="tc-sh-alt" />}>
      {yukleniyor ? <DurumKutusu durum="yukleniyor" mesaj="Talimat, sahne ve modeller okunuyor" />
        : sahneler.isError || liste.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sahneler.error ?? liste.error, 'Sahne okunamadı.')} yenile={() => { void sahneler.refetch(); void liste.refetch(); }} />
          : (
            <StudyoGovdesi key={String(yayindaki ?? 0)} yazabilir={yazabilir} urunId={urunId} opNo={opNo} revizyonId={revizyonId} talimat={talimat} kapat={kapat} kirliRef={kirliRef} altYeri={altYeri}
              taslakSurum={taslakBuSurum?.surum ?? null} ilkTalimatAdimlari={(taslakBuSurum ?? talimat)?.adimlar ?? []}
              baskaTaslak={taslak !== null && taslakBuSurum === null ? taslak.tabanSurum : undefined}
              ilkAdimlar={baslangic?.adimlar ?? []} ilkModel={baslangic?.modelRevizyonId ?? null}
              oncekidenMi={taslakBuSurum?.sahne === undefined && kayitli === null && onceki !== null}
              modeller={modeller.data ?? []} modelHatasi={modeller.isError ? hataIletisi(modeller.error, 'Modeller okunamadı.') : null} />
          )}
      <OnayPenceresi acik={cikis} baslik="Kaydedilmemiş değişiklik var" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { cikisYaz(false); kapat(); }} vazgec={() => { cikisYaz(false); }}>
        <p>Stüdyodaki değişiklikler taslağa kaydedilmedi. Çıkarsanız kaybolur.</p>
      </OnayPenceresi>
    </Pencere>
  );
}

function StudyoGovdesi({
  yazabilir, urunId, opNo, revizyonId, talimat, kapat, kirliRef, altYeri, taslakSurum: ilkTaslakSurum, ilkTalimatAdimlari, baskaTaslak, ilkAdimlar, ilkModel, oncekidenMi, modeller, modelHatasi,
}: {
  yazabilir: boolean; urunId: number; opNo: number; revizyonId: number | null; talimat: Surum | null; kapat: () => void; kirliRef: { current: boolean }; altYeri: HTMLDivElement | null;
  taslakSurum: number | null; ilkTalimatAdimlari: Surum['adimlar']; baskaTaslak: number | null | undefined; ilkAdimlar: readonly SahneAdimi[];
  ilkModel: number | null; oncekidenMi: boolean; modeller: readonly GeometriModelSatiri[];
  modelHatasi: string | null;
}) {
  const { bildir } = useBildirim();
  const yayindaki = talimat?.surum ?? null;
  const [taslakAdimlari, taslakAdimlariYaz] = useState<AdimTaslagi[]>(() => ilkTalimatAdimlari.map(taslagaCevir));
  const [taslakSurum, taslakSurumYaz] = useState(ilkTaslakSurum);
  // Adımı olmayan talimat (ilk yazım) Metin ve kontrol sekmesinde açılır: hareket bağlanacak adım önce orada eklenir.
  const [sekme, sekmeYaz] = useState<'3b' | 'resim' | 'teknik' | 'video' | 'metin'>(() => (ilkTalimatAdimlari.length === 0 ? 'metin' : '3b'));
  // Teknik resim sekmesinde seçilen bölge Resim sekmesinde açılır (düzenleyici açılınca bir kez alır).
  const [teknikBolge, teknikBolgeYaz] = useState<{ resim: AcikResim; ad: string } | null>(null);
  // Teknik resim sekmesi ilk açılışta kurulur, sonra gizlenip kalır: Resim'e geçip dönünce belge, sayfa ve yakınlık korunur.
  const [teknikKuruldu, teknikKurulduYaz] = useState(false);
  useEffect(() => { if (sekme === 'teknik') teknikKurulduYaz(true); }, [sekme]);
  const [kayitAni, kayitAniYaz] = useState<string | null>(null);
  const [metinUyari, metinUyariYaz] = useState<string | null>(null);
  const talimatSiralari = useMemo(() => taslakAdimlari.map((_, i) => i + 1), [taslakAdimlari]);
  const [adimlar, adimlarYaz] = useState<SahneAdimi[]>(() => ilkAdimlar.filter((a) => talimatSiralari.includes(a.sira)));
  const [modelId, modelYaz] = useState<number | null>(ilkModel ?? modeller[0]?.revizyonId ?? null);
  const [aktif, aktifYaz] = useState<number>(talimatSiralari[0] ?? 1);
  const [oynuyor, oynuyorYaz] = useState(() => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [hayalet, hayaletYaz] = useState(true);
  const [yeniden, yenidenYaz] = useState(0);
  const [kirli, kirliYazHam] = useState(oncekidenMi);
  const kirliYaz = (k: boolean) => { kirliRef.current = k; kirliYazHam(k); };
  kirliRef.current = kirli;
  useAyrilmaUyarisi(`OP ${String(opNo)} talimatı`, kirli);
  const [hata, hataYaz] = useState<string | null>(null);
  const kutular = useRef<ParcaKutusu[]>([]);
  const [parcaSayisi, parcaSayisiYaz] = useState(0);
  const denetim = useRef<SahneDenetimi | null>(null);
  const [tuvalVar, tuvalVarYaz] = useState(false);
  const [video, videoYaz] = useState<'yok' | 'kayit' | 'yukleme'>('yok');
  const istemci = useQueryClient();
  const talimatKomutu = useTalimatKomutu(urunId, revizyonId);
  const [yayin, yayinYaz] = useState(false);
  const [onizleme, onizlemeYaz] = useState(false);
  const [yayinOnayi, yayinOnayiYaz] = useState(false);
  const dosya = useModelDosyasi(modelId);
  const seritRef = useRef<HTMLDivElement>(null);
  // Dar ekranda şerit yatay kayar; Önceki/Sonraki ile seçilen adım görünür kalsın.
  // Yalnız şerit yatay kayar; scrollIntoView pencere gövdesini de dikey kaydırıp sekmeleri gizliyordu.
  useEffect(() => {
    const serit = seritRef.current;
    const kart = serit?.querySelector('[aria-current="true"]');
    if (!serit || !kart) return;
    const s = serit.getBoundingClientRect();
    const k = kart.getBoundingClientRect();
    if (k.left < s.left) serit.scrollLeft -= s.left - k.left;
    else if (k.right > s.right) serit.scrollLeft += k.right - s.right;
  }, [aktif]);
  // 3646: talimat bir şablondan kopyalandıysa şablonun 3B hareketleri adımlara uygulanabilir; parçalar yine elle seçilir.
  const sablon = useSablon(talimat?.koken?.sablon.id ?? null);
  const sablonAdimlari = sablon.data?.sablon.adimlar ?? [];
  const sablonHareketli = sablonAdimlari.some((a) => a.sahneHareketi !== null);
  const [beklenen, beklenenYaz] = useState<ReadonlyMap<number, number>>(new Map());
  const [secili, seciliYaz] = useState<number[]>([]);
  const [gecmis, gecmisYaz] = useState<SahneAdimi[][]>([]);
  const [patlatma, patlatmaYaz] = useState(0);
  const [komut, komutYaz] = useState('');
  const [sonuc, sonucYaz] = useState<{ tamam: boolean; ileti: string } | null>(null);
  const [resim, resimYaz] = useState<'yok' | 'yukleme'>('yok');
  const [parcaKipi, parcaKipiYaz] = useState(false);
  const [eksenIleti, eksenIletiYaz] = useState<{ tamam: boolean; ileti: string } | null>(null);

  // Her değişiklik geri alınabilir (en çok GECMIS_SINIRI adım); geri al kaydedilmemiş sahneyi değiştirir, talimat taslağını değil.
  const degistir = (yeni: SahneAdimi[]) => { gecmisYaz((g) => [...g, adimlar].slice(-GECMIS_SINIRI)); adimlarYaz(yeni); kirliYaz(true); hataYaz(null); };
  const geriAl = (): boolean => {
    const once = gecmis[gecmis.length - 1];
    if (once === undefined) return false;
    gecmisYaz(gecmis.slice(0, -1));
    adimlarYaz(once);
    parcaKipiYaz(false);
    kirliYaz(true);
    return true;
  };
  const hareket = adimlar.find((a) => a.sira === aktif)?.hareket ?? VARSAYILAN_HAREKET;
  const adimSecili = secili.filter((p) => hareket.parcalar.includes(p));
  // Adım değişince seçim boşalır; kip yeniden adımın kaydından okunur (kipParca).
  const [secimAdimi, secimAdimiYaz] = useState(aktif);
  if (secimAdimi !== aktif) { secimAdimiYaz(aktif); seciliYaz([]); parcaKipiYaz(false); }
  const kipParca = parcaKipi || parcaParcaMi(hareket);
  const ozet = kaymaOzeti(hareket, adimSecili);
  const parcaTiklandi = (p: number) => {
    if (!hareket.parcalar.includes(p)) { degistir(parcaDegistir(adimlar, aktif, p)); seciliYaz([...secili, p]); return; }
    seciliYaz(secili.includes(p) ? secili.filter((x) => x !== p) : [...secili, p]);
  };
  const adimdanCikar = (p: number) => { degistir(parcaDegistir(adimlar, aktif, p)); seciliYaz(secili.filter((x) => x !== p)); };
  const eksenYaz = (e: Eksen, alan: HTMLInputElement) => {
    const deger = alan.value;
    const mm = Number(deger.trim().replace(',', '.'));
    if (deger.trim() === '' || adimSecili.length === 0) return;
    if (!Number.isFinite(mm)) {
      alan.value = ozet[e] === null ? '' : mmYazi(ozet[e]);
      eksenIletiYaz({ tamam: false, ileti: `${e.toUpperCase()} için sayı yazın (örnek 12,5); değer değişmedi.` });
      return;
    }
    if (ozet[e] !== null && Math.abs((ozet[e] ?? 0) - mm) < 0.05) return;
    const yazilan = Math.round(Math.max(-SAHNE_SINIRI.mesafeMm, Math.min(SAHNE_SINIRI.mesafeMm, mm)) * 10) / 10;
    degistir(kaymaYaz(adimlar, aktif, adimSecili, e, mm));
    const kirpildi = Math.abs(yazilan - mm) >= 0.05 && Math.abs(mm) > SAHNE_SINIRI.mesafeMm;
    eksenIletiYaz({ tamam: true, ileti: `${parcaAdlari(adimSecili)}: ${e.toUpperCase()} = ${mmYazi(yazilan)} mm.${kirpildi ? ` En çok ${mmYazi(SAHNE_SINIRI.mesafeMm)} mm olur.` : ''}` });
  };
  const kipSec = (parca: boolean) => {
    parcaKipiYaz(parca);
    if (!parca && parcaParcaMi(hareket)) {
      degistir(tekYoneDon(adimlar, aktif));
      sonucYaz({ tamam: true, ileti: 'Parça kaymaları kaldırıldı; parçalar adımın yönü ve mesafesiyle giriyor.' });
    }
  };
  const yaz = (d: Partial<typeof hareket>) => { degistir(hareketYaz(adimlar, aktif, d)); };
  const eksik = sahneEksigi(adimlar);
  const kayda = kaydedilecekler(adimlar);
  const adimNo = talimatSiralari.indexOf(aktif);
  const talimatAdimi = taslakAdimlari[adimNo];
  const git = (fark: number) => {
    const s = talimatSiralari[Math.max(0, Math.min(talimatSiralari.length - 1, adimNo + fark))];
    if (s !== undefined) aktifYaz(s);
  };

  const oner = () => {
    if (kutular.current.length === 0) { bildir('hata', 'Model açılmadan öneri yapılamaz.'); return; }
    degistir(sahneOner(kutular.current, talimatSiralari));
    bildir('tamam', 'Sıra ve yön önerildi: en büyük parça gövde kaldı, kalanlar büyükten küçüğe adımlara dağıtıldı. Kaydetmeden önce gözden geçirin.');
  };
  const [uygulamaOnayi, uygulamaOnayiYaz] = useState<SablonUygulamaOzeti | null>(null);
  const koken = talimat?.koken ?? null;
  const surumFarki = koken !== null && sablon.data !== undefined && sablon.data.sablon.surum !== koken.surum;
  const uygula = (r: SablonUygulamaOzeti) => {
    degistir(r.adimlar);
    beklenenYaz(r.beklenen);
    uygulamaOnayiYaz(null);
    bildir('tamam', `${koken?.sablon.kod ?? 'Şablon'} şablonunun hareketi ${String(r.uygulanan)} adıma uygulandı. Kamera açısı değişmedi; giren parçaları sahneden seçin, sonra kaydedin.`);
  };
  // Ezilecek hareket, atlanan adım ya da şablonun sonradan değişmiş olması varsa uygulamadan önce sorulur; fark yoksa doğrudan uygulanır.
  const sablonuUygula = () => {
    const r = sablonHareketiUygula(adimlar, talimatSiralari, sablonAdimlari);
    if (r.degisen.length === 0 && r.atlanan === 0 && !surumFarki) uygula(r);
    else uygulamaOnayiYaz(r);
  };
  const aciyiKaydet = () => {
    const k = denetim.current?.kameraOku() ?? null;
    if (k === null) return;
    yaz({ kamera: { yatay: Math.max(-7, Math.min(7, k.yatay)), dikey: Math.max(-0.2, Math.min(1.5, k.dikey)), uzaklik: Math.max(10, Math.min(50000, k.uzaklik)) } });
  };
  // Metin ve kontrol: adım eklenir, silinir ya da taşınırsa hareket adımın anahtarıyla gider; silinen adımın hareketi uyarıyla düşer.
  const metinDegistir = (yeni: AdimTaslagi[]) => {
    const eski = taslakAdimlari.map((a) => a.anahtar);
    const anahtarlar = yeni.map((a) => a.anahtar);
    if (eski.join() !== anahtarlar.join()) {
      const r = adimlariYenidenSirala(adimlar, eski, anahtarlar);
      adimlarYaz(r.adimlar);
      gecmisYaz([]);
      if (!talimatSiralari.slice(0, anahtarlar.length).includes(aktif) || !anahtarlar.includes(eski[aktif - 1] ?? '')) aktifYaz(1);
      else aktifYaz(anahtarlar.indexOf(eski[aktif - 1] ?? '') + 1);
      metinUyariYaz(r.dusen > 0 ? `Silinen ${String(r.dusen)} adımın 3B hareketi kaldırıldı.` : null);
    }
    taslakAdimlariYaz(yeni);
    kirliYaz(true);
  };
  const metinEksikleri = adimEksikleri(taslakAdimlari);
  const kaydetNedeni = baskaTaslak !== undefined ? `Açık talimat taslağı ${baskaTaslak === null ? 'ilk' : `${String(baskaTaslak)}.`} sürümden açılmış; önce o taslağı talimat düzenleyicisinde yayınlayın ya da silin.`
    : eksik ?? metinEksikleri[0] ?? (taslakAdimlari.length === 0 ? 'Talimatta en az bir adım olmalı.' : null);
  const kaydet = async (sessiz: boolean): Promise<number | null> => {
    hataYaz(null);
    const sahne = modelId !== null && kayda.length > 0 ? { modelRevizyonId: modelId, adimlar: kayda } : null;
    const c = await talimatKomutu.mutateAsync({ ad: 'talimat-taslak-kaydet', govde: { opNo, okunanSurum: yayindaki, taslakSurum, adimlar: taslakAdimlari.map(girdiyeCevir), sahne } });
    taslakSurumYaz(c.taslak?.surum ?? null);
    kirliYaz(false);
    kayitAniYaz(c.taslak?.yazma ?? null);
    if (!sessiz) sonucYaz({ tamam: true, ileti: 'Taslak kaydedildi: metin, medya ve 3B hareketler birlikte. Emirlere yayınlanınca geçer.' });
    return c.taslak?.surum ?? null;
  };
  const taslagiKaydet = () => { kaydet(false).catch((h: unknown) => { hataYaz(hataIletisi(h, 'Taslak kaydedilemedi.')); }); };
  // 4633: değişiklik varken 60 sn hareketsizlikte taslak kendiliğinden kaydedilir; kaydetme engeli ya da süren istek varsa beklenir.
  const otomatikRef = useRef(kaydet);
  otomatikRef.current = kaydet;
  useEffect(() => {
    if (!kirli || !yazabilir || kaydetNedeni !== null) return;
    const z = window.setTimeout(() => { if (!talimatKomutu.isPending) otomatikRef.current(true).catch(() => { /* elle kayıtta hata gösterilir */ }); }, 60_000);
    return () => { window.clearTimeout(z); };
  }, [kirli, yazabilir, kaydetNedeni, taslakAdimlari, adimlar, talimatKomutu.isPending]);
  const kaydetVeYayinla = () => {
    yayinOnayiYaz(false);
    yayinYaz(true);
    (kirli || taslakSurum === null ? kaydet(true) : Promise.resolve(taslakSurum))
      .then((s) => { if (s !== null) yayinla(s); else yayinYaz(false); })
      .catch((h: unknown) => { yayinYaz(false); hataYaz(hataIletisi(h, 'Taslak kaydedilemedi; yayınlanmadı.')); });
  };
  const yayinla = (taslakSurum: number | null) => {
    if (taslakSurum === null) return;
    talimatKomutu.mutateAsync({ ad: 'talimat-yayinla', govde: { opNo, taslakSurum } })
      .then((c) => {
        void istemci.invalidateQueries({ queryKey: sahneAnahtarlari.sahneler(urunId, opNo, revizyonId) });
        kirliYaz(false);
        bildir('tamam', `OP ${String(opNo)} talimatı ${String(c.surumler[0]?.surum ?? (yayindaki ?? 0) + 1)}. sürüm olarak yayınlandı; sahnesi bu sürümle emirlere gider.`);
        kapat();
      })
      .catch((h: unknown) => { yayinYaz(false); hataYaz(hataIletisi(h, 'Talimat yayınlanamadı.')); });
  };
  // Sahneden alınan resim ve video yüklenir ve taslağın bu adımına eklenir; kayıt "Taslağı kaydet" iledir.
  const medyaKoy = async (blob: Blob, ad: string, tur: 'resim' | 'video'): Promise<string> => {
    const ozet = await dosyaYukle(new Uint8Array(await blob.arrayBuffer()), () => {});
    const r = medyaEkle(taslakAdimlari, adimNo, { ozet, ad, tur, boyut: blob.size });
    if ('hata' in r) throw new StudyoHatasi(r.hata);
    taslakAdimlariYaz(r);
    kirliYaz(true);
    return `${tur === 'resim' ? 'Resim' : 'Video'} ${String(adimNo + 1)}. adıma eklendi (${String(r[adimNo]?.medya.length ?? 0)} / ${String(AZAMI_ADIM_MEDYASI)}); Taslağı kaydet ile kaydedilir.`;
  };
  // Video adımın bir turudur (hareket + bekleme); kayıt sırasında sahne baştan oynar. Video talimat taslağına gider, sahne kaydını beklemez.
  const videoNedeni = !videoDesteklenirMi() ? 'Bu tarayıcı MP4 video kaydedemiyor; Chrome ya da Edge ile deneyin.'
    : !tuvalVar ? 'Model açılınca video kaydedilir.'
      : hareket.parcalar.length === 0 ? 'Bu adımda giren parça yok.' : null;
  const videoKaydet = () => {
    const tuval = denetim.current?.tuval;
    if (tuval === undefined) return;
    hataYaz(null);
    videoYaz('kayit');
    oynuyorYaz(true);
    yenidenYaz((n) => n + 1);
    (async () => {
      const blob = await tuvalKaydet(tuval, donguSuresi(hareket) * 1000);
      videoYaz('yukleme');
      sonucYaz({ tamam: true, ileti: await medyaKoy(blob, `OP${String(opNo)}-adim${String(adimNo + 1)}-3b.mp4`, 'video') });
    })().catch((h: unknown) => { hataYaz(studyoHataIletisi(h, 'Video eklenemedi.')); }).finally(() => { videoYaz('yok'); });
  };

  // 3846: sahnenin o anki görüntüsü (patlatma ve açı dahil) PNG olarak talimat taslağının bu adımına eklenir; video ile aynı yol.
  const resimNedeni = !tuvalVar ? 'Model açılınca resim alınır.' : talimatAdimi === undefined ? 'Adım bulunamadı.' : null;
  const resimAl = () => {
    const tuval = denetim.current?.tuval;
    if (tuval === undefined || resim !== 'yok') return;
    hataYaz(null);
    resimYaz('yukleme');
    (async () => {
      const blob = await tuvalResmi(tuval);
      sonucYaz({ tamam: true, ileti: await medyaKoy(blob, `OP${String(opNo)}-adim${String(adimNo + 1)}-3b.png`, 'resim') });
    })().catch((h: unknown) => { sonucYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Resim eklenemedi.') }); }).finally(() => { resimYaz('yok'); });
  };

  // Düzenleyiciden kopyası eklenen asıl medya taslağın adımından çıkarılır (kayıt Taslağı kaydet ile).
  const asiliKaldir = (ozet: string) => {
    taslakAdimlariYaz(taslakAdimlari.map((a, i) => (i === adimNo ? { ...a, medya: a.medya.filter((m) => m.ozet !== ozet) } : a)));
    kirliYaz(true);
  };
  // Video sekmesinin "3B sahneden kaydet" kaynağı: adımın bir turu baştan oynatılıp kaydedilir (Video al ile aynı).
  const sahneVideosu = (): Promise<Blob> => {
    const tuval = denetim.current?.tuval;
    if (tuval === undefined) return Promise.reject(new Error('Model açılınca video kaydedilir.'));
    oynuyorYaz(true);
    yenidenYaz((n) => n + 1);
    return tuvalKaydet(tuval, donguSuresi(hareket) * 1000);
  };
  const sahneResmi = (): Promise<Blob> => {
    const tuval = denetim.current?.tuval;
    return tuval === undefined ? Promise.reject(new Error('Model açılınca resim alınır.')) : tuvalResmi(tuval);
  };

  const komutUygula = (e: FormEvent) => {
    e.preventDefault();
    const k = komutCoz(komut, parcaSayisi);
    if (k.tur === 'hata') { sonucYaz({ tamam: false, ileti: k.ileti }); return; }
    if (k.tur === 'geri-al') { sonucYaz(geriAl() ? { tamam: true, ileti: 'Son değişiklik geri alındı.' } : { tamam: false, ileti: 'Geri alınacak değişiklik yok.' }); komutYaz(''); return; }
    if (k.tur === 'resim') {
      if (resimNedeni !== null) { sonucYaz({ tamam: false, ileti: resimNedeni }); return; }
      resimAl(); komutYaz(''); return;
    }
    if (k.tur === 'patlat') {
      patlatmaYaz(Math.round(k.oran * 100));
      sonucYaz({ tamam: true, ileti: k.oran === 0 ? 'Montaj toplandı.' : `Patlatma %${String(Math.round(k.oran * 100))} (yalnız görünüm, kaydedilmez).` });
      komutYaz(''); return;
    }
    if (parcaSayisi === 0) { sonucYaz({ tamam: false, ileti: 'Model açılmadan parça komutu uygulanmaz.' }); return; }
    const parcalar = secimParcalari(k.secim, hareket.parcalar, adimSecili);
    if (parcalar.length === 0) {
      sonucYaz({ tamam: false, ileti: k.secim.tur === 'hepsi' ? 'Bu adımda giren parça yok.' : 'Seçili parça yok; parça numarası yazın ya da sahnede seçin.' });
      return;
    }
    if (k.tur === 'sec') {
      seciliYaz(parcalar);
      const disari = parcalar.filter((p) => !hareket.parcalar.includes(p));
      sonucYaz({ tamam: true, ileti: `Seçildi: ${parcaAdlari(parcalar)}.${disari.length > 0 ? ` ${parcaAdlari(disari)} bu adımda girmiyor; taşımak için yön yazın.` : ''}` });
      komutYaz(''); return;
    }
    const baska = parcalar.filter((p) => adimlar.some((a) => a.sira !== aktif && a.hareket.parcalar.includes(p)));
    degistir(kaymaEkle(adimlar, aktif, parcalar, k.vektor));
    parcaKipiYaz(true);
    seciliYaz(parcalar);
    sonucYaz({ tamam: true, ileti: `${kaymaSonucu(parcalar, k.vektor)}${baska.length > 0 ? ` ${parcaAdlari(baska)} başka adımdan bu adıma alındı.` : ''}` });
    komutYaz('');
  };

  const saat = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const durum = [
    baskaTaslak !== undefined ? `başka taslak açık (${baskaTaslak === null ? 'ilk' : `${String(baskaTaslak)}.`} sürümden); ${yayindaki === null ? 'yayında sürüm yok' : `yayındaki ${String(yayindaki)}. sürüm gösteriliyor`}`
      : taslakSurum === null ? (yayindaki === null ? 'yayında talimat yok, ilk taslak burada yazılır' : `taslak yok, yayındaki ${String(yayindaki)}. sürümden`) : `taslak${kayitAni === null ? '' : ` ${saat(kayitAni)}`}`,
    kirli ? 'kaydedilmemiş değişiklik var' : null,
  ].filter(Boolean).join(' · ');
  // 4210: 3B hareket düzenlenemiyorsa nedeni tek satırda (yetki, model, tek parça, adım); telefon nedeni tc-sh-dar satırındadır.
  const duzenNedeni = !yazabilir ? 'Yalnız izleme: talimat yazma yetkiniz yok.'
    : modeller.length === 0 ? null
      : modelId !== null && parcaSayisi === 1 ? 'Modelde tek parça var: parça parça hareket için montaj modeli (çok gövdeli STEP) gerekir.'
        : taslakAdimlari.length === 0 ? 'Talimatta adım yok: önce Metin ve kontrol sekmesinde adım ekleyin.' : null;
  const parcasiz = hareket.parcalar.length === 0;
  // 4210: "Parça parça"da tek seçili parçanın giriş noktası sahnede ok tutamacıyla sürüklenir; bırakınca X/Y/Z alanlarıyla aynı kayda yazılır.
  const tekSecili = adimSecili.length === 1 && adimSecili[0] !== undefined && hareket.parcalar.includes(adimSecili[0]) ? adimSecili[0] : null;
  const sinirla = (mm: number) => Math.round(Math.max(-SAHNE_SINIRI.mesafeMm, Math.min(SAHNE_SINIRI.mesafeMm, mm)) * 10) / 10;
  const tasima: ParcaTasima | null = !yazabilir || !kipParca || tekSecili === null ? null : {
    parca: tekSecili,
    giris: girisVektoru(hareket, tekSecili),
    birak: ([x, y, z]) => {
      const yeni = (['x', 'y', 'z'] as const).reduce((a, e, i) => kaymaYaz(a, aktif, [tekSecili], e, sinirla([x, y, z][i] ?? 0)), adimlar);
      degistir(yeni);
      eksenIletiYaz({ tamam: true, ileti: `${parcaAdlari([tekSecili])}: giriş noktası X ${mmYazi(sinirla(x))} · Y ${mmYazi(sinirla(y))} · Z ${mmYazi(sinirla(z))} mm.` });
    },
  };
  return (
    <div className={yazabilir ? 'tc-sh-studyo' : 'tc-sh-studyo tc-sh-salt'}>
      <div className="tc-sh-ust">
        <div className="tc-sh-model">
          {modeller.length > 0
            ? <Secim etiket="Montaj modeli" value={modelId === null ? '' : String(modelId)} onChange={(e) => { modelYaz(Number(e.target.value)); kirliYaz(true); }}
              secenekler={modeller.map((m) => ({ deger: String(m.revizyonId), baslik: `${m.belgeAdi} · ${m.revKodu ? `Rev ${m.revKodu}` : 'Kodsuz revizyon'}` }))} />
            : <p className="tc-sh-not">{modelHatasi ?? 'Bu ürünün Belge Merkezi\'nde yayında 3B modeli yok. Önce montaj STEP dosyasını ürüne bağlayın.'}</p>}
        </div>
        <p className="tc-sh-not" role="status">{oncekidenMi ? `Sürüm ${String(yayindaki)} için sahne yok; önceki sürümün sahnesinden başlandı. ${durum}` : durum}</p>
        <div className="tc-sh-duzen tc-sh-araclar">
          <Dugme simge="bolt" disabled={parcaSayisi === 0} onClick={oner}>Sırayı ve yönü öner</Dugme>
          {koken !== null && (
            <span className="tc-sh-duzen">
              <Dugme simge="cube" disabled={!sablonHareketli} yukleniyor={sablon.isPending} onClick={sablonuUygula}
                title={sablonHareketli ? undefined : 'Bu şablonda 3B hareket tanımlı değil'}>{`Şablondan uygula (${koken.sablon.kod})`}</Dugme>
              {sablon.isSuccess && !sablonHareketli && <span className="tc-sh-not">Bu şablonda 3B hareket tanımlı değil.</span>}
            </span>
          )}
        </div>
        {uygulamaOnayi !== null && koken !== null && (
          <div className="tc-sh-duzen tc-sh-alan" role="group" aria-label="Şablon uygulama özeti">
            <p className="tc-sh-not">
              {`Şablonda ${String(uygulamaOnayi.hareketli)} hareketli adım var; ${String(uygulamaOnayi.uygulanan)} adıma uygulanacak, talimatta ${String(talimatSiralari.length)} adım var.`}
              {uygulamaOnayi.atlanan > 0 ? ` ${String(uygulamaOnayi.atlanan)} hareketli şablon adımının talimatta karşılığı yok, atlanacak.` : ''}
              {uygulamaOnayi.degisen.length > 0 ? ` Şu adımların şimdiki yön, mesafe ya da süresi değişecek: ${uygulamaOnayi.degisen.map((s) => String(talimatSiralari.indexOf(s) + 1)).join(', ')}.` : ''}
              {surumFarki ? ` Talimat şablonun ${String(koken.surum)}. sürümünden kopyalandı; şablonun güncel sürümü ${String(sablon.data?.sablon.surum ?? 0)}.` : ''}
              {' Kamera açısı değişmez. Uygulamayı kaydetmeden geri almak için stüdyoyu kapatın.'}
            </p>
            <div className="tc-sh-araclar">
              <Dugme tur="birincil" onClick={() => { uygula(uygulamaOnayi); }}>Hareketleri uygula</Dugme>
              <Dugme onClick={() => { uygulamaOnayiYaz(null); }}>Vazgeç</Dugme>
            </div>
          </div>
        )}
      </div>

      <div className="tc-sh-sekmeler" role="tablist" aria-label="Stüdyo bölümleri">
        <button type="button" role="tab" id="tc-sh-sekme-3b" aria-controls="tc-sh-bolum-3b" aria-selected={sekme === '3b'} onClick={() => { sekmeYaz('3b'); }}>
          <Simge ad="cube" boyut="k" />3B<span className="tc-sh-uzun"> hareket</span>
        </button>
        <button type="button" role="tab" id="tc-sh-sekme-resim" aria-controls="tc-sh-bolum-resim" aria-selected={sekme === 'resim'} onClick={() => { sekmeYaz('resim'); }}>
          <Simge ad="camera" boyut="k" />Resim
        </button>
        <button type="button" role="tab" id="tc-sh-sekme-teknik" aria-controls="tc-sh-bolum-teknik" aria-selected={sekme === 'teknik'} onClick={() => { sekmeYaz('teknik'); }}>
          <Simge ad="ruler" boyut="k" />Teknik<span className="tc-sh-uzun"> resim</span>
        </button>
        <button type="button" role="tab" id="tc-sh-sekme-video" aria-controls="tc-sh-bolum-video" aria-selected={sekme === 'video'} onClick={() => { sekmeYaz('video'); }}>
          <Simge ad="play" boyut="k" />Video
        </button>
        <button type="button" role="tab" id="tc-sh-sekme-metin" aria-controls="tc-sh-bolum-metin" aria-selected={sekme === 'metin'} onClick={() => { sekmeYaz('metin'); }}>
          <Simge ad="edit" boyut="k" />Metin<span className="tc-sh-uzun"> ve kontrol</span>{metinEksikleri.length > 0 ? ' (eksik var)' : ''}
        </button>
      </div>

      {sekme === 'resim' && (
        <div className="tc-sh-metin" role="tabpanel" id="tc-sh-bolum-resim" aria-labelledby="tc-sh-sekme-resim">
          <ResimDuzenleyici adimlar={taslakAdimlari} adimNo={adimNo} adimSec={(i) => { const s = talimatSiralari[i]; if (s !== undefined) aktifYaz(s); }} kapali={!yazabilir}
            sahneResmi={resimNedeni === null ? sahneResmi : null} sahneNedeni={resimNedeni}
            ekle={(blob, ad) => medyaKoy(blob, ad, 'resim')}
            asiliKaldir={asiliKaldir} ilkKaynak={teknikBolge} ilkKaynakAlindi={() => { teknikBolgeYaz(null); }} />
        </div>
      )}

      {(sekme === 'teknik' || teknikKuruldu) && (
        <div className="tc-sh-metin" role="tabpanel" id="tc-sh-bolum-teknik" aria-labelledby="tc-sh-sekme-teknik" hidden={sekme !== 'teknik'}>
          <TeknikResimSekmesi urunId={urunId} kapali={!yazabilir} ac={(r, ad) => { teknikBolgeYaz({ resim: r, ad }); sekmeYaz('resim'); }} />
        </div>
      )}

      {sekme === 'video' && (
        <div className="tc-sh-metin" role="tabpanel" id="tc-sh-bolum-video" aria-labelledby="tc-sh-sekme-video">
          <VideoDuzenleyici adimlar={taslakAdimlari} adimNo={adimNo} adimSec={(i) => { const s = talimatSiralari[i]; if (s !== undefined) aktifYaz(s); }} kapali={!yazabilir}
            sahneVideosu={videoNedeni === null ? sahneVideosu : null} sahneNedeni={videoNedeni}
            ekle={(blob, ad) => medyaKoy(blob, ad, 'video')} asiliKaldir={asiliKaldir} />
        </div>
      )}

      {sekme === 'metin' && (
        <div className="tc-sh-metin" role="tabpanel" id="tc-sh-bolum-metin" aria-labelledby="tc-sh-sekme-metin">
          <p className="tc-sh-hata" role="status">{metinUyari ?? ''}</p>
          <AdimDuzenleyici adimlar={taslakAdimlari} degistir={metinDegistir} kapali={!yazabilir} />
        </div>
      )}

      <div className="tc-sh-govde" role="tabpanel" id="tc-sh-bolum-3b" aria-labelledby="tc-sh-sekme-3b" hidden={sekme !== '3b'}>
        <div className="tc-sh-sol">
          {duzenNedeni !== null && <p className="tc-sh-not tc-sh-neden" role="note">{duzenNedeni}</p>}
          <div className="tc-sh-kutu">
            {modelId === null ? <div className="tc-sh-sahne"><DurumKutusu durum="bos" mesaj="Model seçilince sahne açılır." /></div>
              : dosya.isPending ? <div className="tc-sh-sahne"><DurumKutusu durum="yukleniyor" mesaj="Model indiriliyor" /></div>
                : dosya.isError ? <div className="tc-sh-sahne"><DurumKutusu durum="hata" mesaj={hataIletisi(dosya.error, 'Model indirilemedi.')} /></div>
                  : (
                    <Suspense fallback={<div className="tc-sh-sahne"><DurumKutusu durum="yukleniyor" /></div>}>
                      <Sahne3B veri={dosya.data} bicim={modeller.find((m) => m.revizyonId === modelId)?.dosyaTuru ?? 'step'} adimlar={adimlar} aktifSira={aktif} oynuyor={oynuyor} hayalet={hayalet} baslangic={yeniden}
                        secili={adimSecili.length > 0 ? adimSecili : hareket.parcalar} etiket={`Adım ${String(adimNo + 1)} hareketi`} patlatma={patlatma / 100}
                        parcaTikla={yazabilir ? parcaTiklandi : undefined} tasima={tasima}
                        kutularAlici={(k) => { kutular.current = k; parcaSayisiYaz(k.length); }}
                        denetimAlici={(d) => { denetim.current = d; tuvalVarYaz(d !== null); }} />
                    </Suspense>
                  )}
            <div className="tc-sh-ust-yazi"><b>{`Adım ${String(adimNo + 1)} / ${String(talimatSiralari.length)}`}</b>{talimatAdimi && talimatAdimi.baslik.trim() !== '' ? ` · ${talimatAdimi.baslik}` : ''}</div>
            <div className="tc-sh-alt-yazi">
              <Dugme simge={oynuyor ? 'pause' : 'play'} onClick={() => { oynuyorYaz(!oynuyor); }}>{oynuyor ? 'Durdur' : 'Oynat'}</Dugme>
              <Dugme simge="rotate" onClick={() => { yenidenYaz((n) => n + 1); oynuyorYaz(true); }}>Yeniden</Dugme>
              <Dugme simge="eye" aria-pressed={hayalet} onClick={() => { hayaletYaz(!hayalet); }}>Sonrakiler soluk</Dugme>
              <Dugme simge="camera" className="tc-sh-duzen" disabled={resimNedeni !== null || resim !== 'yok'} yukleniyor={resim !== 'yok'} title={resimNedeni ?? undefined} onClick={resimAl}>Resim al</Dugme>
              <label className="tc-sh-patlat">
                <span>Patlatma <b>{`%${String(patlatma)}`}</b></span>
                <input type="range" min={0} max={100} step={5} value={patlatma} aria-valuetext={`%${String(patlatma)}, yalnız görünüm`}
                  onChange={(e) => { patlatmaYaz(Number(e.target.value)); }} />
                <span className="tc-sh-not">Yalnız görünüm, kaydedilmez</span>
              </label>
              <span className="tc-sh-not tc-sh-duzen">{tasima === null
                ? 'Sürükle: döndür · tekerlek: yakınlaş · tıkla: adımda olmayan parçayı adıma ekle, adımdakini seç'
                : 'Oku tutup sürükle: parçanın giriş noktası · boş yeri sürükle: döndür · tekerlek: yakınlaş'}</span>
            </div>
            {yazabilir && (
              <form className="tc-sh-duzen tc-sh-komut" onSubmit={komutUygula} aria-label="Komut">
                <label className="tc-sh-komut-girdi">
                  <span className="tc-sh-not">Komut</span>
                  <input type="text" value={komut} onChange={(e) => { komutYaz(e.target.value); }} placeholder="parça 3 yukarı 20" autoComplete="off" spellCheck={false} />
                </label>
                <Dugme type="submit" disabled={komut.trim() === ''}>Uygula</Dugme>
                <Dugme simge="rotate" disabled={gecmis.length === 0} onClick={() => { if (geriAl()) sonucYaz({ tamam: true, ileti: 'Son değişiklik geri alındı.' }); }}>Geri al</Dugme>
              </form>
            )}
            <p className={sonuc?.tamam === false ? 'tc-sh-hata' : 'tc-sh-not'} role="status" aria-live="polite">{sonuc?.ileti ?? ''}</p>
            {yazabilir && (
              <details className="tc-sh-duzen tc-sh-ornek">
                <summary>Komut örnekleri</summary>
                <p className="tc-sh-not">{`${KOMUT_ORNEKLERI.join(' · ')}. Türkçe harf şart değil. Yönler modelin eksenine göredir: yukarı +Z, sağa +X, ileri +Y.`}</p>
              </details>
            )}
          </div>
          <div ref={seritRef} className="tc-sh-serit" role="list" aria-label="Talimat adımları">
            {taslakAdimlari.map((t, i) => {
              const sira = i + 1;
              const h = adimlar.find((a) => a.sira === sira)?.hareket ?? null;
              const n = h?.parcalar.length ?? 0;
              return (
                <div key={t.anahtar} role="listitem" className="tc-sh-kart-yeri">
                  <button type="button" className="tc-sh-kart" aria-current={sira === aktif} onClick={() => { aktifYaz(sira); }}>
                    <span className="tc-sh-kart-no"><span>{`ADIM ${String(i + 1)}`}</span>{h && n > 0 && <span>{`${sayi(h.sureSn)} sn`}</span>}</span>
                    <span className="tc-sh-kart-ad">{t.baslik.trim() === '' ? 'Başlıksız adım' : t.baslik}</span>
                    <span className="tc-sh-kart-alt"><Simge ad="cube" boyut="k" />{n > 0 && h ? `${String(n)} parça · ${h.yon}` : 'hareket yok'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="tc-sh-panel tc-sh-duzen" aria-label={`Adım ${String(adimNo + 1)} hareketi`}>
          <h3><Simge ad="cube" />{`Adım ${String(adimNo + 1)} hareketi`}</h3>
          <div className="tc-sh-alan">
            <span>{`Bu adımın parçaları (${String(hareket.parcalar.length)})`}</span>
            {parcaSayisi === 0 ? <span className="tc-sh-not">Model açılınca parçalar listelenir.</span> : (
              <ul className="tc-sh-parcalar" aria-label="Modelin parçaları">
                {Array.from({ length: parcaSayisi }, (_, p) => {
                  const baskaAdim = adimlar.find((a) => a.sira !== aktif && a.hareket.parcalar.includes(p));
                  const icinde = hareket.parcalar.includes(p);
                  const v = icinde && kipParca ? kaymaOzeti(hareket, [p]) : null;
                  return (
                    <li key={p} className={adimSecili.includes(p) ? 'tc-sh-parca-secili' : undefined}>
                      <IsaretKutusu etiket={`Parça ${String(p + 1)}`} checked={icinde} onChange={() => { if (icinde) adimdanCikar(p); else parcaTiklandi(p); }} />
                      <span className="tc-sh-not">
                        {baskaAdim ? `${String(talimatSiralari.indexOf(baskaAdim.sira) + 1)}. adımda` : v ? `X ${mmYazi(v.x ?? 0)} · Y ${mmYazi(v.y ?? 0)} · Z ${mmYazi(v.z ?? 0)} mm` : ''}
                      </span>
                      {icinde && (
                        <button type="button" className="tc-sh-sec" aria-pressed={adimSecili.includes(p)} onClick={() => { parcaTiklandi(p); }}>
                          {adimSecili.includes(p) ? 'Seçili' : 'Seç'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <span className="tc-sh-not">Kutu: parça bu adımda girer. Seç: hareketini değiştir (sahnede tıklamak da seçer).</span>
          </div>
          {beklenen.has(aktif) && hareket.parcalar.length < (beklenen.get(aktif) ?? 0) && (
            <p className="tc-sh-not" role="status">{`Şablon bu adım için ${String(beklenen.get(aktif))} parça bekliyor; şimdi ${String(hareket.parcalar.length)} seçili.`}</p>
          )}
          {parcasiz && <p className="tc-sh-not tc-sh-uyari" role="status">Hareket için önce bu adıma parça ekleyin: listeden kutuyu işaretleyin ya da sahnede parçaya tıklayın.</p>}
          <div className="tc-sh-kip" role="group" aria-label="Hareket türü">
            <button type="button" aria-pressed={!kipParca} onClick={() => { kipSec(false); }}>Hepsi tek yönden</button>
            <button type="button" aria-pressed={kipParca} onClick={() => { kipSec(true); }}>Parça parça</button>
          </div>
          {kipParca && (
            <div className="tc-sh-alan">
              <span>{adimSecili.length === 0 ? 'Önce listeden ya da sahneden parça seçin.' : `Giriş noktası (mm) · ${parcaAdlari(adimSecili)}`}</span>
              <div className="tc-sh-xyz">
                {(['x', 'y', 'z'] as const).map((e) => (
                  <label key={`${e}-${adimSecili.join(',')}-${String(ozet[e])}`}>
                    <span>{`${e.toUpperCase()} mm`}</span>
                    <input type="text" inputMode="decimal" disabled={adimSecili.length === 0} defaultValue={ozet[e] === null ? '' : mmYazi(ozet[e])}
                      placeholder={adimSecili.length > 1 && ozet[e] === null ? 'karışık' : ''}
                      onBlur={(o) => { eksenYaz(e, o.target); }} onKeyDown={(o) => { if (o.key === 'Enter') eksenYaz(e, o.currentTarget); }} />
                  </label>
                ))}
              </div>
              <p className={eksenIleti?.tamam === false ? 'tc-sh-hata' : 'tc-sh-not'} role="status">{eksenIleti?.ileti ?? ''}</p>
              <span className="tc-sh-not">Yazılan değer seçili bütün parçalara gider; "karışık" alana dokunulmazsa korunur. Parça yerinden bu noktaya gelir. Tek parça seçiliyken sahnedeki okla da sürüklenir.</span>
            </div>
          )}
          {!kipParca && (<>
          <div className="tc-sh-alan">
            <span>Giriş yönü</span>
            <div className="tc-sh-yonler">
              {SAHNE_YONLERI.map((y) => (
                <button key={y} type="button" aria-pressed={hareket.yon === y} disabled={parcasiz} onClick={() => { yaz({ yon: y }); }}>{y}</button>
              ))}
            </div>
          </div>
          <label className="tc-sh-alan">
            <span>Mesafe <b>{`${String(Math.round(hareket.mesafeMm))} mm`}</b></span>
            <input type="range" min={0} max={Math.min(SAHNE_SINIRI.mesafeMm, 500)} step={5} value={hareket.mesafeMm} aria-valuetext={`${String(Math.round(hareket.mesafeMm))} mm`}
              disabled={parcasiz} onChange={(e) => { yaz({ mesafeMm: Number(e.target.value) }); }} />
          </label>
          </>)}
          <label className="tc-sh-alan">
            <span>Süre <b>{`${sayi(hareket.sureSn)} sn`}</b></span>
            <input type="range" min={SAHNE_SINIRI.sureSnAlt} max={6} step={0.1} value={hareket.sureSn} aria-valuetext={`${sayi(hareket.sureSn)} sn`}
              disabled={parcasiz} onChange={(e) => { yaz({ sureSn: Number(e.target.value) }); }} />
          </label>
          <IsaretKutusu etiket="Parçalar sırayla girsin (cıvata 1-2-3-4)" checked={hareket.sirali} disabled={hareket.parcalar.length < 2}
            onChange={(e) => { yaz({ sirali: e.target.checked }); }} />
          <div className="tc-sh-araclar">
            <Dugme simge="camera" onClick={aciyiKaydet}>{hareket.kamera ? 'Açıyı güncelle' : 'Bu açıyı adıma kaydet'}</Dugme>
            {hareket.kamera && <Dugme onClick={() => { yaz({ kamera: null }); }}>Açıyı kaldır</Dugme>}
          </div>
          <div className="tc-sh-alan">
            <span>Adım videosu</span>
            <Dugme simge="camera" disabled={videoNedeni !== null || video !== 'yok'} yukleniyor={video !== 'yok'} onClick={videoKaydet}>
              {video === 'kayit' ? 'Kaydediliyor…' : video === 'yukleme' ? 'Yükleniyor…' : 'Video al, adıma ekle'}
            </Dugme>
            <span className="tc-sh-not">{videoNedeni ?? 'Zayıf terminal için: adımın bir turu MP4 olarak taslağın bu adımına eklenir.'}</span>
          </div>
          <div className="tc-sh-araclar">
            <Dugme simge="chev-left" disabled={adimNo <= 0} onClick={() => { git(-1); }}>Önceki adım</Dugme>
            <Dugme simge="chev-right" disabled={adimNo >= talimatSiralari.length - 1} onClick={() => { git(1); }}>Sonraki adım</Dugme>
          </div>
          {talimatAdimi && <p className="tc-sh-not">{`Metin: ${talimatAdimi.metin.trim() === '' ? 'yok' : talimatAdimi.metin} · Metin ve kontrol sekmesinden değişir.`}</p>}
        </aside>
      </div>

      <div className="tc-sh-alt">
        {yazabilir && <p className="tc-sh-not tc-sh-dar">3B hareket telefonda yalnız izlenir; metin, kontrol ve medya burada da düzenlenir.</p>}
        {yazabilir && kayda.length === 0 && <p className="tc-sh-not tc-sh-duzen">3B hareketi olmayan taslak sahnesiz kaydedilir.</p>}
      </div>
      <OnayPenceresi acik={yayinOnayi} baslik="Talimat yayınlansın mı?" onayMetni="Kaydet ve yayınla" onayla={kaydetVeYayinla} vazgec={() => { yayinOnayiYaz(false); }}>
        <p>{`Taslak kaydedilir ve ${String((yayindaki ?? 0) + 1)}. sürüm olarak yayınlanır. Yeni açılan emirler bu sürümü alır; açık emirler kendi sürümünde kalır.`}</p>
      </OnayPenceresi>
      <Pencere acik={onizleme} tur="tam" kapat={() => { onizlemeYaz(false); }} baslik={`OP ${String(opNo)} · Operatör ne görecek`}
        alt={<div className="tc-sh-araclar tc-sh-sag"><Dugme tur="birincil" simge="x" onClick={() => { onizlemeYaz(false); }}>Stüdyoya dön</Dugme></div>}>
        <OperatorOnizlemesi adres={onizlemeAdresi} adimlar={taslakAdimlari.map((a) => ({ ...girdiyeCevir(a), medya: a.medya }))} />
      </Pencere>
      {altYeri && createPortal(<>
        {hata !== null && <p className="tc-sh-hata" role="alert">{hata}</p>}
        {yazabilir && kaydetNedeni !== null && <p className="tc-sh-hata" role="alert">{kaydetNedeni}</p>}
        <div className="tc-sh-araclar tc-sh-sag">
          {yazabilir && <span className="tc-sh-not tc-sh-otomatik" role="status">{kirli ? 'Değişiklik var · 1 dk içinde kendiliğinden kaydedilir' : kayitAni !== null ? `Taslak kaydedildi ${new Date(kayitAni).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>}
          <Dugme onClick={() => { if (kirli) hataYaz('Kaydedilmemiş değişiklik var: önce Taslağı kaydet ya da pencerenin kapatma düğmesiyle kaydetmeden çıkın.'); else kapat(); }}>Kapat</Dugme>
          <Dugme simge="eye" disabled={taslakAdimlari.length === 0} onClick={() => { onizlemeYaz(true); }}>Operatör ne görecek</Dugme>
          {yazabilir && (
            <>
              <Dugme simge="check" disabled={kaydetNedeni !== null || !kirli || talimatKomutu.isPending} yukleniyor={talimatKomutu.isPending && !yayin} onClick={taslagiKaydet}>
                Taslağı kaydet
              </Dugme>
              <Dugme tur="birincil" simge="upload" disabled={kaydetNedeni !== null || (taslakSurum === null && !kirli) || talimatKomutu.isPending} yukleniyor={yayin}
                onClick={() => { yayinOnayiYaz(true); }}>
                Kaydet ve yayınla
              </Dugme>
            </>
          )}
        </div>
      </>, altYeri)}
    </div>
  );
}
