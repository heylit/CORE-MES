import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { baskaIsBilgisi } from './BaskaIsOnayi.tsx';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { useKarantinaSecimi } from './karantina-secimi.tsx';
import { kontrolFarki, type AlmaEki, type KontrolIsi } from './kontrol-kurallar.ts';
import { hataMetni, ikinciOnayMi } from './ortak.tsx';

// İstek gitmiş ama cevabı gelmemiştir: "kaydedilmedi" denmez. Yineleme aynı kimlikle gider.
const SONUC_BILINMIYOR = 'Sonuç bilinmiyor: cevap gelmedi, kaydedilmiş olabilir. Yeniden deneyin; ikinci kez yazılmaz.';
type Sonuc = { durum: 'yazildi' } | { durum: 'red' | 'belirsiz'; metin: string };
interface Acik { no: number; isler: readonly KontrolIsi[]; kimlikler: ReadonlyMap<string, string>; yap: ((ek: AlmaEki) => void) | null }

// Kutunun numarası: okutma sırası, okutulduğu kutunun hâlâ açık olup olmadığını bundan bilir.
let sonNo = 0;
// yazildi: istenenlerin hepsi. kaldi: en az biri yazılamadı, nedeni satırda. degisti ve yok: gösterilen artık geçerli değil, yazılmadı.
export type OnaySonucu = 'yazildi' | 'kaldi' | 'engelli' | 'degisti' | 'yok' | 'suruyor';

// Aynı komut: kişinin onayladığı ne, iş, kaç, nereden ve nereye. Kaynaktaki miktar sayılmaz; cevabı kaybolan yazı onu değiştirmiş olabilir.
const komutu = (x: KontrolIsi): string => JSON.stringify([x.anahtar, x.is, x.miktar, x.nereden, x.nereye]);

