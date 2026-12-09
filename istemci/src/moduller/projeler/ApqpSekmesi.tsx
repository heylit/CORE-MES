import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { ApqpCevabi, PpapOgeDurumu, PswDurumu, Teslimat } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { AsamaSeridi, CokSatir, Dugme, DurumKutusu, Kart, Pencere, Rozet, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  APQP_KAPI, APQP_YAZ, FAZ_ADLARI, ISIK_METNI, ISIK_TONU, KARAR_METNI, KARAR_TONU, OGE_METNI, PSW_METNI, PSW_TONU, TESLIMAT_METNI, acikMi,
  gecerliKapi, isik, paketMetni, seritDurumu, type Isik,
} from './apqp-gorunum.ts';
import { ApqpGantt } from './ApqpGantt.tsx';
import { KunyeKarti } from './ApqpKunye.tsx';
import { SartSatiri } from './SartSatiri.tsx';
import { KapiPenceresi, KapiYenidenAc, useApqpKomutu } from './KapiPenceresi.tsx';
import { atamaMetni, bugun, tarihMetni } from './gosterim.ts';
import { useIslemVar } from './komut.ts';
import { GorevFormu, type ApqpSatirOnerisi } from './ProjeGorevleri.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';

export function useApqp(projeId: number, etkin = true) {
  return useQuery({ queryKey: anahtarlar.apqp(projeId), queryFn: () => api.get<ApqpCevabi>(`/projeler/${String(projeId)}/apqp`), enabled: etkin });
}

// 4205 D2: satırın ışığı metniyle (renk tek başına anlam taşımaz); teslimat durumu yanında soluk yazılır.
const IsikRozeti = ({ t, gun }: { t: Teslimat; gun: string }) => {
  const i = isik(t, gun);
  return (
    <span className="tc-prj-apqp-isik">
      <Rozet ton={ISIK_TONU[i]}>{ISIK_METNI[i]}</Rozet>
      {t.durum !== null && i !== 'na' && <span className="tc-prj-soluk">{TESLIMAT_METNI[t.durum]}</span>}
    </span>
  );
};

const gerekmezGerekcesi = (a: ApqpCevabi, t: Teslimat): string | null =>
  (t.ppapOge === null ? null : a.ogeler.find((o) => o.oge === t.ppapOge)?.aciklama ?? null);

// Kanıt: kaynaklı satırda modülün özeti; görevli satırda belge no ve revizyon (görevin yapanı yazar).
// 4205 D5: otomatik kanıtlı satırda kaynaktaki son yayın; birden çok parçada parça koduyla.
// 4205 D5b: kanıtın satıra göre yazılışı. MSA'da revizyon yerine çalışma sayısı, ön rotada sürüm ve durum gelir.
const KANIT_TURU: Readonly<Record<string, { onek: string; yok: string }>> = {
  'ppap-5': { onek: 'Ön rota ', yok: 'Ön rota yok' },
  'ppap-6': { onek: 'Yayın Rev ', yok: 'Yayın yok' },
  'ppap-7': { onek: 'Yayın Rev ', yok: 'Yayın yok' },
  'ppap-8': { onek: 'MSA ', yok: 'MSA çalışması yok' },
};
// Çok parçada her parçanın yayını ayrı satırdadır (Arayüz 4205 D5): satır içinde parça kodu ortadan kırılmaz.
function otomatikSatirlari(t: Teslimat): string[] | null {
  const k = t.otomatikKanit;
  if (k === null) return null;
  const tur = KANIT_TURU[t.anahtar] ?? KANIT_TURU['ppap-6']!;
  if (k.length === 0) return [tur.yok];
  return k.map((y) => `${k.length > 1 ? `${y.parcaKodu} ` : ''}${tur.onek}${y.revizyon} · ${tarihMetni(y.tarih)}`);
}
function otomatikMetni(t: Teslimat): string | null {
  const s = otomatikSatirlari(t);
  return s !== null && s.length === 1 ? (s[0] ?? null) : null;
}
function kanitMetni(t: Teslimat): string | null {
  const g = t.gorev;
  const belge = g === null || g.kanitNo === null ? null : `${g.kanitNo}${g.kanitRev === null ? '' : ` · Rev ${g.kanitRev}`}`;
  return [t.kaynak === 'elle' ? null : t.ozet, otomatikMetni(t), belge].filter((x): x is string => x !== null).join(' · ') || null;
}

