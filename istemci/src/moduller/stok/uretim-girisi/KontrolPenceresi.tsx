import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import { TOPLAM_TURLERI } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKaydetCevabi, UretimGirisiKaydetGirdisi, UretimGirisiKontrolCevabi, UretimGirisiKontrolGirdisi, UretimGirisiSecimi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Bant, Dugme, DurumKutusu, Girdi, Pencere, Secim, useBildirim } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { api, ApiHatasi, hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useKorumaliKomut } from '../../../ortak/veri/korumali-komut.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { KonumSecici, type KonumSecimi } from '../KonumSecici.tsx';
import { hucreAdi } from './hucre.ts';
import { degisiklikler, farki, taslakGovdesi, type Degisiklik, type Taslak, type TaslakAdimi } from './taslak.ts';

const DIGER = 'Diğer';
const NEDENLER = ['Terminalde girilmedi', 'Yanlış adet girildi', 'İki kez girildi', 'Sayım yapıldı', DIGER].map((x) => ({ deger: x, baslik: x }));
const EN_COK_NEDEN = 500;
const secenek = (l: readonly { id: number; ad: string }[] | undefined) => (l ?? []).map((x) => ({ deger: String(x.id), baslik: x.ad }));
const TELAFI_SECENEKLERI = [{ id: 1, kip: 'gelecek', ad: 'SmartES’e sonra girilecek' }, { id: 2, kip: 'kalici', ad: 'SmartES’e girilmeyecek' }] as const;
const kimlik = (m: string): number | null => (m === '' ? null : Number(m));
const ondalik = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });

// Sunucu, kaydı bütünüyle deneyip geri alır; burada yazan her sayı o denemeden okunur, hiçbiri ekranda hesaplanmaz. Üreten ve hurda nedeni
// denemeyi değiştirebildiği için onlar seçilmeden denenmez; neden metni değiştirmez, her harfte yeniden denenmez.
export function KontrolPenceresi({ taslak, kapat, cikar, tazele, kaydedildi }: {
  taslak: Taslak; kapat: () => void; cikar: (d: Degisiklik) => void; tazele: (emirler: readonly UretimGirisiEmri[]) => void; kaydedildi: () => void;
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
  const l = degisiklikler(taslak);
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
    operasyonlar: taslakGovdesi(taslak).map((o) => ({ ...o, ...secimGovdesi(secilen[o.isEmriId]) })), operatorId: artis ? kimlik(ureten) : null, tarih: !gunlu || tarih === bugun ? null : tarih, neden: null, hurdaNedeniId: hurdaArtisi ? kimlik(hurdaNedeni) : null,
  };
  const denenir = !eksik.ureten && !eksik.hurda && !eksik.tarih;
  // Anahtarı stoktan ayrıdır: kayıttan sonra stok yenilenirken deneme bir daha koşmasın.
  const kontrol = useQuery({
    queryKey: ['uretim-girisi-kontrolu', govde], enabled: denenir, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    // Her deneme kendi kimliğiyle gider: aynı kimlik, araya giren kayıttan önceki sonucu geri verirdi.
    queryFn: () => api.post<UretimGirisiKontrolCevabi>('/stok/uretim-girisi-tablosu/kontrol', { ...govde, neden: nedenli ? 'Kontrol' : null } satisfies UretimGirisiKontrolGirdisi, { arkaPlan: true, kayitDegil: true, istekKimligi: yeniIstekKimligi() }),
  });
  const k = denenir ? kontrol.data : undefined;

  // Sayı bu arada değiştiyse o emrin bugünkü sayıları okunur: yazılan toplam durur, altındaki eski sayı yenilenir. Satır ekranda olmayabilir.
  const ayrinti = kontrol.error instanceof ApiHatasi ? kontrol.error.govde.ayrinti as { degisen?: { isEmriId: number }; secim?: UretimGirisiSecimi } | undefined : undefined;
  const degisen = ayrinti?.degisen;
  // Ret, kişinin seçmesi gerekeni söylüyorsa hata değil sorudur; seçilen alan sonraki denemelerde de değiştirilebilsin diye durur.
  const sorulan = ayrinti?.secim;
  const secimler = [...Object.values(secilen).flatMap((x) => [x.siparis, x.yer, x.telafi]).filter((x) => x !== undefined).filter((x) => taslak[x.secim.isEmriId] !== undefined && !ayniSecim(x.secim, sorulan)),
    ...(sorulan === undefined ? [] : [{ secim: sorulan, deger: null }])];
  const sec = (secim: UretimGirisiSecimi, deger: KonumSecimi | null): void => {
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
      bildir('tamam', [`${String(c.yazilan)} değişiklik kaydedildi.`, ...c.uyarilar].join(' '));
      kaydedildi();
      await Promise.all([istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }), istemci.invalidateQueries({ queryKey: ['uretim-emirleri'] })]);
    },
    // Ret, kontrolden sonra bir şeyin değiştiğini gösterir: yeniden denenir, kişi yeni sonucu görür.
    onError: () => { void kontrol.refetch(); },
  });
  const bas = () => {
    if (Object.values(eksik).some(Boolean)) { denendiYaz(true); return; }
    if (k !== undefined) kaydet.mutate({ ...govde, neden: nedenMetni === '' ? null : nedenMetni, onaylanan: k.engeller });
  };
  const emirler = [...new Map(l.map((d) => [d.adim.emirId, d.adim])).values()];
  const hazirDegil = denenir && (k === undefined || kontrol.isFetching);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Kontrol et ve kaydet" alt={<>
      <Dugme onClick={kapat}>Tabloya dön</Dugme>
      <Dugme tur="birincil" simge="check" disabled={hazirDegil} yukleniyor={kaydet.isPending} onClick={bas}>{(k?.engeller.length ?? 0) > 0 ? 'Uyarılarla kaydet' : 'Hepsini kaydet'}</Dugme>
    </>}>
      <div className="ug-kontrol">
        {kaydet.isError && !kontrol.isError && <Bant ton="hata">{hataIletisi(kaydet.error, 'Değişiklikler kaydedilemedi.')}</Bant>}
        {emirler.map((e) => <EmirDegisimi key={e.emirId} emirNo={e.emirNo} parca={e.parca} degisen={l.filter((d) => d.adim.emirId === e.emirId)} k={k} cikar={cikar} />)}
        <div className="ug-form">
          {artis && <Secim etiket="Üreten" required value={ureten} onChange={(o) => { uretenYaz(o.target.value); }} secenekler={secenek(secenekler.data?.operatorler)} bosSecenek="Seçin" {...hata(eksik.ureten)} />}
          {gunlu && <Girdi etiket="Tarih" type="date" max={bugun} value={tarih} onChange={(o) => { tarihYaz(o.target.value); }} {...hata(eksik.tarih, 'Bugün ya da önceki bir günü seçin.')} />}
          {hurdaArtisi && <Secim etiket="Hurda nedeni" required value={hurdaNedeni} onChange={(o) => { hurdaNedeniYaz(o.target.value); }} secenekler={secenek(secenekler.data?.hurdaNedenleri)} bosSecenek="Seçin" {...hata(eksik.hurda)} />}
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
        {denenir && sorulan !== undefined && !kontrol.isFetching && <Bant ton="bilgi">{hataIletisi(kontrol.error, 'Seçim gerekiyor.')}</Bant>}
        {k !== undefined && <Etki k={k} emirler={emirler} />}
        {k !== undefined && k.engeller.length > 0 && <Bant ton="uyari" baslik="Kaydedilirse"><ul className="ug-liste">{k.engeller.map((x) => <li key={`${String(x.isEmriId)}${x.metin}`}>{x.metin}</li>)}</ul></Bant>}
        {k !== undefined && k.uyarilar.length > 0 && <Bant ton="bilgi"><ul className="ug-liste">{k.uyarilar.map((x) => <li key={x}>{x}</li>)}</ul></Bant>}
        <p className="ug-not">Hepsi tek işlemde yazılır: biri yazılamazsa hiçbiri yazılmaz.</p>
      </div>
    </Pencere>
  );
}

type Secilen = Partial<Record<UretimGirisiSecimi['tur'], { secim: UretimGirisiSecimi; deger: KonumSecimi }>>;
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
function EksikSecim({ secim, deger, adim, sec }: { secim: UretimGirisiSecimi; deger: KonumSecimi | null; adim: TaslakAdimi; sec: (y: KonumSecimi | null) => void }) {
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

function EmirDegisimi({ emirNo, parca, degisen, k, cikar }: { emirNo: string; parca: string | null; degisen: readonly Degisiklik[]; k: UretimGirisiKontrolCevabi | undefined; cikar: (d: Degisiklik) => void }) {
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
              <Dugme simge="x" aria-label={`${emirNo} OP ${String(d.adim.opNo)} ${hucreAdi(d.adim.fason, d.tur)} değişikliğinden vazgeç`} onClick={() => { cikar(d); }}>Çıkar</Dugme>
            </li>
          );
        })}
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
