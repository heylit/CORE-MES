import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  KmAyirma, KmAyirmaAyrintisi, KmAyirmaKarari, KmAyirmaKarariCevabi, KmAyirmaKarariGovdesi, KmAyirmalarCevabi, KmAyirmaOnizlemesi, KmYenidenAyirGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { BilgiListesi, CokSatir, DurumKutusu, Dugme, Girdi, GrupluSecim, Pencere, Rozet, Secim, type SecimGrubu } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { kararAdedi } from '../hatali/ortak.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { AyirmaBilgisi } from './AyirmaBilgisi.tsx';
import { ayirmaOzeti, kalanMetni, NEDEN_METNI } from './ayirma-metni.ts';
import { olculenMetni, olcuSiniri } from './olcum-kurallari.ts';

export const AYIRMALAR_ANAHTARI = ['kalite-merkezi', 'ayirmalar'] as const;
const YOKLAMA_MS = 15_000;
export const useAyirmalar = (etkin: boolean, aralik = YOKLAMA_MS) => useQuery({
  queryKey: AYIRMALAR_ANAHTARI, queryFn: () => api.get<KmAyirmalarCevabi>('/kalite-merkezi/ayirmalar'), refetchInterval: aralik, enabled: etkin,
});

export const ayirmaBasligi = (a: Pick<KmAyirma, 'emirNo' | 'opNo'>): string => `${a.emirNo}${a.opNo === null ? '' : ` · Op ${String(a.opNo)}`}`;

type Yapilacak = Exclude<KmAyirmaKarari, 'red'> | 'ayir';
const KARAR_ADI: Readonly<Record<KmAyirmaKarari, string>> = { saglam: 'Sağlam', hatali: 'Hatalı', red: 'Red', incelendi: 'İncelendi' };
const TUM_LOTLAR = 'tumu';
const LOTSUZ = 'lotsuz';

export function ayirmaSecenekleri(a: Pick<KmAyirmaAyrintisi, 'acik' | 'kalan' | 'neden' | 'hataliYolu'>): SecimGrubu<Yapilacak>[] {
  const ayrilmayan = a.kalan.length > 0 || a.neden !== null;
  return [
    { anahtar: 'ayrilan', baslik: 'Ayrılan', secenekler: a.acik > 0 ? [
      { deger: 'saglam' as const, baslik: 'Sağlam', alt: 'Ölçüldü, uygun; üretime döner' },
      { deger: 'hatali' as const, baslik: 'Hatalı', alt: a.hataliYolu === 'hatali' ? 'Hatalı parça kaydı açılır' : 'Reddedilir, uygunsuzluk açılır' },
    ] : [] },
    { anahtar: 'ayrilmayan', baslik: 'Ayrılmayan', secenekler: [
      ...(ayrilmayan && a.neden !== 'emirKapandi' ? [{ deger: 'ayir' as const, baslik: 'Yeniden ayır', alt: 'Ayrılmayan parçaya yeniden bakılır' }] : []),
      ...(ayrilmayan ? [{ deger: 'incelendi' as const, baslik: 'Ayrılmayanı kapat', alt: 'Bakıldı, yapılacak iş yok' }] : []),
    ] },
  ].filter((g) => g.secenekler.length > 0);
}

// Pencere açıkken görülen en küçük adetler: azalıp yeniden artan parça da ölçülmemiştir.
interface Gorulen { son: KmAyirmaAyrintisi; acik: number; yerinde: number; yoldaOlmayan: number; lotlar: ReadonlyMap<number | null, number> }
function enAzi(o: Gorulen | null, a: KmAyirmaAyrintisi): Gorulen {
  const simdi = new Map(a.lotlar.map((l) => [l.refakatPartisiId, l.adet]));
  const yoldaOlmayan = a.acik - a.yolda;
  if (o === null) return { son: a, acik: a.acik, yerinde: a.yerinde, yoldaOlmayan, lotlar: simdi };
  return {
    son: a, acik: Math.min(o.acik, a.acik), yerinde: Math.min(o.yerinde, a.yerinde), yoldaOlmayan: Math.min(o.yoldaOlmayan, yoldaOlmayan),
    lotlar: new Map([...new Set([...o.lotlar.keys(), ...simdi.keys()])].map((k) => [k, Math.min(o.lotlar.get(k) ?? Infinity, simdi.get(k) ?? 0)])),
  };
}

