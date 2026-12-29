import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalKabulSatirlariCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-satirlari.ts';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, FasonIsleriCevabi, KonumlarCevabi, MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { FasonFazlasiPenceresi, fasonFazlasiBilgisi, fasonFazlasiSonucu, fasonFazlasiniOnayla, fasonMalzemesiBilgisi, FasonMalzemesiPenceresi, fasonMalzemesiniYanitla, fasonMalzemesiYanitliMi, Dugme, KodOkuyucu, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useGonderimKilidi } from '../../ortak/veri/korumali-komut.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { gecerliGetiren, getirenAlanlari, type GetirenSecimi } from './getiren.ts';
import { birimliMiktar } from './gorunum.ts';
import { KimGetirdi } from './KimGetirdi.tsx';
import { KabulAsimiPenceresi, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { hataMetni, korumaliPost } from './ortak.tsx';
import { EslesmeDurumu, IslenenBlogu, bosSatir, farkliOnaysiz, siparistenSatir } from './MalKabul.tsx';
import { PanelMalKabul, type YazilanKabul } from './PanelMalKabul.tsx';
import { fasonDonusGovdesi, firmadaKalan, type FasonIsi } from './TerminalFasonDonusu.tsx';
import { bekleyenKabuller, fasonSatiriMi } from './TerminalMalKabul.tsx';

// 3388 a: depo terminalinde mal kabul standart terminal düzenindedir (sıradaki işler, kadran, Kabul +1 / Ret +1, Başlat-Bitir). Bu dosya
// terminale işleri ve yazan pencereleri verir; düzen terminalindir. Kabul edilen adet terminalde sayılır, Stok'a Bitir'de tek kayıtla yazılır.

export interface KabulIsi {
  satir: AcikSiparisSatiri;
  tur: 'fason' | 'satin-alma';
  // Fason işi (firmadaki parça); bulunamazsa null. Satın almada hep null.
  fason: FasonIsi | null;
  // Beklenen adet: fasonda firmada kalan (fazlası sayılır, Bitir'de sorulur), satın almada null (kabul okutmayla, birimiyle yapılır).
  hedef: number | null;
}

// Firmanın fason kutusu sipariş satırında yoktur: kutuların işleri okunur, iş emri ile eşlenir (kutu sayısı firma sayısı kadardır).
function useFasonIsleri(etkin: boolean) {
  const kutular = useQuery({ queryKey: anahtarlar.liste('fason-kutulari', {}), queryFn: () => api.get<KonumlarCevabi>('/stok/konumlar?tur=fason&sayfaBoyu=200'), enabled: etkin });
  const idler = (kutular.data?.satirlar ?? []).map((k) => k.id);
  const isler = useQueries({
    queries: idler.map((kutu) => ({ queryKey: anahtarlar.liste('fason-isleri', { kutu }), queryFn: () => api.get<FasonIsleriCevabi>(`/stok/fason-isleri?konumId=${String(kutu)}`) })),
  });
  const harita = new Map<number, FasonIsi>();
  for (const q of isler) for (const x of q.data?.isler ?? []) if (!harita.has(x.isEmriId)) harita.set(x.isEmriId, x);
  return { harita, yukleniyor: etkin && (kutular.isPending || isler.some((q) => q.isPending)), hata: kutular.error ?? isler.find((q) => q.error)?.error ?? null };
}

export const kabulIsleri = (satirlar: readonly AcikSiparisSatiri[], fasonlar: ReadonlyMap<number, FasonIsi>): KabulIsi[] => bekleyenKabuller(satirlar).map((satir) => {
  if (!fasonSatiriMi(satir)) return { satir, tur: 'satin-alma', fason: null, hedef: null };
  const fason = fasonlar.get(satir.isEmriId!) ?? null;
  return { satir, tur: 'fason', fason, hedef: fason ? firmadaKalan(fason) : null };
});

// Terminalin mal kabul işleri; yetkisizde istek gitmez ve liste null'dır.
export function useKabulIsleri(): { isler: KabulIsi[] | null; yukleniyor: boolean; hata: string | null; yenile: () => void } {
  const giris = (useOturum().data?.islemler ?? []).includes('stok.giris');
  const acik = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari'), enabled: giris });
  const f = useFasonIsleri(giris && (acik.data?.satirlar ?? []).some(fasonSatiriMi));
  const hata = acik.error ?? f.hata;
  return {
    isler: giris && acik.data && !f.yukleniyor ? kabulIsleri(acik.data.satirlar, f.harita) : null,
    yukleniyor: giris && (acik.isPending || f.yukleniyor),
    hata: hata ? hataMetni(hata) : null,
    yenile: () => { void acik.refetch(); },
  };
}

export const kabulKalani = (is: KabulIsi): string => birimliMiktar(is.satir.kalanMiktar, is.satir.birim);

// Bitir'deki onay: dönen kart, kabul ve firmada kalan; yazınca parça karantinaya girer ve GKK'ya düşer. Mal kabulde ret yoktur:
// uygunsuzluk GKK'nin kararıdır. "Malzeme dönmedi" ikinci dokunuşla hizmet teslimi yazar.
// acikKaldi: girilenin bir kısmı stokta firmada görünmediği için işlenmedi; iş firmada açık kalır, terminal onu bitmiş göstermez.
// uyarili: iletide kişinin haber vermesi ya da tamamlaması gereken bir şey yazar.
export function FasonKabulOnayi({ is, kabul, vazgec, yazildi }: { is: KabulIsi; kabul: number; vazgec: () => void; yazildi: (ileti: string, acikKaldi: boolean, uyarili: boolean) => void }) {
  const istemci = useQueryClient();
  const kilitli = useGonderimKilidi();
  const [donmedi, donmediYaz] = useState(false);
  // 3712: sipariş satırının işlediği parçadan farklı kart dönüyorsa Mal kabul ekranındaki aynı blok ve onay; onay yalnız o kart için geçerlidir.
  const [onayliKart, onayliKartYaz] = useState('');
  const [getirenSecimi, getirenSecimiYaz] = useState<GetirenSecimi | null>(null);
  const oneri = is.satir.getiren ?? null;
  const yaz = useMutation({
    mutationFn: (g: MalKabulGovdesi) => korumaliPost<MalKabulCevabi>('/stok/mal-kabul', g),
    onSuccess: (c, g) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      yazildi(g.satirlar[0] && 'fasonIsi' in g.satirlar[0]
        ? [`${String(c.fasonFazlalari?.[0]?.islenecek ?? kabul)} adet karantinaya girdi (${c.belge.no}); GKK kuyruğunda.`, fasonFazlasiSonucu(c.fasonFazlalari), ...(c.uyarilar ?? [])].filter(Boolean).join(' ')
        : `Hizmet teslimi yazıldı (${c.belge.no}); stok değişmedi.`, (c.fasonFazlalari ?? []).some((k) => k.tasinmamis > 0), (c.uyarilar ?? []).length > 0);
    },
  });
  const fazlalar = fasonFazlasiBilgisi(yaz.error);
  const malzemeler = fasonMalzemesiBilgisi(yaz.error);
  const f = is.fason;
  const kalan = is.hedef ?? 0;
  const kartAdi = f ? [f.donenKart.kod, f.donenKart.ad].filter(Boolean).join(' · ') : '—';
  const gonder = (g: MalKabulGovdesi) => kilitli(() => yaz.mutateAsync(g));
  const asimlar = kabulAsimiBilgisi(yaz.error);
  const eslesme = { ...siparistenSatir(bosSatir(), is.satir), kart: f ? String(f.donenKart.malzemeId) : '', farkliOnay: onayliKart };
  const onaysiz = f !== null && farkliOnaysiz(eslesme);
  return (
    <div className="tc-stok-fk" aria-label="Kabul onayı" role="group">
      <dl className="tc-stok-fd-ozet">
        <div><dt>Dönen kart</dt><dd>{kartAdi}</dd></div>
        <div><dt>Kabul</dt><dd>{kabul} adet</dd></div>
        <div><dt>Firmada kalan</dt><dd>{f ? `${String(Math.max(0, kalan - kabul))} adet` : '—'}</dd></div>
        <div><dt>Giriş yeri</dt><dd>Karantina, karar bekliyor</dd></div>
        <div><dt>Sonra</dt><dd>GKK kuyruğu</dd></div>
      </dl>
      {f && <IslenenBlogu s={eslesme} />}
      {f && <EslesmeDurumu s={eslesme} degistir={(d) => { if (d.farkliOnay !== undefined) onayliKartYaz(d.farkliOnay); }} donen={kartAdi} />}
      {f && <KimGetirdi oneri={oneri} secim={getirenSecimi} sec={getirenSecimiYaz} kapali={yaz.isPending} />}
      {!f ? <p className="tc-stok-not tc-stok-uyari-yazi" role="alert">Bu işin firmada parçası bulunamadı; yalnız "Malzeme dönmedi" yazılabilir.</p> : null}
      {kabul > kalan && f ? <p className="tc-stok-fd-uyari" role="status"><Simge ad="alert" />Firmada {kalan} adet görünüyor, {kabul} saydınız; yazmadan önce sorulur.</p> : null}
      {onaysiz ? <p id="tc-kabul-neden" className="tc-stok-fd-uyari" role="status"><Simge ad="alert" />Dönen kart {kartAdi} farklı; kabul için onay bekleniyor.</p> : null}
      {yaz.isError && !asimlar && fazlalar === null && malzemeler === null ? <p className="tc-stok-fd-uyari" role="alert"><Simge ad="alert" />{hataMetni(yaz.error)}</p> : null}
      <div className="tc-stok-fd-alt">
        <Dugme onClick={vazgec} disabled={yaz.isPending}>Vazgeç</Dugme>
        <Dugme disabled={yaz.isPending} onClick={() => { if (!donmedi) { donmediYaz(true); return; } gonder(fasonDonusGovdesi(is.satir, 'donmedi', null, '')); }}>
          {donmedi ? 'Emin misiniz? Tekrar dokunun' : 'Malzeme dönmedi'}
        </Dugme>
        <Dugme tur="birincil" boyut="ana" simge="check" yukleniyor={yaz.isPending} disabled={!f || kabul <= 0 || yaz.isPending || onaysiz} {...(onaysiz ? { 'aria-describedby': 'tc-kabul-neden' } : {})}
          onClick={() => gonder({ ...fasonDonusGovdesi(is.satir, 'dondu', f, String(kabul), eslesme.farkliOnay !== '' && eslesme.farkliOnay === eslesme.kart), ...getirenAlanlari(gecerliGetiren(getirenSecimi, oneri)) })}>Kabulü yaz</Dugme>
      </div>
      <KabulAsimiPenceresi asimlar={asimlar} yukleniyor={yaz.isPending} vazgec={() => yaz.reset()}
        onayla={(asimOnayi) => { if (yaz.variables) gonder({ ...yaz.variables, asimOnayi }); }} />
      <FasonFazlasiPenceresi kalemler={fazlalar} yukleniyor={yaz.isPending} vazgec={() => yaz.reset()}
        onayla={() => { if (fazlalar && yaz.variables) gonder(fasonFazlasiniOnayla(yaz.variables, fazlalar)); }} />
      <FasonMalzemesiPenceresi kalemler={malzemeler} yenilendi={yaz.variables !== undefined && fasonMalzemesiYanitliMi(yaz.variables)} yukleniyor={yaz.isPending} vazgec={() => yaz.reset()}
        onayla={(kararlar) => { if (malzemeler && yaz.variables) gonder(fasonMalzemesiniYanitla(yaz.variables, malzemeler, kararlar)); }} />
    </div>
  );
}

