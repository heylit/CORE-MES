import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import { TOPLAM_TURLERI } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKaydetCevabi, UretimGirisiKaydetGirdisi, UretimGirisiKontrolCevabi, UretimGirisiKontrolGirdisi, UretimGirisiSecimi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Bant, Dugme, DurumKutusu, FasonMalzemesiSorulari, Girdi, IsaretKutusu, malzemeAnahtari, malzemeCevabi, MalzemeSecimiNedeni, Pencere, secilmemisMalzeme, Secim, useBildirim, type FasonMalzemeKararlari } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { api, ApiHatasi, hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useKorumaliKomut } from '../../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { FasonFirmaAlani, fasonFirmaHatasi, type FasonFirmaSecimi } from '../../uretim-emirleri/disari.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { KonumSecici, type KonumSecimi } from '../KonumSecici.tsx';
import { bitirebilir, hucreAdi } from './hucre.ts';
import { bitirilecekler, degisiklikler, farki, taslakGovdesi, type Degisiklik, type Taslak, type TaslakAdimi } from './taslak.ts';

const DIGER = 'Diğer';
const NEDENLER = ['Terminalde girilmedi', 'Yanlış adet girildi', 'İki kez girildi', 'Sayım yapıldı', DIGER].map((x) => ({ deger: x, baslik: x }));
const EN_COK_NEDEN = 500;
const secenek = (l: readonly { id: number; ad: string }[] | undefined) => (l ?? []).map((x) => ({ deger: String(x.id), baslik: x.ad }));
const TELAFI_SECENEKLERI = [{ id: 1, kip: 'gelecek', ad: 'SmartES’e sonra girilecek' }, { id: 2, kip: 'kalici', ad: 'SmartES’e girilmeyecek' }] as const;
const BEKLEMEDEN_SONUCU = 'Bitirirseniz sonradan kabul edilen parça bu operasyonu kendi kolunda yapar, ana emre sonraki operasyonda katılır.';
const kimlik = (m: string): number | null => (m === '' ? null : Number(m));
const ondalik = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });

// Sunucu, kaydı bütünüyle deneyip geri alır; burada yazan her sayı o denemeden okunur, hiçbiri ekranda hesaplanmaz. Üreten ve hurda nedeni
// denemeyi değiştirebildiği için onlar seçilmeden denenmez; neden metni değiştirmez, her harfte yeniden denenmez.
export function KontrolPenceresi({ taslak, kapat, cikar, tazele, kaydedildi }: {
  taslak: Taslak; kapat: () => void; cikar: (isEmriId: number, tur: Degisiklik['tur'] | 'bitir') => void; tazele: (emirler: readonly UretimGirisiEmri[]) => void; kaydedildi: () => void;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const bugun = tesisGunu(Date.now());
  const [ureten, uretenYaz] = useState('');
  const [tarih, tarihYaz] = useState(bugun);
  const [neden, nedenYaz] = useState('');
  const [aciklama, aciklamaYaz] = useState('');
  const [hurdaNedeni, hurdaNedeniYaz] = useState('');
  const [denendi, denendiYaz] = useState(false);
  const [secilen, secilenYaz] = useState<Readonly<Record<number, Secilen>>>({});
  const [firmalar, firmalarYaz] = useState<Readonly<Record<number, SorulanFirma>>>({});
  const [malzemeler, malzemelerYaz] = useState<Readonly<Record<number, SorulanMalzemeler>>>({});
  // "Beklemeden bitir" işaretli operasyonlar; kutu her açılışta boştur. Deneme reddedilse de işaret kaldırılabilsin diye satırıyla durur.
  const [beklemeden, beklemedenYaz] = useState<Readonly<Record<number, Bekleyen>>>({});
  const yetki = useYetki();
  const l = degisiklikler(taslak);
  const bitecek = bitirilecekler(taslak);
  // Üreten ve hurda nedeni yalnız sayılan operasyonundur; fason gidişinin ve dönüşünün günü seçilir.
  const gunlu = l.some((d) => farki(d.toplam) > 0);
  const artis = l.some((d) => !d.adim.fason && farki(d.toplam) > 0);
  const azalis = l.some((d) => farki(d.toplam) < 0);
  const hurdaArtisi = l.some((d) => !d.adim.fason && d.tur === 'hurda' && farki(d.toplam) > 0);
  // SmartES'in saydığı operasyonda SmartES'ten ayrılmanın nedeni artışta da yazılır.
  const nedenli = azalis || l.some((d) => d.adim.smartes && !d.adim.fason);
  const nedenMetni = neden === DIGER ? aciklama.trim() : neden;
  // Azalma eski kaydı düzeltir ve kayıt anıyla yazılır; gün yalnız eklenenindir.
  const eksik = { ureten: artis && ureten === '', hurda: hurdaArtisi && hurdaNedeni === '', neden: nedenli && neden === '', aciklama: neden === DIGER && nedenMetni === '', tarih: gunlu && (tarih === '' || tarih > bugun) };
  const hata = (kosul: boolean, metin = 'Seçin.') => (denendi && kosul ? { hata: metin } : {});

  const secenekler = useQuery({ queryKey: anahtarlar.liste('uretim-girisi-secenekleri', {}), queryFn: () => api.get<ElleHareketSecenekleri>('/adimli-emirler/elle-hareket/secenekler') });
  const govde: UretimGirisiKontrolGirdisi = {
    operasyonlar: taslakGovdesi(taslak, new Set(Object.keys(beklemeden).map(Number))).map((o) => ({ ...o, ...secimGovdesi(secilen[o.isEmriId]), ...firmaGovdesi(firmalar[o.isEmriId]), ...malzemeGovdesi(malzemeler[o.isEmriId]) })), operatorId: artis ? kimlik(ureten) : null, tarih: !gunlu || tarih === bugun ? null : tarih, neden: null, hurdaNedeniId: hurdaArtisi ? kimlik(hurdaNedeni) : null,
  };
  const denenir = !eksik.ureten && !eksik.hurda && !eksik.tarih;
  // Anahtarı stoktan ayrıdır: kayıttan sonra stok yenilenirken deneme bir daha koşmasın.
  const kontrol = useQuery({
    queryKey: ['uretim-girisi-kontrolu', govde], enabled: denenir, placeholderData: keepPreviousData, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    // Her deneme kendi kimliğiyle gider: aynı kimlik, araya giren kayıttan önceki sonucu geri verirdi.
    queryFn: () => api.post<UretimGirisiKontrolCevabi>('/stok/uretim-girisi-tablosu/kontrol', { ...govde, neden: nedenli ? 'Kontrol' : null } satisfies UretimGirisiKontrolGirdisi, { arkaPlan: true, kayitDegil: true, istekKimligi: yeniIstekKimligi() }),
  });
  const k = denenir && !kontrol.isPlaceholderData ? kontrol.data : undefined;
  // Yeni deneme sürerken önceki cevabın kutusu yerinde kalır; işaretleyen kişinin altından kaymaz.
  const bekleyenler = [...new Map([...Object.values(beklemeden), ...(denenir ? kontrol.data?.bekleyen ?? [] : [])].map((b) => [b.isEmriId, b])).values()]
    .filter((b) => { const a = taslak[b.isEmriId]; return a !== undefined && a.bitir === undefined && b.bitirilebilir && bitirebilir(a.fason, yetki.var); }).sort((a, b) => a.isEmriId - b.isEmriId);

  // Sayı bu arada değiştiyse o emrin bugünkü sayıları okunur: yazılan toplam durur, altındaki eski sayı yenilenir. Satır ekranda olmayabilir.
  const ayrinti = kontrol.error instanceof ApiHatasi ? kontrol.error.govde.ayrinti as { degisen?: { isEmriId: number }; secim?: UretimGirisiSecimi } | undefined : undefined;
  const degisen = ayrinti?.degisen;
  // Ret, kişinin seçmesi gerekeni söylüyorsa hata değil sorudur; seçilen alan sonraki denemelerde de değiştirilebilsin diye durur.
  const sorulan = ayrinti?.secim;
  const secimler: { secim: YerliSecim; deger: KonumSecimi | null }[] = [...Object.values(secilen).flatMap((x) => [x.siparis, x.yer, x.telafi]).filter((x) => x !== undefined).filter((x) => taslak[x.secim.isEmriId] !== undefined && !ayniSecim(x.secim, sorulan)),
    ...(sorulan === undefined || sorulan.tur === 'firma' || sorulan.tur === 'malzeme' ? [] : [{ secim: sorulan, deger: null }])];
  // Seçilen firma onay beklerken ya da sunucu siparişi yeniden okurken soru yinelenir; seçim yerinde kalır.
  const firmaSorulari = Object.values(sorulan?.tur === 'firma' ? { ...firmalar, [sorulan.isEmriId]: { secim: sorulan, deger: firmalar[sorulan.isEmriId]?.deger } } : firmalar)
    .filter((x) => taslak[x.secim.isEmriId] !== undefined).sort((a, b) => a.secim.isEmriId - b.secim.isEmriId);
  // Sorulmayan malzemenin cevabı durur; yeniden sorulan (stok araya girip değişti) yeni yerleriyle, seçilmemiş gelir.
  const malzemeSorulari = Object.values(sorulan?.tur === 'malzeme' ? { ...malzemeler, [sorulan.isEmriId]: malzemeyiEkle(malzemeler[sorulan.isEmriId], sorulan.kalem) } : malzemeler)
    .filter((x) => taslak[x.kalem.isEmriId] !== undefined).sort((a, b) => a.kalem.isEmriId - b.kalem.isEmriId);
  const sec = (secim: YerliSecim, deger: KonumSecimi | null): void => {
    secilenYaz((e) => { const { [secim.tur]: _, ...oteki } = e[secim.isEmriId] ?? {}; return { ...e, [secim.isEmriId]: deger === null ? oteki : { ...oteki, [secim.tur]: { secim, deger } } }; });
  };
  const degisenAdim = degisen === undefined ? undefined : taslak[degisen.isEmriId];
  const yenile = async (): Promise<void> => {
    if (degisenAdim === undefined) { await kontrol.refetch(); return; }
    const c = await api.get<UretimGirisiCevabi>(`/stok/uretim-girisi-tablosu?${new URLSearchParams({ suzgec: 'hepsi', ara: degisenAdim.emirNo }).toString()}`);
    // Önce tablo: ekrandaki satır taslağın altındaki sayıyı kendi sayısına çeker.
    await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    tazele(c.satirlar);
  };

  const kaydet = useKorumaliKomut<UretimGirisiKaydetGirdisi, UretimGirisiKaydetCevabi>({
    gonder: (g, deneme) => api.post('/stok/uretim-girisi-tablosu/kaydet', g, deneme),
    onSuccess: async (c) => {
      bildir('tamam', [c.yazilan > 0 ? `${String(c.yazilan)} değişiklik kaydedildi.` : null, c.bitirilen > 0 ? `${String(c.bitirilen)} operasyon bitirildi.` : null, ...c.uyarilar].filter(Boolean).join(' '));
      kaydedildi();
      await Promise.all([istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }), istemci.invalidateQueries({ queryKey: ['uretim-emirleri'] })]);
    },
    // Ret, kontrolden sonra bir şeyin değiştiğini gösterir: yeniden denenir, kişi yeni sonucu görür.
    onError: () => { void kontrol.refetch(); },
  });
  const bas = () => {
    if (Object.values(eksik).some(Boolean)) { denendiYaz(true); return; }
    if (k === undefined) return;
    // Kişi "açık kalacak" sonucunu gördü: beklenen parça o arada hurda olsa da operasyon kendiliğinden bitmez.
    const acikKalan = new Set(k.bekleyen.map((b) => b.isEmriId));
    kaydet.mutate({ ...govde, operasyonlar: govde.operasyonlar.map((o) => (o.bitir === undefined && acikKalan.has(o.isEmriId) ? { ...o, bitir: false } : o)), neden: nedenMetni === '' ? null : nedenMetni, onaylanan: k.engeller });
  };
  const emirler = [...new Map([...l.map((d) => d.adim), ...bitecek].sort((a, b) => a.emirId - b.emirId).map((a) => [a.emirId, a])).values()];
  const hazirDegil = denenir && (k === undefined || kontrol.isFetching);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Kontrol et ve kaydet" alt={<>
      <MalzemeSecimiNedeni sayi={denenir ? malzemeSorulari.reduce((t, x) => t + secilmemisMalzeme([x.kalem], x.kararlar), 0) : 0} />
      <Dugme onClick={kapat}>Tabloya dön</Dugme>
      <Dugme tur="birincil" simge="check" disabled={hazirDegil} yukleniyor={kaydet.isPending} onClick={bas}>{(k?.engeller.length ?? 0) > 0 ? 'Uyarılarla kaydet' : 'Hepsini kaydet'}</Dugme>
    </>}>
      <div className="ug-kontrol">
        {kaydet.isError && !kontrol.isError && <Bant ton="hata">{hataIletisi(kaydet.error, 'Değişiklikler kaydedilemedi.')}</Bant>}
        {emirler.map((e) => <EmirDegisimi key={e.emirId} emirNo={e.emirNo} parca={e.parca} degisen={l.filter((d) => d.adim.emirId === e.emirId)} bitecek={bitecek.filter((a) => a.emirId === e.emirId)} k={k} cikar={cikar} />)}
        <div className="ug-form">
          {artis && <Secim etiket="Üreten" required value={ureten} onChange={(o) => { uretenYaz(o.target.value); }} secenekler={secenek(secenekler.data?.operatorler)} bosSecenek="Seçin" {...hata(eksik.ureten)} />}
          {gunlu && <Girdi etiket="Tarih" type="date" max={bugun} value={tarih} onChange={(o) => { tarihYaz(o.target.value); }} {...hata(eksik.tarih, 'Bugün ya da önceki bir günü seçin.')} />}
          {hurdaArtisi && <Secim etiket="Hurda nedeni" required value={hurdaNedeni} onChange={(o) => { hurdaNedeniYaz(o.target.value); }} secenekler={secenek(secenekler.data?.hurdaNedenleri)} bosSecenek="Seçin" {...hata(eksik.hurda)} />}
          {firmaSorulari.map(({ secim, deger }) => {
            const firmaYaz = (y: SorulanFirma['deger']): void => { firmalarYaz((e) => ({ ...e, [secim.isEmriId]: { secim, deger: y } })); };
            const op = `OP ${String(taslak[secim.isEmriId]!.opNo)}`;
            const eksikOnay = onayEksigi(deger);
            return (
              <div key={`firma${String(secim.isEmriId)}`} className="ug-firma">
                {deger !== BELLI_DEGIL && <FasonFirmaAlani etiket={`${op}, fason firması`} f={{ id: null, ad: null, siparis: secim.siparis }} secim={deger} yazabilir={yetki.var('uretim-emirleri.duzenle')} sec={firmaYaz} {...(eksikOnay === null ? {} : { hata: eksikOnay })} />}
                <IsaretKutusu etiket={`${op}: firma henüz belli değil`} checked={deger === BELLI_DEGIL} onChange={(o) => { firmaYaz(o.target.checked ? BELLI_DEGIL : undefined); }} />
              </div>
            );
          })}
          {malzemeSorulari.map((x) => (
            <FasonMalzemesiSorulari key={`malzeme${String(x.kalem.isEmriId)}`} kalemler={[x.kalem]} kararlar={x.kararlar} yenilenen={x.yenilenen}
              sec={(anahtar, karar) => { malzemelerYaz((e) => ({ ...e, [x.kalem.isEmriId]: { ...x, kararlar: { ...x.kararlar, [anahtar]: karar }, yenilenen: new Set([...x.yenilenen].filter((a) => a !== anahtar)) } })); }} />
          ))}
          {secimler.map(({ secim, deger }) => <EksikSecim key={`${secim.tur}${String(secim.isEmriId)}`} secim={secim} deger={deger} adim={taslak[secim.isEmriId]!} sec={(y) => { sec(secim, y); }} />)}
          <Secim etiket={nedenli ? 'Neden' : 'Neden (isteğe bağlı)'} required={nedenli} value={neden} onChange={(o) => { nedenYaz(o.target.value); }} secenekler={NEDENLER} bosSecenek="Seçin" {...hata(eksik.neden)} />
          {neden === DIGER && <Girdi etiket="Açıklama" required maxLength={EN_COK_NEDEN} value={aciklama} onChange={(o) => { aciklamaYaz(o.target.value); }} {...hata(eksik.aciklama, 'Yazın.')} />}
        </div>
        {secenekler.isError && <DurumKutusu durum="hata" hata={secenekler.error} mesaj="Üreten ve hurda nedenleri alınamadı." yenile={() => { void secenekler.refetch(); }} />}
        {!denenir && <p className="ug-not">{eksik.tarih ? 'Tarihi' : eksik.ureten ? 'Üreteni' : 'Hurda nedenini'} seçince stokta ne değişeceği burada yazar.</p>}
        {hazirDegil && !kontrol.isError && <DurumKutusu durum="yukleniyor" />}
        {denenir && kontrol.isError && !kontrol.isFetching && sorulan === undefined && (
          <Bant ton="hata" baslik="Bu hâliyle kaydedilemez" eylem={<Dugme simge="rotate" onClick={() => { void yenile(); }}>{degisenAdim === undefined ? 'Yeniden kontrol et' : 'Yeni sayıları getir'}</Dugme>}>
            {degisenAdim === undefined ? '' : `${degisenAdim.emirNo} OP ${String(degisenAdim.opNo)}: `}{hataIletisi(kontrol.error, 'Kontrol yapılamadı.')}
          </Bant>
        )}
        {denenir && sorulan !== undefined && !kontrol.isFetching && onayEksigi(firmalar[sorulan.isEmriId]?.deger) === null && <Bant ton="bilgi">{hataIletisi(kontrol.error, 'Seçim gerekiyor.')}</Bant>}
        {bekleyenler.map((b) => (
          <div key={b.isEmriId} className="ug-bekleme">
            <IsaretKutusu etiket={`${emirler.length > 1 ? `${taslak[b.isEmriId]!.emirNo} ` : ''}OP ${String(b.opNo)}: ${sayiYaz(b.adet)} parçayı beklemeden bitir`} checked={beklemeden[b.isEmriId] !== undefined}
              onChange={(o) => { beklemedenYaz(({ [b.isEmriId]: _, ...oteki }) => (o.target.checked ? { ...oteki, [b.isEmriId]: b } : oteki)); }} />
            <p className="ug-not">{BEKLEMEDEN_SONUCU}</p>
          </div>
        ))}
        {k !== undefined && <Etki k={k} emirler={emirler} />}
        {k !== undefined && k.engeller.length > 0 && <Bant ton="uyari" baslik="Kaydedilirse"><ul className="ug-liste">{k.engeller.map((x) => <li key={`${String(x.isEmriId)}${x.metin}`}>{x.metin}</li>)}</ul></Bant>}
        {k !== undefined && k.uyarilar.length > 0 && <Bant ton="bilgi"><ul className="ug-liste">{k.uyarilar.map((x) => <li key={x}>{x}</li>)}</ul></Bant>}
        <p className="ug-not">Hepsi tek işlemde yazılır: biri yazılamazsa hiçbiri yazılmaz.</p>
      </div>
    </Pencere>
  );
}

