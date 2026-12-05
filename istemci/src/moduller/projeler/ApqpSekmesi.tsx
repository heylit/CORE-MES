import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ApqpCevabi, PpapOgeDurumu, PswDurumu, Teslimat } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { AsamaSeridi, Dugme, DurumKutusu, Kart, Pencere, Rozet, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  APQP_KAPI, APQP_YAZ, FAZ_ADLARI, KARAR_METNI, KARAR_TONU, KAYNAK_METNI, OGE_METNI, PSW_METNI, PSW_TONU, TESLIMAT_METNI, TESLIMAT_TONU, acikMi,
  gecerliKapi, seritDurumu,
} from './apqp-gorunum.ts';
import { ApqpGantt } from './ApqpGantt.tsx';
import { KunyeKarti } from './ApqpKunye.tsx';
import { SartSatiri } from './SartSatiri.tsx';
import { KapiPenceresi, KapiYenidenAc, useApqpKomutu } from './KapiPenceresi.tsx';
import { bugun, tarihMetni } from './gosterim.ts';
import { useIslemVar } from './komut.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';

export function useApqp(projeId: number, etkin = true) {
  return useQuery({ queryKey: anahtarlar.apqp(projeId), queryFn: () => api.get<ApqpCevabi>(`/projeler/${String(projeId)}/apqp`), enabled: etkin });
}

const TeslimatDurumRozeti = ({ t }: { t: Teslimat }) => (t.durum === null ? <span className="tc-prj-soluk">—</span> : <Rozet ton={TESLIMAT_TONU[t.durum]}>{TESLIMAT_METNI[t.durum]}</Rozet>);

// Elle kapanan PPAP öğesi yalnız kaynağı olmayan öğededir; kaynaklı teslimatta yalnız "gerekmez" işaretlenir (seviye istemiyorsa).
function OgeSecimi({ projeId, apqp, t, acik }: { projeId: number; apqp: ApqpCevabi; t: Teslimat; acik: boolean }) {
  const komut = useApqpKomutu<unknown>(projeId, `/ogeler/${String(t.ppapOge)}`, () => undefined);
  const elle = apqp.ogeler.find((o) => o.oge === t.ppapOge)?.durum ?? '';
  const secenekler = (t.kaynak === 'elle' ? (['bekliyor', 'tamam', 'gerekmez'] as const) : (['bekliyor', 'gerekmez'] as const))
    .map((d) => ({ deger: d, baslik: OGE_METNI[d] }));
  return (
    <span className="tc-prj-apqp-oge">
      <Secim etiket={`${t.ad} durumu`} value={elle} bosSecenek="İşaretsiz" secenekler={secenekler} disabled={!acik || komut.isPending}
        onChange={(e) => { if (e.target.value !== '') komut.mutate({ durum: e.target.value as PpapOgeDurumu, surum: apqp.apqp?.surum ?? 1 }); }} />
      {komut.isError && <span className="tc-prj-hata" role="alert">{hataIletisi(komut.error, 'Kaydedilemedi')}</span>}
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

export function ApqpSekmesi({ projeId, apqp, acik }: { projeId: number; apqp: ApqpCevabi; acik: boolean }) {
  const yazar = useIslemVar(APQP_YAZ);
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

  const sutunlar: Sutun<Teslimat>[] = [
    {
      anahtar: 'ad', baslik: 'Teslimat', kartTamSatir: true,
      hucre: (t) => <span className="tc-prj-apqp-teslimat">{t.ppapOge !== null && <span className="tc-prj-soluk">{`PPAP ${String(t.ppapOge)}`}</span>}<span>{t.ad}</span></span>,
    },
    { anahtar: 'durum', baslik: 'Durum', hucre: (t) => <TeslimatDurumRozeti t={t} /> },
    { anahtar: 'nereden', baslik: 'Nereden', hucre: (t) => KAYNAK_METNI[t.kaynak] },
    { anahtar: 'ozet', baslik: 'Ayrıntı', hucre: (t) => t.ozet ?? '—', kes: true },
    {
      anahtar: 'eylem', baslik: '', hucre: (t) => (
        <span className="tc-prj-eylemler tc-prj-apqp-eylem">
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

      <Kart baslik={`Faz ${String(faz)}: ${FAZ_ADLARI[faz - 1] ?? ''}`} simge="list">
        <Tablo etiket="Faz teslimatları" sutunlar={sutunlar} satirlar={fazTeslimatlari} satirAnahtari={(t) => t.anahtar}
          bosMesaj="Bu fazın teslimatı yok; kapı kararıyla kapanır." />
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
