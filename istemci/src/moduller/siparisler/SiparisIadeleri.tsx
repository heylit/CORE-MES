import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { iadeYerineEmriAdedi, iadeYerineEmriFazlasi, karardanSonra } from '#paylasilan/iade-yerine-emri.ts';
import type { IadeKarariNedeni, SiparisIadeKarariGovdesi, SiparisIadeleriCevabi, SiparisIadesiSatiri } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { IadeNedeni } from '#paylasilan/sozlesme/stok.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, KayitHatasi, ParcaliSecim, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, sayiGirdisi, sayiHatasi, zamanMetni } from './gorunum.ts';
import { EMIR_DURUMU } from './SiparisAkisi.tsx';
import { useKorumaliGonderim, useYazabilir } from './yazma.ts';

const KARAR_NEDENI: Readonly<Record<IadeKarariNedeni, string>> = {
  musteri_istemiyor: 'Müşteri istemiyor', tutar_dusulecek: 'Tutar düşülecek', fazla_gonderilmisti: 'Fazla gönderilmişti',
  ayri_siparis: 'Yenisi ayrı siparişle gönderilecek', diger: 'Diğer',
};
// Depodaki adlarla aynıdır (stok gorunum.ts IADE_NEDENI).
const IADE_NEDENI: Readonly<Record<IadeNedeni, string>> = { hatali: 'Hatalı', nakliye_hasari: 'Nakliye hasarı', yanlis_fazla: 'Yanlış ya da fazla gönderim', diger: 'Diğer' };
const ACIKLAMA_EN_COK = 500;

type Kalem = SiparisIadeleriCevabi['kalemler'][number];
type Uretim = NonNullable<Kalem['uretim']>;
// emirli: kalemin yerine emirleri bu satırda yazar; aynı emir her iade satırında yinelenmez.
interface Satir { kalem: Kalem; sira: number; ad: string; iade: SiparisIadesiSatiri; emirli: boolean }
const birimli = (n: number, birim: string | null): string => `${miktarMetni(String(n))} ${birim ?? 'adet'}`;

const gerekmeyenEmirler = (u: Uretim, fazlasi: number): string | null => {
  const acik = u.emirler.filter((e) => e.acik).map((e) => e.no);
  return fazlasi > 0 && acik.length > 0 ? `${acik.join(', ')} açık duruyor; gerekmiyorsa iptal edin.` : null;
};
function YerineEmirleri({ uretim }: { uretim: Uretim }) {
  const emirOkur = (useOturum().data?.islemler ?? []).includes('sayfa.uretim-emirleri');
  const uyari = gerekmeyenEmirler(uretim, iadeYerineEmriFazlasi(uretim));
  return (
    <span className="tc-sp-kalem-termin">
      {uretim.emirler.map((e) => (
        <span key={e.id}>
          {emirOkur ? <Link className="mono" to={`/uretim-emirleri/${String(e.id)}`}>{e.no}</Link> : <span className="mono">{e.no}</span>}{' '}
          <Rozet ton={EMIR_DURUMU[e.durum].ton} gorunum="cizgi">{EMIR_DURUMU[e.durum].etiket}</Rozet>
        </span>
      ))}
      {uyari !== null && <span className="tc-sp-ipucu">{uyari}</span>}
    </span>
  );
}

function Karar({ kalem, iade, emirli }: Satir) {
  const son = iade.kararlar[0];
  const emirler = emirli && kalem.uretim !== null ? <YerineEmirleri uretim={kalem.uretim} /> : null;
  if (iade.donen <= 0 && emirler !== null) return <span className="tc-sp-kalem-termin"><span><Rozet ton="pasif" gorunum="cizgi">Müşteriye geri gönderildi</Rozet></span>{emirler}</span>;
  if (iade.donen <= 0) return <Rozet ton="pasif" gorunum="cizgi">Müşteriye geri gönderildi</Rozet>;
  return (
    <span className="tc-sp-kalem-termin">
      {iade.bekleyen > 0 && <span>{iade.eski ? <Rozet ton="pasif" gorunum="cizgi">Eski iade, karar verilmedi</Rozet> : <Rozet ton="uyari">{iade.bekleyen === iade.donen ? 'Karar bekliyor' : `${birimli(iade.bekleyen, kalem.birim)} karar bekliyor`}</Rozet>}</span>}
      {iade.gonderilecek > 0 && <span>{`Gönderilecek: ${birimli(iade.gonderilecek, kalem.birim)}`}</span>}
      {iade.gonderilmeyecek > 0 && <span>{`Gönderilmeyecek: ${birimli(iade.gonderilmeyecek, kalem.birim)}`}</span>}
      {iade.gonderilmeyecek > 0 && son?.neden != null && <span className="tc-sp-ipucu">{KARAR_NEDENI[son.neden]}</span>}
      {son?.aciklama != null && <span className="tc-sp-ipucu">{son.aciklama}</span>}
      {son !== undefined && <span className="tc-sp-ipucu">{[son.kisi, zamanMetni(son.an)].filter(Boolean).join(' · ')}</span>}
      {emirler}
    </span>
  );
}