type Bekleyen = UretimGirisiKontrolCevabi['bekleyen'][number];
type FirmaSecimi = Extract<UretimGirisiSecimi, { tur: 'firma' }>;
type MalzemeSecimi = Extract<UretimGirisiSecimi, { tur: 'malzeme' }>;
type YerliSecim = Exclude<UretimGirisiSecimi, FirmaSecimi | MalzemeSecimi>;
const BELLI_DEGIL = 'belli-degil';
// deger undefined: kişi henüz seçmedi, siparişin kayıtlı tedarikçisi önerilebilir. BELLI_DEGIL: kişi firmayı boş geçti.
interface SorulanFirma { secim: FirmaSecimi; deger: FasonFirmaSecimi | typeof BELLI_DEGIL | null | undefined }
interface SorulanMalzemeler { kalem: MalzemeSecimi['kalem']; kararlar: FasonMalzemeKararlari; yenilenen: ReadonlySet<string> }
// Yeniden sorulan malzeme yerinde yenilenir: sırası değişse kişinin ikinci dokunuşu öteki malzemeyi cevaplardı.
const malzemeyiEkle = (eski: SorulanMalzemeler | undefined, kalem: MalzemeSecimi['kalem']): SorulanMalzemeler => {
  const yeni = new Map(kalem.malzemeler.map((m) => [malzemeAnahtari(kalem, m), m]));
  const eskiler = eski?.kalem.malzemeler ?? [], onceki = new Set(eskiler.map((m) => malzemeAnahtari(kalem, m)));
  return {
    kalem: { ...kalem, malzemeler: [...eskiler.map((m) => yeni.get(malzemeAnahtari(kalem, m)) ?? m), ...[...yeni].filter(([a]) => !onceki.has(a)).map(([, m]) => m)] },
    kararlar: Object.fromEntries(Object.entries(eski?.kararlar ?? {}).filter(([a]) => !yeni.has(a))),
    yenilenen: new Set([...eski?.yenilenen ?? [], ...[...yeni.keys()].filter((a) => eski?.kararlar[a] !== undefined)]),
  };
};
const malzemeGovdesi = (x: SorulanMalzemeler | undefined): Pick<UretimGirisiKontrolGirdisi['operasyonlar'][number], 'malzemeler'> => {
  const l = (x?.kalem.malzemeler ?? []).flatMap((m) => { const karar = x!.kararlar[malzemeAnahtari(x!.kalem, m)]; return karar === undefined ? [] : [malzemeCevabi(m, karar)]; });
  return l.length === 0 ? {} : { malzemeler: l };
};
type Secilen = Partial<Record<YerliSecim['tur'], { secim: YerliSecim; deger: KonumSecimi }>>;
// İşaretsiz firma, "Fason olarak işaretle ve kullan" onayı verilmeden gönderilmez; eksik olan firma değil onaydır, alanın altında yazar.
const onayEksigi = (f: SorulanFirma['deger']): string | null => (f == null || f === BELLI_DEGIL ? null : fasonFirmaHatasi(1, f));
const firmaGovdesi = (x: SorulanFirma | undefined): Pick<UretimGirisiKontrolGirdisi['operasyonlar'][number], 'firmaId' | 'fasonIsaretle' | 'firmasiz'> => {
  const f = x?.deger ?? null;
  if (f === BELLI_DEGIL) return { firmasiz: true };
  return f === null || onayEksigi(f) !== null ? {} : { firmaId: Number(f.id), ...(f.isaretle ? { fasonIsaretle: true } : {}) };
};
const ayniSecim = (a: UretimGirisiSecimi, b: UretimGirisiSecimi | undefined): boolean => a.tur === b?.tur && a.isEmriId === b.isEmriId;
const secimGovdesi = (s: Secilen | undefined): Pick<UretimGirisiKontrolGirdisi['operasyonlar'][number], 'siparisSatirId' | 'hedefKonumId' | 'telafi'> => ({
  ...(s?.siparis === undefined ? {} : { siparisSatirId: s.siparis.deger.id }), ...(s?.yer === undefined ? {} : { hedefKonumId: s.yer.deger.id }),
  ...(s?.telafi === undefined ? {} : { telafi: TELAFI_SECENEKLERI.find((x) => x.id === s.telafi!.deger.id)!.kip }),
});
// Seçimin sonucu yöne göre ayrılır: SmartES'in sonraki sayımından yalnız aynı yöndeki fark düşülür.
const TELAFI_SONUCU = {
  gelecek: {
    artis: 'SmartES bu adedi sayınca ikinci kez yazılmaz. SmartES’e girilmezse, sonraki üretimden bu kadar adet CORE’a yazılmaz.',
    azalis: 'SmartES’te bu düzeltme yapılınca CORE’da ikinci kez düşülmez.',
  },
  kalici: {
    artis: 'SmartES bu adedi sonradan sayarsa CORE’a ikinci kez yazılabilir; gelen adedi aşarsa yazılmaz.',
    azalis: 'SmartES bu düzeltmeyi yine de yaparsa CORE’da ikinci kez düşülebilir.',
  },
} as const;
function EksikSecim({ secim, deger, adim, sec }: { secim: YerliSecim; deger: KonumSecimi | null; adim: TaslakAdimi; sec: (y: KonumSecimi | null) => void }) {
  const { opNo } = adim;
  if (secim.tur === 'yer') return <KonumSecici etiket={`OP ${String(opNo)}, parçanın döneceği yer`} zorunlu deger={deger} degistir={sec} />;
  const telafi = secim.tur === 'telafi';
  const secenekler = telafi ? TELAFI_SECENEKLERI : secim.secenekler;
  const kip = telafi ? TELAFI_SECENEKLERI.find((x) => x.id === deger?.id)?.kip : undefined;
  const farklar = TOPLAM_TURLERI.flatMap((t) => (adim[t] === undefined ? [] : [farki(adim[t])]));
  return (
    <>
      <Secim etiket={`OP ${String(opNo)}, ${telafi ? 'SmartES’ten farkı' : 'dönüşün siparişi'}`} required value={deger === null ? '' : String(deger.id)} secenekler={secenek(secenekler)} bosSecenek="Seçin"
        onChange={(o) => { const x = secenekler.find((y) => String(y.id) === o.target.value); sec(x === undefined ? null : { id: x.id, etiket: x.ad }); }} />
      {kip !== undefined && farklar.some((f) => f > 0) && <p className="ug-not">{TELAFI_SONUCU[kip].artis}</p>}
      {kip !== undefined && farklar.some((f) => f < 0) && <p className="ug-not">{TELAFI_SONUCU[kip].azalis}</p>}
    </>
  );
}