// Elle kapanan PPAP öğesi yalnız kaynağı olmayan öğededir; kaynaklı teslimatta yalnız "gerekmez" işaretlenir (seviye istemiyor).
// 4205 a: "Gerekmez" (N/A) gerekçeyle yazılır; gerekçe penceresi açılır, satırda gerekçe görünür.
function OgeSecimi({ projeId, apqp, t, acik }: { projeId: number; apqp: ApqpCevabi; t: Teslimat; acik: boolean }) {
  const kimlik = useId();
  const [gerekce, gerekceYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const komut = useApqpKomutu<unknown>(projeId, `/ogeler/${String(t.ppapOge)}`, () => { gerekceYaz(null); });
  const elle = apqp.ogeler.find((o) => o.oge === t.ppapOge)?.durum ?? '';
  const secenekler = (t.kaynak === 'elle' ? (['bekliyor', 'tamam', 'gerekmez'] as const) : (['bekliyor', 'gerekmez'] as const))
    .map((d) => ({ deger: d, baslik: OGE_METNI[d] }));
  const surum = apqp.apqp?.surum ?? 1;
  const ilet = (o: FormEvent) => {
    o.preventDefault();
    if ((gerekce ?? '').trim() === '') { hataYaz('Neden uygulanmaz? Gerekçe zorunlu.'); return; }
    komut.mutate({ durum: 'gerekmez', aciklama: (gerekce ?? '').trim(), surum });
  };
  return (
    <span className="tc-prj-apqp-oge">
      <Secim etiket={`${t.ad} durumu`} value={elle} bosSecenek="İşaretsiz" secenekler={secenekler} disabled={!acik || komut.isPending}
        onChange={(e) => {
          const d = e.target.value as PpapOgeDurumu | '';
          if (d === 'gerekmez') { gerekceYaz(''); hataYaz(null); return; }
          if (d !== '') komut.mutate({ durum: d, surum });
        }} />
      {komut.isError && gerekce === null && <span className="tc-prj-hata" role="alert">{hataIletisi(komut.error, 'Kaydedilemedi')}</span>}
      {gerekce !== null && (
        <Pencere
          acik kapat={() => { gerekceYaz(null); }} baslik={`${t.ad}: uygulanmaz`}
          alt={(
            <>
              <Dugme onClick={() => { gerekceYaz(null); }} disabled={komut.isPending}>Vazgeç</Dugme>
              <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={komut.isPending}>Kaydet</Dugme>
            </>
          )}
        >
          <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
            <div className="tc-form-tam">
              <CokSatir etiket="Gerekçe" required value={gerekce} maxLength={500} hata={hata ?? undefined}
                ipucu="Örnek: tasarım sorumluluğu müşteride; seviye bu öğeyi istemiyor."
                onChange={(e) => { gerekceYaz(e.target.value); hataYaz(null); }} />
            </div>
            {komut.isError && <p className="tc-form-tam tc-prj-hata" role="alert">{hataIletisi(komut.error, 'Kaydedilemedi')}</p>}
          </form>
        </Pencere>
      )}
    </span>
  );
}

// 3975-2: parçanın Kalite Merkezi'ndeki PPAP dosyası (parça revizyonu başına, 3975 2 a). APQP'nin kendi öğe ve PSW kaydı değişmez;
// satır yalnız dosyayı gösterir ve açar. Bilinmiyorsa (Kalite okuma yetkisi yok) satır görünmez.
const PPAP_YOLU = '/kalite-merkezi/ppap';
function PpapDosyalari({ parcalar }: { parcalar: ApqpCevabi['parcalar'] }) {
  const acar = useIslemVar('kalite-merkezi.yaz');
  const bilinen = parcalar.filter((p) => p.ppap !== null);
  if (bilinen.length === 0) return null;
  const coklu = parcalar.length > 1;
  return (
    <>
      <dt className="tc-prj-apqp-ppap-alan">PPAP dosyası</dt>
      <dd className="tc-prj-apqp-ppap-alan">
        <ul className="tc-prj-apqp-ppap">
          {bilinen.map((p) => {
            const d = p.ppap?.dosya ?? null;
            return (
              <li key={p.no}>
                {coklu && <span className="tc-prj-soluk">{p.kod}</span>}
                {d === null
                  ? <><span>Kalite'de dosya yok</span>{acar && <Link to={`${PPAP_YOLU}?yeni=1`}>PPAP dosyası aç</Link>}</>
                  : (
                    <>
                      <Link to={`${PPAP_YOLU}?ac=${String(d.id)}`}>{`PPAP-${String(d.id)}${d.revizyon === null ? '' : ` · Rev ${d.revizyon}`}`}</Link>
                      <Rozet ton={PSW_TONU[d.pswDurumu]}>{PSW_METNI[d.pswDurumu]}</Rozet>
                      <span className="tc-prj-soluk tc-prj-apqp-paket">{paketMetni(d.sonPaket)}</span>
                    </>
                  )}
              </li>
            );
          })}
        </ul>
      </dd>
    </>
  );
}

export function ApqpAc({ projeId, kapat }: { projeId: number; kapat: () => void }) {
  const kimlik = useId();
  const [seviye, seviyeYaz] = useState('');
  const komut = useApqpKomutu<unknown>(projeId, '/ac', kapat);
  const ilet = (o: FormEvent) => { o.preventDefault(); if (seviye !== '') komut.mutate({ seviye: Number(seviye) }); };
  return (
    <Pencere
      acik kapat={kapat} baslik="APQP aç"
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} disabled={seviye === ''} yukleniyor={komut.isPending}>APQP aç</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        <div className="tc-form-tam">
          <Secim etiket="PPAP sunum seviyesi" required value={seviye} bosSecenek="Seçin"
            ipucu="Müşterinin istediği seviye. Sonradan değişebilir; işaretlenen öğeler silinmez."
            secenekler={[1, 2, 3, 4, 5].map((s) => ({ deger: String(s), baslik: `Seviye ${String(s)}` }))}
            onChange={(e) => { seviyeYaz(e.target.value); }} />
        </div>
        <p className="tc-form-tam tc-prj-soluk">Kanıt dosyaları Ortak Dosyalar &gt; Proje &gt; PPAP klasöründe tutulur.</p>
        {komut.isError && <p className="tc-form-tam tc-prj-hata" role="alert">{hataIletisi(komut.error, 'APQP açılamadı')}</p>}
      </form>
    </Pencere>
  );
}