// Satın alma kabulü: malzemenin kodu okutulur ya da (terminalde) ekrandaki sipariş satırıyla açılır; Stok'un hızlı kabulü (sipariş eşleşmesi, parti, ambalaj, raf).
// 3584 a: kabulEdildi verilirse kabul terminale döner (lot etiketi terminalin yuvasından basılır). satir verilirse (ekrandaki sipariş
// satırı) kabul okutmadan o satırla açılır: gelen malın üstünde bizim kodumuz yoktur. Okutma isteğe bağlıdır; okutulan kod başka malzemeyi açar.
export function SatinAlmaKabulu({ kabulEdildi, satir }: { kabulEdildi?: (k: YazilanKabul) => void; satir?: AcikSiparisSatiri } = {}) {
  const [kod, kodYaz] = useState<string | null>(null);
  const satirdan = satir && satir.malzemeId !== null ? { malzemeId: satir.malzemeId, siparisSatirId: satir.id } : null;
  return (
    <div className="tc-stok-form tc-stok-tkabul">
      <KodOkuyucu okundu={(k) => kodYaz(k.trim() || null)} sik
        ipucu={satirdan ? 'İsteğe bağlı: tedarikçi barkodu ya da malzeme kodu okutulursa o malzeme açılır.'
          : satir ? 'Bu satırın malzemesi tanımlı değil: malzemenin kodunu okutun.' : 'Malzemenin ya da kolinin kodunu okutun.'} />
      {kod ? <PanelMalKabul key={kod} kod={kod} {...(kabulEdildi ? { kabulEdildi } : {})} />
        : satirdan && kod === null ? <PanelMalKabul key={`satir:${String(satirdan.siparisSatirId)}`} kod="" satir={satirdan} {...(kabulEdildi ? { kabulEdildi } : {})} /> : null}
    </div>
  );
}

