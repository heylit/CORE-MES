import { Fragment, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SmartesGonderCevabi, SmartesGonderGovdesi, SmartesGonderimHali, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import type { SmartesRozetDurumu } from '#paylasilan/sozlesme/smartes.ts';
import { Bant, Dugme, DurumKutusu, IsaretKutusu, Menu, Pencere, Rozet, Tablo, useBildirim, type MenuOgesi, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { SmartesAdimBilgisi, SmartesEmirBilgisi } from './SmartesRozeti.tsx';
import { BagKoparPenceresi, EslePenceresi } from './SmartesBagi.tsx';
import { KapatmaPenceresi } from './SmartesKapatma.tsx';
import { SayilarPenceresi } from './SmartesSayilari.tsx';
import { dalRozeti } from './ParcaBasligi.tsx';
import './smartes-islemleri.css';

// 5099: iş emrini SmartES'e kişi gönderir; rozetin kendisi menünün düğmesidir.
type Adim = SmartesGonderimOnizlemesi['adimlar'][number];
const ONBELLEK = ['smartes'] as const;
const GONDERME_YETKISI = 'uretim-emirleri.emir-ac';
// Bağı koparma ve silme yöneticinindir.
const YONETICI_YETKISI = 'ayarlar.yaz';
const useYetki = (islem: string): boolean => (useOturum().data?.islemler as readonly string[] | undefined)?.includes(islem) === true;
export const useSmartesGonderir = (): boolean => useYetki(GONDERME_YETKISI);

const HAL: Record<SmartesGonderimHali, { ad: string; ton: RozetTonu }> = {
  yeni: { ad: 'Yeni açılacak', ton: 'bilgi' }, degisti: { ad: 'Güncellenecek', ton: 'uyari' }, 'kucuk-degisim': { ad: 'Küçük değişiklik', ton: 'pasif' },
  guncel: { ad: 'Güncel', ton: 'tamam' }, pasif: { ad: 'Pasif; seçilirse açılır', ton: 'pasif' }, sirada: { ad: 'Sırada', ton: 'pasif' }, gitmez: { ad: 'Gitmez', ton: 'pasif' },
};
// 5766: alt parçanın adımı kendi rotasındaki OP ile okunur; emir içi iş numarası (iş emri kartındaki ve SmartES numarasındaki) yanında yazar.
const adimAdi = (a: Adim): string => (a.parca === null ? `OP ${String(a.opNo)} ${a.ad}`
  : a.parca.rotaOpNo === null ? `${a.ad} (ek adım, iş ${String(a.opNo)})` : `OP ${String(a.parca.rotaOpNo)} ${a.ad} (iş ${String(a.opNo)})`);
const YOK = '—';
const secilebilir = (a: Adim): boolean => a.hal !== 'gitmez' && a.hal !== 'guncel';
// Kişinin gönderme nedeni olan adım seçili gelir; tarih gibi küçük değişiklik, pasif iş ve zaten sırada olan adım istenirse seçilir.
const seciliGelir = (a: Adim): boolean => a.hal === 'yeni' || a.hal === 'degisti';
const farkMetni = (a: Adim, f: Adim['farklar'][number]): string => (f.eski === null && a.smartesNo === null ? `${f.alan} ${f.yeni ?? YOK}` : `${f.alan} ${f.eski ?? YOK} → ${f.yeni ?? YOK}`);
// Stok kodu ve operasyon kodu satır sonunda tireden bölünmesin; uzun değer sarar.
const BOLUNMEYEN_EN_COK = 24;
function gidecekHucresi(a: Adim): ReactNode {
  const parcalar = [...a.farklar.map((f) => farkMetni(a, f)), a.neden ?? ''].filter((x) => x !== '');
  return parcalar.length === 0 ? YOK : parcalar.map((m, k) => (
    <Fragment key={m}>{k === 0 ? null : m === a.neden ? '. ' : ', '}<span className={m.length <= BOLUNMEYEN_EN_COK ? 'tc-smartes-deger' : undefined}>{m}</span></Fragment>
  ));
}

// 5766: işin hangi makinede görüneceği gönderilmeden bilinir. SmartES karşılığı olmayan makine gitmez.
function makineHucresi(a: Adim): ReactNode {
  if (a.makineler === null) return YOK;
  const adi = (m: { ad: string; smartesKod: string | null }) => (m.smartesKod === null || m.smartesKod === m.ad ? m.ad : `${m.ad} (${m.smartesKod})`);
  const secilen = a.makineler.find((m) => m.secilen);
  const adaylar = a.makineler.filter((m) => !m.secilen && m.smartesKod !== null);
  const gider = a.makineler.some((m) => m.smartesKod !== null);
  return (
    <span className="tc-smartes-makine">
      <span>{secilen === undefined ? 'Makine seçilmedi' : adi(secilen)}</span>
      {secilen?.smartesKod === null && <Rozet ton="uyari" gorunum="cizgi">SmartES kodu yok, {gider ? 'yalnız aday gider' : 'makinesiz gider'}</Rozet>}
      {adaylar.length > 0 && <small>Aday: {adaylar.map(adi).join(', ')}</small>}
      {!gider && <small>Makineyi SmartES'te operatör seçer</small>}
    </span>
  );
}
const say = (b: Pick<SmartesEmirBilgisi, 'adimlar'>, d: SmartesRozetDurumu): number => b.adimlar.filter((a) => a.durum === d).length;
const ozetle = (b: Pick<SmartesEmirBilgisi, 'adimlar'>, durumlar: readonly (readonly [SmartesRozetDurumu, string])[]): string =>
  durumlar.map(([d, m]) => [say(b, d), m] as const).filter(([n]) => n > 0).map(([n, m]) => `${String(n)} adım ${m}`).join(', ');
// Yalnız kişinin göndermesini bekleyen adımlar.
export const gidecekOzeti = (b: Pick<SmartesEmirBilgisi, 'adimlar'>): string => ozetle(b, [['degisti', 'değişti'], ['gonderilmedi', 'gönderilmedi']]);
const menuOzeti = (b: Pick<SmartesEmirBilgisi, 'adimlar'>): string => ozetle(b, [
  ['gonderildi', 'güncel'], ['degisti', 'değişti'], ['gonderilmedi', 'gönderilmedi'], ['sirada', 'sırada'], ['proje-bekliyor', 'proje bekliyor'], ['yeniden-denenecek', 'yeniden denenecek'],
  ['guncelleme-bekliyor', 'güncelleme bekliyor'], ['durdu', 'durdu'], ['pasif', 'pasif'], ['kopuk', 'bağı kopuk'], ['acik-kaldi', 'SmartES\'te açık kaldı'],
]);
export const gonderilmeyiBekler = (a: Pick<SmartesAdimBilgisi, 'durum'>): boolean => a.durum === 'gonderilmedi' || a.durum === 'degisti';

// SmartES'in kabul ettiği iş emri. Duran adım hiç kabul edilmemiş de olabilir; onun numarası yalnız denenmiş numaradır.
const ACILMIS: readonly SmartesRozetDurumu[] = ['gonderildi', 'degisti', 'pasif', 'guncelleme-bekliyor', 'acik-kaldi'];
// Kabul edilmemiş adım eşlenir. Duran adım ikisi de olabilir: hangisi olduğunu sunucu bilir, uymayanı nedeniyle geri çevirir.
const ESLENIR: readonly SmartesRozetDurumu[] = ['gonderilmedi', 'kopuk', 'durdu'];
const KOPARILIR: readonly SmartesRozetDurumu[] = [...ACILMIS, 'durdu'];
// SmartES'te işi olan adımlar; bağı koparılmış iş de orada durur.
const KAPATILIR: readonly SmartesRozetDurumu[] = [...KOPARILIR, 'kopuk'];
const adimlari = (b: Pick<SmartesEmirBilgisi, 'adimlar'>, durumlar: readonly SmartesRozetDurumu[]) => b.adimlar.filter((a) => a.durum !== null && durumlar.includes(a.durum));

const gonderimAnahtari = (emirId: number) => [...ONBELLEK, 'gonderim', emirId] as const;
const onizlemeyiOku = (emirId: number) => api.get<SmartesGonderimOnizlemesi>(`/smartes/gonderim/${String(emirId)}`);

// Gönderim turu saniyeler içinde koşar: rozet hemen "Sırada" olur, sonucu iki gecikmeli okumayla görünür.
const SONUC_OKUMALARI_MS = [8_000, 20_000];
function tazele(istemci: QueryClient): void {
  const oku = () => { void istemci.invalidateQueries({ queryKey: ONBELLEK }); };
  oku();
  for (const ms of SONUC_OKUMALARI_MS) window.setTimeout(oku, ms);
}

// Uç tek istekte en çok 1000 adım alır.
const ISTEK_ADIMI = 1000;
export function useSmartesGonder(bitti: () => void = () => undefined) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: async (isEmirleri: readonly number[]): Promise<SmartesGonderCevabi> => {
      const toplam: SmartesGonderCevabi = { istenen: 0, atlanan: [] };
      for (let i = 0; i < isEmirleri.length; i += ISTEK_ADIMI) {
        const c = await api.post<SmartesGonderCevabi>('/smartes/gonder', { isEmirleri: isEmirleri.slice(i, i + ISTEK_ADIMI) } satisfies SmartesGonderGovdesi, { istekKimligi: yeniIstekKimligi() });
        toplam.istenen += c.istenen;
        toplam.atlanan.push(...c.atlanan);
      }
      return toplam;
    },
    onSuccess: ({ istenen, atlanan }) => {
      const ilk = atlanan[0];
      bildir(ilk === undefined ? 'tamam' : 'uyari', `${String(istenen)} adım SmartES'e gönderiliyor.${ilk === undefined ? '' : ` ${String(atlanan.length)} adım gitmedi: ${ilk.emirNo} OP ${String(ilk.opNo)}, ${ilk.neden}${atlanan.length > 1 ? ' ve ötekiler' : ''}.`}`);
      bitti();
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'SmartES\'e gönderilemedi.')); },
    onSettled: () => { tazele(istemci); },
  });
}