function PswSecimi({ projeId, apqp, acik }: { projeId: number; apqp: ApqpCevabi; acik: boolean }) {
  const komut = useApqpKomutu<unknown>(projeId, '/psw', () => undefined);
  return (
    <span className="tc-prj-apqp-oge">
      <Secim etiket="PSW durumu" value={apqp.apqp?.pswDurumu ?? ''} bosSecenek="Yok" disabled={!acik || komut.isPending}
        secenekler={(Object.keys(PSW_METNI) as PswDurumu[]).map((d) => ({ deger: d, baslik: PSW_METNI[d] }))}
        onChange={(e) => { komut.mutate({ durum: e.target.value === '' ? null : e.target.value as PswDurumu, surum: apqp.apqp?.surum ?? 1 }); }} />
      {komut.isError && <span className="tc-prj-hata" role="alert">{hataIletisi(komut.error, 'PSW kaydedilemedi')}</span>}
    </span>
  );
}

// 4205 D3: görevi olmayan satırdan görev verilir (proje görevi ekleme yetkisiyle); pencere proje yönetimindeki görev formudur.
// Hedef önerisi PPAP sunumu, yoksa SOP (VARSAYIM; fazdan geriye gün dayanağı D4'te).
type Verilen = Omit<ApqpSatirOnerisi, 'hedef'>;
function GorevVer({ projeId, kayit, t, kapat }: { projeId: number; kayit: NonNullable<ApqpCevabi['apqp']>; t: Verilen; kapat: () => void }) {
  const yonetim = useQuery({
    queryKey: anahtarlar.yonetim(projeId),
    queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${String(projeId)}/yonetim`),
  });
  if (!yonetim.data) {
    return (
      <Pencere acik kapat={kapat} baslik={t.teslimat === null ? `Faza görev ver: Faz ${String(t.faz)}` : `Görev ver: ${t.ad}`}>
        {yonetim.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(yonetim.error, 'Görevler alınamadı')} yenile={() => { void yonetim.refetch(); }} />
          : <DurumKutusu durum="yukleniyor" />}
      </Pencere>
    );
  }
  return (
    <GorevFormu projeId={projeId} yonetim={yonetim.data} gorev={null} kapat={kapat}
      apqp={{ ...t, hedef: kayit.ppapSunumTarihi ?? kayit.sopTarihi ?? '' }} />
  );
}

export function ApqpSekmesi({ projeId, apqp, acik }: { projeId: number; apqp: ApqpCevabi; acik: boolean }) {
  const yazar = useIslemVar(APQP_YAZ);
  const gorevVerir = useIslemVar('projeler.gorev-yaz');
  const dagitir = useIslemVar('projeler.hazirlik-dagit');
  const yonlendir = useNavigate();
  const [verilen, verYaz] = useState<Verilen | null>(null);
  // 4314: teslimat satırına bağlı olmayan, faza verilmiş görevler (Planlama fazının teslimatı yoktur) fazın altında sorumlusuyla görünür.
  const yonetim = useQuery({
    queryKey: anahtarlar.yonetim(projeId),
    queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${String(projeId)}/yonetim`),
  });
  const kapici = useIslemVar(APQP_KAPI);
  const benimId = useOturum().data?.id ?? null;
  const gun = bugun();
  const kayit = apqp.apqp;
  const { sira, durdu } = seritDurumu(apqp);
  const [secili, sec] = useState(() => Math.min(sira + 1, FAZ_ADLARI.length));
  const [pencere, pencereYaz] = useState<'karar' | 'yeniden' | null>(null);
  if (kayit === null) return null;
  const faz = secili;
  const fazTeslimatlari = apqp.teslimatlar.filter((t) => t.faz === faz);
  const acikSayisi = fazTeslimatlari.filter(acikMi).length;
  const kapi = gecerliKapi(apqp, faz);
  const sonGecerli = apqp.kapilar.filter((k) => k.yenidenAcmaAn === null).reduce((m, k) => Math.max(m, k.faz), 0);
  const kararSirasi = !kayit.durdu && kapi === null && faz === sira + 1;
  const bilgi = FAZ_ADLARI.map((_, i) => {
    const k = gecerliKapi(apqp, i + 1);
    return k === null ? null : `${KARAR_METNI[k.karar]} · ${tarihMetni(k.kararAn.slice(0, 10))}`;
  });
  const parca = apqp.parcalar[0];
  const fazAsamasi = `Faz ${String(faz)} · ${FAZ_ADLARI[faz - 1] ?? ''}`;
  const fazGorevleri = (yonetim.data?.gorevler ?? []).filter((g) => g.apqpTeslimat === null && g.asama === fazAsamasi && g.durum !== 'iptal');
  const isiklar = fazTeslimatlari.reduce<Partial<Record<Isik, number>>>((m, t) => { const i = isik(t, gun); m[i] = (m[i] ?? 0) + 1; return m; }, {});

  const sutunlar: Sutun<Teslimat>[] = [
    {
      anahtar: 'ad', baslik: 'Aktivite / çıktı', kartTamSatir: true,
      hucre: (t) => <span className="tc-prj-apqp-teslimat">{t.ppapOge !== null && <span className="tc-prj-soluk">{`PPAP ${String(t.ppapOge)}`}</span>}<span>{t.ad}</span></span>,
    },
    { anahtar: 'sorumlu', baslik: 'Sorumlu', hucre: (t) => t.gorev?.yapanAd ?? '—' },
    { anahtar: 'hedef', baslik: 'Hedef', hucre: (t) => (t.gorev === null ? '—' : tarihMetni(t.gorev.planBitis)) },
    { anahtar: 'gercek', baslik: 'Gerçekleşen', hucre: (t) => (t.gorev === null ? '—' : tarihMetni(t.gorev.gercekBitis)) },
    { anahtar: 'yuzde', baslik: 'Tamam', hucre: (t) => (t.gorev === null ? '—' : `%${String(t.gorev.ilerleme)}`) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (t) => <IsikRozeti t={t} gun={gun} /> },
    {
      anahtar: 'kanit', baslik: 'Kanıt / belge no', kes: true, kartTamSatir: true,
      hucre: (t) => (
        <span className="tc-prj-apqp-kanit">
          {(kanitMetni(t) !== null || (otomatikSatirlari(t)?.length ?? 0) < 2) && <span>{kanitMetni(t) ?? '—'}</span>}
          {(otomatikSatirlari(t)?.length ?? 0) > 1 && otomatikSatirlari(t)?.map((x) => <span key={x}>{x}</span>)}
          {t.durum === 'gerekmez' && gerekmezGerekcesi(apqp, t) !== null && <span className="tc-prj-soluk">{`N/A: ${gerekmezGerekcesi(apqp, t) ?? ''}`}</span>}
          {t.gorev?.riskNotu != null && <span className="tc-prj-apqp-risk">{`Risk: ${t.gorev.riskNotu}`}</span>}
        </span>
      ),
    },
    {
      anahtar: 'eylem', baslik: '', hucre: (t) => (
        <span className="tc-prj-eylemler tc-prj-apqp-eylem">
          {t.gorev !== null && <Link to={`/proje-gorevlerim/${String(t.gorev.id)}`}>Görevi aç</Link>}
          {t.gorev === null && gorevVerir && acik && t.durum !== 'tamam' && t.durum !== 'gerekmez' && (
            <Dugme simge="plus" aria-label={`${t.ad}: görev ver`} onClick={() => { verYaz({ teslimat: t.anahtar, ad: t.ad, faz: t.faz }); }}>Görev ver</Dugme>
          )}
          {t.yol !== null && t.yolAdi !== null && <Link to={t.yol}>{t.yolAdi}</Link>}
          {yazar && t.ppapOge !== null && t.kaynak !== 'psw' && <OgeSecimi projeId={projeId} apqp={apqp} t={t} acik={acik} />}
        </span>
      ),
    },
  ];

  return (
    <div className="tc-prj-icerik">
      <KunyeKarti projeId={projeId} kayit={kayit} yazar={yazar} acik={acik} gun={gun} />
      <Kart baslik="APQP" simge="clipboard-check"
        sag={<span className="tc-prj-eylemler"><Rozet ton="bilgi">{`Seviye ${String(kayit.seviye)}`}</Rozet>{kayit.durdu && <Rozet ton="hata">APQP durdu</Rozet>}</span>}>
        <dl className="tc-prj-bilgi">
          <dt>Parça</dt>
          <dd>{parca === undefined ? '—' : `${parca.kod}${parca.parcaRevizyonu === null ? '' : ` · Çizim Rev ${parca.parcaRevizyonu}`}${parca.rotaRevizyonu === null ? '' : ` · Rota Rev ${parca.rotaRevizyonu}`}`}
            {apqp.parcalar.length > 1 && <span className="tc-prj-soluk"> (+{apqp.parcalar.length - 1} parça)</span>}</dd>
          <dt>PSW</dt>
          <dd>{kapici ? <PswSecimi projeId={projeId} apqp={apqp} acik={acik} /> : (kayit.pswDurumu === null ? '—' : PSW_METNI[kayit.pswDurumu])}</dd>
          <PpapDosyalari parcalar={apqp.parcalar} />
          <dt>Açan</dt><dd>{kayit.acanAd ?? '—'} · {tarihSaatMetni(kayit.acilis)}</dd>
        </dl>
        <div className="tc-prj-apqp-serit"><AsamaSeridi etiket="APQP fazları" asamalar={FAZ_ADLARI} sira={sira} durdu={durdu} bilgi={bilgi} /></div>
        <div className="tc-prj-secici" role="group" aria-label="Faz seçimi">
          {FAZ_ADLARI.map((ad, i) => (
            <Dugme key={ad} aria-pressed={faz === i + 1} onClick={() => { sec(i + 1); }}>{`Faz ${String(i + 1)}`}</Dugme>
          ))}
        </div>
      </Kart>

      <div className="tc-prj-apqp-kapi" role="status">
        <strong>{`Kapı ${String(faz)}`}</strong>
        {kapi !== null
          ? <><Rozet ton={KARAR_TONU[kapi.karar]}>{KARAR_METNI[kapi.karar]}</Rozet><span className="tc-prj-soluk">{kapi.kararVerenAd ?? '—'} · {tarihSaatMetni(kapi.kararAn)}</span></>
          : <span>{acikSayisi === 0 ? 'Teslimatlar tamam' : `${String(acikSayisi)} açık madde`}</span>}
        <span className="tc-prj-bas-sag">
          {kapici && acik && kararSirasi && <Dugme tur="birincil" simge="check" onClick={() => { pencereYaz('karar'); }}>Karar ver</Dugme>}
          {kapici && acik && kapi !== null && kapi.faz === sonGecerli && <Dugme simge="rotate" onClick={() => { pencereYaz('yeniden'); }}>Kapıyı yeniden aç</Dugme>}
          {!kapici && kapi === null && <span className="tc-prj-soluk">Karar Müdür ya da Kalite'de</span>}
        </span>
      </div>

      <Kart baslik={`Faz ${String(faz)}: ${FAZ_ADLARI[faz - 1] ?? ''}`} simge="list"
        sag={(gorevVerir || dagitir) && acik ? (
          <span className="tc-prj-eylemler">
            {gorevVerir && <Dugme simge="plus" onClick={() => { verYaz({ teslimat: null, ad: '', faz }); }}>Faza görev ver</Dugme>}
            {dagitir && <Dugme simge="users" onClick={() => { void yonlendir(`/projeler/${String(projeId)}/gorev-dagit`); }}>Şablondan kur</Dugme>}
          </span>
        ) : undefined}>
        {fazTeslimatlari.length > 0 && (
          <p className="tc-prj-apqp-isiklar" aria-label="Faz ışıkları">
            {(['kirmizi', 'sari', 'yesil', 'baslamadi', 'na'] as const).filter((i) => (isiklar[i] ?? 0) > 0)
              .map((i) => <Rozet key={i} ton={ISIK_TONU[i]}>{`${String(isiklar[i] ?? 0)} ${ISIK_METNI[i].toLocaleLowerCase('tr')}`}</Rozet>)}
          </p>
        )}
        <Tablo etiket="Faz teslimatları" sutunlar={sutunlar} satirlar={fazTeslimatlari} satirAnahtari={(t) => t.anahtar}
          bosMesaj="Bu fazın teslimatı yok; kapı kararıyla kapanır." />
        {fazGorevleri.length > 0 && (
          <section className="tc-prj-apqp-faz-gorevleri" aria-label={`Faz ${String(faz)} görevleri`}>
            <strong>Fazın görevleri</strong>
            <ul className="tc-prj-liste">
              {fazGorevleri.map((g) => (
                <li key={g.id}>
                  <Link to={`/proje-gorevlerim/${String(g.id)}`}>{g.ad}</Link>
                  <span className="tc-prj-soluk">{`${atamaMetni(g.sorumluAd, g.yapanRolAd, 'Atanmadı')} · ${tarihMetni(g.planBitis)}`}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Kart>

      <Kart baslik="Kapı geçmişi" simge="clock">
        {apqp.kapilar.length === 0
          ? <p className="tc-prj-soluk">Henüz kapı kararı yok</p>
          : (
            <ul className="tc-prj-liste">
              {[...apqp.kapilar].reverse().map((k) => (
                <li key={k.id}>
                  <strong>{`Kapı ${String(k.faz)}`}</strong>
                  <Rozet ton={k.yenidenAcmaAn === null ? KARAR_TONU[k.karar] : 'pasif'}>{KARAR_METNI[k.karar]}</Rozet>
                  <span className="tc-prj-soluk">{k.kararVerenAd ?? '—'} · {tarihSaatMetni(k.kararAn)}</span>
                  {k.acikSartlaGecildi && <Rozet ton="uyari">Açık şartla geçildi</Rozet>}
                  {k.aciklama !== null && <span>{k.aciklama}</span>}
                  {k.sartlar.length > 0 && (
                    <ul className="tc-prj-apqp-sartlar" aria-label={`Kapı ${String(k.faz)} şartları`}>
                      {k.sartlar.map((s) => (
                        <li key={s.sira}>
                          <SartSatiri s={s} bugun={gun} gecerli={k.yenidenAcmaAn === null} yetkili={acik && (kapici || s.sorumluKisiId === benimId)}
                            hedef={{ projeId, faz: k.faz, sira: s.sira, metin: s.metin }} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {k.yenidenAcmaAn !== null && <span className="tc-prj-gec">{`Yeniden açıldı: ${k.yenidenAcmaGerekcesi ?? ''} · ${k.yenidenAcanAd ?? '—'}`}</span>}
                </li>
              ))}
            </ul>
          )}
      </Kart>

      {verilen !== null && <GorevVer projeId={projeId} kayit={kayit} t={verilen} kapat={() => { verYaz(null); }} />}
      {pencere === 'karar' && <KapiPenceresi projeId={projeId} apqp={apqp} faz={faz} kapat={() => { pencereYaz(null); }} />}
      {pencere === 'yeniden' && <KapiYenidenAc projeId={projeId} apqp={apqp} faz={faz} kapat={() => { pencereYaz(null); }} />}
    </div>
  );
}

// Proje sayfası APQP sekmesi: yalnız APQP açık projede görünür (sekme listesi kaydın varlığına bakar).
// 3976 a: Fazlar (kapı ve teslimat) ya da Gantt (faz gruplu zaman çizelgesi, salt okunur); Gantt görevleri proje yönetimi okumasından alır.
export function ProjeApqp({ projeId, acik }: { projeId: number; acik: boolean }) {
  const sorgu = useApqp(projeId);
  const [gorunum, gorunumYaz] = useState<'fazlar' | 'gantt'>('fazlar');
  const yonetim = useQuery({
    queryKey: anahtarlar.yonetim(projeId),
    queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${String(projeId)}/yonetim`),
    enabled: gorunum === 'gantt',
  });
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'APQP alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  if (!sorgu.data) return <DurumKutusu durum="yukleniyor" />;
  return (
    <div className="tc-prj-icerik">
      <div className="tc-prj-secici tc-apqp-gorunum" role="group" aria-label="APQP görünümü">
        <Dugme simge="list" aria-pressed={gorunum === 'fazlar'} onClick={() => { gorunumYaz('fazlar'); }}>Fazlar</Dugme>
        <Dugme simge="gantt" aria-pressed={gorunum === 'gantt'} onClick={() => { gorunumYaz('gantt'); }}>Gantt</Dugme>
      </div>
      {gorunum === 'fazlar' && <ApqpSekmesi projeId={projeId} apqp={sorgu.data} acik={acik} />}
      {gorunum === 'gantt' && (yonetim.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(yonetim.error, 'Görevler alınamadı')} yenile={() => { void yonetim.refetch(); }} />
        : yonetim.data
          ? <ApqpGantt apqp={sorgu.data} yonetim={yonetim.data} bugun={bugun()} />
          : <DurumKutusu durum="yukleniyor" />)}
    </div>
  );
}