// Siparişe bağlı müşteri iadeleri ve satışın kararı; iadesi olmayan siparişte bölüm hiç görünmez.
export function SiparisIadeleri({ siparis }: { siparis: SiparisAyrintisi }) {
  const yazabilir = useYazabilir();
  const stokOkur = (useOturum().data?.islemler ?? []).includes('sayfa.stok');
  const [secili, seciliYaz] = useState<number | null>(null);
  const [acilis, acilisYaz] = useState(0);
  const sorgu = useQuery({
    queryKey: anahtarlar.siparisIadeleri(siparis.id, siparis.surum), queryFn: () => api.get<SiparisIadeleriCevabi>(`/siparisler/${String(siparis.id)}/iadeler`), enabled: siparis.durum !== 'taslak', placeholderData: keepPreviousData,
  });
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Siparişin iadeleri okunamadı')} yenile={() => { void sorgu.refetch(); }} />;
  const satirlar = (sorgu.data?.kalemler ?? []).flatMap((kalem): Satir[] => {
    const m = siparis.satirlar.find((x) => x.id === kalem.satirId);
    const emirli = (kalem.uretim?.emirler.length ?? 0) === 0 ? undefined : kalem.iadeler.find((x) => x.gonderilecek > 0) ?? kalem.iadeler[0];
    return m === undefined ? [] : kalem.iadeler.map((iade) => ({ kalem, sira: m.sira, ad: m.malzemeAdi ?? m.malzemeKodu ?? `Kart ${String(m.malzemeNo)}`, iade, emirli: iade === emirli }));
  });
  if (sorgu.data === undefined || satirlar.length === 0) return null;
  const kararVerebilir = yazabilir && siparis.arsiv === null && siparis.durum !== 'iptal';
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'sira', baslik: 'Kalem', hucre: (x) => `${String(x.sira)} · ${x.ad}`, csv: (x) => String(x.sira) },
    {
      anahtar: 'belge', baslik: 'İade belgesi', kirilmaz: true,
      hucre: ({ iade }) => (
        <span className="tc-sp-kalem-termin">
          {stokOkur ? <Link className="mono" to={`/stok/mal-kabul/${String(iade.malKabulId)}`}>{iade.malKabulNo}</Link> : <span className="mono">{iade.malKabulNo}</span>}
          <span className="tc-sp-ipucu">{[zamanMetni(iade.an), iade.teslimSira === null ? null : `teslim ${String(iade.teslimSira)}`].filter(Boolean).join(' · ')}</span>
        </span>
      ),
      csv: (x) => x.iade.malKabulNo,
    },
    {
      anahtar: 'adet', baslik: 'Dönen', hizala: 'sag', kirilmaz: true,
      hucre: ({ kalem, iade }) => (iade.geriGonderilen <= 0 ? birimli(iade.miktar, kalem.birim) : (
        <span className="tc-sp-birimli"><span>{birimli(iade.miktar, kalem.birim)}</span><span className="tc-sp-ipucu">{`${miktarMetni(String(iade.geriGonderilen))} müşteriye geri gitti`}</span></span>
      )),
      csv: (x) => x.iade.miktar,
    },
    { anahtar: 'neden', baslik: 'İade nedeni', hucre: ({ iade }) => [IADE_NEDENI[iade.neden], iade.aciklama].filter(Boolean).join(': ') },
    { anahtar: 'karar', baslik: 'Yenisi', hucre: (x) => <Karar {...x} /> },
    ...(kararVerebilir ? [{
      anahtar: 'islem', baslik: '', kirilmaz: true, hucre: ({ iade }: Satir) => (iade.donen <= 0 ? null : (
        <Dugme tur={iade.bekleyen > 0 && !iade.eski ? 'birincil' : 'ikincil'} aria-label={`${iade.malKabulNo} iadesi: ${iade.kararlar.length === 0 ? 'karar ver' : 'kararı değiştir'}`} onClick={() => seciliYaz(iade.malKabulSatiriId)}>
          {iade.kararlar.length === 0 ? 'Karar ver' : 'Değiştir'}
        </Dugme>
      )),
    }] : []),
  ];
  const acik = satirlar.find((x) => x.iade.malKabulSatiriId === secili);
  return (
    <Kart baslik="Müşteriden dönenler" simge="rotate">
      <Tablo etiket="Müşteriden dönenler" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.iade.malKabulSatiriId} bosMesaj="İade yok." />
      {acik !== undefined && <IadeKarariPenceresi key={`${String(acik.iade.malKabulSatiriId)}:${String(acilis)}`} siparis={siparis} satir={acik} gonderilebilir={sorgu.data.gonderilebilir && siparis.durum === 'onayli'} emirAcabilir={sorgu.data.emirAcabilir}
        kapat={() => seciliYaz(null)} yenile={() => { void sorgu.refetch().then(() => acilisYaz((n) => n + 1)); }} />}
    </Kart>
  );
}