// 3584 R1: terminalin kabul ettiği belgelerin lot kodları ve lotun bugün stokta olup olmadığı (Mal kabulü yapılanlar listesi, belge noyla
// aranır; yeni uç yok). Belge bulunamazsa ya da okunamazsa o belge haritada yoktur: "bilinmiyor" sayılır, stokta değil denmez.
export interface KabulLotu { lotlar: string[]; stokta: boolean }
export function useKabulLotlari(belgeler: readonly Pick<YazilanKabul, 'belgeId' | 'belgeNo'>[]): ReadonlyMap<number, KabulLotu> {
  const sorgular = useQueries({
    queries: belgeler.map((b) => ({
      queryKey: anahtarlar.liste('mal-kabul-satirlari', { metin: b.belgeNo }),
      queryFn: () => api.get<MalKabulSatirlariCevabi>(`/stok/mal-kabul-satirlari?metin=${encodeURIComponent(b.belgeNo)}&sayfaBoyu=100`),
      refetchInterval: 60_000,
      retry: false,
    })),
  });
  const harita = new Map<number, KabulLotu>();
  belgeler.forEach((b, i) => {
    const satirlar = (sorgular[i]?.data?.satirlar ?? []).filter((x) => x.malKabulId === b.belgeId && x.partiId !== null);
    if (satirlar.length === 0) return;
    harita.set(b.belgeId, { lotlar: satirlar.flatMap((x) => (x.lotNo === null ? [] : [x.lotNo])), stokta: satirlar.some((x) => x.yerler.length > 0) });
  });
  return harita;
}