// `opNo` verilirse menü ve pencere yalnız o adım içindir. Gönderme yetkisi olmayan kişi yalnız sayıları görür; SmartES'te iş yoksa rozet düğmesizdir.
export function SmartesIslemMenusu({ bilgi, rozet, opNo }: { bilgi: Pick<SmartesEmirBilgisi, 'emirId' | 'adimlar'>; rozet: (acilir: boolean) => ReactNode; opNo?: number }) {
  const gonderir = useSmartesGonderir();
  const yonetir = useYetki(YONETICI_YETKISI);
  const [acik, acikYaz] = useState<'gonder' | 'esle' | 'sayilar' | 'pasif' | 'kopar' | 'sil' | null>(null);
  const durumlu = bilgi.adimlar.filter((a) => a.durum !== null);
  const bagli = durumlu.some((a) => ACILMIS.includes(a.durum!));
  if (!gonderir && !bagli) return <>{rozet(false)}</>;
  const yalnizPasif = durumlu.every((a) => a.durum === 'pasif');
  const beklemede = durumlu.every((a) => a.beklemede === true);
  const hepsiKaldi = durumlu.every((a) => a.durum === 'acik-kaldi');
  const eslenen = adimlari(bilgi, ESLENIR);
  const koparilan = adimlari(bilgi, KOPARILIR);
  const kapatilan = adimlari(bilgi, KAPATILIR);
  const kopukVar = durumlu.some((a) => a.durum === 'kopuk');
  const isYok = kopukVar || kapatilan.length > 0 ? null : 'SmartES\'te iş emri yok';
  const yalnizSirada = durumlu.every((a) => a.durum === 'sirada');
  const kapat = () => { acikYaz(null); };
  const ogeler: MenuOgesi[] = [...(gonderir ? [{
    anahtar: 'gonder', baslik: yalnizPasif ? 'SmartES\'te yeniden aç' : bagli ? 'Değişikliği gönder' : 'SmartES\'e gönder', simge: 'upload' as const, sec: () => { acikYaz('gonder'); },
    pasif: beklemede || yalnizSirada || hepsiKaldi, ...(beklemede ? { pasifNedeni: 'Emir beklemede' } : yalnizSirada ? { pasifNedeni: 'Zaten sırada, birazdan gider' } : hepsiKaldi ? { pasifNedeni: 'Adım CORE\'da bitti' } : {}),
  }] : []), {
    anahtar: 'sayilar', baslik: 'Üretim sayılarını göster', simge: 'download', sec: () => { acikYaz('sayilar'); },
    pasif: !bagli, ...(bagli ? {} : { pasifNedeni: kopukVar ? 'Bağı koparıldı' : 'SmartES\'te iş emri yok' }),
  }, ...(gonderir ? [{
    anahtar: 'esle', baslik: eslenen.length > 0 && eslenen.every((a) => a.durum === 'kopuk') ? 'SmartES\'teki işle yeniden eşle' : 'SmartES\'teki işle eşle', simge: 'search' as const, sec: () => { acikYaz('esle'); },
    pasif: eslenen.length === 0, ...(eslenen.length > 0 ? {} : { pasifNedeni: !bagli ? 'Gönderim sırada, sonucunu bekleyin' : opNo === undefined ? 'Eşlenecek adım yok' : 'Bu adım zaten bağlı' }),
  }, {
    anahtar: 'pasif', baslik: 'SmartES\'te pasife al', simge: 'pause' as const, sec: () => { acikYaz('pasif'); },
    pasif: isYok !== null || kapatilan.every((a) => a.durum === 'pasif'), ...(isYok !== null ? { pasifNedeni: isYok } : kapatilan.every((a) => a.durum === 'pasif') ? { pasifNedeni: 'Zaten pasif' } : {}),
  }] : []), ...(yonetir ? [{
    anahtar: 'kopar', baslik: 'Bağı kopar', simge: 'x' as const, ton: 'tehlike' as const, sec: () => { acikYaz('kopar'); },
    pasif: koparilan.length === 0, ...(koparilan.length > 0 ? {} : { pasifNedeni: 'Bağlı adım yok' }),
  }, {
    anahtar: 'sil', baslik: 'SmartES\'ten sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => { acikYaz('sil'); }, pasif: isYok !== null, ...(isYok === null ? {} : { pasifNedeni: isYok }),
  }] : [])];
  return (
    // Rozet tıklanabilir satırın içindedir: menüye basmak satırı açmaz.
    <span className="tc-smartes-islem" onClick={(o) => { o.stopPropagation(); }}>
      <Menu etiket={opNo === undefined ? 'SmartES işlemleri' : `OP ${String(opNo)} SmartES işlemleri`} simge={null} metin={rozet(true)} ogeler={ogeler}
        bilgi={<><b>SmartES</b><small>{menuOzeti(bilgi)}</small></>} />
      {acik === 'gonder' && <GonderPenceresi emirId={bilgi.emirId} opNo={opNo} kapat={kapat} />}
      {acik === 'esle' && eslenen.length > 0 && <EslePenceresi adimlar={eslenen} kapat={kapat} />}
      {acik === 'kopar' && koparilan.length > 0 && <BagKoparPenceresi adimlar={koparilan} kapat={kapat} />}
      {(acik === 'pasif' || acik === 'sil') && <KapatmaPenceresi islem={acik} emirId={bilgi.emirId} opNo={opNo} kapat={kapat} />}
      {acik === 'sayilar' && <SayilarPenceresi emirId={bilgi.emirId} kapat={kapat} />}
    </span>
  );
}

