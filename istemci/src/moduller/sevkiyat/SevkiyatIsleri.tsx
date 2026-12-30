// Sevkiyat işleri (5104): giden, dönen, alınan ve elle girilen bütün işler tek tabloda; araç, yük, sevki yapan ve isteyen aynı satırda.
// Yetki ve aşama sunucudadır; düğme yalnız işlemi olana görünür. Satır sahibi modülce serbest bırakılır, plan onayıyla depoya düşer
// (3348 a), depo çıkışı ya da kabulü yapar ve stok orada oynar.
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { SEVK_FORMU_KALEM_EN_COK } from '#paylasilan/sevkiyat-is.ts';
import type { SevkiyatIsi, Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import {
  Dugme, DurumKutusu, FazlaRozeti, FiltreCipleri, Menu, OnayPenceresi, Rozet, SayfaBasligi, Simge, Tablo, useBildirim, useIzgaraListesi, type MenuOgesi, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { bugun as bugunGetir, gunKaydir, miktarMetni } from './bicim.ts';
import { aracaVerilmez, durakMetni, verilecekGun } from './arac-paneli.ts';
import { AracaVerPenceresi } from './AracaVerPenceresi.tsx';
import { DigerPenceresi } from './DigerPenceresi.tsx';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { DonusPenceresi } from './DonusPenceresi.tsx';
import { EksikListeler } from './EksikListeler.tsx';
import { YeniIsFormu } from './YeniIsFormu.tsx';
import { YerIsaretlePenceresi } from './YerIsaretlePenceresi.tsx';
import { useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { HaritaVeAraclar, type PanelSecimi } from './HaritaVeAraclar.tsx';
import { IsAyrintisi } from './IsAyrintisi.tsx';
import {
  adayMi, adimAdi, bitti, cipSayisi, cipte, durumRozeti, geciktiMi, guneAlGovdesi, gunAdi, gunNotu, gunu, ilgiliNo, isBasligi, isleriSirala, isTuru, KAYNAK, kilogramMetni, malsizMi, miktarOlcu,
  noktasiz, paletMetni, parcaAdi, parcaStatusu, saatAraligi, serbestKapaliNedeni, sevkFormuVar, sevkFormuYolu, tasimaAdi, tasimaSecilir, yeriIsaretlenecek, YER_ADI, YON_ADLARI, YON_SIMGESI, type GunCipi,
} from './isler.ts';
import { listeRozeti, useEksikListeler } from './kontrol-listesi.ts';
import { DONEMLER, donemAraligi, uzunTarih, type Donem } from './donem.ts';
import { kabulYolu, useAractanAl, useDepoCikisi, useGunPlani, useIsKomutu, useKalemKomutu, useSevkiyatIsleri, useYetki } from './veri.ts';
import './sevkiyat.css';
import './isler.css';

// Genel aramadan gelen (932 a, `?ara=<emir no>`): o emrin bütün işleri görünsün diye gün çipi ve dönem açılır.
const gelenArama = (p: URLSearchParams): string | null => p.get('ara')?.trim() || null;
// Ara genişlikte sağa sabit sütun tabloyu boğar; işlem sütunu durumun yanına gelir ki kaydırmadan basılsın.
const ARA_GENISLIK = '(min-width: 600px) and (max-width: 1024px)';
function useAraGenislik(): boolean {
  const [dar, darYaz] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(ARA_GENISLIK).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const m = window.matchMedia(ARA_GENISLIK), degisti = () => { darYaz(m.matches); };
    m.addEventListener('change', degisti);
    return () => { m.removeEventListener('change', degisti); };
  }, []);
  return dar;
}

export function SevkiyatIsleri() {
  const bugun = bugunGetir();
  const yetki = useYetki();
  const komut = useKalemKomutu();
  const isKomutu = useIsKomutu();
  const fazlaSevk = useFazlaSevkOnayi();
  const cikis = useDepoCikisi();
  const { bildir } = useBildirim();
  const yonlendir = useNavigate();
  const dar = useAraGenislik();
  const [parametreler, setParametreler] = useSearchParams();
  const gelen = gelenArama(parametreler);
  const [cip, cipYaz] = useState<GunCipi>(gelen !== null ? 'hepsi' : parametreler.get('gun') === 'geciken' ? 'geciken' : 'bugun');
  const [donem, donemYaz] = useState<Donem>(gelen === null ? 'yakin' : 'tumu');
  const [ara, araYaz] = useAdresAramasi();
  const { key: gecis } = useLocation();
  const gecisTuru = useNavigationType();
  const [acik, acikYaz] = useState<ReadonlySet<string>>(new Set());
  const aractanAl = useAractanAl();
  // Telefonda harita kapalı başlar ki iş listesi ilk ekranda kalsın.
  const [haritaAcik, haritaAcikYaz] = useState(() => !(typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 480px)').matches));
  const [secim, secimYaz] = useState<PanelSecimi>({ aracId: null, noktaId: null });
  const [verilecek, verilecekYaz] = useState<readonly SevkiyatIsi[] | null>(null);
  const [donen, donenYaz] = useState<{ tarih: string; aracId: number } | null>(null);
  const [isaretlenecek, isaretlenecekYaz] = useState<SevkiyatIsi | null>(null);
  // Kaydedilen işler tablo yenilenince sırayla açılır: önce yeri işaretlenir, sonra araç seçilir.
  const [siradaki, siradakiYaz] = useState<readonly number[]>([]);
  // İşaretlemeden önceki tablo: yenilenmeden sıradaki işe geçilirse işaretlenen yer yeniden sorulurdu.
  const [eskiVeri, eskiVeriYaz] = useState(0);
  const [diger, digerYaz] = useState<string | null>(null);
  const [birakilacak, birakilacakYaz] = useState<{ anahtarlar: string[]; tasima: Tasima; atlanan: number } | null>(null);
  const [elleAcik, elleAcikYaz] = useState(false);
  const parametreSil = (ad: string) => { setParametreler((o) => { const s = new URLSearchParams(o); s.delete(ad); return s; }, { replace: true }); };
  // Ctrl K komutu `?elle=1` yeni iş formunu açar, yalnız iş yazana (oturum gelmeden yetki boştur; sorgu bekler). Açılınca silinir.
  const elleIstegi = parametreler.get('elle') === '1';
  useEffect(() => {
    if (!elleIstegi || !yetki.isYaz) return;
    elleAcikYaz(true);
    setParametreler((o) => { const s = new URLSearchParams(o); s.delete('elle'); return s; }, { replace: true });
  }, [elleIstegi, yetki.isYaz, setParametreler]);
  // Sayfa açıkken genel aramadan yeni emir seçilirse gün ve dönem açılır. Kutuya yazılan da adrese girer (yerine yazılır); o, seçili günü değiştirmez.
  useEffect(() => {
    if (gelen === null || gecisTuru === 'REPLACE') return;
    cipYaz('hepsi'); donemYaz('tumu');
  }, [gelen, gecis, gecisTuru]);
  // 4935: kaliteye giden haber `?kontrol=eksik` ile listesi eksik teslimleri açar.
  const eksikListeler = useEksikListeler().data;
  const kontrolAcik = parametreler.get('kontrol') === 'eksik';
  const listeEksigi = (r: SevkiyatIsi) => eksikListeler?.eksikler.find((e) => (r.is !== null && e.isIdleri.includes(r.is.id)) || (r.kalemId !== null && e.kalemIdleri.includes(r.kalemId)));

  const aralik = donemAraligi(donem, bugun);
  // Gün çiplerinin sayısı seçili dönemle değişmesin diye kısa dönemler de geniş aralıkla okunur, liste ekranda daralır.
  const okunan = donem === 'tumu' ? aralik : donemAraligi('yakin', bugun);
  const sorgu = useSevkiyatIsleri(okunan[0], okunan[1]);
  const hepsi = useMemo(() => isleriSirala(sorgu.data ?? [], bugun), [sorgu.data, bugun]);
  const anahtarla = useMemo(() => new Map(hepsi.map((r) => [r.anahtar, r])), [hepsi]);
  const [bas, son] = aralik;
  const planGunu = cip === 'yarin' ? gunKaydir(bugun, 1) : bugun;
  const ciptekiler = useMemo(() => hepsi.filter((r) => cipte(r, cip, bugun, [bas, son])), [hepsi, cip, bugun, bas, son]);
  // Boş araç (yeni açılmış sefer de) listeyi süzmez: verilecek işler görünür kalır.
  const gunPlani = useGunPlani(planGunu).data;
  const suzenArac = secim.aracId !== null && gunPlani !== undefined && !(gunPlani.rotalar.find((r) => r.aracId === secim.aracId)?.ogeler ?? []).some((o) => 'isId' in o) ? null : secim.aracId;
  const gorunen = useMemo(() => ciptekiler.filter((r) => (suzenArac === null || (r.arac?.id === suzenArac && r.is?.tarih === planGunu)) && (secim.noktaId === null || r.yer?.noktaId === secim.noktaId)), [ciptekiler, suzenArac, secim.noktaId, planGunu]);
  const fazlaSayisi = cipSayisi(hepsi, 'fazla', bugun, aralik);
  useEffect(() => {
    const yeniler = hepsi.filter((r) => r.kalemId !== null && siradaki.includes(r.kalemId));
    if (siradaki.length === 0 || yeniler.length < siradaki.length || isaretlenecek !== null || sorgu.dataUpdatedAt === eskiVeri) return;
    const yersiz = yeniler.find(yeriIsaretlenecek);
    if (yersiz !== undefined && yetki.tanimYaz) { isaretlenecekYaz(yersiz); return; }
    siradakiYaz([]);
    if (yersiz !== undefined) bildir('bilgi', 'Yer haritada işaretlenince araç seçilir; işaretlemeyi nokta tanımlayabilen kişi yapar.');
    else if (yeniler.every(noktasiz)) bildir('bilgi', yetki.tanimYaz ? 'Firmanın haritada yeri kayıtlı değil; Noktalar sayfasında tanımlanınca araca verilir.'
      : 'Firmanın haritada yeri kayıtlı değil; nokta tanımlayabilen kişi yerini girince araca verilir.');
    else if (yetki.planYaz) verilecekYaz(yeniler);
  }, [hepsi, siradaki, isaretlenecek, sorgu.dataUpdatedAt, eskiVeri, yetki.tanimYaz, yetki.planYaz, bildir]);

  // 941 c: kalemi sahibi modül ve sevkiyat serbest bırakır; 956 b, 963 a: erkeni yalnız sevkiyat.onayla zorlar; 965 a: depo stok.cikis / stok.giris.
  const birakir = (r: SevkiyatIsi) => yetki.isYaz || yetki.sahip(KAYNAK[r.kaynak].islem);
  const topluBirakir = yetki.isYaz || Object.values(KAYNAK).some((k) => yetki.sahip(k.islem));
  const cikisYapar = yetki.sahip('stok.cikis');
  const kabulYapar = yetki.sahip('stok.giris');
  const etiketBasar = yetki.sahip('sayfa.etiket-merkezi');

  const hata = (h: unknown, yedek: string) => { bildir('hata', hataIletisi(h, yedek)); };
  const serbestBirak = (anahtarlar: string[], tasima: Tasima, erkenGerekce: string | null = null) => {
    komut.mutate({ tur: 'serbest-birak', govde: { anahtarlar, tasima, erkenGerekce } }, {
      onSuccess: (c) => {
        bildir('tamam', tasima === 'firma' ? `${anahtarlar.length} iş: firma taşır, depo hareketi bekliyor.` : `${anahtarlar.length} iş sevke gönderildi.`);
        for (const u of ('uyarilar' in c ? c.uyarilar : undefined) ?? []) bildir('uyari', u);
        digerYaz(null);
        birakilacakYaz(null);
      },
      onError: (h) => { hata(h, 'Sevke gönderilemedi'); birakilacakYaz(null); },
    });
  };
  // Seçimde hazır olmayan, zaten gönderilmiş ya da yetkisi olmayan satır da olabilir; yalnız gönderilebilenler gider, kalanı söylenir.
  // Birden çok iş sayısıyla sorulur: hepsi tek dokunuşla seçilebilir, taşıma ise satır satır düzeltilir.
  const topluBirak = (secilen: readonly SevkiyatIsi[], tasima: Tasima) => {
    const uygun = secilen.filter((r) => r.asama === 'hazir' && birakir(r)), atlanan = secilen.length - uygun.length;
    if (uygun.length > 1) { birakilacakYaz({ anahtarlar: uygun.map((r) => r.anahtar), tasima, atlanan }); return; }
    if (atlanan > 0) bildir(uygun.length === 0 ? 'hata' : 'uyari', `${atlanan} iş atlandı: hazır değil, zaten gönderilmiş ya da yetkiniz yok.`);
    if (uygun.length > 0) serbestBirak(uygun.map((r) => r.anahtar), tasima);
  };
  const tasimaDegistir = (r: SevkiyatIsi, tasima: Tasima) => {
    if (r.kalemId === null) return;
    komut.mutate({ tur: 'tasima', kalemId: r.kalemId, tasima }, {
      onSuccess: () => { bildir('tamam', `Taşıma: ${tasimaAdi(tasima, r.yon)}.`); digerYaz(null); },
      onError: (h) => { hata(h, 'Taşıma değiştirilemedi'); },
    });
  };
  const cikisYap = (r: SevkiyatIsi, kalemId: number) => {
    cikis.mutate(kalemId, {
      onSuccess: (c) => {
        if (c === null) return;
        bildir('tamam', `Depo çıkışı yapıldı${r.adet === null ? '' : ` · ${miktarMetni(r.adet, r.birim)}`}: ${r.kaynak === 'fason' ? `${r.firmaAd ?? 'firma'} konumuna geçti` : r.kaynak === 'elle' ? 'depodan çıktı' : 'stoktan düştü'}.`);
        for (const u of c.uyarilar ?? []) bildir('bilgi', u);
      },
      onError: (h) => { hata(h, 'Çıkış yapılamadı'); },
    });
  };
  const guneAl = async (r: SevkiyatIsi, bekleyenId: number) => {
    const govde = guneAlGovdesi(r, bugun);
    if (!govde) return;
    try {
      const c = await fazlaSevk.sor((fazlaOnayi) => isKomutu.mutateAsync({ tur: 'ise-cevir', bekleyenId, govde: { ...govde, fazlaOnayi } }));
      if (c === null) return;
      bildir('tamam', `${parcaAdi(r)} bugünün sevk planına alındı; şimdi araca verin.`);
      for (const u of c.uyarilar ?? []) bildir('uyari', u);
    } catch (h) { hata(h, 'Güne alınamadı'); }
  };

  const aractanCikar = (r: SevkiyatIsi) => {
    if (r.is === null) return;
    aractanAl.mutate({ isId: r.is.id, tarih: r.is.tarih }, { onSuccess: () => { bildir('tamam', `${isBasligi(r)} araçtan alındı; araç bekliyor.`); }, onError: (h) => { hata(h, 'Araçtan alınamadı'); } });
  };
  const formAc = (secilen: readonly SevkiyatIsi[]) => {
    const uygun = secilen.filter(sevkFormuVar), atlanan = secilen.length - uygun.length;
    if (uygun.length > SEVK_FORMU_KALEM_EN_COK) { bildir('hata', `Tek seferde en çok ${String(SEVK_FORMU_KALEM_EN_COK)} iş basılır; ${String(uygun.length)} iş seçili.`); return; }
    if (atlanan > 0) bildir(uygun.length === 0 ? 'hata' : 'uyari', `${String(atlanan)} iş atlandı: gelen, malsız, sevke gönderilmemiş ya da adedi belli olmayan işin sevk formu olmaz.`);
    if (uygun.length > 0) window.open(sevkFormuYolu(uygun.map((r) => r.kalemId)), '_blank', 'noopener');
  };
  const verilir = (r: SevkiyatIsi) => yetki.planYaz && aracaVerilmez(r, yetki.isYaz) === null;

  // Satırda sıradaki tek iş düğmesi; seyrek işler menüdedir.
  function anaEylem(r: SevkiyatIsi) {
    const { kalemId } = r;
    // Araç dönünce önce sonuç girilir, gelen mal sonra kabul edilir.
    if (r.durum === 'yolda' && yetki.isYaz && r.is !== null && r.arac !== null) return <Dugme simge="check" title="Aracın bütün işlerinin sonucu birlikte girilir" onClick={() => { donenYaz({ tarih: r.is!.tarih, aracId: r.arac!.id }); }}>Sonucu gir</Dugme>;
    if (r.asama === 'depoda' && kalemId !== null) {
      if (r.yon === 'gidis' && cikisYapar) return <Dugme tur="birincil" simge="upload" yukleniyor={cikis.isPending && cikis.variables === kalemId} title={`Stok ${r.kaynak === 'fason' ? 'fason firmasının konumuna' : 'depodan'} geçer`} onClick={() => { cikisYap(r, kalemId); }}>Çıkışı yap</Dugme>;
      if (r.yon === 'gelis' && kabulYapar) return <Dugme tur="birincil" simge="download" title={r.kaynak === 'fason-donus' ? 'Sarf, fire ve üretimden giriş' : 'Giriş fişi'} onClick={() => { void yonlendir(kabulYolu(kalemId)); }}>Kabul et</Dugme>;
      return null;
    }
    if (verilir(r) && r.arac === null) return <Dugme tur="birincil" simge="truck" onClick={() => { verilecekYaz([r]); }}>Araca ver</Dugme>;
    if (yetki.planYaz && r.durum === 'aracta') return <Dugme simge="back" yukleniyor={aractanAl.isPending && aractanAl.variables.isId === r.is?.id} onClick={() => { aractanCikar(r); }}>Araçtan al</Dugme>;
    if (yeriIsaretlenecek(r)) {
      return yetki.tanimYaz ? <Dugme tur="birincil" simge="pin" title="Haritada yeri işaretlenince araca verilir" onClick={() => { isaretlenecekYaz(r); }}>Yerini işaretle</Dugme>
        : <span className="tc-si-soluk" title="İşaretlemeyi nokta tanımlayabilen kişi yapar; sonra araca verilir">Yeri işaretlenecek</span>;
    }
    if (adayMi(r)) {
      if (!birakir(r)) return <span className="tc-si-soluk">{KAYNAK[r.kaynak].sahip} ya da sevkiyat gönderir</span>;
      const neden = serbestKapaliNedeni(r);
      return <Dugme tur="birincil" simge="route" disabled={neden !== null} title={neden ?? `${r.yon === 'gelis' ? 'Almaya' : 'Sevke'} gönder; kimin taşıyacağını sevkiyat seçer`}
        yukleniyor={komut.isPending && komut.variables.tur === 'serbest-birak' && komut.variables.govde.anahtarlar.includes(r.anahtar)} onClick={() => { serbestBirak([r.anahtar], 'biz'); }}>Sevke gönder</Dugme>;
    }
    if (!yetki.isYaz || r.tasima === 'firma' || bitti(r) || r.asama === 'bekliyor') return null;
    if (r.is !== null) return <Dugme simge="expand" onClick={() => { void yonlendir(`/sevkiyat/hafta?tarih=${r.is!.tarih}`); }}>Gününde aç</Dugme>;
    if (kalemId === null) return null;
    return guneAlGovdesi(r, bugun) !== null
      ? <Dugme tur="birincil" simge="plus" title="Bugünün sevk planına iş olarak girer" yukleniyor={isKomutu.isPending && isKomutu.variables.tur === 'ise-cevir' && isKomutu.variables.bekleyenId === kalemId} onClick={() => { void guneAl(r, kalemId); }}>Bugüne al</Dugme>
      : <Dugme simge="list" title="Sevk noktası olmayan iş, günün planındaki bekleme listesinden nokta seçilerek açılır" onClick={() => { void yonlendir('/sevkiyat/hafta?gorunum=gun'); }}>İşe çevir</Dugme>;
  }
  function digerEylemler(r: SevkiyatIsi): MenuOgesi[] {
    const l: MenuOgesi[] = [];
    if (r.durum === 'yolda' && yetki.isYaz && r.asama === 'depoda' && r.yon === 'gelis' && kabulYapar && r.kalemId !== null) l.push({ anahtar: 'kabul', baslik: 'Kabul et', simge: 'download', sec: () => { void yonlendir(kabulYolu(r.kalemId!)); } });
    if (verilir(r) && r.arac !== null) l.push({ anahtar: 'baska', baslik: 'Başka araca ver', simge: 'truck', sec: () => { verilecekYaz([r]); } });
    if (verilir(r) && r.asama === 'hazir' && birakir(r)) l.push({ anahtar: 'gonder', baslik: 'Araç seçmeden sevke gönder', simge: 'route', sec: () => { serbestBirak([r.anahtar], 'biz'); } });
    if (adayMi(r) && birakir(r)) l.push({ anahtar: 'diger', baslik: r.asama === 'hazir' ? tasimaAdi('firma', r.yon) : 'Hazır olmadan çıkar', simge: r.asama === 'hazir' ? 'minus' : 'lock', sec: () => { digerYaz(r.anahtar); } });
    if (yetki.isYaz && tasimaSecilir(r)) l.push({ anahtar: 'tasima', baslik: 'Taşımayı değiştir', simge: 'truck', sec: () => { digerYaz(r.anahtar); } });
    // EM-6 (kart 1842): müşteriye giden ürün ve elle işin koli etiketi Etiket Merkezi'nde basılır (koli sayısı orada girilir).
    if (etiketBasar && r.kalemId !== null && r.yon === 'gidis' && (r.kaynak === 'urun' || (r.kaynak === 'elle' && !malsizMi(r))) && r.asama !== 'tamamlandi') {
      l.push({ anahtar: 'etiket', baslik: 'Koli etiketi', simge: 'printer', sec: () => { void yonlendir(`/etiket-merkezi?tur=sevk-koli&id=${String(r.kalemId)}`); } });
    }
    if (r.is !== null && (!yetki.isYaz || r.asama === 'depoda' || bitti(r) || r.durum === 'yolda' || (yetki.planYaz && r.durum === 'aracta'))) l.push({ anahtar: 'gun', baslik: 'Gününde aç', simge: 'expand', sec: () => { void yonlendir(`/sevkiyat/hafta?tarih=${r.is!.tarih}`); } });
    return l;
  }
  const eylem = (r: SevkiyatIsi) => {
    const ana = anaEylem(r), ogeler = digerEylemler(r), form = sevkFormuVar(r);
    if (ana === null && ogeler.length === 0 && !form) return null;
    return (
      <span className="tc-si-eylem">
        {ana}
        <span className="tc-si-eylem-simge">
          {form && <Dugme className="tc-si-pdf" simge="file" aria-label={`${isBasligi(r)}: sevk formu PDF`} title={r.depo?.zaman == null ? 'Sevk formu PDF; depo çıkışına kadar taslak basılır' : 'Sevk formu PDF'} onClick={() => { formAc([r]); }} />}
          {ogeler.length > 0 && <Menu etiket={`${isBasligi(r)}: diğer işlemler`} ipucu="Diğer işlemler" ogeler={ogeler} />}
        </span>
      </span>
    );
  };

  const isteyen = (r: SevkiyatIsi) => (r.sonYazan === null ? null : r.sonYazan.kisiAd ?? YER_ADI[r.sonYazan.yer]);
  const yersizMetni = (r: SevkiyatIsi) => (yeriIsaretlenecek(r) ? 'Yeri işaretlenecek' : 'Sevk noktası yok');
  const yerMetni = (r: SevkiyatIsi) => (r.yer === null ? (noktasiz(r) ? yersizMetni(r) : null) : [r.yer.ad === r.firmaAd ? null : r.yer.ad, r.yer.adres].filter(Boolean).join(', ') || r.yer.ad);
  const tumSutunlar: Sutun<SevkiyatIsi>[] = [
    { anahtar: 'firma', baslik: 'İş', sabit: 'sol', sirala: true, csv: (r) => r.firmaAd ?? isTuru(r), suzgecMetni: (r) => r.firmaAd ?? 'Firma yok',
      hucre: (r) => <span className="tc-si-iki tc-si-sar">{r.firmaAd === null ? <span className="tc-si-soluk">Firma yok</span> : <b>{r.firmaAd}</b>}<small className="tc-si-tur"><Simge ad={YON_SIMGESI[r.yon]} boyut="k" />{isTuru(r)}</small></span> },
    { anahtar: 'malzeme', baslik: 'Malzeme', kartta: true, sirala: true, csv: (r) => [parcaAdi(r), parcaStatusu(r), r.malzemeAd === null ? null : r.aciklama, miktarOlcu(r)].filter(Boolean).join(' · '), suzgecMetni: (r) => [parcaAdi(r), r.malzemeAd === null ? null : r.aciklama].filter(Boolean).join(' · '),
      hucre: (r) => <span className="tc-si-iki tc-si-sar"><span>{parcaAdi(r)}</span>{parcaStatusu(r) !== null && <small>{parcaStatusu(r)}</small>}{miktarOlcu(r) !== null && <small>{miktarOlcu(r)}</small>}{r.satisSatirId != null && r.fazla !== undefined && <FazlaRozeti ozet={r.fazla} hedef={{ satisSatirId: r.satisSatirId }} ad={parcaAdi(r)} />}</span> },
    { anahtar: 'durum', baslik: 'Araç ve durum', kirilmaz: true, sirala: true, kartta: true, csv: (r) => [durumRozeti(r).ad, r.arac?.ad, r.arac?.sofor].filter(Boolean).join(' · '),
      hucre: (r) => {
        const z = durumRozeti(r), e = listeEksigi(r);
        return (
          <span className="tc-si-iki tc-si-durum">
            <span className="tc-si-tur"><Rozet ton={z.ton} {...(z.cizgi ? { gorunum: 'cizgi' as const } : {})}>{z.ad}</Rozet>{r.arac !== null && <small>{durakMetni(r.arac)}</small>}</span>
            {r.arac !== null && <span className="tc-si-tur"><Simge ad="truck" boyut="k" />{r.arac.ad}</span>}
            {r.arac?.sofor != null && <small>{r.arac.sofor}</small>}
            {r.tasima === 'firma' && r.durum !== 'tamamlandi' && <small>{tasimaAdi(r.tasima, r.yon)}</small>}
            {(r.durum === 'hazir-degil' || (r.durum === 'hazir' && r.kaynak === 'alim')) && r.ilerleme !== null && <small>{r.ilerleme}</small>}
            {r.yapilamadi !== null && r.durum !== 'tamamlandi' && <small data-gec>{r.yapilamadi.sayi} kez yapılamadı</small>}
            {r.erken !== null && <small>Erken çıkış</small>}
            {e && <small data-gec>{listeRozeti(e).metin}</small>}
          </span>
        );
      } },
    { anahtar: 'gun', baslik: 'Gün', kirilmaz: true, sirala: true, kartta: true, csv: gunu, suzgecMetni: (r) => gunAdi(gunu(r), bugun),
      hucre: (r) => <span className="tc-si-iki"><span>{r.asama === 'hazir-degil' && gunu(r) !== null ? '~' : ''}{gunAdi(gunu(r), bugun)}</span>{saatAraligi(r) !== null && <small>{saatAraligi(r)}</small>}{gunNotu(r, bugun) !== null && <small {...(geciktiMi(r, bugun) ? { 'data-gec': true } : {})}>{gunNotu(r, bugun)}</small>}</span> },
    { anahtar: 'yuk', baslik: 'Yük', hizala: 'sag', kirilmaz: true, sirala: true, csv: (r) => (r.kilogram === null ? null : Number(r.kilogram)), suzgecMetni: (r) => kilogramMetni(r) ?? 'Bilinmiyor',
      hucre: (r) => (r.kilogram === null && r.palet === null ? <span className="tc-si-soluk">Bilinmiyor</span> : <span className="tc-si-iki"><span>{kilogramMetni(r) ?? 'kg bilinmiyor'}</span>{paletMetni(r) !== null && <small>{paletMetni(r)}</small>}</span>) },
    { anahtar: 'ilgili', baslik: 'Sipariş / emir', kirilmaz: true, sirala: true, csv: (r) => [r.emirNo, r.siparisNo, adimAdi(r), r.belgeNo].filter(Boolean).join(' · ') || null,
      hucre: (r) => (ilgiliNo(r) === null ? <span className="tc-si-soluk">Siparişsiz</span> : <span className="tc-si-iki"><span className="tc-si-no">{ilgiliNo(r)}</span>{r.emirNo !== null && r.siparisNo !== null && <small className="tc-si-no">{r.siparisNo}</small>}{adimAdi(r) !== null && <small>{adimAdi(r)}</small>}</span>) },
    { anahtar: 'sevkYapan', baslik: 'Sevki yapan', kirilmaz: true, sirala: true, csv: (r) => r.depo?.kisiAd ?? null,
      hucre: (r) => (r.depo?.kisiAd == null ? null : <span className="tc-si-iki"><span>{r.depo.kisiAd}</span>{r.depo.zaman !== null && <small>{tarihSaatMetni(r.depo.zaman)}</small>}</span>) },
    { anahtar: 'yer', baslik: 'Yer', sirala: true, csv: yerMetni, hucre: (r) => (noktasiz(r) ? <span data-gec>{yersizMetni(r)}</span> : <span className="tc-si-iki tc-si-sar">{yerMetni(r)}</span>) },
    { anahtar: 'tur', baslik: 'İş türü', kirilmaz: true, sirala: true, csv: isTuru, hucre: isTuru },
    { anahtar: 'yon', baslik: 'Yön', kirilmaz: true, sirala: true, csv: (r) => YON_ADLARI[r.yon], hucre: (r) => YON_ADLARI[r.yon] },
    { anahtar: 'isteyen', baslik: 'İsteyen', kirilmaz: true, sirala: true, csv: isteyen, hucre: isteyen },
    { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: eylem },
  ];
  const { sabit: _sabit, ...ortadaIslem } = tumSutunlar.at(-1)!;
  const sutunlar = dar ? [tumSutunlar[0]!, tumSutunlar[2]!, ortadaIslem, tumSutunlar[1]!, ...tumSutunlar.slice(3, -1)] : tumSutunlar;
  const izgara = useIzgaraListesi<SevkiyatIsi>({
    anahtar: dar ? 'sevkiyat-isleri-dar' : 'sevkiyat-isleri', sutunlar, satirlar: gorunen, degerListesi: true,
    arama: { etiket: 'Sevkiyat işlerinde ara', yerTutucu: 'Firma, malzeme, sipariş, emir, araç', deger: ara, degistir: araYaz },
  });
  const bagliAc = (b: SevkiyatIsi) => { izgara.suzgeciTemizle(); cipYaz('hepsi'); donemYaz('tumu'); araYaz(ilgiliNo(b) ?? ''); acikYaz(new Set([b.anahtar])); };

  const bitenSayisi = gorunen.filter((r) => r.durum === 'tamamlandi').length;
  const cipler: { deger: GunCipi; baslik: string }[] = ([['geciken', 'Geciken'], ['bugun', 'Bugün'], ['yarin', 'Yarın'], ['hepsi', 'Hepsi']] as const).map(([deger, ad]) => ({ deger, baslik: `${ad} ${String(cipSayisi(hepsi, deger, bugun, aralik))}` }));
  if (fazlaSayisi > 0 || cip === 'fazla') cipler.push({ deger: 'fazla', baslik: `Fazla ${String(fazlaSayisi)}` });
  const secimAdi = suzenArac === null && secim.noktaId === null ? null : secim.ad ?? 'seçilen';
  const digerSatir = diger === null ? null : anahtarla.get(diger) ?? null;

  return (
    <div className="tc-sevkiyat tc-si">
      <SayfaBasligi baslik="Sevkiyat işleri" simge="layers"
        ek={<>{eksikListeler !== undefined && eksikListeler.eksikler.length > 0
          && <Dugme simge="clipboard-check" title="Kontrol listesi doldurulmadan ya da eksik doldurularak giden mal" onClick={() => { setParametreler((o) => { const s = new URLSearchParams(o); s.set('kontrol', 'eksik'); return s; }, { replace: true }); }}>Eksik kontrol listesi · {eksikListeler.eksikler.length}</Dugme>}<DigerSayfalar />
          {/* Sayfanın birincili satırdaki sıradaki adımdır; en çok bir birincil (2155-9 a) için bu düğme çizgilidir. */}
          {yetki.isYaz && <Dugme simge="plus" className="tc-sbaslik-birincil" onClick={() => { elleAcikYaz(true); }}><span className="tc-sbaslik-birincil-metin">Yeni iş</span></Dugme>}</>} />
      <div className="tc-si-suzgec">
        <FiltreCipleri etiket="Gün" secenekler={cipler} secili={cip} sec={(c) => {
          cipYaz(c); secimYaz({ aracId: null, noktaId: null });
          if (parametreler.has('gun')) setParametreler((o) => { const s = new URLSearchParams(o); s.delete('gun'); return s; }, { replace: true });
        }} />
        {cip === 'hepsi' && (
          <select className="tc-alan-kutu" aria-label="Dönem" value={donem} onChange={(e) => { donemYaz(e.target.value as Donem); }}>
            {DONEMLER.map((d) => <option key={d.kod} value={d.kod}>{d.ad}</option>)}
          </select>
        )}
        {cip !== 'fazla' && bitenSayisi > 0 && <small className="tc-si-soluk">Biten {bitenSayisi} iş altta</small>}
        <Dugme simge="pin" aria-pressed={haritaAcik} onClick={() => { haritaAcikYaz(!haritaAcik); }}>{haritaAcik ? 'Haritayı gizle' : 'Haritayı göster'}</Dugme>
      </div>
      <HaritaVeAraclar tarih={planGunu} bugun={bugun} satirlar={ciptekiler} secim={secim} secimYaz={secimYaz} haritaAcik={haritaAcik} ver={verilecekYaz} />
      {secimAdi !== null && <p className="tc-si-yalniz" role="status"><span>Yalnız <b>{secimAdi}</b> işleri</span><Dugme simge="x" onClick={() => { secimYaz({ aracId: null, noktaId: null }); }}>Bütün işler</Dugme></p>}
      {sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Sevkiyat işleri alınamadı')} yenile={() => void sorgu.refetch()} /> : (
        <Tablo etiket="Sevkiyat işleri" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(r) => r.anahtar} yukleniyor={sorgu.isPending} mesgul={sorgu.isPlaceholderData}
          izgara={izgara.izgara} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
          serit={(r) => (geciktiMi(r, bugun) ? 'hata' : durumRozeti(r).ton)}
          ayrinti={(r) => <IsAyrintisi r={r} bugun={bugun} bagli={r.bagliAnahtar === null ? null : anahtarla.get(r.bagliAnahtar) ?? null} bagliAc={bagliAc} />}
          acikSatir={{ acik, degistir: (a) => { acikYaz((o) => { const k = new Set(o); if (!k.delete(a)) k.add(a); return k; }); } }}
          bosMesaj={izgara.suzuluyor ? 'Aramaya ya da süzgece uyan iş yok.' : cip === 'geciken' ? 'Geciken iş yok.' : cip === 'hepsi' ? 'Bu dönemde iş yok.' : cip === 'yarin' ? 'Yarın için iş yok.' : 'Bugün için iş yok.'}
          {...(izgara.suzuluyor ? { bosEylem: <Dugme onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> } : {})}
          {...(topluBirakir || yetki.planYaz || cikisYapar ? { toplu: { buyukSecim: true, tumunuSec: true, eylemler: [
            ...(yetki.planYaz ? [{ anahtar: 'araca', baslik: 'Araca ver', simge: 'truck' as const, ton: 'birincil' as const, yap: (s: readonly SevkiyatIsi[]) => { verilecekYaz(s); } }] : []),
            ...(topluBirakir || yetki.planYaz ? [
              { anahtar: 'gonder', baslik: 'Sevke gönder', simge: 'route' as const, ...(yetki.planYaz ? {} : { ton: 'birincil' as const }), yap: (s: readonly SevkiyatIsi[]) => { topluBirak(s, 'biz'); } },
              { anahtar: 'firma', baslik: 'Firma taşır', simge: 'minus' as const, yap: (s: readonly SevkiyatIsi[]) => { topluBirak(s, 'firma'); } },
            ] : []),
            { anahtar: 'sevk-formu', baslik: 'Sevk formu', simge: 'file' as const, yap: formAc },
          ] } } : {})}
          arac={{ ...(izgara.arama ? { arama: izgara.arama } : {}), csv: { ad: 'sevkiyat-isleri' }, gorunum: { ...izgara.gorunum, gruplar: [
            { anahtar: 'gun', baslik: 'Güne göre', yol: (r) => [gunu(r) ?? ''], grupBasligi: ([g]) => (g ? `${uzunTarih(g)}${gunAdi(g, bugun).includes('.') ? '' : ` (${gunAdi(g, bugun).toLocaleLowerCase('tr-TR')})`}` : 'Tarihsiz') },
            { anahtar: 'arac', baslik: 'Araca göre', yol: (r) => [r.arac?.ad ?? 'Araçsız'] },
            { anahtar: 'firma', baslik: 'Firmaya göre', yol: (r) => [r.firmaAd ?? 'Firmasız'] },
            { anahtar: 'tur', baslik: 'Türe göre', yol: (r) => [isTuru(r)] },
          ] } }} />
      )}
      {elleAcik && <YeniIsFormu bugun={bugun} yerIsaretler={yetki.tanimYaz} aracSecer={yetki.planYaz} kapat={() => { elleAcikYaz(false); }} acildi={(idler) => { elleAcikYaz(false); cipYaz('hepsi'); siradakiYaz(idler); }} />}
      {isaretlenecek !== null && <YerIsaretlePenceresi r={isaretlenecek} kapat={() => { isaretlenecekYaz(null); siradakiYaz([]); }} tamam={() => { eskiVeriYaz(sorgu.dataUpdatedAt); isaretlenecekYaz(null); }} />}
      {verilecek !== null && <AracaVerPenceresi satirlar={verilecek} tarih={verilecekGun(verilecek, planGunu)} key={verilecek.map((r) => r.anahtar).join()} isYaz={yetki.isYaz} kapat={() => { verilecekYaz(null); }} verildi={() => { verilecekYaz(null); }} />}
      {donen !== null && <DonusPenceresi {...donen} kapat={() => { donenYaz(null); }} />}
      {birakilacak !== null && (
        <OnayPenceresi acik baslik={`${String(birakilacak.anahtarlar.length)} iş ${birakilacak.tasima === 'firma' ? 'firma taşır diye yazılsın mı?' : 'sevke gönderilsin mi?'}`}
          onayMetni={birakilacak.tasima === 'firma' ? 'Firma taşır' : 'Sevke gönder'} yukleniyor={komut.isPending} vazgec={() => { birakilacakYaz(null); }}
          onayla={() => { serbestBirak(birakilacak.anahtarlar, birakilacak.tasima); }}>
          <p>{birakilacak.tasima === 'firma' ? 'Firma kendisi alır ya da getirir: araç işi açılmaz, depo hareketi yine yapılır.' : 'Biz taşırız: işler araç bekleyenlere düşer.'}</p>
          {birakilacak.atlanan > 0 && <p>{birakilacak.atlanan} iş atlanacak: hazır değil, zaten gönderilmiş ya da yetkiniz yok.</p>}
        </OnayPenceresi>
      )}
      {fazlaSevk.pencere}
      {cikis.pencere}
      {kontrolAcik && eksikListeler && <EksikListeler veri={eksikListeler} yazar={yetki.isYaz || cikisYapar} kapat={() => { parametreSil('kontrol'); }} />}
      {digerSatir && (
        <DigerPenceresi r={digerSatir} erkenZorlar={yetki.onayla} calisiyor={komut.isPending} kapat={() => { digerYaz(null); }}
          serbestBirak={(tasima, gerekce) => { serbestBirak([digerSatir.anahtar], tasima, gerekce); }} tasimaDegistir={(t) => { tasimaDegistir(digerSatir, t); }} />
      )}
    </div>
  );
}