const iadeFazlasi = (h: unknown): number | null => {
  if (!(h instanceof ApiHatasi) || h.govde.kod !== 'ONAY_GEREKLI') return null;
  const n = (h.govde.ayrinti as { iadeFazlasi?: unknown } | null | undefined)?.iadeFazlasi;
  return typeof n === 'number' ? n : null;
};

// Yenisi depodan mı gider, üretilir mi. Emir yalnız kutuyla açılır.
function YerineUretimi({ uretim, birim, gidecek, adet, fazlasi, acilir, acabilir, isaretli, isaretle }: {
  uretim: Uretim; birim: string | null; gidecek: number; adet: number; fazlasi: number; acilir: boolean; acabilir: boolean; isaretli: boolean; isaretle: (d: boolean) => void;
}) {
  const uyari = gerekmeyenEmirler(uretim, fazlasi);
  const [acik, biten] = [uretim.emirler.filter((e) => e.acik), uretim.emirler.filter((e) => !e.acik)].map((l) => l.map((e) => e.no).join(', '));
  if (gidecek <= 0) return uyari === null ? null : <Bant ton="uyari" rol="note">{uyari}</Bant>;
  const yeter = uretim.serbest !== null && uretim.serbest >= adet;
  const metinler = [
    uretim.serbest === null ? null : `Depoda serbest ${birimli(uretim.serbest, birim)}.`,
    adet > 0 && yeter ? 'Depodaki yetiyor.' : null,
    adet > 0 && uretim.engel !== null ? uretim.engel : adet > 0 && !acabilir ? 'Üretim gerekirse emri planlama açar.' : adet > 0 && !acilir ? 'Adet kesirli; emri Üretim Emirleri\'nden açın.' : null,
    adet <= 0 && acik !== '' ? `Yenisi için ${acik!} açık.` : null,
    adet <= 0 && acik === '' && biten !== '' ? `Yenisi için ${biten!} bitti; yeni emir gerekmez.` : null,
  ].filter((x) => x !== null);
  return (
    <>
      {acilir && <IsaretKutusu etiket={`${birimli(adet, birim)} için taslak üretim emri aç`} checked={isaretli} onChange={(o) => isaretle(o.target.checked)} />}
      {metinler.length > 0 && <p className="tc-sp-ipucu">{metinler.join(' ')}</p>}
      {uyari !== null && <Bant ton="uyari" rol="note">{uyari}</Bant>}
    </>
  );
}