const degistir = <T,>(s: ReadonlySet<T>, x: T): ReadonlySet<T> => { const y = new Set(s); if (!y.delete(x)) y.add(x); return y; };

function GonderPenceresi({ emirId, opNo, kapat }: { emirId: number; opNo: number | undefined; kapat: () => void }) {
  const sorgu = useQuery({ queryKey: gonderimAnahtari(emirId), queryFn: () => onizlemeyiOku(emirId), staleTime: 0 });
  const gonder = useSmartesGonder(kapat);
  // Kişinin değiştirdiği işaretler; işaretsiz adım ilk seçimini korur, önizleme yenilenince seçim bozulmaz.
  const [cevrilen, cevrilenYaz] = useState<ReadonlySet<number>>(new Set());
  const adimlar = (sorgu.data?.adimlar ?? []).filter((a) => opNo === undefined || a.opNo === opNo);
  // Tek adımın penceresini açan kişi o adımı göndermek istiyordur.
  const secili = new Set(adimlar.filter((a) => secilebilir(a) && (seciliGelir(a) || opNo !== undefined) !== cevrilen.has(a.isEmriId)).map((a) => a.isEmriId));
  // Alt parçalı emirde sıra iş sırasıdır, her parça kendi başlığında; ötekinde gönderilecek adım önde.
  const parcali = adimlar.some((a) => a.parca !== null);
  const sirali = parcali ? adimlar : [...adimlar.filter(secilebilir), ...adimlar.filter((a) => !secilebilir(a))];
  const urun = sorgu.data?.urun;
  const parcaBasligi = (dal: string | undefined): ReactNode => {
    const p = dal === '' ? null : adimlar.find((a) => a.parca?.dal === dal)?.parca ?? null;
    const { kod, ad } = p ?? { kod: urun?.kod, ad: urun?.ad };
    return <span className="tc-smartes-parca">{dalRozeti(p?.dal ?? null)}<b className="tc-emir-kod">{kod ?? YOK}</b><span>{ad}</span></span>;
  };
  const kapali = sorgu.data?.baglantiAcik === false;
  const sutunlar: Sutun<Adim>[] = [
    { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: (a) => (secilebilir(a)
      ? <IsaretKutusu etiket={adimAdi(a)} checked={secili.has(a.isEmriId)} onChange={() => { cevrilenYaz((s) => degistir(s, a.isEmriId)); }} /> : <span className="tc-smartes-not">{adimAdi(a)}</span>) },
    { anahtar: 'makine', baslik: 'Makine', kartTamSatir: true, hucre: makineHucresi },
    { anahtar: 'hal', baslik: 'Ne olacak', hucre: (a) => <Rozet ton={HAL[a.hal].ton}>{HAL[a.hal].ad}</Rozet> },
    { anahtar: 'fark', baslik: 'Gidecek bilgi', kartTamSatir: true, hucre: gidecekHucresi },
    { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, hucre: (a) => a.smartesNo ?? YOK },
  ];
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${sorgu.data?.emirNo ?? 'Emir'}: SmartES'e gönder`} alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="upload" yukleniyor={gonder.isPending} disabled={secili.size === 0 || kapali} onClick={() => { gonder.mutate([...secili]); }}>
          {secili.size === 0 ? 'Gönderilecek adım yok' : `${String(secili.size)} adımı gönder`}
        </Dugme>
      </>
    )}>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Gönderilecek bilgi okunamadı.')} yenile={() => { void sorgu.refetch(); }} />
          : (
            <div className="tc-smartes-ic">
              {kapali && <Bant ton="uyari" rol="note">SmartES bağlantısı kapalı; açılmadan gönderilemez.</Bant>}
              {!sorgu.data.elle && <Bant ton="bilgi" rol="note">Gönderim otomatik: değişiklik kendiliğinden gider. Buradan gönderince sıra beklenmez.</Bant>}
              <Tablo etiket="Gönderilecek adımlar" sutunlar={sutunlar} satirlar={sirali} satirAnahtari={(a) => a.isEmriId}
                {...(parcali ? { grup: { yol: (a: Adim) => [a.parca?.dal ?? ''], baslik: (yol: readonly string[]) => parcaBasligi(yol[0]) } } : {})} />
            </div>
          )}
    </Pencere>
  );
}

