import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TalimatlarCevabi, TalimatSablonuCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, KayitHatasi, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { AdimDuzenleyici } from '../sartnameler/index.tsx';
import { adimEksikleri, AZAMI_TALIMAT_ADIMI, girdiyeCevir, taslagaCevir, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import { anahtarlar, useSablonlar, useTalimatKomutu, useTalimatlar } from '../sartnameler/veri.ts';
import './rotalar.css';

// Rota adımının talimat düzenleyicisi: Reçete ve Rota'da tam pencerede, Proses SOP'sinde yerinde (4209 A) açılır; ikisi aynı taslağı
// aynı uçlarla yazar. Sürüm denetimi uçtadır: başka ekranda değişen taslak "başka yerde değişti" diye reddedilir.

type Talimat = TalimatlarCevabi['surumler'][number];
type Taslak = NonNullable<TalimatlarCevabi['taslak']>;

interface DuzenleyiciOzellikleri {
  urunId: number; opNo: number; revizyonId: number | null; son: Talimat | null; taslak: Taslak | null; kapat: () => void;
  // Düzenleyicinin altındaki operasyon bölümü (Proses SOP'si: şartnameler).
  ek?: ReactNode;
}

type TalimatKaydi = Pick<DuzenleyiciOzellikleri, 'son' | 'taslak'>;
// Silinip yeniden açılan taslağın sürümü baştan başlar; yazma zamanı ikisini ayırır.
const talimatSurumu = (k: TalimatKaydi) => [k.son?.surum, k.taslak?.surum, k.taslak?.yazma].join('/');

function TalimatGovdesi({ son, taslak, ...diger }: DuzenleyiciOzellikleri) {
  const { kayit, anahtar, yenile, al } = useAcilisFormu<TalimatKaydi>({ son, taslak }, { surumu: talimatSurumu });
  return <TalimatFormu key={anahtar} {...diger} {...kayit} yenile={yenile} taslakYazildi={al} />;
}

// Düzenleyici taslaktan, taslak yoksa yayındaki sürümden başlar. "Yayınla" kaydedilmemiş değişikliği önce taslağa yazar.
function TalimatFormu({ urunId, opNo, revizyonId, son, taslak, kapat, ek, yenile, taslakYazildi }: DuzenleyiciOzellikleri & {
  yenile: (() => void) | undefined; taslakYazildi: (k: TalimatKaydi) => void;
}) {
  const komut = useTalimatKomutu(urunId, revizyonId);
  const { bildir } = useBildirim();
  const [adimlar, setAdimlar] = useState<AdimTaslagi[]>(() => (taslak ?? son)?.adimlar.map(taslagaCevir) ?? []);
  const [kirli, setKirli] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const eksikler = adimEksikleri(adimlar);
  const yeniSurum = (son?.surum ?? 0) + 1;
  const degistir = (a: AdimTaslagi[]) => { setAdimlar(a); setKirli(true); };
  const hataYaz = (h: unknown, ekran: string) => { setHata(hataIletisi(h, ekran)); };

  const kaydet = async (): Promise<number | null> => {
    const c = await komut.mutateAsync({
      ad: 'talimat-taslak-kaydet', govde: { opNo, okunanSurum: son?.surum ?? null, taslakSurum: taslak?.surum ?? null, adimlar: adimlar.map(girdiyeCevir) },
    });
    setKirli(false);
    taslakYazildi({ son: c.surumler[0] ?? null, taslak: c.taslak });
    return c.taslak?.surum ?? null;
  };
  const taslagiKaydet = () => {
    setHata(null);
    kaydet().then(() => { bildir('tamam', `OP ${String(opNo)} talimat taslağı kaydedildi. Yayınlanana kadar emre geçmez.`); kapat(); })
      .catch((h: unknown) => { hataYaz(h, 'Taslak kaydedilemedi.'); });
  };
  const yayinla = () => {
    setHata(null);
    (async () => {
      const taslakSurum = kirli || !taslak ? await kaydet() : taslak.surum;
      if (taslakSurum === null) throw new Error('Taslak kaydedilemedi.');
      await komut.mutateAsync({ ad: 'talimat-yayinla', govde: { opNo, taslakSurum } });
      bildir('tamam', `OP ${String(opNo)} talimatının ${String(yeniSurum)}. sürümü yayınlandı. Bundan sonra açılan emirler bu sürümü alır.`);
      kapat();
    })().catch((h: unknown) => { hataYaz(h, 'Talimat yayınlanamadı.'); });
  };
  const sil = () => {
    if (!taslak) return;
    setHata(null);
    komut.mutateAsync({ ad: 'talimat-taslak-sil', govde: { opNo, taslakSurum: taslak.surum } })
      .then(() => { bildir('tamam', 'Talimat taslağı silindi; yayındaki sürüm kaldı.'); kapat(); })
      .catch((h: unknown) => { hataYaz(h, 'Taslak silinemedi.'); });
  };

  const durum = [taslak ? `taslak s${String(taslak.surum)}` : 'yeni taslak', son ? `yayında s${String(son.surum)}` : 'yayında sürüm yok'].join(' · ');
  return (
    <div className="tc-st-duz-govde">
      <p className="tc-rr1-ipucu">{`${durum}. Taslak yayınlanana kadar emre geçmez; yayınlanan sürüm bundan sonra açılan emirlere geçer, açık emirler kendi sürümünde kalır.`}</p>
      <AdimDuzenleyici adimlar={adimlar} degistir={degistir}
        sablonlar={<SablonListesi ekle={(yeni) => { degistir([...adimlar, ...yeni].slice(0, AZAMI_TALIMAT_ADIMI)); }} dolu={adimlar.length >= AZAMI_TALIMAT_ADIMI} />}
        alt={(
          <>
            {eksikler.length > 0 && <ul className="tc-st-eksik">{eksikler.slice(0, 5).map((e) => <li key={e}>{e}</li>)}</ul>}
            <KayitHatasi ileti={hata} yenile={yenile} />
            <div className="tc-st-araclar tc-st-sag">
              <Dugme onClick={kapat}>Vazgeç</Dugme>
              {taslak && <Dugme tur="tehlike" simge="trash" disabled={komut.isPending} onClick={sil}>Taslağı sil</Dugme>}
              <Dugme simge="check" disabled={eksikler.length > 0 || (!kirli && taslak !== null)} yukleniyor={komut.isPending} onClick={taslagiKaydet}>Taslağı kaydet</Dugme>
              <Dugme tur="birincil" simge="upload" disabled={eksikler.length > 0} yukleniyor={komut.isPending} onClick={yayinla}>
                {`Sürüm ${String(yeniSurum)}'i yayınla`}
              </Dugme>
            </div>
          </>
        )} />
      {ek}
    </div>
  );
}

export function TalimatPenceresi(o: Omit<DuzenleyiciOzellikleri, 'ek'>) {
  return (
    <Pencere acik tur="tam" kapat={o.kapat} baslik={`OP ${String(o.opNo)} · adım adım talimat`}>
      <TalimatGovdesi {...o} />
    </Pencere>
  );
}

// Yerinde düzenleyici: talimatı kendisi okur (revizyon verilmezse yürürlükteki rota), okununca düzenleyiciyi açar.
export function TalimatDuzenleyici({ urunId, opNo, revizyonId = null, kapat, ek }: {
  urunId: number; opNo: number; revizyonId?: number | null; kapat: () => void; ek?: ReactNode;
}) {
  const talimat = useTalimatlar(urunId, opNo, revizyonId);
  if (talimat.isPending) return <p className="tc-rr1-ipucu">Talimat okunuyor…</p>;
  if (talimat.isError) return <p className="tc-rr1-hata" role="alert">{hataIletisi(talimat.error, 'Talimat okunamadı.')}</p>;
  return (
    <TalimatGovdesi urunId={urunId} opNo={opNo} revizyonId={revizyonId} son={talimat.data.surumler[0] ?? null}
      taslak={talimat.data.taslak} kapat={kapat} ek={ek} />
  );
}

// "Şablondan başla" (prototip): şablonun adımları talimatın sonuna kopyalanır; şablon sonradan değişse talimat değişmez (989 a).
function SablonListesi({ ekle, dolu }: { ekle: (a: AdimTaslagi[]) => void; dolu: boolean }) {
  const sablonlar = useSablonlar();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [yukleniyor, setYukleniyor] = useState<number | null>(null);
  const kopyala = async (id: number) => {
    setYukleniyor(id);
    try {
      const c = await istemci.fetchQuery({ queryKey: anahtarlar.sablon(id), queryFn: () => api.get<TalimatSablonuCevabi>(`/rota/talimat-sablonlari/${String(id)}`) });
      ekle(c.sablon.adimlar.map(taslagaCevir));
      bildir('tamam', `${c.sablon.kod} şablonunun ${String(c.sablon.adimlar.length)} adımı talimatın sonuna eklendi.`);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Şablon okunamadı.'));
    } finally {
      setYukleniyor(null);
    }
  };
  const etkin = (sablonlar.data?.sablonlar ?? []).filter((s) => s.aktif);
  return (
    <div className="tc-rr1-sablon-sec">
      <p className="tc-rr1-ipucu">Şablon adımları talimatın sonuna kopyalanır; şablon sonradan değişse bu talimat değişmez.</p>
      {sablonlar.isError && <p className="tc-st-hata" role="alert">{hataIletisi(sablonlar.error, 'Şablonlar okunamadı.')}</p>}
      {sablonlar.isSuccess && etkin.length === 0 && <p className="tc-rr1-ipucu">Kullanımda şablon yok.</p>}
      {etkin.map((s) => (
        <Dugme key={s.id} disabled={dolu} yukleniyor={yukleniyor === s.id} onClick={() => { void kopyala(s.id); }}>
          {`${s.kod} · ${s.ad} · ${String(s.adimSayisi)} adım`}
        </Dugme>
      ))}
    </div>
  );
}