function kararIletisi(g: KmAyirmaKarariGovdesi, c: KmAyirmaKarariCevabi): string {
  if (g.karar === 'incelendi') return 'ayrılmayan parça kapatıldı';
  if (c.karar === 'saglam') return `${String(g.adet)} adet sağlam, üretime döndü`;
  if (c.karar === 'red') return `${String(g.adet)} adet reddedildi${c.ncr ? `, uygunsuzluk ${c.ncr.no} açıldı` : ''}`;
  return `${String(g.adet)} adet hatalı; kararı Hatalı parça işinde verilir`;
}

// 4877 D3c: ayrılan parçanın kararı. Parça tek tek ölçülür; ne kadarının sağlam, ne kadarının hatalı olduğu adetle yazılır, kalanı aynı pencerede bekler.
export function AyirmaKarariPaneli({ ayirma: satir, kapat, bitti }: PanelAkisi & { ayirma: KmAyirma }) {
  const istemci = useQueryClient();
  const kilitli = useAcilisKilidi();
  const tek = useTekYazim();
  const etiket = useKararEtiketi();
  const [secim, secimYaz] = useState<Yapilacak | null>(null);
  const [lot, lotYaz] = useState(TUM_LOTLAR);
  // null: dokunulmadı, pencere açıkken görülen en küçük adette durur. Makine durmaz; bu arada ayrılan parça ölçülmemiştir, karara kendiliğinden girmez.
  const [adet, adetYaz] = useState<string | null>(null);
  const [neden, nedenYaz] = useState('');
  const [gerekce, gerekceYaz] = useState('');
  // null: dokunulmadı, ayırmada yazılı olanı izler.
  const [yerSecimi, yerSecimiYaz] = useState<{ isEmriId: string; makineId: string } | null>(null);
  const anahtar = [...AYIRMALAR_ANAHTARI, satir.id];
  const yolu = `/kalite-merkezi/ayirmalar/${String(satir.id)}`;
  const ayrinti = useQuery({ queryKey: anahtar, queryFn: () => api.get<KmAyirmaAyrintisi>(yolu), refetchInterval: YOKLAMA_MS, staleTime: 0 });
  // Bir önceki karardan kalan adet gösterilmez; pencere açılınca okunan beklenir.
  const a = ayrinti.isFetchedAfterMount ? ayrinti.data : undefined;
  const [gorulen, gorulenYaz] = useState<Gorulen | null>(null);
  if (a !== undefined && gorulen?.son !== a) gorulenYaz(enAzi(gorulen, a));

  const yazili = { isEmriId: String(a?.isEmriId ?? ''), makineId: String(a?.makine?.id ?? '') };
  // Ölçümün işi ya da makinesi bilinmiyorsa adımlar gelir ve seçilir.
  const yerSecilir = (a?.adimlar.length ?? 0) > 0;
  const yer = yerSecimi ?? yazili;
  const yerTamam = yer.isEmriId !== '' && yer.makineId !== '';
  const yerDegisti = yer.isEmriId !== yazili.isEmriId || yer.makineId !== yazili.makineId;
  const secilenAdim = a?.adimlar.find((x) => String(x.isEmriId) === yer.isEmriId);
  const onizleme = useQuery({
    queryKey: [...anahtar, 'onizleme', yer], enabled: secim === 'ayir' && yerTamam, staleTime: 0, gcTime: 0,
    queryFn: () => api.get<KmAyirmaOnizlemesi>(`${yolu}/onizleme${yerSecilir ? `?isEmriId=${yer.isEmriId}&makineId=${yer.makineId}` : ''}`),
  });

  const yenidenOku = () => { void istemci.invalidateQueries({ queryKey: AYIRMALAR_ANAHTARI }); };
  const yaz = useMutation({
    mutationFn: (g: KmAyirmaKarariGovdesi) => tekrarKorumaliGonder((d) => api.post<KmAyirmaKarariCevabi>(
      `${yolu}/karar`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (c, g) => bitti({
      ileti: [`${ayirmaBasligi(satir)}: ${kararIletisi(g, c)}`, c.acik > 0 ? `${String(c.acik)} adet karar bekliyor` : null].filter(Boolean).join('; ') + (c.uyari ? `. ${c.uyari}` : ''),
      surer: true, ...(c.uyari ? { ton: 'uyari' as const } : {}), ...etiket.panele(c.etiketler),
    }),
    onSettled: tek.birak, onError: yenidenOku,
  });
  const ayir = useMutation({
    mutationFn: (g: KmYenidenAyirGovdesi) => tekrarKorumaliGonder((d) => api.post<KmAyirmaOnizlemesi>(
      `${yolu}/yeniden-ayir`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (c, g) => bitti({
      ileti: `${ayirmaBasligi(satir)}: ${c.ayrilacak > 0 ? `${String(c.ayrilacak)} parça ayrıldı` : g.gorulen.ayrilacak > 0 ? 'parça ayrılamadı' : 'makine yazıldı, sayılacak parça ayrılır'}`,
      surer: true, ...(c.ayrilacak === 0 && g.gorulen.ayrilacak > 0 ? { ton: 'uyari' as const } : {}),
    }),
    onSettled: tek.birak, onError: yenidenOku,
  });

  const gidiyor = yaz.isPending || ayir.isPending;
  const yazildi = gerekce.trim() !== '' || adet !== null || neden !== '';
  const cikis = useKapatmaSorusu(yazildi, kapat);
  const baslik = `Ayrılan parça · ${ayirmaBasligi(satir)}`;
  if (a === undefined) {
    return (
      <Pencere acik tur="yan" baslik={baslik} kapat={kapat}>
        <div className="tc-km1-panel">
          <SonIs yazildi={false} />
          {ayrinti.isError ? <DurumKutusu durum="hata" hata={ayrinti.error} yenile={() => { void ayrinti.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
        </div>
      </Pencere>
    );
  }
  const gruplar = ayirmaSecenekleri(a);
  if (gruplar.length === 0) {
    return (
      <Pencere acik tur="yan" baslik={baslik} kapat={kapat} alt={<Dugme tur="birincil" disabled={kilitli} onClick={() => { void bitti({ ileti: `${ayirmaBasligi(a)}: kararı başkası verdi` }); }}>Sıradaki iş</Dugme>}>
        <div className="tc-km1-panel"><SonIs yazildi={false} /><DurumKutusu durum="bos" mesaj="Bu iş bitti: karar bekleyen parça kalmadı" /></div>
      </Pencere>
    );
  }
  // Seçilen iş bu arada kalktıysa (parçanın kararı verildi) seçim düşer.
  const secili = gruplar.some((g) => g.secenekler.some((x) => x.deger === secim)) ? secim : null;
  const kararli = secili === 'saglam' || secili === 'hatali';
  const lotAnahtari = (id: number | null): string => (id === null ? LOTSUZ : String(id));
  const cokLot = a.lotlar.length > 1;
  const secilenLot = cokLot ? a.lotlar.find((l) => lotAnahtari(l.refakatPartisiId) === lot) : undefined;
  const lottaki = secilenLot?.adet ?? a.acik;
  const verilebilir = secili === 'hatali' ? a.yerinde : a.acik - a.yolda;
  const enCok = Math.min(lottaki, verilebilir);
  const gorulenLot = (secilenLot === undefined ? gorulen?.acik : gorulen?.lotlar.get(secilenLot.refakatPartisiId)) ?? lottaki;
  const onerilen = Math.min(enCok, gorulenLot, (secili === 'hatali' ? gorulen?.yerinde : gorulen?.yoldaOlmayan) ?? enCok) || enCok;
  const sonradanAyrilan = Math.max(0, lottaki - gorulenLot);
  const kararlanan = adet === null || enCok <= 1 ? onerilen : kararAdedi(adet, enCok);
  const adetHatasi = kararli && enCok > 0 && kararlanan === null ? `1 ile ${String(enCok)} arasında tam sayı yazın.` : null;
  const lotGerekli = cokLot && secilenLot === undefined && (secili === 'hatali' || (secili === 'saglam' && kararlanan !== a.acik));
  const ilerleyen = a.acik - a.yerinde - a.yolda;
  const g = onizleme.data;
  const eksik = secili === null ? 'Ne yapılacağını seçin.'
    : kararli && enCok === 0 ? (a.yolda > 0 ? 'Yerinde parça yok; yoldakinin kararı teslim alınınca verilir.' : 'Yerinde parça yok; ilerleyenin hatası bulunduğu adımda yazılır.')
      : adetHatasi !== null ? 'Adedi düzeltin.' : lotGerekli ? 'Lotu seçin.' : secili === 'hatali' && neden === '' ? 'Hatanın nedenini seçin.'
        : secili === 'incelendi' && gerekce.trim() === '' ? 'Gerekçe yazın.' : secili !== 'ayir' ? null
          : !yerTamam ? (yerSecilir ? 'İş emrini ve makineyi seçin.' : 'Bu emirde makinesiyle sayılmış parça yok.')
            : g === undefined ? (onizleme.isError ? 'Ayrılacak parça okunamadı.' : 'Ayrılacak parça hesaplanıyor.') : g.ayrilacak === 0 && !(yerDegisti && g.neden === 'parcaYok') ? ayirmaOzeti(g) : null;
  const sonuc = (): string => {
    if (secili === 'ayir') return ayirmaOzeti(g!);
    if (secili === 'incelendi') return 'Ayrılmayan parça listeden kalkar; stok ve sayım değişmez.';
    const kalan = a.acik - kararlanan!;
    return [
      secili === 'saglam' ? `${String(kararlanan)} adet sağlam sayılır, sonraki adıma geçebilir.`
        : a.hataliYolu === 'hatali' ? `${String(kararlanan)} adet işten ayrılır, hatalı parça kararını bekler.` : `${String(kararlanan)} adet reddedilir, uygunsuzluk açılır.`,
      kalan > 0 ? `Kalan ${String(kalan)} adet karar bekler.` : null,
    ].filter(Boolean).join(' ');
  };
  const gonder = () => {
    if (eksik !== null || secili === null || kilitli || gidiyor || !tek.al()) return;
    if (secili === 'ayir') { ayir.mutate({ ...(yerSecilir ? { isEmriId: Number(yer.isEmriId), makineId: Number(yer.makineId) } : {}), gorulen: { ayrilacak: g!.ayrilacak, kalan: g!.kalan } }); return; }
    const not = gerekce.trim() === '' ? {} : { gerekce: gerekce.trim() };
    if (secili === 'incelendi') { yaz.mutate({ karar: 'incelendi', gerekce: gerekce.trim() }); return; }
    const parca = { adet: kararlanan!, ...(secilenLot === undefined ? {} : { refakatPartisiId: secilenLot.refakatPartisiId }), ...not };
    yaz.mutate(secili === 'saglam' ? { karar: 'saglam', ...parca } : { karar: 'hatali', hurdaNedeniKodu: neden, ...parca });
  };
  const dugme = secili === 'ayir' ? (g && g.ayrilacak > 0 ? `${String(g.ayrilacak)} parçayı ayır` : 'Makineyi yaz')
    : secili === 'incelendi' ? 'Ayrılmayanı kapat' : secili === null || kararlanan === null ? 'Kararı yaz' : `${secili === 'saglam' ? 'Sağlam' : 'Hatalı'}: ${String(kararlanan)} adet`;
  const kalan = kalanMetni(a.kalan);
  const hata = yaz.error ?? ayir.error;
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!gidiyor) cikis.kapat(); }} yaziSorusu={false}
        alt={(
          <>
            <p className="tc-km1-panel-alt-metin" role="status">{eksik ?? sonuc()}</p>
            <Dugme tur={secili === 'hatali' ? 'tehlike' : 'birincil'} disabled={eksik !== null || kilitli || (secili === 'ayir' && onizleme.isFetching)} yukleniyor={gidiyor} onClick={gonder}>{dugme}</Dugme>
          </>
        )}
      >
        <div className="tc-km1-panel">
          <SonIs yazildi={yazildi} />
          <BilgiListesi satirlar={[
            ['Parça', a.parcaNo],
            ['Ölçü', `Balon ${String(a.balonNo)}, ${a.nominal}, sınır ${olcuSiniri(a)}`],
            ['Ölçülen', <Rozet key="o" ton="hata">{olculenMetni(a)}</Rozet>],
            ['Doğru diyen', `${a.kisi ?? '—'}, ${tarihSaatMetni(a.zaman)}`],
            ...(a.makine === null ? [] : [['Makine', a.makine.ad] as const]),
            ...(a.acik > 0 ? [['Karar bekleyen', <b key="b">{a.acik} adet{a.sonradanSayilan > 0 ? `, ${String(a.sonradanSayilan)} adedi sonradan sayıldı` : ''}</b>] as const] : []),
            ...(a.acik > 0 && ilerleyen > 0 ? [['İlerleyen', `${String(ilerleyen)} adet sonraki adıma geçmiş ya da taşınmış`] as const] : []),
            ...(a.yolda > 0 ? [['Yolda', `${String(a.yolda)} adet, kararı teslim alınınca verilir`] as const] : []),
            ...(kalan === null ? [] : [['Ayrılmayan', kalan] as const]),
            ...(a.neden === null ? [] : [['Ayrılmama nedeni', NEDEN_METNI[a.neden]] as const]),
            ...(a.kararlar.length === 0 ? [] : [['Verilen karar', a.kararlar.map((k) => [KARAR_ADI[k.karar], k.adet === null ? null : `${String(k.adet)} adet`, k.kisi].filter(Boolean).join(' ')).join('; ')] as const]),
          ]} />
          <GrupluSecim etiket="Karar" secili={secili} sec={(x) => { secimYaz(x); adetYaz(null); }} gruplar={gruplar} />
          {kararli && cokLot && (
            <Secim etiket="Lot" value={lot} onChange={(o) => { lotYaz(o.target.value); adetYaz(null); }}
              secenekler={[{ deger: TUM_LOTLAR, baslik: `Bütün lotlar (${String(a.acik)} adet)` }, ...a.lotlar.map((l) => ({ deger: lotAnahtari(l.refakatPartisiId), baslik: `${l.etiket ?? 'Lotsuz'} (${String(l.adet)} adet)` }))]} />
          )}
          {kararli && enCok > 1 && (
            <Girdi etiket="Adet" inputMode="numeric" value={adet ?? String(onerilen)} onChange={(o) => { adetYaz(o.target.value); }}
              ipucu={adet === null && sonradanAyrilan > 0 ? `Pencere açıkken ${String(sonradanAyrilan)} adet daha ayrıldı, bu karara girmez` : kararlanan !== null && kararlanan < a.acik ? `${String(a.acik - kararlanan)} adet karar bekler` : 'Bir kısmına karar vermek için adedi azaltın'} {...(adetHatasi === null ? {} : { hata: adetHatasi })} />
          )}
          {secili === 'hatali' && (
            <Secim etiket="Hatanın nedeni" required value={neden} onChange={(o) => { nedenYaz(o.target.value); }} bosSecenek="Seçiniz" secenekler={a.hurdaNedenleri.map((n) => ({ deger: n.kod, baslik: n.ad }))} />
          )}
          {secili === 'ayir' && yerSecilir && (
            <>
              <Secim etiket="İş emri" value={yer.isEmriId} onChange={(o) => { yerSecimiYaz({ isEmriId: o.target.value, makineId: '' }); }} bosSecenek="Seçiniz"
                secenekler={a.adimlar.map((x) => ({ deger: String(x.isEmriId), baslik: `Op ${String(x.opNo)} ${x.ad}` }))} />
              <Secim etiket="Makine" value={yer.makineId} disabled={secilenAdim === undefined} onChange={(o) => { yerSecimiYaz({ ...yer, makineId: o.target.value }); }} bosSecenek="Seçiniz"
                secenekler={(secilenAdim?.makineler ?? []).map((m) => ({ deger: String(m.id), baslik: m.ad }))} />
            </>
          )}
          {secili === 'ayir' && yerTamam && (g !== undefined ? <AyirmaBilgisi o={g} /> : onizleme.isError ? <DurumKutusu durum="hata" hata={onizleme.error} yenile={() => { void onizleme.refetch(); }} /> : null)}
          {(kararli || secili === 'incelendi') && (
            <CokSatir etiket="Gerekçe" rows={2} maxLength={500} required={secili === 'incelendi'} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
          )}
          {hata !== null && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(hata, 'Karar yazılamadı; yeniden deneyin.')}</p>}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