interface TopluEmir { id: number; emirNo: string; parca: string; bilgi: SmartesEmirBilgisi }
export function TopluGonder({ emirler, kapat }: { emirler: readonly TopluEmir[]; kapat: () => void }) {
  const gonder = useSmartesGonder(kapat);
  const [cikan, cikanYaz] = useState<ReadonlySet<number>>(new Set());
  const secilen = emirler.filter((e) => !cikan.has(e.id));
  const sutunlar: Sutun<TopluEmir>[] = [
    { anahtar: 'emir', baslik: 'Emir', sabit: 'sol', hucre: (e) => <IsaretKutusu etiket={e.emirNo} checked={!cikan.has(e.id)} onChange={() => { cikanYaz((s) => degistir(s, e.id)); }} /> },
    { anahtar: 'parca', baslik: 'Parça', kartta: true, hucre: (e) => e.parca },
    { anahtar: 'ne', baslik: 'Gidecek', kartTamSatir: true, kartta: true, hucre: (e) => gidecekOzeti(e.bilgi) },
  ];
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik="SmartES'e gitmeyen emirler" alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="upload" yukleniyor={gonder.isPending} disabled={secilen.length === 0}
          onClick={() => { gonder.mutate(secilen.flatMap((e) => e.bilgi.adimlar.filter(gonderilmeyiBekler).map((a) => a.isEmriId))); }}>
          {secilen.length === 0 ? 'Emir seçin' : `${String(secilen.length)} emri gönder`}
        </Dugme>
      </>
    )}>
      <div className="tc-smartes-ic"><Tablo etiket="Gönderilecek emirler" kip="kayit" sutunlar={sutunlar} satirlar={emirler} satirAnahtari={(e) => e.id} /></div>
    </Pencere>
  );
}

// Emir plana alınınca: işler kendiliğinden gitmediği için kişiye söylenir, tek tıkla gönderilir. Önizleme okunamazsa ileti çıkmaz; emir
// listedeki "SmartES'e gitmeyen" süzgecinde durur.
const PLAN_BILDIRIMI_MS = 20_000;
export function useSmartesPlanBildirimi(): (emirId: number) => Promise<void> {
  const gonderir = useSmartesGonderir();
  const { bildir } = useBildirim();
  const gonder = useSmartesGonder();
  return async (emirId) => {
    if (!gonderir) return;
    const g = await onizlemeyiOku(emirId).catch(() => null);
    const yeniler = g?.elle === true && g.baglantiAcik ? g.adimlar.filter((a) => a.hal === 'yeni').map((a) => a.isEmriId) : [];
    if (yeniler.length === 0) return;
    bildir('uyari', 'İşler SmartES\'e henüz gönderilmedi.', { eylem: { etiket: 'SmartES\'e gönder', yap: () => { gonder.mutate(yeniler); } }, sure: PLAN_BILDIRIMI_MS });
  };
}