function EmirDegisimi({ emirNo, parca, degisen, bitecek, k, cikar }: {
  emirNo: string; parca: string | null; degisen: readonly Degisiklik[]; bitecek: readonly TaslakAdimi[]; k: UretimGirisiKontrolCevabi | undefined; cikar: (isEmriId: number, tur: Degisiklik['tur'] | 'bitir') => void;
}) {
  const beklenen = new Map(k?.bekleyen.map((b) => [b.isEmriId, b.metin]));
  const dusulen = k?.dusulen.filter((d) => degisen.some((x) => x.adim.isEmriId === d.isEmriId && x.tur === d.tur)) ?? [];
  return (
    <section className="ug-plan">
      <h3>{emirNo} {parca !== null && <small>{parca}</small>}</h3>
      <ul>
        {degisen.map((d) => {
          const f = farki(d.toplam);
          const kayitlar = dusulen.filter((x) => x.isEmriId === d.adim.isEmriId && x.tur === d.tur);
          return (
            <li key={`${String(d.adim.isEmriId)}${d.tur}`}>
              <span>
                <b>OP {d.adim.opNo} {d.adim.ad}, {hucreAdi(d.adim.fason, d.tur)}: <span>{sayiYaz(d.toplam.eski ?? 0)} → {sayiYaz(d.toplam.yeni)}</span></b>
                <small>{sayiYaz(Math.abs(f))} {d.adim.fason ? 'adet' : hucreAdi(false, d.tur)} {f > 0 ? 'eklenecek' : 'düşülecek'}{k?.yenidenAcilan.includes(d.adim.isEmriId) === true && '; bitmiş operasyon aynı işlemde açılıp yeniden biter'}</small>
                {kayitlar.map((x) => <small key={`${x.zaman}${String(x.eski)}`}>{zamanMetni(x.zaman)} {x.kisi}{x.lot === null ? '' : `, lot ${x.lot}`}: kayıt {sayiYaz(x.eski)} yerine {sayiYaz(x.yeni)} olur</small>)}
              </span>
              <Dugme simge="x" aria-label={`${emirNo} OP ${String(d.adim.opNo)} ${hucreAdi(d.adim.fason, d.tur)} değişikliğinden vazgeç`} onClick={() => { cikar(d.adim.isEmriId, d.tur); }}>Çıkar</Dugme>
            </li>
          );
        })}
        {bitecek.map((a) => (
          <li key={`b${String(a.isEmriId)}`}>
            <span><b>OP {a.opNo} {a.ad}: bitirilecek</b><small>Adedi tamam; {sayiYaz(a.gorulen.saglam ?? 0)} {hucreAdi(a.fason, 'saglam')}, {sayiYaz(a.gorulen.hurda ?? 0)} {hucreAdi(a.fason, 'hurda')}</small>
              {beklenen.has(a.isEmriId) && <small>{beklenen.get(a.isEmriId)} {BEKLEMEDEN_SONUCU}</small>}</span>
            <Dugme simge="x" aria-label={`${emirNo} OP ${String(a.opNo)} bitirmekten vazgeç`} onClick={() => { cikar(a.isEmriId, 'bitir'); }}>Çıkar</Dugme>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Seçilen üretene ve nedene bağlı olduğundan formun altındadır: seçince sonuç, kişinin elindeki alanı kaydırmadan görünür.
function Etki({ k, emirler }: { k: UretimGirisiKontrolCevabi; emirler: readonly { emirId: number; emirNo: string }[] }) {
  const l = emirler.map((e) => ({
    ...e, kalanlar: k.operasyonlar.filter((o) => o.emirId === e.emirId && o.once.kalan !== o.sonra.kalan && o.sonra.kalan !== null),
    bitisler: k.operasyonlar.filter((o) => o.emirId === e.emirId && o.once.bitti !== o.sonra.bitti), stok: k.stok.filter((s) => s.emirId === e.emirId),
  })).filter((e) => e.kalanlar.length + e.bitisler.length + e.stok.length > 0);
  return (
    <section className="ug-plan ug-etki">
      {l.map((e) => (
        <div key={e.emirId}>
          <h4>{emirler.length > 1 ? `${e.emirNo}, kayıttan sonra` : 'Kayıttan sonra'}</h4>
          <dl>
            {e.kalanlar.map((o) => <div key={o.isEmriId}><dt>OP {o.opNo} {o.ad}, kalan</dt><dd>{sayiYaz(o.once.kalan ?? 0)} → {sayiYaz(o.sonra.kalan!)}</dd></div>)}
            {e.bitisler.map((o) => <div key={`b${String(o.isEmriId)}`}><dt>OP {o.opNo} {o.ad}</dt><dd>{o.sonra.bitti ? 'biter' : 'açık kalır'}</dd></div>)}
            {e.stok.map((s) => <div key={s.malzemeId}><dt>{s.malzeme}, stokta</dt><dd>{Number(s.fark) > 0 ? '+' : ''}{ondalik.format(Number(s.fark))} {s.birim}</dd></div>)}
          </dl>
        </div>
      ))}
    </section>
  );
}
