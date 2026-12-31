import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimliEmirAyrintisi, AdimliEmirCevabi, IsEmri, KismiFasonCevabi, KismiFasonGovdesi, UretimYeri, UretimYeriGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { FIRMADA_MUAYENE_ADI } from '#paylasilan/kaynakta-muayene.ts';
import { FASON_TURU_ADLARI, donusGkkdaMetni } from '#paylasilan/fason-kontrol.ts';
import type { KmFasonGkkOzetiCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, Rozet, Secim, Simge, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { IS_EMRI_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { isAdi } from './dal-gruplari.ts';
import { FasonFirmaSecici, useFasonFirmalari } from './FasonFirmaAlani.tsx';
import type { FasonFirmaSecimi } from './fason-satiri.ts';
import { ADIMLI_OKUMA_ISLEMLERI, zamanMetni } from './gorunum.ts';
import './uretim-emirleri.css';

// Emrin adımları içeride ya da fasonda yapılır; rota varsayılanı verir, emirde başlamamış adım değiştirilir (rota değişmez). Sunucu aynı
// kuralı uygular (UE-URY); buradaki engel yalnız düğmeyi kapatıp nedenini söylemek içindir.
export function degisimEngeli(a: Pick<IsEmri, 'durum' | 'fason'> & Partial<Pick<IsEmri, 'kontrolDisi' | 'muayene'>>): string | null {
  if (a.muayene != null) return 'Kaynağında muayene; yeri rotadan gelir.';
  if (a.kontrolDisi === true) return 'Dış kontrol; yeri rotadan gelir.';
  if (a.durum !== 'bekliyor') return a.durum === 'tamam' ? 'Bitti; değişmez.' : 'Başladı; değişmez.';
  return a.fason !== null && a.fason.gonderilen > 0 ? 'Fasona gönderildi; değişmez.' : null;
}

// 1208: fasonun arkasına sunucunun koyduğu GKK ek adımı; sunucu ek açıklamayı bu metinle yazar.
export const otomatikGkkMi = (a: Pick<IsEmri, 'tur' | 'ekAciklama'>): boolean => a.tur === 'ek' && a.ekAciklama === 'Otomatik GKK';
// 3809: otomatik kontrol adımı (GKK ya da kaynağında muayene) terminalden yürümez; Kalite Merkezi'nin kararıyla kapanır.
// 4298: rotadan gelen dış kontrol adımı da öyle; türü operasyon tipinin kodundan (GKK, KYM).
// 4694: hatalı parçanın kalite kararı adımı da kalitededir; adım yerine makine değil kalite yazılır.
type KontrolAdimi = Pick<IsEmri, 'tur' | 'ekAciklama'> & Partial<Pick<IsEmri, 'kontrolDisi' | 'muayene' | 'tip' | 'ad' | 'durum'>>;
const KALITEDE_BEKLIYOR = 'Kalitede, karar bekliyor';
export const otomatikKontrolEtiketi = (a: KontrolAdimi): string | null => {
  if (a.muayene != null) return 'Kaynağında muayene';
  if (a.kontrolDisi === true) return a.tip?.kod === 'KYM' ? 'Dış kontrol · muayene' : a.tip?.kod === 'GKK' ? 'Dış kontrol · GKK' : 'Dış kontrol';
  if (a.tur === 'ek' && a.ad === 'Kalite kararı') return a.durum === 'tamam' || a.durum === 'iptal' ? null : KALITEDE_BEKLIYOR;
  return a.tur !== 'ek' ? null : a.ekAciklama === 'Otomatik GKK' ? 'Otomatik GKK' : a.ekAciklama === 'Otomatik kaynağında muayene' ? 'Otomatik muayene' : null;
};
export const KONTROL_KALITEDEN = "Kalite Merkezi'nden kapanır";
export function OtomatikKontrolRozeti({ adim }: { adim: KontrolAdimi }) {
  const etiket = otomatikKontrolEtiketi(adim);
  // 4694: rozet kaliteyi zaten söyler; kapanış notu ipucunda kalır.
  if (etiket === KALITEDE_BEKLIYOR) return <> <span title={KONTROL_KALITEDEN}><Rozet ton="bilgi">{etiket}</Rozet></span></>;
  return etiket === null ? null : <> <Rozet ton="bilgi">{etiket}</Rozet> <small>{KONTROL_KALITEDEN}</small></>;
}

export const dalMetni = (d: NonNullable<IsEmri['dal']>): string => `${d.malzeme.kod ?? d.malzeme.ad} · ${d.kaynakOpNo === null ? 'ek adım' : `rotada OP ${String(d.kaynakOpNo)}`}`;

// Sağlam yoksa "yok"; ilk parça kararı bekleyen sayım sağlama girmez, yanında ayrı yazılır (sıfır uydurulmaz).
export function saglamMetni(a: Pick<IsEmri, 'saglamAdet' | 'kararBekliyor'>): string {
  const saglam = a.saglamAdet === null ? 'yok' : String(a.saglamAdet);
  return a.kararBekliyor ? `${saglam} · karar bekleyen ${String(a.kararBekliyor)}` : saglam;
}

// 2874: firması seçilmemiş fason adım da dış üretimdir; firmayı satın alma siparişle seçer.
export const fasonMu = (a: Pick<IsEmri, 'kaynak' | 'fasonFirmasiz'>): boolean => a.kaynak?.tur === 'fason' || a.fasonFirmasiz === true;
// 4360: fason adımı türünü yazar (rotadan gelir; boş = dış üretim).
export const yerMetni = (a: IsEmri): string => {
  if (a.kontrolDisi === true) return a.muayene?.yer === 'firmada' ? FIRMADA_MUAYENE_ADI : 'Dış kontrol';
  const tur = FASON_TURU_ADLARI[a.fasonTuru ?? 'uretim'];
  if (a.fasonFirmasiz === true) return `${tur}: firma bekleniyor`;
  return a.kaynak?.tur === 'fason' ? `${tur}: ${a.kaynak.kod ? `${a.kaynak.kod} ` : ''}${a.kaynak.ad}` : 'İç üretim';
};

// Değiştirme emrin ana yerinde, Üretim Emirleri ayrıntısında açılır (3003 a); orası `duzenlenir` verir.
export function UretimYerleri({ emir, duzenlenir = false }: { emir: { id: number; malzemeNo?: number | null }; duzenlenir?: boolean }) {
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const gorur = emir.malzemeNo != null && ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  if (!gorur) return null;
  const yetkili = islemler.includes('uretim-emirleri.duzenle');
  return <Adimlar emirId={emir.id} yazar={duzenlenir && yetkili} izleme={!duzenlenir} />;
}

// 4477: GKK'ya dönen fasonun karar özeti (emir sayfası adım tablosu, AdimTablosu): karar bekleyen "Dönüş GKK'da: N adet", kabul (serbest + şartlı), şartlı, red ve son karar.
// Adet bilinmiyorsa (adet başına miktar okunamadı) sayı uydurulmaz.
// `yalnizBekleyen`: tablo hücresinde yalnız karar bekleyen adet; kararların özeti Durum penceresindedir.
export function FasonGkkOzeti({ isEmriId, yalnizBekleyen = false }: { isEmriId: number; yalnizBekleyen?: boolean }) {
  const d = useQuery({
    queryKey: ['uretim-emirleri', 'fason-gkk-ozeti', isEmriId],
    queryFn: () => api.get<KmFasonGkkOzetiCevabi>(`/kalite-merkezi/giris/fason/${isEmriId}/ozet`),
  });
  if (!d.data) return null;
  const o = d.data;
  const sayi = (n: number | null) => (n === null ? 'bilinmiyor' : String(n));
  const bekleyen = o.bekleyenAdet !== null && o.bekleyenAdet > 0 ? <Rozet ton="uyari">{donusGkkdaMetni(o.bekleyenAdet)}</Rozet> : null;
  if (yalnizBekleyen) return bekleyen;
  const kabul = o.serbest === null || o.sartli === null ? null : o.serbest + o.sartli;
  return (
    <>
      <span className="tc-emir-gkk-ozeti">
        {bekleyen !== null && <> {bekleyen}</>}
        {o.son !== null && (
          <small> GKK: kabul {sayi(kabul)} (şartlı {sayi(o.sartli)}), red {sayi(o.red)} · {o.son.kisiAd ?? 'kişi bilinmiyor'} · {zamanMetni(o.son.zaman) ?? ''}</small>
        )}
      </span>
      {(o.redDonen ?? 0) > 0 && <small className="tc-at-alt">Red döndü: {o.redDonen} adet</small>}
      {(o.ncrSerbest ?? 0) > 0 && <small className="tc-at-alt">Uygunsuzluk kararıyla serbest: {o.ncrSerbest} adet</small>}
    </>
  );
}

// İzleme sayfası (1787c): adımın durumu, sağlamı, karar bekleyeni ve çok katmanlı emirde hangi alt parçaya ait olduğu da görünür.
// Emrin plan bölümü bunları kendi gösterir; orada tablo değişmez.
function Adimlar({ emirId, yazar, izleme }: { emirId: number; yazar: boolean; izleme: boolean }) {
  const [secili, seciliYaz] = useState<IsEmri | null>(null);
  const d = useQuery({
    queryKey: anahtarlar.adimli(emirId),
    queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${emirId}`),
  });
  const sutunlar: Sutun<IsEmri>[] = [
    { anahtar: 'op', baslik: 'OP', hucre: (a) => a.opNo },
    {
      anahtar: 'ad', baslik: 'Adım', hucre: (a) => (
        <>
          {a.ad}
          <OtomatikKontrolRozeti adim={a} />
          {izleme && a.dal && <> <Rozet ton="bilgi">{a.dal.ad}</Rozet> <small>{dalMetni(a.dal)}</small></>}
          {/* K21 a: adım alt parça bitmeden de başlar; eksik alt parça engel değil uyarıdır. */}
          {izleme && (a.eksikAltParcalar ?? []).map((p) => (
            <span key={p.ad}> <Rozet ton="uyari">{`Alt parça bekleniyor: ${p.ad} ${p.malzeme.kod ?? p.malzeme.ad}`}</Rozet></span>
          ))}
        </>
      ),
    },
    ...(izleme ? [
      { anahtar: 'durum', baslik: 'Durum', hucre: (a: IsEmri) => <Rozet ton={IS_EMRI_DURUMU[a.durum].ton}>{IS_EMRI_DURUMU[a.durum].etiket}</Rozet> },
      { anahtar: 'saglam', baslik: 'Sağlam', hizala: 'sag' as const, hucre: saglamMetni },
    ] : []),
    {
      anahtar: 'yer', baslik: 'Nerede yapılır', hucre: (a) => (
        <>
          <Rozet ton={fasonMu(a) ? 'uyari' : 'bilgi'}>{yerMetni(a)}</Rozet>
          {fasonMu(a) && a.terminGun !== null && <small> termin {a.terminGun} gün</small>}
          {a.kontrolDisi === true && a.terminGun !== null && <small> bekleme {a.terminGun} gün</small>}
        </>
      ),
    },
    {
      anahtar: 'degisim', baslik: 'Son değişiklik', hucre: (a) => (a.uretimYeriDegisimi
        ? `${a.uretimYeriDegisimi.kisi.ad} · ${zamanMetni(a.uretimYeriDegisimi.zaman) ?? ''}` : 'Rotadaki gibi'),
    },
    ...(yazar ? [{
      anahtar: 'eylem', baslik: '', hucre: (a: IsEmri) => {
        const engel = degisimEngeli(a);
        return engel !== null ? <small className="tc-emir-not">{engel}</small> : (
          <Dugme simge={fasonMu(a) ? 'wrench' : 'truck'} onClick={() => seciliYaz(a)}>
            {a.fasonFirmasiz === true ? 'Firma seç' : fasonMu(a) ? 'Değiştir' : 'Fasona al'}
          </Dugme>
        );
      },
    }] : []),
  ];
  return (
    <section className="tc-emir-bolum-adim" aria-label="Operasyon adımları">
      <h3 className="tc-emir-bolum">Operasyon adımları: iç ve dış üretim</h3>
      {d.isPending && <DurumKutusu durum="yukleniyor" />}
      {d.isError && <p className="tc-emir-not">{hataIletisi(d.error, 'Adımlar okunamadı.')}</p>}
      {d.data && (
        <>
          {/* 3809: kontrol adımının tipi yoksa adım konamaz; sessiz atlanmaz, burada söylenir. */}
          {(d.data.emir.kontrolUyarilari ?? []).map((u) => (
            <p key={u} className="tc-emir-not" role="status"><Simge ad="alert" boyut="k" /><span>{u}</span></p>
          ))}
          <Tablo etiket="Operasyon adımları" sabitSira sutunlar={sutunlar} satirlar={d.data.emir.isEmirleri} satirAnahtari={(a) => a.id} bosMesaj="Adım yok" />
          {yazar && <p className="tc-emir-not">Değişiklik yalnız bu emri etkiler; rota aynı kalır. Başlamış adım değiştirilemez.</p>}
          {secili && <YerPenceresi emirId={emirId} surum={d.data.emir.surum} adim={secili} kapat={() => seciliYaz(null)} kismi={kismiFasonBilgisi(d.data.emir, secili)} />}
        </>
      )}
    </section>
  );
}

// 4669: iç adımın bir kısmı fasona: emrin adedi ve adımdan sonraki adım (kol orada ana emre katılır); son adımda yoktur.
// Katılım adımını sunucu verir (dallı rotada sıradaki adım olmayabilir); eski cevapta alan yoksa sıradaki adım.
export function kismiFasonBilgisi(emir: Pick<AdimliEmirAyrintisi, 'adet' | 'isEmirleri'>, adim: Pick<IsEmri, 'sira' | 'kismiKatilimOpNo'>): { adet: number; katilimOpNo: number } | null {
  const katilim = adim.kismiKatilimOpNo !== undefined ? adim.kismiKatilimOpNo
    : emir.isEmirleri.filter((i) => i.sira > adim.sira).sort((a, b) => a.sira - b.sira)[0]?.opNo ?? null;
  return katilim === null ? null : { adet: emir.adet, katilimOpNo: katilim };
}
// Sunucu kuralı: bölme ve fason birlikte ya da plan canlıya alma.
export const kismiFasonYetkisi = (islemler: readonly string[]): boolean =>
  islemler.includes('plan.canliya-al') || (islemler.includes('uretim-emirleri.bol-birlestir') && islemler.includes('uretim-emirleri.fason'));

export function YerPenceresi({ emirId, surum, adim, kapat, kismi = null }: {
  emirId: number; surum: number; adim: IsEmri; kapat: () => void; kismi?: { adet: number; katilimOpNo: number } | null;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const fasonda = fasonMu(adim);
  const [yer, yerYaz] = useState<UretimYeri>(fasonda ? 'fason' : 'ic');
  const kismiYetkili = !fasonda && kismiFasonYetkisi((useOturum().data?.islemler ?? []) as readonly string[]);
  const kismiAcik = kismiYetkili && kismi !== null;
  const [ne, neYaz] = useState<'tamami' | 'kismi'>('tamami');
  const [kismiAdet, kismiAdetYaz] = useState('');
  const kAdet = Number(kismiAdet);
  const bolunur = kismiAcik && yer === 'fason' && ne === 'kismi';
  // 4668: aramada işaretsiz tedarikçi de seçilir; "Fason olarak işaretle ve kullan" onayıyla firma aynı işlemde işaretlenir.
  const [firma, firmaYaz] = useState<FasonFirmaSecimi | null>(adim.kaynak?.tur === 'fason' ? { id: String(adim.kaynak.id), ad: '', fason: true, isaretle: false } : null);
  const [termin, terminYaz] = useState(adim.terminGun === null ? '' : String(adim.terminGun));
  const firmalar = useFasonFirmalari(true);
  const gun = Number(termin);
  // Termin isteğe bağlı: boşsa plan süreyi geçmiş teslimattan ya da varsayılandan alır.
  const terminli = termin.trim() !== '';
  const firmaTamam = firma !== null && (firma.fason || firma.isaretle);
  const adetTamam = !bolunur || (Number.isInteger(kAdet) && kAdet >= 1 && kismi !== null && kAdet < kismi.adet);
  // Kısmi fasonun yeniden gönderimi aynı kimlikle gider: ağ kopunca ikinci kol açılmaz.
  const [kimlik] = useState(yeniIstekKimligi);
  const gecerli = yer === 'ic' || (firmaTamam && adetTamam && (!terminli || (Number.isInteger(gun) && gun >= 1 && gun <= 365)));
  const yaz = useMutation({
    mutationFn: async () => {
      if (bolunur) {
        const g: KismiFasonGovdesi = { adet: kAdet, firmaId: Number(firma!.id), terminGun: terminli ? gun : null, surum, ...(firma!.fason ? {} : { fasonIsaretle: true }) };
        await tekrarKorumaliGonder((d) => api.post<KismiFasonCevabi>(`/adimli-emirler/${emirId}/is-emirleri/${adim.id}/kismi-fason`, g, d), { istekKimligi: kimlik });
        return;
      }
      const govde: UretimYeriGovdesi = yer === 'ic'
        ? { opNo: adim.opNo, yer, firmaId: null, terminGun: null, surum }
        : { opNo: adim.opNo, yer, firmaId: Number(firma!.id), terminGun: terminli ? gun : null, surum, ...(firma!.fason ? {} : { fasonIsaretle: true }) };
      await api.post<AdimliEmirCevabi>(`/adimli-emirler/${emirId}/uretim-yeri`, govde);
    },
    onSuccess: async () => {
      bildir('tamam', bolunur
        ? `${isAdi(adim)}: ${String(kAdet)} adet kol olarak fasona ayrıldı; OP ${String(kismi!.katilimOpNo)} adımında ana emre katılır.`
        : `${isAdi(adim)} ${yer === 'ic' ? 'iç üretime' : 'fasona'} alındı.`);
      kapat();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Üretim yeri değişmedi.')); },
  });
  return (
    <Pencere acik kapat={kapat} baslik={`${isAdi(adim, adim.ad)}: nerede yapılsın?`} alt={(
      <>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={!gecerli} yukleniyor={yaz.isPending} onClick={() => yaz.mutate()}>Kaydet</Dugme>
      </>
    )}>
      <div className="tc-emir-form">
        <Secim etiket="Nerede yapılır" value={yer} onChange={(o) => yerYaz(o.target.value === 'fason' ? 'fason' : 'ic')}
          secenekler={[{ deger: 'ic', baslik: 'İç üretim (atölyede)' }, { deger: 'fason', baslik: 'Fason (dış)' }]} />
        {yer === 'fason' && (
          <>
            {firmalar.isError && <p className="tc-emir-hata">{hataIletisi(firmalar.error, 'Fason firmalar okunamadı.')}</p>}
            {firmalar.data && firmalar.data.firmalar.length === 0 && (
              <p className="tc-emir-not">Fason işaretli firma yok. Tedarikçiyi aramada bulup "Fason olarak işaretle ve kullan" ile seçin.</p>
            )}
            {kismiAcik && (
              <Secim etiket="Ne kadarı" value={ne} onChange={(o) => neYaz(o.target.value === 'kismi' ? 'kismi' : 'tamami')}
                secenekler={[{ deger: 'tamami', baslik: 'Tamamı fasonda' }, { deger: 'kismi', baslik: 'Bir kısmı fasonda' }]} />
            )}
            {bolunur && (
              <Girdi etiket="Fasona gidecek adet" inputMode="numeric" value={kismiAdet} onChange={(o) => kismiAdetYaz(o.target.value)}
                ipucu={`Emir ${String(kismi!.adet)} adet. Fasona giden kısım kol emri olarak ayrılır, OP ${String(kismi!.katilimOpNo)} adımında ana emre katılır; kalanı içeride yapılır.`} />
            )}
            {kismiYetkili && kismi === null && (
              <p className="tc-emir-not">Son adımın bir kısmı fasona ayrılamaz. Emri Böl ile partilere ayırın, sonra partinin adımını fasona alın.</p>
            )}
            <FasonFirmaSecici etiket="Fason firma" gorunurEtiket secim={firma} sec={firmaYaz} />
            <Girdi etiket="Termin (gün)" inputMode="numeric" value={termin} onChange={(o) => terminYaz(o.target.value)}
              ipucu="Firmanın teslim süresi; plan bu kadar gün bekler, atölye kapasitesi kullanılmaz. Boşsa geçmiş teslimatlardan, o da yoksa 1 haftadan alınır." />
          </>
        )}
        {yer === 'ic' && fasonda && (
          <p className="tc-emir-not">Adım atölyeye döner: önceki makine ve süreler varsa geri gelir, yoksa operasyonun varsayılan istasyonu ve süreleri yazılır.</p>
        )}
      </div>
    </Pencere>
  );
}
