import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import type { SahneAdimi, TalimatlarCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Pencere, Secim, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { dosyaYukle, MontajOynatici as Sahne3B, type SahneDenetimi } from '../../../belge-merkezi/disari.ts';
import { anahtarlar as talimatAnahtarlari, talimatYolu, useSablon, useTalimatKomutu } from '../sartnameler/veri.ts';
import type { ParcaKutusu } from './kurallar.ts';
import { donguSuresi, hareketYaz, kaydedilecekler, kaymaEkle, kaymaOzeti, kaymaYaz, parcaParcaMi, SAHNE_SINIRI, SAHNE_YONLERI, parcaDegistir, sablonHareketiUygula, type Eksen, type SablonUygulamaOzeti, sahneEksigi, sahneOner, tekYoneDon, VARSAYILAN_HAREKET } from './kurallar.ts';
import { KOMUT_ORNEKLERI, kaymaSonucu, komutCoz, parcaAdlari, secimParcalari } from './komut.ts';
import { useModelDosyasi, useSahneKaydet, useSahneler, useUrunModelleri } from './veri.ts';
import { medyaliTaslak, tuvalKaydet, tuvalResmi, videoDesteklenirMi, videoluTaslak } from './video.ts';
import './sahne.css';

// 3B Adım Stüdyosu (3209 a, "A Adım şeridi"): yayındaki talimat sürümünün adımlarına montaj modelinden parça, giriş yönü, mesafe ve süre
// bağlanır. Kayıt yeni sahne sürümüdür (yalnız eklenir); talimat metni ve kontrol noktaları bugünkü talimat düzenleyicisinde kalır.
// Telefonda yalnız izlenir: düzenleme denetimleri dar ekranda gizlidir (Arayüz K3).
// 3846 dilim 1 (Talimat Stüdyosu A): parça başına kayma ("parça parça"), seçim, patlatma (yalnız görünüm), komut satırı, geri al ve
// sahneden resim. Seçim kayda girmez: sahnede tıklanan parça adımda değilse adıma girer, adımdaysa seçilir ya da seçimden çıkar.
type Surum = TalimatlarCevabi['surumler'][number];

const GECMIS_SINIRI = 50;
const sayi = (x: number, h = 1): string => x.toLocaleString('tr-TR', { minimumFractionDigits: h, maximumFractionDigits: h });
// Kayma alanı ve listesi aynı biçimde yazar: "12,5" (gruplama yok, alana yazılan değer geri okunabilsin).
const mmYazi = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 1, useGrouping: false });

export function Studyo({ urunId, opNo, revizyonId, talimat, yazabilir, kapat }: {
  urunId: number; opNo: number; revizyonId: number | null; talimat: Surum; yazabilir: boolean; kapat: () => void;
}) {
  const sahneler = useSahneler(urunId, opNo, revizyonId);
  const modeller = useUrunModelleri(urunId);
  const kayitli = sahneler.data?.sahneler.find((s) => s.talimatSurum === talimat.surum) ?? null;
  // Bu sürümün sahnesi yoksa önceki sürümün son sahnesinden başlanır (talimat yeniden yayınlanınca sahne kaybolmasın); kayıt yine bu sürüme gider.
  const onceki = kayitli === null ? (sahneler.data?.sahneler.find((s) => s.talimatSurum < talimat.surum) ?? null) : null;
  const yukleniyor = sahneler.isPending || modeller.isPending;
  return (
    <Pencere acik tur="tam" kapat={kapat} baslik={`OP ${String(opNo)} · 3B adım stüdyosu · talimat sürüm ${String(talimat.surum)}`}>
      {yukleniyor ? <DurumKutusu durum="yukleniyor" mesaj="Sahne ve modeller okunuyor" />
        : sahneler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sahneler.error, 'Sahne okunamadı.')} yenile={() => { void sahneler.refetch(); }} />
          : (
            <StudyoGovdesi key={`${String(kayitli?.sahneSurum ?? 0)}`} yazabilir={yazabilir} urunId={urunId} opNo={opNo} revizyonId={revizyonId} talimat={talimat} kapat={kapat}
              kayitliSurum={kayitli?.sahneSurum ?? null} ilkAdimlar={(kayitli ?? onceki)?.adimlar ?? []} ilkModel={(kayitli ?? onceki)?.modelRevizyonId ?? null}
              oncekidenMi={onceki !== null} modeller={modeller.data ?? []} modelHatasi={modeller.isError ? hataIletisi(modeller.error, 'Modeller okunamadı.') : null} />
          )}
    </Pencere>
  );
}

