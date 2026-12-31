import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { TEKLIF_GEREKCESI_EN_COK, TEKLIF_GEREKCESI_GEREKIR, gecerlilikGecti, surumunGerekcesi } from '#paylasilan/teklif-uyarisi.ts';
import type { PlanTaslaklariCevabi, SiparisAyrintisi, SiparisDonusumCevabi, TeklifArsivNedeni, TeklifAyrintiCevabi, TeklifDurumu, TeklifSilmeCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import {
  BilgiListesi, GitBaglantisi, LogoBagi, LogodanIsareti, CokSatir, Dugme, DurumKutusu, Girdi, Kart, KilitliDeger, KilitliSutunNotu, OnayPenceresi, Pencere, Rozet, SayfaBasligi as TamBaslik, Secim,
  Sekmeler, Tablo, YETKI_ADI, panelKimligi, sekmeKimligi, useBildirim, type MenuOgesi, type Sekme, type Sutun, LogoRozeti, useLogoRozetleri,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { SiparisinLogoEksikleri } from '../logo/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TeklifBelgeleri } from './RfqBelgeleri.tsx';
import { PLAN_TASLAGI_GORUNUMU, SIPARIS_DURUMU, TEKLIF_ARSIV_NEDENI, TEKLIF_DURUMU, belirsizSayi, bosYap, bugun, kalanGun, kdvDegeri, kdvKutuMetni, kdvSecimleri, miktarMetni, paraMetni, sayiGirdisi, tarihMetni, zamanMetni, BELIRSIZ_SAYI, teklifKapaliMi } from './gorunum.ts';
import { KalemAdi } from './KalemAdi.tsx';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { LogoCariHazirligi } from './LogoCariHazirligi.tsx';

// 4153: Logo'daki ya da Logo'ya hiç gönderilmeyecek teklifte carinin Logo hazırlığı sorulmaz (uyarı gürültü olur).
const logoyaGitmez = (d: string | undefined): boolean => d === 'logoda' || d === 'gonderilmeyecek';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import { TeklifProjesiPenceresi } from './TeklifProjesiPenceresi.tsx';
import { TeklifSiparisUygula } from './TeklifSiparisUygula.tsx';
import { kabulSonrasiMi, onayNedenleri, surumOnayiBekler, surumVerilir } from './surum-kosullari.ts';
import { TeklifSurumFarki } from './TeklifSurumFarki.tsx';
import { SurumKosullari, SurumToplamlari, surumFiyatSutunlari } from './TeklifSurumu.tsx';
import { surumCakismasiMi, useFiyatGorur, useIskontoOnaylar, useOnaylayabilir, useKorumaliGonderim, useMaliyetToplamiGorur, useTerminOnaylar, useYazabilir, yazmaIletisi } from './yazma.ts';
import { useOnayOdagi } from './onay-odagi.ts';
import './siparisler.css';
import './teklif-ic.css';

type Satir = TeklifAyrintiCevabi['satirlar'][number];
type Dialog = 'kabul' | 'kabul-geri' | 'iskonto' | 'termin' | 'revizyon' | 'red' | 'siparis' | 'sil' | 'arsiv' | 'uygula' | 'proje' | 'kart';

// 3419 a: fiyatı verilmiş, siparişe dönmemiş teklif arşivlenir; fiyatı verilmemiş teklif silinir.
const ARSIVLENIR: readonly TeklifDurumu[] = ['onay-bekliyor', 'verildi', 'revizyon', 'red'];
const ARSIV_SECENEKLERI = (Object.entries(TEKLIF_ARSIV_NEDENI) as [TeklifArsivNedeni, string][]).map(([deger, baslik]) => ({ deger, baslik }));

// 4576 a: gerekçeli üç geçiş aynı pencereyi kullanır (uç, başarı iletisi, düğme ve alan adı).
const NOTLU = {
  revizyon: { baslik: 'Revizyon iste', yol: 'revizyon-iste', basari: 'Revizyon istendi.', dugme: 'Revizyon iste', etiket: 'Revizyon notu', tur: 'birincil' },
  red: { baslik: 'Teklifi reddet', yol: 'reddet', basari: 'Teklif reddedildi.', dugme: 'Reddet', etiket: 'Red gerekçesi', tur: 'tehlike' },
  'kabul-geri': { baslik: 'Müşteri kabulünü geri al', yol: 'kabul-geri-al', basari: 'Kabul geri alındı; teklif verilmiş duruma döndü.', dugme: 'Kabulü geri al', etiket: 'Geri alma gerekçesi', tur: 'tehlike' },
} as const;
type NotluDialog = keyof typeof NOTLU;
const notluMu = (d: Dialog | null): d is NotluDialog => d !== null && d in NOTLU;

// 4457: teklif içi bölümleri sipariş içi gibi sekmeli.
type Bolum = 'kalemler' | 'surumler' | 'planlar';

export function TeklifAyrinti() {
  const id = Number(useParams()['id']);
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazabilir = useYazabilir();
  const onaylayabilir = useOnaylayabilir();
  const kisiId = useOturum().data?.id ?? null;
  const iskontoOnaylar = useIskontoOnaylar();
  const fiyatGorur = useFiyatGorur();
  const maliyetGorur = useMaliyetToplamiGorur();
  const terminOnaylar = useTerminOnaylar();
  const donustur = useKorumaliGonderim();
  const [dialog, dialogYaz] = useState<Dialog | null>(null);
  const [not, notYaz] = useState('');
  const [arsivNedeni, arsivNedeniYaz] = useState<TeklifArsivNedeni | ''>('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [kartSatiri, kartSatiriYaz] = useState<Satir | null>(null);
  const [formAcik, formAcikYaz] = useState(false);
  const [bolum, bolumYaz] = useState<Bolum>('kalemler');
  const [donusum, donusumYaz] = useState({ musteriSiparisNo: '', siparisTarihi: bugun(), termin: '', kdvOrani: '20' });

  const teklif = useQuery({
    queryKey: anahtarlar.teklif(id),
    queryFn: () => api.get<TeklifAyrintiCevabi>(`/siparisler/teklifler/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
  const taslaklar = useQuery({
    queryKey: anahtarlar.planTaslaklari(id),
    queryFn: () => api.get<PlanTaslaklariCevabi>(`/siparisler/teklifler/${id}/plan-taslaklari`),
    enabled: Number.isInteger(id) && id > 0,
  });
  useOnayOdagi(teklif.data !== undefined && !taslaklar.isPending);
  // 4576 a: siparişe dönmüş teklifte kabul ancak bağlı sipariş iptalken geri alınır; pencere siparişin durumunu okuyup düğmeyi ona göre açar.
  const bagliSiparisId = dialog === 'kabul-geri' && teklif.data?.durum === 'siparis' ? teklif.data.siparisId : null;
  const bagliSiparis = useQuery({
    queryKey: anahtarlar.siparis(bagliSiparisId ?? 0),
    queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${String(bagliSiparisId)}`),
    enabled: bagliSiparisId !== null,
  });

  const yenile = (cevap: TeklifAyrintiCevabi) => {
    istemci.setQueryData(anahtarlar.teklif(id), cevap);
    void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
  };
  const kapat = () => { dialogYaz(null); notYaz(''); arsivNedeniYaz(''); hataYaz(null); };
  const hatayiYaz = (h: unknown, varsayilan: string) => {
    hataYaz(yazmaIletisi(h, varsayilan));
    if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.teklif(id) });
  };

  const komut = useMutation({
    mutationFn: ({ yol, govde }: { yol: string; govde: object; basari: string }) => api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${id}/${yol}`, govde),
    onSuccess: (cevap, { basari }) => { yenile(cevap); void istemci.invalidateQueries({ queryKey: anahtarlar.planTaslaklari(id) }); void istemci.invalidateQueries({ queryKey: anahtarlar.atolyeTaslaklari }); bildir('tamam', basari); kapat(); },
    onError: (h) => hatayiYaz(h, 'İşlem yapılamadı.'),
  });
  const siparise = useMutation({
    mutationFn: (govde: object) => donustur<SiparisDonusumCevabi>(`/siparisler/teklifler/${id}/siparise-donustur`, govde),
    onSuccess: (cevap) => {
      yenile(cevap.teklif);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
      bildir('tamam', 'Satış siparişi taslağı açıldı.');
      kapat();
      void gezin(`/siparisler/${cevap.siparisId}`);
    },
    onError: (h) => hatayiYaz(h, 'Sipariş açılamadı.'),
  });
  const sil = useMutation({
    mutationFn: (surum: number) => api.post<TeklifSilmeCevabi>(`/siparisler/teklifler/${id}/sil`, { surum }),
    onSuccess: (cevap) => {
      istemci.removeQueries({ queryKey: anahtarlar.teklif(id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
      bildir('tamam', `${cevap.no} silindi.`);
      kapat();
      void gezin('/siparisler/teklifler');
    },
    onError: (h) => hatayiYaz(h, 'Teklif silinemedi.'),
  });
  const kartBagla = useMutation({
    mutationFn: ({ satirId, malzemeNo, surum }: { satirId: number; malzemeNo: number; surum: number }) =>
      api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${id}/satirlar/${satirId}/kart-bagla`, { surum, malzemeNo }),
    onSuccess: (cevap) => { yenile(cevap); bildir('tamam', 'Malzeme seçildi.'); kartSatiriYaz(null); },
    onError: (h) => { kartSatiriYaz(null); bildir('hata', yazmaIletisi(h, 'Malzeme seçilemedi.')); if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.teklif(id) }); },
  });

  // 3344: Logo'ya gidiş rozeti başlıkta; nedeni rozetin ipucunda ve listede.
  const logo = useLogoRozetleri('teklif', Number.isSafeInteger(id) && id > 0 ? [id] : []);
  if (teklif.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (teklif.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(teklif.error, 'Teklif alınamadı')} yenile={() => { void teklif.refetch(); }} />;
  const t = teklif.data;
  const durum = TEKLIF_DURUMU[t.durum];
  const son = t.surumler.at(-1) ?? null;
  const gosterilen = t.kabulSurumu === null ? son : (t.surumler.find((s) => s.surumNo === t.kabulSurumu) ?? son);
  // 3461: sipariş kabul edilen sürümün KDV oranıyla açılır (oransız eski sürümde genel oran, o da yoksa 20). Oran teklifteki gibi
  // finansın oranlarından seçilir; teklifteki orandan ayrılırsa uyarı yazılır.
  const kabulKdv = t.surumler.find((s) => s.surumNo === t.kabulSurumu)?.kdvOrani ?? null;
  // Sipariş termini müşteriye verdiğimiz terminle açılır (kabul edilen sürüm); sürümde termin yoksa müşterinin istediği tarih.
  const kabulTermin = t.surumler.find((s) => s.surumNo === t.kabulSurumu)?.terminTarihi ?? null;
  const kdvSecimli = t.kdvSecenekleri.oranlar.length > 0;
  const kdvBaslangic = (kdvSecimli ? kdvDegeri : kdvKutuMetni)(kabulKdv ?? t.kdvSecenekleri.genel ?? '20');
  const kdvSapti = kabulKdv !== null && donusum.kdvOrani.trim() !== '' && !belirsizSayi(donusum.kdvOrani) && Number(sayiGirdisi(donusum.kdvOrani)) !== Number(kabulKdv);
  const kartsiz = t.satirlar.filter((s) => s.malzemeNo === null).length;
  const arsivde = t.arsiv !== null;
  // 3637: kabul edilmiş ve siparişe dönmüş teklife de sürüm verilir; teklif durumu değişmez, kabul edilen sürüm ve sipariş yerinde kalır.
  const kabulSonrasi = kabulSonrasiMi(t);
  const surumAcik = surumVerilir(t);
  // 4687: verilmiş teklifte yeni sürüm kalem, fiyat ve koşullarıyla "Düzenle"den verilir; ayrı "Yeni sürüm ver" yalnız kabulden sonra kalır.
  const duzenlenir = yazabilir && fiyatGorur && surumAcik && !kabulSonrasi && t.surumler.length > 0;
  const kabulBekleyen = kabulSonrasi && t.kabulSurumu !== null && son !== null && son.surumNo > t.kabulSurumu ? son : null;
  const kabulEdilecek = kabulSonrasi ? kabulBekleyen : son;
  const kabulGecikti = gecerlilikGecti(kabulEdilecek?.gecerlilik ?? null, bugun());
  // Sipariş kabul edilen sürümün fiyatlarında değilse "Siparişe uygula" açılır (siparişi değiştirmek siparisler.onayla yetkisidir).
  const uygulanir = !arsivde && t.durum === 'siparis' && t.siparisId !== null && t.kabulSurumu !== null && t.siparisteSurumNo !== t.kabulSurumu && onaylayabilir && fiyatGorur;
  const kartDegisir = yazabilir && !arsivde && t.durum !== 'red' && t.durum !== 'siparis';
  // 4687: kartı seçilmiş kalemde satırda arama durmaz. Kart, sürüm verilmeden "Düzenle"de, verildikten sonra bu listeden değişir.
  const kartlilar = kartDegisir && t.durum !== 'yeni' ? t.satirlar.filter((s) => s.malzemeNo !== null) : [];
  // Asıl denetim sunucudadır; düğme yalnız açana ve sipariş onay yetkilisine çizilir.
  const silinir = yazabilir && t.durum === 'yeni' && t.surumler.length === 0 && (t.olusturanId === kisiId || onaylayabilir);
  const arsivlenir = yazabilir && !arsivde && ARSIVLENIR.includes(t.durum);
  const logoda = logo.durum(id)?.durum === 'logoda';

  const ayriProjeli = t.satirlar.some((s) => (s.proje?.id ?? null) !== (t.proje?.id ?? null));
  const projeDegisir = yazabilir && !arsivde && t.durum !== 'siparis';
  // 4457: talep kalemleri ve gösterilen sürümün fiyatları tek tabloda; kart seçimi tek satır (kod, ad, ara simgesi).
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'tanim', baslik: 'Kalem', hucre: (s) => <KalemAdi s={s} /> },
    {
      anahtar: 'kart',
      baslik: 'Malzeme kartı',
      hucre: (s) => (
        <span className="tc-tk-kart">
          {s.malzemeNo === null ? <Rozet ton="uyari">Kart yok</Rozet> : (
            <span className="tc-tk-kart-ad" title={[s.malzemeAdi, ...s.aciklamalar].filter(Boolean).join(' · ')}>
              <span className="mono">{s.malzemeKodu ?? `Kart ${s.malzemeNo}`}</span>
              {s.malzemeAdi !== null && <span className="tc-sp-soluk">{s.malzemeAdi}</span>}
              {s.aciklamalar.length > 0 && <span className="tc-sp-soluk">{s.aciklamalar.join(' · ')}</span>}
            </span>
          )}
          {kartDegisir && s.malzemeNo === null && (
            <Dugme simge="search" aria-label={`${s.tanim} için malzeme seç`} onClick={() => kartSatiriYaz(s)} />
          )}
        </span>
      ),
    },
    // 4341: satış biriminde girilen kalem o birimle; kalemin birimindeki karşılığı altında (siparişteki gibi).
    {
      anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true,
      hucre: (s) => (s.siparisBirimi === null ? `${miktarMetni(s.miktar)}${s.birim ? ` ${s.birim}` : ''}` : (
        <span className="tc-sp-birimli">
          <span>{`${miktarMetni(s.siparisBirimi.miktar)} ${s.siparisBirimi.ad}`}</span>
          <span className="tc-sp-ipucu">{`${miktarMetni(s.miktar)}${s.birim ? ` ${s.birim}` : ''}`}</span>
        </span>
      )),
    },
    // 4612 a: kalemlerden biri başka projedeyse kalemin projesi görünür.
    ...(ayriProjeli ? [{ anahtar: 'proje', baslik: 'Proje', kirilmaz: true, hucre: (s: Satir) => <span className="mono">{s.proje?.kod ?? '—'}</span> }] : []),
    ...(gosterilen === null ? [] : surumFiyatSutunlari(t, gosterilen, fiyatGorur)),
  ];

  // 63 b: onay bekleyen teklifte sürüm (iskonto, fiyat, tutar) ve termin onayı ayrı bekler; hangisinin beklendiği sürümden ve plan taslağından okunur.
  const bekleyenTaslak = taslaklar.data?.taslaklar.find((x) => x.gorunum === 'onay-bekliyor') ?? null;
  const onayAsamasi = t.durum === 'onay-bekliyor' || kabulSonrasi;
  const iskontoBekler = surumOnayiBekler(t);
  const iskontoOnaylanir = iskontoOnaylar && !arsivde && onayAsamasi && iskontoBekler;
  const nedenler = son === null ? [] : onayNedenleri(son, t.paraBirimi, t.surumler.slice(0, -1));
  const nedenMetni = nedenler.length === 0 ? 'nedenini fiyat yetkisi olan görür' : nedenler.join('; ');
  const terminOnaylanir = terminOnaylar && !arsivde && t.durum === 'onay-bekliyor' && bekleyenTaslak !== null;
  const formBasilir = fiyatGorur && gosterilen !== null;
  // 4457: durumun tek ana işi başlıkta sağda (sıradaki ilk iş); öteki işler "Diğer işlemler" menüsünde (sipariş içi ve talep sayfası gibi).
  const siparisAc = () => { donusumYaz((d) => ({ ...d, ...(d.termin === '' && (kabulTermin ?? t.istenenTarih) !== null ? { termin: kabulTermin ?? t.istenenTarih ?? '' } : {}), kdvOrani: kdvBaslangic })); dialogYaz('siparis'); };
  type Is = MenuOgesi & { ana?: boolean; onay?: 'onayla' };
  const isler: Is[] = [
    ...(iskontoOnaylanir ? [{ anahtar: 'iskonto', baslik: 'Teklifi onayla', simge: 'check' as const, ana: true, onay: 'onayla' as const, sec: () => dialogYaz('iskonto') }] : []),
    ...(terminOnaylanir ? [{ anahtar: 'termin', baslik: 'Termini onayla', simge: 'gantt' as const, ana: true, onay: 'onayla' as const, sec: () => dialogYaz('termin') }] : []),
    ...(yazabilir && arsivde ? [{ anahtar: 'arsivden', baslik: 'Arşivden çıkar', simge: 'rotate' as const, ana: true, sec: () => komut.mutate({ yol: 'arsivden-cikar', govde: { surum: t.surum }, basari: 'Teklif arşivden çıkarıldı.' }) }] : []),
    ...(yazabilir && !arsivde && t.durum === 'kabul' ? [{ anahtar: 'siparis', baslik: 'Satış siparişine dönüştür', simge: 'next' as const, ana: true, sec: siparisAc }] : []),
    ...(uygulanir ? [{ anahtar: 'uygula', baslik: 'Siparişe uygula', simge: 'next' as const, ana: true, sec: () => dialogYaz('uygula') }] : []),
    ...(yazabilir && !arsivde && t.durum === 'verildi' && son ? [{ anahtar: 'kabul', baslik: 'Müşteri kabulünü kaydet', simge: 'check' as const, ana: true, sec: () => dialogYaz('kabul') }] : []),
    ...(yazabilir && !arsivde && kabulBekleyen !== null && !iskontoBekler ? [{ anahtar: 'kabul-yeni', baslik: `Sürüm ${kabulBekleyen.surumNo} kabulünü kaydet`, simge: 'check' as const, ana: true, sec: () => dialogYaz('kabul') }] : []),
    ...(yazabilir && fiyatGorur && surumAcik && !duzenlenir ? [{
      anahtar: 'surum', baslik: t.surumler.length === 0 ? 'Teklif ver' : 'Yeni sürüm ver', simge: 'next' as const, ana: t.durum === 'yeni' || t.durum === 'revizyon',
      sec: () => { void gezin(`/siparisler/teklifler/${t.id}/teklif-ver`); },
    }] : []),
    ...((yazabilir && !arsivde && t.durum === 'yeni') || duzenlenir ? [{ anahtar: 'duzenle', baslik: 'Düzenle', simge: 'edit' as const, ana: t.durum === 'revizyon', sec: () => { void gezin(`/siparisler/teklifler/${t.id}/duzenle`); } }] : []),
    ...(yazabilir && !arsivde && t.durum === 'verildi' ? [{ anahtar: 'revizyon', baslik: 'Revizyon iste', simge: 'rotate' as const, sec: () => dialogYaz('revizyon') }] : []),
    ...(kartlilar.length > 0 ? [{ anahtar: 'kart', baslik: 'Malzeme kartını değiştir', simge: 'search' as const, sec: () => dialogYaz('kart') }] : []),
    ...(projeDegisir ? [{ anahtar: 'proje', baslik: 'Projeyi değiştir', simge: 'target' as const, sec: () => dialogYaz('proje') }] : []),
    ...(arsivlenir ? [{ anahtar: 'arsiv', baslik: 'Arşivle', simge: 'box' as const, sec: () => dialogYaz('arsiv') }] : []),
    ...(silinir ? [{ anahtar: 'sil', baslik: 'Teklifi sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => dialogYaz('sil') }] : []),
    ...(yazabilir && !arsivde && kabulSonrasi ? [{ anahtar: 'kabul-geri', baslik: 'Kabulü geri al', simge: 'rotate' as const, sec: () => dialogYaz('kabul-geri') }] : []),
    ...(yazabilir && surumAcik && !kabulSonrasi ? [{ anahtar: 'red', baslik: 'Reddet', simge: 'x' as const, ton: 'tehlike' as const, sec: () => dialogYaz('red') }] : []),
  ];
  const ana = isler.find((x) => x.ana === true) ?? null;
  const menu: MenuOgesi[] = isler.filter((x) => x !== ana).map(({ ana: _a, onay: _o, ...m }) => m);
  const firma = t.firmaAd ?? `Firma ${t.firmaId}`;
  const gecerlilik = gosterilen?.gecerlilik ?? null;
  const gerekceNotu = gosterilen === null ? null : surumunGerekcesi(t.not, gosterilen.surumNo);
  const kalan = gecerlilik === null ? null : kalanGun(gecerlilik);
  const kilitli = <KilitliDeger yetki={YETKI_ADI.siparisFiyati} />;

  const notlu = NOTLU[notluMu(dialog) ? dialog : 'revizyon'];
  const bagli = bagliSiparis.data;
  const siparisAcik = bagli !== undefined && bagli.durum !== 'iptal';
  const geriAlinamaz = dialog === 'kabul-geri' && t.durum === 'siparis' && (bagli === undefined || siparisAcik);
  const notOnayla = () => {
    if (!notluMu(dialog)) return;
    if (not.trim() === '') { hataYaz('Not zorunlu.'); return; }
    hataYaz(null);
    komut.mutate({ yol: NOTLU[dialog].yol, govde: { surum: t.surum, not: not.trim() }, basari: NOTLU[dialog].basari });
  };
  const siparisOnayla = () => {
    const d = donusum;
    if (d.siparisTarihi === '' || d.termin === '' || d.kdvOrani.trim() === '') { hataYaz('Sipariş tarihi, termin ve KDV oranı zorunlu.'); return; }
    if (belirsizSayi(d.kdvOrani)) { hataYaz(BELIRSIZ_SAYI); return; }
    hataYaz(null);
    siparise.mutate({ surum: t.surum, musteriSiparisNo: bosYap(d.musteriSiparisNo), siparisTarihi: d.siparisTarihi, termin: d.termin, kdvOrani: sayiGirdisi(d.kdvOrani) });
  };

  return (
    <section className="tc-sp tc-tk-ic">
      <TamBaslik
        baslik={`${t.no} · ${firma}`}
        geri={{ etiket: 'Tekliflere dön', yap: () => { void gezin('/siparisler/teklifler'); } }}
        alt={(
          <span className="tc-tk-rozetler">
            {t.logodanAlindi === true && <LogodanIsareti />}
            <Rozet ton={durum.ton}>{durum.etiket}</Rozet>
            {arsivde && <Rozet ton="pasif" gorunum="cizgi">Arşivde</Rozet>}
            {kartsiz > 0 && t.durum !== 'siparis' && <Rozet ton="uyari" gorunum="cizgi">{`${kartsiz} kalemde kart yok`}</Rozet>}
            <LogoRozeti bilgi={logo.durum(id)} hata={logo.hata} baslik />
            <LogoCariHazirligi firmaId={t.firmaId} logoda={logo.hazir || logo.hata ? logoyaGitmez(logo.durum(id)?.durum) : null} crm={true} />
            <LogoBagi tur="teklif" id={id} bilgi={logo.durum(id)} />
          </span>
        )}
        eylemler={menu}
        ek={(
          <>
            {formBasilir && <Dugme simge="file" className="tc-sbaslik-birincil" title="Teklif formu (PDF)" onClick={() => formAcikYaz(true)}><span className="tc-sbaslik-birincil-metin">Teklif formu</span></Dugme>}
            {ana !== null && (
              <Dugme tur="birincil" simge={ana.simge} className="tc-tk-ana" data-onay-eylemi={ana.onay} onClick={ana.sec}
                yukleniyor={ana.anahtar === 'arsivden' && komut.isPending}>
                {ana.baslik}
              </Dugme>
            )}
          </>
        )}
      />
      <div className="tc-tk-bilgi">
        <BilgiListesi satirlar={[
          ['Konu', t.baslik],
          ['Müşteri', firma],
          ['Proje', t.proje === null || t.proje === undefined ? null : <GitBaglantisi key="proje" to={`/projeler/${String(t.proje.id)}`}>{`${t.proje.kod} · ${t.proje.ad}`}</GitBaglantisi>],
          ['Açılış', zamanMetni(t.olusturma)],
          ['İstenen teslim', t.istenenTarih === null ? null : tarihMetni(t.istenenTarih)],
          ...(t.rfqId === null ? [] : [['Dayandığı RFQ', <GitBaglantisi key="rfq" to={`/siparisler/rfq/${String(t.rfqId)}`}>{t.rfqNo ?? `RFQ ${String(t.rfqId)}`}</GitBaglantisi>] as const]),
        ]} />
        <BilgiListesi satirlar={[
          ['Sürüm', gosterilen === null ? 'Henüz verilmedi' : (
            <span key="s">
              {`${String(gosterilen.surumNo)}${t.kabulSurumu === gosterilen.surumNo ? ' · kabul edilen' : ''} · ${zamanMetni(gosterilen.olusturma)}`}
              {gosterilen.iskontoOnaylayan !== null && <> <Rozet ton="bilgi">{`Onaylayan: ${gosterilen.iskontoOnaylayan}`}</Rozet></>}
            </span>
          )],
          ['Tutar (KDV dahil)', gosterilen === null ? null : !fiyatGorur ? kilitli : paraMetni(gosterilen.genelToplam ?? gosterilen.toplam, t.paraBirimi)],
          ['Teslim', gosterilen === null ? null : [gosterilen.teslimGun === null ? null : `${String(gosterilen.teslimGun)} gün`, gosterilen.terminTarihi === null ? null : `termin ${tarihMetni(gosterilen.terminTarihi)}`].filter(Boolean).join(' · ') || null],
          ['Geçerlilik', gecerlilik === null ? null : <span key="g">{tarihMetni(gecerlilik)}{kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}>{kalan.gecikti ? ' · süresi doldu' : ` · ${kalan.metin}`}</span>}</span>],
        ]} />
      </div>
      {t.arsiv !== null && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>Teklif arşivde</strong>
          {` ${TEKLIF_ARSIV_NEDENI[t.arsiv.neden]} · ${t.arsiv.kisi ?? '—'} · ${zamanMetni(t.arsiv.an)}.${t.arsiv.not === null ? '' : ` ${t.arsiv.not.replace(/[.!?]$/, '')}.`} Arşivdeki teklife sürüm verilmez, kabul kaydedilmez.`}
        </p>
      )}
      {/* 4763: teklif Logo'dan alındıysa ve Logo'da sonradan değiştiyse ne değiştiği; teklif kendiliğinden değiştirilmez. */}
      <SiparisinLogoEksikleri tur="satis-teklifi" siparisId={t.id} durum={teklifKapaliMi(t) ? 'kapali' : 'onayli'} />
      {!arsivde && t.durum === 'yeni' && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>Fiyat bekleniyor</strong> {fiyatGorur ? '"Teklif ver" ile termin ve fiyatı girip ilk sürümü verin.' : 'Fiyatı fiyat yetkisi olan girip ilk sürümü verir.'}
        </p>
      )}
      {!arsivde && t.durum === 'onay-bekliyor' && son && (iskontoBekler || bekleyenTaslak === null) && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>Müdür onayı bekliyor</strong>
          {` Sürüm ${son.surumNo}: ${nedenMetni}. Müdür onaylayınca müşteriye gider. Onaylanmazsa yeni sürüm verin ya da reddedin.`}
        </p>
      )}
      {!arsivde && t.durum === 'onay-bekliyor' && bekleyenTaslak !== null && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>Termin onayı bekliyor</strong>
          {` İstenen termin ${tarihMetni(bekleyenTaslak.termin)} ${bekleyenTaslak.gecikenSayisi} siparişi geciktiriyor; plancı onaylayınca teklif müşteriye gider. Satış taslağı o zamana kadar planda yer tutar.`}
        </p>
      )}
      {!arsivde && t.durum === 'verildi' && son && (
        <p className="tc-sp-ipucu tc-tk-not" role="status"><strong>Teklif müşteride</strong> Müşteri kabulünü telefon ya da e-postayla bildirdiyse buradan kaydedin.</p>
      )}
      {gerekceNotu !== null && t.durum !== 'red' && t.durum !== 'revizyon' && <p className="tc-tk-not tc-tk-gerekce" role="status">{gerekceNotu}</p>}
      {t.durum === 'revizyon' && <p className="tc-sp-ipucu tc-tk-not" role="status"><strong>Müşteri revizyon istedi</strong> {t.not ?? 'Not bırakılmadı.'}</p>}
      {t.durum === 'kabul' && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>{`Müşteri sürüm ${t.kabulSurumu ?? ''} teklifini kabul etti`}</strong>
          {' '}Siparişe dönüştürün; fiyatlar kabul edilen sürümden alınır.
          {kartsiz > 0 && ` ${kartsiz} satırda malzeme seçilmedi; dönüştürmeden önce malzemeden seçin.`}
        </p>
      )}
      {!arsivde && kabulSonrasi && son !== null && t.kabulSurumu !== null && son.surumNo > t.kabulSurumu && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          {iskontoBekler
            ? <><strong>{`Sürüm ${son.surumNo} müdür onayı bekliyor`}</strong>{`: ${nedenMetni}. Müdür onaylayınca müşteriye gider. Kabul edilen sürüm ${t.kabulSurumu} yerinde kalır.`}</>
            : <><strong>{`Sürüm ${son.surumNo} müşteri kabulü bekliyor`}</strong>{` Kabul edilen sürüm ${t.kabulSurumu}${t.durum === 'siparis' ? ' ve sipariş' : ''} yerinde kalır; müşteri yeni sürümü kabul edince kaydedin. Kabul gelmezse yeni sürüm bekler, kabul edilen sürümü etkilemez.`}</>}
        </p>
      )}
      {!arsivde && t.durum === 'siparis' && t.kabulSurumu !== null && t.siparisteSurumNo !== t.kabulSurumu && (
        <p className="tc-sp-ipucu tc-tk-not" role="status"><strong>{t.siparisteSurumNo === null ? 'Sipariş elle değiştirilmiş' : 'Sipariş eski sürümde'}</strong>{t.siparisteSurumNo === null ? ` Hangi teklif sürümünden geldiği bilinmiyor; kabul edilen sürüm ${t.kabulSurumu} siparişe yazılmadı olabilir.` : ` Sipariş sürüm ${t.siparisteSurumNo} fiyatlarında; müşterinin kabul ettiği sürüm ${t.kabulSurumu}.`}{uygulanir ? ' "Siparişe uygula" ile fiyatlar siparişe geçer.' : ''}</p>
      )}
      {t.durum === 'red' && <p className="tc-sp-ipucu tc-tk-not" role="status"><strong>Teklif reddedildi</strong> {t.not ?? 'Gerekçe belirtilmedi.'}</p>}
      {t.durum === 'siparis' && (
        <p className="tc-sp-ipucu tc-tk-not" role="status">
          <strong>Satış siparişi açıldı</strong>
          {' '}
          {t.siparisId !== null && <Link to={`/siparisler/${t.siparisId}`}>Siparişe git</Link>}
        </p>
      )}

      {(() => {
        const kalemler = (
          // Sekme gövdesi zemine düz yazı gibi dökülmesin: kalemler ve koşullar ayrı, başlıklı kartlarda durur.
          <div className="tc-sp-yigin">
            <Kart baslik="Teklif kalemleri" simge="list">
              <div className="tc-sp-yigin">
                {!fiyatGorur && gosterilen !== null && <KilitliSutunNotu ne="Birim fiyat ve tutar sütunları" yetki={YETKI_ADI.siparisFiyati} />}
                <Tablo etiket="Teklif kalemleri" sutunlar={sutunlar} satirlar={t.satirlar} satirAnahtari={(s) => s.id} bosMesaj="Satır yok." />
                {gosterilen !== null && fiyatGorur && <SurumToplamlari teklif={t} surum={gosterilen} />}
              </div>
            </Kart>
            {(gosterilen !== null || t.aciklama || t.rfqId !== null) && (
              <Kart baslik="Koşullar ve notlar" simge="file">
                <div className="tc-sp-yigin">
                  {gosterilen !== null && <SurumKosullari surum={gosterilen} fiyatGorur={fiyatGorur} gecerlilikYok />}
                  {t.aciklama && <p className="tc-sp-not"><strong>Müşterinin notu</strong> {t.aciklama}</p>}
                  {t.rfqId !== null && <TeklifBelgeleri teklifId={t.id} />}
                </div>
              </Kart>
            )}
          </div>
        );
        const surumler = (
          <Kart baslik="Sürüm geçmişi" simge="layers">
            {t.surumler.length === 0 ? (
              <p className="tc-sp-soluk">Henüz sürüm verilmedi.</p>
            ) : (
              <ul className="tc-sp-surumler">
                {t.surumler.map((s, i) => ({ s, onceki: t.surumler[i - 1] ?? null })).reverse().map(({ s, onceki }) => (
                  <li key={s.surumNo}>
                    <span><strong>{`Sürüm ${s.surumNo}`}</strong> <span className="tc-sp-soluk">{zamanMetni(s.olusturma)}</span></span>
                    <span>{fiyatGorur && paraMetni(s.toplam, t.paraBirimi)}{s.iskontoOnaylayan !== null && <> <Rozet ton="bilgi">{`Onaylayan: ${s.iskontoOnaylayan}`}</Rozet></>}{t.kabulSurumu === s.surumNo && <> <Rozet ton="tamam">Kabul edilen</Rozet></>}{t.siparisteSurumNo === s.surumNo && <> <Rozet ton="bilgi">Siparişte</Rozet></>}{kabulSonrasi && t.kabulSurumu !== null && s.surumNo > t.kabulSurumu && <> <Rozet ton="uyari">Kabul bekliyor</Rozet></>}</span>
                    <TeklifSurumFarki teklif={t} surum={s} onceki={onceki} />
                  </li>
                ))}
              </ul>
            )}
          </Kart>
        );
        const planlar = (
          <Kart baslik="Plan taslakları" simge="gantt">
          <div className="tc-sp-yigin">
              {!maliyetGorur && <KilitliSutunNotu ne="Kâr oranı" yetki={YETKI_ADI.maliyet} />}
              <ul className="tc-sp-surumler" aria-label="Plan taslakları">
                {taslaklar.data?.taslaklar.map((x) => (
                  <li key={x.id}>
                    <span>
                      <Rozet ton={PLAN_TASLAGI_GORUNUMU[x.gorunum].ton}>{PLAN_TASLAGI_GORUNUMU[x.gorunum].etiket}</Rozet>
                      {' '}<span className="tc-sp-soluk">{`${x.surumNo === null ? '' : `Sürüm ${x.surumNo} · `}${zamanMetni(x.olusturma)}`}</span>
                    </span>
                    <span>
                      {`Termin ${tarihMetni(x.termin)}`}
                      {x.gecerlilik !== null && x.tur === 'satis' && ` · ${tarihMetni(x.gecerlilik)} tarihine kadar`}
                      {maliyetGorur && x.karOrani !== null && ` · %${miktarMetni(x.karOrani)} kâr`}
                      {x.onaylayan !== null && <> <Rozet ton="bilgi">{`Termin onayı: ${x.onaylayan}`}</Rozet></>}
                    </span>
                  </li>
                ))}
              </ul>
          </div>
          </Kart>
        );
        const planVar = (taslaklar.data?.taslaklar.length ?? 0) > 0;
        const sekmeler: Sekme<Bolum>[] = [
          { anahtar: 'kalemler', baslik: 'Kalemler', simge: 'list', sayi: t.satirlar.length },
          { anahtar: 'surumler', baslik: 'Sürümler', simge: 'layers', sayi: t.surumler.length },
          ...(planVar ? [{ anahtar: 'planlar' as const, baslik: 'Plan taslakları', simge: 'gantt' as const, sayi: taslaklar.data?.taslaklar.length ?? 0 }] : []),
        ];
        const secili = sekmeler.some((x) => x.anahtar === bolum) ? bolum : 'kalemler';
        const govde: Record<Bolum, ReactNode> = { kalemler, surumler, planlar };
        return (
          <>
            <Sekmeler etiket={`${t.no} bölümleri`} sekmeler={sekmeler} secili={secili} sec={bolumYaz} kimlik="tc-tk-ic" />
            <div role="tabpanel" className="tc-sp-sekme-govde" id={panelKimligi('tc-tk-ic', secili)} aria-labelledby={sekmeKimligi('tc-tk-ic', secili)}>{govde[secili]}</div>
          </>
        );
      })()}

      <OnayPenceresi
        acik={dialog === 'kabul' && kabulEdilecek !== null}
        baslik="Müşteri kabulünü kaydet"
        onayMetni="Kabulü kaydet"
        yukleniyor={komut.isPending}
        vazgec={kapat}
        onayla={() => {
          if (kabulEdilecek === null) return;
          if (kabulGecikti && not.trim() === '') { hataYaz(TEKLIF_GEREKCESI_GEREKIR); return; }
          komut.mutate({ yol: 'kabul', govde: { surum: t.surum, surumNo: kabulEdilecek.surumNo, ...(kabulGecikti ? { gerekce: not.trim() } : {}) }, basari: 'Kabul kaydedildi.' });
        }}
      >
        <div className="tc-sp-yigin">
          <p>{`${t.no}: müşteri sürüm ${kabulEdilecek?.surumNo ?? ''} teklifini kabul etti.`}</p>
          {t.durum === 'siparis' && <p className="tc-sp-ipucu">Sipariş yerinde kalır; fiyatları sonra "Siparişe uygula" ile geçirirsiniz.</p>}
          {kabulGecikti && (
            <>
              <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status"><strong>{`Geçerlilik tarihi geçmiş: ${tarihMetni(kabulEdilecek?.gecerlilik ?? null)}.`}</strong> Fiyatlar hâlâ geçerli değilse yeni sürüm verin; geçerliyse nedenini yazın.</p>
              <Girdi etiket="Devam gerekçesi" required autoComplete="off" maxLength={TEKLIF_GEREKCESI_EN_COK} value={not} onChange={(o) => notYaz(o.target.value)} />
            </>
          )}
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </OnayPenceresi>

      {t.kabulSurumu !== null && (
        <TeklifSiparisUygula teklif={t} surumNo={t.kabulSurumu} logoda={logoda} acik={dialog === 'uygula'} kapat={kapat} yenile={yenile} />
      )}

      <OnayPenceresi
        acik={dialog === 'iskonto' && son !== null}
        baslik="Teklifi onayla"
        onayMetni="Onayla"
        yukleniyor={komut.isPending}
        vazgec={kapat}
        onayla={() => komut.mutate({ yol: 'iskonto-onayla', govde: { surum: t.surum }, basari: bekleyenTaslak === null ? 'Teklif onaylandı; müşteriye verilebilir.' : 'Teklif onaylandı; termin onayı bekleniyor.' })}
      >
        <div className="tc-sp-yigin">
          <p>{`${t.no} sürüm ${son?.surumNo ?? ''}: ${nedenMetni}. Onaylayınca ${bekleyenTaslak === null ? 'teklif müşteriye gider' : 'yalnız termin onayı kalır'}.`}</p>
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </OnayPenceresi>

      <OnayPenceresi
        acik={dialog === 'termin' && bekleyenTaslak !== null}
        baslik="Termini onayla"
        onayMetni="Onayla"
        yukleniyor={komut.isPending}
        vazgec={kapat}
        onayla={() => komut.mutate({ yol: 'termin-onayla', govde: { surum: t.surum }, basari: 'Termin onaylandı.' })}
      >
        <div className="tc-sp-yigin">
          <p>{`${t.no}: ${tarihMetni(bekleyenTaslak?.termin ?? null)} termini ${bekleyenTaslak?.gecikenSayisi ?? 0} siparişi geciktirir. Onaylanınca satış taslağı planda kalır.`}</p>
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </OnayPenceresi>

      <OnayPenceresi
        acik={dialog === 'sil'}
        baslik={`${t.no} silinsin mi?`}
        onayMetni="Sil"
        tehlikeli
        yukleniyor={sil.isPending}
        vazgec={kapat}
        onayla={() => sil.mutate(t.surum)}
      >
        <div className="tc-sp-yigin">
          <p>Silinecekler:</p>
          <ul>
            <li>{`Teklif ${t.no} · ${t.firmaAd ?? `Firma ${t.firmaId}`} · ${t.baslik}`}</li>
            <li>{`${t.satirlar.length} kalem`}</li>
            {(taslaklar.data?.taslaklar.length ?? 0) > 0 && <li>{`${taslaklar.data?.taslaklar.length ?? 0} deneme taslağı`}</li>}
          </ul>
          <p className="tc-sp-hata">Bu işlem geri alınamaz.</p>
          <p className="tc-sp-ipucu">{`Bu teklife hiç fiyat verilmedi; müşteriye ve Logo'ya gitmedi. Kimin, ne zaman sildiği denetim kaydında kalır. ${t.no} numarası yeniden kullanılmaz.`}</p>
          <p className="tc-sp-ipucu">Müşteri reddettiyse silmeyin, "Reddet" kullanın; silme yanlış ya da gereksiz açılan teklif içindir.</p>
          {t.rfqNo !== null && <p className="tc-sp-ipucu">{`${t.rfqNo} GO aşamasına döner; teklif yeniden hazırlanabilir.`}</p>}
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </OnayPenceresi>

      <Pencere
        acik={dialog === 'arsiv'}
        kapat={kapat}
        baslik={`${t.no} arşivlensin mi?`}
        alt={(
          <>
            <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>Vazgeç</Dugme>
            <Dugme
              tur="birincil"
              simge="box"
              disabled={arsivNedeni === ''}
              yukleniyor={komut.isPending}
              onClick={() => {
                if (arsivNedeni === '') return;
                komut.mutate({ yol: 'arsivle', govde: { surum: t.surum, neden: arsivNedeni, not: not.trim() === '' ? null : not.trim() }, basari: 'Teklif arşivlendi.' });
              }}
            >
              Arşivle
            </Dugme>
          </>
        )}
      >
        <div className="tc-sp-yigin">
          <p>Teklif listeden kalkar, "Arşiv" sekmesine geçer. Sürümleri, fiyatları ve formu korunur; arşivden geri alınabilir.</p>
          <Secim
            etiket="Neden"
            required
            bosSecenek="Seçin"
            secenekler={ARSIV_SECENEKLERI}
            value={arsivNedeni}
            onChange={(o) => arsivNedeniYaz(o.target.value as TeklifArsivNedeni | '')}
          />
          <CokSatir etiket="Not (isteğe bağlı)" value={not} onChange={(o) => notYaz(o.target.value)} maxLength={500} />
          {logoda && <p className="tc-sp-bildirim" role="note">Bu teklif Logo'ya gitti. CORE Logo'dan silmez; gerekirse Logo'da kapatın.</p>}
          <p className="tc-sp-ipucu">Fiyat verilmiş teklif silinmez, arşivlenir. Arşivdeki teklife sürüm verilmez, kabul kaydedilmez; plandaki yeri kalkar.</p>
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </Pencere>

      <Pencere
        acik={notluMu(dialog)}
        kapat={kapat}
        baslik={notlu.baslik}
        alt={(
          <>
            <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
            <Dugme tur={notlu.tur} onClick={notOnayla} yukleniyor={komut.isPending} disabled={geriAlinamaz}>{notlu.dugme}</Dugme>
          </>
        )}
      >
        <div className="tc-sp-yigin">
          {dialog === 'kabul-geri' && t.durum !== 'siparis' && (
            <p className="tc-sp-ipucu">{`Kabul edilen sürüm ${t.kabulSurumu ?? ''} kabulsüz olur; teklif verilmiş duruma döner, sonra yeniden kabul ya da red kaydedilir.`}</p>
          )}
          {dialog === 'kabul-geri' && t.durum === 'siparis' && (
            <div className={siparisAcik ? 'tc-sp-uyari-kutu' : 'tc-sp-ipucu'} role="status">
              <p>
                {bagli === undefined ? 'Bağlı siparişin durumu okunuyor…'
                  : siparisAcik ? <><strong>{`Bağlı sipariş ${bagli.no} açık (${SIPARIS_DURUMU[bagli.durum].etiket.toLocaleLowerCase('tr')}).`}</strong> Önce siparişi iptal edin; açık sipariş kabul edilen fiyatla sürer, kabul geri alınmaz.</>
                    : <>{`Bağlı sipariş ${bagli.no} iptal edildi. Kabul geri alınır, teklif siparişten ayrılır; iptal edilen sipariş kaydı kalır.`}</>}
              </p>
              {t.siparisId !== null && <Link className="tc-sp-baglanti" to={`/siparisler/${t.siparisId}`}>Siparişe git</Link>}
            </div>
          )}
          <CokSatir etiket={notlu.etiket} required value={not} onChange={(o) => notYaz(o.target.value)} maxLength={500} />
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </Pencere>

      <Pencere
        acik={dialog === 'siparis'}
        kapat={kapat}
        baslik="Satış siparişine dönüştür"
        alt={(
          <>
            <Dugme onClick={kapat} disabled={siparise.isPending}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="next" onClick={siparisOnayla} yukleniyor={siparise.isPending}>Taslak sipariş aç</Dugme>
          </>
        )}
      >
        <div className="tc-sp-yigin">
          <p className="tc-sp-ipucu">Kalemler ve iskontolu fiyatlar kabul edilen sürümden alınır; sipariş taslak olarak açılır.</p>
          <Girdi etiket="Müşteri sipariş no" autoComplete="off" value={donusum.musteriSiparisNo} onChange={(o) => donusumYaz({ ...donusum, musteriSiparisNo: o.target.value })} />
          <Girdi etiket="Sipariş tarihi" type="date" required value={donusum.siparisTarihi} onChange={(o) => donusumYaz({ ...donusum, siparisTarihi: o.target.value })} />
          <Girdi etiket="Termin" type="date" required value={donusum.termin} onChange={(o) => donusumYaz({ ...donusum, termin: o.target.value })}
            {...(kabulTermin === null ? {} : { ipucu: `Kabul edilen teklifte ${tarihMetni(kabulTermin)}.` })} />
          {kdvSecimli
            ? <Secim etiket="KDV oranı" required bosSecenek="Seçin" secenekler={kdvSecimleri(t.kdvSecenekleri.oranlar, kabulKdv ?? '')}
              {...(kabulKdv === null || kdvSapti ? {} : { ipucu: `Kabul edilen teklifte %${miktarMetni(kabulKdv)}.` })}
              value={donusum.kdvOrani} onChange={(o) => donusumYaz({ ...donusum, kdvOrani: o.target.value })} />
            : <Girdi etiket="KDV oranı (%)" required inputMode="decimal" autoComplete="off"
              {...(kabulKdv === null || kdvSapti ? {} : { ipucu: `Kabul edilen teklifte %${miktarMetni(kabulKdv)}.` })}
              value={donusum.kdvOrani} onChange={(o) => donusumYaz({ ...donusum, kdvOrani: o.target.value })} />}
          {kdvSapti && kabulKdv !== null && (
            <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">{`Kabul edilen teklifte %${miktarMetni(kabulKdv)}; siparişe %${miktarMetni(kdvDegeri(sayiGirdisi(donusum.kdvOrani)))} yazılacak.`}</p>
          )}
          {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
        </div>
      </Pencere>

      {dialog === 'proje' && <TeklifProjesiPenceresi teklif={t} acik kapat={kapat} />}
      {gosterilen && fiyatGorur && <TeklifFormuPenceresi acik={formAcik} kapat={() => formAcikYaz(false)} teklif={t} surum={gosterilen} />}

      <Pencere acik={dialog === 'kart'} kapat={kapat} baslik="Malzeme kartını değiştir" alt={<Dugme onClick={kapat}>Vazgeç</Dugme>}>
        <div className="tc-sp-yigin">
          <p className="tc-sp-ipucu">Yalnız kalemin kartı değişir; tanım, miktar ve verilmiş fiyat aynı kalır.</p>
          {logoda && <p className="tc-sp-bildirim" role="note">Bu teklif Logo'ya gitti. Logo'daki teklifin malzemesi değişmez; gerekirse Logo'da düzeltin.</p>}
          <ul className="tc-sp-surumler" aria-label="Kartı olan kalemler">
            {kartlilar.map((s) => (
              <li key={s.id}>
                <span><strong>{s.tanim}</strong> <span className="tc-sp-soluk">{[s.malzemeKodu ?? `Kart ${String(s.malzemeNo)}`, s.malzemeAdi].filter(Boolean).join(' · ')}</span></span>
                <Dugme simge="search" aria-label={`${s.tanim} için malzeme değiştir`} onClick={() => { kapat(); kartSatiriYaz(s); }}>Değiştir</Dugme>
              </li>
            ))}
          </ul>
        </div>
      </Pencere>

      <MalzemeSecici
        acik={kartSatiri !== null}
        kapat={() => kartSatiriYaz(null)}
        sec={(kart) => { if (kartSatiri) kartBagla.mutate({ satirId: kartSatiri.id, malzemeNo: kart.no, surum: t.surum }); else kartSatiriYaz(null); }}
      />
    </section>
  );
}
