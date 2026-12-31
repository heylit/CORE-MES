import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { HareketCevabi, OkutCozCevabi, OkutYeri, SepetCevabi, SonIslem, TeslimCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, EtiketBilgisi, Girdi, KodOkuyucu, Rozet, Simge, useBildirim, useOkutmaGecmisi, KOMUT_YOK, type KomutIsleyici, type OkutmaKaydi } from '../../ortak/arayuz/index.ts';
import { AdimSeridi, HedefListesi, SonucKarti, titret, type AkisAdimi, type HedefTuru, type IslemSonucu } from './OkutDuzeni.tsx';
import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { AgHatasi, api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { KONUM_ETIKETI, miktarMetni } from './gorunum.ts';
import { adetGirdisi, adetMetni, adetSayisi, stokMiktari } from './parca-adedi.ts';
import {
  ELDEN_NOTU, OKUT_BASI, hedefAdi, kisiHedefiMi, lotunSatiri, okutYolu, okutuldu, panelOkutuldu, sepetEkleGovdesi, sepeteAtilir, sepetliOkutuldu, tasimaGovdesi, teslimGovdesi, zatenSepetteki,
  type OkutDurumu, type OkutHedefi, type OkutKaynagi, type OkutulanHedef,
} from './okut-akisi.ts';
import type { DepoAkisi } from './DepoKarti.tsx';
import { depoKartiMi } from './depo-karti-kurallar.ts';
import { kartEkraniMi } from './kart-ekrani-kurallar.ts';
import { BaskaSepetler, Birakma, SEPET_ANAHTARI, useSepeteAt, useSepettenCikariliyor, useTasimaSepeti } from './TasimaSepeti.tsx';
import { bilinenHedefler, okutulanSatirlar, type BilinenHedef } from './birakma-secimi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { OkutmaSonucu, stokKodCozAnahtari, type Okunan } from './OkutmaSonucu.tsx';
import { KaliteRozeti, hataMetni, kaliteAdi, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { durak, Kalem, Kutucuk, Soz } from './okut-parcalari.tsx';
import { Yol } from './SikSatir.tsx';
import { StatuGosterimi } from './ara-stok.tsx';
import './stok.css';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { MusteriMali } from './MusteriMali.tsx';

const yerMetni = (y: OkutYeri): string => `${y.ad ?? y.kod}${y.ad ? ` (${y.kod})` : ''} · ${KONUM_ETIKETI[y.tur]}`;
const hedefMetni = (h: OkutHedefi): string => (kisiHedefiMi(h) ? `${h.alici.ad ?? 'Okutulan kişi'} · ${h.istasyon.ad} (${h.istasyon.kod})` : yerMetni(h));
// 1906: okuyucunun rengi ve son okutmalar şeridi için kısa ad; ayrıntı panelde kalır.
function okutmaAdi(c: OkutCozCevabi): string {
  switch (c.tur) {
    case 'yer': return c.yer.ad ?? c.yer.kod;
    case 'raf': return `Raf ${c.raf.kod}`;
    case 'malzeme': return c.malzeme.ad ?? c.malzeme.kod ?? `Malzeme #${c.malzeme.id}`;
    case 'kisi': return c.kisi.ad ?? 'Kişi kodu';
    case 'teslim': return `${c.teslim.no} · ${c.teslim.malzemeAd ?? `Malzeme #${c.teslim.malzemeId}`}`;
    // UE: kodu emir kartında, sevk kolisinde, hatalı parça ve fason belgesinde de durur; ortak olan emirdir.
    case 'eski-kart': return `Emir #${String(c.uretimEmriId)}`;
    case 'bilinmiyor': return 'Kod tanınmadı';
  }
}
// Yanıtsız kalan okutma sıradakileri bekletmesin; sepete atma kendi süresini taşır (istek-kimligi.ts).
const COZME_SURESI_MS = 10_000;

// Malzeme penceresinin üstündeki okuyucu (372 a; eski ayrı QR tuşu, karar 91 a): pencere açılınca hazır bekler. Okutma yoksa altındaki
// bölüm görünür; okutulan kod akışı başlatınca onun yerini "ne, nereye, onay" alır. Kayıt yalnız bağlantı varken yapılır (karar 95 a).
// Soru 89: ilk okutmanın sonucu (`sonuc`) okuyucunun altında durur; oradan seçilen iş `sifir`ı artırıp akışı başa alır.
// `kamerali` (809): `terminal` dışında kamera açılışta kendiliğinden başlar, görüntü büyük durur; dokunmatikte kod alanı odak almaz ki ekran
// klavyesi kamerayı örtmesin.
// `sepetli` (1338 a): art arda okutulan statüsüz malzeme taşıma sepetine düşer; sepet doluyken okutulan yer ya da kişi bırakma ekranını açar.
// `komut` (1909, 1912): okuyucunun komut barkodu işleyicisi (Okut panelinde mod seçimi).
// 3085: `sonuc` okutulan kartını çizer; `ust` (adım şeridi, sepet durumu, ana eylem) kartın başlığının altına girer, `sepette` kartın
// "Depo sepetine ekle"yi gizlemesi içindir. `kutu` Listeden seç'in yerleridir; `kayitlar` sonuç kartının Yolda -> Alındı dönüşünü okur.
// `birakmaYeri` (3339 a): verilirse bırakma formu okuyucunun altında değil orada (sepet bölmesi) açılır; davranış aynıdır.
// `terminal` (4562, 5768): okuyucu tek satırdır, kamera "Kamerayı aç" ile açılır. Okutulan malzeme sepete düşünce kartı çizilmez, satırı
// sepette vurgulanır; "Nereye" ve bırakma sepet kartının içindedir (`birakmaYeri`). Lot kartı ekranları kendi düzenini korur.
// 5417: terminalde depocunun kartı (depoKartiMi) akışını `depo` ile buradan alır: hedef onayı, sepet ve okuyucu tek yerdedir. `yeniOkut`
// okutulanı paneldeki yeriyle birlikte bırakır.
export function OkutAlani({ teslimEteGec, okundu, sifir = 0, sonuc: sonucKarti, kamerali = false, sepetli = false, terminal = false, komut, kutu, kayitlar, birakmaYeri = null, yeniOkut, children }: {
  teslimEteGec: (h: OkutulanHedef) => void; okundu?: (kod: string, c: OkutCozCevabi) => void; sifir?: number;
  sonuc?: ((ust: ReactNode, sepette: boolean, teslimEt: (() => void) | null, depo: DepoAkisi | null) => ReactNode) | null; kamerali?: boolean; sepetli?: boolean; terminal?: boolean;
  komut?: KomutIsleyici; kutu?: TeslimKutusuCevabi; kayitlar?: readonly SonIslem[]; birakmaYeri?: HTMLElement | null; yeniOkut?: () => void; children: ReactNode;
}) {
  const [durum, setDurum] = useState<OkutDurumu>(OKUT_BASI);
  const [sonuc, setSonucMetni] = useState<string | null>(null);
  const [islemSonucu, setIslemSonucuHam] = useState<IslemSonucu | null>(null);
  const setIslemSonucu = (x: IslemSonucu | null) => { setIslemSonucuHam(x); if (x) titret(x.ton); };
  const setSonuc = (x: string | IslemSonucu | null) => { if (x === null || typeof x === 'string') setSonucMetni(x); else { setSonucMetni(null); setIslemSonucu(x); } };
  // Son sepete atılan (1338 a korunur): kart bunu açıkça söyler ve geri alınabilir.
  const [sepeteAlinan, setSepeteAlinan] = useState<OkutKaynagi | null>(null);
  // Sepetteki kalem yeniden okutuldu: iş yapılmadı, kartta sarı satır (Kurgu 9).
  const [zatenSepette, setZatenSepette] = useState<{ ad: string; miktar: string } | null>(null);
  const [listeAcik, setListeAcik] = useState<HedefTuru | null>(null);
  // Kişiye ver seçildi: karo seçili görünür ki operatör okuyucunun kişi kodunu beklediğini bilsin; sonraki okutma ya da başka karo bırakır.
  const [kisiyeVer, setKisiyeVer] = useState(false);
  // İlk okutmadan sonra kamera tek satıra iner ki sonuç ilk ekranda görünsün (ortak okuyucunun `sik` hâli).
  const [okuttu, setOkuttu] = useState(false);
  // Depo kartından "Yeni okut"a basan kamerayı istemiştir; ayrıca "Kamerayı aç" sorulmaz.
  const [yeniden, setYeniden] = useState(false);
  // 4345: okuttuktan sonra kamera ince şerittir; dokununca yeniden büyür, sonraki okutmada şeride döner.
  const [buyuk, setBuyuk] = useState(false);
  const okuyucuKutusu = useRef<HTMLDivElement>(null);
  // Okutulan raf: gözleri düğme olur; seçilen göz kendi etiketi okutulmuş gibi çözülür.
  const [raf, setRaf] = useState<Extract<OkutCozCevabi, { tur: 'raf' }> | null>(null);
  const [gozOkutuldu, setGozOkutuldu] = useState(false);
  const [birakHedefi, setBirakHedefi] = useState<OkutHedefi | null>(null);
  // 1919 a: bırakma açıkken okutulan etiket o yere giden kalemleri seçer; Kaydet komutu bırakır.
  const [birakOkutma, setBirakOkutma] = useState<{ ids: number[]; sira: number } | null>(null);
  const [birakGonder, setBirakGonder] = useState(0);
  // Kartın ana düğmesi yalnız o kartın sepet satırını bırakır; sepetin kalanı sepette durur.
  const [birakKapsami, setBirakKapsami] = useState<{ satirId: number; kaynak: OkutKaynagi } | null>(null);
  // Gideceği yer belli olan malzemenin düğmesi yalnız o satırları, sormadan bırakır.
  const [hemen, setHemen] = useState<readonly number[] | null>(null);
  const birakAc = (h: OkutHedefi | null, kapsam: { satirId: number; kaynak: OkutKaynagi } | null = null, ids: readonly number[] | null = null) => { setBirakHedefi(h); setBirakOkutma(null); setBirakKapsami(kapsam); setHemen(ids); };
  const [sonCevap, setSonCevap] = useState<OkutCozCevabi | null>(null);
  // Ekrandaki okutma sonucu: yer okutulup onaya geçilince de okutulan kart budur.
  const [kart, setKart] = useState<{ kod: string; c: OkutCozCevabi } | null>(null);
  const [seciliParca, setSeciliParca] = useState<string | null>(null);
  const [baskaAcik, setBaskaAcik] = useState(false);
  const [kameraYeri, setKameraYeri] = useState<HTMLElement | null>(null);
  // Onaydan, sonuçtan ya da yer seçiminden dönülen kart yeni okutma değildir: panel aşağıda kalmışsa kart başa gelir.
  const [kartaDonuldu, setKartaDonuldu] = useState(false);
  // "Karta dön": kart yeniden okunur ama yeni okutma sayılmaz, malzeme sepete kendiliğinden düşmez.
  const donus = useRef<string | null>(null);
  const kartOkundu = (kod: string, c: OkutCozCevabi) => {
    okundu?.(kod, c);
    if (c.tur !== 'kisi') { setKart(c.tur === 'bilinmiyor' ? null : { kod, c }); setSeciliParca(null); setBaskaAcik(false); setKartaDonuldu(donus.current === kod); }
  };
  const sepet = useTasimaSepeti(sepetli);
  const sepetSatirlari = sepet.data?.satirlar ?? [];
  const sepeteAt = useSepeteAt();
  // Eklenmeyen kalem (lotun tamamı sepette) "Sepette" yazmasın; nedeni bildirimdedir.
  const at = (k: OkutKaynagi) => { sepeteAt.komut.mutate(sepetEkleGovdesi(k), { onError: () => setSepeteAlinan(null) }); setDurum(OKUT_BASI); setSonuc(null); setSepeteAlinan(k); };
  // Lotun kalanı okutulandan azsa sunucu kalanı yazar; ekran sepetteki miktarı gösterir.
  const alinanMiktar = (k: OkutKaynagi): string => {
    const s = lotunSatiri(sepetSatirlari, { ...k, konumId: k.yer.konumId });
    return s && Number(s.miktar) < Number(k.miktar) ? s.miktar : k.miktar;
  };
  const geriAl = useMutation({
    mutationFn: (k: OkutKaynagi) => {
      const s = lotunSatiri(sepetSatirlari, { ...k, konumId: k.yer.konumId });
      return s ? api.post<SepetCevabi>(`/stok/sepet/satirlar/${s.id}/sil`, {}) : Promise.resolve(null);
    },
    // Silinen satır sepetten hemen düşer; ardından basılan ana düğme olmayan satırı bırakmaya kalkmaz.
    onSuccess: (c) => { setSepeteAlinan(null); if (c !== null) sorgu.setQueryData(SEPET_ANAHTARI, c); void sorgu.invalidateQueries({ queryKey: anahtarlar.hepsi }); },
  });
  useEffect(() => { if (sifir > 0) { setDurum(OKUT_BASI); setSonuc(null); setIslemSonucuHam(null); setSepeteAlinan(null); setZatenSepette(null); setListeAcik(null); setKisiyeVer(false); setRaf(null); birakAc(null); setSonCevap(null); setKart(null); setSeciliParca(null); setBaskaAcik(false); if (terminal && kart !== null && depoKartiMi(kart.c)) { setOkuttu(false); setYeniden(true); } } }, [sifir]);
  const sorgu = useQueryClient();
  const depoKart = terminal && sonucKarti != null && kart !== null && depoKartiMi(kart.c);
  const birakilacaklar = birakKapsami !== null ? sepetSatirlari.filter((s) => s.id === birakKapsami.satirId) : hemen !== null ? sepetSatirlari.filter((s) => hemen.includes(s.id)) : sepetSatirlari;
  const kartEkrani = sonCevap !== null && kartEkraniMi(sonCevap);
  const sade = terminal && !depoKart && !kartEkrani;
  const gecmis = useOkutmaGecmisi();
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`, { zamanAsimiMs: COZME_SURESI_MS }),
    onError: (e, kod) => { donus.current = null; titret('hata'); gecmis.bildir(kod, 'hata', hataMetni(e)); },
    onSuccess: (c, kod) => {
      setSonuc(null);
      setIslemSonucuHam(null);
      setListeAcik(null);
      setYeniden(false);
      setOkuttu(okundu === undefined || birakHedefi !== null || !(kartEkraniMi(c) || (terminal && depoKartiMi(c))));
      setBuyuk(false);
      titret(c.tur === 'bilinmiyor' ? 'hata' : 'okundu');
      if (!birakHedefi) setSepeteAlinan(null);
      const ad = okutmaAdi(c);
      setSonCevap(c);
      setRaf(c.tur === 'raf' ? c : null);
      setGozOkutuldu(false);
      if (donus.current === kod) { gecmis.bildir(kod, 'tamam', ad); setDurum(OKUT_BASI); kartOkundu(kod, c); donus.current = null; return; }
      donus.current = null;
      // Stok okuması olana tam çözüm aynı cevapla gelir; Mal kabul ve Sevk bölümleri ikinci kez istemez.
      if ((c.tur === 'malzeme' || c.tur === 'yer') && c.stok) sorgu.setQueryData(stokKodCozAnahtari(kod), c.stok);
      // Göz seçimi açıkken okutulan her kod yeni okutmadır (Arayüz v2 K1): seçim bırakılır, akış baştan. Yer etiketi de öyle: yoksa
      // ekranda önceki malzemenin kartı dururken kaynak sessizce okutulan yerin içeriği olurdu ve yanlış kalem taşınırdı.
      // 5417: depo kartı açıkken okutulan başka kart, yer sorulurken de yeni okutmadır.
      const d = durum.adim === 'kaynak-sec' || (depoKart && durum.adim === 'nereye' && (c.tur === 'malzeme' || c.tur === 'teslim')) ? OKUT_BASI : durum;
      if (d !== durum) setDurum(d);
      setZatenSepette(null);
      setKisiyeVer(false);
      if (sepetli && d.adim === 'ne') {
        const x = sepetliOkutuldu(d, c, sepetSatirlari.length > 0);
        if (x.tur === 'birak') { gecmis.bildir(kod, 'tamam', ad); setRaf(null); birakAc(x.hedef, birakKapsami); return; }
        if (birakHedefi) {
          const ids = okutulanSatirlar(birakilacaklar, c);
          if (ids.length > 0) {
            gecmis.bildir(kod, 'tamam', `${ad} · bırakılacaklara eklendi`);
            setBirakOkutma((o) => ({ ids, sira: (o?.sira ?? 0) + 1 }));
          } else gecmis.bildir(kod, 'uyari', `${ad} sepette yok; önce sepete at ya da başka yer okut`);
          return;
        }
        birakAc(null);
        kartOkundu(kod, c);
        // 3119 (1338 a): yer etiketi okutulunca gözün içi gösterilir, tek kalem olsa da sepete kendiliğinden atılmaz; "Al" ile alınır.
        if (c.tur === 'yer' && c.satirlar && c.satirlar.length > 0) {
          gecmis.bildir(kod, 'tamam', ad);
          setRaf({ tur: 'raf', raf: { id: c.yer.konumId, kod: c.yer.kod }, gozler: [{ ...c.yer, satirlar: c.satirlar }], baskaSepetler: c.baskaSepetler });
          setGozOkutuldu(true);
          return;
        }
        if (x.tur === 'sepete-at') {
          // 3085 (kullanıcı 06:45Z): aynı lot ikinci kez okutulunca miktar yeniden eklenmez; sepette olduğu söylenir.
          const k = x.kaynak;
          const sepetteki = zatenSepetteki(sepetSatirlari, k);
          if (sepetteki !== null) {
            gecmis.bildir(kod, 'uyari', `${ad} zaten sepette`);
            titret('hata');
            setOkuttu(true);
            setZatenSepette({ ad: k.malzemeAd, miktar: sepetteki });
            return;
          }
          // 4593 (Arayüz): terminalde ad kartın başlığında zaten yazar; ışık tek satır kalır ki kartın üstünü kapatmasın.
          gecmis.bildir(kod, 'tamam', terminal ? 'Sepete eklendi' : `Sepete eklendi: ${ad}`); setOkuttu(true); at(k); return;
        }
      } else if (d.adim === 'ne') kartOkundu(kod, c);
      const p = panelOkutuldu(d, c);
      const ileti = p.tur === 'akis' && 'ileti' in p.durum ? p.durum.ileti : null;
      // Raf okutması göz seçtirir: iletisi bir sonraki adımı söyler, yanlış değildir. Malzeme etiketinde (4404) eski etiket uyarıdır; 4666:
      // adıma bağlanmamış "bekliyor" da uyarıdır (iş açılmadı, yeşil onay "açıldı" sanılır).
      const ton = c.tur === 'bilinmiyor' ? 'hata' : c.tur === 'teslim' ? (c.eylem === 'kapandi' || c.eylem === 'bekliyor' ? 'uyari' : 'tamam') : ileti && c.tur !== 'raf' ? 'uyari' : 'tamam';
      gecmis.bildir(kod, ton, ileti ?? ad);
      if (p.tur === 'teslim-et') { setDurum(OKUT_BASI); teslimEteGec(p.hedef); }
      else if (depoKart && p.tur === 'akis' && p.durum.adim === 'onay') hedefeGit(p.durum.kaynak, p.durum.hedef);
      else setDurum(p.durum);
    },
  });
  // 5417: sepetteki malzeme sepet satırıyla (tek satır), öteki doğrudan onayla gider.
  const hedefeGit = (k: OkutKaynagi, h: OkutHedefi) => {
    // Kamera onay ve sonuçta kendiliğinden açılmaz: ikisi de okutma beklemez, görüntü onları ekranın altına iter.
    setListeAcik(null); setKisiyeVer(false); setBaskaAcik(false); setOkuttu(true); setKartaDonuldu(true);
    const s = sepeteAtilir(k) ? lotunSatiri(sepetSatirlari, { ...k, konumId: k.yer.konumId }) : undefined;
    if (s) { setDurum(OKUT_BASI); birakAc(h, { satirId: s.id, kaynak: k }); } else setDurum({ adim: 'onay', kaynak: k, hedef: h });
  };
  // Son okutulan kod özet kodsa (CM1) sunucuya ulaşılamayınca etiketin kendi bilgisi gösterilir; sunucu varken kayıt zaten ekrandadır.
  const etiketOzeti = coz.variables === undefined ? null : cm1Coz(coz.variables);
  const birakmaKomutu: KomutIsleyici = (k) => {
    if (birakHedefi && k.ad === 'KAYDET') { setBirakGonder((n) => n + 1); return { ton: 'tamam', metin: 'Bırakılıyor' }; }
    if (birakHedefi && (k.ad === 'VAZGEC' || k.ad === 'GERI-AL')) { birakAc(null); return { ton: 'tamam', metin: 'Bırakma kapandı' }; }
    return komut?.(k) ?? null;
  };
  // Depo kartında okuyucu yalnız sıradaki kart beklenirken (malzeme sepete düştü) ya da yer sorulurken açıktır.
  const depoKamerasi = baskaAcik || sepeteAlinan !== null || zatenSepette !== null;
  // 4704: kart ekranı açıkken okuyucu alansızdır: kamera kapanır (aynı kartı durmadan yeniden okurdu), el okuyucu pencere düzeyinde dinlenir.
  const kartAcik = sonucKarti != null && !birakHedefi && !islemSonucu && (depoKart ? !depoKamerasi : kartEkrani);
  const basaDon = (metin: string | IslemSonucu | null) => { setDurum(OKUT_BASI); setSonuc(metin); setRaf(null); };
  // El okuyucu klavye gibi odaktaki yere yazar ve Enter basar (ARASTIRMA K-A): fareli cihazda odak kod alanında kalır ki Enter bir düğmeye basmasın.
  // Dokunmatikte odak verilmez, ekran klavyesi açılmasın.
  const kodAlaninaOdak = () => {
    const k = okuyucuKutusu.current;
    const girdi = k?.querySelector<HTMLInputElement>('input:not([type=file])');
    if (girdi && window.matchMedia?.('(pointer: fine)').matches) girdi.focus({ preventScroll: true });
    // 4345: dokunmatikte odak hiçbir düğmede durmaz (Kamerayı kapat seçili gibi görünüyordu); el okuyucu pencere düzeyinde dinlenir.
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const okuyucuyaDon = () => { okuyucuKutusu.current?.scrollIntoView?.({ block: 'start' }); kodAlaninaOdak(); };
  // Depo kartında okuyucu kapalıyken odak kartındır (seçilen parça); el okuyucu pencere düzeyinde dinlenir.
  useEffect(() => { if (!birakHedefi && durum.adim !== 'onay' && !(depoKart && kartAcik)) kodAlaninaOdak(); }, [islemSonucu, sepeteAlinan, sonCevap, birakHedefi, durum.adim]);
  // 3339: dar ekranda sepet altta sabit çubuktur; sepete alınınca kartın ana eylemi çubuğun altında kalmasın (kaydırma payı CSS'te).
  const sonucSonu = useRef<HTMLDivElement>(null);
  // Sepetim çubuğu sepet okununca belirir ve kartın altını örter: kalem sayısı değişince de kartın sonu görünür alana alınır.
  // Depo kartının ana düğmesi yapışkandır, hep görünür: orada sıradaki kartı okuyacak kamera şeridi başa gelir.
  useEffect(() => {
    if (!sepeteAlinan && !zatenSepette) return;
    if (depoKart) okuyucuKutusu.current?.scrollIntoView?.({ block: 'start' });
    else if (!sade) sonucSonu.current?.scrollIntoView?.({ block: 'nearest' });
  }, [sepeteAlinan, zatenSepette, sepetSatirlari.length]);
  // Yer sorulurken okuyucu ve yer karoları, onayda form görünür alanın başına gelir; ikisi de kartın ya da şeridin altında kalırdı.
  const onayFormu = useRef<HTMLDivElement>(null);
  const depoOnayi = depoKart && durum.adim === 'onay';
  useEffect(() => { kameraYeri?.scrollIntoView?.({ block: 'start' }); }, [kameraYeri]);
  useEffect(() => { if (depoOnayi) onayFormu.current?.scrollIntoView?.({ block: 'start' }); }, [depoOnayi]);
  // Aynı kod 2 sn içinde ikinci kez gelirse yok sayılır (kameradaki kural el okuyucuya da; ARASTIRMA K-E); sunucuda sepet tavanı ayrıca korur.
  const sonKod = useRef<{ kod: string; an: number } | null>(null);
  const sira = useRef<readonly string[]>([]);
  const [bekleyen, setBekleyen] = useState<readonly string[]>([]);
  const sirayiYaz = (s: readonly string[]) => { sira.current = s; setBekleyen(s); };
  const okut = (kod: string) => {
    const an = Date.now();
    // Komut kartı (artır, kaydet) bilerek art arda okutulur.
    if (kodTuru(kod).tur !== 'komut') {
      if (sonKod.current && sonKod.current.kod === kod && an - sonKod.current.an < 2000) return;
      sonKod.current = { kod, an };
    }
    sirayiYaz([...sira.current, kod]);
  };
  const isle = (kod: string) => {
    // Onay kutusu açıkken okuyucu kapalıdır; kutu açılmadan okutulup sırada kalan da ona karışmaz.
    if (durum.adim === 'onay') { gecmis.bildir(kod, 'uyari', 'İşlenmedi: önce bu onayı bitir'); return; }
    const t = kodTuru(kod);
    if (t.tur !== 'komut' || !(komut || birakHedefi)) { coz.mutate(kod); return; }
    const s = birakmaKomutu(t.komut);
    gecmis.bildir(kod, s?.ton ?? 'uyari', s?.metin ?? KOMUT_YOK);
  };
  // Her okutma öncekinin sonucuna göre okunur (lotun ardından okutulan yer bırakma hedefidir, KAYDET açılan bırakmanındır): önceki
  // çözülüp sepet yenilenmeden sıradaki işlenmez. Birlikte gönderilseydi ikincisi sepeti boş sanır ya da ilkinin sonucunu silerdi.
  // Okuyucuya `bekliyor` verilmez: Bul düğmesi kapalıyken tarayıcı Enter ile gelen okutmayı göndermez.
  // Sıra ref'tedir: `isPending` anında çizilir, bekleyen durum yazımı sonra gelir; sıra durumda tutulsa aynı kod yeniden işlenir ve
  // arkasındaki okutma düşerdi.
  const mesgul = coz.isPending || sepeteAt.komut.isPending;
  const sonIsle = useRef(isle);
  useEffect(() => { sonIsle.current = isle; });
  useEffect(() => {
    const ilk = sira.current[0];
    if (mesgul || ilk === undefined) return;
    sirayiYaz(sira.current.slice(1));
    sonIsle.current(ilk);
  }, [mesgul, bekleyen]);
  const { bildir } = useBildirim();
  const kapanista = useRef(() => undefined as void);
  useEffect(() => {
    kapanista.current = () => { if (sira.current.length > 0) bildir('uyari', `${String(sira.current.length)} okutma işlenmedi, yeniden okut: ${sira.current.join(', ')}`); };
  });
  useEffect(() => () => { kapanista.current(); }, []);
  const sepetDolu = sepetSatirlari.length > 0 || sepeteAlinan !== null;
  // Okuyucu alçak şerit açılır ki yer karoları da sığsın.
  const baskaYereAc = (k: OkutKaynagi) => { setOkuttu(true); setBuyuk(false); setBaskaAcik(true); setDurum({ adim: 'nereye', kaynak: k, ileti: null }); };
  const baskaKapat = () => {
    setBaskaAcik(false); setListeAcik(null); setKisiyeVer(false);
    setDurum((d) => (d.adim === 'nereye' && !sepeteAtilir(d.kaynak) ? { ...d, ileti: null } : OKUT_BASI));
  };
  const adim: AkisAdimi = birakHedefi || durum.adim === 'onay' ? 'onay' : islemSonucu ? 'sonuc'
    : durum.adim === 'nereye' || (durum.adim === 'ne' && sepetDolu) ? 'nereye' : 'ne';
  const birakmaAc = (h: OkutHedefi, ids: readonly number[] | null = null) => { setListeAcik(null); setKisiyeVer(false); setSepeteAlinan(null); setZatenSepette(null); setIslemSonucuHam(null); birakAc(h, null, ids); };
  // Ana eylem (Kurgu 3): sepette kalem varken tek iş "nereye"dir; okutarak ya da listeden.
  // Arayüz K2: sepete hemen alınamayan da tek ana işle sürer. Lot birden çok gözdeyse önce "Hangi gözden?" (Ne adımı);
  // statülü parça sepete girmez, "Teslim et" onu doğrudan Onay'a götürür.
  const listeDegistir = (t: HedefTuru) => { setKisiyeVer(false); setListeAcik((a) => (a === t ? null : t)); };
  // 4593 (Arayüz B): "Teslim et" yalnız istasyon gibi okunuyordu; raf da aynı okutmayla bırakılır. Terminalde üç hedef karosu: karo
  // listeyi o türe daraltır, Kişiye ver okuyucuya döner (kişinin kodu okutulur).
  const nereyeDugmeleri = !terminal ? (
    <div className="tc-stok-ana-eylem">
      <Dugme tur="birincil" simge="scan" onClick={okuyucuyaDon}>Teslim et: yeri ya da kişiyi okut</Dugme>
      {kutu && <Dugme simge="list" aria-expanded={listeAcik === 'hepsi'} onClick={() => listeDegistir('hepsi')}>Listeden seç</Dugme>}
    </div>
  ) : (
    <div className="tc-stok-hedef-karolari" role="group" aria-label="Nereye">
      <button type="button" className="tc-stok-hedef-karo" aria-expanded={listeAcik === 'raf'} onClick={() => listeDegistir('raf')}>
        <Simge ad="box" boyut="b" /><strong>Rafa koy</strong><span>Gözü okut ya da seç</span>
      </button>
      <button type="button" className="tc-stok-hedef-karo" aria-expanded={listeAcik === 'istasyon'} onClick={() => listeDegistir('istasyon')}>
        <Simge ad="cpu" boyut="b" /><strong>İstasyona ver</strong><span>Okut ya da seç</span>
      </button>
      <button type="button" className="tc-stok-hedef-karo" aria-pressed={kisiyeVer} onClick={() => { setListeAcik(null); setKisiyeVer(true); okuyucuyaDon(); }}>
        <Simge ad="user" boyut="b" /><strong>Kişiye ver</strong><span>Kişinin kodunu okut</span>
      </button>
    </div>
  );
  const nereye = (sec: (h: OkutHedefi) => void) => <Nereye kutu={kutu} acik={listeAcik} ac={listeDegistir} kisi={kisiyeVer} kisiSec={() => { setListeAcik(null); setKisiyeVer(!kisiyeVer); if (!kisiyeVer) kodAlaninaOdak(); }} sec={sec} />;
  // Eklenen satır sepette görünmeden basılan düğme malzemeyi sepetsiz gönderir, satır sepette kalırdı.
  const cikariliyor = useSepettenCikariliyor();
  const sepetBekliyor = sepeteAt.komut.isPending || geriAl.isPending || cikariliyor;
  const sepeteDustu = terminal && sepeteAlinan && (
    <p className="tc-stok-sepette tc-stok-sepette-sade" role="status">
      <Simge ad="check" />
      <span>Sepette · {miktarMetni(alinanMiktar(sepeteAlinan))}{sepeteAlinan.birim ? ` ${sepeteAlinan.birim}` : ''}</span>
      <Dugme tur="ikincil" simge="back" yukleniyor={sepetBekliyor} onClick={() => geriAl.mutate(sepeteAlinan)}>Geri al</Dugme>
    </p>
  );
  const zatenVar = zatenSepette && (
    <p className="tc-stok-sepette" role="status">
      <Rozet ton="uyari">Zaten sepette</Rozet>
      <span>{zatenSepette.ad} · {miktarMetni(zatenSepette.miktar)}; yeniden eklenmedi</span>
    </p>
  );
  const akis = !sepetli || birakHedefi || islemSonucu || depoKart ? null : durum.adim === 'kaynak-sec' ? (
    <div className="tc-stok-akis" aria-label="Şimdi ne yapabilirsin">
      {!terminal && <AdimSeridi adim="ne" />}
      <p className="tc-stok-teslim-baslik">Hangi gözden alınacak?</p>
      <KaynakSecimi secenekler={durum.secenekler} sepetli sec={(kaynak) => (sepeteAtilir(kaynak) ? at(kaynak) : setDurum({ adim: 'nereye', kaynak, ileti: null }))} />
    </div>
  ) : durum.adim === 'nereye' && sade ? (
    <div className="tc-okp tc-okp-nereye" role="group" aria-label="Şimdi ne yapabilirsin">
      <h4>Nereye bırakacaksınız?</h4>
      {nereye((h) => { setListeAcik(null); setDurum({ adim: 'onay', kaynak: durum.kaynak, hedef: h }); })}
    </div>
  ) : durum.adim === 'nereye' ? (
    <div className="tc-stok-akis" aria-label="Şimdi ne yapabilirsin">
      {terminal ? <h3 className="tc-stok-nereye-baslik">Nereye koyacaksın?</h3> : <AdimSeridi adim="nereye" />}
      {nereyeDugmeleri}
      {listeAcik && kutu && <HedefListesi kutu={kutu} tur={listeAcik} sec={(h) => { setListeAcik(null); setDurum({ adim: 'onay', kaynak: durum.kaynak, hedef: h }); }} kapat={() => setListeAcik(null)} />}
    </div>
  ) : !sepetDolu || sade ? null : (
    <div className="tc-stok-akis" aria-label="Şimdi ne yapabilirsin">
      {!terminal && <AdimSeridi adim={adim} />}
      {sepeteDustu}
      {!terminal && sepeteAlinan && (
        <p className="tc-stok-sepette">
          <Rozet ton="tamam">Sepete eklendi</Rozet>
          <span>{sepeteAlinan.malzemeAd} · {miktarMetni(alinanMiktar(sepeteAlinan))}{sepeteAlinan.birim ? ` ${sepeteAlinan.birim}` : ''}</span>
          <Dugme tur="ikincil" simge="back" yukleniyor={geriAl.isPending} onClick={() => geriAl.mutate(sepeteAlinan)}>Geri al</Dugme>
        </p>
      )}
      {zatenVar}
      {terminal
        ? <h3 className="tc-stok-nereye-baslik">{sepetSatirlari.length > 1 ? `Sepetteki ${sepetSatirlari.length} kalemi nereye koyacaksın?` : 'Nereye koyacaksın?'}</h3>
        : !sepeteAlinan && !zatenSepette && <p className="tc-stok-not">Sepette {sepetSatirlari.length} kalem bırakılmayı bekliyor.</p>}
      {nereyeDugmeleri}
      {listeAcik && kutu && <HedefListesi kutu={kutu} tur={listeAcik} sec={birakmaAc} kapat={() => setListeAcik(null)} />}
    </div>
  );
  const depo: DepoAkisi | null = !depoKart ? null : {
    secili: seciliParca, sec: setSeciliParca,
    kaynagiYaz: (k) => {
      const ayni = k !== null && durum.adim === 'nereye' && parcaKimligi(durum.kaynak) === parcaKimligi(k);
      // Yer sorulurken parça değiştiyse okutulan yer başka parçaya gitmesin.
      if (baskaAcik && !ayni) baskaKapat();
      setDurum(k !== null && teslimeUygun(k) && (!sepeteAtilir(k) || (baskaAcik && ayni)) ? { adim: 'nereye', kaynak: k, ileti: null } : OKUT_BASI);
    },
    baska: baskaAcik && durum.adim === 'nereye' ? (
      <div className="tc-stok-akis" role="group" aria-label="Başka yere koy">
        <div ref={setKameraYeri} className="tc-dk-okuyucu" />
        {nereyeDugmeleri}
        {listeAcik && kutu && <HedefListesi kutu={kutu} tur={listeAcik} sec={(h) => hedefeGit(durum.kaynak, h)} kapat={() => setListeAcik(null)} />}
      </div>
    ) : null,
    baskaAc: baskaYereAc,
    baskaKapat, gonder: hedefeGit, bekliyor: sepetBekliyor,
    sepetteki: (k) => (sepeteAtilir(k) ? zatenSepetteki(sepetSatirlari, k) : null),
    bildirim: <>
      {sepeteDustu}
      {zatenVar}
      {durum.adim === 'nereye' && durum.ileti && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{durum.ileti}</p>}
    </>,
    kamera: depoKamerasi, donuldu: kartaDonuldu,
  };
  const birakma = (h: OkutHedefi) => (
    <Birakma key={`${birakmaAnahtari(h)}:${String(birakKapsami?.satirId ?? '')}:${hemen?.join(',') ?? ''}`} hedef={h} satirlar={birakilacaklar} okutma={birakOkutma} gonder={birakGonder} hemen={hemen !== null}
      bitti={(x) => { birakAc(null); setSonuc(x); }} vazgec={() => { birakAc(null); if (birakKapsami) baskaYereAc(birakKapsami.kaynak); }} />
  );
  const sonucAlani = islemSonucu ? <SonucKarti sonuc={islemSonucu} kayitlar={kayitlar ?? []} bekliyor={coz.isPending}
    yeniOkut={() => { setIslemSonucuHam(null); if (depoKart) yeniOkut?.(); okuyucuyaDon(); }}
    {...(depoKart ? { kartaDon: () => { donus.current = kart.kod; coz.mutate(kart.kod); } } : {})} /> : null;
  // Tek kart (614 1a): okutmanın sonuç kartı varken "nereye" adımı ayrı adım şeridi açmaz; sonraki okutma nereyedir.
  const tekKart = sonucKarti != null && durum.adim === 'nereye';
  // 4620 D4b: lot kartının Teslim et seçeneği akışı lotun yerinden "nereye" adımına alır (sepetli panelde lot sepete düşer). Ana eylem
  // iş ya da teslim al olsa da (panelOkutuldu akışı başlatmaz) seçilen Teslim et lotu gönderir.
  const lotuTeslimEt = sonCevap?.tur === 'malzeme' && sonCevap.lotSecenekleri?.teslimEt.acik === true ? () => {
    const d = okutuldu(OKUT_BASI, sonCevap);
    if (sepetli && d.adim === 'nereye' && sepeteAtilir(d.kaynak)) at(d.kaynak);
    else { setDurum(d); okuyucuyaDon(); }
  } : null;
  // Okutulan sepete düştüyse anlatan sepettir; kartı ayrıca çizilmez.
  // Birden çok raftaki malzemede tek soru hangi raftan alındığıdır; statülü ya da şartlı parça varsa kart durumuyla sorar.
  const rafSor = sade && durum.adim === 'kaynak-sec' && !birakHedefi && !islemSonucu && durum.secenekler.every((k) => sepeteAtilir(k) && teslimeUygun(k)) ? durum.secenekler : null;
  const kartGizli = sade && (sepeteAlinan !== null || zatenSepette !== null || rafSor !== null);
  const kartVar = sonucKarti != null && !birakHedefi && !kartGizli;
  const yolda = sade && durum.adim === 'ne' && !birakHedefi && !islemSonucu && !kartVar && raf === null;
  const sepetAkisi = sade && durum.adim === 'ne' && !birakHedefi && sepetSatirlari.length > 0 && kutu && (
    <SepetAkisi bilinen={bilinenHedefler(sepetSatirlari, kutu)} kalem={sepetSatirlari.length} bekliyor={sepetBekliyor} birak={(b) => birakmaAc(b.hedef, b.ids)}>{nereye(birakmaAc)}</SepetAkisi>
  );
  const ipucu = birakHedefi ? 'Bu yere giden etiketi ya da malzeme kartını okut, yalnız okutulanlar bırakılır; bitince Kaydet okut. Başka yer okutursan hedef değişir.'
    : durum.adim === 'ne' ? 'Kartı, malzemeyi, rafı ya da kişinin kodunu kameraya tut ya da el okuyucuyla okut.'
    : durum.adim === 'kaynak-sec' ? 'Ne: malzeme, lot ya da alacağın yerin etiketi.' : 'Nereye: istasyon, raf, harita kutusu ya da alacak kişinin kodu.';
  // Yer sorulurken okuyucu kartın içinde, yer karolarının üstündedir.
  const baskaYeri = depo?.baska != null && !birakHedefi && !islemSonucu;
  const okuyucu = durum.adim !== 'onay' && (
    <div ref={okuyucuKutusu} className={terminal ? 'tc-stok-okuyucu-kutusu tc-stok-terminal-okuyucu' : 'tc-stok-okuyucu-kutusu'} {...(okuttu ? { 'data-okuttu': '' } : {})} {...(buyuk ? { 'data-buyuk': '' } : {})}>
      {okuttu && <Dugme className="tc-stok-kamera-buyut" simge={buyuk ? 'up' : 'expand'} aria-label={buyuk ? 'Kamerayı küçült' : 'Kamerayı büyüt'} title={buyuk ? 'Kamerayı küçült' : 'Kamerayı büyüt'} onClick={() => setBuyuk((b) => !b)} />}
      {kartAcik
      ? <KodOkuyucu key="kart" alansiz okundu={okut} geribildirim={gecmis} />
      : terminal
      ? <KodOkuyucu sik kameraYazili={yolda && !sepetDolu} dokunmatikteOdakYok kendiliginden={baskaYeri || yeniden} okundu={okut} {...(birakHedefi || durum.adim !== 'ne' ? { ipucu } : {})} geribildirim={gecmis} />
      : (kamerali && !okuttu
      ? <KodOkuyucu kendiliginden dokunmatikteOdakYok okundu={okut} {...(okuttu && !birakHedefi ? {} : { ipucu })} geribildirim={gecmis} />
      : <KodOkuyucu sik okundu={okut} {...(okuttu && !birakHedefi ? {} : { ipucu })} geribildirim={gecmis} />)}
    </div>
  );
  return (
    <>
      <div className="tc-stok-okut-isik-yeri"><OkutmaIsigi son={gecmis.son[0]} sirada={bekleyen.length} okunuyor={coz.isPending} /></div>
      <div className="tc-stok-okut-ust">
        {sonuc && <p className="tc-stok-bilgi" role="status">{sonuc}</p>}
        {sepetli && sonCevap && sonCevap.tur !== 'raf' && <BaskaSepetler c={sonCevap} />}
        {baskaYeri ? kameraYeri && createPortal(okuyucu, kameraYeri) : okuyucu}
        {yolda && (
          <div className="tc-okp">
            <Yol d={[durak('Malzemeyi okut', 'box', sepetDolu ? 'bitti' : 'simdi'), durak('Sepetim', 'cart', sepetDolu ? 'bitti' : 'bekliyor', sepetDolu ? String(sepetSatirlari.length || 1) : null), durak('Yeri okut', 'pin', sepetDolu ? 'simdi' : 'bekliyor')]} />
            {zatenSepette && <Soz simge="cart" ton="uyari">Zaten sepette: {zatenSepette.ad}, {miktarMetni(zatenSepette.miktar)}. Yeniden eklenmedi.</Soz>}
          </div>
        )}
        {coz.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(coz.error)}</p>}
        {etiketOzeti && coz.isError && coz.error instanceof AgHatasi && <EtiketBilgisi ozet={etiketOzeti} durum="cevrimdisi" />}
        {!kartAcik && !depoKart && 'ileti' in durum && durum.ileti && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{durum.ileti}</p>}
        {raf && raf.gozler.length > 0 && (sepetli
          ? <RafIcerigi raf={raf} goz={gozOkutuldu} gozSec={(kod) => coz.mutate(`LOC:${kod}`)} bekliyor={coz.isPending} at={at}
            teslimEt={(kaynak) => { setRaf(null); setDurum({ adim: 'nereye', kaynak, ileti: null }); }} />
          : (
            <ul className="tc-stok-okut-gozler" aria-label={`Raf ${raf.raf.kod} gözleri`}>
              {raf.gozler.map((g) => <li key={g.konumId}><Dugme simge="box" disabled={coz.isPending} onClick={() => coz.mutate(`LOC:${g.kod}`)}>{g.kod}</Dugme></li>)}
            </ul>
          ))}
        {rafSor && <RafSorusu secenekler={rafSor} sec={at} kapat={() => { basaDon(null); yeniOkut?.(); }} />}
        {sonucAlani}
        {/* Bırakma açıkken okutulan kartı gizlenir: tek birincil "bırak" kalır (Arayüz K2). */}
        {!islemSonucu && kartVar ? !(depoKart && durum.adim === 'onay') && sonucKarti(akis, sepetDolu, lotuTeslimEt, depo) 
          : !islemSonucu && akis && rafSor === null && <section className="tc-stok-is tc-stok-okut-sonuc">{akis}</section>}
        <div ref={sonucSonu} className="tc-stok-okut-son" aria-hidden="true" />
      </div>
      {sepetAkisi && birakmaYeri && createPortal(sepetAkisi, birakmaYeri)}
      {birakHedefi ? (birakmaYeri ? createPortal(birakma(birakHedefi), birakmaYeri) : birakma(birakHedefi)) : durum.adim === 'ne' || ((akis !== null || depoKart) && (durum.adim === 'kaynak-sec' || durum.adim === 'nereye')) ? (durum.adim === 'ne' ? children : null) : (
        <div ref={onayFormu} className="tc-stok-form tc-stok-okut-paneli" {...(depoOnayi ? { 'data-depo-onayi': '' } : {})}>
          {!tekKart && !terminal && <AdimSeridi adim={adim} />}
          {durum.adim === 'kaynak-sec' && <KaynakSecimi secenekler={durum.secenekler} sepetli={sepetli}
            sec={(kaynak) => (sepetli && sepeteAtilir(kaynak) ? at(kaynak) : setDurum({ adim: 'nereye', kaynak, ileti: null }))} />}
          {(durum.adim === 'nereye' || durum.adim === 'onay') && <KaynakOzeti kaynak={durum.kaynak} />}
          {durum.adim === 'onay' && <Onay kaynak={durum.kaynak} hedef={durum.hedef} geri={() => (depoKart ? baskaYereAc(durum.kaynak) : setDurum({ adim: 'nereye', kaynak: durum.kaynak, ileti: null }))} bitti={basaDon} />}
          <div className="tc-stok-eylem"><Dugme simge="x" onClick={() => basaDon(null)}>Vazgeç</Dugme></div>
        </div>
      )}
    </>
  );
}

// Nereye (4593): üç hedef; Depoya ve İstasyona listeyi o türe daraltır, Kişiye alacak kişinin kodunu bekler.
function Nereye({ kutu, acik, ac, kisi, kisiSec, sec }: { kutu: TeslimKutusuCevabi | undefined; acik: HedefTuru | null; ac: (t: HedefTuru) => void; kisi: boolean; kisiSec: () => void; sec: (h: OkutHedefi) => void }) {
  return (
    <>
      <div className="tc-okp-izgara" role="group" aria-label="Nereye">
        <Kutucuk simge="depo-rafi" ad="Depoya" secili={acik === 'raf'} tikla={() => ac('raf')} />
        <Kutucuk simge="makine" ad="İstasyona" secili={acik === 'istasyon'} tikla={() => ac('istasyon')} />
        <Kutucuk simge="user" ad="Kişiye" secili={kisi} tikla={kisiSec} />
      </div>
      {acik && kutu && <HedefListesi sik kutu={kutu} tur={acik} sec={sec} kapat={() => ac(acik)} />}
      {kisi && <Soz simge="scan">Alacak kişinin ekranındaki kodu okutun.</Soz>}
    </>
  );
}
// Sepette malzeme varken sepet kartının altı: gideceği yer belli olanlar tek düğmeyle, ötekiler okutarak ya da seçerek bırakılır.
function SepetAkisi({ bilinen, kalem, bekliyor, birak, children }: { bilinen: readonly BilinenHedef[]; kalem: number; bekliyor: boolean; birak: (b: BilinenHedef) => void; children: ReactNode }) {
  return (
    <div className="tc-okp-nereye">
      {bilinen.map((b) => (
        <Dugme key={'konumId' in b.hedef ? b.hedef.konumId : 0} tur="birincil" simge="check" disabled={bekliyor} onClick={() => birak(b)}>
          {hedefAdi(b.hedef)}: bırak{b.ids.length < kalem ? ` (${String(b.ids.length)})` : ''}
        </Dugme>
      ))}
      <h4>{bilinen.length > 0 ? 'Başka yere bırak' : 'Nereye bırakacaksınız?'}</h4>
      {children}
    </div>
  );
}

// 4345: sonuç ışığı. Her okutmada kamera şeridinin üstünde 1,5 sn büyük renk, simge ve tek satır; kol boyu uzaktan, eldivenle
// ekrana dikkatle bakmadan doğru, uyarı ve yanlış ayrılsın. Ses ve titreşim ortak okuyucudadır.
const ISIK_MS = 1500;
const ISIK_SIMGESI = { tamam: 'check', uyari: 'alert', hata: 'x' } as const;
// Cevap bu süreden geç kalırsa "Okunuyor" yazar; hızlı ağda her okutmada şerit yanıp sönmesin.
const OKUNUYOR_MS = 300;
function OkutmaIsigi({ son, sirada, okunuyor }: { son: OkutmaKaydi | undefined; sirada: number; okunuyor: boolean }) {
  const [gorunen, setGorunen] = useState<OkutmaKaydi | null>(null);
  useEffect(() => {
    if (!son) return;
    setGorunen(son);
    const z = window.setTimeout(() => setGorunen((g) => (g?.kimlik === son.kimlik ? null : g)), ISIK_MS);
    return () => window.clearTimeout(z);
  }, [son]);
  const [gecikti, setGecikti] = useState(false);
  useEffect(() => {
    if (!okunuyor) return;
    const z = window.setTimeout(() => setGecikti(true), OKUNUYOR_MS);
    return () => { window.clearTimeout(z); setGecikti(false); };
  }, [okunuyor]);
  const metin = [gecikti ? 'Okunuyor' : null, sirada > 0 ? `${String(sirada)} okutma sırada` : null].filter(Boolean).join(' · ');
  const bekleyen = metin === '' ? null : <span>{metin}</span>;
  if (!gorunen) return bekleyen && <div className="tc-stok-okut-isik" data-ton="sirada" role="status">{bekleyen}</div>;
  return (
    <div className="tc-stok-okut-isik" data-ton={gorunen.ton} role="status">
      <Simge ad={ISIK_SIMGESI[gorunen.ton]} boyut="b" />
      <strong>{gorunen.metin}</strong>
      {bekleyen}
    </div>
  );
}

// Kalitesi serbest olmayan statüsüz satıra "Serbest" yazılmaz; durumunu kalite rozeti söyler.
const statuYazilir = (s: Pick<OkutKaynagi, 'statuId' | 'kaliteDurumu'>): boolean => s.statuId !== null || kaliteAdi(s.kaliteDurumu) === null;
function KaynakSatiri({ k }: { k: OkutKaynagi }) {
  return (
    <>
      <strong>{k.malzemeAd} · {adetMetni(k.miktar, { birAdet: k.birAdet, birim: k.birim ?? undefined })}</strong>
      <span>{yerMetni(k.yer)}{statuYazilir(k) && <> · <StatuGosterimi statuId={k.statuId} /></>}{k.partiEtiketi ? ` · ${k.partiEtiketi}` : ''} <KaliteRozeti durum={k.kaliteDurumu} /> <MusteriMali malzemeId={k.malzemeId} partiId={k.partiId} /></span>
    </>
  );
}

const parcaKimligi = (k: OkutKaynagi): string => `${String(k.yer.konumId)}:${satirAnahtari(k)}`;
const birakmaAnahtari = (h: OkutHedefi): string => (kisiHedefiMi(h) ? `k:${h.alici.kod}` : `y:${h.konumId}`);

// Raf okutulunca (1338 a) gözler içerikleriyle gelir: alabileceği gözün serbest satırları (93 a), statüsüz satır sepete atılır.
// Göz düğmesi gözün etiketi okutulmuş gibidir: sepet doluysa bırakma hedefi olur. Tek göz okutulunca (3119) aynı görünüm o gözle
// gelir; sepete girmeyen statülü satır bugünkü gibi "Teslim et" ile nereye adımına gider.
function RafIcerigi({ raf, goz: tekGoz = false, gozSec, bekliyor, at, teslimEt }: {
  raf: Extract<OkutCozCevabi, { tur: 'raf' }>; goz?: boolean; gozSec: (kod: string) => void; bekliyor: boolean; at: (k: OkutKaynagi) => void; teslimEt?: (k: OkutKaynagi) => void;
}) {
  return (
    <div className="tc-stok-raf-icerik" aria-label={tekGoz ? `Göz ${raf.raf.kod} içeriği` : `Raf ${raf.raf.kod}`}>
      {raf.gozler.map(({ satirlar, ...goz }) => (
        <section key={goz.konumId} className="tc-stok-raf-goz" aria-label={`Göz ${goz.kod}`}>
          <div className="tc-stok-raf-goz-bas">
            <Dugme simge="box" disabled={bekliyor} onClick={() => gozSec(goz.kod)}>{goz.kod}</Dugme>
            <span className="tc-stok-not">{satirlar === null || satirlar === undefined ? 'İçerik açık değil' : satirlar.length === 0 ? 'Boş' : `${satirlar.length} kalem`}</span>
          </div>
          <BaskaSepetler c={raf} konumId={goz.konumId} />
          {satirlar && satirlar.length > 0 && (
            <ul className="tc-stok-satirlar">
              {satirlar.map((x) => {
                const k: OkutKaynagi = { malzemeId: x.malzemeId, malzemeAd: x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`, birim: null, yer: goz, partiId: x.partiId, partiEtiketi: x.partiEtiketi, statuId: x.statuId, kaliteDurumu: x.kaliteDurumu, miktar: x.miktar, birAdet: x.birAdet };
                return (
                  <li key={satirAnahtari(x)}>
                    <span><strong>{k.malzemeAd}</strong> {statuYazilir(x) && <StatuGosterimi statuId={x.statuId} />} <KaliteRozeti durum={x.kaliteDurumu} /> <span className="tc-stok-mono">{[x.partiEtiketi, adetSayisi(x.miktar, { birAdet: x.birAdet })].filter(Boolean).join(' · ')}</span> <MusteriMali malzemeId={x.malzemeId} partiId={x.partiId} /></span>
                    {!teslimeUygun(k) ? null : sepeteAtilir(k) ? <Dugme simge="plus" onClick={() => at(k)}>Al</Dugme> : tekGoz && teslimEt && <Dugme simge="truck" onClick={() => teslimEt(k)}>Teslim et</Dugme>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function KaynakSecimi({ secenekler, sec, sepetli = false }: { secenekler: OkutKaynagi[]; sec: (k: OkutKaynagi) => void; sepetli?: boolean }) {
  return (
    <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Nereden alınacak">
      {secenekler.map((k) => (
        <li key={`${k.yer.konumId}:${satirAnahtari(k)}`} className="tc-stok-is">
          <div><KaynakSatiri k={k} /></div>
          {teslimeUygun(k) && <Dugme tur={sepetli ? 'ikincil' : 'birincil'} simge={sepetli && sepeteAtilir(k) ? 'cart' : undefined} onClick={() => sec(k)}>{sepetli && sepeteAtilir(k) ? 'Sepete at' : 'Bunu al'}</Dugme>}
        </li>
      ))}
    </ul>
  );
}

function RafSorusu({ secenekler, sec, kapat }: { secenekler: readonly OkutKaynagi[]; sec: (k: OkutKaynagi) => void; kapat: () => void }) {
  const ilk = secenekler[0]!;
  return (
    <section className="tc-okp" aria-label="Hangi raftan aldınız?">
      <div className="tc-okp-kart">
        <Kalem simge="box" ad={ilk.malzemeAd} alt="Hangi raftan aldınız?" sag={<Dugme simge="x" aria-label={`${ilk.malzemeAd}, çıkar`} title="Çıkar" onClick={kapat} />} />
        <div className="tc-okp-izgara" data-sutun="2">
          {secenekler.map((k) => (
            <Kutucuk key={parcaKimligi(k)} simge={k.yer.tur === 'istasyon' ? 'makine' : 'depo-rafi'} ad={k.yer.kod} tikla={() => sec(k)}
              alt={<>{[adetMetni(k.miktar, { birAdet: k.birAdet, birim: k.birim ?? undefined }), k.partiEtiketi].filter(Boolean).join(', ')} <MusteriMali malzemeId={k.malzemeId} partiId={k.partiId} /></>} />
          ))}
        </div>
      </div>
    </section>
  );
}

function KaynakOzeti({ kaynak }: { kaynak: OkutKaynagi }) {
  return <div className="tc-stok-is tc-stok-okut-kaynak"><div><span>Alınan</span><KaynakSatiri k={kaynak} /></div></div>;
}

function Onay({ kaynak, hedef, geri, bitti }: { kaynak: OkutKaynagi; hedef: OkutHedefi; geri: () => void; bitti: (sonuc: IslemSonucu) => void }) {
  const depocu = useIslem('stok.transfer');
  const yol = okutYolu(kaynak, hedef, depocu);
  const [miktar, setMiktar] = useState(adetGirdisi(kaynak.miktar, { birAdet: kaynak.birAdet }));
  // Kaynak kimliği bu onay için bir kez üretilir: "Yeniden gönder" aynı kaydı gönderir, ikinci teslim açılmaz (karar 95 a).
  const [kimlik] = useState(yeniIstekKimligi);
  const cevrimdisi = typeof navigator !== 'undefined' && navigator.onLine === false;
  const tasima = useStokKomutu((g: ReturnType<typeof tasimaGovdesi>) => korumaliPost<HareketCevabi>('/stok/tasima', g)
    .then((c) => { bitti({ ton: 'yapildi', baslik: `Taşındı: ${hedefAdi(hedef)}`, satirlar: [kaynak.malzemeAd], teslimNolari: [] }); return c; }), 'Taşındı.');
  const etiketle = useTeslimEtiketi();
  const teslim = useStokKomutu((g: ReturnType<typeof teslimGovdesi>) => korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g)
    .then((c) => {
      etiketle(cevaptakiTeslimler(c));
      bitti(c.teslim.durum !== 'teslim'
        ? { ton: 'yolda', baslik: `Teslim edildi: ${hedefAdi(hedef)}`, satirlar: [`${kaynak.malzemeAd} · ${c.teslim.no}`], teslimNolari: [c.teslim.no] }
        : { ton: 'yapildi', baslik: kisiHedefiMi(hedef) ? `Elden teslim edildi: ${hedefAdi(hedef)}` : `Bırakıldı: ${hedefAdi(hedef)}`, satirlar: [`${kaynak.malzemeAd} · ${c.teslim.no}`], teslimNolari: [c.teslim.no] });
      return c;
    }), null);
  // Bırakınca teslim (Soru 133): ayrı kimlik; aynı onayda Teslim et ile karışmaz.
  const [birakKimligi] = useState(yeniIstekKimligi);
  const komut = yol === 'tasima' ? tasima.komut : teslim.komut;
  const gidecek = (): string => stokMiktari(miktar, kaynak.miktar, { birAdet: kaynak.birAdet });
  const gonder = () => {
    const m = gidecek();
    if (yol === 'tasima' && !kisiHedefiMi(hedef)) tasima.komut.mutate(tasimaGovdesi(kaynak, hedef, m));
    else teslim.komut.mutate(teslimGovdesi(kaynak, hedef, m, kimlik));
  };
  return (
    <form className="tc-stok-form" onSubmit={(o) => { o.preventDefault(); gonder(); }}>
      <div className="tc-stok-is tc-stok-okut-kaynak"><div><span>Nereye</span><strong>{hedefMetni(hedef)}</strong></div></div>
      {kisiHedefiMi(hedef) && <p className="tc-stok-bilgi" role="status">{ELDEN_NOTU(hedef.alici.ad)}</p>}
      {yol === 'teslim' && !kisiHedefiMi(hedef) && <p className="tc-stok-not">Teslim et yolda açar, karşı taraf alır. Bıraktım teslimi hemen kapatır; karşı taraf vardiya sonuna kadar itiraz eder.</p>}
      <div className="tc-stok-iki"><Girdi etiket={kaynak.birAdet === undefined ? 'Miktar' : 'Miktar (adet)'} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} required autoFocus /></div>
      {cevrimdisi && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Bağlantı yok; kayıt yalnız bağlantı varken yapılır.</p>}
      {komut.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(komut.error)}</p>}
      <div className="tc-stok-eylem">
        <Dugme tur="birincil" type="submit" simge={yol === 'tasima' ? 'box' : 'upload'} yukleniyor={komut.isPending} disabled={cevrimdisi || miktar.trim() === ''}>
          {komut.isError ? 'Yeniden gönder' : yol === 'tasima' ? 'Yerleştir' : 'Teslim et'}
        </Dugme>
        {yol === 'teslim' && !kisiHedefiMi(hedef) && (
          <Dugme simge="check" disabled={cevrimdisi || miktar.trim() === '' || komut.isPending} onClick={() => teslim.komut.mutate(teslimGovdesi(kaynak, hedef, gidecek(), birakKimligi, true))}>Bıraktım</Dugme>
        )}
        <Dugme simge="back" onClick={geri}>Başka yer okut</Dugme>
      </div>
      {tasima.onayPenceresi}
      {teslim.onayPenceresi}
    </form>
  );
}

// Bilgi modu (1912): okutulan kod çözülür ve gösterilir; akış başlamaz, hiçbir şey yazılmaz. Çözüm panelin okumasıdır (stok.istek);
// gözler ve lotlar yalnız stok okuması olana görünür (soru 93 a).
export function BilgiOkut({ komut }: { komut?: KomutIsleyici }) {
  const gecmis = useOkutmaGecmisi();
  const sorgu = useQueryClient();
  const [okunan, setOkunan] = useState<(Okunan & { sira: number }) | null>(null);
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`),
    onError: (e, kod) => gecmis.bildir(kod, 'hata', hataMetni(e)),
    onSuccess: (c, kod) => {
      gecmis.bildir(kod, c.tur === 'bilinmiyor' ? 'hata' : 'tamam', okutmaAdi(c));
      if ((c.tur === 'malzeme' || c.tur === 'yer') && c.stok) sorgu.setQueryData(stokKodCozAnahtari(kod), c.stok);
      setOkunan((o) => ({ kod, cevap: c, sira: (o?.sira ?? 0) + 1 }));
    },
  });
  const c = okunan?.cevap;
  return (
    <div className="tc-stok-okut-ust">
      <KodOkuyucu sik dokunmatikteOdakYok okundu={(kod) => coz.mutate(kod)} bekliyor={coz.isPending} geribildirim={gecmis}
        ipucu="Herhangi bir etiketi okut; ne olduğu ve nerede durduğu görünür, kayıt yapılmaz." {...(komut ? { komut } : {})} />
      {okunan && c && (c.tur === 'malzeme' || c.tur === 'yer')
        ? <OkutmaSonucu key={okunan.sira} okunan={okunan} salt sec={() => undefined} kapat={() => setOkunan(null)} />
        : c?.tur === 'raf' ? <p className="tc-stok-bilgi" role="status">Raf {c.raf.kod} · {c.gozler.length} göz: {c.gozler.map((g) => g.kod).join(', ')}</p>
        : c && c.tur !== 'bilinmiyor' ? <p className="tc-stok-bilgi" role="status">{okutmaAdi(c)}</p>
        : !okunan && <DurumKutusu durum="bos" mesaj="Bir etiket okut." />}
    </div>
  );
}