function StudyoGovdesi({ yazabilir, urunId, opNo, revizyonId, talimat, kapat, kayitliSurum, ilkAdimlar, ilkModel, oncekidenMi, modeller, modelHatasi }: {
  yazabilir: boolean; urunId: number; opNo: number; revizyonId: number | null; talimat: Surum; kapat: () => void; kayitliSurum: number | null; ilkAdimlar: readonly SahneAdimi[];
  ilkModel: number | null; oncekidenMi: boolean; modeller: readonly GeometriModelSatiri[];
  modelHatasi: string | null;
}) {
  const kaydet = useSahneKaydet(urunId, revizyonId);
  const { bildir } = useBildirim();
  const talimatSiralari = useMemo(() => talimat.adimlar.map((a) => a.sira), [talimat.adimlar]);
  const [adimlar, adimlarYaz] = useState<SahneAdimi[]>(() => ilkAdimlar.filter((a) => talimatSiralari.includes(a.sira)));
  const [modelId, modelYaz] = useState<number | null>(ilkModel ?? modeller[0]?.revizyonId ?? null);
  const [aktif, aktifYaz] = useState<number>(talimatSiralari[0] ?? 1);
  const [oynuyor, oynuyorYaz] = useState(() => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [hayalet, hayaletYaz] = useState(true);
  const [yeniden, yenidenYaz] = useState(0);
  const [kirli, kirliYaz] = useState(oncekidenMi);
  const [hata, hataYaz] = useState<string | null>(null);
  const kutular = useRef<ParcaKutusu[]>([]);
  const [parcaSayisi, parcaSayisiYaz] = useState(0);
  const denetim = useRef<SahneDenetimi | null>(null);
  const [tuvalVar, tuvalVarYaz] = useState(false);
  const [video, videoYaz] = useState<'yok' | 'kayit' | 'yukleme'>('yok');
  const istemci = useQueryClient();
  const talimatKomutu = useTalimatKomutu(urunId, revizyonId);
  const dosya = useModelDosyasi(modelId);
  const seritRef = useRef<HTMLDivElement>(null);
  // Dar ekranda şerit yatay kayar; Önceki/Sonraki ile seçilen adım görünür kalsın.
  useEffect(() => { seritRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); }, [aktif]);
  // 3646: talimat bir şablondan kopyalandıysa şablonun 3B hareketleri adımlara uygulanabilir; parçalar yine elle seçilir.
  const sablon = useSablon(talimat.koken?.sablon.id ?? null);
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
  const eksenYaz = (e: Eksen, deger: string) => {
    const mm = Number(deger.replace(',', '.'));
    if (deger.trim() === '' || !Number.isFinite(mm) || adimSecili.length === 0) return;
    if (ozet[e] !== null && Math.abs((ozet[e] ?? 0) - mm) < 0.05) return;
    degistir(kaymaYaz(adimlar, aktif, adimSecili, e, mm));
    sonucYaz({ tamam: true, ileti: `${parcaAdlari(adimSecili)}: ${e.toUpperCase()} = ${mmYazi(Math.round(Math.max(-SAHNE_SINIRI.mesafeMm, Math.min(SAHNE_SINIRI.mesafeMm, mm)) * 10) / 10)} mm.` });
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
  const talimatAdimi = talimat.adimlar[adimNo];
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
  const surumFarki = talimat.koken !== null && sablon.data !== undefined && sablon.data.sablon.surum !== talimat.koken.surum;
  const uygula = (r: SablonUygulamaOzeti) => {
    degistir(r.adimlar);
    beklenenYaz(r.beklenen);
    uygulamaOnayiYaz(null);
    bildir('tamam', `${talimat.koken?.sablon.kod ?? 'Şablon'} şablonunun hareketi ${String(r.uygulanan)} adıma uygulandı. Kamera açısı değişmedi; giren parçaları sahneden seçin, sonra kaydedin.`);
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
  const sahneyiKaydet = () => {
    if (modelId === null) return;
    hataYaz(null);
    kaydet.mutateAsync({ opNo, talimatSurum: talimat.surum, okunanSahneSurum: kayitliSurum, modelRevizyonId: modelId, adimlar: kayda })
      .then(() => { bildir('tamam', `OP ${String(opNo)} sahnesi kaydedildi (sürüm ${String((kayitliSurum ?? 0) + 1)}). Bu talimat sürümünü alan emirlerde görünür.`); kapat(); })
      .catch((h: unknown) => { hataYaz(hataIletisi(h, 'Sahne kaydedilemedi.')); });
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
      const ozet = await dosyaYukle(new Uint8Array(await blob.arrayBuffer()), () => {});
      const liste = await istemci.fetchQuery({
        queryKey: talimatAnahtarlari.talimat(urunId, opNo, revizyonId), staleTime: 0,
        queryFn: () => api.get<TalimatlarCevabi>(talimatYolu(urunId, opNo, revizyonId)),
      });
      const t = videoluTaslak(liste, talimat.surum, adimNo, opNo, { ozet, ad: `OP${String(opNo)}-adim${String(adimNo + 1)}-3b.mp4` });
      if ('hata' in t) throw new Error(t.hata);
      await talimatKomutu.mutateAsync(t.komut);
      bildir('tamam', `Video ${String(adimNo + 1)}. adıma eklendi (talimat taslağı). Talimat yayınlanınca emre geçer; yeni sürümde sahneyi bir kez kaydedin.`);
    })().catch((h: unknown) => { hataYaz(hataIletisi(h, 'Video eklenemedi.')); }).finally(() => { videoYaz('yok'); });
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
      const ozet = await dosyaYukle(new Uint8Array(await blob.arrayBuffer()), () => {});
      const liste = await istemci.fetchQuery({
        queryKey: talimatAnahtarlari.talimat(urunId, opNo, revizyonId), staleTime: 0,
        queryFn: () => api.get<TalimatlarCevabi>(talimatYolu(urunId, opNo, revizyonId)),
      });
      const t = medyaliTaslak(liste, talimat.surum, adimNo, opNo, { ozet, ad: `OP${String(opNo)}-adim${String(adimNo + 1)}-3b.png` }, 'resim');
      if ('hata' in t) throw new Error(t.hata);
      await talimatKomutu.mutateAsync(t.komut);
      sonucYaz({ tamam: true, ileti: `Resim ${String(adimNo + 1)}. adıma eklendi (talimat taslağı). Kaldırmak için talimat düzenleyicisini açın.` });
    })().catch((h: unknown) => { sonucYaz({ tamam: false, ileti: hataIletisi(h, 'Resim eklenemedi.') }); }).finally(() => { resimYaz('yok'); });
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

  const durum = [kayitliSurum === null ? 'kayıtlı sahne yok' : `sahne sürüm ${String(kayitliSurum)}`, kirli ? 'kaydedilmemiş değişiklik var' : null].filter(Boolean).join(' · ');
  return (
    <div className={yazabilir ? 'tc-sh-studyo' : 'tc-sh-studyo tc-sh-salt'}>
      <div className="tc-sh-ust">
        <div className="tc-sh-model">
          {modeller.length > 0
            ? <Secim etiket="Montaj modeli" value={modelId === null ? '' : String(modelId)} onChange={(e) => { modelYaz(Number(e.target.value)); kirliYaz(true); }}
              secenekler={modeller.map((m) => ({ deger: String(m.revizyonId), baslik: `${m.belgeAdi} · rev ${m.revKodu ?? m.harf}` }))} />
            : <p className="tc-sh-not">{modelHatasi ?? 'Bu ürünün Belge Merkezi\'nde yayında 3B modeli yok. Önce montaj STEP dosyasını ürüne bağlayın.'}</p>}
        </div>
        <p className="tc-sh-not">{oncekidenMi ? `Sürüm ${String(talimat.surum)} için sahne yok; önceki sürümün sahnesinden başlandı. ${durum}` : durum}</p>
        <div className="tc-sh-duzen tc-sh-araclar">
          <Dugme simge="bolt" disabled={parcaSayisi === 0} onClick={oner}>Sırayı ve yönü öner</Dugme>
          {talimat.koken !== null && (
            <span className="tc-sh-duzen">
              <Dugme simge="cube" disabled={!sablonHareketli} yukleniyor={sablon.isPending} onClick={sablonuUygula}
                title={sablonHareketli ? undefined : 'Bu şablonda 3B hareket tanımlı değil'}>{`Şablondan uygula (${talimat.koken.sablon.kod})`}</Dugme>
              {sablon.isSuccess && !sablonHareketli && <span className="tc-sh-not">Bu şablonda 3B hareket tanımlı değil.</span>}
            </span>
          )}
        </div>
        {uygulamaOnayi !== null && talimat.koken !== null && (
          <div className="tc-sh-duzen tc-sh-alan" role="group" aria-label="Şablon uygulama özeti">
            <p className="tc-sh-not">
              {`Şablonda ${String(uygulamaOnayi.hareketli)} hareketli adım var; ${String(uygulamaOnayi.uygulanan)} adıma uygulanacak, talimatta ${String(talimatSiralari.length)} adım var.`}
              {uygulamaOnayi.atlanan > 0 ? ` ${String(uygulamaOnayi.atlanan)} hareketli şablon adımının talimatta karşılığı yok, atlanacak.` : ''}
              {uygulamaOnayi.degisen.length > 0 ? ` Şu adımların şimdiki yön, mesafe ya da süresi değişecek: ${uygulamaOnayi.degisen.map((s) => String(talimatSiralari.indexOf(s) + 1)).join(', ')}.` : ''}
              {surumFarki ? ` Talimat şablonun ${String(talimat.koken.surum)}. sürümünden kopyalandı; şablonun güncel sürümü ${String(sablon.data?.sablon.surum ?? 0)}.` : ''}
              {' Kamera açısı değişmez. Uygulamayı kaydetmeden geri almak için stüdyoyu kapatın.'}
            </p>
            <div className="tc-sh-araclar">
              <Dugme tur="birincil" onClick={() => { uygula(uygulamaOnayi); }}>Hareketleri uygula</Dugme>
              <Dugme onClick={() => { uygulamaOnayiYaz(null); }}>Vazgeç</Dugme>
            </div>
          </div>
        )}
      </div>

      <div className="tc-sh-govde">
        <div className="tc-sh-sol">
          <div className="tc-sh-kutu">
            {modelId === null ? <div className="tc-sh-sahne"><DurumKutusu durum="bos" mesaj="Model seçilince sahne açılır." /></div>
              : dosya.isPending ? <div className="tc-sh-sahne"><DurumKutusu durum="yukleniyor" mesaj="Model indiriliyor" /></div>
                : dosya.isError ? <div className="tc-sh-sahne"><DurumKutusu durum="hata" mesaj={hataIletisi(dosya.error, 'Model indirilemedi.')} /></div>
                  : (
                    <Suspense fallback={<div className="tc-sh-sahne"><DurumKutusu durum="yukleniyor" /></div>}>
                      <Sahne3B veri={dosya.data} bicim={modeller.find((m) => m.revizyonId === modelId)?.dosyaTuru ?? 'step'} adimlar={adimlar} aktifSira={aktif} oynuyor={oynuyor} hayalet={hayalet} baslangic={yeniden}
                        secili={adimSecili.length > 0 ? adimSecili : hareket.parcalar} etiket={`Adım ${String(adimNo + 1)} hareketi`} patlatma={patlatma / 100}
                        parcaTikla={yazabilir ? parcaTiklandi : undefined}
                        kutularAlici={(k) => { kutular.current = k; parcaSayisiYaz(k.length); }}
                        denetimAlici={(d) => { denetim.current = d; tuvalVarYaz(d !== null); }} />
                    </Suspense>
                  )}
            <div className="tc-sh-ust-yazi"><b>{`Adım ${String(adimNo + 1)} / ${String(talimatSiralari.length)}`}</b>{talimatAdimi ? ` · ${talimatAdimi.baslik}` : ''}</div>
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
              <span className="tc-sh-not tc-sh-duzen">Sürükle: döndür · tekerlek: yakınlaş · tıkla: adımda olmayan parçayı adıma ekle, adımdakini seç</span>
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
            {talimat.adimlar.map((t, i) => {
              const h = adimlar.find((a) => a.sira === t.sira)?.hareket ?? null;
              const n = h?.parcalar.length ?? 0;
              return (
                <div key={t.sira} role="listitem" className="tc-sh-kart-yeri">
                  <button type="button" className="tc-sh-kart" aria-current={t.sira === aktif} onClick={() => { aktifYaz(t.sira); }}>
                    <span className="tc-sh-kart-no"><span>{`ADIM ${String(i + 1)}`}</span>{h && n > 0 && <span>{`${sayi(h.sureSn)} sn`}</span>}</span>
                    <span className="tc-sh-kart-ad">{t.baslik}</span>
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
                      onBlur={(o) => { eksenYaz(e, o.target.value); }} onKeyDown={(o) => { if (o.key === 'Enter') eksenYaz(e, o.currentTarget.value); }} />
                  </label>
                ))}
              </div>
              <span className="tc-sh-not">Yazılan değer seçili bütün parçalara gider; "karışık" alana dokunulmazsa korunur. Parça yerinden bu noktaya gelir.</span>
            </div>
          )}
          {!kipParca && (<>
          <div className="tc-sh-alan">
            <span>Giriş yönü</span>
            <div className="tc-sh-yonler">
              {SAHNE_YONLERI.map((y) => (
                <button key={y} type="button" aria-pressed={hareket.yon === y} onClick={() => { yaz({ yon: y }); }}>{y}</button>
              ))}
            </div>
          </div>
          <label className="tc-sh-alan">
            <span>Mesafe <b>{`${String(Math.round(hareket.mesafeMm))} mm`}</b></span>
            <input type="range" min={0} max={Math.min(SAHNE_SINIRI.mesafeMm, 500)} step={5} value={hareket.mesafeMm} aria-valuetext={`${String(Math.round(hareket.mesafeMm))} mm`}
              onChange={(e) => { yaz({ mesafeMm: Number(e.target.value) }); }} />
          </label>
          </>)}
          <label className="tc-sh-alan">
            <span>Süre <b>{`${sayi(hareket.sureSn)} sn`}</b></span>
            <input type="range" min={SAHNE_SINIRI.sureSnAlt} max={6} step={0.1} value={hareket.sureSn} aria-valuetext={`${sayi(hareket.sureSn)} sn`}
              onChange={(e) => { yaz({ sureSn: Number(e.target.value) }); }} />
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
              {video === 'kayit' ? 'Kaydediliyor…' : video === 'yukleme' ? 'Yükleniyor…' : 'Videoyu kaydet, talimata ekle'}
            </Dugme>
            <span className="tc-sh-not">{videoNedeni ?? 'Zayıf terminal için: adımın bir turu MP4 olarak talimat taslağına eklenir.'}</span>
          </div>
          <div className="tc-sh-araclar">
            <Dugme simge="chev-left" disabled={adimNo <= 0} onClick={() => { git(-1); }}>Önceki adım</Dugme>
            <Dugme simge="chev-right" disabled={adimNo >= talimatSiralari.length - 1} onClick={() => { git(1); }}>Sonraki adım</Dugme>
          </div>
          {talimatAdimi && <p className="tc-sh-not">{`Kontrol noktası ve metin talimatta kalır: ${talimatAdimi.metin ?? 'metin yok'}`}</p>}
        </aside>
      </div>

      <div className="tc-sh-alt">
        {eksik !== null && <p className="tc-sh-hata" role="alert">{eksik}</p>}
        {hata !== null && <p className="tc-sh-hata" role="alert">{hata}</p>}
        {yazabilir && <p className="tc-sh-not tc-sh-dar">Sahne telefonda yalnız izlenir; düzenleme masaüstündedir.</p>}
        <div className="tc-sh-araclar tc-sh-sag">
          <Dugme onClick={kapat}>Kapat</Dugme>
          <span className="tc-sh-duzen">
            <Dugme tur="birincil" simge="check" disabled={modelId === null || eksik !== null || kayda.length === 0 || !kirli} yukleniyor={kaydet.isPending} onClick={sahneyiKaydet}>
              {`Sahneyi kaydet (sürüm ${String((kayitliSurum ?? 0) + 1)})`}
            </Dugme>
          </span>
        </div>
        {kayda.length === 0 && <p className="tc-sh-not tc-sh-duzen">Kaydetmek için en az bir adıma parça bağlayın.</p>}
      </div>
    </div>
  );
}