// Teslim al, gönder ve iste düğmeleri doğrudan yazmaz (4843, kullanıcı): önce ne, kaç, nereden nereye gösterilir, tek dokunuşla onaylanır.
// `isler` ekranın güncel hâlidir. Kutu açıkken sayı ya da yer değişirse gösterilen sayı sessizce değişmez ve eskisi yazılmaz; kişi yeni hâli görüp
// onaylar. Toplu yazmada her satırın sonucu kutuda kalır, yeniden deneme yalnız kalanları gönderir.
// `satir` satırın sayısını düzenlenir kılar ve altına kendi düğmelerini koyar; değişen satır `guncelle` ile kutuya verilir. `kapandi` kutu nasıl
// kapanırsa kapansın bir kez, yazılmadan kalan ama denenmiş satırlarla çağrılır. `yarida`: yazarken kapatıldı ve satırların hepsi yazılmadı;
// kutu artık olmadığı için sonucu ekran söyler.
export interface YaridaKalan { yazilan: number; yazilmayan: number; belirsiz: number }
export interface KalanSatir { anahtar: string; ad: string; metin: string }
export function useKontrol({ baslik, dugme, isler, bitti, kapandi, yarida, ust, ipucu, satir }: {
  baslik: string; dugme: string; isler: readonly KontrolIsi[]; bitti?: (yazilan: number, kalan: number) => void; kapandi?: (kalanlar: KalanSatir[]) => void; yarida?: (s: YaridaKalan) => void;
  ust?: ReactNode; ipucu?: (kalanlar: readonly KontrolIsi[]) => string | null; satir?: (x: KontrolIsi, kilitli: boolean, satirSayisi: number) => { sayi: ReactNode; alt: ReactNode };
}) {
  const istemci = useQueryClient();
  const [acik, setAcik] = useState<Acik | null>(null);
  const [sonuclar, setSonuclar] = useState<ReadonlyMap<string, Sonuc>>(new Map());
  const [suruyor, setSuruyor] = useState(false);
  // Kutu kapandı ama yazılan kayıt listelere yansımadı: satır hâlâ eski miktarı gösterir, aynı malzeme ikinci kez sorulmamalıdır.
  const [yenileniyor, setYenileniyor] = useState(false);
  // İki hızlı dokunuş aynı çizimde gelirse durum henüz değişmemiştir.
  const yaziliyor = useRef(false);
  // Cevabı kaybolan yazı sunucuda olabilir: kutu kapanıp aynı komut yeniden sorulunca da eski kimliğiyle gider, ikinci kez yazılmaz.
  const belirsizler = useRef(new Map<string, string>());
  const ac = (secilen: readonly KontrolIsi[], yap: Acik['yap']): Acik =>
    ({ no: (sonNo += 1), isler: secilen, yap, kimlikler: new Map(secilen.map((x) => [x.anahtar, belirsizler.current.get(komutu(x)) ?? yeniIstekKimligi()])) });
  const guncel = useRef({ acik, sonuclar });
  guncel.current = { acik, sonuclar };
  // Yazma sürerken istenen kapanış: sıradaki satır gönderilmez, giden isteğin sonucu beklenir.
  const durdur = useRef(false);
  const kapat = (son: ReadonlyMap<string, Sonuc> = guncel.current.sonuclar) => {
    const { acik: a } = guncel.current;
    guncel.current = { acik: null, sonuclar: new Map() };
    setAcik(null);
    setSonuclar(new Map());
    if (a !== null) kapandi?.(a.isler.flatMap((x) => { const s = son.get(x.anahtar); return s === undefined || s.durum === 'yazildi' ? [] : [{ anahtar: x.anahtar, ad: x.ad, metin: s.metin }]; }));
  };
  const zorlaKapat = () => { if (yaziliyor.current) durdur.current = true; else if (guncel.current.acik !== null) kapat(); };
  // Kişi kutudaki sayıyı değiştirdi: başka komuttur, yeni kimlikle gider. Sonucu bilinmeyen satır yazılmış olabilir, değişmez.
  const guncelle = (is: KontrolIsi) => {
    if (yaziliyor.current || guncel.current.sonuclar.get(is.anahtar)?.durum === 'belirsiz') return;
    setAcik((a) => (a === null ? a : { ...a, isler: a.isler.map((x) => (x.anahtar === is.anahtar ? is : x)), kimlikler: new Map(a.kimlikler).set(is.anahtar, yeniIstekKimligi()) }));
    setSonuclar((m) => { const y = new Map(m); y.delete(is.anahtar); return y; });
  };
  // Okutulan malzeme açık kutuya eklenir; yazma sürerken ya da kutu kapalıyken eklenmez.
  const ekle = (yeni: readonly KontrolIsi[]): boolean => {
    const { acik: a } = guncel.current;
    if (a === null || yaziliyor.current) return false;
    const eklenen = yeni.filter((x) => !a.isler.some((y) => y.anahtar === x.anahtar));
    const kimlikler = new Map(a.kimlikler);
    for (const x of eklenen) kimlikler.set(x.anahtar, belirsizler.current.get(komutu(x)) ?? yeniIstekKimligi());
    guncel.current = { ...guncel.current, acik: { ...a, isler: [...a.isler, ...eklenen], kimlikler } };
    setAcik(guncel.current.acik);
    return true;
  };
  // Satır kutudan çıkar; yapılacak satır kalmadıysa kutu kapanır.
  const cikar = (anahtar: string) => {
    const { acik: a, sonuclar: s } = guncel.current;
    if (a === null) return;
    const kalan = a.isler.filter((x) => x.anahtar !== anahtar);
    if (kalan.every((x) => s.get(x.anahtar)?.durum === 'yazildi')) { kapat(); return; }
    guncel.current = { acik: { ...a, isler: kalan }, sonuclar: s };
    setAcik(guncel.current.acik);
  };
  // Toplu düğme yalnız kendi satırlarını sorar; verilmezse hepsi. `yap` satırları tek komutta yazan ekranındır (okutulan kart: hepsini al, sonra
  // işi aç): onaylanınca kutu kapanır, sıra ve sonuç o komuttadır.
  const sor = (secilen: readonly KontrolIsi[] = isler, yap: Acik['yap'] = null) => { setSonuclar(new Map()); setAcik(ac(secilen, yap)); };
  // Satır kutu açıkken listeden düşerse (gönderen geri çekti, başkası aldı) kutu da kalkar; sessizce kaybolmasın.
  const { bildir } = useBildirim();
  const dusunce = useRef<(() => void) | null>(null);
  dusunce.current = acik !== null && !yaziliyor.current ? () => { bildir('hata', `${acik.isler.map((x) => x.ad).join(', ')}: artık bu listede değil. Kaydedilmedi.`); } : null;
  useEffect(() => () => { dusunce.current?.(); }, []);
  // Düğmeye çift dokunulunca ikinci dokunuş kutunun onayına (yazar) ya da perdesine (kutuyu kapatır) düşebilir; tarayıcı onu aynı
  // dokunuşun ikincisi sayar.
  const kutuAcik = acik !== null;
  useEffect(() => {
    if (!kutuAcik) return undefined;
    const yut = (e: MouseEvent) => { if (e.detail > 1) { e.stopPropagation(); e.preventDefault(); } };
    for (const tur of ['mousedown', 'click'] as const) document.addEventListener(tur, yut, true);
    return () => { for (const tur of ['mousedown', 'click'] as const) document.removeEventListener(tur, yut, true); };
  }, [kutuAcik]);
  const gosterilen = acik?.isler ?? [];
  const kalanlar = gosterilen.filter((x) => sonuclar.get(x.anahtar)?.durum !== 'yazildi');
  // Sonucu bilinmeyen satır yazılmış olabilir; listeden düşmesi değişiklik sayılmaz, aynı kimlikle yeniden sorulur.
  const farklar = new Map(suruyor ? [] : kalanlar.filter((x) => sonuclar.get(x.anahtar)?.durum !== 'belirsiz')
    .flatMap((x) => { const f = kontrolFarki(x, isler); return f === null ? [] : [[x.anahtar, f] as const]; }));
  const yeniler = kalanlar.filter((x) => farklar.get(x.anahtar)?.tur !== 'yok');
  const hepsiYok = farklar.size > 0 && yeniler.length === 0;
  const engelli = !suruyor && farklar.size === 0 && kalanlar.some((x) => x.engel != null);
  // Sonucu bilinmeyen satır aynı kimlikle yeniden gider; o sırada alan değişirse başka komut olurdu.
  const karantina = useKarantinaSecimi(kalanlar.some((x) => x.hatali === true), suruyor || kalanlar.some((x) => sonuclar.get(x.anahtar)?.durum === 'belirsiz'));
  const alaniYok = !suruyor && farklar.size === 0 && karantina.eksik;
  const ek: AlmaEki = karantina.konumId === null ? {} : { karantinaKonumId: karantina.konumId };
  const yazilanKutu = useRef<number | null>(null);

  // `secim`: okutulan yer etiketi yalnız oraya giden satırları yazar; verilmezse hepsi.
  const yaz = async (secim?: ReadonlySet<string>): Promise<OnaySonucu> => {
    if (yaziliyor.current || acik === null) return 'suruyor';
    const yazilacak = secim === undefined ? kalanlar : kalanlar.filter((x) => secim.has(x.anahtar));
    // Düğme sönmez, eksik satıra götürür: eldivenli kişi neyin eksik olduğunu aramasın.
    if (farklar.size === 0 && yazilacak.some((x) => x.engel != null)) { document.querySelector<HTMLElement>('.tc-stok-kontrol > li[data-engel] input:not(:disabled)')?.focus(); return 'engelli'; }
    if (farklar.size === 0 && karantina.eksik && yazilacak.some((x) => x.hatali === true)) { document.querySelector<HTMLElement>('.tc-stok-karantina button')?.focus(); return 'engelli'; }
    if (hepsiYok) { if (secim === undefined) kapat(); return 'yok'; }
    if (farklar.size > 0) {
      // Sonucu bilinmeyen satır kendi komutu ve uyarısıyla kalır; listeden düşmüşse yazılmış olabilir, "Kaydedilmedi" denmez.
      const belirsiz = new Map([...sonuclar].filter(([, s]) => s.durum === 'belirsiz'));
      const guncel = yeniler.map((x) => (belirsiz.has(x.anahtar) ? x : isler.find((y) => y.anahtar === x.anahtar) ?? x));
      setSonuclar(belirsiz);
      setAcik({ ...ac(guncel, acik.yap), no: acik.no });
      return 'degisti';
    }
    if (acik.yap !== null) { const { yap } = acik; kapat(); yap(ek); return 'yazildi'; }
    yaziliyor.current = true;
    setSuruyor(true);
    const yeni = new Map(sonuclar);
    let yazilan = 0;
    let digerPencere = false;
    for (const x of yazilacak) {
      if (durdur.current) break;
      // Görünen hâli aynı kalan satırın komutu güncel sürümle gider.
      const is = yeni.get(x.anahtar)?.durum === 'belirsiz' ? x : isler.find((y) => y.anahtar === x.anahtar) ?? x;
      try {
        await is.yaz(acik.kimlikler.get(x.anahtar)!, is.hatali === true ? ek : {});
        belirsizler.current.delete(komutu(x));
        yeni.set(x.anahtar, { durum: 'yazildi' });
        yazilan += 1;
      } catch (h) {
        if (ikinciOnayMi(h) && gosterilen.length === 1) { digerPencere = true; break; }
        if (yenidenDenenebilirMi(h)) belirsizler.current.set(komutu(x), acik.kimlikler.get(x.anahtar)!); else belirsizler.current.delete(komutu(x));
        yeni.set(x.anahtar, ikinciOnayMi(h) ? { durum: 'red', metin: `${baskaIsBilgisi(h) === null ? '' : `${hataMetni(h)} `}Onay istiyor; kendi kartından yapın.` }
          : yenidenDenenebilirMi(h) ? { durum: 'belirsiz', metin: SONUC_BILINMIYOR } : { durum: 'red', metin: hataMetni(h) });
      }
      setSonuclar(new Map(yeni));
    }
    const hepsi = gosterilen.every((x) => yeni.get(x.anahtar)?.durum === 'yazildi');
    if (hepsi) yazilanKutu.current = acik.no;
    const durduruldu = durdur.current && !digerPencere;
    if (hepsi || digerPencere || durdur.current) kapat(yeni);
    durdur.current = false;
    yaziliyor.current = false;
    setSuruyor(false);
    if (yazilan > 0) bitti?.(yazilan, gosterilen.filter((x) => yeni.get(x.anahtar)?.durum !== 'yazildi').length);
    if (durduruldu && !hepsi) {
      const say = (d: Sonuc['durum']) => gosterilen.filter((x) => yeni.get(x.anahtar)?.durum === d).length;
      const toplam = { yazilan: say('yazildi'), belirsiz: say('belirsiz') };
      yarida?.({ ...toplam, yazilmayan: gosterilen.length - toplam.yazilan - toplam.belirsiz });
    }
    if (!digerPencere) {
      setYenileniyor(true);
      try { await istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU }); } finally { setYenileniyor(false); }
    }
    return yazilacak.every((x) => yeni.get(x.anahtar)?.durum === 'yazildi') ? 'yazildi' : 'kaldi';
  };
  const yazRef = useRef(yaz);
  yazRef.current = yaz;

  const denendi = sonuclar.size > 0 && !suruyor;
  const metin = hepsiYok ? 'Tamam' : farklar.size > 0 ? 'Yeni hâlini göster' : engelli ? 'Önce satırı tamamla' : alaniYok ? 'Önce alanı seç'
    : `${denendi ? 'Yeniden dene' : dugme}${gosterilen.length > 1 ? ` (${String(kalanlar.length)})` : ''}`;
  const yol = suruyor || engelli || alaniYok || farklar.size > 0 ? null : ipucu?.(kalanlar) ?? null;
  const pencere = acik && (
    <OnayPenceresi acik baslik={baslik} onayMetni={metin} yukleniyor={suruyor} vazgec={() => { if (!yaziliyor.current) kapat(); }} vazgecMetni={denendi ? 'Kapat' : 'Vazgeç'} onayla={() => { void yaz(); }}>
      {ust}
      {yol !== null && <p className="tc-stok-not tc-stok-onay-ipucu">{yol}</p>}
      <ul className="tc-stok-kontrol" aria-label="Kontrol et" key={satir ? 'duzenlenir' : gosterilen.map((x) => x.miktar).join('|')}>
        {gosterilen.map((x) => {
          const s = sonuclar.get(x.anahtar);
          const f = farklar.get(x.anahtar);
          const ek = s?.durum === 'yazildi' || f ? undefined : satir?.(x, suruyor || s?.durum === 'belirsiz', gosterilen.length);
          return (
            <li key={x.anahtar} data-durum={s?.durum} data-engel={x.engel != null && s?.durum !== 'yazildi' ? '' : undefined}>
              <span className="tc-stok-kontrol-ne"><strong>{x.bolunmez ? <><span className="tc-stok-kontrol-lot">{x.bolunmez}</span>{x.ad.slice(x.bolunmez.length)}</> : x.ad}</strong>{x.is && <small>{x.is}</small>}</span>
              {ek?.sayi ?? <b className="tc-stok-kontrol-kac">{x.miktar}</b>}
              <span className="tc-stok-kontrol-yer">{x.nereden} <Simge ad="chev-right" boyut="k" /><span className="tc-gizli-etiket">, gideceği yer </span>{x.nereye}</span>
              {x.ekBilgi && <span className="tc-stok-kontrol-not">{x.ekBilgi}</span>}
              {x.not && <span className={`tc-stok-kontrol-not${x.uyari ? ' tc-stok-bilgi-uyari' : ''}`}>{x.not}</span>}
              {!f && x.engel && s?.durum !== 'yazildi' && <span className="tc-stok-kontrol-not tc-stok-bilgi-uyari" role="status">{x.engel}</span>}
              {s?.durum === 'yazildi' && gosterilen.length > 1 && <Rozet ton="tamam">Tamam</Rozet>}
              {/* Reddin nedeni liste yenilenip satır düşünce de kalır; yoksa kişi okuyamadan kaybolurdu. */}
              {f ? <span className="tc-stok-kontrol-not tc-stok-bilgi-uyari" role="alert">{s?.durum === 'red' ? `${s.metin} ${f.metin}` : f.metin}</span>
                : s && s.durum !== 'yazildi' && <span className="tc-stok-kontrol-not tc-stok-bilgi-uyari" role="alert">{s.metin}</span>}
              {ek?.alt}
            </li>
          );
        })}
      </ul>
      {karantina.secim === null ? null : <div className="tc-stok-karantina">{karantina.secim}</div>}
    </OnayPenceresi>
  );
  return {
    sor, pencere, suruyor, yenileniyor, acik: acik !== null, kapat: zorlaKapat, guncelle, cikar, ekle,
    // Aşağıdakiler çizimi beklemeyen okuyucu içindir; çağrıldığı andaki kutuyu verir.
    onayla: (secim?: ReadonlySet<string>): Promise<OnaySonucu> => yazRef.current(secim),
    acikNo: (): number | null => guncel.current.acik?.no ?? null,
    yazilarakKapandi: (no: number): boolean => yazilanKutu.current === no,
    satirlar: (): readonly KontrolIsi[] => (guncel.current.acik?.isler ?? []).filter((x) => guncel.current.sonuclar.get(x.anahtar)?.durum !== 'yazildi'),
  };
}