type Secilen = '' | 'evet' | 'hayir' | 'bol';
function IadeKarariPenceresi({ siparis, satir: gelen, gonderilebilir, emirAcabilir, kapat, yenile }: { siparis: SiparisAyrintisi; satir: Satir; gonderilebilir: boolean; emirAcabilir: boolean; kapat: () => void; yenile: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const gonder = useKorumaliGonderim();
  // Karar, pencere açıldığında görülen hâle göre verilir; arada değişen kayıt sessizce esas alınmaz.
  const [satir] = useState(gelen);
  const { kalem, iade } = satir;
  const son = iade.kararlar[0];
  const [secilen, secilenYaz] = useState<Secilen>(() => (!gonderilebilir ? 'hayir' : son === undefined || iade.bekleyen > 0 ? '' : iade.gonderilmeyecek <= 0 ? 'evet' : iade.gonderilecek <= 0 ? 'hayir' : 'bol'));
  const [adet, adetYaz] = useState(iade.gonderilecek > 0 && iade.gonderilmeyecek > 0 ? miktarMetni(String(iade.gonderilecek)) : '');
  const [neden, nedenYaz] = useState<IadeKarariNedeni | ''>(() => (iade.gonderilmeyecek > 0 ? son?.neden ?? '' : gonderilebilir ? '' : 'ayri_siparis'));
  const [aciklama, aciklamaYaz] = useState(son?.aciklama ?? '');
  const [hatalar, hatalarYaz] = useState<{ secim?: string; adet?: string; neden?: string; aciklama?: string }>({});
  const [fazla, fazlaYaz] = useState<number | null>(null);
  const [emirIste, emirIsteYaz] = useState(false);

  const gidecek = secilen === 'evet' ? iade.donen : secilen === 'bol' ? Number(sayiGirdisi(adet)) : 0;
  const kalmayan = Math.round((iade.donen - gidecek) * 1000) / 1000;
  const nedenli = secilen === 'hayir' || secilen === 'bol';
  // Yazılmış karardan seçilene geçince kalemin yerine kaç adet üretim gerekir; sunucu aynı hesabı kilit altında doğrular.
  const hesap = kalem.uretim === null || !(kalmayan >= 0) ? null : karardanSonra(kalem.uretim,
    { gonderilecek: iade.gonderilecek, gonderilmeyecek: iade.gonderilmeyecek, neden: son?.neden ?? null },
    { gonderilecek: gidecek, gonderilmeyecek: kalmayan, neden: nedenli && neden !== '' ? neden : null });
  const emirAdedi = hesap === null || gidecek <= 0 ? 0 : iadeYerineEmriAdedi(hesap);
  const emirAcilir = emirAcabilir && kalem.uretim?.engel === null && Number.isInteger(emirAdedi) && emirAdedi > 0;
  const degisti = () => { hatalarYaz({}); fazlaYaz(null); };

  const kaydet = useMutation({
    mutationFn: () => gonder<SiparisIadeleriCevabi>(`/siparisler/${String(siparis.id)}/iade-karari`, {
      malKabulSatiriId: iade.malKabulSatiriId, gonderilecek: String(gidecek), gonderilmeyecek: String(kalmayan), neden: nedenli && neden !== '' ? neden : null,
      aciklama: aciklama.trim() === '' ? null : aciklama.trim(), sonKararId: son?.id ?? null, ...(fazla === null ? {} : { gorulenFazla: fazla }),
      ...(emirIste && emirAcilir ? { emirAdedi } : {}),
    } satisfies SiparisIadeKarariGovdesi),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.siparisIadeleri(siparis.id, siparis.surum), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisAkisi(siparis.id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
      const emir = cevap.acilanEmir;
      if (emir !== undefined) bildir(emir.uyarilar.length > 0 ? 'uyari' : 'tamam', [`${emir.no} taslak açıldı.`, ...emir.uyarilar].join(' '));
      bildir('tamam', gidecek > 0 ? `${birimli(gidecek, kalem.birim)} için yenisi gönderilecek; sevk ekranında listelenir.` : 'Karar kaydedildi; yenisi gönderilmeyecek.');
      kapat();
    },
    onError: (h) => fazlaYaz(iadeFazlasi(h)),
  });
  const yolla = () => {
    const h: typeof hatalar = {};
    if (secilen === '') h.secim = 'Bir seçenek seçin.';
    if (secilen === 'bol') {
      const bicim = adet.trim() === '' ? 'Adet yazın.' : sayiHatasi(adet);
      if (bicim !== undefined) h.adet = bicim;
      else if (!(gidecek > 0 && gidecek < iade.donen)) h.adet = `0 ile ${miktarMetni(String(iade.donen))} arasında bir adet yazın.`;
    }
    if (nedenli && neden === '') h.neden = 'Neden seçin.';
    if (nedenli && neden === 'diger' && aciklama.trim() === '') h.aciklama = 'Neden "Diğer" ise açıklama yazın.';
    hatalarYaz(h);
    if (Object.keys(h).length === 0) kaydet.mutate();
  };
  const secenekler: { deger: Secilen; baslik: string }[] = [
    { deger: 'evet', baslik: 'Gönderilecek' }, { deger: 'hayir', baslik: 'Gönderilmeyecek' }, ...(iade.donen > 1 || !Number.isInteger(iade.donen) ? [{ deger: 'bol' as const, baslik: 'Bir kısmı' }] : []),
  ];

  return (
    <Pencere
      acik kapat={kapat} baslik="Dönenin yenisi gönderilecek mi?" altBaslik={`${siparis.no} · kalem ${String(satir.sira)} · ${satir.ad}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={kaydet.isPending} onClick={yolla}>{fazla === null ? 'Kaydet' : 'Yine de kaydet'}</Dugme>
        </>
      )}
    >
      <div className="tc-sp-yigin">
        <p className="tc-sp-ipucu">{`${iade.malKabulNo} ile ${birimli(iade.donen, kalem.birim)} döndü. Sipariş adedi ve tutarı bu kararla değişmez.`}</p>
        {gonderilebilir
          ? <ParcaliSecim etiket={`Dönen ${birimli(iade.donen, kalem.birim)} yerine yenisi`} deger={secilen} yaz={(d) => { secilenYaz(d as Secilen); degisti(); }} secenekler={secenekler} />
          : <Bant ton="bilgi" rol="note">Sipariş kapalı; yenisi için yeni sipariş açın.</Bant>}
        {hatalar.secim !== undefined && <p className="tc-sp-hata" role="alert">{hatalar.secim}</p>}
        {secilen === 'bol' && (
          <Girdi
            etiket="Yenisi gönderilecek" required inputMode="decimal" autoComplete="off" birim={kalem.birim ?? 'adet'} value={adet} {...(hatalar.adet === undefined ? {} : { hata: hatalar.adet })}
            {...(gidecek > 0 && gidecek < iade.donen ? { ipucu: `Kalan ${birimli(kalmayan, kalem.birim)} için yenisi gönderilmeyecek.` } : {})}
            onChange={(o) => { adetYaz(o.target.value); degisti(); }}
          />
        )}
        {kalem.uretim !== null && hesap !== null && secilen !== '' && (
          <YerineUretimi uretim={kalem.uretim} birim={kalem.birim} gidecek={gidecek} adet={emirAdedi} fazlasi={iadeYerineEmriFazlasi(hesap)} acilir={emirAcilir} acabilir={emirAcabilir} isaretli={emirIste} isaretle={emirIsteYaz} />
        )}
        {nedenli && (
          <Secim
            etiket="Gönderilmeme nedeni" required bosSecenek="Seçin" secenekler={(Object.keys(KARAR_NEDENI) as IadeKarariNedeni[]).map((n) => ({ deger: n, baslik: KARAR_NEDENI[n] }))} value={neden}
            {...(hatalar.neden === undefined ? {} : { hata: hatalar.neden })}
            {...(neden === 'tutar_dusulecek' ? { ipucu: "İade faturası Logo'da kesilir." }
              : neden === '' && iade.neden === 'yanlis_fazla' ? { ipucu: 'İade "Yanlış ya da fazla gönderim" diye alınmış; "Fazla gönderilmişti" uygun olabilir.' } : {})}
            onChange={(o) => { nedenYaz(o.target.value as IadeKarariNedeni | ''); degisti(); }}
          />
        )}
        {(nedenli || aciklama !== '') && (
          <CokSatir etiket="Açıklama" rows={2} maxLength={ACIKLAMA_EN_COK} required={nedenli && neden === 'diger'} value={aciklama} {...(hatalar.aciklama === undefined ? {} : { hata: hatalar.aciklama })} onChange={(o) => { aciklamaYaz(o.target.value); degisti(); }} />
        )}
        {fazla !== null && <Bant ton="uyari">{hataIletisi(kaydet.error, 'Bu kararla siparişten çok gönderilmiş olacak.')}</Bant>}
        {fazla === null && kaydet.isError && <KayitHatasi ileti={hataIletisi(kaydet.error, 'Karar kaydedilemedi.')} yenile={kaydet.error instanceof ApiHatasi && kaydet.error.durum === 409 ? yenile : undefined} />}
      </div>
    </Pencere>
  );
}
